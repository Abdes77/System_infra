// onBillingEvent(event): what a verified Stripe event changes (docs/ARCHITECTURE.md section 12).
//
// Applied first, recorded after (step TUI08S12c). An event may ask Stripe (retrieve, cancel) and
// provision a workspace, which no transaction may hold open, so applying and recording cannot be one.
// `billing_event_state` says whether the event id was applied; a failure anywhere leaves it
// unrecorded there (`billing_event_failures` notes it), Stripe gets a 500 and delivers it again (for up
// to three days); `billing_event_done` or `billing_event_applied` records it last. An id recorded
// before this release counts as applied.
// One run at a time (finding TS7E-F5, chain F repairs 14, migration 0647). Before anything else the run
// takes the event under a token of its own (`billing_event_begin`): `done` for an id that is recorded,
// `busy` while another run took it less than 300 seconds ago, which is answered 409 (`BillingEventBusy`)
// so that Stripe comes again instead of taking the event for received while its work can still fail.
// After the record the claim ends (`billing_event_finish`); a failure frees it at once
// (`billing_event_release`), and a run whose process died is taken over after the 300 seconds. Both act
// only for the token that holds the claim. So two deliveries of one event no longer work at the same
// moment; an event can still be applied twice, after a crash before the record, a take-over of a slow
// run or beside a server of before 0647, and every kind is harmless then:
//
//   kind of event                what applying does; what a second application would do; why it does not
//   checkout.session.completed   what was paid is compared (see "The purchase"), signup_mark_paid,
//     (of a signup)              `onPaid` (provisions), the subscription kept for the workspace. Again: a
//                                second workspace, a second current subscription. Each part finds itself
//                                done; a second subscription of the signup, from another session, is
//                                cancelled once (`cancelDuplicate`); a refused payment has one alert.
//   the same (`billing.checkout`, metadata `tenantId`)   the subscription kept, or cancelled as a second
//                                one. Again: a second audit row or trace. One of each per subscription.
//   checkout.session.async_payment_succeeded   the same two, once a delayed payment arrived; a
//                                `completed` whose payment_status is `unpaid` changes nothing.
//   customer.subscription.updated   status, seats, period, and the plan of the price's lookup key, as
//                                Stripe has them now. Again, or late: see "The order" below.
//   customer.subscription.deleted   the same, and the row says `canceled`, which nothing undoes.
//   invoice.payment_failed       starts the clock of non-payment at the event's time, when the payment is
//                                owed at Stripe now (`failureOwed`): every run asks, the first too, since an
//                                event can do its work late. Again, or late: it would start after the
//                                payment. A running clock keeps its start; one about the invoice paid or
//                                voided last never counts.
//   invoice.paid                 stops the clock, once Stripe says that nothing is owed any more (see
//                                "The debt"). Late: it would stop a newer one, but that debt is seen too.
//   invoice.voided               the same: a debt may be gone without a payment. Before its failure: that
//                                one starts no clock any more, as after a payment.
//   invoice.marked_uncollectible the same occasion to ask. One that staff forgave is no debt any more; one
//                                that Stripe wrote off by itself after its last try is still owed.
// Tests: test/billing/events-again.test.ts, every kind twice, after a failure and at the same moment.
//
// The purchase (second reading of TUI08S12c). A paid session makes the workspace of a signup only when
// our own metadata names it (`signupId`). `client_reference_id` proves nothing: Stripe takes it from the
// address of a payment link, so the buyer can write it there; ours always carry both, the same, and no
// payment link (`payment_link` of the session), even one onto which staff copied our metadata. Then,
// before the signup is marked paid and anything is made, what was paid is compared (`strangePurchase`):
//   the session stored for the signup   this server made it for that signup and handed it out: it says
//                what it says, also at the price of before (docs/HUMAN_TODO.md 1.TUI08-6). A trial with
//                card too, of which nothing is paid yet.
//   any other    one of an old server around the release, or one paid beside the stored one: its
//                subscription must name the signup too, and the page must have sold one thing, at the
//                price of the signup's plan and with its seats. The price of before a new one counts: Stripe moved its lookup key to the new
//                one, so it has none, and it is of the same product.
//   the signup has its workspace   nothing is made any more, so price and seats are not compared:
//                `attachPaid` keeps the subscription or cancels it as a second one, with its trace, so
//                that nobody pays twice until staff look.
// Refused is not silent: somebody paid. Staff get the alert `billing_unmatched`, one per session, which
// they close by hand after the refund, and the event is done. A payment that is still on its way (a bank
// debit) is looked at when it has arrived. A session that names no signup and no workspace is nothing of
// ours (staff sold something else at Stripe). Tests: test/billing/signup-purchase.test.ts.
// Before migration 5987 is applied a refused payment, and a payment while a clock runs, fail and come
// again: nothing is made, nothing is lost. An old server beside this one still does as before.
//
// The order (step TUI08S13b). Stripe promises none, so what an event says of a subscription is never
// saved, except its end, which is final. `billing_subscription_marks` names the last event applied, by
// Stripe's own time and id (the Checkout event that attached it, at first), and an event is one of three:
//   older        than that one, while the row is still what the events left: the row holds a later state.
//                Recorded as `older` (`billing_event_older`), answered as received, nothing else.
//   an end       `canceled` or `incomplete_expired`: applied as it is.
//   any other    a newer one, one of the same second, one that does not carry the subscription, the first
//                after `signup.status` attached it or an old server wrote it: Stripe is asked, what it
//                says now is saved; `billing.change` saves what Stripe says too (./change.ts). A newer
//                event is no exception: the row was read from Stripe, maybe
//                after that event was made, and only our own clock, not Stripe's, says when.
//                No answer (`readSubscription` in ./stripe.ts): nothing is saved, the event fails and
//                comes again. No such subscription, and that is certain: the row is ended.
// Two events that ask at the same moment: each save names the state it read before it asked, compared
// under the lock of the workspace and of the row, so the one that comes second is refused and asks
// again. The row ends as the last question was answered, whoever finishes last.
// So the row is at any time at least as new as the event the mark names, or the subscription was
// cancelled as a second one, whose end is still to come. A save changes the token of the subscription
// (`tokenOf`) even when it leaves the row as it was, so an answer of Stripe from before it is not
// written over it. Tests: test/billing/events-order.test.ts.
//
// The debt (24 December 2026). A paid invoice need not be the one that failed: an extra one of the
// subscription, or one made by hand at Stripe without a subscription, says nothing about the debt. So
// while the clock runs, `invoice.paid` is only the occasion to ask Stripe (`nothingOwed`): three reads
// at the same time, none while no clock runs. Something is owed: the clock runs on, and the payment of
// that asks again. No answer: the event fails and comes again. An invoice that staff mark as paid
// outside Stripe sends `invoice.paid` like any other. Two more occasions, for a customer who has paid and
// would else wait for the next payment, with a yearly plan for a year: `invoice.voided`, when the
// customer paid by another invoice and staff void this one afterwards, or forgive it; and
// `customer.subscription.updated`, when Stripe calls the subscription `active` or `trialing`, a moment
// later than the invoice. Both ask about everything of the customer, since no payment says which debt is
// meant. `invoice.marked_uncollectible` is a third (review R14 of chain F repairs 14): staff can forgive a
// debt by writing the invoice off by hand, and Stripe says why an invoice was written off
// (`status_details.uncollectible.reason`). One written off during this debt is still owed when Stripe did
// it by itself after its last try (`max_payment_attempts`, `payment_not_received`: Stripe's page says such
// a one "remains outstanding") or when no reason is given; one with another reason, as `user_forgiven`, is
// forgiven.
// The look and the write of the clock are apart, and no lock is held while Stripe is asked. The write names
// the state it was decided on (`billing_clock_save`) and the round starts again when that changed. A payment
// that finds no clock leaves its time there only when it is newer, so a failure also looks again after it
// started the clock: a payment that came between its look and its write would else leave the clock on a
// paid subscription. A failure that is not owed is then an occasion to ask what is owed, like a debt that
// went without a payment, so that its repeat, after a look that got no answer, stops what its first run
// started.
// A workspace can run on several subscriptions (staff made one by hand beside the one it bought): the
// clock is one, so it stops only when nothing is owed on any that is current (`billing_current_subscriptions`),
// whichever was paid. One that has ended, and was not the one paid, holds nothing up; so when one ends
// (`customer.subscription.deleted`), the others are asked about (`settledByTheRest`): the customer may have
// paid those before, and with a yearly plan the next payment is far away.
// Tests: test/billing/debt-settled.test.ts.
//
// No debt: the first invoice of a new subscription (`billing_reason` `subscription_create`) fails, and the
// workspace never ran on that subscription (no row, or one that says `incomplete`). Nothing was bought, so
// no clock starts: else a customer who came back and whose card was declined would be shut out with nothing
// owed. NOT verified: what Stripe really sends when a card is declined on the payment page, whether this
// event at all, with that `billing_reason`, and for which state of the subscription. It is written from
// memory of Stripe's documentation, no live call was made; check 9.TUI08-1 in the test mode should look.
//
// No lock is held while Stripe is asked: a save names the state it was decided on and is refused when
// that changed, and the round starts again. Old servers beside new ones (the release): they record
// first and write the rows without a mark. An event only they saw is not applied again, as before; a
// row they wrote is not what the mark knows, so no event about it is taken for older.
// An event that fails every time holds up no other: Stripe delivers each on its own, and gives it up
// after three days. The one known to end so is a paid signup whose workspace cannot be made (its
// address was taken meanwhile): staff hear of it at the first failure (alert `billing_unprovisioned`,
// resolved once the workspace is there with its subscription). `signup.status` goes on provisioning
// while the page is open, and attaches the subscription then (`finishSignupPayment` in
// ./open-checkout.ts).
//
// Before `invoice.paid` and `customer.subscription.updated` are applied, `secondInEvent` looks
// whether they are about a subscription that charges beside the one the workspace keeps (an `unpaid`
// one paid after another was bought): it is cancelled like any second one.
// The plan lives only in `platform.tenants.plan_key`: the `plan` of `auth.subscription` is written
// once, when the row is made, and never followed.
import {
  AUDIT_LOG_SOURCE,
  type BillingDuplicate,
  type BillingEventState,
  type BillingUnattachedReason,
  type CurrentSubscriptionIds,
  commitChange,
  getTenantDb,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  type Signup,
  type SubscriptionSaved,
  type UnmatchedPayment,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { provisionState } from '../provision.ts';
import { noteBillingChange } from './grace.ts';
import { onPaid as defaultOnPaid } from './hooks.ts';
import {
  customerOfTenant,
  endedRow,
  findSubscription,
  organizationExists,
  SEATED_STATUSES,
  type SubscriptionFields,
  subscriptionRow,
  subscriptionSeats,
  tenantOfCustomer,
} from './store.ts';
import { cancelSubscription, EVENT_READ, readSubscription, stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export const HANDLED_EVENTS: ReadonlySet<string> = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'invoice.payment_failed',
  'invoice.paid',
  'invoice.voided',
  'invoice.marked_uncollectible',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]);

