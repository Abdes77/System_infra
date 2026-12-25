// The Stripe client of the product (docs/ARCHITECTURE.md section 12). With STRIPE_SECRET_KEY set
// it talks to Stripe; unset, it talks to the local stand-in of tools/stripe-mock (STRIPE_MOCK_URL,
// default http://127.0.0.1:12111), so the whole signup runs with no account. Only a local
// environment (APP_ENV development or test) falls back to the stand-in: in a hosted one
// (production, preview, staging, ...) a missing key makes every call fail and every webhook is
// refused, because the stand-in's webhook secret is public.
import Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import { fromStripe } from '../adapters/stripe-decimals.ts';
import type { BillingDeps } from './types.ts';

/** Where `tools/stripe-mock` listens by default (`pnpm dev:stack` starts it there). */
export const STRIPE_MOCK_URL = 'http://127.0.0.1:12111';
/**
 * The webhook secret shared with `tools/stripe-mock` when neither side is given one. Public on
 * purpose: it is used only while STRIPE_SECRET_KEY is unset, in a local environment.
 */
export const STRIPE_MOCK_WEBHOOK_SECRET = 'whsec_erp_local_stripe_mock';
const MOCK_KEY = 'sk_test_erp_local_stripe_mock';

/** The environments that run only on a developer's machine or in CI, never hosted. */
const LOCAL_ENVS = new Set(['development', 'test']);

const isLocal = (): boolean => LOCAL_ENVS.has((process.env.APP_ENV ?? '').trim().toLowerCase());

/** True when no Stripe key is set in a local environment: the client talks to the stand-in. */
export function usesStripeMock(): boolean {
  return !process.env.STRIPE_SECRET_KEY && isLocal();
}

export interface StripeClientOptions {
  /** The secret key; default STRIPE_SECRET_KEY. */
  key?: string;
  /**
   * The stand-in's address. Given, the client always talks to it (tests); otherwise it is used
   * when there is no key: STRIPE_MOCK_URL, else STRIPE_MOCK_URL of this file.
   */
  mockUrl?: string;
}

/** The transport of a hosted environment without a key: every request fails at once. */
class NoKeyHttpClient extends Stripe.HttpClient {
  override getClientName(): string {
    return 'no-key';
  }
  override makeRequest(): Promise<never> {
    return Promise.reject(new Error('STRIPE_SECRET_KEY is not set'));
  }
}

/** A Stripe client: the real API with a key, the stand-in without one (only when local). */
export function createStripeClient(options: StripeClientOptions = {}): Stripe {
  const key =
    options.mockUrl === undefined ? (options.key ?? process.env.STRIPE_SECRET_KEY ?? '') : '';
  if (key) return new Stripe(key, { maxNetworkRetries: 2, telemetry: false });
  if (!isLocal() && options.mockUrl === undefined) {
    // Nothing leaves the process: every request fails with STRIPE_SECRET_KEY named.
    return new Stripe(MOCK_KEY, {
      httpClient: new NoKeyHttpClient(),
      maxNetworkRetries: 0,
      telemetry: false,
    });
  }
  const url = new URL(options.mockUrl || process.env.STRIPE_MOCK_URL || STRIPE_MOCK_URL);
  const protocol = url.protocol === 'https:' ? 'https' : 'http';
  return new Stripe(MOCK_KEY, {
    host: url.hostname,
    port: Number(url.port || (protocol === 'https' ? 443 : 80)),
    protocol,
    maxNetworkRetries: 0,
    telemetry: false,
  });
}

/**
 * The secret webhook signatures are checked with: STRIPE_WEBHOOK_SECRET, else the stand-in's
 * while there is no key in a local environment. Undefined means every webhook is refused.
 */
export function stripeWebhookSecret(): string | undefined {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (secret) return secret;
  return usesStripeMock() ? STRIPE_MOCK_WEBHOOK_SECRET : undefined;
}

let shared: Stripe | undefined;

/** The process's client, made on first use. */
export function stripeClient(): Stripe {
  shared ??= createStripeClient();
  return shared;
}

// ---- Subscription change, preview and cancel (T06BS05; design part 6, 2.16 and 4.3) ----
// Each call is a typed method of the installed SDK; the stand-in of tools/stripe-mock answers
// all of them, so tests need no Stripe account.

