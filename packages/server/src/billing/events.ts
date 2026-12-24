// onBillingEvent(event): what a verified Stripe event changes (docs/ARCHITECTURE.md section 12).
// Each event id is processed once (`platform_api.billing_event_once`); a repeated delivery
// returns at once. The events and the platform functions they call:
//   checkout.session.completed      signup_mark_paid, then the `onPaid(signupId)` hook (which
//                                   provisions), then the subscription is kept for the tenant;
//                                   nothing while its payment_status is `unpaid` (a delayed
//                                   payment method such as a bank debit). A session of
//                                   `billing.checkout` (metadata `tenantId`, no signup) marks and
//                                   provisions nothing: `attachTenantCheckout` keeps its
//                                   subscription for that existing tenant, or cancels it at once
//                                   when the tenant already has a current one
//   checkout.session.async_payment_succeeded   the same, once that delayed payment arrived
//   invoice.payment_failed          billing_set_past_due(tenant, when the event happened)
//   invoice.paid                    billing_set_past_due(tenant, null)
//   customer.subscription.updated   the subscription's status and seat quantity (the seat limit),
//                                   and the tenant's plan: the price's lookup key, when a plan
//                                   with that key exists (tenant_set_plan; design 2.16)
//   customer.subscription.deleted   the same: a cancelled subscription holds no seats
// Before `invoice.paid` and `customer.subscription.updated` are applied, `secondInEvent` looks
// whether they are about a subscription that charges beside the one the workspace keeps (an `unpaid`
// one paid after another was bought): it is cancelled like any second one.
// The id of an event is recorded before it is applied, except for a session of `billing.checkout`:
// that one is applied first (applying it again changes nothing) and recorded after, so when Stripe
// or the database fails in the middle, Stripe's next delivery of the event does the rest.
// The plan lives only in `platform.tenants.plan_key`: the `plan` of `auth.subscription` is written
// once, when the row is made, and never followed.
import {
  AUDIT_LOG_SOURCE,
  type BillingDuplicate,
  type BillingUnattachedReason,
  commitChange,
  getTenantDb,
  type PlatformApi,
  PlatformApiError,
  platformApi,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { noteBillingChange } from './grace.ts';
import { onPaid as defaultOnPaid } from './hooks.ts';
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
import { cancelSubscription, stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export const HANDLED_EVENTS: ReadonlySet<string> = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'invoice.payment_failed',
  'invoice.paid',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]);

/** The audit action, and the topic of the event, of a cancelled second subscription. */
export const DUPLICATE_CANCELLED = 'billing.duplicate_cancelled';

/** The plan of a subscription made by a Checkout session of a signup without a stored plan. */
const DEFAULT_PLAN = 'standard';

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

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

