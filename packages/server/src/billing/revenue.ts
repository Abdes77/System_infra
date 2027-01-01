// What a company paid, from Stripe to `platform.revenue_entries` (rules M1 to M9 and M14 of "what a
// company paid"; the arithmetic is revenue-amounts.ts, the owner of a row is found by the database).
// An event or a caller only names an id: every object is read again from Stripe, in the version the
// SDK pins, so what is stored depends on Stripe's objects alone, never on the order of events or on
// what is stored already. Rows are written once, so everything here is safe to repeat.
import type { AuthDb, PlatformApi, RevenueRowInput } from '@erp/db';
import type Stripe from 'stripe';
import { invoiceRows, returnRows } from './revenue-amounts.ts';
import { findSubscription } from './store.ts';

export interface RevenueDeps {
  stripe: Stripe;
  platform: PlatformApi;
  /** The connection for the rows of schema `auth`; default: `authDb()`. */
  db?: AuthDb;
  /**
   * How long the calls to Stripe of one call of a function here may take together, in milliseconds;
   * then it throws (`STRIPE_TIMEOUT`), and no call is retried. `revenueOfEvent` has a default of
   * `EVENT_STRIPE_MS`; the others leave it to the client when it is not given.
   */
  stripeMs?: number;
}

export interface RevenueResult {
  /** The rows that are new. */
  added: number;
  /**
   * Why there is nothing to store, or null. `not_paid`: the invoice gives no row (open, 0, paid by
   * a balance or outside Stripe). `no_invoice`: the charge paid no invoice, or Stripe does not have
   * the object. `not_final`: no refund succeeded or failed yet, or no funds of the dispute moved.
   * `canceled`: every refund of the charge was canceled, so there is nothing to wait for (M7).
   */
  skipped:
    | null
    | 'not_paid'
    | 'no_subscription'
    | 'unknown_company'
    | 'no_invoice'
    | 'not_final'
    | 'canceled';
}

/**
 * The events that say that a company's money moved. A refund that succeeds at once has no
 * `refund.updated`: it is told by `refund.created`, and by `charge.refunded` beside it.
 */
export const REVENUE_EVENTS: readonly string[] = [
  'invoice.paid',
  'charge.refunded',
  'refund.created',
  'refund.updated',
  'refund.failed',
  'charge.dispute.funds_withdrawn',
  'charge.dispute.funds_reinstated',
];

/** The time the calls to Stripe of one event have together. */
export const EVENT_STRIPE_MS = 5000;

/** `revenue_put` takes at most this many rows. */
export const REVENUE_BATCH = 500;
const PAGE = 100;
const DAY_SECONDS = 86_400;

/** The id of an object Stripe names by its id or, expanded, by itself. */
export const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

/** The subscription an invoice names (old and new API shapes). */
export function subscriptionOfInvoice(invoice: Stripe.Invoice): string | null {
  const legacy = (invoice as { subscription?: string | { id: string } | null }).subscription;
  return idOf(invoice.parent?.subscription_details?.subscription ?? legacy);
}

const skip = (skipped: RevenueResult['skipped']): RevenueResult => ({ added: 0, skipped });

class StripeTimeout extends Error {
  readonly code = 'STRIPE_TIMEOUT';
  constructor() {
    super('Stripe took too long');
    this.name = 'StripeTimeout';
  }
}

/** Makes one call to Stripe with the options it is handed. */
export type Ask = <T>(call: (options: Stripe.RequestOptions) => Promise<T>) => Promise<T>;

