// The price a plan is sold at, as it is said to a visitor before they confirm: `signup.terms` shows
// it and `signup.start` compares it with what was seen. No Stripe type, price id or lookup key leaves
// `salePriceOf`: where the price comes from is this file's business alone.
import { fromStripe, StripeCurrencyError } from '../adapters/stripe-decimals.ts';
import { priceObjectOf } from './checkout.ts';
import { stripeClient } from './stripe.ts';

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

/**
 * Per user, minor units; null when the plan has no price that can be said. Always read fresh; an
 * error of the payment service is thrown (`isPriceAway`).
 */
export async function salePriceOf(planKey: string): Promise<SalePrice | null> {
  const price = await priceObjectOf(stripeClient(), planKey, { fresh: true });
  const view = priceView(planKey, price);
  if (!view) return null;
  return {
    amount: view.unitAmount,
    currency: view.currency,
    interval: view.interval,
    tax: TAX_SAID.find((tax) => tax === price?.tax_behavior) ?? 'unspecified',
  };
}

/** Whether an error of `salePriceOf` says that the price cannot be read now: no answer, or a failure. */
export function isPriceAway(error: unknown): boolean {
  return error instanceof stripeClient().errors.StripeError;
}
