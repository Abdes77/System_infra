import { describe, expect, it } from 'vitest';
import { CURRENCY_CODES, currencyDigits, DIGITS_NOT_TWO, isCurrency } from '../src/currencies.ts';

// Codes whose digits may differ from Node's answer, each with the reason. Expected empty.
const exceptions: Record<string, string> = {};

const intlDigits = (code: string): number =>
  new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
    .maximumFractionDigits as number;

describe('CURRENCY_CODES', () => {
  it('is sorted, unique, three capital letters, and within 170 to 185 codes', () => {
    expect([...CURRENCY_CODES]).toEqual([...CURRENCY_CODES].sort());
    expect(new Set(CURRENCY_CODES).size).toBe(CURRENCY_CODES.length);
    for (const c of CURRENCY_CODES) expect(c).toMatch(/^[A-Z]{3}$/);
    expect(CURRENCY_CODES.length).toBe(176);
    expect(Object.isFrozen(CURRENCY_CODES)).toBe(true);
  });
});

describe('isCurrency', () => {
  it('accepts listed codes', () => {
    for (const c of [
      'USD',
      'SEK',
      'CLF',
      'XAU',
      'UYW',
      'UYI',
      'XDR',
      'VED',
      'VES',
      'XCG',
      'ZWG',
      'SLE',
    ]) {
      expect(isCurrency(c)).toBe(true);
    }
  });
  it('refuses other texts and omitted or withdrawn codes', () => {
    for (const c of [
      'usd',
      'US',
      'ABC',
      '',
      'XTS',
      'XXX',
      'HRK',
      'ANG',
      'BGN',
      'CUC',
      'SLL',
      'ZWL',
    ]) {
      expect(isCurrency(c)).toBe(false);
    }
  });
});

describe('currencyDigits', () => {
  it('answers 2 for an unknown code or a text that is not a code', () => {
    expect(currencyDigits('ZZZ')).toBe(2);
    expect(currencyDigits('')).toBe(2);
    expect(currencyDigits('toString')).toBe(2);
    expect(currencyDigits('constructor')).toBe(2);
  });
  it('knows the spot values', () => {
    const want = { JPY: 0, CLF: 4, UYW: 4, UYI: 0, IQD: 0, SLL: 0, KWD: 3, BHD: 3, USD: 2 };
    for (const [c, d] of Object.entries(want)) expect(currencyDigits(c)).toBe(d);
  });
  it('is a fixed table, whatever the case of the code', () => {
    const want = { JPY: 0, KWD: 3, BHD: 3, USD: 2, EUR: 2, CLF: 4, RSD: 2, ZZZ: 2 };
    for (const [c, d] of Object.entries(want)) {
      expect(currencyDigits(c), c).toBe(d);
      expect(currencyDigits(c.toLowerCase()), c).toBe(d);
    }
  });
  it('equals the digits Node answers for every known code', () => {
    const all = new Set([
      ...CURRENCY_CODES,
      ...Intl.supportedValuesOf('currency'),
      ...Object.keys(DIGITS_NOT_TWO),
    ]);
    const diffs: string[] = [];
    for (const code of all) {
      if (code in exceptions) continue;
      const got = currencyDigits(code);
      const want = intlDigits(code);
      if (got !== want) diffs.push(`${code}: table ${got}, Intl ${want}`);
    }
    expect(diffs).toEqual([]);
  });
  it('holds 42 codes in the map, none with 2 digits', () => {
    expect(Object.keys(DIGITS_NOT_TWO).length).toBe(42);
    for (const d of Object.values(DIGITS_NOT_TWO)) expect(d).not.toBe(2);
  });
});
