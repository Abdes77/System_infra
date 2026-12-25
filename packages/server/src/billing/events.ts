// onBillingEvent(event): what a verified Stripe event changes (docs/ARCHITECTURE.md section 12).
// An event counts as processed only when its work is done: the run takes the event under a token
// (`billing_event_begin`), records it after the work (`billing_event_finish`) and releases it when
// the work throws, so Stripe's repeat does what is left; an event whose work was finished returns
// at once, and one another run is working on is refused (`BillingEventBusy`, 409). What an event
// shows of a subscription or a payment is never saved: the event is the occasion to read Stripe.
// What a company paid is stored inside the claim too, first of all (`REVENUE_EVENTS`, revenue.ts):
// its rows are written once anyway, so a run that was killed, or whose work failed, repeats it
// without harm. A failure there is reported and never keeps the event from its work; the daily
// reading stores what is missing.
// The events and what they do:
//   checkout.session.completed      signup_mark_paid, then the `onPaid(signupId)` hook (which
//                                   provisions), then the subscription, read from Stripe, is kept
//                                   for the tenant; nothing while its payment_status is `unpaid`
//                                   (a delayed payment method such as a bank debit), nor for a
//                                   reference that is no signup. A session of `billing.checkout`
//                                   (metadata `tenantId`, no signup) marks and provisions
//                                   nothing: `attachTenantCheckout` keeps its subscription for
//                                   that existing tenant
//   checkout.session.async_payment_succeeded   the same, once that delayed payment arrived
//   invoice.payment_failed          billing_set_past_due(tenant, when the event happened), when
//                                   the subscription is `past_due` or `unpaid` at Stripe now, or
//                                   the invoice itself is still open there after an attempt
//   invoice.paid                    revenue_put; then billing_set_past_due(tenant, null), when a
//                                   clock runs and no attempted invoice of the subscription is
//                                   left open at Stripe
//   invoice.voided                  the same: a debt can go without a payment
//   invoice.marked_uncollectible    the same, when staff forgave the invoice; one Stripe wrote off
//                                   by itself after its last try is still owed, and clears nothing
//   charge.refunded, refund.created, refund.updated, refund.failed,
//   charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated   revenue_put, nothing else
//   customer.subscription.updated   the subscription's status and seat quantity (the seat limit)
//                                   as Stripe holds them now, and the tenant's plan: the price's
//                                   lookup key, when a plan with that key exists (tenant_set_plan;
//                                   design 2.16)
//   customer.subscription.deleted   the end, as the event says it: a cancelled subscription holds
//                                   no seats
// The plan lives only in `platform.tenants.plan_key`: the `plan` of `auth.subscription` is written
// once, when the row is made, and never followed.
import { type PlatformApi, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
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
  'invoice.voided',
  'invoice.marked_uncollectible',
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
  // A reference that is no id of ours names no signup (a failure here would repeat for ever).
  if (!signupId || !UUID.test(signupId)) return null;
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
  const planKey =
    (signup && UUID.test(signup) && (await api.signup_get(signup))?.planKey) || DEFAULT_PLAN;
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
  // No signup, or a reference that is no id of ours: an unknown signup, nothing to do.
  if (!signupId || !UUID.test(signupId)) return;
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

/**
 * The subscription as Stripe holds it now. An event can do its work later than it was sent (a
 * repeat after a failure, a delivery whose claim could not be written, Stripe's own order), and a
 * newer event of the same subscription may have been applied meanwhile: so no run, the first
 * neither, saves what the event shows of a subscription, a seat limit or a payment. Any failure
 * of the read throws, a subscription Stripe says it does not have included (a key of the other
 * mode gets the same answer for one that lives): the event is released and Stripe sends it again.
 */
async function subscriptionNow(
  deps: BillingDeps,
  subscriptionId: string,
): Promise<Stripe.Subscription> {
  return (deps.stripe ?? stripeClient()).subscriptions.retrieve(subscriptionId);
}

/** The statuses of a subscription whose last invoice is not paid. */
const UNPAID = new Set<string>(['past_due', 'unpaid']);

/** The statuses that are an end: Stripe never undoes them, so the event that says one is believed. */
const ENDED = new Set<string>(['canceled', 'incomplete_expired']);

/** How many open invoices of one subscription are read to see whether one is still owed. */
const OPEN_INVOICES_READ = 100;

/**
 * Whether a failed payment is owed now. Stripe promises no order of its events and does not say
 * that the subscription already reads `past_due` when `invoice.payment_failed` is sent, so the
 * run does not rest on it: it is owed when the subscription is unpaid at Stripe, or when the
 * invoice itself, read again, is `open` and was attempted (a paid, void or uncollectible one is
 * not, nor one that was never attempted). A subscription that ended owes nothing more.
 */
async function failureOwed(
  deps: BillingDeps,
  subscriptionId: string,
  invoiceId: string | undefined,
): Promise<boolean> {
  const sub = await subscriptionNow(deps, subscriptionId);
  if (ENDED.has(sub.status)) return false;
  if (UNPAID.has(sub.status)) return true;
  if (!invoiceId) return false;
  const invoice = await (deps.stripe ?? stripeClient()).invoices.retrieve(invoiceId);
  return invoice.status === 'open' && invoice.attempted;
}

/**
 * Whether nothing of the subscription is owed any more: no invoice of it is `open` and attempted.
 * One bounded read (`OPEN_INVOICES_READ` open invoices); more open ones than that: not settled.
 */
async function settled(deps: BillingDeps, subscriptionId: string): Promise<boolean> {
  const open = await (deps.stripe ?? stripeClient()).invoices.list({
    subscription: subscriptionId,
    status: 'open',
    limit: OPEN_INVOICES_READ,
  });
  return !open.has_more && !open.data.some((invoice) => invoice.attempted);
}

/**
 * Why Stripe itself writes an invoice off when its tries are over. Such an invoice "remains
 * outstanding" (docs.stripe.com/billing/subscriptions/overview, read on 25 December 2026); one
 * with another reason, as `user_forgiven`, was forgiven by hand.
 */
const GIVEN_UP = new Set<string>(['max_payment_attempts', 'payment_not_received']);

/**
 * Whether the invoice, as Stripe holds it now, is no debt any more although nobody paid it: void,
 * or written off by hand. One written off without a reason given is not taken for forgiven.
 */
async function forgiven(deps: BillingDeps, invoiceId: string | undefined): Promise<boolean> {
  if (!invoiceId) return false;
  const invoice = await (deps.stripe ?? stripeClient()).invoices.retrieve(invoiceId);
  if (invoice.status !== 'uncollectible') return invoice.status === 'void';
  const reason = invoice.status_details?.uncollectible?.reason;
  return !!reason && !GIVEN_UP.has(reason);
}

/**
 * `invoice.payment_failed` (`since`: when it happened) and `invoice.paid` (`since` null) are only
 * the occasion to look. The non-payment clock is started when the failure is owed at Stripe now
 * (`failureOwed`), so a failure that arrives after the invoice was paid starts none. It is
 * cleared when no attempted invoice of the subscription is left open (`settled`), so the payment
 * of one of two failed invoices clears none, nor a payment that arrives after a newer failure;
 * while no clock runs a payment asks Stripe nothing. The look and the write are apart, and no
 * lock is held while Stripe is asked: so a failure looks again after it wrote the clock, and a
 * failure that is not owed is an occasion to clear like a payment (its repeat, after a look that
 * got no answer, then clears what its first run wrote), and a payment looks again after it cleared
 * the clock (`clearClock`). A read that fails throws: the event is
 * released and repeated. An invoice that names no subscription says nothing about one, nor one
 * of a subscription without a row while the workspace runs on another, and an invoice of no
 * tenant changes nothing. `invoice.voided` and `invoice.marked_uncollectible` are
 * occasions like a payment (`writtenOff`: the second, which counts only when it was forgiven).
 */
async function invoiceEvent(
  api: PlatformApi,
  deps: BillingDeps,
  invoice: Stripe.Invoice,
  since: Date | null,
  writtenOff = false,
): Promise<void> {
  const refs = invoiceRefs(invoice);
  if (!refs.subscriptionId) return;
  const tenantId = await tenantOfSubscription(
    api,
    deps,
    refs.subscriptionId,
    refs.signupId,
    refs.customerId,
  );
  if (!tenantId) return;
  // An invoice of another subscription than the one the workspace runs on says nothing about it:
  // the customer can have one more at Stripe (made by hand, or paid twice) that has no row here.
  const own = (await findSubscription(refs.subscriptionId, deps.db))?.tenantId === tenantId;
  if (!own && (await subscriptionSeats(tenantId, deps.db)) !== null) return;
  if (since !== null && (await failureOwed(deps, refs.subscriptionId, invoice.id))) {
    await unless(['TENANT_NOT_FOUND'], () => api.billing_set_past_due(tenantId, since));
    noteBillingChange();
    // The payment may have come between the look and the write, and its run found no clock to
    // clear: so the look is repeated after the write. Still owed: the clock stands.
    if (await failureOwed(deps, refs.subscriptionId, invoice.id)) return;
  }
  // Nothing of this invoice is owed (any more): the occasion to clear, as a payment is.
  if (!(await api.tenant_runtime(tenantId))?.pastDueSince) return;
  if (writtenOff && !(await forgiven(deps, invoice.id))) return;
  await clearClock(api, deps, tenantId, refs.subscriptionId);
}

/** How often a clock that other runs keep changing is judged anew. */
const CLOCK_ROUNDS = 5;

/**
 * Clears the clock that runs, when nothing of the subscription is owed. A failure of another invoice
 * may come between the look and the write: its run finds the clock running, leaves it and is done,
 * and the write would then end the clock of a debt that is owed. So the look is repeated after the
 * write, and the clock put back with the start it had when something is owed after all, or when that
 * look got no answer (the event is then repeated, and has to find the clock). After it was put back
 * the state is judged once more, since that debt may have been paid meanwhile.
 */
async function clearClock(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
  subscriptionId: string,
): Promise<void> {
  const write = async (since: Date | null) => {
    await unless(['TENANT_NOT_FOUND'], () => api.billing_set_past_due(tenantId, since));
    noteBillingChange();
  };
  for (let round = 0; round < CLOCK_ROUNDS; round += 1) {
    const running = (await api.tenant_runtime(tenantId))?.pastDueSince;
    if (!running || !(await settled(deps, subscriptionId))) return;
    await write(null);
    let still: boolean;
    try {
      still = await settled(deps, subscriptionId);
    } catch (error) {
      await write(running);
      throw error;
    }
    if (still) return;
    await write(running);
  }
  throw new Error('billing: the payment clock of a workspace kept changing');
}

/**
 * `customer.subscription.updated` and `.deleted`: the subscription of a tenant is saved as Stripe
 * holds it now, not as the event shows it. An event that says the end is saved as it is: nothing
 * comes after an end. A subscription of no tenant changes nothing, and Stripe is not asked.
 */
async function subscriptionChanged(
  api: PlatformApi,
  deps: BillingDeps,
  shown: Stripe.Subscription,
): Promise<void> {
  const tenantId = await tenantOfSubscription(
    api,
    deps,
    shown.id,
    signupOf(shown.metadata),
    idOf(shown.customer),
  );
  if (!tenantId) return;
  const sub = ENDED.has(shown.status) ? shown : await subscriptionNow(deps, shown.id);
  await keepSubscription(api, deps, tenantId, sub);
}

/**
 * Another run is working on the same event. The sender must come again: the event is not done,
 * and answering it as received would end Stripe's repeats while its work can still fail.
 */
export class BillingEventBusy extends Error {
  readonly status = 409;
  constructor() {
    super('the event is being processed');
    this.name = 'BillingEventBusy';
  }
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
 * kind, or an id whose work was finished before.
 *
 * An event counts as processed only when its work is done (finding TS7E-F5): this run takes the
 * event under a token of its own (`billing_event_begin`), records it after the work
 * (`billing_event_finish`) and releases it when the work throws, so Stripe's repeat does what
 * is left. A repeat beside a running first run throws `BillingEventBusy`. A run whose process
 * died is taken over after 300 seconds (the lease is the database's, migration 0647); a run
 * that was taken over can neither finish nor free the event under the run that holds it now.
 * Every handler below is safe to run twice and beside itself.
 */
export async function onBillingEvent(
  event: Stripe.Event,
  deps: BillingDeps = {},
): Promise<boolean> {
  if (!HANDLED_EVENTS.has(event.type)) return false;
  const api = deps.platform ?? platformApi();
  const token = newId();
  const claim = await api.billing_event_begin(event.id, token);
  if (claim === 'done') return false;
  if (claim === 'busy') throw new BillingEventBusy();
  try {
    await keepRevenue(api, deps, event);
    await applyEvent(api, deps, event);
  } catch (error) {
    // Its own failure changes nothing: the lease ends the claim then.
    await Promise.resolve()
      .then(() => api.billing_event_release(event.id, token))
      .catch(() => {});
    throw error;
  }
  await api.billing_event_finish(event.id, token);
  return true;
}

async function applyEvent(api: PlatformApi, deps: BillingDeps, event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await checkoutCompleted(api, deps, event.data.object);
      break;
    case 'invoice.payment_failed':
      await invoiceEvent(api, deps, event.data.object, new Date(event.created * 1000));
      break;
    case 'invoice.paid':
    case 'invoice.voided':
      await invoiceEvent(api, deps, event.data.object, null);
      break;
    case 'invoice.marked_uncollectible':
      await invoiceEvent(api, deps, event.data.object, null, true);
      break;
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await subscriptionChanged(api, deps, event.data.object);
      break;
  }
}
