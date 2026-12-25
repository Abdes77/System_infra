// onBillingEvent(event): what a verified Stripe event changes (docs/ARCHITECTURE.md section 12).
// Each event id is processed once (`platform_api.billing_event_once`); a repeated delivery
// returns at once. Only what a company paid is stored before that mark (`REVENUE_EVENTS`,
// revenue.ts), at every delivery: its rows are written once anyway, and a process killed in between
// loses nothing, because Stripe sends the event again. A failure there is reported and never keeps
// the event from its work; the daily reading stores what is missing.
// The events and the platform functions they call:
//   checkout.session.completed      signup_mark_paid, then the `onPaid(signupId)` hook (which
//                                   provisions), then the subscription is kept for the tenant;
//                                   nothing while its payment_status is `unpaid` (a delayed
//                                   payment method such as a bank debit). A session of
//                                   `billing.checkout` (metadata `tenantId`, no signup) marks and
//                                   provisions nothing: `attachTenantCheckout` keeps its
//                                   subscription for that existing tenant
//   checkout.session.async_payment_succeeded   the same, once that delayed payment arrived
//   invoice.payment_failed          billing_set_past_due(tenant, when the event happened)
//   invoice.paid                    revenue_put, billing_set_past_due(tenant, null)
//   charge.refunded, refund.created, refund.updated, refund.failed,
//   charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated   revenue_put, nothing else
//   customer.subscription.updated   the subscription's status and seat quantity (the seat limit),
//                                   and the tenant's plan: the price's lookup key, when a plan
//                                   with that key exists (tenant_set_plan; design 2.16)
//   customer.subscription.deleted   the same: a cancelled subscription holds no seats
// The plan lives only in `platform.tenants.plan_key`: the `plan` of `auth.subscription` is written
// once, when the row is made, and never followed.
import { type PlatformApi, PlatformApiError, platformApi } from '@erp/db';
import { reportableError, settleReports, throttledReport } from '@erp/jobs';
import type Stripe from 'stripe';
import { afterAnswer } from '../auth/after-answer.ts';
import { reportError } from '../middleware/report.ts';
import { codeOf } from './advance-job.ts';
import { noteBillingChange } from './grace.ts';
import { onPaid as defaultOnPaid } from './hooks.ts';
import { idOf, REVENUE_EVENTS, revenueOfEvent, subscriptionOfInvoice } from './revenue.ts';
import {
  attachSubscription,
  customerOfTenant,
  findSubscription,
  organizationExists,
  SEATED_STATUSES,
  type SubscriptionFields,
  saveSubscription,
  subscriptionSeats,
  tenantOfCustomer,
} from './store.ts';
import { seatItem, stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export const HANDLED_EVENTS: ReadonlySet<string> = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'invoice.payment_failed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  ...REVENUE_EVENTS,
]);

/** The plan of a subscription made by a Checkout session of a signup without a stored plan. */
const DEFAULT_PLAN = 'standard';

const dateOf = (seconds: number | null | undefined): Date | null =>
  typeof seconds === 'number' ? new Date(seconds * 1000) : null;

/** The signup a Stripe object was made for (`signupId` in its metadata). */
const signupOf = (metadata: Stripe.Metadata | null | undefined): string | null =>
  metadata?.signupId ?? null;

/** A tenant id as the platform functions take it (a `uuid`). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The existing tenant a Stripe object of `billing.checkout` was made for: `tenantId` in its
 * metadata and no signup named anywhere (a signup's session is the signup's, whatever else it says).
 */
function tenantOfMetadata(
  metadata: Stripe.Metadata | null | undefined,
  clientReference?: string | null,
): string | null {
  if (signupOf(metadata) || clientReference) return null;
  const tenantId = metadata?.tenantId;
  return tenantId && UUID.test(tenantId) ? tenantId.toLowerCase() : null;
}

/** What a Stripe subscription says about the tenant's row: status, trial, and its seat item's seats and period. */
export function subscriptionFields(sub: Stripe.Subscription): SubscriptionFields {
  const item = seatItem(sub);
  return {
    stripeSubscriptionId: sub.id,
    stripeCustomerId: idOf(sub.customer),
    status: sub.status,
    seats: item?.quantity ?? 1,
    periodStart: dateOf(item?.current_period_start),
    periodEnd: dateOf(item?.current_period_end),
    // A trial with card (design 2.15): `billing_state` reads `trial_end` (its rule 4).
    trialStart: dateOf(sub.trial_start),
    trialEnd: dateOf(sub.trial_end),
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    canceledAt: dateOf(sub.canceled_at),
    endedAt: dateOf(sub.ended_at),
    billingInterval: item?.price.recurring?.interval ?? null,
  };
}

/** Rethrows anything but the named platform errors, which mean "nothing to change". */
async function unless<T>(codes: string[], run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PlatformApiError && codes.includes(error.code)) return null;
    throw error;
  }
}