/** How Stripe treats the difference of a change: invoiced at once, or left for the next invoice. */
export type ProrationBehavior = 'always_invoice' | 'create_prorations';

export interface SubscriptionChange {
  subscriptionId: string;
  /** The subscription item that carries the per-seat price. */
  itemId: string;
  /** The new price (the plan's, by lookup key). */
  priceId: string;
  /** The new seat count. */
  quantity: number;
  /** The caller chooses (`prorationOf` in ./change.ts). */
  prorationBehavior: ProrationBehavior;
  /** The time (seconds) the proration is calculated for: the one the preview used. */
  prorationDate?: number;
  /**
   * Of all requests with one key Stripe makes the first only: the same request gets its answer again,
   * another one is refused (docs.stripe.com/api/idempotent_requests).
   */
  idempotencyKey?: string;
}

/**
 * What Stripe is told of a change. The change and its preview both take it from here, so that they
 * cannot be asked for different things.
 */
function changeParams(change: Omit<SubscriptionChange, 'subscriptionId' | 'idempotencyKey'>) {
  return {
    items: [{ id: change.itemId, price: change.priceId, quantity: change.quantity }],
    proration_behavior: change.prorationBehavior,
    ...(change.prorationDate === undefined ? {} : { proration_date: change.prorationDate }),
  };
}

