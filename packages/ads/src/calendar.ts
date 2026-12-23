// Local days, weeks and months (Q41.109; internal). A day is a `YYYY-MM-DD` text of the years 0001 to
// 9999 and inside a number of days since 1970, so nothing adds up hours: the length of a local day only
// follows from where it and the next one start. Every wrong input throws a `RangeError`.
//
// The first instant of a day is adapted from `startOfDay` of `packages/print/src/report/range.ts` (own
// code). It is kept in memory per zone, and the number of a day per text and its text per number; that changes
// the speed, never a result.
import { isTimeZone } from '@erp/money';

const DAY_MS = 86_400_000;
const SECOND_MS = 1000;
/** No zone was ever further from UTC (the widest are -15:56:08 and +15:13:42, before 1900). */
const MAX_OFFSET_MS = 16 * 3_600_000;

const MAX_ZONES = 64;
const MAX_DAYS = 1000;

// ---------- days ----------

const DAY_FORM = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_FORM = /^(\d{4})-(\d{2})$/;
/** Days of a year before its month 1 to 12, leap day not counted. */
const BEFORE_MONTH = [0, 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** Days from 0001-01-01 to 1970-01-01. */
const DAYS_TO_1970 = 719_162;
const FIRST_DAY = -DAYS_TO_1970;
const LAST_DAY = 2_932_896; // 9999-12-31

function lengthOfMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

const MAX_TEXTS = 4000;
/** The days read so far; an account names the same few of them thousands of times. */
const numbers = new Map<string, number>();

/** Days since 1970 of a day text; null for a text that is no day. */
export function numberOf(day: string): number | null {
  const known = numbers.get(day);
  if (known !== undefined) return known;
  const n = readDay(day);
  if (n === null) return null;
  if (numbers.size >= MAX_TEXTS) numbers.clear();
  numbers.set(day, n);
  return n;
}

function readDay(day: string): number | null {
  const match = typeof day === 'string' ? DAY_FORM.exec(day) : null;
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || date < 1 || date > lengthOfMonth(year, month)) {
    return null;
  }
  const before = year - 1;
  const leapDays = Math.floor(before / 4) - Math.floor(before / 100) + Math.floor(before / 400);
  const leapDay = month > 2 && lengthOfMonth(year, 2) === 29 ? 1 : 0;
  const ofYear = (BEFORE_MONTH[month] as number) + leapDay + date - 1;
  return before * 365 + leapDays + ofYear - DAYS_TO_1970;
}

function parse(day: string): number {
  const n = numberOf(day);
  if (n === null) throw new RangeError(`not a day: ${String(day)}`);
  return n;
}

/** The texts written so far, the other way round. */
const texts = new Map<number, string>();

function textOf(n: number): string {
  const known = texts.get(n);
  if (known !== undefined) return known;
  const text = writeDay(n);
  if (texts.size >= MAX_TEXTS) texts.clear();
  texts.set(n, text);
  return text;
}

function writeDay(n: number): string {
  if (!Number.isInteger(n) || n < FIRST_DAY || n > LAST_DAY) {
    throw new RangeError('not a day of the years 0001 to 9999');
  }
  const at = new Date(n * DAY_MS);
  const year = String(at.getUTCFullYear()).padStart(4, '0');
  const month = at.getUTCMonth() + 1;
  const date = at.getUTCDate();
  return `${year}-${month < 10 ? '0' : ''}${month}-${date < 10 ? '0' : ''}${date}`;
}

/** True for a `YYYY-MM-DD` text of a day that exists. */
export function isDay(text: string): boolean {
  return numberOf(text) !== null;
}

export function addDays(day: string, n: number): string {
  return textOf(parse(day) + n);
}

/** Days from `from` to `to`: 0 for the same day, negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return parse(to) - parse(from);
}

/** The month (`YYYY-MM`) of a day. */
export function monthOf(day: string): string {
  parse(day);
  return day.slice(0, 7);
}

function parseMonth(month: string): { year: number; month: number } {
  const match = typeof month === 'string' ? MONTH_FORM.exec(month) : null;
  const parts = { year: Number(match?.[1]), month: Number(match?.[2]) };
  if (match === null || parts.year < 1 || parts.month < 1 || parts.month > 12) {
    throw new RangeError(`not a month: ${String(month)}`);
  }
  return parts;
}

/** The first day of a month (`YYYY-MM`). */
export function firstDay(month: string): string {
  parseMonth(month);
  return `${month}-01`;
}

export function daysInMonth(month: string): number {
  const parts = parseMonth(month);
  return lengthOfMonth(parts.year, parts.month);
}

