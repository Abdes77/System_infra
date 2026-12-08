// `isRate`, `normalizeRate` and `RATE_DIGITS` case by case (design part 14, 4.1; spec Q14.3): a rate
// is a decimal string matching `^\d{1,12}(\.\d{1,12})?$` whose value is above 0.
import { describe, expect, it } from 'vitest';
import { isRate, normalizeRate, RATE_DIGITS, type Rate } from '../src/index.ts';

const accepted: string[] = [
  '1',
  '7',
  '0.5',
  '1.0',
  '0.10',
  '007.500',
  '0.000000000001',
  '999999999999',
  '999999999999.999999999999',
  '123456789012.123456789012',
  '000000000001',
  '0.100000000000',
];

const refusedTexts: [string, string][] = [
  ['', 'empty text'],
  [' ', 'a blank'],
  [' 1', 'a leading blank'],
  ['1 ', 'a trailing blank'],
  ['1\n', 'a trailing line break'],
  ['+1', 'a plus sign'],
  ['-1', 'a minus sign'],
  ['-0.5', 'a minus sign before a fraction'],
  ['1e3', 'an exponent'],
  ['1E3', 'a capital exponent'],
  ['1e-3', 'a negative exponent'],
  ['1,5', 'a decimal comma'],
  ['1,000', 'a thousands comma'],
  ['1_000', 'a digit separator'],
  ['.5', 'no digit before the point'],
  ['5.', 'no digit after the point'],
  ['.', 'a point alone'],
  ['1.2.3', 'two points'],
  ['0x10', 'a hexadecimal number'],
  ['Infinity', 'Infinity'],
  ['NaN', 'NaN'],
  ['١', 'a digit that is not ASCII'],
  ['1234567890123', '13 integer digits'],
  ['0000000000001', '13 integer digits, as leading zeros'],
  ['0.1234567890123', '13 fraction digits'],
  ['1.0000000000000', '13 fraction digits, as trailing zeros'],
  ['0', 'zero'],
  ['00', 'zero with a leading zero'],
  ['0.0', 'zero with a fraction'],
  ['0.000000000000', 'zero with 12 fraction digits'],
  ['000000000000.000000000000', 'zero with 12 digits on each side'],
];

const notStrings: [unknown, string][] = [
  [1, 'a number'],
  [0.5, 'a fractional number'],
  [Number.NaN, 'NaN'],
  [1n, 'a bigint'],
  [null, 'null'],
  [undefined, 'undefined'],
  [true, 'a boolean'],
  [['1'], 'an array'],
  [{ rate: '1' }, 'an object'],
];

describe('RATE_DIGITS', () => {
  it('is 12', () => {
    expect(RATE_DIGITS).toBe(12);
  });

  it('a Rate is a string', () => {
    const rate: Rate = '1.5';
    expect(typeof rate).toBe('string');
  });
});

describe('isRate', () => {
  it.each(accepted)('accepts "%s"', (text) => {
    expect(isRate(text)).toBe(true);
  });

  it.each(refusedTexts)('refuses %j: %s', (text) => {
    expect(isRate(text)).toBe(false);
  });

  it.each(notStrings)('refuses %o: %s', (value) => {
    expect(isRate(value as string)).toBe(false);
  });
});

describe('normalizeRate', () => {
  it.each([
    ['007.500', '7.5'],
    ['0.50', '0.5'],
    ['1.000', '1'],
    ['1', '1'],
    ['1.0', '1'],
    ['100', '100'],
    ['100.0', '100'],
    ['10.010', '10.01'],
    ['000000000001', '1'],
    ['0.1', '0.1'],
    ['0.100000000000', '0.1'],
    ['000.000000000001', '0.000000000001'],
    ['0.000000000001', '0.000000000001'],
    ['999999999999.999999999999', '999999999999.999999999999'],
    ['012345678901.109876543210', '12345678901.10987654321'],
  ])('"%s" → "%s"', (text, expected) => {
    expect(normalizeRate(text)).toBe(expected);
  });

  it.each(accepted)('gives a rate that is its own normal form for "%s"', (text) => {
    const once = normalizeRate(text);
    expect(isRate(once)).toBe(true);
    expect(normalizeRate(once)).toBe(once);
  });

  it.each(refusedTexts)('throws RangeError for %j: %s', (text) => {
    expect(() => normalizeRate(text)).toThrow(RangeError);
  });

  it.each(notStrings)('throws RangeError for %o: %s', (value) => {
    expect(() => normalizeRate(value as string)).toThrow(RangeError);
  });
});
