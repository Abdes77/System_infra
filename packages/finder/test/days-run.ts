// Registers the tests of `days`: the allowance, the brake, and when a letter may go.
// `days.test.ts` (happy-dom) and `days.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import holidays from '../src/data/holidays.json' with { type: 'json' };
import { brakeOf, mailboxAllowance, sendAt } from '../src/days.ts';
import { hash53 } from '../src/internal/hash.ts';
import { mulberry32, picker } from './random.ts';

const HOLIDAYS: Record<string, Record<string, string>> = holidays;
const COUNTRIES = ['SE', 'FI', 'NO', 'FR', 'IE', 'GB', 'US', 'CA'];
/** The last year for which holidays are listed. A later year has none: add it before then. */
const LAST_YEAR = 2029;

/** The numbers `from` to `to`, both included. */
const span = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const gapOf = (seed: string) => (180 + (hash53(seed) % 541)) * 1000;
const iso = (at: number) => new Date(at).toISOString();

/**
 * What `sendAt` makes of a moment, `after` plus gap: the moment itself when a letter may go then,
 * else the opening it waits for (the answer without the gap of its seed).
 */
function opening(country: string, moment: string, longitude: number | null = null): string {
  const gap = gapOf('s');
  const at = Date.parse(moment);
  const result = Date.parse(String(sendAt(country, longitude, iso(at - gap), 's')));
  return iso(result === at ? at : result - gap).replace(':00.000Z', 'Z');
}

/** A second reading of the wall clock, to hold the results against. */
const formats = new Map<string, Intl.DateTimeFormat>();
function wallOf(zone: string, at: number): { date: string; time: string } {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      dateStyle: 'short',
      timeStyle: 'medium',
    });
    formats.set(zone, format);
  }
  const [date = '', time = ''] = format.format(at).split(' ');
  return { date, time };
}

/** Places, each with the zones it must be inside the hours of. */
const PLACES: [country: string, longitude: number | null, zones: string][] = [
  ['SE', 18, 'Europe/Stockholm'],
  ['FI', null, 'Europe/Helsinki'],
  ['NO', 10, 'Europe/Oslo'],
  ['FR', 55, 'Europe/Paris'],
  ['IE', -6, 'Europe/Dublin'],
  ['GB', null, 'Europe/London'],
  ['US', null, 'America/New_York America/Los_Angeles'],
  ['US', -74, 'America/New_York'],
  ['US', -87, 'America/New_York America/Chicago'],
  ['US', -103, 'America/Chicago America/Denver'],
  ['US', -112, 'America/Denver America/Phoenix'],
  ['US', -114.5, 'America/Denver America/Phoenix America/Los_Angeles'],
  ['US', -122, 'America/Los_Angeles'],
  ['US', -127, 'America/New_York America/Los_Angeles'],
  ['US', -150, 'America/Anchorage Pacific/Honolulu'],
  ['US', 174, 'America/New_York America/Los_Angeles'],
  ['CA', null, 'America/St_Johns America/Vancouver'],
  ['CA', -53, 'America/St_Johns'],
  ['CA', -58, 'America/St_Johns America/Halifax America/Toronto'],
  ['CA', -65, 'America/Halifax America/Toronto'],
  ['CA', -79, 'America/Toronto'],
  ['CA', -90, 'America/Toronto America/Winnipeg'],
  ['CA', -101.5, 'America/Winnipeg America/Regina'],
  ['CA', -105, 'America/Regina America/Edmonton'],
  ['CA', -120, 'America/Edmonton America/Vancouver'],
  ['CA', -125, 'America/Edmonton America/Vancouver America/Whitehorse'],
  ['CA', -141, 'America/Whitehorse'],
  ['CA', -45, 'America/St_Johns America/Vancouver'],
];

function inside(country: string, zones: string, at: number): boolean {
  return zones.split(' ').every((zone) => {
    const { date, time } = wallOf(zone, at);
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const free = HOLIDAYS[country]?.[date.slice(0, 4)]?.split('|').includes(date.slice(5));
    return weekday % 6 !== 0 && !free && time >= '08:00:00' && time < '17:00:00';
  });
}

