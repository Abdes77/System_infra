// Amounts in whole minor units and rates between currencies, rounded to the safe side (Q41.1131,
// Q41.1132): what is spent and the rates go up, what is allowed goes down. `convertAmount` and
// `crossRate` of `@erp/money` round to the nearest, which can be the wrong side by one unit. All
// arithmetic is in `BigInt`. Pure.
import { currencyDigits, isRate, normalizeRate, RATE_DIGITS, type Rate } from '@erp/money';

export interface Amount {
  amountMinor: number;
  currency: string;
}

/** Per currency the rate to the budget's currency, which itself has `1`; null: none is known. */
export type Rates = Readonly<Record<string, Rate | null>>;

const ONE = 10n ** BigInt(RATE_DIGITS);

/** `n ÷ d` rounded up, for `n` of 0 or more. */
const divideUp = (n: bigint, d: bigint): bigint => (n + d - 1n) / d;

/** The rate times 10^12; a `RangeError` for what is no rate above 0. */
function scaled(rate: Rate): bigint {
  const [whole, fraction = ''] = normalizeRate(rate).split('.');
  return BigInt(`${whole}${fraction.padEnd(RATE_DIGITS, '0')}`);
}

/** `minor` when it is a safe integer of 0 or more, else a `RangeError`. */
export function checkedMinor(minor: number, what: string): number {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new RangeError(`${what} is not an amount: ${minor}`);
  }
  return minor;
}

/** An amount and its currency as two columns hold them; null for two nulls. */
export function amountOf(minor: string | null, currency: string | null): Amount | null {
  if (minor === null || currency === null) return null;
  return { amountMinor: checkedMinor(Number(minor), 'a stored amount'), currency };
}

/** The exact product as a fraction: `minor × rate × 10^(digits(to) − digits(from))`. */
function product(minor: number, from: string, to: string, rate: Rate): [bigint, bigint] {
  return [
    BigInt(checkedMinor(minor, 'the amount')) * scaled(rate) * 10n ** BigInt(currencyDigits(to)),
    ONE * 10n ** BigInt(currencyDigits(from)),
  ];
}

const minorOf = (value: bigint): number => checkedMinor(Number(value), 'the result');

/** What `minor` of `from` is in `to`, rounded up: for what is or may be spent. */
export function convertUp(minor: number, from: string, to: string, rate: Rate): number {
  return minorOf(divideUp(...product(minor, from, to, rate)));
}

/** What `minor` of `from` is in `to`, rounded down: for what is allowed. */
export function convertDown(minor: number, from: string, to: string, rate: Rate): number {
  const [n, d] = product(minor, from, to, rate);
  return minorOf(n / d);
}

/** The largest amount of `from` that `convertUp` with this rate makes no more than `total` of `to`. */
export function mostFor(total: number, from: string, to: string, rate: Rate): number {
  const n = BigInt(checkedMinor(total, 'the total')) * ONE * 10n ** BigInt(currencyDigits(from));
  const most = n / (scaled(rate) * 10n ** BigInt(currencyDigits(to)));
  const largest = BigInt(Number.MAX_SAFE_INTEGER);
  return Number(most < largest ? most : largest);
}

/**
 * The sum of `amounts` in `to`, each rounded up by itself; null when one above 0 has no rate, which
 * is never to be read as 0. A `bigint`, because a sum may be no safe integer.
 */
export function sumUp(amounts: readonly Amount[], to: string, rates: Rates): bigint | null {
  let sum = 0n;
  for (const { amountMinor, currency } of amounts) {
    if (amountMinor === 0) continue;
    const rate = rates[currency] ?? null;
    if (rate === null) return null;
    sum += divideUp(...product(amountMinor, currency, to, rate));
  }
  return sum;
}

/**
 * The rate from one currency to another through the euro, from what one euro is in each: 12 digits,
 * rounded up. A `RangeError` when the result has more digits than a rate holds.
 */
export function rateUp(perEuroFrom: Rate, perEuroTo: Rate): Rate {
  const rate = divideUp(scaled(perEuroTo) * ONE, scaled(perEuroFrom));
  const fraction = (rate % ONE).toString().padStart(RATE_DIGITS, '0');
  return normalizeRate(`${rate / ONE}.${fraction}`);
}

/** The higher of two rates; null when both are null. */
export function higherRate(a: Rate | null, b: Rate | null): Rate | null {
  if (a === null || b === null) return a ?? b;
  return scaled(a) >= scaled(b) ? a : b;
}

/** `value` when it is a rate, else null. */
export const rateOrNull = (value: unknown): Rate | null => (isRate(value) ? value : null);
