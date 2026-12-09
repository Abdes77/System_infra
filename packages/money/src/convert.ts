// Exact conversion of an amount in minor units (design part 14, D10). `BigInt` throughout, rounding
// half away from zero, so the browser and the server give the same integer.
import { currencyDigits } from './currencies.ts';
import { RATE_DIGITS, type Rate, rateToScaled, roundHalfAway } from './rates.ts';

// The division lives in rates.ts, which needs it too; rates.ts must not import this file.
export { roundHalfAway };

/** `amount × rate × 10^(digits(to) − digits(from))`, rounded half away from zero. */
export function convertAmount(amount: number, from: string, to: string, rate: Rate): number {
  const scaledRate = rateToScaled(rate);
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError('the amount is not a safe integer');
  }
  const digitsFrom = BigInt(currencyDigits(from));
  const digitsTo = BigInt(currencyDigits(to));
  const result = roundHalfAway(
    BigInt(amount) * scaledRate * 10n ** digitsTo,
    10n ** BigInt(RATE_DIGITS) * 10n ** digitsFrom,
  );
  const converted = Number(result);
  if (!Number.isSafeInteger(converted)) {
    throw new RangeError('the result is not a safe integer');
  }
  return converted === 0 ? 0 : converted;
}
