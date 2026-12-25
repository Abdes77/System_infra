// @vitest-environment node
// The calendar (Q41.109). The comparison with `localDay` of `@erp/money` is written in
// `calendar-zones.ts`.
import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  dayStart,
  daysBetween,
  daysInMonth,
  firstDay,
  isDay,
  localDayAt,
  monthOf,
  weekStart,
} from '../src/calendar.ts';
import { againstLocalDay, DAY, differences, HOUR, iso, ZONES } from './calendar-zones.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const utc = (text: string) => Date.parse(text);
const lengthInHours = (day: string, zone: string) =>
  (dayStart(addDays(day, 1), zone) - dayStart(day, zone)) / HOUR;

againstLocalDay(ZONES);

describe('days the clock makes odd', () => {
  it('a skipped midnight: the day starts at 01:00', () => {
    // Havana, 8 March 2026: 00:00 at -5 becomes 01:00 at -4
    expect(iso(dayStart('2026-03-08', 'America/Havana'))).toBe('2026-03-08T05:00:00.000Z');
    expect(localDayAt(utc('2026-03-08T04:59:59.999Z'), 'America/Havana')).toBe('2026-03-07');
    expect(localDayAt(utc('2026-03-08T05:00:00Z'), 'America/Havana')).toBe('2026-03-08');
    expect(lengthInHours('2026-03-08', 'America/Havana')).toBe(23);
    // Beirut, 29 March 2026: 00:00 at +2 becomes 01:00 at +3
    expect(iso(dayStart('2026-03-29', 'Asia/Beirut'))).toBe('2026-03-28T22:00:00.000Z');
    expect(lengthInHours('2026-03-28', 'Asia/Beirut')).toBe(24);
    expect(lengthInHours('2026-03-29', 'Asia/Beirut')).toBe(23);
  });

  it('a midnight skipped by a change that is not on the hour', () => {
    // Abidjan, 1 January 1912: from its sun time, 16 min 8 s behind UTC, to UTC
    const start = dayStart('1912-01-01', 'Africa/Abidjan');
    expect(iso(start)).toBe('1912-01-01T00:16:08.000Z');
    expect(differences([start - 1, start], 'Africa/Abidjan')).toEqual([]);
  });

  it('a midnight put back before it is reached, by a change that is not on the hour', () => {
    // Algiers, 11 March 1911: from Paris time, 9 min 21 s ahead of UTC, to UTC; 00:00 becomes 23:50:39
    const zone = 'Africa/Algiers';
    const change = utc('1911-03-10T23:50:39Z');
    const start = dayStart('1911-03-11', zone);
    expect(iso(start)).toBe('1911-03-11T00:00:00.000Z');
    expect(localDayAt(change, zone)).toBe('1911-03-10');
    expect(differences([change - 1, change, start - 1, start], zone)).toEqual([]);
  });

  it('a midnight skipped as far from UTC as 12 hours', () => {
    // Kamchatka, 1 April 1984: 00:00 at +12 becomes 01:00 at +13
    const zone = 'Asia/Kamchatka';
    const start = dayStart('1984-04-01', zone);
    expect(iso(start)).toBe('1984-03-31T12:00:00.000Z');
    expect(localDayAt(start - 1, zone)).toBe('1984-03-31');
    expect(differences([start - 1, start], zone)).toEqual([]);
  });

  it('a repeated midnight: the day starts at the first one', () => {
    // Havana, 1 November 2026: 01:00 at -4 becomes 00:00 at -5
    expect(iso(dayStart('2026-11-01', 'America/Havana'))).toBe('2026-11-01T04:00:00.000Z');
    expect(localDayAt(utc('2026-11-01T05:00:00Z'), 'America/Havana')).toBe('2026-11-01');
    expect(lengthInHours('2026-11-01', 'America/Havana')).toBe(25);
  });

  it('a midnight put back before it is reached: the day before has 25 hours', () => {
    // Beirut, 25 October 2026: 00:00 at +3 becomes 23:00 of the 24th at +2
    expect(iso(dayStart('2026-10-25', 'Asia/Beirut'))).toBe('2026-10-24T22:00:00.000Z');
    expect(localDayAt(utc('2026-10-24T21:00:00Z'), 'Asia/Beirut')).toBe('2026-10-24');
    expect(lengthInHours('2026-10-24', 'Asia/Beirut')).toBe(25);
    expect(lengthInHours('2026-10-25', 'Asia/Beirut')).toBe(24);
  });

  it('a clock put back over midnight one minute after it: the day before comes again', () => {
    // St. John's, 7 November 2010: 00:01 at -2:30 becomes 23:01 of the 6th at -3:30
    const zone = 'America/St_Johns';
    expect(iso(dayStart('2010-11-07', zone))).toBe('2010-11-07T02:30:00.000Z');
    const instants = [
      '2010-11-07T02:29:59.999Z',
      '2010-11-07T02:30:00.000Z',
      '2010-11-07T02:31:00.000Z',
      '2010-11-07T03:29:59.999Z',
      '2010-11-07T03:30:00.000Z',
    ].map(utc);
    expect(instants.map((at) => localDayAt(at, zone))).toEqual([
      '2010-11-06',
      '2010-11-07',
      '2010-11-06',
      '2010-11-06',
      '2010-11-07',
    ]);
    expect(differences(instants, zone)).toEqual([]);
    // the last day asked for says nothing of the minutes before the clock was put back
    expect(differences(instants.reverse(), zone)).toEqual([]);
  });

  it('days of 23, 24 and 25 hours', () => {
    const zone = 'America/New_York';
    expect(iso(dayStart('2026-03-08', zone))).toBe('2026-03-08T05:00:00.000Z');
    expect(iso(dayStart('2026-03-09', zone))).toBe('2026-03-09T04:00:00.000Z');
    expect(lengthInHours('2026-03-08', zone)).toBe(23);
    expect(lengthInHours('2026-03-09', zone)).toBe(24);
    expect(lengthInHours('2026-11-01', zone)).toBe(25);
    expect(lengthInHours('2026-11-02', zone)).toBe(24);
  });

  it('a change of half an hour', () => {
    // Lord Howe: +11 in summer, +10:30 from 5 April to 4 October 2026
    const zone = 'Australia/Lord_Howe';
    expect(iso(dayStart('2026-04-05', zone))).toBe('2026-04-04T13:00:00.000Z');
    expect(iso(dayStart('2026-04-06', zone))).toBe('2026-04-05T13:30:00.000Z');
    expect(lengthInHours('2026-04-05', zone)).toBe(24.5);
    expect(lengthInHours('2026-10-04', zone)).toBe(23.5);
  });

  it('a whole day skipped: it starts where the next one does', () => {
    // Apia went from -10 to +14 at the end of 29 December 2011
    const zone = 'Pacific/Apia';
    expect(iso(dayStart('2011-12-30', zone))).toBe('2011-12-30T10:00:00.000Z');
    expect(iso(dayStart('2011-12-31', zone))).toBe('2011-12-30T10:00:00.000Z');
    expect(localDayAt(utc('2011-12-30T09:59:59.999Z'), zone)).toBe('2011-12-29');
    expect(localDayAt(utc('2011-12-30T10:00:00Z'), zone)).toBe('2011-12-31');
    expect(lengthInHours('2011-12-29', zone)).toBe(24);
    expect(lengthInHours('2011-12-31', zone)).toBe(24);
  });

  it('agrees with localDay at any instant of 1850 to 2100 in any zone', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...Intl.supportedValuesOf('timeZone')),
        fc.integer({ min: Date.UTC(1850, 0, 1), max: Date.UTC(2100, 0, 1) }),
        (zone, at) => {
          const start = dayStart(localDayAt(at, zone), zone);
          expect(differences([at, start - 1, start], zone)).toEqual([]);
          expect(start).toBeLessThanOrEqual(at);
        },
      ),
      { numRuns: 1000, seed: 41_109 },
    );
  });
});

