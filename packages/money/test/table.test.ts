// The fixed table and the slow reference check each other: every expected value of
// `CONVERT_CASES`, derived by hand, is what the decimal-string reference computes. Neither imports
// the code under test.
import { describe, expect, it } from 'vitest';
import {
  CASE_DIGITS,
  CONVERT_CASES,
  CROSS_CASES,
  INVERT_CASES,
  ROUND_CASES,
} from './convert-cases.ts';
import { refConvert } from './reference.ts';

const digitsOf = (code: string): number => {
  const d = CASE_DIGITS[code];
  if (d === undefined) throw new Error(`no digits for ${code} in CASE_DIGITS`);
  return d;
};

describe('CONVERT_CASES', () => {
  it('has at least 60 rows covering 0, 2, 3 and 4 digit currencies in both directions', () => {
    expect(CONVERT_CASES.length).toBeGreaterThanOrEqual(60);
    const changes = new Set(CONVERT_CASES.map((c) => `${digitsOf(c.from)}>${digitsOf(c.to)}`));
    for (const pair of ['0>2', '2>0', '2>3', '3>2', '0>3', '3>0', '2>4', '4>2', '0>4', '4>0']) {
      expect(changes.has(pair)).toBe(true);
    }
    for (const same of ['0>0', '2>2', '3>3', '4>4']) expect(changes.has(same)).toBe(true);
  });

  it('holds negatives, rate 1, refusals and the largest safe amounts', () => {
    expect(CONVERT_CASES.some((c) => c.amount < 0)).toBe(true);
    expect(CONVERT_CASES.some((c) => c.rate === '1' && c.from === c.to)).toBe(true);
    expect(CONVERT_CASES.some((c) => c.rate === '1' && digitsOf(c.from) !== digitsOf(c.to))).toBe(
      true,
    );
    expect(CONVERT_CASES.some((c) => c.amount === Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(CONVERT_CASES.some((c) => c.amount === -Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(CONVERT_CASES.some((c) => c.expected === 'RangeError')).toBe(true);
    for (const c of CONVERT_CASES) expect(c.why.length).toBeGreaterThan(0);
  });

  it.each(CONVERT_CASES)('reference: $amount $from → $to at "$rate" ($why)', (c) => {
    const expected = c.expected === 'RangeError' ? 'RangeError' : String(c.expected);
    expect(refConvert(c.amount, digitsOf(c.from), digitsOf(c.to), c.rate)).toBe(expected);
  });
});

describe('the other tables', () => {
  it('have at least 10 rows each, each with its arithmetic', () => {
    for (const table of [ROUND_CASES, INVERT_CASES, CROSS_CASES]) {
      expect(table.length).toBeGreaterThanOrEqual(10);
      for (const row of table) expect(row.why.length).toBeGreaterThan(0);
    }
  });
});
