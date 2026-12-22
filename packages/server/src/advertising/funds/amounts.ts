/**
 * What a budget costs (track TADY, Q41.514 and Q41.515, contract section 8): pure, in whole minor
 * units and in days of UTC, today included. Each part is rounded up by itself, so a charge is never
 * below the exact share and never a whole unit per part above it.
 */
import { monthOf } from './charges.ts';
import { toMinor } from './ledger.ts';

export { inForce, monthOf } from './charges.ts';

/** With fewer days left than this, a first charge pays for the next month too. */
const SHORT_REST_DAYS = 10;

/** The media amount of a charge, and the last month (`YYYY-MM`) it pays for. */
export interface MediaCost {
  mediaMinor: number;
  throughMonth: string;
}

/** The first moment of the month `ahead` months after `month`. */
function startOf(month: string, ahead = 0): Date {
  const start = new Date(`${month}-01T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() + ahead);
  return start;
}

export const nextMonth = (month: string): string => monthOf(startOf(month, 1));

export const daysIn = (month: string): number =>
  (startOf(month, 1).getTime() - startOf(month).getTime()) / 86_400_000;

/** The days left of the month, today included. */
export const daysLeft = (now: Date): number => daysIn(monthOf(now)) - now.getUTCDate() + 1;

/** `minor` × `part` ÷ `whole`, rounded up; for amounts that are not below 0. */
export function shareUp(minor: number, part: number, whole: number): number {
  const divisor = BigInt(whole);
  return toMinor((BigInt(minor) * BigInt(part) + divisor - 1n) / divisor);
}

/** The share of a monthly amount for the days left. */
const restOfMonth = (minor: number, now: Date): number =>
  shareUp(minor, daysLeft(now), daysIn(monthOf(now)));

/** The first charge of a budget, also after a stop, less what is left from before. */
export function firstCost(budgetMinor: number, leftMinor: number, now: Date): MediaCost {
  const isShort = daysLeft(now) < SHORT_REST_DAYS;
  const whole = restOfMonth(budgetMinor, now) + (isShort ? budgetMinor : 0);
  return {
    mediaMinor: Math.max(0, whole - leftMinor),
    throughMonth: isShort ? nextMonth(monthOf(now)) : monthOf(now),
  };
}

/**
 * A raise from `presentMinor`, the budget paid for this month; `nextMinor` is the one paid for the
 * next month, null while that month is not paid.
 */
export function raiseCost(
  budgetMinor: number,
  { presentMinor, nextMinor }: { presentMinor: number; nextMinor: number | null },
  now: Date,
): MediaCost {
  const above = (paidMinor: number) => Math.max(0, budgetMinor - paidMinor);
  return {
    mediaMinor: restOfMonth(above(presentMinor), now) + (nextMinor === null ? 0 : above(nextMinor)),
    throughMonth: nextMinor === null ? monthOf(now) : nextMonth(monthOf(now)),
  };
}
