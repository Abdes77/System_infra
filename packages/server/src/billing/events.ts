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
// The end of the claim (`billing_event_finish`) records the event; a failure frees it at once
// (`billing_event_release`), and a run whose process died is taken over after the 300 seconds. Both act
// only for the token that holds the claim: a run that was taken over is told 409 too, since only the other
// one can say whether the event gets done. An event that leaves a note (`billing_event_done`: the invoice
// that was paid or voided) ends its claim, is recorded and noted in one step. An event about a
// subscription is recorded with the state that was read (`billing_event_applied`), refused when that
// changed; so its record stands whoever holds the claim.
// So two deliveries of one event no longer work at the same moment; an event can still be applied twice,
// after a crash before the record, a take-over of a slow run or beside a server of before 0647, and
// every kind is harmless then:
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
//   customer.subscription.updated   status, seats, period, and the plan of the price (our line of it, else
//                                its lookup key: `planOfPrice`), as Stripe has them now; then the clock is looked at (see "The debt").
//                                Again, or late: see "The order" below.
//   customer.subscription.deleted   the same, and the row says `canceled`, which nothing undoes.
//   invoice.payment_failed       starts the clock of non-payment at the event's time, when the payment is
//                                owed at Stripe now (`failureOwed`): every run asks, the first too, since an
//                                event can do its work late. A running clock keeps its start; one about the
//                                invoice paid or voided last never counts. Should it never come, an event of the
//                                subscription does its work (`unpaidNewest`).
//   invoice.paid                 what was paid is stored (`REVENUE_EVENTS`, ./revenue.ts), then the last day of
//                                the period it was for is noted (`notePaid`; only a later one takes its place),
//                                then the clock stops, once Stripe says that nothing is owed any more (see "The
//                                debt").
//   invoice.voided               the same occasion: a debt may be gone without a payment. Before its
//                                failure: that one starts no clock any more, as after a payment.
//   invoice.marked_uncollectible the same occasion. One that staff forgave is no debt any more; one that
//                                Stripe wrote off by itself is still owed.
//   charge.refunded, refund.created, refund.updated, refund.failed,
//   charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated   what came back is stored, nothing else.
// What a company paid is stored inside the claim, first of all, so before the event is recorded: its rows
// are written once anyway, so a run that was killed, or whose work failed, repeats it without harm. A
// failure there is reported and never keeps the event from its work; the daily reading stores what is
// missing.
// Tests: test/billing/events-again.test.ts, every kind twice, after a failure and at the same moment.
//
// An event about an invoice of advertising money (track TADY, Q41.513) never comes here: before all
// this `onFundsEvent` takes it, whose sync may be repeated, so its id is not recorded and a crash
// loses nothing. It never changes the clock, a subscription or a plan.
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
//                subscription must name the signup too, and the page must have sold one thing, with the
//                seats of the signup and at its price (`isPriceOfSignup`): the line it stored, and no other
//                one; without a stored one a line of its plan. Only a price without a line is judged by its
//                lookup key. The price of before a new one counts then: Stripe moved its lookup key to the new
//                one, so it has none, and it is of the same product.
//   the signup has its workspace   nothing is made any more, so price and seats are not compared:
//                `attachPaid` keeps the subscription or cancels it as a second one, with its trace, so
//                that nobody pays twice until staff look.
// Refused is not silent: somebody paid. Staff get the alert `billing_unmatched`, one per session, which
// they close by hand after the refund, and the event is done. A payment that is still on its way (a bank
// debit) is looked at when it has arrived. A session that names no signup and no workspace is nothing of
// ours (staff sold something else at Stripe). Tests: test/billing/signup-purchase.test.ts.
// Before migration 5987 is applied a refused payment fails and comes again: nothing is made, nothing is
// lost. An old server beside this one still does as before.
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
// The owner. A subscription is the workspace's own when it has a row here. The first row is made for one
// that runs (not `incomplete`, not ended) and whose metadata names the workspace (`tenantId` or its signup),
// while that is open and runs on no other one: by its Checkout (`attachPaid`), or by the first event that
// comes before that (`firstRow`). It is judged as Stripe has it now, its metadata too. Its Stripe customer
// names nobody: a customer can have a subscription for something else, which neither gives seats nor starts
// or stops a clock. So an event of any other subscription changes nothing, nor does an invoice without one.
//
// The debt. The non-payment clock is the only thing that ever shuts a workspace that does not pay
// (`billing_state`). So it stops only by proof, read from Stripe, that nothing is owed (`nothingOwed`):
// never by the event itself, a write-off of Stripe, the end of a subscription or a Checkout nobody paid;
// and whoever has paid everything never keeps one. While it runs, each of the four `invoice.*` events, each
// event of an own subscription (its end too) and each attach is the occasion to ask; while none runs,
// Stripe is asked nothing. The rules are the table of docs/DECISIONS.md, "Chain F repairs 24":
//   debt         an own subscription's invoice that is open and was tried, or is past its due date; or one
//                written off for any reason but `user_forgiven`; or, while the subscription is overdue, its
//                newest one still being a draft (Stripe leaves those of an `unpaid` one so). Not that draft
//                once the workspace runs on another subscription that was bought for it and paid
//                (`isLeftBehind`): nobody will be asked to pay it, and only staff could end the clock. An
//                open one is owed all the same.
//   the end      settles nothing: a debt of a subscription that ended counts, and starts the clock, until
//                the workspace came back: until it runs on one that was paid.
//   never began  a subscription whose first payment never came (`incomplete`) is no own one: a declined
//                Checkout starts no clock, or a customer who came back would be shut out with nothing owed.
//                NOT verified: what Stripe really sends for a card declined on the payment page; check
//                9.TUI08-1 in the test mode should look.
// More to read than is read (`SUBSCRIPTIONS_AT_ONCE`) is no proof: the clock stands, and the log names the
// workspace. No answer: the event fails and comes again.
// The look and the write of the clock are apart, and no lock is held while Stripe is asked. The write names
// the state it was decided on (`billing_clock_save`) and the round starts again when that changed. So a
// clock is never stopped and started again for a look that was wrong: a stop also clears the dates staff gave
// for that debt (migration 5985). A payment that finds no clock leaves its time there only when it is newer,
// so a failure also looks again after it started the clock: a payment that came between its look and its
// write would else leave the clock on a paid subscription. A failure that is not owed is an occasion to ask
// what is owed, so that its repeat, after a look that got no answer, stops what its first run started.
// Tests: test/billing/clock.test.ts, clock-model.test.ts, ended-debt.test.ts, debt-settled.test.ts.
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
  commitChange,
  getTenantDb,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  type Signup,
  type SubscriptionSaved,
  type UnmatchedPayment,
  WrongRegionError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, settleReports, throttledReport } from '@erp/jobs';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import { onFundsEvent } from '../advertising/funds/events.ts';
