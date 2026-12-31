// What a closing by staff does to the payment of a workspace, and its opening again (keeper repairs 18).
// The staff procedures `tenants.close` and `tenants.reopen` call this; no transaction is open meanwhile.
//
// `endForClosing` comes BEFORE the workspace is closed: each own subscription that is not over is set to end
// with its paid period, so nothing is charged any more. What was paid stays paid, what is owed stays owed,
// nothing is paid back. It throws `ClosingRefused` when one may still charge afterwards, and then the
// workspace is not closed. A failure proves nothing (the answer may be lost), so Stripe is asked once more
// what it has.
//   Whose end it is stands at Stripe, written by the same request as the end itself (`CLOSING_MARK` in the
// metadata): `none`, or the day that was set before and came later than the period's end. An end without the
// mark is the customer's, or was made by hand at Stripe: nothing here touches it, at the opening neither.
//   Two kinds are left as they are when Stripe answers that it will not end them, since they charge nothing by
// themselves: `unpaid` and `paused`. One whose first payment never came (`incomplete`) is not asked for: it
// is over within a day. Were one of these paid after all, its row says that it runs, and staff are told
// (alert `billing_closed_charged`).
//
// `goOnAfterOpening` takes our ends back, only while the workspace is open. It looks at that once more
// afterwards: closed again meanwhile, the ends are set again, so that of two people at once neither leaves a
// closed workspace that is charged.
//
// `expireOpenCheckout`: a payment page that is still open could be paid for a workspace nobody can use. One
// that was paid a moment ago, whose event is not here yet, is attached as its event would do it
// (`attachTenantCheckout`), so that its subscription is one of those that are set to end.
//
// What Stripe answers is saved over the token read before it was asked, as an event does it. The idempotency
// key is new for each request, for the request says what is to be and not what is to change: done twice it
// does nothing twice, and an old answer is never taken for what Stripe has now.
// Tests: packages/server-admin/test/tenants/close-subscription.test.ts.
import { type PlatformApi, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import {
  attachTenantCheckout,
  ENDED,
  endMissing,
  endsWithPeriod,
  isCurrent,
  keepSubscription,
  tokenOf,
} from './events.ts';
import { idOf } from './revenue.ts';
import { endedRow, findSubscription } from './store.ts';
import {
  END_CALL,
  type EndWanted,
  readSubscription,
  setSubscriptionEnd,
  stripeClient,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** The key in a subscription's metadata that says that its end is that of a closing. */
export const CLOSING_MARK = 'closing_end';
/** No day was set before. */
const NO_DAY = 'none';

/** How often a subscription is read again because its row was written meanwhile. */
const ROUNDS = 5;

/**
 * Why a workspace is not closed: Stripe gave no answer, it will not end this subscription, or it knows neither
 * the subscription nor its customer, which a wrong key says too.
 */
export type ClosingRefusal = 'stripe_no_answer' | 'stripe_refused' | 'stripe_not_found';

export class ClosingRefused extends Error {
  constructor(
    readonly reason: ClosingRefusal,
    /** The subscription, or null when a payment page was asked about. */
    readonly subscriptionId: string | null,
    options?: ErrorOptions,
  ) {
    super(`billing: not closed (${reason})`, options);
    this.name = 'ClosingRefused';
  }
}

/** What became of the subscriptions at a closing. */
export interface EndedForClosing {
  /** Those that end with their period: ours were set by a closing, the others had that end before. */
  ending: { subscriptionId: string; ours: boolean }[];
  /** Those left as they are (`unpaid`, `paused`, `incomplete`). */
  left: string[];
}

/** What became of the subscriptions at an opening. */
export interface GoesOn {
  /** Those whose end was taken back. */
  takenBack: string[];
  /** Those that are current and have no end, whoever saw to it. */
  running: string[];
  /** Those with an end that is not ours. */
  ending: string[];
  /** The workspace is closed by now: nothing was taken back, or it was set again. */
  closed: boolean;
}

interface Work {
  tenantId: string;
  api: PlatformApi;
  deps: BillingDeps & { stripe: Stripe };
}
const workOf = (tenantId: string, deps: BillingDeps): Work => ({
  tenantId,
  api: deps.platform ?? platformApi(),
  deps: { ...deps, stripe: deps.stripe ?? stripeClient() },
});

/** The mark of a closing on a subscription, or null. */
const markOf = (sub: Stripe.Subscription): string | null => sub.metadata?.[CLOSING_MARK] || null;

/** Stripe answered that it will not do it: not a silence, a wrong key, or a failure of its own. */
function saidNo(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && [400, 402, 404].includes(status);
}

const notFound = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === 'resource_missing';

/** Whether our row says that the subscription ends with its period. */
const rowEnds = async ({ deps }: Work, id: string): Promise<boolean> =>
  (await endedRow(id, new Date(), deps.db))?.cancel_at_period_end === true;

/** A subscription as Stripe has it now, with our row brought up to it; null when it is over. */
async function look(work: Work, id: string): Promise<Stripe.Subscription | null> {
  const { api, deps, tenantId } = work;
  const customerOf = async () =>
    (await endedRow(id, new Date(), deps.db))?.stripe_customer_id ?? null;
  for (let round = 0; round < ROUNDS; round += 1) {
    const token = await tokenOf(api, id);
    const sub = await readSubscription(id, customerOf, deps, END_CALL);
    const saved =
      sub === 'missing'
        ? await endMissing(api, deps, id, token)
        : await keepSubscription(api, deps, tenantId, sub, token);
    if (saved === 'changed') continue;
    return sub === 'missing' || ENDED.has(sub.status) ? null : sub;
  }
  throw new Error(`billing: subscription ${id} kept changing`);
}

/**
 * Asks Stripe for `wanted`, with the mark in the same request, and answers what it has afterwards (null: it
 * is over). `reached` says whether that is it; when it is not, the failure is thrown.
 */
async function change(
  work: Work,
  id: string,
  wanted: EndWanted,
  mark: string,
  reached: (sub: Stripe.Subscription) => boolean,
): Promise<Stripe.Subscription | null> {
  let failure: unknown = new Error(`billing: the end of subscription ${id} was not changed`);
  try {
    const key = `closing:${id}:${newId()}`;
    await setSubscriptionEnd(id, wanted, key, work.deps, END_CALL, { [CLOSING_MARK]: mark });
  } catch (error) {
    failure = error;
  }
  let now: Stripe.Subscription | null;
  try {
    now = await look(work, id);
  } catch (error) {
    // The request may have been done all the same: not known, so not done.
    throw saidNo(failure) ? failure : error;
  }
  if (now && !reached(now)) throw failure;
  return now;
}

/** Sets the end of one subscription; whether it is ours, or null when it is over or left as it is. */
async function endOne(work: Work, id: string): Promise<'ours' | 'theirs' | 'left' | null> {
  const seen = await look(work, id);
  if (!seen) return null;
  if (seen.status === 'incomplete') return 'left';
  if (endsWithPeriod(seen)) return markOf(seen) ? 'ours' : 'theirs';
  const mark = seen.cancel_at ? String(seen.cancel_at) : NO_DAY;
  try {
    return (await change(work, id, 'with_period', mark, endsWithPeriod)) ? 'ours' : null;
  } catch (error) {
    if (!isCurrent(seen) && saidNo(error)) return 'left';
    throw error;
  }
}

/** Sets every subscription in `ids` to end with its paid period (see the top of this file). */
export async function endForClosing(
  tenantId: string,
  ids: readonly string[],
  deps: BillingDeps = {},
): Promise<EndedForClosing> {
  const work = workOf(tenantId, deps);
  const done: EndedForClosing = { ending: [], left: [] };
  for (const id of ids) {
    try {
      const came = await endOne(work, id);
      if (came === 'left') done.left.push(id);
      else if (came) done.ending.push({ subscriptionId: id, ours: came === 'ours' });
    } catch (error) {
      console.error('billing: a subscription is not set to end', scrubError(error));
      const no = notFound(error) ? 'stripe_not_found' : 'stripe_refused';
      throw new ClosingRefused(saidNo(error) ? no : 'stripe_no_answer', id, { cause: error });
    }
  }
  return done;
}

const isOpen = async ({ api, tenantId }: Work): Promise<boolean> =>
  (await api.tenant_runtime(tenantId))?.status === 'active';

/** Takes the end of one subscription back when it is that of a closing. */
async function goOnOne(work: Work, id: string, done: GoesOn): Promise<void> {
  let seen: Stripe.Subscription | null;
  try {
    seen = await look(work, id);
  } catch (error) {
    // Stripe does not know it, and nothing says that an end was set: there is none to take back.
    if (notFound(error) && !(await rowEnds(work, id))) return;
    throw error;
  }
  if (!seen || seen.status === 'incomplete') return;
  const mark = markOf(seen);
  if (!mark) {
    if (endsWithPeriod(seen)) done.ending.push(id);
    else if (isCurrent(seen)) done.running.push(id);
    return;
  }
  if (!endsWithPeriod(seen)) {
    // Taken back, or given another day, by hand at Stripe: that stays, and only the mark goes.
    const same: EndWanted = seen.cancel_at ? { day: seen.cancel_at } : 'not_with_period';
    const left = await change(work, id, same, '', (sub) => !markOf(sub));
    if (left?.cancel_at) done.ending.push(id);
    else if (left && isCurrent(left)) done.running.push(id);
    return;
  }
  const day = Number(mark);
  // The day that was set before the closing, while it is still to come.
  const back = Number.isSafeInteger(day) && day * 1000 > Date.now() ? { day } : null;
  const none: EndWanted = seen.cancel_at_period_end ? 'not_with_period' : 'no_day';
  const free = (sub: Stripe.Subscription) => !markOf(sub) && !endsWithPeriod(sub);
  const now = await change(work, id, back ?? none, '', free);
  if (!now) return;
  done.takenBack.push(id);
  if (!now.cancel_at && isCurrent(now)) done.running.push(id);
}

/**
 * Takes the ends of a closing back on the subscriptions in `ids`, while the workspace is open. Throws what
 * went wrong with one; those before it go on.
 */
export async function goOnAfterOpening(
  tenantId: string,
  ids: readonly string[],
  deps: BillingDeps = {},
): Promise<GoesOn> {
  const work = workOf(tenantId, deps);
  const done: GoesOn = { takenBack: [], running: [], ending: [], closed: false };
  if (!(await isOpen(work))) return { ...done, closed: true };
  let failure: { error: unknown } | null = null;
  for (const id of ids) {
    try {
      await goOnOne(work, id, done);
    } catch (error) {
      failure ??= { error };
    }
  }
  // Also after a failure: what it did, or may have done, must not run beside a closing.
  if (!(await isOpen(work))) {
    await endForClosing(tenantId, ids, deps);
    return { takenBack: [], running: [], ending: [], closed: true };
  }
  if (failure) throw failure.error;
  return done;
}

/**
 * Expires the payment page the workspace was sent to, when it can still be paid, or attaches what was bought on
 * it a moment ago. Answers the page: the closing makes sure that there is no newer one. Throws `ClosingRefused`.
 */
export async function expireOpenCheckout(
  tenantId: string,
  deps: BillingDeps = {},
): Promise<string | null> {
  const { api, deps: given } = workOf(tenantId, deps);
  const { sessionId } = await api.billing_checkout_session(tenantId);
  if (!sessionId) return null;
  const { sessions } = given.stripe.checkout;
  const now = async () => {
    try {
      const session = await sessions.retrieve(sessionId, {}, END_CALL);
      return session.metadata?.tenantId === tenantId ? session : null;
    } catch (error) {
      // Not in this Stripe account: nobody can pay it here.
      if ((error as { statusCode?: unknown } | null)?.statusCode === 404) return null;
      throw error;
    }
  };
  try {
    let session = await now();
    if (session?.status === 'open') {
      try {
        session = await sessions.expire(sessionId, {}, END_CALL);
      } catch (error) {
        // Paid or run out a moment ago, or a failure: only the session itself tells.
        session = await now();
        if (session?.status === 'open') throw error;
      }
    }
    const bought = idOf(session?.subscription);
    if (session?.status === 'complete' && session.payment_status !== 'unpaid' && bought) {
      if (!(await findSubscription(bought, given.db))) {
        await attachTenantCheckout(api, given, session);
      }
    }
    return sessionId;
  } catch (error) {
    console.error('billing: a payment page is not expired', scrubError(error));
    throw new ClosingRefused('stripe_no_answer', null, { cause: error });
  }
}
