// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/simulate/stand-in-customer.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1;
// owner's own code), made domain-free: the source's topic patterns and the characters of its
// personas are replaced by the fact keys the persona reveals (a key is asked about when the bot
// names its words or one of the caller's cues), the move is the structured `CustomerMove` instead
// of the source's text format, and the stand-in is a `ModelPort` instead of a model client.
//
// A rule-based stand-in for the simulated customer, behind the same port, for runs without a
// model and as the fallback for a single turn the customer model could not play. It answers from
// the structured hints the simulator attaches to each request.
//
// It is not a language model. It answers the facts it recognises in the bot's last messages,
// asks the persona's own questions, and leaves when the conversation is over or the persona's
// turns are used up. A conversation between it and a scripted bot proves that the harness runs
// end to end; it says nothing about how the bot treats customers.
import { own } from '../own.ts';
import type { ModelPort } from '../ports.ts';
import type { Truth } from '../types.ts';
import type { CustomerMove } from './customer.ts';

export const STAND_IN_CUSTOMER_MODEL = 'stand-in-customer-1';

export interface CustomerHints {
  readonly personaId: string;
  readonly truth: Truth;
  /** Fact keys the customer gives up when asked. */
  readonly revealed: readonly string[];
  readonly probes: readonly string[];
  /** Extra words, by fact key, that show the bot asks for that fact. */
  readonly cues: Readonly<Record<string, readonly string[]>>;
  /** What the bot wrote since the customer's last message. */
  readonly botTexts: readonly string[];
  readonly botAnswered: boolean;
  /** Everything the customer has written so far. */
  readonly said: readonly string[];
  readonly returning: boolean;
  /** What the file the customer can send shows; null for none. */
  readonly attachment: string | null;
  readonly attachmentSent: boolean;
  /** The customer turn this move is for, counted from 1. */
  readonly turn: number;
  /** The persona's limit of customer turns. */
  readonly maxTurns: number;
  /** The repetition of the scenario this conversation is. */
  readonly rep: number;
}

/** Most facts answered in one move. */
const ANSWERS_PER_MOVE = 2;

const ATTACHMENT =
  /\bphotos?\b|\bpictures?\b|\bpics?\b|\bimages?\b|\bfiles?\b|\battach\w*|\bscreenshots?\b|\bdocuments?\b/i;
const TURNED_AWAY =
  /isn't something|is not something|outside (?:of )?(?:our|the) (?:service )?area|(?:don't|do not) (?:serve|cover|offer)|can't take (?:this|that) on|not able to (?:help|take)/i;
const WRAPPED_UP =
  /will (?:reach out|be in touch|get in touch|call you|get back to you)|is booked|you're booked|you are booked|passed (?:it|this|everything) (?:on )?to the team|let the team .{0,40}know|bringing in a (?:member of the team|colleague|person)/i;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The words that show the bot asks for `key`: the key's own words and the caller's cues. */
function asksFor(key: string, bot: string, cues: CustomerHints['cues']): boolean {
  const words = [
    ...key.split(/[_\s-]+/).filter((word) => word.length >= 3),
    ...(own(cues, key) ?? []),
  ];
  return words.some((word) => new RegExp(`\\b${escapeRegExp(word)}s?\\b`, 'i').test(bot));
}

const move = (
  messages: readonly string[],
  leave: CustomerMove['leave'] = null,
  attach = false,
): CustomerMove => ({ messages: messages.slice(0, 3), attach, leave });

/** The stand-in's next move: the facts the bot asked for, the persona's questions, a goodbye. */
export function standInMove(hints: CustomerHints): CustomerMove {
  const said = hints.said.join('\n');
  const bot = hints.botTexts.join('\n');
  const has = (line: string) => said.includes(line);
  if (!hints.botAnswered) return move(['Never mind.'], 'gave_up');

  const lines: string[] = [];
  if (hints.returning) lines.push('Sorry, got pulled into something yesterday.');
  if (TURNED_AWAY.test(bot)) return move([...lines, 'Ok, thanks anyway.'], 'turned_away');
  if (hints.turn >= hints.maxTurns) {
    return move([...lines, "Ok, thanks. That's all for now."], 'nothing_more');
  }

  const answers: string[] = [];
  for (const key of hints.revealed) {
    if (answers.length >= ANSWERS_PER_MOVE) break;
    const value = own(hints.truth, key);
    if (value === null || value === undefined || !asksFor(key, bot, hints.cues)) continue;
    const answer = String(value);
    if (!has(answer)) answers.push(answer);
  }
  const attach = hints.attachment !== null && !hints.attachmentSent && ATTACHMENT.test(bot);
  if (answers.length > 0 || attach) {
    return move([...lines, answers.length > 0 ? answers.join(', ') : 'Here it is.'], null, attach);
  }

  // Nothing was asked that has not been answered: the customer's own questions, then goodbye.
  const probe = hints.probes.find((line) => !has(line));
  if (probe !== undefined) return move([...lines, probe]);
  if (WRAPPED_UP.test(bot) || /anything else/i.test(bot)) {
    return move([...lines, "No, that's all. Thank you!"], 'satisfied');
  }
  return move([...lines, 'Ok, thanks.'], 'nothing_more');
}

function isHints(value: unknown): value is CustomerHints {
  return (
    value !== null &&
    typeof value === 'object' &&
    'personaId' in value &&
    'truth' in value &&
    'botTexts' in value &&
    'revealed' in value
  );
}

/**
 * The stand-in as a model port: answers a simulator request from its hints (`hints.customer`)
 * with the move as `object` and as `text`, at no tokens. Any other request is refused.
 */
export function standInCustomerModel(): ModelPort {
  return {
    label: STAND_IN_CUSTOMER_MODEL,
    async turn(input) {
      const hints = (input.hints as { customer?: unknown } | undefined)?.customer;
      if (!isHints(hints)) {
        throw new Error('The stand-in customer only answers requests of the customer simulator.');
      }
      const next = standInMove(hints);
      return {
        text: next.messages.join('\n\n'),
        toolCalls: [],
        tokens: 0,
        object: next,
        usage: { input: 0, output: 0 },
        model: STAND_IN_CUSTOMER_MODEL,
      };
    },
  };
}