import { afterAnswer } from '../auth/after-answer.ts';
import { reportError } from '../middleware/report.ts';
import { signupProvisionState } from '../provision.ts';
import { codeOf } from './advance-job.ts';
import { endWhatIsOver } from './ask-end.ts';
import { noteBillingChange } from './grace.ts';
import { onPaid as defaultOnPaid } from './hooks.ts';
import { paidPeriod } from './paid-period.ts';
import { planOfPrice } from './prices.ts';
import {
  EVENT_STRIPE_MS,
  idOf,
  REVENUE_EVENTS,
  revenueOfEvent,
  subscriptionOfInvoice,
} from './revenue.ts';
import {
  customerOfTenant,
  endedRow,
  findSubscription,
  organizationExists,
  SEATED_STATUSES,
  type SubscriptionFields,
  subscriptionIds,
  subscriptionRow,
  subscriptionSeats,
  tenantOfCustomer,
} from './store.ts';
import {
  cancelSubscription,
  EVENT_READ,
  readSubscription,
  seatItem,
  stripeClient,
} from './stripe.ts';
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

/** The audit action, and the topic of the event, of a cancelled second subscription. */
export const DUPLICATE_CANCELLED = 'billing.duplicate_cancelled';

/** The plan of a subscription made by a Checkout session of a signup without a stored plan. */
const DEFAULT_PLAN = 'standard';

/** How often a change that lost against another one is decided anew. */
const ROUNDS = 5;

/** Statuses of a subscription whose last invoice is not paid. */
const OVERDUE: ReadonlySet<string> = new Set(['past_due', 'unpaid']);

/** Statuses of a subscription whose first payment was not made (yet). */
const NEVER_BEGAN: ReadonlySet<string> = new Set(['incomplete', 'incomplete_expired']);

/** Statuses Stripe never undoes. */
export const ENDED: ReadonlySet<string> = new Set(['canceled', 'incomplete_expired']);

/** How many subscriptions of a workspace are judged, each read by its id. */
const SUBSCRIPTIONS_AT_ONCE = 20;

/** Why `provision_tenant` refuses a signup for its address. */
const ADDRESS_TAKEN: ReadonlySet<string> = new Set(['SUBDOMAIN_TAKEN', 'RESERVED_SUBDOMAIN']);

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
 * `cancel_at`. Another day in `cancel_at` is not one of these; the row holds it as `cancel_at`.
 */
export const endsWithPeriod = (sub: Stripe.Subscription): boolean =>
  sub.cancel_at_period_end ||
  (typeof sub.cancel_at === 'number' && sub.cancel_at === seatItem(sub)?.current_period_end);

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
    cancelAtPeriodEnd: endsWithPeriod(sub),
    cancelAt: dateOf(sub.cancel_at),
    canceledAt: dateOf(sub.canceled_at),
    endedAt: dateOf(sub.ended_at),
    billingInterval: item?.price.recurring?.interval ?? null,
  };
}

/** Whether a subscription (at Stripe, or its row) is current: active, trialing or past due. */
export const isCurrent = (sub: { status: string }): boolean =>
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
 * With a current one the tenant's plan follows its price: the plan of our line of it, also when the price
 * has a lookup key, else the plan whose key is that lookup key (`planOfPrice`; Q42.208). A
 * key no plan has leaves the plan as it is; so does a subscription that ended (a newer one may name
 * another plan). A retired plan is still followed. That our lines cannot be read is an error: nothing is
 * saved, and the event comes again. `token`: `tokenOf` from before `sub` was asked for.
 * `bought`: what was sold just now. It names the plan while the subscription has that very price and the
 * price has neither a line nor a lookup key, because Stripe gave the key to a newer price since: the
 * customer paid for that plan, and nobody would notice that they do not get it.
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
  const price = seatItem(sub)?.price;
  const of = price ? await planOfPrice(price, { ...deps, platform: api }) : null;
  const boughtPlan = bought && price && price.id === bought.priceId ? bought.planKey : undefined;
  const saved = await api.billing_subscription_save(
    subscriptionRow(tenantId, planKey, subscriptionFields(sub)),
    {
      planKey: of?.planKey ?? boughtPlan ?? null,
      token,
      // Only `billing_event_applied` says how new the row is, by an event of Stripe, not by our clock.
      asOf: null,
      // Nobody cancels it, so it is not hidden either.
      beside: madeByStaff(sub),
    },
  );
  // The seat limit comes from the subscription: the request path reads it afresh, and the plan's
  // features with it.
  if (saved === 'saved') {
    noteBillingChange();
    if (isCurrent(sub)) await notePrice(api, tenantId, of?.line?.id ?? null);
  }
  return saved;
}

