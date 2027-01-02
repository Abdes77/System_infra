// The job `inbox.ingest` (docs/design/part-36.md D3, 11 and 13 L2-L3; autobuild/SPEC.md QINB.10,
// QINB.92, QINB.93): turns one staged inbound message (`stage.ts`) into records, exactly once, in
// its own tenant, under the right person. Ported from the owner's repository
// (`packages/pipeline/src/ingest/ingest.ts`, see THIRD_PARTY.md): `storeInbound`, `upsertContact`
// and `upsertConversation` are the model of steps 2 to 5 below, with the source's contact as the
// lead, its own tables replaced by records of the bound types written through the inbox's system
// store, and its one transaction split into the steps the record store allows (each `create` and
// `update` is a transaction of its own).
//
// The order; every step can run again without harm, so a run cut off anywhere is finished by a
// retry of the same event:
//   1. Read the staged row again. The event names only its message id; nothing else of it is
//      trusted. A row that is not `staged` any more is done. A message without a name from a
//      new identity of a channel with a connection gets the person's name from the adapter's
//      `profileName` (Messenger, Instagram; TINB2S05): one call, no transaction open, and a
//      failure only leaves the name empty.
//      A tenant has two of these runs at once, so the run of a sender's second message may be ahead
//      of the first one's: it waits a moment for an earlier staged message of the same sender or
//      thread (`waitForTurn`), because the first one names the conversation and its subject and the
//      order of storing is the message's place in the thread (`seq`).
//   2. Assign ids, in one `commitChange(ctx.db, …)` that first takes the advisory locks of the
//      identity's proven keys, of the identity and of the email thread, then re-reads: the
//      identity (found or written), its lead (`resolveLead`: an id and the command id of the
//      record when new), the open thread (email: by its external thread id; else the identity's
//      open one) or a new thread row with the staged placeholder as the conversation id and a new
//      `conversation_command_id`. The thread row exists before the conversation record, so a
//      second ingest finds it. A row whose conversation id has a thread row is assigned already.
//      Another lead that holds one of the keys gets a merge suggestion here (`leads/match.ts`);
//      the ids of those both channels verify go on to step 5. An email address counts as verified
//      only once a message of it proved its sender (`verifiedIdentitySql`), this one included.
//   3. Create the records through `inboxRecords(tenantId).store`, each with its stored id and its
//      own command id (records.md §6.8, §6.14): the lead, the conversation, the message. A record
//      that exists is not created again; one a parallel ingest is creating with the same id and
//      command id is answered by the store's replay.
//   4. Update the conversation's `last_message_at`, `last_message_preview` and its empty customer
//      fields, and the lead's `channels`, `last_message_at`, `last_message_preview`,
//      `last_channel` (and its empty email and phone): a value only moves forward in time, so a
//      repeat changes nothing. A website visitor writes nothing of the lead record of a person
//      who is proven (`leadPeople`): the members find the chat by the unread count, in the
//      lead's timeline and in the conversation list.
//   5. Finish with the run's one `ctx.commit`: the thread's counters, `inbox_lead_state` (unread
//      + 1, the times), the row `stored` with `payload` cleared, the event
//      `inbox.message.stored` and the notification `inbox.message.received` (QINB.16, TINBS12)
//      for the conversation's assignee, else the lead's, when that member may read the
//      conversation now (`recipientAccess`, read before the change with no transaction open);
//      one per conversation and hour (`dedupeKey`). A message with attachments gets the job event
//      `job.inbox.media.fetch` in the same change (`mediaFetchEvent`, `media.ts`, TINB2S08b), so
//      its media are fetched once, after the record exists.
// Every write before step 5 uses `commitChange(ctx.db, …)`: the runner records an event-triggered
// run done at its first `ctx.commit`, so a retry after an earlier `ctx.commit` would stop there.
// TINB3S07 (QINB.48): a text message that consists of a stop word of the tenant's
// `settings.optOut` (read before step 5, defaults when none) opts its identity out in step 5's
// change, and a start word lifts it (`applyOptOutWord` of `handoff/opt-out.ts`), whatever the AI's
// feature key; the reply job answers the change once.
// A message Meta delivered on `standby` (another app, or Meta's own assistant, controls the
// conversation and ours may not send; `metaChannelGuard` of `messenger/guard.ts`) moves
// `handled_through_seq` with it when nothing else waits, so the AI makes no turn for it; it is
// stored, shown and notified like any other, and a later message of ours is answered with it in
// view. Decided here because the message's `metadata` is not kept after step 5.
// A message its adapter marked `automated` (an email whose From the receiving server calls forged;
// `inbox_messages.automated`) is stored, shown and notified like any other and makes no automatic
// turn: the gate of every turn reads the mark (`ai/reply/claim.ts`), and a person is told
// (`ai/reply/job.ts`). It opts nobody out or in, and a start word by
// email counts only from a proven sender. `inbox_messages.sender_proven` and `seq` are what
// `lead-scope.ts` judges the tools of a turn by.
// A merge of leads (`leads/merge.ts`, TINB4S04) may move the identity to another lead between the
// steps. The statements that run anyway read its lead again, and step 5 locks the identity and
// compares: moved, the change is rolled back and steps 3 to 5 run again for the lead it has now, with
// the conversation taken along when it was made for the merged one. So a message never ends on a
// merged lead, whichever step the merge came after; one nobody merged costs no statement more.
// Step 5 also queues the merge of a pair whose key both channels verified (step 2 found it).
// The lead's name (TINB4S08d). A name from an email that proves no sender is marked as not confirmed
// (`leads/unconfirmed.ts`) before the record has it, in step 2 when the message makes the lead; a
// proven sender's name takes its place in step 4, and step 5 takes the mark away. What the lead's mark
// says is read by a statement of step 2 that runs anyway.
// A blocked identity's message ends `skipped`; a closed conversation is never reopened (the
// message starts a new one); a stale binding fails the run with `inbox_binding_stale` and leaves
// the row `staged` for a later run. A tenant whose offer leaves out one of the three kinds of record
// keeps its messages `staged` too, without a failed run, and so does one whose limit of records
// leaves no room for what a message becomes (`limits/record-room.ts`). A record the steps rely on that a member
// deleted (a lead, a conversation) is detached from the operational rows and the message is
// assigned again.
import {
  commitChange,
  type Json,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, type JobResult, jobEvent } from '@erp/jobs';
import {
  ConflictError,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
  type ValuesPatch,
} from '@erp/records';
import { askForRecords, isRecordsFull, roomForRecords } from '../limits/record-room.ts';
import { INBOX_MESSAGE_RECEIVED } from '../notifications/kinds.ts';
import { notify } from '../notifications/notify.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { readAiSettings } from './ai/settings.ts';
import type { InboxBindings } from './binding.ts';
import { connectorTransport } from './channels/connector-transport.ts';
import {
  CHANNEL_KINDS,
  type ChannelAdapter,
  type ChannelContext,
  type ChannelKind,
  NormalizedInbound,
} from './channels/contract.ts';
import { channelAdapter } from './channels/registry.ts';
import { applyOptOutWord, optOutWordOf } from './handoff/opt-out.ts';
import { identityPeople, leadProof } from './lead-scope.ts';
import { INBOX_LEADS_MERGE_JOB, reasonOf, suggestMerge } from './leads/match.ts';
import {
  clearUnconfirmed,
  commitMark,
  isNameless,
  markedSql,
  markUnconfirmed,
  unconfirmedFields,
} from './leads/unconfirmed.ts';
import {
  isVerified,
  type LeadKey,
  leadLockKeys,
  lockAll,
  normalizeLeadKeys,
  provenKeys,
  resolveLead,
  UNPROVEN_KEY_CHANNELS,
} from './leads-resolve.ts';
import { mediaFetchEvent } from './media.ts';
import { metaChannelGuard } from './messenger/guard.ts';
import { inboxRecords } from './records.ts';
import { tenantFeatures } from './send/job.ts';
import { INBOX_MESSAGE_STAGED } from './stage.ts';
import { inboxText } from './text.ts';

