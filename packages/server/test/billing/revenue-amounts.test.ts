// From Stripe's objects to revenue rows: the 28 money stories, worked out by hand, and random
// sharing-outs. The 2,000 generated histories stand in revenue-window.test.ts, which also makes
// their values from the rows.
import type { RevenueRowInput } from '@erp/db';
import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../ads-signals/test/random.ts';
import { invoiceRows, returnRows, shareOut } from '../../src/billing/revenue-amounts.ts';
import { MONEY_STORIES } from './revenue-stories/invoices.ts';
import { invoiceOf, linesOf } from './revenue-stories/shapes.ts';

const add = (numbers: readonly bigint[]) => numbers.reduce((sum, n) => sum + n, 0n);
const size = (n: bigint) => (n < 0n ? -n : n);
const key = (row: RevenueRowInput) => `${row.source} ${row.sourceId} ${row.line}`;
const sorted = (rows: readonly RevenueRowInput[]) =>
  [...rows].sort((a, b) => key(a).localeCompare(key(b)));

describe('the rows of the money stories', () => {
  it.each(MONEY_STORIES)('$id: $title', (story) => {
    const rows = [
      ...invoiceRows(story.invoice, story.lines),
      ...story.returns.flatMap((back) =>
        returnRows(back.source, back.id, back.amount, story.invoice, story.lines),
      ),
    ];
    expect(sorted(rows)).toEqual(sorted(story.rows));
  });
});

const PERIOD = { from: '2025-06-01T00:00:00.000Z', to: '2025-07-01T00:00:00.000Z' };
const threeEqual = {
  id: 'in_three',
  subscription: 'sub_three',
  currency: 'eur',
  lines: ['a', 'b', 'c'].map((id) => ({ id: `il_${id}`, what: id, amount: 1, period: PERIOD })),
  total: 3,
  net: 3,
  paid: 3,
  paidAt: '2025-06-01T12:00:00.000Z',
};

describe('the edges', () => {
  it('rounding in proportion: 1.00 over three equal lines gives 34, 33 and 33', () => {
    const input = { ...threeEqual, total: 100, net: 100, paid: 100 };
    const rows = invoiceRows(invoiceOf(input), linesOf(input));
    expect(rows.map((row) => row.amountMinor)).toEqual([34, 33, 33]);
  });

  it('gives the whole amount to the first line when the weights add up to 0', () => {
    expect(shareOut(7n, [5n, -5n])).toEqual([7n, 0n]);
    expect(shareOut(7n, [])).toEqual([]);
  });

  it('gives no row for a return of an invoice that gives none', () => {
    const input = { ...threeEqual, paid: 3, paidOffStripe: 3 };
    expect(returnRows('refund', 're_1', 3, invoiceOf(input), linesOf(input))).toEqual([]);
  });

  it('reads the subscription also when it is an object', () => {
    const invoice = invoiceOf(threeEqual);
    const details = invoice.parent?.subscription_details;
    if (details) details.subscription = { id: 'sub_three' } as Stripe.Subscription;
    expect(invoiceRows(invoice, linesOf(threeEqual))[0]?.subscription).toBe('sub_three');
  });

  it('refuses an amount a JavaScript number cannot hold', () => {
    const invoice = {
      ...invoiceOf(threeEqual),
      total: 1,
      total_excluding_tax: 2 ** 52,
      amount_paid: 4,
    };
    expect(() => invoiceRows(invoice, linesOf(threeEqual).slice(0, 1))).toThrow(RangeError);
  });
});

/** 1,000 amounts and weights whose sum is not 0, the same on every machine. */
function cases(seed: number) {
  const random = seeded(seed);
  const signed = () => BigInt(random.size(9)) * (random.chance(30) ? -1n : 1n);
  return Array.from({ length: 1000 }, () => {
    const total = random.chance(5) ? 0n : signed();
    const weights = Array.from({ length: random.between(1, 12) }, () =>
      random.chance(10) ? 0n : random.chance(20) ? 100n : signed(),
    );
    if (add(weights) === 0n) weights.push(1n);
    return { total, weights, factor: signed() };
  });
}

describe('shareOut over random cases', () => {
  it('the parts of every case: their sum adds up to the total', () => {
    for (const { total, weights } of cases(5201)) {
      const parts = shareOut(total, weights);
      expect(parts).toHaveLength(weights.length);
      expect(add(parts)).toBe(total);
    }
  });

  it('no part is a whole unit away from its exact share', () => {
    for (const { total, weights } of cases(5202)) {
      const sum = add(weights);
      shareOut(total, weights).forEach((part, i) => {
        expect(size(part * sum - total * (weights[i] as bigint)) < size(sum)).toBe(true);
      });
    }
  });

  it('scaling all weights changes nothing', () => {
    for (const { total, weights, factor } of cases(5203)) {
      const scaled = weights.map((weight) => weight * factor);
      expect(shareOut(total, scaled)).toEqual(shareOut(total, weights));
    }
  });
});