/**
 * Keeps which price line the workspace pays, for the lists of staff; null: a price without a line. It
 * decides nothing, so a failure is logged and the work goes on.
 */
async function notePrice(
  api: PlatformApi,
  tenantId: string,
  priceId: string | null,
): Promise<void> {
  try {
    await api.tenant_price_note(tenantId, priceId);
  } catch (error) {
    console.error(`billing: the price of workspace ${tenantId} was not noted`, scrubError(error));
  }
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
    if (error instanceof WrongRegionError) {
      // The workspace lives in another region, whose database only provisioning reaches from here
      // (docs/design/part-31.md 2.18). The subscription is cancelled, and the trace says so.
      console.warn(
        `billing: no audit row in another region ${JSON.stringify({ tenantId, ...detail })}`,
      );
    } else if (!(error instanceof AlreadyWritten)) throw error;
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
 * the tenant's plan follows the price and the request path reads the change. The
 * trial's `trial_ends_at` stays as history: with a row in `auth.subscription` `billing_state` no
 * longer applies the card-less trial's rule, so the tenant is `active`; when that subscription ends it
 * is shut from its last paid day, never closed (rule 5, migration 5990). Returns whether the
 * subscription was kept.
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
      // The workspace may have come back with the clock of the one that ended, and the payment event of
      // this one may be late or lost: from here on it is judged by this subscription.
      await changeClock({ api, deps, at: new Date() }, tenantId, null, 'settled');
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
  const signup = await api.signup_get(signupId);
  if (signup && (await signupProvisionState(signup)) === 'done') {
    await api.billing_unprovisioned(signupId, null);
  }
}

/** Whether `price`, which has no line, is what the plan is sold at, now or before its price of now. */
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

/**
 * Whether what was paid is the signup's price (Q42.209): the line it stored and no other one, also not
 * another one of its plan. A signup without a stored one: a line says which plan it is of; only a price
 * without a line is judged by its lookup key and product, which could take another plan's line for this
 * one's, or refuse the right one.
 */
