// Queueing an outbound message (docs/design/part-36.md D11, 11 and 13 L3; autobuild/SPEC.md
// QINB.11, QINB.93): a reply is recorded and queued for the send job `inbox.send` (TINBS18)
// exactly once, also when the process dies half-way, with the record rights of whoever writes
// it. Ported from the owner's repository (`packages/pipeline/src/outbound.ts`, see
// THIRD_PARTY.md): `enqueueOutbound`, `enqueueHumanMessage` and `enqueueBotMessage` become one
// `queueOutbound` with an `author`; the source's one transaction (message row, sequence, event)
// is split into the steps the record store allows, ids first:
//   1. One `commitChange`: the row of `tenant.inbox_messages` with its ids made now by `newId()`
//      (`message_id`, the record's id, and `command_id`, its create's command id, or the caller's
//      `commandId`: a row with it already answers that message and writes nothing), `direction`
//      `out`, state `queued` without `payload` (the table's check allows a payload only in
//      `staged` and `draft`: the text lives in the record), or state `draft` with the draft's
//      `payload` (TINB3's AI drafts). The daily limit per channel is checked here, under a lock
//      of the channel.
//   2. `store.create` of the message record with that id and command id, through the store the
//      caller gives: the member's own `ctx.store` for `author: 'member'` (their create right
//      applies) and the inbox's system store (`inboxRecords`) for `ai` and `system`. A create the
//      store refuses removes the row of step 1 again, and the refusal is thrown.
//   3. One `commitChange`, for a message that is not a draft: the job event
//      `inbox.send { messageId }` and, for a member's send, the lead's `unread_count` set to 0.
// A crash after step 1 leaves a `queued` row without a record (the sweeper of TINBS12 deletes
// it); after step 2 a `queued` row with its record and no event (the sweeper queues it again).
// TINB3S06: an optional last argument `{ within: { check, apply, events? } }` runs more of the
// caller's work inside step 1's change (the reply job's checks and turn row), for drafts too;
// without it nothing changes for the callers before it.
// TINB3S07 (QINB.47, QINB.53, KINB7): a member's message holds the lead in step 1's change, the
// one that writes its row: `pauseLead` (reason `member`, by the member) on every open thread of
// the lead, and the conversation's `handled_through_seq` set to its `message_seq`, so a later
// release does not answer what the member answered. A record the store refuses undoes the hold
// with the row (when nothing changed it since). The bound `ai_state` shows `paused` after the
// call when the tenant's AI is on.
// TINB3S09 (the open point of the S07 review): a member's call that gives its `policy` is refused
// (`ForbiddenError`) before step 1 when the policy lets them send no message at all (`assertMaySend`,
// which every other way a message leaves on a member's word asks too, TINB4S08e), so a
// member who reads the conversation but may not write messages never holds the lead, not even for
// the moment before the store refuses the record (a crash then would leave the hold).
// The conversation's and the lead's `last_message_*` and `last_channel` are not written here (a
// member's store may not update system-owned fields): the send job writes them through
// `inboxRecords`. No message text reaches an error, an audit row or an event.
//
// A WhatsApp template (TINB2S07) is queued with `template` instead of `text`: it must be `approved`
// for the conversation's very channel in `tenant.inbox_wa_templates` and its parameters must fit
// (`resolveTemplateSend`); the record's `body` holds the rendered text and its `template_name`,
// `template_language` and `template_params` what the send job sends. No template data is kept in
// `tenant.inbox_messages`. The template fields are optional binding keys: on a binding without
// them a template is refused `inbox_template_unbound`.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type Json,
  type OutboxEvent,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { type AccessPolicy, NotFoundError, type RecordStore, type ValuesPatch } from '@erp/records';
import { askForRecords } from '../limits/record-room.ts';
import { readAiSettings } from './ai/settings.ts';
import type { InboxBindings } from './binding.ts';
import { readBinding } from './binding.ts';
import { mirrorAiStates, type PauseResult, pauseLead } from './handoff/locks.ts';
import { MAX_OUTBOUND_PER_CHANNEL_PER_DAY } from './limits.ts';
import { InboxBindingError, inboxRecords } from './records.ts';
import { MAX_PAYLOAD_BYTES } from './stage.ts';
import { inboxText } from './text.ts';
import {
  type ResolvedTemplate,
  resolveTemplateSend,
  type TemplateInput,
} from './whatsapp/templates.ts';

