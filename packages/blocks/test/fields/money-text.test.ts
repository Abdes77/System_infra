// @vitest-environment node
// `majorToMinor`: the text a person types for an amount, as minor units. A text with two readings a
// thousand times apart is refused (finding E8 of chain F's review of money): "2,500" is two and a
// half, or two thousand five hundred with a separator between the thousands, in every currency whose
// minor unit has three digits or more. What is typed for the other currencies stays as it was.
import { currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { literalOf } from '../../src/blocks/list/filter.ts';
import { majorToMinor, minorToMajor } from '../../src/fields/format.ts';

describe('majorToMinor', () => {
  it.each(['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'CLF'])(
    'refuses a comma that may separate thousands in %s',
    (currency) => {
      expect(currencyDigits(currency)).toBeGreaterThanOrEqual(3);
      for (const text of ['2,500', '12,500', '999,999', '-2,500', ' 2,500 ']) {
        expect(majorToMinor(text, currency), text).toBeNaN();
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
    for (const [text, amount] of cases) expect(majorToMinor(text, 'KWD'), text).toBe(amount);
    // What the field shows is read back as it was, whatever the amount.
    for (const amount of [1, 500, 2500, 12_345, -2500, 999_999, 2_500_000]) {
      expect(majorToMinor(minorToMajor(amount, 'KWD'), 'KWD')).toBe(amount);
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
      expect(majorToMinor(text, currency), `${text} ${currency}`).toEqual(amount);
    }
  });
});

describe('a money value typed in a filter', () => {
  const field = { id: 'f', key: 'price', type: 'money' } as never;
  it('is incomplete while it has two readings', () => {
    expect(literalOf(field, '2,500 KWD')).toBeUndefined();
    expect(literalOf(field, '2.500 KWD')).toEqual({ amount: 2500, currency: 'KWD' });
    expect(literalOf(field, '2,50 EUR')).toEqual({ amount: 250, currency: 'EUR' });
  });
});
