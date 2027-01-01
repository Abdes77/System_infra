// The price a plan is sold at, as it is said to a visitor before they confirm: `signup.terms` shows
// it, `signup.start` compares it with what was seen and stores the line it came from (Q42.206). Which
// price it is, is decided in ./prices.ts.
import type { PlanPrice } from '@erp/db';
import { fromStripe, StripeCurrencyError, toStripe } from '../adapters/stripe-decimals.ts';
import type { priceObjectOf } from './checkout.ts';
import { chargedPrice, offerPrice, type PriceChoice, salePrice } from './prices.ts';
import { stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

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

/** A price per user as a page says it. */
export interface PriceView {
  unitAmount: number;
  currency: string;
  interval: 'month' | 'year';
  /**
   * `unitAmount` is rounded up: Stripe charges a part of our smallest unit (2990.50 HUF). It is then the
   * amount of no number of users, so no total is said: the payment page shows what is charged.
   */
  rounded?: true;
}

const INTERVALS = ['month', 'year'] as const;
const TAX_SAID = ['exclusive', 'inclusive'] as const;

/**
 * The price of a plan as `billing.plans` gives it, in the minor units of `@erp/money`; null
 * without a monthly or yearly price, for one that divides the number of users (`transform_quantity`: no
 * amount per user is true), or in a currency of which the amount cannot be said (logged
 * with the plan's key, so staff can tell it from a plan without a price).
 */
export function priceView(
  planKey: string,
  price: Awaited<ReturnType<typeof priceObjectOf>>,
): PriceView | null {
  const recurring = price?.recurring;
  if (!price || price.unit_amount === null || !recurring || recurring.interval_count !== 1) {
    return null;
  }
  if (price.transform_quantity) return null;
  const interval = INTERVALS.find((i) => i === recurring.interval);
  if (!interval) return null;
  try {
    const unitAmount = fromStripe(price.unit_amount, price.currency, 'up');
    const exact = toStripe(unitAmount, price.currency) === price.unit_amount;
    return { unitAmount, currency: price.currency, interval, ...(exact ? {} : { rounded: true }) };
  } catch (error) {
    if (!(error instanceof StripeCurrencyError)) throw error;
    console.error(`billing: the plan ${planKey} is shown without a price: ${error.message}`);
    return null;
  }
}

/** What a plan is sold at, and as what: one answer, so that the price compared is the price stored. */
export interface Sale {
  /** Null: nothing is sold (no price, or the one at Stripe is not what our line says). */
  choice: PriceChoice | null;
  /** Null also for a price by lookup key that cannot be said (`priceView`) or was not asked for. */
  price: SalePrice | null;
  /** The offer whose own price this is; absent: the plan's. */
  ofOffer?: string;
}

/** The choice for a plan, and with an offer that names a price: that one, or nothing (`offerPrice`). */
async function choiceOf(
  planKey: string,
  offerId: string | undefined,
  deps: BillingDeps,
): Promise<{ choice: PriceChoice | null; of: Pick<Sale, 'ofOffer'> }> {
  const own = offerId === undefined ? undefined : await offerPrice(planKey, offerId, deps);
  if (own === undefined || offerId === undefined) {
    return { choice: await salePrice(planKey, deps), of: {} };
  }
  return { choice: own, of: { ofOffer: offerId } };
}

/** What is said of a line, from the line alone: no request. */
export const priceOfLine = (line: PlanPrice): SalePrice => ({
  amount: line.amountMinor,
  currency: line.currency.toLowerCase(),
  interval: line.interval,
  tax: line.tax,
});

/**
 * The price a new customer of the plan gets now, by this offer when one is named, read once and checked at Stripe as before every sale
 * (`chargedPrice`). An error of the payment service is thrown (`isPriceAway`).
 */
export async function saleOf(
  planKey: string,
  offerId?: string,
  deps: BillingDeps = {},
): Promise<Sale> {
  const { choice, of } = await choiceOf(planKey, offerId, deps);
  const charged = await chargedPrice(choice, deps);
  if (!choice || !charged) return { choice: null, price: null, ...of };
  if (choice.by === 'line') return { choice, price: priceOfLine(choice.line), ...of };
  const view = priceView(planKey, charged);
  if (!view) return { choice, price: null };
  const tax = TAX_SAID.find((said) => said === charged.tax_behavior) ?? 'unspecified';
  const { unitAmount, ...rest } = view;
  return { choice, price: { amount: unitAmount, ...rest, tax } };
}

/**
 * As `saleOf`, without a request to the payment service: a line is known here. The price of a plan sold
 * by its lookup key is not, and is null.
 */
export async function saleUnasked(
  planKey: string,
  offerId?: string,
  deps: BillingDeps = {},
): Promise<Sale> {
  const { choice, of } = await choiceOf(planKey, offerId, deps);
  return { choice, price: choice?.by === 'line' ? priceOfLine(choice.line) : null, ...of };
}

/** The price of `saleOf` alone: per user, minor units; null when the plan has none that can be said. */
export async function salePriceOf(planKey: string): Promise<SalePrice | null> {
  return (await saleOf(planKey)).price;
}

/** Whether an error of `saleOf` says that the price cannot be read now: no answer, or a failure. */
export function isPriceAway(error: unknown): boolean {
  return error instanceof stripeClient().errors.StripeError;
}
