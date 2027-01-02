// The one Checkout session of a workspace (step TUI08S12a): however a customer clicks, in however
// many tabs, one workspace pays for one subscription.
//
// Design. Only a session whose address a browser got can be paid. So the workspace's session is
// kept by id in the platform database (`tenant_billing.checkout_*`, migration 5980), and an address
// leaves this file only after its session was stored. Storing is compare-and-swap on a version, in
// one statement: no lock is held while Stripe is asked. (The other way, a Stripe customer made
// first and its sessions listed, needs a second object at Stripe, does not stop two servers that
// list at the same moment, and changes the session of a workspace without a customer.)
// One round: read the stored session and its version; ask Stripe what became of it; open and made
// for the same terms: hand the same one back; open for other terms: expire it; complete: see below;
// expired: go on. Then create, store from the version read, hand out. The races:
//  1. Two requests at once, same terms: the idempotency key (tenant, version, end, terms) makes one
//     session. Were there two (the end moved on between them), one is stored; the loser expires its own
//     and starts again.
//  2. Two at once, other terms: as 1; the later one expires the stored session. The last click wins.
//  3. The customer pays while the session is expired: Stripe does one of the two. Expire then
//     fails, the session is read again and is complete: refused.
//  4. Paid, the event not here yet: `payment_processing`, never a second session. Once the event
//     was here (the subscription has a row, or ended at Stripe) a new purchase is allowed. So it is
//     for one that is `unpaid` or `paused`: it charges nothing, and were it paid after all beside
//     the new one, the net cancels it (`secondInEvent` in ./events.ts).
//  5. The event never comes: after ten minutes the paid session is attached from here, as its event
//     would have done, so the refusal of 4 cannot shut a customer out for good. When it cannot be
//     attached, staff hear of it (alert `billing_unattached`), and the refusal ends when they cancel
//     that subscription at Stripe.
//  6. Stripe fails between expire and create: the version is raised, because Stripe answers a key's
//     500 again for a day; the next try has a new key.
//  7. The process dies, or the database fails, between create and store: that address was never
//     given to anybody; the next try gets the same session by the same key, or a new one when the end
//     moved on; the one before runs out by itself.
//  8. A subscription is attached meanwhile: the store refuses, the next round says so. The version
//     is raised before the new session is expired: its key answers it, as it was, for a day.
//  9. A session handed out before this step is not known here: the net (`attachTenantCheckout`).
// 10. What was judged when the page was made (plan, seats, price, offer) changes while it is open: it
//     can still be paid, so it is short-lived (`pageEnd`). Stripe shows a message that it has expired;
//     the way back is our own page, which makes a new one, judged anew.
// 11. The workspace is closed meanwhile, by staff or by its deletion: nothing is sold (`WorkspaceClosedError`,
//     `NOT_FOUND` like every route of a closed workspace). The store refuses it in the database
//     (5992), so a page made at that moment is expired and its address given to nobody. A deletion ends the
//     stored page before it closes the workspace (`endStoredCheckout`), and looks that it is still the
//     stored one in the transaction that closes it.
//
// The Checkout of a signup (step TUI08S12c) is the same with another owner (`signupOwner`): its session
// is kept in `signup_checkouts` (migration 5981), and "has a subscription" is "is no longer
// `started`", which `signup_mark_paid` and the store decide one after the other under the signup's row
// lock. What differs:
//  4. `signup.status` answers `payment: 'processing'` (also for a signup that has its session from
//     `signup.start`), and the page goes on waiting.
//  5. The overdue payment is applied as its event would have been: marked paid, provisioned, attached.
//     When that fails half way the signup is `paid`, `signup.status` finishes the workspace and then
//     attaches the subscription (`finishSignupPayment`): no event may ever do it.
//  8. Another signup of the same person takes over its place of an offer (./places.ts): it is closed, so
//     `mayMake` refuses it, then `endSignupCheckout` ends the page and raises the version: a page being made
//     then was allowed before, has the version of before, and is not stored and not handed out.
//  9. A session of before, of an old server beside a new one, or paid all the same: its subscription is
//     the second one of the workspace, cancelled with the trace (`applySignupCheckout`). The subject
//     of the trace is the workspace, not the signup: it exists by then (a payment provisions first), the
//     subscription that is kept is its own, the audit row lies in its log, and staff look for it.
import { createHash } from 'node:crypto';
import { type PlatformApi, platformApi, type StoredCheckout } from '@erp/db';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import { applySignupCheckout, attachTenantCheckout } from './events.ts';
import { findSubscription, subscriptionSeats } from './store.ts';
import { stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** How long after the payment its event is taken for lost (race 5), in seconds. */
export const EVENT_OVERDUE_SECONDS = 600;
/**
 * How long a payment page can be paid at least, in seconds. Stripe allows 30 minutes to 24 hours and
 * takes 24 when nothing is said. An hour is enough to fetch a card or a VAT number.
 */
export const PAGE_LIFE_SECONDS = 60 * 60;
/** The end of a page is rounded up to these seconds: at most `PAGE_LIFE_SECONDS` plus this. */
export const PAGE_STEP_SECONDS = 10 * 60;
/** A session with less time left is not handed out again but replaced, in seconds: time to pay. */
const MIN_LEFT_SECONDS = 10 * 60;
/** Requests that lose the store start again; so many times. */
const ROUNDS = 5;

/** A subscription that charges nothing (any more, or until somebody pays or resumes it by hand). */
const OVER_STATUSES: ReadonlySet<string> = new Set([
  'canceled',
  'incomplete_expired',
  'unpaid',
  'paused',
]);

/** Why no session is given: the payment is in effect, or it was made and is not here yet. */
export type CheckoutRefused = 'has_subscription' | 'payment_processing';

/** The session to send the browser to, or why there is none. */
export type OpenCheckout = { session: { id: string; url: string } } | { refused: CheckoutRefused };

/** The workspace is closed by now: nothing is sold to it, and no page it was sent to is handed out again. */
export class WorkspaceClosedError extends Error {
  constructor() {
    super('billing: the workspace is closed');
    this.name = 'WorkspaceClosedError';
  }
}

/** Whether the workspace is closed, or gone. */
export const isClosedWorkspace = async (tenantId: string, api: PlatformApi): Promise<boolean> =>
  (await api.tenant_runtime(tenantId))?.status !== 'active';

/** Whose Checkout it is: a workspace (`billing.checkout`) or a signup. */
interface Owner {
  /** Names the keys of the create call. */
  id: string;
  /** A closed workspace: nothing is sold, and nobody is told that he paid. */
  isClosed(): Promise<boolean>;
  /** A payment is in effect: nothing is sold. */
  hasPaid(): Promise<boolean>;
  read(): Promise<StoredCheckout>;
  store(version: number, sessionId: string | null, terms: string | null): Promise<boolean>;
  /** The session was made for this owner. */
  owns(session: Stripe.Checkout.Session): boolean;
  /** Applies a paid session whose event is overdue; whether it is in effect now. */
  apply(session: Stripe.Checkout.Session): Promise<boolean>;
}

/** A workspace; `deps` with the Stripe client in use. */
const tenantOwner = (tenantId: string, api: PlatformApi, deps: BillingDeps): Owner => ({
  id: tenantId,
  isClosed: () => isClosedWorkspace(tenantId, api),
  hasPaid: async () => (await subscriptionSeats(tenantId, deps.db)) !== null,
  read: () => api.billing_checkout_session(tenantId),
  store: (...stored) => api.billing_checkout_store(tenantId, ...stored),
  owns: (session) => session.metadata?.tenantId === tenantId,
  apply: (session) => attachTenantCheckout(api, deps, session),
});

/** A signup; `deps` with the Stripe client in use. */
const signupOwner = (signupId: string, api: PlatformApi, deps: BillingDeps): Owner => {
  const hasPaid = async () => (await api.signup_get(signupId))?.status !== 'started';
  return {
    id: signupId,
    isClosed: async () => false,
    hasPaid,
    read: () => api.signup_checkout_session(signupId),
    store: (...stored) => api.signup_checkout_store(signupId, ...stored),
    owns: (session) => session.client_reference_id === signupId,
    apply: async (session) => {
      try {
        await applySignupCheckout(api, deps, session);
      } catch (error) {
        // The customer waits on the page: `signup.status` goes on, and tries again.
        console.error(`billing: the payment of signup ${signupId} failed`, scrubError(error));
      }
      return hasPaid();
    },
  };
};

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/**
 * When a page made now runs out. The same for all requests of one step of time, because Stripe refuses
 * one idempotency key with two ends.
 */
const pageEnd = (): number =>
  Math.ceil(nowSeconds() / PAGE_STEP_SECONDS) * PAGE_STEP_SECONDS + PAGE_LIFE_SECONDS;

const statusOf = (error: unknown): number | undefined =>
  (error as { statusCode?: number } | null)?.statusCode;

/** The address of a session that can still be paid; null for any other. */
const payable = (session: Stripe.Checkout.Session): { id: string; url: string } | null =>
  session.status === 'open' && session.url && session.expires_at > nowSeconds() + MIN_LEFT_SECONDS
    ? { id: session.id, url: session.url }
    : null;

/** A complete session of the owner: the refusal, or null when its purchase is over. */
async function afterPayment(
  owner: Owner,
  stripe: Stripe,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<{ refused: CheckoutRefused } | null> {
  const subscriptionId =
    typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  if (subscriptionId) {
    // Its event was here. Were the subscription current, `billing_checkout_store` would refuse. One
    // whose first payment is still on its way (`incomplete`: a bank debit, written by an event of a
    // known customer) is not over: Stripe is asked, or a second one would be sold beside it.
    const row = await findSubscription(subscriptionId, deps.db);
    if (row && row.status !== 'incomplete') return null;
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    if (OVER_STATUSES.has(sub.status)) return null;
    if (
      session.payment_status !== 'unpaid' &&
      sub.created < nowSeconds() - EVENT_OVERDUE_SECONDS &&
      (await owner.apply(session))
    ) {
      return { refused: 'has_subscription' };
    }
  }
  return { refused: 'payment_processing' };
}

/** The owner's stored session as Stripe has it; null when nobody can pay it here. */
async function storedSession(
  owner: Owner,
  stripe: Stripe,
  sessionId: string,
): Promise<Stripe.Checkout.Session | null> {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    // Another owner's session is never touched, whatever is stored.
    return owner.owns(session) ? session : null;
  } catch (error) {
    // Not in this Stripe account: nobody can pay it here.
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

/**
 * Ends a session of the owner for good: an open one is expired. Null once nobody can pay it and no purchase of it
 * is under way, else what became of the payment. When Stripe does not say so, it throws.
 */
async function endSession(
  owner: Owner,
  stripe: Stripe,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<{ refused: CheckoutRefused } | null> {
  const { sessions } = stripe.checkout;
  let now = session;
  if (now.status === 'open') {
    try {
      now = await sessions.expire(session.id);
    } catch (error) {
      // Paid or run out a moment ago, or a failure: only the session itself tells.
      now = await sessions.retrieve(session.id);
      if (now.status === 'open') throw error;
    }
  }
  return now.status === 'complete' ? afterPayment(owner, stripe, deps, now) : null;
}

/**
 * What the stored session means for a request of `terms`: the same session again, a refusal, or
 * null when it can no longer be paid (expired by now, or here).
 */
async function afterStored(
  owner: Owner,
  stripe: Stripe,
  deps: BillingDeps,
  stored: { sessionId: string; terms: string | null },
  terms: string,
): Promise<OpenCheckout | null> {
  const session = await storedSession(owner, stripe, stored.sessionId);
  if (!session) return null;
  const same = stored.terms === terms ? payable(session) : null;
  return same ? { session: same } : endSession(owner, stripe, deps, session);
}

/**
 * Whether the workspace paid on the page it was sent to, and that payment is on its way or in effect; null: no.
 * A page that is open stays as it is. One whose event is overdue is attached here, as for a new purchase.
 * Without an answer of Stripe it throws, and nothing is known then.
 */
export async function paymentUnderWay(
  tenantId: string,
  deps: BillingDeps = {},
): Promise<CheckoutRefused | null> {
  const api = deps.platform ?? platformApi();
  const { sessionId } = await api.billing_checkout_session(tenantId);
  if (!sessionId) return null;
  const stripe = deps.stripe ?? stripeClient();
  const owner = tenantOwner(tenantId, api, { ...deps, stripe });
  const session = await storedSession(owner, stripe, sessionId);
  if (session?.status !== 'complete') return null;
  return (await afterPayment(owner, stripe, deps, session))?.refused ?? null;
}

/** What became of the payment page of a workspace that is to be deleted. */
export type EndedCheckout =
  /** The session that was stored (null: none): nobody can pay it, and nothing bought on it is under way. */
  { over: string | null } | { refused: CheckoutRefused };

/**
 * Ends the payment page the workspace was sent to, before its deletion closes it: judged as for a new purchase,
 * so a page that was paid and whose event is overdue is attached here. `refused`: somebody paid, or is paying.
 * Without an answer of Stripe it throws, and nothing is known then.
 */
export async function endStoredCheckout(
  tenantId: string,
  deps: BillingDeps = {},
): Promise<EndedCheckout> {
  const api = deps.platform ?? platformApi();
  const { sessionId } = await api.billing_checkout_session(tenantId);
  if (!sessionId) return { over: null };
  const stripe = deps.stripe ?? stripeClient();
  const owner = tenantOwner(tenantId, api, { ...deps, stripe });
  const session = await storedSession(owner, stripe, sessionId);
  const answer = session && (await endSession(owner, stripe, deps, session));
  return answer ?? { over: sessionId };
}

/**
 * The Checkout session of workspace `tenantId` for `params` (whose metadata names the workspace):
 * at most one session whose address was handed out can be paid at any time. A failure of Stripe is
 * thrown and leaves nothing that stops the next try. A closed workspace: `WorkspaceClosedError`.
 */
export async function openCheckoutOnce(
  tenantId: string,
  params: Stripe.Checkout.SessionCreateParams,
  deps: BillingDeps = {},
): Promise<OpenCheckout> {
  const stripe = deps.stripe ?? stripeClient();
  const owner = tenantOwner(tenantId, deps.platform ?? platformApi(), { ...deps, stripe });
  return openOnce(owner, params, stripe, deps);
}

/**
 * As `openCheckoutOnce`, for signup `signupId`, which `params` name (`client_reference_id`). `mayMake`
 * runs right before a session is made, so never for a signup that was paid or keeps its open session;
 * what it throws ends the call.
 */
export async function openSignupCheckoutOnce(
  signupId: string,
  params: Stripe.Checkout.SessionCreateParams,
  deps: BillingDeps = {},
  mayMake?: () => Promise<void>,
): Promise<OpenCheckout> {
  const stripe = deps.stripe ?? stripeClient();
  const owner = signupOwner(signupId, deps.platform ?? platformApi(), { ...deps, stripe });
  return openOnce(owner, params, stripe, deps, mayMake);
}

/**
 * What became of the Checkout a signup was sent to, without making one: null while it is not paid (or
 * there is none), else as `CheckoutRefused` says. An overdue payment is applied here (race 5).
 */
export async function signupPayment(
  signupId: string,
  deps: BillingDeps = {},
): Promise<CheckoutRefused | null> {
  const api = deps.platform ?? platformApi();
  const { sessionId } = await api.signup_checkout_session(signupId);
  if (!sessionId) return null;
  const stripe = deps.stripe ?? stripeClient();
  const owner = signupOwner(signupId, api, { ...deps, stripe });
  const session = await storedSession(owner, stripe, sessionId);
  if (session?.status !== 'complete') return null;
  return (await afterPayment(owner, stripe, deps, session))?.refused ?? null;
}

/**
 * Ends the payment page of a signup that nobody is to pay any more, if it has one; the caller has made sure that
 * `mayMake` refuses a new one. Null: nobody can pay it, and a page that is being made now will not be handed out.
 * Else it was paid before, and stays so.
 */
export async function endSignupCheckout(
  signupId: string,
  deps: BillingDeps = {},
): Promise<CheckoutRefused | null> {
  const stripe = deps.stripe ?? stripeClient();
  const owner = signupOwner(signupId, deps.platform ?? platformApi(), { ...deps, stripe });
  for (let round = 0; round < ROUNDS; round += 1) {
    if (await owner.hasPaid()) return 'has_subscription';
    const { sessionId, version } = await owner.read();
    const session = sessionId ? await storedSession(owner, stripe, sessionId) : null;
    const paid = session && (await endSession(owner, stripe, deps, session));
    if (paid) return paid.refused;
    // Its event came since the look above, or the purchase is over and the signup was never paid by it.
    if (session && (await owner.hasPaid())) return 'has_subscription';
    if (await owner.store(version, null, null)) return null;
  }
  throw new Error('billing: too many Checkout requests of one buyer at once');
}

/**
 * After `signup.status` made the workspace of a paid signup (`resumeProvision`): its paid session is
 * applied to the end, as its event does, which Stripe may have given up by now. Without this the
 * workspace has no subscription and could buy a second one.
 */
export async function finishSignupPayment(signupId: string, deps: BillingDeps = {}): Promise<void> {
  const api = deps.platform ?? platformApi();
  const { sessionId } = await api.signup_checkout_session(signupId);
  if (sessionId) {
    const stripe = deps.stripe ?? stripeClient();
    // The workspace was made a moment ago: nothing is provisioned again.
    const done: BillingDeps = { ...deps, stripe, onPaid: async () => {} };
    const session = await storedSession(signupOwner(signupId, api, done), stripe, sessionId);
    if (session?.status === 'complete' && session.payment_status !== 'unpaid') {
      await applySignupCheckout(api, done, session);
      return;
    }
  }
  await api.billing_unprovisioned(signupId, null);
}

/** `openCheckoutOnce` for either owner. */
async function openOnce(
  owner: Owner,
  params: Stripe.Checkout.SessionCreateParams,
  stripe: Stripe,
  deps: BillingDeps,
  mayMake?: () => Promise<void>,
): Promise<OpenCheckout> {
  const terms = createHash('sha256').update(JSON.stringify(params)).digest('hex');
  for (let round = 0; round < ROUNDS; round += 1) {
    if (await owner.isClosed()) throw new WorkspaceClosedError();
    if (await owner.hasPaid()) return { refused: 'has_subscription' };
    const { sessionId, version, terms: storedTerms } = await owner.read();
    if (sessionId) {
      const known = { sessionId, terms: storedTerms };
      const answer = await afterStored(owner, stripe, deps, known, terms);
      if (answer) return answer;
    }
    await mayMake?.();
    let made: Stripe.Checkout.Session;
    try {
      // The end is no part of the terms: the same terms later give the same page back.
      const end = pageEnd();
      made = await stripe.checkout.sessions.create(
        { ...params, expires_at: end },
        { idempotencyKey: `checkout:${owner.id}:${version}:${end}:${terms}` },
      );
    } catch (error) {
      // 409: a request with the same key is still running; its session is there next round.
      if (statusOf(error) === 409) continue;
      // Race 6. When this fails too, the error of Stripe is still the one to report.
      await owner.store(version, null, null).catch(() => false);
      throw error;
    }
    const session = payable(made);
    const stored = await owner.store(version, session?.id ?? null, session ? terms : null);
    if (stored && session) return { session };
    if (stored) continue;
    // Another request was first, a subscription is current by now, or the workspace is closed. This session's address was
    // given to nobody: expired as a courtesy, unless it is the very session the other one stored.
    const now = await owner.read();
    if (now.sessionId === made.id) continue;
    // The version did not move (race 8): this key would go on answering the session expired here.
    if (now.version === version && !(await owner.store(version, null, null))) continue;
    await stripe.checkout.sessions.expire(made.id).catch(() => {});
  }
  throw new Error('billing: too many Checkout requests of one buyer at once');
}