/** The job that sends one outbound message (defined by TINBS18; queued here by name). */
export const INBOX_SEND_JOB = 'inbox.send';
/** The event of step 1: the row and its ids are written, the record is not yet. */
export const INBOX_MESSAGE_RESERVED = 'inbox.message.reserved';
/** The event of a row removed again because the store refused its record. */
export const INBOX_MESSAGE_RELEASED = 'inbox.message.released';

/** Who wrote an outbound message (the `author` options of the message record but `customer`). */
export const OUTBOUND_AUTHORS = ['member', 'ai', 'system'] as const;
export type OutboundAuthor = (typeof OUTBOUND_AUTHORS)[number];

/** The most characters of an outbound text (the record store's `longText` limit). */
export const OUTBOUND_TEXT_MAX = 20_000;
/** The most characters of the record's `preview`. */
const PREVIEW_MAX = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface QueueOutboundInput {
  /** The conversation record's id (a row of `tenant.inbox_threads`). */
  conversationId: string;
  author: OutboundAuthor;
  /**
   * The text to send; trimmed, 1 to `OUTBOUND_TEXT_MAX` characters. Absent (or empty) when
   * `template` is given.
   */
  text?: string;
  /**
   * A WhatsApp template instead of `text` (TINB2S07): refused `inbox_template_unbound`,
   * `inbox_template_channel`, `inbox_template_not_approved` or `inbox_template_params` (path
   * `template`).
   */
  template?: TemplateInput;
  /**
   * Set for a draft (TINB3's AI drafts waiting for a member's approval): the row stays `draft`
   * with this object as its `payload`, and no send is queued.
   */
  draft?: { [key: string]: Json };
  /**
   * The caller's command id (a lower-case UUID per user action, records.md §6.14), used as the
   * record's create command id. When an outbound row with this command id exists already, nothing
   * is written and the earlier message is answered (`replayed`); two calls with the same id at
   * the same moment write one row. Without it a new command id is made.
   */
  commandId?: string;
}

export interface QueuedOutbound {
  /** The message record's id. */
  messageId: string;
  /** The command id of the record's create. */
  commandId: string;
  state: 'queued' | 'draft';
  /** True when `input.commandId` named an earlier message, which is answered unchanged. */
  replayed?: boolean;
}

/**
 * More of the caller's work in step 1's transaction (TINB3S06: the reply job's turn). `check`
 * runs in `validate`, after the input checks: it may lock rows and throws to write nothing.
 * `apply` runs in `apply`, after the row is inserted, with its message id and state. `events`,
 * when given, adds events to step 1's. Used for drafts too.
 */
export interface OutboundWithin {
  check(tx: TenantWriteTx): Promise<void>;
  apply(tx: TenantWriteTx, row: { messageId: string; state: 'queued' | 'draft' }): Promise<void>;
  events?(): OutboxEvent[];
}

export interface QueueOutboundOptions {
  within?: OutboundWithin;
  /**
   * The policy `store` was built with (a member's `ctx.policy`). Given, a policy that lets its holder
   * send no message (`assertMaySend`) is refused before anything is written (no row, no hold); a
   * create rule with a condition is the store's to decide in step 2.
   */
  policy?: AccessPolicy;
}

/** The fields of a message that its writer gives, and without which it is no message to send. */
const WRITTEN_FIELDS = ['conversation', 'direction', 'author', 'body'] as const;

/**
 * Whether a member may send a message at all: with the create right on the message type (a condition of
 * it aside), and with no field locked that a message cannot do without, whose value the store would
 * refuse or drop. The one check of a member's sending, asked before anything is written (`assertMaySend`)
 * and by what a member can answer with (`./reply-options.ts`).
 */
