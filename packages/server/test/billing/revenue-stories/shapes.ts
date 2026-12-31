// The shapes of the revenue stories, and small builders that write out full Stripe objects.
// Nothing here works out an answer: every amount of a row is written by hand in invoices.ts and
// windows.ts (the rules M1 to M15 are in autobuild/archive/TAB2/steps/TAB2-money.md).
import type Stripe from 'stripe';

export type RevenueSource = 'invoice' | 'refund' | 'refund_failed' | 'dispute' | 'dispute_won';

/** One row of `platform.revenue_entries`; the product's own type must stay equal to this one. */
export interface RevenueRow {
  source: RevenueSource;
  /** The id of the Stripe invoice, refund or dispute. */
  sourceId: string;
  /** The id of the invoice line. */
  line: string;
  invoice: string;
  subscription: string;
  /** Signed, whole minor units, without tax, never 0. */
  amountMinor: number;
  /** Upper case. */
  currency: string;
  /** ISO in UTC, as `toISOString` writes it; so are the two ends of the period. */
  paidAt: string;
  periodFrom: string;
  periodTo: string;
}

export interface Period {
  from: string;
  to: string;
}

export interface LineInput {
  id: string;
  what: string;
  amount: number;
  period: Period;
  /** Discounts of the line, and its part of a discount on the whole invoice. */
  discounts?: readonly { id: string; amount: number }[];
  taxes?: readonly { rate: string; amount: number; inclusive?: boolean }[];
}

export interface InvoiceInput {
  id: string;
  subscription: string | null;
  currency: string;
  lines: LineInput[];
  total: number;
  /** `total_excluding_tax`. */
  net: number | null;
  /** The amounts of `total_taxes`: one for each tax rate, in the order the lines first name them. */
  taxes?: number[];
  /** `amount_paid`, what was paid outside Stripe included. */
  paid: number;
  paidOffStripe?: number;
  /** The invoice is created one hour before this moment. */
  paidAt: string;
  status?: string;
}

export interface MoneyStory {
  id: string;
  title: string;
  invoice: Stripe.Invoice;
  /** Every line, also beyond the first ten the invoice carries. */
  lines: Stripe.InvoiceLineItem[];
  /** `amount` is Stripe's, tax included; `sum` is what the rows of this return add up to. */
  returns: readonly {
    source: 'refund' | 'refund_failed' | 'dispute' | 'dispute_won';
    id: string;
    amount: number;
    sum: number;
  }[];
  /** Refunds and disputes that exist at Stripe in a status that gives no row. */
  noRow?: readonly { object: 'refund' | 'dispute'; id: string; amount: number; status: string }[];
  /** Why the weights of the lines do not add up to the invoice's money without tax. */
  offNet?: string;
  /** What the rows of the invoice itself add up to. */
  sum: number;
  /** The right rows, in any order. */
  rows: readonly RevenueRow[];
}

export type OwnedRow = RevenueRow & {
  tenantId: string | null;
  userId: string | null;
  signedUpAt: string | null;
};

export interface WindowStory {
  id: string;
  title: string;
  unit: { unit: string; seenAt: string };
  afterHours: number;
  currency: string;
  rows: readonly OwnedRow[];
  /** Day, then currency, then units per EUR, as `fx_rates_on` gives them (EUR is never listed). */
  rates: Readonly<Record<string, Readonly<Record<string, string>>>>;
  value: number | null;
}

/** Rows that differ only in their line, amount and period. */
export function rowsOf(
  shared: Omit<RevenueRow, 'line' | 'amountMinor' | 'periodFrom' | 'periodTo'>,
  parts: readonly (readonly [line: string, amountMinor: number, period: Period])[],
): RevenueRow[] {
  return parts.map(([line, amountMinor, period]) => ({
    ...shared,
    line,
    amountMinor,
    periodFrom: period.from,
    periodTo: period.to,
  }));
}

const seconds = (iso: string): number => Date.parse(iso) / 1000;

/** Every line of the invoice, as `GET /v1/invoices/:id/lines` lists them page by page. */
export function linesOf(input: InvoiceInput): Stripe.InvoiceLineItem[] {
  return input.lines.map((line) => ({
    id: line.id,
    object: 'line_item',
    amount: line.amount,
    currency: input.currency,
    description: line.what,
    discount_amounts: (line.discounts ?? []).map((d) => ({ amount: d.amount, discount: d.id })),
    discountable: true,
    discounts: (line.discounts ?? []).map((d) => d.id),
    invoice: input.id,
    livemode: false,
    metadata: {},
    parent:
      input.subscription === null
        ? {
            type: 'invoice_item_details',
            invoice_item_details: {
              invoice_item: line.id.replace('il_', 'ii_'),
              proration: false,
              proration_details: null,
              subscription: null,
            },
            subscription_item_details: null,
          }
        : {
            type: 'subscription_item_details',
            invoice_item_details: null,
            subscription_item_details: {
              invoice_item: null,
              proration: false,
              proration_details: null,
              subscription: input.subscription,
              subscription_item: line.id.replace('il_', 'si_'),
            },
          },
    period: { start: seconds(line.period.from), end: seconds(line.period.to) },
    pretax_credit_amounts: null,
    pricing: null,
    quantity: 1,
    quantity_decimal: null,
    subscription: input.subscription,
    subtotal: line.amount,
    taxes: (line.taxes ?? []).map((t) => ({
      amount: t.amount,
      tax_behavior: t.inclusive ? 'inclusive' : 'exclusive',
      tax_rate_details: { tax_rate: t.rate },
      taxability_reason: 'standard_rated',
      taxable_amount: null,
      type: 'tax_rate_details',
    })),
  }));
}

