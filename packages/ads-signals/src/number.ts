// Rounding, text order and whole sums (spec Q41.203), and the z of two shares (spec Q41.208).
import { fail } from './check.ts';
import type { Trial } from './types.ts';

/** From 2^52 on a number has no digit after the point, so there is nothing left to round. */
const WHOLE_FROM = 4503599627370496;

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
  const missed = (a.tries - hitsA + (b.tries - hitsB)) / (a.tries + b.tries);
  // 0 for a pooled share of 0 or 1, and for one so small that the product vanishes.
  const spread = Math.sqrt(pooled * missed * (1 / a.tries + 1 / b.tries));
  return { z: spread === 0 ? 0 : (rateB - rateA) / spread, rateA, rateB, pooled };
}
