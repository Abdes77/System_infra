// Money from one currency to another, rounded UP (Q41.105, Q41.114). `convertAmount` of `@erp/money`
// rounds half away from zero, so a limit checked with it could be passed by half a unit.
import { currencyDigits, isCurrency, isRate, RATE_DIGITS, type Rate } from '@erp/money';

/** 10 to the power of n, for all the digits that can come together here. */
const POWERS = Array.from({ length: 2 * RATE_DIGITS + 1 }, (_, n) => 10n ** BigInt(n));
const power = (n: number): bigint => POWERS[n] ?? 10n ** BigInt(n);

const MAX_RATES = 256;
/** The rates found right, as whole numbers of `RATE_DIGITS` digits; it changes the speed, no result. */
const wholeRates = new Map<Rate, bigint>();

/** Null for a rate that is none. */
function wholeRate(rate: Rate | null | undefined): bigint | null {
  const known = wholeRates.get(rate as Rate);
  if (known !== undefined) return known;
  if (!isRate(rate)) return null;
  const [whole = '', fraction = ''] = rate.split('.');
  const scaled = BigInt(whole + fraction.padEnd(RATE_DIGITS, '0'));
  if (wholeRates.size >= MAX_RATES) wholeRates.clear();
  wholeRates.set(rate, scaled);
  return scaled;
}

/**
 * `amount` minor units of `from` in minor units of `to`, exact and rounded up; `rate` is how much of
 * `to` one whole unit of `from` is. Null without a valid rate, for a result outside the safe
 * integers, and for an amount or a currency that is none: the caller must refuse then.
 */
export function convertUp(
  amount: number,
  from: string,
  to: string,
  rate: Rate | null | undefined,
): number | null {
  const scaledRate = wholeRate(rate);
  if (scaledRate === null || !Number.isSafeInteger(amount)) return null;
  if (!isCurrency(from) || !isCurrency(to)) return null;
  const top = BigInt(amount) * scaledRate * power(currencyDigits(to));
  const bottom = power(RATE_DIGITS + currencyDigits(from));
  // Division cuts towards zero, so only a positive rest needs one more.
  const converted = Number(top / bottom + (top % bottom > 0n ? 1n : 0n));
  return Number.isSafeInteger(converted) ? converted : null;
}
