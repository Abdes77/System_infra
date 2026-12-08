// `pickRate` and `isStale` case by case (design part 14, D8; spec Q14.5).
import { describe, expect, it } from 'vitest';
import { isStale, pickRate, type RateCandidate } from '../src/index.ts';

function cand(
  day: string,
  source: 'manual' | 'ecb',
  reversed: boolean,
  rate = '1.5',
): RateCandidate {
  return { rate, day, source, reversed };
}

describe('pickRate', () => {
  it('gives null without a candidate', () => {
    expect(pickRate([], '2026-03-10')).toBeNull();
  });

  it('gives null when every candidate is after the day', () => {
    const list = [cand('2026-03-11', 'manual', false), cand('2027-01-01', 'ecb', false)];
    expect(pickRate(list, '2026-03-10')).toBeNull();
  });

  it('takes the candidate on the day over one before', () => {
    const before = cand('2026-03-09', 'manual', false, '1.1');
    const on = cand('2026-03-10', 'ecb', false, '1.2');
    expect(pickRate([before, on], '2026-03-10')).toBe(on);
    expect(pickRate([on, before], '2026-03-10')).toBe(on);
  });

  it('takes the latest of three days not after the day', () => {
    const a = cand('2026-03-01', 'manual', false, '1.1');
    const b = cand('2026-03-08', 'ecb', false, '1.2');
    const c = cand('2026-03-05', 'manual', true, '1.3');
    const after = cand('2026-03-12', 'manual', false, '9');
    expect(pickRate([a, b, c, after], '2026-03-10')).toBe(b);
    expect(pickRate([after, c, b, a], '2026-03-10')).toBe(b);
  });

  it('prefers manual over ecb on the same day', () => {
    const manual = cand('2026-03-10', 'manual', false, '1.1');
    const ecb = cand('2026-03-10', 'ecb', false, '1.2');
    expect(pickRate([ecb, manual], '2026-03-10')).toBe(manual);
    expect(pickRate([manual, ecb], '2026-03-10')).toBe(manual);
  });

  it('prefers direct over reversed on the same day', () => {
    const direct = cand('2026-03-10', 'manual', false, '1.1');
    const reversed = cand('2026-03-10', 'manual', true, '1.2');
    expect(pickRate([reversed, direct], '2026-03-10')).toBe(direct);
    expect(pickRate([direct, reversed], '2026-03-10')).toBe(direct);
  });

  it('prefers a manual reversed rate over an ecb direct one on the same day', () => {
    const ecbDirect = cand('2026-03-10', 'ecb', false, '1.1');
    const manualReversed = cand('2026-03-10', 'manual', true, '1.2');
    expect(pickRate([ecbDirect, manualReversed], '2026-03-10')).toBe(manualReversed);
    expect(pickRate([manualReversed, ecbDirect], '2026-03-10')).toBe(manualReversed);
  });

  it('prefers a later ecb day over an earlier manual one', () => {
    const manual = cand('2026-03-01', 'manual', false);
    const ecb = cand('2026-03-09', 'ecb', false);
    expect(pickRate([manual, ecb], '2026-03-10')).toBe(ecb);
  });

  it('takes the earlier one in the array of two equal candidates', () => {
    const first = cand('2026-03-10', 'manual', false, '1.1');
    const second = cand('2026-03-10', 'manual', false, '1.2');
    expect(pickRate([first, second], '2026-03-10')).toBe(first);
    expect(pickRate([second, first], '2026-03-10')).toBe(second);
  });

  it('does not change the array or the candidates', () => {
    const list = [
      cand('2026-03-01', 'ecb', true, '1.1'),
      cand('2026-03-10', 'manual', false, '1.2'),
      cand('2026-03-12', 'manual', false, '1.3'),
    ];
    const copy = structuredClone(list);
    const frozen = Object.freeze([...list.map((c) => Object.freeze(c))]);
    pickRate(frozen, '2026-03-10');
    expect(list).toEqual(copy);
    expect(list).toHaveLength(3);
  });
});

describe('isStale', () => {
  it('is false at 0 days', () => {
    expect(isStale('2026-03-10', '2026-03-10')).toBe(false);
  });

  it('is false at 7 days', () => {
    expect(isStale('2026-03-03', '2026-03-10')).toBe(false);
  });

  it('is true at 8 days', () => {
    expect(isStale('2026-03-02', '2026-03-10')).toBe(true);
  });

  it('counts across a month end (7 days false, 8 days true)', () => {
    expect(isStale('2026-01-28', '2026-02-04')).toBe(false);
    expect(isStale('2026-01-27', '2026-02-04')).toBe(true);
  });

  it('counts across a year end (7 days false, 8 days true)', () => {
    expect(isStale('2025-12-27', '2026-01-03')).toBe(false);
    expect(isStale('2025-12-26', '2026-01-03')).toBe(true);
  });

  it('counts 29 February 2028 as a day (7 days false, 8 days true)', () => {
    // 2028-02-25 to 2028-03-03: 25, 26, 27, 28, 29, 1, 2, 3 is 7 steps because 29 February exists.
    expect(isStale('2028-02-25', '2028-03-03')).toBe(false);
    expect(isStale('2028-02-24', '2028-03-03')).toBe(true);
    // Without a leap day 2027-02-25 to 2027-03-03 is only 6 days.
    expect(isStale('2027-02-24', '2027-03-03')).toBe(false);
  });

  it('is false when the rate day is after the asked day', () => {
    expect(isStale('2026-03-12', '2026-03-10')).toBe(false);
  });

  it('counts days of a year below 100 as written', () => {
    // Year 0050 is not read as 1950: 0050-01-01 to 0050-01-09 is 8 days, 0050-01-02 is 7.
    expect(isStale('0050-01-01', '0050-01-09')).toBe(true);
    expect(isStale('0050-01-02', '0050-01-09')).toBe(false);
  });

  it('refuses a text that is not a real day', () => {
    expect(() => isStale('2026-02-30', '2026-03-10')).toThrow(RangeError);
    expect(() => isStale('2026-03-10', 'x')).toThrow(RangeError);
  });
});
