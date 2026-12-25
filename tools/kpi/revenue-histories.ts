// Histories of companies that pay, change seats, get money back and are deleted, made from a seed in
// Stripe's shapes, and the right rows and values for them (KTB 10). The rules M1 to M15 are in
// autobuild/archive/TAB2/steps/TAB2-money.md.
//
// The arithmetic here judges the arithmetic of the product. So it shares nothing with it: no file of
// packages/server/src or packages/money/src is imported, numbers are fractions of two `BigInt`, and the
// sharing-out of M5 is done in another way (see `shares`). Where the two differ, one of them is wrong.
//
//   historyOf(seed)              what Stripe holds in the end, and in which order the app hears of it
//   expectedOf(history)          the right rows, and the right value of each unit
//   expectedWith(history, name)  the same with one planted fault: a comparison that misses it is blind
// The SDK is installed twice (two versions of @types/node), and the types of one do not fit the other: this is
// the one the builders of the stories use. Only its types are taken.

import { type Random, seeded } from '../../packages/ads-signals/test/random.ts';
import type Stripe from '../../packages/server/node_modules/stripe/esm/stripe.esm.node.js';
import {
  type InvoiceInput,
  invoiceOf,
  type LineInput,
  linesOf,
  type OwnedRow,
  type Period,
  type RevenueRow,
  type RevenueSource,
} from '../../packages/server/test/billing/revenue-stories/shapes.ts';

export interface History {
  seed: number;
  /** `key` and `person` are written as uuids, so that they can be the ids of a tenant and a user. */
  companies: readonly {
    key: string;
    person: string;
    subscription: string;
    signedUpAt: string;
    deletedAt: string | null;
  }[];
  /** What Stripe would hold in the end, ready to be planted in the stand-in. */
  stripe: {
    invoices: Stripe.Invoice[];
    /** Every line of each invoice, also beyond the ten the invoice carries. */
    lines: Record<string, Stripe.InvoiceLineItem[]>;
    invoicePayments: Stripe.InvoicePayment[];
    charges: Stripe.Charge[];
    refunds: Stripe.Refund[];
    disputes: Stripe.Dispute[];
    /** By time. Each holds its object as it was at that moment, not as it is in the end. */
    events: Stripe.Event[];
  };
  /**
   * What happens, in order: a company is set up (its key), an event reaches the app (some twice, some
   * never), the daily reading runs at that moment, a company is deleted.
   */
  deliveries: readonly (
    | { company: string }
    | { event: string }
    | { daily: string }
    | { delete: string }
  )[];
  /** `unit` is `user:<person>` or the key of a company; each stands here once. */
  units: readonly { unit: string; seenAt: string; afterHours: number; currency: string }[];
}

export interface Expected {
  rows: readonly (RevenueRow & { company: string })[];
  /** By `unit`. */
  values: Readonly<Record<string, number | null>>;
}

type Rates = Readonly<Record<string, Readonly<Record<string, string>>>>;
type Company = History['companies'][number];
type Unit = History['units'][number];
type Delivery = History['deliveries'][number];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The first and the last day of every history, both included. Only a paid period may end later. */
export const WINDOW: { from: string; to: string } = { from: '2025-06-01', to: '2026-06-20' };
const OPENS = Date.parse(WINDOW.from);
const CLOSES = Date.parse(WINDOW.to) + DAY;

const iso = (time: number): string => new Date(time).toISOString();
const seconds = (time: number): number => time / 1000;

// ---------- the rates ----------

/** The currencies that have a rate: units per EUR on the first day, without the point, and its digits. */
const RATED = [
  { currency: 'USD', first: 11_412, digits: 4 },
  { currency: 'SEK', first: 109_365, digits: 4 },
  { currency: 'JPY', first: 16_423, digits: 2 },
  { currency: 'KWD', first: 3493, digits: 4 },
  { currency: 'HUF', first: 39_512, digits: 2 },
];
/** Twelve days, Monday to Friday of the next week, on which the other rates are stored and this is not. */
const MISSING = { currency: 'SEK', from: '2025-11-03', to: '2025-11-14' };

function ratesOfWindow(): Rates {
  const random = seeded(4312);
  const days: Record<string, Readonly<Record<string, string>>> = {};
  const now = RATED.map((r) => ({ ...r, value: r.first }));
  for (let time = OPENS; time < CLOSES; time += DAY) {
    const weekday = new Date(time).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const day = iso(time).slice(0, 10);
    const rates: Record<string, string> = {};
    for (const rate of now) {
      const step = Math.floor(rate.value / 150);
      rate.value += random.between(-step, step);
      if (rate.currency === MISSING.currency && day >= MISSING.from && day <= MISSING.to) continue;
      const digits = String(rate.value).padStart(rate.digits + 1, '0');
      rates[rate.currency] = `${digits.slice(0, -rate.digits)}.${digits.slice(-rate.digits)}`;
    }
    days[day] = Object.freeze(rates);
  }
  return Object.freeze(days);
}

/** The same for every seed: ECB rates per EUR of each stored day of the window. */
export const RATES: Rates = ratesOfWindow();

// ---------- the arithmetic ----------

/** A fraction; `d` is above 0. */
interface Fraction {
  n: bigint;
  d: bigint;
}

const ZERO: Fraction = { n: 0n, d: 1n };

function reduced(n: bigint, d: bigint): Fraction {
  let a = n < 0n ? -n : n;
  let b = d < 0n ? -d : d;
  while (b !== 0n) [a, b] = [b, a % b];
  const by = d < 0n ? -a : a;
  return { n: n / by, d: d / by };
}
const plus = (a: Fraction, b: Fraction): Fraction => reduced(a.n * b.d + b.n * a.d, a.d * b.d);
const times = (a: Fraction, b: Fraction): Fraction => reduced(a.n * b.n, a.d * b.d);
const over = (a: Fraction, b: Fraction): Fraction => reduced(a.n * b.d, a.d * b.n);

/** The nearest whole number, a half away from zero: add a half to the size and cut the rest off. */
function rounded({ n, d }: Fraction): bigint {
  const size = ((n < 0n ? -n : n) * 2n + d) / (2n * d);
  return n < 0n ? -size : size;
}

/** `a × b / c` as a whole number. */
const part = (a: number, b: number, c: number): number =>
  Number(rounded(reduced(BigInt(a) * BigInt(b), BigInt(c))));

/** `value`, a decimal number in text, as a fraction. */
function decimal(value: string): Fraction {
  const [whole = '', digits = ''] = value.split('.');
  return reduced(BigInt(whole + digits), 10n ** BigInt(digits.length));
}

