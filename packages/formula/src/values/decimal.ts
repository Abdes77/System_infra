// Exact decimals of the formula language (docs/FORMULAS.md "Arithmetic", "Division and
// rounding", "Overflow"; design 2.15). Every number, money amount and duration is a `big.js`
// value made by the private constructor below; the global `Big` is never changed. Value errors
// are returned as `{ error }`, never thrown.
import Big from 'big.js';
import type { Decimal, FormulaErrorCode } from '../types.ts';

/** A value error of evaluation. */
export type ValueError = { error: FormulaErrorCode };

/** True for a value error returned by the value layer. */
export function isValueError(v: unknown): v is ValueError {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'error' in v;
}

/** The private constructor: division keeps 20 places, rounded half away from zero. */
const D = Big();
D.DP = 20;
D.RM = 1;

/** big.js rounding modes. */
const RM_DOWN = 0;
const RM_HALF_UP = 1;
const RM_UP = 3;

export type RoundMode = 'half' | 'up' | 'down';
const MODES: Record<RoundMode, 0 | 1 | 3> = { half: RM_HALF_UP, up: RM_UP, down: RM_DOWN };

/** 10^30: a value with this absolute value or more is `overflow`. */
const LIMIT = D('1e30');

export const ZERO: Decimal = D('0');
export const ONE: Decimal = D('1');

/**
 * A decimal from text known to be a number (a literal, a stored value, a constant). Text a
 * person typed goes through `parseNumberText` of `convert.ts`, which returns `bad_number`.
 * Malformed text here is a programming error and throws.
 */
export function dec(text: string | Decimal): Decimal {
  return D(text);
}

export function add(a: Decimal, b: Decimal): Decimal {
  return D(a).plus(b);
}

export function sub(a: Decimal, b: Decimal): Decimal {
  return D(a).minus(b);
}

/** Products are exact; nothing is rounded. */
export function mul(a: Decimal, b: Decimal): Decimal {
  return D(a).times(b);
}

/** 20 decimal places, half away from zero; `div_zero` for a zero divisor. */
export function div(a: Decimal, b: Decimal): Decimal | ValueError {
  if (isZero(b)) return { error: 'div_zero' };
  return D(a).div(b);
}

export function neg(a: Decimal): Decimal {
  return isZero(a) ? ZERO : D(a).neg();
}

export function abs(a: Decimal): Decimal {
  return D(a).abs();
}

/** The whole quotient of `a / b` toward zero, exact (`b` not zero). */
export function truncQuotient(a: Decimal, b: Decimal): Decimal {
  const x = D(a);
  const q = x.minus(x.mod(b)).div(b).round(0, RM_DOWN);
  return isZero(q) ? ZERO : q;
}

/** -1, 0 or 1. */
export function cmp(a: Decimal, b: Decimal): -1 | 0 | 1 {
  return D(a).cmp(b);
}

export function isZero(a: Decimal): boolean {
  return a.c[0] === 0;
}

export function isInteger(a: Decimal): boolean {
  return D(a).round(0, RM_DOWN).eq(a);
}

/**
 * `x` rounded to `digits` places (negative: tens, hundreds, ...): `half` away from zero, `up`
 * away from zero, `down` toward zero. A zero result is never negative.
 */
export function round(x: Decimal, digits: number, mode: RoundMode = 'half'): Decimal {
  const r = D(x).round(digits, MODES[mode]);
  return isZero(r) ? ZERO : r;
}

/** `overflow` when |x| >= 10^30, else `x`. */
export function checkRange(x: Decimal): Decimal | ValueError {
  return D(x).abs().gte(LIMIT) ? { error: 'overflow' } : x;
}

/**
 * `x` to the `n`th, `n` whole from 0 to 100 (the caller checks the exponent: `bad_number`).
 * The range is checked after every multiplication, so the loop stops at the first `overflow`.
 * `pow(0, 0)` is 1.
 */
export function pow(x: Decimal, n: number): Decimal | ValueError {
  let r: Decimal = ONE;
  for (let i = 0; i < n; i++) {
    r = mul(r, x);
    const c = checkRange(r);
    if (isValueError(c)) return c;
  }
  return r;
}

/** Plain text: no exponent, no trailing zeros, `-0` as `0` (`1.50` gives `1.5`). */
export function plain(x: Decimal): string {
  if (isZero(x)) return '0';
  let s = D(x).toFixed();
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

/** Exactly `places` decimals (0 to 20), rounded half away from zero; never `-0`. */
export function fixed(x: Decimal, places: number): string {
  return round(x, places, 'half').toFixed(places);
}

/** The length of `x.toFixed(places)` for an `x` with at most `places` decimals, computed without
 * building the text. */
export function fixedLength(x: Decimal, places: number): number {
  const intDigits = x.e >= 0 ? x.e + 1 : 1;
  const sign = x.s < 0 && !isZero(x) ? 1 : 0;
  return sign + intDigits + (places > 0 ? places + 1 : 0);
}

/** The number of decimal places `x` has (`1.50` has 1, `100` has 0). */
export function scale(x: Decimal): number {
  const digitsAfterPoint = x.c.length - 1 - x.e;
  return x.e >= x.c.length - 1 ? 0 : digitsAfterPoint;
}
