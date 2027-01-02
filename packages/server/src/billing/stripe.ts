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

/**
 * One call to Stripe gives up after this time and is repeated at most twice, so it ends below the
 * 30 seconds a hosted function may run (`maxDuration`, tools/build/functions.mjs). Without it the
 * library waits 80 seconds, the function is killed first, and a payment event stays claimed.
 */
const PATIENCE = { timeout: 8_000, maxNetworkRetries: 2 } as const;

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
  if (key) return new Stripe(key, { ...PATIENCE, telemetry: false });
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
    timeout: PATIENCE.timeout,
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

/**
 * The item of a subscription that carries the seats: the first one whose price is not metered.
 * A subscription can also have a metered item (the AI use beyond the allowance), and Stripe
 * promises no order, so the seats, the plan and the period are never read by position.
 */
export function seatItem(
  subscription: Pick<Stripe.Subscription, 'items'>,
): Stripe.SubscriptionItem | undefined {
  return subscription.items.data.find((item) => item.price.recurring?.usage_type !== 'metered');
}

/** Whether two prices are billed for periods of the same length. */
export function sameInterval(
  a: Pick<Stripe.Price, 'recurring'>,
  b: Pick<Stripe.Price, 'recurring'>,
): boolean {
  return (
    a.recurring?.interval === b.recurring?.interval &&
    a.recurring?.interval_count === b.recurring?.interval_count
  );
}

// ---- Subscription change, preview and cancel (T06BS05; design part 6, 2.16 and 4.3) ----
// Each call is a typed method of the installed SDK; the stand-in of tools/stripe-mock answers
// all of them, so tests need no Stripe account.

/**
 * How Stripe treats the difference of a change: invoiced at once, left for the next invoice, or not reckoned at
 * all (`none`: a price staff gave, ./price-grant.ts; the next period is the first that is billed at it).
 */
export type ProrationBehavior = 'always_invoice' | 'create_prorations' | 'none';