/** Names of planted faults: each is a wrong arithmetic someone could write. */
export const FAULTS: readonly string[] = [
  'tax not taken off',
  'balance ignored',
  'floor for every line',
  'the last line gets the rest',
  'a refund with tax',
  "the refund's own day for the rate",
  'a won dispute forgotten',
  'a failed refund forgotten',
  '30.4 days for a month',
  'money paid outside Stripe counted',
  'only the ten lines the invoice carries',
  'a pending refund counted',
  'the day the period begins for the rate',
  'a company older than the unit counted',
  'every row rounded by itself',
  "the platform's decimals for what Stripe holds",
];

/**
 * M11 leaves open whether a row that has no day in common with the goal, and no rate, makes the value null
 * or counts 0. Here it counts 0; `expectedWith` with this name gives the other reading. No history has a
 * unit on which the two differ, so either is right for the code.
 */
export const OPEN_QUESTION = 'a row without a common day asks for a rate';

/**
 * M5: `total` shared out in proportion to `weights`, unit after unit, each to the line that is furthest
 * behind its exact share (the earlier of two that are equally far behind).
 *
 * Why this gives what "take each share down, then the largest remainders" gives:
 * - While any line is a whole unit or more behind, the line furthest behind is such a line, so the unit
 *   does not take it past its exact share. So no line passes its share before every line is less than one
 *   unit behind, and a line that is less than one unit behind without being past stands on its share taken
 *   down.
 * - From that point on, how far a line is behind is the remainder of its share. The units still to be given
 *   are as many as the remainders add up to, which is less than one for each line with a remainder. So each
 *   goes to the largest remainder that has none yet: a line that got one is past its share, and the lines
 *   behind come first.
 * It holds from any start at which no line is past its exact share. Starting at 0 would do for weights
 * above 0; a line below 0 has to start lower. Starting two units below the share with its decimals cut off
 * is low enough for both, and saves giving out every single cent.
 */
export function shares(total: bigint, weights: readonly bigint[], below = 2n): bigint[] {
  let sum = weights.reduce((a, w) => a + w, 0n);
  if (sum === 0n) return weights.map((_, i) => (i === 0 ? total : 0n));
  const sign = sum < 0n ? -1n : 1n;
  sum *= sign;
  // Each line with its exact share times `sum`, a whole number.
  const lines = weights.map((w) => ({
    exact: total * w * sign,
    has: (total * w * sign) / sum - below,
  }));
  let left = total - lines.reduce((a, l) => a + l.has, 0n);
  for (; left > 0n; left -= 1n) {
    let next = lines[0];
    for (const line of lines) {
      if (next === undefined || line.exact - line.has * sum > next.exact - next.has * sum) {
        next = line;
      }
    }
    if (next !== undefined) next.has += 1n;
  }
  return lines.map((l) => l.has);
}

/** The largest whole number not above `n / d`, for the faults that share out wrongly. */
const floor = (n: bigint, d: bigint): bigint => {
  const f = reduced(n, d);
  return (f.n - (((f.n % f.d) + f.d) % f.d)) / f.d;
};

function sharesWith(fault: string, total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, w) => a + w, 0n);
  const wrong = fault === 'floor for every line' || fault === 'the last line gets the rest';
  if (!wrong || sum === 0n) return shares(total, weights);
  const down = weights.map((w) => floor(total * w, sum));
  if (fault === 'floor for every line') return down;
  const rest = total - down.reduce((a, s) => a + s, 0n);
  return down.map((s, i) => (i === down.length - 1 ? s + rest : s));
}

const idOf = (named: string | { id: string } | null | undefined): string | null =>
  typeof named === 'string' ? named : (named?.id ?? null);
const add = (numbers: readonly number[]): number => numbers.reduce((a, b) => a + b, 0);

/** M4: what a line weighs. */
function weightOf(line: Stripe.InvoiceLineItem): bigint {
  const off = add((line.discount_amounts ?? []).map((d) => d.amount));
  const inside = (line.taxes ?? []).filter((t) => t.tax_behavior === 'inclusive');
  return BigInt(line.amount - off - add(inside.map((t) => t.amount)));
}

/** M1 to M9: the rows of everything Stripe holds, for the companies whose subscriptions are known. */
function rowsFor(
  stripe: History['stripe'],
  companies: readonly Company[],
  fault: string,
): (RevenueRow & { company: string })[] {
  const rows: (RevenueRow & { company: string })[] = [];
  for (const invoice of stripe.invoices) {
    const subscription =
      invoice.parent?.type === 'subscription_details'
        ? idOf(invoice.parent.subscription_details?.subscription)
        : null;
    const company = companies.find((c) => c.subscription === subscription);
    if (invoice.status !== 'paid' || subscription === null || company === undefined) continue;

    const total = invoice.total;
    const tax = add((invoice.total_taxes ?? []).map((t) => t.amount));
    let net = invoice.total_excluding_tax ?? total - tax;
    if (fault === 'tax not taken off') net = total;
    let paid = invoice.amount_paid - (invoice.amount_paid_off_stripe ?? 0);
    if (fault === 'money paid outside Stripe counted') paid = invoice.amount_paid;
    if (total <= 0 || paid <= 0) continue;
    if (fault === 'balance ignored') paid = total - (invoice.amount_paid_off_stripe ?? 0);

    const lines =
      fault === 'only the ten lines the invoice carries'
        ? invoice.lines.data
        : (stripe.lines[invoice.id] ?? []);
    const weights = lines.map(weightOf);
    const paidAt = invoice.status_transitions.paid_at ?? invoice.created;
    const write = (
      source: RevenueSource,
      sourceId: string,
      amount: number,
      sign: 1 | -1,
      at = paidAt,
    ) => {
      const each = sharesWith(fault, BigInt(amount), weights);
      for (const [i, line] of lines.entries()) {
        const share = Number(each[i] ?? 0n);
        if (share === 0) continue;
        const day = fault === 'the day the period begins for the rate' ? line.period.start : at;
        rows.push({
          company: company.key,
          source,
          sourceId,
          line: line.id,
          invoice: invoice.id,
          subscription,
          amountMinor: sign * share,
          currency: invoice.currency.toUpperCase(),
          paidAt: iso(day * 1000),
          periodFrom: iso(line.period.start * 1000),
          periodTo: iso(line.period.end * 1000),
        });
      }
    };
    write('invoice', invoice.id, part(net, paid, total), 1);

    // M7: what was taken back from the payments of this invoice.
    const payments = stripe.invoicePayments.filter((p) => idOf(p.invoice) === invoice.id);
    const ofInvoice = (back: Stripe.Refund | Stripe.Dispute): boolean =>
      payments.some(({ payment }) =>
        payment.type === 'charge'
          ? idOf(payment.charge) === idOf(back.charge)
          : payment.type === 'payment_intent' &&
            idOf(payment.payment_intent) === idOf(back.payment_intent),
      );
    const without = (amount: number): number =>
      fault === 'a refund with tax' ? amount : part(amount, net, total);
    for (const refund of stripe.refunds.filter(ofInvoice)) {
      const early = fault === 'a pending refund counted' && refund.status === 'pending';
      if (refund.status !== 'succeeded' && refund.status !== 'failed' && !early) continue;
      const at = fault === "the refund's own day for the rate" ? refund.created : paidAt;
      write('refund', refund.id, without(refund.amount), -1, at);
      if (refund.status === 'failed' && fault !== 'a failed refund forgotten') {
        write('refund_failed', refund.id, without(refund.amount), 1, at);
      }
    }
    for (const dispute of stripe.disputes.filter(ofInvoice)) {
      const moved = dispute.balance_transactions.map((t) => t.amount);
      if (!moved.some((amount) => amount < 0)) continue;
      write('dispute', dispute.id, without(dispute.amount), -1);
      if (moved.some((amount) => amount > 0) && fault !== 'a won dispute forgotten') {
        write('dispute_won', dispute.id, without(dispute.amount), 1);
      }
    }
  }
  return rows;
}

