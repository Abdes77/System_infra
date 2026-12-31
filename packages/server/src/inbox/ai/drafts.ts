// The member's side of the inbox's AI (TINB3S08; autobuild/SPEC.md QINB.49, QINB.50;
// docs/design/part-36.md 5): taking a conversation over, giving it back, and approving or
// discarding the AI's drafts. New code on TINB's member procedures (`../leads.ts`); the holds are
// those of `../handoff/locks.ts` (TINB3S07), the drafts the rows `queueOutbound` writes for the
// reply job in `draft` mode (TINB3S06).
//
// Rights, decided with the caller's own store and policy before anything is written: the caller
// must read the conversation (`store.get`, else `NotFoundError`, also for another tenant's id) and
// hold the update right on it as the store decides it for `inbox.conversations.setStatus`
// (`mayWrite` of `@erp/records`: the read rule and the update rule on the stored row; else
// `ForbiddenError`). A draft procedure also needs the message record from the caller's store (else
// `NotFoundError`) and an outbound `draft` row of that conversation (else `ValidationError`
// `inbox_not_draft`). A draft approved with another text is a message of the caller's: they must be
// able to send it (TINB4S08e, `assertMaySendAs`, else `ForbiddenError`). Only then are records written
// through the inbox's system store (`inboxRecords`): a member's store may not set the author fields of a
// message.
//
// What is answered of the operational rows (a hold's end, the AI's state) is the named
// conversation's, whose record the caller's store returned in the same call; `aiState` is lead-wide
// (`leadPaused`), so a hold on a thread the caller cannot reach answers `paused` without naming it.
import { commitChange, type TenantReadTx, type TenantWriteTx, ValidationError } from '@erp/db';
import { jobEvent } from '@erp/jobs';
import { ConflictError, NotFoundError, type RecordRow, type ValuesPatch } from '@erp/records';
import type { InboxBindings } from '../binding.ts';
import {
  LEAD_THREADS_SQL,
  leadPaused,
  mirrorAiStates,
  pauseLead,
  releaseLead,
} from '../handoff/locks.ts';
import {
  assertMaySendAs,
  type InboxCaller,
  mayUpdate,
  readable,
  updatableConversation,
} from '../leads.ts';
import {
  atSendLimit,
  INBOX_SEND_JOB,
  isLocked,
  mirrorHold,
  OUTBOUND_TEXT_MAX,
  outboundPreview,
  sendLimitReached,
  takeSendPlace,
} from '../outbound.ts';
import { inboxRecords } from '../records.ts';
import { inboxText } from '../text.ts';
import { isUnansweredText } from './reply/cannot-answer.ts';
import { replyModeOf } from './reply/claim.ts';
import { readAiSettings } from './settings.ts';

export { type InboxCaller, mayUpdate, updatableConversation };

/** The event of a takeover: `{ conversationId }`. */
export const INBOX_CONVERSATION_TAKEN_OVER = 'inbox.conversation.takenOver';
/** The event of a release: `{ conversationId }`. */
export const INBOX_CONVERSATION_RELEASED = 'inbox.conversation.released';
/** The event of an approved draft: `{ messageId, conversationId }`. */
export const INBOX_DRAFT_APPROVED = 'inbox.message.approved';
/** The event of a discarded draft: `{ messageId, conversationId }`. */
export const INBOX_DRAFT_DISCARDED = 'inbox.message.discarded';

/**
 * A write based on an outdated state, answered `CONFLICT` with only its `reason` (`version`: the
 * AI settings changed since `expectedVersion`; `draft`: the draft's record changed meanwhile, as
 * by a second approval). Never the record: the system store's row holds fields the caller may not
 * see.
 */
export class InboxAiConflictError extends Error {
  constructor(readonly reason: 'version' | 'draft') {
    super(`inbox AI conflict: ${reason}`);
    this.name = 'InboxAiConflictError';
  }
}

/** The AI's state of a conversation as the procedures answer it (the bound `ai_state` options). */
export type AiState = 'on' | 'paused' | 'off';

/**
 * The AI's state of the conversation: `paused` while a thread of its lead holds a live hold,
 * else `on` when the tenant's AI is on and the conversation's channel is in `draft` or `auto`,
 * else `off`. `mode`, with `on`: which of the two, read as the reply's own gate reads it.
 */