export function registerDaysTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('mailboxAllowance', () => {
    it.each([
      [0, 4, 5],
      [5, 9, 10],
      [10, 14, 15],
      [15, 19, 20],
      [20, 24, 25],
      [25, 60, 30],
    ])('from %i to %i sending days allows %i', (from, to, allowed) => {
      for (const days of span(from, to)) expect(mailboxAllowance(days)).toBe(allowed);
    });

    it.each([-1, 7.5, Number.NaN, Number.POSITIVE_INFINITY])('allows 5 for %d', (days) => {
      expect(mailboxAllowance(days)).toBe(5);
    });
  });

  describe('brakeOf', () => {
    const brake = (letters: number, returned: number[] = [], stopped: number[] = []) =>
      brakeOf({ letters, returned, stopped });

    it('needs 3 of the first 40 below 100 letters', () => {
      expect(brake(99, [1, 2])).toBeNull();
      expect(brake(99, [1, 2, 3])).toBe('returned');
      expect(brake(99, [38, 39, 40])).toBe('returned');
      expect(brake(99, [1, 2, 41])).toBeNull();
      expect(brake(99, span(41, 99), span(1, 99))).toBeNull();
    });

    it('needs 8 returned of the last 100 from 100 letters on', () => {
      expect(brake(100, span(1, 7))).toBeNull();
      expect(brake(100, span(1, 8))).toBe('returned');
      // Letter 100 of 200 is just outside the window, letter 101 just inside.
      expect(brake(200, span(101, 108))).toBe('returned');
      expect(brake(200, span(100, 107))).toBeNull();
    });

    it('needs 10 stopped of the last 200', () => {
      expect(brake(100, [], span(1, 9))).toBeNull();
      expect(brake(100, [], span(1, 10))).toBe('stopped');
      expect(brake(200, [], span(1, 10))).toBe('stopped');
      expect(brake(201, [], span(1, 10))).toBeNull();
      expect(brake(201, [], span(2, 11))).toBe('stopped');
      expect(brake(200, span(101, 108), span(1, 10))).toBe('returned');
    });

    it('counts a letter once, and only letters that left', () => {
      expect(brake(50, [1, 1, 1, 2])).toBeNull();
      expect(brake(50, [0, -1, 1.5, 1, 2])).toBeNull();
      expect(brake(2, [1, 2, 3])).toBeNull();
      expect(brake(100, [...span(1, 7), 101, 7])).toBeNull();
      expect(brake(100, [], [...span(1, 9), 101, 9, 0])).toBeNull();
    });
  });

  describe('sendAt', () => {
    // Stockholm is UTC+1 in winter; 3 February 2027 is a Wednesday.
    it.each([
      ['07:59 waits for eight', '2027-02-03T06:59:00Z', '2027-02-03T07:00Z'],
      ['08:00 goes', '2027-02-03T07:00:00Z', '2027-02-03T07:00Z'],
      ['16:59 goes', '2027-02-03T15:59:00Z', '2027-02-03T15:59Z'],
      ['17:00 waits for the next day', '2027-02-03T16:00:00Z', '2027-02-04T07:00Z'],
      ['Friday evening waits for Monday', '2027-02-05T18:00:00Z', '2027-02-08T07:00Z'],
      ['a holiday is passed over', '2027-01-06T10:00:00Z', '2027-01-07T07:00Z'],
      ['Easter lasts to Monday', '2027-03-26T09:00:00Z', '2027-03-30T06:00Z'],
      ['Christmas lasts to the 27th', '2027-12-24T09:00:00Z', '2027-12-27T07:00Z'],
      ['Christmas 2026 lasts to the 28th', '2026-12-24T09:00:00Z', '2026-12-28T07:00Z'],
      ['summer time begins', '2027-03-29T09:00:00Z', '2027-03-30T06:00Z'],
      ['the Friday before summer time ends', '2027-10-29T05:00:00Z', '2027-10-29T06:00Z'],
      ['summer time has ended', '2027-10-30T05:00:00Z', '2027-11-01T07:00Z'],
    ])('in Stockholm: %s', (_, moment, expected) => {
      expect(opening('SE', moment, 18)).toBe(expected);
    });

    it.each([
      ['2027-03-12T10:00:00Z', '2027-03-12T13:00Z'],
      ['2027-03-15T10:00:00Z', '2027-03-15T12:00Z'],
      ['2027-11-05T10:00:00Z', '2027-11-05T12:00Z'],
      ['2027-11-08T10:00:00Z', '2027-11-08T13:00Z'],
    ])('follows the clock changes of New York, %s', (moment, expected) => {
      expect(opening('US', moment, -74)).toBe(expected);
    });

    it('needs New York and Los Angeles in the same instant without a longitude', () => {
      expect(opening('US', '2027-06-09T14:59:00Z')).toBe('2027-06-09T15:00Z');
      expect(opening('US', '2027-06-09T20:59:00Z')).toBe('2027-06-09T20:59Z');
      expect(opening('US', '2027-06-09T21:00:00Z')).toBe('2027-06-10T15:00Z');
    });

    // The opening in June, in UTC: the latest 08:00 of the zones of the band.
    it.each<[string, number, string]>([
      ['US', -66.9, '15:00'],
      ['US', -67, '12:00'],
      ['US', -84.7, '12:00'],
      ['US', -84.8, '13:00'],
      ['US', -90.1, '13:00'],
      ['US', -99.9, '13:00'],
      ['US', -100, '14:00'],
      ['US', -105.1, '14:00'],
      ['US', -108.9, '14:00'],
      ['US', -109, '15:00'],
      ['US', -125, '15:00'],
      ['US', -129, '18:00'],
      ['CA', -52, '10:30'],
      ['CA', -60, '12:00'],
      ['CA', -69.5, '12:00'],
      ['CA', -84.9, '12:00'],
      ['CA', -85, '13:00'],
      ['CA', -100.9, '13:00'],
      ['CA', -101, '14:00'],
      ['CA', -113.9, '14:00'],
      ['CA', -114, '15:00'],
      ['CA', -141.5, '15:00'],
      ['CA', -142, '15:00'],
    ])('opens in %s at longitude %d at %s UTC', (country, longitude, time) => {
      expect(opening(country, '2027-06-09T01:00:00Z', longitude)).toBe(`2027-06-09T${time}Z`);
    });

    it.each<[string, number | null]>([
      ['US', null],
      ['CA', null],
      ['US', Number.NaN],
      ['CA', 0],
    ])('has the common hours in %s for the longitude %s', (country, longitude) => {
      const time = '2027-06-09T15:00Z';
      expect(opening(country, '2027-06-09T01:00:00Z', longitude)).toBe(time);
    });

    it('waits from 3 to 12 minutes, by the seed', () => {
      const seeds = span(0, 20_000).map(String);
      const gaps = seeds.map(gapOf);
      expect([Math.min(...gaps), Math.max(...gaps)]).toEqual([180_000, 720_000]);
      for (const wanted of [180_000, 720_000]) {
        const seed = seeds[gaps.indexOf(wanted)] as string;
        const at = sendAt('SE', null, '2027-02-03T09:00:00Z', seed);
        expect(at).toBe(iso(Date.parse('2027-02-03T09:00:00Z') + wanted));
      }
    });

    it.each([
      ['DE', '2027-02-03T09:00:00Z'],
      ['se', '2027-02-03T09:00:00Z'],
      ['toString', '2027-02-03T09:00:00Z'],
      ['SE', ''],
      ['SE', 'tomorrow'],
      ['SE', '2027-02-03'],
      ['SE', '2027-02-03T09:00:00'],
      ['SE', '2027-02-30T09:00:00Z'],
      ['SE', '2027-02-03T24:00:00Z'],
    ])('is null for %s after %j', (country, after) => {
      expect(sendAt(country, null, after, 's')).toBeNull();
    });

    it('reads an offset and answers in UTC', () => {
      expect(sendAt('SE', null, '2027-02-03T10:00:00+01:00', 's')).toBe(
        sendAt('SE', null, '2027-02-03T09:00:00Z', 's'),
      );
    });

    it(`lists holidays up to ${LAST_YEAR} and none after`, () => {
      expect(Object.keys(HOLIDAYS).sort()).toEqual([...COUNTRIES].sort());
      for (const years of Object.values(HOLIDAYS)) {
        expect(Object.keys(years).map(Number)).toEqual(span(2026, LAST_YEAR));
        for (const [year, list] of Object.entries(years)) {
          for (const day of list.split('|')) {
            expect(iso(Date.parse(`${year}-${day}`)).slice(5, 10)).toBe(day);
          }
        }
      }
      expect(opening('SE', `${LAST_YEAR + 1}-01-01T09:00:00Z`)).toBe('2030-01-01T09:00Z');
    });

    // Their official pages give the rule and not every date, so the dates are held against the rule.
    it('lists the holidays of Ireland and Canada by their rules', () => {
      const day = 86_400_000;
      const easter: Record<number, string> = { 2027: '03-28', 2028: '04-16', 2029: '04-01' };
      for (const [year, sunday] of Object.entries(easter)) {
        const on = (date: string) => Date.parse(`${year}-${date}`);
        /** The first Monday on or after a day. */
        const monday = (date: string) =>
          on(date) + ((8 - new Date(on(date)).getUTCDay()) % 7) * day;
        const list = (days: number[]) => days.map((at) => iso(at).slice(5, 10)).join('|');
        const ireland = [on('01-01'), monday('02-01'), on('03-17'), on(sunday) + day];
        ireland.push(monday('05-01'), monday('06-01'), monday('08-01'), monday('10-25'));
        // On 1 February itself when that is a Friday, which first happens in 2030.
        expect(new Date(on('02-01')).getUTCDay()).not.toBe(5);
        expect(HOLIDAYS.IE?.[year]).toBe(list([...ireland, on('12-25'), on('12-26')]));

        const canada = [on('01-01'), on(sunday) - 2 * day, monday('05-18'), on('07-01')];
        canada.push(monday('09-01'), on('09-30'), monday('10-08'), on('11-11'));
        const observed: number[] = [];
        for (let at of [...canada, on('12-25'), on('12-26')]) {
          // One on a weekend moves to the next working day that is free.
          while (new Date(at).getUTCDay() % 6 === 0 || observed.includes(at)) at += day;
          observed.push(at);
        }
        expect(HOLIDAYS.CA?.[year]).toBe(list(observed));
      }
    });

    // 5,000 calls in ten blocks, so that none comes near the time limit on a busy machine.
    it.each(span(1, 10))(
      'stays inside the hours in 500 seeded calls, and takes the first opening: block %i',
      (block) => {
        const { below, pick } = picker(mulberry32(3910 + block));
        const start = Date.parse('2026-12-24T00:00:00Z');
        const wrong: string[] = [];
        for (const call of span(1, 500)) {
          const [country, longitude, zones] = pick(PLACES);
          const after = start + below(3 * 365 * 24 * 3600) * 1000;
          const seed = `call-${block}-${call}`;
          const moment = after + gapOf(seed);
          const result = Date.parse(String(sendAt(country, longitude, iso(after), seed)));
          let good = result > after && inside(country, zones, result);
          if (result !== moment) {
            const opens = result - gapOf(seed);
            good &&= !inside(country, zones, moment) && opens > moment;
            good &&= inside(country, zones, opens) && !inside(country, zones, opens - 1000);
            // Every window is longer than an hour, so none hides between two of these steps.
            for (let at = moment; at < opens; at += 3_600_000) good &&= !inside(country, zones, at);
          }
          if (!good) wrong.push(`${country} ${longitude} ${iso(after)} ${seed}`);
        }
        expect(wrong).toEqual([]);
      },
    );

    it('spaces a chain of 100 letters by 3 to 12 minutes inside a day', () => {
      let at = '2027-03-24T12:00:00.000Z';
      const gaps: number[] = [];
      for (const letter of span(1, 100)) {
        const next = String(sendAt('SE', 18, at, `chain-${letter}`));
        expect(inside('SE', 'Europe/Stockholm', Date.parse(next))).toBe(true);
        if (next.slice(0, 10) === at.slice(0, 10)) gaps.push(Date.parse(next) - Date.parse(at));
        else expect(Date.parse(next)).toBeGreaterThan(Date.parse(at));
        at = next;
      }
      expect(gaps.length).toBeGreaterThan(90);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(180_000);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(720_000);
    });
  });
}
