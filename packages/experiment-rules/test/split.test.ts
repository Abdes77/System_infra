// @vitest-environment node
// The chi-square distribution behind `splitIsBroken` against figures that were not worked out here, beside the
// frozen cases of `cases/split.json` (rules section 5).
import * as fc from 'fast-check';
import { chiSquaredDistributionTable } from 'simple-statistics';
import { describe, expect, it } from 'vitest';
import { splitIsBroken } from '../src/index.ts';
import { chiSquareChance } from '../src/split.ts';
import { frozen, RUN } from './generate.ts';
import { chiSquareChance as referenceChance } from './reference.ts';

/** The x at which the chance falls to `p`, by halving. */
function valueFor(p: number, degrees: number): number {
  let low = 0;
  let high = 100;
  for (let i = 0; i < 100; i += 1) {
    const middle = (low + high) / 2;
    if (chiSquareChance(middle, degrees) > p) low = middle;
    else high = middle;
  }
  return low;
}

describe('chiSquareChance', () => {
  // The table of rules section 5.
  it.each([
    [1, 0.05, 3.841],
    [1, 0.001, 10.828],
    [1, 0.0001, 15.137],
    [2, 0.05, 5.991],
    [2, 0.001, 13.816],
    [2, 0.0001, 18.421],
    [3, 0.05, 7.815],
    [3, 0.001, 16.266],
    [3, 0.0001, 21.108],
  ])('with %i degrees of freedom is %f at %f, within 0.5 %%', (degrees, p, x) => {
    expect(Math.abs(chiSquareChance(x, degrees) / p - 1)).toBeLessThan(0.005);
  });

  it.each([1, 2, 3] as const)(
    'agrees with the table of simple-statistics, %i degrees',
    (degrees) => {
      const rows = Object.entries(chiSquaredDistributionTable[degrees]);
      expect(rows.length).toBeGreaterThan(8);
      for (const [p, x] of rows) {
        // The table has two decimals, some of them cut off instead of rounded.
        expect(Math.abs(valueFor(Number(p), degrees) - (x as number))).toBeLessThan(0.0101);
      }
    },
  );

  it('agrees with the reference from 0 to 60, and has no jump where it stops counting', () => {
    for (const degrees of [1, 2, 3]) {
      for (let x = 0; x < 60; x += 0.37) {
        expect(chiSquareChance(x, degrees)).toBeCloseTo(referenceChance(x, degrees), 12);
      }
      expect(chiSquareChance(99.99, degrees)).toBeLessThan(1e-14);
      expect(chiSquareChance(1e300, degrees)).toBe(0);
    }
  });

  it('is above 0.0001 at 15 with any degrees of freedom, so that splitIsBroken may stop there', () => {
    for (const degrees of [1, 2, 3]) expect(chiSquareChance(15, degrees)).toBeGreaterThan(0.0001);
  });
});

describe('splitIsBroken', () => {
  const four = (value: fc.Arbitrary<number>) =>
    fc.record({ a: value, b: value, c: value, d: value });

  it('says what the reference says of x = Σ (count − expected)² / expected', async () => {
    const answers = { true: 0, false: 0 };
    await fc.assert(
      fc.property(
        four(fc.integer({ min: 0, max: 3 })),
        four(fc.integer({ min: -60, max: 60 })),
        fc.integer({ min: 100, max: 2000 }),
        (shares, off, units) => {
          const keys = (['a', 'b', 'c', 'd'] as const).filter((key) => shares[key] > 0);
          const counts = Object.fromEntries(
            keys.map((key) => [key, units * shares[key] + off[key]]),
          ) as Partial<Record<'a' | 'b' | 'c' | 'd', number>>;
          const all = keys.reduce((sum, key) => sum + (counts[key] ?? 0), 0);
          const weights = keys.reduce((sum, key) => sum + shares[key], 0);
          const x = keys.reduce((sum, key) => {
            const expected = (all * shares[key]) / weights;
            return sum + ((counts[key] ?? 0) - expected) ** 2 / expected;
          }, 0);
          const wanted = keys.length > 1 && referenceChance(x, keys.length - 1) < 0.0001;
          answers[`${wanted}`] += 1;
          expect(splitIsBroken(frozen(shares), frozen(counts))).toBe(wanted);
        },
      ),
      RUN,
    );
    expect(Math.min(answers.true, answers.false)).toBeGreaterThan(20);
  });

  it('has its border at 15.137 for two versions, right above where it begins to count', () => {
    // x = 4 · 100² / units: 15.129 and 15.163.
    expect(splitIsBroken({ a: 1, b: 1 }, { a: 1422, b: 1222 })).toBe(false);
    expect(splitIsBroken({ a: 1, b: 1 }, { a: 1419, b: 1219 })).toBe(true);
  });

  it.each([
    ['shares.b', { a: 1, b: -1 }, {}],
    ['shares.a', { a: Number.NaN, b: 1 }, {}],
    ['counts.a', { a: 1, b: 1 }, { a: Number.POSITIVE_INFINITY }],
    ['counts.c', { a: 1, b: 1 }, { c: -1 }],
  ])('refuses %s', (path, shares, counts) => {
    expect(() => splitIsBroken(shares, counts)).toThrow(new TypeError(`splitIsBroken: ${path}`));
  });
});
