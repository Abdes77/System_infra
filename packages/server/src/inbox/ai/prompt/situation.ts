// What is worked out in code about one turn before the model is asked (TINB3S03, QINB.44): the
// office hours, where the conversation stands, what the channel allows, what the turn is for and
// what the after-hours mode demands. Ported as a prompt part from the owner's Customer-Support
// repository (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/ai/src/engine/situation.ts`, owner's own
// code); the source's engine loop is not ported (the AI SDK runs the turn, QINB.42).
// Changes: reads `TurnInput` and `InboxAiSettings` of this folder; the emergency, follow-up
// (nudge, backlog, model task), booking, photo, opening-message and lead-field parts are left
// out; `check_in` (a member handed back a conversation whose last message is the customer's) no
// longer depends on the source's `handoff.on_release`, which QINB.47 fixes; the AI's own messages
// are those `isOwnMessage` names (author `ai` or `system`, sent out).
//
// The reply job (TINB3S06) acts on `purpose` before any model call. After hours it asks the model
// too, only to find an emergency, which is answered at any hour; without one the turn's result is
// what `afterHours` demands, whatever the model wrote (TINB4S06b).
import type { TurnHistoryItem, TurnInput } from '../contract.ts';
import { businessHoursState, type HoursState } from '../hours.ts';
import type { InboxAiSettings } from '../settings.ts';
import {
  type ConversationFacts,
  conversationFacts,
  customerText,
  isOwnMessage,
} from './conversation.ts';
import { fillTemplate } from './text.ts';

/**
 * The most separate chat messages one reply may consist of (TINB3S09): the turn context states it
 * and the output guard holds a reply to it (`DEFAULT_GUARD_RULES.maxMessages`); email is one.
 */
export const REPLY_MAX_MESSAGES = 2;

export interface ReplyLimits {
  /** Longest single message, in characters (the channel's limit). */
  readonly maxCharacters: number;
  /** Separate messages one reply may consist of: `REPLY_MAX_MESSAGES`, 1 on email. */
  readonly maxMessages: number;
  readonly quickReplies: { readonly maxOptions: number; readonly maxTitleLength: number } | null;
}

/**
 * What the after-hours mode demands of this turn, unless the model finds an emergency.
 * - "none": reply normally (the office is open, or the mode leaves replies alone).
 * - "send_message": the only thing sent is the after-hours message.
 * - "stay_silent": nothing is sent.
 */
export type AfterHoursDirective = 'none' | 'send_message' | 'stay_silent';

/**
 * What the turn is for.
 * - "reply": answer the customer's new messages.
 * - "check_in": the conversation came back from a member with the customer's last message
 *   unanswered; pick it up.
 * - "none": nothing to write.
 */
export type TurnPurpose = 'reply' | 'check_in' | 'none';

export interface TurnSituation {
  readonly settings: InboxAiSettings;
  readonly now: Date;
  readonly hours: HoursState;
  readonly conversation: ConversationFacts;
  readonly purpose: TurnPurpose;
  /** True when nobody has replied in this conversation yet. */
  readonly firstReply: boolean;
  readonly limits: ReplyLimits;
  readonly afterHours: AfterHoursDirective;
  /** The after-hours message with its placeholders filled in. */
  readonly afterHoursMessage: string;
  /** The sentence the first reply must contain (`persona.aiDisclosure` is "upfront"). */
  readonly disclosure: string | null;
  /** The messages this turn answers. */
  readonly answered: readonly TurnHistoryItem[];
  /** What the customer wrote in the messages this turn answers (plain text). */
  readonly customerText: string;
}

/** Whether the office counts as closed for the after-hours rules. */
function closedDirective(
  settings: InboxAiSettings,
  hours: HoursState,
  history: readonly TurnHistoryItem[],
): AfterHoursDirective {
  if (hours.open) return 'none';
  const mode = settings.hours.afterHoursMode;
  if (mode === 'silent') return 'stay_silent';
  if (mode !== 'auto_reply') return 'none';
  // One message per conversation per closed period: has the AI written since closing?
  const since = hours.closedSince?.getTime() ?? Number.NEGATIVE_INFINITY;
  const alreadySent = history.some((item) => isOwnMessage(item) && Date.parse(item.at) >= since);
  return alreadySent ? 'stay_silent' : 'send_message';
}

function sameText(a: string, b: string): boolean {
  const normal = (text: string) => text.toLowerCase().replaceAll(/\s+/g, ' ').trim();
  return normal(a) === normal(b);
}

/**
 * The customer messages at the end of the history that never got a real answer: nothing after
 * them, or only the after-hours message.
 */
export function unansweredTail(
  history: readonly TurnHistoryItem[],
  afterHoursMessage: string,
): TurnHistoryItem[] {
  let end = history.length;
  while (end > 0) {
    const item = history[end - 1];
    if (item === undefined || !isOwnMessage(item) || !sameText(item.text, afterHoursMessage)) {
      break;
    }
    end -= 1;
  }
  let start = end;
  while (start > 0 && history[start - 1]?.author === 'customer') start -= 1;
  return history.slice(start, end);
}

function purposeOf(input: TurnInput, backlog: readonly TurnHistoryItem[]): TurnPurpose {
  if (input.unanswered.length > 0) return 'reply';
  if (input.trigger === 'takeover_released' && backlog.length > 0) return 'check_in';
  return 'none';
}

export function describeSituation(input: TurnInput): TurnSituation {
  const { settings } = input;
  const now = new Date(input.now);
  const hours = businessHoursState(settings.hours, settings.business.timeZone, now);
  const facts = conversationFacts(input.history, input.unanswered);
  const fill = (template: string) => fillTemplate(template, settings);
  const afterHoursMessage = fill(settings.hours.afterHoursMessage);
  const backlog = unansweredTail(input.history, afterHoursMessage);
  const purpose = purposeOf(input, backlog);
  const answered = purpose === 'check_in' ? backlog : input.unanswered;
  const quick = input.channel.capabilities.quickReplies;

  return {
    settings,
    now,
    hours,
    conversation: facts,
    purpose,
    firstReply: input.firstReply,
    limits: {
      maxCharacters: input.channel.capabilities.maxTextLength,
      maxMessages: input.channel.capabilities.format === 'email' ? 1 : REPLY_MAX_MESSAGES,
      quickReplies:
        quick === null
          ? null
          : { maxOptions: quick.maxOptions, maxTitleLength: quick.maxTitleLength },
    },
    afterHours: purpose === 'reply' ? closedDirective(settings, hours, input.history) : 'none',
    afterHoursMessage,
    disclosure:
      input.firstReply && settings.persona.aiDisclosure === 'upfront'
        ? fill(settings.persona.aiDisclosureWording)
        : null,
    answered,
    customerText: customerText(answered),
  };
}
