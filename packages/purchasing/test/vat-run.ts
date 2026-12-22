// Registers the fixed cases of `determine-cases.ts` and `calculate-cases.ts` against the package
// entry, one test per case. `vat.test.ts` (happy-dom) and `vat.node.test.ts` (node) both call it, so
// the two environments run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import {
  allocate,
  applyStatedTax,
  calculatePurchase,
  determinePurchaseTax,
  PurchaseMathError,
} from '../src/index.ts';
import { CALCULATE_CASES } from './calculate-cases.ts';
import { DETERMINE_CASES } from './determine-cases.ts';
import type { BasicsCase } from './math-cases.ts';

/** The functions a case may name; a case calls one of these by name, never through `eval`. */
const FUNCTIONS: Record<string, (...args: never[]) => unknown> = {
  determinePurchaseTax,
  calculatePurchase,
  applyStatedTax,
  allocate,
};

/** A JSON text of `value` in which a bigint is written `'<n>n'` (functions are left out). */
function snapshot(value: unknown): string {
  return JSON.stringify(value, (_key, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x));
}

function runCase(c: BasicsCase, windowType: 'object' | 'undefined'): void {
  expect(typeof window).toBe(windowType);
  const fn = FUNCTIONS[c.fn] as ((...args: readonly unknown[]) => unknown) | undefined;
  expect(fn, `no function ${c.fn}`).toBeTypeOf('function');
  const before = snapshot(c.args);
  if ('throws' in c.expected) {
    let caught: unknown = null;
    try {
      fn?.(...c.args);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PurchaseMathError);
    const error = caught as PurchaseMathError;
    expect(error.code).toBe(c.expected.throws);
    expect(error.message).toBe(c.expected.throws);
    expect(error.name).toBe('PurchaseMathError');
  } else {
    const result = fn?.(...c.args);
    expect(result).toEqual(c.expected.value);
    // Results are new objects: never the input calculation or parts array.
    if (c.fn === 'allocate') expect(result).not.toBe(c.args[0]);
    if (c.fn === 'applyStatedTax') {
      const r = result as { ok: boolean; calc?: { rows: unknown[] } };
      const input = c.args[0] as { rows: unknown[] };
      if (r.ok) {
        expect(r.calc).not.toBe(input);
        expect(r.calc?.rows).not.toBe(input.rows);
      }
    }
  }
  expect(snapshot(c.args)).toBe(before);
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerVatTests(windowType: 'object' | 'undefined'): void {
  describe('tax.ts', () => {
    it.each(DETERMINE_CASES)('$why', (c) => runCase(c, windowType));
  });
  describe('calculate.ts', () => {
    it.each(CALCULATE_CASES)('$why', (c) => runCase(c, windowType));
  });
}
