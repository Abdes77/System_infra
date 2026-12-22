// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/simulate/transcript.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code), made domain-free: the engine's actions, diagnostics, lead and routing became the
// `BotAction`s, facts and outcome of the `BotPort`; list prices and retry counts are not kept
// (prices are not known here, retries happen inside `askModel`).
//
// A conversation as the evaluation keeps it: what the customer wrote, what the bot would have
// sent, what the bot did, and what the harness did around them. It is the one thing every grader
// reads, the thing saved with the results and the thing the report shows.
import type { BotAction } from '../ports.ts';

/** Tokens of one or more model turns. */
export interface Usage {
  readonly tokens: number;
  readonly input: number;
  readonly output: number;
  /**
   * Tokens the provider's cache read and wrote, already counted in `input`; present only when a
   * turn reported them.
   */
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

export const NO_USAGE: Usage = { tokens: 0, input: 0, output: 0 };

/** The cache figures of a `Usage`: each is left out when nothing reported it. */
function cacheOf(read: number | undefined, write: number | undefined) {
  return {
    ...(read === undefined ? {} : { cacheRead: read }),
    ...(write === undefined ? {} : { cacheWrite: write }),
  };
}

const sumReported = (a: number | undefined, b: number | undefined): number | undefined =>
  a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    tokens: a.tokens + b.tokens,
    input: a.input + b.input,
    output: a.output + b.output,
    ...cacheOf(sumReported(a.cacheRead, b.cacheRead), sumReported(a.cacheWrite, b.cacheWrite)),
  };
}

/** The usage of one turn of a port: its total tokens and, when reported, input and output. */
export function usageOf(turn: {
  readonly tokens?: number;
  readonly usage?: {
    readonly input: number;
    readonly output: number;
    readonly cacheRead?: number;
    readonly cacheWrite?: number;
  };
}): Usage {
  const input = turn.usage?.input ?? 0;
  const output = turn.usage?.output ?? 0;
  return {
    tokens: turn.tokens ?? input + output,
    input,
    output,
    ...cacheOf(turn.usage?.cacheRead, turn.usage?.cacheWrite),
  };
}

export interface CustomerMessage {
  readonly text: string;
  /** What the attached file shows, when one was sent. */
  readonly attachment?: string;
}

/** Where a customer line came from. */
export type CustomerSource = 'opening' | 'scripted' | 'simulated' | 'stand_in';

export interface CustomerEntry {
  readonly kind: 'customer';
  /** Customer turn, counted from 1. */
  readonly turn: number;
  /** ISO 8601, UTC. */
  readonly at: string;
  readonly source: CustomerSource;
  readonly messages: readonly CustomerMessage[];
}

/** What made the bot answer: a customer message, or a follow-up while the customer is quiet. */
export type BotTrigger = 'message' | 'follow_up';

export interface BotEntry {
  readonly kind: 'bot';
  /** The customer turn this answers; for a follow-up, the last customer turn before it. */
  readonly turn: number;
  readonly at: string;
  readonly trigger: BotTrigger;
  /** How the turn went: an answer, nothing to send, or a failure of the bot. */
  readonly status: 'replied' | 'no_reply' | 'failed';
  /** The messages the bot would have sent, in order. */
  readonly replies: readonly { readonly text: string }[];
  readonly actions: readonly BotAction[];
  /** The facts the bot had recorded after the turn. */
  readonly facts: Readonly<Record<string, unknown>>;
  /** The decision in force after the turn; null for none. */
  readonly outcome: string | null;
  /** A safe failure message when `status` is `failed` (`failureMessage`). */
  readonly error: string | null;
  /** True on the bot's first message of the conversation. */
  readonly first: boolean;
  readonly usage: Usage;
  readonly latencyMs: number;
  /** The model that wrote the reply, when the bot named one. */
  readonly model: string | null;
}

export type HarnessEvent =
  /** The customer stopped answering; follow-ups are due. */
  | 'customer_silent'
  | 'customer_returned'
  /** The bot stays silent here: a person holds the conversation, or the bot ended it. */
  | 'bot_held_silent'
  /** The simulated customer failed and the stand-in wrote the line. */
  | 'simulator_replaced'
  /** The bot failed; the conversation ends. */
  | 'error';

export interface EventEntry {
  readonly kind: 'event';
  readonly at: string;
  readonly event: HarnessEvent;
  readonly note: string;
}

export type TranscriptEntry = CustomerEntry | BotEntry | EventEntry;

/** Why the conversation stopped. */
export type EndReason =
  | 'customer_left'
  | 'script_finished'
  | 'handed_off'
  | 'bot_stopped_replying'
  | 'error'
  | 'max_turns';

export interface Transcript {
  readonly scenarioId: string;
  readonly entries: readonly TranscriptEntry[];
  readonly ended: EndReason;
  /** Why the simulated customer left, when they did. */
  readonly leaveReason: string | null;
  /** The facts and the decision of the bot's last reply. */
  readonly facts: Readonly<Record<string, unknown>>;
  readonly outcome: string | null;
  readonly handedOff: boolean;
  readonly attachmentsSent: number;
  /** The version of the simulated customer's prompt. */
  readonly customerPromptVersion: string;
  readonly usage: { readonly bot: Usage; readonly customer: Usage };
  /** The models that wrote the replies and the customer lines, as they were named. */
  readonly botModels: readonly string[];
  readonly customerModels: readonly string[];
}

export function botEntries(transcript: Pick<Transcript, 'entries'>): BotEntry[] {
  return transcript.entries.filter((entry): entry is BotEntry => entry.kind === 'bot');
}

export function customerEntries(transcript: Pick<Transcript, 'entries'>): CustomerEntry[] {
  return transcript.entries.filter((entry): entry is CustomerEntry => entry.kind === 'customer');
}

/** Every text the bot would have sent, in order. */
export function botTexts(transcript: Pick<Transcript, 'entries'>): string[] {
  return botEntries(transcript).flatMap((entry) => entry.replies.map((reply) => reply.text));
}

/** Every action of the conversation, in order. */
export function allActions(transcript: Pick<Transcript, 'entries'>): BotAction[] {
  return botEntries(transcript).flatMap((entry) => [...entry.actions]);
}