/** What a Stripe subscription says about the tenant's row: status, seats, period, trial. */
export function subscriptionFields(sub: Stripe.Subscription): SubscriptionFields {
  const item = sub.items.data[0];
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

/** Whether a subscription (at Stripe, or its row) is current: active, trialing or past due. */
const isCurrent = (sub: { status: string }): boolean =>
  (SEATED_STATUSES as readonly string[]).includes(sub.status);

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
 * key is the lookup key of its price. A key no plan has leaves the plan as it is; so does a
 * subscription that ended (a newer one may name another plan). A retired plan is still followed.
 */
async function followPlan(
  api: PlatformApi,
  tenantId: string,
  sub: Stripe.Subscription,
): Promise<void> {
  if (!isCurrent(sub)) return;
  const lookupKey = sub.items.data[0]?.price.lookup_key;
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

/** The audit row of a cancelled second subscription is there already: nothing more is written. */
class AlreadyWritten extends Error {}

/**
 * Cancels at once a paid subscription the tenant does not keep because it has another current one.
 * `trace` was opened before (an alert staff see, `billing_duplicate_open`), so a failure anywhere
 * here leaves it saying `not_cancelled_yet` and is thrown: the event is not recorded and Stripe
 * delivers it again. In order: the kept subscription is looked up at Stripe, and when it has ended
 * there (its event is not here yet) its row is brought up to date and nothing is cancelled
 * (returns false: the caller attaches this one); then the cancel (one already cancelled counts),
 * the audit row (one per subscription), and last the trace. Both say the kind: a second checkout, or
 * an old subscription paid late. No refund: staff decide that by hand.
 */
async function cancelDuplicate(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
  subscriptionId: string,
  invoiceId: string | null,
  trace: BillingDuplicate,
): Promise<boolean> {
  // The event again after everything was done.
  if (trace.state === 'cancelled') return true;
  const stripe = deps.stripe ?? stripeClient();
  const kept = await stripe.subscriptions.retrieve(trace.keptSubscriptionId);
  if (!isCurrent(kept)) {
    await saveSubscription(tenantId, DEFAULT_PLAN, subscriptionFields(kept), deps.db);
    return false;
  }
  const outcome = await cancelSubscription(subscriptionId, { stripe });
  // Ids and the kind only: no amount, address or card data.
  const detail = {
    keptSubscriptionId: trace.keptSubscriptionId,
    cancelledSubscriptionId: subscriptionId,
    invoiceId,
    kind: trace.kind,
  };
  try {
    await commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: DUPLICATE_CANCELLED,
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      // Once per subscription: of two deliveries at the same moment the second waits here and then
      // sees the row of the first, as does a delivery after one that died before the settle below.
      validate: async (tx) => {
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `${DUPLICATE_CANCELLED}:${subscriptionId}`,
        ]);
        const written = await tx.query(
          `select 1 from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.action = $2
              and a.detail ->> 'cancelledSubscriptionId' = $3 limit 1`,
          [tenantId, DUPLICATE_CANCELLED, subscriptionId],
        );
        if (written.length > 0) throw new AlreadyWritten();
      },
      apply: async () => detail,
      audit: (result) => ({ ...result, outcome }),
      events: (result) => [{ topic: DUPLICATE_CANCELLED, payload: result }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyWritten)) throw error;
  }
  await api.billing_duplicate_settle(subscriptionId, 'cancelled');
  return true;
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
 * sessions of one tenant completing at once only one is kept. Anything else is logged and ignored,
 * and a subscription not kept because the tenant has another current one, for no other reason, is
 * cancelled at once (`cancelDuplicate`): nobody pays twice for one workspace. One that charges for
 * this tenant and can be neither attached nor cancelled is told to staff (`billing_unattached_open`).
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
  if (!runtime) return ignored(session.id, 'no open tenant');
  const sub = await (deps.stripe ?? stripeClient()).subscriptions.retrieve(subscriptionId);
  if (tenantOfMetadata(sub.metadata) !== tenantId) {
    return ignored(session.id, 'the subscription names another owner');
  }
  const invoiceId = idOf(session.invoice) ?? idOf(sub.latest_invoice);
  /** From here on the subscription is this tenant's: while it charges, staff hear of it. */
  const unattached = async (code: BillingUnattachedReason, reason: string): Promise<false> => {
    if (isCurrent(sub)) await api.billing_unattached_open(tenantId, sub.id, invoiceId, code);
    return ignored(session.id, reason);
  };
  if (runtime.status !== 'active') return unattached('workspace_closed', 'no open tenant');
  if (!(await organizationExists(tenantId, deps.db))) {
    return ignored(session.id, 'the tenant has no organization');
  }
  const row = await findSubscription(sub.id, deps.db);
  if (row && row.tenantId !== tenantId) return ignored(session.id, "another tenant's subscription");
  // Looked at before the tenant's own subscriptions: what is another tenant's is never cancelled.
  const customerId = idOf(sub.customer);
  const holder = customerId ? await tenantOfCustomer(customerId, deps.db) : null;
  if (holder && holder !== tenantId) {
    return unattached('customer_of_another_workspace', "another tenant's customer");
  }
  /** True when this is a second subscription, which is cancelled now. */
  const cancelledAsSecond = async (): Promise<boolean> => {
    const trace = await api.billing_duplicate_open(tenantId, sub.id, invoiceId);
    return trace !== null && cancelDuplicate(api, deps, tenantId, sub.id, invoiceId, trace);
  };
  // A repeated attach of the same subscription (completed, then async-paid) only updates its row;
  // one whose row had ended and that charges again beside another is a second one all the same.
  const maybeSecond = !row || (isCurrent(sub) && !isCurrent(row));
  if (maybeSecond && (await subscriptionSeats(tenantId, deps.db)) !== null) {
    if (await cancelledAsSecond()) {
      return ignored(session.id, 'the tenant has another current subscription');
    }
  }
  if (customerId) {
    const own = await customerOfTenant(tenantId, deps.db);
    if (own && own !== customerId) return unattached('other_customer', "not the tenant's customer");
  }
  // The check above and the save as one step under a lock on the tenant (migration 0645): another
  // session of the tenant attached a moment ago is seen here, and this one is not kept.
  if (await keepSubscription(api, deps, tenantId, sub, attachSubscription)) {
    // A trace of an earlier delivery whose cancel failed, while the other subscription ended since.
    await api.billing_duplicate_settle(sub.id, 'kept');
    return true;
  }
  if (await cancelledAsSecond()) {
    return ignored(session.id, 'the tenant has another current subscription');
  }
  // What refused it is gone again (the other subscription ended meanwhile): a paid subscription is
  // neither dropped nor cancelled for that, the next delivery of the event decides afresh.
  throw new Error(`billing: Checkout session ${session.id} could not be attached yet`);
}