export function maySendAny(policy: AccessPolicy, b: Pick<InboxBindings, 'inbox_message'>): boolean {
  const { typeId, fields } = b.inbox_message;
  const rule = policy.types[typeId] ?? policy.all;
  return (
    rule?.create?.allow === true &&
    !WRITTEN_FIELDS.some((key) => isLocked(policy, typeId, fields[key]))
  );
}

/**
 * Refuses (`ForbiddenError`) a member who may send no message (`maySendAny`): asked by `queueOutbound`,
 * and by `assertMaySendAs` (`./leads.ts`) for a message sent again and for a draft approved with another
 * text.
 */
export function assertMaySend(policy: AccessPolicy, b: Pick<InboxBindings, 'inbox_message'>): void {
  if (!maySendAny(policy, b)) throw new ForbiddenError();
}

/** Whether a value the policy's holder gives for the field is dropped by the store. */
export function isLocked(policy: AccessPolicy, typeId: string, fieldId: string): boolean {
  const rule = policy.types[typeId] ?? policy.all;
  return [...(rule?.hidden ?? []), ...(rule?.readonly ?? [])].includes(fieldId);
}

/** The start of the current UTC day, in SQL. */
const TODAY_SQL = `date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
/** Whether an outbound row was queued today: written, sent again, or approved as a draft. */
const QUEUED_TODAY_SQL = `greatest(created_at, queued_at) >= ${TODAY_SQL}`;
/** The new value of `sent_again` in the update that queues a sent message again. */
export const SENT_AGAIN_SQL = `case when ${QUEUED_TODAY_SQL} then sent_again + 1 else 0 end`;

/**
 * Whether the channel sent all it may today: its outbound messages queued today, drafts not counted, a
 * message that was sent again once more each time. Exact only under the lock of `takeSendPlace`.
 */
export async function atSendLimit(
  tx: TenantReadTx | TenantWriteTx,
  channelId: string,
): Promise<boolean> {
  const [row] = await tx.query<{ n: number }>(
    `select coalesce(sum(1 + sent_again), 0)::int as n from tenant.inbox_messages
      where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'out'
        and state <> 'draft' and ${QUEUED_TODAY_SQL}`,
    [tx.tenantId, channelId],
  );
  return Number(row?.n ?? 0) >= MAX_OUTBOUND_PER_CHANNEL_PER_DAY;
}

/** The refusal of a channel that is at its daily limit, on the input's `path`. */
export const sendLimitReached = (path: 'channel' | 'messageId') =>
  new ValidationError([
    {
      path,
      code: 'inbox_send_limit',
      message: inboxText('error.inbox_send_limit', { max: MAX_OUTBOUND_PER_CHANNEL_PER_DAY }),
    },
  ]);

/**
 * Inside the change that queues a message: refuses past the daily limit of the channel. One writer per
 * channel at a time from here to the end of the change, so two cannot both pass the last free place.
 */
export async function takeSendPlace(
  tx: TenantWriteTx,
  channelId: string,
  path: 'channel' | 'messageId',
): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `inbox.outbound:${tx.tenantId}:${channelId}`,
  ]);
  if (await atSendLimit(tx, channelId)) throw sendLimitReached(path);
}

/** Thrown inside step 1 when the command id is taken by an earlier row: nothing is written. */
class Replayed extends Error {
  constructor(readonly earlier: QueuedOutbound) {
    super('replayed');
    this.name = 'Replayed';
  }
}

/**
 * The outbound row an earlier call wrote with `commandId`, answered as that call did. The id is
 * the record's create command id, so it is the earlier caller's only (records.md §6.14): when
 * `tenant.command_log` names another user or staff id for it, the answer is `ValidationError`
 * `key_reused`, as the store's own claim would answer, and nothing of that message is returned.
 * Without a log row (the record not written yet, or the row swept) the earlier row is answered.
 */
async function earlierOf(
  read: (
    sql: string,
    params: unknown[],
  ) => Promise<{ message_id: string; state: string; same_actor: boolean }[]>,
  commandId: string,
  actor: Actor,
): Promise<QueuedOutbound | null> {
  const [row] = await read(
    `select m.message_id, m.state,
            (l.command_id is null
              or (l.actor_user_id is not distinct from $3::uuid
                  and l.actor_staff_id is not distinct from $4::uuid)) as same_actor
       from tenant.inbox_messages m
       left join tenant.command_log l
         on l.tenant_id = m.tenant_id and l.command_id = m.command_id
      where m.tenant_id = $1::uuid and m.command_id = $2::uuid and m.direction = 'out'
      order by m.created_at limit 1`,
    [commandId, actor.userId ?? null, actor.staffId ?? null],
  );
  if (!row) return null;
  if (!row.same_actor) {
    throw new ValidationError([{ path: 'commandId', code: 'key_reused' }]);
  }
  return {
    messageId: row.message_id,
    commandId,
    state: row.state === 'draft' ? 'draft' : 'queued',
    replayed: true,
  };
}

/**
 * The named test seam of `queueOutbound`: `afterStep`, when set, is called after steps 1 and 2
 * have written what they write, with the step and the message id. A test sets it to throw to
 * cut a call off there, as a crash would. Null outside tests.
 */
export const outboundHooks: {
  afterStep: ((step: 1 | 2, messageId: string) => unknown) | null;
} = { afterStep: null };

/**
 * Records and queues one outbound message of `input.conversationId` in `db`'s tenant (design
 * 11). `store` is the member's own record store (`ctx.store`) when `author` is `member`, and
 * the inbox's system store (`inboxRecords(tenantId).store`) for `ai` and `system`; the record is
 * created through it, so a member without the create right on the message type gets the
 * store's `ForbiddenError` and no row is left. A tenant without room for another record is told so
 * before anything is written (`askForRecords`). Throws `ValidationError` for input out of bounds
 * (`conversationId`, `author`, `text`, `draft`) and for a channel past its daily limit
 * (`channel`, `inbox_send_limit`); `NotFoundError` when the conversation does not exist or the
 * store cannot read it; `InboxBindingError` when the inbox is not bound or its binding is stale.
 */
export async function queueOutbound(
  db: TenantDb,
  actor: Actor,
  input: QueueOutboundInput,
  store: RecordStore,
  options: QueueOutboundOptions = {},
): Promise<QueuedOutbound> {
  const { conversationId, author, draft, text: checkedText } = checkInput(actor, input);
  const within = options.within;
  const binding = await readBinding(db);
  if (!binding.bindings) {
    throw binding.issues.length > 0
      ? new InboxBindingError('inbox_binding_stale', binding.issues)
      : new InboxBindingError('inbox_not_bound');
  }
  const bindings = binding.bindings;
  if (input.template !== undefined) {
    const f = bindings.inbox_message.fields;
    if (!f.template_name || !f.template_language || !f.template_params) {
      throw templateRefusal('inbox_template_unbound');
    }
  }
  const thread = await readThread(db, conversationId);
  if (!thread) throw new NotFoundError();
  // The writer must see the conversation: a member's store answers only what they may read.
  if (!(await store.get(bindings.inbox_conversation.typeId, conversationId))) {
    throw new NotFoundError();
  }
  // A writer who may send no message writes nothing, a member's hold included.
  if (options.policy) assertMaySend(options.policy, bindings);
  let template: ResolvedTemplate | null = null;
  if (input.template !== undefined) {
    if (thread.kind !== 'whatsapp') throw templateRefusal('inbox_template_channel');
    // Approved for this very channel, its parameters fitting its body.
    template = await resolveTemplateSend(db, thread.channelId, input.template);
  }
  const text = template ? template.text : checkedText;
  if (text.length > OUTBOUND_TEXT_MAX) {
    throw new ValidationError([{ path: 'template', code: 'too_long' }]);
  }

  const given = input.commandId;
  if (given !== undefined) {
    const earlier = await earlierOf(
      (sql, params) => db.read((tx) => tx.query(sql, [tx.tenantId, ...params])),
      given,
      actor,
    );
    if (earlier) return earlier;
  }
  // Before anything is written; a repeated command was answered above.
  await askForRecords(db.tenantId);

  const messageId = newId();
  const commandId = given ?? newId();
  const state = draft === undefined ? 'queued' : 'draft';
  /** A member's hold of the lead, written in step 1 (undone with the row if the store refuses). */
  let hold: MemberHold | null = null;

  // 1. The row with its ids, before the record.
  try {
    await commitChange(db, {
      actor,
      action: 'inbox.message.queue',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async (tx) => {
        if (given !== undefined) {
          // One call per command id at a time; a second finds the first's row once it committed.
          await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
            `inbox.command:${tx.tenantId}:${given}`,
          ]);
          const earlier = await earlierOf(
            (sql, params) => tx.query(sql, [tx.tenantId, ...params]),
            given,
            actor,
          );
          if (earlier) throw new Replayed(earlier);
        }
        if (draft !== undefined) {
          // The table's check measures the database's own JSON text, which spaces every `,` and
          // `:`: a draft under the budget of `checkInput` can still be too large there.
          const [size] = await tx.query<{ n: number }>(
            'select octet_length($1::jsonb::text)::int as n',
            [JSON.stringify(draft)],
          );
          if (Number(size?.n ?? 0) > MAX_PAYLOAD_BYTES) {
            throw new ValidationError([{ path: 'draft', code: 'too_large' }]);
          }
        }
        if (state === 'draft') {
          await within?.check(tx);
          return;
        }
        await takeSendPlace(tx, thread.channelId, 'channel');
        await within?.check(tx);
      },
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.inbox_messages
           (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
            command_id, payload, queued_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'out', $6, $7::uuid,
                 $8::jsonb, case when $6 = 'queued' then now() end)`,
          [
            tx.tenantId,
            messageId,
            bindings.inbox_message.typeId,
            conversationId,
            thread.channelId,
            state,
            commandId,
            draft === undefined ? null : JSON.stringify(draft),
          ],
        );
        if (author === 'member' && actor.userId) {
          hold = await holdForMember(tx, conversationId, actor.userId);
        }
        await within?.apply(tx, { messageId, state });
      },
      audit: () => ({
        conversationId,
        channelId: thread.channelId,
        author,
        state,
        ...(hold ? { pausedAt: hold.pause.pausedAt } : {}),
      }),
      events: () => [
        { topic: INBOX_MESSAGE_RESERVED, payload: { messageId, conversationId, state } },
        ...(within?.events?.() ?? []),
      ],
    });
  } catch (error) {
    if (error instanceof Replayed) return error.earlier;
    throw error;
  }
  await outboundHooks.afterStep?.(1, messageId);

  // 2. The record, with its stored id and command id, through the caller's store.
  const typeId = bindings.inbox_message.typeId;
  try {
    await store.create(typeId, {
      id: messageId,
      commandId,
      values: messageValues(bindings, conversationId, author, actor, text, template),
    });
  } catch (error) {
    // The record exists all the same (the store answered a replay): that is success.
    if (!(await existing(store, typeId, messageId))) {
      await release(db, actor, messageId, hold);
      throw error;
    }
  }
  await outboundHooks.afterStep?.(2, messageId);

  // 3. The send job's event and, for a member's send, the lead read.
  if (state === 'queued') {
    await commitChange(db, {
      actor,
      action: 'inbox.message.send',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        if (author !== 'member' || !thread.leadId) return;
        await tx.query(
          `update tenant.inbox_lead_state set unread_count = 0, updated_at = now()
            where tenant_id = $1::uuid and lead_id = $2::uuid and unread_count <> 0`,
          [tx.tenantId, thread.leadId],
        );
      },
      audit: () => ({ conversationId, author }),
      events: () => [jobEvent(INBOX_SEND_JOB, { messageId })],
    });
  }
  if (hold) await mirrorHold(db, actor, (hold as MemberHold).pause);
  return { messageId, commandId, state };
}

