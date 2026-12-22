import { describe, expect, it } from 'vitest';
import { type PaymentPostingInput, paymentEntry, settlementLine } from '../../src/index.ts';
import { accountMap } from '../helpers/account-map.ts';
import { PAYMENT_CASES, SETTLEMENT_CASES } from './payment-cases.ts';

const ROLES = {
  bank: 'acc-1930',
  card: 'acc-1580',
  cash: 'acc-1910',
  other_payment: 'acc-1940',
  receivables: 'acc-1510',
  fx_gain: 'acc-3960',
  fx_loss: 'acc-7960',
};

function sound(): PaymentPostingInput {
  return { method: 'bank', bankBase: 1000, clearedBase: 1000, customerId: 'cust-1', refund: false };
}

type Case = (typeof PAYMENT_CASES)[number];

function missingRole(c: { expected: Case['expected'] }): string | undefined {
  return !c.expected.ok && c.expected.issue.code === 'account_missing'
    ? c.expected.issue.role
    : undefined;
}

describe('paymentEntry', () => {
  it('has the cases the step asks for', () => {
    expect(PAYMENT_CASES.length).toBeGreaterThanOrEqual(24);
    expect(new Set(PAYMENT_CASES.map((c) => c.name)).size).toBe(PAYMENT_CASES.length);
    const count = (pred: (c: Case) => boolean) => PAYMENT_CASES.filter(pred).length;
    for (const method of ['bank', 'card', 'cash', 'other'] as const) {
      expect(
        count((c) => c.input.method === method),
        method,
      ).toBeGreaterThanOrEqual(2);
    }
    const gain = (c: Case) => c.expected.ok && c.input.bankBase > c.input.clearedBase;
    const loss = (c: Case) => c.expected.ok && c.input.bankBase < c.input.clearedBase;
    expect(count((c) => c.input.refund)).toBeGreaterThanOrEqual(4);
    expect(count(gain)).toBeGreaterThanOrEqual(4);
    expect(count(loss)).toBeGreaterThanOrEqual(4);
    expect(count((c) => c.input.refund && gain(c))).toBeGreaterThanOrEqual(1);
    expect(count((c) => c.input.refund && loss(c))).toBeGreaterThanOrEqual(1);
    for (const role of [
      'bank',
      'card',
      'cash',
      'other_payment',
      'receivables',
      'fx_gain',
      'fx_loss',
    ]) {
      expect(
        count((c) => !(role in c.roles) && missingRole(c) === role),
        role,
      ).toBeGreaterThanOrEqual(1);
    }
    expect(count((c) => c.input.bankBase === 0 && c.expected.ok)).toBeGreaterThanOrEqual(1);
    expect(count((c) => c.input.customerId === null && c.expected.ok)).toBeGreaterThanOrEqual(1);
    expect(
      count(
        (c) => c.expected.ok && new Set(Object.values(c.roles)).size < Object.keys(c.roles).length,
      ),
    ).toBeGreaterThanOrEqual(1);
  });

  it.each(PAYMENT_CASES)('$name', ({ input, roles, expected }) => {
    expect(paymentEntry(input, accountMap(roles))).toStrictEqual(expected);
  });

  it('throws RangeError for an amount that is not a safe integer of at least 0', () => {
    for (const bad of [Number.NaN, Infinity, 1.5, -1, 2 ** 53]) {
      expect(() => paymentEntry({ ...sound(), bankBase: bad }, accountMap(ROLES))).toThrow(
        RangeError,
      );
      expect(() => paymentEntry({ ...sound(), clearedBase: bad }, accountMap(ROLES))).toThrow(
        RangeError,
      );
    }
  });

  it('throws RangeError when both amounts are 0', () => {
    const input = { ...sound(), bankBase: 0, clearedBase: 0 };
    expect(() => paymentEntry(input, accountMap(ROLES))).toThrow(RangeError);
    expect(() => paymentEntry({ ...input, refund: true }, accountMap(ROLES))).toThrow(RangeError);
  });

  it('throws RangeError before any refusal', () => {
    expect(() => paymentEntry({ ...sound(), bankBase: -5 }, accountMap({}))).toThrow(RangeError);
  });

  it('does not change its input', () => {
    const input = { ...sound(), bankBase: 1100, refund: true };
    const copy = structuredClone(input);
    paymentEntry(input, accountMap(ROLES));
    expect(input).toEqual(copy);
  });
});

describe('settlementLine', () => {
  it('has the cases the step asks for', () => {
    expect(SETTLEMENT_CASES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(SETTLEMENT_CASES.map((c) => c.name)).size).toBe(SETTLEMENT_CASES.length);
    const count = (pred: (c: (typeof SETTLEMENT_CASES)[number]) => boolean) =>
      SETTLEMENT_CASES.filter(pred).length;
    expect(count((c) => c.left > 0 && c.expected.ok)).toBeGreaterThanOrEqual(2);
    expect(count((c) => c.left < 0 && c.expected.ok)).toBeGreaterThanOrEqual(2);
    expect(count((c) => c.left === 0)).toBeGreaterThanOrEqual(1);
    expect(count((c) => missingRole(c) !== undefined)).toBeGreaterThanOrEqual(2);
  });

  it.each(SETTLEMENT_CASES)('$name', ({ left, roles, customerId, expected }) => {
    const result =
      customerId === undefined
        ? settlementLine(left, accountMap(roles))
        : settlementLine(left, accountMap(roles), customerId);
    expect(result).toStrictEqual(expected);
  });

  it('throws RangeError for a left amount that is not a safe integer', () => {
    for (const bad of [Number.NaN, -Infinity, 0.5, -(2 ** 53), 2 ** 53]) {
      expect(() => settlementLine(bad, accountMap(ROLES))).toThrow(RangeError);
      expect(() => settlementLine(bad, accountMap({}))).toThrow(RangeError);
    }
  });
});
