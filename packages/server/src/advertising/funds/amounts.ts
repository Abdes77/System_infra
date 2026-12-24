/**
 * What a budget costs (track TADY, Q41.514 to Q41.516 and Q41.529, contract sections 8 and 17.4):
 * pure, in whole minor units and in days of UTC, today included. Each part is rounded up by itself,
 * so a charge is never below the exact share and never a whole unit per part above it.
 */
import { monthOf } from './charges.ts';
import { toMinor } from './ledger.ts';

export { inForce, monthOf } from './charges.ts';

export const DAY_MS = 86_400_000;
/** With fewer days left than this, a first charge pays for the next month too. */
const SHORT_REST_DAYS = 10;
/** A renewal is made this many days before its month begins. */
export const RENEWAL_DAYS_BEFORE = 5;
/** After this day of its own month a renewal pays only for the days left. */
const LATE_AFTER_DAY = 2;
/** Spending is settled at the latest this many days after its day; older days are not waited for. */
export const SETTLED_AFTER_DAYS = 35;
/** An account this much behind the newest booked day of any account has no days to come. */
const SILENT_DAYS = 7;
/** Without a booked day for longer than this nobody manages an account (contract section 17.4). */
const UNMANAGED_DAYS = 14;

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
  (startOf(month, 1).getTime() - startOf(month).getTime()) / DAY_MS;

/** The days left of the month, today included. */
export const daysLeft = (now: Date): number => daysIn(monthOf(now)) - now.getUTCDate() + 1;

/** `minor` × `part` ÷ `whole`, rounded up; for amounts that are not below 0. */
export function shareUp(minor: number, part: number, whole: number): number {
  const divisor = BigInt(whole);
  return toMinor((BigInt(minor) * BigInt(part) + divisor - 1n) / divisor);
}

/** The day (UTC) of a moment, as `YYYY-MM-DD`; such days compare as texts. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

const timeOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);

export const addDays = (day: string, days: number): string =>
  dayOf(new Date(timeOf(day) + days * DAY_MS));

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

// ---- The renewal ----

/** The one month a renewal can be due for: the next one as soon as it is near, else the present. */
export function renewalMonth(now: Date): string {
  const next = nextMonth(monthOf(now));
  return dayOf(now) >= addDays(`${next}-01`, -RENEWAL_DAYS_BEFORE) ? next : monthOf(now);
}

/** How many days of its month a renewal pays for, and the last day before those. */
export interface RenewalSpan {
  payDays: number;
  /** `YYYY-MM-DD`: what is left has to last until the end of this day. */
  until: string;
}

/**
 * A renewal pays for its whole month. A late one, and one of a month in which collection began,
 * pays only for the days left of it, today included.
 */
export function renewalSpan(month: string, collectionBegan: string | null, now: Date): RenewalSpan {
  const isRunning = month === monthOf(now);
  const isLate = now.getUTCDate() > LATE_AFTER_DAY || collectionBegan?.slice(0, 7) === month;
  return isRunning && isLate
    ? { payDays: daysLeft(now), until: addDays(dayOf(now), -1) }
    : { payDays: daysIn(month), until: addDays(`${month}-01`, -1) };
}

/**
 * The last day (`YYYY-MM-DD`) whose spending is not waited for any more. `lastDays` holds the latest
 * booked day of each account; `collectionBegan` is the day the money of the present order came.
 */
export function lastSettledDay(
  lastDays: readonly string[],
  collectionBegan: string | null,
  now: Date,
): string {
  const oldest = addDays(dayOf(now), -SETTLED_AFTER_DAYS);
  const recent = lastDays.filter((day) => day >= oldest).sort();
  const newest = recent.at(-1);
  // One that is closed or silent for longer has no days to come.
  const slowest = newest && recent.find((day) => day >= addDays(newest, -SILENT_DAYS));
  // Nothing was spent before the money was there.
  const before = collectionBegan && addDays(collectionBegan, -1);
  return [oldest, before, slowest].reduce<string>(
    (last, day) => (day && day > last ? day : last),
    oldest,
  );
}

/** How many days there are after `last`, up to and with `until`. */
export const daysAfter = (last: string, until: string): number =>
  Math.max(0, (timeOf(until) - timeOf(last)) / DAY_MS);

/**
 * Whether somebody manages an account: a day was booked in the last 14 days, or the order is so
 * young (`orderMade`, the day its first charge was made) that an account may still be starting.
 */
export function isManaged(
  lastDays: readonly string[],
  orderMade: string | null,
  now: Date,
): boolean {
  const since = addDays(dayOf(now), -UNMANAGED_DAYS);
  return [...lastDays, ...(orderMade === null ? [] : [orderMade])].some((day) => day >= since);
}

export interface NeedInput {
  /** The budget in force, and the number of days of the month it is spread over. */
  inForceMinor: number;
  monthDays: number;
  /** The days after the last settled one that come before the renewal's, and what is booked of them. */
  openDays: number;
  bookedMinor: number;
  /** What lead finding takes of the present month, and keeps open (`shareView`). */
  claimedMinor: number;
  openMinor: number;
  isManaged: boolean;
  /** The renewal's month is paid already, by a void first charge. */
  isMonthPaid: boolean;
}

/**
 * What the budget in force can still cost before the renewal's days begin (contract section 17.4).
 * What is left above it is carried over.
 */
export function needOf(input: NeedInput): number {
  const { inForceMinor, claimedMinor, openMinor } = input;
  const advertising = (budgetMinor: number) =>
    Math.max(0, shareUp(budgetMinor, 1, input.monthDays) * input.openDays - input.bookedMinor);
  // Of a month that is paid already lead finding keeps its share open, and the budget wanted holds
  // that share too: kept here as well, it would be charged twice.
  if (input.isMonthPaid || (claimedMinor === 0 && openMinor === 0)) {
    return advertising(inForceMinor);
  }
  if (!input.isManaged) return openMinor;
  const besideShare = advertising(Math.max(0, inForceMinor - claimedMinor)) + openMinor;
  return Math.max(advertising(inForceMinor), besideShare);
}

/** The media of a renewal: the budget for its days, less what is carried over; never below 0. */
export function renewalMedia({
  wantedMinor,
  leftMinor,
  needMinor,
  payDays,
  monthDays,
}: {
  wantedMinor: number;
  leftMinor: number;
  needMinor: number;
  payDays: number;
  monthDays: number;
}): number {
  const carried = Math.max(0, leftMinor - needMinor);
  return Math.max(0, shareUp(wantedMinor, payDays, monthDays) - carried);
}
