// Plan and seat changes of the billing user (docs/design/part-06.md 2.16 and 4.3). The
// subscription is always the tenant's own: the server finds it from the tenant's Stripe customer
// and keeps only one whose row in `auth.subscription` belongs to that tenant, so no caller can name
// another. The checks of a change, in the design's order: a current subscription, a public and
// active plan or the workspace's own (./sale.ts), seats within the plan's bounds, seats not below the
// members in use. The preview and the change are the Stripe calls of ./stripe.ts; the seats and the plan are then saved together. What
// happens when something else changes the subscription at the same moment: `applyPlanChange`.
import type { BillingChangeRefusal } from '@erp/api-contract';
import { type PlatformApi, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import { StripeCurrencyError } from '../adapters/stripe-decimals.ts';
import { keepSubscription, tokenOf } from './events.ts';
import { noteBillingChange } from './grace.ts';
import { chargedPrice, type PriceChoice, planOfPrice, priceFor } from './prices.ts';
import { idOf } from './revenue.ts';
import { judgeSale, openedAsOwn } from './sale.ts';
import { customerOfTenant, findSubscription, SEATED_STATUSES, subscriptionSeats } from './store.ts';
import {
  type ChangePreview,
  ChangePreviewError,
  type Money,
  type ProrationBehavior,
  previewChange,
  sameInterval,
  seatItem,
  stripeClient,
  updateSubscription,
} from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** Why a change is refused: the procedure answers `VALIDATION` or `SEAT_LIMIT` with it. */
export type PlanChangeRefusal =
  | {
      kind: 'validation';
      path: 'subscription' | 'planKey' | 'seats' | 'prorationDate' | 'dueNow';
      code: BillingChangeRefusal;
    }
  | { kind: 'seat_limit'; used: number; limit: number };

export class PlanChangeError extends Error {
  constructor(readonly refusal: PlanChangeRefusal) {
    super(
      `billing: change refused (${refusal.kind === 'validation' ? refusal.code : 'seat_limit'})`,
    );
    this.name = 'PlanChangeError';
  }
}

/** The tenant's current subscription at Stripe, with its seat item and its customer. */
export interface CurrentSubscription {
  subscription: Stripe.Subscription;
  item: Stripe.SubscriptionItem;
  customerId: string;
}

const seated = (status: string): boolean => (SEATED_STATUSES as readonly string[]).includes(status);

/**
 * The tenant's current subscription (active, trialing or past due, the newest period first), or
 * null when it has none. Read from Stripe through the tenant's own customer, and kept only when
 * its `auth.subscription` row names this tenant.
 */
export async function currentSubscription(
  tenantId: string,
  deps: BillingDeps = {},
): Promise<CurrentSubscription | null> {
  if ((await subscriptionSeats(tenantId, deps.db)) === null) return null;
  const customerId = await customerOfTenant(tenantId, deps.db);
  if (!customerId) return null;
  const stripe = deps.stripe ?? stripeClient();
  const listed = await stripe.subscriptions.list({ customer: customerId, limit: 100 });
  const live = listed.data
    .filter((sub) => seated(sub.status) && seatItem(sub) !== undefined)
    .sort(
      (a, b) => (seatItem(b)?.current_period_start ?? 0) - (seatItem(a)?.current_period_start ?? 0),
    );
  for (const subscription of live) {
    if (idOf(subscription.customer) !== customerId) continue;
    const row = await findSubscription(subscription.id, deps.db);
    const item = seatItem(subscription);
    if (row?.tenantId === tenantId && item) return { subscription, item, customerId };
  }
  return null;
}

/**
 * What a checked change will do: the subscription, the plan, the seats, and the price: the one on the
 * subscription when the company stays on its plan, else the plan's price in use, in the same currency.
 */
export interface CheckedChange {
  current: CurrentSubscription;
  plan: { key: string };
  price: Stripe.Price;
  seats: number;
  /**
   * Since when (Unix seconds) a change to this plan gets this price, as far as it is known: when our line
   * of it was put in use (the database's clock); for a plan still sold by its lookup key, when Stripe made
   * the price (Stripe's clock), which cannot be after it got the key. Left out for the price the
   * subscription has already.
   */
  priceSince?: number;
}

/** True when the subscription stays on the price it has: nothing is bought, only the seats change. */
const keepsPrice = ({ current, price }: CheckedChange): boolean =>
  price.id === current.item.price.id;

export interface PlanChangeRequest {
  tenantId: string;
  planKey: string;
  seats: number;
  /** The members and open invitations of the tenant (`countSeats`). */
  seatsInUse(): Promise<number>;
}

const refuse = (refusal: PlanChangeRefusal): never => {
  throw new PlanChangeError(refusal);
};

/**
 * True when two prices are in one currency (Stripe writes the codes in lower case; the case does
 * not count). A subscription cannot change its currency: "You can't update the currencies of
 * existing subscriptions by changing prices. Instead, you must cancel existing subscriptions before
 * creating a new subscription with a new currency" (docs.stripe.com/invoicing/multi-currency-customers,
 * read on 24 December 2026).
 */
export const sameCurrency = (a: Stripe.Price, b: Stripe.Price): boolean =>
  a.currency.toLowerCase() === b.currency.toLowerCase();

/**
 * Runs the checks of a change in the design's order; throws `PlanChangeError` on the first refusal.
 *
 * A company that stays on its plan keeps the price it pays (Q42.207), whatever the plan is sold at now
 * and whether its own price is still active. Its plan is the one of the price it holds (`planOfPrice`: our
 * line of it, else its lookup key) or the one the platform says (`tenant_own_plan`); a failure is thrown,
 * never answered with the price in use. Another plan costs that plan's price in use, asked for and
 * compared with our line afresh at the preview and at the change (`priceFor`, `chargedPrice`).
 */
export async function checkPlanChange(
  request: PlanChangeRequest,
  deps: BillingDeps = {},
): Promise<CheckedChange> {
  const current = await currentSubscription(request.tenantId, deps);
  if (!current) {
    return refuse({ kind: 'validation', path: 'subscription', code: 'no_subscription' });
  }
  const api: PlatformApi = deps.platform ?? platformApi();
  const { planKey, seats } = request;
  const stripe = deps.stripe ?? stripeClient();
  const asked: BillingDeps = { ...deps, platform: api, stripe };
  const held = current.item.price;
  const { planKey: runsOn } = await planOfPrice(held, asked);
  const opened = openedAsOwn(api, request.tenantId, runsOn);
  const judged = await judgeSale(api, { planKey, seats, opened });
  if ('refused' in judged) {
    const { path, code } = judged.refused;
    return refuse({ kind: 'validation', path, code });
  }
  const { plan } = judged;
  const used = await request.seatsInUse();
  if (seats < used) return refuse({ kind: 'seat_limit', used, limit: seats });
  const { tenantId } = request;
  const choice = await priceFor({ tenantId, planKey: plan.key, subscribed: held }, asked);
  const price = await chargedPrice(choice, asked);
  if (!price) return refuse({ kind: 'validation', path: 'planKey', code: 'no_price' });
  // For this subscription the plan cannot be chosen; amounts of two currencies are never compared.
  if (!sameCurrency(price, current.item.price)) {
    return refuse({ kind: 'validation', path: 'planKey', code: 'plan_not_available' });
  }
  // From a monthly plan to a yearly one, say, while a metered item stays behind: its interval would
  // no longer be the seats', which `ensureMeteredItem` refuses to make. Staff change both items.
  const metered = current.subscription.items.data.some(
    (i) => i.price.recurring?.usage_type === 'metered' && !sameInterval(i.price, price),
  );
  if (metered && !sameInterval(current.item.price, price)) {
    return refuse({ kind: 'validation', path: 'planKey', code: 'metered_interval' });
  }
  return { current, plan, price, seats, ...sinceOf(choice, price) };
}

/** `CheckedChange.priceSince` of a price that was chosen, where something says it. */
function sinceOf(choice: PriceChoice | null, price: Stripe.Price): { priceSince?: number } {
  if (choice?.by === 'lookup') return { priceSince: price.created };
  const used = choice?.by === 'line' ? choice.line.usedFrom : null;
  return used ? { priceSince: Math.floor(used.getTime() / 1000) } : {};
}

/** True when Stripe refused the request for its `proration_date`. */
function prorationRefused(stripe: Stripe, error: unknown): boolean {
  return (
    error instanceof stripe.errors.StripeInvalidRequestError &&
    String(error.param ?? '').includes('proration_date')
  );
}

/** True when the new price is charged as often as the old one. */
const keepsInterval = ({ current, price }: CheckedChange): boolean =>
  sameInterval(current.item.price, price);

/** True when the change keeps the current billing period; the end of a trial always stays. */
const keepsPeriod = (change: CheckedChange): boolean =>
  change.current.subscription.status === 'trialing' || keepsInterval(change);

/**
 * True when the plan's price was put in use, or made, after the second of the preview the customer agreed
 * to (`prorationDate`: the client sends back the second its preview used). That preview was of another
 * price, and the amount due now does not always tell: to a cheaper plan, or during a trial, nothing is due
 * now at either price, and the customer would pay the new one from the next invoice on without having
 * seen it. Seconds are compared, of two clocks (this server's, and the database's or Stripe's), so this is
 * a net, for a client that does not send back the price it was shown (`price` of `billing.change`, which
 * the procedure compares).
 */
const newerThanPreview = (change: CheckedChange, prorationDate: number): boolean =>
  !keepsPrice(change) && change.priceSince !== undefined && change.priceSince > prorationDate;

/** What Stripe is asked for: the same for the preview of a change and for the change itself. */
const termsOf = (change: CheckedChange) => ({
  subscriptionId: change.current.subscription.id,
  itemId: change.current.item.id,
  ...(keepsPrice(change) ? {} : { priceId: change.price.id }),
  quantity: change.seats,
  prorationBehavior: prorationOf(change),
});

/** When the subscription is set to end (seconds), by either of Stripe's two fields; else undefined. */
function endOf({ subscription, item }: CurrentSubscription): number | undefined {
  if (subscription.cancel_at) return subscription.cancel_at;
  return subscription.cancel_at_period_end ? item.current_period_end : undefined;
}

/**
 * What the checked change would cost (`previewChange`), prorated for `prorationDate` (default now)
 * and asked as `applyPlanChange` will ask for the change. What Stripe refuses to compute, or
 * answers without an amount, is the refusal `preview_unavailable`, never an amount of 0.
 */
export async function previewPlanChange(
  change: CheckedChange,
  prorationDate: number | undefined,
  deps: BillingDeps = {},
): Promise<ChangePreview> {
  const stripe = deps.stripe ?? stripeClient();
  const endsAt = endOf(change.current);
  try {
    return await previewChange(
      {
        ...termsOf(change),
        customerId: change.current.customerId,
        trialing: change.current.subscription.status === 'trialing',
        ...(keepsPeriod(change) ? { periodEnd: change.current.item.current_period_end } : {}),
        ...(endsAt === undefined ? {} : { endsAt }),
        ...(prorationDate === undefined ? {} : { prorationDate }),
      },
      { stripe },
    );
  } catch (error) {
    if (prorationRefused(stripe, error)) {
      return refuse({ kind: 'validation', path: 'prorationDate', code: 'invalid_proration_date' });
    }
    if (
      error instanceof ChangePreviewError ||
      error instanceof StripeCurrencyError ||
      error instanceof stripe.errors.StripeError
    ) {
      console.error('billing: a change could not be previewed', scrubError(error));
      return refuse({ kind: 'validation', path: 'subscription', code: 'preview_unavailable' });
    }
    throw error;
  }
}

/**
 * How far from now a change's `prorationDate` may lie, in seconds. The client sends back the second
 * its preview used, a little while ago; Stripe itself takes any second of the current period, so a
 * date near its end would make an increase cost almost nothing, and an early one would make a
 * decrease's credit larger. The window is an hour back (time to read the preview) and five
 * minutes ahead (clocks of different processes).
 */
export const PRORATION_WINDOW = { pastSeconds: 3600, futureSeconds: 300 } as const;

/** True when `prorationDate` (Unix seconds) lies in `PRORATION_WINDOW` around `nowSeconds`. */
export function prorationDateAllowed(
  prorationDate: number,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  return (
    prorationDate >= nowSeconds - PRORATION_WINDOW.pastSeconds &&
    prorationDate <= nowSeconds + PRORATION_WINDOW.futureSeconds
  );
}

/** Intervals per year, to compare a monthly price with a yearly one. */
const PER_YEAR: Record<string, number> = { day: 365, week: 52, month: 12, year: 1 };

/** What a price and quantity come to in a year, in Stripe's units: only to compare two of them. */
export function yearlyAmount(price: Stripe.Price, quantity: number): number {
  const recurring = price.recurring;
  const perYear = recurring ? (PER_YEAR[recurring.interval] ?? 1) / recurring.interval_count : 1;
  return (price.unit_amount ?? 0) * quantity * perYear;
}

/**
 * How Stripe treats the difference: an increase (the new amount above the current one, both a
 * year's worth) is invoiced at once, and so is every change to a price of another interval; a
 * decrease within the same interval is credited on the next invoice. Without the second rule a
 * month to a cheaper year would be charged only when that year is over, because our subscriptions
 * keep their billing date (`previewChange` in ./stripe.ts).
 */
export function prorationOf(change: CheckedChange): ProrationBehavior {
  const before = yearlyAmount(change.current.item.price, change.current.item.quantity ?? 1);
  const after = yearlyAmount(change.price, change.seats);
  return !keepsInterval(change) || after > before ? 'always_invoice' : 'create_prorations';
}

/** A change Stripe made: the plan and seats before and after it, as its audit row holds them. */
export interface AppliedChange {
  before: { planKey: string; seats: number };
  after: { planKey: string; seats: number };
  proration: ProrationBehavior;
  /** False when something else came right after it, so that it is not what applies now. */
  stands: boolean;
}

/** What a change rests on, of a subscription as Stripe has it: another tells that Stripe changed. */
function basisOf(sub: Stripe.Subscription): string {
  const item = seatItem(sub);
  return JSON.stringify([
    sub.status,
    sub.cancel_at,
    sub.cancel_at_period_end,
    item?.id,
    item?.price.id,
    item?.quantity,
    item?.current_period_start,
  ]);
}

/** Whether the subscription is current and has the plan and the seats of the change. */
function stands(sub: Stripe.Subscription, { price, seats }: CheckedChange): boolean {
  const item = seatItem(sub);
  return seated(sub.status) && item?.price.id === price.id && item?.quantity === seats;
}

/** Stripe's code while a request with the same idempotency key is still being answered. */
const KEY_IN_USE = 'idempotency_key_in_use';

/** Something was written since the change was checked; the next request reads all of it afresh. */
const changedMeanwhile = (): never => {
  noteBillingChange();
  return refuse({ kind: 'validation', path: 'subscription', code: 'changed_meanwhile' });
};

/** What a change is made with. */
interface Changing {
  tenantId: string;
  change: CheckedChange;
  stripe: Stripe;
  api: PlatformApi;
  deps: BillingDeps;
}

/** A subscription as Stripe has it, and its token from before Stripe was asked. */
interface Seen {
  sub: Stripe.Subscription;
  token: string;
}

async function look({ change, stripe, api }: Changing): Promise<Seen> {
  const { id } = change.current.subscription;
  const token = await tokenOf(api, id);
  return { sub: await stripe.subscriptions.retrieve(id), token };
}

/** `look`; null when Stripe does not answer. */
async function lookIfAnswered(changing: Changing): Promise<Seen | null> {
  try {
    return await look(changing);
  } catch (error) {
    if (!(error instanceof changing.stripe.errors.StripeError)) throw error;
    console.error('billing: a subscription could not be read', scrubError(error));
    return null;
  }
}

/**
 * Saves the subscription with its seats and its plan, in one step, unless its token is an old one. The
 * price of the change names its plan also when it has no line and Stripe gave its lookup key to a newer
 * price meanwhile. When the price stays, nothing was bought: the plan
 * follows the price (`planOfPrice`), or stays as the platform has it at the save. Named here, a change
 * of seats decided on an older plan would write that plan over a newer one.
 */
const keep = ({ api, deps, tenantId, change }: Changing, { sub, token }: Seen) =>
  keepSubscription(
    api,
    deps,
    tenantId,
    sub,
    token,
    keepsPrice(change) ? undefined : { planKey: change.plan.key, priceId: change.price.id },
  );

/**
 * Whether something changed the subscription since it was `checked`, at Stripe or here; what Stripe
 * has now is then saved. False when Stripe does not answer: nothing says that it changed.
 */
async function movedOn(changing: Changing, checked: Seen): Promise<boolean> {
  const now = await lookIfAnswered(changing);
  if (!now) return false;
  if (basisOf(now.sub) !== basisOf(checked.sub)) {
    await keep(changing, now);
    return true;
  }
  return now.token !== checked.token;
}

/**
 * Asks Stripe for the change. Answers the subscription Stripe then has; null when that is still to be
 * read. Throws the refusal, or the error when it is not known that the change was made.
 */
async function sendChange(
  changing: Changing,
  prorationDate: number,
  token: string,
): Promise<Seen | null> {
  const { change, stripe } = changing;
  const terms = termsOf(change);
  try {
    const sub = await updateSubscription(
      { ...terms, prorationDate, idempotencyKey: `change:${terms.subscriptionId}:${token}` },
      { stripe },
    );
    // The answer of an earlier request with the same terms: Stripe may have moved on since.
    const replayed = sub.lastResponse?.headers['idempotent-replayed'] === 'true';
    return replayed ? null : { sub, token };
  } catch (error) {
    const { errors } = stripe;
    if (!(error instanceof errors.StripeError)) throw error;
    // Another change is being made this moment. The state it was decided on keeps its token.
    if (error.code === KEY_IN_USE) return changedMeanwhile();
    const now = await lookIfAnswered(changing);
    const other = error instanceof errors.StripeIdempotencyError;
    const refused =
      other ||
      error instanceof errors.StripeInvalidRequestError ||
      error instanceof errors.StripeCardError;
    if (!refused) {
      // No answer that says no: whether the change was made is what Stripe has now.
      if (now && stands(now.sub, change)) return now;
      throw error;
    }
    // Refused, so nothing was made. The key is used up: the save gives the next try a new one.
    if (now) await keep(changing, now);
    if (prorationRefused(stripe, error)) {
      return refuse({ kind: 'validation', path: 'prorationDate', code: 'invalid_proration_date' });
    }
    if (other || (now && basisOf(now.sub) !== basisOf(change.current.subscription))) {
      return changedMeanwhile();
    }
    throw error;
  }
}

/** How often a save that lost against another one is made anew, with what Stripe then says. */
const ROUNDS = 5;

/**
 * Brings the platform to what Stripe has after the change was made: `made`, or what Stripe says when
 * that is null or something was written since. Answers whether the change is what applies now.
 */
async function follow(changing: Changing, made: Seen | null): Promise<boolean> {
  let seen = made;
  for (let round = 0; round < ROUNDS; round += 1) {
    seen ??= await lookIfAnswered(changing);
    if (!seen) return false;
    const saved = await keep(changing, seen);
    if (saved !== 'changed') return saved === 'saved' && stands(seen.sub, changing.change);
    seen = null;
  }
  return false;
}

/**
 * The plan the company is on after the change. Where the price stayed and is not one of the plan
 * (`planOfPrice`), the save may have ended on another one than was asked for (`keep`), so the platform is asked.
 * The change is made by then and has to reach the audit: a failure here is logged, not thrown.
 */
async function planAfter({ api, deps, tenantId, change }: Changing): Promise<string> {
  const { price, plan } = change;
  if (!keepsPrice(change)) return plan.key;
  try {
    const of = await planOfPrice(price, { ...deps, platform: api });
    if (of.planKey === plan.key) return plan.key;
    return (await api.tenant_own_plan(tenantId))?.key ?? plan.key;
  } catch (error) {
    console.error('billing: the plan after a change could not be read', scrubError(error));
    return plan.key;
  }
}

/**
 * Makes the checked change (step TUI08S13c). What Stripe has decides: the platform follows it, and
 * nothing Stripe did is undone. In order:
 *  1. The token of the subscription (`tokenOf`: another one after every save and every event), then
 *     the subscription from Stripe. When it is no longer what was checked, it is saved and the change
 *     refused. With the amount due now that the customer has `seen`, so is a change for which Stripe
 *     says another amount for the same second (`amount_changed`), and one to a plan whose price was put
 *     in use or made after that second (`newerThanPreview`: the same code, since the amount due now can be
 *     the same at both prices). When Stripe gives no figures, the
 *     subscription is looked at once more: `changed_meanwhile` when it changed since.
 *  2. The token again: another one means that something was written meanwhile. `changed_meanwhile`, and
 *     Stripe was asked for nothing.
 *  3. Stripe is asked for the change, once. The idempotency key is the token, so of two changes decided
 *     on the same state Stripe makes one: the other is refused, or is the same and gets its answer.
 *  4. Seats and plan are saved in one step, over the token. When an event came first, Stripe is asked
 *     what it has now, and that is saved.
 * From 3 on the change is made, so it is answered here also when another one came right after it
 * (`stands` false): the caller writes the audit row and then says `changed_meanwhile`, which is true
 * then too, for it never says that nothing was changed or charged. If the server dies after 3, the
 * event of the change brings the platform to what Stripe has (./events.ts); a second try meets another
 * amount or the used key, so nothing is charged twice.
 * Tests: test/billing/change-race.test.ts.
 */
export async function applyPlanChange(
  tenantId: string,
  /** The tenant's plan before the change (`platform.tenants.plan_key`). */
  planBefore: string,
  change: CheckedChange,
  prorationDate: number,
  deps: BillingDeps = {},
  /** The amount due now of the preview the customer agreed to; left out by older clients. */
  seen?: Money,
): Promise<AppliedChange> {
  if (!prorationDateAllowed(prorationDate)) {
    return refuse({ kind: 'validation', path: 'prorationDate', code: 'invalid_proration_date' });
  }
  const stripe = deps.stripe ?? stripeClient();
  const api = deps.platform ?? platformApi();
  const changing: Changing = { tenantId, change, stripe, api, deps };
  const checked = await look(changing);
  if (basisOf(checked.sub) !== basisOf(change.current.subscription)) {
    await keep(changing, checked);
    return changedMeanwhile();
  }
  if (seen) {
    // Before Stripe is asked for figures: they would be those of a price the customer was not shown.
    if (newerThanPreview(change, prorationDate)) {
      return refuse({ kind: 'validation', path: 'dueNow', code: 'amount_changed' });
    }
    let dueNow: Money;
    try {
      ({ dueNow } = await previewPlanChange(change, prorationDate, { stripe }));
    } catch (error) {
      // Stripe has no figures for a subscription that ended a moment ago, say: then that is said.
      if (error instanceof PlanChangeError && (await movedOn(changing, checked))) {
        return changedMeanwhile();
      }
      throw error;
    }
    if (dueNow.amount !== seen.amount || dueNow.currency !== seen.currency.toLowerCase()) {
      return refuse({ kind: 'validation', path: 'dueNow', code: 'amount_changed' });
    }
  }
  if ((await tokenOf(api, checked.sub.id)) !== checked.token) return changedMeanwhile();
  const made = await sendChange(changing, prorationDate, checked.token);
  const applies = await follow(changing, made);
  noteBillingChange();
  return {
    before: { planKey: planBefore, seats: change.current.item.quantity ?? 1 },
    after: { planKey: await planAfter(changing), seats: change.seats },
    proration: prorationOf(change),
    stands: applies,
  };
}