/** A member's hold of the lead and the conversation's `handled_through_seq` before and after. */
interface MemberHold {
  pause: PauseResult;
  conversationId: string;
  handledBefore: number;
  handledAfter: number;
}

/**
 * Step 1, a member's message: holds the lead (`pauseLead`, reason `member`) and marks the
 * conversation answered through its `message_seq` (the thread is locked by `pauseLead`).
 */
async function holdForMember(
  tx: TenantWriteTx,
  conversationId: string,
  userId: string,
): Promise<MemberHold> {
  const pause = await pauseLead(tx, { conversationId, reason: 'member', by: userId });
  const [row] = await tx.query<{ before: number; after: number }>(
    `update tenant.inbox_threads t
        set handled_through_seq = greatest(t.handled_through_seq, t.message_seq),
            updated_at = now()
       from (select handled_through_seq from tenant.inbox_threads
              where tenant_id = $1::uuid and conversation_id = $2::uuid) o
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
      returning o.handled_through_seq as before, t.handled_through_seq as after`,
    [tx.tenantId, conversationId],
  );
  return {
    pause,
    conversationId,
    handledBefore: Number(row?.before ?? 0),
    handledAfter: Number(row?.after ?? 0),
  };
}

/**
 * Undoes a member's hold whose message row is removed again, inside that change: each thread
 * gets its hold back, and the conversation its `handled_through_seq`, where nothing changed
 * them since the hold was written.
 */
