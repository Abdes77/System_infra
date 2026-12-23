// The comparison of the calendar with `localDay` of `@erp/money` (Q41.109). `localDay` takes 0.1 ms a call,
// so this compares the hours around each midnight and each change of the clock, and
// `calendar.slow.test.ts` (ERP_SLOW_TESTS=1) every hour of the three years.
import { localDay } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, localDayAt } from '../src/calendar.ts';

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** The zones of Q41.109, and how often the clock of each changes in a year. */
export const ZONES: [zone: string, changes: number][] = [
  ['America/New_York', 2],
  ['America/Los_Angeles', 2],
  ['America/Phoenix', 0],
  ['America/Havana', 2],
  ['America/St_Johns', 2],
  ['Europe/London', 2],
  ['Asia/Beirut', 2],
  ['Asia/Kolkata', 0],
  ['Australia/Lord_Howe', 2],
  ['Pacific/Apia', 0],
  ['Pacific/Kiritimati', 0],
  ['UTC', 0],
];

export const iso = (instant: number) => new Date(instant).toISOString();

/** What `changesOf` found so far: two tests of a zone ask for 2027. */
const changes = new Map<string, readonly number[]>();

/** The first minutes of a year with another offset than the minute before, found without `src`. */
function changesOf(year: number, zone: string): readonly number[] {
  const known = changes.get(`${year} ${zone}`);
  if (known !== undefined) return known;
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  // `1/16/2027, GMT-05:00`; the parts of it take twice as long
  const offset = (at: number) => /, (GMT.*)$/.exec(format.format(at))?.[1];
  expect(offset(Date.UTC(year, 0, 1))).toBeDefined();
  const found: number[] = [];
  let after = offset(Date.UTC(year, 0, 1));
  for (let day = Date.UTC(year, 0, 1); day < Date.UTC(year + 1, 0, 1); day += DAY) {
    const before = after;
    after = offset(day + DAY);
    if (before === after) continue;
    let at = day + MINUTE;
    while (offset(at) === before) at += MINUTE;
    found.push(at);
  }
  changes.set(`${year} ${zone}`, found);
  return found;
}

const NewFormat = Intl.DateTimeFormat;
const formats = new Map<string, Intl.DateTimeFormat>();

/** `new Intl.DateTimeFormat(...)`, but the same arguments give the formatter made for them before. */
function keptFormat(locale?: string, options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify([locale, options]);
  const format = formats.get(key) ?? new NewFormat(locale, options);
  formats.set(key, format);
  return format;
}

/**
 * The reference: `localDay` itself. Nearly all of its 0.1 ms goes into the two formatters it makes anew
 * at every call, so while it runs, and only then, it gets the ones of its earlier calls. The slow test
 * calls it without this.
 */
export function referenceDay(at: number, zone: string): string {
  Intl.DateTimeFormat = keptFormat as unknown as typeof Intl.DateTimeFormat;
  try {
    return localDay(new Date(at), zone);
  } finally {
    Intl.DateTimeFormat = NewFormat;
  }
}

/** Compares `localDayAt` with the reference; one line per difference. */
export function differences(instants: number[], zone: string): string[] {
  return instants.flatMap((at) => {
    const expected = referenceDay(at, zone);
    const got = localDayAt(at, zone);
    return got === expected ? [] : [`${iso(at)}: ${got}, not ${expected}`];
  });
}

export function againstLocalDay(zones: typeof ZONES): void {
  describe.each(zones)('against localDay in %s', (zone, changes) => {
    it('the last hour before and the first hour after every midnight of 2026 to 2028', () => {
      const instants: number[] = [];
      for (let day = '2026-01-01'; day <= '2029-01-01'; day = addDays(day, 1)) {
        const start = dayStart(day, zone);
        const after = Math.ceil(start / HOUR) * HOUR;
        instants.push(after - HOUR, after);
        // to the millisecond where a month starts
        if (day.endsWith('-01')) instants.push(start - 1, start);
      }
      expect(instants).toHaveLength(2 * 1097 + 2 * 37);
      expect(differences(instants, zone)).toEqual([]);
    });

    it('every hour of the two days around each change of the clock', () => {
      for (const year of [2026, 2027, 2028]) {
        const found = changesOf(year, zone);
        expect(found).toHaveLength(changes);
        for (const change of found) {
          const instants = [change - 1, change];
          const first = Math.floor(change / HOUR) * HOUR - DAY;
          for (let at = first; at <= first + 2 * DAY; at += HOUR) instants.push(at);
          expect(differences(instants, zone)).toEqual([]);
        }
      }
    });

    it('dayStart is what a search minute by minute finds around each change of 2027', () => {
      // the reference's day with one formatter kept, as 2,880 calls of it per change take too long
      const format = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const dayAt = (at: number) => {
        const [month, date, year] = format.format(at).split('/');
        return `${year}-${month}-${date}`;
      };
      const found = changesOf(2027, zone);
      expect(found).toHaveLength(changes);
      for (const change of found) {
        const searched: Record<string, string> = {};
        let latest = dayAt(change - 2 * DAY);
        for (let at = change - 2 * DAY; at <= change + 2 * DAY; at += MINUTE) {
          const day = dayAt(at);
          if (day <= latest) continue;
          expect(localDay(new Date(at), zone)).toBe(day);
          searched[day] = iso(at);
          latest = day;
        }
        const days = Object.keys(searched);
        expect(days.length).toBeGreaterThanOrEqual(3);
        expect(Object.fromEntries(days.map((day) => [day, iso(dayStart(day, zone))]))).toEqual(
          searched,
        );
      }
    });
  });
}
