// Token figures per turn and model prices (T13CS03).
import { describe, expect, it } from 'vitest';
import { type ModelTurn, ModelUnavailableError } from '../../src/adapters/model.ts';
import { costOf, MODEL_PRICES } from '../../src/ai/prices.ts';
import { countFailedAsk, countModelUsage } from '../../src/ai/usage.ts';
import { UsageCounters } from '../../src/usage.ts';

const turn = (
  input: number,
  output: number,
  cacheRead = 0,
  cacheWrite = 0,
): Pick<ModelTurn, 'tokens' | 'usage'> => ({
  tokens: input + output,
  usage: { input, output, cacheRead, cacheWrite },
});
const items = (counters: UsageCounters) =>
  Object.fromEntries(
    counters.items('t', new Date('2026-12-17T00:00:00Z')).map((i) => [i.metric, i.value]),
  );

describe('countFailedAsk', () => {
  const counted = (error: unknown) => {
    const counters = new UsageCounters();
    countFailedAsk(counters, 'chat', error);
    countFailedAsk(undefined, 'chat', error);
    return items(counters);
  };

  it('writes the tokens a failure carries, a cut-off ask as unmetered, and nothing for the rest', () => {
    const spent = { input: 30, output: 2, cacheRead: 0, cacheWrite: 0 };
    expect(counted(new ModelUnavailableError('provider', 'busy', spent))).toEqual({
      ai_tokens: 32,
      ai_input_tokens: 30,
      ai_output_tokens: 2,
      'ai_tokens.chat': 32,
    });
    for (const name of ['TimeoutError', 'AbortError']) {
      expect(counted(new DOMException('stopped', name))).toEqual({ ai_turns_unmetered: 1 });
    }
    for (const error of [new ModelUnavailableError('route'), new Error('a bug'), null, 'text']) {
      expect(counted(error)).toEqual({});
    }
  });
});

describe('countModelUsage', () => {
  it('adds the six metrics of each turn', () => {
    const counters = new UsageCounters();
    countModelUsage(counters, 'chat', turn(55, 12, 20, 5));
    countModelUsage(counters, 'chat', turn(8, 2));
    expect(items(counters)).toEqual({
      ai_tokens: 77,
      ai_input_tokens: 63,
      ai_output_tokens: 14,
      ai_cache_read_tokens: 20,
      ai_cache_write_tokens: 5,
      'ai_tokens.chat': 77,
    });
  });

  it('adds no metric for a turn of zero tokens, and tolerates missing counters', () => {
    const counters = new UsageCounters();
    countModelUsage(counters, 'chat', turn(0, 0));
    expect(counters.items('t', new Date())).toEqual([]);
    expect(() => countModelUsage(undefined, 'chat', turn(1, 1))).not.toThrow();
  });

  it('leaves out only the metrics that are zero', () => {
    const counters = new UsageCounters();
    countModelUsage(counters, 'chat', turn(10, 0));
    expect(items(counters)).toEqual({ ai_tokens: 10, ai_input_tokens: 10, 'ai_tokens.chat': 10 });
  });
});

describe('costOf', () => {
  it('has the price of each model', () => {
    expect(MODEL_PRICES['claude-opus-5-5']).toEqual({
      input: 4,
      output: 20,
      cacheRead: 0.2,
      cacheWrite: 5,
    });
    expect(MODEL_PRICES['claude-fable-5-2']).toEqual({
      input: 8,
      output: 40,
      cacheRead: 0.2,
      cacheWrite: 10,
    });
    expect(MODEL_PRICES['claude-sonnet-5-5']).toEqual({
      input: 2,
      output: 10,
      cacheRead: 0.1,
      cacheWrite: 2.5,
    });
    expect(MODEL_PRICES['claude-haiku-5-5']).toEqual({
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite: 0.125,
    });
  });

  it('prices a million input and output tokens of each model', () => {
    const usage = { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 };
    expect(costOf('claude-opus-5-5', usage)).toBeCloseTo(24, 9);
    expect(costOf('claude-fable-5-2', usage)).toBeCloseTo(48, 9);
    expect(costOf('claude-sonnet-5-5', usage)).toBeCloseTo(12, 9);
    expect(costOf('claude-haiku-5-5', usage)).toBeCloseTo(0.6, 9);
  });

  it('charges cache reads and writes at their own price, not at the input price', () => {
    const usage = { input: 1_000_000, output: 100_000, cacheRead: 200_000, cacheWrite: 100_000 };
    // 700,000 x 4 + 200,000 x 0.2 + 100,000 x 5 + 100,000 x 20, per million.
    expect(costOf('claude-opus-5-5', usage)).toBeCloseTo(2.8 + 0.04 + 0.5 + 2, 9);
    expect(
      costOf('claude-haiku-5-5', { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }),
    ).toBeCloseTo(0.0001, 12);
  });

  it('gives null for a model without a price', () => {
    const usage = { input: 10, output: 10, cacheRead: 0, cacheWrite: 0 };
    expect(costOf('mock', usage)).toBeNull();
    expect(costOf('no-such-model', usage)).toBeNull();
    expect(costOf('toString', usage)).toBeNull();
  });
});
