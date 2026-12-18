// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild,
// commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/time.ts.
// Changes: the zone arithmetic (`zonedInstant`, `localMoment` of the source's
// packages/ai/src/hours.ts) is not ported; it is built on the platform's zone-safe helpers of
// `@erp/formula/dates` (`fromLocal`, `localParts`, `addDays`, `weekday`, `isTimeZone`). The
// weekday and interval types of the source's settings package are local here.
import {
  addDays as formulaAddDays,
  fromLocal,
  isTimeZone,
  localParts,
  weekday,
} from '@erp/formula/dates';

/**
 * Calendar arithmetic on local dates ("YYYY-MM-DD") and wall-clock times ("HH:MM") in a
 * business's time zone. Instants are built from the wall clock of each day (`zonedInstant`),
 * never by adding 24 hours, so a day that changes to or from daylight saving time keeps its
 * 9:00 AM. The clock is always an argument.
 */

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** One open interval of a day, "HH:MM" to "HH:MM" local time. */
export interface TimeInterval {
  readonly open: string;
  readonly close: string;
}
export type WeeklyHours = Readonly<Record<Weekday, readonly TimeInterval[]>>;

export interface LocalMoment {
  /** "YYYY-MM-DD" in the time zone. */
  readonly date: string;
  /** "HH:MM", 24-hour. */
  readonly time: string;
  readonly weekday: Weekday;
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function bad(what: string, value: string): Error {
  return new Error(`scheduling: invalid ${what} "${value}"`);
}

export function addDays(date: string, days: number): string {
  const out = formulaAddDays(date, days);
  if (typeof out !== 'string') throw bad('date', date);
  return out;
}

export function weekdayOf(date: string): Weekday {
  // `weekday` answers 1 for Monday to 7 for Sunday, the order of WEEKDAYS.
  const n = weekday(date);
  if (typeof n !== 'number') throw bad('date', date);
  return WEEKDAYS[n - 1] ?? 'monday';
}

export function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function timeOf(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${pad(hours)}:${pad(minutes % 60)}`;
}

/** The wall-clock date, time and weekday of an instant in a time zone. */
export function localMoment(instant: Date, timeZone: string): LocalMoment {
  const p = localParts(instant.toISOString(), timeZone);
  if ('error' in p) throw bad('time zone', timeZone);
  const date = `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
  return { date, time: `${pad(p.hour)}:${pad(p.minute)}`, weekday: weekdayOf(date) };
}

/**
 * The instant at which a time zone's wall clock shows the given date and time. A time in the
 * hour skipped when clocks spring forward reads as the time after the gap (02:30 becomes
 * 03:30); a time that occurs twice when clocks fall back is the earlier instant.
 */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const at = fromLocal(date, Number(time.slice(0, 2)), Number(time.slice(3, 5)), timeZone);
  if (typeof at !== 'string') throw bad('local time', `${date} ${time} ${timeZone}`);
  return new Date(at);
}

/**
 * The instant a wall-clock time happens on a local date, or null when that time does not
 * exist there (the hour skipped when clocks spring forward).
 */
export function wallClockInstant(date: string, time: string, timeZone: string): Date | null {
  const instant = zonedInstant(date, time, timeZone);
  const shown = localMoment(instant, timeZone);
  return shown.date === date && shown.time === time ? instant : null;
}

/** Midnight at the start of a local date, as an instant (the first minute that exists). */
export function startOfLocalDay(date: string, timeZone: string): Date {
  return zonedInstant(date, '00:00', timeZone);
}

/** True when the time zone name is one this runtime knows. */
export function isValidTimeZone(timeZone: string): boolean {
  return isTimeZone(timeZone);
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DAY_NAMES: Readonly<Record<Weekday, string>> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

/** "9:00 AM", "12:30 PM". */
export function clock(time: string): string {
  const hour = Number(time.slice(0, 2));
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}:${time.slice(3, 5)} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** "Tuesday, November 17". */
export function dayLabel(date: string): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? '';
  return `${DAY_NAMES[weekdayOf(date)]}, ${month} ${Number(date.slice(8, 10))}`;
}

/** The short name of a zone at an instant, for example "CST" or "PDT". */
export function zoneAbbreviation(instant: Date, timeZone: string): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    .formatToParts(instant)
    .find((item) => item.type === 'timeZoneName');
  return part?.value ?? timeZone;
}

/**
 * A meeting time as the customer reads it in English: "Tuesday, November 17 at 9:00 AM", or
 * with an arrival window "Tuesday, November 17, between 9:00 AM and 11:00 AM". Shown in the
 * customer's time zone; the zone is named when it differs from the business's.
 */
export function meetingLabel(input: {
  readonly start: Date;
  readonly arrivalWindowMinutes: number | null;
  readonly timeZone: string;
  readonly businessTimeZone: string;
}): string {
  const { start, timeZone } = input;
  const local = localMoment(start, timeZone);
  const named =
    timeZone !== input.businessTimeZone &&
    zoneAbbreviation(start, timeZone) !== zoneAbbreviation(start, input.businessTimeZone);
  const suffix = named ? ` ${zoneAbbreviation(start, timeZone)}` : '';
  if (input.arrivalWindowMinutes === null) {
    return `${dayLabel(local.date)} at ${clock(local.time)}${suffix}`;
  }
  const until = localMoment(
    new Date(start.getTime() + input.arrivalWindowMinutes * MINUTE_MS),
    timeZone,
  );
  return `${dayLabel(local.date)}, between ${clock(local.time)} and ${clock(until.time)}${suffix}`;
}