/** The decimals of the platform's minor unit: forints and Icelandic krónur have none. */
const DIGITS: Readonly<Record<string, number>> = {
  EUR: 2,
  USD: 2,
  SEK: 2,
  JPY: 0,
  KWD: 3,
  HUF: 0,
  ISK: 0,
};
/** Where Stripe counts in another unit than the platform: forints and krónur in hundredths. */
const STRIPE_DIGITS: Readonly<Record<string, number>> = { HUF: 2, ISK: 2 };
const WRONG_DIGITS = "the platform's decimals for what Stripe holds";

/** One major unit of the currency in minor units of the platform. */
function minorUnits(currency: string): Fraction {
  const digits = DIGITS[currency];
  if (digits === undefined) throw new Error(`the digits of ${currency} are not listed`);
  return { n: 10n ** BigInt(digits), d: 1n };
}

/** One major unit of the currency in the units Stripe counts it in, and so a row is written in. */
function stripeUnits(currency: string): Fraction {
  const digits = STRIPE_DIGITS[currency];
  return digits === undefined ? minorUnits(currency) : { n: 10n ** BigInt(digits), d: 1n };
}

const dayOf = (time: string): number => Math.floor(Date.parse(time) / DAY);

/**
 * M11: what one unit of a row in `from`, paid at `paidAt`, is in minor units of `to`; null without a rate.
 * The row is in Stripe's unit and the value in the platform's, so a row in the goal's currency is turned too.
 */
function rateOf(
  from: string,
  to: string,
  paidAt: string,
  rates: Rates,
  fault = '',
): Fraction | null {
  const units = over(minorUnits(to), fault === WRONG_DIGITS ? minorUnits(from) : stripeUnits(from));
  if (from === to) return units;
  for (let back = 0; back <= 7; back += 1) {
    const stored = rates[iso((dayOf(paidAt) - back) * DAY).slice(0, 10)];
    if (stored === undefined) continue;
    const ofFrom = from === 'EUR' ? '1' : stored[from];
    const ofTo = to === 'EUR' ? '1' : stored[to];
    if (ofFrom === undefined || ofTo === undefined) return null;
    const major = over(decimal(ofTo), decimal(ofFrom));
    return times(major, units);
  }
  return null;
}

/** M10 to M13: what `rows` are worth for `unit`, in minor units of its currency. */
export function worthOf(
  rows: readonly OwnedRow[],
  unit: Unit,
  rates: Rates,
  fault = '',
): number | null {
  const first = dayOf(unit.seenAt);
  const end = first + Math.floor(unit.afterHours / 24);
  const older = fault === 'a company older than the unit counted';
  let sum = ZERO;
  for (const row of rows) {
    const counts = unit.unit.startsWith('user:')
      ? `user:${row.userId}` === unit.unit &&
        (older ||
          (row.signedUpAt !== null && Date.parse(row.signedUpAt) >= Date.parse(unit.seenAt)))
      : row.tenantId === unit.unit;
    if (!counts) continue;
    const from = dayOf(row.periodFrom);
    const to = Math.max(dayOf(row.periodTo), from + 1);
    const common = Math.max(0, Math.min(end, to) - Math.max(first, from));
    if (common === 0 && fault !== OPEN_QUESTION) continue;
    const rate = rateOf(row.currency, unit.currency, row.paidAt, rates, fault);
    if (rate === null) return null;
    const isMonth = to - from >= 28 && to - from <= 31;
    const days =
      isMonth && fault === '30.4 days for a month'
        ? decimal('30.4')
        : reduced(BigInt(to - from), 1n);
    let worth = times(reduced(BigInt(row.amountMinor) * BigInt(common), 1n), over(rate, days));
    if (fault === 'every row rounded by itself') worth = { n: rounded(worth), d: 1n };
    sum = plus(sum, worth);
  }
  return sum.n <= 0n ? 0 : Number(rounded(sum));
}

/** M14 and M15: the rows with the company and the person they are stored under when all is over. */
function owned(
  rows: readonly (RevenueRow & { company: string })[],
  companies: readonly Company[],
  deleted: ReadonlySet<string>,
): OwnedRow[] {
  const byKey = new Map(companies.map((c) => [c.key, c]));
  return rows.map(({ company: key, ...row }) => ({
    ...row,
    tenantId: deleted.has(key) ? null : key,
    userId: byKey.get(key)?.person ?? null,
    signedUpAt: byKey.get(key)?.signedUpAt ?? null,
  }));
}

function answer(history: History, fault: string): Expected {
  const rows = rowsFor(history.stripe, history.companies, fault);
  // The deliveries say who was deleted, and nothing else: no order of events changes a row (M9), the daily
  // readings find what never arrived, and before a deletion the paid invoices are read once more (M15).
  const deleted = new Set(history.deliveries.flatMap((d) => ('delete' in d ? [d.delete] : [])));
  const stored = owned(rows, history.companies, deleted);
  return {
    rows,
    values: Object.fromEntries(
      history.units.map((unit) => [unit.unit, worthOf(stored, unit, RATES, fault)]),
    ),
  };
}

export function expectedOf(history: History): Expected {
  return answer(history, '');
}

/** `expectedOf` with one of `FAULTS` planted, or with the other reading of `OPEN_QUESTION`. */
export function expectedWith(history: History, fault: string): Expected {
  if (!FAULTS.includes(fault) && fault !== OPEN_QUESTION) throw new Error(`no fault "${fault}"`);
  return answer(history, fault);
}

// ---------- Stripe's objects beside the invoice ----------

