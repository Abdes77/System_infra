// Dates (`YYYY-MM-DD`, a calendar day without zone) and date-times (an ISO instant in UTC) of
// docs/FORMULAS.md "Dates, date-times and durations", "Time zones" and "Date functions".
// Calendar arithmetic is whole-number arithmetic on the proleptic Gregorian calendar; local
// parts come from `Intl.DateTimeFormat` with an explicit `timeZone`, so the machine's zone never
// matters. Value errors are returned as `{ error }`, never thrown.
import type { Decimal } from '../types.ts';
import { decFromInt, floorDiv, floorMod, intOf, minInt, truncDiv, truncToInt } from './convert.ts';
import { add, isValueError, mul, neg, round, truncQuotient, type ValueError } from './decimal.ts';
import { type Duration, MS_PER_DAY } from './duration.ts';

export type Ymd = { y: number; m: number; d: number };
export type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};
export type DateDiffUnit = 'days' | 'months' | 'years';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function badDate(): ValueError {
  return { error: 'bad_date' };
}

export function isLeapYear(y: number): boolean {
  return floorMod(y, 4) === 0 && (floorMod(y, 100) !== 0 || floorMod(y, 400) === 0);
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function daysInMonth(y: number, m: number): number {
  return m === 2 && isLeapYear(y) ? 29 : (MONTH_DAYS[m - 1] ?? 0);
}

/** Days since 1970-01-01 of a proleptic Gregorian day (eras of 400 years, years from March). */
export function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = floorDiv(yy, 400);
  const yearOfEra = yy - era * 400;
  const monthFromMarch = m > 2 ? m - 3 : m + 9;
  const dayOfYear = floorDiv(153 * monthFromMarch + 2, 5) + d - 1;
  const dayOfEra = yearOfEra * 365 + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** The calendar day of a day number of `daysFromCivil`. */
export function civilFromDays(days: number): Ymd {
  const z = days + 719468;
  const era = floorDiv(z, 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = floorDiv(
    dayOfEra - floorDiv(dayOfEra, 1460) + floorDiv(dayOfEra, 36524) - floorDiv(dayOfEra, 146096),
    365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + floorDiv(yearOfEra, 4) - floorDiv(yearOfEra, 100));
  const monthFromMarch = floorDiv(5 * dayOfYear + 2, 153);
  const d = dayOfYear - floorDiv(153 * monthFromMarch + 2, 5) + 1;
  const m = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9;
  const y = yearOfEra + era * 400 + (m <= 2 ? 1 : 0);
  return { y, m, d };
}

const MIN_DAY = daysFromCivil(1, 1, 1);
const MAX_DAY = daysFromCivil(9999, 12, 31);
const MIN_MS = MIN_DAY * DAY_MS;
const MAX_MS = (MAX_DAY + 1) * DAY_MS - 1;

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function validYmd(y: number, m: number, d: number): boolean {
  return y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

function formatYmd({ y, m, d }: Ymd): string {
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

// ---- Dates ---------------------------------------------------------------------------------

const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The parts of a valid date `YYYY-MM-DD` from 0001-01-01 to 9999-12-31, else `undefined`. */
export function parseDate(s: string): Ymd | undefined {
  const r = DATE_TEXT.exec(s);
  if (!r) return undefined;
  const y = intOf(r[1] as string);
  const m = intOf(r[2] as string);
  const d = intOf(r[3] as string);
  return validYmd(y, m, d) ? { y, m, d } : undefined;
}

/** True for a valid date text. */
export function isDate(s: string): boolean {
  return parseDate(s) !== undefined;
}

/** `s` when it is a valid date (`DATE(text)`), else `bad_date` (`2026-02-30`). */
export function checkDate(s: string): string | ValueError {
  return isDate(s) ? s : badDate();
}

/** A date from whole numbers (`DATE(year, month, day)`); a day that does not exist is `bad_date`
 * (no rolling over). */
export function makeDate(y: number, m: number, d: number): string | ValueError {
  return validYmd(y, m, d) ? formatYmd({ y, m, d }) : badDate();
}

/** The day number of a date (days since 1970-01-01), or `undefined` for an invalid date. */
export function dateToDays(s: string): number | undefined {
  const p = parseDate(s);
  return p ? daysFromCivil(p.y, p.m, p.d) : undefined;
}

/** The date of a day number; outside year 1 to 9999 `bad_date`. */
export function daysToDate(days: number): string | ValueError {
  if (days < MIN_DAY || days > MAX_DAY) return badDate();
  return formatYmd(civilFromDays(days));
}

/** `n` whole days later (earlier when negative). */
export function addDays(date: string, n: number): string | ValueError {
  const days = dateToDays(date);
  return days === undefined ? badDate() : daysToDate(days + n);
}

/** Whole days from `a` to `b` (negative when `b` is before `a`). */
export function diffDays(a: string, b: string): number | ValueError {
  const da = dateToDays(a);
  const db = dateToDays(b);
  return da === undefined || db === undefined ? badDate() : db - da;
}

/** date `-` date: whole days of 86,400,000 ms. */
export function subDates(a: string, b: string): Duration | ValueError {
  const days = diffDays(b, a);
  return isValueError(days) ? days : { ms: mul(MS_PER_DAY, decFromInt(days)) };
}

/** date `+` duration (`sign` 1) or date `-` duration (`sign` -1): the duration's whole days,
 * the part of a day dropped toward zero (`+36h` is one day later, `-36h` one day earlier). */
export function addDurationToDate(date: string, d: Duration, sign: 1 | -1): string | ValueError {
  const days = truncToInt(truncQuotient(d.ms, MS_PER_DAY));
  if (days === undefined) return badDate();
  return addDays(date, sign * days);
}

/** 1 for Monday to 7 for Sunday (ISO). */
export function weekday(date: string): number | ValueError {
  const days = dateToDays(date);
  // 1970-01-01 was a Thursday.
  return days === undefined ? badDate() : floorMod(days + 3, 7) + 1;
}

/** `n` months later; the day is clamped to the month's end (`2026-01-31` plus 1 is
 * `2026-02-28`); outside year 1 to 9999 `bad_date`. */
export function addMonths(date: string, n: number): string | ValueError {
  const p = parseDate(date);
  if (!p) return badDate();
  const total = p.y * 12 + (p.m - 1) + n;
  const y = floorDiv(total, 12);
  const m = floorMod(total, 12) + 1;
  if (y < 1 || y > 9999) return badDate();
  const last = daysInMonth(y, m);
  return formatYmd({ y, m, d: minInt(p.d, last) });
}

/** The first day of the month of a date. */
export function startOfMonth(date: string): string | ValueError {
  const p = parseDate(date);
  return p ? formatYmd({ y: p.y, m: p.m, d: 1 }) : badDate();
}

/** The last day of the month of a date. */
export function endOfMonth(date: string): string | ValueError {
  const p = parseDate(date);
  return p ? formatYmd({ y: p.y, m: p.m, d: daysInMonth(p.y, p.m) }) : badDate();
}

// ---- Date-times ----------------------------------------------------------------------------

const DATE_TIME_TEXT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:(Z)|([+-])(\d{2}):(\d{2}))$/;

function utcMs(y: number, m: number, d: number, h: number, mi: number, s: number, ms: number) {
  return daysFromCivil(y, m, d) * DAY_MS + h * HOUR_MS + mi * MINUTE_MS + s * 1000 + ms;
}

/** Milliseconds since 1970 of a date-time text `YYYY-MM-DDTHH:mm[:ss[.s{1,3}]]` followed by `Z`
 * or `±hh:mm` (records.md 2.2), or `undefined` when it is no real day and time. */
export function dateTimeToMs(s: string): number | undefined {
  const r = DATE_TIME_TEXT.exec(s);
  if (!r) return undefined;
  const [y, mo, d, h, mi] = [r[1], r[2], r[3], r[4], r[5]].map((x) => intOf(x as string)) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const sec = r[6] === undefined ? 0 : intOf(r[6]);
  const ms = r[7] === undefined ? 0 : intOf(r[7].padEnd(3, '0'));
  if (!validYmd(y, mo, d) || h > 23 || mi > 59 || sec > 59) return undefined;
  let offset = 0;
  if (r[8] !== 'Z') {
    const oh = intOf(r[10] as string);
    const om = intOf(r[11] as string);
    if (oh > 23 || om > 59) return undefined;
    offset = (r[9] === '-' ? -1 : 1) * (oh * HOUR_MS + om * MINUTE_MS);
  }
  return utcMs(y, mo, d, h, mi, sec, ms) - offset;
}

/** The ISO text in UTC (`2026-03-15T09:00:00.000Z`) of an instant; outside
 * 0001-01-01T00:00:00.000Z to 9999-12-31T23:59:59.999Z `bad_date`. */
export function msToDateTime(ms: number): string | ValueError {
  if (ms < MIN_MS || ms > MAX_MS) return badDate();
  const days = floorDiv(ms, DAY_MS);
  const rest = ms - days * DAY_MS;
  const h = floorDiv(rest, HOUR_MS);
  const mi = floorDiv(rest - h * HOUR_MS, MINUTE_MS);
  const sec = floorDiv(rest - h * HOUR_MS - mi * MINUTE_MS, 1000);
  const milli = rest - h * HOUR_MS - mi * MINUTE_MS - sec * 1000;
  return `${formatYmd(civilFromDays(days))}T${pad(h, 2)}:${pad(mi, 2)}:${pad(sec, 2)}.${pad(milli, 3)}Z`;
}

/** `DATETIME(text)`: the instant a text writes, in the stored form; else `bad_date`. */
export function parseDateTimeText(s: string): string | ValueError {
  const ms = dateTimeToMs(s);
  return ms === undefined ? badDate() : msToDateTime(ms);
}

/** True for a valid date-time text. */
export function isDateTime(s: string): boolean {
  const ms = dateTimeToMs(s);
  return ms !== undefined && ms >= MIN_MS && ms <= MAX_MS;
}

/** date-time `-` date-time: exact. */
export function subDateTimes(a: string, b: string): Duration | ValueError {
  const ma = dateTimeToMs(a);
  const mb = dateTimeToMs(b);
  if (ma === undefined || mb === undefined) return badDate();
  return { ms: decFromInt(ma - mb) };
}

/** date-time `+` duration (`sign` 1) or `-` duration (`sign` -1): exact in whole milliseconds.
 * The stored form holds no fraction of a millisecond, so the duration is first rounded to whole
 * milliseconds half away from zero, as its text form is (`- 1.5 ms` moves 2 ms back). */
export function addDurationToDateTime(dt: string, d: Duration, sign: 1 | -1): string | ValueError {
  const ms = dateTimeToMs(dt);
  if (ms === undefined) return badDate();
  const whole = round(d.ms, 0, 'half');
  const total = truncToInt(add(decFromInt(ms), sign === 1 ? whole : neg(whole)));
  return total === undefined ? badDate() : msToDateTime(total);
}

// ---- Time zones ----------------------------------------------------------------------------

const formatters = new Map<string, Intl.DateTimeFormat>();
/** Zone texts come from formulas, so what is remembered is bounded: past this many offsets
 * (`+05:30`) a further one is still answered, only not remembered. None is ever thrown out: each
 * formatter holds tens of kilobytes outside the heap, which are freed late. */
const OFFSETS_MAX = 200;
let offsets = 0;
/** Texts `Intl` refused lately, so that a formula over many records asks once. */
const refused = new Set<string>();
const REFUSED_MAX = 1000;

/** No zone name is longer, or has other characters; an offset may have the minus sign U+2212. */
const ZONE_NAME = /^[\w+\-\u2212/:]{1,64}$/;

/** The formatter of a zone, or `undefined` for a zone `Intl` does not know. */
function formatter(zone: string): Intl.DateTimeFormat | undefined {
  // `Intl` takes any mix of capitals: one zone is one entry, so the names there are (some 600) are
  // all that can ever be remembered.
  if (!ZONE_NAME.test(zone)) return undefined;
  const key = zone.toLowerCase();
  const known = formatters.get(key);
  if (known !== undefined) return known;
  if (refused.has(key)) return undefined;
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch {
    if (refused.size >= REFUSED_MAX) refused.clear();
    refused.add(key);
    return undefined;
  }
  if (/^[+\-\u2212]/.test(key)) {
    if (offsets >= OFFSETS_MAX) return f;
    offsets += 1;
  }
  formatters.set(key, f);
  return f;
}

/** True for a zone `Intl.DateTimeFormat` knows (`Europe/Paris`, `UTC`). */
export function isTimeZone(zone: string): boolean {
  return formatter(zone) !== undefined;
}

/** Local parts of an instant in a known zone. */
function partsAt(ms: number, f: Intl.DateTimeFormat): LocalParts {
  const out: Record<string, number> = {};
  let bc = false;
  for (const p of f.formatToParts(new Date(ms))) {
    if (p.type === 'era') bc = p.value === 'BC';
    else if (p.type !== 'literal') out[p.type] = intOf(p.value);
  }
  const year = out.year ?? 0;
  const hour = out.hour ?? 0;
  return {
    year: bc ? 1 - year : year,
    month: out.month ?? 0,
    day: out.day ?? 0,
    hour: hour === 24 ? 0 : hour,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
    millisecond: ms - floorDiv(ms, 1000) * 1000,
  };
}

/** The zone's offset from UTC at an instant, in milliseconds (local time minus UTC). */
function offsetAt(ms: number, f: Intl.DateTimeFormat): number {
  const p = partsAt(ms, f);
  const local = utcMs(p.year, p.month, p.day, p.hour, p.minute, p.second, 0);
  return local - floorDiv(ms, 1000) * 1000;
}

/** The local parts of a date-time in a zone; an unknown zone or an invalid date-time is
 * `bad_date`. */
export function localParts(dt: string, zone: string): LocalParts | ValueError {
  const f = formatter(zone);
  const ms = dateTimeToMs(dt);
  if (!f || ms === undefined) return badDate();
  return partsAt(ms, f);
}

/** The local date of a date-time in a zone (`DATE(date_time, zone)`); a local date outside
 * year 1 to 9999 is `bad_date`. */
export function localDate(dt: string, zone: string): string | ValueError {
  const p = localParts(dt, zone);
  if (isValueError(p)) return p;
  return makeDate(p.year, p.month, p.day);
}

/** The instant of a local date and time in a zone (`DATETIME(date, hour, minute, zone)`): hour 0
 * to 23, minute 0 to 59 (else `bad_date`). A local time in a spring-forward gap is read with the
 * offset before the change (02:30 becomes 03:30); a local time that occurs twice is the earlier
 * instant. */
export function fromLocal(
  date: string,
  hour: number,
  minute: number,
  zone: string,
  second = 0,
  millisecond = 0,
): string | ValueError {
  const f = formatter(zone);
  const p = parseDate(date);
  if (!f || !p) return badDate();
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return badDate();
  if (second < 0 || second > 59 || millisecond < 0 || millisecond > 999) return badDate();
  const local = utcMs(p.y, p.m, p.d, hour, minute, second, millisecond);
  const before = offsetAt(local - DAY_MS, f);
  const after = offsetAt(local + DAY_MS, f);
  let best: number | undefined;
  for (const offset of [before, after]) {
    const candidate = local - offset;
    if (offsetAt(candidate, f) === offset && (best === undefined || candidate < best)) {
      best = candidate;
    }
  }
  return msToDateTime(best ?? local - before);
}

/** `n` months later for a date-time: its local date moves in the zone (end of month clamps) and
 * keeps its local time. */
export function addMonthsDateTime(dt: string, n: number, zone: string): string | ValueError {
  const p = localParts(dt, zone);
  if (isValueError(p)) return p;
  const date = makeDate(p.year, p.month, p.day);
  if (isValueError(date)) return date;
  const moved = addMonths(date, n);
  if (isValueError(moved)) return moved;
  return fromLocal(moved, p.hour, p.minute, zone, p.second, p.millisecond);
}

// ---- DATEDIFF ------------------------------------------------------------------------------

/**
 * Whole `unit`s from `a` to `b` (negative when `b` is before `a`), toward zero. Both dates or
 * both date-times (else `bad_date`); unit `days`, `months` or `years` (else `bad_date`). Days of
 * date-times are whole 24-hour periods; months are the largest whole `m` with `ADDMONTHS(a, m)`
 * not past `b` (date-times move in `zone`); years are months divided by 12 toward zero.
 */
export function dateDiff(a: string, b: string, unit: string, zone: string): Decimal | ValueError {
  if (unit !== 'days' && unit !== 'months' && unit !== 'years') return badDate();
  const dates = isDate(a) && isDate(b);
  if (!dates && !(isDateTime(a) && isDateTime(b))) return badDate();
  if (unit === 'days') {
    if (dates) {
      const days = diffDays(a, b);
      return isValueError(days) ? days : decFromInt(days);
    }
    const span = (dateTimeToMs(b) as number) - (dateTimeToMs(a) as number);
    return decFromInt(truncDiv(span, DAY_MS));
  }
  const months = dates ? monthsBetween(a, b, keyOfDate) : monthsBetweenDateTimes(a, b, zone);
  if (isValueError(months)) return months;
  return decFromInt(unit === 'years' ? truncDiv(months, 12) : months);
}

function keyOfDate(date: string, n: number): number | undefined {
  const moved = addMonths(date, n);
  return isValueError(moved) ? undefined : dateToDays(moved);
}

function monthsBetweenDateTimes(a: string, b: string, zone: string): number | ValueError {
  if (!isTimeZone(zone)) return badDate();
  return monthsBetween(a, b, (dt, n) => {
    const moved = n === 0 ? dt : addMonthsDateTime(dt, n, zone);
    return isValueError(moved) ? undefined : dateTimeToMs(moved);
  });
}

/** The months rule of `DATEDIFF` over a key (a day number or milliseconds) of `a` moved by `n`
 * months; a move outside year 1 to 9999 counts as past `b`. */
function monthsBetween(
  a: string,
  b: string,
  key: (v: string, n: number) => number | undefined,
): number | ValueError {
  const start = key(a, 0);
  const target = key(b, 0);
  if (start === undefined || target === undefined) return badDate();
  const sign = target >= start ? 1 : -1;
  const within = (k: number): boolean => {
    const v = key(a, sign * k);
    return v !== undefined && (sign === 1 ? v <= target : v >= target);
  };
  const ya = intOf(a.slice(0, 4));
  const ma = intOf(a.slice(5, 7));
  const yb = intOf(b.slice(0, 4));
  const mb = intOf(b.slice(5, 7));
  let k = sign * ((yb - ya) * 12 + (mb - ma));
  if (k < 0) k = 0;
  while (k > 0 && !within(k)) k--;
  while (within(k + 1)) k++;
  return sign * k;
}
