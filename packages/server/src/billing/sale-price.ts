// The price a plan is sold at, as it is said to a visitor before they confirm: `signup.terms` shows
// it, `signup.start` compares it with what was seen and stores the line it came from (Q42.206). Which
// price it is, is decided in ./prices.ts.
import type { PlanPrice } from '@erp/db';
import { fromStripe, StripeCurrencyError } from '../adapters/stripe-decimals.ts';
import type { priceObjectOf } from './checkout.ts';
import { chargedPrice, type PriceChoice, salePrice } from './prices.ts';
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
}

const INTERVALS = ['month', 'year'] as const;
const TAX_SAID = ['exclusive', 'inclusive'] as const;

/**
 * The price of a plan as `billing.plans` gives it, in the minor units of `@erp/money`; null
 * without a monthly or yearly price, or in a currency of which the amount cannot be said (logged
 * with the plan's key, so staff can tell it from a plan without a price).
 */
export function priceView(
  planKey: string,
  price: Awaited<ReturnType<typeof priceObjectOf>>,
): { unitAmount: number; currency: string; interval: 'month' | 'year' } | null {
  const recurring = price?.recurring;
  if (!price || price.unit_amount === null || !recurring || recurring.interval_count !== 1) {
    return null;
  }
  const interval = INTERVALS.find((i) => i === recurring.interval);
  if (!interval) return null;
  try {
    const unitAmount = fromStripe(price.unit_amount, price.currency, 'up');
    return { unitAmount, currency: price.currency, interval };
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
}

/** What is said of a line, from the line alone: no request. */
export const priceOfLine = (line: PlanPrice): SalePrice => ({
  amount: line.amountMinor,
  currency: line.currency.toLowerCase(),
  interval: line.interval,
  tax: line.tax,
});

/**
 * The price a new customer of the plan gets now, read once and checked at Stripe as before every sale
 * (`chargedPrice`). An error of the payment service is thrown (`isPriceAway`).
 */
export async function saleOf(planKey: string, deps: BillingDeps = {}): Promise<Sale> {
  const choice = await salePrice(planKey, deps);
  const charged = await chargedPrice(choice, deps);
  if (!choice || !charged) return { choice: null, price: null };
  if (choice.by === 'line') return { choice, price: priceOfLine(choice.line) };
  const view = priceView(planKey, charged);
  if (!view) return { choice, price: null };
  const tax = TAX_SAID.find((said) => said === charged.tax_behavior) ?? 'unspecified';
  const { unitAmount, currency, interval } = view;
  return { choice, price: { amount: unitAmount, currency, interval, tax } };
}

/**
 * As `saleOf`, without a request to the payment service: a line is known here. The price of a plan sold
 * by its lookup key is not, and is null.
 */
export async function saleUnasked(planKey: string, deps: BillingDeps = {}): Promise<Sale> {
  const choice = await salePrice(planKey, deps);
  return { choice, price: choice?.by === 'line' ? priceOfLine(choice.line) : null };
}

/** The price of `saleOf` alone: per user, minor units; null when the plan has none that can be said. */
export async function salePriceOf(planKey: string): Promise<SalePrice | null> {
  return (await saleOf(planKey)).price;
}

/** Whether an error of `saleOf` says that the price cannot be read now: no answer, or a failure. */
export function isPriceAway(error: unknown): boolean {
  return error instanceof stripeClient().errors.StripeError;
}