export { INBOX_MESSAGE_STAGED };
export const INBOX_INGEST_JOB = 'inbox.ingest';
export const INBOX_MESSAGE_STORED = 'inbox.message.stored';

/** The most characters of a conversation's or a lead's `last_message_preview`. */
export const PREVIEW_MAX = 200;
/** The most characters of a subject taken from the first message's text. */
export const SUBJECT_FROM_TEXT_MAX = 80;
/** The most characters of a message record's `body` (the record store's `longText` limit). */
export const BODY_MAX = 20_000;
/** The most characters of a `text` field (the record store's limit). */
const TEXT_MAX = 500;
/** How long after the message a merge without a member starts, so its last steps are done. */
const MERGE_DELAY_MS = 30_000;
/** How often one run follows its identity to another lead before it is left to the retry. */
const MOVES_MAX = 5;

/**
 * The named test seam of this job: `afterStep`, when set, is called after steps 2, 3 and 4 have
 * written what they write, with the step and the message id. A test sets it to throw to cut a run
 * off there. Null outside tests.
 */
export const ingestHooks: { afterStep: ((step: 2 | 3 | 4, messageId: string) => unknown) | null } =
  { afterStep: null };

export interface IngestOptions {
  /** The record types of the tenant; default its published configuration (`inboxRecords`). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The clock of the notification's hour (`dedupeKey`); default the time now. */
  now?: () => Date;
  /** How long it waits for an earlier message of its sender; default `TURN_WAIT_MS`. */
  turnWaitMs?: number;
}

/** How long a message waits for an earlier one of its sender, and how often it looks. */
const TURN_WAIT_MS = 2_000;
const TURN_LOOK_MS = 50;
/** How many of the messages staged before it are looked at. */
const BEFORE_MAX = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A staged row of `tenant.inbox_messages` as step 1 reads it. */
interface StagedRow {
  messageId: string;
  channelId: string;
  state: string;
  commandId: string;
  receivedAt: string;
  payload: unknown;
  /** The adapter's mark: no automatic turn answers it (`stage.ts`). */
  automated: string | null;
  /** Of an email: whether its sender is proven (`stage.ts`). */
  senderProven: boolean | null;
  /** An earlier message of the same sender or thread is still staged (`waitForTurn`). */
  behind: boolean;
}

/** What step 2 assigned to the message. */
interface Assignment {
  blocked: boolean;
  identityId: string;
  leadId: string | null;
  conversationId: string | null;
  /** Set when this message's conversation is new (the command id of its create). */
  conversationCommandId: string | null;
  /** The merge suggestions this run wrote whose key the channels of both sides verify. */
  verifiedSuggestionIds: string[];
  /** Whether the message proves its sender: of an email, as step 5 stores it. */
  proven: boolean;
  /** Whether the lead's name is marked as not confirmed. */
  nameMarked: boolean;
}

/** A record the steps rely on is gone (a member deleted it): detach it and assign again. */
class RecordGone extends Error {
  constructor(
    readonly kind: 'lead' | 'conversation',
    readonly id: string,
  ) {
    super(`inbox.ingest: the ${kind} record is gone`);
    this.name = 'RecordGone';
  }
}

/** Where a merge moved what this run was storing: the lead of the message's identity now, and … */
interface Moved {
  leadId: string;
  /** … the lead its conversation belongs to now, when the record still names a merged one. */
  conversationLead: { from: string; to: string } | null;
}

/** Thrown inside step 5 to roll it back: a merge moved the message's identity or conversation. */
class LeadMoved extends Error {
  constructor(readonly moved: Moved) {
    super('inbox.ingest: a merge moved the lead');
    this.name = 'LeadMoved';
  }
}

/** Thrown inside a change to roll it back when the row is no longer `staged`. */
class NotStaged extends Error {
  constructor() {
    super('inbox.ingest: the message is not staged');
    this.name = 'NotStaged';
  }
}

/** The run was cut off between steps: nothing more is written; the retry goes on. */
class RunCutOff extends Error {
  readonly code = 'inbox_ingest_cut_off';
  constructor() {
    super('inbox.ingest: run cut off');
    this.name = 'RunCutOff';
  }
}

/** The handler of `inbox.ingest` for the event `inbox.message.staged`. */
export async function ingestStaged(
  ctx: JobContext,
  options: IngestOptions = {},
): Promise<JobResult> {
  const messageId = messageIdOf(ctx.event?.payload);
  if (!messageId) return;
  // A deleted record found on the way is detached and the message assigned again, at most twice.
  for (let round = 0; ; round++) {
    try {
      return await ingestOnce(ctx, messageId, options);
    } catch (error) {
      // The last room was taken between two records: the rest follows when there is some again.
      if (isRecordsFull(error)) return;
      if (!(error instanceof RecordGone) || round >= 2) throw error;
      await detachGone(ctx, messageId, error);
    }
  }
}

async function ingestOnce(
  ctx: JobContext,
  messageId: string,
  options: IngestOptions,
): Promise<JobResult> {
  // 1. The staged row, read again.
  const row = await readStaged(ctx.db, messageId);
  if (row?.state !== 'staged') return;
  const channel = await readChannel(ctx.db, row.channelId);
  if (!channel) return skip(ctx, messageId, 'inbox_channel_gone');
  const parsed = NormalizedInbound.safeParse(row.payload);
  if (!parsed.success) return skip(ctx, messageId, 'inbox_payload_invalid');
  // A stale or missing binding throws here (`inbox_binding_stale`, `inbox_not_bound`): the row
  // stays `staged`.
  const { store, bindings, offered } = await inboxRecords(ctx.tenantId, {
    requestId: ctx.idempotencyKey,
    ...(options.schemaOf ? { schemaOf: options.schemaOf } : {}),
  });
  // The offer has no conversations, messages or leads: the row stays `staged`, nothing is written
  // and nothing is tried again until it has them (`sweep.ts` then starts this job).
  if (!offered) return;
  // No room for another record: the same, until there is (`sweep.ts`). A message whose record was
  // saved before its run was cut off needs none and is finished.
  const saved = await store.get(bindings.inbox_message.typeId, messageId);
  if (!saved && !(await roomForRecords(ctx.tenantId))) return;
  // After what fails at once, so that messages which cannot be stored do not wait for each other.
  await waitForTurn(ctx, row, options.turnWaitMs ?? TURN_WAIT_MS);
  // A new identity's name from the provider, before step 2 and with no transaction open.
  const message = await withProfileName(ctx, channel, parsed.data);
  const keys = normalizeLeadKeys(channel.kind, provenKeys(channel.kind, message));
  const at = messageTime(message.sentAt, row.receivedAt);

  // 2. Ids first.
  checkCut(ctx);
  const assigned = await assignIds(ctx, row, channel, message, keys, bindings);
  if (!assigned) return;
  if (assigned.blocked) return skip(ctx, messageId, null);
  await ingestHooks.afterStep?.(2, messageId);
  const storing: Storing = {
    row,
    channel,
    message,
    keys,
    at,
    store,
    bindings,
    identityId: assigned.identityId,
    conversationId: assigned.conversationId as string,
    verifiedSuggestionIds: assigned.verifiedSuggestionIds,
    proven: assigned.proven,
    nameMarked: assigned.nameMarked,
  };
  let to: Moved = { leadId: assigned.leadId as string, conversationLead: null };
  for (let moves = 0; ; moves++) {
    const moved = await storeUnder(ctx, storing, to, options);
    if (!moved) return;
    if (moves >= MOVES_MAX) throw new LeadMoved(moved);
    to = moved;
    storing.nameMarked = await isNameMarked(ctx.db, to.leadId, bindings.lead.fields.name);
  }
}

