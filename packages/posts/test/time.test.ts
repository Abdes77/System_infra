// @vitest-environment node
// Instants and days: what `src/time.ts` takes, what it refuses and that reading and writing agree.
import { describe, expect, it } from 'vitest';
import { instantOf, isDay, msOf } from '../src/time.ts';

describe('msOf and instantOf', () => {
  it('counts from 1970', () => {
    expect(msOf('1970-01-02T00:00:00.000Z')).toBe(86_400_000);
    expect(msOf('1969-12-31T23:59:59.999Z')).toBe(-1);
    expect(instantOf(0)).toBe('1970-01-01T00:00:00.000Z');
  });

  it('takes a text without milliseconds', () => {
    expect(msOf('1970-01-01T00:00:01Z')).toBe(1000);
  });

  it.each([
    '0000-01-01T00:00:00.000Z',
    '2000-02-29T12:00:00.000Z',
    '2028-02-29T23:59:59.999Z',
    '2027-01-04T08:00:00.001Z',
    '9999-12-31T23:59:59.999Z',
  ])('writes %s as it was read', (text) => {
    expect(instantOf(msOf(text))).toBe(text);
  });

  it.each([
    ['29 February of a common year', '2027-02-29T00:00:00Z'],
    ['29 February of 2100', '2100-02-29T00:00:00Z'],
    ['30 February', '2028-02-30T00:00:00Z'],
    ['31 April', '2027-04-31T00:00:00Z'],
    ['month 13', '2027-13-01T00:00:00Z'],
    ['month 0', '2027-00-01T00:00:00Z'],
    ['24:00', '2027-01-01T24:00:00Z'],
    ['minute 60', '2027-01-01T00:60:00Z'],
    ['second 60', '2027-01-01T23:59:60Z'],
    ['an offset', '2027-01-01T00:00:00+01:00'],
    ['the offset zero', '2027-01-01T00:00:00+00:00'],
    ['no Z', '2027-01-01T00:00:00'],
    ['a small z', '2027-01-01T00:00:00z'],
    ['a day alone', '2027-01-01'],
    ['no seconds', '2027-01-01T00:00Z'],
    ['one digit of milliseconds', '2027-01-01T00:00:00.1Z'],
    ['six digits', '2027-01-01T00:00:00.000000Z'],
    ['a space for T', '2027-01-01 00:00:00Z'],
    ['a space before', ' 2027-01-01T00:00:00Z'],
    ['a line end after', '2027-01-01T00:00:00Z\n'],
    ['half a text', '2027-01-01T00:'],
    ['nothing', ''],
  ])('refuses %s', (_name, text) => {
    expect(() => msOf(text)).toThrow(TypeError);
  });

  it.each([undefined, null, 0, {}])('refuses %j, which is no text', (value) => {
    expect(() => msOf(value as string)).toThrow(TypeError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1e15, 1e15])('writes no instant for %d', (ms) => {
    expect(() => instantOf(ms)).toThrow(TypeError);
  });
});

describe('isDay', () => {
  it.each(['2027-01-01', '2028-02-29', '2000-02-29', '2027-12-31'])('takes %s', (text) => {
    expect(isDay(text)).toBe(true);
  });

  it.each([
    '2027-02-29',
    '2100-02-29',
    '2027-04-31',
    '2027-1-1',
    '2027-01',
    '2027-01-01T00:00:00Z',
    '2027-01-01 ',
    '',
  ])('refuses %j', (text) => {
    expect(isDay(text)).toBe(false);
  });

  it('refuses what is no text', () => {
    expect(isDay(undefined as unknown as string)).toBe(false);
  });
});
