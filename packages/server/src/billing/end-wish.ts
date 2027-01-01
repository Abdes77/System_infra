// The end of an older subscription that holds a debt: set when Stripe did not do it at the customer's press, and
// kept fitting to what comes after it (track TUI26, autobuild/SPEC.md D17 and D18; step 5 of ./cancel.ts). It is
// noted before Stripe is asked (`billing_end_wish`, `billing_end_asking`), seen by staff as the alert
// `billing_end_refused` once Stripe refused it or gave no answer, and dealt with again here. Once it is set it
// stays on record whose it is, until the subscription is paid or over. What is to be done is read from our rows
// each time (migration 5995): it is set, set anew when the last paid day moved past it, or taken back when the
// workspace goes on (another plan was bought, say), since beside a paid subscription the debt of an ended one
// counts no more. An end that staff set is never touched. While the workspace is closed by staff, or has ends of a
// closing that are not settled, everything waits (migration 5997): what its subscriptions have then is the closing's.
//
// `askForEndsAgain` is the last part of the billing sweep (./ask-end.ts), after everything that is asked for
// the other customers, out of the same questions and the same time. Each time Stripe is read first and our row
// brought up to it, and then the database is asked again what is to be done: an end that is there already, by a
// request whose answer was lost or by staff, is put on record and nothing is asked for; one that was paid or is
// over is asked for nothing. The idempotency key is that of this one try (`triedAt`): a repeat of the request
// does nothing twice, and the failure of an earlier try is not given again.
//   The end is set or taken back, then our row says so, then the audit row, last it is settled and its alert
// closes. A process that dies in between leaves it noted, and a later sweep does the rest.
//   The customer can take his cancellation back, or cancel, while a request is under way. What comes of that is
// found and put right by a later sweep, each change with an audit row of its own.
// No try ends a subscription at once, or before the last paid day (`endAfter`). Nothing here touches the debt.
// Tests: test/billing/end-refused.test.ts, end-follows.test.ts, end-stories.test.ts, cancel.test.ts.
import {
  type Actor,
  appRegion,
  type EndNext,
  type EndWish,
  type EndWishFailure,
  getTenantDb,
  type PlatformApi,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import {
  END_ASKED,
  END_TAKEN_BACK,
  endRecorder,
  olderEnded,
  olderGoesOn,
  recordEndFound,
  recordEndGone,
} from './cancel-record.ts';
import { endMissing, keepSubscription, subscriptionFields, tokenOf } from './events.ts';
import { type SubscriptionFields, storedSubscription } from './store.ts';
import {
  type EndWanted,
  readSubscription,
  SWEEP_READ,
  seatItem,
  setSubscriptionEnd,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** So long after the last day one that may hold a debt ends: Stripe has ended the others by then. */
export const AFTER_LAST_DAY_S = 3600;

export const hasEnd = (sub: Stripe.Subscription): boolean =>
  sub.cancel_at_period_end || !!sub.cancel_at;

/** What takes an end back: whichever of Stripe's two fields is set. */
export const withoutEnd = (sub: Stripe.Subscription): EndWanted =>
  sub.cancel_at_period_end ? 'not_with_period' : 'no_day';

/**
 * The end of one that may hold a debt: its own period's, or a day of its own after `day`, never one that passed.
 * Where one is set already it is a day in any case, so that only one of Stripe's two fields is used.
 */
export function endAfter(day: Date, sub: Stripe.Subscription): EndWanted {
  const after = Math.max(Math.ceil(day.getTime() / 1000), Math.floor(Date.now() / 1000));
  const period = seatItem(sub)?.current_period_end ?? 0;
  const least = after + AFTER_LAST_DAY_S;
  if (hasEnd(sub)) return { day: Math.max(period, least) };
  return period >= least ? 'with_period' : { day: least };
}

/** When a subscription ends, as Stripe has it (seconds); null: it has no end. */
export const endOfSub = (sub: Stripe.Subscription): number | null =>
  sub.cancel_at ?? (sub.cancel_at_period_end ? (seatItem(sub)?.current_period_end ?? null) : null);

/** When it ends once Stripe did what is asked for (seconds). */
export const secondsOf = (end: { day: number } | string, sub: Stripe.Subscription): number =>
  typeof end === 'string' ? (seatItem(sub)?.current_period_end ?? 0) : end.day;

/** Whether our row says of a subscription's status and end what Stripe says. */
export function rowSaysEnd(row: SubscriptionFields, sub: Stripe.Subscription): boolean {
  const told = subscriptionFields(sub);
  const time = (at: Date | null) => at?.getTime() ?? null;
  return (
    row.status === told.status &&
    row.cancelAtPeriodEnd === told.cancelAtPeriodEnd &&
    time(row.cancelAt) === time(told.cancelAt) &&
    time(row.periodEnd) === time(told.periodEnd)
  );
}

/** An end as a part of an idempotency key. */
export const nameOf = (end: EndWanted): string =>
  typeof end === 'string' ? end : `day_${end.day}`;

/**
 * Why Stripe did not do it, with its code. A timeout, a request it is still busy with (409), one too many (429)
 * and its own failures are no answer: it may have done it all the same.
 */
function failureOf(error: unknown): { reason: EndWishFailure; code: string | null } {
  type Told = { statusCode?: number; code?: string; rawType?: string; cause?: unknown };
  const thrown = (error ?? {}) as Told;
  const { statusCode = 0, code, rawType } = (thrown.cause ?? thrown) as Told;
  const refused = statusCode >= 400 && statusCode < 500 && ![409, 429].includes(statusCode);
  return { reason: refused ? 'refused' : 'no_answer', code: code ?? rawType ?? null };
}

/** Tells staff that Stripe did not set or take back an end; answers whether it answered at all. */
export async function noteFailure(
  api: PlatformApi,
  subscriptionId: string,
  error: unknown,
): Promise<boolean> {
  const { reason, code } = failureOf(error);
  await api.billing_end_wish_failed(subscriptionId, reason, code);
  return reason === 'refused';
}

/** What the sweep lends: its questions, its time and its reports. */
export interface Asking {
  /** Whether so many more questions may be asked, one after the other. */
  may(questions: number): boolean;
  /** Asks one: counted, and over in time. */
  ask<T>(question: () => Promise<T>): Promise<T>;
  /** Says which one failed; `report`: staff hear of it. */
  failed(error: unknown, what: string, report: boolean): void;
}

/** A question to Stripe that failed; everything else that is thrown is a failure of our own. */
class NotAnswered extends Error {}

/** The sweep's part (see the top of this file). A failure of our own database outside one wish is thrown. */
export async function askForEndsAgain(
  asking: Asking,
  { api, deps }: { api: PlatformApi; deps: BillingDeps },
): Promise<void> {
  const seen = new Set<string>();
  // One look and one request.
  while (asking.may(2)) {
    const [wish] = await api.billing_end_wishes_take(appRegion(), 1);
    if (!wish || seen.has(wish.subscriptionId)) return;
    seen.add(wish.subscriptionId);
    try {
      await dealWith(asking, api, deps, wish);
    } catch (error) {
      const what = `the end of subscription ${wish.subscriptionId} of workspace ${wish.tenantId} is not settled`;
      if (!(error instanceof NotAnswered)) {
        asking.failed(error, what, true);
        continue;
      }
      await noteFailure(api, wish.subscriptionId, error.cause);
      asking.failed(error.cause, what, false);
    }
  }
}

async function dealWith(
  asking: Asking,
  api: PlatformApi,
  deps: BillingDeps,
  { tenantId, subscriptionId: id, todo, triedAt }: EndWish,
): Promise<void> {
  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: null, staffId: null, requestId: newId() };
  const found = async ({ lastDay, setFor }: EndNext) => {
    await recordEndFound(db, actor, id, lastDay, setFor);
    await api.billing_end_wish_settled(id, true);
  };
  if (todo === 'record') {
    const now = await api.billing_end_next(id);
    if (now?.todo === 'record') await found(now);
    return;
  }

  const ask = async <T>(question: () => Promise<T>): Promise<T> => {
    try {
      return await asking.ask(question);
    } catch (cause) {
      throw new NotAnswered('billing: an end is not settled at Stripe', { cause });
    }
  };
  const stored = () => storedSubscription(id, deps.db);
  const token = await tokenOf(api, id);
  const customerOf = async () => (await stored())?.stripeCustomerId ?? null;
  const sub = await ask(() => readSubscription(id, customerOf, deps, SWEEP_READ));
  if (sub === 'missing') await endMissing(api, deps, id, token);
  else {
    const row = await stored();
    if (row && !rowSaysEnd(row, sub)) await keepSubscription(api, deps, tenantId, sub, token);
  }
  // It is over or was paid.
  if (sub === 'missing' || sub.status !== 'unpaid') {
    await api.billing_end_wish_settled(id, null);
    return;
  }
  // By our row as it is now: what Stripe said, or what was written since.
  const next = await api.billing_end_next(id);
  // (`wait`: closed by staff meanwhile, or its closing is not settled: it goes on afterwards.)
  if (!next || next.todo === 'wait') return;
  if (next.todo === 'record') return found(next);
  if (next.todo !== 'ask' && next.todo !== 'back') {
    // An end that was on record is gone: taken back by a request whose answer was lost, or by staff.
    if (!hasEnd(sub) && next.setFor) await recordEndGone(db, actor, id, next.setFor);
    // (`drop`: staff took it away while nothing was asked for, so it is not set again.)
    const over = next.todo === 'drop' && !hasEnd(sub);
    await api.billing_end_wish_settled(id, over ? null : hasEnd(sub));
    return;
  }
  if (!asking.may(1)) return;

  const back = next.todo === 'back';
  const end = back ? withoutEnd(sub) : endAfter(next.lastDay, sub);
  const at = back ? null : new Date(secondsOf(end, sub) * 1000);
  const record = await endRecorder(db, actor, back ? END_TAKEN_BACK : END_ASKED);
  // (False: it was cancelled or taken back this moment, so it is looked at again.)
  if (!(await api.billing_end_asking(id, at))) return;
  const key = `end-again:${nameOf(end)}:${id}:${triedAt.getTime()}`;
  const answer = await ask(() => setSubscriptionEnd(id, end, key, deps, SWEEP_READ));
  if ((await keepSubscription(api, deps, tenantId, answer, token)) === 'changed') {
    // Its own event was faster, mostly. When our row does not say it yet, a later sweep does the rest.
    const now = await stored();
    if (!now || !rowSaysEnd(now, answer)) return;
  }
  await record(
    back ? olderGoesOn(id, next.setFor ?? next.lastDay) : olderEnded(id, next.lastDay, next.setFor),
  );
  await api.billing_end_wish_settled(id, hasEnd(answer));
}
