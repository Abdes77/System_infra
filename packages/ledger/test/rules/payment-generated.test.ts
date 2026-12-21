// @vitest-environment node
// Track T18A's KPI KA2 at rule level: 1,000 generated part-payment sequences, refunds included,
// each leave exactly 0 on the invoice's receivable once `settlementLine` empties what is left.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  checkEntry,
  type EntryLine,
  paymentEntry,
  type RuleResult,
  reverseLines,
  settlementLine,
} from '../../src/index.ts';
import { accountMap } from '../helpers/account-map.ts';
import { generatePaymentSequences, PAYMENT_SEED } from './payment-generate.ts';

const SEQUENCES = generatePaymentSequences(PAYMENT_SEED, 1000);
const RESULTS: RuleResult[][] = SEQUENCES.map(({ roles, payments }) =>
  payments.map((p) => paymentEntry(p, accountMap(roles))),
);

function sequenceAt(i: number) {
  return SEQUENCES[i] as (typeof SEQUENCES)[number];
}

/** The lines of a sound result; an empty list for a refusal (the `ok` property reports those). */
function linesOf(result: RuleResult | undefined): EntryLine[] {
  return result?.ok ? result.lines : [];
}

/** Debit minus credit of the lines on `accountId`. */
function net(lines: readonly EntryLine[], accountId: string): number {
  return lines.reduce((sum, l) => (l.accountId === accountId ? sum + l.debit - l.credit : sum), 0);
}

/** What the payments leave on the receivable of sequence `i` (debit positive). */
function leftAt(i: number): number {
  const { roles, receivable } = sequenceAt(i);
  const account = roles.receivables as string;
  return (RESULTS[i] ?? []).reduce((sum, r) => sum + net(linesOf(r), account), receivable);
}

/** The first 20 indices where `holds` is false or throws. */
function failing(holds: (i: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < SEQUENCES.length && out.length < 20; i++) {
    let ok = false;
    try {
      ok = holds(i);
    } catch {
      ok = false;
    }
    if (!ok) out.push(i);
  }
  return out;
}

describe('paymentEntry and settlementLine over 1,000 generated payment sequences', () => {
  it('generates the same sequences for one seed, as the step asks', { timeout: 30_000 }, () => {
    expect(SEQUENCES).toHaveLength(1000);
    expect(generatePaymentSequences(PAYMENT_SEED, 100)).toEqual(SEQUENCES.slice(0, 100));
    const payments = SEQUENCES.flatMap((s) => s.payments);
    expect(payments.filter((p) => p.refund).length).toBeGreaterThanOrEqual(50);
    expect(new Set(payments.map((p) => p.method)).size).toBe(4);
    expect(SEQUENCES.filter((s) => s.customerId === null).length).toBeGreaterThan(100);
    expect(SEQUENCES.filter((s) => s.payments.length >= 2).length).toBeGreaterThan(500);
    expect(payments.some((p) => p.bankBase > p.clearedBase)).toBe(true);
    expect(payments.some((p) => p.bankBase < p.clearedBase)).toBe(true);
    expect(
      failing((i) => {
        const { roles, payments: list } = sequenceAt(i);
        const others = Object.entries(roles).filter(([role]) => role !== 'receivables');
        return (
          Object.keys(roles).length === 7 &&
          others.every(([, account]) => account !== roles.receivables) &&
          list.every((p) => p.bankBase > 0 || p.clearedBase > 0)
        );
      }),
    ).toEqual([]);
  });

  it('leaves cents on the receivable in many sequences', { timeout: 30_000 }, () => {
    expect(SEQUENCES.filter((_, i) => leftAt(i) !== 0).length).toBeGreaterThanOrEqual(100);
    // Each distinct part-payment rounds by at most half a minor unit.
    expect(failing((i) => Math.abs(leftAt(i)) <= 2)).toEqual([]);
  });

  it('posts every payment', { timeout: 30_000 }, () => {
    expect(failing((i) => (RESULTS[i] ?? []).every((r) => r.ok))).toEqual([]);
  });

  it('gives every payment a balanced entry', { timeout: 30_000 }, () => {
    expect(
      failing((i) => (RESULTS[i] ?? []).every((r) => r.ok && checkEntry(r.lines).length === 0)),
    ).toEqual([]);
  });

  it('clears the receivable by the amount cleared, with the partner', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { roles, customerId, payments } = sequenceAt(i);
        const account = roles.receivables as string;
        return payments.every((p, k) => {
          const lines = linesOf(RESULTS[i]?.[k]);
          const onReceivables = lines.filter((l) => l.accountId === account);
          const partnerOk = lines.every((l) =>
            l.accountId === account && customerId !== null
              ? l.partnerId === customerId
              : !('partnerId' in l),
          );
          return (
            partnerOk &&
            onReceivables.length === (p.clearedBase === 0 ? 0 : 1) &&
            net(lines, account) === (p.refund ? p.clearedBase : -p.clearedBase)
          );
        });
      }),
    ).toEqual([]);
  });

  it("gives a refund the payment's lines reversed", { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { roles, payments } = sequenceAt(i);
        return payments.every((p, k) => {
          if (!p.refund) return true;
          const asPayment = paymentEntry({ ...p, refund: false }, accountMap(roles));
          return (
            asPayment.ok &&
            isDeepStrictEqual(linesOf(RESULTS[i]?.[k]), reverseLines(asPayment.lines))
          );
        });
      }),
    ).toEqual([]);
  });

  it('leaves exactly 0 on the receivable after the settlement', { timeout: 30_000 }, () => {
    expect(
      failing((i) => {
        const { roles, customerId } = sequenceAt(i);
        const account = roles.receivables as string;
        const left = leftAt(i);
        const settlement = settlementLine(left, accountMap(roles), customerId);
        if (!settlement.ok) return false;
        if (left !== 0 && checkEntry(settlement.lines).length !== 0) return false;
        if (left === 0 && settlement.lines.length !== 0) return false;
        return left + net(settlement.lines, account) === 0;
      }),
    ).toEqual([]);
  });
});
