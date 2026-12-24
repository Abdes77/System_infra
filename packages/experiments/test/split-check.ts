// The split check: whether units fall to the versions as the shares say, and whether two stages of one
// test draw independently. Both by chi-square at 0.001, so about 1 test in 1,000 fails by chance.

import { type Random, seeded } from '../../ads-signals/test/random.ts';
import { drawArm, type VersionKey } from '../src/index.ts';

const KEYS: readonly VersionKey[] = ['a', 'b', 'c', 'd'];
/** Critical values at 0.001 for 1, 2 and 3 degrees of freedom. */
const CRITICAL = [10.828, 13.816, 16.266] as const;

const hex = (random: Random, digits: number): string =>
  Array.from({ length: digits }, () => random.below(16).toString(16)).join('');

const randomId = (random: Random): string =>
  `${hex(random, 8)}-${hex(random, 4)}-7${hex(random, 3)}-8${hex(random, 3)}-${hex(random, 12)}`;

/** Parts of 10,000 for `count` versions, each at least 500. */
function sharesOf(random: Random, count: number): number[] {
  const weights = Array.from({ length: count }, () => random.between(1, 100));
  const sum = weights.reduce((total, weight) => total + weight, 0);
  const parts = weights.map((w) => 500 + Math.floor((w * (10_000 - 500 * count)) / sum));
  parts[0] = 10_000 - parts.slice(1).reduce((total, part) => total + part, 0);
  return parts;
}

const chiSquare = (observed: readonly number[], expected: readonly number[]): number =>
  observed.reduce(
    (sum, n, i) => sum + (n - (expected[i] as number)) ** 2 / (expected[i] as number),
    0,
  );

/**
 * `tests` tests with `units` units each: in the even ones the units are random ids, in the odd ones
 * numbers. Gives how many tests fail the split and how many the independence of stages 1 and 2.
 */
export function splitCheck(tests: number, units: number, seed: number) {
  const random = seeded(seed);
  let badSplits = 0;
  let badPairs = 0;
  for (let t = 0; t < tests; t += 1) {
    const count = 2 + (Math.floor(t / 2) % 3);
    const parts = sharesOf(random, count);
    const shares = Object.fromEntries(parts.map((part, i) => [KEYS[i], part]));
    const test = {
      id: randomId(random),
      stages: [
        { no: 1, from: '2026-01-01T00:00:00Z', shares },
        { no: 2, from: '2026-02-01T00:00:00Z', shares: { a: 5000, b: 5000 } },
      ],
    };
    const seen = parts.map(() => 0);
    // Units by (`a` in stage 1 or not) and (`a` in stage 2 or not).
    const table = [0, 0, 0, 0];
    for (let u = 0; u < units; u += 1) {
      const unit = t % 2 === 0 ? randomId(random) : String(u);
      const first = KEYS.indexOf(drawArm(test, unit, 1).version);
      const second = KEYS.indexOf(drawArm(test, unit, 2).version);
      seen[first] = (seen[first] as number) + 1;
      const cell = (first === 0 ? 0 : 2) + (second === 0 ? 0 : 1);
      table[cell] = (table[cell] as number) + 1;
    }
    const wanted = parts.map((part) => (units * part) / 10_000);
    if (chiSquare(seen, wanted) > (CRITICAL[count - 2] as number)) badSplits += 1;
    const [aa, ab, ba, bb] = table as [number, number, number, number];
    const independent = [
      ((aa + ab) * (aa + ba)) / units,
      ((aa + ab) * (ab + bb)) / units,
      ((ba + bb) * (aa + ba)) / units,
      ((ba + bb) * (ab + bb)) / units,
    ];
    if (chiSquare(table, independent) > CRITICAL[0]) badPairs += 1;
  }
  return { badSplits, badPairs };
}
