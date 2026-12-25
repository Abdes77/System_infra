// Money between our minor units and Google's millionths (Q41.609). Whole-number arithmetic with
// `BigInt`; no amount passes through a float step. Rounding is half up on amounts that are not
// negative; a cost or budget that is read is rounded up, and one that is sent is never raised.

import currencyDigits from './vendor/currency-digits.json' with { type: 'json' };
import type { WireContext } from './wire.ts';

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
/** A text of millionths: longer ones could never give a safe amount. */
const MICROS = /^\d{1,30}$/;
/** The shortest text of a finite number that is not negative, as `String` writes it. */
const DECIMAL = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

function checkDigits(digits: number): number {
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) {
    throw new TypeError('digits is not a whole number from 0 to 6');
  }
  return digits;
}

// ---------- the currency ----------

export type Currency = Pick<WireContext, 'currency' | 'currencyDigits'>;

/**
 * The digits after the point of a currency, or null for one that nobody knows: a guess could make an
 * amount 100 times another. The table is that of `packages/money`, which follows CLDR and not the
 * digits printed in ISO 4217 (HUF has none, for example); a test compares the two.
 */
export const digitsOf = (currency: string): number | null =>
  // A text only: a list of one code would be read as that code here, and as no code further on.
  typeof currency === 'string' && Object.hasOwn(currencyDigits, currency)
    ? currencyDigits[currency as keyof typeof currencyDigits]
    : null;

/** The digits of the account's currency; throws unless the context has the right ones. */
export function digitsFor(ctx: Currency): number {
  if (digitsOf(ctx.currency) !== ctx.currencyDigits) {
    throw new TypeError('currencyDigits are not the digits of a known currency');
  }
  return ctx.currencyDigits;
}

/**
 * The currencies whose smallest billed amount is larger than our minor unit, in millionths: "Minimum
 * unit" of https://developers.google.com/google-ads/api/data/codes-formats, read on 2026-12-24.
 * Google refuses a budget, bid or limit that is no multiple of it.
 */
const BILLED_MICROS: ReadonlyMap<string, bigint> = new Map([
  ['JOD', 10_000n],
  ['RSD', 1_000_000n],
  ['TND', 10_000n],
]);

/**
 * A limit as Google can bill it: rounded down, so that it is never higher than what was meant. Null
 * when nothing is left, because 0 is no limit to Google.
 */
export function limitMicros(ctx: Currency, minor: number): string | null {
  const micros = BigInt(toMicros(minor, digitsFor(ctx)));
  const billed = micros - (micros % (BILLED_MICROS.get(ctx.currency) ?? 1n));
  return billed === 0n ? null : billed.toString();
}

// ---------- the arithmetic ----------

function checkMinor(minor: number): bigint {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new TypeError('minor is not a safe whole number of 0 or more');
  }
  return BigInt(minor);
}

/** `value / divisor`, half up; both are not negative and the divisor is a power of ten. */
function halfUp(value: bigint, divisor: bigint): bigint {
  const whole = value / divisor;
  return (value % divisor) * 2n >= divisor ? whole + 1n : whole;
}

function safeNumber(value: bigint, what: string): number {
  if (value > SAFE) throw new TypeError(`${what} gives an amount past the safe whole numbers`);
  return Number(value);
}

export function toMicros(minor: number, digits: number): string {
  return (checkMinor(minor) * 10n ** BigInt(6 - checkDigits(digits))).toString();
}

function inMinor(
  micros: string | number,
  digits: number,
  divide: (value: bigint, divisor: bigint) => bigint,
): number {
  const fits =
    typeof micros === 'number'
      ? Number.isSafeInteger(micros) && micros >= 0
      : typeof micros === 'string' && MICROS.test(micros);
  if (!fits) throw new TypeError('micros is not a whole number of 0 or more');
  const divisor = 10n ** BigInt(6 - checkDigits(digits));
  return safeNumber(divide(BigInt(micros), divisor), 'micros');
}

export const toMinor = (micros: string | number, digits: number): number =>
  inMinor(micros, digits, halfUp);

/** For what an account has cost or may cost: too little would let it spend more. */
export const toMinorUp = (micros: string | number, digits: number): number =>
  inMinor(micros, digits, (value, divisor) => (value + divisor - 1n) / divisor);

/** The amount in whole units, such as 12.34, read from its decimal text. */
export function toUnits(minor: number, digits: number): number {
  const text = checkMinor(minor)
    .toString()
    .padStart(checkDigits(digits) + 1, '0');
  if (digits === 0) return Number(text);
  return Number(`${text.slice(0, -digits)}.${text.slice(-digits)}`);
}

/**
 * Google gives a conversion value as a decimal number. Its shortest text is what was meant, so
 * 1.005 with two digits is 101 although the float behind it is a little less.
 */
export function unitsToMinor(units: number, digits: number): number {
  const match =
    typeof units === 'number' && Number.isFinite(units) && units >= 0
      ? DECIMAL.exec(String(units))
      : null;
  if (match === null) throw new TypeError('units is not a finite number of 0 or more');
  const [, whole, fraction = '', exponent = '0'] = match;
  const value = BigInt(`${whole}${fraction}`);
  const shift = Number(exponent) - fraction.length + checkDigits(digits);
  const minor = shift >= 0 ? value * 10n ** BigInt(shift) : halfUp(value, 10n ** BigInt(-shift));
  return safeNumber(minor, 'units');
}