describe('what is kept in memory', () => {
  /** The calendar with nothing kept yet. */
  async function emptyCalendar() {
    vi.resetModules();
    return await import('../src/calendar.ts');
  }

  /** How often a formatter is asked while `run` runs. */
  function asked(run: () => void): number {
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    run();
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    return calls;
  }

  it('holds 1,000 day starts of a zone, and a day that had to go comes out the same', async () => {
    const calendar = await emptyCalendar();
    const zone = 'America/Denver';
    const days = Array.from({ length: 1000 }, (_, i) => addDays('2026-01-01', i));
    const starts = () => days.map((day) => calendar.dayStart(day, zone));
    const first = starts();
    expect(asked(starts)).toBe(0);
    calendar.dayStart('2035-01-01', zone);
    expect(asked(() => calendar.dayStart(days[1] as string, zone))).toBe(0);
    expect(asked(() => calendar.dayStart(days[0] as string, zone))).toBeGreaterThan(0);
    expect(starts()).toEqual(first);
  });

  it('takes an offset that comes back a week later for no steady one, in any order', async () => {
    // Recife, 2000: -3, from 8 October 03:00 UTC on -2, from the 15th 02:00 UTC on -3 again. No two changes of any
    // zone are nearer to each other. The 8th begins at 01:00, and the 15th
    // when midnight comes again, an hour after the clock was put back from it
    const starts = Object.entries({
      '2000-10-07': '2000-10-07T03:00:00.000Z',
      '2000-10-16': '2000-10-16T03:00:00.000Z',
      '2000-10-11': '2000-10-11T02:00:00.000Z',
      '2000-10-08': '2000-10-08T03:00:00.000Z',
      '2000-10-15': '2000-10-15T03:00:00.000Z',
    });
    for (const order of [starts, [...starts].reverse()]) {
      const calendar = await emptyCalendar();
      for (const [day, start] of order) {
        expect(iso(calendar.dayStart(day, 'America/Recife')), day).toBe(start);
      }
    }
  });

  it('holds 64 zones, and a zone that had to go comes out the same', async () => {
    const calendar = await emptyCalendar();
    const zones = Intl.supportedValuesOf('timeZone').slice(0, 65);
    expect(zones).toHaveLength(65);
    const kept = zones.slice(0, 64);
    const starts = () => kept.map((zone) => calendar.dayStart('2026-07-01', zone));
    const first = starts();
    expect(asked(starts)).toBe(0);
    calendar.dayStart('2026-07-01', zones[64] as string);
    expect(asked(() => calendar.dayStart('2026-07-01', kept[1] as string))).toBe(0);
    expect(asked(() => calendar.dayStart('2026-07-01', kept[0] as string))).toBeGreaterThan(0);
    expect(starts()).toEqual(first);
  });
});

