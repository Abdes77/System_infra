// Rounding, text order and whole sums (spec Q41.203), and the z of two shares (spec Q41.208).
import { fail } from './check.ts';
import type { Trial } from './types.ts';

/** From 2^52 on a number has no digit after the point, so there is nothing left to round. */
const WHOLE_FROM = 4503599627370496;

/**
 * 2^400. A part of a lead may be as small as 5e-324, where a double keeps few digits or none: a product or
 * quotient of it can become 0. Figures multiplied by this stay clear of that, and a power of two changes
 * no other digit. Use it where only the ratio of two results counts, so that it cancels out.
 */
export const LIFT = 2.5822498780869086e120;

/** `x` to 6 decimals, halves away from zero, never `-0`. */
export function round6(x: number): number {
  const a = Math.abs(x) * 1e6;
  if (a >= WHOLE_FROM) return x;
  const rounded = Math.floor(a + 0.5) / 1e6;
  return x < 0 && rounded > 0 ? -rounded : rounded;
}

/** Order by code units, the same on every machine. */
export function compareText(a: string, b: string): -1 | 0 | 1 {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** The sum of two whole numbers; refused at `path` when it is above `MAX_SAFE_INTEGER`. */
export function addWhole(fn: string, path: string, a: number, b: number): number {
  const sum = a + b;
  return Number.isSafeInteger(sum) ? sum : fail(fn, path);
}

/**
 * How far share b lies above share a, in standard deviations, unrounded (spec Q41.208). Hits above
 * tries count as tries. The caller makes sure that tries are at least 1. Swapping a and b turns the
 * sign of `z` and changes nothing else in it: each step that takes both is the same either way round.
 */
export function twoShareZ(
  a: Trial,
  b: Trial,
): { z: number; rateA: number; rateB: number; pooled: number } {
  const hitsA = Math.min(a.hits, a.tries);
  const hitsB = Math.min(b.hits, b.tries);
  const rateA = hitsA / a.tries;
  const rateB = hitsB / b.tries;
  const pooled = (hitsA + hitsB) / (a.tries + b.tries);
  // 1 − pooled, from the misses: `pooled` itself rounds to 1 when only a small part of a hit is missing.
  const missesA = a.tries - hitsA;
  const missesB = b.tries - hitsB;
  const missed = (missesA + missesB) / (a.tries + b.tries);
  // Two shares near 1 have lost the digits that tell them apart; the shares of the misses still have them.
  const step = pooled > 0.5 ? missesA / a.tries - missesB / b.tries : rateB - rateA;
  // 0 for a pooled share of 0 or 1, and for one so small that the product vanishes.
  const spread = Math.sqrt(pooled * missed * (1 / a.tries + 1 / b.tries));
  return { z: spread === 0 ? 0 : step / spread, rateA, rateB, pooled };
}