/** The tenant of a signup, once provisioning has made it. */
async function tenantOfSignup(api: PlatformApi, signupId: string | null): Promise<string | null> {
  if (!signupId) return null;
  return (await api.signup_get(signupId))?.tenantId ?? null;
}

/** The tenant a subscription belongs to: its row, its signup, then its customer. */
async function tenantOfSubscription(
  api: PlatformApi,
  deps: BillingDeps,
  subscriptionId: string | null,
  signupId: string | null,
  customerId: string | null,
): Promise<string | null> {
  if (subscriptionId) {
    const row = await findSubscription(subscriptionId, deps.db);
    if (row) return row.tenantId;
  }
  const bySignup = await tenantOfSignup(api, signupId);
  if (bySignup) return bySignup;
  return customerId ? tenantOfCustomer(customerId, deps.db) : null;
}

/**
 * The tenant's plan follows a current subscription (active, trialing or past due): the plan whose
 * key is the lookup key of its seat item's price. A key no plan has leaves the plan as it is; so does a
 * subscription that ended (a newer one may name another plan). A retired plan is still followed.
 */
async function followPlan(
  api: PlatformApi,
  tenantId: string,
  sub: Stripe.Subscription,
): Promise<void> {
  if (!(SEATED_STATUSES as readonly string[]).includes(sub.status)) return;
  const lookupKey = seatItem(sub)?.price.lookup_key;
  if (!lookupKey) return;
  await unless(['UNKNOWN_PLAN', 'TENANT_NOT_FOUND'], () =>
    api.tenant_set_plan(tenantId, lookupKey),
  );
}

/**
 * Keeps a Stripe subscription as the tenant's, once its organization exists. `save` writes the row:
 * `saveSubscription`, or `attachSubscription` for the attach of a paid Checkout session.
 */
async function keepSubscription(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
  sub: Stripe.Subscription,
  save: typeof saveSubscription = saveSubscription,
): Promise<boolean> {
  if (!(await organizationExists(tenantId, deps.db))) return false;
  const signup = signupOf(sub.metadata);
  const planKey = (signup && (await api.signup_get(signup))?.planKey) || DEFAULT_PLAN;
  // The seat limit comes from the subscription: the request path reads it afresh, and the plan's
  // features with it.
  if (!(await save(tenantId, planKey, subscriptionFields(sub), deps.db))) return false;
  await followPlan(api, tenantId, sub);
  noteBillingChange();
  return true;
}

/** Notes an attach that was not made: the event is processed (once) and changes nothing. */
function ignored(sessionId: string, reason: string): false {
  console.warn(`billing: Checkout session ${sessionId} not attached: ${reason}`);
  return false;
}

/**
 * A paid Checkout session of `billing.checkout`: its subscription becomes the subscription of the
 * existing tenant its metadata names (design part 6, 4.3). No signup is marked and nothing is
 * provisioned. The event is verified, so the metadata was written by this server; still the
 * subscription is kept only when everything agrees: the tenant exists, is not closed and has an
 * organization; the subscription retrieved from Stripe names the same tenant and no signup; it
 * is no other tenant's row, nor of a customer another tenant holds, nor of another customer than
 * the tenant's own; and the tenant has no other current subscription (active, trialing or past
 * due), checked again with the save as one step per tenant (`attachSubscription`), so of two
 * sessions of one tenant completing at once only one is kept. Anything else is logged and ignored.
 * Then the subscription is kept (`keepSubscription`),
 * the tenant's plan follows the price's lookup key and the request path reads the change. The
 * trial's `trial_ends_at` stays as history: with a row in `auth.subscription` `billing_state` no
 * longer applies the card-less trial's rule, so the tenant is `active`, and stays so when that
 * subscription ends (non-payment never closes a tenant). Returns whether the subscription was kept.
 */
export async function attachTenantCheckout(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  const tenantId = tenantOfMetadata(session.metadata, session.client_reference_id);
  const subscriptionId = idOf(session.subscription);
  if (!tenantId) return ignored(session.id, 'no tenant in its metadata');
  if (!subscriptionId) return ignored(session.id, 'no subscription');
  const runtime = await api.tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return ignored(session.id, 'no open tenant');
  if (!(await organizationExists(tenantId, deps.db))) {
    return ignored(session.id, 'the tenant has no organization');
  }
  const sub = await (deps.stripe ?? stripeClient()).subscriptions.retrieve(subscriptionId);
  if (tenantOfMetadata(sub.metadata) !== tenantId) {
    return ignored(session.id, 'the subscription names another owner');
  }
  const row = await findSubscription(sub.id, deps.db);
  if (row && row.tenantId !== tenantId) return ignored(session.id, "another tenant's subscription");
  // A repeated attach of the same subscription (completed, then async-paid) only updates its row.
  if (!row && (await subscriptionSeats(tenantId, deps.db)) !== null) {
    return ignored(session.id, 'the tenant has another current subscription');
  }
  const customerId = idOf(sub.customer);
  if (customerId) {
    const holder = await tenantOfCustomer(customerId, deps.db);
    if (holder && holder !== tenantId) return ignored(session.id, "another tenant's customer");
    const own = await customerOfTenant(tenantId, deps.db);
    if (own && own !== customerId) return ignored(session.id, "not the tenant's customer");
  }
  // The check above and the save as one step under a lock on the tenant (migration 0645): another
  // session of the tenant attached a moment ago is seen here, and this one is not kept.
  if (!(await keepSubscription(api, deps, tenantId, sub, attachSubscription))) {
    return ignored(session.id, 'the tenant has another current subscription');
  }
  return true;
}

