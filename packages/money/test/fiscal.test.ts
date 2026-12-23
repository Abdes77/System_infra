import { describe, expect, it } from 'vitest';
import { fiscalYearOf, fiscalYearsBetween, isTimeZone, localDay } from '../src/fiscal.ts';

const LAST_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number): string => String(n).padStart(2, '0');

describe('fiscalYearOf', () => {
  for (let s = 1; s <= 12; s += 1) {
    const endMonth = s === 1 ? 12 : s - 1;
    const endYear = s === 1 ? 2026 : 2027;
    const endDay = LAST_DAYS[endMonth - 1] as number;
    const start = `2026-${pad(s)}-01`;
    const end = `${endYear}-${pad(endMonth)}-${endDay}`;
    const expected = { label: endYear, start, end };
    it(`start month ${s}: first day`, () => {
      expect(fiscalYearOf(s, start)).toEqual(expected);
    });
    it(`start month ${s}: last day`, () => {
      expect(fiscalYearOf(s, end)).toEqual(expected);
    });
    it(`start month ${s}: day before the first day is the year before`, () => {
      const before = fiscalYearOf(s, start === '2026-01-01' ? '2025-12-31' : prevDay(start));
      expect(before.label).toBe(endYear - 1);
      expect(before.end).not.toBe(end);
    });
    it(`start month ${s}: day after the last day is the next year`, () => {
      const after = fiscalYearOf(s, nextDay(end));
      expect(after.label).toBe(endYear + 1);
      expect(after.start).toBe(nextDay(end));
    });
  }

  it('start month 7, 2026-08-10 (the design example)', () => {
    expect(fiscalYearOf(7, '2026-08-10')).toEqual({
      label: 2027,
      start: '2026-07-01',
      end: '2027-06-30',
    });
  });
  it('start month 1, 2026-08-10', () => {
    expect(fiscalYearOf(1, '2026-08-10')).toEqual({
      label: 2026,
      start: '2026-01-01',
      end: '2026-12-31',
    });
  });
  it('start month 3 ends on 29 February in a leap year (2028)', () => {
    expect(fiscalYearOf(3, '2028-02-29')).toEqual({
      label: 2028,
      start: '2027-03-01',
      end: '2028-02-29',
    });
    expect(fiscalYearOf(3, '2028-03-01')).toEqual({
      label: 2029,
      start: '2028-03-01',
      end: '2029-02-28',
    });
  });
  it('start month 3 ends on 28 February in 2027', () => {
    expect(fiscalYearOf(3, '2027-02-28')).toEqual({
      label: 2027,
      start: '2026-03-01',
      end: '2027-02-28',
    });
    expect(fiscalYearOf(3, '2027-03-01')).toEqual({
      label: 2028,
      start: '2027-03-01',
      end: '2028-02-29',
    });
  });
  it('start month 3 in a century year that is not a leap year (2100)', () => {
    expect(fiscalYearOf(3, '2100-01-15').end).toBe('2100-02-28');
  });

  it('refuses a start month 0', () =>
    expect(() => fiscalYearOf(0, '2026-08-10')).toThrow(RangeError));
  it('refuses a start month 13', () =>
    expect(() => fiscalYearOf(13, '2026-08-10')).toThrow(RangeError));
  it('refuses a start month 1.5', () =>
    expect(() => fiscalYearOf(1.5, '2026-08-10')).toThrow(RangeError));
  it('refuses a start month NaN', () =>
    expect(() => fiscalYearOf(Number.NaN, '2026-08-10')).toThrow(RangeError));
  it('refuses a start month that is a text', () => {
    expect(() => fiscalYearOf('7' as unknown as number, '2026-08-10')).toThrow(RangeError);
  });
  it('refuses 2026-02-29', () => expect(() => fiscalYearOf(1, '2026-02-29')).toThrow(RangeError));
  it('refuses 2026-13-01', () => expect(() => fiscalYearOf(1, '2026-13-01')).toThrow(RangeError));
  it('refuses 2026-00-10', () => expect(() => fiscalYearOf(1, '2026-00-10')).toThrow(RangeError));
  it('refuses 2026-04-31', () => expect(() => fiscalYearOf(1, '2026-04-31')).toThrow(RangeError));
  it('refuses 2026-1-01', () => expect(() => fiscalYearOf(1, '2026-1-01')).toThrow(RangeError));
  it('refuses an empty day', () => expect(() => fiscalYearOf(1, '')).toThrow(RangeError));
  it('refuses a day with a time', () => {
    expect(() => fiscalYearOf(1, '2026-08-10T00:00:00Z')).toThrow(RangeError);
  });
  it('refuses a day that is not a text', () => {
    expect(() => fiscalYearOf(1, 20260810 as unknown as string)).toThrow(RangeError);
  });
  it('refuses year 0000', () => expect(() => fiscalYearOf(1, '0000-05-01')).toThrow(RangeError));
  it('refuses a result outside the years 0001 to 9999', () => {
    expect(() => fiscalYearOf(2, '9999-12-31')).toThrow(RangeError);
    expect(() => fiscalYearOf(2, '0001-01-01')).toThrow(RangeError);
  });
});

function nextDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d < last) return `${y}-${pad(m)}-${pad(d + 1)}`;
  return m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
}

function prevDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  if (d > 1) return `${y}-${pad(m)}-${pad(d - 1)}`;
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  return `${py}-${pad(pm)}-${new Date(Date.UTC(py, pm, 0)).getUTCDate()}`;
}

describe('fiscalYearsBetween', () => {
  it('start month 3: February of a leap year ends the year on the 29th', () => {
    const [year, ...rest] = fiscalYearsBetween(3, '2028-01-15', '2028-01-15');
    expect(rest).toEqual([]);
    expect(year).toMatchObject({ label: 2028, start: '2027-03-01', end: '2028-02-29' });
    expect(year?.months).toHaveLength(12);
    expect(year?.months[0]).toEqual({ start: '2027-03-01', end: '2027-03-31' });
    expect(year?.months[11]).toEqual({ start: '2028-02-01', end: '2028-02-29' });
  });

  it('start month 7: the leap February is the eighth month', () => {
    const [year] = fiscalYearsBetween(7, '2027-07-01', '2028-06-30');
    expect(year).toMatchObject({ label: 2028, start: '2027-07-01', end: '2028-06-30' });
    expect(year?.months.map((month) => month.end)).toEqual([
      '2027-07-31',
      '2027-08-31',
      '2027-09-30',
      '2027-10-31',
      '2027-11-30',
      '2027-12-31',
      '2028-01-31',
      '2028-02-29',
      '2028-03-31',
      '2028-04-30',
      '2028-05-31',
      '2028-06-30',
    ]);
  });

  it('one day gives the one year of fiscalYearOf', () => {
    for (let s = 1; s <= 12; s += 1) {
      const years = fiscalYearsBetween(s, '2026-08-10', '2026-08-10');
      expect(years.map(({ months: _, ...year }) => year)).toEqual([fiscalYearOf(s, '2026-08-10')]);
    }
  });

  it('a range over one border gives both years, ascending', () => {
    expect(fiscalYearsBetween(1, '2026-12-31', '2027-01-01').map((y) => y.label)).toEqual([
      2026, 2027,
    ]);
    expect(fiscalYearsBetween(7, '2026-06-30', '2026-07-01').map((y) => y.label)).toEqual([
      2026, 2027,
    ]);
  });

  it('reaches the first and the last years that can be written', () => {
    expect(fiscalYearsBetween(1, '0001-01-01', '0001-01-01')[0]?.start).toBe('0001-01-01');
    expect(fiscalYearsBetween(1, '9998-12-31', '9999-12-31').map((y) => y.label)).toEqual([
      9998, 9999,
    ]);
  });

  it('refuses from after to', () => {
    expect(() => fiscalYearsBetween(1, '2026-01-02', '2026-01-01')).toThrow(RangeError);
  });
  it('refuses a day that does not exist, as either end', () => {
    expect(() => fiscalYearsBetween(1, '2026-02-29', '2026-03-01')).toThrow(RangeError);
    expect(() => fiscalYearsBetween(1, '2026-01-01', '2026-04-31')).toThrow(RangeError);
    expect(() => fiscalYearsBetween(1, '2026-01-01', '')).toThrow(RangeError);
  });
  it('refuses a start month outside 1 to 12', () => {
    for (const month of [0, 13, 1.5, Number.NaN]) {
      expect(() => fiscalYearsBetween(month, '2026-01-01', '2026-01-02')).toThrow(RangeError);
    }
  });
  it('refuses a fiscal year outside the years 0001 to 9999', () => {
    expect(() => fiscalYearsBetween(2, '0001-01-01', '0001-03-01')).toThrow(RangeError);
    expect(() => fiscalYearsBetween(2, '9999-01-01', '9999-12-31')).toThrow(RangeError);
    expect(() => fiscalYearsBetween(1, '0000-12-31', '0001-01-01')).toThrow(RangeError);
  });
});

