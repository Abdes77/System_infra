// The time and the limits of the assistant's turns (TAS1S02c): every edge, with a clock of its own.
import { describe, expect, it } from 'vitest';
import type { ModelUsage } from '../../src/adapters/model.ts';
import { costOf, MODEL_PRICES } from '../../src/ai/prices.ts';
import {
  CALL_MS,
  type Counters,
  callClock,
  microUsdOf,
  NO_NEW_STEP_AFTER_MS,
  NO_SAVE_AFTER_MS,
  overLimit,
  READS_AGAIN_MS,
  SLOW_STEP_MS,
  STEP_MS,
  TURN_LIMITS,
} from '../../src/assistant/turns/budget.ts';
import { LEASE_SECONDS } from '../../src/assistant/turns/store.ts';

/** The clock of a call that has run for `ms`. */
const after = (ms: number) => callClock(1_000_000, () => 1_000_000 + ms);

describe('the clock of a call', () => {
  it('starts a new step until 13 seconds, not at 13', () => {
    expect(after(0).mayStart()).toBe(true);
    expect(after(12_999).mayStart()).toBe(true);
    expect(after(13_000).mayStart()).toBe(false);
  });

  it('starts a save until 22 seconds, not at 22', () => {
    expect(after(21_999).maySave()).toBe(true);
    expect(after(22_000).maySave()).toBe(false);
  });

  it('gives a step 20 seconds, and never more than is left', () => {
    expect(after(0).stepTimeoutMs()).toBe(20_000);
    expect(after(5_000).stepTimeoutMs()).toBe(20_000);
    expect(after(5_001).stepTimeoutMs()).toBe(19_999);
    expect(after(24_000).stepTimeoutMs()).toBe(1_000);
  });

  it('has 1 second left after 24, none after 25, and a step never gets 0', () => {
    expect(after(24_000).leftMs()).toBe(1_000);
    expect(after(25_000).leftMs()).toBe(0);
    expect(after(90_000).leftMs()).toBe(0);
    expect(after(90_000).stepTimeoutMs()).toBe(1);
  });

  it('gives no more than the whole time when the clock of the machine is set back', () => {
    expect(after(-60_000).leftMs()).toBe(CALL_MS);
  });

  it('reads the time of now at each question', () => {
    let now = 0;
    const clock = callClock(0, () => now);
    expect(clock.mayStart()).toBe(true);
    now = 13_000;
    expect(clock.mayStart()).toBe(false);
    expect(callClock(Date.now() - 24_000).leftMs()).toBeLessThanOrEqual(1_000);
  });

  it('is nowhere later than the specification and the function that runs it', () => {
    expect(NO_NEW_STEP_AFTER_MS).toBeLessThanOrEqual(14_000);
    expect(STEP_MS).toBeLessThanOrEqual(20_000);
    expect(CALL_MS).toBeLessThanOrEqual(28_000);
    // Time for the last write: 2 seconds for a place, then a transaction; the host stops at 30.
    expect(NO_SAVE_AFTER_MS + 2_000 + 5_000).toBeLessThanOrEqual(30_000);
    // After the reads run again a step can still start.
    expect(READS_AGAIN_MS).toBeLessThan(NO_NEW_STEP_AFTER_MS);
    // The last step that may start can have the time that makes a cut one count as slow or not.
    expect(SLOW_STEP_MS).toBeLessThan(STEP_MS);
    expect(LEASE_SECONDS * 1_000).toBeGreaterThan(30_000);
  });
});

describe('the limits of a turn', () => {
  const used = (over: Partial<Counters> = {}): Counters => ({
    steps: 0,
    toolCalls: 0,
    tokens: 0,
    costMicroUsd: 0,
    ...over,
  });

  it('are those of the specification', () => {
    expect(TURN_LIMITS).toEqual({
      steps: 12,
      toolCalls: 30,
      tokens: 200_000,
      costMicroUsd: 500_000,
    });
  });

  it.each([
    ['steps', 'limit_steps'],
    ['tokens', 'limit_tokens'],
    ['costMicroUsd', 'limit_cost'],
  ] as const)('%s: free before the limit, used up at it and past it', (key, code) => {
    const limit = TURN_LIMITS[key];
    expect(overLimit(used({ [key]: limit - 1 }))).toBeNull();
    expect(overLimit(used({ [key]: limit }))).toBe(code);
    expect(overLimit(used({ [key]: limit + 1 }))).toBe(code);
  });

  it('toolCalls: the 30th is allowed and answered from, the 31st is not', () => {
    expect(overLimit(used({ toolCalls: 29 }))).toBeNull();
    expect(overLimit(used({ toolCalls: 30 }))).toBeNull();
    expect(overLimit(used({ toolCalls: 31 }))).toBe('limit_calls');
  });

  it('names the first one when several are used up', () => {
    expect(overLimit(used())).toBeNull();
    expect(overLimit(used({ steps: 12, toolCalls: 31, tokens: 1e6 }))).toBe('limit_steps');
    expect(overLimit(used({ tokens: 1e6, costMicroUsd: 1e6 }))).toBe('limit_tokens');
  });
});

describe('the cost of a step', () => {
  const usage = (over: Partial<ModelUsage> = {}): ModelUsage => ({
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    ...over,
  });

  it('is that of `costOf`, in millionths of a dollar', () => {
    const some = usage({ input: 40_000, output: 1_200, cacheRead: 30_000, cacheWrite: 5_000 });
    for (const model of Object.keys(MODEL_PRICES)) {
      const exact = (costOf(model, some) as number) * 1e6;
      const micro = microUsdOf(model, some);
      expect(Number.isInteger(micro), model).toBe(true);
      expect(micro - exact, model).toBeGreaterThan(-0.001);
      expect(micro - exact, model).toBeLessThan(1);
    }
    // 5,000 plain at 4, 30,000 read at 0.2, 5,000 written at 5, 1,200 out at 20.
    expect(microUsdOf('claude-opus-5-5', some)).toBe(20_000 + 6_000 + 25_000 + 24_000);
  });

  it('is rounded up, but not for the noise of a division', () => {
    expect(microUsdOf('claude-haiku-5-5', usage({ input: 1 }))).toBe(1);
    expect(microUsdOf('claude-haiku-5-5', usage())).toBe(0);
    // Whole numbers of millionths stay as they are, whatever the floating point makes of them.
    for (let tokens = 10; tokens <= 5_000; tokens += 10) {
      expect(microUsdOf('claude-haiku-5-5', usage({ input: tokens })), String(tokens)).toBe(
        tokens / 10,
      );
    }
  });

  it('of a model without a price is the dearest there is', () => {
    const some = usage({ input: 40_000, output: 1_200, cacheRead: 30_000, cacheWrite: 5_000 });
    const known = Object.keys(MODEL_PRICES).map((model) => microUsdOf(model, some));
    for (const model of ['claude-unknown-9', '', 'toString', '__proto__']) {
      expect(microUsdOf(model, some), model).toBe(Math.max(...known));
    }
  });
});
