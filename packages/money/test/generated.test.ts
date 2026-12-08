// The 2,000 generated cases (design part 14, section 9): `convertAmount` agrees with the slow
// decimal-string reference on every one, refusing with `RangeError` exactly where it refuses.
import { describe, expect, it } from 'vitest';
import { convertAmount, currencyDigits } from '../src/index.ts';
import { GENERATED_COUNT, generateCases } from './generate.ts';
import { refConvert } from './reference.ts';

const cases = generateCases();

describe('generated cases', () => {
  it('are 2000, the same on every call', () => {
    expect(GENERATED_COUNT).toBe(2000);
    expect(cases.length).toBe(GENERATED_COUNT);
    expect(generateCases()).toEqual(cases);
  });

  it.each(cases)('$amount $from → $to at "$rate"', (c) => {
    const expected = refConvert(c.amount, currencyDigits(c.from), currencyDigits(c.to), c.rate);
    if (expected === 'RangeError') {
      expect(() => convertAmount(c.amount, c.from, c.to, c.rate)).toThrow(RangeError);
    } else {
      const result = convertAmount(c.amount, c.from, c.to, c.rate);
      expect(Number.isSafeInteger(result)).toBe(true);
      expect(String(result)).toBe(expected);
    }
  });
});
