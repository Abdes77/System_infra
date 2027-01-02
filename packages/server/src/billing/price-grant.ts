// A price of its plan that staff gave one company reaches its bills (Q42.304, track TOF3; what a row means: the
// heads of migrations 4245 and 4246). The last part of the billing sweep (./advance-job.ts), after its notices
// and the questions about ends, so that it holds up neither.
//
// One row at a time, handed out by the database at most once an hour (`tenant_prices_due`):
//   * the company is told by mail first (../jobs/billing-price-notice.ts), by what Stripe says it pays at this
//     moment. Nothing is told while the subscription ends with its present period: the row waits;
//   * then the subscription is changed, the price alone, with `proration_behavior` `none`: nothing is charged or
//     credited for the present period, and the next one is the first that is billed at it. One that is not
//     higher right after the mail; a higher one in the last 48 hours of a period that ends 14 days or more after
//     the mail. Whether now is the time says one function of the database, asked right before
//     (`tenant_price_may_change`): also what is higher, and that the company was told;
//   * the row is applied once the subscription was read and has the price: never by a note of a price, which
//     names no subscription.
//   * A price that was told and then taken back: one more mail, and what a change on its way had put on the
//     subscription is put back, unless that is higher again. Only such a change (`onItsWay`): the same price that
//     came another way, or that staff saw as the price held, stays.
//
// The change is sent as `applyPlanChange` (./change.ts) sends one of the company: the token of our row is read
// first, then the subscription, and the idempotency key is that of the token. So of our change and one the
// company makes on the same state Stripe makes the first only, and the number of users that is sent is never an
// older one than it paid for. That the key was used for the other change is no failure.
//
// At most `PRICE_QUESTIONS` questions to Stripe in a run, each answered within 5 seconds, none begun without the
// time for an answer. Stripe silent: nothing is known to be changed, the run ends, and a later one reads what
// there is; when the 48 hours pass meanwhile, the price comes one period later. Stripe says no: staff get the
// alert `billing_price_refused`, and the row is handed out again. Stripe failed (500): it gives that answer again
// for the key, so what it has now is read and saved, and the next try has another key. A bill that came at the
// price of before, though the company was told of a lower one "from your next bill": staff get the alert too
// (`billedBefore`), once, whatever became of the row after that bill: also when the company cancelled, when
// staff took the price back or gave another one (`noteBilledBefore`, called by `tenants.price.give`), and when
// the row ended by a change of the plan or with its subscription (`lookBack`).
import {
  AUDIT_LOG_SOURCE,
  appRegion,
  commitChange,
  getTenantDb,
  type Json,
  type PaidPrice,
  type PlanPrice,
  type PlatformApi,
  type TenantPriceDue,
  type TenantPriceRow,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import type { ClientAuth } from '../auth/types.ts';
import type { Budget } from '../cron.ts';
import {
  BILLING_PRICE_NOTICE_TOPIC,
  type PriceNotice,
  sendPriceNotice,
} from '../jobs/billing-price-notice.ts';
import { codeOf } from './advance-job.ts';
import {
  askAboutSubscription,
  END_ANSWER_MS,
  END_MIN_BUDGET_MS,
  inTime,
  NoAnswer,
} from './ask-end.ts';
import { isCurrent, keepSubscription, subscriptionFields, tokenOf } from './events.ts';
import { noteBillingChange } from './grace.ts';
import { billingMode, type PriceChoice, planOfPrice, priceFor, shownPrice } from './prices.ts';
import { organizationExists, storedSubscription, subscriptionRow } from './store.ts';
import {
  readSubscription,
  SWEEP_READ,
  seatItem,
  stripeClient,
  updateSubscription,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** The questions to Stripe of one run, at most. */
export const PRICE_QUESTIONS = 20;
/** No row is begun with fewer left: it is read, changed, and read again where that answer was an older one. */
const QUESTIONS_EACH = 3;
/**
 * A price that is not higher is not told when its period ends sooner than this: the next sweep puts it on the
 * subscription, and until then "from your next bill" has to stay true. The mail waits for the next period.
 */
const LEFT_FOR_NEXT_BILL_MS = 2 * 60 * 60 * 1000;

/** The audit action of a company's own log: what it was told, and what changed. */
export const PRICE_ACTION = 'billing.price';
const PRICE_CHANGED_TOPIC = 'billing.price_changed';

/** What one run did. */
export interface PricesSwept {
  /** The rows it was handed. */
  handed: number;
  /** The questions to Stripe. */
  asked: number;
  /** The subscriptions it changed to another price. */
  changed: number;
  /** The rows that failed (logged; handed out again after an hour). */
  failed: number;
}

interface Run {
  api: PlatformApi;
  deps: BillingDeps;
  auth?: ClientAuth | undefined;
  /** Asks Stripe one question: counted, and over in time. */
  ask<T>(question: () => Promise<T>): Promise<T>;
  swept: PricesSwept;
}
/** A row, its line, and the company. */
interface Grant {
  tenantId: string;
  id: string;
  row: TenantPriceRow;
  line: PlanPrice;
}
/** A subscription as Stripe has it, its item of the users, and the token of our row from before it was asked. */
interface Seen {
  sub: Stripe.Subscription;
  item: Stripe.SubscriptionItem;
  token: string;
}

/** The time or the questions of the run are over in the middle of a row; it is handed out again. */
class OutOfTime extends Error {}

/** The sweep's part (see the top of this file). A failure of our own database outside one row is thrown. */
export async function grantPrices(
  budget: Budget,
  { api, deps, auth }: { api: PlatformApi; deps: BillingDeps; auth?: ClientAuth | undefined },
): Promise<PricesSwept> {
  const swept: PricesSwept = { handed: 0, asked: 0, changed: 0, failed: 0 };
  const run: Run = {
    api,
    deps: { ...deps, platform: api },
    auth,
    swept,
    ask: async (question) => {
      const mayAsk = swept.asked < PRICE_QUESTIONS && budget.remainingMs() >= END_MIN_BUDGET_MS;
      if (!mayAsk) throw new OutOfTime();
      swept.asked += 1;
      return inTime(deps, question());
    },
  };
  const mayGoOn = () =>
    swept.asked + QUESTIONS_EACH <= PRICE_QUESTIONS &&
    budget.remainingMs() >= END_MIN_BUDGET_MS + END_ANSWER_MS;
  while (mayGoOn()) {
    const [due] = await api.tenant_prices_due(appRegion(), 1);
    if (!due) break;
    swept.handed += 1;
    try {
      await dealWith(run, due);
    } catch (error) {
      if (error instanceof OutOfTime) break;
      swept.failed += 1;
      const code = codeOf(error instanceof NoAnswer ? error.cause : error);
      console.error(`billing: the price ${due.id} of workspace ${due.tenantId} waits (${code})`);
      // The next question would fare no better.
      if (error instanceof NoAnswer) break;
    }
  }
  return swept;
}

async function dealWith(run: Run, due: TenantPriceDue): Promise<void> {
  const { api } = run;
  const { tenantId, id, todo, subscriptionId } = due;
  const row = await api.tenant_price_get(tenantId, id);
  const line = row && (await api.plan_price_get(row.priceId));
  if (!row || !line) return;
  const grant: Grant = { tenantId, id, row, line };
  // The key of this process can say nothing of a price of the other mode.
  const readable = line.livemode === billingMode()?.livemode;
  if (todo === 'billed') return readable ? lookBack(run, grant) : undefined;
  if (!readable) return missed(run, grant, 'other_mode');
  if (todo === 'back') return takenBack(run, grant);
  if (row.endedWhy || row.applied) return;
  if (subscriptionId === null) {
    const was = row.wasPriceId ? await api.plan_price_get(row.wasPriceId) : null;
    return tell(run, grant, 'new', was && paidOfLine(was), null, null);
  }
  return look(run, grant, subscriptionId);
}

const missed = async (run: Run, { tenantId, id }: Grant, code: string): Promise<void> => {
  await run.api.tenant_price_missed(tenantId, id, code);
};

// ---- what is paid ----

const paidOfLine = (line: PlanPrice): PaidPrice => ({
  amountMinor: line.amountMinor,
  currency: line.currency,
  interval: line.interval,
  tax: line.tax,
});

/** A price as it is paid; one that cannot be said exactly has no amount, and then counts as less. */
async function paidOfChoice(
  choice: PriceChoice | null,
  deps: BillingDeps,
): Promise<PaidPrice | null> {
  const shown = await shownPrice(choice, deps);
  if (!shown) return null;
  return {
    amountMinor: shown.rounded ? null : shown.unitAmount,
    currency: shown.currency.toUpperCase(),
    interval: shown.interval,
    tax: shown.tax,
  };
}

async function paidOn(
  item: Stripe.SubscriptionItem,
  line: PlanPrice | null,
  deps: BillingDeps,
): Promise<PaidPrice> {
  const { price } = item;
  const choice: PriceChoice = { by: 'subscription', price, line, held: false };
  return (
    (await paidOfChoice(choice, deps)) ?? {
      amountMinor: null,
      currency: price.currency.toUpperCase(),
      interval: price.recurring?.interval ?? 'none',
      tax: price.tax_behavior ?? 'unspecified',
    }
  );
}

/** Whether the line can take the place of this price: a subscription keeps its currency and its interval. */
const sameTerms = ({ price }: Stripe.SubscriptionItem, line: PlanPrice): boolean =>
  price.currency.toUpperCase() === line.currency &&
  price.recurring?.interval === line.interval &&
  price.recurring.interval_count === 1;

/**
 * The price is 0, or is in steps (`tiers`: Stripe then names no amount), of which one can be 0. To change one of
 * 0 to one that is not "generates an invoice and resets the billing period to the date of the change"
 * (docs.stripe.com/billing/subscriptions/change-price, read on 2 January 2027), whatever `proration_behavior`
 * says: a charge at once, before the day that was told. So it is never done here. A discount or a trial makes no
 * price one of 0: those go on.
 */
const canCostNothing = ({ price }: Stripe.SubscriptionItem): boolean =>
  !(Number(price.unit_amount_decimal ?? price.unit_amount ?? Number.NaN) > 0);

type PriceOf = Awaited<ReturnType<typeof planOfPrice>>;
type Given = Pick<Grant, 'row' | 'line'>;

/** It is on the price of another plan than the line's, which is not the one it had when staff gave the line. */
const onOtherPlan = ({ row, line }: Given, of: PriceOf): boolean =>
  of.planKey !== null &&
  of.planKey !== line.planKey &&
  (of.line === null || of.line.id !== row.wasPriceId);

/** More is paid than the line says. False where the two cannot be compared (`tenant_price_not_before`). */
const moreThanLine = (item: Stripe.SubscriptionItem, paid: PaidPrice, line: PlanPrice): boolean =>
  sameTerms(item, line) &&
  paid.amountMinor !== null &&
  (line.tax === 'inclusive' || paid.tax === 'exclusive') &&
  (paid.amountMinor > line.amountMinor ||
    (paid.amountMinor === line.amountMinor && paid.tax !== line.tax));

/**
 * A bill came at what was paid before, though the company was told that it pays the line from its next one on:
 * the present period began after the mail and before the row was over, is none of a trial, and costs more.
 */
function billedBefore(
  given: Given,
  { sub, item }: Pick<Seen, 'sub' | 'item'>,
  of: PriceOf,
  paid: PaidPrice,
): boolean {
  const { row, line } = given;
  const began = item.current_period_start;
  return (
    row.toldAt !== null &&
    row.notBefore === null &&
    began * 1000 > row.toldAt.getTime() &&
    (row.endedAt === null || began * 1000 <= row.endedAt.getTime()) &&
    !(sub.trial_end !== null && sub.trial_end > began) &&
    !onOtherPlan(given, of) &&
    moreThanLine(item, paid, line)
  );
}

/**
 * Tells staff that the company was billed at the price of before against its mail (`billed_before`, one alert for
 * a row), by its subscription as Stripe has it now. For a row that is over or about to be: afterwards nobody
 * looks at it any more. Asks Stripe nothing. Also called by `tenants.price.give` of staff, in its transaction.
 */
export async function noteBilledBefore(
  api: PlatformApi,
  deps: BillingDeps,
  tenantId: string,
  id: string,
  sub: Stripe.Subscription,
): Promise<void> {
  const row = await api.tenant_price_get(tenantId, id);
  const line = row && (await api.plan_price_get(row.priceId));
  const item = seatItem(sub);
  if (!row || !line || !item || row.subscriptionId !== sub.id) return;
  const of = await planOfPrice(item.price, { ...deps, platform: api });
  const paid = await paidOn(item, of.line, deps);
  if (billedBefore({ row, line }, { sub, item }, of, paid)) {
    await api.tenant_price_missed(tenantId, id, 'billed_before');
  }
}

const hasPrice = (item: Stripe.SubscriptionItem, line: PlanPrice): boolean =>
  item.price.id === line.stripePriceId;

/** No period follows the present one. */
const endsNow = ({ sub, item }: Seen): boolean =>
  sub.cancel_at_period_end || (sub.cancel_at !== null && sub.cancel_at <= item.current_period_end);

// ---- a subscription ----

const atStripe = ({ deps, ask }: Run, subscriptionId: string) => {
  const customerOf = async () =>
    (await storedSubscription(subscriptionId, deps.db))?.stripeCustomerId ?? null;
  return ask(() => readSubscription(subscriptionId, customerOf, deps, SWEEP_READ));
};

/**
 * The subscription as Stripe has it now; null: there is nothing to do on it (it is over or unpaid, or has no
 * item for users). One that Stripe has no more is ended here as the sweep ends one (./ask-end.ts).
 */
async function read(run: Run, subscriptionId: string): Promise<Seen | null> {
  const { api, deps } = run;
  // Before Stripe is asked: of a change made after this the key is used, or the token is another one.
  const token = await tokenOf(api, subscriptionId);
  const sub = await atStripe(run, subscriptionId);
  if (sub === 'missing') {
    await askAboutSubscription(api, deps, subscriptionId, { read: async () => sub });
    return null;
  }
  const item = seatItem(sub);
  return item && isCurrent(sub) ? { sub, item, token } : null;
}

async function look(run: Run, grant: Grant, subscriptionId: string): Promise<void> {
  const { api, deps } = run;
  const { tenantId, id } = grant;
  const seen = await read(run, subscriptionId);
  if (!seen) return;
  const { item, token } = seen;
  const of = await planOfPrice(item.price, deps);
  const here = of.line?.id ?? null;

  if (grant.row.subscriptionId === null) {
    // It runs, and the note that says so failed: the row is meant for it from now on (4245).
    await api.tenant_price_note(tenantId, here);
    const row = await api.tenant_price_get(tenantId, id);
    if (row?.subscriptionId !== subscriptionId || row.endedWhy) return;
    grant.row = row;
  }
  const { row, line } = grant;
  const paid = await paidOn(item, of.line, deps);
  if (hasPrice(item, line)) return applied(run, grant, seen);
  // (Before anything that leaves the row as it is: also of a subscription that ends now.)
  if (billedBefore(grant, seen, of, paid)) await missed(run, grant, 'billed_before');
  if (endsNow(seen)) return;

  if (onOtherPlan(grant, of)) {
    // It is on another plan by now, and we have not heard of it. Of a price that was there before, staff know.
    if (here !== null || row.wasPriceId !== null) {
      await keepSubscription(api, deps, tenantId, seen.sub, token);
      if ((await api.tenant_price_get(tenantId, id))?.endedWhy) return;
    }
    return missed(run, grant, 'other_plan');
  }
  if (!sameTerms(item, line)) return missed(run, grant, 'other_terms');
  if (canCostNothing(item)) return missed(run, grant, 'free_now');

  const periodEnd = new Date(item.current_period_end * 1000);
  if (!row.toldAt) {
    const told = await api.tenant_price_telling(tenantId, id, subscriptionId, paid);
    if (!told) return;
    if (!told.notBefore && periodEnd.getTime() - Date.now() < LEFT_FOR_NEXT_BILL_MS) return;
    return tell(run, grant, 'new', paid, item.quantity ?? 1, told.notBefore);
  }
  const may = await api.tenant_price_may_change(tenantId, id, subscriptionId, paid, periodEnd);
  if (may === 'unannounced') return missed(run, grant, 'price_moved');
  if (may !== 'yes') return;
  const now = await putOn(run, grant, seen, line);
  if (!now || !hasPrice(now.item, line)) return;
  run.swept.changed += 1;
  // (A period that began since we read it was billed at what was paid until this change.)
  const { current_period_start } = now.item;
  const billed = { sub: now.sub, item: { ...item, current_period_start } };
  if (billedBefore(grant, billed, of, paid)) await missed(run, grant, 'billed_before');
  await applied(run, grant, now, paid);
  // Taken back in the same second: it is not to stay, unless staff saw it there and named it as the price held.
  const after = await api.tenant_price_get(tenantId, id);
  if (after?.endedWhy === 'taken_back' && after.onItsWay)
    await putBack(run, { ...grant, row: after }, now);
}

/** The code of an answer of Stripe that says no to this one request; null: it gave none. */
function refusalOf(error: unknown, stripe: Stripe): string | null {
  return error instanceof stripe.errors.StripeInvalidRequestError ? codeOf(error) : null;
}

/** Stripe makes, or made, another change on the same state: the key of it is taken. */
function keyIsTaken(error: unknown, stripe: Stripe): boolean {
  const cause = error instanceof NoAnswer ? error.cause : error;
  return (
    cause instanceof stripe.errors.StripeIdempotencyError ||
    (cause instanceof stripe.errors.StripeError && cause.code === 'idempotency_key_in_use')
  );
}

/** Stripe answered that it failed: whether the change was made is not said, and the key keeps that answer. */
function failedThere(error: unknown, stripe: Stripe): boolean {
  const cause = error instanceof NoAnswer ? error.cause : error;
  return cause instanceof stripe.errors.StripeError && (cause.statusCode ?? 0) >= 500;
}

/**
 * Saves the subscription after a change of ours that was not made, or not known to be: with it the next change,
 * ours or the company's, gets a key of its own. While the price on it is the one that was read, nobody bought
 * anything, so the plan of the company is left as it is: staff can have set it since (./ask-end.ts).
 */
async function saveAfter(run: Run, grant: Grant, seen: Seen, now: Seen): Promise<void> {
  const { api, deps } = run;
  const { tenantId, line } = grant;
  if (now.item.price.id !== seen.item.price.id) {
    await keepSubscription(api, deps, tenantId, now.sub, now.token);
    return;
  }
  if (!(await organizationExists(tenantId, deps.db))) return;
  // (The plan named here is that of a new row, and this one is there.)
  const row = subscriptionRow(tenantId, line.planKey, subscriptionFields(now.sub));
  const how = { planKey: null, token: now.token, asOf: null, beside: false };
  if ((await api.billing_subscription_save(row, how)) === 'saved') noteBillingChange();
}

/**
 * Puts the line on the subscription for its next period, and saves what Stripe answers as an event would.
 * Answers what it then has; null: nothing was changed by us, because something else was written or made first,
 * or Stripe said no, which staff are told.
 */
async function putOn(run: Run, grant: Grant, seen: Seen, line: PlanPrice): Promise<Seen | null> {
  const { api, deps, ask } = run;
  const { sub, item, token } = seen;
  const stripe = deps.stripe ?? stripeClient();
  if ((await tokenOf(api, sub.id)) !== token) return null;
  const save = (now: Seen) => keepSubscription(api, deps, grant.tenantId, now.sub, now.token);
  let answer: Stripe.Response<Stripe.Subscription>;
  try {
    answer = await ask(() =>
      updateSubscription(
        {
          subscriptionId: sub.id,
          itemId: item.id,
          priceId: String(line.stripePriceId),
          quantity: item.quantity ?? 1,
          prorationBehavior: 'none',
          idempotencyKey: `change:${sub.id}:${token}`,
        },
        { stripe },
        SWEEP_READ,
      ),
    );
  } catch (error) {
    if (keyIsTaken(error, stripe)) {
      // By the change of somebody else, or by one of ours that was not saved. What Stripe has now is saved, over
      // nothing newer, and with it the next change gets a key of its own.
      const now = await read(run, sub.id);
      if (now) await saveAfter(run, grant, seen, now);
      return null;
    }
    if (failedThere(error, stripe)) {
      console.error(`billing: Stripe failed at the price ${grant.id} of ${grant.tenantId}`);
      const now = await read(run, sub.id);
      if (now) await saveAfter(run, grant, seen, now);
      return now;
    }
    const code = refusalOf(error, stripe);
    if (code === null) throw error;
    // Nothing was made, but the key is used up.
    await saveAfter(run, grant, seen, seen);
    await missed(run, grant, code);
    return null;
  }
  // The answer of an earlier request that was the same: Stripe may have moved on since.
  const replayed = answer.lastResponse?.headers['idempotent-replayed'] === 'true';
  const now = replayed ? await read(run, sub.id) : { sub: answer, item: seatItem(answer), token };
  if (!now?.item) return null;
  await save(now as Seen);
  return now as Seen;
}

/**
 * The subscription has the price: on record in the company's log where it was told of a change, then the row is
 * done. `before`: what was paid, where it was changed just now.
 */
async function applied(run: Run, grant: Grant, seen: Seen, before?: PaidPrice): Promise<void> {
  const { api } = run;
  const { tenantId, id, row, line } = grant;
  if (row.toldAt) {
    const was = before ?? (row.wasPriceId ? await api.plan_price_get(row.wasPriceId) : null);
    await record(tenantId, {
      step: 'changed',
      grantId: id,
      subscriptionId: seen.sub.id,
      before: was && moneyOf(was),
      after: moneyOf(line),
      from: new Date(seen.item.current_period_end * 1000).toISOString(),
    });
  }
  await api.tenant_price_applied(tenantId, id, seen.sub.id);
}

// ---- a price that does not come ----

/**
 * What holds instead is put back on the subscription, also on one that ends, since that can be taken back.
 * Answers what the subscription then has. It keeps the price where what was paid before is higher again, and
 * staff hear of it. Null: it is not known to be put back, so that nobody is told what holds.
 */
async function putBack(run: Run, grant: Grant, seen: Seen): Promise<Seen | null> {
  const { row, line } = grant;
  const was = row.wasPriceId ? await run.api.plan_price_get(row.wasPriceId) : null;
  if (!was?.stripePriceId || !row.wasNotHigher || !sameTerms(seen.item, was)) {
    await missed(run, grant, 'taken_back_late');
    return seen;
  }
  // (Twice: the key of the state can be that of the change which is taken back, when it was not saved.)
  for (let round = 0; round < 2; round += 1) {
    // (The token is another one since the save of what is put back.)
    const now = await read(run, seen.sub.id);
    if (!now || !hasPrice(now.item, line)) return now;
    const put = await putOn(run, grant, now, was);
    if (put && !hasPrice(put.item, line)) return put;
  }
  return null;
}

async function takenBack(run: Run, grant: Grant): Promise<void> {
  const { deps, ask } = run;
  const { tenantId, row, line } = grant;
  if (row.subscriptionId === null) {
    const ours = { tenantId, planKey: line.planKey, subscribed: null };
    const choice = await priceFor(ours, deps);
    // Only a plan without a price of ours is asked about at Stripe.
    const said = () => paidOfChoice(choice, deps);
    const holds = await (choice?.by === 'lookup' ? ask(said) : said());
    return tell(run, grant, 'back', holds, null, null);
  }
  let seen = await read(run, row.subscriptionId);
  // Staff looked when they took it back; a period can have begun between their reading and their writing.
  if (seen) await noteBilledBefore(run.api, deps, tenantId, grant.id, seen.sub);
  if (seen && row.onItsWay && hasPrice(seen.item, line)) seen = await putBack(run, grant, seen);
  if (!seen) return;
  if (hasPrice(seen.item, line)) {
    // It stays (`putBack`), or came another way than by our change, which is nobody's to undo. The company pays
    // what it was told: there is nothing else to tell it.
    await run.api.tenant_price_back_told(tenantId, grant.id);
    return;
  }
  const of = await planOfPrice(seen.item.price, deps);
  const paid = await paidOn(seen.item, of.line, deps);
  return tell(run, grant, 'back', paid, seen.item.quantity ?? 1, null);
}

/**
 * The row ended by a change of the plan or with its subscription. Nobody is told anything of it, but the company
 * may have been billed against its mail before that. Seen once, also on a subscription that is over. One that is
 * on the price of another plan by now was changed by the company: Stripe gave it back what it had paid for the
 * rest of the period, at the price it was billed at.
 */
async function lookBack(run: Run, { tenantId, id, row }: Grant): Promise<void> {
  const { api, deps } = run;
  if (row.subscriptionId === null) return;
  const sub = await atStripe(run, row.subscriptionId);
  if (sub !== 'missing') await noteBilledBefore(api, deps, tenantId, id, sub);
  await api.tenant_price_back_told(tenantId, id);
}

// ---- telling, and the company's log ----

const moneyOf = ({ amountMinor, currency, interval, tax }: PaidPrice) => ({
  amountMinor,
  currency,
  interval,
  tax,
});

/** What the company's log says: the price per user before and after, and from when; never why, or who gave it. */
interface Logged {
  step: 'told' | 'changed' | 'back';
  grantId: string;
  subscriptionId: string | null;
  before: PaidPrice | null;
  after: PaidPrice | null;
  /** Null: from the next bill, or from the day the company buys. */
  from: string | null;
}

/** The log says it already. */
class OnRecord extends Error {}

/** Writes one row of the company's log and its event; false: this step of this price is on record. */
async function record(tenantId: string, said: Logged, notice?: PriceNotice): Promise<boolean> {
  try {
    await commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: PRICE_ACTION,
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      // Of two at once the second waits here and then sees the row of the first.
      validate: async (tx) => {
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `${PRICE_ACTION}:${said.grantId}`,
        ]);
        const rows = await tx.query(
          `select 1 from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.action = $2 and a.detail ->> 'grantId' = $3
              and a.detail ->> 'step' = $4 and coalesce(a.detail ->> 'subscriptionId', '') = $5
            limit 1`,
          [tenantId, PRICE_ACTION, said.grantId, said.step, said.subscriptionId ?? ''],
        );
        if (rows.length > 0) throw new OnRecord();
      },
      apply: async () => said as unknown as Json,
      audit: (result) => result,
      events: () => [
        notice
          ? { topic: BILLING_PRICE_NOTICE_TOPIC, payload: notice as unknown as Json }
          : { topic: PRICE_CHANGED_TOPIC, payload: { grantId: said.grantId } },
      ],
    });
    return true;
  } catch (error) {
    if (error instanceof OnRecord) return false;
    throw error;
  }
}

/** Has the company told: by the job, or when that was started before and did not do it, by this run itself. */
async function tell(
  run: Run,
  { tenantId, id, row, line }: Grant,
  what: PriceNotice['what'],
  paid: PaidPrice | null,
  users: number | null,
  from: Date | null,
): Promise<void> {
  const { subscriptionId } = row;
  const notice: PriceNotice = { grantId: id, subscriptionId, what, paid, users };
  const back = what === 'back';
  const said: Logged = {
    step: back ? 'back' : 'told',
    grantId: id,
    subscriptionId,
    before: back ? moneyOf(line) : paid,
    after: back ? paid : moneyOf(line),
    from: from?.toISOString() ?? null,
  };
  if (await record(tenantId, said, notice)) return;
  try {
    await sendPriceNotice(tenantId, notice, {
      platform: run.api,
      ...(run.auth ? { auth: run.auth } : {}),
    });
  } catch (error) {
    run.swept.failed += 1;
    console.error(`billing: workspace ${tenantId} was not told of a price`, scrubError(error));
  }
}
