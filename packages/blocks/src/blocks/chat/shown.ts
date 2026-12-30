// The messages of a conversation as the block shows them, and the pure rules by which what the
// server answers comes into them: an answer is added at its number, a conversation that is read
// again is merged by number, so neither takes the other away whichever arrives first.
import type { AskMessage, AskPart, ConversationMessage, ConverseAnswer } from '../../hooks.ts';

export interface ShownMessage {
  /** Stable for React, and another one in every conversation. */
  key: string;
  /** The number of a stored one; null while it is only on screen. */
  seq: number | null;
  role: 'user' | 'assistant';
  /** A question is one text part. */
  parts: AskPart[];
  stopped: ConverseAnswer['stopped'] | null;
  withheld: boolean;
}

/** A question as a message. */
export function questionMessage(key: string, text: string, seq: number | null): ShownMessage {
  const parts: AskPart[] = [{ kind: 'text', text }];
  return { key, seq, role: 'user', parts, stopped: null, withheld: false };
}

/** A message the server gave; a withheld one has no parts, whatever came with it. */
export function storedMessage(
  conversationId: string,
  m: Omit<ConversationMessage, 'createdAt'>,
): ShownMessage {
  return {
    key: `${conversationId}:${m.seq}`,
    seq: m.seq,
    role: m.role,
    parts: m.withheld ? [] : m.parts,
    stopped: m.stopped,
    withheld: m.withheld,
  };
}

/** The highest number among `messages`; 0 when none is stored. */
export const topOf = (messages: readonly ShownMessage[]): number =>
  messages.reduce((top, m) => Math.max(top, m.seq ?? 0), 0);

/**
 * `shown` after the conversation was read: what was read stands in the place of everything up to
 * its highest number; what came later stays. A message keeps the key it is drawn with.
 */
export function mergeRead(
  shown: readonly ShownMessage[],
  read: readonly ShownMessage[],
): ShownMessage[] {
  const keys = new Map(shown.map((m) => [m.seq, m.key]));
  const top = topOf(read);
  return [
    ...read.map((m) => ({ ...m, key: keys.get(m.seq) ?? m.key })),
    ...shown.filter((m) => m.seq === null || m.seq > top),
  ];
}

/**
 * `shown` with a question and its answer at their numbers. One that is there already came from a
 * reading of the conversation, which knows more (a withheld answer), so it stays.
 */
export function addExchange(
  shown: readonly ShownMessage[],
  exchange: readonly ShownMessage[],
): ShownMessage[] {
  const held = new Set(shown.map((m) => m.seq));
  const at = (m: ShownMessage) => m.seq ?? Number.MAX_SAFE_INTEGER;
  return [...shown, ...exchange.filter((m) => !held.has(m.seq))].sort((a, b) => at(a) - at(b));
}

/** The text parts, joined by a blank line. */
export const textOf = (parts: readonly AskPart[]): string =>
  parts
    .flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    .join('\n\n')
    .trim();

/** Whether an answer holds nothing that could be shown. */
export const isEmpty = (parts: readonly AskPart[]): boolean =>
  parts.every((p) => p.kind === 'text') && textOf(parts) === '';

/** The messages as `ask` takes them: their texts; one without text is left out. */
export const asAskMessages = (messages: readonly ShownMessage[]): AskMessage[] =>
  messages.flatMap((m) => {
    const content = textOf(m.parts);
    return content === '' ? [] : [{ role: m.role, content }];
  });

/** The catalog key (under `records:chat.`) of what stands in the place of an answer, or null. */
export function answerNotice(message: ShownMessage): string | null {
  if (message.withheld) return 'history.withheld';
  if (message.stopped === 'declined') return 'error.declined';
  if (message.stopped === 'step_limit') return 'error.stepLimit';
  return isEmpty(message.parts) ? 'error.noAnswer' : null;
}