/** `charge` or `payment_intent` names what was paid: Stripe names a charge only when it has no intent. */
export function invoicePaymentOf(p: {
  id: string;
  invoice: string;
  charge: string;
  intent: string | null;
  amount: number;
  currency: string;
  paidAt: string;
}): Stripe.InvoicePayment {
  const at = seconds(Date.parse(p.paidAt));
  return {
    id: p.id,
    object: 'invoice_payment',
    amount_paid: p.amount,
    amount_requested: p.amount,
    created: at,
    currency: p.currency,
    invoice: p.invoice,
    is_default: true,
    livemode: false,
    payment:
      p.intent === null
        ? { type: 'charge', charge: p.charge }
        : { type: 'payment_intent', payment_intent: p.intent },
    status: 'paid',
    status_transitions: { canceled_at: null, paid_at: at },
  };
}

function chargeOf(c: {
  id: string;
  intent: string | null;
  customer: string;
  amount: number;
  refunded: number;
  disputed: boolean;
  currency: string;
  at: number;
}): Stripe.Charge {
  return {
    id: c.id,
    object: 'charge',
    amount: c.amount,
    amount_captured: c.amount,
    amount_refunded: c.refunded,
    application: null,
    application_fee: null,
    application_fee_amount: null,
    balance_transaction: c.id.replace('ch_', 'txn_'),
    billing_details: { address: null, email: null, name: null, phone: null, tax_id: null },
    calculated_statement_descriptor: null,
    captured: true,
    created: seconds(c.at),
    currency: c.currency,
    customer: c.customer,
    description: null,
    disputed: c.disputed,
    failure_balance_transaction: null,
    failure_code: null,
    failure_message: null,
    fraud_details: null,
    livemode: false,
    metadata: {},
    on_behalf_of: null,
    outcome: null,
    paid: true,
    payment_intent: c.intent,
    payment_method: null,
    payment_method_details: null,
    receipt_email: null,
    receipt_number: null,
    receipt_url: null,
    refunded: c.refunded === c.amount,
    review: null,
    shipping: null,
    source: null,
    source_transfer: null,
    statement_descriptor: null,
    statement_descriptor_suffix: null,
    status: 'succeeded',
    transfer_data: null,
    transfer_group: null,
  };
}

/** What a refund or a dispute needs to know of the charge it takes from. */
export interface Paid {
  charge: string;
  intent: string | null;
  customer: string;
  currency: string;
}

export function refundOf(
  paid: Paid,
  r: { id: string; amount: number; status: string; createdAt: string },
): Stripe.Refund {
  return {
    id: r.id,
    object: 'refund',
    amount: r.amount,
    application: null,
    balance_transaction: r.id.replace('re_', 'txn_'),
    charge: paid.charge,
    created: seconds(Date.parse(r.createdAt)),
    currency: paid.currency,
    customer: paid.customer,
    customer_account: null,
    metadata: {},
    payment_intent: paid.intent,
    payment_method: null,
    reason: 'requested_by_customer',
    receipt_number: null,
    source_transfer_reversal: null,
    status: r.status,
    transfer_reversal: null,
    ...(r.status === 'failed'
      ? {
          failure_balance_transaction: r.id.replace('re_', 'txn_back_'),
          failure_reason: 'lost_or_stolen_card',
        }
      : {}),
  };
}

const NO_EVIDENCE: Stripe.Dispute.Evidence = {
  access_activity_log: null,
  appeal: null,
  billing_address: null,
  cancellation_policy: null,
  cancellation_policy_disclosure: null,
  cancellation_rebuttal: null,
  customer_communication: null,
  customer_email_address: null,
  customer_name: null,
  customer_purchase_ip: null,
  customer_signature: null,
  duplicate_charge_documentation: null,
  duplicate_charge_explanation: null,
  duplicate_charge_id: null,
  enhanced_evidence: {},
  product_description: null,
  receipt: null,
  refund_policy: null,
  refund_policy_disclosure: null,
  refund_refusal_explanation: null,
  service_date: null,
  service_documentation: null,
  shipping_address: null,
  shipping_carrier: null,
  shipping_date: null,
  shipping_documentation: null,
  shipping_tracking_number: null,
  uncategorized_file: null,
  uncategorized_text: null,
};

/** `withdrawnAt` and `reinstatedAt`: when the funds were taken, and when they came back. */
export function disputeOf(
  paid: Paid,
  d: {
    id: string;
    amount: number;
    status: string;
    createdAt: string;
    withdrawnAt: string | null;
    reinstatedAt: string | null;
  },
): Stripe.Dispute {
  const move = (what: string, amount: number, at: string): Stripe.BalanceTransaction => ({
    id: d.id.replace('du_', `txn_${what}_`),
    object: 'balance_transaction',
    amount,
    available_on: seconds(Date.parse(at)),
    balance_type: 'payments',
    created: seconds(Date.parse(at)),
    currency: paid.currency,
    description: null,
    exchange_rate: null,
    fee: 0,
    fee_details: [],
    net: amount,
    reporting_category: what === 'out' ? 'dispute' : 'dispute_reversal',
    source: d.id,
    status: 'available',
    type: 'adjustment',
  });
  return {
    id: d.id,
    object: 'dispute',
    amount: d.amount,
    balance_transactions: [
      ...(d.withdrawnAt === null ? [] : [move('out', -d.amount, d.withdrawnAt)]),
      ...(d.reinstatedAt === null ? [] : [move('in', d.amount, d.reinstatedAt)]),
    ],
    charge: paid.charge,
    created: seconds(Date.parse(d.createdAt)),
    currency: paid.currency,
    enhanced_eligibility_types: [],
    evidence: NO_EVIDENCE,
    evidence_details: {
      due_by: null,
      enhanced_eligibility: {},
      has_evidence: false,
      past_due: false,
      submission_count: 0,
      submission_method: 'not_submitted',
    },
    intended_submission_method: null,
    is_charge_refundable: d.withdrawnAt === null,
    livemode: false,
    metadata: {},
    payment_intent: paid.intent,
    reason: 'general',
    status: d.status,
  };
}

// ---------- the histories ----------

const CURRENCIES = ['EUR', 'USD', 'SEK', 'JPY', 'KWD', 'HUF'];
/** The least and the most a seat costs a month, in the units Stripe counts in (forints in hundredths). */
const PRICES: Readonly<Record<string, readonly [number, number]>> = {
  EUR: [890, 9900],
  USD: [990, 11_900],
  SEK: [8900, 99_000],
  JPY: [980, 14_800],
  KWD: [2750, 31_500],
  HUF: [350_000, 3_900_000],
};
const ADDONS = ['Reports', 'Portal', 'Extra storage', 'Own domain', 'API', 'Assistant', 'Print'];
const GOAL_HOURS = [336, 350, 720, 1000, 1440, 1776, 2160, 4320];

