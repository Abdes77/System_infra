// Dates, date-times and zones (docs/FORMULAS.md "Dates, date-times and durations", "Time
// zones", "Date functions") with fixed zones: Europe/Paris across both 2026 clock changes,
// America/New_York, Asia/Tokyo and UTC. Runs in the browser project (happy-dom).
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addDurationToDate,
  addDurationToDateTime,
  addMonths,
  addMonthsDateTime,
  checkDate,
  civilFromDays,
  dateDiff,
  dateToDays,
  daysFromCivil,
  diffDays,
  endOfMonth,
  fromLocal,
  isTimeZone,
  localDate,
  localParts,
  makeDate,
  msToDateTime,
  parseDateTimeText,
  startOfMonth,
  subDates,
  subDateTimes,
  weekday,
} from '../src/values/dates.ts';
import { dec, isValueError, plain, type ValueError } from '../src/values/decimal.ts';

const BAD = { error: 'bad_date' };
const PARIS = 'Europe/Paris';
const NY = 'America/New_York';
const TOKYO = 'Asia/Tokyo';

function ok<T>(v: T | ValueError): T {
  if (isValueError(v)) throw new Error(`unexpected ${v.error}`);
  return v;
}

/** The local `YYYY-MM-DD HH:mm` of a date-time in a zone. */
function local(dt: string, zone: string): string {
  const p = ok(localParts(dt, zone));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${two(p.month)}-${two(p.day)} ${two(p.hour)}:${two(p.minute)}`;
}

const diff = (a: string, b: string, unit: string, zone = PARIS) => {
  const r = dateDiff(a, b, unit, zone);
  return isValueError(r) ? r : plain(r);
};

describe('dates', () => {
  it('validates YYYY-MM-DD days from 0001-01-01 to 9999-12-31', () => {
    expect(checkDate('2026-02-30')).toEqual(BAD);
    expect(checkDate('2025-02-29')).toEqual(BAD);
    expect(checkDate('2026-13-01')).toEqual(BAD);
    expect(checkDate('0000-12-31')).toEqual(BAD);
    expect(checkDate('2026-3-1')).toEqual(BAD);
    expect(checkDate('2026-03-15T00:00')).toEqual(BAD);
    expect(checkDate('2024-02-29')).toBe('2024-02-29');
    expect(checkDate('0001-01-01')).toBe('0001-01-01');
    expect(checkDate('9999-12-31')).toBe('9999-12-31');
    expect(makeDate(2026, 2, 30)).toEqual(BAD);
    expect(makeDate(2026, 3, 1)).toBe('2026-03-01');
    expect(makeDate(10000, 1, 1)).toEqual(BAD);
  });

  it('counts days on the proleptic Gregorian calendar', () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(dateToDays('2000-03-01')).toBe(11017);
    for (const day of [-719162, -1, 0, 59, 11016, 20527, 2932896]) {
      const { y, m, d } = civilFromDays(day);
      expect(daysFromCivil(y, m, d)).toBe(day);
    }
    expect(diffDays('2026-03-31', '2026-04-15')).toBe(15);
    expect(diffDays('2028-02-28', '2028-03-01')).toBe(2);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('9999-12-31', 1)).toEqual(BAD);
    expect(addDays('0001-01-01', -1)).toEqual(BAD);
  });

  it('subtracts dates to whole days and moves dates by whole days of a duration', () => {
    expect(plain(ok(subDates('2026-04-15', '2026-03-31')).ms)).toBe('1296000000');
    const h36 = { ms: dec('129600000') };
    expect(addDurationToDate('2026-03-15', h36, 1)).toBe('2026-03-16');
    expect(addDurationToDate('2026-03-15', h36, -1)).toBe('2026-03-14');
    expect(addDurationToDate('2026-03-15', { ms: dec('-129600000') }, 1)).toBe('2026-03-14');
    expect(addDurationToDate('2026-03-15', { ms: dec('86399999.999') }, 1)).toBe('2026-03-15');
    expect(addDurationToDate('9999-12-31', { ms: dec('86400000') }, 1)).toEqual(BAD);
  });

  it('gives the ISO weekday, 1 for Monday to 7 for Sunday', () => {
    expect(weekday('2026-03-31')).toBe(2);
    expect(weekday('2026-03-15')).toBe(7);
    expect(weekday('2026-03-16')).toBe(1);
    expect(weekday('1970-01-01')).toBe(4);
    expect(weekday('0001-01-01')).toBe(1);
  });

  it('adds months with the day clamped to the end of the month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-01-31', 3)).toBe('2026-04-30');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-03-31', 12)).toBe('2027-03-31');
    expect(addMonths('2026-01-15', -13)).toBe('2024-12-15');
    expect(addMonths('9999-12-01', 1)).toEqual(BAD);
    expect(addMonths('0001-01-31', -1)).toEqual(BAD);
  });

  it('gives the start and end of a month', () => {
    expect(startOfMonth('2026-03-15')).toBe('2026-03-01');
    expect(endOfMonth('2026-02-15')).toBe('2026-02-28');
    expect(endOfMonth('2024-02-01')).toBe('2024-02-29');
    expect(endOfMonth('2026-12-31')).toBe('2026-12-31');
  });
});

describe('date-times', () => {
  it('reads date-time text with Z or an offset into the stored UTC form', () => {
    expect(parseDateTimeText('2026-03-15T10:30Z')).toBe('2026-03-15T10:30:00.000Z');
    expect(parseDateTimeText('2026-03-15T10:30:15.500+01:00')).toBe('2026-03-15T09:30:15.500Z');
    expect(parseDateTimeText('2026-03-15T10:30:15.5-04:30')).toBe('2026-03-15T15:00:15.500Z');
    expect(parseDateTimeText('2026-03-15T10:30')).toEqual(BAD);
    expect(parseDateTimeText('2026-03-15 10:30Z')).toEqual(BAD);
    expect(parseDateTimeText('2026-02-30T10:30Z')).toEqual(BAD);
    expect(parseDateTimeText('2026-03-15T24:00Z')).toEqual(BAD);
    expect(parseDateTimeText('0001-01-01T00:30+01:00')).toEqual(BAD);
    expect(parseDateTimeText('9999-12-31T23:59:59.999Z')).toBe('9999-12-31T23:59:59.999Z');
  });

  it('subtracts date-times exactly and adds durations exactly', () => {
    const d = subDateTimes('2026-03-15T12:00:00.000Z', '2026-03-14T00:00:00.000Z');
    expect(plain(ok(d).ms)).toBe('129600000');
    expect(addDurationToDateTime('2026-03-14T00:00:00.000Z', { ms: dec('129600000') }, 1)).toBe(
      '2026-03-15T12:00:00.000Z',
    );
    expect(addDurationToDateTime('2026-03-14T00:00:00.000Z', { ms: dec('1.5') }, -1)).toBe(
      '2026-03-13T23:59:59.998Z',
    );
    expect(addDurationToDateTime('9999-12-31T23:59:59.999Z', { ms: dec('1') }, 1)).toEqual(BAD);
    expect(msToDateTime(-62135596800000)).toBe('0001-01-01T00:00:00.000Z');
    expect(msToDateTime(-62135596800001)).toEqual(BAD);
  });

  it('knows zones through Intl and refuses unknown ones', () => {
    for (const z of [PARIS, NY, TOKYO, 'UTC']) expect(isTimeZone(z)).toBe(true);
    expect(isTimeZone('Nowhere/Zone')).toBe(false);
    expect(localDate('2026-03-15T10:30:00.000Z', 'Nowhere/Zone')).toEqual(BAD);
    expect(fromLocal('2026-03-15', 9, 0, 'Nowhere/Zone')).toEqual(BAD);
  });
});

describe('local parts in fixed zones', () => {
  it('Europe/Paris across the spring change of 29 March 2026', () => {
    expect(localDate('2026-03-28T23:30:00.000Z', PARIS)).toBe('2026-03-29');
    expect(local('2026-03-29T00:59:00.000Z', PARIS)).toBe('2026-03-29 01:59');
    expect(local('2026-03-29T01:00:00.000Z', PARIS)).toBe('2026-03-29 03:00');
    expect(local('2026-03-29T22:30:00.000Z', PARIS)).toBe('2026-03-30 00:30');
    // The gap: 02:30 does not exist and is read with the offset before the change (03:30).
    expect(fromLocal('2026-03-29', 2, 30, PARIS)).toBe('2026-03-29T01:30:00.000Z');
    expect(fromLocal('2026-03-29', 3, 30, PARIS)).toBe('2026-03-29T01:30:00.000Z');
    expect(fromLocal('2026-03-29', 1, 30, PARIS)).toBe('2026-03-29T00:30:00.000Z');
    expect(fromLocal('2026-03-31', 9, 30, PARIS)).toBe('2026-03-31T07:30:00.000Z');
  });

  it('Europe/Paris across the autumn change of 25 October 2026', () => {
    expect(localDate('2026-10-24T22:30:00.000Z', PARIS)).toBe('2026-10-25');
    expect(local('2026-10-25T00:30:00.000Z', PARIS)).toBe('2026-10-25 02:30');
    expect(local('2026-10-25T01:30:00.000Z', PARIS)).toBe('2026-10-25 02:30');
    expect(localDate('2026-10-25T23:30:00.000Z', PARIS)).toBe('2026-10-26');
    // 02:30 happens twice: the earlier instant.
    expect(fromLocal('2026-10-25', 2, 30, PARIS)).toBe('2026-10-25T00:30:00.000Z');
    expect(fromLocal('2026-10-25', 3, 0, PARIS)).toBe('2026-10-25T02:00:00.000Z');
  });

  it('America/New_York, Asia/Tokyo and UTC', () => {
    expect(localDate('2026-03-15T03:00:00.000Z', NY)).toBe('2026-03-14');
    expect(localDate('2026-01-15T04:59:59.999Z', NY)).toBe('2026-01-14');
    expect(fromLocal('2026-03-08', 2, 30, NY)).toBe('2026-03-08T07:30:00.000Z');
    expect(fromLocal('2026-11-01', 1, 30, NY)).toBe('2026-11-01T05:30:00.000Z');
    expect(localDate('2026-03-15T15:00:00.000Z', TOKYO)).toBe('2026-03-16');
    expect(local('2026-03-15T15:00:00.000Z', TOKYO)).toBe('2026-03-16 00:00');
    expect(fromLocal('2026-03-16', 0, 0, TOKYO)).toBe('2026-03-15T15:00:00.000Z');
    expect(localDate('2026-03-14T23:30:00.000Z', 'UTC')).toBe('2026-03-14');
    expect(weekday(ok(localDate('2026-03-14T23:30:00.000Z', 'UTC')))).toBe(6);
    expect(fromLocal('2026-03-31', 9, 30, 'UTC')).toBe('2026-03-31T09:30:00.000Z');
    expect(fromLocal('2026-03-31', 24, 0, 'UTC')).toEqual(BAD);
    expect(localDate('0001-01-01T00:00:00.000Z', NY)).toEqual(BAD);
  });

  it('moves a date-time by months in its local time', () => {
    expect(addMonthsDateTime('2026-03-15T09:00:00.000Z', 1, PARIS)).toBe(
      '2026-04-15T08:00:00.000Z',
    );
    expect(addMonthsDateTime('2026-01-31T12:00:00.000Z', 1, NY)).toBe('2026-02-28T12:00:00.000Z');
    expect(addMonthsDateTime('2026-03-15T09:00:00.000Z', 1, 'Nowhere/Zone')).toEqual(BAD);
  });
});

describe('DATEDIFF units', () => {
  it('days between dates and whole 24-hour periods between date-times', () => {
    expect(diff('2026-03-31', '2026-04-15', 'days')).toBe('15');
    expect(diff('2026-04-15', '2026-03-31', 'days')).toBe('-15');
    expect(diff('2026-03-14T00:00:00.000Z', '2026-03-15T12:00:00.000Z', 'days')).toBe('1');
    expect(diff('2026-03-15T12:00:00.000Z', '2026-03-14T00:00:00.000Z', 'days')).toBe('-1');
  });

  it('months as the largest whole m with ADDMONTHS(a, m) not past b, toward zero', () => {
    expect(diff('2026-01-31', '2026-02-28', 'months')).toBe('1');
    expect(diff('2026-01-31', '2026-02-27', 'months')).toBe('0');
    expect(diff('2026-03-15', '2026-01-15', 'months')).toBe('-2');
    expect(diff('2026-03-15', '2026-01-16', 'months')).toBe('-1');
    expect(diff('2026-01-15', '2027-03-14', 'months')).toBe('13');
    expect(diff('2026-03-15T09:00:00.000Z', '2026-04-15T08:00:00.000Z', 'months')).toBe('1');
    expect(diff('2026-03-15T09:00:00.000Z', '2026-04-15T07:59:59.999Z', 'months')).toBe('0');
  });

  it('years as months divided by 12 toward zero', () => {
    expect(diff('2024-02-29', '2025-02-28', 'years')).toBe('1');
    expect(diff('2024-03-01', '2025-02-28', 'years')).toBe('0');
    expect(diff('2026-03-15', '2023-03-16', 'years')).toBe('-2');
  });

  it('is bad_date for another unit or mixed kinds', () => {
    expect(diff('2026-03-31', '2026-04-15', 'weeks')).toEqual(BAD);
    expect(diff('2026-03-31', '2026-04-15T00:00:00.000Z', 'days')).toEqual(BAD);
    expect(diff('2026-03-15T09:00:00.000Z', '2026-04-15T08:00:00.000Z', 'months', 'X/Y')).toEqual(
      BAD,
    );
  });
});
