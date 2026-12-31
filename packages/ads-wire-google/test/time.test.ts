import { describe, expect, it } from 'vitest';
import {
  checkDay,
  dayEnd,
  dayStart,
  daysBetween,
  localText,
  utcOf,
  utcReader,
} from '../src/time.ts';

const NEW_YORK = 'America/New_York';
const STOCKHOLM = 'Europe/Stockholm';
const KOLKATA = 'Asia/Kolkata';

describe('days', () => {
  it.each(['2026-01-01', '2028-02-29', '2000-02-29', '0001-01-01', '9999-12-31'])(
    'takes %s',
    (day) => {
      expect(checkDay(day, 'startDay')).toBe(day);
    },
  );

  it.each([
    '2027-02-29',
    '1900-02-29',
    '2026-02-30',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '0000-01-01',
    '2026-1-1',
    '20260101',
    '2026-01-01 ',
    '2026-01-01\n',
    '+002026-01-01',
    '',
  ])('refuses %j', (day) => {
    expect(() => checkDay(day, 'endDay')).toThrow(new TypeError('endDay is not a day YYYY-MM-DD'));
    expect(() => dayStart(day)).toThrow(TypeError);
    expect(() => dayEnd(day)).toThrow(TypeError);
  });

  it('start and end', () => {
    expect(dayStart('2027-01-05')).toBe('2027-01-05 00:00:00');
    expect(dayEnd('2028-02-29')).toBe('2028-02-29 23:59:59');
  });

  it('counts days, also over a leap day and a change of the clock', () => {
    expect(daysBetween('2026-05-05', '2026-05-05')).toBe(0);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2027-02-28', '2027-03-01')).toBe(1);
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-01-02', '2026-01-01')).toBe(-1);
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
    expect(() => daysBetween('x', '2026-01-01')).toThrow(
      new TypeError('from is not a day YYYY-MM-DD'),
    );
    expect(() => daysBetween('2026-01-01', 'x')).toThrow(
      new TypeError('to is not a day YYYY-MM-DD'),
    );
  });
});

describe('localText', () => {
  it.each([
    ['2026-03-08T06:59:59Z', NEW_YORK, '2026-03-08 01:59:59'],
    ['2026-03-08T07:00:00Z', NEW_YORK, '2026-03-08 03:00:00'],
    ['2026-11-01T05:30:00Z', NEW_YORK, '2026-11-01 01:30:00'],
    ['2026-11-01T06:30:00Z', NEW_YORK, '2026-11-01 01:30:00'],
    ['2026-03-29T00:59:59Z', STOCKHOLM, '2026-03-29 01:59:59'],
    ['2026-03-29T01:00:00Z', STOCKHOLM, '2026-03-29 03:00:00'],
    ['2026-10-25T01:00:00Z', STOCKHOLM, '2026-10-25 02:00:00'],
    ['2026-01-01T00:00:00.999Z', KOLKATA, '2026-01-01 05:30:00'],
    ['2026-01-01T00:00:00+01:00', 'UTC', '2025-12-31 23:00:00'],
    ['2028-02-28T23:00:00Z', STOCKHOLM, '2028-02-29 00:00:00'],
  ])('%s in %s is %s', (instant, zone, text) => {
    expect(localText(instant, zone)).toBe(text);
  });

  it.each([
    '2026-01-01',
    '2026-01-01T00:00:00',
    '2026-01-01 00:00:00Z',
    '2026-02-30T00:00:00Z',
    '2026-01-01T24:00:00Z',
    '2026-01-01T00:60:00Z',
    '2026-01-01T00:00:00+25:00',
    'now',
    '',
  ])('refuses the instant %j', (instant) => {
    expect(() => localText(instant, 'UTC')).toThrow(TypeError);
  });

  it.each(['', 'Mars/Olympus', '+01:00', 'America/New_York; x'])('refuses the zone %j', (zone) => {
    for (const run of [
      () => localText('2026-01-01T00:00:00Z', zone),
      () => utcOf('2026-01-01 00:00:00', zone),
    ]) {
      expect(run).toThrow(new TypeError('timeZone is not a known time zone'));
    }
  });

  it('stays inside the years it can write', () => {
    expect(() => localText('0001-01-01T00:00:00Z', NEW_YORK)).toThrow(TypeError);
    expect(() => localText('9999-12-31T23:00:00Z', KOLKATA)).toThrow(TypeError);
  });
});