/** The audit action, and the topic of the event, of a cancelled second subscription. */
export const DUPLICATE_CANCELLED = 'billing.duplicate_cancelled';

/** The plan of a subscription made by a Checkout session of a signup without a stored plan. */
const DEFAULT_PLAN = 'standard';

/** How often a change that lost against another one is decided anew. */
const ROUNDS = 5;

/** Statuses of a subscription whose invoice is overdue, and of one that is paid up. */
const OVERDUE: ReadonlySet<string> = new Set(['past_due', 'unpaid']);
const PAID_UP: ReadonlySet<string> = new Set(['active', 'trialing']);

/** Statuses of a subscription whose first payment was not made (yet). */
const NEVER_BEGAN: ReadonlySet<string> = new Set(['incomplete', 'incomplete_expired']);

/** Statuses Stripe never undoes. */
const ENDED: ReadonlySet<string> = new Set(['canceled', 'incomplete_expired']);

/**
 * Why Stripe itself writes an invoice off when its tries are over. Such an invoice "remains outstanding"
 * (docs.stripe.com/billing/subscriptions/overview, read on 25 December 2026); one with another reason,
 * as `user_forgiven`, was forgiven by hand.
 */
const GIVEN_UP: ReadonlySet<string> = new Set(['max_payment_attempts', 'payment_not_received']);

/** Why `provision_tenant` refuses a signup for its address. */
const ADDRESS_TAKEN: ReadonlySet<string> = new Set(['SUBDOMAIN_TAKEN', 'RESERVED_SUBDOMAIN']);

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