describe('days, months and weeks', () => {
  it('counts leap days', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29');
    expect(daysBetween('2028-01-01', '2029-01-01')).toBe(366);
    expect(daysBetween('2027-01-01', '2028-01-01')).toBe(365);
    expect(daysBetween('2028-03-01', '2028-02-28')).toBe(-2);
    expect(daysBetween('2026-03-08', '2026-03-08')).toBe(0);
  });

  it('adds and counts days as the calendar of the language does, over all years', async () => {
    const lowest = utc('0001-01-01') / DAY;
    const highest = utc('9999-12-31') / DAY;
    const day = fc.integer({ min: lowest, max: highest });
    const text = (n: number) => iso(n * DAY).slice(0, 10);
    await fc.assert(
      fc.property(day, day, (a, b) => {
        const [from, to] = [text(a), text(b)];
        const [added, between, is] = [addDays(from, b - a), daysBetween(from, to), isDay(from)];
        // compared as `toBe` does before it is asked, because there are 15,000 of them
        if (!Object.is(added, to)) expect(added).toBe(to);
        if (!Object.is(between, b - a)) expect(between).toBe(b - a);
        if (is !== true) expect(is).toBe(true);
      }),
      { numRuns: 5000, seed: 41_110 },
    );
  });

  it('knows months', () => {
    expect(monthOf('2026-12-31')).toBe('2026-12');
    expect(firstDay('2026-12')).toBe('2026-12-01');
    const lengths = (year: string) =>
      Array.from({ length: 12 }, (_, i) =>
        daysInMonth(`${year}-${String(i + 1).padStart(2, '0')}`),
      );
    expect(lengths('2026')).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(lengths('2028')).toEqual([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(daysInMonth('2100-02')).toBe(28);
    expect(daysInMonth('2000-02')).toBe(29);
  });

  it('starts a week on Sunday or on Monday', () => {
    // 1 January 2026 is a Thursday
    expect(weekStart('2026-01-01', 0)).toBe('2025-12-28');
    expect(weekStart('2026-01-01', 1)).toBe('2025-12-29');
    // a Sunday, a Monday, a Saturday
    expect(weekStart('2026-01-04', 0)).toBe('2026-01-04');
    expect(weekStart('2026-01-04', 1)).toBe('2025-12-29');
    expect(weekStart('2026-01-05', 0)).toBe('2026-01-04');
    expect(weekStart('2026-01-05', 1)).toBe('2026-01-05');
    expect(weekStart('2026-01-10', 0)).toBe('2026-01-04');
    expect(weekStart('2026-01-10', 1)).toBe('2026-01-05');
    // before 1970: 20 July 1969 was a Sunday
    expect(weekStart('1969-07-20', 0)).toBe('1969-07-20');
    expect(weekStart('1969-07-20', 1)).toBe('1969-07-14');
  });

  it('knows which days exist', () => {
    for (const day of ['2028-02-29', '2000-02-29', '0001-01-01', '9999-12-31']) {
      expect(isDay(day), day).toBe(true);
    }
    const none = [
      '2026-02-29',
      '2100-02-29',
      '2026-04-31',
      '2026-13-01',
      '2026-00-10',
      '2026-01-00',
      '0000-01-01',
      '2026-1-1',
      '2026-01-01T00:00:00Z',
      ' 2026-01-01',
      '2026-01-01\n',
      '',
    ];
    for (const day of none) expect(isDay(day), day).toBe(false);
  });
});

describe('what is refused', () => {
  it('an unknown zone, also one written as an offset', () => {
    for (const zone of ['Mars/Olympus', '', '+02:00', undefined as unknown as string]) {
      expect(() => localDayAt(0, zone), zone).toThrow(RangeError);
      expect(() => dayStart('2026-01-01', zone), zone).toThrow(RangeError);
    }
  });

  it('a day or month that does not exist, a day outside the years 0001 to 9999, no instant', () => {
    const wrong: (() => unknown)[] = [
      () => dayStart('2026-02-29', 'UTC'),
      () => addDays('2026-02-29', 1),
      () => addDays('2026-01-01', 0.5),
      () => addDays('2026-01-01', Number.NaN),
      () => addDays('9999-12-31', 1),
      () => addDays('0001-01-01', -1),
      () => daysBetween('2026-01-01', '2026-02-30'),
      () => daysBetween('2026-02-30', '2026-01-01'),
      () => monthOf('2026-02-30'),
      () => firstDay('2026-13'),
      () => firstDay('2026-01-01'),
      () => daysInMonth('2026-00'),
      () => weekStart('2026-02-30', 0),
      () => weekStart('2026-01-01', 2 as 0),
      () => localDayAt(Number.NaN, 'UTC'),
      () => localDayAt(Number.POSITIVE_INFINITY, 'UTC'),
      () => localDayAt(Date.UTC(10_000, 0, 1), 'UTC'),
    ];
    for (const run of wrong) expect(run, String(run)).toThrow(RangeError);
  });
});
