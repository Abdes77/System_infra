// Cost arithmetic of @erp/stock (design part 16, D6 and section 4.1; spec Q16.3). A value is whole
// minor units of one currency as a `BigInt`; a rate is minor units per unit as a `BigInt` scaled
// by 10^12 (the 12-decimal text of `cost_rate`); a quantity is scaled by 10^6 (`quantity.ts`).
// Every division rounds half away from zero (docs/contracts/records.md §6.7). Pure code: no clock,
// no `Intl`, no Node module, no work at load beyond the constants below.
import { requireBigInt, StockMathError } from './quantity.ts';

/** Digits after the point of a rate (`cost_rate`). */
export const RATE_SCALE = 12;

const RATE_FACTOR = 10n ** 12n;
const QTY_FACTOR = 10n ** 6n;
const QTY_RATE_FACTOR = 10n ** 18n; // a quantity times a rate carries both scales
/** Decimal text of a rate: no exponent, no white space, no `+`, no `.5` or `5.`. */
const RATE_TEXT = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Reads a rate, scaled by 10^12 (`'123.000000000000'` gives `123000000000000n`). Text that does not
 * match `^-?\d+(\.\d+)?$` (or no string at all) is `StockMathError` `not_a_number`; a non-zero
 * digit after the 12th decimal is `too_precise` (trailing zeros do not count). No size limit:
 * `'-0'` gives `0n`.
 */
export function parseRate(s: string): bigint {
  const m = typeof s === 'string' ? RATE_TEXT.exec(s) : null;
  if (!m) throw new StockMathError('not_a_number', 'the rate is not decimal text');
  const frac = (m[3] ?? '').replace(/0+$/, '');
  if (frac.length > RATE_SCALE) {
    throw new StockMathError(
      'too_precise',
      `a rate has at most ${RATE_SCALE} digits after the point`,
    );
  }
  const r = BigInt((m[2] as string) + frac.padEnd(RATE_SCALE, '0'));
  return m[1] === '-' ? -r : r;
}

/**
 * A rate as text with exactly 12 digits after the point, `'-'` for negatives and never
 * `'-0.000000000000'` (`-500000000000n` gives `'-0.500000000000'`).
 */
export function formatRate(r: bigint): string {
  requireBigInt('formatRate', 'r', r);
  const negative = r < 0n;
  const abs = negative ? -r : r;
  const frac = (abs % RATE_FACTOR).toString().padStart(RATE_SCALE, '0');
  return `${negative ? '-' : ''}${abs / RATE_FACTOR}.${frac}`;
}

/**
 * `n / d` rounded half away from zero for every sign of `n` and `d` (`roundDiv(5n, 2n)` is `3n`,
 * `roundDiv(-5n, 2n)` and `roundDiv(5n, -2n)` are `-3n`). `d === 0n` throws `RangeError`.
 * Here and in the functions below, an argument that is not a `BigInt` throws `RangeError`
 * (T16VS06). No size limit: `BigInt` arithmetic is exact at any size.
 */
export function roundDiv(n: bigint, d: bigint): bigint {
  requireBigInt('roundDiv', 'n', n);
  requireBigInt('roundDiv', 'd', d);
  if (d === 0n) throw new RangeError('roundDiv: division by zero');
  const q = n / d; // truncated toward zero
  const r = n % d; // carries the sign of n
  const absR = r < 0n ? -r : r;
  const absD = d < 0n ? -d : d;
  if (absR * 2n < absD) return q;
  // `<` binds before `===`: the quotient is positive when n and d have the same sign.
  return n < 0n === d < 0n ? q + 1n : q - 1n;
}

/** The value of `qty` (scaled by 10^6) at `unitMinor` minor units per unit: `roundDiv(qty * unitMinor, 10^6)`. */
// biome-ignore lint/suspicious/noShadowRestrictedNames: design 4.1 names this export `valueOf`; a module-level function shadows no object's own `valueOf`.
export function valueOf(qty: bigint, unitMinor: bigint): bigint {
  requireBigInt('valueOf', 'qty', qty);
  requireBigInt('valueOf', 'unitMinor', unitMinor);
  return roundDiv(qty * unitMinor, QTY_FACTOR);
}

/** The value of `qty` (scaled by 10^6) at `rate` (scaled by 10^12): `roundDiv(qty * rate, 10^18)`. */
export function valueAtRate(qty: bigint, rate: bigint): bigint {
  requireBigInt('valueAtRate', 'qty', qty);
  requireBigInt('valueAtRate', 'rate', rate);
  return roundDiv(qty * rate, QTY_RATE_FACTOR);
}

/**
 * The rate (scaled by 10^12) of `value` minor units over `qty` (scaled by 10^6):
 * `roundDiv(value * 10^18, qty)`. `qty === 0n` throws `RangeError` through `roundDiv`.
 */
export function rateOf(value: bigint, qty: bigint): bigint {
  requireBigInt('rateOf', 'value', value);
  requireBigInt('rateOf', 'qty', qty);
  return roundDiv(value * QTY_RATE_FACTOR, qty);
}

/** The exact rate of a whole minor-unit price per unit: `unitMinor * 10^12`. */
export function rateFromUnit(unitMinor: bigint): bigint {
  requireBigInt('rateFromUnit', 'unitMinor', unitMinor);
  return unitMinor * RATE_FACTOR;
}
