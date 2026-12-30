// The time and the limits of the assistant's turns (docs/design/part-46.md D10, Q46.22, Q46.33;
// track TAS1). Pure: the caller gives the clock's start and the counters.
//
// The specification allows a new step until second 14, a step of 20 seconds and nothing past second
// 28; a hosted function is stopped at 30. The numbers here are earlier, never later: the last write
// of a call needs up to 2 seconds for a database place and 5 for its transaction.
import type { ModelUsage } from '../../adapters/model.ts';
import { costOf, MODEL_PRICES } from '../../ai/prices.ts';

/** From here on a call starts no new step. */
export const NO_NEW_STEP_AFTER_MS = 13_000;
/** The most time of one step. */
export const STEP_MS = 20_000;
/** What still runs is cut here. */
export const CALL_MS = 25_000;
/** From here on a call starts no save. */
export const NO_SAVE_AFTER_MS = 22_000;
/** The time that the reads run again at the start of a call have together. */
export const READS_AGAIN_MS = 6_000;
/** A step cut off by time counts as slow only when it had at least this long. */
export const SLOW_STEP_MS = 15_000;

/** What one turn may use, all its calls together. */
export const TURN_LIMITS = {
  steps: 12,
  toolCalls: 30,
  tokens: 200_000,
  costMicroUsd: 500_000,
} as const;

/** What a turn has used so far; a `TurnRow` is one. */
export interface Counters {
  steps: number;
  toolCalls: number;
  /** Input and output of every step, the part of the input read from the cache included. */
  tokens: number;
  costMicroUsd: number;
}

export type LimitCode = 'limit_steps' | 'limit_calls' | 'limit_tokens' | 'limit_cost';

/** The time of one call, counted from the arrival of its request. */
export interface CallClock {
  /** Whether a new step may start. */
  mayStart(): boolean;
  /** Whether a save may start. */
  maySave(): boolean;
  /** The time limit of a step that starts now; never 0, which could be read as "no limit". */
  stepTimeoutMs(): number;
  /** The time until everything is cut; 0 when it is over. */
  leftMs(): number;
}

/** The clock of a call that began at `startedAt`, in milliseconds of `now`. */
export function callClock(startedAt: number, now: () => number = Date.now): CallClock {
  // A clock of the machine set back during the call gives no more than the whole time.
  const used = () => Math.max(0, now() - startedAt);
  const leftMs = () => Math.max(0, CALL_MS - used());
  return {
    mayStart: () => used() < NO_NEW_STEP_AFTER_MS,
    maySave: () => used() < NO_SAVE_AFTER_MS,
    stepTimeoutMs: () => Math.max(1, Math.min(STEP_MS, leftMs())),
    leftMs,
  };
}

/**
 * The first limit the turn has used up; null while it may go on. It is asked before a next step, so
 * a turn that stands exactly at its steps, tokens or cost has reached the limit: another step would
 * pass it. Tool calls are different: all 30 may run, and the turn then still gets the step that
 * answers from them; only more than 30 is over. Refusing the 31st call is the loop's work.
 */
export function overLimit(row: Counters): LimitCode | null {
  if (row.steps >= TURN_LIMITS.steps) return 'limit_steps';
  if (row.toolCalls > TURN_LIMITS.toolCalls) return 'limit_calls';
  if (row.tokens >= TURN_LIMITS.tokens) return 'limit_tokens';
  if (row.costMicroUsd >= TURN_LIMITS.costMicroUsd) return 'limit_cost';
  return null;
}

/** The tokens of so many characters or bytes, by estimate. */
export const quarter = (length: number): number => Math.ceil(length / 4);

/**
 * The cost of a usage in millionths of a US dollar, a whole number, rounded up. A model without a
 * price costs what the dearest model of `MODEL_PRICES` would for the same usage.
 */
export function microUsdOf(model: string, usage: ModelUsage): number {
  const usd =
    costOf(model, usage) ??
    Math.max(...Object.keys(MODEL_PRICES).map((known) => costOf(known, usage) ?? 0));
  // Prices have at most three decimals in this unit: what lies below them is noise of the division.
  return Math.ceil(Math.round(usd * 1e9) / 1e3);
}
