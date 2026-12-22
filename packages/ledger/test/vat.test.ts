import { describe, expect, it } from 'vitest';
import { type EcInputRow, ecSalesList, wholeUnits } from '../src/index.ts';
import { EC_CASES, WHOLE_UNIT_CASES } from './vat-cases.ts';

describe('wholeUnits', () => {
  it('has the cases the step asks for', () => {
    expect(WHOLE_UNIT_CASES.length).toBeGreaterThanOrEqual(10);
    expect(WHOLE_UNIT_CASES.filter((c) => 'throws' in c).length).toBeGreaterThanOrEqual(3);
  });

  it.each(WHOLE_UNIT_CASES)('$name', (c) => {
    if ('throws' in c) {
      expect(() => wholeUnits(c.minor, c.digits)).toThrow(RangeError);
    } else {
      expect(Object.is(wholeUnits(c.minor, c.digits), c.expected)).toBe(true);
    }
  });
});

describe('ecSalesList', () => {
  it('has the cases the step asks for', () => {
    expect(EC_CASES.length).toBeGreaterThanOrEqual(10);
    expect(EC_CASES.length + WHOLE_UNIT_CASES.length).toBeGreaterThanOrEqual(20);
  });

  it.each(EC_CASES)('$name', ({ rows, digits, expected }) => {
    const before = JSON.stringify(rows);
    const got = digits === undefined ? ecSalesList(rows) : ecSalesList(rows, digits);
    expect(got).toEqual(expected);
    for (const r of got) {
      expect(Object.is(r.goods, -0)).toBe(false);
      expect(Object.is(r.services, -0)).toBe(false);
    }
    expect(JSON.stringify(rows)).toBe(before);
  });

  it('throws RangeError for an amount that is not a safe integer', () => {
    const bad = (amount: number): EcInputRow[] => [{ vatNumber: 'DE1', category: 'K', amount }];
    expect(() => ecSalesList(bad(1.5))).toThrow(RangeError);
    expect(() => ecSalesList(bad(Number.NaN))).toThrow(RangeError);
    expect(() => ecSalesList(bad(2 ** 53))).toThrow(RangeError);
    // a row of an ignored category is checked too
    expect(() => ecSalesList([{ vatNumber: null, category: 'S', amount: 0.5 }])).toThrow(
      RangeError,
    );
  });

  it('throws RangeError for a sum beyond the safe integers and for bad digits', () => {
    const big = Number.MAX_SAFE_INTEGER;
    const rows: EcInputRow[] = [
      { vatNumber: 'DE1', category: 'K', amount: -big },
      { vatNumber: 'DE1', category: 'K', amount: -big },
    ];
    expect(() => ecSalesList(rows)).toThrow(RangeError);
    expect(() => ecSalesList([{ vatNumber: 'DE1', category: 'K', amount: -100 }], 7)).toThrow(
      RangeError,
    );
  });
});
