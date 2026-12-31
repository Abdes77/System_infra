// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fromVendor, toVendor } from '../src/money.ts';
import { refusalProblems } from './fixtures.ts';

const MAX = Number.MAX_SAFE_INTEGER;
const refuses = (code: string, field: string, run: () => unknown) =>
  expect(refusalProblems({ code, field }, run)).toEqual([]);

/** The decimal text of an amount, made without the code under test. */
const decimal = (minor: number, digits: number) =>
  digits === 0
    ? String(minor)
    : `${Math.floor(minor / 10 ** digits)}.${String(minor % 10 ** digits).padStart(digits, '0')}`;

describe('money', () => {
  it.each([0, 2, 3])('takes every amount from 0 to 100,000 both ways with %i digits', (digits) => {
    const wrong: number[] = [];
    for (let minor = 0; minor <= 100_000; minor += 1) {
      const text = decimal(minor, digits);
      const value = toVendor(minor, digits, 'amount');
      const right =
        value === Number(text) &&
        fromVendor(value, digits) === minor &&
        fromVendor(text, digits) === minor;
      if (!right) wrong.push(minor);
    }
    expect(wrong).toEqual([]);
  });

  it('has fixed values, so that no factor can be off', () => {
    expect(toVendor(1250, 2, 'amount')).toBe(12.5);
    expect(toVendor(29, 2, 'amount')).toBe(0.29);
    expect(toVendor(1250, 0, 'amount')).toBe(1250);
    expect(toVendor(1250, 3, 'amount')).toBe(1.25);
    expect(toVendor(5, 3, 'amount')).toBe(0.005);
    expect(fromVendor(12.5, 2)).toBe(1250);
    expect(fromVendor(0.29, 2)).toBe(29);
    expect(fromVendor(1250, 0)).toBe(1250);
    expect(fromVendor('1.25', 3)).toBe(1250);
  });

  it('at the greatest safe amount sends the exact value or refuses, and reads every digit', () => {
    expect(toVendor(MAX, 0, 'amount')).toBe(MAX);
    // 90071992547409.91 and 9007199254740.991 are no numbers a float can hold.
    for (const digits of [2, 3]) {
      refuses('bad_amount', 'amount', () => toVendor(MAX, digits, 'amount'));
    }
    for (const digits of [0, 2, 3]) expect(fromVendor(decimal(MAX, digits), digits)).toBe(MAX);
  });

  it('sends every amount near the greatest one exactly, or refuses it', () => {
    for (const digits of [2, 3]) {
      for (let minor = MAX - 2000; minor < MAX; minor += 1) {
        let value: number;
        try {
          value = toVendor(minor, digits, 'amount');
        } catch (error) {
          expect((error as Error).message).toMatch(/^bad_amount/);
          continue;
        }
        expect(fromVendor(value, digits)).toBe(minor);
      }
      // A million million in the main unit still goes out to the last digit.
      const large = 10 ** (12 + digits) + 1;
      expect(fromVendor(toVendor(large, digits, 'amount'), digits)).toBe(large);
    }
  });

  it('refuses an amount that is no whole, safe number from 0', () => {
    for (const minor of [-1, 0.5, MAX + 1, Number.NaN, Number.POSITIVE_INFINITY, '5' as never]) {
      refuses('bad_amount', 'dailyBudgetMinor', () => toVendor(minor, 2, 'dailyBudgetMinor'));
    }
  });

  it('refuses an amount below 0 whatever its digits are', () => {
    for (const [minor, digits] of [
      [-500, 2],
      [-1999, 2],
      [-5, 0],
      [-12_345, 3],
    ] as const) {
      refuses('bad_amount', 'dailyMinor', () => toVendor(minor, digits, 'dailyMinor'));
    }
  });

  it('refuses digits no currency has, and reads nothing with them', () => {
    for (const digits of [-1, 1.5, 5, Number.NaN]) {
      refuses('bad_currency', 'currencyDigits', () => toVendor(1, digits, 'amount'));
      expect(fromVendor(1, digits)).toBeNull();
    }
  });

  it('rounds half up at the digits of the currency', () => {
    expect(fromVendor(0.005, 2)).toBe(1);
    expect(fromVendor(1.005, 2)).toBe(101);
    expect(fromVendor(0.0049, 2)).toBe(0);
    expect(fromVendor('12.3449999', 2)).toBe(1234);
    expect(fromVendor(12.5, 0)).toBe(13);
    expect(fromVendor(12.4999, 0)).toBe(12);
    expect(fromVendor(9.9995, 3)).toBe(10_000);
  });

  it('reads a text with fewer or more digits', () => {
    expect(fromVendor('12', 2)).toBe(1200);
    expect(fromVendor('12.5', 2)).toBe(1250);
    expect(fromVendor('012.500', 2)).toBe(1250);
  });

  it('gives null for an exponent, a sign, a separator and no number', () => {
    const texts = [
      '1e3',
      '-1',
      '+1',
      '1,234.50',
      ' 1',
      '1 ',
      '.5',
      '5.',
      '',
      '--',
      '0x10',
      '1.2.3',
    ];
    const others = [1e21, 1e-7, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, null, undefined];
    for (const value of [...texts, ...others, true, {}, [1]]) {
      expect(fromVendor(value, 2)).toBeNull();
    }
  });

  it('gives null over the greatest safe amount', () => {
    expect(fromVendor(String(MAX), 0)).toBe(MAX);
    expect(fromVendor('9007199254740992', 0)).toBeNull();
    expect(fromVendor('90071992547409.915', 2)).toBeNull();
    expect(fromVendor('9'.repeat(400), 2)).toBeNull();
  });
});
