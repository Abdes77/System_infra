import { describe, expect, it } from 'vitest';
import { checkDay, dayEnd, dayStart, futureEnd, localDay, readInstant } from '../src/time.ts';
import timezones from '../src/vendor/timezones.json' with { type: 'json' };

const NEW_YORK = 'America/New_York';
const LONDON = 'Europe/London';
const SANTIAGO = 'America/Santiago';

const nextDay = (day: string): string =>
  new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

describe('the edges of a day', () => {
  it.each([
    // An ordinary day, then the two days on which the clock changes.
    [NEW_YORK, '2027-01-31', '00:00:00-0500', '23:59:59-0500', 24],
    [NEW_YORK, '2027-03-14', '00:00:00-0500', '23:59:59-0400', 23],
    [NEW_YORK, '2027-11-07', '00:00:00-0400', '23:59:59-0500', 25],
    [LONDON, '2027-03-28', '00:00:00+0000', '23:59:59+0100', 23],
    [LONDON, '2027-10-31', '00:00:00+0100', '23:59:59+0000', 25],
    // At 24:00 on Saturday 3 April the clock goes back to 23:00: 23:59:59 comes twice.
    [SANTIAGO, '2027-04-03', '00:00:00-0300', '23:59:59-0400', 25],
    [SANTIAGO, '2027-04-04', '00:00:00-0400', '23:59:59-0400', 24],
    // At 24:00 on Saturday 4 September it goes on to 01:00: the Sunday has no 00:00.
    [SANTIAGO, '2027-09-04', '00:00:00-0400', '23:59:59-0400', 24],
    [SANTIAGO, '2027-09-05', '01:00:00-0300', '23:59:59-0300', 23],
    // Here it is the evening before that loses its last hour.
    ['America/Nuuk', '2027-03-27', '00:00:00-0200', '22:59:59-0200', 23],
    // Offsets that are no whole hour, and the farthest ones.
    ['Asia/Kathmandu', '2027-01-31', '00:00:00+0545', '23:59:59+0545', 24],
    ['America/St_Johns', '2027-01-31', '00:00:00-0330', '23:59:59-0330', 24],
    ['Pacific/Kiritimati', '2027-01-31', '00:00:00+1400', '23:59:59+1400', 24],
    ['Pacific/Pago_Pago', '2027-01-31', '00:00:00-1100', '23:59:59-1100', 24],
  ])('time-dst: %s, %s runs from %s to %s, %i hours', (zone, day, start, end, hours) => {
    expect(dayStart(day, zone)).toBe(`${day}T${start}`);
    expect(dayEnd(day, zone)).toBe(`${day}T${end}`);
    const seconds = (readInstant(dayEnd(day, zone)) - readInstant(dayStart(day, zone))) / 1000;
    expect(seconds + 1).toBe(hours * 3600);
  });

  it('time-dst: in every zone of the table a day begins one second after the day before ends', () => {
    const days = ['2027-02-28', '2027-03-27', '2027-03-28', '2027-10-30', '2027-10-31'];
    for (const zone of Object.keys(timezones.entries)) {
      for (const day of days) {
        const start = readInstant(dayStart(day, zone));
        const end = readInstant(dayEnd(day, zone));
        expect(localDay(new Date(start).toISOString(), zone), `${zone} ${day}`).toBe(day);
        expect(localDay(new Date(end).toISOString(), zone), `${zone} ${day}`).toBe(day);
        expect(readInstant(dayStart(nextDay(day), zone)), `${zone} ${day}`).toBe(end + 1000);
      }
    }
  });

  it('time-dst: a day the zone left out throws, its neighbours do not', () => {
    expect(() => dayStart('2011-12-30', 'Pacific/Apia')).toThrow(TypeError);
    expect(() => dayEnd('2011-12-30', 'Pacific/Apia')).toThrow(TypeError);
    expect(dayEnd('2011-12-29', 'Pacific/Apia')).toBe('2011-12-29T23:59:59-1000');
    expect(dayStart('2011-12-31', 'Pacific/Apia')).toBe('2011-12-31T00:00:00+1400');
  });

  it('time-dst: an offset with seconds cannot be written and throws', () => {
    expect(() => dayStart('1880-01-01', NEW_YORK)).toThrow(TypeError);
  });

  it.each(['', 'Mars/Olympus', 'TZ_UNKNOWN', undefined, null])(
    'time-dst: the zone %j is unknown and throws',
    (name) => {
      const zone = name as string;
      expect(() => dayStart('2027-01-31', zone)).toThrow(TypeError);
      expect(() => dayEnd('2027-01-31', zone)).toThrow(TypeError);
      expect(() => localDay('2027-01-31T12:00:00Z', zone)).toThrow(TypeError);
    },
  );
});