/** Calls that have `ms` milliseconds together, from now on; without `ms` the client's own limits. */
export function asking(ms: number | undefined): Ask {
  if (ms === undefined) return (call) => call({});
  const end = Date.now() + ms;
  return async (call) => {
    const left = end - Date.now();
    if (left <= 0) throw new StripeTimeout();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new StripeTimeout()), left);
    });
    try {
      // The client's own timeout starts again with every byte, so it is not the limit; a little
      // later than ours, it only closes a connection that answers nothing.
      return await Promise.race([call({ timeout: left + 100, maxNetworkRetries: 0 }), late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The objects of a first page and of every page after it. */
async function everyPage<T extends { id: string }>(
  first: { data: T[]; has_more: boolean },
  next: (after: { starting_after?: string }) => Promise<{ data: T[]; has_more: boolean }>,
): Promise<T[]> {
  const all = [...first.data];
  let more = first.has_more;
  while (more) {
    const last = all.at(-1);
    const page = await next(last ? { starting_after: last.id } : {});
    all.push(...page.data);
    more = page.has_more && page.data.length > 0;
  }
  return all;
}

/** Every line of an invoice: those it came with, and the pages after them. */
export const everyLine = (
  stripe: Stripe,
  ask: Ask,
  { id, lines }: { id: string; lines: Stripe.Invoice['lines'] },
): Promise<Stripe.InvoiceLineItem[]> =>
  everyPage(lines, (after) =>
    ask((o) => stripe.invoices.listLineItems(id, { limit: PAGE, ...after }, o)),
  );

/** An object Stripe does not have is skipped: asking again would not bring it. */
async function unlessMissing(
  stripe: Stripe,
  run: () => Promise<RevenueResult>,
): Promise<RevenueResult> {
  try {
    return await run();
  } catch (error) {
    const missing =
      error instanceof stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing';
    if (missing) return skip('no_invoice');
    throw error;
  }
}

async function putRows(platform: PlatformApi, rows: RevenueRowInput[]): Promise<RevenueResult> {
  let added = 0;
  let unknown = 0;
  for (let at = 0; at < rows.length; at += REVENUE_BATCH) {
    const put = await platform.revenue_put(rows.slice(at, at + REVENUE_BATCH));
    added += put.added;
    unknown += put.unknown;
  }
  return { added, skipped: unknown === rows.length ? 'unknown_company' : null };
}

/** Money that was taken back from an invoice, or came back to it. */
interface Return {
  source: Parameters<typeof returnRows>[0];
  id: string;
  amount: number;
}

/** The rows of the invoice, then those of `returns`, whose rows find their company by them (M14). */
async function putInvoice(
  { stripe, platform }: RevenueDeps,
  ask: Ask,
  invoiceId: string,
  returns: readonly Return[],
): Promise<RevenueResult> {
  const invoice = await ask((o) => stripe.invoices.retrieve(invoiceId, {}, o));
  if (!subscriptionOfInvoice(invoice)) return skip('no_subscription');
  if (invoice.status !== 'paid') return skip('not_paid');
  const lines = await everyLine(stripe, ask, { id: invoiceId, lines: invoice.lines });
  const rows = invoiceRows(invoice, lines);
  if (rows.length === 0) return skip('not_paid');
  for (const back of returns) {
    rows.push(...returnRows(back.source, back.id, back.amount, invoice, lines));
  }
  return putRows(platform, rows);
}

/**
 * The invoice a charge paid, or null. A charge does not name it: a paid `invoice_payment` joins
 * them, by the payment intent. Stripe lists no payments by charge, so for a charge without an
 * intent (none of a subscription's today) those made around it are looked through; an invoice may
 * wait some weeks for the charge that pays it.
 */
async function invoiceOfCharge(stripe: Stripe, ask: Ask, chargeId: string): Promise<string | null> {
  const charge = await ask((o) => stripe.charges.retrieve(chargeId, {}, o));
  const intent = idOf(charge.payment_intent);
  const params: Stripe.InvoicePaymentListParams = intent
    ? { limit: PAGE, payment: { type: 'payment_intent', payment_intent: intent } }
    : {
        limit: PAGE,
        status: 'paid',
        created: { gte: charge.created - 60 * DAY_SECONDS, lte: charge.created + DAY_SECONDS },
      };
  const list = (after: { starting_after?: string }) =>
    ask((o) => stripe.invoicePayments.list({ ...params, ...after }, o));
  const payments = await everyPage(await list({}), list);
  const invoices = new Set<string | null>();
  for (const { status, payment, invoice } of payments) {
    const mine = intent
      ? idOf(payment.payment_intent) === intent
      : idOf(payment.charge) === chargeId;
    if (mine && status === 'paid') invoices.add(idOf(invoice));
  }
  // M7 knows one invoice for a charge; to guess which one gave money back would store a wrong sum.
  if (invoices.size > 1) throw new Error('a charge that paid several invoices');
  return [...invoices][0] ?? null;
}

async function putReturns(
  deps: RevenueDeps,
  ask: Ask,
  chargeId: string | null,
  returns: readonly Return[],
): Promise<RevenueResult> {
  if (returns.length === 0) return skip('not_final');
  const invoiceId = chargeId && (await invoiceOfCharge(deps.stripe, ask, chargeId));
  return invoiceId ? putInvoice(deps, ask, invoiceId, returns) : skip('no_invoice');
}

/** The rows of a paid invoice. */
export function putInvoiceRevenue(deps: RevenueDeps, invoiceId: string): Promise<RevenueResult> {
  const ask = asking(deps.stripeMs);
  return unlessMissing(deps.stripe, () => putInvoice(deps, ask, invoiceId, []));
}

/**
 * The rows of every refund of the charge, after those of its invoice: `refund` rows for one that
 * succeeded or failed, and `refund_failed` rows beside them for one that failed (M7).
 */
export function putChargeRefunds(deps: RevenueDeps, chargeId: string): Promise<RevenueResult> {
  const { stripe } = deps;
  const ask = asking(deps.stripeMs);
  return unlessMissing(stripe, async () => {
    const list = (after: { starting_after?: string }) =>
      ask((o) => stripe.refunds.list({ charge: chargeId, limit: PAGE, ...after }, o));
    const refunds = await everyPage(await list({}), list);
    const returns = refunds.flatMap(({ id, amount, status }): Return[] => {
      if (status !== 'succeeded' && status !== 'failed') return [];
      const refund: Return = { source: 'refund', id, amount };
      return status === 'failed' ? [refund, { ...refund, source: 'refund_failed' }] : [refund];
    });
    // A canceled refund never gives a row: asked again for 30 days it would be reported as lost.
    const isOver = refunds.length > 0 && refunds.every(({ status }) => status === 'canceled');
    if (isOver) return skip('canceled');
    return putReturns(deps, ask, chargeId, returns);
  });
}

/**
 * The rows of a dispute, after those of its invoice: `dispute` rows once its funds were withdrawn,
 * and `dispute_won` rows beside them once they came back (M7).
 */
export function putDisputeRevenue(deps: RevenueDeps, disputeId: string): Promise<RevenueResult> {
  const { stripe } = deps;
  const ask = asking(deps.stripeMs);
  return unlessMissing(stripe, async () => {
    const dispute = await ask((o) => stripe.disputes.retrieve(disputeId, {}, o));
    const { id, amount, balance_transactions: moves } = dispute;
    const returns: Return[] = [];
    if (moves.some((move) => move.amount < 0)) {
      returns.push({ source: 'dispute', id, amount });
      if (moves.some((move) => move.amount > 0)) {
        returns.push({ source: 'dispute_won', id, amount });
      }
    }
    return putReturns(deps, ask, idOf(dispute.charge), returns);
  });
}

/**
 * The one way from an event to rows, for the webhook, the daily reading and the command. Null: not
 * an event of revenue. An invoice without a subscription, or of one no company has, costs no call to
 * Stripe. The first invoice of a new company is one of them: it arrives before
 * `checkout.session.completed` has made the company, and the daily reading stores it.
 */
export async function revenueOfEvent(
  given: RevenueDeps,
  event: Stripe.Event,
): Promise<RevenueResult | null> {
  const deps = { ...given, stripeMs: given.stripeMs ?? EVENT_STRIPE_MS };
  switch (event.type) {
    case 'invoice.paid': {
      const invoice = event.data.object;
      const subscription = subscriptionOfInvoice(invoice);
      if (!subscription) return skip('no_subscription');
      if (!(await findSubscription(subscription, deps.db))) return skip('unknown_company');
      return putInvoiceRevenue(deps, invoice.id);
    }
    case 'charge.refunded':
      return putChargeRefunds(deps, event.data.object.id);
    case 'refund.created':
    case 'refund.updated':
    case 'refund.failed': {
      const chargeId = idOf(event.data.object.charge);
      return chargeId ? putChargeRefunds(deps, chargeId) : skip('no_invoice');
    }
    case 'charge.dispute.funds_withdrawn':
    case 'charge.dispute.funds_reinstated':
      return putDisputeRevenue(deps, event.data.object.id);
    default:
      return null;
  }
}
