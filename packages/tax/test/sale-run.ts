// Registers the tests of the tables of `sale-cases.ts` against `src/sale.ts`, one test per row.
// `sale.test.ts` (happy-dom) and `sale.node.test.ts` (node) both call it, so the two environments
// run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import { determineTax } from '../src/determine.ts';
import { nexusPeriod, nexusStatus } from '../src/nexus.ts';
import { checkSaleInput, determineSaleTax, type SaleTaxInput } from '../src/sale.ts';
import {
  type CaseCode,
  type CaseFindBy,
  codeById,
  DETERMINE_CASES,
  type DetermineCase,
  findIn,
  TAX_CODES,
  warningsOf,
} from './determine-cases.ts';
import {
  NEXUS_CASES,
  SALE_CASES,
  SALE_CODES,
  SALE_INPUT_CASES,
  SALE_INPUT_VALID,
  type SaleCase,
} from './sale-cases.ts';

type Call = [country: string, by: CaseFindBy];

/** A `find` that records every call and answers from `catalog`. */
function recordingFind(catalog: readonly CaseCode[]) {
  const calls: Call[] = [];
  const answer = findIn(catalog);
  const find = (country: string, by: CaseFindBy): CaseCode | null => {
    calls.push([country, by]);
    return answer(country, by);
  };
  return { calls, find };
}

/** The data of an input (everything but `find`), to show it was not changed. */
function dataOf(input: { find: unknown }): string {
  const { find: _find, ...data } = input;
  return JSON.stringify(data);
}

/** The calls a row must make, from the rule its expected answer names. */
function expectedCalls(c: SaleCase): Call[] {
  const e = c.expected;
  const chosen = codeById(SALE_CODES, c.chosen);
  if (e.ok) {
    if (e.engine === 'none') return [['US', { category: 'O' }]];
    if (e.engine === 'provider') return [];
    switch (e.reason) {
      case 'intra_eu_goods':
        return [[c.seller.country, { category: 'K' }]];
      case 'reverse_charge':
        return [[c.seller.country, { category: 'AE' }]];
      case 'export':
        return [[c.seller.country, { category: 'G' }]];
      case 'outside_scope':
        return [[c.seller.country, { category: 'O' }]];
      case 'oss':
        return [[c.buyer.country as string, { rateClass: chosen.rateClass }]];
      default:
        return [];
    }
  }
  if (e.issue === 'no_code_for_country') {
    return [[c.buyer.country as string, { rateClass: chosen.rateClass }]];
  }
  if (e.issue === 'no_code_for_category')
    return [[c.seller.country, { category: c.lookup as never }]];
  return [];
}

/** The input of contract 2.2 that `determineTax` is called with for an `eu_vat` row. */
function determineInputOf(c: SaleCase, find: (country: string, by: CaseFindBy) => CaseCode | null) {
  return {
    seller: {
      country: c.seller.country,
      registrations: c.seller.registrations
        .filter((r) => r.scheme !== 'us_sales_tax')
        .map((r) => ({ country: r.country, scheme: r.scheme as 'vat' | 'oss' })),
    },
    buyer: {
      country: c.buyer.country,
      vatNumber: c.buyer.vatNumber,
      vatValid: c.buyer.vatValid,
    },
    supply: c.item.supply,
    servicePlace: c.item.servicePlace,
    chosen: codeById(SALE_CODES, c.chosen),
    find,
  };
}

/** The `determineSaleTax` input of a `DETERMINE_CASES` row: the EU regime, no US facts. */
function saleInputOf(c: DetermineCase, find: (country: string, by: CaseFindBy) => CaseCode | null) {
  return {
    seller: {
      country: c.seller.country,
      regime: 'eu_vat' as const,
      registrations: c.seller.registrations,
    },
    buyer: { ...c.buyer, region: null, postalCode: null },
    item: { supply: c.supply, servicePlace: c.servicePlace, taxClass: null },
    chosen: codeById(TAX_CODES, c.chosen),
    find,
  };
}