/** The first day of the week of `day`; weeks start on Sunday (0) or Monday (1). */
export function weekStart(day: string, startsOn: 0 | 1): string {
  if (startsOn !== 0 && startsOn !== 1) {
    throw new RangeError(`a week starts on 0 or 1: ${String(startsOn)}`);
  }
  const n = parse(day);
  // 0001-01-01 was a Monday
  const weekday = (n - FIRST_DAY + 1) % 7;
  return textOf(n - ((weekday - startsOn + 7) % 7));
}

// ---------- time zones ----------

interface DayStart {
  /** The first instant whose local day is this day or a later one. */
  start: number;
  /**
   * From here on no local day is earlier than this one. Later than `start` only where the clock was
   * put back over midnight after midnight (St. John's until 2011: from 00:01 to 23:01).
   */
  settled: number;
}

interface Zone {
  format: Intl.DateTimeFormat;
  days: Map<number, DayStart>;
}

const zones = new Map<string, Zone>();

/** Makes room for one more; the entry that was put in first goes. */
function makeRoom<K>(kept: Map<K, unknown>, most: number): void {
  if (kept.size < most) return;
  for (const oldest of kept.keys()) {
    kept.delete(oldest);
    return;
  }
}

function zoneOf(name: string): Zone {
  const known = zones.get(name);
  if (known !== undefined) return known;
  if (!isTimeZone(name)) throw new RangeError(`not a time zone: ${String(name)}`);
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: name,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const zone = { format, days: new Map<number, DayStart>() };
  makeRoom(zones, MAX_ZONES);
  zones.set(name, zone);
  return zone;
}

/** What the zone's clock is ahead of UTC at an instant, in ms (whole seconds). */
function offsetAt(instantMs: number, zone: Zone): number {
  const second = Math.floor(instantMs / SECOND_MS) * SECOND_MS;
  const parts: Record<string, string> = {};
  for (const part of zone.format.formatToParts(new Date(second))) parts[part.type] = part.value;
  const year = parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year);
  const wall = new Date(0);
  wall.setUTCFullYear(year, Number(parts.month) - 1, Number(parts.day));
  wall.setUTCHours(Number(parts.hour), Number(parts.minute), Number(parts.second));
  return wall.getTime() - second;
}

/**
 * Where a day starts. Whatever its offset, a zone reaches the day within 16 hours of the day's midnight
 * in UTC, and in those 32 hours its offset changes at most once (the two closest changes of any zone
 * are 95 hours apart), so the offsets at both ends tell whether it does.
 */
function findStart(day: number, zone: Zone): DayStart {
  const midnight = day * DAY_MS;
  const from = midnight - MAX_OFFSET_MS;
  const to = midnight + MAX_OFFSET_MS;
  const before = offsetAt(from, zone);
  const after = offsetAt(to, zone);
  if (before === after) return { start: midnight - before, settled: midnight - before };
  // the first second with the new offset
  let old = from;
  let change = to;
  while (change - old > SECOND_MS) {
    const middle = old + Math.floor((change - old) / (2 * SECOND_MS)) * SECOND_MS;
    if (offsetAt(middle, zone) === before) old = middle;
    else change = middle;
  }
  // midnight on the new clock; where the clock skipped it, the day starts at the change
  const later = Math.max(change, midnight - after);
  // midnight on the old clock counts when the old clock still ran then
  const earlier = midnight - before;
  if (earlier >= change) return { start: later, settled: later };
  return { start: earlier, settled: midnight - after > change ? later : earlier };
}

function startOf(day: number, zone: Zone): DayStart {
  const known = zone.days.get(day);
  if (known !== undefined) return known;
  const found = findStart(day, zone);
  makeRoom(zone.days, MAX_DAYS);
  zone.days.set(day, found);
  return found;
}

/**
 * The first instant (epoch ms) whose local day is `day` or a later one: the later of the two where the
 * zone skipped midnight or the whole day, the first of the two where midnight came twice.
 */
export function dayStart(day: string, zone: string): number {
  return startOf(parse(day), zoneOf(zone)).start;
}

/** The local day of an instant (epoch ms) in a zone. */
export function localDayAt(instantMs: number, zone: string): string {
  if (!Number.isFinite(instantMs)) throw new RangeError('not an instant');
  const at = zoneOf(zone);
  // the local day is the day in UTC, the one before or the one after
  let day = Math.floor(instantMs / DAY_MS) + 1;
  let found = startOf(day, at);
  while (found.start > instantMs) {
    day -= 1;
    found = startOf(day, at);
  }
  if (instantMs >= found.settled) return textOf(day);
  return textOf(Math.floor((instantMs + offsetAt(instantMs, at)) / DAY_MS));
}
