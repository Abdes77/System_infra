// Rounding, text order and whole sums (spec Q41.203).
import { fail } from './check.ts';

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
