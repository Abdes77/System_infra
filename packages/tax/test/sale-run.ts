// Registers the tests of the tables of `sale-cases.ts` against `src/sale.ts`, one test per row.
// `sale.test.ts` (happy-dom) and `sale.node.test.ts` (node) both call it, so the two environments
// run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import { checkSaleInput, type SaleTaxInput } from '../src/sale.ts';
import { SALE_INPUT_CASES, SALE_INPUT_VALID } from './sale-cases.ts';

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
}
