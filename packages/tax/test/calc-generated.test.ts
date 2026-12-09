// @vitest-environment node
// KT1 (design part 15, section 9): `calculateDocument` against the decimal-string reference on the
// 5,000 seeded documents of `calc-generate.ts`. Each document either gives the reference's figures
// (numbers compared as text) or is refused by both with the same code and line.
import { describe, expect, it } from 'vitest';
import { type CalcLine, calculateDocument, TaxCalcError } from '../src/index.ts';
import { GENERATED_COUNT, generateCases } from './calc-generate.ts';
import { type RefError, type RefResult, refCalculate } from './calc-reference.ts';

/** The code's answer in the reference's shape: amounts as text, or the error's code and line. */
function asText(lines: CalcLine[]): RefError | RefResult {
  try {
    const result = calculateDocument(lines);
    return {
      lines: result.lines.map((l) => ({ net: String(l.net) })),
      breakdown: result.breakdown.map((r) => ({
        category: r.category,
        rate: r.rate,
        taxable: String(r.taxable),
        tax: String(r.tax),
      })),
      netTotal: String(result.netTotal),
      taxTotal: String(result.taxTotal),
      total: String(result.total),
    };
  } catch (error) {
    if (!(error instanceof TaxCalcError)) throw error;
    return { error: error.code, line: error.line };
  }
}

const cases = generateCases().map((c, index) => ({ index, lines: c.lines }));

describe('generated documents', () => {
  it('there are 5000 of them', () => {
    expect(GENERATED_COUNT).toBe(5000);
    expect(cases).toHaveLength(5000);
  });

  it.each(cases)('document $index equals the reference', (c) => {
    expect(asText(c.lines as CalcLine[])).toEqual(refCalculate(c.lines));
  });
});
