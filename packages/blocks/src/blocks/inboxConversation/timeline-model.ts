// What the timeline of `inboxConversation` shows of a lead's messages, without React: the fields
// it reads, what one message says, the days between them, and what is new.
import type { ResolvedRecordType } from '@erp/config';
import { type KeyedType, keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { dayKey } from '../../inbox/times.tsx';
import type {
  InboxAttempt,
  InboxConversationItem,
  InboxMessageItem,
  InboxRefusal,
} from '../../inbox.ts';

export interface ConversationFields {
  message: KeyedType;
  conversation: KeyedType;
}

/**
 * The two types by field key, or null when a type or a field the block needs is not there. Of the
 * lead only the type is needed: who may not see its name still reads the messages.
 */
export function conversationFields(
  recordTypes: readonly ResolvedRecordType[],
): ConversationFields | null {
  const message = keyedType(recordTypes, 'inbox_message', REQUIRED_FIELD_KEYS.inbox_message, [
    ...['author', 'author_user', 'email_subject', 'attachments', 'template_name'],
  ]);
  const conversation = keyedType(
    recordTypes,
    'inbox_conversation',
    REQUIRED_FIELD_KEYS.inbox_conversation,
    // What tells two conversations of one channel apart.
    ['subject', 'customer_email', 'customer_phone', 'last_message_at'],
  );
  if (!message || !conversation || !recordTypes.some((t) => t.key === 'lead')) return null;
  if (message.missing.length > 0 || conversation.missing.length > 0) return null;
  return { message, conversation };
}

const AUTHORS = ['customer', 'member', 'ai', 'system'] as const;
export type Author = (typeof AUTHORS)[number];

/** One message as it is drawn. */
export interface MessageView {
  side: 'in' | 'out';
  /** Null: the member may not see who wrote, or it is an author this version does not know. */
  author: Author | null;
  authorUser: string | null;
  sentAt: string;
  subject: string;
  body: string;
  /** The files it carries, as far as the member may see the field. */
  fileIds: readonly string[];
  /** It is known to be no approved message of WhatsApp. */
  isText: boolean;
  /** Where an outgoing message is on its way; null for an incoming one or when unknown. */
  delivery: string | null;
  errorCode: string | null;
  /** The channel took it once: a failure that came later is one of the delivery. */
  wasSent: boolean;
  /** A draft of the AI that waits for a member. */
  draft: boolean;
  /** An e-mail of the customer whose sender's address could not be confirmed. */
  senderNotConfirmed: boolean;
}

/**
 * Whether the sender of an e-mail is confirmed. No answer of the API carries it yet (chain A adds
 * it), so it is declared here; it moves to `InboxMessageItem` when the contract has it.
 */
export type WithSender = InboxMessageItem & { senderProven?: boolean | null };
const provenOf = (item: WithSender) => item.senderProven;

/** Whether the customer wrote it. */
export const isIncoming = ({ deliveryState, row }: InboxMessageItem, message: KeyedType): boolean =>
  (deliveryState?.direction ?? row.values[message.field('direction') ?? '']) === 'in';

/** Blanks, and characters that draw nothing (direction marks, zero-width spaces), are no text. */
const VISIBLE = /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;

export function messageView(
  item: InboxMessageItem,
  message: KeyedType,
  channel: string | null,
): MessageView {
  const value = (key: string): unknown => {
    const id = message.field(key);
    return id === undefined ? undefined : item.row.values[id];
  };
  const text = (key: string): string => {
    const found = value(key);
    return typeof found === 'string' && VISIBLE.test(found) ? found : '';
  };
  const state = item.deliveryState;
  const side = isIncoming(item, message) ? 'in' : 'out';
  const files = value('attachments');
  return {
    side,
    // What comes in is the customer's, also for a member who may not see the field.
    author: side === 'in' ? 'customer' : (AUTHORS.find((a) => a === text('author')) ?? null),
    authorUser: text('author_user') || null,
    sentAt: instantOf(value('sent_at')),
    subject: text('email_subject'),
    body: text('body'),
    fileIds: Array.isArray(files) ? files.filter((id) => typeof id === 'string') : [],
    isText: message.field('template_name') !== undefined && text('template_name') === '',
    delivery: side === 'out' ? (state?.state ?? null) : null,
    errorCode: state?.errorCode ?? null,
    wasSent: Boolean(state?.sentAt),
    draft: side === 'out' && state?.state === 'draft',
    senderNotConfirmed: side === 'in' && channel === 'email' && provenOf(item) === false,
  };
}

/** Whether both draw the same: a new page brings new objects for unchanged messages. */
export function sameMessage(a: InboxMessageItem, b: InboxMessageItem): boolean {
  return (
    a === b ||
    (a.row.id === b.row.id &&
      a.row.version === b.row.version &&
      a.channel === b.channel &&
      a.conversationId === b.conversationId &&
      provenOf(a) === provenOf(b) &&
      a.deliveryState?.direction === b.deliveryState?.direction &&
      a.deliveryState?.state === b.deliveryState?.state &&
      a.deliveryState?.errorCode === b.deliveryState?.errorCode &&
      a.deliveryState?.sentAt === b.deliveryState?.sentAt)
  );
}

/** The channel of each conversation: of its thread, else the one its record names. */
export function channelsOf(
  conversations: readonly InboxConversationItem[],
  conversation: KeyedType,
): ReadonlyMap<string, string> {
  const channel = conversation.field('channel') ?? '';
  const kinds = new Map<string, string>();
  for (const { row, channelKind } of conversations) {
    const kind = channelKind ?? row.values[channel];
    if (typeof kind === 'string' && kind !== '') kinds.set(row.id, kind);
  }
  return kinds;
}

/**
 * An instant of the record store as a `<time>` takes it: three decimals, where the store answers
 * six. Empty for what is no instant, which `Intl` would refuse with an error. `dayKey` and
 * `Date.parse` read the store's own text and need none of this.
 */
export function instantOf(stored: unknown): string {
  const at = typeof stored === 'string' ? Date.parse(stored) : Number.NaN;
  return Number.isNaN(at) ? '' : new Date(at).toISOString();
}

interface DayRow {
  day: string;
  iso: string;
}
export type TimelineRow = DayRow | { day?: undefined; item: InboxMessageItem };
export type AttemptRow = DayRow | { day?: undefined; attempt: InboxAttempt };

/** The messages, oldest first, with a row before the first one of each day in the zone. */
export function timelineRows(
  messages: readonly InboxMessageItem[],
  message: KeyedType,
  zone?: string,
): TimelineRow[] {
  const field = message.field('sent_at') ?? '';
  const at = ({ row }: InboxMessageItem): string => {
    const sentAt = row.values[field];
    return typeof sentAt === 'string' ? sentAt : '';
  };
  // WhatsApp gives whole seconds. Among equal times the server's pages have the larger id first
  // when read upwards; ids grow with time, so here the one that came first stands first.
  const inOrder = [...messages].sort((a, b) => {
    const [x, y] = at(a) === at(b) ? [a.row.id, b.row.id] : [at(a), at(b)];
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const rows: TimelineRow[] = [];
  let last = '';
  for (const item of inOrder) {
    const iso = at(item);
    const day = dayKey(iso, zone);
    if (day !== '' && day !== last) {
      rows.push({ day, iso });
      last = day;
    }
    rows.push({ item });
  }
  return rows;
}

/**
 * The presses without an answer, which stand below `rows`, with a row before the first one of each
 * later day: today's answer to yesterday's message does not stand under "Yesterday".
 */
export function attemptRows(
  attempts: readonly InboxAttempt[],
  rows: readonly TimelineRow[],
  zone?: string,
): AttemptRow[] {
  let last = rows.findLast((row) => row.day !== undefined)?.day ?? '';
  return attempts.flatMap((attempt): AttemptRow[] => {
    const day = dayKey(attempt.at, zone);
    if (day <= last) return [{ attempt }];
    last = day;
    return [{ day, iso: attempt.at }, { attempt }];
  });
}

/**
 * Whether `now` has a message that came in since `before` (ids, oldest first). What stands above
 * the oldest one shown before is an older page and not new; with none of them left the list
 * started again, below everything that was shown.
 */
export function hasNew(before: readonly string[], now: readonly string[]): boolean {
  if (before.length === 0) return false;
  const known = new Set(before);
  const first = now.findIndex((id) => known.has(id));
  return now.slice(first + 1).some((id) => !known.has(id));
}

/** The state of the whole block when nothing can be shown. */
export function refusedState(
  error: InboxRefusal | null,
): 'notFound' | 'noRight' | 'notSetUp' | 'error' {
  if (error?.code === 'NOT_FOUND') return 'notFound';
  if (error?.code === 'FORBIDDEN') return 'noRight';
  const unbound = ['inbox_not_bound', 'inbox_binding_stale'];
  return error && unbound.includes(error.refusal) ? 'notSetUp' : 'error';
}
