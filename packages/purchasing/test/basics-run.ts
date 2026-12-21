// Registers the fixed cases of `math-cases.ts` and `lines-cases.ts` against the package entry, one
// test per case. `basics.test.ts` (happy-dom) and `basics.node.test.ts` (node) both call it, so the
// two environments run the same tests; each test first asserts its environment.
import { describe, expect, it } from 'vitest';
import {
  applyPercent,
  checkReceipt,
  checkReceiptReversal,
  closeLine,
  invoiceStateOf,
  openQuantity,
  PurchaseMathError,
  parsePercent,
  receiptStateOf,
  roundDiv,
  toInvoice,
} from '../src/index.ts';
import { LINES_CASES } from './lines-cases.ts';
import { type BasicsCase, MATH_CASES } from './math-cases.ts';

/** The functions a case may name; a case calls one of these by name, never through `eval`. */
const FUNCTIONS: Record<string, (...args: never[]) => unknown> = {
  roundDiv,
  parsePercent,
  applyPercent,
  openQuantity,
  checkReceipt,
  checkReceiptReversal,
  closeLine,
  receiptStateOf,
  invoiceStateOf,
  toInvoice,
};

/** A JSON text of `value` in which a bigint is written `'<n>n'`. */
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
    expect(fn?.(...c.args)).toEqual(c.expected.value);
  }
  expect(snapshot(c.args)).toBe(before);
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerBasicsTests(windowType: 'object' | 'undefined'): void {
  describe('math.ts', () => {
    it.each(MATH_CASES)('$why', (c) => runCase(c, windowType));
  });
  describe('lines.ts', () => {
    it.each(LINES_CASES)('$why', (c) => runCase(c, windowType));
  });
}
