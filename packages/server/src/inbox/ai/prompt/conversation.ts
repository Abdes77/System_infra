// The conversation as data for the model (TINB3S03, QINB.43). Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/prompt/conversation.ts`, owner's own code). Changes: the history items are the
// `TurnHistoryItem`s of `../contract.ts` (no attachments or subjects); every customer and member
// message carries its platform (`inboxText('channelKind.<kind>')`) beside its time; the messages
// are the AI SDK's `ModelMessage`s, and the cache breakpoint is the Anthropic provider option of
// the AI SDK instead of the Messages API's `cache_control`.
//
// - A customer's message, and a message a member of the business wrote, are `user` content inside
//   a tag, with angle brackets neutralized: nothing a customer types can close the tag or look
//   like an instruction block.
// - The AI's own earlier replies (and the automatic messages of the inbox) are `assistant`
//   content, exactly as they were sent and with nothing added, so the model never learns to
//   decorate its replies.
// - Consecutive messages of the same side become one message with one text block.
//
// Rendering depends only on the stored messages and the business's time zone, so the same
// history gives the same bytes on every turn and the prompt cache can reuse it.
import type { ModelMessage } from 'ai';
import { inboxText } from '../../text.ts';
import type { TurnHistoryItem } from '../contract.ts';
import { localMoment } from '../hours.ts';
import { dataLine, dataText } from './text.ts';

const WEEKDAY_SHORT: Readonly<Record<string, string>> = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun',
};

function stamp(at: string, timeZone: string): string {
  const moment = localMoment(new Date(at), timeZone);
  return `${WEEKDAY_SHORT[moment.weekday] ?? ''} ${moment.date} ${moment.time}`.trim();
}

/** The name of the channel a message came or went through, from the inbox's catalog. */
export function platformName(item: Pick<TurnHistoryItem, 'channel'>): string {
  return inboxText(`channelKind.${item.channel}`);
}

/** A message the AI (or the inbox itself) sent: the model's own side of the conversation. */
export function isOwnMessage(item: TurnHistoryItem): boolean {
  return item.direction === 'out' && (item.author === 'ai' || item.author === 'system');
}

function renderIncoming(item: TurnHistoryItem, timeZone: string): string {
  const tag = item.author === 'member' ? 'team_member_message' : 'customer_message';
  const text = dataText(item.text);
  const body = text.length > 0 ? text : '(a message without text that cannot be shown here)';
  const platform = dataLine(platformName(item));
  return `<${tag} platform="${platform}" sent="${stamp(item.at, timeZone)}">\n${body}\n</${tag}>`;
}

/** The customer's side of the conversation as one block of text (several messages joined). */
export function renderIncomingTurns(items: readonly TurnHistoryItem[], timeZone: string): string {
  return items.map((item) => renderIncoming(item, timeZone)).join('\n');
}

const OPENED_BY_BUSINESS =
  '<conversation_note>The conversation starts with a message from the business.</conversation_note>';

/** The Anthropic prompt-cache breakpoint as an AI SDK provider option. */
export const CACHE_BREAKPOINT = { anthropic: { cacheControl: { type: 'ephemeral' } } } as const;

/**
 * The answered part of the conversation. With `cache`, the last block carries the cache
 * breakpoint: on the next turn the same blocks come back unchanged, followed by what was said
 * since.
 */
export function renderHistory(
  history: readonly TurnHistoryItem[],
  timeZone: string,
  cache: boolean,
): ModelMessage[] {
  const groups: { role: 'user' | 'assistant'; parts: string[] }[] = [];
  for (const item of history) {
    const own = isOwnMessage(item);
    const role = own ? 'assistant' : 'user';
    const text = own ? item.text.trim() : renderIncoming(item, timeZone);
    if (text.length === 0) continue;
    const last = groups.at(-1);
    if (last?.role === role) last.parts.push(text);
    else groups.push({ role, parts: [text] });
  }

  // The API wants the first message to come from the user side.
  if (groups[0]?.role === 'assistant')
    groups.unshift({ role: 'user', parts: [OPENED_BY_BUSINESS] });

  return groups.map((group, index): ModelMessage => {
    const text = group.parts.join(group.role === 'assistant' ? '\n\n' : '\n');
    const part =
      cache && index === groups.length - 1
        ? { type: 'text' as const, text, providerOptions: CACHE_BREAKPOINT }
        : { type: 'text' as const, text };
    return group.role === 'assistant'
      ? { role: 'assistant', content: [part] }
      : { role: 'user', content: [part] };
  });
}

/** Facts about the conversation that the turn context and the output guard need. */
export interface ConversationFacts {
  /** Messages the AI has sent so far. */
  readonly botMessages: number;
  /** Question marks in the AI's messages: a fair count of the questions it has asked. */
  readonly questionsAsked: number;
  /** The last message of the history is from the customer, with no answer after it. */
  readonly lastIsUnanswered: boolean;
  /** When the customer last wrote (history and unanswered), or null. */
  readonly lastCustomerAt: string | null;
  /** Rounds of AI messages since the customer last wrote: 1 is the reply. */
  readonly botRoundsSinceCustomer: number;
  /** When the AI last wrote, or null. */
  readonly lastBotAt: string | null;
}

const SAME_ROUND_MS = 90_000;

export function conversationFacts(
  history: readonly TurnHistoryItem[],
  unanswered: readonly TurnHistoryItem[],
): ConversationFacts {
  const bot = history.filter(isOwnMessage);
  const questionsAsked = bot.reduce(
    (total, item) => total + (item.text.match(/\?/g)?.length ?? 0),
    0,
  );
  const lastCustomerIndex = history.findLastIndex((item) => item.author === 'customer');
  const after = history.slice(lastCustomerIndex + 1).filter(isOwnMessage);
  let rounds = 0;
  let previous: number | null = null;
  for (const item of after) {
    const at = Date.parse(item.at);
    if (previous === null || at - previous > SAME_ROUND_MS) rounds += 1;
    previous = at;
  }
  const lastCustomer =
    unanswered.findLast((item) => item.author === 'customer') ??
    (lastCustomerIndex >= 0 ? history[lastCustomerIndex] : undefined);
  return {
    botMessages: bot.length,
    questionsAsked,
    lastIsUnanswered: history.at(-1)?.author === 'customer',
    lastCustomerAt: lastCustomer?.at ?? null,
    botRoundsSinceCustomer: rounds,
    lastBotAt: bot.at(-1)?.at ?? null,
  };
}

/** Everything the customer wrote in the given messages, as plain text (for look-ups and hints). */
export function customerText(items: readonly TurnHistoryItem[]): string {
  return items
    .filter((item) => item.author === 'customer')
    .map((item) => item.text)
    .filter((text) => text.length > 0)
    .join('\n');
}
