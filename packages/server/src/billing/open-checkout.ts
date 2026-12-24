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
//  1. Two requests at once, same terms: the idempotency key (tenant, version, terms) makes one
//     session. Were there two, one is stored; the loser expires its own and starts again.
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
//     given to anybody; the next try gets the same session by the same key, or one that has run
//     out, which is not handed out (the version is raised, a new one is made).
//  8. A subscription is attached meanwhile: the store refuses, the next round says so. The version
//     is raised before the new session is expired: its key answers it, as it was, for a day.
//  9. A session handed out before this step is not known here: the net (`attachTenantCheckout`).
import { createHash } from 'node:crypto';
import { type PlatformApi, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { attachTenantCheckout } from './events.ts';
import { findSubscription, subscriptionSeats } from './store.ts';
import { stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** How long after the payment its event is taken for lost (race 5), in seconds. */
export const EVENT_OVERDUE_SECONDS = 600;
/** A session with less time left is not handed out, in seconds. */
const MIN_LEFT_SECONDS = 60;
/** Requests that lose the store start again; so many times. */
const ROUNDS = 5;

/** A subscription that charges nothing (any more, or until somebody pays or resumes it by hand). */
const OVER_STATUSES: ReadonlySet<string> = new Set([
  'canceled',
  'incomplete_expired',
  'unpaid',
  'paused',
]);

/** The session to send the browser to, or why there is none. */
export type OpenCheckout =
  | { session: { id: string; url: string } }
  | { refused: 'has_subscription' | 'payment_processing' };

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const statusOf = (error: unknown): number | undefined =>
  (error as { statusCode?: number } | null)?.statusCode;

/** The address of a session that can still be paid; null for any other. */
const payable = (session: Stripe.Checkout.Session): { id: string; url: string } | null =>
  session.status === 'open' && session.url && session.expires_at > nowSeconds() + MIN_LEFT_SECONDS
    ? { id: session.id, url: session.url }
    : null;

/** A complete session of the workspace: the refusal, or null when its purchase is over. */
async function afterPayment(
  api: PlatformApi,
  stripe: Stripe,
  deps: BillingDeps,
  session: Stripe.Checkout.Session,
): Promise<OpenCheckout | null> {
  const subscriptionId =
    typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  if (subscriptionId) {
    // Its event was here. Were the subscription current, `billing_checkout_store` would refuse.
    if (await findSubscription(subscriptionId, deps.db)) return null;
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    if (OVER_STATUSES.has(sub.status)) return null;
    if (
      session.payment_status !== 'unpaid' &&
      sub.created < nowSeconds() - EVENT_OVERDUE_SECONDS &&
      (await attachTenantCheckout(api, { ...deps, stripe }, session))
    ) {
      return { refused: 'has_subscription' };
    }
  }
  return { refused: 'payment_processing' };
}

/**
 * What the stored session means for a request of `terms`: the same session again, a refusal, or
 * null when it can no longer be paid (expired by now, or here).
 */
async function afterStored(
  api: PlatformApi,
  stripe: Stripe,
  deps: BillingDeps,
  tenantId: string,
  stored: { sessionId: string; terms: string | null },
  terms: string,
): Promise<OpenCheckout | null> {
  const { sessions } = stripe.checkout;
  let session: Stripe.Checkout.Session;
  try {
    session = await sessions.retrieve(stored.sessionId);
  } catch (error) {
    // Not in this Stripe account: nobody can pay it here.
    if (statusOf(error) === 404) return null;
    throw error;
  }
  // Another workspace's session is never touched, whatever is stored.
  if (session.metadata?.tenantId !== tenantId) return null;
  if (session.status === 'open') {
    const same = stored.terms === terms ? payable(session) : null;
    if (same) return { session: same };
    try {
      session = await sessions.expire(session.id);
    } catch (error) {
      // Paid or run out a moment ago, or a failure: only the session itself tells.
      session = await sessions.retrieve(session.id);
      if (session.status === 'open') throw error;
    }
  }
  return session.status === 'complete' ? afterPayment(api, stripe, deps, session) : null;
}

/**
 * The Checkout session of workspace `tenantId` for `params` (whose metadata names the workspace):
 * at most one session whose address was handed out can be paid at any time. A failure of Stripe is
 * thrown and leaves nothing that stops the next try.
 */
export async function openCheckoutOnce(
  tenantId: string,
  params: Stripe.Checkout.SessionCreateParams,
  deps: BillingDeps = {},
): Promise<OpenCheckout> {
  const api = deps.platform ?? platformApi();
  const stripe = deps.stripe ?? stripeClient();
  const terms = createHash('sha256').update(JSON.stringify(params)).digest('hex');
  for (let round = 0; round < ROUNDS; round += 1) {
    if ((await subscriptionSeats(tenantId, deps.db)) !== null) {
      return { refused: 'has_subscription' };
    }
    const { sessionId, version, terms: storedTerms } = await api.billing_checkout_session(tenantId);
    if (sessionId) {
      const known = { sessionId, terms: storedTerms };
      const answer = await afterStored(api, stripe, deps, tenantId, known, terms);
      if (answer) return answer;
    }
    let made: Stripe.Checkout.Session;
    try {
      made = await stripe.checkout.sessions.create(params, {
        idempotencyKey: `checkout:${tenantId}:${version}:${terms}`,
      });
    } catch (error) {
      // 409: a request with the same key is still running; its session is there next round.
      if (statusOf(error) === 409) continue;
      // Race 6. When this fails too, the error of Stripe is still the one to report.
      await api.billing_checkout_store(tenantId, version, null, null).catch(() => false);
      throw error;
    }
    const session = payable(made);
    const stored = await api.billing_checkout_store(
      tenantId,
      version,
      session ? session.id : null,
      session ? terms : null,
    );
    if (stored && session) return { session };
    if (stored) continue;
    // Another request was first, or a subscription is current by now. This session's address was
    // given to nobody: expired as a courtesy, unless it is the very session the other one stored.
    const now = await api.billing_checkout_session(tenantId);
    if (now.sessionId === made.id) continue;
    // The version did not move (race 8): this key would go on answering the session expired here.
    if (
      now.version === version &&
      !(await api.billing_checkout_store(tenantId, version, null, null))
    ) {
      continue;
    }
    await stripe.checkout.sessions.expire(made.id).catch(() => {});
  }
  throw new Error('billing: too many Checkout requests of one workspace at once');
}