function discountTotals(lines: readonly LineInput[]): Stripe.Invoice.TotalDiscountAmount[] {
  const totals = new Map<string, number>();
  for (const d of lines.flatMap((line) => line.discounts ?? [])) {
    totals.set(d.id, (totals.get(d.id) ?? 0) + d.amount);
  }
  return [...totals].map(([discount, amount]) => ({ amount, discount }));
}

function taxTotals(input: InvoiceInput): Stripe.Invoice.TotalTax[] | null {
  if (input.taxes === undefined) return null;
  const rates = new Map<string, boolean>();
  for (const t of input.lines.flatMap((line) => line.taxes ?? [])) {
    if (!rates.has(t.rate)) rates.set(t.rate, t.inclusive === true);
  }
  const named = [...rates];
  return input.taxes.map((amount, i) => {
    const rate = named[i];
    if (rate === undefined) throw new Error(`${input.id}: no line names tax rate ${i + 1}`);
    return {
      amount,
      tax_behavior: rate[1] ? 'inclusive' : 'exclusive',
      tax_rate_details: { tax_rate: rate[0] },
      taxability_reason: 'standard_rated',
      taxable_amount: null,
      type: 'tax_rate_details',
    };
  });
}

/** The invoice as Stripe gives it: with its first ten lines, amounts in minor units, times in seconds. */
export function invoiceOf(input: InvoiceInput): Stripe.Invoice {
  const status = input.status ?? 'paid';
  const created = seconds(input.paidAt) - 3600;
  const isPaid = status === 'paid';
  // What neither money nor an open rest covers came from the customer's balance.
  const fromBalance = isPaid && input.total > 0 ? input.total - input.paid : 0;
  const subtotal = input.lines.reduce((sum, line) => sum + line.amount, 0);
  return {
    id: input.id,
    object: 'invoice',
    account_country: 'DE',
    account_name: null,
    account_tax_ids: null,
    amount_due: Math.max(input.total, 0) - fromBalance,
    amount_overpaid: 0,
    amount_paid: input.paid,
    ...(input.paidOffStripe === undefined ? {} : { amount_paid_off_stripe: input.paidOffStripe }),
    amount_remaining: isPaid ? 0 : input.total - input.paid,
    amount_shipping: 0,
    application: null,
    attempt_count: 1,
    attempted: true,
    automatic_tax: {
      disabled_reason: null,
      enabled: false,
      liability: null,
      provider: null,
      status: null,
    },
    automatically_finalizes_at: null,
    billing_reason: input.subscription === null ? 'manual' : 'subscription_cycle',
    collection_method: 'charge_automatically',
    created,
    currency: input.currency,
    custom_fields: null,
    customer: input.id.replace('in_', 'cus_'),
    customer_account: null,
    customer_address: null,
    customer_email: null,
    customer_name: null,
    customer_phone: null,
    customer_shipping: null,
    customer_tax_exempt: 'none',
    default_payment_method: null,
    default_source: null,
    default_tax_rates: [],
    description: null,
    discounts: [],
    due_date: null,
    effective_at: created,
    ending_balance: Math.min(input.total, 0),
    footer: null,
    from_invoice: null,
    issuer: { type: 'self' },
    last_finalization_error: null,
    latest_revision: null,
    lines: {
      object: 'list',
      data: linesOf(input).slice(0, 10),
      has_more: input.lines.length > 10,
      url: `/v1/invoices/${input.id}/lines`,
    },
    livemode: false,
    metadata: {},
    next_payment_attempt: null,
    number: null,
    on_behalf_of: null,
    parent:
      input.subscription === null
        ? null
        : {
            type: 'subscription_details',
            quote_details: null,
            subscription_details: { metadata: {}, subscription: input.subscription },
          },
    payment_settings: {
      default_mandate: null,
      payment_method_options: null,
      payment_method_types: null,
    },
    period_end: created,
    period_start: created,
    post_payment_credit_notes_amount: 0,
    pre_payment_credit_notes_amount: 0,
    receipt_number: null,
    rendering: null,
    shipping_cost: null,
    shipping_details: null,
    starting_balance: fromBalance === 0 ? 0 : -fromBalance,
    statement_descriptor: null,
    status,
    status_transitions: {
      finalized_at: created,
      marked_uncollectible_at: null,
      paid_at: isPaid ? seconds(input.paidAt) : null,
      voided_at: null,
    },
    subtotal,
    subtotal_excluding_tax: null,
    test_clock: null,
    total: input.total,
    total_discount_amounts: discountTotals(input.lines),
    total_excluding_tax: input.net,
    total_pretax_credit_amounts: null,
    total_taxes: taxTotals(input),
    webhooks_delivered_at: null,
  };
}
