// @vitest-environment node
// The conversion that rounds up (Q41.105, Q41.114): every expected amount is worked out by hand.
import { describe, expect, it } from 'vitest';
import { convertUp } from '../src/convert.ts';

describe('convertUp', () => {
  it.each([
    // 1.00 USD x 0.92 = 0.92 EUR: nothing to round.
    [100, 'USD', 'EUR', '0.92', 92],
    // 0.01 x 0.92 = 0.0092 EUR: any part of a cent is a whole one.
    [1, 'USD', 'EUR', '0.92', 1],
    // 1.00 x 1.000000000001 = 100.0000000001 cents: the last digit of a rate counts.
    [100, 'USD', 'EUR', '1.000000000001', 101],
    [100, 'USD', 'EUR', '1', 100],
    [0, 'USD', 'EUR', '0.92', 0],
    // No digits: 1.00 x 150.37 = 150.37 yen; and back, 151 x 0.0066503 = 1.0041953 dollars.
    [100, 'USD', 'JPY', '150.37', 151],
    [151, 'JPY', 'USD', '0.0066503', 101],
    // Three digits: 1.00 x 0.30712 = 0.30712 dinar; and back, 0.308 x 3.256 = 1.002848 dollars.
    [100, 'USD', 'KWD', '0.30712', 308],
    [308, 'KWD', 'USD', '3.256', 101],
    // 0 to 3 digits and 3 to 0: 151 x 0.0020424 = 0.3084024; 0.309 x 489.6 = 151.2864.
    [151, 'JPY', 'KWD', '0.0020424', 309],
    [309, 'KWD', 'JPY', '489.6', 152],
    // Up, not away from zero.
    [-1, 'USD', 'EUR', '0.92', 0],
  ])('%i %s to %s at %s is %i', (amount, from, to, rate, expected) => {
    expect(convertUp(amount, from, to, rate)).toBe(expected);
  });

  it('keeps every digit of a large amount', () => {
    // 90,071,992,547,409.91 x 0.999999999999 = 90,071,992,547,319.838...
    expect(convertUp(Number.MAX_SAFE_INTEGER, 'USD', 'EUR', '0.999999999999')).toBe(
      9_007_199_254_731_984,
    );
    expect(convertUp(Number.MAX_SAFE_INTEGER, 'USD', 'EUR', '1')).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('is null for a result outside the safe integers', () => {
    expect(convertUp(Number.MAX_SAFE_INTEGER, 'USD', 'EUR', '1.000000000001')).toBeNull();
    expect(convertUp(100, 'USD', 'JPY', '999999999999')).toBe(999_999_999_999);
    expect(convertUp(100_000_000_000, 'USD', 'JPY', '999999999999')).toBeNull();
  });

  it.each([
    undefined,
    null,
    '',
    '0',
    '0.000',
    '-1',
    '1e3',
    '1,5',
    ' 1',
    '.5',
    '1.',
    '1.0000000000001',
    'NaN',
  ])('is null for the rate %j', (rate) => {
    expect(convertUp(100, 'USD', 'EUR', rate)).toBeNull();
  });

  it('is null for an amount that is not whole and for an unknown currency', () => {
    for (const amount of [1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(convertUp(amount, 'USD', 'EUR', '1')).toBeNull();
    }
    expect(convertUp(1, 'USD', 'usd', '1')).toBeNull();
    expect(convertUp(1, 'constructor', 'USD', '1')).toBeNull();
  });
});