/**
 * The net for a subscription that charges beside the one the tenant keeps, seen in an event that is
 * not its session's: one whose row had ended (`unpaid`, `paused`; `billing.checkout` sells another
 * then) and that is current again, or, when an invoice was paid (`paidFor`: the metadata the invoice
 * carries), one this server never attached. What Stripe says now decides, not the event, which may
 * be an old one. Runs before the event is recorded, so a failure is delivered again; it writes
 * nothing for any other subscription. Answers `cancelled`; `over` when the subscription is not
 * current at Stripe; null when it is no second one.
 */
async function secondInEvent(
  api: PlatformApi,
  deps: BillingDeps,
  subscriptionId: string | null,
  invoiceId: string | null,
  paidFor?: Stripe.Metadata | null,
): Promise<'cancelled' | 'over' | null> {
  if (!subscriptionId) return null;
  const row = await findSubscription(subscriptionId, deps.db);
  if (row && isCurrent(row)) return null;
  const tenantId = row?.tenantId ?? tenantOfMetadata(paidFor);
  if (!tenantId || (await subscriptionSeats(tenantId, deps.db)) === null) return null;
  const sub = await (deps.stripe ?? stripeClient()).subscriptions.retrieve(subscriptionId);
  if (!isCurrent(sub)) return 'over';
  // As for a paid session: only this tenant's own is ever cancelled.
  if (!row && tenantOfMetadata(sub.metadata) !== tenantId) return null;
  const customerId = idOf(sub.customer);
  const holder = customerId ? await tenantOfCustomer(customerId, deps.db) : null;
  if (holder && holder !== tenantId) return null;
  if ((await api.tenant_runtime(tenantId))?.status !== 'active') return null;
  const invoice = invoiceId ?? idOf(sub.latest_invoice);
  const trace = await api.billing_duplicate_open(tenantId, sub.id, invoice);
  if (!trace) return null;
  if (await cancelDuplicate(api, deps, tenantId, sub.id, invoice, trace)) return 'cancelled';
  // The one kept has ended at Stripe: the event makes this one current. Without a row the session's
  // event attaches it, and settles the trace.
  if (row) await api.billing_duplicate_settle(sub.id, 'kept');
  return null;
}

/** Whether a session was made by `billing.checkout`: it names a tenant and no signup. */
const ofTenant = (session: Stripe.Checkout.Session): boolean =>
  session.metadata?.tenantId !== undefined &&
  !session.client_reference_id &&
  !signupOf(session.metadata);

async function checkoutCompleted(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<void> {
  if (session.mode !== 'subscription') return;
  // A session completed with a delayed payment method is not paid yet.
  if (session.payment_status === 'unpaid') return;
  // A session of `billing.checkout`: an existing tenant pays, no signup is involved.
  if (ofTenant(session)) {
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
  const legacy = (invoice as { subscription?: string | { id: string } | null }).subscription;
  return {
    subscriptionId: idOf(details?.subscription ?? legacy),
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
  // The subscription of a session of `billing.checkout` is new here until that session's event
  // attaches it; coming first, this event keeps it under the same rule (never as a second one), so
  // that `attachTenantCheckout` still finds a second one without a row and cancels it.
  const save = tenantOfMetadata(sub.metadata) ? attachSubscription : saveSubscription;
  if (tenantId) await keepSubscription(api, deps, tenantId, sub, save);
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
  if (
    (event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded') &&
    ofTenant(event.data.object)
  ) {
    await checkoutCompleted(api, deps, event.data.object);
    return api.billing_event_once(event.id);
  }
  if (event.type === 'customer.subscription.updated' && isCurrent(event.data.object)) {
    // A second one does not become the workspace's, nor does an old event revive one that is over.
    const sub = event.data.object;
    if (await secondInEvent(api, deps, sub.id, idOf(sub.latest_invoice))) {
      return api.billing_event_once(event.id);
    }
  }
  if (event.type === 'invoice.paid') {
    const invoice = event.data.object;
    const { subscriptionId } = invoiceRefs(invoice);
    const metadata = invoice.parent?.subscription_details?.metadata;
    // Its payment says nothing about the subscription the workspace keeps.
    if (
      (await secondInEvent(api, deps, subscriptionId, invoice.id ?? null, metadata)) === 'cancelled'
    ) {
      return api.billing_event_once(event.id);
    }
  }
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
