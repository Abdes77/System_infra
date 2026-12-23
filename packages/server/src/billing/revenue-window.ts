// From revenue rows to the value of a unit of a test (rules M10 to M13 of "what a company paid").
// Pure: no clock, no database, no network. Fractions of `BigInt` stay exact and the sum is rounded
// once; a value leaves as a safe integer or a `RangeError` is thrown.
import type { RevenueEntry } from '@erp/db';
import { currencyDigits, RATE_DIGITS, type Rate, rateToScaled, roundHalfAway } from '@erp/money';

export type CountedEntry = Pick<
  RevenueEntry,
  'amountMinor' | 'currency' | 'paidAt' | 'periodFrom' | 'periodTo'
>;

const MS_PER_DAY = 86_400_000n;
const HOURS_PER_DAY = 24n;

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
    let n = BigInt(entry.amountMinor) * common;
    let d = to - from;
    if (entry.currency !== window.currency) {
      const rate = rateOn(entry.currency, new Date(entry.paidAt).toISOString().slice(0, 10));
      if (rate === null) return null;
      n *= rateToScaled(rate) * 10n ** BigInt(currencyDigits(window.currency));
      d *= 10n ** BigInt(RATE_DIGITS + currencyDigits(entry.currency));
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

/** The entries that belong to a unit (M13). */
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
