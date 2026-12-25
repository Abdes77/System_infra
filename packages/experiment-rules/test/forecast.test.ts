// @vitest-environment node
// `forecast` against the lead it speaks of, beside the frozen cases of `cases/forecast.json` (rules section 6).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ForecastInput } from '../src/contract.ts';
import { forecast, leadOf } from '../src/index.ts';
import { AMOUNT, frozen, hitsOf, RUN, SHARE } from './generate.ts';
import { forecastFigures } from './reference.ts';

const plain: ForecastInput = {
  goal: SHARE,
  spread: 0.3,
  share: 0.5,
  unitsPerDay: 1,
  afterHours: 0,
};

const input: fc.Arbitrary<ForecastInput> = fc.record(
  {
    goal: fc.constantFrom(SHARE, AMOUNT, { ...SHARE, baseline: 0.9 }),
    spread: fc.double({ min: 0.1, max: 3, noNaN: true }),
    share: fc.double({ min: 0.05, max: 0.95, noNaN: true }),
    unitsPerDay: fc.integer({ min: 1, max: 500 }),
    afterHours: fc.integer({ min: 0, max: 1000 }),
    hitShare: fc.double({ min: 0.02, max: 1, noNaN: true }),
    challengers: fc.integer({ min: 1, max: 3 }),
  },
  { requiredKeys: ['goal', 'spread', 'share', 'unitsPerDay', 'afterHours'] },
);
/** `spread` is drawn in parts of the baseline. */
const inputs = input.map((i) => ({ ...i, spread: i.spread * i.goal.baseline }));

describe('forecast', () => {
  it('finds the units that the reference finds one by one', async () => {
    let told = 0;
    await fc.assert(
      fc.property(inputs, (drawn) => {
        const got = forecast(frozen(drawn));
        for (const [name, part] of [
          ['daysFor20', 0.2],
          ['daysFor50', 0.5],
        ] as const) {
          const { days, steady } = forecastFigures(drawn, part);
          if (!steady) continue;
          if (days !== null) told += 1;
          expect(got[name]).toBe(days);
        }
      }),
      { ...RUN, numRuns: 200 },
    );
    expect(told).toBeGreaterThan(100);
  });

  it('is never longer for the larger lead, nor shorter with more challengers', async () => {
    const days = (value: number | null) => value ?? Number.POSITIVE_INFINITY;
    await fc.assert(
      fc.property(inputs, (drawn) => {
        const one = forecast({ ...drawn, challengers: 1 });
        const three = forecast({ ...drawn, challengers: 3 });
        expect(days(one.daysFor50)).toBeLessThanOrEqual(days(one.daysFor20));
        expect(days(one.daysFor20)).toBeLessThanOrEqual(days(three.daysFor20));
      }),
      RUN,
    );
  });

  it('uses the bound of the lead: 40 percent more units prove it, 20 percent fewer do not', () => {
    // 10 to 15 percent, one unit a day: the days are the units.
    const units = forecast(plain).daysFor50 ?? 0;
    const lowOf = (total: number) => {
      const each = Math.round(total / 2);
      return leadOf(
        [
          {
            shares: { a: 1, b: 1 },
            totals: {
              a: hitsOf(each, Math.round(each * 0.1)),
              b: hitsOf(each, Math.round(each * 0.15)),
            },
          },
        ],
        SHARE,
        'b',
        0.025,
      ).low;
    };
    // Not exactly that many: the forecast takes one spread, 0.3, for both, and at 15 percent it is 0.357.
    expect(units).toBeGreaterThan(1000);
    expect(lowOf(units * 1.4)).toBeGreaterThan(0);
    expect(lowOf(units * 0.8)).toBeLessThan(0);
  });

  it('does not take the rounding of a division for one more unit', () => {
    // 50 / (1 − 0.8) is 250.00000000000006.
    const half = { ...SHARE, baseline: 0.5 };
    expect(forecast({ ...plain, goal: half, spread: 0.001, share: 0.8 }).daysFor50).toBe(250);
  });

  it('gives no figure where none can be told, and comes to an end', () => {
    const none = { daysFor20: null, daysFor50: null };
    expect(forecast({ ...plain, goal: { ...SHARE, baseline: 1 } })).toEqual(none);
    expect(forecast({ ...plain, goal: AMOUNT, spread: 1e200 })).toEqual(none);
    expect(forecast({ ...plain, spread: 1e9, unitsPerDay: 1e300 })).toEqual(none);
    expect(forecast({ ...plain, unitsPerDay: 1e-310 })).toEqual(none);
    expect(forecast({ ...plain, goal: { ...AMOUNT, baseline: 1e-300 }, spread: 0 }).daysFor50).toBe(
      200,
    );
    expect(forecast({ ...plain, afterHours: 3651 * 24 })).toEqual(none);
  });

  it.each<[string, object]>([
    ['goal.baseline', { goal: { ...SHARE, baseline: 1.5 } }],
    ['goal.better', { goal: { ...SHARE, better: 'up' } }],
    ['spread', { spread: -1 }],
    ['share', { share: 0 }],
    ['share', { share: 1 }],
    ['unitsPerDay', { unitsPerDay: Number.POSITIVE_INFINITY }],
    ['afterHours', { afterHours: Number.NaN }],
    ['hitShare', { hitShare: Number.NaN }],
    ['challengers', { challengers: -1 }],
  ])('refuses %s', (path, change) => {
    expect(() => forecast({ ...plain, ...change } as ForecastInput)).toThrow(
      new TypeError(`forecast: ${path}`),
    );
  });
});
