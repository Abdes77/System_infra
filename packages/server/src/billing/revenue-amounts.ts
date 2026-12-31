// From Stripe's objects to revenue rows: what a paid invoice gives and what a refund or dispute
// takes back (rules M1 to M9 of "what a company paid"). Pure: no clock, no database, no network.
// All sums are `BigInt`; a row leaves with a safe integer or a `RangeError` is thrown.
// Amounts stay Stripe's numbers, in Stripe's smallest unit of the currency, which for some (HUF,
// ISK) is not the platform's minor unit: revenue-window.ts turns them when a value is counted.
// Whether the subscription is a company's (M1) is the database's to decide (`revenue_put`).
import type { RevenueRowInput, RevenueSource } from '@erp/db';
import { roundHalfAway } from '@erp/money';
import type Stripe from 'stripe';

/** The largest whole number not above `n / d`; `d` is above 0. */
const floorDiv = (n: bigint, d: bigint): bigint => (n % d < 0n ? n / d - 1n : n / d);

const sumOf = (amounts: readonly number[]): bigint =>
  amounts.reduce((sum, amount) => sum + BigInt(amount), 0n);

function safeNumber(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new RangeError('the amount is not a safe integer');
  return number;
}

/** `total` shared out over `weights` so that the parts add up to it (M5). */
export function shareOut(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, weight) => a + weight, 0n);
  if (sum === 0n) return weights.map((_, i) => (i === 0 ? total : 0n));
  const sign = sum < 0n ? -1n : 1n;
  const bottom = sum * sign;
  const parts = weights.map((weight, index) => {
    const top = total * weight * sign;
    const part = floorDiv(top, bottom);
    return { index, part, rest: top - part * bottom };
  });
  const shares = parts.map((p) => p.part);
  // The rests add up to a multiple of `bottom`, so fewer units are left than there are lines.
  let left = total - shares.reduce((a, share) => a + share, 0n);
  const byRest = [...parts].sort((a, b) =>
    a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1,
  );
  for (const { index, part } of byRest) {
    if (left === 0n) break;
    shares[index] = part + 1n;
    left -= 1n;
  }
  return shares;
}

interface Money {
  subscription: string;
  total: bigint;
  /** The invoice's money without tax. */
  net: bigint;
  /** What was paid through Stripe. */
  paid: bigint;
}

/** M1 and M2: the money of an invoice that gives rows, or null. */
function moneyOf(invoice: Stripe.Invoice): Money | null {
  if (invoice.status !== 'paid' || invoice.parent?.type !== 'subscription_details') return null;
  const named = invoice.parent.subscription_details?.subscription;
  const subscription = typeof named === 'string' ? named : named?.id;
  if (!subscription) return null;
  const total = BigInt(invoice.total);
  const net =
    invoice.total_excluding_tax === null
      ? total - sumOf((invoice.total_taxes ?? []).map((tax) => tax.amount))
      : BigInt(invoice.total_excluding_tax);
  const paid = BigInt(invoice.amount_paid) - BigInt(invoice.amount_paid_off_stripe ?? 0);
  if (total <= 0n || paid <= 0n) return null;
  return { subscription, total, net, paid };
}

/** M4: the line's amount without its discounts and the tax inside its price. */
function weightOf(line: Stripe.InvoiceLineItem): bigint {
  const inside = (line.taxes ?? []).filter((tax) => tax.tax_behavior === 'inclusive');
  return (
    BigInt(line.amount) -
    sumOf((line.discount_amounts ?? []).map((discount) => discount.amount)) -
    sumOf(inside.map((tax) => tax.amount))
  );
}

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

/** `amount`, without tax, shared over the lines (M5, M6, M8); parts of 0 give no row. */
function rowsOver(
  source: RevenueSource,
  sourceId: string,
  amount: bigint,
  sign: 1n | -1n,
  subscription: string,
  invoice: Stripe.Invoice,
  lines: readonly Stripe.InvoiceLineItem[],
): RevenueRowInput[] {
  const shares = shareOut(amount, lines.map(weightOf));
  const paidAt = iso(invoice.status_transitions.paid_at ?? invoice.created);
  return lines.flatMap((line, i) => {
    const share = (shares[i] ?? 0n) * sign;
    if (share === 0n) return [];
    return [
      {
        source,
        sourceId,
        line: line.id,
        invoice: invoice.id,
        subscription,
        amountMinor: safeNumber(share),
        currency: invoice.currency.toUpperCase(),
        paidAt,
        periodFrom: iso(line.period.start),
        periodTo: iso(line.period.end),
      },
    ];
  });
}

/** The rows of a paid invoice (M1 to M6); empty when it gives none. `lines` is every line. */
export function invoiceRows(
  invoice: Stripe.Invoice,
  lines: readonly Stripe.InvoiceLineItem[],
): RevenueRowInput[] {
  const money = moneyOf(invoice);
  if (money === null) return [];
  const { subscription, total, net, paid } = money;
  const amount = roundHalfAway(net * paid, total);
  return rowsOver('invoice', invoice.id, amount, 1n, subscription, invoice, lines);
}

/** The rows of a refund or dispute of that invoice's charge (M7 to M9). `amount` is positive, tax included. */
export function returnRows(
  source: 'refund' | 'refund_failed' | 'dispute' | 'dispute_won',
  id: string,
  amount: number,
  invoice: Stripe.Invoice,
  lines: readonly Stripe.InvoiceLineItem[],
): RevenueRowInput[] {
  const money = moneyOf(invoice);
  if (money === null) return [];
  const { subscription, total, net } = money;
  const withoutTax = roundHalfAway(BigInt(amount) * net, total);
  const sign = source === 'refund' || source === 'dispute' ? -1n : 1n;
  return rowsOver(source, id, withoutTax, sign, subscription, invoice, lines);
}