/** Nothing happens at Stripe after this: an event may take six days to arrive, the last reading a day. */
const LAST = CLOSES - 8 * DAY;
/** Stripe keeps events 30 days, and a company may be set up 5 days late: so 25, less the last hour. */
const READING_GAP = 24 * DAY;

/** The same day and time `months` later, or the last day of a month that is too short. */
function addMonths(time: number, months: number): number {
  const from = new Date(time);
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth() + months;
  const day = Math.min(from.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return Date.UTC(year, month, day) + (time % DAY);
}

/** A whole number of seconds from `min` to `max` milliseconds. */
const span = (random: Random, min: number, max: number): number =>
  random.between(Math.ceil(min / 1000), Math.floor(max / 1000)) * 1000;

interface TaxRate {
  id: string;
  /** Hundredths of a percent. */
  rate: number;
}
interface Taxes {
  inclusive: boolean;
  /** The rates of the seats, and those of an add-on that is taxed otherwise. */
  usual: readonly TaxRate[];
  other: readonly TaxRate[];
}
interface Draft {
  what: string;
  amount: number;
  period: Period;
  otherTax?: boolean;
}

function taxesOf(random: Random, seed: number): Taxes {
  const rate = (value: number, suffix = ''): TaxRate => ({
    id: `txr_h${seed}_${value}${suffix}`,
    rate: value,
  });
  switch (random.below(6)) {
    case 0:
      return { inclusive: false, usual: [], other: [] };
    case 1:
      return { inclusive: false, usual: [rate(625), rate(200)], other: [rate(625)] };
    case 2:
      return { inclusive: false, usual: [rate(2500)], other: [rate(2500)] };
    case 3:
      return { inclusive: false, usual: [rate(1900)], other: [rate(700)] };
    case 4:
      return { inclusive: true, usual: [rate(2100, 'in')], other: [rate(900, 'in')] };
    default:
      return { inclusive: true, usual: [rate(1900, 'in')], other: [rate(1900, 'in')] };
  }
}

type EventBase = Pick<
  Stripe.Event,
  'id' | 'object' | 'api_version' | 'created' | 'livemode' | 'pending_webhooks' | 'request'
>;

/** Collects what Stripe holds and what reaches the app, while the companies of one history are made. */
class Ledger {
  readonly stripe: History['stripe'] = {
    invoices: [],
    lines: {},
    invoicePayments: [],
    charges: [],
    refunds: [],
    disputes: [],
    events: [],
  };
  readonly arrivals: { at: number; delivery: Delivery }[] = [];

  constructor(
    readonly random: Random,
    readonly seed: number,
  ) {}

  /** An event of `at`. It arrives once, twice or never, mostly within a minute, sometimes days later. */
  tell(
    at: number,
    make: (base: EventBase) => Stripe.Event,
    how: { late?: boolean; prompt?: boolean } = {},
  ): number {
    const { random } = this;
    const id = `evt_h${this.seed}e${this.stripe.events.length + 1}`;
    this.stripe.events.push(
      make({
        id,
        object: 'event',
        api_version: '2026-11-18.endive',
        created: seconds(at),
        livemode: false,
        pending_webhooks: 1,
        request: null,
      }),
    );
    let arrives = at + span(random, 1000, MINUTE);
    if (how.late) arrives = at + span(random, 2 * DAY, 3 * DAY);
    else if (!how.prompt && random.chance(20)) arrives = at + span(random, MINUTE, 3 * HOUR);
    const luck = random.below(100);
    if (luck < 10 && !how.prompt) return arrives;
    this.arrivals.push({ at: arrives, delivery: { event: id } });
    if (luck >= 90) {
      const again = arrives + span(random, 1000, 3 * DAY);
      this.arrivals.push({ at: again, delivery: { event: id } });
    }
    return arrives;
  }
}

interface Bill {
  /** When Stripe makes it. */
  at: number;
  drafts: Draft[];
  reason: Stripe.Invoice.BillingReason;
  /** The one a company begins with: paid at once by card, and its event arrives. */
  isFirst?: boolean;
}

/** One company: its subscription, its invoices, and what is taken back from them. */
class Payer {
  readonly subscription: string;
  readonly customer: string;
  readonly taxes: Taxes;
  readonly seatPrice: number;
  readonly isYearly: boolean;
  readonly addons: Draft['what'][];
  seats: number;
  /** What the customer's balance holds for it, above 0. */
  credit = 0;
  lastPaidAt = 0;
  /** When the event of the first invoice arrives. */
  known = 0;
  private bills = 0;
  private lineCount = 0;
  private returns = 0;

  constructor(
    readonly ledger: Ledger,
    readonly name: string,
    readonly currency: string,
  ) {
    const { random, seed } = ledger;
    this.subscription = `sub_${name}`;
    this.customer = `cus_${name}`;
    this.taxes = taxesOf(random, seed);
    const [least, most] = PRICES[currency] ?? [1000, 10_000];
    this.seatPrice = random.between(least, most);
    this.isYearly = random.chance(20);
    this.addons = random.chance(15)
      ? Array.from({ length: random.between(10, 13) }, (_, i) => `Add-on ${i + 1}`)
      : random.shuffle(ADDONS).slice(0, random.below(4));
    this.seats = random.between(1, 12);
  }

  private get random(): Random {
    return this.ledger.random;
  }

  /** The seats and add-ons of one period; a company that pays by the year may pay an add-on by the month. */
  private regular(from: number): Draft[] {
    const { random } = this;
    const months = this.isYearly ? 12 : 1;
    const period: Period = { from: iso(from), to: iso(addMonths(from, months)) };
    const month: Period = { from: iso(from), to: iso(addMonths(from, 1)) };
    // Ten months are paid of twelve.
    const factor = this.isYearly ? 10 : 1;
    return [
      { what: `${this.seats} × Standard`, amount: this.seats * this.seatPrice * factor, period },
      ...this.addons.map((what, i) => {
        const price = Math.floor((this.seatPrice * (i + 2)) / 7) + i;
        const isMonthly = this.isYearly && random.chance(50);
        return {
          what,
          amount: isMonthly ? price : price * factor,
          period: isMonthly ? month : period,
          otherTax: i % 2 === 0,
        };
      }),
    ];
  }

  /** Another number of seats for what is left of a period: the old ones back, the new ones to pay. */
  private change(at: number, end: number, whole: number): Draft[] {
    const { random } = this;
    const before = this.seats;
    this.seats =
      random.chance(50) || before === 1
        ? before + random.between(1, 6)
        : random.between(1, before - 1);
    const price = this.seatPrice * (this.isYearly ? 10 : 1);
    const left = Math.max(1, Math.round((end - at) / DAY));
    const period: Period = { from: iso(at), to: iso(end) };
    return [
      {
        what: `Unused time on ${before} × Standard`,
        amount: -part(before * price, left, whole),
        period,
      },
      {
        what: `Remaining time on ${this.seats} × Standard`,
        amount: part(this.seats * price, left, whole),
        period,
      },
    ];
  }

  /** Every invoice of the subscription from `start` up to `stop`. */
  subscribe(start: number, stop: number): void {
    const { random } = this;
    let anchor = start;
    if (random.chance(20)) {
      anchor = start + 14 * DAY;
      const period: Period = { from: iso(start), to: iso(anchor) };
      const drafts: Draft[] = [{ what: 'Trial of 14 days', amount: 0, period }];
      this.bill({ at: start, drafts, reason: 'subscription_create', isFirst: true });
    }
    let waiting: Draft[] = [];
    const step = this.isYearly ? 12 : 1;
    for (let k = 0; ; k += step) {
      const from = addMonths(anchor, k);
      if (from >= stop) break;
      const isFirst = this.bills === 0;
      this.bill({
        at: from,
        drafts: [...waiting, ...this.regular(from)],
        reason: isFirst ? 'subscription_create' : 'subscription_cycle',
        isFirst,
      });
      waiting = [];
      const end = addMonths(anchor, k + step);
      const whole = Math.round((end - from) / DAY);
      // The card of the invoice before may fail for four days.
      let after = from + 5 * DAY;
      for (let changes = this.isYearly ? 3 : 1; changes > 0; changes -= 1) {
        const at = span(random, after, Math.max(after, Math.min(end, stop + 5 * DAY) - DAY));
        if (at >= stop || at >= end - DAY || !random.chance(this.isYearly ? 45 : 22)) break;
        const drafts = this.change(at, end, whole);
        const isLess = drafts.reduce((sum, d) => sum + d.amount, 0) < 0;
        // More seats are mostly asked at once, fewer mostly lower the next invoice.
        if (this.isYearly || random.chance(isLess ? 30 : 70)) {
          this.bill({ at, drafts, reason: 'subscription_update' });
        } else waiting.push(...drafts);
        after = at + 5 * DAY;
      }
    }
  }

  /** An advertising budget: an invoice of the same customer without a subscription. */
  advertise(at: number): void {
    const amount = this.random.between(1000, 90_000);
    const period: Period = { from: iso(at), to: iso(at) };
    this.bill({ at, drafts: [{ what: 'Advertising budget', amount, period }], reason: 'manual' });
  }

  /** Discounts, then tax, for each line. */
  private priced(id: string, drafts: readonly Draft[], reason: Bill['reason']): LineInput[] {
    const { random } = this;
    const suffixes = random.shuffle(drafts.map((_, i) => i + 1));
    const lines = drafts.map((draft, i) => {
      this.lineCount += 1;
      const discounts: { id: string; amount: number }[] = [];
      if (reason !== 'manual' && draft.amount > 0 && random.chance(10)) {
        // One in five is free for this time.
        const percent = random.chance(20) ? 100 : random.between(5, 50);
        discounts.push({ id: `di_${id}_${i + 1}`, amount: part(draft.amount, percent, 100) });
      }
      const rest = draft.amount - discounts.reduce((sum, d) => sum + d.amount, 0);
      // The ids are not in the order of the lines.
      return { draft, discounts, rest, id: `il_${id}l${suffixes[i]}` };
    });
    const above = lines.filter((l) => l.rest > 0);
    const sum = above.reduce((a, l) => a + l.rest, 0);
    if (reason !== 'manual' && sum > 100 && random.chance(10)) {
      const whole = random.between(1, Math.floor(sum / 3));
      const each = shares(
        BigInt(whole),
        above.map((l) => BigInt(l.rest)),
      );
      for (const [i, line] of above.entries()) {
        const amount = Number(each[i] ?? 0n);
        if (amount === 0) continue;
        line.discounts.push({ id: `di_${id}_whole`, amount });
        line.rest -= amount;
      }
    }
    const { inclusive } = this.taxes;
    return lines.map(({ draft, discounts, rest, id: line }) => ({
      id: line,
      what: draft.what,
      amount: draft.amount,
      period: draft.period,
      discounts,
      taxes: (draft.otherTax ? this.taxes.other : this.taxes.usual).map(
        ({ id: rate, rate: r }) => ({
          rate,
          amount: part(rest, r, inclusive ? 10_000 + r : 10_000),
          inclusive,
        }),
      ),
    }));
  }

  private bill({ at, drafts, reason, isFirst = false }: Bill): void {
    const { random, ledger, currency } = this;
    this.bills += 1;
    const id = `${this.name}i${this.bills}`;
    const lines = this.priced(id, drafts, reason);
    const byRate = new Map<string, number>();
    let total = 0;
    let onTop = 0;
    for (const line of lines) {
      total += line.amount - (line.discounts ?? []).reduce((sum, d) => sum + d.amount, 0);
      for (const tax of line.taxes ?? []) {
        byRate.set(tax.rate, (byRate.get(tax.rate) ?? 0) + tax.amount);
        if (!tax.inclusive) onTop += tax.amount;
      }
    }
    total += onTop;
    const taxes = [...byRate.values()];
    const net = total - taxes.reduce((sum, amount) => sum + amount, 0);

    const isSubscription = reason !== 'manual';
    const creditBefore = this.creditFor(isSubscription && !isFirst);
    const isOpen =
      isSubscription && !isFirst && creditBefore === 0 && total > 0 && random.chance(4);
    let paid = 0;
    if (isOpen) paid = random.chance(50) ? random.below(total) : 0;
    else if (total > 0) paid = total - (isSubscription ? Math.min(creditBefore, total) : 0);
    if (isSubscription && !isOpen) this.credit = creditBefore - (total - paid);

    let offStripe = 0;
    if (isSubscription && !isFirst && !isOpen && paid > 1) {
      if (random.chance(5)) offStripe = paid;
      else if (random.chance(3)) offStripe = random.between(1, paid - 1);
    }
    // A card may fail at first.
    const waits = !isFirst && total > 0 && random.chance(15) ? span(random, DAY, 4 * DAY) : 0;
    const paidAt = at + HOUR + waits + span(random, 0, 10 * MINUTE);

    const input: InvoiceInput = {
      id: `in_${id}`,
      subscription: isSubscription ? this.subscription : null,
      currency: currency.toLowerCase(),
      lines,
      total,
      net: random.chance(25) ? null : net,
      paid,
      paidAt: iso(paidAt),
      status: isOpen ? 'open' : 'paid',
      ...(taxes.length === 0 ? {} : { taxes }),
      ...(offStripe === 0 ? {} : { paidOffStripe: offStripe }),
    };
    const made = invoiceOf(input);
    const hasNoTime = !isFirst && random.chance(4);
    const invoice: Stripe.Invoice = {
      ...made,
      billing_reason: reason,
      created: seconds(at),
      customer: this.customer,
      effective_at: seconds(at),
      ending_balance: 0 - this.credit,
      period_end: seconds(at),
      period_start: seconds(at),
      starting_balance: 0 - creditBefore,
      status_transitions: {
        ...made.status_transitions,
        finalized_at: seconds(at),
        paid_at: hasNoTime ? null : made.status_transitions.paid_at,
      },
    };
    ledger.stripe.invoices.push(invoice);
    ledger.stripe.lines[invoice.id] = linesOf(input);
    this.lastPaidAt = Math.max(this.lastPaidAt, paidAt);

    const byCard = paid - offStripe;
    const isTakenBack =
      byCard > 0 && !isOpen ? this.pay(invoice, byCard, paidAt) : { isQuick: false };
    if (byCard > 0 && isOpen) this.pay(invoice, byCard, paidAt, false);
    if (isOpen) return;
    const arrives = ledger.tell(
      paidAt,
      (base) => ({ ...base, type: 'invoice.paid', data: { object: invoice } }),
      // So that a refund often overtakes its invoice.
      { prompt: isFirst, late: !isFirst && isTakenBack.isQuick && random.chance(70) },
    );
    if (isFirst) this.known = arrives;
  }

  /** The balance before an invoice; now and then support has put something on it. */
  private creditFor(mayGive: boolean): number {
    if (mayGive && this.random.chance(8)) {
      this.credit += this.random.between(1, this.seatPrice * 2);
    }
    return this.credit;
  }

  /** The charge behind an invoice, and what is taken back from it. */
  private pay(
    invoice: Stripe.Invoice,
    amount: number,
    paidAt: number,
    mayReturn = true,
  ): { isQuick: boolean } {
    const { random, ledger } = this;
    const id = invoice.id.replace('in_', '');
    const charge = `ch_${id}`;
    const intent = random.chance(25) ? null : `pi_${id}`;
    const paid: Paid = { charge, intent, customer: this.customer, currency: invoice.currency };
    ledger.stripe.invoicePayments.push(
      invoicePaymentOf({
        id: `inpay_${id}`,
        invoice: invoice.id,
        charge,
        intent,
        amount,
        currency: invoice.currency,
        paidAt: iso(paidAt),
      }),
    );

    let left = amount;
    let isQuick = false;
    const refund = (asked: number, ends: readonly string[]) => {
      const soon = random.chance(35);
      const made = this.refund(
        paid,
        asked,
        ends,
        paidAt + (soon ? span(random, MINUTE, 6 * HOUR) : span(random, DAY, 25 * DAY)),
      );
      if (made === null) return;
      if (made.status !== 'failed' && made.status !== 'canceled') left -= asked;
      isQuick ||= soon;
    };
    if (mayReturn) {
      const luck = random.below(100);
      const some = random.between(1, Math.max(1, amount - 1));
      if (luck < 5) refund(amount, ['succeeded']);
      else if (luck < 9) refund(some, ['succeeded']);
      else if (luck < 12) {
        refund(some, ['succeeded']);
        if (left > 0) refund(random.between(1, left), ['succeeded']);
      } else if (luck < 15) refund(some, ['pending', 'succeeded']);
      else if (luck < 17) refund(some, ['pending', 'failed']);
      else if (luck < 21) {
        refund(random.chance(50) ? amount : some, ['succeeded', 'failed']);
        // The money goes back another way.
        if (random.chance(40)) refund(left, ['succeeded']);
      } else if (luck < 23) refund(some, ['pending']);
      else if (luck < 25)
        refund(some, [random.chance(50) ? 'requires_action' : 'pending', 'canceled']);
    }
    let isDisputed = false;
    if (mayReturn && left > 0 && random.chance(9)) {
      const asked = random.chance(70) ? left : random.between(1, left);
      isDisputed = this.dispute(paid, asked, paidAt + span(random, HOUR, 20 * DAY));
    }
    const active = ledger.stripe.refunds.filter(
      (r) => r.charge === charge && r.status !== 'failed' && r.status !== 'canceled',
    );
    ledger.stripe.charges.push(
      chargeOf({
        id: charge,
        intent,
        customer: this.customer,
        amount,
        refunded: active.reduce((sum, r) => sum + r.amount, 0),
        disputed: isDisputed,
        currency: invoice.currency,
        at: paidAt,
      }),
    );
    return { isQuick };
  }

  /** A refund that goes through `statuses`, as far as the history lasts; null when it comes too late. */
  private refund(
    paid: Paid,
    amount: number,
    statuses: readonly string[],
    at: number,
  ): Stripe.Refund | null {
    const { random, ledger } = this;
    this.returns += 1;
    const id = `re_${this.name}r${this.returns}`;
    let last: Stripe.Refund | null = null;
    let time = at;
    for (const status of statuses) {
      if (time > LAST) break;
      const now = refundOf(paid, { id, amount, status, createdAt: iso(at) });
      const type =
        last === null ? 'refund.created' : status === 'failed' ? 'refund.failed' : 'refund.updated';
      ledger.tell(time, (base) => ({ ...base, type, data: { object: now } }));
      last = now;
      time += span(random, HOUR, 9 * DAY);
    }
    if (last !== null) ledger.stripe.refunds.push(last);
    return last;
  }

  /** A dispute: only a question of the bank, or one that takes the money and is lost, won or still open. */
  private dispute(paid: Paid, amount: number, at: number): boolean {
    const { random, ledger } = this;
    if (at > LAST) return false;
    this.returns += 1;
    const id = `du_${this.name}d${this.returns}`;
    const createdAt = iso(at);
    const isQuestion = random.chance(15);
    const isWon = random.chance(55);
    const isQuick = random.chance(60);
    const endsAt = at + (isQuick ? span(random, HOUR, 40 * HOUR) : span(random, 3 * DAY, 25 * DAY));
    const withdrawnAt = isQuestion ? null : createdAt;
    const begun = disputeOf(paid, {
      id,
      amount,
      status: isQuestion ? 'warning_needs_response' : 'needs_response',
      createdAt,
      withdrawnAt,
      reinstatedAt: null,
    });
    ledger.tell(at, (base) => ({
      ...base,
      type: 'charge.dispute.created',
      data: { object: begun },
    }));
    if (isQuestion) {
      ledger.stripe.disputes.push(begun);
      return true;
    }
    const isOver = endsAt <= LAST;
    ledger.tell(
      at,
      (base) => ({ ...base, type: 'charge.dispute.funds_withdrawn', data: { object: begun } }),
      // So that the good news often overtakes the bad.
      { late: isOver && isWon && isQuick && random.chance(80) },
    );
    if (!isOver) {
      ledger.stripe.disputes.push(begun);
      return true;
    }
    const ended = disputeOf(paid, {
      id,
      amount,
      status: isWon ? 'won' : 'lost',
      createdAt,
      withdrawnAt,
      reinstatedAt: isWon ? iso(endsAt) : null,
    });
    ledger.stripe.disputes.push(ended);
    ledger.tell(endsAt, (base) => ({
      ...base,
      type: 'charge.dispute.closed',
      data: { object: ended },
    }));
    if (isWon) {
      ledger.tell(endsAt, (base) => ({
        ...base,
        type: 'charge.dispute.funds_reinstated',
        data: { object: ended },
      }));
    }
    return true;
  }
}

/** A uuid that ends on the seed in eight digits, a letter for what it names, and a number. */
function uuid(seed: number, letter: 'a' | 'c', nr: number): string {
  const digits = String(seed).padStart(8, '0');
  return `0190f310-0000-7000-8000-${digits}${letter}${String(nr).padStart(3, '0')}`;
}

function unitsOf(
  random: Random,
  companies: readonly Company[],
  persons: readonly string[],
  mostly: readonly string[],
): Unit[] {
  // A goal of 14 days still ends in the window.
  const latest = CLOSES - 15 * DAY;
  const unit = (name: string, seen: number): Unit => {
    const seenAt = Math.min(Math.max(seen, OPENS), latest);
    const fits = GOAL_HOURS.filter((hours) => seenAt + hours * HOUR <= CLOSES);
    const currency = random.pick(random.chance(60) ? mostly : CURRENCIES);
    return { unit: name, seenAt: iso(seenAt), afterHours: random.pick(fits), currency };
  };
  const units = persons.map((person) => {
    const signups = companies
      .filter((c) => c.person === person)
      .map((c) => Date.parse(c.signedUpAt));
    const first = signups.length === 0 ? OPENS + span(random, 0, 300 * DAY) : Math.min(...signups);
    const luck = random.below(100);
    if (luck < 10) return unit(`user:${person}`, first);
    if (luck < 70) return unit(`user:${person}`, first - span(random, MINUTE, 20 * DAY));
    return unit(`user:${person}`, first + span(random, MINUTE, 40 * DAY));
  });
  for (const company of companies) {
    if (!random.chance(60)) continue;
    units.push(unit(company.key, Date.parse(company.signedUpAt) + span(random, 0, 60 * DAY)));
  }
  return units;
}

/** The same history for the same seed: a whole number of at most eight digits. */
export function historyOf(seed: number): History {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 99_999_999) {
    throw new Error(`a seed is a whole number of at most eight digits, not ${seed}`);
  }
  const random = seeded(seed);
  const ledger = new Ledger(random, seed);
  const { arrivals, stripe } = ledger;

  const months = random.between(3, 12);
  // The first invoice of the last month still leaves some weeks for what is taken back.
  const room = (CLOSES - OPENS) / DAY - 31 * (months - 1) - 40;
  const begins = OPENS + DAY + span(random, 0, room * DAY);
  const stop = Math.min(addMonths(begins, months), CLOSES - 16 * DAY);

  const persons = Array.from({ length: random.between(1, 3) }, (_, i) => uuid(seed, 'a', i + 1));
  const two = random.shuffle(CURRENCIES).slice(0, 2);
  const companies: Company[] = [];
  for (let c = 1, count = random.between(1, 5); c <= count; c += 1) {
    const start = c === 1 ? begins : begins + span(random, 0, (stop - begins) * 0.6);
    const isDeleted = random.chance(25);
    const until = isDeleted ? start + span(random, DAY, stop - start) : stop;
    const payer = new Payer(ledger, `h${seed}c${c}`, random.pick(two));
    payer.subscribe(start, until);
    // Set up some minutes after the first invoice, as with Checkout, or five days late.
    const setUpAt = payer.known + (random.chance(10) ? 5 * DAY : span(random, MINUTE, HOUR));
    if (random.chance(12)) payer.advertise(span(random, start + HOUR, until));

    const key = uuid(seed, 'c', c);
    const deletedAt =
      Math.max(payer.lastPaidAt, setUpAt) +
      (random.chance(50) ? span(random, HOUR, 2 * DAY) : span(random, DAY, 15 * DAY));
    const isGone = isDeleted && deletedAt <= LAST;
    companies.push({
      key,
      // Mostly every person has a company.
      person: (random.chance(80) ? persons[c - 1] : undefined) ?? random.pick(persons),
      subscription: payer.subscription,
      signedUpAt: iso(start - span(random, 5 * MINUTE, 20 * HOUR)),
      deletedAt: isGone ? iso(deletedAt) : null,
    });
    arrivals.push({ at: setUpAt, delivery: { company: key } });
    if (isGone) arrivals.push({ at: deletedAt, delivery: { delete: key } });
  }
  stripe.events.sort((a, b) => a.created - b.created);

  // The daily readings: each history has only some, never more than 25 days apart, and one at the end. They are
  // at least a day apart, the last one too: the app reads once a UTC day, so a second one would read nothing.
  const lastEvent = Math.max(...stripe.events.map((e) => e.created * 1000));
  const over = Math.max(lastEvent, ...arrivals.map((a) => a.at)) + span(random, MINUTE, HOUR);
  let ends = over;
  let reading = begins;
  for (;;) {
    reading += random.chance(20) ? READING_GAP : span(random, DAY, READING_GAP);
    if (reading >= over) break;
    arrivals.push({ at: reading, delivery: { daily: iso(reading) } });
    ends = Math.max(over, reading + DAY);
  }
  arrivals.push({ at: ends, delivery: { daily: iso(ends) } });
  arrivals.sort((a, b) => a.at - b.at);
  const deliveries = arrivals.map((a) => a.delivery);

  // A unit that would turn on `OPEN_QUESTION` gets another currency, or is left out.
  const gone = new Set(companies.filter((c) => c.deletedAt !== null).map((c) => c.key));
  const stored = owned(rowsFor(stripe, companies, ''), companies, gone);
  const units = unitsOf(random, companies, persons, two).flatMap((unit) => {
    const settled = [unit.currency, ...CURRENCIES]
      .map((currency) => ({ ...unit, currency }))
      .find((u) => worthOf(stored, u, RATES) === worthOf(stored, u, RATES, OPEN_QUESTION));
    return settled === undefined ? [] : [settled];
  });
  return { seed, companies, stripe, deliveries, units };
}
