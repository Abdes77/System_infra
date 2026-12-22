// Registers the fixed cases of `payables-cases.ts` and `suggest-cases.ts` against the package entry,
// one test per case. `payables.test.ts` (happy-dom) and `payables.node.test.ts` (node) both call it.
import { describe, expect, it } from 'vitest';
import { checkPayment, paymentStateOf, suggestQuantity } from '../src/index.ts';
import { PAYABLES_CASES, type PayablesCase } from './payables-cases.ts';
import { SUGGEST_CASES } from './suggest-cases.ts';

const FUNCTIONS: Record<string, (...args: never[]) => unknown> = {
  paymentStateOf,
  checkPayment,
  suggestQuantity,
};

function snapshot(value: unknown): string {
  return JSON.stringify(value, (_key, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x));
}

function runCase(c: PayablesCase, windowType: 'object' | 'undefined'): void {
  expect(typeof window).toBe(windowType);
  const fn = FUNCTIONS[c.fn] as ((...args: readonly unknown[]) => unknown) | undefined;
  expect(fn, `no function ${c.fn}`).toBeTypeOf('function');
  const before = snapshot(c.args);
  expect(fn?.(...c.args)).toEqual(c.expected.value);
  expect(snapshot(c.args)).toBe(before);
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerPayablesTests(windowType: 'object' | 'undefined'): void {
  describe('payables.ts', () => {
    it.each(PAYABLES_CASES)('$why', (c) => runCase(c, windowType));
  });
  describe('suggest.ts', () => {
    it.each(SUGGEST_CASES)('$why', (c) => runCase(c, windowType));
  });
}