/** Bought by no signup and no workspace: staff made the subscription by hand at Stripe. */
const madeByStaff = (sub: Stripe.Subscription): boolean =>
  !signupOf(sub.metadata) && !tenantOfMetadata(sub.metadata);

/**
 * Whether a subscription ends with its present period. Stripe says it in one of two ways, by the way it
 * was cancelled and the subscription's billing mode: `cancel_at_period_end`, or that very moment as
 * `cancel_at`. Another day in `cancel_at` is not one of these, and our row has no place for it.
 */
const endsWithPeriod = (sub: Stripe.Subscription): boolean =>
  sub.cancel_at_period_end ||
  (typeof sub.cancel_at === 'number' && sub.cancel_at === sub.items.data[0]?.current_period_end);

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
    cancelAtPeriodEnd: endsWithPeriod(sub),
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
  // A reference that is no id of ours names no signup (a failure here would repeat for ever).
  if (!signupId || !UUID.test(signupId)) return null;
  return (await api.signup_get(signupId))?.tenantId ?? null;
}

/** The tenant that bought a subscription, by its metadata: a workspace, or a signup's workspace. */
const buyerOf = async (
  api: PlatformApi,
  metadata: Stripe.Metadata | null | undefined,
): Promise<string | null> =>
  tenantOfMetadata(metadata) ?? (await tenantOfSignup(api, signupOf(metadata)));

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
 * A subscription as Stripe has it now, asked as `readSubscription` asks (`EVENT_READ`): a failure is
 * then noted while Stripe still waits for our answer. Throws whatever goes wrong.
 */
const subscriptionNow = (deps: BillingDeps, id: string): Promise<Stripe.Subscription> =>
  (deps.stripe ?? stripeClient()).subscriptions.retrieve(id, {}, EVENT_READ);

/** The state of a subscription as it is known now, to be named by the save decided on it. */
export const tokenOf = async (api: PlatformApi, subscriptionId: string): Promise<string> =>
  (await api.billing_event_state('', subscriptionId, new Date())).token;

/** The plan and its price that a payment page (`checkoutParams`) or a change (./change.ts) sold. */
interface Bought {
  planKey?: string;
  priceId?: string;
}

/**
 * Keeps a Stripe subscription as the tenant's, once its organization exists (null while it does not).
 * With a current one the tenant's plan follows: the plan whose key is the lookup key of its price. A
 * key no plan has leaves the plan as it is; so does a subscription that ended (a newer one may name
 * another plan). A retired plan is still followed. `token`: `tokenOf` from before `sub` was asked for.
 * `bought`: what was sold just now. It names the plan while the subscription has that very price and the
 * price has no lookup key, because Stripe gave the key to a newer price since: the customer paid for that
 * plan, and nobody would notice that he does not get it.
 */