export async function aiReplyIn(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
  enabled: boolean,
): Promise<{ state: AiState; mode: 'draft' | 'auto' | null }> {
  if (await leadPaused(tx, conversationId)) return { state: 'paused', mode: null };
  const [row] = await tx.query<{ ai_mode: string }>(
    `select c.ai_mode from tenant.inbox_threads t
       join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
    [tx.tenantId, conversationId],
  );
  const mode = enabled && row !== undefined ? replyModeOf(row.ai_mode) : null;
  return { state: mode === null ? 'off' : 'on', mode };
}

/** A hold's end of the conversation's own thread, ISO in UTC; null until released or none. */
const UNTIL_SQL = `select case when ai_paused_until is null or ai_paused_until = 'infinity' then null
         else to_char(ai_paused_until at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
         as until
    from tenant.inbox_threads where tenant_id = $1::uuid and conversation_id = $2::uuid`;

// ---------- takeover and release ----------

export interface TakeOverResult {
  id: string;
  aiState: AiState;
  /** When the hold ends (ISO, UTC); null when it holds until released. */
  pausedUntil: string | null;
}

/**
 * `inbox.conversations.takeOver`: holds the conversation's lead for the caller (`pauseLead`,
 * reason `member`, the caller as `by`): every open thread of the lead and the conversation's own,
 * for `handoff.autoReleaseMinutes` (24 hours by default) or, with `until: 'released'`, until a
 * member releases it. A live hold that lasts longer is kept. A conversation without a thread
 * holds nothing and answers `off`.
 */
export async function takeOver(
  caller: InboxCaller,
  b: InboxBindings,
  input: { id: string; until?: 'released' | undefined },
): Promise<TakeOverResult> {
  const conversation = await updatableConversation(caller, b, input.id);
  const { db, actor } = caller;
  const done = await commitChange(db, {
    actor,
    action: 'inbox.conversation.takeOver',
    object: { kind: 'inbox_conversation', id: conversation.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const pause = await pauseLead(tx, {
        conversationId: conversation.id,
        reason: 'member',
        by: actor.userId,
        ...(input.until === 'released' ? { until: 'released' as const } : {}),
      });
      const [own] = await tx.query<{ until: string | null }>(UNTIL_SQL, [
        tx.tenantId,
        conversation.id,
      ]);
      return { pause, until: own?.until ?? null };
    },
    audit: (r) => ({ held: r.pause.conversationIds.length, until: input.until ?? null }),
    events: () => [
      { topic: INBOX_CONVERSATION_TAKEN_OVER, payload: { conversationId: conversation.id } },
    ],
  });
  if (done.pause.conversationIds.length === 0) {
    return { id: conversation.id, aiState: 'off', pausedUntil: null };
  }
  await mirrorHold(db, actor, done.pause);
  return { id: conversation.id, aiState: 'paused', pausedUntil: done.until };
}

/**
 * `inbox.conversations.release`: clears the holds on the threads of the conversation's lead that
 * the caller may read and update, the named one included (`releaseLead`). A hold on a thread the
 * caller cannot reach stays, and with it the AI for the whole lead: the answer is `paused` and no
 * turn starts. Otherwise a turn of the reply job starts on each released thread whose customer
 * message nobody answered.
 */
export async function releaseConversation(
  caller: InboxCaller,
  b: InboxBindings,
  id: string,
): Promise<{ id: string; aiState: AiState }> {
  const conversation = await updatableConversation(caller, b, id);
  const { db, actor, store } = caller;
  // The lead's threads that hold a hold (live or run out, any state), and the named one.
  const threads = await db.read((tx) =>
    tx.query<{ conversation_id: string; until: string | null }>(LEAD_THREADS_SQL, [
      tx.tenantId,
      conversation.id,
    ]),
  );
  const candidates = threads
    .filter((t) => t.conversation_id === conversation.id || t.until !== null)
    .map((t) => t.conversation_id);
  // Only the threads whose conversation the caller's store returns and the policy lets them update.
  const reachable: string[] = [conversation.id];
  const others = candidates.filter((c) => c !== conversation.id);
  const returned =
    others.length === 0 ? [] : await store.getMany(b.inbox_conversation.typeId, others);
  for (const row of returned) {
    if (others.includes(row.id) && (await mayUpdate(caller, b.inbox_conversation.typeId, row.id)))
      reachable.push(row.id);
  }
  const enabled = (await readAiSettings(db)).settings.enabled;
  const done = await commitChange(db, {
    actor,
    action: 'inbox.conversation.release',
    object: { kind: 'inbox_conversation', id: conversation.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // In `conversation_id` order, as `pauseLead` locks them, so the two never deadlock.
      await tx.query(
        `select 1 from tenant.inbox_threads
          where tenant_id = $1::uuid and conversation_id = any($2::uuid[])
          order by conversation_id for update`,
        [tx.tenantId, reachable],
      );
      const { released, events } = await releaseLead(tx, reachable);
      const { state: aiState } = await aiReplyIn(tx, conversation.id, enabled);
      return { released, events: aiState === 'paused' ? [] : events, aiState };
    },
    audit: (r) => ({ released: r.released.length, aiState: r.aiState }),
    events: (r) => [
      ...r.events,
      { topic: INBOX_CONVERSATION_RELEASED, payload: { conversationId: conversation.id } },
    ],
  });
  if (enabled && done.released.length > 0) {
    try {
      const records = await inboxRecords(db.tenantId, { requestId: actor.requestId });
      await mirrorAiStates(records, done.released, done.aiState === 'paused' ? 'paused' : 'on');
    } catch {
      // Best effort: the thread rows hold the truth.
    }
  }
  return { id: conversation.id, aiState: done.aiState };
}

// ---------- drafts ----------

const notDraft = () =>
  new ValidationError([
    { path: 'messageId', code: 'inbox_not_draft', message: inboxText('error.inbox_not_draft') },
  ]);

/** The draft's conversation record, readable and updatable, and its row's channel. */
interface Draft {
  message: RecordRow;
  conversationId: string;
  channelId: string;
}

/**
 * The message `messageId` when the caller's store returns it, its conversation is one the caller
 * may read (`NotFoundError`) and update (`ForbiddenError`), and its row is an outbound `draft` of
 * that conversation (`ValidationError` `inbox_not_draft`).
 */
async function draftOf(caller: InboxCaller, b: InboxBindings, messageId: string): Promise<Draft> {
  const m = b.inbox_message;
  const message = await readable(caller.store, m.typeId, messageId);
  if (!message) throw new NotFoundError();
  const conversationId = message.values[m.fields.conversation];
  if (typeof conversationId !== 'string') throw new NotFoundError();
  const conversation = await updatableConversation(caller, b, conversationId);
  const [row] = await caller.db.read((tx) =>
    tx.query<{ channel_id: string }>(
      `select channel_id from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid and type_id = $3::uuid
          and conversation_id = $4::uuid and direction = 'out' and state = 'draft'`,
      [tx.tenantId, message.id, m.typeId, conversation.id],
    ),
  );
  if (!row) throw notDraft();
  return { message, conversationId: conversation.id, channelId: row.channel_id };
}

/** The edited text checked and trimmed; undefined when none is given. */
function editedText(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new ValidationError([{ path: 'text', code: 'required' }]);
  if (trimmed.length > OUTBOUND_TEXT_MAX) {
    throw new ValidationError([{ path: 'text', code: 'too_long' }]);
  }
  return trimmed;
}

/**
 * `inbox.messages.approveDraft`: queues an AI draft for its channel. An edited `text` (one that
 * differs from the draft's body) replaces the record's body and preview and makes the caller its
 * author (`author` `member`, `author_user` the caller); an unedited draft keeps `author` `ai` and
 * gets the caller as `author_user`, which the send-time withhold reads as approved by a member.
 * An edited text asks what `inbox.messages.send` asks of its writer, before anything is written: the
 * create right on messages, its condition included, and the fields a message needs (`ForbiddenError`);
 * a `preview` the caller may not write is left empty. The same text as the draft's is no edit.
 * The record is written through the system store after the caller's checks; then one change sets
 * the row `queued` (`payload` null, `queued_at`), adds the send job's event and marks the
 * conversation answered through its `message_seq`; not for an unedited draft that stands for an
 * answer the model could not give (TINB4S06d): that is no answer. The AI is not paused by an approval.
 */
export async function approveDraft(
  caller: InboxCaller,
  b: InboxBindings,
  input: { messageId: string; text?: string | undefined },
): Promise<{ messageId: string; state: 'queued' }> {
  const { db, actor } = caller;
  const draft = await draftOf(caller, b, input.messageId);
  const text = editedText(input.text);
  const userId = actor.userId;
  // A member approves; a session without a user (staff) has nobody to name.
  if (!userId) throw new ValidationError([{ path: 'messageId', code: 'member_required' }]);
  if (await db.read((tx) => atSendLimit(tx, draft.channelId))) throw sendLimitReached('messageId');

  const m = b.inbox_message;
  const { store } = await inboxRecords(db.tenantId, { requestId: actor.requestId });
  const current = await store.get(m.typeId, draft.message.id);
  if (!current) throw notDraft();
  // Compared as the caller sees the draft too: who may not see its text cannot say that it is the same.
  const { body } = m.fields;
  const edited =
    text !== undefined && !(text === current.values[body] && text === draft.message.values[body]);
  const answers = edited || !(await isUnansweredText(db, draft.message.id));
  const values: Record<string, unknown> = edited
    ? {
        [body]: text,
        [m.fields.preview]: isLocked(caller.policy, m.typeId, m.fields.preview)
          ? null
          : outboundPreview(text as string),
        [m.fields.author]: 'member',
        [m.fields.author_user]: userId,
      }
    : { [m.fields.author_user]: userId };
  if (edited) await assertMaySendAs(caller, b, current, values);
  // At the version read above: a second approval of the same draft (both set `author_user`) is
  // refused here, before its change.
  try {
    await store.update(m.typeId, current.id, {
      expectedVersion: current.version,
      values: values as ValuesPatch,
    });
  } catch (error) {
    if (error instanceof ConflictError) throw new InboxAiConflictError('draft');
    if (error instanceof NotFoundError) throw notDraft();
    throw error;
  }

  await commitChange(db, {
    actor,
    action: 'inbox.message.approve',
    object: { kind: 'inbox_message', id: draft.message.id },
    authorize: async () => {},
    validate: (tx) => takeSendPlace(tx, draft.channelId, 'messageId'),
    apply: async (tx) => {
      const queued = await tx.query(
        `update tenant.inbox_messages
            set state = 'queued', payload = null, queued_at = now(), updated_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid and type_id = $3::uuid
            and conversation_id = $4::uuid and direction = 'out' and state = 'draft'
          returning message_id`,
        [tx.tenantId, draft.message.id, m.typeId, draft.conversationId],
      );
      if (queued.length === 0) throw notDraft();
      if (!answers) return;
      // What was drafted is answered: a release does not answer it again.
      await tx.query(
        `update tenant.inbox_threads
            set handled_through_seq = greatest(handled_through_seq, message_seq),
                updated_at = now()
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, draft.conversationId],
      );
    },
    audit: () => ({ conversationId: draft.conversationId, edited }),
    events: () => [
      {
        topic: INBOX_DRAFT_APPROVED,
        payload: { messageId: draft.message.id, conversationId: draft.conversationId },
      },
      jobEvent(INBOX_SEND_JOB, { messageId: draft.message.id }),
    ],
  });
  return { messageId: draft.message.id, state: 'queued' };
}