async function undoHold(tx: TenantWriteTx, hold: MemberHold): Promise<void> {
  const before = new Map(hold.pause.before.map((h) => [h.conversationId, h]));
  for (const after of hold.pause.after) {
    const was = before.get(after.conversationId);
    if (!was) continue;
    await tx.query(
      `update tenant.inbox_threads
          set ai_paused_until = $3::timestamptz, ai_paused_reason = $4, ai_paused_by = $5::uuid,
              updated_at = now()
        where tenant_id = $1::uuid and conversation_id = $2::uuid
          and ai_paused_until = $6::timestamptz and ai_paused_reason is not distinct from $7
          and ai_paused_by is not distinct from $8::uuid`,
      [
        tx.tenantId,
        after.conversationId,
        was.until,
        was.reason,
        was.by,
        after.until,
        after.reason,
        after.by,
      ],
    );
  }
  await tx.query(
    `update tenant.inbox_threads set handled_through_seq = $3, updated_at = now()
      where tenant_id = $1::uuid and conversation_id = $2::uuid and handled_through_seq = $4`,
    [tx.tenantId, hold.conversationId, hold.handledBefore, hold.handledAfter],
  );
}

/**
 * After a member's hold: the bound `ai_state` shows `paused`, when the tenant's AI is on. Also
 * used by `inbox.conversations.takeOver` (`./ai/drafts.ts`).
 */
