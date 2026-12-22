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

/** The first minutes of a year with another offset than the minute before, found without `src`. */
function changesOf(year: number, zone: string): number[] {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  const offset = (at: number) =>
    format.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value;
  const found: number[] = [];
  for (let day = Date.UTC(year, 0, 1); day < Date.UTC(year + 1, 0, 1); day += DAY) {
    if (offset(day) === offset(day + DAY)) continue;
    let at = day + MINUTE;
    while (offset(at) === offset(day)) at += MINUTE;
    found.push(at);
  }
  return found;
}

/** Compares `localDayAt` with the reference; one line per difference. */
export function differences(instants: number[], zone: string): string[] {
  return instants.flatMap((at) => {
    const expected = localDay(new Date(at), zone);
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
