// Registers the tests of `compareRates` and of the `twoShareZ` behind it: every case of its file, the
// z of the spec's table, and generated pairs the other way round. `compare.test.ts` (happy-dom) and
// `compare.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { compareRates, type Trial, type Verdict } from '../src/index.ts';
import { round6, twoShareZ } from '../src/number.ts';
import { CASES } from './cases/compareRates.ts';
import { registerCases } from './cases-run.ts';
import { seeded } from './random.ts';

const SEED = 4106;
const PAIRS = 1000;

/** The rows of the spec's table that name a z: a and b, tries and hits. */
const Z_ROWS: [number, number, number, number, z: number][] = [
  [1000, 50, 1000, 80, 2.721095],
  [1000, 50, 1000, 70, 1.883109],
  [1000, 50, 1000, 52, 0.203281],
  [1000, 9, 1000, 11, 0.449467],
  [400, 20, 900, 81, 2.486638],
  [300, 300, 300, 300, 0],
  [1000, 1200, 1000, 900, -10.259784],
];

interface Pair {
  a: Trial;
  b: Trial;
  days: number;
}

/** Two shares near each other, of 200 tries and up; some equal, some with parts or too many hits. */
function pairs(): Pair[] {
  const random = seeded(SEED);
  return Array.from({ length: PAIRS }, () => {
    const share = random.between(0, 1000);
    const trial = (): Trial => {
      const tries = 200 + random.size(9);
      const near = Math.max(0, share + (random.chance(60) ? random.between(-60, 60) : 0));
      const hits = Math.floor((tries * near) / 1000);
      return { tries, hits: random.chance(20) ? hits + random.below(100) / 100 : hits };
    };
    const a = trial();
    const b = random.chance(10) ? { ...a } : trial();
    return { a, b, days: random.between(5, 40) };
  });
}

/** The number with its sign turned round; 0 stays 0, never -0. */
const turned = (x: number | null) => (x === null ? null : 0 - x);
const OTHER: Partial<Record<Verdict, Verdict>> = { a_better: 'b_better', b_better: 'a_better' };

export function registerCompareTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  const generated = pairs();

  describe('compareRates', () => {
    registerCases(compareRates, CASES, windowType);

    it(`turns round exactly when a and b are swapped, ${PAIRS} pairs`, () => {
      const seen = new Map<Verdict, number>();
      let zeros = 0;
      for (const { a, b, days } of generated) {
        const { verdict, z, difference } = compareRates(a, b, days);
        expect(compareRates(b, a, days)).toStrictEqual({
          verdict: OTHER[verdict] ?? verdict,
          z: turned(z),
          difference: turned(difference),
        });
        seen.set(verdict, (seen.get(verdict) ?? 0) + 1);
        if (z === 0) zeros += 1;
      }
      console.info(`compareRates, seed ${SEED}: ${JSON.stringify([...seen])}, z of 0: ${zeros}`);
      expect([...seen.keys()].sort()).toEqual([
        'a_better',
        'b_better',
        'inconclusive',
        'insufficient_data',
        'no_difference',
      ]);
      expect(zeros).toBeGreaterThan(20);
    });

    it('gives a new object and leaves the trials and p as they are', () => {
      const a = { tries: 1000, hits: 1200 };
      const b = { tries: 1000, hits: 900 };
      const p = { minTries: 200, minHits: 20, minDays: 7, maxDays: 28, z: 2.81, sameWithin: 0.1 };
      const before = structuredClone({ a, b, p });
      const first = compareRates(a, b, 14, p);
      expect(compareRates(a, b, 14)).toStrictEqual(first);
      expect(compareRates(a, b, 14, p)).not.toBe(first);
      first.z = 9;
      expect({ a, b, p }).toStrictEqual(before);
    });
  });

  describe('twoShareZ', () => {
    it.each(Z_ROWS)('%i, %i against %i, %i is %d', (tries, hits, triesB, hitsB, z) => {
      expect(round6(twoShareZ({ tries, hits }, { tries: triesB, hits: hitsB }).z)).toBe(z);
    });

    it(`is the same to the last digit when swapped, ${PAIRS} pairs`, () => {
      for (const { a, b } of generated) {
        const { z, rateA, rateB, pooled } = twoShareZ(a, b);
        expect(twoShareZ(b, a)).toStrictEqual({
          z: turned(z),
          rateA: rateB,
          rateB: rateA,
          pooled,
        });
      }
    });

    it('is 0 without a hit, without a miss, and when the root vanishes', () => {
      const z = (tries: number, hitsA: number, hitsB: number) =>
        twoShareZ({ tries, hits: hitsA }, { tries, hits: hitsB });
      expect(z(10, 0, 0)).toStrictEqual({ z: 0, rateA: 0, rateB: 0, pooled: 0 });
      expect(z(10, 10, 11)).toStrictEqual({ z: 0, rateA: 1, rateB: 1, pooled: 1 });
      const tiny = z(1e12, 1e-303, 2e-303);
      expect(tiny.pooled).toBeGreaterThan(0);
      expect(tiny.z).toBe(0);
    });

    it('is not 0 when a part of a hit is missing among very many', () => {
      // The pooled share rounds to 1. By exact fractions: 5e-8 / √(1e-5 / 200000000200 × (1/200 + 1/2e11)).
      const a = { tries: 200_000_000_000, hits: 200_000_000_000 };
      const b = { tries: 200, hits: 199.99999 };
      const { z, pooled } = twoShareZ(a, b);
      expect(pooled).toBe(1);
      expect(z).toBeCloseTo(-100, 3);
      expect(compareRates(a, b, 28).verdict).toBe('a_better');
      expect(compareRates(b, a, 28).verdict).toBe('b_better');
    });
  });
}
