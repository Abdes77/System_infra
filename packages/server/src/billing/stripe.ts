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
