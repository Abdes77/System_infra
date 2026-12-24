// The arithmetic of the report (Q41.1186, step TADSS25b), as tables of amounts worked out by hand.
import { describe, expect, it } from 'vitest';
import {
  adsExceed,
  type Counts,
  costOf,
  countsOf,
  feeOf,
  lessPart,
  numberOf,
  plus,
  wholeDay,
  wholeLeads,
} from '../../../src/advertising/report/math.ts';

const MOST = Number.MAX_SAFE_INTEGER;
const counts = (spend: number, impressions = 0, clicks = 0, leads = 0): Counts =>
  countsOf({
    spend: `${spend}`,
    impressions: `${impressions}`,
    clicks: `${clicks}`,
    leads: `${leads}`,
  });

describe('the fee', () => {
  it.each([
    // [spent, basis points, fee]; the unit is the smallest of the currency, whatever its digits.
    [10_000, 1_250, 1_250], // 100.00 USD
    [100, 1_250, 13], // 12.5 yen: half away from zero
    [99, 1_250, 12], // 12.375 yen
    [1_234_567, 1_250, 154_321], // 1,234.567 KWD: 154,320.875
    [4, 1_250, 1], // 0.5
    [3, 1_250, 0], // 0.375
    [0, 1_250, 0],
    [5_000, 0, 0],
    [MOST, 10_000, MOST],
  ])('%i at %i basis points is %i', (spend, bp, fee) => {
    expect(feeOf(BigInt(spend), bp)).toBe(fee);
  });

  it('of rows may differ from the fee of their sum: each row is rounded', () => {
    expect(feeOf(4n, 1_250) + feeOf(4n, 1_250)).toBe(2);
    expect(feeOf(8n, 1_250)).toBe(1);
  });

  it.each([-1, 0.5, Number.NaN, 2 ** 53])('refuses %d basis points', (bp) => {
    expect(() => feeOf(100n, bp)).toThrow(RangeError);
  });

  it('refuses spending below 0 and a fee that is no safe integer', () => {
    expect(() => feeOf(-100n, 1_250)).toThrow(RangeError);
    expect(() => feeOf(BigInt(MOST), 10_001)).toThrow(RangeError);
  });
});

describe('the cost of one', () => {
  it.each([
    [1_000, 3, 333],
    [1_001, 2, 501], // 500.5
    [2, 3, 1],
    [1, 3, 0],
    [0, 7, 0],
    [1_000, 0, null],
    [0, 0, null],
    [MOST, 1, MOST],
  ])('%i for %i is %s', (spend, count, cost) => {
    expect(costOf(BigInt(spend), count)).toBe(cost);
  });

  it.each([-1, 0.5, Number.NaN, 2 ** 53])('refuses a count of %d', (count) => {
    expect(() => costOf(100n, count)).toThrow(RangeError);
  });

  it('refuses spending below 0', () => {
    expect(() => costOf(-3n, 2)).toThrow(RangeError);
  });
});

describe('sums', () => {
  it.each([
    [14_999n, 1],
    [15_000n, 2],
    [4_999n, 0],
    [5_000n, 1],
    [0n, 0],
  ])('%s ten-thousandths of a lead show as %i', (leads, shown) => {
    expect(wholeLeads(leads)).toBe(shown);
  });

  it('refuses what is below 0, no whole number, or no safe integer at the end', () => {
    expect(() => counts(-1)).toThrow(RangeError);
    expect(() => countsOf({ spend: '1.5', impressions: '0', clicks: '0', leads: '0' })).toThrow();
    const twice = plus(counts(MOST), counts(MOST)).spend;
    expect(twice).toBe(2n * BigInt(MOST));
    expect(() => numberOf(twice, 'the spending')).toThrow('the spending is no amount');
    expect(() => numberOf(-1n, 'x')).toThrow(RangeError);
  });

  it('a day is its campaigns, or the own figure of the account where that is higher', () => {
    expect(wholeDay(counts(700, 90, 5, 10), counts(900, 80, 5, 30))).toEqual(
      counts(900, 90, 5, 30),
    );
  });

  it('what a part leaves is never below 0', () => {
    expect(lessPart(counts(700, 90, 5, 9), counts(700, 40, 5, 10))).toEqual(counts(0, 50, 0, 0));
  });
});

describe('ads against the campaigns of their day', () => {
  const campaigns = counts(10_000, 500, 20, 20_000);
  it.each([
    ['the same', counts(10_000, 500, 20, 20_000), false],
    ['less', counts(6_000, 1, 0, 0), false],
    ['more spending', counts(10_001, 1, 0, 0), true],
    ['more views', counts(1, 501, 0, 0), true],
    ['more clicks', counts(1, 1, 21, 0), true],
    // Three ads with 0.66667 of a lead each, stored as 0.6667, and one campaign: 4 rows, 2 half digits.
    ['a lead rounded up', counts(1, 1, 1, 20_001), false],
    ['as much as 4 rows can round', counts(1, 1, 1, 20_002), false],
    ['more leads', counts(1, 1, 1, 20_003), true],
  ])('%s', (_name, ads, exceed) => {
    expect(adsExceed(ads, campaigns, 4)).toBe(exceed);
  });
});