/** What steps 3 to 5 store, read and assigned before them. */
interface Storing {
  row: StagedRow;
  channel: IngestChannel;
  message: NormalizedInbound;
  keys: readonly LeadKey[];
  at: string;
  store: RecordStore;
  bindings: InboxBindings;
  identityId: string;
  conversationId: string;
  verifiedSuggestionIds: readonly string[];
  proven: boolean;
  /** Of the lead these steps write. */
  nameMarked: boolean;
}

/**
 * Steps 3 to 5 for the lead `to` names. Null when the message is stored (or was already), or when
 * there is no room for the records it becomes and it stays as it arrived; where a
 * merge moved it meanwhile otherwise: step 5 wrote nothing then, and these steps run again.
 */
async function storeUnder(
  ctx: JobContext,
  storing: Storing,
  to: Moved,
  options: IngestOptions,
): Promise<Moved | null> {
  const { row, channel, message, keys, at, store, bindings, identityId, conversationId } = storing;
  const { messageId } = row;
  let { leadId } = to;

  // 3. The records, each with its stored id and its own command id: all that are missing, or none
  // while there is no room for them all.
  checkCut(ctx);
  const wanted = [
    [bindings.lead.typeId, leadId],
    [bindings.inbox_conversation.typeId, conversationId],
    [bindings.inbox_message.typeId, messageId],
  ] as const;
  const there = await Promise.all(wanted.map(([typeId, id]) => store.get(typeId, id)));
  const missing = there.filter((record) => record === null).length;
  if (missing > 0 && !(await roomForRecords(ctx.tenantId, missing))) return null;
  await ensureLead(ctx.db, store, bindings, leadId);
  await ensureConversation(ctx.db, store, bindings, conversationId);
  const b = bindings.inbox_message;
  if (!(await store.get(b.typeId, messageId))) {
    await createOnce(ctx.tenantId, store, b.typeId, {
      id: messageId,
      commandId: row.commandId,
      values: messageValues(bindings, conversationId, message, at),
    });
  }
  await ingestHooks.afterStep?.(3, messageId);

  // 4. The conversation's and the lead's latest message and empty fields.
  checkCut(ctx);
  const preview = cut(oneLine(bodyOf(message) ?? ''), PREVIEW_MAX);
  const storedLead = await updateConversation(
    store,
    bindings,
    conversationId,
    message,
    keys,
    at,
    preview,
    to.conversationLead,
  );
  // What a website visitor typed or wrote is nothing of a proven person's record (`leadPeople`),
  // and an email or phone they typed is the contact of a lead only while they are alone on it:
  // anything that writes to the lead's address would reach the visitor. The members see it on the
  // conversation.
  const people = UNPROVEN_KEY_CHANNELS.includes(channel.kind)
    ? await identityPeople(ctx.db, identityId)
    : null;
  leadId = people?.leadId ?? leadId;
  let nameConfirmed = false;
  if (!people?.proven) {
    const fill = people && people.identities > 1 ? [] : keys;
    const nameField = bindings.lead.fields.name;
    const naming: Naming = {
      // An email that proved no sender names nobody on the lead of a verified person (`leadProof`);
      // elsewhere its name is marked before the record has it.
      mayFill: async () => {
        if (storing.proven || channel.kind !== 'email') return true;
        if ((await leadProof(ctx.db, leadId)).verified) return false;
        if (!storing.nameMarked) {
          const lead = { id: leadId, typeId: bindings.lead.typeId };
          await commitMark(ctx.db, ctx.actor, lead, nameField);
          storing.nameMarked = true;
        }
        return true;
      },
      confirms: async (lead) =>
        storing.proven &&
        storing.nameMarked &&
        (isNameless(lead.values[nameField]) ||
          (await unconfirmedFields(ctx.db, store, lead, { name: nameField })).has(nameField)),
    };
    nameConfirmed = await updateLead(
      store,
      bindings,
      leadId,
      channel.kind,
      message,
      fill,
      at,
      preview,
      naming,
    );
  }
  await ingestHooks.afterStep?.(4, messageId);

  // Who hears about it: read before step 5, with no transaction open.
  const notice = await receivedNotice(
    ctx,
    store,
    bindings,
    conversationId,
    leadId,
    (options.now ?? (() => new Date()))(),
  );

  // The opt-out word the message consists of, if any (read before step 5). A message its adapter
  // marked (`automated`: a forged sender) says nothing for the person whose address it bears.
  const word =
    message.kind === 'text' && row.automated === null
      ? optOutWordOf(message.text, (await readAiSettings(ctx.db)).settings.optOut)
      : null;

  // 5. The run's one `ctx.commit`.
  checkCut(ctx);
  const media = mediaFetchEvent(messageId, message.attachments);
  // Another app controls the conversation (Meta's `standby`): not the AI's to answer.
  const guarded =
    metaChannelGuard({ channel: channel.kind, pending: [message], ignoreStoryReplies: false }) !==
    null;
  return finish(
    ctx,
    messageId,
    conversationId,
    { identityId, leadId, conversationLead: storedLead },
    bindings.lead.typeId,
    at,
    notice,
    word,
    media,
    guarded,
    { externalId: message.sender.externalId, email: channel.kind === 'email' },
    storing.verifiedSuggestionIds,
    nameConfirmed ? bindings.lead.fields.name : null,
  );
}

/** The member to notify of a received message, and the key that keeps it to one an hour. */
interface ReceivedNotice {
  userId: string;
  typeId: string;
  dedupeKey: string;
}

/** The `dedupeKey` of `inbox.message.received`: one per conversation and UTC hour. */
export function receivedDedupeKey(conversationId: string, at: Date): string {
  return `${INBOX_MESSAGE_RECEIVED.key}:${conversationId}:${at.toISOString().slice(0, 13)}`;
}

/**
 * The conversation's assignee, else its lead's; null when there is none, they are not a member
 * of the tenant now, or their own store does not answer the conversation (they may not read it).
 */
async function receivedNotice(
  ctx: JobContext,
  store: RecordStore,
  bindings: InboxBindings,
  conversationId: string,
  leadId: string,
  now: Date,
): Promise<ReceivedNotice | null> {
  const conversation = bindings.inbox_conversation;
  const row = await store.get(conversation.typeId, conversationId);
  let userId = userOf(row?.values[conversation.fields.assignee]);
  if (userId === null) {
    const lead = await store.get(bindings.lead.typeId, leadId);
    userId = userOf(lead?.values[bindings.lead.fields.assignee]);
  }
  if (userId === null) return null;
  const recipient = await recipientAccess(ctx.db, ctx.tenantId, userId, ctx.actor.requestId);
  if (!recipient) return null;
  const readable = await recipient.store.getMany(conversation.typeId, [conversationId]);
  if (readable.length === 0) return null;
  return { userId, typeId: conversation.typeId, dedupeKey: receivedDedupeKey(conversationId, now) };
}

/** A user field's value as a user id, or null. */
function userOf(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value.toLowerCase()) ? value.toLowerCase() : null;
}

function checkCut(ctx: JobContext): void {
  if (ctx.signal.aborted) throw new RunCutOff();
}

/** The message id the event names; null when it names none. */
function messageIdOf(payload: Json | undefined): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const id = (payload as Record<string, Json>).messageId;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

