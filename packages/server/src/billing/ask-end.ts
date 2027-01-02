// What Stripe says of an end that no event told us (track TUI26, autobuild/SPEC.md D5, D6 and D9).
//
// `askAboutSubscription` asks about one subscription, for the billing sweep and for a payment clock that
// is about to stop (`changeClock` of ./events.ts): the token of its row, then Stripe, then the row. An
// answer that says what the row says changes nothing: no save, the cached tenant states stay, and so does
// a plan staff set. Anything new is saved the way an event does it (`keepSubscription`), never over a
// newer state. An end the row did not hold, which nobody told its customer, gets the hold first: open for
// 14 days, or until that end when it is later (`billing_end_hold`). A process that dies in between leaves
// a hold and a row that still runs, which is asked about again. No hold for the end of the very period the
// row names while the customer himself is at it (`byCustomer`, ./cancel.ts): it is his own press.
//
// `askAboutEnds` is the sweep's part, after its notices, so a silent Stripe holds up none of them:
//   * the ends and renewals that are late (`billing_ends_to_check`), one at a time, since each one that is
//     handed out counts as asked;
//   * then one page of the pass over Stripe's own list, which runs once after the release that brought
//     `cancel_at` (migration 5990): our rows of before it hold no such day;
//   * last, with what is left of the questions and the time, the ends of older subscriptions that Stripe did
//     not set when their customer cancelled (./end-wish.ts).
// At most `END_QUESTIONS` questions a run, each answered within `END_ANSWER_MS` whatever Stripe does, none
// begun with less than `END_MIN_BUDGET_MS` left. The first one without an answer ends the asking of the
// run; what fails for one row only (Stripe knows neither it nor its customer, our own save) does not stop
// the next. Nobody is shut because Stripe is silent: the row stays as it is and is asked about again; the
// database says once a day (`report`) that we have to hear of it.
import { appRegion, type PlatformApi, platformApi } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import type Stripe from 'stripe';
import type { Budget } from '../cron.ts';
import { reportError } from '../middleware/report.ts';
import { BILLING_ADVANCE_STOP_BUDGET_MS, codeOf } from './advance-job.ts';
import { type Asking, askForEndsAgain } from './end-wish.ts';
import {
  ENDED,
  endMissing,
  isCurrent,
  keepSubscription,
  subscriptionFields,
  tokenOf,
} from './events.ts';
import { DAY_MS } from './grace.ts';
import { type SubscriptionFields, storedSubscription } from './store.ts';
import { readSubscription, SWEEP_READ, stripeClient, subscriptionsPage } from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** The questions about one subscription a run asks at most. */
export const END_QUESTIONS = 20;
/** One question, whatever Stripe does with it, is over after this time. */
export const END_ANSWER_MS: number = SWEEP_READ.timeout;
/**
 * No question begins with less of the cron call's budget left: an answer, and the 3 s in which nothing new
 * starts (`BILLING_ADVANCE_STOP_BUDGET_MS`; not read here, since that file loads this one).
 */
export const END_MIN_BUDGET_MS = 8_000;
/**
 * The place of the pass over Stripe's list: `from:<time>` before it begins, then the id of the last
 * subscription dealt with, at the end `done`. Made by migration 5990, which reads it too: until `done` an
 * end that comes by an event gets the hold. One that failed once is named after the place it stopped at
 * (`AGAIN`), so that the next run knows it: being the first of a page says nothing, a run also stops there.
 */
export const ENDS_PASS_CURSOR = 'billing.ends_pass';
const AGAIN = ' again:';
/** The subscriptions of one page of Stripe's list, its most. */
export const ENDS_PASS_PAGE = 100;

/**
 * What came of a question: the row says what Stripe says; it was corrected and still runs; it is over
 * now; somebody else wrote it meanwhile, and what he wrote stays.
 */
export type Asked = 'nothing_new' | 'corrected' | 'ended' | 'changed';

type Fields = SubscriptionFields;
/** `readSubscription`, with the patience of the caller. */
type Read = (
  subscriptionId: string,
  customerOf: () => Promise<string | null>,
) => ReturnType<typeof readSubscription>;

const sameTime = (a: Date | null, b: Date | null): boolean =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Whether the row holds that end, in either of its two forms. */
const holdsEnd = (row: Fields, end: Date): boolean =>
  sameTime(row.cancelAt, end) || (row.cancelAtPeriodEnd && sameTime(row.periodEnd, end));

