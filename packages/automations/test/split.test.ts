// @vitest-environment node
// `splitByChance` and `splitLeast` against the exact fractions of `reference.ts`.
import { describe, expect, it } from 'vitest';
import { splitByChance, splitLeast } from '../src/index.ts';
import { chanceOf, chancesOf, leastByFractions } from './reference.ts';

describe('splitByChance against exact fractions', () => {
  it('up to 60 units, every count of them, eleven shares', () => {
    let largest = 0;
    for (const hundredths of [1, 5, 10, 15, 33, 50, 67, 85, 90, 95, 99]) {
      for (let units = 1; units <= 60; units++) {
        for (const [ofNew, wanted] of chancesOf(units, hundredths).entries()) {
          const seen = splitByChance(ofNew, units - ofNew, hundredths / 100);
          largest = Math.max(largest, Math.abs(seen - wanted));
        }
      }
    }
    expect(largest).toBeLessThan(1e-12);
  });

  it.each([
    [1000, 60, 5],
    [2500, 415, 15],
    [4000, 2100, 50],
    [6000, 5350, 90],
    [10_000, 5000, 50],
    [10_000, 9100, 90],
  ])('%i units, %i or more of them new, %i in a hundred', (units, ofNew, hundredths) => {
    const wanted = chanceOf(ofNew, units, hundredths);
    // A point that shows something: neither 0 nor 1.
    expect(wanted).toBeGreaterThan(1e-6);
    expect(wanted).toBeLessThan(0.99);
    const seen = splitByChance(ofNew, units - ofNew, hundredths / 100);
    expect(Math.abs(seen - wanted)).toBeLessThan(1e-9);
  });

  it('is a probability at the ends, and 1 when nothing is asked for', () => {
    expect(splitByChance(0, 0, 0.5)).toBe(1);
    expect(splitByChance(0, 400, 0.05)).toBe(1);
    expect(splitByChance(3, 0, 0.1)).toBe(0.001);
    expect(splitByChance(10_000, 0, 0.05)).toBe(0);
    expect(splitByChance(1, 10_000, 0.9)).toBe(1);
  });

  it('refuses a share that is no draw and counts that are no whole numbers from 0', () => {
    for (const share of [0, 1, -0.5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => splitByChance(3, 3, share)).toThrow(TypeError);
      expect(() => splitByChance(0, 0, share)).toThrow(TypeError);
      expect(() => splitLeast(share)).toThrow(TypeError);
    }
    for (const count of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => splitByChance(count, 3, 0.5)).toThrow(TypeError);
      expect(() => splitByChance(3, count, 0.5)).toThrow(TypeError);
      expect(() => splitByChance(0, count, 0.5)).toThrow(TypeError);
    }
  });
});

describe('splitLeast against exact fractions', () => {
  it.each([5, 15, 50, 90])(
    'the whole table at %i in a hundred, each number the least one',
    (hundredths) => {
      const table = splitLeast(hundredths / 100);
      expect(table).toEqual(leastByFractions(hundredths, 200));
      expect(table).toHaveLength(201);
      expect(Object.isFrozen(table)).toBe(true);
      expect(table.every((n, i) => Number.isInteger(n) && n >= 3 && n >= (table[i - 1] ?? 0))).toBe(
        true,
      );
    },
  );

  it('three of three at 10 % are exactly 0.001, which is at most 0.001', () => {
    expect(splitLeast(0.1)).toEqual(leastByFractions(10, 200));
    expect(splitLeast(0.1)[0]).toBe(3);
  });
});