async function readStaged(db: TenantDb, messageId: string): Promise<StagedRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<{
      message_id: string;
      channel_id: string;
      state: string;
      command_id: string;
      received_at: string;
      payload: unknown;
      automated: string | null;
      sender_proven: boolean | null;
      behind: boolean;
    }>(
      `select m.message_id, m.channel_id, m.state, m.command_id, m.automated, m.sender_proven,
              to_json(coalesce(m.received_at, m.created_at)) #>> '{}' as received_at, m.payload,
              exists (
                select 1 from (
                  select e.channel_id, e.direction, e.state, e.created_at, e.payload
                    from tenant.inbox_messages e
                   where e.tenant_id = $1::uuid and e.message_id < $2::uuid
                   order by e.message_id desc limit ${BEFORE_MAX}) e
                 where e.state = 'staged' and e.direction = 'in' and m.state = 'staged'
                   and e.channel_id = m.channel_id
                   and e.created_at > m.created_at - interval '1 day'
                   and (e.payload #>> '{sender,externalId}' = m.payload #>> '{sender,externalId}'
                     or e.payload ->> 'externalThreadId' = m.payload ->> 'externalThreadId')
              ) as behind
         from tenant.inbox_messages m
        where m.tenant_id = $1::uuid and m.message_id = $2::uuid and m.direction = 'in'`,
      [tx.tenantId, messageId],
    ),
  );
  if (!row) return null;
  return {
    messageId: row.message_id,
    channelId: row.channel_id,
    state: row.state,
    commandId: row.command_id,
    receivedAt: row.received_at,
    payload: row.payload,
    automated: row.automated,
    senderProven: row.sender_proven,
    behind: row.behind,
  };
}

/**
 * Waits while an earlier message of the same sender or thread is still being taken in. The wait has
 * an end, because the earlier one may be slow, waiting for its retry or failed for good: then this
 * one goes ahead, as it did before, rather than hold up what the customer wrote, and the locks of
 * step 2 keep the two apart. Only the messages staged just before it are looked at: those whose runs
 * can be at work beside this one. They may be hours older, when the worker was away.
 */
async function waitForTurn(ctx: JobContext, row: StagedRow, waitMs: number): Promise<void> {
  const until = performance.now() + waitMs;
  let behind = row.behind;
  while (behind && !ctx.signal.aborted && performance.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, TURN_LOOK_MS));
    behind = (await readStaged(ctx.db, row.messageId))?.behind ?? false;
  }
}

/** The channel of a staged message, as the ingest reads it. */
interface IngestChannel {
  id: string;
  kind: ChannelKind;
  externalId: string;
  /** The connection the channel calls its provider through; null for one without. */
  connectionId: string | null;
  settings: unknown;
}