/** Whether the row says all that Stripe says. */
function saysTheSame(row: Fields, told: Fields): boolean {
  const times = ['periodStart', 'periodEnd', 'trialStart', 'trialEnd', 'canceledAt', 'endedAt'];
  return (
    row.status === told.status &&
    row.seats === told.seats &&
    row.billingInterval === told.billingInterval &&
    row.cancelAtPeriodEnd === told.cancelAtPeriodEnd &&
    // The save keeps the customer when Stripe names none.
    (told.stripeCustomerId === null || row.stripeCustomerId === told.stripeCustomerId) &&
    (told.cancelAt ? holdsEnd(row, told.cancelAt) : row.cancelAt === null) &&
    (times as (keyof Fields)[]).every((at) =>
      sameTime(row[at] as Date | null, told[at] as Date | null),
    )
  );
}

/** Cancelled to the end of the period the row names: the day the customer read. */
const endsWithPeriodOf = (row: Fields, told: Fields): boolean =>
  isCurrent(told) && told.cancelAtPeriodEnd && sameTime(told.periodEnd, row.periodEnd);

/** Nobody told us an end of it: the row runs and holds none. */
const holdsNoEnd = (row: Fields): boolean =>
  !ENDED.has(row.status) && !row.cancelAtPeriodEnd && !row.cancelAt && !row.endedAt;

/**
 * The end Stripe names, or null: the later one of the day it ended or is cancelled to and of the end of its
 * period. The hold is measured by it, before the row knows either: with the day alone, a period we had not
 * heard of would put the last paid day past the hold, which then would not count. One Stripe gave up
 * charging (`unpaid`, `paused`) is no end by itself, but beside one that ended it leaves the workspace
 * without any: that is an end nobody told either, and it is now, since its period was not paid.
 */
function endNamedBy(told: Fields): Date | null {
  if (!ENDED.has(told.status) && !told.cancelAt && !told.cancelAtPeriodEnd) {
    return isCurrent(told) ? null : new Date();
  }
  const days = [told.endedAt ?? told.cancelAt, told.periodEnd].flatMap((day) =>
    day ? [day.getTime()] : [],
  );
  if (days.length > 0) return new Date(Math.max(...days));
  return ENDED.has(told.status) ? new Date() : null;
}

/**
 * Asks Stripe about one subscription that has a row here, and brings the row up to date (see the top of
 * this file). `onlyIfOver`: one that is not over at Stripe is left as it is. `byCustomer`: asked while the
 * customer cancels or takes that back, so Stripe may hold what he pressed a moment ago, and he read the day.
 * Throws what the question or the save throws; nothing was saved then.
 */
export async function askAboutSubscription(
  api: PlatformApi,
  deps: BillingDeps,
  subscriptionId: string,
  how: { onlyIfOver?: boolean; byCustomer?: boolean; read?: Read } = {},
): Promise<Asked> {
  const read: Read = how.read ?? ((id, customerOf) => readSubscription(id, customerOf, deps));
  const stored = () => storedSubscription(subscriptionId, deps.db);
  // Before Stripe is asked: a save over anything written after this is refused.
  const token = await tokenOf(api, subscriptionId);
  const sub = await read(subscriptionId, async () => (await stored())?.stripeCustomerId ?? null);
  const row = await stored();
  // Its workspace was deleted meanwhile.
  if (!row) return 'nothing_new';

  const update = async (): Promise<Asked> => {
    if (sub === 'missing') {
      if (ENDED.has(row.status)) return 'nothing_new';
      if (holdsNoEnd(row)) {
        // `endMissing` writes the end by our clock, after this and maybe ahead of the database's: a day
        // more than now makes the hold count for it, and gives no day more than 14.
        const end = Math.max(Date.now() + DAY_MS, row.periodEnd?.getTime() ?? 0);
        await api.billing_end_hold(row.tenantId, new Date(end));
      }
      const saved = await endMissing(api, deps, subscriptionId, token);
      return saved === 'saved' ? 'ended' : saved === 'changed' ? 'changed' : 'nothing_new';
    }
    if (how.onlyIfOver && !ENDED.has(sub.status)) return 'nothing_new';
    const told = subscriptionFields(sub);
    if (saysTheSame(row, told)) return 'nothing_new';
    const his = how.byCustomer === true && endsWithPeriodOf(row, told);
    const end = holdsNoEnd(row) && !his ? endNamedBy(told) : null;
    if (end) {
      const until = await api.billing_end_hold(row.tenantId, end);
      // One to come can still come some moments later or be moved by a day. The hold counts for ends up to
      // the one it was asked for, so it is asked for with its own day, as migration 5990 set it.
      if (until && until > end && isCurrent(told)) {
        await api.billing_end_hold(row.tenantId, until);
      }
    }
    const saved = await keepSubscription(api, deps, row.tenantId, sub, token);
    if (saved === 'changed') return 'changed';
    if (saved !== 'saved') return 'nothing_new';
    return isCurrent(told) ? 'corrected' : 'ended';
  };
  const asked = await update();
  await api.billing_end_answered(subscriptionId);
  return asked;
}

