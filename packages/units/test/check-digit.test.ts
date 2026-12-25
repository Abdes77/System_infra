// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkDigit } from '../src/check-digit.ts';

const none = { result: 'none', expected: null };

describe('checkDigit iso3779', () => {
  it.each([
    ['1M8GDM9AXKP042788', 'X'],
    ['11111111111111111', '1'],
    ['1HGBH41JXMN109186', 'X'],
  ])('the published number %s fits with %s', (number, digit) => {
    expect(checkDigit('iso3779', number)).toEqual({
      result: 'right',
      expected: digit,
    });
  });

  it('one changed character gives wrong', () => {
    expect(checkDigit('iso3779', '1M8GDM9AXKP042789').result).toBe('wrong');
    expect(checkDigit('iso3779', '11111111211111111')).toEqual({
      result: 'wrong',
      expected: '1',
    });
  });

  it('a number of another region gives none with the digit', () => {
    expect(checkDigit('iso3779', 'WVWZZZ1JZXW000001')).toEqual({
      result: 'none',
      expected: '0',
    });
  });

  it('a different digit is wrong exactly where the digit is compulsory', () => {
    // A number of ones with another first and second character; place 9 is '0', which fits none of them.
    const result = (start: string) => checkDigit('iso3779', `${start}11111101111111`).result;
    for (const start of ['111', '211', '311', '411', '511', 'L11', '7F1', '7Z1', '711', '701']) {
      expect(result(start), start).toBe('wrong');
    }
    for (const start of ['611', '7A1', '7B1', '7E1', '811', 'J11', 'K11', 'M11', 'W11']) {
      expect(result(start), start).toBe('none');
    }
    expect(checkDigit('iso3779', '7F111111011111111').expected).not.toBeNull();
    expect(checkDigit('iso3779', '7A111111011111111').expected).not.toBeNull();
  });

  it('answers a very long text as any text that is too long', () => {
    expect(checkDigit('iso3779', `A${'\u0301\u0316'.repeat(80_000)}`)).toEqual(none);
    expect(checkDigit('iso3779', `1M8GDM9AXKP042788${' '.repeat(1000)}`)).toEqual(none);
  });

  it('a right digit is right in every region', () => {
    const found = checkDigit('iso3779', 'WVWZZZ1J0XW000001');
    expect(found).toEqual({ result: 'right', expected: '0' });
  });

  it.each([
    ['16 characters', '1M8GDM9AXKP04278'],
    ['18 characters', '1M8GDM9AXKP0427888'],
    ['the letter I', '1M8GDM9AXKP04278I'],
    ['the letter O', '1M8GDM9AXKPO42788'],
    ['the letter Q', 'QM8GDM9AXKP042788'],
    ['a letter beyond Z', '1M8GDM9AXKP04278Å'],
    ['a digit of another script', '1M8GDM9AXKP04278\u0663'],
    ['nothing', ''],
    ['more than 64 characters', 'A'.repeat(65)],
  ])('%s gives none without a digit', (_name, number) => {
    expect(checkDigit('iso3779', number)).toEqual(none);
  });

  it('normalises first: lower case, spaces and hyphens', () => {
    expect(checkDigit('iso3779', ' 1m8-gdm9a xkp-042788 ')).toEqual({
      result: 'right',
      expected: 'X',
    });
  });
});

describe('checkDigit iso10087', () => {
  it.each(['NL-HXAB7A33G506', '1M8GDM9AXKP042788', '', 'A'.repeat(65)])(
    'has no digit to judge: %s',
    (number) => {
      expect(checkDigit('iso10087', number)).toEqual(none);
    },
  );
});
