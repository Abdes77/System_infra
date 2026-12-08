// The only file of packages/formula/src that touches JavaScript numbers (test/sources.test.ts
// proves it). Everything else computes with exact decimals (`decimal.ts`) or with the whole
// numbers these helpers hand out.
import type { Decimal } from '../types.ts';
import { dec, isInteger, round, type ValueError } from './decimal.ts';

/** A decimal from a JavaScript number, by its shortest round-trip text; NaN and infinities are
 * `bad_number`. */
export function fromJsNumber(n: number): Decimal | ValueError {
  if (!Number.isFinite(n)) return { error: 'bad_number' };
  return dec(String(n === 0 ? 0 : n));
}

/** The nearest JavaScript number. */
export function toJsNumber(d: Decimal): number {
  const n = Number(d.toString());
  return n === 0 ? 0 : n;
}

/** What a stored `number` field receives: the value rounded to 15 significant digits, half away
 * from zero (design 2.15). */
export function toStoredNumber(d: Decimal): number {
  return toJsNumber(dec(d).prec(15, 1));
}

const NUMBER_TEXT = /^-?[0-9]+(\.[0-9]+)?$/;

/** The number a text writes after trimming, `-?[0-9]+(\.[0-9]+)?`; else `bad_number` (`VALUE`). */
export function parseNumberText(s: string): Decimal | ValueError {
  const t = s.trim();
  return NUMBER_TEXT.test(t) ? dec(t) : { error: 'bad_number' };
}

/** A decimal holding the whole number `n`. */
export function decFromInt(n: number): Decimal {
  if (!Number.isSafeInteger(n)) throw new RangeError(`not a safe integer: ${n}`);
  return dec(String(n === 0 ? 0 : n));
}

/** A whole decimal from `min` to `max` as a JavaScript integer; else `bad_number` (a fraction or
 * out of range: the rule of every whole-number argument). */
export function toWholeNumber(d: Decimal, min: number, max: number): number | ValueError {
  if (!isInteger(d)) return { error: 'bad_number' };
  if (d.lt(min) || d.gt(max)) return { error: 'bad_number' };
  return toJsNumber(d);
}

/** `d` cut toward zero to a whole JavaScript number, or `undefined` beyond the safe integers. */
export function truncToInt(d: Decimal): number | undefined {
  const n = toJsNumber(round(d, 0, 'down'));
  return Number.isSafeInteger(n) ? n : undefined;
}

/** The integer that a text of ASCII digits writes (dates and times). */
export function intOf(digits: string): number {
  return Number(digits);
}

/** Whole-number division rounded toward minus infinity. */
export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/** Whole-number division rounded toward zero. */
export function truncDiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

/** The remainder of `floorDiv`: from 0 to `b - 1` for a positive `b`. */
export function floorMod(a: number, b: number): number {
  return a - b * Math.floor(a / b);
}

/** The larger of two whole numbers. */
export function maxInt(a: number, b: number): number {
  return Math.max(a, b);
}

/** The smaller of two whole numbers. */
export function minInt(a: number, b: number): number {
  return Math.min(a, b);
}
