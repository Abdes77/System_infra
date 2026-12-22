// Registers the fixed cases of `edge-cases.ts` against the package entry, one test per case.
// `edge.test.ts` (happy-dom) and `edge.node.test.ts` (node) both call it, so the two environments
// run the same tests; each test first asserts its environment. Beyond the result, every value case
// checks that its result is a new object: it shares no object with its arguments nor with the
// result of a second call, and changing it changes no argument. A case with `calls` also checks
// the calls of its `find` and `selfRate` closures during the first call.
import { describe, expect, it } from 'vitest';
import {
  allocate,
  applyPercent,
  applyStatedTax,
  calculatePurchase,
  checkReceipt,
  closeLine,
  determinePurchaseTax,
  grniClearing,
  invoiceStateOf,
  matchLine,
  PurchaseMathError,
  parsePercent,
  receiptStateOf,
  roundDiv,
  toInvoice,
} from '../src/index.ts';
import { EDGE_CASES, type EdgeCase } from './edge-cases.ts';

/** The functions a case may name; a case calls one of these by name, never through `eval`. */
const FUNCTIONS: Record<string, (...args: never[]) => unknown> = {
  roundDiv,
  parsePercent,
  applyPercent,
  checkReceipt,
  closeLine,
  receiptStateOf,
  invoiceStateOf,
  toInvoice,
  matchLine,
  grniClearing,
  determinePurchaseTax,
  calculatePurchase,
  applyStatedTax,
  allocate,
};

/** A JSON text of `value` in which a bigint is written `'<n>n'` (functions are left out). */
function snapshot(value: unknown): string {
  return JSON.stringify(value, (_key, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x));
}

/** Every object and array reachable from `value` through its own enumerable properties. */
function objectsOf(value: unknown, into: Set<object> = new Set()): Set<object> {
  if (value === null || typeof value !== 'object' || into.has(value)) return into;
  into.add(value);
  for (const v of Object.values(value)) objectsOf(v, into);
  return into;
}

function runCase(c: EdgeCase, windowType: 'object' | 'undefined'): void {
  expect(typeof window).toBe(windowType);
  const fn = FUNCTIONS[c.fn] as ((...args: readonly unknown[]) => unknown) | undefined;
  expect(fn, `no function ${c.fn}`).toBeTypeOf('function');
  const before = snapshot(c.args);
  if (c.calls) c.calls.log.length = 0;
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
    if (c.calls) expect(c.calls.log).toEqual(c.calls.want);
  } else {
    const first = fn?.(...c.args);
    expect(first).toEqual(c.expected.value);
    if (c.calls) expect(c.calls.log).toEqual(c.calls.want);
    const second = fn?.(...c.args);
    expect(second).toEqual(c.expected.value);
    const inArgs = objectsOf(c.args);
    const inSecond = objectsOf(second);
    const inFirst = objectsOf(first);
    for (const o of inFirst) {
      expect(inArgs.has(o), 'a result object is an argument object').toBe(false);
      expect(inSecond.has(o), 'two calls share a result object').toBe(false);
    }
    // Changing the result changes no argument.
    for (const o of inFirst) (o as Record<string, unknown>).edgeProbe = 'changed';
    expect(second).toEqual(c.expected.value);
  }
  expect(snapshot(c.args)).toBe(before);
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerEdgeTests(windowType: 'object' | 'undefined'): void {
  describe('edge cases', () => {
    it.each(EDGE_CASES)('$why', (c) => runCase(c, windowType));
  });
}