async function readChannel(db: TenantDb, channelId: string): Promise<IngestChannel | null> {
  const [row] = await db.read((tx) =>
    tx.query<{
      kind: string;
      external_id: string;
      connection_id: string | null;
      settings: unknown;
    }>(
      `select kind, external_id, connection_id, settings from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channelId],
    ),
  );
  if (!row || !(CHANNEL_KINDS as readonly string[]).includes(row.kind)) return null;
  return {
    id: channelId,
    kind: row.kind as ChannelKind,
    externalId: row.external_id,
    connectionId: row.connection_id,
    settings: row.settings,
  };
}

/** The registered adapter of `kind` when it can name a person; null otherwise. */
function profileAdapter(kind: ChannelKind): Required<Pick<ChannelAdapter, 'profileName'>> | null {
  let adapter: ChannelAdapter;
  try {
    adapter = channelAdapter(kind);
  } catch {
    return null;
  }
  const profileName = adapter.profileName?.bind(adapter);
  return profileName ? { profileName } : null;
}

/**
 * The message with the person's name at the provider (the adapter's `profileName`, QINB.35;
 * TINB2S05), for a message without a name from a new identity of a channel with a connection.
 * Runs before step 2 with no transaction open: one read, then at most one call through the
 * channel's connection. A failure, a refusal or no name leaves the message as it was: the name
 * stays empty, nothing is retried and the ingest goes on.
 */
async function withProfileName(
  ctx: JobContext,
  channel: IngestChannel,
  message: NormalizedInbound,
): Promise<NormalizedInbound> {
  if (message.sender.displayName !== null || channel.connectionId === null) return message;
  const adapter = profileAdapter(channel.kind);
  if (adapter === null) return message;
  const [known] = await ctx.db.read((tx) =>
    tx.query(
      `select 1 from tenant.inbox_identities
        where tenant_id = $1::uuid and channel_id = $2::uuid and external_id = $3`,
      [tx.tenantId, channel.id, message.sender.externalId],
    ),
  );
  if (known) return message;
  let name: string | null;
  try {
    const context: ChannelContext = {
      channelId: channel.id,
      tenantId: ctx.tenantId,
      kind: channel.kind,
      externalId: channel.externalId,
      credentials: connectorTransport(ctx.db, ctx.actor, {
        connectionId: channel.connectionId,
        features: await tenantFeatures(ctx.tenantId),
      }),
      settings: channel.settings,
    };
    name = await adapter.profileName(context, message.sender.externalId);
  } catch {
    return message;
  }
  if (name === null || name.trim().length === 0) return message;
  return { ...message, sender: { ...message.sender, displayName: name } };
}

/** The message's time: when the customer sent it, never later than when it was received. */
function messageTime(sentAt: string, receivedAt: string): string {
  const sent = Date.parse(sentAt);
  const received = Date.parse(receivedAt);
  if (Number.isNaN(received)) return new Date(sent).toISOString();
  return new Date(Number.isNaN(sent) ? received : Math.min(sent, received)).toISOString();
}

/** Step 2: identity, lead and thread, in one change under the advisory locks. */
async function assignIds(
  ctx: JobContext,
  row: StagedRow,
  channel: { id: string; kind: ChannelKind },
  message: NormalizedInbound,
  keys: readonly LeadKey[],
  bindings: InboxBindings,
): Promise<Assignment | null> {
  const tenantId = ctx.tenantId;
  const externalId = message.sender.externalId;
  const threadKey = message.externalThreadId;
  const byEmail = channel.kind === 'email';
  const nameField = bindings.lead.fields.name;
  const displayName = displayNameOf(message);
  let candidates = 0;
  let newLead = false;
  let mergeSuggestions = 0;
  try {
    return await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.message.assign',
      object: { kind: 'inbox_message', id: row.messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<Assignment> => {
        await lockAll(tx, [
          ...leadLockKeys(tenantId, keys),
          `inbox.identity:${tenantId}:${channel.id}:${externalId}`,
          ...(threadKey ? [`inbox.thread:${tenantId}:${channel.id}:${threadKey}`] : []),
        ]);
        const [staged] = await tx.query<{
          state: string;
          conversation_id: string;
          conversation_command_id: string | null;
          sender_proven: boolean | null;
        }>(
          `select state, conversation_id, conversation_command_id, sender_proven
             from tenant.inbox_messages
            where tenant_id = $1::uuid and message_id = $2::uuid for update`,
          [tx.tenantId, row.messageId],
        );
        if (staged?.state !== 'staged') throw new NotStaged();

        // Assigned by an earlier run: its thread row exists. The lead is that of the message's
        // own identity (the one the earlier run resolved), not of the thread's: an email thread
        // that another sender started is not this sender's lead.
        const [thread] = await tx.query<{ identity_id: string }>(
          `select identity_id from tenant.inbox_threads
            where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          [tx.tenantId, staged.conversation_id],
        );
        if (thread) {
          const [identity] = await tx.query<{
            id: string;
            lead_id: string | null;
            name_marked: boolean;
          }>(
            `select i.id, i.lead_id, ${markedSql('$1::uuid', 'i.lead_id', '$4')} as name_marked
               from tenant.inbox_identities i
              where i.tenant_id = $1::uuid and i.channel_id = $2::uuid and i.external_id = $3`,
            [tx.tenantId, channel.id, externalId, nameField],
          );
          if (identity?.lead_id) {
            return {
              blocked: false,
              identityId: identity.id,
              leadId: identity.lead_id,
              conversationId: staged.conversation_id,
              conversationCommandId: staged.conversation_command_id,
              verifiedSuggestionIds: [],
              proven: provesSender(channel.kind, staged, thread.identity_id === identity.id),
              nameMarked: identity.name_marked,
            };
          }
        }
        // A thread whose identity lost its lead (a deleted lead was detached) is assigned anew,
        // with a new placeholder: the old one names that thread already.
        const placeholder = thread ? newId() : staged.conversation_id;

        // The identity, found or written (the source's `upsertContact`): a newer display name
        // replaces the old one, but one of an email that proves no sender only names an identity it
        // makes; a phone or address is filled only when none is known.
        const [identity] = await tx.query<{
          id: string;
          lead_id: string | null;
          display_name: string | null;
          blocked: boolean;
        }>(
          `insert into tenant.inbox_identities
             (tenant_id, id, channel_id, external_id, display_name, phone, email, channel_kind)
           values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8)
           on conflict (tenant_id, channel_id, external_id) do update
             set last_seen_at = now(),
                 display_name = case when $9::boolean
                   then coalesce(excluded.display_name, tenant.inbox_identities.display_name)
                   else tenant.inbox_identities.display_name end,
                 phone = coalesce(tenant.inbox_identities.phone, excluded.phone),
                 email = coalesce(tenant.inbox_identities.email, excluded.email),
                 channel_kind = excluded.channel_kind
           returning id, lead_id, display_name, blocked`,
          [
            tx.tenantId,
            newId(),
            channel.id,
            externalId,
            displayName,
            keys.find((k) => k.kind === 'phone')?.value ?? null,
            keys.find((k) => k.kind === 'email')?.value ?? null,
            channel.kind,
            !byEmail || staged.sender_proven === true,
          ],
        );
        if (!identity) throw new Error('inbox.ingest: the identity could not be written');
        if (identity.blocked) {
          return {
            blocked: true,
            identityId: identity.id,
            leadId: null,
            conversationId: null,
            conversationCommandId: null,
            verifiedSuggestionIds: [],
            proven: false,
            nameMarked: false,
          };
        }

        // The lead (design 13 L2).
        const lead = await resolveLead(
          tx,
          channel,
          { id: identity.id, leadId: identity.lead_id },
          keys,
        );
        candidates = lead.candidates;
        newLead = lead.created;

        // The open thread (the source's `upsertConversation`); a closed one is never reopened.
        let conversationId: string | null = null;
        let external: string | null = null;
        let threadOf = identity.id;
        if (threadKey) {
          const [byKey] = await tx.query<{
            conversation_id: string;
            state: string;
            identity_id: string;
          }>(
            `select conversation_id, state, identity_id from tenant.inbox_threads
              where tenant_id = $1::uuid and channel_id = $2::uuid and external_thread_id = $3`,
            [tx.tenantId, channel.id, threadKey],
          );
          if (byKey?.state === 'open') {
            conversationId = byKey.conversation_id;
            threadOf = byKey.identity_id;
          }
          // A closed thread keeps its key; the new conversation is the identity's keyless one.
          else if (!byKey) external = threadKey;
        }
        if (conversationId === null && external === null) {
          const [open] = await tx.query<{ conversation_id: string }>(
            `select conversation_id from tenant.inbox_threads
              where tenant_id = $1::uuid and channel_id = $2::uuid and identity_id = $3::uuid
                and state = 'open' and external_thread_id is null`,
            [tx.tenantId, channel.id, identity.id],
          );
          if (open) conversationId = open.conversation_id;
        }
        let conversationCommandId: string | null = null;
        if (conversationId === null) {
          const inserted = await tx.query(
            `insert into tenant.inbox_threads
               (tenant_id, conversation_id, type_id, channel_id, identity_id, external_thread_id)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6)
             on conflict do nothing
             returning conversation_id`,
            [
              tx.tenantId,
              placeholder,
              bindings.inbox_conversation.typeId,
              channel.id,
              identity.id,
              external,
            ],
          );
          // The locks make a race impossible; should one happen, the retry assigns again.
          if (inserted.length === 0)
            throw new Error('inbox.ingest: the thread could not be written');
          conversationId = placeholder;
          conversationCommandId = newId();
        }

        // The new lead's record gets the identity's name (`ensureLead`), which is confirmed only when
        // this message proves its sender and says it.
        const proven = provesSender(channel.kind, staged, threadOf === identity.id);
        const named = identity.display_name;
        if (lead.created && byEmail && named !== null && !(proven && named === displayName)) {
          await markUnconfirmed(tx, { id: lead.leadId, typeId: lead.leadTypeId }, nameField);
        }

        // The other leads with one of the keys (design 13 L5). What this email proves is judged as
        // step 5 stores it: of its sender, in a thread of their own.
        const verifiedSuggestionIds: string[] = [];
        const proves =
          !lead.others.some((other) => other.verified) ||
          (staged.sender_proven === true && threadOf === identity.id) ||
          (await isVerified(tx, identity.id));
        for (const found of lead.others) {
          const other = { ...found, verified: found.verified && proves };
          const id = await suggestMerge(tx, {
            leadId: lead.leadId,
            otherLeadId: other.leadId,
            reason: reasonOf(other),
            keyKind: other.keyKind,
          });
          if (!id) continue;
          mergeSuggestions += 1;
          if (other.verified) verifiedSuggestionIds.push(id);
        }
        const [assigned] = await tx.query<{ name_marked: boolean }>(
          `update tenant.inbox_messages
              set conversation_id = $3::uuid, conversation_command_id = $4::uuid,
                  type_id = $5::uuid, updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid
            returning ${markedSql('$1::uuid', '$6::uuid', '$7')} as name_marked`,
          [
            tx.tenantId,
            row.messageId,
            conversationId,
            conversationCommandId,
            bindings.inbox_message.typeId,
            lead.leadId,
            nameField,
          ],
        );
        return {
          blocked: false,
          identityId: identity.id,
          leadId: lead.leadId,
          conversationId,
          conversationCommandId,
          verifiedSuggestionIds,
          proven,
          nameMarked: assigned?.name_marked === true,
        };
      },
      audit: (a) => ({
        identityId: a.identityId,
        leadId: a.leadId,
        conversationId: a.conversationId,
        newLead,
        newConversation: a.conversationCommandId !== null,
        leadCandidates: candidates,
        mergeSuggestions,
      }),
      events: (a) => [
        {
          topic: 'inbox.message.assigned',
          payload: { messageId: row.messageId, conversationId: a.conversationId },
        },
      ],
    });
  } catch (error) {
    if (error instanceof NotStaged) return null;
    throw error;
  }
}

/**
 * Whether a message proves who sent it: on email as step 5 stores it, by a proven sender in a thread
 * that is `theirs`; the visitor of a website chat only types who they are.
 */
const provesSender = (
  kind: ChannelKind,
  staged: { sender_proven: boolean | null },
  theirs: boolean,
): boolean =>
  kind === 'email'
    ? staged.sender_proven === true && theirs
    : !UNPROVEN_KEY_CHANNELS.includes(kind);

/** Whether the name of the lead `leadId` is marked as not confirmed (`leads/unconfirmed.ts`). */
async function isNameMarked(db: TenantDb, leadId: string, fieldId: string): Promise<boolean> {
  const [row] = await db.read((tx) =>
    tx.query<{ marked: boolean }>(`select ${markedSql('$1::uuid', '$2::uuid', '$3')} as marked`, [
      tx.tenantId,
      leadId,
      fieldId,
    ]),
  );
  return row?.marked === true;
}

