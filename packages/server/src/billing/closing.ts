// What a closing by staff does to the payment of a workspace, and its opening again (keeper repairs 18).
// The staff procedures `tenants.close` and `tenants.reopen` call this; no transaction is open meanwhile.
//
// `endForClosing` comes BEFORE the workspace is closed: each own subscription that is not over is set to end
// with its paid period, so nothing is charged any more. What was paid stays paid, what is owed stays owed,
// nothing is paid back. It throws `ClosingRefused` when one may still charge afterwards, and then the
// workspace is not closed. A failure proves nothing (the answer may be lost), so Stripe is asked once more
// what it has.
//   Whose end it is stands at Stripe, written by the same request as the end itself (`CLOSING_MARK` in the
// metadata): `none`, or the end that was set before, when the closing needs another one. An end without the
// mark is the customer's, or was made by hand at Stripe: nothing here touches it, at the opening neither.
//   Those that run come first. One that is `unpaid` holds a debt, which counts no more once it is over beside a
// paid one: it ends an hour after the last day of those, as beside a cancellation (./end-wish.ts, D18). Where that
// is not with its own period, the mark names the day too: `none@<day>`. An end it has already stays when it
// is late enough. The end that stands at Stripe is ours only when it is the one the mark speaks of.
//   Two kinds are left as they are when Stripe answers that it will not end them, since they charge nothing by
// themselves: `unpaid` and `paused`. One whose first payment never came (`incomplete`) is not asked for: it
// is over within a day. Were one of these paid after all, its row says that it runs, and staff are told
// (alert `billing_closed_charged`).
//
// `takeOver`: the customer's own cancellation, or the taking back of it, while a mark stands (./cancel.ts).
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
import { AFTER_LAST_DAY_S, endAfter, endOfSub, hasEnd, withoutEnd } from './end-wish.ts';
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
  seatItem,
  setSubscriptionEnd,
  stripeClient,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** The key in a subscription's metadata that says that its end is that of a closing. */
export const CLOSING_MARK = 'closing_end';
/**
 * The key that names the customer's newest cancellation; empty once he took it back. Stripe does one request after
 * the other, so the answer to a taking back of a closing's end says whether he cancelled since it was decided.
 */
export const PRESSED_MARK = 'end_pressed';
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
  /** Those with an end that is not ours, a day of before the closing that was put back among them. */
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

/** What the mark of a closing says: the end that was set before, and the day it set; null: none, its period's. */
interface Mark {
  before: number | null;
  day: number | null;
}
const nameOfMark = ({ before, day }: Mark): string =>
  `${before ?? NO_DAY}${day === null ? '' : `@${day}`}`;
/** The mark of a closing on a subscription, or null. One that nobody here wrote names no day. */
function markOf(sub: Stripe.Subscription): Mark | null {
  const text = sub.metadata?.[CLOSING_MARK];
  if (!text) return null;
  const [, before, day] = /^(?:none|(\d{1,12}))(?:@(\d{1,12}))?$/.exec(text) ?? [];
  return { before: before ? Number(before) : null, day: day ? Number(day) : null };
}
/** Whether the end a subscription has is the one its mark speaks of; if not, somebody changed it since. */
const isItsEnd = (sub: Stripe.Subscription, { day }: Mark): boolean =>
  day === null ? endsWithPeriod(sub) : sub.cancel_at === day;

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
 * is over). `reached` says whether that is it; when it is not, the failure is thrown. `more`: other metadata.
 */
