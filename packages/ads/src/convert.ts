// Money from one currency to another, rounded UP (Q41.105, Q41.114). `convertAmount` of `@erp/money`
// rounds half away from zero, so a limit checked with it could be passed by half a unit.
import { currencyDigits, isCurrency, isRate, RATE_DIGITS, type Rate } from '@erp/money';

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
  if (!isRate(rate) || !Number.isSafeInteger(amount)) return null;
  if (!isCurrency(from) || !isCurrency(to)) return null;
  const [whole = '', fraction = ''] = rate.split('.');
  const scaledRate = BigInt(whole + fraction.padEnd(RATE_DIGITS, '0'));
  const top = BigInt(amount) * scaledRate * 10n ** BigInt(currencyDigits(to));
  const bottom = 10n ** BigInt(RATE_DIGITS + currencyDigits(from));
  // Division cuts towards zero, so only a positive rest needs one more.
  const converted = Number(top / bottom + (top % bottom > 0n ? 1n : 0n));
  return Number.isSafeInteger(converted) ? converted : null;
}