/** Ends a message without records (`skipped`): a blocked identity, a channel gone, a bad payload. */
async function skip(ctx: JobContext, messageId: string, errorCode: string | null): Promise<void> {
  try {
    await ctx.commit({
      actor: ctx.actor,
      action: 'inbox.message.skip',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const updated = await tx.query(
          `update tenant.inbox_messages
              set state = 'skipped', payload = null, error_code = $3, updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid and state = 'staged'
            returning message_id`,
          [tx.tenantId, messageId, errorCode],
        );
        if (updated.length === 0) throw new NotStaged();
      },
      audit: () => ({ errorCode }),
      events: () => [{ topic: 'inbox.message.skipped', payload: { messageId } }],
    });
  } catch (error) {
    if (!(error instanceof NotStaged)) throw error;
  }
}

/** Whose message steps 3 and 4 stored: the identity, its lead then, and the conversation's lead. */
interface StoredUnder {
  identityId: string;
  leadId: string;
  conversationLead: string | null;
}

/**
 * Step 5: the thread, the lead's state and the row `stored`, with the event, in `ctx.commit`. When a
 * merge moved the identity or the conversation since they were read, nothing is written and the
 * answer says where to.
 */
async function finish(
  ctx: JobContext,
  messageId: string,
  conversationId: string,
  under: StoredUnder,
  leadTypeId: string,
  at: string,
  notice: ReceivedNotice | null,
  word: 'stop' | 'start' | null,
  media: OutboxEvent | null,
  guarded: boolean,
  sender: { externalId: string; email: boolean },
  verifiedSuggestionIds: readonly string[],
  /** The lead's name field, when this message confirmed the name that was marked. */
  confirmedName: string | null,
): Promise<Moved | null> {
  const { identityId, leadId } = under;
  try {
    await ctx.commit({
      actor: ctx.actor,
      action: 'inbox.message.store',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const updated = await tx.query(
          `update tenant.inbox_messages
              set state = 'stored', payload = null, updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid and state = 'staged'
            returning message_id`,
          [tx.tenantId, messageId],
        );
        if (updated.length === 0) throw new NotStaged();
        await tx.query(
          `update tenant.inbox_threads
              set message_seq = message_seq + 1,
                  handled_through_seq = case when $4::boolean and handled_through_seq = message_seq
                                             then message_seq + 1 else handled_through_seq end,
                  last_inbound_at = greatest(last_inbound_at, $3::timestamptz),
                  last_message_at = greatest(last_message_at, $3::timestamptz),
                  updated_at = now()
            where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          [tx.tenantId, conversationId, at, guarded],
        );
        // The message's place in the thread. A proven sender proves nothing for the person of the
        // thread when somebody else wrote into it (an email names the thread by a Message-ID), which
        // `other_sender` says of a mail nobody proved too (`strangerMailSql`).
        const [placed] = await tx.query<{ sender_proven: boolean | null }>(
          `update tenant.inbox_messages m
              set seq = t.message_seq,
                  sender_proven = case when m.sender_proven
                                       then coalesce(i.external_id = $4, false)
                                       else m.sender_proven end,
                  other_sender = case when $5::boolean then i.external_id is distinct from $4 end
             from tenant.inbox_threads t
             left join tenant.inbox_identities i
               on i.tenant_id = t.tenant_id and i.id = t.identity_id
            where m.tenant_id = $1::uuid and m.message_id = $2::uuid
              and t.tenant_id = $1::uuid and t.conversation_id = $3::uuid
            returning m.sender_proven`,
          [tx.tenantId, messageId, conversationId, sender.externalId, sender.email],
        );
        // The identity's row is held until this change ends: a merge moved it before, and then its lead
        // is no longer the one written here, or it does so after, and finds all that was written.
        const counted = await tx.query(
          `with own as materialized (
             select lead_id from tenant.inbox_identities
              where tenant_id = $1::uuid and id = $5::uuid for no key update)
           insert into tenant.inbox_lead_state
             (tenant_id, lead_id, type_id, unread_count, last_inbound_at, last_message_at)
           select $1::uuid, own.lead_id, $3::uuid, 1, $4::timestamptz, $4::timestamptz
             from own where own.lead_id = $2::uuid
           on conflict (tenant_id, lead_id) do update
             set unread_count = tenant.inbox_lead_state.unread_count + 1,
                 last_inbound_at = greatest(tenant.inbox_lead_state.last_inbound_at, excluded.last_inbound_at),
                 last_message_at = greatest(tenant.inbox_lead_state.last_message_at, excluded.last_message_at),
                 updated_at = now()
           returning lead_id`,
          [tx.tenantId, leadId, leadTypeId, at, identityId],
        );
        if (counted.length === 0 || (under.conversationLead ?? leadId) !== leadId) {
          const moved = await movedOf(tx, under);
          if (moved) throw new LeadMoved(moved);
        }
        if (confirmedName) await clearUnconfirmed(tx, leadId, [confirmedName]);
        if (notice) {
          await notify(tx, {
            kind: INBOX_MESSAGE_RECEIVED.key,
            userIds: [notice.userId],
            typeId: notice.typeId,
            recordId: conversationId,
            subject: { conversationId, messageId },
            dedupeKey: notice.dedupeKey,
          });
        }
        // The identity's own message opts it out or back in (after `message_seq` moved). By email
        // anybody may silence us, but only the person, proven, lets us write to them again.
        const refused = word === 'start' && sender.email && placed?.sender_proven !== true;
        return word && !refused ? await applyOptOutWord(tx, conversationId, word) : null;
      },
      audit: (optOut): Json => ({
        conversationId,
        leadId,
        ...(optOut ? { optOut: optOut.change.answer } : {}),
        ...(verifiedSuggestionIds.length > 0
          ? { mergeSuggestionIds: [...verifiedSuggestionIds] }
          : {}),
      }),
      events: (optOut) => [
        {
          topic: INBOX_MESSAGE_STORED,
          payload: { conversationId, messageId, direction: 'in', author: 'customer' },
        },
        ...(media ? [media] : []),
        ...(optOut?.events ?? []),
        ...verifiedSuggestionIds.map((suggestionId) =>
          jobEvent(
            INBOX_LEADS_MERGE_JOB,
            { suggestionId },
            { runAt: new Date(Date.now() + MERGE_DELAY_MS) },
          ),
        ),
      ],
    });
  } catch (error) {
    if (error instanceof LeadMoved) return error.moved;
    if (!(error instanceof NotStaged)) throw error;
  }
  return null;
}

/**
 * Where the message belongs now: the identity's lead, and, when the conversation record names a lead
 * that was merged, the one that lead was merged into. Its identities have moved then (the cursor
 * holds `proven` from step 2 of the merge on); before that the merge itself takes the conversation
 * along. A conversation a member gave another lead so follows that lead, never the message's sender.
 * Null when nothing moved.
 */
async function movedOf(tx: TenantWriteTx, under: StoredUnder): Promise<Moved | null> {
  const [now] = await tx.query<{ lead_id: string | null; into: string | null }>(
    `select i.lead_id,
            (select m.keep_lead_id from tenant.inbox_merge_suggestions m
              where m.tenant_id = $1::uuid
                and (m.state = 'merged'
                     or m.state = 'merging' and m.merge_cursor -> 'proven' is not null)
                and (m.lead_id = $3::uuid or m.other_lead_id = $3::uuid)
                and m.keep_lead_id <> $3::uuid
              order by m.id limit 1) as into
       from tenant.inbox_identities i
      where i.tenant_id = $1::uuid and i.id = $2::uuid`,
    [tx.tenantId, under.identityId, under.conversationLead],
  );
  // An identity whose lead a member deleted: the next run finds the record gone (`RecordGone`).
  const leadId = now?.lead_id ?? under.leadId;
  const from = under.conversationLead;
  const conversationLead = from && now?.into ? { from, to: now.into } : null;
  return leadId === under.leadId && !conversationLead ? null : { leadId, conversationLead };
}

/**
 * Detaches a deleted record from the operational rows so the message is assigned again: a gone
 * conversation's thread is closed; a gone lead is taken off its identities and keys, its state
 * row deleted and the open threads of those identities closed. The staged row gets a new
 * placeholder conversation id, so step 2 runs again.
 */
async function detachGone(ctx: JobContext, messageId: string, gone: RecordGone): Promise<void> {
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'inbox.message.reassign',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const t = tx.tenantId;
      if (gone.kind === 'conversation') {
        await tx.query(
          `update tenant.inbox_threads set state = 'closed', updated_at = now()
            where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          [t, gone.id],
        );
      } else {
        await tx.query(
          `update tenant.inbox_threads set state = 'closed', updated_at = now()
            where tenant_id = $1::uuid and state = 'open'
              and identity_id in (select id from tenant.inbox_identities
                                   where tenant_id = $1::uuid and lead_id = $2::uuid)`,
          [t, gone.id],
        );
        await tx.query(
          `update tenant.inbox_identities
              set lead_id = null, lead_type_id = null, lead_command_id = null
            where tenant_id = $1::uuid and lead_id = $2::uuid`,
          [t, gone.id],
        );
        await tx.query(
          `update tenant.inbox_identity_keys set lead_id = null
            where tenant_id = $1::uuid and lead_id = $2::uuid`,
          [t, gone.id],
        );
        await tx.query(
          'delete from tenant.inbox_lead_state where tenant_id = $1::uuid and lead_id = $2::uuid',
          [t, gone.id],
        );
      }
      await tx.query(
        `update tenant.inbox_messages
            set conversation_id = $3::uuid, conversation_command_id = null, updated_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid and state = 'staged'`,
        [t, messageId, newId()],
      );
    },
    audit: () => ({ gone: gone.kind, id: gone.id }),
    events: () => [{ topic: 'inbox.message.reassigned', payload: { messageId } }],
  });
}

