// Whether the units were given out as the shares ask (rules section 5, Q43.705).
import { fail, isAmount, isCount, ofKey } from './check.ts';
import { SPLIT_ERROR } from './constants.ts';
import type { Key } from './contract.ts';

type PerKey = Readonly<Partial<Record<Key, number>>>;

const KEYS: readonly Key[] = ['a', 'b', 'c', 'd'];

/** Up to here the chance is above 0.0001 with any degrees of freedom, so it need not be worked out. */
const NEAR = 15;
/** From here on the chance is below 1e-20 for up to 3 degrees of freedom. */
const FAR = 100;

/**
 * P(X ≥ x) of the chi-square distribution with 1, 2 or 3 degrees of freedom. Two: e^(−x/2). One: twice the tail
 * of the normal distribution beyond √x, from the series 2φ(√x) · √x · (1 + x/3 + x²/(3·5) + …) of the part within.
 * Three: the first term of that series more.
 */
export function chiSquareChance(x: number, degrees: number): number {
  if (x >= FAR) return 0;
  const tail = Math.exp(-x / 2);
  if (degrees === 2) return tail;
  const first = Math.sqrt((2 * x) / Math.PI) * tail;
  let within = 0;
  let term = first;
  // The terms grow while the divisor is below x.
  for (let divisor = 3; divisor <= x + 2 || term > 1e-17; divisor += 2) {
    within += term;
    term *= x / divisor;
  }
  return Math.max(0, 1 - within) + (degrees === 3 ? first : 0);
}

/** `splitIsBroken`; with `entry` a refusal names that entry of `drawnCounts` of `verdictOf`. */
export function isBrokenAt(entry: number | null, shares: PerKey, counts: PerKey): boolean {
  let versions = 0;
  let weights = 0;
  let units = 0;
  let parts = 0;
  for (let i = 0; i < KEYS.length; i += 1) {
    const key = KEYS[i] as Key;
    const share = ofKey(shares, key) ?? 0;
    const count = ofKey(counts, key) ?? 0;
    if (!isAmount(share)) refuse(entry, `shares.${key}`);
    if (!isCount(count)) refuse(entry, `counts.${key}`);
    if (share === 0) continue;
    versions += 1;
    weights += share;
    units += count;
    parts += (count * count) / share;
  }
  if (versions < 2 || units === 0) return false;
  // Σ (count − expected)² / expected = Σ count² / expected − units.
  const x = (parts * weights) / units - units;
  return x > NEAR && chiSquareChance(x, versions - 1) < SPLIT_ERROR;
}

function refuse(entry: number | null, path: string): never {
  return entry === null
    ? fail('splitIsBroken', path)
    : fail('verdictOf', `drawnCounts[${entry}].${path}`);
}

/** One stage, asked only when its units reach 200, 400, 800 … */
export function splitIsBroken(
  shares: Partial<Record<Key, number>>,
  counts: Partial<Record<Key, number>>,
): boolean {
  return isBrokenAt(null, shares, counts);
}