/**
 * `inbox.messages.discardDraft`: the draft's row `skipped` with `payload` null in one change, then
 * its message record removed through the system store (tried again on a concurrent change; a
 * record left behind belongs to a `skipped` row, which is no draft any more).
 */
export async function discardDraft(
  caller: InboxCaller,
  b: InboxBindings,
  messageId: string,
): Promise<void> {
  const { db, actor } = caller;
  const draft = await draftOf(caller, b, messageId);
  const m = b.inbox_message;
  await commitChange(db, {
    actor,
    action: 'inbox.message.discard',
    object: { kind: 'inbox_message', id: draft.message.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const skipped = await tx.query(
        `update tenant.inbox_messages set state = 'skipped', payload = null, updated_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid and type_id = $3::uuid
            and conversation_id = $4::uuid and direction = 'out' and state = 'draft'
          returning message_id`,
        [tx.tenantId, draft.message.id, m.typeId, draft.conversationId],
      );
      if (skipped.length === 0) throw notDraft();
    },
    audit: () => ({ conversationId: draft.conversationId }),
    events: () => [
      {
        topic: INBOX_DRAFT_DISCARDED,
        payload: { messageId: draft.message.id, conversationId: draft.conversationId },
      },
    ],
  });
  try {
    const { store } = await inboxRecords(db.tenantId, { requestId: actor.requestId });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const row = await store.get(m.typeId, draft.message.id);
        if (!row) return;
        await store.remove(m.typeId, row.id, { expectedVersion: row.version });
        return;
      } catch (error) {
        if (!(error instanceof ConflictError)) return;
      }
    }
  } catch {
    // The discard is committed; a record left behind belongs to a `skipped` row.
  }
}