describe('reading an instant', () => {
  it.each([
    '2026-12-20T08:49:14+0000',
    '2026-12-20T08:49:14+00:00',
    '2026-12-20T08:49:14Z',
    '2026-12-20T08:49:14.000Z',
    '2026-12-20T03:49:14-0500',
    '2026-12-20T14:34:14+0545',
  ])('time-dst: %s is read', (text) => {
    expect(readInstant(text)).toBe(Date.UTC(2026, 11, 20, 8, 49, 14));
  });

  it("time-dst: Meta's +0000 form falls on the day of the zone, on both sides of a clock change", () => {
    expect(localDay('2027-03-14T04:59:59+0000', NEW_YORK)).toBe('2027-03-13');
    expect(localDay('2027-03-14T05:00:00+0000', NEW_YORK)).toBe('2027-03-14');
    expect(localDay('2027-03-15T03:59:59+0000', NEW_YORK)).toBe('2027-03-14');
    expect(localDay('2027-03-15T04:00:00+0000', NEW_YORK)).toBe('2027-03-15');
    expect(localDay('2027-01-31T23:59:59-0500', NEW_YORK)).toBe('2027-01-31');
  });

  it.each([
    ...[
      '',
      '0',
      '2026-12-20',
      '2026-12-20T08:49:14',
      '1797756554',
      'Sun, 20 Dec 2026 08:49:14 GMT',
    ],
    ...['2026-02-30T08:49:14+0000', '2026-13-01T08:49:14Z', '2026-12-20T25:00:00Z'],
    ...['2026-12-20T08:60:00Z', '2026-12-20T08:49:14+9900', '2026-12-20T08:49:14Z ', undefined],
  ])('time-bad-day: the instant %j throws', (text) => {
    expect(() => readInstant(text as string)).toThrow(TypeError);
    expect(() => localDay(text as string, NEW_YORK)).toThrow(TypeError);
  });
});

describe('today, by the now that is handed in', () => {
  it.each([
    // Midnight in New York is 05:00 UTC in winter; in Tokyo it is 15:00 UTC of the day before.
    ['2026-12-22T04:59:59.999Z', NEW_YORK, '2026-12-21'],
    ['2026-12-22T05:00:00.000Z', NEW_YORK, '2026-12-22'],
    ['2026-12-22T14:59:59.999Z', 'Asia/Tokyo', '2026-12-22'],
    ['2026-12-22T15:00:00.000Z', 'Asia/Tokyo', '2026-12-23'],
  ])(
    'time-start: at %s in %s it is %s: that day has begun, the next has not',
    (now, zone, today) => {
      expect(localDay(now, zone)).toBe(today);
      expect(readInstant(dayStart(today, zone))).toBeLessThanOrEqual(readInstant(now));
      const tomorrow = nextDay(today);
      expect(tomorrow > localDay(now, zone)).toBe(true);
      expect(readInstant(dayStart(tomorrow, zone))).toBeGreaterThan(readInstant(now));
    },
  );

  it('time-start: an end today is still to come until its last second, by the day of the zone', () => {
    const end = '2026-12-22T23:59:59-0500';
    expect(futureEnd('2026-12-22', NEW_YORK, '2026-12-22T12:00:00.000Z')).toBe(end);
    // In UTC it is the 23rd already.
    expect(futureEnd('2026-12-22', NEW_YORK, '2026-12-23T04:59:58.999Z')).toBe(end);
    for (const now of ['2026-12-23T04:59:59.000Z', '2026-12-23T05:00:00.000Z']) {
      expect(() => futureEnd('2026-12-22', NEW_YORK, now)).toThrow(TypeError);
    }
  });
});

describe('days that are none', () => {
  const NOW = '2026-12-22T12:00:00.000Z';

  it.each([
    ...['', ' ', '0', '2027-02-30', '2027-02-29', '2027-13-01', '2027-00-10', '2027-04-31'],
    ...['2027-01-00', '2027-1-5', '20270105', '2027-01-05T00:00:00Z', '2027-01-05\n'],
    ...['05/01/2027', undefined, null, 20270105],
  ])('time-bad-day: %j throws', (text) => {
    const day = text as string;
    expect(() => checkDay(day)).toThrow(TypeError);
    expect(() => dayStart(day, NEW_YORK)).toThrow(TypeError);
    expect(() => dayEnd(day, NEW_YORK)).toThrow(TypeError);
    expect(() => futureEnd(day, NEW_YORK, NOW)).toThrow(TypeError);
  });

  it('time-bad-day: a real day passes, 29 February of a leap year too', () => {
    for (const day of ['2027-01-31', '2028-02-29', '2027-12-31']) {
      expect(() => checkDay(day)).not.toThrow();
    }
  });

  it('time-bad-day: a past end throws, and so does an end without a readable now', () => {
    expect(() => futureEnd('2026-12-21', NEW_YORK, NOW)).toThrow(TypeError);
    expect(() => futureEnd('1970-01-01', NEW_YORK, NOW)).toThrow(TypeError);
    expect(() => futureEnd('2027-01-31', NEW_YORK, '')).toThrow(TypeError);
  });
});
