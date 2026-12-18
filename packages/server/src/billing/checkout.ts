// createCheckout and createPortalLink: the Stripe pages a user is sent to (docs/ARCHITECTURE.md
// section 12). A signup pays through a Checkout session for its plan's per-seat price, quantity
// = seats, card required, a trial only when `trialDays` is given; the session names the signup
// (`client_reference_id` and the metadata of the session and its subscription), which is how the
// paid webhook finds it.
import { platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { customerOfTenant } from './store.ts';
import { stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export type BillingRefusal =
  | 'signup_not_found'
  | 'invalid_seats'
  | 'invalid_trial'
  | 'no_price'
  | 'no_customer';

/** Stripe's bounds of `subscription_data[trial_period_days]`. */
export const TRIAL_DAYS_MAX = 730;

export class BillingError extends Error {
  constructor(readonly reason: BillingRefusal) {
    super(`billing: ${reason}`);
    this.name = 'BillingError';
  }
}

export interface CheckoutInput {
  signupId: string;
  seats: number;
  successUrl: string;
  cancelUrl: string;
  /**
   * A trial with card: Stripe makes the subscription `trialing` for this many days (1 to 730)
   * and charges at its end. Omitted, the session has no trial.
   */
  trialDays?: number;
}

export interface CheckoutParamsInput extends CheckoutInput {
  email: string;
  priceId: string;
  /** A Stripe customer id: the session then belongs to that customer instead of an email. */
  customer?: string;
}

/**
 * The Checkout session of a signup: a subscription of `seats` units of the per-seat price.
 * Stripe always calculates tax (the company sells from Sweden, so VAT is due from the first sale;
 * there is no switch), collects a tax id if the buyer has one, and always collects the billing
 * address. With `trialDays` the subscription starts with that trial (Stripe charges at its end).
 * With a `customer` the session carries it in place of `customer_email` (Stripe refuses
 * both) and lets Checkout save the address and name on the customer, which Stripe needs for the
 * tax calculation (`customer_update` is allowed only together with `customer`).
 */
export function checkoutParams(input: CheckoutParamsInput): Stripe.Checkout.SessionCreateParams {
  return {
    mode: 'subscription',
    line_items: [{ price: input.priceId, quantity: input.seats }],
    payment_method_collection: 'always',
    client_reference_id: input.signupId,
    ...(input.customer
      ? { customer: input.customer, customer_update: { address: 'auto', name: 'auto' } }
      : { customer_email: input.email }),
    automatic_tax: { enabled: true },
    tax_id_collection: { enabled: true },
    billing_address_collection: 'required',
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    metadata: { signupId: input.signupId },
    subscription_data: {
      metadata: { signupId: input.signupId },
      ...(input.trialDays === undefined ? {} : { trial_period_days: input.trialDays }),
    },
  };
}

const PRICE_TTL_MS = 5 * 60_000;
const prices = new WeakMap<Stripe, Map<string, { price: Stripe.Price; at: number }>>();

/**
 * The active Stripe price whose lookup key is the plan key (cached five minutes), or null when
 * the plan has none. A missing price is asked again on the next call.
 */
export async function priceObjectOf(stripe: Stripe, planKey: string): Promise<Stripe.Price | null> {
  let known = prices.get(stripe);
  if (!known) {
    known = new Map();
    prices.set(stripe, known);
  }
  const cached = known.get(planKey);
  if (cached && Date.now() - cached.at < PRICE_TTL_MS) return cached.price;
  const found = await stripe.prices.list({ lookup_keys: [planKey], active: true, limit: 1 });
  const price = found.data[0];
  if (!price) return null;
  known.set(planKey, { price, at: Date.now() });
  return price;
}

/** The id of the active Stripe price whose lookup key is the plan key (cached five minutes). */
export async function priceOf(stripe: Stripe, planKey: string): Promise<string> {
  const price = await priceObjectOf(stripe, planKey);
  if (!price) throw new BillingError('no_price');
  return price.id;
}

/** A Checkout session for a started signup; its `url` is where the browser goes next. */
export async function createCheckout(
  input: CheckoutInput,
  deps: BillingDeps = {},
): Promise<{ id: string; url: string }> {
  if (!Number.isInteger(input.seats) || input.seats < 1) throw new BillingError('invalid_seats');
  const days = input.trialDays;
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > TRIAL_DAYS_MAX)) {
    throw new BillingError('invalid_trial');
  }
  const signup = await (deps.platform ?? platformApi()).signup_get(input.signupId);
  if (!signup) throw new BillingError('signup_not_found');
  const stripe = deps.stripe ?? stripeClient();
  const priceId = await priceOf(stripe, signup.planKey);
  const session = await stripe.checkout.sessions.create(
    checkoutParams({ ...input, email: signup.email, priceId }),
  );
  if (!session.url) throw new Error('billing: the Checkout session has no URL');
  return { id: session.id, url: session.url };
}

/** A billing portal session for the tenant's Stripe customer. */
export async function createPortalLink(
  tenantId: string,
  returnUrl?: string,
  deps: BillingDeps = {},
): Promise<{ url: string }> {
  const customer = await customerOfTenant(tenantId, deps.db);
  if (!customer) throw new BillingError('no_customer');
  const stripe = deps.stripe ?? stripeClient();
  const portal = await stripe.billingPortal.sessions.create({
    customer,
    ...(returnUrl ? { return_url: returnUrl } : {}),
  });
  return { url: portal.url };
}