/**
 * Brings up to date the subscriptions of the workspace that our rows still call current and that are over at
 * Stripe: a payment can come before the event of the end, and who paid would else lose his 14 days. False
 * when a row was written meanwhile: what the caller decides has to be looked at again.
 */
export async function endWhatIsOver(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
): Promise<boolean> {
  for (const { subscriptionId } of await api.billing_current_subscriptions(tenantId)) {
    const asked = await askAboutSubscription(api, deps, subscriptionId, { onlyIfOver: true });
    if (asked === 'changed') return false;
  }
  return true;
}

/**
 * Whether one of these subscriptions, which our rows do not call current, runs at Stripe all the same: its debt was
 * paid, and the event is not here or never came. The row of that one is brought up to date. Throws without an
 * answer. Asked before something is done that cannot be taken back (the deletion of the workspace).
 */
export async function runsAtStripe(
  subscriptionIds: readonly string[],
  deps: BillingDeps = {},
): Promise<boolean> {
  for (const id of subscriptionIds) {
    const customerOf = async () =>
      (await storedSubscription(id, deps.db))?.stripeCustomerId ?? null;
    const sub = await readSubscription(id, customerOf, deps, SWEEP_READ);
    if (sub === 'missing' || !isCurrent(sub)) continue;
    await askAboutSubscription(deps.platform ?? platformApi(), deps, id);
    return true;
  }
  return false;
}

/** Stripe did not answer: too late, away, or it refuses our key. The next question would fare no better. */
export class NoAnswer extends Error {
  constructor(cause?: unknown) {
    super('Stripe gave no answer', { cause });
    this.name = 'NoAnswer';
  }
}

/** Waits for an answer of Stripe, `END_ANSWER_MS` at most in all, whatever the client tries again. */
export async function inTime<T>(deps: BillingDeps, question: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new NoAnswer()), END_ANSWER_MS);
  });
  try {
    return await Promise.race([question, tooLate]);
  } catch (error) {
    const { errors } = deps.stripe ?? stripeClient();
    // A request Stripe calls wrong was answered: that is about this one subscription.
    const refused = error instanceof errors.StripeInvalidRequestError;
    throw error instanceof errors.StripeError && !refused ? new NoAnswer(error) : error;
  } finally {
    clearTimeout(timer);
  }
}

/** What one run asked. */
export interface EndsAsked {
  /** The questions about one subscription, and the requests for its end. */
  asked: number;
  /** The subscriptions that turned out to be over. */
  ended: number;
}

