// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/ai/src/hours.ts (lines 1-160).
// Changes: only the pure pieces the availability engine needs (`usFederalHolidays`, `hoursOn`
// and their date helpers); `localMoment`, `zonedInstant`, `addDays` and `weekdayOf` come from
// this package's `time.ts` on `@erp/formula/dates`; the open/closed state of the engine is not
// ported; the settings types are local.
import { addDays, type TimeInterval, type WeeklyHours, weekdayOf } from './time.ts';

/** A day with other hours than the weekly ones; no hours means closed all day. */
export interface SpecialDay {
  /** "YYYY-MM-DD". */
  readonly date: string;
  readonly name: string;
  readonly hours: readonly TimeInterval[];
}

/** The business-hours values the meeting hours of a day are worked out from, by key. */
export interface HoursValues {
  readonly 'hours.weekly': WeeklyHours;
  readonly 'hours.holidays': readonly SpecialDay[];
  readonly 'hours.us_federal_holidays': boolean;
}

function nthWeekday(year: number, month: number, weekday: number, nth: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

function lastWeekday(year: number, month: number, weekday: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  const offset = (last.getUTCDay() - weekday + 7) % 7;
  return new Date(Date.UTC(year, month - 1, last.getUTCDate() - offset)).toISOString().slice(0, 10);
}

/** A fixed-date holiday is observed on Friday when it falls on Saturday, Monday for Sunday. */
function observed(date: string): string {
  const day = weekdayOf(date);
  if (day === 'saturday') return addDays(date, -1);
  if (day === 'sunday') return addDays(date, 1);
  return date;
}

/** The US federal holidays of a year, by the date they are observed, with their names. */
export function usFederalHolidays(year: number): ReadonlyMap<string, string> {
  const fixed = (month: number, day: number) =>
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const holidays = new Map<string, string>();
  const add = (date: string, name: string) => {
    holidays.set(date, name);
  };
  add(observed(fixed(1, 1)), "New Year's Day");
  add(nthWeekday(year, 1, 1, 3), 'Martin Luther King Jr. Day');
  add(nthWeekday(year, 2, 1, 3), "Washington's Birthday");
  add(lastWeekday(year, 5, 1), 'Memorial Day');
  add(observed(fixed(6, 19)), 'Juneteenth');
  add(observed(fixed(7, 4)), 'Independence Day');
  add(nthWeekday(year, 9, 1, 1), 'Labor Day');
  add(nthWeekday(year, 10, 1, 2), 'Columbus Day');
  add(observed(fixed(11, 11)), 'Veterans Day');
  add(nthWeekday(year, 11, 4, 4), 'Thanksgiving Day');
  add(observed(fixed(12, 25)), 'Christmas Day');
  // New Year's Day of the next year can be observed on December 31 of this one.
  const nextNewYear = observed(`${year + 1}-01-01`);
  if (nextNewYear.startsWith(String(year))) add(nextNewYear, "New Year's Day");
  return holidays;
}

function sorted(intervals: readonly TimeInterval[]): TimeInterval[] {
  return [...intervals].sort((a, b) => (a.open < b.open ? -1 : a.open > b.open ? 1 : 0));
}

/** The open intervals of one calendar day, sorted, and the holiday behind them if any. */
export function hoursOn(
  values: HoursValues,
  date: string,
): { readonly intervals: readonly TimeInterval[]; readonly holiday: string | null } {
  const special = values['hours.holidays'].find((day) => day.date === date);
  if (special !== undefined) {
    return {
      intervals: sorted(special.hours),
      holiday: special.name.length > 0 ? special.name : 'a special day',
    };
  }
  if (values['hours.us_federal_holidays']) {
    const name = usFederalHolidays(Number(date.slice(0, 4))).get(date);
    if (name !== undefined) return { intervals: [], holiday: name };
  }
  return { intervals: sorted(values['hours.weekly'][weekdayOf(date)] ?? []), holiday: null };
}