async function checkoutCompleted(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<void> {
  if (session.mode !== 'subscription') return;
  // A session completed with a delayed payment method is not paid yet.
  if (session.payment_status === 'unpaid') return;
  // A session of `billing.checkout`: an existing tenant pays, no signup is involved.
  const tenantSession =
    session.metadata?.tenantId !== undefined &&
    !session.client_reference_id &&
    !signupOf(session.metadata);
  if (tenantSession) {
    await attachTenantCheckout(api, deps, session);
    return;
  }
  const signupId = session.client_reference_id ?? signupOf(session.metadata);
  if (!signupId) return;
  const marked = await unless(['SIGNUP_NOT_FOUND'], () => api.signup_mark_paid(signupId));
  if (!marked) return;
  await (deps.onPaid ?? defaultOnPaid)(signupId);
  const subscriptionId = idOf(session.subscription);
  const tenantId = await tenantOfSignup(api, signupId);
  if (!subscriptionId || !tenantId) return;
  const sub = await (deps.stripe ?? stripeClient()).subscriptions.retrieve(subscriptionId);
  await keepSubscription(api, deps, tenantId, sub);
}

/** The subscription, its signup and customer named by an invoice (old and new API shapes). */
function invoiceRefs(invoice: Stripe.Invoice): {
  subscriptionId: string | null;
  signupId: string | null;
  customerId: string | null;
} {
  const details = invoice.parent?.subscription_details;
  return {
    subscriptionId: subscriptionOfInvoice(invoice),
    signupId: signupOf(details?.metadata),
    customerId: idOf(invoice.customer),
  };
}

async function invoiceEvent(
  api: PlatformApi,
  deps: BillingDeps,
  invoice: Stripe.Invoice,
  since: Date | null,
): Promise<void> {
  const refs = invoiceRefs(invoice);
  const tenantId = await tenantOfSubscription(
    api,
    deps,
    refs.subscriptionId,
    refs.signupId,
    refs.customerId,
  );
  if (!tenantId) return;
  await unless(['TENANT_NOT_FOUND'], () => api.billing_set_past_due(tenantId, since));
  noteBillingChange();
}

async function subscriptionChanged(
  api: PlatformApi,
  deps: BillingDeps,
  sub: Stripe.Subscription,
): Promise<void> {
  const tenantId = await tenantOfSubscription(
    api,
    deps,
    sub.id,
    signupOf(sub.metadata),
    idOf(sub.customer),
  );
  if (tenantId) await keepSubscription(api, deps, tenantId, sub);
}

/** Stores what the event says a company paid or got back. Never throws and never waits long. */
async function keepRevenue(
  api: PlatformApi,
  deps: BillingDeps,
  event: Stripe.Event,
): Promise<void> {
  if (!REVENUE_EVENTS.includes(event.type)) return;
  try {
    const stripe = deps.stripe ?? stripeClient();
    await revenueOfEvent({ stripe, platform: api, ...(deps.db ? { db: deps.db } : {}) }, event);
  } catch (error) {
    const code = codeOf(error);
    const what = `billing: the revenue of ${event.type} was not stored (${code})`;
    console.error(what);
    throttledReport(
      deps.report ?? reportError,
      `billing:revenue:${event.type}:${code}`,
      reportableError(error, what),
      { requestId: 'billing:revenue' },
    );
    afterAnswer('the report of a billing failure', () => settleReports());
  }
}

/**
 * Applies one verified Stripe event. Returns false when nothing was done: an event of another
 * kind, or an id that was processed before.
 */
export async function onBillingEvent(
  event: Stripe.Event,
  deps: BillingDeps = {},
): Promise<boolean> {
  if (!HANDLED_EVENTS.has(event.type)) return false;
  const api = deps.platform ?? platformApi();
  await keepRevenue(api, deps, event);
  if (!(await api.billing_event_once(event.id))) return false;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await checkoutCompleted(api, deps, event.data.object);
      break;
    case 'invoice.payment_failed':
      await invoiceEvent(api, deps, event.data.object, new Date(event.created * 1000));
      break;
    case 'invoice.paid':
      await invoiceEvent(api, deps, event.data.object, null);
      break;
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await subscriptionChanged(api, deps, event.data.object);
      break;
  }
  return true;
}