export async function mirrorHold(db: TenantDb, actor: Actor, pause: PauseResult): Promise<void> {
  if (pause.conversationIds.length === 0) return;
  try {
    if (!(await readAiSettings(db)).settings.enabled) return;
    const records = await inboxRecords(db.tenantId, { requestId: actor.requestId });
    await mirrorAiStates(records, pause.conversationIds, 'paused');
  } catch {
    // Best effort: the thread rows hold the truth.
  }
}

/** A refusal of a template send (path `template`) with its catalog text. */
function templateRefusal(code: 'inbox_template_unbound' | 'inbox_template_channel') {
  return new ValidationError([{ path: 'template', code, message: inboxText(`error.${code}`) }]);
}

/**
 * The input checked; the text trimmed (empty for a template). Nothing of the text is put in an
 * issue.
 */
function checkInput(
  actor: Actor,
  input: QueueOutboundInput,
): QueueOutboundInput & { text: string } {
  const issues: { path: string; code: string }[] = [];
  const conversationId = input?.conversationId;
  if (typeof conversationId !== 'string' || !UUID.test(conversationId)) {
    issues.push({ path: 'conversationId', code: 'invalid_format' });
  }
  const author = input?.author;
  if (!(OUTBOUND_AUTHORS as readonly string[]).includes(author)) {
    issues.push({ path: 'author', code: 'invalid_value' });
  } else if (author === 'member' && !actor.userId) {
    // A member's message is always someone's: the store acting for them names them.
    issues.push({ path: 'author', code: 'member_required' });
  }
  const text = typeof input?.text === 'string' ? input.text.trim() : '';
  const template = input?.template;
  if (template !== undefined) {
    // A template or a text, never both.
    if (text.length > 0) issues.push({ path: 'text', code: 'inbox_text_with_template' });
    if (typeof template !== 'object' || template === null || Array.isArray(template)) {
      issues.push({ path: 'template', code: 'invalid_format' });
    }
  } else if (text.length === 0) issues.push({ path: 'text', code: 'required' });
  else if (text.length > OUTBOUND_TEXT_MAX) issues.push({ path: 'text', code: 'too_long' });
  const commandId = input?.commandId;
  if (commandId !== undefined && (typeof commandId !== 'string' || !UUID.test(commandId))) {
    issues.push({ path: 'commandId', code: 'invalid_format' });
  }
  const draft = input?.draft;
  if (draft !== undefined) {
    if (typeof draft !== 'object' || draft === null || Array.isArray(draft)) {
      issues.push({ path: 'draft', code: 'invalid_format' });
    } else if (
      new TextEncoder().encode(JSON.stringify(draft)).byteLength >
      Math.floor(MAX_PAYLOAD_BYTES * 0.9)
    ) {
      issues.push({ path: 'draft', code: 'too_large' });
    }
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return { ...input, text };
}

/** The conversation's channel and the lead of its identity, from the operational rows. */
async function readThread(
  db: TenantDb,
  conversationId: string,
): Promise<{ channelId: string; kind: string | null; leadId: string | null } | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ channel_id: string; kind: string | null; lead_id: string | null }>(
      `select t.channel_id, c.kind, i.lead_id
         from tenant.inbox_threads t
         left join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
         left join tenant.inbox_identities i
           on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  return row ? { channelId: row.channel_id, kind: row.kind, leadId: row.lead_id } : null;
}

/** The message record's values (the bound field ids of `inbox_message`). */
function messageValues(
  bindings: InboxBindings,
  conversationId: string,
  author: OutboundAuthor,
  actor: Actor,
  text: string,
  template: ResolvedTemplate | null,
): ValuesPatch {
  const f = bindings.inbox_message.fields;
  const values: Record<string, unknown> = {
    [f.conversation]: conversationId,
    [f.direction]: 'out',
    [f.author]: author,
    [f.sent_at]: new Date().toISOString(),
    [f.kind]: 'text',
    [f.body]: text,
  };
  const preview = outboundPreview(text);
  if (preview) values[f.preview] = preview;
  if (author === 'member' && actor.userId) values[f.author_user] = actor.userId;
  if (template && f.template_name && f.template_language && f.template_params) {
    values[f.template_name] = template.name;
    values[f.template_language] = template.language;
    values[f.template_params] = template.params;
  }
  return values as ValuesPatch;
}

/**
 * The record's `preview` of an outbound text: its white space folded, cut to `PREVIEW_MAX`
 * characters (also for an approved draft whose text a member edited, `./ai/drafts.ts`).
 */
export function outboundPreview(text: string): string {
  return cut(text.replace(/\s+/gu, ' ').trim(), PREVIEW_MAX);
}

/** Whether the store answers the record; a read it refuses counts as none. */
async function existing(store: RecordStore, typeId: string, id: string): Promise<boolean> {
  try {
    return (await store.get(typeId, id)) !== null;
  } catch {
    return false;
  }
}

/**
 * Removes the row of step 1 whose record the store refused, so no row stays without a record.
 * A failure here leaves the row to the sweeper (it deletes a `queued` row without a record); the
 * store's refusal is what the caller gets either way.
 */
async function release(
  db: TenantDb,
  actor: Actor,
  messageId: string,
  hold: MemberHold | null,
): Promise<void> {
  try {
    await commitChange(db, {
      actor,
      action: 'inbox.message.release',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const removed = await tx.query(
          `delete from tenant.inbox_messages
            where tenant_id = $1::uuid and message_id = $2::uuid and direction = 'out'
              and state in ('queued', 'draft')
            returning message_id`,
          [tx.tenantId, messageId],
        );
        if (hold && removed.length > 0) await undoHold(tx, hold);
      },
      audit: () => ({}),
      events: () => [{ topic: INBOX_MESSAGE_RELEASED, payload: { messageId } }],
    });
  } catch {
    // Left to the sweeper; see above.
  }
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
