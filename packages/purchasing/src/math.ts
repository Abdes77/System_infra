// Exact arithmetic of @erp/purchasing (design part 17, section 4.1). Everything is `bigint`; no value
// ever passes through `Number`. Quantities are scaled by 10^6 (`QTY_ONE`), amounts are whole minor
// units, percentages and rates are decimal strings with at most four digits after the point.

/** One unit of quantity: quantities are `bigint` scaled by 10^6 (the scale of `@erp/stock`). */
export const QTY_ONE = 1_000_000n;

/** The codes of `PurchaseMathError`. */
export type PurchaseMathErrorCode = 'too_precise' | 'out_of_range' | 'not_a_number';

/** A malformed percentage or an input outside a function's domain. `message` is the code. */
export class PurchaseMathError extends Error {
  readonly code: PurchaseMathErrorCode;

  constructor(code: PurchaseMathErrorCode) {
    super(code);
    this.name = 'PurchaseMathError';
    this.code = code;
  }
}

/**
 * `n / d` rounded half away from zero, for every sign of `n` and `d` (docs/contracts/records.md
 * §6.7). `d === 0n` throws `PurchaseMathError('out_of_range')`.
 */
export function roundDiv(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new PurchaseMathError('out_of_range');
  const negative = n < 0n !== d < 0n;
  const absN = n < 0n ? -n : n;
  const absD = d < 0n ? -d : d;
  const quotient = (2n * absN + absD) / (2n * absD);
  return negative ? -quotient : quotient;
}

const PERCENT_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * A percentage or rate from 0 to 100 as its value × 10^4 (`'12.5'` → `125000n`). Grammar exactly
 * `^(-?)(\d+)(?:\.(\d+))?$`, anything else (or a value that is not a string) is `not_a_number`.
 * Trailing zeros of the fraction are ignored. Below 0 or above 100 is `out_of_range` (`'-0'` is 0);
 * only then more than four significant decimals is `too_precise`, so `'100.00001'` is `out_of_range`.
 */
export function parsePercent(s: string): bigint {
  if (typeof s !== 'string') throw new PurchaseMathError('not_a_number');
  const parts = PERCENT_PATTERN.exec(s);
  if (parts === null) throw new PurchaseMathError('not_a_number');
  const whole = BigInt(parts[2] as string);
  const fraction = (parts[3] ?? '').replace(/0+$/, '');
  if (parts[1] === '-' && (whole !== 0n || fraction !== '')) {
    throw new PurchaseMathError('out_of_range');
  }
  if (whole > 100n || (whole === 100n && fraction !== '')) {
    throw new PurchaseMathError('out_of_range');
  }
  if (fraction.length > 4) throw new PurchaseMathError('too_precise');
  return whole * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

/** `percent` of `amount`, rounded half away from zero: `roundDiv(amount × p, 100 × 10^4)`. */
export function applyPercent(amount: bigint, percent: string): bigint {
  return roundDiv(amount * parsePercent(percent), 1_000_000n);
}
