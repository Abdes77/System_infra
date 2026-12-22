// Quantities of @erp/stock (design part 16, D6 and section 4.1; spec Q16.2). A quantity is a
// decimal with at most 6 digits after the point and less than 1,000,000,000 in size, held as a
// `BigInt` scaled by 10^6 (`1.5` is `1500000n`). Pure code: no clock, no `Intl`, no Node module,
// no work at load beyond the constants below.

/** Digits after the point of a quantity. */
export const QTY_SCALE = 6;
/** Exclusive bound of a scaled quantity's size: 1,000,000,000.000000 (columns `numeric(15,6)`). */
export const QTY_LIMIT = 10n ** 15n;

const QTY_FACTOR = 10n ** 6n;
const INT_DIGITS = 9; // a quantity under QTY_LIMIT has at most 9 digits before the point
/** A decimal, optionally with an exponent: no white space, no `+`, no `.5` or `5.` (T16VS02). */
const QTY_TEXT = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/**
 * The error of every refused quantity or rate. `code` says why: `not_a_number` (not a finite
 * number or not decimal text), `too_precise` (a non-zero digit past the allowed decimals) or
 * `out_of_range` (size at or above the limit). `name` is `'StockMathError'`; the message defaults
 * to the code.
 */
export class StockMathError extends Error {
  readonly code: 'not_a_number' | 'too_precise' | 'out_of_range';

  constructor(code: 'not_a_number' | 'too_precise' | 'out_of_range', message?: string) {
    super(message ?? code);
    this.name = 'StockMathError';
    this.code = code;
  }
}

/**
 * A programming error, not a refused figure (T16VS06): a JavaScript caller passed something other
 * than a `BigInt` (a `number`, a string, `null`, an object) where design 4.1 types a `bigint`.
 * Throws `RangeError` naming the function and the argument, so the mistake never reaches the
 * arithmetic (where it would be a bare "Cannot mix BigInt" `TypeError`) or a figure. Internal:
 * `src/index.ts` does not export it.
 */
export function requireBigInt(fn: string, name: string, v: unknown): asserts v is bigint {
  if (typeof v !== 'bigint')
    throw new RangeError(`${fn}: ${name} must be a BigInt, got ${typeof v}`);
}

/**
 * Reads a quantity, scaled by 10^6. A `number` is read through its shortest decimal form
 * (`String(v)`; an exponent such as `1e-7` or `1.5e+21` is expanded exactly), so `0.1 + 0.2`
 * (`0.30000000000000004`) is `too_precise`. A `string` must match
 * `^-?\d+(\.\d+)?([eE][+-]?\d+)?$` with ASCII digits only.
 *
 * Checks in this order: anything else (`NaN`, an infinity, `null`, `undefined`, a boolean, an
 * object, `'0x10'`, `'1_000'`, white space, non-ASCII digits) is `not_a_number`; a non-zero digit
 * after the 6th decimal is `too_precise` (trailing zeros do not count: `'1.0000000'` is 1); a
 * size at or above 10^9 (`|scaled| >= QTY_LIMIT`) is `out_of_range`. `-0` and `'-0'` give `0n`.
 *
 * The exponent is judged from the positions of the first and last non-zero digit before any digit
 * is expanded, so a huge exponent returns at once: a zero mantissa gives `0n`, `'1e999999999'` is
 * `out_of_range` and `'1e-999999999'` is `too_precise`.
 */
export function parseQty(v: number | string): bigint {
  let text: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v))
      throw new StockMathError('not_a_number', 'the quantity is not a finite number');
    text = String(v);
  } else if (typeof v === 'string') {
    text = v;
  } else {
    throw new StockMathError('not_a_number', 'the quantity is not a number or decimal text');
  }
  const m = QTY_TEXT.exec(text);
  if (!m) throw new StockMathError('not_a_number', 'the quantity is not decimal text');
  const negative = m[1] === '-';
  const whole = m[2] as string;
  const digits = whole + (m[3] ?? '');
  // The point sits after `point` digits of `digits` (it may lie outside them).
  const point = whole.length + (m[4] === undefined ? 0 : Number(m[4]));
  let first = 0;
  while (first < digits.length && digits.charCodeAt(first) === 48) first++;
  if (first === digits.length) return 0n;
  let last = digits.length - 1;
  while (digits.charCodeAt(last) === 48) last--;
  if (last + 1 - point > QTY_SCALE) {
    throw new StockMathError(
      'too_precise',
      `a quantity has at most ${QTY_SCALE} digits after the point`,
    );
  }
  if (point - first > INT_DIGITS) {
    throw new StockMathError('out_of_range', 'a quantity is less than 1,000,000,000 in size');
  }
  // Now `first .. point + QTY_SCALE` spans at most 15 positions: expand only those.
  let scaled = '';
  for (let i = first; i < point + QTY_SCALE; i++) scaled += i < digits.length ? digits[i] : '0';
  const q = BigInt(scaled);
  return negative ? -q : q;
}

/**
 * The shortest decimal of any `BigInt` quantity: no exponent, no trailing zeros or point, `'-'`
 * for negatives and never `'-0'` (`1500000n` gives `'1.5'`, `-1n` gives `'-0.000001'`). No limit
 * is checked here. Anything but a `BigInt` throws `RangeError` (T16VS06).
 */
export function formatQty(q: bigint): string {
  requireBigInt('formatQty', 'q', q);
  const negative = q < 0n;
  const abs = negative ? -q : q;
  const whole = (abs / QTY_FACTOR).toString();
  const frac = (abs % QTY_FACTOR).toString().padStart(QTY_SCALE, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/**
 * The quantity as a JavaScript number, exact under `QTY_LIMIT` (at most 15 significant digits):
 * `Number(formatQty(q))`, so `0n` gives `0`, never `-0`. `|q| >= QTY_LIMIT` throws
 * `StockMathError` `out_of_range`; anything but a `BigInt` throws `RangeError` (T16VS06).
 */
export function qtyToNumber(q: bigint): number {
  requireBigInt('qtyToNumber', 'q', q);
  if (q >= QTY_LIMIT || q <= -QTY_LIMIT) {
    throw new StockMathError('out_of_range', 'a quantity is less than 1,000,000,000 in size');
  }
  return Number(formatQty(q));
}
