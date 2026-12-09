// The fixed table and the slow reference check each other: every expected value of `CALC_CASES`,
// derived by hand, is what the decimal-string reference computes (numbers compared as text).
// Neither imports the code under test; `calculateDocument` is held to both by step T15TS05.
import { describe, expect, it } from 'vitest';
import { CALC_CASES, type CaseExpected } from './calc-cases.ts';
import { GENERATED_COUNT, GENERATED_SEED, generateCases } from './calc-generate.ts';
import { type RefError, type RefResult, refCalculate } from './calc-reference.ts';

/** The expected value with every amount written as text, the shape the reference answers. */
function asText(expected: CaseExpected): RefError | RefResult {
  if ('error' in expected) return { error: expected.error, line: expected.line };
  return {
    lines: expected.lines.map((l) => ({ net: String(l.net) })),
    breakdown: expected.breakdown.map((r) => ({
      category: r.category,
      rate: r.rate,
      taxable: String(r.taxable),
      tax: String(r.tax),
    })),
    netTotal: String(expected.netTotal),
    taxTotal: String(expected.taxTotal),
    total: String(expected.total),
  };
}

const done = CALC_CASES.flatMap((c) =>
  'error' in c.expected ? [] : [{ ...c, expected: c.expected }],
);
const failed = CALC_CASES.flatMap((c) =>
  'error' in c.expected ? [{ ...c, expected: c.expected }] : [],
);
const allLines = done.flatMap((c) => c.lines);
const decimalsOf = (n: number): number => String(n).split('.')[1]?.length ?? 0;

describe('CALC_CASES', () => {
  it('has at least 150 rows, each with its reason, no reason twice', () => {
    expect(CALC_CASES.length).toBeGreaterThanOrEqual(150);
    for (const c of CALC_CASES) expect(c.why.length).toBeGreaterThan(0);
    expect(new Set(CALC_CASES.map((c) => c.why)).size).toBe(CALC_CASES.length);
  });

  it('covers 0, 2 and 3 digit currencies, credits and amounts near 2^53', () => {
    for (const digits of [0, 2, 3]) expect(done.some((c) => c.digits === digits)).toBe(true);
    expect(done.some((c) => c.expected.total < 0)).toBe(true);
    expect(done.some((c) => c.expected.total === Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(done.some((c) => c.expected.total === -Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(done.some((c) => c.expected.total === 1)).toBe(true);
  });

  it('covers the listed rates, discounts of 0 to 4 decimals and 100 %, 6-decimal quantities', () => {
    for (const rate of ['25', '12', '6', '25.5', '0', '7.25']) {
      expect(allLines.some((l) => l.rate === rate)).toBe(true);
    }
    for (const places of [0, 1, 2, 3, 4]) {
      expect(
        allLines.some(
          (l) =>
            typeof l.discountPercent === 'number' &&
            l.discountPercent > 0 &&
            decimalsOf(l.discountPercent) === places,
        ),
      ).toBe(true);
    }
    expect(allLines.some((l) => l.discountPercent === 100)).toBe(true);
    expect(allLines.some((l) => decimalsOf(l.quantity) === 6)).toBe(true);
  });

  it('covers four or more rows, 20 or more lines and one row from "25" and "25.00"', () => {
    expect(done.some((c) => c.expected.breakdown.length >= 4)).toBe(true);
    expect(done.some((c) => c.lines.length >= 20)).toBe(true);
    expect(
      done.some(
        (c) =>
          c.lines.some((l) => l.rate === '25') &&
          c.lines.some((l) => l.rate === '25.00') &&
          c.expected.breakdown.filter((r) => r.category === 'S').length === 1,
      ),
    ).toBe(true);
  });

  it('covers every error code, with and without a line', () => {
    expect(failed.some((c) => c.expected.error === 'empty' && c.expected.line === null)).toBe(true);
    expect(failed.some((c) => c.expected.error === 'too_precise' && c.expected.line === 0)).toBe(
      true,
    );
    expect(failed.some((c) => c.expected.error === 'too_precise' && c.expected.line === 1)).toBe(
      true,
    );
    expect(
      failed.some((c) => c.expected.error === 'out_of_range' && c.expected.line === null),
    ).toBe(true);
    expect(
      failed.some((c) => c.expected.error === 'out_of_range' && (c.expected.line ?? 0) > 0),
    ).toBe(true);
  });

  it.each(CALC_CASES)('reference: $why', (c) => {
    expect(refCalculate(c.lines)).toEqual(asText(c.expected));
  });
});

describe('generateCases', () => {
  it(`gives the same ${GENERATED_COUNT} documents on every call (seed ${GENERATED_SEED})`, () => {
    const first = generateCases();
    expect(first).toHaveLength(5000);
    expect(JSON.stringify(generateCases())).toBe(JSON.stringify(first));
    for (const c of first) {
      expect(c.lines.length).toBeGreaterThanOrEqual(1);
      expect(c.lines.length).toBeLessThanOrEqual(12);
    }
  });

  it('gives at least 4,000 documents the reference calculates; the rest overflow or are too precise', () => {
    const results = generateCases().map((c) => refCalculate(c.lines));
    const errors = results.flatMap((r) => ('error' in r ? [r.error] : []));
    expect(results.length - errors.length).toBeGreaterThanOrEqual(4000);
    expect(errors.length).toBeGreaterThan(0);
    for (const code of errors) expect(['out_of_range', 'too_precise']).toContain(code);
  });
});
