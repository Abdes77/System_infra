// The Stripe client of the product (docs/ARCHITECTURE.md section 12). With STRIPE_SECRET_KEY set
// it talks to Stripe; unset, it talks to the local stand-in of tools/stripe-mock (STRIPE_MOCK_URL,
// default http://127.0.0.1:12111), so the whole signup runs with no account. Only a local
// environment (APP_ENV development or test) falls back to the stand-in: in a hosted one
// (production, preview, staging, ...) a missing key makes every call fail and every webhook is
// refused, because the stand-in's webhook secret is public.
import Stripe from 'stripe';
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

/** How Stripe treats the difference of a change: an increase is invoiced at once, a decrease credited on the next invoice. */
export type ProrationBehavior = 'always_invoice' | 'create_prorations';

export interface SubscriptionChange {
  subscriptionId: string;
  /** The subscription item that carries the per-seat price. */
  itemId: string;
  /** The new price (the plan's, by lookup key). */
  priceId: string;
  /** The new seat count. */
  quantity: number;
  /** `always_invoice` for an increase, `create_prorations` for a decrease; the caller chooses. */
  prorationBehavior: ProrationBehavior;
  /** The time (seconds) the proration is calculated for: the one the preview used. */
  prorationDate?: number;
}

/** Changes the price and quantity of a subscription's item (`POST /v1/subscriptions/:id`). */
export async function updateSubscription(
  change: SubscriptionChange,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<Stripe.Subscription> {
  const stripe = deps.stripe ?? stripeClient();
  return stripe.subscriptions.update(change.subscriptionId, {
    items: [{ id: change.itemId, price: change.priceId, quantity: change.quantity }],
    proration_behavior: change.prorationBehavior,
    ...(change.prorationDate === undefined ? {} : { proration_date: change.prorationDate }),
  });
}

export interface ChangePreviewInput {
  customerId: string;
  subscriptionId: string;
  itemId: string;
  priceId: string;
  quantity: number;
  /** Default: now. The answer carries it, so the change is prorated for the same second. */
  prorationDate?: number;
}

/** An amount in minor units with its currency (lower case, as Stripe writes it). */
export interface Money {
  amount: number;
  currency: string;
}

export interface ChangePreview {
  /** What the change invoices at once: the net proration of an increase, else 0. */
  dueNow: Money;
  /** The next regular invoice (at `at`, seconds), with the credit of a decrease taken off. */
  next: Money & { at: number };
  prorationDate: number;
}

const isProration = (line: Stripe.InvoiceLineItem): boolean =>
  Boolean(
    line.parent?.subscription_item_details?.proration ||
      line.parent?.invoice_item_details?.proration,
  );

/**
 * What a change would cost (`POST /v1/invoices/create_preview`), asked with
 * `create_prorations` so one preview holds both parts: the proration lines and the next period.
 * A positive net proration is due now (the change then uses `always_invoice`); a negative one is
 * a credit on the next invoice. Amounts exclude tax, as the plans' prices do.
 * Only the lines of the item `itemId` count: a metered item has a line of its own on the same
 * invoice, for the use of the period that is ending, so its date is not the next period's.
 */
export async function previewChange(
  input: ChangePreviewInput,
  deps: Pick<BillingDeps, 'stripe'> = {},
): Promise<ChangePreview> {
  const stripe = deps.stripe ?? stripeClient();
  const prorationDate = input.prorationDate ?? Math.floor(Date.now() / 1000);
  const invoice = await stripe.invoices.createPreview({
    customer: input.customerId,
    subscription: input.subscriptionId,
    subscription_details: {
      items: [{ id: input.itemId, price: input.priceId, quantity: input.quantity }],
      proration_behavior: 'create_prorations',
      proration_date: prorationDate,
    },
  });
  let proration = 0;
  let regular = 0;
  let at: number | null = null;
  for (const line of invoice.lines.data) {
    const lineItem = line.parent?.subscription_item_details?.subscription_item;
    if (isProration(line)) {
      // A proration kept as an invoice item names no subscription item.
      if (!lineItem || lineItem === input.itemId) proration += line.amount;
    } else if (lineItem === input.itemId) {
      regular += line.amount;
      at = at === null ? line.period.start : Math.min(at, line.period.start);
    }
  }
  const currency = invoice.currency;
  const increase = proration > 0;
  return {
    dueNow: { amount: increase ? proration : 0, currency },
    next: {
      amount: Math.max(0, increase ? regular : regular + proration),
      currency,
      at: at ?? invoice.next_payment_attempt ?? invoice.period_end,
    },
    prorationDate,
  };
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
