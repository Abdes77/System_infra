// Stripe Tax transactions and their line-item lists the tests serve through the file fake of the gate:
// what `POST /v1/tax/transactions/create_from_calculation`, `POST .../create_reversal` and
// `GET /v1/tax/transactions/<id>/line_items` answer. Written from the types of the installed SDK
// (stripe 23.2.0, `stripe/esm/resources/Tax/Transactions.d.ts` and `TransactionLineItems.d.ts`, API
// version 2026-11-18.endive), not recorded live: the build never calls Stripe. The figures are the
// invented ones of the shared cases (`../../tax-provider-cases.ts`); no tax data.
import type Stripe from 'stripe';
import { BAYSIDE_ADDRESS, TAX_DATE_NOON } from './calculations.ts';

type Line = Stripe.Tax.TransactionLineItem;

/** A line of a transaction (amounts positive) or of a reversal (`reversalOf` set, amounts negative). */
export function transactionLine(
  id: string,
  reference: string,
  amount: number,
  amountTax: number,
  reversalOf: string | null = null,
): Line {
  return {
    id,
    object: 'tax.transaction_line_item',
    amount,
    amount_tax: amountTax,
    livemode: false,
    metadata: null,
    product: null,
    quantity: 1,
    reference,
    reversal: reversalOf === null ? null : { original_line_item: reversalOf },
    tax_behavior: 'exclusive',
    tax_code: 'txcd_99999999',
    type: reversalOf === null ? 'transaction' : 'reversal',
  };
}

/** A page of `GET /v1/tax/transactions/<id>/line_items`. */
export function transactionLineList(
  transactionId: string,
  data: Line[],
  hasMore = false,
): Stripe.ApiList<Line> {
  return {
    object: 'list',
    data,
    has_more: hasMore,
    url: `/v1/tax/transactions/${transactionId}/line_items`,
  };
}

/** A transaction in Bayside Harbor, CA; a reversal names the transaction it reverses. */
export function transaction(
  id: string,
  reference: string,
  reversalOf: string | null = null,
): Stripe.Tax.Transaction {
  return {
    id,
    object: 'tax.transaction',
    created: TAX_DATE_NOON,
    currency: 'usd',
    customer: null,
    customer_details: {
      address: { ...BAYSIDE_ADDRESS, line2: null },
      address_source: 'shipping',
      ip_address: null,
      tax_ids: [],
      taxability_override: 'none',
    },
    livemode: false,
    metadata: null,
    posted_at: TAX_DATE_NOON,
    reference,
    reversal: reversalOf === null ? null : { original_transaction: reversalOf },
    ship_from_details: null,
    shipping_cost: null,
    tax_date: TAX_DATE_NOON,
    type: reversalOf === null ? 'transaction' : 'reversal',
  };
}

/** `record-repeat`: the first calculation recorded as `inv-rr-1001`. */
export const RECORD_REPEAT = transaction(
  'tax_1RecRecordRepeat01',
  'inv-rr-1001',
) satisfies Stripe.Tax.Transaction;

/** `record-other-account`: the calculation recorded by its own account as `inv-ro-1001`. */
export const RECORD_OTHER_ACCOUNT = transaction(
  'tax_1RecRecordOther001',
  'inv-ro-1001',
) satisfies Stripe.Tax.Transaction;

/** `reverse-full-repeat`: the invoice `inv-rf-1001` and its full reversal `cn-rf-2001`. */
export const REVERSE_FULL_ORIGINAL = transaction(
  'tax_1RecReverseFull001',
  'inv-rf-1001',
) satisfies Stripe.Tax.Transaction;
export const REVERSE_FULL = transaction(
  'tax_1RecReverseFull002',
  'cn-rf-2001',
  REVERSE_FULL_ORIGINAL.id,
) satisfies Stripe.Tax.Transaction;

/** `reverse-partial`: the invoice `inv-rp-1001` of two lines. */
export const REVERSE_PARTIAL_ORIGINAL = transaction(
  'tax_1RecRevPartialTx01',
  'inv-rp-1001',
) satisfies Stripe.Tax.Transaction;

/** Its lines: 10000 carrying 825 and 2550 carrying 211, as calculated. */
export const REVERSE_PARTIAL_LINES = transactionLineList(REVERSE_PARTIAL_ORIGINAL.id, [
  transactionLine('tax_li_RecRevPartialT01', 'rp-line-1', 10000, 825),
  transactionLine('tax_li_RecRevPartialT02', 'rp-line-2', 2550, 211),
]) satisfies Stripe.ApiList<Stripe.Tax.TransactionLineItem>;

/** `cn-rp-2001`: 4000 of rp-line-1 reversed, 825 × 4000 ÷ 10000 = 330 of its tax. */
export const REVERSE_PARTIAL_FIRST = transaction(
  'tax_1RecRevPartialTx02',
  'cn-rp-2001',
  REVERSE_PARTIAL_ORIGINAL.id,
) satisfies Stripe.Tax.Transaction;

/** `cn-rp-2004`: the 6000 left of rp-line-1 and all of rp-line-2. */
export const REVERSE_PARTIAL_REST = transaction(
  'tax_1RecRevPartialTx03',
  'cn-rp-2004',
  REVERSE_PARTIAL_ORIGINAL.id,
) satisfies Stripe.Tax.Transaction;

/** A reversal's own lines, as `GET .../line_items` of `cn-rp-2001` lists them. */
export const REVERSE_PARTIAL_FIRST_LINES = transactionLineList(REVERSE_PARTIAL_FIRST.id, [
  transactionLine('tax_li_RecRevPartialT03', 'rp-line-1', -4000, -330, 'tax_li_RecRevPartialT01'),
]) satisfies Stripe.ApiList<Stripe.Tax.TransactionLineItem>;

/** The lines of `inv-rp-1001` in two pages, the first saying more follow. */
export const REVERSE_PARTIAL_PAGE_1 = transactionLineList(
  REVERSE_PARTIAL_ORIGINAL.id,
  [REVERSE_PARTIAL_LINES.data[0] as Line],
  true,
) satisfies Stripe.ApiList<Stripe.Tax.TransactionLineItem>;
export const REVERSE_PARTIAL_PAGE_2 = transactionLineList(REVERSE_PARTIAL_ORIGINAL.id, [
  REVERSE_PARTIAL_LINES.data[1] as Line,
]) satisfies Stripe.ApiList<Stripe.Tax.TransactionLineItem>;

/** A page that always says more follow: the driver stops after its page cap. */
export const REVERSE_PARTIAL_ENDLESS = transactionLineList(
  REVERSE_PARTIAL_ORIGINAL.id,
  [REVERSE_PARTIAL_LINES.data[0] as Line],
  true,
) satisfies Stripe.ApiList<Stripe.Tax.TransactionLineItem>;