/** Changes the price and quantity of a subscription's item (`POST /v1/subscriptions/:id`). */
export async function updateSubscription(
  change: SubscriptionChange,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<Stripe.Response<Stripe.Subscription>> {
  const stripe = deps.stripe ?? stripeClient();
  const { idempotencyKey } = change;
  const options = idempotencyKey === undefined ? undefined : { idempotencyKey };
  return stripe.subscriptions.update(change.subscriptionId, changeParams(change), options);
}

export interface ChangePreviewInput {
  customerId: string;
  subscriptionId: string;
  itemId: string;
  priceId: string;
  quantity: number;
  /** What the change will send (`SubscriptionChange`); default `always_invoice`. */
  prorationBehavior?: ProrationBehavior;
  /**
   * The end (seconds) of the current period, when the change keeps that period. Left out when the
   * new price has another interval: a new period may then start at the change.
   */
  periodEnd?: number;
  /** The subscription is in a trial: Stripe may then answer that nothing is invoiced now. */
  trialing?: boolean;
  /** When the subscription is set to end (seconds): there may then be no next invoice. */
  endsAt?: number;
  /** Default: now. The answer carries it, so the change is prorated for the same second. */
  prorationDate?: number;
}

/** An amount in the minor units of `@erp/money` with its currency (lower case, as Stripe writes it). */
export interface Money {
  amount: number;
  currency: string;
}

/** Amounts without tax that is not in the price, and without the balance of the customer's account. */
export interface ChangePreview {
  /** What Stripe invoices at the change, its credits taken off; never below 0. */
  dueNow: Money;
  /** What the credits are more than the charges at the change; left out when they are not. */
  credit?: Money;
  /** The next invoice after that (at `at`, seconds), `credit` taken off; never below 0. */
  next: Money & { at: number };
  /** The subscription is set to end at `next.at`: no new period follows. Left out otherwise. */
  ends?: true;
  prorationDate: number;
}

/** Stripe answered a preview from which no amount can be read. */
export class ChangePreviewError extends Error {
  constructor(what: string) {
    super(`billing: the preview of a change ${what}`);
    this.name = 'ChangePreviewError';
  }
}

/** A new period may start this many seconds after our clock and still be the change's own. */
const CLOCK_SLACK_SECONDS = 300;
/** The most lines a preview is read to. */
const PREVIEW_LINES_MAX = 1000;

/** What a line comes to without tax: Stripe gives its discounts beside the amount. */
const net = (line: Stripe.InvoiceLineItem): number =>
  (line.discount_amounts ?? []).reduce((left, discount) => left - discount.amount, line.amount);

const sum = (lines: Stripe.InvoiceLineItem[]): number =>
  lines.reduce((total, line) => total + net(line), 0);

const startOf = (lines: Stripe.InvoiceLineItem[]): number =>
  Math.min(...lines.map((line) => line.period.start));

/** A line for a whole period of the subscription, not a proration and not a separate item. */
const isPeriodLine = (line: Stripe.InvoiceLineItem): boolean =>
  line.parent?.subscription_item_details?.proration === false;

/**
 * What a change costs (`POST /v1/invoices/create_preview`), asked with the behaviour and the second
 * the change itself will have. What a line is for is read from the start of its period, not from
 * the word "proration":
 * - `always_invoice` invoices at once in both of Stripe's billing modes ("Always invoice immediately
 *   for prorations", docs.stripe.com/api/subscriptions/update). `create_prorations` leaves
 *   everything on the next invoice, and nothing is due now, unless a new period starts.
 * - With a price of another interval, `classic` starts a new period at the change and charges the
 *   whole of it, whatever the behaviour, on a line that is no proration ("immediately charge the
 *   customer using the new price, and reset the billing date", same page). `flexible` keeps the
 *   billing date and charges only the rest up to it, and the items that already wait for an invoice
 *   (docs.stripe.com/billing/subscriptions/billing-mode/compare). Our subscriptions are flexible:
 *   the default for a Checkout from API version 2025-09-30.clover on
 *   (docs.stripe.com/changelog/clover/2025-09-30/billing-mode-default-flexible), and `checkoutParams`
 *   names no mode. Both are read from Stripe's lines; the mode is not asked for.
 * When the invoice of the change says nothing of the next one, a second preview gives all that is
 * to come, and what is due now is taken off it, so no charge is said twice. A negative invoice is a
 * credit of the customer, which the next invoice uses. A subscription set to end has no new period
 * after its last one: `next` is then 0 on the day it ends. Amounts exclude tax that is not in the
 * price. Throws `ChangePreviewError` when Stripe's answer holds no amount to say.
 */
export async function previewChange(
  input: ChangePreviewInput,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<ChangePreview> {
  const stripe = deps.stripe ?? stripeClient();
  const seconds = Math.floor(Date.now() / 1000);
  const prorationDate = input.prorationDate ?? seconds;
  const behavior = input.prorationBehavior ?? 'always_invoice';
  const nextFrom = input.periodEnd ?? Math.max(prorationDate, seconds) + CLOCK_SLACK_SECONDS;
  const isNext = (line: Stripe.InvoiceLineItem) => line.period.start >= nextFrom;

  const asked = await askPreview(stripe, input, behavior, prorationDate);
  if (asked.lines.length === 0 && !(input.trialing && behavior === 'always_invoice')) {
    throw new ChangePreviewError('has no lines');
  }
  const { currency } = asked.invoice;
  const atChange = asked.lines.filter((line) => !isNext(line));
  const later = asked.lines.filter(isNext);
  const newPeriod = atChange.find((line) => isPeriodLine(line) && line.amount > 0);
  const atOnce = behavior === 'always_invoice' || newPeriod !== undefined;
  const balance = sum(atChange);
  const dueNow = atOnce ? Math.max(0, balance) : 0;
  const credit = Math.max(0, -balance);

  let next: number;
  let at: number;
  let ends = input.endsAt !== undefined && later.length === 0;
  if (!atOnce) {
    next = sum(asked.lines);
    at = later.length > 0 ? startOf(later) : (input.endsAt ?? asked.invoice.period_end);
  } else if (later.length > 0) {
    next = sum(later) - credit;
    at = startOf(later);
  } else if (newPeriod) {
    at = newPeriod.period.end;
    ends = input.endsAt !== undefined && input.endsAt <= at;
    next = ends ? 0 : newPeriod.amount - credit;
  } else {
    const all = await askPreview(stripe, input, 'create_prorations', prorationDate);
    const coming = all.lines.filter(isNext);
    const nextAt = coming.length > 0 ? startOf(coming) : input.endsAt;
    if (nextAt === undefined) throw new ChangePreviewError('says nothing of the next invoice');
    next = sum(all.lines) - dueNow;
    at = nextAt;
    ends = coming.length === 0;
  }

  const back = fromStripe(credit, currency, 'down');
  return {
    dueNow: { amount: fromStripe(dueNow, currency, 'up'), currency },
    ...(back > 0 ? { credit: { amount: back, currency } } : {}),
    next: { amount: fromStripe(Math.max(0, next), currency, 'up'), currency, at },
    ...(ends ? { ends } : {}),
    prorationDate,
  };
}

/** One preview with all its lines (the invoice itself carries only the first of them). */
async function askPreview(
  stripe: Stripe,
  input: ChangePreviewInput,
  behavior: ProrationBehavior,
  prorationDate: number,
): Promise<{ invoice: Stripe.Invoice; lines: Stripe.InvoiceLineItem[] }> {
  const invoice = await stripe.invoices.createPreview({
    customer: input.customerId,
    subscription: input.subscriptionId,
    subscription_details: changeParams({ ...input, prorationBehavior: behavior, prorationDate }),
  });
  if (!invoice.lines.has_more) return { invoice, lines: invoice.lines.data };
  const lines = await stripe.invoices
    .listLineItems(invoice.id, { limit: 100 })
    .autoPagingToArray({ limit: PREVIEW_LINES_MAX });
  if (lines.length >= PREVIEW_LINES_MAX) throw new ChangePreviewError('has too many lines');
  return { invoice, lines };
}

/** What a cancellation came to: Stripe's answers for a cancelled or unknown subscription are not errors here. */
export type CancelOutcome = 'cancelled' | 'already_cancelled' | 'not_found';

/**
 * Cancels a subscription at once (`DELETE /v1/subscriptions/:id`). When Stripe refuses the
 * request, the subscription is looked up to tell "already cancelled" (it exists, status
 * `canceled`) from "no such subscription" (`resource_missing`); any other failure throws.
 */
export async function cancelSubscription(
  subscriptionId: string,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<CancelOutcome> {
  const stripe = deps.stripe ?? stripeClient();
  const invalid = (error: unknown): error is Stripe.errors.StripeInvalidRequestError =>
    error instanceof stripe.errors.StripeInvalidRequestError;
  try {
    await stripe.subscriptions.cancel(subscriptionId);
    return 'cancelled';
  } catch (error) {
    if (!invalid(error)) throw error;
    let found: Stripe.Subscription;
    try {
      found = await stripe.subscriptions.retrieve(subscriptionId);
    } catch (lookup) {
      if (invalid(lookup) && lookup.code === 'resource_missing') return 'not_found';
      throw lookup;
    }
    if (found.status === 'canceled') return 'already_cancelled';
    throw error;
  }
}

/**
 * How long a payment event waits for Stripe's answer. No retry here: the event fails, and Stripe
 * delivers it again. The SDK's own limit (80 s, three tries) is longer than a webhook lives.
 */
export const EVENT_READ = { timeout: 10_000, maxNetworkRetries: 0 } as const;

/**
 * A subscription as Stripe has it now, for a payment event; `missing` when Stripe has none of that id.
 * Everything else throws, and the event is not applied: no answer, a failure of Stripe, a key that is
 * wrong or may not read (401, 403).
 *
 * "No such subscription" (404, code `resource_missing`) is not enough for `missing`: a key of the other
 * mode, or of another account, gets the same code for a subscription that lives. So the customer is
 * asked for with the same key. Only a key that finds the customer (also one deleted since, which Stripe
 * still answers) looks into the right account and mode. Without a customer to ask for, it throws.
 */
export async function readSubscription(
  subscriptionId: string,
  customerOf: () => Promise<string | null>,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<Stripe.Subscription | 'missing'> {
  const stripe = deps.stripe ?? stripeClient();
  try {
    return await stripe.subscriptions.retrieve(subscriptionId, {}, EVENT_READ);
  } catch (error) {
    const unknown =
      error instanceof stripe.errors.StripeInvalidRequestError &&
      error.statusCode === 404 &&
      error.code === 'resource_missing';
    const customerId = unknown ? await customerOf() : null;
    if (!customerId) throw error;
    try {
      await stripe.customers.retrieve(customerId, {}, EVENT_READ);
    } catch (other) {
      console.error('billing: neither a subscription nor its customer is found', scrubError(other));
      throw error;
    }
    return 'missing';
  }
}