export interface SubscriptionChange {
  subscriptionId: string;
  /** The subscription item that carries the per-seat price. */
  itemId: string;
  /** The new price; left out when the item keeps the one it has (`changeParams`). */
  priceId?: string;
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
 * cannot be asked for different things. A price that stays is not named: "If you're updating an existing
 * item without changing its price, omit both" (docs.stripe.com/api/subscription_items/update), and an
 * archived one, which a company may well hold, "can't be added to new invoices or subscriptions"
 * (docs.stripe.com/products-prices/manage-prices; both read on 31 December 2026).
 */
function changeParams(change: Omit<SubscriptionChange, 'subscriptionId' | 'idempotencyKey'>) {
  const price = change.priceId === undefined ? {} : { price: change.priceId };
  return {
    items: [{ id: change.itemId, ...price, quantity: change.quantity }],
    proration_behavior: change.prorationBehavior,
    ...(change.prorationDate === undefined ? {} : { proration_date: change.prorationDate }),
  };
}

/**
 * Changes the quantity, and the price if given, of a subscription's item (`POST /v1/subscriptions/:id`).
 * `bound`: how long the answer is waited for; default the client's own patience.
 */
export async function updateSubscription(
  change: SubscriptionChange,
  deps: Pick<BillingDeps, 'stripe'> = {},
  bound?: Stripe.RequestOptions,
): Promise<Stripe.Response<Stripe.Subscription>> {
  const stripe = deps.stripe ?? stripeClient();
  const { idempotencyKey } = change;
  const options = idempotencyKey === undefined ? bound : { ...bound, idempotencyKey };
  return stripe.subscriptions.update(change.subscriptionId, changeParams(change), options);
}

export interface ChangePreviewInput {
  customerId: string;
  subscriptionId: string;
  itemId: string;
  /** Left out when the price stays, as the change will leave it out (`SubscriptionChange`). */
  priceId?: string;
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
export const net = (line: Stripe.InvoiceLineItem): number =>
  (line.discount_amounts ?? []).reduce((left, discount) => left - discount.amount, line.amount);

const sum = (lines: Stripe.InvoiceLineItem[]): number =>
  lines.reduce((total, line) => total + net(line), 0);

const startOf = (lines: Stripe.InvoiceLineItem[]): number =>
  Math.min(...lines.map((line) => line.period.start));

/** A line for a whole period of the subscription, not a proration and not a separate item. */
export const isPeriodLine = (line: Stripe.InvoiceLineItem): boolean =>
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
 * Only the lines of the item `itemId` count, and those that name no item: a metered item has a line of
 * its own on the same invoice, for the use of the period that is ending, and what it costs is no part of
 * the change.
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
  let lines = invoice.lines.data;
  if (invoice.lines.has_more) {
    lines = await stripe.invoices
      .listLineItems(invoice.id, { limit: 100 })
      .autoPagingToArray({ limit: PREVIEW_LINES_MAX });
    if (lines.length >= PREVIEW_LINES_MAX) throw new ChangePreviewError('has too many lines');
  }
  // A proration kept as an invoice item names no subscription item.
  const ours = (line: Stripe.InvoiceLineItem): boolean => {
    const item = line.parent?.subscription_item_details?.subscription_item;
    return !item || item === input.itemId;
  };
  return { invoice, lines: lines.filter(ours) };
}

/**
 * What is asked of the end of a subscription (read on 30 December 2026):
 * - `with_period`: `cancel_at_period_end` true, "to complete the duration of time the customer has already
 *   paid for" (docs.stripe.com/billing/subscriptions/cancel, "Cancel at the end of the current billing period");
 * - `not_with_period`: the same field false, which "only affects subscriptions that haven't reached the end of
 *   their billing period" (that page, "Stop a pending cancellation");
 * - `no_day`: `cancel_at` empty, for a day of its own (that page, "Set a custom cancel date": such a day is
 *   changed, added or removed by `cancel_at`; docs.stripe.com/api/subscriptions/update; an empty value unsets
 *   a field, as the type of the installed SDK has it).
 * - `as_it_is`: nothing of it, for a request that changes only the metadata (./closing.ts).
 * - `{ day }`: `cancel_at`, a day of its own (seconds). Setting one makes a proration when it cuts a period
 *   short, unless `proration_behavior` is `none` (docs.stripe.com/api/subscriptions/update).
 * The two fields are never sent together.
 */
const END_PARAMS = {
  with_period: { cancel_at_period_end: true },
  not_with_period: { cancel_at_period_end: false },
  no_day: { cancel_at: '' },
  as_it_is: {},
} as const satisfies Record<string, Stripe.SubscriptionUpdateParams>;
export type EndWanted = keyof typeof END_PARAMS | { day: number };

/**
 * How long somebody who cancels waits for one answer. No retry: what Stripe has is read after a failure, and
 * all of it has to fit into the 30 s a hosted function may run.
 */
export const END_CALL = { timeout: 8_000, maxNetworkRetries: 0 } as const;

/**
 * Sets a subscription to end, or takes that back (`POST /v1/subscriptions/:id`); nothing else changes but
 * the keys of `metadata`, in the same request (./closing.ts). `bound`: how long the answer is waited for.
 */
export async function setSubscriptionEnd(
  subscriptionId: string,
  wanted: EndWanted,
  idempotencyKey: string,
  deps: Pick<BillingDeps, 'stripe'> = {},
  bound: Stripe.RequestOptions = END_CALL,
  metadata?: Stripe.MetadataParam,
): Promise<Stripe.Response<Stripe.Subscription>> {
  const stripe = deps.stripe ?? stripeClient();
  const params: Stripe.SubscriptionUpdateParams =
    typeof wanted === 'string'
      ? END_PARAMS[wanted]
      : { cancel_at: wanted.day, proration_behavior: 'none' };
  return stripe.subscriptions.update(subscriptionId, metadata ? { ...params, metadata } : params, {
    ...bound,
    idempotencyKey,
  });
}

/** What a cancellation came to: Stripe's answers for a cancelled or unknown subscription are not errors here. */
export type CancelOutcome = 'cancelled' | 'already_cancelled' | 'not_found';

/**
 * Cancels a subscription at once (`DELETE /v1/subscriptions/:id`). When Stripe refuses the
 * request, the subscription is looked up to tell "already cancelled" (it exists, status
 * `canceled`) from "no such subscription" (`resource_missing`); any other failure throws. No final
 * invoice and no proration is made: both are Stripe's default, and nothing here asks for them.
 */
export async function cancelSubscription(
  subscriptionId: string,
  deps: Pick<BillingDeps, 'stripe'> = {},
  bound?: Stripe.RequestOptions,
): Promise<CancelOutcome> {
  const stripe = deps.stripe ?? stripeClient();
  const invalid = (error: unknown): error is Stripe.errors.StripeInvalidRequestError =>
    error instanceof stripe.errors.StripeInvalidRequestError;
  try {
    await stripe.subscriptions.cancel(subscriptionId, {}, bound);
    return 'cancelled';
  } catch (error) {
    if (!invalid(error)) throw error;
    let found: Stripe.Subscription;
    try {
      found = await stripe.subscriptions.retrieve(subscriptionId, {}, bound);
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

/** How long the billing sweep waits for one answer (./ask-end.ts). No retry: the next sweep is it. */
export const SWEEP_READ = { timeout: 5_000, maxNetworkRetries: 0 } as const;

/**
 * A subscription as Stripe has it now, for a payment event; `missing` when Stripe has none of that id.
 * Everything else throws, and the event is not applied: no answer, a failure of Stripe, a key that is
 * wrong or may not read (401, 403).
 *
 * "No such subscription" (404, code `resource_missing`) is not enough for `missing`: a key of the other
 * mode, or of another account, gets the same code for a subscription that lives. So the customer is
 * asked for with the same key. Only a key that finds the customer (also one deleted since, which Stripe
 * still answers) looks into the right account and mode. Without a customer to ask for, it throws.
 * `bound`: how long each of the two questions waits.
 */
export async function readSubscription(
  subscriptionId: string,
  customerOf: () => Promise<string | null>,
  deps: Pick<BillingDeps, 'stripe'> = {},
  bound: Stripe.RequestOptions = EVENT_READ,
): Promise<Stripe.Subscription | 'missing'> {
  const stripe = deps.stripe ?? stripeClient();
  try {
    return await stripe.subscriptions.retrieve(subscriptionId, {}, bound);
  } catch (error) {
    const unknown =
      error instanceof stripe.errors.StripeInvalidRequestError &&
      error.statusCode === 404 &&
      error.code === 'resource_missing';
    const customerId = unknown ? await customerOf() : null;
    if (!customerId) throw error;
    try {
      await stripe.customers.retrieve(customerId, {}, bound);
    } catch (other) {
      console.error('billing: neither a subscription nor its customer is found', scrubError(other));
      throw error;
    }
    return 'missing';
  }
}

/**
 * One page of Stripe's subscriptions that are not cancelled, the newest first, after the one named
 * `after`; `gone` when Stripe has none of that id any more.
 */
export async function subscriptionsPage(
  after: string | null,
  limit: number,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<{ data: Stripe.Subscription[]; has_more: boolean } | 'gone'> {
  const stripe = deps.stripe ?? stripeClient();
  try {
    return await stripe.subscriptions.list(
      { limit, ...(after ? { starting_after: after } : {}) },
      SWEEP_READ,
    );
  } catch (error) {
    const gone =
      after !== null &&
      error instanceof stripe.errors.StripeInvalidRequestError &&
      error.code === 'resource_missing';
    if (gone) return 'gone';
    throw error;
  }
}

// ---- Metered use: the AI tokens beyond a plan's allowance (T06DS01c) ----
// Every call here is made by the meter job inside a small slice of the cron call, and its next
// pass is the retry: so a short timeout and no retries. One is left all the same: the client sends a
// request whose connection was closed (`ECONNRESET`, `EPIPE`) once more, half a second later, with a
// timeout of its own and the same `Idempotency-Key`. Stripe may have taken the first one; that does no
// harm, as an event has its identifier and an added item its key. So one call can last 6.5 s; the
// job waits for none longer than its time budget counts (`METER_CALL_MS`).

const METER_CALL = { timeout: 3_000, maxNetworkRetries: 0 } as const;

/**
 * Whether the meter counts what `reportMeterEvent` sends: the sum of `value`, per
 * `stripe_customer_id`. Any other takes the events too and bills something else, or nothing.
 */
const countsOurs = (meter: Stripe.Billing.Meter): boolean =>
  meter.default_aggregation.formula === 'sum' &&
  meter.customer_mapping.event_payload_key === 'stripe_customer_id' &&
  meter.value_settings.event_payload_key === 'value';

/**
 * The id of the active meter that sums the events named `eventName`, or null. One of that name
 * that counts in another way is not taken (logged, `meter.wrong_setup`).
 */
export async function findMeter(
  eventName: string,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<string | null> {
  const stripe = deps.stripe ?? stripeClient();
  let wrong = false;
  let after: string | undefined;
  // Page by page, not with the client's iterator: the job checks its time before each request.
  for (;;) {
    const page = await stripe.billing.meters.list(
      { status: 'active', limit: 100, ...(after ? { starting_after: after } : {}) },
      METER_CALL,
    );
    const named = page.data.filter((meter) => meter.event_name === eventName);
    const meter = named.find(countsOurs);
    if (meter) return meter.id;
    wrong ||= named.length > 0;
    after = page.data.at(-1)?.id;
    if (!page.has_more || !after) break;
  }
  if (wrong) console.error('meter.wrong_setup');
  return null;
}

/**
 * The active price with this lookup key, null without one, `'wrong_meter'` when it is not billed
 * by the use of `meterId`: what is reported there would be on no invoice.
 */
export async function meteredPrice(
  lookupKey: string,
  meterId: string,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<Stripe.Price | 'wrong_meter' | null> {
  const stripe = deps.stripe ?? stripeClient();
  const found = await stripe.prices.list(
    { lookup_keys: [lookupKey], active: true, limit: 1 },
    METER_CALL,
  );
  const price = found.data[0];
  if (!price) return null;
  const { usage_type: usage, meter } = price.recurring ?? {};
  return usage === 'metered' && meter === meterId ? price : 'wrong_meter';
}

export interface MeteredItemInput {
  subscriptionId: string;
  /** The customer the use is reported for; the subscription must be this customer's. */
  customerId: string;
  meterId: string;
  /** The metered price of the plan now, or null when it has none: then nothing is added or swapped. */
  price: Pick<Stripe.Price, 'id' | 'recurring'> | null;
  /** An item that is there keeps its price: the use still to report was made under it. */
  keep: boolean;
}

export type MeteredItemOutcome =
  | 'ok'
  | 'added'
  | 'swapped'
  | 'no_price'
  | 'wrong_interval'
  | 'wrong_customer';

/** The item of the subscription that bills the meter; throws when there are two. */
function meteredItem(
  subscription: Stripe.Subscription,
  meterId: string,
): Stripe.SubscriptionItem | undefined {
  const items = subscription.items.data.filter((item) => item.price.recurring?.meter === meterId);
  if (items.length > 1) {
    throw Object.assign(new Error('billing: a subscription has two items of one meter'), {
      code: 'two_metered_items',
    });
  }
  return items[0];
}

/**
 * Makes sure a subscription bills a meter through exactly one item. Two items of one meter would
 * each bill all of its use, so a new price is swapped into the item that is there, an add
 * carries an idempotency key that two processes share, and a subscription that has two all the
 * same is an error: nothing may be reported for it until staff removed one.
 * `'wrong_interval'`: the price is not billed for periods as long as the seats' price. Stripe would
 * then bill the two items on invoices of their own, which `previewChange` does not reckon with (its
 * next invoice is the first one, whatever is on it), and with classic billing mode it refuses the
 * pair. So no such item is added, swapped in or reported for; only `keep` leaves one that is there.
 */
export async function ensureMeteredItem(
  input: MeteredItemInput,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<MeteredItemOutcome> {
  const stripe = deps.stripe ?? stripeClient();
  const { subscriptionId, customerId, meterId, price, keep } = input;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {}, METER_CALL);
  const { customer } = subscription;
  if ((typeof customer === 'string' ? customer : customer.id) !== customerId) {
    return 'wrong_customer';
  }
  const item = meteredItem(subscription, meterId);
  if (item && keep) return 'ok';
  if (price === null) return 'no_price';
  const seat = seatItem(subscription);
  if (seat && !sameInterval(seat.price, price)) return 'wrong_interval';
  if (item?.price.id === price.id) return 'ok';
  if (item) {
    // `create_prorations`: use before the swap is billed at the old price (flexible billing mode).
    await stripe.subscriptionItems.update(
      item.id,
      { price: price.id, proration_behavior: 'create_prorations' },
      METER_CALL,
    );
    return 'swapped';
  }
  // One key a minute: two processes at the same moment add one item, and one that staff removed
  // can be added again (Stripe answers a key it knows with its first answer for a day).
  const minute = Math.floor(Date.now() / 60_000);
  await stripe.subscriptionItems.create(
    { subscription: subscriptionId, price: price.id },
    { ...METER_CALL, idempotencyKey: `metered-item:${subscriptionId}:${meterId}:${minute}` },
  );
  // The answer does not tell what the subscription holds now: at the turn of the minute another
  // process may have added a second item under another key, and a key that is known gets its first
  // answer again, also when the item was removed since.
  const now = await stripe.subscriptions.retrieve(subscriptionId, {}, METER_CALL);
  if (!meteredItem(now, meterId)) {
    throw Object.assign(new Error('billing: the metered item that was added is not there'), {
      code: 'no_metered_item',
    });
  }
  return 'added';
}

export interface MeterEventInput {
  eventName: string;
  customerId: string;
  /** The use to add to the meter. */
  value: number;
  /** At most 100 characters. Stripe takes one identifier once within at least 24 hours. */
  identifier: string;
  /** Seconds; at most 35 days old and 5 minutes ahead. */
  timestamp: number;
}

/**
 * Reports use (`POST /v1/billing/meter_events`). `'sent'` is Stripe's 200, which is no proof that
 * it counted: it drops a repeated identifier silently or refuses it (`'duplicate'`), and it
 * reports an event it cannot count (an unknown customer, a timestamp out of range) only later.
 * `meterSum` tells what was counted. Every other error throws.
 */
export async function reportMeterEvent(
  event: MeterEventInput,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<'sent' | 'duplicate'> {
  const stripe = deps.stripe ?? stripeClient();
  try {
    await stripe.billing.meterEvents.create(
      {
        event_name: event.eventName,
        payload: { stripe_customer_id: event.customerId, value: String(event.value) },
        identifier: event.identifier,
        timestamp: event.timestamp,
      },
      METER_CALL,
    );
    return 'sent';
  } catch (error) {
    const refused =
      error instanceof stripe.errors.StripeError &&
      error.statusCode === 400 &&
      error.code === 'duplicate_meter_event';
    if (refused) return 'duplicate';
    throw error;
  }
}

export interface MeterSumInput {
  meterId: string;
  customerId: string;
  /** Seconds, on a whole minute; an event of this second counts. */
  from: number;
  /** Seconds, on a whole minute; an event of this second no longer counts. */
  to: number;
}

/** What Stripe has counted for a customer from `from` until before `to`; 0 without a summary. */
export async function meterSum(
  { meterId, customerId, from, to }: MeterSumInput,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<number> {
  const stripe = deps.stripe ?? stripeClient();
  // Without `value_grouping_window` Stripe answers one summary of the whole range.
  const summaries = await stripe.billing.meters.listEventSummaries(
    meterId,
    { customer: customerId, start_time: from, end_time: to },
    METER_CALL,
  );
  return summaries.data[0]?.aggregated_value ?? 0;
}