async function change(
  work: Work,
  id: string,
  wanted: EndWanted,
  mark: string,
  reached: (sub: Stripe.Subscription) => boolean,
  more: Stripe.MetadataParam = {},
): Promise<Stripe.Subscription | null> {
  let failure: unknown = new Error(`billing: the end of subscription ${id} was not changed`);
  try {
    const key = `closing:${id}:${newId()}`;
    const metadata = { [CLOSING_MARK]: mark, ...more };
    await setSubscriptionEnd(id, wanted, key, work.deps, END_CALL, metadata);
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

/**
 * Sets the end of one that is not over; whether it is ours, or null when it is over or left as it is. `last`: the
 * last day of those that run, for an `unpaid` one, which ends after it (`endAfter`) as beside a cancellation.
 */
async function endOne(
  work: Work,
  seen: Stripe.Subscription,
  last: number | null,
): Promise<'ours' | 'theirs' | 'left' | null> {
  if (seen.status === 'incomplete') return 'left';
  const { id } = seen;
  const unpaid = seen.status === 'unpaid';
  const mark = markOf(seen);
  const ours = mark !== null && isItsEnd(seen, mark);
  const end = endOfSub(seen);
  const wanted: EndWanted =
    unpaid && last !== null ? endAfter(new Date(last * 1000), seen) : 'with_period';
  // An `unpaid` one charges nothing by itself: any end will do that is not before those of the others.
  const fits = unpaid
    ? end !== null && (last === null || end >= last + AFTER_LAST_DAY_S)
    : endsWithPeriod(seen);
  if (fits) return ours ? 'ours' : 'theirs';
  const before = ours ? mark.before : end;
  const day = typeof wanted === 'string' ? null : wanted.day;
  const next: Mark = { before, day };
  try {
    const now = await change(work, id, wanted, nameOfMark(next), (sub) => isItsEnd(sub, next));
    return now ? 'ours' : null;
  } catch (error) {
    if (!isCurrent(seen) && saidNo(error)) return 'left';
    throw error;
  }
}

/**
 * Sets every subscription in `ids` to end with its paid period (see the top of this file): those that run
 * first, then the others, an `unpaid` one after the last day of those.
 */
export async function endForClosing(
  tenantId: string,
  ids: readonly string[],
  deps: BillingDeps = {},
): Promise<EndedForClosing> {
  const work = workOf(tenantId, deps);
  const done: EndedForClosing = { ending: [], left: [] };
  const refusedFor = async <T>(id: string, step: Promise<T>): Promise<T> => {
    try {
      return await step;
    } catch (error) {
      console.error('billing: a subscription is not set to end', scrubError(error));
      const no = notFound(error) ? 'stripe_not_found' : 'stripe_refused';
      throw new ClosingRefused(saidNo(error) ? no : 'stripe_no_answer', id, { cause: error });
    }
  };
  /** Ends one; whether it has an end now. */
  const end = async (seen: Stripe.Subscription, last: number | null): Promise<boolean> => {
    const came = await refusedFor(seen.id, endOne(work, seen, last));
    if (came === 'left') done.left.push(seen.id);
    else if (came) done.ending.push({ subscriptionId: seen.id, ours: came === 'ours' });
    return came === 'ours' || came === 'theirs';
  };
  const others: Stripe.Subscription[] = [];
  let last: number | null = null;
  for (const id of ids) {
    const seen = await refusedFor(id, look(work, id));
    if (seen && !isCurrent(seen)) others.push(seen);
    else if (seen && (await end(seen, null))) {
      last = Math.max(last ?? 0, seatItem(seen)?.current_period_end ?? 0);
    }
  }
  for (const seen of others) await end(seen, last);
  return done;
}

const isOpen = async ({ api, tenantId }: Work): Promise<boolean> =>
  (await api.tenant_runtime(tenantId))?.status === 'active';

/**
 * Takes the end of one subscription back when it is that of a closing. `byHim`: the customer asks for it. Otherwise
 * he may have cancelled between the look and the request, which then took his end too: it is set again.
 */
async function goOnOne(work: Work, id: string, done: GoesOn, byHim = false): Promise<void> {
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
    if (hasEnd(seen)) done.ending.push(id);
    else if (isCurrent(seen)) done.running.push(id);
    return;
  }
  if (!isItsEnd(seen, mark)) {
    // Taken back, or given another day, by hand at Stripe: that stays, and only the mark goes.
    const left = await change(work, id, 'as_it_is', '', (sub) => !markOf(sub));
    if (left && hasEnd(left)) done.ending.push(id);
    else if (left && isCurrent(left)) done.running.push(id);
    return;
  }
  // The day that was set before the closing, while it is still to come.
  const back =
    mark.before !== null && mark.before * 1000 > Date.now() ? { day: mark.before } : null;
  const free = (sub: Stripe.Subscription) =>
    !markOf(sub) && (back ? sub.cancel_at === back.day : !hasEnd(sub));
  const pressed = (sub: Stripe.Subscription) => sub.metadata?.[PRESSED_MARK] || null;
  const now = await change(
    work,
    id,
    back ?? withoutEnd(seen),
    '',
    // (His end may be set by now, by the look of his own press: then there is nothing to put right.)
    (sub) => free(sub) || (!markOf(sub) && pressed(sub) !== pressed(seen)),
    byHim && pressed(seen) ? { [PRESSED_MARK]: '' } : {},
  );
  if (!now) return;
  if (!byHim && isCurrent(now) && pressed(now) && pressed(now) !== pressed(seen)) {
    const put = () => change(work, id, 'with_period', '', endsWithPeriod);
    // (Asked twice: nothing says afterwards that this end is missing, and he would be charged.)
    const his = endsWithPeriod(now) ? now : await put().catch(put);
    if (his) done.ending.push(id);
    return;
  }
  done.takenBack.push(id);
  if (hasEnd(now)) done.ending.push(id);
  else if (isCurrent(now)) done.running.push(id);
}

/**
 * The customer cancels (`end`) or takes that back (`go_on`) while the mark of a closing stands on `seen`, for the
 * undoing of a refused closing failed, say. From then on the end is his: nothing of a closing is left that a
 * later taking back would find. Answers the subscription as it is afterwards (null: it is over), and whether the
 * end it had was that of the closing, with the day set before that one (`before`); null, and no request, when there is no mark.
 *   He cancels one that runs: its end stays and only the mark goes, also where another day had been set before the
 * closing: the day he read and confirmed is that of the closing. An end that is taken back, and that of one which
 * does not run (./cancel.ts sets its end anew), goes as at an opening.
 */
export async function takeOver(
  tenantId: string,
  seen: Stripe.Subscription,
  wanted: 'end' | 'go_on',
  deps: BillingDeps,
): Promise<{ sub: Stripe.Subscription | null; wasOurs: boolean; before: Date | null } | null> {
  const mark = markOf(seen);
  if (!mark) return null;
  const work = workOf(tenantId, deps);
  const wasOurs = isItsEnd(seen, mark);
  const before = mark.before === null ? null : new Date(mark.before * 1000);
  if (wanted === 'end' && isCurrent(seen)) {
    const press = { [PRESSED_MARK]: newId() };
    const his = await change(work, seen.id, 'as_it_is', '', (sub) => !markOf(sub), press);
    return { sub: his, wasOurs, before };
  }
  const done: GoesOn = { takenBack: [], running: [], ending: [], closed: false };
  await goOnOne(work, seen.id, done, true);
  return { sub: await look(work, seen.id), wasOurs, before };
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
