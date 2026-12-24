// The one clock of advertising (Q41.1106). Only this file reads the time: every function of this
// part that decides something takes `now` as an argument. Instants are ISO texts in UTC, a day is
// `YYYY-MM-DD` and a month `YYYY-MM`, both in the time zone of an advertising account. Calendar and
// zone arithmetic is that of `@erp/money` and `@erp/scheduling`.
import { isTimeZone, localDay } from '@erp/money';
import { addDays as calendarAddDays, startOfLocalDay } from '@erp/scheduling';

/** An instant names its zone: without one `Date` would read it in the zone of the process. */
const INSTANT_FORM = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

let testClock: (() => string) | null = null;

function parseInstant(instant: string): Date {
  const match = INSTANT_FORM.exec(instant);
  if (match === null) throw new RangeError(`not an instant in ISO form: ${instant}`);
  // Refuses a day that does not exist, which `Date` would move into the next month.
  calendarAddDays(match[1] as string, 0);
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) throw new RangeError(`not a real instant: ${instant}`);
  return date;
}

/** The present instant, in UTC (`2027-01-31T12:00:00.000Z`). */
export function adsNow(): string {
  return testClock === null ? new Date().toISOString() : testClock();
}

/**
 * Test seam: `adsNow` answers this instant, or what the function answers at each call; null gives
 * the real clock back. Throws unless `APP_ENV` is `test`.
 */
export function setAdsClockForTests(now: string | (() => string) | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setAdsClockForTests: only with APP_ENV=test');
  }
  if (now === null) {
    testClock = null;
  } else if (typeof now === 'string') {
    const fixed = parseInstant(now).toISOString();
    testClock = () => fixed;
  } else {
    testClock = () => parseInstant(now()).toISOString();
  }
}

/** How far a clock may be ahead and still be meant as the real one, in tests only. */
const TEST_AHEAD_MS = 5 * 60_000;

/**
 * `now`, or `real` (the time by the database's clock) when `now` is later: the clock of this process
 * is ahead. With `APP_ENV=test` a `now` more than 5 minutes ahead is the test's own time, and stays.
 */
export function notAfter(now: string, real: Date): string {
  const given = parseInstant(now);
  const ahead = given.getTime() - real.getTime();
  const inTest = (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test';
  const isAhead = ahead > 0 && !(inTest && ahead > TEST_AHEAD_MS);
  return (isAhead ? real : given).toISOString();
}

/** The calendar day of `instant` in `timeZone`. */
export function localDayOf(instant: string, timeZone: string): string {
  return localDay(parseInstant(instant), timeZone);
}

/** The day `n` days after `day` (before it when `n` is negative). */
export function addDays(day: string, n: number): string {
  if (!Number.isInteger(n)) throw new RangeError(`not a whole number of days: ${n}`);
  return calendarAddDays(day, n);
}

/** The month (`YYYY-MM`) of a day. */
export function monthOf(day: string): string {
  // `addDays` refuses a text that is no real day.
  return addDays(day, 0).slice(0, 7);
}

/**
 * The instant, in UTC, at which the local day `day` begins in `timeZone`: midnight, or the first
 * instant that exists when the clock skips it; the first of the two when it happens twice.
 */
export function dayStart(day: string, timeZone: string): string {
  // The same zones as `localDayOf`: a fixed offset is none.
  if (!isTimeZone(timeZone)) throw new RangeError(`not a time zone: ${timeZone}`);
  return startOfLocalDay(day, timeZone).toISOString();
}
