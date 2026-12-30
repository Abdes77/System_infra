import { describe, expect, it } from 'vitest';
import {
  TAX_QUOTES_PER_DAY,
  TAX_QUOTES_PER_PERSON_DAY,
  taxQuotesPerDayOf,
  taxQuotesPerPersonDayOf,
} from '../src/index.ts';

const KEY = 'finance.taxQuotesPerDay';

describe('the tax quotes a workspace may ask for on one day', () => {
  it('are 2,000 where nothing usable is set', () => {
    expect(TAX_QUOTES_PER_DAY).toEqual({ key: KEY, default: 2_000 });
    expect(taxQuotesPerDayOf({})).toBe(2_000);
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY, '5', null]) {
      expect(taxQuotesPerDayOf({ [KEY]: value }), String(value)).toBe(2_000);
    }
  });

  it('are the limit, floored; 0 allows none', () => {
    expect(taxQuotesPerDayOf({ [KEY]: 0 })).toBe(0);
    expect(taxQuotesPerDayOf({ [KEY]: 3.9 })).toBe(3);
    expect(taxQuotesPerDayOf({ [KEY]: 1e300 })).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('the tax quotes one person may ask for on one day', () => {
  it('are 200 where nothing usable is set, well under those of the workspace, and read like them', () => {
    const { key } = TAX_QUOTES_PER_PERSON_DAY;
    expect(TAX_QUOTES_PER_PERSON_DAY).toEqual({
      key: 'finance.taxQuotesPerPersonPerDay',
      default: 200,
    });
    for (const value of [undefined, -1, Number.NaN, '5']) {
      expect(taxQuotesPerPersonDayOf({ [key]: value }), String(value)).toBe(200);
    }
    // The limit of the workspace is not the person's.
    expect(taxQuotesPerPersonDayOf({ [KEY]: 7 })).toBe(200);
    expect([0, 3.9].map((value) => taxQuotesPerPersonDayOf({ [key]: value }))).toEqual([0, 3]);
  });
});
