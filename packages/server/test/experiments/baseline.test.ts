// The arithmetic of baseline and forecast: figures of a sample, of old totals and without a paying
// company, and what reaches `forecast` of @erp/experiment-rules.
import { forecast } from '@erp/experiment-rules';
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../ads-signals/test/random.ts';
import {
  type BaselineFigures,
  type ForecastGoal,
  figuresOfSample,
  figuresOfTotals,
  figuresWithoutPayers,
  forecastInputOf,
  forecastOf,
} from '../../src/experiments/baseline.ts';

const WORKED = [
  ...Array.from({ length: 10 }, () => 0),
  ...[1000, 1200, 1500, 1500, 2000, 2400, 3000, 4500, 9000, 60000],
];
const shareGoal: ForecastGoal = {
  measure: 'share',
  better: 'more',
  baseline: 0.1,
  tolerance: 0.1,
  uncutBaseline: null,
  afterHours: 48,
};
const amountGoal: ForecastGoal = {
  ...shareGoal,
  measure: 'amount',
  baseline: 1755,
  uncutBaseline: 4305,
};
const EVEN = { a: 5000, b: 5000 };
const NOW = new Date('2026-12-23T10:00:00.000Z');
const figures = (over: Partial<BaselineFigures> = {}): BaselineFigures => ({
  ...figuresOfSample('amount', WORKED, 100),
  ...over,
});

describe('figures of a sample', () => {
  it('caps are the 90th and 99th percentile of the values that are not zero', () => {
    const got = figuresOfSample('amount', [...WORKED].reverse(), 7);
    expect(got).toMatchObject({
      n: 20,
      capMinor: 9000,
      uncutCapMinor: 60000,
      mean: 1755,
      uncutBaseline: 4305,
      hitShare: 0.5,
      unitsPerDay: 7,
      littleHistory: true,
    });
    expect(got.spread).toBeCloseTo(Math.sqrt(10_397_500 - 3_080_025), 8);
    expect(got.spread).toBeCloseTo(2705.08, 2);
  });

  it('takes the place by nearest rank also where 0.9 × k is not exact in floating point', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(figuresOfSample('amount', values, 1)).toMatchObject({
      capMinor: 90,
      uncutCapMinor: 99,
    });
  });

  it('gives for one value that value as caps and mean, without spread', () => {
    expect(figuresOfSample('amount', [500], 1)).toMatchObject({
      n: 1,
      mean: 500,
      spread: 0,
      hitShare: 1,
      capMinor: 500,
      uncutCapMinor: 500,
      uncutBaseline: 500,
    });
    expect(figuresOfSample('share', [1], 1)).toMatchObject({ n: 1, mean: 1, spread: 0 });
  });

  it('gives no spread for equal values', () => {
    const got = figuresOfSample('amount', Array<number>(60).fill(123_456_789), 1);
    expect(got).toMatchObject({ mean: 123_456_789, spread: 0, littleHistory: false });
  });

  it('has caps of at least 1 and finite figures without any value', () => {
    for (const values of [[], [0, 0]]) {
      expect(figuresOfSample('amount', values, 1)).toMatchObject({
        mean: 0,
        spread: 0,
        hitShare: 0,
        capMinor: 1,
        uncutCapMinor: 1,
        uncutBaseline: 0,
      });
    }
    expect(figuresOfSample('share', [], 1)).toMatchObject({ mean: 0, spread: 0, hitShare: 0 });
  });

  it('has little history with fewer than 50 values', () => {
    expect(figuresOfSample('share', Array<number>(49).fill(1), 1).littleHistory).toBe(true);
    expect(figuresOfSample('share', Array<number>(50).fill(1), 1).littleHistory).toBe(false);
    expect(figuresOfTotals({ n: 49, sum: 1, squares: 1, hits: 1 }, 1).littleHistory).toBe(true);
    expect(figuresOfTotals({ n: 50, sum: 1, squares: 1, hits: 1 }, 1).littleHistory).toBe(false);
  });

  it('keeps the caps in order and agrees with old totals for 1,000 random samples', () => {
    const random = seeded(4306);
    for (let i = 0; i < 1000; i += 1) {
      const length = random.between(1, 200);
      const zeros = random.between(0, 100);
      const amounts = Array.from({ length }, () => (random.chance(zeros) ? 0 : random.size(7)));
      const amount = figuresOfSample('amount', amounts, 3);
      expect(amount.uncutCapMinor).toBeGreaterThanOrEqual(amount.capMinor as number);
      expect(amount.capMinor).toBeGreaterThanOrEqual(1);
      expect(amount.spread).toBeGreaterThanOrEqual(0);

      const shares = amounts.map((value) => (value === 0 ? 0 : 1));
      const hits = shares.filter((value) => value === 1).length;
      const share = figuresOfSample('share', shares, 3);
      expect(share).toEqual(figuresOfTotals({ n: length, sum: hits, squares: hits, hits }, 3));
      expect(share).toMatchObject({ capMinor: null, uncutCapMinor: null, uncutBaseline: null });
    }
  });

  it('reads mean, spread and hit share from old totals', () => {
    expect(figuresOfTotals({ n: 4, sum: 20, squares: 200, hits: 2 }, 9)).toEqual({
      n: 4,
      mean: 5,
      spread: 5,
      hitShare: 0.5,
      capMinor: null,
      uncutCapMinor: null,
      uncutBaseline: null,
      unitsPerDay: 9,
      littleHistory: true,
    });
  });

  it('counts a seat in the time of the goal without a paying company', () => {
    const got = figuresWithoutPayers({
      seatMinor: 1000,
      payShare: 0.1,
      days: 60,
      unitsPerDay: 4,
      n: 80,
    });
    expect(got).toMatchObject({
      n: 80,
      capMinor: 40000,
      uncutCapMinor: 200000,
      mean: 200,
      uncutBaseline: 200,
      hitShare: 0.1,
      unitsPerDay: 4,
      littleHistory: false,
    });
    expect(got.spread).toBeCloseTo(600, 8);
    const odd = figuresWithoutPayers({
      seatMinor: 999,
      payShare: 0.2,
      days: 7,
      unitsPerDay: 1,
      n: 0,
    });
    expect([odd.capMinor, odd.uncutCapMinor]).toEqual([4662, 23310]);
  });
});

