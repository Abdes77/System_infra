// Plan and seat changes of the billing user (docs/design/part-06.md 2.16 and 4.3). The
// subscription is always the tenant's own: the server finds it from the tenant's Stripe customer
// and keeps only one whose row in `auth.subscription` belongs to that tenant, so no caller can name
// another. The checks of a change, in the design's order: a current subscription, a public and
// active plan, seats within the plan's bounds, seats not below the members in use. The preview and
// the change are the Stripe calls of ./stripe.ts; after the change the tenant's plan follows.
import type { BillingChangeRefusal } from '@erp/api-contract';
import { type PlatformApi, type PublicPlan, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { scrubError } from '../adapters/scrub.ts';
import { StripeCurrencyError } from '../adapters/stripe-decimals.ts';
import { priceObjectOf } from './checkout.ts';
import { subscriptionFields } from './events.ts';
import { noteBillingChange } from './grace.ts';
import {
  customerOfTenant,
  findSubscription,
  SEATED_STATUSES,
  saveSubscription,
  subscriptionSeats,
} from './store.ts';
import {
  type ChangePreview,
  ChangePreviewError,
  type Money,
  type ProrationBehavior,
  previewChange,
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

/** The tenant's current subscription at Stripe, with its one item and its customer. */
export interface CurrentSubscription {
  subscription: Stripe.Subscription;
  item: Stripe.SubscriptionItem;
  customerId: string;
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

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
    .filter((sub) => seated(sub.status) && sub.items.data.length > 0)
    .sort(
      (a, b) =>
        (b.items.data[0]?.current_period_start ?? 0) - (a.items.data[0]?.current_period_start ?? 0),
    );
  for (const subscription of live) {
    if (idOf(subscription.customer) !== customerId) continue;
    const row = await findSubscription(subscription.id, deps.db);
    const item = subscription.items.data[0];
    if (row?.tenantId === tenantId && item) return { subscription, item, customerId };
  }
  return null;
}

/** What a checked change will do: the subscription, the plan and its price in the same currency, the seats. */
export interface CheckedChange {
  current: CurrentSubscription;
  plan: PublicPlan;
  price: Stripe.Price;
  seats: number;
}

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

/** Runs the checks of a change in the design's order; throws `PlanChangeError` on the first refusal. */
export async function checkPlanChange(
  request: PlanChangeRequest,
  deps: BillingDeps = {},
): Promise<CheckedChange> {
  const current = await currentSubscription(request.tenantId, deps);
  if (!current) {
    return refuse({ kind: 'validation', path: 'subscription', code: 'no_subscription' });
  }
  const api: PlatformApi = deps.platform ?? platformApi();
  const plan = (await api.plans_public()).find((p) => p.key === request.planKey);
  if (!plan) return refuse({ kind: 'validation', path: 'planKey', code: 'plan_not_available' });
  const { seats } = request;
  if (seats < plan.seatMin || (plan.seatMax !== null && seats > plan.seatMax)) {
    return refuse({ kind: 'validation', path: 'seats', code: 'seats_out_of_range' });
  }
  const used = await request.seatsInUse();
  if (seats < used) return refuse({ kind: 'seat_limit', used, limit: seats });
  const price = await priceObjectOf(deps.stripe ?? stripeClient(), plan.key);
  if (!price) return refuse({ kind: 'validation', path: 'planKey', code: 'no_price' });
  // For this subscription the plan cannot be chosen; amounts of two currencies are never compared.
  if (!sameCurrency(price, current.item.price)) {
    return refuse({ kind: 'validation', path: 'planKey', code: 'plan_not_available' });
  }
  return { current, plan, price, seats };
}

/** True when Stripe refused the request for its `proration_date`. */
function prorationRefused(stripe: Stripe, error: unknown): boolean {
  return (
    error instanceof stripe.errors.StripeInvalidRequestError &&
    String(error.param ?? '').includes('proration_date')
  );
}

/** True when the new price is charged as often as the old one. */
function sameInterval({ current, price }: CheckedChange): boolean {
  const [before, after] = [current.item.price.recurring, price.recurring];
  return before?.interval === after?.interval && before?.interval_count === after?.interval_count;
}

/** True when the change keeps the current billing period; the end of a trial always stays. */
const keepsPeriod = (change: CheckedChange): boolean =>
  change.current.subscription.status === 'trialing' || sameInterval(change);

/** What Stripe is asked for: the same for the preview of a change and for the change itself. */
const termsOf = (change: CheckedChange) => ({
  subscriptionId: change.current.subscription.id,
  itemId: change.current.item.id,
  priceId: change.price.id,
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
  return !sameInterval(change) || after > before ? 'always_invoice' : 'create_prorations';
}

/** The plan and seats before and after a change, as its audit row holds them. */
export interface AppliedChange {
  before: { planKey: string; seats: number };
  after: { planKey: string; seats: number };
  proration: ProrationBehavior;
}

/**
 * Refuses a `prorationDate` outside `PRORATION_WINDOW` and, given the amount due now that the
 * customer has `seen`, a change for which Stripe says another amount for the same second
 * (`amount_changed`). Then it makes the checked change at Stripe (`updateSubscription`), writes the
 * subscription's new seats (`saveSubscription`), sets the tenant's plan (`tenant_set_plan`) and
 * drops this process's cached tenant states (`noteBillingChange`), so the new plan's features act
 * on the next request.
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
  if (seen) {
    const { dueNow } = await previewPlanChange(change, prorationDate, { stripe });
    if (dueNow.amount !== seen.amount || dueNow.currency !== seen.currency.toLowerCase()) {
      return refuse({ kind: 'validation', path: 'dueNow', code: 'amount_changed' });
    }
  }
  const terms = termsOf(change);
  let updated: Stripe.Subscription;
  try {
    updated = await updateSubscription({ ...terms, prorationDate }, { stripe });
  } catch (error) {
    if (prorationRefused(stripe, error)) {
      return refuse({ kind: 'validation', path: 'prorationDate', code: 'invalid_proration_date' });
    }
    throw error;
  }
  await saveSubscription(tenantId, change.plan.key, subscriptionFields(updated), deps.db);
  await (deps.platform ?? platformApi()).tenant_set_plan(tenantId, change.plan.key);
  noteBillingChange();
  return {
    before: { planKey: planBefore, seats: change.current.item.quantity ?? 1 },
    after: { planKey: change.plan.key, seats: change.seats },
    proration: terms.prorationBehavior,
  };
}