/**
 * Creates a record with its stored id and command id. When the create fails and the record exists
 * (a parallel ingest made it), that is success; when its id is taken by a deleted record (or the
 * replay of its command finds the record deleted), the record is gone. Asks `records.count` first.
 */
async function createOnce(
  tenantId: string,
  store: RecordStore,
  typeId: string,
  input: { id: string; commandId: string; values: Record<string, unknown> },
  gone?: RecordGone,
): Promise<void> {
  try {
    await askForRecords(tenantId, input.commandId);
    await store.create(typeId, { ...input, values: input.values as ValuesPatch });
  } catch (error) {
    if (await store.get(typeId, input.id)) return;
    // A deleted record keeps its id (`id_taken`), and the replay of its command finds nothing.
    const takenByDeleted =
      (error instanceof ValidationError &&
        error.issues.some((i) => i.path === 'id' && i.code === 'id_taken')) ||
      error instanceof NotFoundError;
    if (gone && takenByDeleted) throw gone;
    throw error;
  }
}

/**
 * The lead record exists: made by the identity whose `lead_command_id` made the lead id, with
 * that identity's name, channel and channel keys (never one found in a conversation), so whichever
 * ingest creates it creates the same.
 */
async function ensureLead(
  db: TenantDb,
  store: RecordStore,
  bindings: InboxBindings,
  leadId: string,
): Promise<void> {
  const b = bindings.lead;
  if (await store.get(b.typeId, leadId)) return;
  const seed = await db.read(async (tx) => {
    const [identity] = await tx.query<{
      id: string;
      display_name: string | null;
      lead_command_id: string;
      kind: string;
    }>(
      `select i.id, i.display_name, i.lead_command_id, c.kind
         from tenant.inbox_identities i
         join tenant.inbox_channels c on c.tenant_id = i.tenant_id and c.id = i.channel_id
        where i.tenant_id = $1::uuid and i.lead_id = $2::uuid and i.lead_command_id is not null
        order by i.first_seen_at, i.id
        limit 1`,
      [tx.tenantId, leadId],
    );
    if (!identity) return null;
    const keys = await tx.query<{ kind: string; value: string }>(
      `select kind, value from tenant.inbox_identity_keys
        where tenant_id = $1::uuid and identity_id = $2::uuid and source = 'channel'
        order by kind, value`,
      [tx.tenantId, identity.id],
    );
    return { identity, keys };
  });
  if (!seed) {
    if (await store.get(b.typeId, leadId)) return;
    throw new RecordGone('lead', leadId);
  }
  const values: Record<string, unknown> = {
    [b.fields.name]: leadName(seed.identity.display_name),
    [b.fields.channels]: [seed.identity.kind],
  };
  const email = seed.keys.find((k) => k.kind === 'email')?.value;
  const phone = seed.keys.find((k) => k.kind === 'phone')?.value;
  if (email) values[b.fields.email] = email;
  if (phone) values[b.fields.phone] = phone;
  await createOnce(
    db.tenantId,
    store,
    b.typeId,
    { id: leadId, commandId: seed.identity.lead_command_id, values },
    new RecordGone('lead', leadId),
  );
}

/**
 * The conversation record exists: made from the staged row whose `conversation_command_id` made
 * the thread (its subject and customer), with the lead of the thread's identity.
 */
async function ensureConversation(
  db: TenantDb,
  store: RecordStore,
  bindings: InboxBindings,
  conversationId: string,
): Promise<void> {
  const b = bindings.inbox_conversation;
  if (await store.get(b.typeId, conversationId)) return;
  const [seed] = await db.read((tx) =>
    tx.query<{
      conversation_command_id: string;
      payload: unknown;
      kind: string;
      lead_id: string | null;
    }>(
      `select m.conversation_command_id, m.payload, c.kind, i.lead_id
         from tenant.inbox_messages m
         join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
         join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
         join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where m.tenant_id = $1::uuid and m.conversation_id = $2::uuid and m.direction = 'in'
          and m.conversation_command_id is not null
        order by m.created_at, m.message_id
        limit 1`,
      [tx.tenantId, conversationId],
    ),
  );
  const first = seed ? NormalizedInbound.safeParse(seed.payload) : null;
  if (!seed?.lead_id || !first?.success) {
    if (await store.get(b.typeId, conversationId)) return;
    throw new RecordGone('conversation', conversationId);
  }
  const message = first.data;
  const keys = normalizeLeadKeys(
    seed.kind as ChannelKind,
    provenKeys(seed.kind as ChannelKind, message),
  );
  const values: Record<string, unknown> = {
    [b.fields.subject]: subjectOf(message),
    [b.fields.channel]: seed.kind,
    [b.fields.status]: 'open',
    [b.fields.lead]: seed.lead_id,
  };
  const name = displayNameOf(message);
  const email = keys.find((k) => k.kind === 'email')?.value;
  const phone = keys.find((k) => k.kind === 'phone')?.value;
  if (name) values[b.fields.customer_name] = name;
  if (email) values[b.fields.customer_email] = email;
  if (phone) values[b.fields.customer_phone] = phone;
  await createOnce(
    db.tenantId,
    store,
    b.typeId,
    { id: conversationId, commandId: seed.conversation_command_id, values },
    new RecordGone('conversation', conversationId),
  );
}

/** Updates a record with `patchOf(current)`, again on a conflicting save (at most 5 times). */
async function updateLatest(
  store: RecordStore,
  typeId: string,
  id: string,
  gone: RecordGone,
  patchOf: (row: RecordRow) => Record<string, unknown> | Promise<Record<string, unknown>>,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const row = await store.get(typeId, id);
    if (!row) throw gone;
    const patch = await patchOf(row);
    if (Object.keys(patch).length === 0) return;
    try {
      await store.update(typeId, id, {
        expectedVersion: row.version,
        values: patch as ValuesPatch,
      });
      return;
    } catch (error) {
      if (!(error instanceof ConflictError) || attempt >= 4) throw error;
    }
  }
}

