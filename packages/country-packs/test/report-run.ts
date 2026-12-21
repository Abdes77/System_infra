// Registers the tests of `evaluateTaxReport` (design part 14, P5): one test per hand-computed case
// of `report-cases.ts`, the error cases, and purity. `report.test.ts` (happy-dom) and
// `report.node.test.ts` (node) both call it, so the two environments run the same tests; each test
// first asserts its environment.
import { describe, expect, it } from 'vitest';
import { evaluateTaxReport, type ReportDef, type TaxFigure } from '../src/index.ts';
import { REPORT_CASES } from './report-cases.ts';

const L = { en: 'x' };

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const fig = (amount: unknown): TaxFigure =>
  ({
    taxCode: 'S25',
    category: 'S',
    rateClass: 'standard',
    purchaseKind: null,
    role: 'sales_tax',
    amount,
  }) as TaxFigure;

const SIMPLE_BOX = { box: 'A', label: L, sign: 'credit', sum: [{ role: 'sales_tax' }] } as const;

const SIMPLE: ReportDef = {
  id: 'r',
  kind: 'tax_return',
  name: L,
  periods: ['month'],
  rounding: 'whole_units_toward_zero',
  boxes: [{ ...SIMPLE_BOX, sum: [...SIMPLE_BOX.sum] }],
};

const withBoxes = (boxes: unknown[]): ReportDef => ({ ...SIMPLE, boxes }) as ReportDef;

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerReportTests(windowType: 'object' | 'undefined'): void {
  describe('evaluateTaxReport, the hand-computed cases', () => {
    it('has at least 40 cases with unique names', () => {
      expect(typeof window).toBe(windowType);
      expect(REPORT_CASES.length).toBeGreaterThanOrEqual(40);
      expect(new Set(REPORT_CASES.map((c) => c.name)).size).toBe(REPORT_CASES.length);
    });

    for (const c of REPORT_CASES) {
      it(c.name, () => {
        expect(typeof window).toBe(windowType);
        const got = evaluateTaxReport(c.def, c.figures, c.currency);
        expect(got).toEqual(c.expected);
        // the same members in the same order, and never -0
        expect(JSON.stringify(got)).toBe(JSON.stringify(c.expected));
        for (const line of got) expect(Object.is(line.amount, -0)).toBe(false);
      });
    }
  });

  describe('evaluateTaxReport, errors', () => {
    it('throws TypeError for a report that is not a tax return', () => {
      expect(typeof window).toBe(windowType);
      const ec = { id: 'ec', kind: 'ec_sales_list', name: L } as ReportDef;
      expect(() => evaluateTaxReport(ec, [], 'SEK')).toThrow(TypeError);
      const summary = { id: 's', kind: 'jurisdiction_summary', name: L, periods: ['month'] };
      expect(() => evaluateTaxReport(summary as ReportDef, [], 'USD')).toThrow(TypeError);
      expect(() => evaluateTaxReport(null as unknown as ReportDef, [], 'SEK')).toThrow(TypeError);
      expect(() => evaluateTaxReport([] as unknown as ReportDef, [], 'SEK')).toThrow(TypeError);
      const noBoxes = { ...SIMPLE, boxes: undefined } as unknown as ReportDef;
      expect(() => evaluateTaxReport(noBoxes, [], 'SEK')).toThrow(TypeError);
      for (const rounding of [undefined, 'whole_units', 'WHOLE_UNITS_TOWARD_ZERO']) {
        const badRounding = { ...SIMPLE, rounding } as unknown as ReportDef;
        expect(() => evaluateTaxReport(badRounding, [fig(-150)], 'SEK')).toThrow(TypeError);
      }
      expect(() => evaluateTaxReport(SIMPLE, null as unknown as TaxFigure[], 'SEK')).toThrow(
        TypeError,
      );
      expect(() => evaluateTaxReport(SIMPLE, [null as unknown as TaxFigure], 'SEK')).toThrow(
        TypeError,
      );
    });

    it('throws RangeError for a currency that fails isCurrency and for an amount that is not a safe integer', () => {
      expect(typeof window).toBe(windowType);
      for (const currency of ['sek', 'SEKK', '', 'ABC', 42]) {
        expect(() => evaluateTaxReport(SIMPLE, [], currency as string)).toThrow(RangeError);
      }
      for (const amount of [
        1.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        2 ** 53,
        -(2 ** 53),
        '100',
        null,
        undefined,
        10n,
      ]) {
        expect(() => evaluateTaxReport(SIMPLE, [fig(amount)], 'SEK')).toThrow(RangeError);
      }
      // a box total that leaves the safe range is refused, never answered inexactly
      const max = Number.MAX_SAFE_INTEGER;
      expect(() => evaluateTaxReport(SIMPLE, [fig(max), fig(1)], 'SEK')).toThrow(RangeError);
      const twice = withBoxes([
        { box: 'A', label: L, sign: 'debit', sum: [{ role: 'sales_tax' }] },
        { box: 'B', label: L, formula: { add: ['A', 'A'], subtract: [] } },
      ]);
      expect(() => evaluateTaxReport(twice, [fig(max - (max % 100))], 'SEK')).toThrow(RangeError);
    });

    it('throws RangeError for a cycle of formulas, never loops', () => {
      expect(typeof window).toBe(windowType);
      const self = withBoxes([{ box: 'A', label: L, formula: { add: ['A'], subtract: [] } }]);
      expect(() => evaluateTaxReport(self, [], 'SEK')).toThrow(RangeError);
      const loop = withBoxes([
        { box: 'S', label: L, sign: 'credit', sum: [{ role: 'sales_tax' }] },
        { box: 'A', label: L, formula: { add: ['S', 'B'], subtract: [] } },
        { box: 'B', label: L, formula: { add: [], subtract: ['C'] } },
        { box: 'C', label: L, formula: { add: ['A'], subtract: [] } },
      ]);
      expect(() => evaluateTaxReport(loop, [fig(-100)], 'SEK')).toThrow(RangeError);
    });

    it('throws RangeError for a formula naming an unknown box and for a box defined twice', () => {
      expect(typeof window).toBe(windowType);
      const unknown = withBoxes([{ box: 'A', label: L, formula: { add: ['Z'], subtract: [] } }]);
      expect(() => evaluateTaxReport(unknown, [], 'SEK')).toThrow(RangeError);
      const twice = withBoxes([SIMPLE_BOX, SIMPLE_BOX]);
      expect(() => evaluateTaxReport(twice, [], 'SEK')).toThrow(RangeError);
    });
  });

  describe('evaluateTaxReport, purity', () => {
    it('changes no input and answers the same on a second call', () => {
      expect(typeof window).toBe(windowType);
      for (const c of REPORT_CASES) {
        const def = deepFreeze(structuredClone(c.def));
        const figures = deepFreeze(structuredClone(c.figures));
        const first = evaluateTaxReport(def, figures, c.currency);
        expect(def).toEqual(c.def);
        expect(figures).toEqual(c.figures);
        expect(evaluateTaxReport(def, figures, c.currency)).toEqual(first);
      }
    });

    it('answers labels that are copies, so the answer cannot change the definition', () => {
      expect(typeof window).toBe(windowType);
      const [line] = evaluateTaxReport(SIMPLE, [fig(-100)], 'SEK');
      expect(line?.label).toEqual(L);
      const def = withBoxes([SIMPLE_BOX]);
      const [again] = evaluateTaxReport(def, [fig(-100)], 'SEK');
      expect(again?.label).not.toBe(SIMPLE_BOX.label);
    });
  });
}
