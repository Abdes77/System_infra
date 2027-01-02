// createCheckout, createTenantCheckout and createPortalLink: the Stripe pages a user is sent to
// (docs/ARCHITECTURE.md section 12). A signup pays through a Checkout session for its plan's
// per-seat price, quantity = seats, card required, a trial only when `trialDays` is given; the
// session names the signup (`client_reference_id` and the metadata of the session and its
// subscription), which is how the paid webhook finds it. An existing tenant without a current
// subscription (a card-less trial, running or ended, or a workspace made by staff) pays through a
// session whose metadata names the tenant (`tenantId`, never a signup); the paid webhook attaches
// the subscription to that tenant (`attachTenantCheckout` in ./events.ts; design part 6, 4.3).
import type { BillingCheckoutRefusal } from '@erp/api-contract';
import { type PlatformApi, platformApi, type Signup } from '@erp/db';
import type Stripe from 'stripe';
import {
  type CheckoutRefused,
  isClosedWorkspace,
  openCheckoutOnce,
  openSignupCheckoutOnce,
  signupPayment,
  WorkspaceClosedError,
} from './open-checkout.ts';
import { chargedPrice, type PriceChoice, priceFor, salePrice, storedPrice } from './prices.ts';
import { assertSignupSale, judgeSale, openedAsOwn } from './sale.ts';
import { customerOfTenant, subscriptionSeats } from './store.ts';
import { stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export type BillingRefusal =
  | 'signup_not_found'
  | 'invalid_seats'
  | 'invalid_trial'
  | 'no_price'
  | 'no_customer'
  /** The signup was paid a moment ago; the payment is not in effect yet. */
  | 'payment_processing'
  /** The signup is paid (or a trial): there is nothing to pay. */
  | 'already_paid'
  /** The signup holds its place of an offer no longer: another one of the same person took it over. */
  | 'place_lost';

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

/** What a Checkout session is made of, whoever it is for. */
interface CheckoutSessionInput {
  seats: number;
  successUrl: string;
  cancelUrl: string;
  /** As `CheckoutInput.trialDays`; a tenant's session has none. */
  trialDays?: number;
  email: string;
  priceId: string;
  /** A Stripe customer id: the session then belongs to that customer instead of an email. */
  customer?: string;
}

/** A session names either the signup that pays or the existing tenant that pays, never both. */
export type CheckoutParamsInput = CheckoutSessionInput &
  (
    | { signupId: string; tenantId?: undefined; planKey?: undefined }
    /** `planKey`: the plan bought, which the paid webhook follows (`attachTenantCheckout`). */
    | { tenantId: string; signupId?: undefined; planKey?: string }
  );

/**
 * The Checkout session of a signup or of an existing tenant: a subscription of `seats` units of
 * the per-seat price.
 * Stripe always calculates tax (the company sells from Sweden, so VAT is due from the first sale;
 * there is no switch), collects a tax id if the buyer has one, and always collects the billing
 * address. With `trialDays` the subscription starts with that trial (Stripe charges at its end).
 * With a `customer` the session carries it in place of `customer_email` (Stripe refuses
 * both) and lets Checkout save the address and name on the customer, which Stripe needs for the
 * tax calculation (`customer_update` is allowed only together with `customer`).
 * A tenant's session also says which plan was bought at which price: the lookup key, by which the plan
 * follows the price, goes to a newer price when that is made while the page is open. The subscription does
 * not say it, because a later change of plan would leave it there.
 */
export function checkoutParams(input: CheckoutParamsInput): Stripe.Checkout.SessionCreateParams {
  // The metadata the paid webhook reads: the signup, or the tenant (design part 6, 4.3).
  const owner: Stripe.MetadataParam =
    input.signupId !== undefined ? { signupId: input.signupId } : { tenantId: input.tenantId };
  return {
    mode: 'subscription',
    line_items: [{ price: input.priceId, quantity: input.seats }],
    payment_method_collection: 'always',
    ...(input.signupId !== undefined ? { client_reference_id: input.signupId } : {}),
    ...(input.customer
      ? { customer: input.customer, customer_update: { address: 'auto', name: 'auto' } }
      : { customer_email: input.email }),
    automatic_tax: { enabled: true },
    tax_id_collection: { enabled: true },
    billing_address_collection: 'required',
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    metadata: {
      ...owner,
      ...(input.planKey === undefined ? {} : { planKey: input.planKey, priceId: input.priceId }),
    },
    subscription_data: {
      metadata: { ...owner },
      ...(input.trialDays === undefined ? {} : { trial_period_days: input.trialDays }),
    },
  };
}

const PRICE_TTL_MS = 5 * 60_000;
const prices = new WeakMap<Stripe, Map<string, { price: Stripe.Price; at: number }>>();

/**
 * The active Stripe price whose lookup key is the plan key (cached five minutes), or null when
 * the plan has none. A missing price is asked again on the next call, and with `fresh` a known one
 * too: a payment page is made with the price of now.
 */
export async function priceObjectOf(
  stripe: Stripe,
  planKey: string,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<Stripe.Price | null> {
  let known = prices.get(stripe);
  if (!known) {
    known = new Map();
    prices.set(stripe, known);
  }
  const cached = known.get(planKey);
  if (!fresh && cached && Date.now() - cached.at < PRICE_TTL_MS) return cached.price;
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

const paidRefusal = (refused: CheckoutRefused): BillingRefusal =>
  refused === 'payment_processing' ? 'payment_processing' : 'already_paid';

/**
 * The line a signup stored, as `storedPrice`; null as well for one that was never in use on a signup whose
 * offer does not name it: only an offer gives such a line, and it is sold together with that offer alone.
 */
async function keptPrice(
  api: PlatformApi,
  signup: Pick<Signup, 'id' | 'planKey'>,
  priceId: string,
  deps: BillingDeps,
): Promise<PriceChoice | null> {
  const kept = await storedPrice(signup.planKey, priceId, deps);
  if (kept?.by !== 'line' || kept.line.usedFrom) return kept;
  return (await api.signup_offer_price(signup.id)) ? kept : null;
}

/**
 * The price a signup pays: the one it stored when it began, in use or not (Q42.206); without one (the
 * plan was sold by its lookup key then, or it began before prices were stored) the price of now. When that
 * is a line, the signup is read once more: whoever took the plan's price over since it was read gave it
 * to the signup in the same transaction.
 */
async function priceOfSignup(
  api: PlatformApi,
  signup: Pick<Signup, 'id' | 'planKey' | 'priceId'>,
  deps: BillingDeps,
): Promise<PriceChoice | null> {
  if (signup.priceId) return keptPrice(api, signup, signup.priceId, deps);
  const now = await salePrice(signup.planKey, deps);
  if (now?.by === 'lookup') return now;
  const priceId = (await api.signup_get(signup.id))?.priceId;
  return priceId ? keptPrice(api, signup, priceId, deps) : now;
}

/**
 * A Checkout session for a started signup; its `url` is where the browser goes next. A signup has at
 * most one session that can be paid (`openSignupCheckoutOnce` in ./open-checkout.ts): asked again for
 * the same it gets the same one; once it was paid, `BillingError` `payment_processing`, then
 * `already_paid`. The price is the signup's own (`priceOfSignup`), asked of Stripe each time and refused
 * (`no_price`) when it is not what our line says; with another one the session before is expired. Before a new session is made the plan and the seats are judged again
 * (`SaleError`), never for a signup that was paid, and one that gave its place of an offer back gets none (`place_lost`).
 */
export async function createCheckout(
  input: CheckoutInput,
  deps: BillingDeps = {},
): Promise<{ id: string; url: string }> {
  if (!Number.isInteger(input.seats) || input.seats < 1) throw new BillingError('invalid_seats');
  const days = input.trialDays;
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > TRIAL_DAYS_MAX)) {
    throw new BillingError('invalid_trial');
  }
  const api = deps.platform ?? platformApi();
  const signup = await api.signup_get(input.signupId);
  if (!signup) throw new BillingError('signup_not_found');
  const stripe = deps.stripe ?? stripeClient();
  const choice = await priceOfSignup(api, signup, deps);
  const price = await chargedPrice(choice, { ...deps, stripe });
  if (!price) {
    // Who paid before the price went hears of the payment, not of the price.
    const paid = await signupPayment(signup.id, { ...deps, stripe });
    throw new BillingError(paid ? paidRefusal(paid) : 'no_price');
  }
  const opened = await openSignupCheckoutOnce(
    signup.id,
    checkoutParams({ ...input, email: signup.email, priceId: price.id }),
    { ...deps, stripe },
    async () => {
      await assertSignupSale(api, { ...signup, seats: input.seats });
      if (await api.signup_place_lost(signup.id)) throw new BillingError('place_lost');
    },
  );
  if ('session' in opened) return opened.session;
  throw new BillingError(paidRefusal(opened.refused));
}

/** Why a tenant's Checkout is refused: `billing.checkout` answers `VALIDATION` or `SEAT_LIMIT`. */
export type TenantCheckoutRefusal =
  | {
      kind: 'validation';
      path: 'subscription' | 'planKey' | 'seats';
      code: BillingCheckoutRefusal;
    }
  | { kind: 'seat_limit'; used: number; limit: number };

export class TenantCheckoutError extends Error {
  constructor(readonly refusal: TenantCheckoutRefusal) {
    super(
      `billing: checkout refused (${refusal.kind === 'validation' ? refusal.code : 'seat_limit'})`,
    );
    this.name = 'TenantCheckoutError';
  }
}

export interface TenantCheckoutInput {
  tenantId: string;
  planKey: string;
  seats: number;
  /** The billing user's address: the session's when the tenant has no Stripe customer. */
  email: string;
  successUrl: string;
  cancelUrl: string;
  /** The members and open invitations of the tenant (`countSeats`). */
  seatsInUse(): Promise<number>;
}

const refuseCheckout = (refusal: TenantCheckoutRefusal): never => {
  throw new TenantCheckoutError(refusal);
};

/**
 * A Checkout session for an existing tenant without a current subscription (active, trialing or
 * past due): the checks in the order of `billing.change` (a current subscription refuses first,
 * then a plan that is not public and active, unless it is the workspace's own active one, or seats
 * outside its bounds (`judgeSale`), seats below the members in use, a plan without a price), then a
 * session at the price the company holds or else the one of now (`priceFor`), without trial days whose metadata and subscription metadata name the tenant. It belongs to the tenant's Stripe customer when there is
 * one, else to `email`. A workspace has at most one session that can be paid: asked again for the
 * same plan and seats it gets the same one, for others the one before is expired, and after a
 * payment whose event is not here yet it is refused with `payment_processing`
 * (`openCheckoutOnce` in ./open-checkout.ts). Throws `TenantCheckoutError` on the first refusal, and
 * `WorkspaceClosedError` before all of them, or as soon as it is so, for a workspace that is closed.
 */
export async function createTenantCheckout(
  input: TenantCheckoutInput,
  deps: BillingDeps = {},
): Promise<{ id: string; url: string }> {
  const api = deps.platform ?? platformApi();
  if (await isClosedWorkspace(input.tenantId, api)) throw new WorkspaceClosedError();
  if ((await subscriptionSeats(input.tenantId, deps.db)) !== null) {
    return refuseCheckout({ kind: 'validation', path: 'subscription', code: 'has_subscription' });
  }
  const judged = await judgeSale(api, {
    planKey: input.planKey,
    seats: input.seats,
    opened: openedAsOwn(api, input.tenantId),
  });
  if ('refused' in judged) {
    const { path, code } = judged.refused;
    return refuseCheckout({ kind: 'validation', path, code });
  }
  const { plan } = judged;
  const { seats } = input;
  const used = await input.seatsInUse();
  if (seats < used) return refuseCheckout({ kind: 'seat_limit', used, limit: seats });
  const stripe = deps.stripe ?? stripeClient();
  // Nobody gets here with a current subscription, so none holds a price (`priceFor`).
  const choice = await priceFor(
    { tenantId: input.tenantId, planKey: plan.key, subscribed: null },
    deps,
  );
  const price = await chargedPrice(choice, { ...deps, stripe });
  if (!price) return refuseCheckout({ kind: 'validation', path: 'planKey', code: 'no_price' });
  const customer = await customerOfTenant(input.tenantId, deps.db);
  const opened = await openCheckoutOnce(
    input.tenantId,
    checkoutParams({
      tenantId: input.tenantId,
      planKey: plan.key,
      seats,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      email: input.email,
      priceId: price.id,
      ...(customer ? { customer } : {}),
    }),
    { ...deps, stripe },
  );
  if ('refused' in opened) {
    return refuseCheckout({ kind: 'validation', path: 'subscription', code: opened.refused });
  }
  return opened.session;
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