/** The sweep's part (see the top of this file). A failure of our own database outside one row is thrown. */
export async function askAboutEnds(
  budget: Budget,
  { api, deps, now }: { api: PlatformApi; deps: BillingDeps; now: () => Date },
): Promise<EndsAsked> {
  const result: EndsAsked = { asked: 0, ended: 0 };
  let silent = false;
  const timeLeft = () => budget.remainingMs() >= END_MIN_BUDGET_MS;
  const mayAsk = () => !silent && result.asked < END_QUESTIONS && timeLeft();
  const read: Read = (id, customerOf) =>
    inTime(deps, readSubscription(id, customerOf, deps, SWEEP_READ));

  /** Says which question failed: ids and a code, never a text of Stripe's. */
  const failed = (error: unknown, what: string, report: boolean): void => {
    const code = codeOf(error instanceof NoAnswer ? error.cause : error);
    const message = `billing: ${what} (${code})`;
    console.error(message);
    if (!report) return;
    // The database says how often (`report`), so each one goes out: the key is this run's own.
    throttledReport(
      deps.report ?? reportError,
      `${message} ${now().toISOString()}`,
      reportableError(error, message),
      { requestId: 'billing:ends' },
    );
  };
  /** Asks about one; `report` says whether staff hear of a failure. False: it failed. */
  const ask = async (id: string, tenantId: string, report: boolean): Promise<boolean> => {
    result.asked += 1;
    try {
      const asked = await askAboutSubscription(api, deps, id, { read });
      if (asked === 'ended') result.ended += 1;
      return true;
    } catch (error) {
      silent = error instanceof NoAnswer;
      failed(error, `subscription ${id} of workspace ${tenantId} could not be asked about`, report);
      return false;
    }
  };

  const seen = new Set<string>();
  while (mayAsk()) {
    const [late] = await api.billing_ends_to_check(appRegion(), 1);
    // The longest not asked comes first: one that was asked in this run says that every other was, too.
    if (!late || seen.has(late.subscriptionId)) break;
    seen.add(late.subscriptionId);
    await ask(late.subscriptionId, late.tenantId, late.report);
  }

  /** The workspace whose row lacks the end Stripe names; null when there is nothing to ask. */
  const lacksEnd = async (sub: Stripe.Subscription): Promise<string | null> => {
    const told = subscriptionFields(sub);
    const end = told.cancelAt ?? (told.cancelAtPeriodEnd ? told.periodEnd : null);
    if (!end) return null;
    const row = await storedSubscription(sub.id, deps.db);
    return row && !ENDED.has(row.status) && !holdsEnd(row, end) ? row.tenantId : null;
  };

  const onePage = async (): Promise<void> => {
    const stored = await api.job_cursor_get(ENDS_PASS_CURSOR);
    if (!stored || stored === 'done') return;
    const [place = '', failedBefore] = stored.split(AGAIN);
    const waits = place.startsWith('from:');
    if (waits && Date.parse(place.slice('from:'.length)) > now().getTime()) return;
    /** Another run that went on meanwhile knows better. */
    const goOn = async (to: string): Promise<void> => {
      if ((await api.job_cursor_get(ENDS_PASS_CURSOR)) === stored) {
        await api.job_cursor_set(ENDS_PASS_CURSOR, to);
      }
    };
    let page: Awaited<ReturnType<typeof subscriptionsPage>>;
    try {
      page = await inTime(deps, subscriptionsPage(waits ? null : place, ENDS_PASS_PAGE, deps));
      if (page !== 'gone' && page.has_more && page.data.length === 0) {
        throw new Error('billing: a list at Stripe stopped before its end');
      }
    } catch (error) {
      return failed(error, "Stripe's list of subscriptions could not be read", false);
    }
    if (page === 'gone') return goOn(`from:${now().toISOString()}`);

    let dealtWith: string | null = null;
    let whole = true;
    /** The first one that failed for the first time: the next run comes back to it. */
    let again: string | null = null;
    for (const sub of page.data) {
      if (budget.remainingMs() < BILLING_ADVANCE_STOP_BUDGET_MS) whole = false;
      const tenantId = whole ? await lacksEnd(sub) : null;
      if (tenantId && !mayAsk()) whole = false;
      if (!whole) break;
      // One that fails a second time is not waited for: staff hear of it, and it holds up no other.
      const second = sub.id === failedBefore;
      if (tenantId && !(await ask(sub.id, tenantId, second))) {
        if (silent) {
          whole = false;
          break;
        }
        if (!second) again ??= sub.id;
      }
      if (!again) dealtWith = sub.id;
    }
    if (whole && !again && !page.has_more) await goOn('done');
    else if (again) await goOn(`${dealtWith ?? place}${AGAIN}${again}`);
    else if (dealtWith) await goOn(dealtWith);
  };
  if (!silent && timeLeft()) await onePage();

  const asking: Asking = {
    may: (questions) =>
      !silent &&
      result.asked + questions <= END_QUESTIONS &&
      budget.remainingMs() >= END_MIN_BUDGET_MS + (questions - 1) * END_ANSWER_MS,
    ask: async (question) => {
      result.asked += 1;
      try {
        return await inTime(deps, question());
      } catch (error) {
        silent = error instanceof NoAnswer;
        throw error;
      }
    },
    failed,
  };
  await askForEndsAgain(asking, { api, deps });
  return result;
}
