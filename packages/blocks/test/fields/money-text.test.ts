// @vitest-environment node
// `majorToMinor`: the text a person types for an amount, as minor units. A text with two readings a
// thousand times apart is refused (finding E8 of chain F's review of money): "2,500" is two and a
// half, or two thousand five hundred with a separator between the thousands, in every currency whose
// minor unit has three digits or more. What is typed for the other currencies stays as it was. The
// language says which sign stands before the decimals; the other one is the sign with two readings
// (finding R2-4 of the review of those repairs).
import { currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { filterToExpr, literalOf } from '../../src/blocks/list/filter.ts';
import { majorToMinor, minorToMajor, moneyWithTwoReadings } from '../../src/fields/format.ts';

describe('majorToMinor', () => {
  it.each(['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'CLF'])(
    'refuses a comma that may separate thousands in %s',
    (currency) => {
      expect(currencyDigits(currency)).toBeGreaterThanOrEqual(3);
      for (const text of ['2,500', '12,500', '999,999', '-2,500', ' 2,500 ']) {
        expect(majorToMinor(text, currency, 'en'), text).toBeNaN();
      }
    },
  );

  it('reads a comma that can only be the decimal one, and every point as the field shows it', () => {
    const cases: [string, number][] = [
      ['2,5', 2500],
      ['2,50', 2500],
      ['0,500', 500],
      [',500', 500],
      ['-0,250', -250],
      ['1234,500', 1_234_500],
      ['0012,500', 12_500],
      ['2.500', 2500],
      ['12.5', 12_500],
      ['2500', 2_500_000],
    ];
    for (const [text, amount] of cases) expect(majorToMinor(text, 'KWD', 'en'), text).toBe(amount);
    // What the field shows is read back as it was, whatever the amount.
    for (const amount of [1, 500, 2500, 12_345, -2500, 999_999, 2_500_000]) {
      expect(majorToMinor(minorToMajor(amount, 'KWD', 'en'), 'KWD', 'en')).toBe(amount);
    }
  });

  it('keeps what the currencies with two digits and with none do', () => {
    for (const [text, currency, amount] of [
      ['12,34', 'EUR', 1234],
      ['2,5', 'EUR', 250],
      ['2,500', 'EUR', Number.NaN],
      ['2.500', 'EUR', Number.NaN],
      ['2,500', 'JPY', Number.NaN],
      ['2500', 'JPY', 2500],
      ['', 'EUR', null],
      ['x', 'EUR', Number.NaN],
    ] as const) {
      expect(majorToMinor(text, currency, 'en'), `${text} ${currency}`).toEqual(amount);
    }
  });
});

describe('a money value typed in a filter', () => {
  const field = { id: 'f', key: 'price', type: 'money' } as never;
  it('is incomplete while it has two readings', () => {
    expect(literalOf(field, '2,500 KWD', 'en')).toBeUndefined();
    expect(literalOf(field, '2.500 KWD', 'en')).toEqual({ amount: 2500, currency: 'KWD' });
    expect(literalOf(field, '2,50 EUR', 'en')).toEqual({ amount: 250, currency: 'EUR' });
  });
});

describe('the decimal sign of the language', () => {
  const COMMA = ['de', 'es', 'it', 'nl', 'tr', 'fr', 'ar-TN'];
  const POINT = ['en', 'en-GB', 'de-CH', 'ar-EG', 'not a language'];

  it.each(COMMA)('%s: "2,500" is two and a half, "2.500" is refused', (lang) => {
    for (const currency of ['KWD', 'BHD', 'OMR', 'JOD', 'TND']) {
      expect(majorToMinor('2,500', currency, lang)).toBe(2500);
      expect(majorToMinor('-12,345', currency, lang)).toBe(-12_345);
      for (const text of ['2.500', '12.500', '999.999', '-2.500']) {
        expect(majorToMinor(text, currency, lang), text).toBeNaN();
      }
    }
    // A point that can only stand before the decimals is one still.
    expect(majorToMinor('2.5', 'KWD', lang)).toBe(2500);
    expect(majorToMinor('0.500', 'KWD', lang)).toBe(500);
    expect(majorToMinor('12.34', 'EUR', lang)).toBe(1234);
  });

  it.each(POINT)('%s: "2.500" is two and a half, "2,500" is refused', (lang) => {
    expect(majorToMinor('2.500', 'KWD', lang)).toBe(2500);
    expect(majorToMinor('2,500', 'KWD', lang)).toBeNaN();
  });

  it('shows an amount as it is read back, in every language', () => {
    for (const lang of [...COMMA, ...POINT]) {
      for (const currency of ['KWD', 'EUR', 'JPY', 'CLF']) {
        for (const amount of [0, 1, 500, 2500, 12_345, -2500, 999_999, 2_500_000]) {
          const shown = minorToMajor(amount, currency, lang);
          expect(majorToMinor(shown, currency, lang), `${shown} ${currency} ${lang}`).toBe(amount);
        }
      }
    }
    expect(minorToMajor(2500, 'KWD', 'de')).toBe('2,500');
    expect(minorToMajor(1234, 'EUR', 'en')).toBe('12.34');
  });

  it('a filter reads an amount the same way and says which rule it left out', () => {
    const price = { id: 'f', type: 'money' } as const;
    const fields = [price, { id: 't', type: 'text' } as const];
    const rule = (value: string, field = 'f') => ({ field, operator: 'eq', value });
    const group = (value: string) => ({
      combinator: 'and',
      rules: ['and', { combinator: 'or', rules: [rule(value)] }],
    });
    expect(filterToExpr(group('2,500 KWD'), fields, 'de')).toMatchObject({
      root: { right: { value: { amount: 2500, currency: 'KWD' } } },
    });
    expect(filterToExpr(group('2.500 KWD'), fields, 'de')).toBeUndefined();
    expect(moneyWithTwoReadings(group('2.500 KWD'), fields, 'de')).toBe(true);
    expect(moneyWithTwoReadings(group('2,500 KWD'), fields, 'de')).toBe(false);
    expect(moneyWithTwoReadings(group('2,500'), fields, 'en')).toBe(true);
    expect(moneyWithTwoReadings({ rules: [rule('2,500', 't')] }, fields, 'en')).toBe(false);
    // "Is one of" holds several; "is empty" may still hold what stood there before.
    const other = (operator: string, value: unknown) => ({
      rules: [{ field: 'f', operator, value }],
    });
    const two = ['1.50 EUR', { var: 'x' }, '2,500 KWD'];
    expect(moneyWithTwoReadings(other('in', two), fields, 'en')).toBe(true);
    expect(moneyWithTwoReadings(other('in', two.slice(0, 2)), fields, 'en')).toBe(false);
    for (const operator of ['empty', 'notEmpty'])
      expect(moneyWithTwoReadings(other(operator, '2,500'), fields, 'en')).toBe(false);
  });
});