describe('localDay', () => {
  const cases: Array<[string, string, string]> = [
    // Europe/Stockholm, clocks forward at 2026-03-29T01:00:00Z
    ['Europe/Stockholm', '2026-03-28T22:59:59Z', '2026-03-28'],
    ['Europe/Stockholm', '2026-03-28T23:00:00Z', '2026-03-29'],
    ['Europe/Stockholm', '2026-03-29T00:59:59Z', '2026-03-29'],
    ['Europe/Stockholm', '2026-03-29T01:00:00Z', '2026-03-29'],
    ['Europe/Stockholm', '2026-03-29T21:59:59Z', '2026-03-29'],
    ['Europe/Stockholm', '2026-03-29T22:00:00Z', '2026-03-30'],
    // Europe/Stockholm, clocks back at 2026-10-25T01:00:00Z
    ['Europe/Stockholm', '2026-10-24T21:59:59Z', '2026-10-24'],
    ['Europe/Stockholm', '2026-10-24T22:00:00Z', '2026-10-25'],
    ['Europe/Stockholm', '2026-10-25T00:59:59Z', '2026-10-25'],
    ['Europe/Stockholm', '2026-10-25T01:00:00Z', '2026-10-25'],
    ['Europe/Stockholm', '2026-10-25T22:59:59Z', '2026-10-25'],
    ['Europe/Stockholm', '2026-10-25T23:00:00Z', '2026-10-26'],
    // America/New_York, clocks forward at 2026-03-08T07:00:00Z
    ['America/New_York', '2026-03-08T04:59:59Z', '2026-03-07'],
    ['America/New_York', '2026-03-08T05:00:00Z', '2026-03-08'],
    ['America/New_York', '2026-03-08T06:59:59Z', '2026-03-08'],
    ['America/New_York', '2026-03-08T07:00:00Z', '2026-03-08'],
    ['America/New_York', '2026-03-09T03:59:59Z', '2026-03-08'],
    ['America/New_York', '2026-03-09T04:00:00Z', '2026-03-09'],
    // America/New_York, clocks back at 2026-11-01T06:00:00Z
    ['America/New_York', '2026-11-01T03:59:59Z', '2026-10-31'],
    ['America/New_York', '2026-11-01T04:00:00Z', '2026-11-01'],
    ['America/New_York', '2026-11-01T05:59:59Z', '2026-11-01'],
    ['America/New_York', '2026-11-01T06:00:00Z', '2026-11-01'],
    ['America/New_York', '2026-11-02T04:59:59Z', '2026-11-01'],
    ['America/New_York', '2026-11-02T05:00:00Z', '2026-11-02'],
    // UTC and a zone far ahead of it
    ['UTC', '2026-12-31T23:59:59Z', '2026-12-31'],
    ['UTC', '2027-01-01T00:00:00Z', '2027-01-01'],
    ['Pacific/Kiritimati', '2026-12-31T09:59:59Z', '2026-12-31'],
    ['Pacific/Kiritimati', '2026-12-31T10:00:00Z', '2027-01-01'],
    ['Asia/Kolkata', '2026-06-30T18:29:59Z', '2026-06-30'],
    ['Asia/Kolkata', '2026-06-30T18:30:00Z', '2026-07-01'],
    ['UTC', '0001-01-01T00:00:00Z', '0001-01-01'],
    ['UTC', '9999-12-31T23:59:59Z', '9999-12-31'],
  ];
  for (const [zone, instant, day] of cases) {
    it(`${instant} in ${zone} is ${day}`, () => {
      expect(localDay(new Date(instant), zone)).toBe(day);
    });
  }

  it('throws RangeError for an invalid date', () => {
    expect(() => localDay(new Date(Number.NaN), 'UTC')).toThrow(RangeError);
  });
  it('throws RangeError for a value that is not a date', () => {
    expect(() => localDay('2026-01-01' as unknown as Date, 'UTC')).toThrow(RangeError);
  });
  it('throws RangeError for an unknown zone', () => {
    expect(() => localDay(new Date(0), 'Mars/Olympus')).toThrow(RangeError);
  });
  it('throws RangeError for an offset', () => {
    expect(() => localDay(new Date(0), '+01:00')).toThrow(RangeError);
  });
  it('throws RangeError for an instant before the year 0001', () => {
    expect(() => localDay(new Date(-62198755200000), 'UTC')).toThrow(RangeError);
  });
});

describe('isTimeZone', () => {
  for (const name of ['UTC', 'Europe/Stockholm', 'America/New_York', 'Asia/Kolkata', 'Etc/GMT+1']) {
    it(`true for ${name}`, () => expect(isTimeZone(name)).toBe(true));
  }
  it('true for every name of Intl.supportedValuesOf', () => {
    const names = Intl.supportedValuesOf('timeZone');
    expect(names.length).toBeGreaterThan(300);
    expect(names.filter((name) => !isTimeZone(name))).toEqual([]);
  });
  for (const name of [
    '',
    ' ',
    '+01:00',
    '-05:00',
    'Mars/Olympus',
    'Europe/Nowhere',
    'Europe/',
    '/UTC',
  ]) {
    it(`false for ${JSON.stringify(name)}`, () => expect(isTimeZone(name)).toBe(false));
  }
  for (const value of [undefined, null, 5, {}, ['UTC']]) {
    it(`false for a value that is not a string: ${JSON.stringify(value)}`, () => {
      expect(isTimeZone(value)).toBe(false);
    });
  }
});
