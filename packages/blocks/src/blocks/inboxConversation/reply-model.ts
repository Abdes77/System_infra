// The rules of the reply (TUI17, QU17.9 to QU17.11) without React: which conversation is chosen
// first, how the conversations are told apart, when the window closes, what is new to be read.
import type { KeyedType } from '../../inbox/keyed-type.ts';
import type { InboxConversationItem, InboxReplyOptions, InboxTimelineState } from '../../inbox.ts';
import { instantOf } from './timeline-model.ts';

/** The most characters of one answer, as the server counts them. */
export const TEXT_MAX = 20_000;
const HOUR = 3_600_000;

/** Whether nothing but the customer's next message opens a closed window of this channel. */
export const customerWritesFirst = (kind: string | null): boolean =>
  kind !== null && ['messenger', 'instagram', 'widget'].includes(kind);

/** The key of the sentence of a closed window, by the channel. */
export const windowClosedKey = (kind: string | null): string =>
  customerWritesFirst(kind)
    ? 'reply.windowClosedChat'
    : kind === 'whatsapp'
      ? 'templates.closed'
      : 'notSent.inbox_window_closed';

/**
 * The conversation "Answer on" starts with: the one the customer wrote in last. A website chat only
 * when the lead has no other, because the visitor may be gone. Null: the member chooses.
 */
export function firstChoice(
  newestInbound: InboxTimelineState['newestInbound'],
  conversations: readonly InboxConversationItem[],
  kinds: ReadonlyMap<string, string>,
): string | null {
  const id = newestInbound?.conversationId;
  if (id === undefined || !conversations.some((c) => c.row.id === id)) return null;
  return kinds.get(id) === 'widget' && conversations.length > 1 ? null : id;
}

/** A conversation in "Answer on": its channel, and what tells it from others of that channel. */
export interface AnswerChoice {
  id: string;
  kind: string | null;
  /** The customer's address or the subject; empty when the channel alone tells it. */
  detail: string;
  /** The time of its last message when the details are the same as well; else empty. */
  at: string;
}

/** The conversations in the order given (the newest message first). */
export function answerChoices(
  conversations: readonly InboxConversationItem[],
  kinds: ReadonlyMap<string, string>,
  conversation: KeyedType,
): AnswerChoice[] {
  const value = ({ row }: InboxConversationItem, key: string): string => {
    const found = row.values[conversation.field(key) ?? ''];
    return typeof found === 'string' ? found.trim() : '';
  };
  const address = (c: InboxConversationItem) =>
    value(c, 'customer_email') || value(c, 'customer_phone');
  const subject = (c: InboxConversationItem) => value(c, 'subject');
  const both = (c: InboxConversationItem) => [address(c), subject(c)].filter(Boolean).join(', ');

  const groups = new Map<string | null, InboxConversationItem[]>();
  for (const c of conversations) {
    const kind = kinds.get(c.row.id) ?? null;
    groups.set(kind, [...(groups.get(kind) ?? []), c]);
  }
  const tellsApart = (group: InboxConversationItem[], of: (c: InboxConversationItem) => string) => {
    const texts = new Set(group.map(of));
    return texts.size === group.length && !texts.has('');
  };
  return conversations.map((c) => {
    const kind = kinds.get(c.row.id) ?? null;
    const group = groups.get(kind) ?? [];
    const choice = { id: c.row.id, kind, detail: '', at: '' };
    if (group.length === 1 && kind !== null) return choice;
    const of = [address, subject, both].find((text) => tellsApart(group, text));
    if (of) return { ...choice, detail: of(c) };
    return { ...choice, detail: both(c), at: instantOf(value(c, 'last_message_at')) };
  });
}

export interface WindowView {
  closed: boolean;
  /** When it closes, if that is in less than an hour; else null. */
  closesSoon: number | null;
  /** When this has to be looked at again; null: never. */
  lookAt: number | null;
}

export function windowView(
  window: InboxReplyOptions['window'] | undefined,
  now: number,
): WindowView {
  const closed = window?.state === 'closed';
  const end = window?.state === 'open' ? Date.parse(window.closesAt ?? '') : Number.NaN;
  if (Number.isNaN(end)) return { closed, closesSoon: null, lookAt: null };
  if (now < end - HOUR) return { closed, closesSoon: null, lookAt: end - HOUR };
  // The server says when it is closed; this only stops saying "until".
  return now < end
    ? { closed, closesSoon: end, lookAt: end }
    : { closed, closesSoon: null, lookAt: null };
}

/**
 * Whether one of the messages `ids` came in after `before`, the messages (ids, oldest first) when
 * the lead was last marked read. One that stands above all of these belongs to an older page.
 */
export function isNewSince(
  before: readonly string[],
  now: readonly string[],
  ...ids: string[]
): boolean {
  const known = new Set(before);
  const below = new Set(now.slice(now.findIndex((other) => known.has(other)) + 1));
  return ids.some((id) => below.has(id) && !known.has(id));
}
