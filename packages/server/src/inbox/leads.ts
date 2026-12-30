// The member's side of the inbox (docs/design/part-36.md 5 and 13 L3-L4; autobuild/SPEC.md QINB.15,
// QINB.94): the lead-centred list, one lead's cross-channel timeline, the read mark, the choice
// of the conversation a reply goes to, a failed message queued again, and the operational state
// the procedures return beside records.
//
// The rule every function here keeps: a record is read only through the caller's own record
// store (`store`, the request's `ctx.store`), and operational state (a thread's channel kind and
// state, a message's delivery state and its sender's proof, a lead's unread count) is read only
// for ids that store returned in the same call.
// Every filter given to the store is built from ids the store gave
// (the lead, its conversations), never from input alone, so a timeline cannot show a
// conversation of another lead nor one the caller cannot read. `inbox_lead_state` is a copy keyed
// by tenant, type and lead id: the `unreadOnly` page takes only ids from it and the rows from
// `store.getMany`, which re-checks them and removes hidden fields.
import { type Actor, commitChange, ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import {
  type AccessPolicy,
  type AccessRule,
  type Expr,
  ExprError,
  type ExprNode,
  type ListQuery,
  mayWrite,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
} from '@erp/records';
import { evaluate } from '@erp/records/expr';
import { type InboxBindings, readBinding } from './binding.ts';
import type { ChannelKind } from './channels/contract.ts';
import { leadPeople } from './lead-scope.ts';
import { mergedStatusOf } from './leads/binding.ts';
import { UNPROVEN_KEY_CHANNELS } from './leads-resolve.ts';
import { assertMaySend, INBOX_SEND_JOB, SENT_AGAIN_SQL, takeSendPlace } from './outbound.ts';
import { InboxBindingError, inboxRecords } from './records.ts';
import { inboxText } from './text.ts';

/** The largest page of the lead list (design 13 L4) and its default. */
export const LEADS_LIMIT_MAX = 50;
/** The largest page of a timeline and of a conversation's messages, and the default. */
export const TIMELINE_LIMIT_MAX = 100;
/** The most conversations of one lead a timeline reads (the store's `in` takes 200 values). */
export const TIMELINE_CONVERSATIONS_MAX = 200;
/** The most rows one page of `scanReturned` reads (the `unreadOnly` leads, the suggestions). */
export const UNREAD_SCAN_MAX = 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The stored binding when it fits the published types; `InboxBindingError` otherwise. */
export async function boundInbox(db: TenantDb): Promise<InboxBindings> {
  const state = await readBinding(db);
  if (state.bindings) return state.bindings;
  throw state.issues.length > 0
    ? new InboxBindingError('inbox_binding_stale', state.issues)
    : new InboxBindingError('inbox_not_bound');
}

/**
 * The record of `id` when the caller's store returns it; null when it does not, also when the
 * caller has no read right on the type at all (the store's `ForbiddenError`): a record the caller
 * may not read is not found, whatever the reason.
 */
export async function readable(
  store: RecordStore,
  typeId: string,
  id: string,
): Promise<RecordRow | null> {
  try {
    return await store.get(typeId, id);
  } catch (error) {
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}

// ---------- operational state, for ids the store returned ----------

export interface ThreadState {
  channelKind: ChannelKind;
  state: 'open' | 'closed';
  lastInboundAt: string | null;
  lastMessageAt: string | null;
}

export interface DeliveryState {
  direction: 'in' | 'out';
  state: string;
  errorCode: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
}

/** What is known of a message beside its record. */
interface MessageState {
  delivery: DeliveryState;
  /**
   * Of an incoming email that is stored: `inbox_messages.sender_proven`, null where the proof of its
   * mailbox is not believed (`email/sender-proof.ts`). Null for every other message.
   */
  senderProven: boolean | null;
}

export interface LeadState {
  unreadCount: number;
  lastInboundAt: string | null;
}

const iso = (value: unknown): string | null =>
  value === null || value === undefined
    ? null
    : (value instanceof Date ? value : new Date(String(value))).toISOString();

/** Only well-formed ids reach a `uuid[]` parameter (a store id always is one). */
const idsOf = (rows: readonly { id: string }[]): string[] =>
  [...new Set(rows.map((r) => r.id))].filter((id) => UUID.test(id));

/** The thread of each conversation id (ids the store returned), with its channel's kind. */
export async function threadStates(
  db: TenantDb,
  typeId: string,
  conversationIds: readonly string[],
): Promise<Map<string, ThreadState>> {
  const ids = [...new Set(conversationIds)].filter((id) => UUID.test(id));
  const out = new Map<string, ThreadState>();
  if (ids.length === 0) return out;
  const rows = await db.read((tx) =>
    tx.query<{
      conversation_id: string;
      kind: ChannelKind;
      state: 'open' | 'closed';
      last_inbound_at: Date | null;
      last_message_at: Date | null;
    }>(
      `select t.conversation_id, c.kind, t.state, t.last_inbound_at, t.last_message_at
         from tenant.inbox_threads t
         join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
        where t.tenant_id = $1::uuid and t.type_id = $2::uuid
          and t.conversation_id = any($3::uuid[])`,
      [tx.tenantId, typeId, ids],
    ),
  );
  for (const r of rows) {
    out.set(r.conversation_id, {
      channelKind: r.kind,
      state: r.state,
      lastInboundAt: iso(r.last_inbound_at),
      lastMessageAt: iso(r.last_message_at),
    });
  }
  return out;
}

/** What is known of each message id (ids the store returned) beside its record. */
async function messageFacts(
  db: TenantDb,
  typeId: string,
  messageIds: readonly string[],
): Promise<Map<string, MessageState>> {
  const ids = [...new Set(messageIds)].filter((id) => UUID.test(id));
  const out = new Map<string, MessageState>();
  if (ids.length === 0) return out;
  const rows = await db.read((tx) =>
    tx.query<{
      message_id: string;
      direction: 'in' | 'out';
      state: string;
      error_code: string | null;
      sent_at: Date | null;
      delivered_at: Date | null;
      read_at: Date | null;
      failed_at: Date | null;
      sender_proven: boolean | null;
    }>(
      `select message_id, direction, state, error_code, sent_at, delivered_at, read_at, failed_at,
              case when direction = 'in' and state <> 'staged' then sender_proven end
                as sender_proven
         from tenant.inbox_messages
        where tenant_id = $1::uuid and type_id = $2::uuid and message_id = any($3::uuid[])`,
      [tx.tenantId, typeId, ids],
    ),
  );
  for (const r of rows) {
    out.set(r.message_id, {
      delivery: {
        direction: r.direction,
        state: r.state,
        errorCode: r.error_code,
        sentAt: iso(r.sent_at),
        deliveredAt: iso(r.delivered_at),
        readAt: iso(r.read_at),
        failedAt: iso(r.failed_at),
      },
      senderProven: r.sender_proven,
    });
  }
  return out;
}

/** The inbox state of each lead id (ids the store returned). */
export async function leadStates(
  db: TenantDb,
  typeId: string,
  leadIds: readonly string[],
): Promise<Map<string, LeadState>> {
  const ids = [...new Set(leadIds)].filter((id) => UUID.test(id));
  const out = new Map<string, LeadState>();
  if (ids.length === 0) return out;
  const rows = await db.read((tx) =>
    tx.query<{ lead_id: string; unread_count: number; last_inbound_at: Date | null }>(
      `select lead_id, unread_count, last_inbound_at from tenant.inbox_lead_state
        where tenant_id = $1::uuid and type_id = $2::uuid and lead_id = any($3::uuid[])`,
      [tx.tenantId, typeId, ids],
    ),
  );
  for (const r of rows) {
    out.set(r.lead_id, {
      unreadCount: Number(r.unread_count),
      lastInboundAt: iso(r.last_inbound_at),
    });
  }
  return out;
}

// ---------- items ----------

export interface ConversationItem {
  row: RecordRow;
  channelKind: ChannelKind | null;
  state: 'open' | 'closed' | null;
}

export interface MessageItem {
  row: RecordRow;
  conversationId: string;
  channel: ChannelKind | null;
  deliveryState: DeliveryState | null;
  /**
   * Of an incoming email that is stored: whether its sender is proven; null where nothing is known,
   * and for a caller from whom the text of messages is hidden.
   */
  senderProven: boolean | null;
}

export interface LeadItem {
  row: RecordRow;
  channels: string[];
  lastMessagePreview: string | null;
  lastChannel: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  /** Null, too, for a caller from whom `last_message_at` or the text of messages is hidden. */
  lastInboundAt: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Conversation rows the store returned, each with its thread. */
export async function conversationItems(
  db: TenantDb,
  b: InboxBindings,
  rows: readonly RecordRow[],
): Promise<ConversationItem[]> {
  const threads = await threadStates(db, b.inbox_conversation.typeId, idsOf(rows));
  return rows.map((row) => {
    const thread = threads.get(row.id);
    return { row, channelKind: thread?.channelKind ?? null, state: thread?.state ?? null };
  });
}

/**
 * Whether the caller of `store` may read no message at all, or their text is hidden from them. The store
 * decides: it refuses a question about a type the caller may not read and about a field hidden from
 * them, whatever it holds (docs/contracts/permissions.md §3.1, §3.5). The question names an id no message
 * has, so it is one lookup and the answer says nothing of what is stored. A caller who may read some
 * messages only is refused nothing.
 */
export async function hidesText(store: RecordStore, b: InboxBindings): Promise<boolean> {
  return hidesField(store, b.inbox_message.typeId, b.inbox_message.fields.body);
}

/** `hidesText` for the field `fieldId` of `typeId`. */
async function hidesField(store: RecordStore, typeId: string, fieldId: string): Promise<boolean> {
  const filter = expr({
    op: 'and',
    args: [eq('id', newId()), { op: 'empty', arg: { field: fieldId } }],
  });
  try {
    await store.list({ typeId, filter, limit: 1 });
    return false;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof ValidationError) return true;
    throw error;
  }
}

/**
 * Message rows the store returned, each with its conversation, that conversation's channel kind
 * (from `channels`, the threads of conversations the store returned), its delivery state and
 * whether its sender is proven. What is known of the sender goes with the text: a caller from whom it
 * is hidden does not learn it. A row without a text may be an e-mail without one, so the store is asked
 * then.
 */
async function messageItems(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  rows: readonly RecordRow[],
  channels: ReadonlyMap<string, ThreadState>,
): Promise<MessageItem[]> {
  const states = await messageFacts(db, b.inbox_message.typeId, idsOf(rows));
  const { conversation: field, body } = b.inbox_message.fields;
  const judged = rows.find((row) => (states.get(row.id)?.senderProven ?? null) !== null);
  const tellsSender =
    judged !== undefined &&
    (rows.some((row) => row.values[body] !== undefined) || !(await hidesText(store, b)));
  return rows.map((row) => {
    const conversationId = String(row.values[field] ?? '');
    const known = states.get(row.id);
    return {
      row,
      conversationId,
      channel: channels.get(conversationId)?.channelKind ?? null,
      deliveryState: known?.delivery ?? null,
      senderProven: tellsSender ? (known?.senderProven ?? null) : null,
    };
  });
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/**
 * Lead rows the store returned, with the fields the list shows and their inbox state. When the customer
 * last wrote goes with the record's own time of the last message and with the text of messages: a caller
 * from whom either is hidden is not told it.
 */
async function leadItems(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  rows: readonly RecordRow[],
): Promise<LeadItem[]> {
  const states = await leadStates(db, b.lead.typeId, idsOf(rows));
  const f = b.lead.fields;
  const tellsTime =
    rows.some((row) => row.values[f.last_message_at] !== undefined) && !(await hidesText(store, b));
  return rows.map((row) => {
    const channels = row.values[f.channels];
    const state = states.get(row.id);
    return {
      row,
      channels: Array.isArray(channels) ? channels.filter((c) => typeof c === 'string') : [],
      lastMessagePreview: text(row.values[f.last_message_preview]),
      lastChannel: text(row.values[f.last_channel]),
      lastMessageAt: text(row.values[f.last_message_at]),
      unreadCount: state?.unreadCount ?? 0,
      lastInboundAt: (tellsTime && state?.lastInboundAt) || null,
    };
  });
}

// ---------- expressions ----------

const expr = (root: ExprNode): Expr => ({ v: 1, root });
const eq = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const anyOf = (field: string, values: readonly string[]): ExprNode => ({
  op: 'in',
  left: { field },
  right: values.map((value) => ({ value })),
});
const and = (nodes: ExprNode[]): ExprNode | null =>
  nodes.length === 0
    ? null
    : nodes.length === 1
      ? (nodes[0] as ExprNode)
      : { op: 'and', args: nodes };

// ---------- conversations and messages ----------

/** A conversation the caller may read; `NotFoundError` otherwise. */
export async function readableConversation(
  store: RecordStore,
  b: InboxBindings,
  id: string,
): Promise<RecordRow> {
  const row = await readable(store, b.inbox_conversation.typeId, id);
  if (!row) throw new NotFoundError();
  return row;
}

/**
 * One page of a conversation's messages, newest first (`sent_at`, then id: the store's keyset),
 * each with its delivery state. `NotFoundError` unless the caller may read the conversation.
 */
export async function conversationMessages(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  input: { conversationId: string; cursor?: string; limit?: number },
): Promise<Page<MessageItem>> {
  const conversation = await readableConversation(store, b, input.conversationId);
  const page = await store.list({
    typeId: b.inbox_message.typeId,
    filter: expr(eq(b.inbox_message.fields.conversation, conversation.id)),
    sort: [{ field: b.inbox_message.fields.sent_at, dir: 'desc' }],
    limit: Math.min(input.limit ?? TIMELINE_LIMIT_MAX, TIMELINE_LIMIT_MAX),
    ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
  });
  const threads = await threadStates(db, b.inbox_conversation.typeId, [conversation.id]);
  // Only messages of the conversation read above (the filter says so; this keeps it so).
  const rows = page.rows.filter(
    (r) => r.values[b.inbox_message.fields.conversation] === conversation.id,
  );
  return { items: await messageItems(db, store, b, rows, threads), nextCursor: page.nextCursor };
}

/** The message rows of `ids` the caller may read, as items (after a send). */
export async function messageItemOf(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  messageId: string,
): Promise<MessageItem> {
  const row = await readable(store, b.inbox_message.typeId, messageId);
  if (!row) throw new NotFoundError();
  const conversationId = row.values[b.inbox_message.fields.conversation];
  // The channel kind only for a conversation the caller may read.
  const conversation =
    typeof conversationId === 'string'
      ? await readable(store, b.inbox_conversation.typeId, conversationId)
      : null;
  const threads = conversation
    ? await threadStates(db, b.inbox_conversation.typeId, [conversation.id])
    : new Map<string, ThreadState>();
  const [item] = await messageItems(db, store, b, [row], threads);
  return item as MessageItem;
}

/**
 * The conversations of a lead the caller may read, newest first, at most
 * `TIMELINE_CONVERSATIONS_MAX`; the filter is the lead id the store returned. None when the
 * caller has no read right on conversations.
 */
async function leadConversations(
  store: RecordStore,
  b: InboxBindings,
  lead: RecordRow,
): Promise<RecordRow[]> {
  const c = b.inbox_conversation.fields;
  try {
    const page = await store.list({
      typeId: b.inbox_conversation.typeId,
      filter: expr(eq(c.lead, lead.id)),
      sort: [{ field: c.last_message_at, dir: 'desc' }],
      limit: TIMELINE_CONVERSATIONS_MAX,
    });
    return page.rows.filter((r) => r.values[c.lead] === lead.id);
  } catch (error) {
    // No read right on conversations at all: none of them is readable.
    if (error instanceof ForbiddenError) return [];
    throw error;
  }
}

/**
 * The conversation a member's reply to `leadId` goes to (design 13 L4): `conversationId` when
 * given (it must be readable and the lead's), else the lead's readable conversation with the
 * latest inbound message, on `channel` when given. `NotFoundError` when the lead or the given
 * conversation is not readable or not the lead's; `ValidationError` `inbox_no_channel` when the
 * lead has no readable conversation there, `inbox_leads_merged` when it was merged into another.
 *
 * The one place where the server, not the member, picks a lead's conversation (every other send
 * names its own). It never picks a website chat, whose visitor may have typed the address of the
 * person the member means, unless that visitor is alone on the lead (review repair F-2): the
 * member answers such a chat by naming it.
 */
export async function replyConversation(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  input: { leadId: string; conversationId?: string; channel?: string },
): Promise<string> {
  const lead = await readable(store, b.lead.typeId, input.leadId);
  if (!lead) throw new NotFoundError();
  // Its conversations are the kept lead's now.
  const merged = await mergedStatusOf(db, b.lead.typeId);
  if (merged && lead.values[merged.fieldId] === merged.value) {
    throw new ValidationError([
      {
        path: 'leadId',
        code: 'inbox_leads_merged',
        message: inboxText('error.inbox_leads_merged'),
      },
    ]);
  }
  if (input.conversationId !== undefined) {
    const conversation = await readableConversation(store, b, input.conversationId);
    if (conversation.values[b.inbox_conversation.fields.lead] !== lead.id) {
      throw new NotFoundError();
    }
    if (input.channel !== undefined) {
      const thread = (await threadStates(db, b.inbox_conversation.typeId, [conversation.id])).get(
        conversation.id,
      );
      if (thread?.channelKind !== input.channel) throw noChannel('channel');
    }
    return conversation.id;
  }
  const conversations = await leadConversations(store, b, lead);
  const threads = await threadStates(db, b.inbox_conversation.typeId, idsOf(conversations));
  const typed = (thread: ThreadState) => UNPROVEN_KEY_CHANNELS.includes(thread.channelKind);
  let visitorAlone = false;
  if ([...threads.values()].some(typed)) {
    const people = await leadPeople(db, lead.id);
    visitorAlone = !people.proven && people.identities === 1;
  }
  const time = (at: string | null) => (at === null ? Number.NEGATIVE_INFINITY : Date.parse(at));
  const candidates = conversations
    .map((row) => ({ row, thread: threads.get(row.id) }))
    .filter(
      (c): c is { row: RecordRow; thread: ThreadState } =>
        c.thread !== undefined &&
        (input.channel === undefined || c.thread.channelKind === input.channel) &&
        (visitorAlone || !typed(c.thread)),
    )
    .sort(
      (x, y) =>
        time(y.thread.lastInboundAt) - time(x.thread.lastInboundAt) ||
        time(y.thread.lastMessageAt) - time(x.thread.lastMessageAt) ||
        (x.row.id < y.row.id ? 1 : -1),
    );
  const chosen = candidates[0];
  if (!chosen) throw noChannel(input.channel === undefined ? 'leadId' : 'channel');
  return chosen.row.id;
}

const noChannel = (path: string) =>
  new ValidationError([
    { path, code: 'inbox_no_channel', message: inboxText('error.inbox_no_channel') },
  ]);

/** The parts of a member's request the functions that write use (a `TenantContext` is one). */
export interface InboxCaller {
  db: TenantDb;
  actor: Actor;
  /** The caller's own record store (`ctx.store`). */
  store: RecordStore;
  /** The schema and the policy that store was built with. */
  schema: SchemaView;
  policy: AccessPolicy;
}

/** Whether the caller's policy lets them update the record `id` of `typeId` as it is stored now. */
export function mayUpdate(caller: InboxCaller, typeId: string, id: string): Promise<boolean> {
  return mayWrite(
    { db: caller.db, schema: caller.schema, policy: caller.policy, actor: caller.actor },
    typeId,
    id,
    'update',
  );
}

/**
 * The conversation `id` when the caller may read it (`NotFoundError` otherwise) and update it
 * (`ForbiddenError` otherwise).
 */
export async function updatableConversation(
  caller: InboxCaller,
  b: InboxBindings,
  id: string,
): Promise<RecordRow> {
  const row = await readableConversation(caller.store, b, id);
  if (!(await mayUpdate(caller, b.inbox_conversation.typeId, row.id))) throw new ForbiddenError();
  return row;
}

/** The caller's policy with their update rule on `typeId` replaced by `rule`, for a question to the store. */
function askedAs(caller: InboxCaller, typeId: string, rule: AccessRule): InboxCaller | null {
  const { policy } = caller;
  const own = policy.types[typeId] ?? policy.all;
  if (!own) return null;
  // The store decides a rule on a stored row for an update: here it is given the rule that is asked.
  return {
    ...caller,
    policy: { ...policy, types: { ...policy.types, [typeId]: { ...own, update: rule } } },
  };
}

/** Whether the store lets the caller's create rule on messages hold on the message as it is stored. */
function mayHaveCreated(caller: InboxCaller, typeId: string, id: string): Promise<boolean> {
  const rule = caller.policy.types[typeId] ?? caller.policy.all;
  const asked = rule && askedAs(caller, typeId, rule.create);
  return asked ? mayUpdate(asked, typeId, id) : Promise.resolve(false);
}

/** The condition that holds on no record (docs/contracts/permissions.md 2.2). */
const NEVER: Expr = { v: 1, root: { op: 'or', args: [] } };

/**
 * Refuses (`ForbiddenError`) a caller who could not send the message `row` (as the system store gives
 * it) with `values` as a message of theirs: `assertMaySend`, and their create rule must hold on that
 * message, theirs and written by them, as the store asks of a new one (permissions.md 4.2): its
 * condition, or a branch of a link rule. Every condition, also a branch's, is judged on the message as
 * theirs; whether the caller may read, or update, the record a branch points to is the same whoever
 * writes, so the store decides that on the message as it is stored. A condition that does not compile never allows (1.6).
 */
export async function assertMaySendAs(
  caller: InboxCaller,
  b: InboxBindings,
  row: RecordRow,
  values: Record<string, unknown> = {},
): Promise<void> {
  const { schema, policy, actor } = caller;
  const { typeId, fields } = b.inbox_message;
  assertMaySend(policy, b);
  const { when, via } = (policy.types[typeId] ?? policy.all)?.create ?? {};
  if (when === undefined && via === undefined) return;
  const type = schema.types.find((t) => t.id === typeId);
  if (!type || (via !== undefined && !Array.isArray(via))) throw new ForbiddenError();
  const theirs = {
    ...row,
    ownerId: actor.userId,
    createdBy: actor.userId,
    values: {
      ...row.values,
      [fields.author]: 'member',
      [fields.author_user]: actor.userId,
      ...values,
    } as RecordRow['values'],
  };
  const scope = { user: { id: actor.userId }, now: new Date().toISOString() };
  const holds = (condition: Expr): boolean => {
    try {
      return evaluate(condition, { type, row: theirs }, scope);
    } catch (error) {
      if (error instanceof ExprError) throw new ForbiddenError();
      throw error;
    }
  };
  // All of them are judged, so one that does not compile refuses whatever the others say.
  const own = when !== undefined && holds(when);
  const open = (via ?? [])
    .filter((branch) => branch.when === undefined || holds(branch.when))
    // Its condition is judged; what it asks of the record it points to (`action`) is the store's.
    .map(({ when: _judged, ...branch }) => branch);
  if (own) return;
  const linked =
    open.length > 0 && askedAs(caller, typeId, { allow: true, when: NEVER, via: open });
  if (!linked || !(await mayUpdate(linked, typeId, row.id))) throw new ForbiddenError();
}

/**
 * Queues a `failed` outbound message again, in one `commitChange` with the send job's event. It makes a
 * message leave, so it asks what `inbox.messages.send` asks (TINB4S08e), before anything is written:
 * `NotFoundError` unless the caller may read the message, its conversation and the lead of that;
 * `ForbiddenError` without the update right on the conversation or the right to send it as their own
 * (`assertMaySendAs`), and when the create right has a condition that does not hold on the message as it
 * is, somebody else's; `ValidationError` `member_required` for a
 * session without a user, `inbox_not_failed` when it is no failed outbound message of the conversation,
 * and `inbox_send_limit` when the channel sent all it may today: each retry counts in its day.
 */
export async function retryMessage(
  caller: InboxCaller,
  b: InboxBindings,
  messageId: string,
): Promise<{ state: string }> {
  const { db, actor, store } = caller;
  const m = b.inbox_message;
  const row = await readable(store, m.typeId, messageId);
  const conversationId = row?.values[m.fields.conversation];
  if (!row || typeof conversationId !== 'string') throw new NotFoundError();
  const conversation = await updatableConversation(caller, b, conversationId);
  const leadId = conversation.values[b.inbox_conversation.fields.lead];
  if (typeof leadId !== 'string' || !(await readable(store, b.lead.typeId, leadId))) {
    throw new NotFoundError();
  }
  const { store: system } = await inboxRecords(db.tenantId, { requestId: actor.requestId });
  const whole = await system.get(m.typeId, row.id);
  if (!whole) throw new NotFoundError();
  await assertMaySendAs(caller, b, whole);
  if (!(await mayHaveCreated(caller, m.typeId, row.id))) throw new ForbiddenError();

  if (!actor.userId) {
    throw new ValidationError([{ path: 'messageId', code: 'member_required' }]);
  }
  return commitChange(db, {
    actor,
    action: 'inbox.message.retry',
    object: { kind: 'inbox_message', id: row.id },
    authorize: async () => {},
    validate: async (tx) => {
      const [failed] = await tx.query<{ channel_id: string }>(
        `select channel_id from tenant.inbox_messages
          where tenant_id = $1::uuid and message_id = $2::uuid and type_id = $3::uuid
            and conversation_id = $4::uuid and direction = 'out' and state = 'failed'
          for update`,
        [tx.tenantId, row.id, m.typeId, conversation.id],
      );
      if (!failed) {
        throw new ValidationError([
          {
            path: 'messageId',
            code: 'inbox_not_failed',
            message: inboxText('error.inbox_not_failed'),
          },
        ]);
      }
      await takeSendPlace(tx, failed.channel_id, 'messageId');
    },
    apply: async (tx) => {
      await tx.query(
        `update tenant.inbox_messages
            set state = 'queued', error_code = null, failed_at = null,
                sent_again = ${SENT_AGAIN_SQL}, queued_at = now(), updated_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, row.id],
      );
      return { state: 'queued' };
    },
    audit: () => ({}),
    events: () => [jobEvent(INBOX_SEND_JOB, { messageId: row.id })],
  });
}

// ---------- leads ----------

export interface LeadListInput {
  filter?: { channel?: string; assignee?: string | null; unreadOnly?: boolean };
  cursor?: string;
  limit?: number;
}

/** Where a scan is: a row's time to the microsecond (`…T…Z`) and its id, newest first. */
export interface ScanPosition {
  at: string;
  id: string;
}
/** Which list a scan cursor is of: `u` the `unreadOnly` leads, `s` the merge suggestions. */
type ScanList = 'u' | 's';

const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const invalidCursor = () => new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);

/** The cursor of `list` that names `position`; without its time when that is hidden from the caller. */
function encodeScan(list: ScanList, position: Omit<ScanPosition, 'at'> & { at?: string }): string {
  const { at, id } = position;
  return Buffer.from(JSON.stringify({ v: 1, [list]: 1, at, id })).toString('base64url');
}

/** What the cursor names. `timed`: with its time; else a cursor that names a time is refused. */
function decodeScan(list: ScanList, cursor: string, timed: boolean): ScanPosition {
  if (!BASE64URL.test(cursor) || cursor.length > 400) throw invalidCursor();
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const c = data as Record<string, unknown> | null;
  if (
    typeof c !== 'object' ||
    c === null ||
    c.v !== 1 ||
    c[list] !== 1 ||
    (timed && (typeof c.at !== 'string' || !AT.test(c.at))) ||
    typeof c.id !== 'string' ||
    !UUID.test(c.id) ||
    Object.keys(c).length !== (timed ? 4 : 3)
  ) {
    throw invalidCursor();
  }
  return { at: timed ? String(c.at) : '', id: c.id };
}

/**
 * One page of a list whose rows the inbox keeps and whose records the caller's store re-checks:
 * rows are read in chunks (`read`), `returned` answers the item of each row whose records the store
 * returned, until `limit` items meet `keep`, the rows end, or `UNREAD_SCAN_MAX` rows were read. The
 * cursor names only a row that was returned in this call (TINBS14, F-19): one the caller may not
 * read is never named, nor its time. When the scan ends on `UNREAD_SCAN_MAX` rows without one that
 * was returned, there is nothing the cursor may name, and the list ends there.
 *
 * A full page has a cursor as soon as any row follows it. With `quiet` only when a row that is
 * returned follows (looked for up to the same `UNREAD_SCAN_MAX`), so that a cursor to an empty page
 * does not tell of rows the caller may not read.
 *
 * `timeOf`: the time of the rows is hidden from the caller. Then the cursor names the row alone, its
 * time is read here (null: there is no such row for them), and no cursor with a time of the caller's own choice is
 * taken, which would find the hidden time out by asking.
 */
export async function scanReturned<P extends ScanPosition, T>(scan: {
  list: ScanList;
  cursor: string | undefined;
  limit: number;
  /** The next `count` rows after `after`, newest first. */
  read(after: ScanPosition | null, count: number): Promise<P[]>;
  /** The item of each row the caller may read, by the row's id. */
  returned(rows: P[]): Promise<ReadonlyMap<string, T>>;
  keep?(item: T): boolean;
  quiet?: boolean;
  timeOf?(id: string): Promise<string | null>;
}): Promise<Page<T>> {
  const { list, limit } = scan;
  const kept: T[] = [];
  /** Where the next chunk starts: the last row read, shown or not. */
  let position =
    scan.cursor === undefined ? null : decodeScan(list, scan.cursor, scan.timeOf === undefined);
  if (position && scan.timeOf) {
    const at = await scan.timeOf(position.id);
    if (at === null) throw invalidCursor();
    position = { ...position, at };
  }
  /** The last row that was returned: the only position a cursor may name. */
  let anchor: ScanPosition | null = null;
  /** Whether rows may follow `anchor` (unknown until a chunk ends short). */
  let more = true;
  let scanned = 0;
  while ((kept.length < limit || scan.quiet === true) && scanned < UNREAD_SCAN_MAX) {
    // A full page only looks for the next returned row: in large chunks, however short the page.
    const chunk = (kept.length < limit ? limit : LEADS_LIMIT_MAX) + 1;
    const count = Math.min(chunk, UNREAD_SCAN_MAX - scanned);
    const rows = await scan.read(position, count);
    scanned += rows.length;
    const items = rows.length === 0 ? new Map<string, T>() : await scan.returned(rows);
    let full = false;
    let follows = false;
    let rest = 0;
    for (const [i, row] of rows.entries()) {
      position = { at: row.at, id: row.id };
      const item = items.get(row.id);
      if (item === undefined) continue;
      if (kept.length === limit) {
        follows = true;
        break;
      }
      anchor = position;
      if (scan.keep && !scan.keep(item)) continue;
      kept.push(item);
      if (kept.length === limit && scan.quiet !== true) {
        full = true;
        rest = rows.length - i - 1;
        break;
      }
    }
    if (follows) break;
    if (full) {
      // Rows read after the last one shown, or a full chunk: more may follow.
      more = rest > 0 || rows.length === count;
      break;
    }
    if (rows.length < count) {
      more = false;
      break;
    }
  }
  if (!more || !anchor) return { items: kept, nextCursor: null };
  return { items: kept, nextCursor: encodeScan(list, scan.timeOf ? { id: anchor.id } : anchor) };
}

type MergedStatus = Awaited<ReturnType<typeof mergedStatusOf>>;

/** The record filter of the list's `channel` and `assignee`, without merged leads; null for none. */
function leadFilter(
  b: InboxBindings,
  filter: LeadListInput['filter'],
  merged: MergedStatus,
): ExprNode | null {
  const f = b.lead.fields;
  const nodes: ExprNode[] = [];
  // `ne` also holds for an empty status, that of a lead from before the field existed.
  if (merged) {
    nodes.push({ op: 'ne', left: { field: merged.fieldId }, right: { value: merged.value } });
  }
  if (filter?.channel !== undefined) {
    nodes.push({ op: 'hasAny', left: { field: f.channels }, right: [{ value: filter.channel }] });
  }
  if (filter?.assignee === null) nodes.push({ op: 'empty', arg: { field: f.assignee } });
  else if (filter?.assignee !== undefined) nodes.push(eq(f.assignee, filter.assignee));
  return and(nodes);
}

/** True when a row the store returned meets the list's `channel` and `assignee` and is not merged. */
function meetsFilter(
  b: InboxBindings,
  row: RecordRow,
  filter: LeadListInput['filter'],
  merged: MergedStatus,
): boolean {
  const f = b.lead.fields;
  if (merged && row.values[merged.fieldId] === merged.value) return false;
  if (filter?.channel !== undefined) {
    const channels = row.values[f.channels];
    if (!Array.isArray(channels) || !channels.includes(filter.channel)) return false;
  }
  if (filter?.assignee === null) return row.values[f.assignee] === undefined;
  if (filter?.assignee !== undefined) return row.values[f.assignee] === filter.assignee;
  return true;
}

/**
 * `inbox.leads.list` (design 13 L4): the leads the caller may read, by `last_message_at` desc,
 * through `store.list`; with `unreadOnly` a keyset page over `inbox_lead_state` whose ids go
 * through `store.getMany` (order kept, unreadable leads and those the filter does not meet
 * dropped, so the page may be short). With a lead binding, leads merged into another one are left
 * out (TINB4S04). To a caller who may not see the status the store refuses a filter on it: they get
 * the list without that filter, less the leads the inbox itself knows to be merged.
 */
export async function listLeads(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  input: LeadListInput,
): Promise<Page<LeadItem>> {
  const limit = Math.min(Math.max(1, input.limit ?? LEADS_LIMIT_MAX), LEADS_LIMIT_MAX);
  const merged = await mergedStatusOf(db, b.lead.typeId);
  if (input.filter?.unreadOnly === true) return unreadLeads(db, store, b, input, limit, merged);
  const pageOf = (status: MergedStatus) => {
    const filter = leadFilter(b, input.filter, status);
    const query: ListQuery = {
      typeId: b.lead.typeId,
      sort: [{ field: b.lead.fields.last_message_at, dir: 'desc' }],
      limit,
      ...(filter ? { filter: expr(filter) } : {}),
      ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
    };
    return store.list(query);
  };
  try {
    const page = await pageOf(merged);
    return { items: await leadItems(db, store, b, page.rows), nextCursor: page.nextCursor };
  } catch (error) {
    if (!merged || !isUnknownField(error)) throw error;
  }
  // The status is hidden from the caller, or gone (or it is another field of the filter, which is
  // refused again here).
  const page = await pageOf(null);
  const gone = await mergedAmong(db, idsOf(page.rows));
  const rows = page.rows.filter((row) => !gone.has(row.id));
  return { items: await leadItems(db, store, b, rows), nextCursor: page.nextCursor };
}

const isUnknownField = (error: unknown): boolean =>
  error instanceof ValidationError &&
  error.issues.some((i) => i.path === 'filter' && i.code === 'unknown_field');

/** Which of the leads (ids the store returned) a finished merge moved into another one. */
async function mergedAmong(db: TenantDb, leadIds: readonly string[]): Promise<Set<string>> {
  if (leadIds.length === 0) return new Set();
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select l.id from unnest($2::uuid[]) as l (id)
        where exists (select 1 from tenant.inbox_merge_suggestions m
                       where m.tenant_id = $1::uuid and m.state = 'merged'
                         and (m.lead_id = l.id or m.other_lead_id = l.id)
                         and m.keep_lead_id <> l.id)`,
      [tx.tenantId, [...leadIds]],
    ),
  );
  return new Set(rows.map((r) => r.id));
}

/** The next `count` unread state rows after `after` (newest first), by lead id. */
async function unreadStates(
  db: TenantDb,
  typeId: string,
  after: ScanPosition | null,
  count: number,
): Promise<ScanPosition[]> {
  const rows = await db.read((tx) =>
    tx.query<{ lead_id: string; at: string }>(
      `select lead_id,
              to_char(last_message_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
         from tenant.inbox_lead_state
        where tenant_id = $1::uuid and type_id = $2::uuid and unread_count > 0
          and last_message_at is not null
          and ($3::timestamptz is null or (last_message_at, lead_id) < ($3::timestamptz, $4::uuid))
        order by last_message_at desc, lead_id desc
        limit $5`,
      [tx.tenantId, typeId, after?.at ?? null, after?.id ?? null, count],
    ),
  );
  return rows.map((row) => ({ at: row.at, id: row.lead_id }));
}

/** The time `unreadStates` gives the lead of a cursor, also when it was read since; null without one. */
async function unreadTime(db: TenantDb, typeId: string, leadId: string): Promise<string | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ at: string }>(
      `select to_char(last_message_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
         from tenant.inbox_lead_state
        where tenant_id = $1::uuid and type_id = $2::uuid and lead_id = $3::uuid
          and last_message_at is not null`,
      [tx.tenantId, typeId, leadId],
    ),
  );
  return row?.at ?? null;
}

/**
 * The `unreadOnly` page (`scanReturned`): the lead ids of the state rows are re-checked by
 * `store.getMany`, which drops the leads the caller may not read and removes hidden fields. The time it
 * is sorted by is the record's `last_message_at`: a caller from whom that is hidden gets no cursor with it.
 */
async function unreadLeads(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  input: LeadListInput,
  limit: number,
  merged: MergedStatus,
): Promise<Page<LeadItem>> {
  const typeId = b.lead.typeId;
  const untold = await hidesField(store, typeId, b.lead.fields.last_message_at);
  const page = await scanReturned({
    list: 'u',
    cursor: input.cursor,
    limit,
    // Of a lead the caller may not read, as of none, nothing is said.
    ...(untold
      ? {
          timeOf: async (id: string) =>
            (await readable(store, typeId, id)) ? unreadTime(db, typeId, id) : null,
        }
      : {}),
    read: (after, count) => unreadStates(db, typeId, after, count),
    returned: async (states) => {
      const rows = await store.getMany(
        typeId,
        states.map((state) => state.id),
      );
      return new Map(rows.map((row) => [row.id, row]));
    },
    keep: (row) => meetsFilter(b, row, input.filter, merged),
  });
  return { items: await leadItems(db, store, b, page.items), nextCursor: page.nextCursor };
}

/** Of the conversations `ids` (at most 200) those the caller may read that are the lead's. */
async function conversationsAmong(
  store: RecordStore,
  b: InboxBindings,
  lead: RecordRow,
  ids: readonly string[],
): Promise<RecordRow[]> {
  const rows = await store.getMany(b.inbox_conversation.typeId, [...ids]);
  return rows.filter((r) => r.values[b.inbox_conversation.fields.lead] === lead.id);
}

/**
 * `inbox.leads.timeline` (design 13 L4): the messages of the lead's conversations the caller may
 * read, newest first (`sent_at`, then id), through `store.list` with a filter of conversation ids
 * the store returned. `NotFoundError` unless the caller may read the lead. `among`: only these
 * conversations of the lead (the AI's turn: the conversation's scope, `lead-scope.ts`).
 */
export async function leadTimeline(
  db: TenantDb,
  store: RecordStore,
  b: InboxBindings,
  input: { leadId: string; cursor?: string; limit?: number; among?: readonly string[] },
): Promise<Page<MessageItem>> {
  const lead = await readable(store, b.lead.typeId, input.leadId);
  if (!lead) throw new NotFoundError();
  const conversations = input.among
    ? await conversationsAmong(store, b, lead, input.among)
    : await leadConversations(store, b, lead);
  if (conversations.length === 0) return { items: [], nextCursor: null };
  // In id order, so the filter (and so the cursor) stays the same while the set does.
  const ids = idsOf(conversations).sort();
  const m = b.inbox_message.fields;
  const page = await store.list({
    typeId: b.inbox_message.typeId,
    filter: expr(anyOf(m.conversation, ids)),
    sort: [{ field: m.sent_at, dir: 'desc' }],
    limit: Math.min(Math.max(1, input.limit ?? TIMELINE_LIMIT_MAX), TIMELINE_LIMIT_MAX),
    ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
  });
  const allowed = new Set(ids);
  const rows = page.rows.filter((r) => allowed.has(String(r.values[m.conversation])));
  const threads = await threadStates(db, b.inbox_conversation.typeId, ids);
  return { items: await messageItems(db, store, b, rows, threads), nextCursor: page.nextCursor };
}

/**
 * `inbox.leads.markRead`: the lead's unread count 0, with when and by whom, in one
 * `commitChange`. `NotFoundError` unless the caller may read the lead.
 */
export async function markLeadRead(
  db: TenantDb,
  actor: Actor,
  store: RecordStore,
  b: InboxBindings,
  leadId: string,
): Promise<void> {
  const lead = await readable(store, b.lead.typeId, leadId);
  if (!lead) throw new NotFoundError();
  await commitChange(db, {
    actor,
    action: 'inbox.lead.read',
    object: { kind: 'lead', id: lead.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `update tenant.inbox_lead_state
            set unread_count = 0, last_read_at = now(), last_read_by = $4::uuid, updated_at = now()
          where tenant_id = $1::uuid and lead_id = $2::uuid and type_id = $3::uuid`,
        [tx.tenantId, lead.id, b.lead.typeId, actor.userId],
      );
    },
    audit: () => ({}),
    events: () => [{ topic: 'inbox.lead.read', payload: { leadId: lead.id } }],
  });
}
