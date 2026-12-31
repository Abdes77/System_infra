// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { daysBetween, isDay, UnitRefusal } from '../src/index.ts';

describe('isDay', () => {
  it.each([
    '2026-01-01',
    '2026-12-31',
    '2026-04-30',
    '2024-02-29',
    '2000-02-29',
    '0096-02-29',
    '0001-01-01',
    '9999-12-31',
  ])('takes %s', (text) => {
    expect(isDay(text)).toBe(true);
  });

  it.each([
    '2026-02-30',
    '2024-02-30',
    '2026-02-29',
    '1900-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '2026-01-32',
    '2026-12-32',
    '2026-1-05',
    '26-01-05',
    '2026-01-05T00:00:00Z',
    ' 2026-01-05',
    '2026/01/05',
    '',
  ])('refuses %j', (text) => {
    expect(isDay(text)).toBe(false);
  });
});

describe('daysBetween', () => {
  it.each([
    ['2026-03-01', '2026-03-01', 0],
    ['2026-03-01', '2026-03-02', 1],
    ['2026-03-02', '2026-03-01', -1],
    ['2026-02-28', '2026-03-01', 1],
    ['2024-02-28', '2024-03-01', 2],
    ['2026-01-01', '2027-01-01', 365],
    // Over the change of clocks, and over the years `Date.UTC` would read as 1900 and later.
    ['2026-03-28', '2026-03-30', 2],
    ['0099-12-31', '0100-01-01', 1],
  ])('%s to %s is %i', (from, to, days) => {
    expect(daysBetween(from, to)).toBe(days);
  });

  it.each([
    ['2026-02-30', '2026-03-01'],
    ['2026-03-01', 'tomorrow'],
  ])('refuses %s to %s', (from, to) => {
    expect(() => daysBetween(from, to)).toThrow(new UnitRefusal('day_invalid'));
  });
});
