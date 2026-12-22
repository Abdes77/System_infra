// @vitest-environment node
// Q41.1022: amounts without rounding, and the days.
import { describe, expect, it } from 'vitest';
import { decimalText, minorExact, minorUp, money } from '../src/amounts.ts';
import { addDays, dayOf, dayStart } from '../src/days.ts';
import { BASE_CONTEXT } from './fixtures.ts';
import { mulberry32 } from './random.ts';

const MAX = Number.MAX_SAFE_INTEGER;

describe('writing an amount', () => {
  it.each<[number, number, string]>([
    [1250, 2, '12.50'],
    [1250, 0, '1250'],
    [5, 3, '0.005'],
    [0, 2, '0.00'],
    [0, 0, '0'],
    [99, 2, '0.99'],
    [MAX, 2, '90071992547409.91'],
  ])('%s with %s digits is %s', (minor, digits, text) => {
    expect(decimalText(minor, digits)).toBe(text);
    expect([minorExact(text, digits), minorUp(text, digits)]).toEqual([minor, minor]);
  });

  it('refuses what is no whole amount', () => {
    const bad = [-1, 0.5, MAX + 1, Number.NaN, Number.POSITIVE_INFINITY, '5' as never, 5n as never];
    for (const minor of bad) expect(() => decimalText(minor, 2)).toThrow(TypeError);
    for (const digits of [-1, 1.5, 11, Number.NaN]) {
      expect(() => decimalText(1, digits)).toThrow(TypeError);
      expect(minorExact('1', digits)).toBeNull();
    }
  });

  it('takes digits and currency from the context', () => {
    expect(money(BASE_CONTEXT, 1800)).toEqual({ amount: '18.00', currencyCode: 'USD' });
    const yen = { ...BASE_CONTEXT, currency: 'JPY', currencyDigits: 0 };
    expect(money(yen, 3000)).toEqual({ amount: '3000', currencyCode: 'JPY' });
  });
});

describe('reading an amount', () => {
  it.each<[unknown, number, number | null, number | null]>([
    ['30.0', 2, 3000, 3000],
    ['12.5', 2, 1250, 1250],
    ['12.505', 2, null, 1251],
    ['12.500', 2, 1250, 1250],
    ['0.0000000001', 2, null, 1],
    ['19.91833', 2, null, 1992],
    ['1.1', 0, null, 2],
    ['007', 2, 700, 700],
    [30, 2, 3000, 3000],
    // 0.29 * 100 is 28.999999999999996 in floating numbers.
    ['0.29', 2, 29, 29],
    ['90071992547409.92', 2, null, null],
    ['90071992547409.911', 2, null, null],
    [`1.${'0'.repeat(29)}`, 2, 100, 100],
    [`1.${'0'.repeat(30)}`, 2, null, null],
  ])('%j with %s digits: %s exactly, %s up', (text, digits, exact, up) => {
    expect([minorExact(text, digits), minorUp(text, digits)]).toEqual([exact, up]);
  });

  it('refuses every other form', () => {
    const texts = [
      '',
      '.',
      '.5',
      '5.',
      '-1',
      '+1',
      '1e3',
      '1E-2',
      '1,5',
      '1 000',
      ' 1',
      '1\n',
      '٣',
    ];
    for (const text of [
      ...texts,
      '0x1',
      'NaN',
      '1.2.3',
      1.5,
      -1,
      Number.NaN,
      null,
      undefined,
      {},
    ]) {
      expect([minorExact(text, 2), minorUp(text, 2)], String(text)).toEqual([null, null]);
    }
  });
});

it('2,000 generated amounts are written and read back without a changed digit', () => {
  const random = mulberry32(410_422);
  for (let i = 0; i < 2_000; i += 1) {
    const minor = Math.floor(random() * 10 ** Math.floor(random() * 16));
    const digits = Math.floor(random() * 5);
    const text = decimalText(minor, digits);
    expect(BigInt(text.replace('.', ''))).toBe(BigInt(minor));
    expect([minorExact(text, digits), minorUp(text, digits)]).toEqual([minor, minor]);
    const more = `${digits === 0 ? `${text}.` : text}0${1 + Math.floor(random() * 9)}`;
    expect([minorExact(more, digits), minorUp(more, digits)]).toEqual([null, minor + 1]);
  }
});

describe('days', () => {
  it('start in UTC and are counted over months and years', () => {
    expect(dayStart('2027-01-01')).toBe(1798761600000);
    expect(dayOf(1798761599999)).toBe('2026-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(dayOf(dayStart('0001-01-01'))).toBe('0001-01-01');
  });

  it('that do not exist are refused', () => {
    for (const day of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-1-1', '2026-01-01T00', '']) {
      expect(() => dayStart(day), day).toThrow(TypeError);
    }
    expect(() => addDays('2026-01-01', 0.5)).toThrow(TypeError);
    expect(() => addDays('9999-12-31', 1)).toThrow(TypeError);
    expect(() => dayOf(Number.NaN)).toThrow(TypeError);
  });
});