/** True when a message at `at` is as new as or newer than the stored `current` time. */
function isLatest(current: unknown, at: string): boolean {
  if (typeof current !== 'string') return true;
  const stored = Date.parse(current);
  return Number.isNaN(stored) || Date.parse(at) >= stored;
}

/** Sets `values[field]` to `value` when it differs from the stored one. */
function setIfChanged(
  values: Record<string, unknown>,
  row: RecordRow,
  field: string,
  value: unknown,
): void {
  if (value === undefined || value === null || value === '') return;
  if (JSON.stringify(row.values[field]) !== JSON.stringify(value)) values[field] = value;
}

/** Sets `values[field]` to `value` only when the record has no value there. */
function fillIfEmpty(
  values: Record<string, unknown>,
  row: RecordRow,
  field: string,
  value: unknown,
): void {
  const stored = row.values[field];
  if (stored === undefined || stored === null || stored === '')
    setIfChanged(values, row, field, value);
}

/**
 * Answers the lead the record names after the update; `lead`: a merged lead it may still name, and the
 * one it belongs to now.
 */
async function updateConversation(
  store: RecordStore,
  bindings: InboxBindings,
  conversationId: string,
  message: NormalizedInbound,
  keys: readonly LeadKey[],
  at: string,
  preview: string,
  lead: Moved['conversationLead'],
): Promise<string | null> {
  const f = bindings.inbox_conversation.fields;
  let stored: string | null = null;
  await updateLatest(
    store,
    bindings.inbox_conversation.typeId,
    conversationId,
    new RecordGone('conversation', conversationId),
    (row) => {
      const values: Record<string, unknown> = {};
      const named = row.values[f.lead];
      stored = typeof named === 'string' ? named : null;
      if (lead && stored === lead.from) {
        values[f.lead] = lead.to;
        stored = lead.to;
      }
      if (isLatest(row.values[f.last_message_at], at)) {
        setIfChanged(values, row, f.last_message_at, at);
        setIfChanged(values, row, f.last_message_preview, preview);
      }
      fillIfEmpty(values, row, f.customer_name, displayNameOf(message));
      fillIfEmpty(values, row, f.customer_email, keys.find((k) => k.kind === 'email')?.value);
      fillIfEmpty(values, row, f.customer_phone, keys.find((k) => k.kind === 'phone')?.value);
      return values;
    },
  );
  return stored;
}

/** What a message may do to the lead's name (step 4). */
interface Naming {
  /** Whether the sender's name may be that of a lead without one; asked only then. */
  mayFill: () => Promise<boolean>;
  /** Whether the sender's name takes the place of the lead's, which nobody confirmed. */
  confirms: (lead: RecordRow) => Promise<boolean>;
}

/** Answers whether the lead now has the name of a proven sender where an unconfirmed one was. */
async function updateLead(
  store: RecordStore,
  bindings: InboxBindings,
  leadId: string,
  kind: ChannelKind,
  message: NormalizedInbound,
  keys: readonly LeadKey[],
  at: string,
  preview: string,
  naming: Naming,
): Promise<boolean> {
  const f = bindings.lead.fields;
  let confirmed = false;
  const patchOf = async (row: RecordRow, fill: readonly LeadKey[]) => {
    const values: Record<string, unknown> = {};
    const channels = Array.isArray(row.values[f.channels])
      ? (row.values[f.channels] as string[])
      : [];
    if (!channels.includes(kind)) {
      // The stored order of a multi-choice value is the order of its options.
      values[f.channels] = CHANNEL_KINDS.filter((k) => k === kind || channels.includes(k));
    }
    if (isLatest(row.values[f.last_message_at], at)) {
      setIfChanged(values, row, f.last_message_at, at);
      setIfChanged(values, row, f.last_message_preview, preview);
      setIfChanged(values, row, f.last_channel, kind);
    }
    fillIfEmpty(values, row, f.email, fill.find((k) => k.kind === 'email')?.value);
    fillIfEmpty(values, row, f.phone, fill.find((k) => k.kind === 'phone')?.value);
    // The stand-in name gives way to the first name a channel tells.
    const name = displayNameOf(message);
    confirmed = name !== null && (await naming.confirms(row));
    if (name && row.values[f.name] !== name) {
      const nameless = row.values[f.name] === inboxText('lead.unknown');
      if (confirmed || (nameless && (await naming.mayFill()))) values[f.name] = name;
    }
    return values;
  };
  const update = (fill: readonly LeadKey[]) =>
    updateLatest(store, bindings.lead.typeId, leadId, new RecordGone('lead', leadId), (row) =>
      patchOf(row, fill),
    );
  try {
    await update(keys);
  } catch (error) {
    // A unique email or phone that another lead holds, as one merged into this lead does: the
    // message is stored without it.
    const reach = [f.email, f.phone];
    if (!(error instanceof ValidationError)) throw error;
    if (!error.issues.some((i) => i.code === 'not_unique' && reach.includes(i.path))) throw error;
    await update([]);
  }
  return confirmed;
}

/** The message record's values (the bound field ids of `inbox_message`). */
function messageValues(
  bindings: InboxBindings,
  conversationId: string,
  message: NormalizedInbound,
  at: string,
): Record<string, unknown> {
  const f = bindings.inbox_message.fields;
  const body = bodyOf(message);
  const values: Record<string, unknown> = {
    [f.conversation]: conversationId,
    [f.direction]: 'in',
    [f.author]: 'customer',
    [f.sent_at]: at,
    [f.kind]: recordKind(message.kind),
  };
  if (body) {
    values[f.body] = cut(body, BODY_MAX);
    const preview = cut(oneLine(body), PREVIEW_MAX);
    if (preview) values[f.preview] = preview;
  }
  const subject = cut(oneLine(message.email?.subject ?? ''), TEXT_MAX);
  if (subject) values[f.email_subject] = subject;
  return values;
}

/** The record's `kind` option of an inbound kind. */
function recordKind(kind: NormalizedInbound['kind']): string {
  switch (kind) {
    case 'text':
    case 'interactive_reply':
    case 'story_reply':
      return 'text';
    case 'media':
    case 'location':
    case 'reaction':
      return kind;
    default:
      return 'other';
  }
}

/** The text a message shows: its text, a tapped button's title, a reaction, a place. */
function bodyOf(message: NormalizedInbound): string | null {
  const parts = [
    message.text,
    message.interactiveReply?.title,
    message.reaction && !message.reaction.removed ? message.reaction.emoji : null,
    message.location ? (message.location.name ?? message.location.address) : null,
  ];
  for (const part of parts) {
    if (typeof part === 'string' && part.trim() !== '') return part;
  }
  return null;
}

/** A conversation's subject (SPEC "Decisions taken by default"). */
function subjectOf(message: NormalizedInbound): string {
  const subject = cut(oneLine(message.email?.subject ?? ''), TEXT_MAX);
  if (subject) return subject;
  const fromText = cut(oneLine(bodyOf(message) ?? ''), SUBJECT_FROM_TEXT_MAX);
  return fromText || inboxText('conversation.untitled');
}

/** The sender's display name on one line, or null. */
function displayNameOf(message: NormalizedInbound): string | null {
  const name = cut(oneLine(message.sender.displayName ?? ''), TEXT_MAX);
  return name || null;
}

/** A lead's name: the identity's display name, else the catalog's unknown sender. */
function leadName(displayName: string | null): string {
  const name = cut(oneLine(displayName ?? ''), TEXT_MAX);
  return name || inboxText('lead.unknown');
}

/** `text` on one line: every run of white space one space, trimmed. */
function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

/** `text` cut to at most `max` UTF-16 units, never inside a character; trimmed at the end. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = '';
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trimEnd();
}
