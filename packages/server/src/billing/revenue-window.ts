// From revenue rows to the value of a unit of a test (rules M10 to M13 of "what a company paid").
// Pure: no clock, no database, no network. Fractions of `BigInt` stay exact and the sum is rounded
// once; a value leaves as a safe integer or a `RangeError` is thrown.
//
// A row holds what Stripe holds: a number of Stripe's smallest unit of the currency (`stripeDigits`).
// For some currencies that is not the platform's minor unit (`currencyDigits`): Stripe counts
// forints and Icelandic krónur in hundredths, the platform in whole ones. The value is the
// platform's money, in minor units of the goal's currency, so every row is turned, also one that
// has the currency of the goal.
import type { RevenueEntry } from '@erp/db';
import { currencyDigits, RATE_DIGITS, type Rate, rateToScaled, roundHalfAway } from '@erp/money';

export type CountedEntry = Pick<
  RevenueEntry,
  'amountMinor' | 'currency' | 'paidAt' | 'periodFrom' | 'periodTo'
>;

const MS_PER_DAY = 86_400_000n;
const HOURS_PER_DAY = 24n;

/** The currencies Stripe counts in whole units, and those it counts in thousandths. */
const STRIPE_NO_DECIMALS: ReadonlySet<string> = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);
const STRIPE_THREE_DECIMALS: ReadonlySet<string> = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

/**
 * The decimals of the unit Stripe counts a currency in (upper case): 0 or 3 for the two lists of
 * https://docs.stripe.com/currencies, else 2. ISK and UGX have no decimals any more, but Stripe
 * still counts them in hundredths; so it does HUF, COP, IDR and others the platform gives none.
 */
export function stripeDigits(currency: string): number {
  if (STRIPE_NO_DECIMALS.has(currency)) return 0;
  return STRIPE_THREE_DECIMALS.has(currency) ? 3 : 2;
}

/** The number of the UTC day of a time, counted from 1970 (no time here is before that). */
const dayNumber = (time: string): bigint => BigInt(Date.parse(time)) / MS_PER_DAY;
const smaller = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const larger = (a: bigint, b: bigint): bigint => (a > b ? a : b);

function commonDivisor(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

/** M10 to M12. `rateOn(from, day)` answers the rate from `from` to the goal's currency, or null. */
export function countedMinor(
  entries: readonly CountedEntry[],
  window: { seenAt: string; afterHours: number; currency: string },
  rateOn: (from: string, day: string) => Rate | null,
): number | null {
  const first = dayNumber(window.seenAt);
  const end = first + BigInt(window.afterHours) / HOURS_PER_DAY;
  // The sum is `top / bottom`; `bottom` stays above 0.
  let top = 0n;
  let bottom = 1n;
  for (const entry of entries) {
    const from = dayNumber(entry.periodFrom);
    const to = larger(dayNumber(entry.periodTo), from + 1n);
    const common = smaller(end, to) - larger(first, from);
    // No day in common: the row counts 0, so it asks for no rate.
    if (common <= 0n) continue;
    // From Stripe's unit of the row's currency to the platform's minor unit of the goal's.
    let n = BigInt(entry.amountMinor) * common * 10n ** BigInt(currencyDigits(window.currency));
    let d = (to - from) * 10n ** BigInt(stripeDigits(entry.currency));
    if (entry.currency !== window.currency) {
      const rate = rateOn(entry.currency, new Date(entry.paidAt).toISOString().slice(0, 10));
      if (rate === null) return null;
      n *= rateToScaled(rate);
      d *= 10n ** BigInt(RATE_DIGITS);
    }
    top = top * d + n * bottom;
    bottom *= d;
    const by = commonDivisor(top, bottom);
    top /= by;
    bottom /= by;
  }
  if (top <= 0n) return 0;
  const value = Number(roundHalfAway(top, bottom));
  if (!Number.isSafeInteger(value)) throw new RangeError('the value is not a safe integer');
  return value;
}

/** The entries that belong to a unit (M13). A deleted company has none: its rows lost its id. */
export function entriesOfUnit(
  entries: readonly RevenueEntry[],
  unit: { unit: string; seenAt: string },
): RevenueEntry[] {
  if (!unit.unit.startsWith('user:')) {
    return entries.filter((entry) => entry.tenantId === unit.unit);
  }
  const userId = unit.unit.slice('user:'.length);
  const seen = Date.parse(unit.seenAt);
  return entries.filter(
    (entry) =>
      entry.userId === userId && entry.signedUpAt !== null && Date.parse(entry.signedUpAt) >= seen,
  );
}
