// Registers the fixed-table tests of `convert-cases.ts` against the package entry, one test per
// row of each table. `convert.test.ts` (happy-dom) and `convert.node.test.ts` (node) both call it,
// so the two environments run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import {
  convertAmount,
  crossRate,
  currencyDigits,
  invertRate,
  roundHalfAway,
} from '../src/index.ts';
import {
  CASE_DIGITS,
  CONVERT_CASES,
  CROSS_CASES,
  INVERT_CASES,
  ROUND_CASES,
} from './convert-cases.ts';

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerConversionTests(windowType: 'object' | 'undefined'): void {
  const inEnvironment = (): void => {
    expect(typeof window).toBe(windowType);
  };

  describe('CASE_DIGITS', () => {
    it.each(Object.entries(CASE_DIGITS))('%s has %i digits as currencyDigits says', (code, d) => {
      inEnvironment();
      expect(currencyDigits(code)).toBe(d);
    });
  });

  describe('convertAmount', () => {
    it.each(CONVERT_CASES)('$amount $from → $to at $rate: $why', (c) => {
      inEnvironment();
      if (c.expected === 'RangeError') {
        expect(() => convertAmount(c.amount, c.from, c.to, c.rate)).toThrow(RangeError);
      } else {
        expect(convertAmount(c.amount, c.from, c.to, c.rate)).toBe(c.expected);
      }
    });
  });

  describe('roundHalfAway', () => {
    it.each(ROUND_CASES)('$why', (c) => {
      inEnvironment();
      if (c.expected === 'RangeError') {
        expect(() => roundHalfAway(c.n, c.d)).toThrow(RangeError);
      } else {
        expect(roundHalfAway(c.n, c.d)).toBe(c.expected);
      }
    });
  });

  describe('invertRate', () => {
    it.each(INVERT_CASES)('1 ÷ "$rate": $why', (c) => {
      inEnvironment();
      if (c.expected === 'RangeError') {
        expect(() => invertRate(c.rate)).toThrow(RangeError);
      } else {
        expect(invertRate(c.rate)).toBe(c.expected);
      }
    });
  });

  describe('crossRate', () => {
    it.each(CROSS_CASES)('"$basePerTo" ÷ "$basePerFrom": $why', (c) => {
      inEnvironment();
      if (c.expected === 'RangeError') {
        expect(() => crossRate(c.basePerFrom, c.basePerTo)).toThrow(RangeError);
      } else {
        expect(crossRate(c.basePerFrom, c.basePerTo)).toBe(c.expected);
      }
    });
  });
}
