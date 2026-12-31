// The end of an older subscription that holds a debt, when Stripe does not set it at the customer's press
// (track TUI26, autobuild/SPEC.md D17; step 5 of ./cancel.ts). It is wished until it is settled: noted before
// Stripe is asked (`billing_end_wish`, migration 5994, which also says when a wish stands no more), seen by
// staff as the alert `billing_end_refused` once Stripe refused it or gave no answer, and asked for again here.
//
// `askForEndsAgain` is the last part of the billing sweep (./ask-end.ts), after everything that is asked for
// the other customers, out of the same questions and the same time. A wish is asked for once a day. Each time
// Stripe is read first: an end that is there already, by a request whose answer was lost or by staff, is put on
// record and nothing is asked for; one that was paid or is over is asked for nothing. The idempotency key is
// that of this one try (`triedAt`): a repeat of the request does nothing twice, and the failure of an earlier
// try is not given again.
//   The end is set, then our row says so, then the audit row, last the wish goes and its alert closes. A process
// that dies in between leaves the wish, and the next sweep does the rest (`record`).
//   The customer can take his cancellation back while a request is under way. Then the end must not stay: it
// would make the debt disappear beside a subscription that goes on. `billing.resume` looks at our row after it
// did its work, and what comes later still finds the wish and is taken back by the sweep (`look`), with an
// audit row of its own.
// No try ends a subscription at once, or before the last paid day (`endAfter`). Nothing here touches the debt.
// Tests: test/billing/end-refused.test.ts, cancel.test.ts.
import {
  type Actor,
  appRegion,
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
} from './cancel-record.ts';
import { endMissing, keepSubscription, tokenOf } from './events.ts';
import { storedSubscription } from './store.ts';
import {
  type EndWanted,
  readSubscription,
  SWEEP_READ,
  seatItem,
  setSubscriptionEnd,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** So long after the last day one that may hold a debt ends: Stripe has ended the others by then. */
const AFTER_LAST_DAY_S = 3600;

export const hasEnd = (sub: Stripe.Subscription): boolean =>
  sub.cancel_at_period_end || !!sub.cancel_at;

/** What takes an end back: whichever of Stripe's two fields is set. */
export const withoutEnd = (sub: Stripe.Subscription): EndWanted =>
  sub.cancel_at_period_end ? 'not_with_period' : 'no_day';

/** The end of one that may hold a debt: its own period's, or a day of its own after `day`, never one that passed. */
export function endAfter(day: Date, sub: Stripe.Subscription): EndWanted {
  const after = Math.max(Math.ceil(day.getTime() / 1000), Math.floor(Date.now() / 1000));
  const period = seatItem(sub)?.current_period_end ?? 0;
  return period >= after + AFTER_LAST_DAY_S ? 'with_period' : { day: after + AFTER_LAST_DAY_S };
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

/** Tells staff that Stripe did not set an end that is wished; answers whether it answered at all. */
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
      // Of one that is asked for, the alert tells staff; of an end that cannot be taken back, a report.
      const back = wish.todo === 'look';
      if (!back) await noteFailure(api, wish.subscriptionId, error.cause);
      asking.failed(error.cause, what, back && failureOf(error.cause).reason === 'refused');
    }
  }
}

async function dealWith(
  asking: Asking,
  api: PlatformApi,
  deps: BillingDeps,
  { tenantId, subscriptionId: id, lastDay, todo, triedAt }: EndWish,
): Promise<void> {
  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: null, staffId: null, requestId: newId() };
  const found = async () => {
    await recordEndFound(db, actor, id, lastDay);
    await api.billing_end_wish_settled(id, true);
  };
  if (todo === 'record') return found();

  const ask = async <T>(question: () => Promise<T>): Promise<T> => {
    try {
      return await asking.ask(question);
    } catch (cause) {
      throw new NotAnswered('billing: an end is not settled at Stripe', { cause });
    }
  };
  const row = () => storedSubscription(id, deps.db);
  const token = await tokenOf(api, id);
  const customerOf = async () => (await row())?.stripeCustomerId ?? null;
  const sub = await ask(() => readSubscription(id, customerOf, deps, SWEEP_READ));
  if (sub === 'missing') await endMissing(api, deps, id, token);
  else if (sub.status !== 'unpaid' || hasEnd(sub) === (todo === 'ask')) {
    await keepSubscription(api, deps, tenantId, sub, token);
  }
  // It is over or was paid.
  if (sub === 'missing' || sub.status !== 'unpaid') {
    await api.billing_end_wish_settled(id, null);
    return;
  }
  if (todo === 'ask' && hasEnd(sub)) return found();
  if (todo === 'look' && !hasEnd(sub)) {
    await api.billing_end_wish_settled(id, false);
    return;
  }
  if (!asking.may(1)) return;

  const end = todo === 'ask' ? endAfter(lastDay, sub) : withoutEnd(sub);
  const key = `end-again:${nameOf(end)}:${id}:${triedAt.getTime()}`;
  const record = await endRecorder(db, actor, todo === 'ask' ? END_ASKED : END_TAKEN_BACK);
  const answer = await ask(() => setSubscriptionEnd(id, end, key, deps, SWEEP_READ));
  if ((await keepSubscription(api, deps, tenantId, answer, token)) === 'changed') {
    // Its own event was faster, mostly. When our row does not say it yet, a later sweep does the rest.
    const now = await row();
    if (!now || (now.cancelAtPeriodEnd || now.cancelAt !== null) !== hasEnd(answer)) return;
  }
  await record(todo === 'ask' ? olderEnded(id, lastDay) : olderGoesOn(id, lastDay));
  await api.billing_end_wish_settled(id, hasEnd(answer));
}
