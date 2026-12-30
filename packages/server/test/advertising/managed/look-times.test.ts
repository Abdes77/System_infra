// When a doubtful call is read back (Q41.1224, Q41.1242).
import { describe, expect, it } from 'vitest';
import {
  instant,
  millis,
  millisOrNaN,
  nextLookAt,
} from '../../../src/advertising/managed/look-times.ts';

const SENT = Date.parse('2026-12-01T10:00:00.000Z');
const at = (minutes: number) => new Date(SENT + minutes * 60_000).toISOString();
const next = (nowMinutes: number, pausedHours = 0) =>
  nextLookAt({ sentAt: at(0), now: at(nowMinutes), pausedSeconds: pausedHours * 3600 });

const H = 60;

describe('the planned looks', () => {
  it.each([
    [0, 5],
    [5, 15],
    [15, H],
    [H, 6 * H],
    [6 * H, 24 * H],
    [24 * H, 48 * H],
    [48 * H, 72 * H],
  ])('after %i minutes comes the one at %i', (now, look) => {
    expect(next(now)).toBe(at(look));
  });

  it('a late look is followed by the next one that is still to come', () => {
    expect(next(40)).toBe(at(H));
    expect(next(30 * H)).toBe(at(48 * H));
    expect(next(10 * 24 * H + 1)).toBe(at(11 * 24 * H));
  });

  it.each([
    // [minutes since sentAt, the next look], with 48 hours of pause
    [0, 48 * H + 5],
    [20 * H, 48 * H + 5],
    [48 * H + 5, 48 * H + 15],
    [49 * H, 54 * H],
    [54 * H, 72 * H],
    [72 * H, 96 * H],
  ])('a pause of 48 hours moves every look: at %i comes %i', (now, look) => {
    expect(next(now, 48)).toBe(at(look));
  });

  it('refuses what is no instant and a pause below 0', () => {
    expect(() => nextLookAt({ sentAt: '', now: at(0), pausedSeconds: 0 })).toThrow(RangeError);
    expect(() => next(0, -1)).toThrow(RangeError);
  });
});

describe('an instant', () => {
  it('is an ISO 8601 text in UTC, and is kept in whole milliseconds', () => {
    expect(instant('2026-12-01T10:00:00Z')).toBe('2026-12-01T10:00:00.000Z');
    expect(millis('2026-12-01T10:00:00.123456Z')).toBe(SENT + 123);
    expect(millisOrNaN('2026-12-01T10:00:00.000Z')).toBe(SENT);
  });

  // The first two would be read in the zone of the machine.
  it.each([
    '2026-12-01T10:00:00',
    '2026-12-01 10:00',
    '2026-12-01',
    '2026-12-01T10:00:00+01:00',
    '2026-13-01T10:00:00Z',
    '',
  ])('is not %j', (text) => {
    expect(() => millis(text)).toThrow(RangeError);
    expect(() => instant(text)).toThrow(RangeError);
    expect(millisOrNaN(text)).toBeNaN();
  });
});

describe('a day or an hour that does not exist', () => {
  it.each([
    '2027-02-30T00:00:00Z',
    '2027-02-29T00:00:00Z',
    '2027-13-01T00:00:00Z',
    '2027-04-31T12:00:00.000Z',
    '2100-02-29T00:00:00Z',
    '2027-02-00T00:00:00Z',
    '2027-02-01T24:00:00Z',
    '2027-12-31T24:00:00.000Z',
  ])('is not read: %j', (text) => {
    expect(() => millis(text)).toThrow(RangeError);
    expect(() => instant(text)).toThrow(RangeError);
    expect(millisOrNaN(text)).toBeNaN();
  });

  it.each([
    ['2028-02-29T00:00:00Z', '2028-02-29T00:00:00.000Z'],
    ['2000-02-29T23:59:59Z', '2000-02-29T23:59:59.000Z'],
    ['2027-12-31T23:59:59.9Z', '2027-12-31T23:59:59.900Z'],
    ['2027-12-31T23:59:59.999Z', '2027-12-31T23:59:59.999Z'],
    ['2027-12-31T23:59:59.999999Z', '2027-12-31T23:59:59.999Z'],
  ])('a real one is read as before: %j', (text, stored) => {
    expect(millis(text)).toBe(Date.parse(stored));
    expect(millisOrNaN(text)).toBe(Date.parse(stored));
    expect(instant(text)).toBe(stored);
  });
});