describe('utcOf', () => {
  it('uses the offset of the text, whatever the zone', () => {
    expect(utcOf('2026-01-01 12:32:45-08:00', STOCKHOLM)).toBe('2026-01-01T20:32:45.000Z');
    expect(utcOf('2026-01-01 12:32:45+05:30', NEW_YORK)).toBe('2026-01-01T07:02:45.000Z');
    expect(utcOf('2026-01-01 12:32:45Z', NEW_YORK)).toBe('2026-01-01T12:32:45.000Z');
    // A time the zone skips is a time of its offset all the same.
    expect(utcOf('2026-03-08 02:30:00-08:00', NEW_YORK)).toBe('2026-03-08T10:30:00.000Z');
  });

  it.each([
    // spring: 02:00 to 03:00 does not exist
    [NEW_YORK, '2026-03-08 01:59:59', '2026-03-08T06:59:59.000Z'],
    [NEW_YORK, '2026-03-08 02:00:00', '2026-03-08T07:00:00.000Z'],
    [NEW_YORK, '2026-03-08 02:30:00', '2026-03-08T07:00:00.000Z'],
    [NEW_YORK, '2026-03-08 02:59:59', '2026-03-08T07:00:00.000Z'],
    [NEW_YORK, '2026-03-08 03:00:00', '2026-03-08T07:00:00.000Z'],
    [NEW_YORK, '2026-03-08 03:00:01', '2026-03-08T07:00:01.000Z'],
    // autumn: 01:00 to 02:00 comes twice, the earlier instant counts
    [NEW_YORK, '2026-11-01 00:59:59', '2026-11-01T04:59:59.000Z'],
    [NEW_YORK, '2026-11-01 01:00:00', '2026-11-01T05:00:00.000Z'],
    [NEW_YORK, '2026-11-01 01:30:00', '2026-11-01T05:30:00.000Z'],
    [NEW_YORK, '2026-11-01 01:59:59', '2026-11-01T05:59:59.000Z'],
    [NEW_YORK, '2026-11-01 02:00:00', '2026-11-01T07:00:00.000Z'],
    [STOCKHOLM, '2026-03-29 01:59:59', '2026-03-29T00:59:59.000Z'],
    [STOCKHOLM, '2026-03-29 02:30:00', '2026-03-29T01:00:00.000Z'],
    [STOCKHOLM, '2026-03-29 03:00:00', '2026-03-29T01:00:00.000Z'],
    [STOCKHOLM, '2026-10-25 02:30:00', '2026-10-25T00:30:00.000Z'],
    [STOCKHOLM, '2026-10-25 03:00:00', '2026-10-25T02:00:00.000Z'],
    [KOLKATA, '2026-01-01 05:30:00', '2026-01-01T00:00:00.000Z'],
    [KOLKATA, '2028-02-29 00:00:00', '2028-02-28T18:30:00.000Z'],
    // a zone that left out a whole day
    ['Pacific/Apia', '2011-12-30 12:00:00', '2011-12-30T10:00:00.000Z'],
    // the widest offsets on both sides of the date line
    ['Pacific/Kiritimati', '2026-01-01 00:00:00', '2025-12-31T10:00:00.000Z'],
    ['Etc/GMT+12', '2026-01-01 23:00:00', '2026-01-02T11:00:00.000Z'],
    // the first and the last day that can be written
    ['UTC', '0001-01-01 00:00:00', '0001-01-01T00:00:00.000Z'],
    [KOLKATA, '9999-12-31 23:59:59', '9999-12-31T18:29:59.000Z'],
    ['UTC', '2026-01-01 00:00:00.123456', '2026-01-01T00:00:00.123Z'],
    [NEW_YORK, '2026-01-01 00:00:00.5', '2026-01-01T05:00:00.500Z'],
  ])('reads in %s the time %s', (zone, text, utc) => {
    expect(utcOf(text, zone)).toBe(utc);
  });

  it('gives back the wall time of every quarter of an hour around the changes', () => {
    for (const [zone, day] of [
      [NEW_YORK, '2026-03-08'],
      [NEW_YORK, '2026-11-01'],
      [STOCKHOLM, '2026-03-29'],
      [STOCKHOLM, '2026-10-25'],
      [KOLKATA, '2026-03-29'],
    ] as const) {
      const start = Date.parse(`${day}T00:00:00Z`) - 86_400_000;
      for (let step = 0; step < 3 * 96; step += 1) {
        const instant = new Date(start + step * 900_000).toISOString();
        const text = localText(instant, zone);
        expect(localText(utcOf(text, zone), zone)).toBe(text);
      }
    }
  });

  it('reads many times with one reader, also when a change falls inside an hour of UTC', () => {
    // Lord Howe Island changes at 15:30 and 15:00 UTC, by half an hour; New York left its own sun
    // time at 17:00 UTC, by 3 minutes and 58 seconds.
    for (const [zone, day] of [
      ['Australia/Lord_Howe', '2026-10-03'],
      ['Australia/Lord_Howe', '2026-04-04'],
      [NEW_YORK, '1883-11-18'],
      [NEW_YORK, '2026-11-01'],
    ] as const) {
      const read = utcReader(zone);
      const start = Date.parse(`${day}T12:00:00Z`);
      for (let step = 0; step < 480; step += 1) {
        const text = localText(new Date(start + step * 61_000).toISOString(), zone);
        expect(localText(read(text), zone)).toBe(text);
      }
    }
    const read = utcReader('Australia/Lord_Howe');
    expect(read('2026-10-04 01:59:59')).toBe('2026-10-03T15:29:59.000Z');
    expect(read('2026-10-04 02:10:00')).toBe('2026-10-03T15:30:00.000Z');
    expect(read('2026-10-04 02:30:00')).toBe('2026-10-03T15:30:00.000Z');
  });

  it.each([
    '2026-01-01',
    '2026-01-01T12:00:00Z',
    '2026-02-30 12:00:00',
    '2026-01-01 24:00:00',
    '2026-01-01 12:00',
    '2026-01-01 12:00:00 +01:00',
    '2026-01-01 12:00:00+15:00',
    '2026-01-01 12:00:00+01:60',
    '2026-01-01 12:00:00+0100',
    '0001-01-01 00:00:00+01:00',
    '9999-12-31 23:00:00-02:00',
    '',
  ])('refuses %j and does not quote it', (text) => {
    expect(() => utcOf(text, 'UTC')).toThrow(TypeError);
    if (text !== '') expect(() => utcOf(text, 'UTC')).not.toThrow(text);
  });
});