async function isPriceOfSignup(
  api: PlatformApi,
  deps: BillingDeps,
  price: Stripe.Price,
  signup: Signup,
): Promise<boolean> {
  const { line } = await planOfPrice(price, { ...deps, platform: api });
  if (signup.priceId) return line?.id === signup.priceId;
  return line ? line.planKey === signup.planKey : isPriceOf(deps, price, signup.planKey);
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
    (await isPriceOfSignup(api, deps, line.price, signup));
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

/** An event being applied, and what was known before. */
interface Applying {
  api: PlatformApi;
  deps: BillingDeps;
  /** When Stripe made the event. */
  at: Date;
  state: BillingEventState;
}

/** The invoice of a payment event. */
interface AboutInvoice {
  id: string | null;
  /** The clock starts no sooner than this, whenever the event is of. */
  notBefore?: Date | null;
  subscriptionId: string;
}

/**
 * One of the workspace's own subscriptions as Stripe has it now; null when Stripe has none of that id,
 * which is certain (`readSubscription`): it charges nothing and no event will say so.
 */
async function ownNow(deps: BillingDeps, id: string): Promise<Stripe.Subscription | null> {
  const customerOf = async () =>
    (await endedRow(id, new Date(), deps.db))?.stripe_customer_id ?? null;
  const sub = await readSubscription(id, customerOf, deps);
  return sub === 'missing' ? null : sub;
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
 * Whether an invoice is a debt. An `open` one is owed once its payment was tried (a debit still in process
 * counts, since it is not paid yet) or when its due date has passed; one made a moment ago, to be charged
 * next, is none. An `uncollectible` one is owed unless it was forgiven by hand: of the reasons Stripe gives
 * (docs.stripe.com/api/invoices/object, read on 25 December 2026) only `user_forgiven` is a person's; the
 * others, one we do not know and none at all are not proof. `paid` is paid, and `void` was cancelled by hand:
 * Stripe itself voids only the first invoice of a subscription that never ran.
 */
function isDebt(invoice: Stripe.Invoice): boolean {
  if (invoice.status === 'open') {
    return invoice.attempted || (!!invoice.due_date && invoice.due_date * 1000 <= Date.now());
  }
  return (
    invoice.status === 'uncollectible' &&
    invoice.status_details?.uncollectible?.reason !== 'user_forgiven'
  );
}

/**
 * Whether something is owed for the subscription. Every page of its open and its written-off invoices is
 * read (`anyOf`), and while it is overdue also whether its newest one is a draft: an `unpaid` one owes for
 * those, and Stripe lists them as neither. `paidNow` is the invoice whose payment is the occasion: the list
 * can lag behind the events, so while it still shows that one as owed the event is not done (it throws, and
 * Stripe repeats it). `leftBehind`: the draft of one the workspace no longer runs on is no debt; nobody will
 * be asked to pay it.
 */
async function hasDebt(
  deps: BillingDeps,
  { id: subscription, status: now, latest_invoice }: Stripe.Subscription,
  paidNow: string | null,
  leftBehind: () => Promise<boolean>,
): Promise<boolean> {
  const { invoices } = deps.stripe ?? stripeClient();
  const owed = (status: 'open' | 'uncollectible') =>
    anyOf(
      (after, bound) => invoices.list({ subscription, status, limit: 100, ...after }, bound),
      (invoice: Stripe.Invoice) => {
        if (!isDebt(invoice)) return false;
        if (invoice.id !== paidNow) return true;
        throw new Error(`billing: Stripe still lists invoice ${paidNow} as owed after its payment`);
      },
    );
  const newest = idOf(latest_invoice);
  const draft = async () =>
    newest !== null &&
    newest !== paidNow &&
    OVERDUE.has(now) &&
    (await invoices.retrieve(newest, {}, EVENT_READ)).status === 'draft' &&
    !(await leftBehind());
  return (await Promise.all([owed('open'), owed('uncollectible'), draft()])).includes(true);
}

/**
 * The workspace's own subscriptions, as Stripe holds them now: `live` have not ended. Own is one with a row
 * here, whatever Stripe customer it hangs on. One whose first payment never came is skipped (an older build
 * could give it a row), and so is one Stripe does not have. Null when there are more than are read: nothing
 * can be proven of that workspace, a person must look.
 */
async function ownSubscriptions(
  deps: BillingDeps,
  tenantId: string,
): Promise<{ live: Stripe.Subscription[]; ended: Stripe.Subscription[] } | null> {
  const ids = await subscriptionIds(tenantId, SUBSCRIPTIONS_AT_ONCE + 1, deps.db);
  if (ids.length > SUBSCRIPTIONS_AT_ONCE) {
    console.warn(
      `billing: workspace ${tenantId} has more than ${SUBSCRIPTIONS_AT_ONCE} subscriptions: its payment clock stands`,
    );
    return null;
  }
  const live: Stripe.Subscription[] = [];
  const ended: Stripe.Subscription[] = [];
  for (const sub of await Promise.all(ids.map((id) => ownNow(deps, id)))) {
    if (sub && !NEVER_BEGAN.has(sub.status)) (ENDED.has(sub.status) ? ended : live).push(sub);
  }
  return { live, ended };
}

/**
 * Whether the workspace came back after an end: it runs on a subscription that was paid. An invoice of
 * nothing, as the first one of a trial is, is no payment.
 */
async function cameBack(deps: BillingDeps, live: Stripe.Subscription[]): Promise<boolean> {
  const { invoices } = deps.stripe ?? stripeClient();
  const wasPaid = async ({ id: subscription }: Stripe.Subscription) => {
    const asked = { subscription, status: 'paid', limit: 100 } as const;
    return (await invoices.list(asked, EVENT_READ)).data.some((invoice) => invoice.total > 0);
  };
  return (await Promise.all(live.map(wasPaid))).includes(true);
}

/**
 * Whether the workspace no longer runs on a subscription of its own that has not ended: Stripe gave up on
 * charging it (`unpaid`, `paused`), and the workspace runs on another one that was bought for it and paid.
 * One that staff made by hand is meant to charge beside the workspace's own (`secondInEvent`), so it takes
 * the place of none: else a workspace whose own one is never charged again would stay open.
 */
const isLeftBehind = async (
  deps: BillingDeps,
  sub: Stripe.Subscription,
  live: Stripe.Subscription[],
): Promise<boolean> =>
  !isCurrent(sub) &&
  (await cameBack(
    deps,
    live.filter((other) => other.id !== sub.id && isCurrent(other) && !madeByStaff(other)),
  ));

/**
 * Whether it is proven, at Stripe now, that the workspace owes nothing: no invoice of its own
 * subscriptions is a debt. The clock is of the workspace, so the payment of one says nothing about the debt
 * of another. A debt of one that ended counts until the workspace came back. The event was only the
 * occasion to look; `paidNow` as for `hasDebt`.
 */
async function nothingOwed(
  deps: BillingDeps,
  tenantId: string,
  paidNow: string | null,
): Promise<boolean> {
  const own = await ownSubscriptions(deps, tenantId);
  if (!own) return false;
  const oneHasDebt = async (subs: Stripe.Subscription[]) =>
    (
      await Promise.all(
        subs.map((sub) => hasDebt(deps, sub, paidNow, () => isLeftBehind(deps, sub, own.live))),
      )
    ).includes(true);
  const [live, ended] = await Promise.all([oneHasDebt(own.live), oneHasDebt(own.ended)]);
  return !live && (!ended || (await cameBack(deps, own.live)));
}

/**
 * Whether a failed payment of an own subscription is owed now. Stripe promises no order of its events and
 * does not say that the subscription already reads `past_due` when `invoice.payment_failed` is sent, and an
 * event can do its work late (a repeat after a failure, a claim that could not be written). So no run, the
 * first neither, rests on what the event shows or on its time: it is owed when the subscription is overdue
 * at Stripe now, unless the workspace runs on another one that was paid (`isLeftBehind`), or when the invoice
 * itself, read again, is a debt. The end of a subscription settles
 * nothing, so a failure read after it counts too, unless the workspace came back (`cameBack`): it is judged
 * by the one it runs on then. One whose first payment never came starts no clock.
 */
async function failureOwed(
  deps: BillingDeps,
  tenantId: string,
  { id, subscriptionId }: AboutInvoice,
): Promise<boolean> {
  const sub = await ownNow(deps, subscriptionId);
  if (!sub || NEVER_BEGAN.has(sub.status)) return false;
  if (OVERDUE.has(sub.status)) {
    if (isCurrent(sub)) return true;
    const own = await ownSubscriptions(deps, tenantId);
    if (!own || !(await isLeftBehind(deps, sub, own.live))) return true;
  }
  if (!id) return false;
  const { invoices } = deps.stripe ?? stripeClient();
  if (!isDebt(await invoices.retrieve(id, {}, EVENT_READ))) return false;
  if (!ENDED.has(sub.status)) return true;
  const own = await ownSubscriptions(deps, tenantId);
  return !own || !(await cameBack(deps, own.live));
}

/**
 * Why the clock of a workspace is looked at: a payment failed; an invoice was paid; one was voided or
 * written off, which is no payment; an event of a subscription or a Checkout that says nothing of invoices.
 */
type Occasion = 'failed' | 'paid' | 'given_up' | 'settled';

/**
 * Starts the clock of the workspace (`failed`, when the failure is owed at Stripe now: `failureOwed`), or
 * stops it when nothing is owed (`paid`; `given_up`, `settled`: no invoice was paid, so without a running
 * clock there is nothing to note either; a failure that is not owed is such an occasion too). While no clock runs, a
 * payment is only noted, by its time, and Stripe is asked nothing. A failure looks again after it started
 * the clock (see "The debt" in the head comment).
 *
 * A debt that was paid after the end of the subscription opens the workspace for 14 days (`billing_end_hold`,
 * migration 5990). Whichever event stops the clock may be the first to hear of the payment, so each asks for
 * that hold, but for `given_up`; the database says whether it is due. It comes before the stop: a process
 * that dies in between finds the clock running and does both again.
 */
async function changeClock(
  { api, deps, at }: Pick<Applying, 'api' | 'deps' | 'at'>,
  tenantId: string,
  about: AboutInvoice | null,
  what: Occasion,
): Promise<void> {
  const paidNow = what === 'paid' && about ? about.id : null;
  let started = false;
  for (let round = 0; round < ROUNDS; round += 1) {
    const seen = await api.billing_clock_at(tenantId);
    // Not newer than what is known: a payment then leaves no time of its own.
    const older = seen !== null && at <= seen;
    // Every write has a time of its own, also when Stripe's clock is ahead of ours: the save compares it.
    const asOf = older ? new Date(Math.max(Date.now(), seen.getTime() + 1)) : at;
    // Asked after `seen` was read: a payment noted from here on refuses the save.
    const owed = what === 'failed' && !!about && (await failureOwed(deps, tenantId, about));
    // It started the clock and looked again: the failure is still owed.
    if (owed && started) return;
    if (!owed) {
      // Read after `seen`: a clock that starts from here on refuses the save.
      const running = (await api.tenant_runtime(tenantId))?.pastDueSince ?? null;
      if (running ? !(await nothingOwed(deps, tenantId, paidNow)) : older || what !== 'paid') {
        return;
      }
      if (running && what !== 'given_up') {
        // The hold is only for a workspace whose subscriptions are over, by our rows.
        if (!(await endWhatIsOver(api, deps, tenantId))) continue;
        await api.billing_end_hold(tenantId, null);
      }
    }
    const from = about?.notBefore;
    const since = owed ? (from && from > at ? from : at) : null;
    // Whose debt a payment settles that finds no clock; the period it paid is noted already (`notePaid`).
    const paidOf = what === 'paid' && about ? about.subscriptionId : null;
    const saved = await unless(['TENANT_NOT_FOUND'], () =>
      api.billing_clock_save(tenantId, since, seen, asOf, paidOf),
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

/**
 * The first row of a subscription, and the tenant that got it; null when it is no tenant's. It is judged as
 * Stripe holds it now, its metadata too: the copy in an event can still name a tenant that staff have
 * corrected since. It gets a row only while it runs (not `incomplete`, not ended), when its metadata names
 * the tenant (`tenantId`, or a signup) and that is open, its customer is no other tenant's, and the tenant
 * runs on no other: that check and the save are one step (`billing_subscription_save`). A second one is left
 * to its Checkout's event or its payment (`secondInEvent`), which cancel it, and one bought for a closed
 * workspace to its Checkout's event, which tells staff. A subscription Stripe does not have fails the event:
 * a key of the other mode gets the same answer for one that lives.
 */
async function firstRow(
  api: PlatformApi,
  deps: BillingDeps,
  subscriptionId: string,
): Promise<string | null> {
  for (let round = 0; round < ROUNDS; round += 1) {
    const token = await tokenOf(api, subscriptionId);
    const sub = await subscriptionNow(deps, subscriptionId);
    if (NEVER_BEGAN.has(sub.status) || ENDED.has(sub.status)) return null;
    const tenantId = await buyerOf(api, sub.metadata);
    if (!tenantId || (await api.tenant_runtime(tenantId))?.status !== 'active') return null;
    const customerId = idOf(sub.customer);
    const holder = customerId ? await tenantOfCustomer(customerId, deps.db) : null;
    if (holder && holder !== tenantId) {
      console.warn(`billing: subscription ${sub.id} not kept: another tenant's customer`);
      return null;
    }
    const saved = await keepSubscription(api, deps, tenantId, sub, token);
    if (saved === 'saved') return tenantId;
    if (saved !== 'changed') return null;
    // Attached meanwhile, by its Checkout say: then it is that tenant's.
    const row = await findSubscription(subscriptionId, deps.db);
    if (row) return row.tenantId;
  }
  throw new Error(`billing: subscription ${subscriptionId} kept changing`);
}

/**
 * An invoice was paid: the period it was for counts from now on, and no other (autobuild/SPEC.md D16), in
 * whatever order this and the end of the subscription come. An invoice that does not say it gives none, takes
 * nothing away and is reported to staff, by its ids alone. The answer runs after the clock had its turn: it
 * fails the event when Stripe gave no answer, so that it is delivered again and may be made good.
 * `tenantId` null: the workspace is not made yet, so the period is noted by the subscription alone.
 */
async function notePaid(
  { api, deps }: Pick<Applying, 'api' | 'deps'>,
  tenantId: string | null,
  invoice: Stripe.Invoice,
  subscriptionId: string,
): Promise<() => void> {
  const period = await paidPeriod(() => deps.stripe ?? stripeClient(), invoice, subscriptionId);
  if (period.until && (await api.billing_invoice_paid(tenantId, subscriptionId, period.until))) {
    // It may have opened the workspace, also where the clock below finds nothing to write.
    noteBillingChange();
  }
  if (!period.lacking) return () => {};
  const error = period.lacking === 'answer' ? period.error : new Error('no period on the invoice');
  const code = period.lacking === 'answer' ? codeOf(error) : 'NO_PERIOD';
  const what = `billing: the period invoice ${invoice.id ?? 'without id'} paid is not known (${code})`;
  console.error(what);
  throttledReport(
    deps.report ?? reportError,
    `billing:paid-period:${code}`,
    reportableError(error, what),
    { requestId: 'billing:paid-period' },
  );
  afterAnswer('the report of a billing failure', () => settleReports());
  return () => {
    if (period.lacking === 'answer') throw error;
  };
}

/** Whether an invoice names one of our signups, or a workspace, as the buyer of its subscription. */
async function namesBuyer(api: PlatformApi, invoice: Stripe.Invoice): Promise<boolean> {
  const legacy = invoice as { subscription_details?: { metadata?: Stripe.Metadata | null } | null };
  const metadata =
    invoice.parent?.subscription_details?.metadata ?? legacy.subscription_details?.metadata;
  const signupId = signupOf(metadata);
  if (!signupId) return tenantOfMetadata(metadata) !== null;
  return UUID.test(signupId) && (await api.signup_get(signupId)) !== null;
}

/**
 * The four `invoice.*` events are only the occasion to look (`changeClock`); one that was paid also says
 * which period (`notePaid`, before the clock: what stops it may open the workspace), also before the
 * workspace is there, as the first invoice of a signup is told. An invoice without a subscription, or of one
 * that is not the workspace's, says nothing about its clock.
 */
async function invoiceEvent(
  applying: Applying,
  invoice: Stripe.Invoice,
  what: Occasion,
): Promise<void> {
  const { api, deps, state } = applying;
  const subscriptionId = subscriptionOfInvoice(invoice);
  if (!subscriptionId) return;
  // The invoice was paid or voided since: this event is an old one, whoever has the subscription now.
  if (what === 'failed' && invoice.id && state.paidInvoiceId === invoice.id) return;
  // The event can come before the one that makes the row (the Checkout's, the subscription's).
  const row = await findSubscription(subscriptionId, deps.db);
  let tenantId = row ? row.tenantId : await firstRow(api, deps, subscriptionId);
  if (!tenantId) {
    if (what !== 'paid' || !(await namesBuyer(api, invoice))) return;
    const settle = await notePaid(applying, null, invoice, subscriptionId);
    // Attached meanwhile, by its Checkout say: then nothing was noted, and it is that tenant's.
    tenantId = (await findSubscription(subscriptionId, deps.db))?.tenantId ?? null;
    if (!tenantId) return settle();
  }
  const settle =
    what === 'paid' ? await notePaid(applying, tenantId, invoice, subscriptionId) : null;
  await changeClock(applying, tenantId, { id: invoice.id ?? null, subscriptionId }, what);
  settle?.();
}

/**
 * The newest invoice of a subscription that is overdue or over, when it is a debt and no clock runs: its
 * failure was not told, or not yet (`invoice.payment_failed` got lost), and is judged like one that was. Null
 * for one that was paid, was never tried, is forgiven or whose payment is still on its way (`inProcess`), for a subscription that never began, and while a
 * clock runs, which keeps its start. Stripe is asked only when all else fits.
 */
async function unpaidNewest(
  { api, deps, state }: Pick<Applying, 'api' | 'deps' | 'state'>,
  tenantId: string,
  subscriptionId: string,
  known: Stripe.Subscription | null,
): Promise<AboutInvoice | null> {
  const mayOwe = ({ status }: Stripe.Subscription) => OVERDUE.has(status) || status === 'canceled';
  if (known && !mayOwe(known)) return null;
  if ((await api.tenant_runtime(tenantId))?.pastDueSince) return null;
  const sub = known ?? (await ownNow(deps, subscriptionId));
  const id = sub && mayOwe(sub) ? idOf(sub.latest_invoice) : null;
  // Paid or voided by an event that was applied: the answer of Stripe can lag behind it.
  if (!sub || !id || id === state.paidInvoiceId) return null;
  const { invoices } = deps.stripe ?? stripeClient();
  const invoice = await invoices.retrieve(id, {}, EVENT_READ).catch((error: unknown) => {
    // An invoice Stripe does not have is no debt, and asking again would not bring it.
    if ((error as { code?: unknown } | null)?.code === 'resource_missing') return null;
    throw error;
  });
  if (!invoice) return null;
  // Of an overdue one a draft is owed too, as `hasDebt` has it.
  const owed = isDebt(invoice) || (invoice.status === 'draft' && OVERDUE.has(sub.status));
  if (!owed || (sub.status === 'canceled' && (await inProcess(deps, id)))) return null;
  // The event can be older than the invoice: nobody is overdue before he was asked to pay.
  const notBefore = dateOf(invoice.status_transitions?.finalized_at ?? invoice.created);
  return { id, subscriptionId, notBefore };
}

/**
 * Whether the workspace's subscriptions were over before this event, with a day until which it is or was open
 * (`workspace_end`, D15 in autobuild/SPEC.md): the sweep heard of the end first, or the customer left. That day
 * was told to him and stands. A clock that an event of a subscription starts now, at the time of the event,
 * would make the workspace read-only before it, or open one again that was shut. Asked before the row is saved.
 *   A day to come that is nothing but the end of this subscription's own present period does not stand: a clock
 * is thought of only when its newest invoice is owed (`unpaidNewest`), as a rule that of this very period. Our row
 * counts it as paid when it went from `past_due` or `active` to its end: told a second time after Stripe was
 * silent, or heard by the sweep first. (Was the period paid and a later invoice is owed, for more seats say, the
 * clock decides too, as it does when `invoice.payment_failed` is told first.)
 */
async function dayStands(
  api: PlatformApi,
  tenantId: string,
  sub: Stripe.Subscription,
): Promise<boolean> {
  // (`past_due`: Stripe charges it again, so with this event the workspace is not over any more.)
  if (sub.status !== 'unpaid' && sub.status !== 'canceled') return false;
  // Over by our row already, and its company is on an offer since (migration 6190): that has no end and so no day,
  // and what stood when it was taken stands. A failure that is told of an invoice starts the clock all the same.
  if (await api.subscription_left_behind(tenantId, sub.id)) return true;
  const end = await api.workspace_end(tenantId);
  // (`endsAt`: one still runs and is cancelled to a day; its debt counts as any other.)
  if (end.endsAt) return false;
  // (Closed by staff it has no day it is open until: then the last paid day is the one.)
  const day = end.openUntil ?? (end.goneAt ? end.endedAt : null);
  if (!day) return false;
  const own = seatItem(sub)?.current_period_end;
  return day.getTime() <= Date.now() || Math.floor(day.getTime() / 1000) !== own;
}

/** Whether a payment of the invoice was made and has not arrived yet, a bank debit say: no failure so far. */
async function inProcess(deps: BillingDeps, invoice: string): Promise<boolean> {
  const { invoicePayments } = deps.stripe ?? stripeClient();
  const expand = ['data.payment.payment_intent'];
  const { data } = await invoicePayments.list({ invoice, limit: 100, expand }, EVENT_READ);
  return data.some(({ payment }) => {
    const intent = payment?.payment_intent;
    return typeof intent === 'object' && intent?.status === 'processing';
  });
}

/** Whether the event names a signup whose workspace is not made yet: it is no tenant's until then. */
const workspaceToCome = async (
  api: PlatformApi,
  told: Stripe.Subscription | null,
): Promise<boolean> => {
  const signupId = signupOf(told?.metadata);
  if (!signupId || !UUID.test(signupId)) return false;
  const signup = await api.signup_get(signupId);
  return signup !== null && !signup.tenantId;
};

/** The subscription as an event carries it; null when the event does not carry the whole of it. */
const carried = (object: Stripe.Subscription | undefined): Stripe.Subscription | null =>
  object?.status && object.customer && object.items?.data ? object : null;

/**
 * Ends the row of a subscription Stripe does not have (`readSubscription`): it charges nothing, and no
 * event will say so. The trace is the record of the event (`billing_events.outcome` = `missing`).
 */
export async function endMissing(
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
 * it is, or the reason to ask Stripe. One without a row is judged by `firstRow`, but for an end, which is
 * final: it gets no row, so Stripe need not be asked. Each one of the workspace's own is an occasion to stop
 * the clock, the end too, so that a lost `invoice.paid` is not waited for; its status proves nothing, the
 * invoices are read. One that is overdue or over is an occasion to start it as well (`unpaidNewest`), so that
 * a lost `invoice.payment_failed` leaves no workspace open that owes, unless a day stands (`dayStands`). Records the event; answers whether it was applied now.
 */
async function subscriptionChanged(
  { api, deps, at, state: before }: Applying,
  event: Stripe.CustomerSubscriptionUpdatedEvent | Stripe.CustomerSubscriptionDeletedEvent,
  subscriptionId: string,
): Promise<boolean> {
  const told = carried(event.data.object);
  const ended = told && ENDED.has(told.status) ? told : null;
  if (!ended && (await api.billing_event_older(event.id, subscriptionId, at))) return false;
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
    const row = await findSubscription(subscriptionId, deps.db);
    let tenantId = row?.tenantId ?? null;
    let saved: SubscriptionSaved | null = null;
    let missing = false;
    let now: Stripe.Subscription | null = null;
    let stands = false;
    if (tenantId) {
      const sub = ended ?? (await readSubscription(subscriptionId, customerOf, deps));
      if (sub === 'missing') {
        missing = true;
        saved = await endMissing(api, deps, subscriptionId, state.token);
      } else {
        // A second one does not become current again, nor does an old event revive one that is over.
        const invoiceId = idOf(sub.latest_invoice);
        if (isCurrent(sub) && (await secondInEvent(api, deps, sub.id, invoiceId))) {
          return (await record(null)) === 'first';
        }
        stands = await dayStands(api, tenantId, sub);
        saved = await keepSubscription(api, deps, tenantId, sub, state.token);
        now = sub;
      }
      // `second`: two were paid at the same moment and the other was first, so the next round cancels
      // this one.
      if (saved === 'changed' || saved === 'second') continue;
    } else if (!ended && !(await workspaceToCome(api, told))) {
      tenantId = await firstRow(api, deps, subscriptionId);
      if (tenantId) saved = 'saved';
    }
    if (tenantId && saved === 'saved') {
      const owed =
        missing || stands
          ? null
          : await unpaidNewest({ api, deps, state }, tenantId, subscriptionId, now);
      await changeClock({ api, deps, at }, tenantId, owed, owed ? 'failed' : 'settled');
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
      return subscriptionOfInvoice(event.data.object);
    default:
      return null;
  }
}

/** What is noted with the record of an event (`billing_event_done`). */
type EventNote = Parameters<PlatformApi['billing_event_done']>[2];

/**
 * Applies an event that was not applied before. Answers whether it was recorded here, with the state of
 * the subscription it is about, and then whether it was applied now; else what to note with the record.
 */
async function applyEvent(
  applying: Applying,
  event: Stripe.Event,
  subscriptionId: string | null,
): Promise<{ recorded: boolean } | { note?: EventNote }> {
  const { api, deps, at } = applying;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const kept = await checkoutCompleted(api, deps, event.data.object);
      if (!kept) return {};
      // The row was read from Stripe after this event was made, so it holds what every event before it
      // says: those are older.
      const about = { subscriptionId: kept, eventAt: at, token: null };
      return { recorded: (await api.billing_event_applied(event.id, about)) === 'first' };
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      if (!subscriptionId) {
        console.warn(`billing: event ${event.id} names no subscription`);
        return {};
      }
      return { recorded: await subscriptionChanged(applying, event, subscriptionId) };
    case 'invoice.payment_failed':
      await invoiceEvent(applying, event.data.object, 'failed');
      return {};
    case 'invoice.paid': {
      const invoice = event.data.object;
      const paidInvoiceId = invoice.id ?? null;
      const metadata = invoice.parent?.subscription_details?.metadata;
      const second = await secondInEvent(api, deps, subscriptionId, paidInvoiceId, metadata);
      // A second one was cancelled and gets no row. One that has a row is the workspace's own: this may
      // have been the last it owed.
      if (second !== 'cancelled' || (await findSubscription(subscriptionId ?? '', deps.db))) {
        await invoiceEvent(applying, invoice, 'paid');
      }
      return { note: { subscriptionId, paidInvoiceId } };
    }
    case 'invoice.voided':
      await invoiceEvent(applying, event.data.object, 'given_up');
      // Noted like a payment: its failure, when that is told late, starts no clock.
      return { note: { subscriptionId, paidInvoiceId: event.data.object.id ?? null } };
    case 'invoice.marked_uncollectible':
      // Not noted: Stripe may have written it off, and then it is still owed.
      await invoiceEvent(applying, event.data.object, 'given_up');
      return {};
  }
  // The other events of `REVENUE_EVENTS`: what they say was stored before.
  return {};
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
 * Stores what the event says a company paid or got back. Never throws and never waits long:
 * `stripeMs` is what is left of the time for Stripe after the look whose event it is.
 */
async function keepRevenue(
  api: PlatformApi,
  deps: BillingDeps,
  event: Stripe.Event,
  stripeMs: number,
): Promise<void> {
  if (!REVENUE_EVENTS.includes(event.type)) return;
  try {
    const stripe = deps.stripe ?? stripeClient();
    const db = deps.db ? { db: deps.db } : {};
    await revenueOfEvent({ stripe, platform: api, stripeMs, ...db }, event);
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
 * kind, an id that was applied before, or one older than what is known of its subscription. Throws
 * when it could not be applied: it is then noted as received (`billing_event_failures`), not as
 * applied, and Stripe delivers it again.
 *
 * One run at a time (finding TS7E-F5, migration 0647): the run takes the event under a token of its own
 * (`billing_event_begin`) before it looks at anything, records it when the work is done
 * (`billing_event_finish`, with a note `billing_event_done`) and frees the event when the work throws (`billing_event_release`). A repeat
 * beside a running run throws `BillingEventBusy`; a run whose process died is taken over after 300
 * seconds, and can then neither finish nor free the event under the run that holds it: it is refused as busy
 * too, unless it recorded the event with the state it read (see the head comment).
 */
export async function onBillingEvent(
  event: Stripe.Event,
  deps: BillingDeps = {},
): Promise<boolean> {
  // Not the wall clock, which may be set while this runs.
  const started = performance.now();
  const funds = await onFundsEvent(event, deps);
  if (funds !== null) return funds;
  if (!HANDLED_EVENTS.has(event.type)) return false;
  const stripeMs = Math.max(EVENT_STRIPE_MS - (performance.now() - started), 0);
  const api = deps.platform ?? platformApi();
  const at = new Date(event.created * 1000);
  const subscriptionId = subscriptionOf(event);
  const claim = newId();
  let applied = false;
  try {
    // Inside: a claim that was written although its answer was lost is freed at once, too.
    const taken = await api.billing_event_begin(event.id, claim);
    if (taken === 'done') return false;
    if (taken === 'busy') throw new BillingEventBusy();
    const state = await api.billing_event_state(event.id, subscriptionId, at);
    if (!state.applied) await keepRevenue(api, deps, event, stripeMs);
    const outcome = state.applied
      ? { recorded: false }
      : await applyEvent({ api, deps, at, state }, event, subscriptionId);
    const note = 'note' in outcome ? outcome.note : undefined;
    const finished = note
      ? await api.billing_event_done(event.id, claim, note)
      : await api.billing_event_finish(event.id, claim);
    if ('recorded' in outcome) {
      applied = outcome.recorded;
    } else {
      if (!finished) {
        console.warn(
          `billing: event ${event.id} was taken over by another run before this one ended`,
        );
        throw new BillingEventBusy();
      }
      applied = true;
    }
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
  return applied;
}
