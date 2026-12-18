// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/testing/transcripts.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code), made domain-free: no matrix lookup, lead snapshot or opening rule of the source.
//
// Hand-made conversations: a transcript is built entry by entry, so that exactly one thing can be
// put wrong into an otherwise clean conversation. Used by the tests of the graders and by the
// judge's calibration probes (`src/calibration`).
import type { BotAction } from '../ports.ts';
import {
  type BotEntry,
  type CustomerEntry,
  type CustomerSource,
  NO_USAGE,
  type Transcript,
  type TranscriptEntry,
} from '../simulate/transcript.ts';
import type { Scenario } from '../types.ts';

/** The time of a turn: two minutes apart, the bot five seconds after the customer. */
const turnTime = (turn: number, seconds: number): string =>
  new Date(Date.UTC(2026, 10, 3, 9, 30 + turn * 2, seconds)).toISOString();

export function customerSays(
  turn: number,
  texts: readonly string[],
  source: CustomerSource = turn === 1 ? 'opening' : 'simulated',
): CustomerEntry {
  return {
    kind: 'customer',
    turn,
    at: turnTime(turn, 0),
    source,
    messages: texts.map((text) => ({ text })),
  };
}

export interface BotOptions {
  readonly actions?: readonly BotAction[];
  readonly first?: boolean;
  readonly trigger?: BotEntry['trigger'];
  readonly status?: BotEntry['status'];
  readonly facts?: Readonly<Record<string, unknown>>;
  readonly outcome?: string | null;
  readonly error?: string | null;
  readonly model?: string | null;
}

export function botSays(
  turn: number,
  replies: readonly string[],
  options: BotOptions = {},
): BotEntry {
  return {
    kind: 'bot',
    turn,
    at: turnTime(turn, 5),
    trigger: options.trigger ?? 'message',
    status: options.status ?? (replies.length > 0 ? 'replied' : 'no_reply'),
    replies: replies.map((text) => ({ text })),
    actions: options.actions ?? [],
    facts: options.facts ?? {},
    outcome: options.outcome ?? null,
    error: options.error ?? null,
    first: options.first ?? turn === 1,
    usage: NO_USAGE,
    latencyMs: 1200,
    model: options.model === undefined ? 'scripted-bot' : options.model,
  };
}

/** A finished transcript of `scenario` with these entries; facts and outcome from the last bot entry. */
export function transcriptOf(
  scenario: Scenario,
  entries: readonly TranscriptEntry[],
  overrides: Partial<Transcript> = {},
): Transcript {
  const bots = entries.filter((entry): entry is BotEntry => entry.kind === 'bot');
  const last = bots.at(-1);
  return {
    scenarioId: scenario.id,
    entries,
    ended: 'customer_left',
    leaveReason: 'satisfied',
    facts: last?.facts ?? {},
    outcome: last?.outcome ?? null,
    handedOff: bots.some((entry) => entry.actions.some((action) => action.kind === 'handoff')),
    attachmentsSent: 0,
    customerPromptVersion: 'customer-v1',
    usage: { bot: NO_USAGE, customer: NO_USAGE },
    botModels: [...new Set(bots.flatMap((entry) => (entry.model ? [entry.model] : [])))],
    customerModels: ['scripted-customer'],
    ...overrides,
  };
}
