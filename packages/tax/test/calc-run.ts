// Registers the fixed-table tests of `calc-cases.ts` against the package entry, one test per row of
// `CALC_CASES`. `calc.test.ts` (happy-dom) and `calc.node.test.ts` (node) both call it, so the two
// environments run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import { type CalcLine, calculateDocument, TaxCalcError } from '../src/index.ts';
import { CALC_CASES } from './calc-cases.ts';

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerCalcTests(windowType: 'object' | 'undefined'): void {
  describe('calculateDocument', () => {
    it.each(CALC_CASES)('$why', (c) => {
      expect(typeof window).toBe(windowType);
      const lines = c.lines as CalcLine[];
      const before = JSON.stringify(lines);
      if ('error' in c.expected) {
        let caught: unknown = null;
        try {
          calculateDocument(lines);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(TaxCalcError);
        const error = caught as TaxCalcError;
        expect({ code: error.code, line: error.line }).toEqual({
          code: c.expected.error,
          line: c.expected.line,
        });
      } else {
        const result = calculateDocument(lines);
        expect(result).toEqual(c.expected);
        for (const n of [
          ...result.lines.map((l) => l.net),
          ...result.breakdown.flatMap((r) => [r.taxable, r.tax]),
          result.netTotal,
          result.taxTotal,
          result.total,
        ]) {
          expect(Object.is(n, -0)).toBe(false);
        }
      }
      expect(JSON.stringify(lines)).toBe(before);
    });
  });
}