export async function keepSubscription(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
  sub: Stripe.Subscription,
  token: string,
  bought?: Bought,
): Promise<SubscriptionSaved | null> {
  if (!(await organizationExists(tenantId, deps.db))) return null;
  const signup = signupOf(sub.metadata);
  const planKey =
    (signup && UUID.test(signup) && (await api.signup_get(signup))?.planKey) || DEFAULT_PLAN;
  const price = sub.items.data[0]?.price;
  const boughtPlan = price && price.id === bought?.priceId ? bought.planKey : undefined;
  const saved = await api.billing_subscription_save(
    subscriptionRow(tenantId, planKey, subscriptionFields(sub)),
    {
      planKey: price?.lookup_key ?? boughtPlan ?? null,
      token,
      // Only `billing_event_applied` says how new the row is, by an event of Stripe, not by our clock.
      asOf: null,
      // Nobody cancels it, so it is not hidden either.
      beside: madeByStaff(sub),
    },
  );
  // The seat limit comes from the subscription: the request path reads it afresh, and the plan's
  // features with it.
  if (saved === 'saved') noteBillingChange();
  return saved;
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
  // Only over the state read before Stripe was asked: were the kept one paid in between and its event
  // applied, this older answer would end it here, and two would charge.
  const token = await tokenOf(api, trace.keptSubscriptionId);
  const kept = await subscriptionNow(deps, trace.keptSubscriptionId);
  if (!isCurrent(kept)) {
    await keepSubscription(api, deps, tenantId, kept, token);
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
 * provisioned. Returns whether the subscription was kept (`attachPaid`).
 */
export async function attachTenantCheckout(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  const tenantId = tenantOfMetadata(session.metadata, session.client_reference_id);
  if (!tenantId) return ignored(session.id, 'no tenant in its metadata');
  const isBuyers = (sub: Stripe.Subscription) => tenantOfMetadata(sub.metadata) === tenantId;
  return attachPaid(api, deps, tenantId, session, isBuyers, session.metadata ?? undefined);
}

/**
 * Attaches the subscription of a paid Checkout session to the tenant that bought it, `billing.checkout`
 * or the signup it was made from. The event is verified, so the metadata was written by this server;
 * still the subscription is kept only when everything agrees: the tenant exists, is not closed and
 * has an organization; the subscription retrieved from Stripe names the same buyer (`isBuyers`); it
 * is no other tenant's row, nor of a customer another tenant holds, nor of another customer than
 * the tenant's own; and the tenant has no other current subscription (active, trialing or past
 * due), checked again with the save as one step per tenant (`billing_subscription_save`), so of two
 * sessions of one tenant completing at once only one is kept. Anything else is logged and ignored,
 * and a subscription not kept because the tenant has another current one, for no other reason, is
 * cancelled at once (`cancelDuplicate`): nobody pays twice for one workspace. One that charges for
 * this tenant and can be neither attached nor cancelled is told to staff (`billing_unattached_open`),
 * and so is one bought for a tenant that was deleted meanwhile (`billing_unmatched_open`).
 * Then the subscription is kept (`keepSubscription`),
 * the tenant's plan follows the price's lookup key and the request path reads the change. The
 * trial's `trial_ends_at` stays as history: with a row in `auth.subscription` `billing_state` no
 * longer applies the card-less trial's rule, so the tenant is `active`, and stays so when that
 * subscription ends (non-payment never closes a tenant). Returns whether the subscription was kept.
 */
async function attachPaid(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
  session: Stripe.Checkout.Session,
  isBuyers: (sub: Stripe.Subscription) => boolean,
  bought?: Bought,
): Promise<boolean> {
  const subscriptionId = idOf(session.subscription);
  if (!subscriptionId) return ignored(session.id, 'no subscription');
  /** Deleted while its payment page was open: nothing here ends what was bought, so staff do. */
  const deleted = async (): Promise<false> => {
    await api.billing_unmatched_open({
      sessionId: session.id,
      signupId: null,
      subscriptionId,
      invoiceId: idOf(session.invoice),
      reason: 'other_reference',
    });
    return ignored(session.id, 'no open tenant');
  };
  for (let round = 0; round < ROUNDS; round += 1) {
    const runtime = await api.tenant_runtime(tenantId);
    if (!runtime) return deleted();
    // Before Stripe is asked: a save over anything written after this is refused.
    const token = await tokenOf(api, subscriptionId);
    const sub = await subscriptionNow(deps, subscriptionId);
    if (!isBuyers(sub)) return ignored(session.id, 'the subscription names another owner');
    const invoiceId = idOf(session.invoice) ?? idOf(sub.latest_invoice);
    /** From here on the subscription is this tenant's: while it charges, staff hear of it. */
    const unattached = async (code: BillingUnattachedReason, reason: string): Promise<false> => {
      if (isCurrent(sub)) {
        const told = await api.billing_unattached_open(tenantId, sub.id, invoiceId, code);
        // Nothing is written about a tenant that is gone: it was deleted while Stripe was asked.
        if (!told && !(await api.tenant_runtime(tenantId))) return deleted();
      }
      return ignored(session.id, reason);
    };
    if (runtime.status !== 'active') return unattached('workspace_closed', 'no open tenant');
    if (!(await organizationExists(tenantId, deps.db))) {
      if (!(await api.tenant_runtime(tenantId))) return deleted();
      return ignored(session.id, 'the tenant has no organization');
    }
    const row = await findSubscription(sub.id, deps.db);
    if (row && row.tenantId !== tenantId) {
      return ignored(session.id, "another tenant's subscription");
    }
    // Looked at before the tenant's own subscriptions: what is another tenant's is never cancelled.
    const customerId = idOf(sub.customer);
    const holder = customerId ? await tenantOfCustomer(customerId, deps.db) : null;
    if (holder && holder !== tenantId) {
      return unattached('customer_of_another_workspace', "another tenant's customer");
    }
    // Read before the look for another current subscription: one attached between the two is then seen
    // there, and makes this one a second one, not one of a strange customer that nobody cancels.
    const own = customerId ? await customerOfTenant(tenantId, deps.db) : null;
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
    if (own && own !== customerId) return unattached('other_customer', "not the tenant's customer");
    // The check above and the save as one step under a lock on the tenant (migration 5981): another
    // session of the tenant attached a moment ago is seen here, and this one is not kept.
    const saved = await keepSubscription(api, deps, tenantId, sub, token, bought);
    if (saved === 'saved') {
      // A trace of an earlier delivery whose cancel failed, while the other subscription ended since.
      await api.billing_duplicate_settle(sub.id, 'kept');
      return true;
    }
    if (saved === 'second' && (await cancelledAsSecond())) {
      return ignored(session.id, 'the tenant has another current subscription');
    }
    if (saved === 'ended') return ignored(session.id, 'the subscription ended');
    // Written meanwhile, or what refused it is gone again (the other subscription ended): a paid
    // subscription is neither dropped nor cancelled for that, the next round decides afresh.
  }
  throw new Error(`billing: Checkout session ${session.id} could not be attached yet`);
}

/**
 * The net for a subscription that charges beside the one the tenant keeps, seen in an event that is
 * not its session's: one whose row had ended (`unpaid`, `paused`; `billing.checkout` sells another
 * then) and that is current again, or, when an invoice was paid (`paidFor`: the metadata the invoice
 * carries), one this server never attached. What Stripe says now decides, not the event, which may
 * be an old one. Runs before the event is recorded, so a failure is delivered again; it writes
 * nothing for any other subscription. One that staff made by hand at Stripe is none: it is meant to
 * charge beside the other. Answers `cancelled`; `over` when the subscription is not current at Stripe;
 * null when it is no second one.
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
  const tenantId = row?.tenantId ?? (await buyerOf(api, paidFor));
  if (!tenantId || (await subscriptionSeats(tenantId, deps.db)) === null) return null;
  const sub = await subscriptionNow(deps, subscriptionId);
  if (!isCurrent(sub)) return 'over';
  if (madeByStaff(sub)) return null;
  // As for a paid session: only this tenant's own is ever cancelled.
  if (!row && (await buyerOf(api, sub.metadata)) !== tenantId) return null;
  const customerId = idOf(sub.customer);
  const holder = customerId ? await tenantOfCustomer(customerId, deps.db) : null;
  if (holder && holder !== tenantId) return null;
  const runtime = await api.tenant_runtime(tenantId);
  // A closed workspace pays for one subscription at most, too. One it never got is left to its
  // session's event, which tells staff (`workspace_closed`).
  if (!runtime || (!row && runtime.status !== 'active')) return null;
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

/** Applies a completed session; answers the id of its subscription when that was kept, else null. */
async function checkoutCompleted(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<string | null> {
  if (session.mode !== 'subscription') return null;
  // A session completed with a delayed payment method is not paid yet.
  if (session.payment_status === 'unpaid') return null;
  // A session of `billing.checkout`: an existing tenant pays, no signup is involved.
  const attach = ofTenant(session) ? attachTenantCheckout : applySignupCheckout;
  return (await attach(api, deps, session)) ? idOf(session.subscription) : null;
}

/**
 * Tells staff that the paid signup has no workspace. Looked at again after the alert was written: a
 * delivery at the same moment that made the workspace resolves the alert after that, so in either
 * order none stays open about a workspace that is there.
 */
async function tellUnprovisioned(
  api: PlatformApi,
  signupId: string,
  session: Stripe.Checkout.Session,
  error: unknown,
): Promise<void> {
  const taken = error instanceof PlatformApiError && ADDRESS_TAKEN.has(error.code);
  await api.billing_unprovisioned(signupId, {
    subscriptionId: idOf(session.subscription),
    invoiceId: idOf(session.invoice),
    reason: taken ? 'address_taken' : 'failed',
  });
  const tenantId = await tenantOfSignup(api, signupId);
  if (tenantId && (await provisionState(tenantId)) === 'done') {
    await api.billing_unprovisioned(signupId, null);
  }
}

/** Whether `price` is what the plan is sold at, now or before its price of now. */
async function isPriceOf(
  deps: BillingDeps,
  price: Stripe.Price,
  planKey: string,
): Promise<boolean> {
  if (price.lookup_key) return price.lookup_key === planKey;
  const stripe = deps.stripe ?? stripeClient();
  const asked = { lookup_keys: [planKey], active: true, limit: 1 };
  const [now] = (await stripe.prices.list(asked, EVENT_READ)).data;
  return now !== undefined && idOf(now.product) === idOf(price.product);
}

/** Why a paid session of the signup is not what the signup bought (see "The purchase"); null: it is. */
async function strangePurchase(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
  signup: Signup,
): Promise<UnmatchedPayment['reason'] | null> {
  if ((await api.signup_checkout_session(signup.id)).sessionId === session.id) return null;
  if (!session.subscription) return signup.tenantId ? null : 'other_purchase';
  // What the page sold, not what the subscription has now: seats may have changed before a late event.
  const expand = ['line_items', 'subscription'];
  const { sessions } = (deps.stripe ?? stripeClient()).checkout;
  const sold = await sessions.retrieve(session.id, { expand }, EVENT_READ);
  const sub = typeof sold.subscription === 'string' ? null : sold.subscription;
  if (signupOf(sub?.metadata) !== signup.id) return 'other_subscription';
  if (signup.tenantId) return null;
  const [line, ...more] = sold.line_items?.data ?? [];
  const same =
    line?.price &&
    more.length === 0 &&
    line.quantity === signup.seats &&
    (await isPriceOf(deps, line.price, signup.planKey));
  return same ? null : 'other_purchase';
}

/**
 * A paid Checkout session of a signup, named by our metadata: what was paid is compared, then the signup
 * is marked paid, its workspace made (`onPaid`), and the subscription kept as that workspace's. Every
 * part finds itself done when it runs again. Another paid session of the same signup makes no second
 * workspace; its subscription is a second one of the workspace, cancelled at once with the trace of
 * `attachPaid`. A workspace that cannot be made is a customer who paid and has nothing: staff are told
 * (`billing_unprovisioned`), and the event fails. A payment that is not what the signup bought makes
 * nothing: staff are told too (`billing_unmatched_open`), and the event is done, since trying again does
 * not help. Returns whether the subscription was kept.
 */
export async function applySignupCheckout(
  api: PlatformApi,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  const named = signupOf(session.metadata);
  const reference = session.client_reference_id;
  if (!named && !reference) return false;
  const refuse = async (reason: UnmatchedPayment['reason']): Promise<false> => {
    const about = [named, reference].find((id) => id && UUID.test(id)) ?? null;
    await api.billing_unmatched_open({
      sessionId: session.id,
      signupId: about,
      subscriptionId: idOf(session.subscription),
      invoiceId: idOf(session.invoice),
      reason,
    });
    return ignored(session.id, `not what a signup bought (${reason})`);
  };
  // Ours are made with our key, never by a payment link, whatever the seller copied onto that one.
  if (!named || (reference && reference !== named) || session.payment_link) {
    return refuse('other_reference');
  }
  const signup = UUID.test(named) ? await api.signup_get(named) : null;
  if (!signup) return refuse('unknown_signup');
  const strange = await strangePurchase(api, deps, session, signup);
  if (strange) return refuse(strange);
  const signupId = signup.id;
  const marked = await unless(['SIGNUP_NOT_FOUND'], () => api.signup_mark_paid(signupId));
  if (!marked) return refuse('unknown_signup');
  let tenantId: string | null;
  try {
    await (deps.onPaid ?? defaultOnPaid)(signupId);
    if (!session.subscription) return false;
    tenantId = await tenantOfSignup(api, signupId);
    // Not recorded as done: the customer pays for a workspace that is not there yet.
    if (!tenantId) throw new Error(`billing: the workspace of signup ${signupId} is not made yet`);
  } catch (error) {
    // The failure itself is the one to report; were this to fail too, the next delivery tells staff.
    await tellUnprovisioned(api, signupId, session, error).catch(() => {});
    throw error;
  }
  const isBuyers = (sub: Stripe.Subscription) => signupOf(sub.metadata) === signupId;
  const kept = await attachPaid(api, deps, tenantId, session, isBuyers);
  // Last: while the payment is in effect nowhere, an alert that is open stays so.
  await api.billing_unprovisioned(signupId, null);
  return kept;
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

/** An event being applied, and what was known before. */
interface Applying {
  api: PlatformApi;
  deps: BillingDeps;
  /** When Stripe made the event. */
  at: Date;
  state: BillingEventState;
}

/** The invoice of a payment event, and whose it is. Without an invoice: everything of the customer. */
interface PaidInvoice {
  id: string | null;
  subscriptionId: string | null;
  customerId: string | null;
}

/**
 * Whether `test` holds for one of a list at Stripe: every page of it, not only the first. All pages
 * together have the time of one read (`EVENT_READ`); it throws when that is over, so the event fails
 * while Stripe still waits, instead of the function being stopped without a trace. It throws too when
 * Stripe says there is more and shows nothing.
 */
async function anyOf<T extends { id: string }>(
  page: (
    after: { starting_after?: string },
    bound: Stripe.RequestOptions,
  ) => PromiseLike<{ data: T[]; has_more: boolean }>,
  test: (one: T) => boolean,
): Promise<boolean> {
  const until = Date.now() + EVENT_READ.timeout;
  let timeout: number = EVENT_READ.timeout;
  for (let after = {}; ; timeout = until - Date.now()) {
    if (timeout <= 0) throw new Error('billing: a list at Stripe took too long to read');
    const { data, has_more } = await page(after, { ...EVENT_READ, timeout });
    if (data.some(test)) return true;
    const last = data.at(-1);
    if (!has_more) return false;
    // More than was shown, and nowhere to go on from: not known, so not an answer.
    if (!last) throw new Error('billing: a list at Stripe stopped before its end');
    after = { starting_after: last.id };
  }
}

/**
 * Whether nothing is owed any more, as Stripe has it now, after `paid` was paid. Asked about the
 * invoice's subscription, also one that has ended: its last debt can still be paid. A workspace that
 * bought another one since is not held up by the debts of the old one. An invoice without a subscription
 * says nothing about one, so everything of its customer is asked for. Owed is:
 *   - an open invoice whose payment was tried, or whose due date has passed. One made a moment ago, to
 *     be charged next, is no debt yet: when that fails, its event starts a clock of its own;
 *   - one written off (`uncollectible`) since `since`, when this debt began: Stripe may do so by itself
 *     after the last try, so it is not taken for forgiven, unless Stripe names a reason that is not its
 *     own giving up (`GIVEN_UP`): then staff forgave it by hand. Staff can also void an invoice they give up;
 *   - whatever a subscription is overdue for that is not listed yet, as the later invoices of an
 *     `unpaid` one, which Stripe leaves as drafts. When the paid one is its newest, the status is only
 *     not changed yet; when it is not, the payment of the newest asks again.
 * Asked as `subscriptionNow` asks, at the same time, so that it is over in the same ten seconds, also
 * when a list has more than one page.
 */
async function nothingOwedOf(deps: BillingDeps, paid: PaidInvoice, since: Date): Promise<boolean> {
  const stripe = deps.stripe ?? stripeClient();
  const { subscriptionId, customerId } = paid;
  if (!subscriptionId && !customerId) return false;
  const of = subscriptionId ? { subscription: subscriptionId } : { customer: customerId as string };
  const invoices = (status: 'open' | 'uncollectible', isOwed: (one: Stripe.Invoice) => boolean) =>
    anyOf(
      (after, bound) => stripe.invoices.list({ ...of, status, limit: 100, ...after }, bound),
      isOwed,
    );
  const overdue = async (): Promise<boolean> => {
    if (subscriptionId) {
      const sub = await subscriptionNow(deps, subscriptionId);
      return OVERDUE.has(sub.status) && idOf(sub.latest_invoice) !== paid.id;
    }
    return anyOf(
      (after, bound) => stripe.subscriptions.list({ ...of, limit: 100, ...after }, bound),
      (sub) => OVERDUE.has(sub.status),
    );
  };
  const now = Date.now();
  const due = (invoice: Stripe.Invoice) =>
    invoice.due_date ? invoice.due_date * 1000 <= now : invoice.attempted;
  const ofThisDebt = (invoice: Stripe.Invoice) => {
    // Forgiven by hand is no debt: Stripe says why it was written off.
    const reason = invoice.status_details?.uncollectible?.reason;
    if (reason && !GIVEN_UP.has(reason)) return false;
    const at = invoice.status_transitions?.marked_uncollectible_at;
    return !at || at >= Math.floor(since.getTime() / 1000);
  };
  const owed = [overdue(), invoices('open', due), invoices('uncollectible', ofThisDebt)];
  return !(await Promise.all(owed)).includes(true);
}

/**
 * `nothingOwedOf` what was paid, and of every other subscription the workspace runs on now: the clock is
 * of the workspace, so the payment of one says nothing about the debt of another. What the question about
 * a whole customer covers is not asked twice. Our row of another one can be behind Stripe: one that has
 * ended there, or that Stripe does not have, holds nothing up. Without `paid` only those others are asked
 * about, and one of them has to be there still.
 */
async function nothingOwed(
  { api, deps }: Pick<Applying, 'api' | 'deps'>,
  tenantId: string,
  paid: PaidInvoice | null,
  since: Date,
): Promise<boolean> {
  const others = (await api.billing_current_subscriptions(tenantId)).filter((one) =>
    paid?.subscriptionId
      ? one.subscriptionId !== paid.subscriptionId
      : one.customerId !== paid?.customerId,
  );
  /** Whether it is settled; null when it is over. */
  const beside = async (one: CurrentSubscriptionIds): Promise<boolean | null> => {
    const settles = nothingOwedOf(deps, { ...one, id: null }, since);
    // Its failure counts only for one that is there: the answer of the next line decides.
    settles.catch(() => {});
    const sub = await readSubscription(one.subscriptionId, async () => one.customerId, deps);
    return sub === 'missing' || ENDED.has(sub.status) ? null : settles;
  };
  const asked = [paid && nothingOwedOf(deps, paid, since), ...others.map(beside)];
  const answers = await Promise.all(asked);
  return answers.includes(true) && !answers.includes(false);
}

/**
 * The clock of non-payment: started by a failed payment, stopped by a paid invoice when nothing is
 * owed any more (`nothingOwed`). A payment while no clock runs is only noted, by its time: a failure
 * from before it is then not believed.
 */
async function invoiceEvent(
  { api, deps, at, state }: Applying,
  invoice: Stripe.Invoice,
  failed: boolean,
): Promise<void> {
  const { subscriptionId, signupId, customerId } = invoiceRefs(invoice);
  // The invoice was paid or voided since: this event is an old one, whoever has the subscription now.
  if (failed && invoice.id && state.paidInvoiceId === invoice.id) return;
  const tenantId = await tenantOfSubscription(api, deps, subscriptionId, signupId, customerId);
  if (!tenantId) return;
  if (subscriptionId) {
    const row = await findSubscription(subscriptionId, deps.db);
    // The first payment of a subscription that never began: nothing was bought, so nothing is owed.
    const neverBegan = !row || NEVER_BEGAN.has(row.status);
    if (failed && neverBegan && invoice.billing_reason === 'subscription_create') return;
    // An invoice of another subscription than the one the workspace runs on says nothing about it.
    if (!(row && isCurrent(row)) && (await subscriptionSeats(tenantId, deps.db)) !== null) return;
  }
  const about = { id: invoice.id ?? null, subscriptionId, customerId };
  await changeClock({ api, deps, at }, tenantId, about, failed ? 'failed' : 'paid');
}

/**
 * Whether a failed payment is owed now. Stripe promises no order of its events and does not say that the
 * subscription already reads `past_due` when `invoice.payment_failed` is sent, and an event can do its work
 * late (a repeat after a failure, a claim that could not be written). So no run, the first neither, rests
 * on what the event shows or on its time: it is owed when the subscription is overdue at Stripe now, or
 * when the invoice itself, read again, is `open` and was tried (a paid, void or written-off one is not, nor
 * one that was never tried). A subscription that ended owes nothing more. Without a subscription the
 * invoice alone says it. A read that fails throws: the event fails and comes again.
 */
async function failureOwed(deps: BillingDeps, about: PaidInvoice | null): Promise<boolean> {
  if (about?.subscriptionId) {
    const sub = await subscriptionNow(deps, about.subscriptionId);
    if (ENDED.has(sub.status)) return false;
    if (OVERDUE.has(sub.status)) return true;
  }
  if (!about?.id) return false;
  const { invoices } = deps.stripe ?? stripeClient();
  const invoice = await invoices.retrieve(about.id, {}, EVENT_READ);
  return invoice.status === 'open' && invoice.attempted;
}

/**
 * Starts the clock of the workspace (`failed`, when the failure is owed at Stripe now: `failureOwed`), or
 * stops it when nothing is owed (`paid`; `settled`: no invoice was paid, so without a running clock there
 * is nothing to note either; a failure that is not owed is such an occasion too). `about` null: only what
 * the workspace runs on now is asked about. A failure looks again after it started the clock (see "The
 * debt" in the head comment).
 */
async function changeClock(
  { api, deps, at }: Pick<Applying, 'api' | 'deps' | 'at'>,
  tenantId: string,
  about: PaidInvoice | null,
  what: 'failed' | 'paid' | 'settled',
): Promise<void> {
  let started = false;
  for (let round = 0; round < ROUNDS; round += 1) {
    const seen = await api.billing_clock_at(tenantId);
    // Not newer than what is known: a payment then leaves no time of its own.
    const older = seen !== null && at <= seen;
    const asOf = older ? new Date() : at;
    // Asked after `seen` was read: a payment noted from here on refuses the save.
    const owed = what === 'failed' && (await failureOwed(deps, about));
    // It started the clock and looked again: the failure is still owed.
    if (owed && started) return;
    if (!owed) {
      // Read after `seen`: a clock that starts from here on refuses the save.
      const running = (await api.tenant_runtime(tenantId))?.pastDueSince ?? null;
      // An invoice that failed and is not owed was not paid for that: asked as for a debt that went.
      const settles = what === 'failed' && about ? { ...about, id: null } : about;
      if (
        running
          ? !(await nothingOwed({ api, deps }, tenantId, settles, running))
          : older || what !== 'paid'
      )
        return;
    }
    const since = owed ? at : null;
    const saved = await unless(['TENANT_NOT_FOUND'], () =>
      api.billing_clock_save(tenantId, since, seen, asOf),
    );
    if (saved === null) return;
    if (saved) {
      noteBillingChange();
      if (!owed) return;
      started = true;
    }
  }
  throw new Error('billing: the payment clock of a workspace kept changing');
}

/** Stops the clock when the customer owes nothing any more, without an invoice that was paid. */
const settled = (
  how: Pick<Applying, 'api' | 'deps' | 'at'>,
  tenantId: string,
  customerId: string | null,
) => changeClock(how, tenantId, { id: null, subscriptionId: null, customerId }, 'settled');

/**
 * A subscription of the workspace is over. Was it the one that was owed for, beside others that are paid,
 * then no payment may come for a long time to ask: so what the workspace still runs on is asked about.
 * When that is nothing, the clock runs on.
 */
const settledByTheRest = (how: Pick<Applying, 'api' | 'deps' | 'at'>, tenantId: string) =>
  changeClock(how, tenantId, null, 'settled');

/** The subscription as an event carries it; null when the event does not carry the whole of it. */
const carried = (object: Stripe.Subscription | undefined): Stripe.Subscription | null =>
  object?.status && object.customer && object.items?.data ? object : null;

/**
 * Ends the row of a subscription Stripe does not have (`readSubscription`): it charges nothing, and no
 * event will say so. The trace is the record of the event (`billing_events.outcome` = `missing`).
 */
async function endMissing(
  api: PlatformApi,
  deps: BillingDeps,
  subscriptionId: string,
  token: string,
): Promise<SubscriptionSaved | null> {
  const row = await endedRow(subscriptionId, new Date(), deps.db);
  if (!row) return null;
  const how = { planKey: null, token, asOf: null, beside: false };
  const saved = await api.billing_subscription_save(row, how);
  if (saved === 'saved') {
    console.warn(`billing: Stripe has no subscription ${subscriptionId}: it is ended here`);
    noteBillingChange();
  }
  return saved;
}

/**
 * An event about a subscription, by the order in the head comment: dropped as older, applied as the end
 * it is, or the reason to ask Stripe. Records the event; answers whether it was applied now.
 */
async function subscriptionChanged(
  { api, deps, at, state: before }: Applying,
  event: Stripe.CustomerSubscriptionUpdatedEvent | Stripe.CustomerSubscriptionDeletedEvent,
  subscriptionId: string | null,
): Promise<boolean> {
  if (!subscriptionId) {
    console.warn(`billing: event ${event.id} names no subscription`);
    return api.billing_event_done(event.id);
  }
  const told = carried(event.data.object);
  const ended = told && ENDED.has(told.status) ? told : null;
  if (!ended && (await api.billing_event_older(event.id, subscriptionId, at))) return false;
  const ownerOf = async (sub: Stripe.Subscription): Promise<string | null> => {
    const tenantId = await tenantOfSubscription(
      api,
      deps,
      sub.id,
      signupOf(sub.metadata),
      idOf(sub.customer),
    );
    if (!tenantId || madeByStaff(sub) || (await findSubscription(sub.id, deps.db))) return tenantId;
    // It names its buyer, who may be deleted: its customer alone makes it no other workspace's.
    return (await buyerOf(api, sub.metadata)) === tenantId ? tenantId : null;
  };
  // The token when nothing was saved for the event, because the subscription is no tenant's yet, say: a
  // Checkout that attaches it later reads it then, and one that attached it meanwhile, with an answer of
  // Stripe from before this event, makes this `changed`.
  const record = (token: string | null, missing = false) =>
    api.billing_event_applied(event.id, { subscriptionId, eventAt: at, token, missing });
  const customerOf = async () =>
    idOf(told?.customer) ??
    (await endedRow(subscriptionId, at, deps.db))?.stripe_customer_id ??
    null;
  let state = before;
  for (let round = 0; round < ROUNDS; round += 1) {
    if (round > 0) state = await api.billing_event_state(event.id, subscriptionId, at);
    if (state.applied) return false;
    let saved: SubscriptionSaved | null = null;
    let missing = false;
    // Stripe is asked for a tenant's subscription only.
    if (!told || (await ownerOf(told))) {
      const sub = ended ?? (await readSubscription(subscriptionId, customerOf, deps));
      if (sub === 'missing') {
        missing = true;
        const row = await findSubscription(subscriptionId, deps.db);
        saved = await endMissing(api, deps, subscriptionId, state.token);
        if (row && saved === 'saved') await settledByTheRest({ api, deps, at }, row.tenantId);
      } else {
        // A second one does not become the workspace's, nor does an old event revive one that is over.
        const invoiceId = idOf(sub.latest_invoice);
        if (isCurrent(sub) && (await secondInEvent(api, deps, sub.id, invoiceId))) {
          return (await record(null)) === 'first';
        }
        const tenantId = await ownerOf(sub);
        if (tenantId) saved = await keepSubscription(api, deps, tenantId, sub, state.token);
        // Paid up: what was owed may be settled without a payment to come (see "The debt"). Not of a
        // `second` one: a signup paid twice has a second customer, who owes nothing.
        if (tenantId && saved === 'saved' && PAID_UP.has(sub.status)) {
          await settled({ api, deps, at }, tenantId, idOf(sub.customer));
        }
        if (tenantId && saved === 'saved' && ENDED.has(sub.status)) {
          await settledByTheRest({ api, deps, at }, tenantId);
        }
      }
      // `second` without a row: bought through a Checkout, whose event attaches or cancels it. With one:
      // two were paid at the same moment and the other was first, so the next round cancels this one.
      const again =
        saved === 'changed' ||
        (saved === 'second' && (await findSubscription(subscriptionId, deps.db)) !== null);
      if (again) continue;
    }
    const recorded = await record(saved === 'saved' ? null : state.token, missing);
    if (recorded !== 'changed') return recorded === 'first';
  }
  throw new Error(`billing: subscription ${subscriptionId} kept changing`);
}

/**
 * The subscription an event is about; null for a Checkout session, which names it by itself, and for an
 * event that carries nothing.
 */
function subscriptionOf(event: Stripe.Event): string | null {
  switch (event.type) {
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return idOf(event.data.object as string | Stripe.Subscription | null | undefined);
    case 'invoice.payment_failed':
    case 'invoice.paid':
    case 'invoice.voided':
    case 'invoice.marked_uncollectible':
      return invoiceRefs(event.data.object).subscriptionId;
    default:
      return null;
  }
}

/** Applies an event that was not applied before, and records it; answers whether it was applied now. */
async function applyEvent(
  applying: Applying,
  event: Stripe.Event,
  subscriptionId: string | null,
): Promise<boolean> {
  const { api, deps, at } = applying;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const kept = await checkoutCompleted(api, deps, event.data.object);
      if (!kept) return api.billing_event_done(event.id);
      // The row was read from Stripe after this event was made, so it holds what every event before it
      // says: those are older.
      const about = { subscriptionId: kept, eventAt: at, token: null };
      return (await api.billing_event_applied(event.id, about)) === 'first';
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return subscriptionChanged(applying, event, subscriptionId);
    case 'invoice.payment_failed':
      await invoiceEvent(applying, event.data.object, true);
      return api.billing_event_done(event.id);
    case 'invoice.paid': {
      const invoice = event.data.object;
      const paidInvoiceId = invoice.id ?? null;
      const metadata = invoice.parent?.subscription_details?.metadata;
      // The payment of a second one says nothing about the subscription the workspace keeps.
      const second = await secondInEvent(api, deps, subscriptionId, paidInvoiceId, metadata);
      if (second !== 'cancelled') await invoiceEvent(applying, invoice, false);
      return api.billing_event_done(event.id, { subscriptionId, paidInvoiceId });
    }
    case 'invoice.voided':
    case 'invoice.marked_uncollectible': {
      const { signupId, customerId } = invoiceRefs(event.data.object);
      const tenantId = await tenantOfSubscription(api, deps, subscriptionId, signupId, customerId);
      // A signup paid twice has a second customer, who owes nothing: that is no word about the debt.
      if (tenantId && customerId === (await customerOfTenant(tenantId, deps.db))) {
        await settled(applying, tenantId, customerId);
      }
      // A voided one is noted like a payment: its failure, when that is told late, starts no clock. One
      // written off is not: Stripe may have done it, and then it is still owed.
      const voided = event.type === 'invoice.voided';
      return api.billing_event_done(event.id, {
        subscriptionId,
        paidInvoiceId: voided ? (event.data.object.id ?? null) : null,
      });
    }
  }
  return false;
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

/**
 * Applies one verified Stripe event. Returns false when nothing was done: an event of another
 * kind, an id that was applied before, or one older than what is known of its subscription. Throws
 * when it could not be applied: it is then noted as received (`billing_event_failures`), not as
 * applied, and Stripe delivers it again.
 *
 * One run at a time (finding TS7E-F5, migration 0647): the run takes the event under a token of its own
 * (`billing_event_begin`) before it looks at anything, ends its claim after the record
 * (`billing_event_finish`) and frees the event when the work throws (`billing_event_release`). A repeat
 * beside a running run throws `BillingEventBusy`; a run whose process died is taken over after 300
 * seconds, and can then neither finish nor free the event under the run that holds it.
 */
export async function onBillingEvent(
  event: Stripe.Event,
  deps: BillingDeps = {},
): Promise<boolean> {
  if (!HANDLED_EVENTS.has(event.type)) return false;
  const api = deps.platform ?? platformApi();
  const at = new Date(event.created * 1000);
  const subscriptionId = subscriptionOf(event);
  const claim = newId();
  let applied: boolean;
  try {
    // Inside: a claim that was written although its answer was lost is freed at once, too.
    const taken = await api.billing_event_begin(event.id, claim);
    if (taken === 'done') return false;
    if (taken === 'busy') throw new BillingEventBusy();
    const state = await api.billing_event_state(event.id, subscriptionId, at);
    applied = state.applied
      ? false
      : await applyEvent({ api, deps, at, state }, event, subscriptionId);
  } catch (error) {
    // Another run holds the event: nothing failed, and nothing of that run is touched.
    if (error instanceof BillingEventBusy) throw error;
    try {
      await api.billing_event_failed(event.id, subscriptionId);
    } catch {
      // The database is away too, say: the failure itself is the one to report.
    }
    // Its own failure changes nothing: the lease ends the claim then.
    await Promise.resolve()
      .then(() => api.billing_event_release(event.id, claim))
      .catch(() => {});
    throw error;
  }
  // The event is recorded by now (`billing_event_done`, `_applied`, `_older`): the claim ends.
  await api.billing_event_finish(event.id, claim);
  return applied;
}