describe('the forecast', () => {
  it('the smallest challenger decides', () => {
    const input = forecastInputOf(shareGoal, figures(), { a: 5000, b: 3000, c: 2000 });
    expect(input?.share).toBe(2000 / 7000);
    expect(forecastInputOf(shareGoal, figures(), { a: 5000, b: 2000, c: 3000 })).toEqual(input);
    // A share of 0 takes no part.
    expect(forecastInputOf(shareGoal, figures(), { a: 5000, b: 3000, c: 2000, d: 0 })).toEqual(
      input,
    );
  });

  it('gives share and units of the two versions compared', () => {
    expect(forecastInputOf(shareGoal, figures(), { a: 5000, b: 3000, c: 2000 })).toMatchObject({
      share: 2000 / 7000,
      unitsPerDay: 70,
      challengers: 2,
      afterHours: 48,
    });
    // Only the proportion of the shares counts.
    expect(forecastInputOf(shareGoal, figures(), { a: 0.5, b: 0.3, c: 0.2 })).toMatchObject({
      unitsPerDay: 70,
    });
  });

  it('lets hitShare and challengers reach the forecast', () => {
    const input = forecastInputOf(amountGoal, figures(), EVEN);
    expect(input).toEqual({
      goal: {
        measure: 'amount',
        better: 'more',
        baseline: 1755,
        tolerance: 0.1,
        uncutBaseline: 4305,
      },
      spread: figures().spread,
      share: 0.5,
      unitsPerDay: 100,
      afterHours: 48,
      hitShare: 0.5,
      challengers: 1,
    });
    expect(forecastInputOf(shareGoal, figures(), EVEN)).not.toHaveProperty('hitShare');
    for (const hitShare of [null, 0]) {
      expect(forecastInputOf(amountGoal, figures({ hitShare }), EVEN)).not.toHaveProperty(
        'hitShare',
      );
    }
    const three = { a: 1, b: 1, c: 1, d: 1 };
    const many = forecastInputOf(amountGoal, figures({ hitShare: 0.01 }), three);
    expect(many).toMatchObject({ hitShare: 0.01, challengers: 3 });
    const at = NOW.toISOString();
    expect(forecastOf(amountGoal, figures({ hitShare: 0.01 }), three, NOW)).toEqual({
      ...forecast(many as NonNullable<typeof many>),
      codes: ['little_history'],
      at,
    });
  });

  it('never gives fewer days for a smaller hitShare', () => {
    let last = { daysFor20: 0, daysFor50: 0 };
    let first: number | null = null;
    for (const hitShare of [1, 0.8, 0.5, 0.2, 0.05, 0.01, 0.001, 0.0001]) {
      const got = forecastOf(amountGoal, figures({ hitShare, littleHistory: false }), EVEN, NOW);
      const days = {
        daysFor20: got.daysFor20 ?? Number.POSITIVE_INFINITY,
        daysFor50: got.daysFor50 ?? Number.POSITIVE_INFINITY,
      };
      expect(days.daysFor20).toBeGreaterThanOrEqual(last.daysFor20);
      expect(days.daysFor50).toBeGreaterThanOrEqual(last.daysFor50);
      expect(got.codes).toEqual([]);
      first ??= got.daysFor50;
      last = days;
    }
    expect(last.daysFor50).toBeGreaterThan(first as number);
  });

  it('is null where no forecast can be made', () => {
    const cases: [ForecastGoal, BaselineFigures, Parameters<typeof forecastOf>[2]][] = [
      [{ ...shareGoal, measure: 'rate' }, figures(), EVEN],
      [{ ...shareGoal, baseline: 0 }, figures(), EVEN],
      [shareGoal, figures({ unitsPerDay: 0 }), EVEN],
      [shareGoal, figures(), { a: 10_000 }],
      [shareGoal, figures(), { a: 10_000, b: 0 }],
      [shareGoal, figures(), { b: 5000, c: 5000 }],
      [shareGoal, figures(), { a: 0, b: 5000 }],
    ];
    for (const [goal, given, shares] of cases) {
      expect(forecastInputOf(goal, given, shares)).toBeNull();
      expect(forecastOf(goal, given, shares, NOW)).toEqual({
        daysFor20: null,
        daysFor50: null,
        codes: ['little_history'],
        at: '2026-12-23T10:00:00.000Z',
      });
    }
  });

  it('is null for units that all have one value: nobody paid says nothing of the spread', () => {
    const nobody = figuresOfSample('amount', Array<number>(60).fill(0), 100);
    expect(forecastInputOf(amountGoal, nobody, EVEN)).toBeNull();
    expect(forecastOf(amountGoal, nobody, EVEN, NOW)).toMatchObject({
      daysFor20: null,
      daysFor50: null,
      codes: [],
    });
    const totals = figuresOfTotals({ n: 60, sum: 0, squares: 0, hits: 0 }, 100);
    expect(forecastInputOf(shareGoal, totals, EVEN)).toBeNull();
    // One who paid is enough to say something, and it takes long.
    const one = figuresOfSample('amount', [...Array<number>(59).fill(0), 9000], 100);
    expect(forecastInputOf(amountGoal, one, EVEN)).toMatchObject({ hitShare: 1 / 60 });
  });

  it('lets through what forecast refuses', () => {
    expect(() => forecastOf({ ...shareGoal, baseline: 2 }, figures(), EVEN, NOW)).toThrow();
  });
});
