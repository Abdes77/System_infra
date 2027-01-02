// Which price line a new customer of a plan gets, by an offer or without one, and what is said of it
// (docs/design/part-42.md 3.2 and 3.3; Q42.210, Q42.303). The mode of the prices is handed in: `livemode`
// true is real money, null is no mode at all, and then no plan has a price. Whether a line can be charged at
// this moment is asked in ../billing/prices.ts (`chargedPrice`).
import type { PlanPrice, PlanPricesInUse, PlatformApi } from '@erp/db';

/** What a new customer is sold at. `held`: a new customer would get another one now. */
export type SaleChoice =
  | { by: 'line'; line: PlanPrice; held: boolean }
  /** No line of the plan was ever in use in this mode: the Stripe price with the plan's lookup key. */
  | { by: 'lookup'; planKey: string; held: false };

export type SaleTax = 'exclusive' | 'inclusive' | 'unspecified';
export interface SalePrice {
  amount: number;
  /** Lower case, as in `billing.plans`. */
  currency: string;
  interval: 'month' | 'year';
  /** Whether `amount` holds the tax; `unspecified`: the price does not say. */
  tax: SaleTax;
  /** As `PriceView.rounded`. */
  rounded?: true;
}

/** What a plan is sold at, and as what: one answer, so that the price compared is the price stored. */
export interface PricedSale {
  /** Null: nothing is sold (no price, or the one at Stripe is not what our line says). */
  choice: SaleChoice | null;
  /** Null also for a price by lookup key that cannot be said (`priceView`) or was not asked for. */
  price: SalePrice | null;
  /** The offer whose own price this is; absent: the plan's. */
  ofOffer?: string;
}

/** What is said of a line, from the line alone: no request. */
export const priceOfLine = (line: PlanPrice): SalePrice => ({
  amount: line.amountMinor,
  currency: line.currency.toLowerCase(),
  interval: line.interval,
  tax: line.tax,
});

/** The line put in use first; lines of the same moment in the order of their ids. */
const firstUsed = (lines: readonly PlanPrice[]): PlanPrice | undefined =>
  [...lines].sort(
    (a, b) => (a.usedFrom?.getTime() ?? 0) - (b.usedFrom?.getTime() ?? 0) || (a.id < b.id ? -1 : 1),
  )[0];

/**
 * The price a new customer of the plan gets, of what `plan_prices_in_use` answered for one mode. No line of
 * this mode was ever in use (one that was only made does not count): the lookup key, as before there were
 * lines. Lines are in use: one in the plan's sale currency (when none is in use in it in this mode, in the
 * currency of the line put in use first), by the month before by the year. Lines were in use and none is
 * now: null, not sold.
 */
export function choiceAmong(
  planKey: string,
  { everInUse, saleCurrency, prices }: PlanPricesInUse,
): SaleChoice | null {
  if (!everInUse) return { by: 'lookup', planKey, held: false };
  const currency = prices.some((line) => line.currency === saleCurrency)
    ? saleCurrency
    : firstUsed(prices)?.currency;
  const lines = prices.filter((line) => line.currency === currency);
  const line = lines.find((l) => l.interval === 'month') ?? lines[0];
  return line ? { by: 'line', line, held: false } : null;
}

/**
 * What `offer_price` answered, for this plan and mode. Undefined: the offer names no price, and the plan's
 * holds. Null: it names one that cannot be sold here, of another plan or of the other mode: nothing is sold
 * then, never the plan's price instead.
 */
export function lineOfOffer(
  line: PlanPrice | null,
  planKey: string,
  livemode: boolean | null,
): SaleChoice | null | undefined {
  if (!line) return undefined;
  if (line.planKey !== planKey || livemode !== line.livemode) return null;
  return { by: 'line', line, held: false };
}

/** The price a new customer of the plan gets now (`choiceAmong`). */
export async function planPrice(
  api: Pick<PlatformApi, 'plan_prices_in_use'>,
  planKey: string,
  livemode: boolean | null,
): Promise<SaleChoice | null> {
  if (livemode === null) return null;
  return choiceAmong(planKey, await api.plan_prices_in_use(planKey, livemode));
}

/** The price an offer names (`trial_offers.price_id`, Q42.303), in use or not (`lineOfOffer`). */
export async function offerPrice(
  api: Pick<PlatformApi, 'offer_price'>,
  planKey: string,
  offerId: string,
  livemode: boolean | null,
): Promise<SaleChoice | null | undefined> {
  return lineOfOffer(await api.offer_price(offerId), planKey, livemode);
}

/** The choice for a plan, and with an offer that names a price: that one, or nothing (`offerPrice`). */
export async function choiceOf(
  api: Pick<PlatformApi, 'offer_price' | 'plan_prices_in_use'>,
  planKey: string,
  offerId: string | undefined,
  livemode: boolean | null,
): Promise<{ choice: SaleChoice | null; of: Pick<PricedSale, 'ofOffer'> }> {
  const own = offerId === undefined ? undefined : await offerPrice(api, planKey, offerId, livemode);
  if (own === undefined || offerId === undefined) {
    return { choice: await planPrice(api, planKey, livemode), of: {} };
  }
  return { choice: own, of: { ofOffer: offerId } };
}
