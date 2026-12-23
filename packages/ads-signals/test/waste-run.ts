// Registers the tests of `waste`: every case of its file, generated inputs against the reference,
// and what must hold between calls. `waste.test.ts` (happy-dom) and `waste.node.test.ts` (node) both
// call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { waste } from '../src/index.ts';
import { CASES } from './cases/waste.ts';
import { registerCases } from './cases-run.ts';
import { seeded } from './random.ts';
import { REFERENCE } from './reference.ts';

const SEED = 4106;
const PAIRS = 1000;
/** λ is `spend / 1000` with this `p` and target, so that spending in whole units sets it. */
const PLAIN = { alpha: 0.05, tolerance: 1, minSpendMinor: 0 };
const TARGET = 1000;
/** From 0.01 to 10^5 are seven powers of ten. */
const MAGNITUDES = 7;

/** `spendMinor` for a λ of the magnitude, and a count near it: within four standard deviations. */
function pairs(): { spendMinor: number; leads: number; targetCostMinor: number }[] {
  const random = seeded(SEED);
  return Array.from({ length: PAIRS }, () => {
    let low = 10;
    for (let more = random.below(MAGNITUDES); more > 0; more -= 1) low *= 10;
    const spendMinor = random.between(low, low * 10 - 1);
    const lambda = Math.floor(spendMinor / TARGET);
    let root = 1;
    while ((root + 1) * (root + 1) <= lambda) root += 1;
    const spread = 4 * root + 4;
    const leads = Math.max(0, lambda + random.between(-spread, spread));
    return { spendMinor, leads, targetCostMinor: TARGET };
  });
}

/** What must be true of a list of probabilities: each at least (or at most) the one before. */
function isOrdered(values: readonly number[], step: (before: number, after: number) => boolean) {
  return values.every((value, i) => i === 0 || step(values[i - 1] as number, value));
}

const probability = (spendMinor: number, leads: number) =>
  waste({ spendMinor, leads, targetCostMinor: TARGET }, PLAIN).probability;

/** Spending for λ from 0.001 over 1 to 10^5, in the thousandths that set it. */
const SIZES = [1, 90, 1000, 2500, 10_000, 100_000, 1_000_000, 100_000_000];

export function registerWasteTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('waste', () => {
    registerCases(waste, CASES, windowType);

    const generated = pairs();
    const half = PAIRS / 2;

    it.each([0, half])(
      'agrees with the reference on 500 generated pairs from number %i',
      (from) => {
        let compared = 0;
        const faults: string[] = [];
        for (const input of generated.slice(from, from + half)) {
          const found = REFERENCE.waste?.([input, PLAIN], waste(input, PLAIN));
          if (found === null || found === undefined) continue;
          compared += 1;
          faults.push(...found.map((fault) => `${JSON.stringify(input)}: ${fault}`));
        }
        console.info(
          `waste, seed ${SEED}, pairs ${from} to ${from + half - 1}: ${compared} compared`,
        );
        expect(faults).toEqual([]);
        // 495 of each half is at least 990 of the 1,000.
        expect(compared).toBeGreaterThanOrEqual(495);
      },
    );

    it('generates λ of every magnitude from 0.01 to 10^5', () => {
      const lengths = generated.map(({ spendMinor }) => String(spendMinor).length);
      expect([...new Set(lengths)].sort()).toEqual([2, 3, 4, 5, 6, 7, 8]);
    });

    it.each(SIZES)('never gets smaller with more leads, %i spent', (spendMinor) => {
      const lambda = Math.floor(spendMinor / TARGET);
      let root = 1;
      while ((root + 1) * (root + 1) <= lambda) root += 1;
      const start = Math.max(0, lambda - 6 * root);
      const step = Math.max(1, Math.floor(root / 8));
      const values = Array.from({ length: 100 }, (_, i) =>
        probability(spendMinor, start + i * step),
      );
      expect(isOrdered(values, (before, after) => after >= before)).toBe(true);
      expect(values.at(-1)).toBeGreaterThan(values[0] as number);
    });

    it.each([0, 1, 5, 80, 10_000])('never gets larger with more spending, %i leads', (leads) => {
      // From nothing spent to well past the count, in 100 even steps.
      const step = (leads + 10) * 20;
      const values = Array.from({ length: 101 }, (_, i) => probability(i * step, leads));
      expect(isOrdered(values, (before, after) => after <= before)).toBe(true);
      expect(values[0]).toBe(1);
      expect(values.at(-1)).toBeLessThan(0.001);
    });

    it('gives a new object and leaves the input and p as they are', () => {
      const input = { spendMinor: 22500, leads: 0, targetCostMinor: 5000 };
      const p = { alpha: 0.05, tolerance: 1.5, minSpendMinor: 2000 };
      const before = structuredClone({ input, p });
      const first = waste(input, p);
      expect(waste(input, p)).toStrictEqual(first);
      expect(waste(input, p)).not.toBe(first);
      expect(first).not.toBe(input);
      expect(Object.values(first).every((value) => typeof value !== 'object')).toBe(true);
      first.probability = 9;
      expect({ input, p }).toStrictEqual(before);
    });
  });
}
