// The billing user ends the subscription for the last paid day, and takes that back (track TUI26,
// autobuild/SPEC.md D11). Which day that is, and what a workspace is after it, the database says
// (`platform_api.workspace_end`); nothing here counts a day.
//
// `cancelWorkspace`, in order:
//  1. Each own subscription that is not over is read from Stripe, and what our row did not know is saved. So
//     the day that is compared is the one Stripe would end on, not that of a period that was renewed meanwhile.
//  2. The day has to be the one the customer read, else nothing is asked for (`changed_meanwhile`).
//  3. What was left behind (`unpaid`, `paused`) is ended at once, without an invoice or a proration. First,
//     because after 4 the workspace reads as cancelled and nobody would press again. It charges nothing. Before
//     Stripe is asked it is noted that the end was asked for (`billing_end_at_once`, migration 5995): the
//     database tells by it that Stripe did not give the workspace up, which would open it for 14 days (D13,
//     D15), and it does so whoever hears of the end first, this request or the event. Not in our row, where it
//     would pass for an end that Stripe has when Stripe fails.
//     Not an `unpaid` one while the payment clock runs: once a subscription is over, its debt counts no more
//     beside one that was paid (`nothingOwed` in ./events.ts), so a workspace shut for that debt would open by
//     cancelling and taking it back. That one is left for 5.
//  4. Each one that runs is set to end with its period. None of these is ever ended at once.
//  5. An `unpaid` one that may hold the debt is set to end after the last day (`endAfter`), when nothing runs
//     beside it: the debt stays owed, and who pays it later is not charged anew every month. After 4, so
//     that it never ends beside one that goes on; taking back clears it first, for the same reason.
//     By then the workspace is cancelled and that is on record, so whatever Stripe says here the customer reads
//     that it is done: he could do nothing about it. The end is noted as wished before Stripe is asked, once
//     before 3 already: when the answer in 4 is lost or the server dies there, the sweep finds it. And
//     when Stripe refuses it or gives no answer, staff see it and the sweep asks again (./end-wish.ts).
//     The last day is what the workspace has after 4, a renewal in between counted. One of ours from before that
//     comes too early for it is set anew; an end that staff set stays, and staff see when it comes too early.
// What Stripe answers is saved over the token read before it was asked, as an event does it
// (`keepSubscription`); when something was written meanwhile, Stripe is asked what it has now. The idempotency
// key is that token: of two presses at once Stripe does one, and the other finds it done, at Stripe or, when it
// comes to its token only after the first one saved, by our row. A failure proves
// nothing: what Stripe has afterwards counts. When it is not done, the failure is thrown, so nobody reads that
// it was; what was done before it is on record, and a second press does the rest. (Not in 5.)
//
// `resumeWorkspace` clears, on each one that runs and on those of 5 whose end is ours, whichever of Stripe's two
// fields is set. An end of 5 that the sweep set meanwhile is looked for once more afterwards, and nothing is
// wished any more.
//
// Both first make an end theirs that staff's closing set (`takeOver` of ./closing.ts), where its mark still
// stands on an open workspace: what he asks for now is not taken back with it. Then that is noted
// (`billing_end_pressed`, migration 5997), for until the closing is settled the mail of the end and the wishes of
// 5 wait. Without a mark nothing more is asked of Stripe.
// Tests: test/billing/cancel.test.ts, cancel-closing.test.ts.
import type { BillingCancelRefusal } from '@erp/api-contract';
import { type PlatformApi, platformApi, type WorkspaceEnd } from '@erp/db';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import { askAboutSubscription } from './ask-end.ts';
import { olderEnded } from './cancel-record.ts';
import { PRESSED_MARK, takeOver } from './closing.ts';
import {
  endAfter,
  endOfSub,
  hasEnd,
  nameOf,
  noteFailure,
  rowSaysEnd,
  secondsOf,
  withoutEnd,
} from './end-wish.ts';
import { ENDED, endMissing, isCurrent, keepSubscription, tokenOf } from './events.ts';
import { noteBillingChange } from './grace.ts';
import { storedSubscription, subscriptionIds } from './store.ts';
import {
  cancelSubscription,
  END_CALL,
  type EndWanted,
  readSubscription,
  setSubscriptionEnd,
  stripeClient,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** Why an end is not asked for or not taken back: the procedure answers `VALIDATION` with it. */
export class EndRefused extends Error {
  constructor(
    readonly code: BillingCancelRefusal,
    readonly path: 'subscription' | 'endsAt' = 'subscription',
  ) {
    super(`billing: end refused (${code})`);
    this.name = 'EndRefused';
  }
}

/** What was changed at Stripe, for the audit row (./cancel-record.ts). */
export interface EndChanged {
  /** This call did it; false: all of it was done already, by another press or one whose answer was lost. */
  made: boolean;
  /** The last paid day the workspace was cancelled to before, and now; null: it goes on. */
  before: Date | null;
  after: Date | null;
  /** The Stripe ids whose end was set or taken back; those that run when this call did nothing. */
  subscriptionIds: string[];
  /** Those left behind that were ended at once. */
  endedSubscriptionIds: string[];
}
/**
 * Called when all is done, or when a part was done and the rest failed; and once more for each subscription that
 * may hold a debt and was set to end (step 5).
 */
export type RecordEnd = (changed: EndChanged) => Promise<void>;

/** How often something is looked at anew because it was written or asked for meanwhile. */
const ROUNDS = 5;
/** Stripe's code while a request with the same idempotency key is still being answered. */
const KEY_IN_USE = 'idempotency_key_in_use';
const KEY_WAIT_MS = 300;
/** The most subscriptions the database names (migration 0648). */
const SUBSCRIPTIONS_MAX = 100;

interface Work {
  tenantId: string;
  stripe: Stripe;
  api: PlatformApi;
  deps: BillingDeps;
}
const workOf = (tenantId: string, deps: BillingDeps): Work => {
  const stripe = deps.stripe ?? stripeClient();
  return { tenantId, stripe, api: deps.platform ?? platformApi(), deps: { ...deps, stripe } };
};

const leftBehind = (sub: Stripe.Subscription): boolean => ['unpaid', 'paused'].includes(sub.status);

const read = ({ deps }: Work, id: string, customerOf: () => Promise<string | null>) =>
  readSubscription(id, customerOf, deps, END_CALL);

/**
 * A subscription as Stripe has it now, our row brought up to it; null when it is over. One whose row runs is
 * asked about as the sweep does it, so an end nobody told gets its 14 days; not the one he asks for himself,
 * which Stripe may have already by another press or one whose answer was lost. For one that was left behind
 * there is no such end: the workspace does not run on it.
 */
async function look(work: Work, id: string): Promise<Stripe.Subscription | null> {
  const { api, deps, tenantId } = work;
  for (let round = 0; round < ROUNDS; round += 1) {
    const row = await storedSubscription(id, deps.db);
    if (!row || ENDED.has(row.status)) return null;
    let sub: Stripe.Subscription | 'missing' | undefined;
    if (isCurrent(row)) {
      const asked = await askAboutSubscription(api, deps, id, {
        byCustomer: true,
        read: async (...question) => {
          sub = await read(work, ...question);
          return sub;
        },
      });
      if (asked === 'changed') continue;
    } else {
      const token = await tokenOf(api, id);
      sub = await read(work, id, async () => row.stripeCustomerId);
      const saved =
        sub === 'missing'
          ? await endMissing(api, deps, id, token)
          : !rowSaysEnd(row, sub) && (await keepSubscription(api, deps, tenantId, sub, token));
      if (saved === 'changed') continue;
    }
    return !sub || sub === 'missing' || ENDED.has(sub.status) ? null : sub;
  }
  throw new EndRefused('changed_meanwhile');
}

const answered = (stripe: Stripe, error: unknown): error is Stripe.errors.StripeError =>
  error instanceof stripe.errors.StripeError;

/**
 * Asks Stripe for the end of one subscription, or to take it back, until it has what is `wanted`. Answers
 * whether this call did it (another press may have). One that is over by now is left as it is: the caller
 * looks at the workspace afterwards. `end`: which end is asked for, by default that of the period; where one
 * is named, an earlier one that is set already is moved to it.
 */
async function setEnd(
  work: Work,
  seen: Stripe.Subscription,
  wanted: 'end' | 'go_on',
  end?: EndWanted,
): Promise<boolean> {
  const { api, stripe, deps, tenantId } = work;
  const least = end === undefined ? null : secondsOf(end, seen);
  /** `ends`: whether it has an end; `at`: that end, in seconds. */
  const isIt = (ends: boolean, at: number | null) =>
    wanted === 'end' && least !== null ? (at ?? 0) >= least : ends === (wanted === 'end');
  const reached = (sub: Stripe.Subscription) => isIt(hasEnd(sub), endOfSub(sub));
  /** By our row it is done by now, or over, though Stripe did not say so when it was read. */
  const doneSince = async () => {
    const row = await storedSubscription(id, deps.db);
    if (!row || ENDED.has(row.status)) return true;
    const at = row.cancelAt ?? (row.cancelAtPeriodEnd ? row.periodEnd : null);
    return isIt(row.cancelAtPeriodEnd || !!row.cancelAt, at && at.getTime() / 1000);
  };
  const { id } = seen;
  let now: Stripe.Subscription | null = seen;
  let made = false;
  for (let round = 0; round < ROUNDS; round += 1) {
    if (!now || ENDED.has(now.status) || reached(now)) return made;
    const field = wanted === 'end' ? (end ?? 'with_period') : withoutEnd(now);
    const token = await tokenOf(api, id);
    // Another press may have done all of it since `now` was read. The token is that of its save then, so the key
    // would be a new one, and Stripe would do it again. (After the token: a save from here on leaves the old key.)
    if (await doneSince()) {
      now = await look(work, id);
      continue;
    }
    // His cancellation has a name at Stripe (`PRESSED_MARK`), by the token so that the key always says the same.
    let press: string | undefined;
    if (wanted === 'end') press = isCurrent(now) ? token : undefined;
    else if (now.metadata?.[PRESSED_MARK]) press = '';
    let replayed: boolean;
    try {
      const answer = await setSubscriptionEnd(
        id,
        field,
        `end:${nameOf(field)}:${id}:${token}`,
        deps,
        undefined,
        press === undefined ? undefined : { [PRESSED_MARK]: press },
      );
      replayed = answer.lastResponse?.headers['idempotent-replayed'] === 'true';
      if (!replayed) {
        made = true;
        const saved = await keepSubscription(api, deps, tenantId, answer, token);
        now = saved === 'changed' ? await look(work, id) : answer;
        continue;
      }
      now = await look(work, id);
    } catch (error) {
      if (!answered(stripe, error)) throw error;
      if (error.code === KEY_IN_USE) {
        await new Promise((done) => setTimeout(done, KEY_WAIT_MS));
        now = await look(work, id);
        continue;
      }
      try {
        now = await look(work, id);
      } catch (other) {
        console.error('billing: a subscription could not be read', scrubError(other));
        throw error;
      }
      if (!now || reached(now)) {
        made = now !== null;
        continue;
      }
      await newKey(work, id, now);
      // Stripe gives a failure again for the same key: that says nothing of this request.
      replayed = error.headers?.['idempotent-replayed'] === 'true';
      if (!replayed) throw error;
      continue;
    }
    // Done once by the same key and undone since.
    if (now && !reached(now)) await newKey(work, id, now);
  }
  throw new EndRefused('changed_meanwhile');
}

/** Saves what Stripe has, which gives the row another token, and so the next request another key. */
async function newKey({ api, deps, tenantId }: Work, id: string, sub: Stripe.Subscription) {
  await keepSubscription(api, deps, tenantId, sub, await tokenOf(api, id));
}

/** Ends one that was left behind (step 3 above); answers whether this call did. */
async function endLeftBehind(work: Work, seen: Stripe.Subscription): Promise<boolean> {
  const { api, stripe, deps, tenantId } = work;
  const { id } = seen;
  let now: Stripe.Subscription | null = seen;
  let noted = false;
  for (let round = 0; round < ROUNDS && !noted; round += 1) {
    // Paid meanwhile: it runs again, or it is over already.
    if (!now || !leftBehind(now)) return false;
    noted = await api.billing_end_at_once(tenantId, id);
    if (!noted) now = await look(work, id);
  }
  if (!noted) throw new EndRefused('changed_meanwhile');
  let failure: Stripe.errors.StripeError | null = null;
  let made = false;
  try {
    made = (await cancelSubscription(id, deps, END_CALL)) === 'cancelled';
  } catch (error) {
    if (!answered(stripe, error)) throw error;
    failure = error;
  }
  try {
    now = await look(work, id);
  } catch (other) {
    // It is ended; the event of the end brings our row up to date.
    if (made) {
      console.error('billing: an ended subscription could not be read', scrubError(other));
      return true;
    }
    throw failure ?? other;
  }
  if (now) throw failure ?? new Error(`billing: subscription ${id} did not end`);
  return made || failure !== null;
}

/** The own subscriptions that are not over, as Stripe has them now. */
async function lookAtAll(work: Work): Promise<Stripe.Subscription[]> {
  const subs: Stripe.Subscription[] = [];
  for (const id of await subscriptionIds(work.tenantId, SUBSCRIPTIONS_MAX, work.deps.db)) {
    const sub = await look(work, id);
    if (sub) subs.push(sub);
  }
  return subs;
}

/** The subscriptions of a workspace, by what is done with them (see the top of this file). */
interface Parts {
  /** Ended at once (step 3). */
  behind: Stripe.Subscription[];
  running: Stripe.Subscription[];
  /** Those that may hold a debt (step 5); when the end is taken back, whether one is set on them or not. */
  owing: Stripe.Subscription[];
}

/**
 * Step 5: the workspace is cancelled to `day`, and that is on record. What Stripe does not do here is wished
 * for on (./end-wish.ts), so nothing that fails is thrown but a wish that could not be noted. One whose end fits
 * already, set by another press say, or is that of staff needs nothing (`billing_end_next`); what is not on
 * record of it yet, the sweep writes.
 */
async function endOwing(
  work: Work,
  owing: Stripe.Subscription[],
  day: Date,
  record: RecordEnd,
): Promise<void> {
  const { api, tenantId } = work;
  const said = (what: string, error: unknown) =>
    console.error(`billing: ${what}; the sweep does the rest`, scrubError(error));
  let silence: unknown = null;
  for (const sub of owing) {
    const { id } = sub;
    // (False: it was paid, or the cancellation taken back, a moment ago.)
    if (!(await api.billing_end_wish(tenantId, id, day))) continue;
    const next = await api.billing_end_next(id);
    if (next?.todo !== 'ask') continue;
    let made: boolean;
    try {
      // No answer for the one before: the customer does not wait for each of them.
      if (silence) throw silence;
      const end = endAfter(next.lastDay, sub);
      if (!(await api.billing_end_asking(id, new Date(secondsOf(end, sub) * 1000)))) continue;
      made = await setEnd(work, sub, 'end', end);
    } catch (error) {
      said(`subscription ${id} is not set to end`, error);
      try {
        if (!(await noteFailure(api, id, error))) silence = error;
      } catch (other) {
        said('staff do not see it yet', other);
      }
      continue;
    }
    if (!made) continue;
    try {
      await record(olderEnded(id, next.lastDay, next.setFor));
      await api.billing_end_wish_settled(id, true);
    } catch (error) {
      said(`the end of subscription ${id} is not on record`, error);
    }
  }
}

/** Notes for the sweep that each of these is to end after `day`; it drops what the workspace goes on beside. */
async function wish(
  api: PlatformApi,
  tenantId: string,
  owing: Stripe.Subscription[],
  day: Date,
): Promise<void> {
  for (const { id } of owing) await api.billing_end_wish(tenantId, id, day);
}

/** Takes the end of one that may hold a debt back, if it is ours; answers whether this call did it. */
async function clearOurs(work: Work, sub: Stripe.Subscription): Promise<boolean> {
  return (
    hasEnd(sub) &&
    (await work.api.billing_end_asking(sub.id, null)) &&
    (await setEnd(work, sub, 'go_on'))
  );
}

/** The same for an end that the sweep set while the customer took his back. */
async function clearLate(work: Work, id: string): Promise<boolean> {
  const row = await storedSubscription(id, work.deps.db);
  if (row?.status !== 'unpaid' || !(row.cancelAtPeriodEnd || row.cancelAt)) return false;
  const now = await look(work, id);
  return now !== null && clearOurs(work, now);
}

/**
 * Asks for the end of the workspace on `day`, or takes it back (null), and records it, also when a part was
 * done and the rest failed; the failure is then the one to tell. Answers what the workspace is afterwards.
 */
async function changeEnds(
  work: Work,
  subs: Parts,
  day: Date | null,
  before: Date | null,
  record: RecordEnd,
): Promise<WorkspaceEnd> {
  const wanted = day ? 'end' : 'go_on';
  const { api, tenantId } = work;
  const set: string[] = [];
  const add = (id: string) => void (set.includes(id) || set.push(id));
  const ended: string[] = [];
  const made = () => set.length + ended.length > 0;
  /** The day it would have ended without the closing: an end that only a closing had set is none. */
  let was = before;
  /** `subs` without the ends and marks of a closing. */
  const his = async (of: Stripe.Subscription[]): Promise<Stripe.Subscription[]> => {
    const left: Stripe.Subscription[] = [];
    for (const sub of of) {
      const taken = await takeOver(tenantId, sub, wanted, work.deps);
      const now = taken ? taken.sub : sub;
      if (now) left.push(now);
      if (!taken?.wasOurs || !isCurrent(sub)) continue;
      add(sub.id);
      if (day) was = taken.before;
    }
    return left;
  };
  const write = async (): Promise<WorkspaceEnd> => {
    noteBillingChange();
    const end = await api.workspace_end(tenantId);
    const after = wanted === 'end' ? (end.endsAt ?? end.endedAt) : end.endsAt;
    // Neither this press nor another one reached it: it ended meanwhile, say.
    if (!made() && (wanted === 'end' ? !after : !end.wouldEndAt)) return end;
    await record({
      made: made(),
      before: was,
      after,
      subscriptionIds: made() ? set : subs.running.map((sub) => sub.id),
      endedSubscriptionIds: ended,
    });
    return end;
  };
  try {
    subs.owing = await his(subs.owing);
    subs.running = await his(subs.running);
    await api.billing_end_pressed(tenantId);
    if (day) await wish(api, tenantId, subs.owing, day);
    for (const sub of subs.behind) if (await endLeftBehind(work, sub)) ended.push(sub.id);
    const first = day ? [] : subs.owing;
    for (const sub of first) if (await clearOurs(work, sub)) add(sub.id);
    for (const sub of subs.running) if (await setEnd(work, sub, wanted)) add(sub.id);
    for (const { id } of first) {
      if (await clearLate(work, id)) add(id);
    }
  } catch (error) {
    if (made()) {
      await write().catch((other) =>
        console.error('billing: a change of the end is not on record', scrubError(other)),
      );
    }
    // The cancellation stands, maybe: what was cleared of step 5 is wished again, so that the sweep sets it when
    // the customer does not press again.
    if (!day && before) {
      await wish(api, tenantId, subs.owing, before).catch((other) =>
        console.error('billing: an end is not wished again', scrubError(other)),
      );
    }
    throw error;
  }
  const end = await write();
  if (subs.owing.length === 0) return end;
  if (day) {
    // A renewal while Stripe was asked made it a later one than he read.
    const last = end.endsAt ?? end.endedAt ?? day;
    await endOwing(work, subs.owing, last > day ? last : day, record);
  } else {
    const drop = async () => {
      for (const { id } of subs.owing) {
        if (set.includes(id)) await api.billing_end_wish_settled(id, false);
      }
      await api.billing_end_wishes_dropped(tenantId);
    };
    await drop().catch((error) =>
      console.error('billing: the sweep closes what was wished', scrubError(error)),
    );
  }
  return api.workspace_end(tenantId);
}

/** The last day of a workspace that is cancelled, and until when its data is kept. */
export interface Cancelled {
  endsAt: Date;
  keptUntil: Date | null;
}

/**
 * Ends the subscriptions of the workspace for the last paid day, `day`, the one the customer read (see the
 * top of this file). One that is cancelled to that day, or over already, is answered as done. Throws
 * `EndRefused`, or the failure of Stripe. `changed_meanwhile` can also be said after the cancellation, when a
 * renewal came in between: it is then cancelled, to a later day than he read, and the page has to say so.
 */
export async function cancelWorkspace(
  tenantId: string,
  day: Date,
  record: RecordEnd,
  deps: BillingDeps = {},
): Promise<Cancelled> {
  const work = workOf(tenantId, deps);
  const before = (await work.api.workspace_end(tenantId)).endsAt;
  const subs = await lookAtAll(work);
  const found = await work.api.workspace_end(tenantId);
  const running = subs.filter(isCurrent);
  if (running.length === 0) {
    if (!found.endedAt) throw new EndRefused('no_subscription');
    return { endsAt: found.endedAt, keptUntil: found.keepUntil };
  }
  const isDay = (at: Date | null) => at?.getTime() === day.getTime();
  if (!isDay(found.endsAt ?? found.wouldEndAt)) {
    throw new EndRefused('changed_meanwhile', 'endsAt');
  }
  const clockRuns = !!(await work.api.tenant_runtime(tenantId))?.pastDueSince;
  const mayOwe = (sub: Stripe.Subscription) => clockRuns && sub.status === 'unpaid';
  const parts = {
    behind: subs.filter((sub) => leftBehind(sub) && !mayOwe(sub)),
    running,
    owing: subs.filter(mayOwe),
  };
  const end = await changeEnds(work, parts, day, before, record);
  // The day came while this ran: it is over by Stripe's own moment, some seconds later.
  const endsAt = end.endsAt ?? end.endedAt;
  if (!endsAt || (end.endsAt && !isDay(endsAt))) {
    throw new EndRefused('changed_meanwhile', 'endsAt');
  }
  return { endsAt, keptUntil: end.keepUntil };
}

/**
 * Takes the end back on every subscription that runs; one that runs on is answered as done. Throws
 * `EndRefused` (`already_ended`: nothing runs any more, a new plan has to be bought), or the failure of Stripe.
 */
export async function resumeWorkspace(
  tenantId: string,
  record: RecordEnd,
  deps: BillingDeps = {},
): Promise<void> {
  const work = workOf(tenantId, deps);
  const { api } = work;
  const before = (await api.workspace_end(tenantId)).endsAt;
  const over = (end: WorkspaceEnd) =>
    end.endedAt || end.dayUnknown || end.payOpensDays !== null
      ? 'already_ended'
      : 'no_subscription';
  const runs = async () => (await api.billing_current_subscriptions(tenantId)).length > 0;
  if (!(await runs())) throw new EndRefused(over(await api.workspace_end(tenantId)));
  const subs = await lookAtAll(work);
  const owing = subs.filter((sub) => sub.status === 'unpaid');
  const parts = { behind: [], running: subs.filter(isCurrent), owing };
  const end = await changeEnds(work, parts, null, before, record);
  if (!(await runs())) throw new EndRefused(over(end));
  // Cancelled again meanwhile.
  if (end.endsAt) throw new EndRefused('changed_meanwhile');
}
