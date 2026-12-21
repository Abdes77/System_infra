// Registers the fixed cases of `match-cases.ts` and `grni-cases.ts` against the package entry, one
// test per case, plus one sequence on a single order line. `matching.test.ts` (happy-dom) and
// `matching.node.test.ts` (node) both call it, so the two environments run the same tests; each
// test first asserts its environment.
import { describe, expect, it } from 'vitest';
import { grniClearing, matchLine, matchStateOf, PurchaseMathError } from '../src/index.ts';
import { GRNI_CASES } from './grni-cases.ts';
import { MATCH_CASES } from './match-cases.ts';
import type { BasicsCase } from './math-cases.ts';

/** The functions a case may name; a case calls one of these by name, never through `eval`. */
const FUNCTIONS: Record<string, (...args: never[]) => unknown> = {
  matchLine,
  matchStateOf,
  grniClearing,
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

const Q = 1_000_000n;

/**
 * One stock line: receipts at different values, invoices, a receipt reversal re-averaged with
 * `qty: 0n`, a credit and a last invoice. Every expected amount is derived by hand; at the end the
 * line is received and invoiced in full and GRNI for it is exactly 0.
 */
function runSequence(windowType: 'object' | 'undefined'): void {
  expect(typeof window).toBe(windowType);
  let receivedQty = 3n * Q; // receipts of 1 at 333 and 2 at 700
  let receivedValue = 1033n;
  let invoiced = 0n;
  let cleared = 0n;
  const booked: bigint[] = [];
  const invoice = (qty: bigint, expected: bigint): void => {
    const r = grniClearing({
      receivedQty,
      receivedValue,
      invoicedBefore: invoiced,
      clearedBefore: cleared,
      qty,
      netBase: 0n,
    });
    expect(r.grni).toBe(expected);
    expect(r.clearedAfter).toBe(cleared + r.grni);
    invoiced += qty;
    cleared = r.clearedAfter;
    booked.push(r.grni);
  };
  invoice(1n * Q, 344n); // 1033 / 3 = 344.33
  receivedQty += 1n * Q; // a receipt of 1 at 250
  receivedValue += 250n;
  invoice(2n * Q, 618n); // 3 × 1283 / 4 = 962.25, minus 344
  receivedQty -= 1n * Q; // the receipt of 1 at 250 is reversed, then re-averaged
  receivedValue -= 250n;
  invoice(0n, 71n); // 3 of 3 invoiced: the whole 1033, minus 962
  const credit = matchLine({
    policy: 'three_way',
    stock: true,
    line: { ordered: 3n * Q, cancelled: 0n, received: receivedQty, invoiced },
    qty: -1n * Q,
    orderUnitPrice: 344n,
    orderDiscount: null,
    unitPrice: 344n,
    discount: null,
    quantityTolerance: '0',
    priceTolerance: '0',
  });
  expect(credit).toEqual({
    ok: true,
    issue: null,
    after: { ordered: 3n * Q, cancelled: 0n, received: 3n * Q, invoiced: 2n * Q },
  });
  invoice(-1n * Q, -344n); // 2 × 1033 / 3 = 688.67, rounded to 689, minus 1033
  invoice(1n * Q, 344n); // back to 3 of 3: the whole 1033, minus 689
  const total = booked.reduce((t, x) => t + x, 0n);
  expect(invoiced).toBe(receivedQty);
  expect(total).toBe(receivedValue);
  expect(receivedValue - cleared).toBe(0n);
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerMatchingTests(windowType: 'object' | 'undefined'): void {
  describe('match.ts', () => {
    it.each(MATCH_CASES)('$why', (c) => runCase(c, windowType));
  });
  describe('grni.ts', () => {
    it.each(GRNI_CASES)('$why', (c) => runCase(c, windowType));
    it('a stock line received and invoiced in full leaves exactly 0 on GRNI, through a reversal and a credit', () =>
      runSequence(windowType));
  });
}