/** Freezes an input and everything below it (a registrations array included). */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerSaleTests(windowType: 'object' | 'undefined'): void {
  describe('checkSaleInput', () => {
    it.each(SALE_INPUT_CASES)('$why', (c) => {
      expect(typeof window).toBe(windowType);
      let caught: unknown = null;
      try {
        checkSaleInput(c.input as SaleTaxInput);
      } catch (error) {
        caught = error;
      }
      if (c.error === null) {
        expect(caught).toBeNull();
      } else {
        expect(caught).toBeInstanceOf(c.error === 'TypeError' ? TypeError : RangeError);
        // A RangeError is not a TypeError and the other way round.
        expect(caught).not.toBeInstanceOf(c.error === 'TypeError' ? RangeError : TypeError);
      }
    });

    it.each(SALE_INPUT_VALID.map((input, i) => ({ why: `valid input ${i + 1}`, input })))(
      'leaves a deeply frozen $why unchanged',
      (c) => {
        expect(typeof window).toBe(windowType);
        const copy = structuredClone({ ...(c.input as object), find: undefined });
        const input = deepFreeze({ ...copy, find: (c.input as SaleTaxInput).find } as SaleTaxInput);
        const before = JSON.stringify(input);
        expect(() => checkSaleInput(input)).not.toThrow();
        expect(JSON.stringify(input)).toBe(before);
        expect(Object.isFrozen(input)).toBe(true);
        expect(Object.isFrozen(input.seller.registrations)).toBe(true);
      },
    );
  });

  describe('table sizes', () => {
    const sizes: [string, readonly { why: string }[], number][] = [
      ['SALE_CASES', SALE_CASES, 80],
      ['NEXUS_CASES', NEXUS_CASES, 44],
      ['SALE_INPUT_CASES', SALE_INPUT_CASES, 24],
    ];
    it.each(sizes)(
      '%s has at least its minimum of rows, each why unique and not empty',
      (_name, table, minimum) => {
        expect(typeof window).toBe(windowType);
        expect(table.length).toBeGreaterThanOrEqual(minimum);
        expect(table.every((c) => c.why.trim() !== '')).toBe(true);
        expect(new Set(table.map((c) => c.why)).size).toBe(table.length);
      },
    );
  });

  describe('SALE_CASES', () => {
    it('has at least 32 eu_vat and 34 us_sales_tax rows, each with a unique why and known codes', () => {
      expect(typeof window).toBe(windowType);
      expect(SALE_CASES.filter((c) => c.seller.regime === 'eu_vat').length).toBeGreaterThanOrEqual(
        32,
      );
      expect(
        SALE_CASES.filter((c) => c.seller.regime === 'us_sales_tax').length,
      ).toBeGreaterThanOrEqual(34);
      expect(new Set(SALE_CASES.map((c) => c.why)).size).toBe(SALE_CASES.length);
      for (const c of SALE_CASES) {
        expect(c.why.length).toBeGreaterThan(0);
        expect(() => codeById(SALE_CODES, c.chosen)).not.toThrow();
        if (c.expected.ok && c.expected.engine !== 'provider' && c.expected.code !== null) {
          expect(() => codeById(SALE_CODES, (c.expected as { code: string }).code)).not.toThrow();
        }
        if (!c.expected.ok && c.expected.issue === 'no_code_for_category') {
          expect(['K', 'AE', 'G', 'O']).toContain(c.lookup);
          expect(findIn(SALE_CODES)(c.seller.country, { category: c.lookup as never })).toBeNull();
        }
      }
    });
  });

  describe('determineSaleTax', () => {
    it.each(SALE_CASES)('$why', (c) => {
      expect(typeof window).toBe(windowType);
      const { calls, find } = recordingFind(c.catalog === 'eu_only' ? TAX_CODES : SALE_CODES);
      const input = {
        seller: c.seller,
        buyer: c.buyer,
        item: c.item,
        chosen: codeById(SALE_CODES, c.chosen),
        find,
      } as SaleTaxInput;
      const before = dataOf(input);
      const result = determineSaleTax(input);
      const e = c.expected;
      if (e.ok && e.engine === 'pack') {
        const code = codeById(SALE_CODES, e.code);
        expect(result).toEqual({
          ok: true,
          engine: 'pack',
          code,
          reason: e.reason,
          ...warningsOf(c, e.reason),
        });
        expect(result.ok && result.engine === 'pack' && result.code).toBe(code);
      } else if (e.ok && e.engine === 'none') {
        const code = e.code === null ? null : codeById(SALE_CODES, e.code);
        expect(result).toEqual({ ok: true, engine: 'none', code, reason: e.reason });
        expect(result.ok && result.engine === 'none' && result.code).toBe(code);
      } else {
        expect(result).toEqual(e);
      }
      expect(calls).toEqual(expectedCalls(c));
      expect(dataOf(input)).toBe(before);
    });

    it.each(SALE_CASES.filter((c) => c.seller.regime === 'eu_vat'))(
      'answers as determineTax does: $why',
      (c) => {
        expect(typeof window).toBe(windowType);
        const catalog = c.catalog === 'eu_only' ? TAX_CODES : SALE_CODES;
        const sale = recordingFind(catalog);
        const plain = recordingFind(catalog);
        const result = determineSaleTax({
          seller: c.seller,
          buyer: c.buyer,
          item: c.item,
          chosen: codeById(SALE_CODES, c.chosen),
          find: sale.find,
        });
        const want = determineTax(determineInputOf(c, plain.find));
        if (want.ok) {
          expect(result).toEqual({ ...want, engine: 'pack' });
          expect(result.ok && result.engine === 'pack' && result.code).toBe(want.code);
        } else {
          expect(result).toEqual({ ok: false, issue: want.issue });
        }
        expect(sale.calls).toEqual(plain.calls);
      },
    );

    it.each(SALE_CASES)('works on a deeply frozen input: $why', (c) => {
      expect(typeof window).toBe(windowType);
      const { find } = recordingFind(c.catalog === 'eu_only' ? TAX_CODES : SALE_CODES);
      const copy = structuredClone({
        seller: c.seller,
        buyer: c.buyer,
        item: c.item,
        chosen: codeById(SALE_CODES, c.chosen),
      });
      const input = deepFreeze({ ...copy, find } as SaleTaxInput);
      const before = dataOf(input);
      expect(() => determineSaleTax(input)).not.toThrow();
      expect(dataOf(input)).toBe(before);
    });

    it.each(SALE_INPUT_CASES)('refuses as checkSaleInput does: $why', (c) => {
      expect(typeof window).toBe(windowType);
      if (c.error === null) {
        expect(() => determineSaleTax(c.input as SaleTaxInput)).not.toThrow();
      } else {
        const klass = c.error === 'TypeError' ? TypeError : RangeError;
        const other = c.error === 'TypeError' ? RangeError : TypeError;
        let caught: unknown = null;
        try {
          determineSaleTax(c.input as SaleTaxInput);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(klass);
        expect(caught).not.toBeInstanceOf(other);
      }
    });

    it.each(DETERMINE_CASES)('eu_vat answers as determineTax on the T15T row: $why', (c) => {
      expect(typeof window).toBe(windowType);
      const sale = recordingFind(TAX_CODES);
      const plain = recordingFind(TAX_CODES);
      const input = saleInputOf(c, sale.find);
      const before = dataOf(input);
      const direct = {
        seller: c.seller,
        buyer: c.buyer,
        supply: c.supply,
        servicePlace: c.servicePlace,
        chosen: codeById(TAX_CODES, c.chosen),
        find: plain.find,
      };
      if ('error' in c.expected) {
        expect(() => determineTax(direct)).toThrow(RangeError);
        expect(() => determineSaleTax(input)).toThrow(RangeError);
      } else {
        const want = determineTax(direct);
        const got = determineSaleTax(input);
        if (want.ok) {
          expect(got).toEqual({ ...want, engine: 'pack' });
          expect(got.ok && got.engine === 'pack' && got.code).toBe(want.code);
        } else {
          expect(got).toEqual({ ok: false, issue: want.issue });
        }
      }
      expect(sale.calls).toEqual(plain.calls);
      expect(dataOf(input)).toBe(before);
    });
  });

  describe('nexus arithmetic', () => {
    const periodRows = NEXUS_CASES.flatMap((c) => (c.kind === 'period' ? [c] : []));
    const statusRows = NEXUS_CASES.flatMap((c) => (c.kind === 'status' ? [c] : []));

    it('has at least 44 rows, each with a unique why', () => {
      expect(typeof window).toBe(windowType);
      expect(NEXUS_CASES.length).toBeGreaterThanOrEqual(44);
      expect(new Set(NEXUS_CASES.map((c) => c.why)).size).toBe(NEXUS_CASES.length);
      for (const c of NEXUS_CASES) expect(c.why.length).toBeGreaterThan(0);
    });

    it.each(periodRows)('nexusPeriod: $why', (c) => {
      expect(typeof window).toBe(windowType);
      const rule = deepFreeze({ period: c.period });
      const run = () => nexusPeriod(rule as never, c.day as never);
      if ('error' in c.expected) {
        const klass = c.expected.error === 'TypeError' ? TypeError : RangeError;
        const other = c.expected.error === 'TypeError' ? RangeError : TypeError;
        let caught: unknown = null;
        try {
          run();
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(klass);
        expect(caught).not.toBeInstanceOf(other);
      } else {
        const first = run();
        expect(first).toEqual(c.expected);
        // A new array of new objects on each call.
        const second = run();
        expect(second).toEqual(first);
        expect(second).not.toBe(first);
        second.forEach((range, i) => {
          expect(range).not.toBe(first[i]);
        });
        first[0] = { from: 'changed', to: 'changed' };
        expect(run()).toEqual(c.expected);
      }
    });

    it('nexusPeriod throws a TypeError for a rule that is not an object, before the day', () => {
      expect(typeof window).toBe(windowType);
      for (const rule of [null, undefined, 'rolling_12_months', 12]) {
        for (const day of ['2026-12-20', '1900-01-01', 'not a day']) {
          expect(() => nexusPeriod(rule as never, day)).toThrow(TypeError);
        }
      }
    });

    it.each(statusRows)('nexusStatus: $why', (c) => {
      expect(typeof window).toBe(windowType);
      const run = (rule: unknown, totals: unknown) => nexusStatus(rule as never, totals as never);
      if ('error' in c.expected) {
        const klass = c.expected.error === 'TypeError' ? TypeError : RangeError;
        const other = c.expected.error === 'TypeError' ? RangeError : TypeError;
        let caught: unknown = null;
        try {
          run(c.rule, c.totals);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(klass);
        expect(caught).not.toBeInstanceOf(other);
      } else {
        const { reached, rangeIndex } = c.expected;
        const totals = c.totals as { range: unknown }[];
        const got = run(c.rule, totals);
        expect(got.reached).toBe(reached);
        if (rangeIndex === null) {
          expect(got.range).toBeNull();
        } else {
          expect(got.range).toBe((totals[rangeIndex] as { range: unknown }).range);
        }
        expect(Object.keys(got).sort()).toEqual(['range', 'reached']);
      }
    });

    it.each(statusRows.filter((c) => !('error' in c.expected)))(
      'nexusStatus works on a deeply frozen input: $why',
      (c) => {
        expect(typeof window).toBe(windowType);
        const rule = deepFreeze(structuredClone(c.rule));
        const totals = deepFreeze(structuredClone(c.totals)) as { range: unknown }[];
        const before = JSON.stringify([rule, totals]);
        const got = nexusStatus(rule as never, totals as never);
        const e = c.expected as { reached: boolean; rangeIndex: number | null };
        expect(got.reached).toBe(e.reached);
        if (e.rangeIndex !== null) {
          expect(got.range).toBe((totals[e.rangeIndex] as { range: unknown }).range);
        }
        expect(JSON.stringify([rule, totals])).toBe(before);
      },
    );
  });
}
