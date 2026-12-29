// The chat's conversation history (docs/design/part-13.md §2.22, §2.26, §4.3; track T13D): the
// retention limit and the bounds of a conversation. Pure: no I/O.
import { FAIR_USE, fairUseOf } from '@erp/config';

/** The key of the retention limit in the plan's limits map and in an override (`overrides.setLimit`). */
export const CONVERSATION_DAYS_KEY = FAIR_USE.aiConversationDays.key;

/** Days a conversation is kept after its last message, where neither plan nor override sets one. */
export const DEFAULT_CONVERSATION_DAYS = FAIR_USE.aiConversationDays.default;

/** The most days a limit may keep a conversation; a larger value counts as this. */
export const MAX_CONVERSATION_DAYS = 3650;

/** Messages in one conversation; the 41st is refused. */
export const MAX_CONVERSATION_MESSAGES = 40;

/** Record ids kept as the grounds of one message; any more set `grounds_overflow`. */
export const MAX_GROUNDS = 200;

/**
 * Days a conversation is kept, from a tenant's limits map (`ctx.limits`): a whole number from 0
 * to 3,650 counts (0: the conversation is over with its answer), a larger one gives 3,650, anything
 * else (absent, negative, fractional, not a number) gives 90.
 */
export function conversationDaysOf(limits: Readonly<Record<string, number>>): number {
  return Math.min(fairUseOf(limits).aiConversationDays, MAX_CONVERSATION_DAYS);
}
