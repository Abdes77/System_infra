// Which price a plan, a signup or a company is shown and charged, and in which mode (track TOF2;
// docs/design/part-42.md 3.2 and 3.3; Q42.210, Q42.211). A price is a line of ours
// (`platform.plan_prices`, migration 4220); a plan of which no line was ever in use is still sold at the
// Stripe price with its lookup key (`priceObjectOf`). Three rules hold in every function here:
// - Who holds a price keeps it: a company that pays, by the price on its subscription; one that never
//   paid, by the line of its signup. Neither is ever answered with the price of now instead.
// - A line of the other mode does not exist for the reader, and once a line of the plan was in use the
//   lookup key is never asked again.
// - A failure is thrown. It is never taken for "no line", which would lead to another price.
import { type PlanPrice, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { StripeCurrencyError, toStripe } from '../adapters/stripe-decimals.ts';
import { localEnvironment } from '../tenant-payments/config.ts';
import { priceObjectOf } from './checkout.ts';
import { priceView } from './sale-price.ts';
import { stripeClient } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export interface BillingMode {
  /** True: real money. A test key and the stand-in are not live. */
  livemode: boolean;
  /** `standin`: tools/stripe-mock, in a local environment without a key. */
  source: 'stripe' | 'standin';
}

/**
 * The mode of the billing key, read as `connectConfig` reads the one of connected accounts. Null in a
 * hosted environment without a key: no plan has a price then, and nothing fails to start.
 */
export function billingMode(env: NodeJS.ProcessEnv = process.env): BillingMode | null {
  const key = env.STRIPE_SECRET_KEY?.trim();
  if (key) return { livemode: !key.includes('_test_'), source: 'stripe' };
  return localEnvironment(env) ? { livemode: false, source: 'standin' } : null;
}

/** A price that was chosen, and where it came from. `held`: a new customer would get another one now. */
export type PriceChoice =
  /** The price on the company's subscription, with our line of it if there is one. */
  | { by: 'subscription'; price: Stripe.Price; line: PlanPrice | null; held: boolean }
  | { by: 'line'; line: PlanPrice; held: boolean }
  /** No line of the plan was ever in use in this mode: the Stripe price with the plan's lookup key. */
  | { by: 'lookup'; planKey: string; held: false };

const apiOf = (deps: BillingDeps) => deps.platform ?? platformApi();

/**
 * The plan a Stripe price is of: our line of it in the price's own mode, else its lookup key, else
 * null. A failure of the database is thrown.
 */
export async function planOfPrice(
  price: Stripe.Price,
  deps: BillingDeps = {},
): Promise<{ planKey: string | null; line: PlanPrice | null }> {
  const line = await apiOf(deps).plan_price_by_stripe(price.id);
  if (line && line.livemode === price.livemode) return { planKey: line.planKey, line };
  return { planKey: price.lookup_key ?? null, line: null };
}

/** The line put in use first; lines of the same moment in the order of their ids. */
const firstUsed = (lines: readonly PlanPrice[]): PlanPrice | undefined =>
  [...lines].sort(
    (a, b) => (a.usedFrom?.getTime() ?? 0) - (b.usedFrom?.getTime() ?? 0) || (a.id < b.id ? -1 : 1),
  )[0];

/**
 * The price a new customer of the plan gets now. No line of this mode was ever in use (one that was
 * only made does not count): the lookup key, as before there were lines. Lines are in use: one in the
 * plan's sale currency (when none is in use in it in this mode, in the currency of the line put in use
 * first), by the month before by the year. Lines were in use and none is now: null, not sold.
 */
export async function salePrice(
  planKey: string,
  deps: BillingDeps = {},
): Promise<PriceChoice | null> {
  const mode = billingMode();
  if (!mode) return null;
  const { everInUse, saleCurrency, prices } = await apiOf(deps).plan_prices_in_use(
    planKey,
    mode.livemode,
  );
  if (!everInUse) return { by: 'lookup', planKey, held: false };
  const currency = prices.some((line) => line.currency === saleCurrency)
    ? saleCurrency
    : firstUsed(prices)?.currency;
  const lines = prices.filter((line) => line.currency === currency);
  const line = lines.find((l) => l.interval === 'month') ?? lines[0];
  return line ? { by: 'line', line, held: false } : null;
}

/**
 * The price an offer names (`trial_offers.price_id`, Q42.303), in use or not. Undefined: the version names
 * none, and the plan's price holds. Null: it names one that cannot be sold here, of another plan or of the
 * other mode: nothing is sold then, never the plan's price instead.
 */
export async function offerPrice(
  planKey: string,
  offerId: string,
  deps: BillingDeps = {},
): Promise<PriceChoice | null | undefined> {
  const line = await apiOf(deps).offer_price(offerId);
  if (!line) return undefined;
  if (line.planKey !== planKey || billingMode()?.livemode !== line.livemode) return null;
  return { by: 'line', line, held: false };
}

/** A line somebody holds, as a choice; `held` when it is not the one of now. */
async function lineHeld(line: PlanPrice, deps: BillingDeps): Promise<PriceChoice> {
  const now = await salePrice(line.planKey, deps);
  return { by: 'line', line, held: !(now?.by === 'line' && now.line.id === line.id) };
}

/**
 * The price a signup stored, in use or not. Null when there is no such line, or it is of another plan
 * or of the other mode: the signup is then not sold, never moved to the price of now.
 */
export async function storedPrice(
  planKey: string,
  priceId: string,
  deps: BillingDeps = {},
): Promise<PriceChoice | null> {
  const mode = billingMode();
  if (!mode) return null;
  const line = await apiOf(deps).plan_price_get(priceId);
  if (!line || line.planKey !== planKey || line.livemode !== mode.livemode) return null;
  return lineHeld(line, deps);
}

/** Whether a new customer of the plan would get another price now than this one. */
async function otherThanNow(
  planKey: string,
  price: Stripe.Price,
  deps: BillingDeps,
): Promise<boolean> {
  const now = await salePrice(planKey, deps);
  if (now?.by === 'lookup') return price.lookup_key !== planKey;
  return !(now?.by === 'line' && now.line.stripePriceId === price.id);
}

/**
 * The price a company is shown and charged for a plan. The first that fits:
 * 1. It has a subscription (`subscribed`: the price on it, as the caller read it; null without one) and
 *    the plan is its own: that price, whatever is in use, archived or without a lookup key. The plan is
 *    its own by the price (`planOfPrice`) or, when that names another one or none, by `tenant_own_plan`.
 * 2. It has none, and the line it holds (given by staff, of its offer or of its signup: migration 4245) is
 *    of this plan: that line, in use or not.
 * 3. The price of now (`salePrice`).
 */
export async function priceFor(
  ask: { tenantId: string; planKey: string; subscribed: Stripe.Price | null },
  deps: BillingDeps = {},
): Promise<PriceChoice | null> {
  const mode = billingMode();
  if (!mode) return null;
  const api = apiOf(deps);
  const { tenantId, planKey, subscribed } = ask;
  if (subscribed) {
    const of = await planOfPrice(subscribed, deps);
    if (of.planKey === planKey || (await api.tenant_own_plan(tenantId))?.key === planKey) {
      const held = await otherThanNow(planKey, subscribed, deps);
      return { by: 'subscription', price: subscribed, line: of.line, held };
    }
  } else {
    const line = await api.tenant_held_price(tenantId, mode.livemode);
    if (line?.planKey === planKey) return lineHeld(line, deps);
  }
  return salePrice(planKey, deps);
}

/** A price as a page shows it. */
export interface ShownPrice {
  /** Per user and interval, in the minor units of `@erp/money`. */
  unitAmount: number;
  /** In small letters, as Stripe writes it and every answer to a client has it. */
  currency: string;
  interval: 'month' | 'year';
  /** `unspecified`: only a price without a line, whose tax nobody set. */
  tax: 'exclusive' | 'inclusive' | 'unspecified';
  /** `unitAmount` is rounded up, so no total is said (`priceView`); never of a line, which is exact. */
  rounded?: true;
  /** Who sells; null for a price without a line. */
  seller: { key: string; name: string } | null;
}

const sellerOf = (line: PlanPrice | null): ShownPrice['seller'] =>
  line && { key: line.seller, name: line.sellerName };

const TAXES = ['exclusive', 'inclusive'] as const;
const taxOf = (price: Stripe.Price): ShownPrice['tax'] =>
  TAXES.find((tax) => tax === price.tax_behavior) ?? 'unspecified';

/**
 * What a page says of a price; null when there is none or it cannot be said (`priceView`). A line is
 * shown from the line alone, without a request. What is on a subscription is shown as it is charged:
 * from that price. A plan without lines is asked for as before (`priceObjectOf`, kept five minutes).
 * Lines hold their currency in capitals: this is the one place that turns it into small letters.
 */
export async function shownPrice(
  choice: PriceChoice | null,
  deps: BillingDeps = {},
): Promise<ShownPrice | null> {
  if (!choice) return null;
  if (choice.by === 'line') {
    const { line } = choice;
    return {
      unitAmount: line.amountMinor,
      currency: line.currency.toLowerCase(),
      interval: line.interval,
      tax: line.tax,
      seller: sellerOf(line),
    };
  }
  const subscribed = choice.by === 'subscription';
  const price = subscribed
    ? choice.price
    : await priceObjectOf(deps.stripe ?? stripeClient(), choice.planKey);
  const line = subscribed ? choice.line : null;
  const name = subscribed ? (line?.planKey ?? choice.price.id) : choice.planKey;
  const view = priceView(name, price);
  return price && view && { ...view, tax: taxOf(price), seller: sellerOf(line) };
}

/** How long a page is told "no price" from memory: it asks every few seconds. A sale always asks anew. */
const NONE_TTL_MS = 30_000;
const nones = new WeakMap<Stripe, Map<string, number>>();

/**
 * `shownPrice`, and whether there is no price at all: none was chosen, or none has the plan's lookup key. A
 * price that only cannot be said per user (`priceView`) is not none. Asks the payment service once; its
 * error is thrown.
 */
export async function shownOrNone(
  choice: PriceChoice | null,
  deps: BillingDeps = {},
): Promise<{ price: ShownPrice | null; none: boolean }> {
  if (!choice) return { price: null, none: true };
  if (choice.by !== 'lookup') return { price: await shownPrice(choice, deps), none: false };
  const stripe = deps.stripe ?? stripeClient();
  const known = nones.get(stripe) ?? new Map<string, number>();
  nones.set(stripe, known);
  const since = known.get(choice.planKey);
  if (since !== undefined && Date.now() - since < NONE_TTL_MS) return { price: null, none: true };
  if ((await priceObjectOf(stripe, choice.planKey)) === null) {
    known.set(choice.planKey, Date.now());
    return { price: null, none: true };
  }
  // Kept by `priceObjectOf` now: no second question.
  return { price: await shownPrice(choice, { ...deps, stripe }), none: false };
}

/** The line's amount in Stripe's units; NaN, which equals nothing, in a currency Stripe does not have. */
function stripeAmountOf(line: PlanPrice): number {
  try {
    return toStripe(line.amountMinor, line.currency);
  } catch (error) {
    if (error instanceof StripeCurrencyError) return Number.NaN;
    throw error;
  }
}

/**
 * Whether the price can be paid in another currency than its own. Stripe lists the currencies of a price
 * only when asked (`expand: ['currency_options']`, as `readLine` does); its own may be among them.
 */
const otherCurrencies = (price: Stripe.Price): boolean =>
  Object.keys(price.currency_options ?? {}).some(
    (code) => code.toLowerCase() !== price.currency.toLowerCase(),
  );

/**
 * Whether a Stripe price is what our line says: active, of the same mode, and the same amount (exactly,
 * in Stripe's units), currency and tax, per user and for one month or year. A price by use, or one that
 * divides the number of users (`transform_quantity`), is another amount per user. One that also has an
 * amount in another currency (`currency_options`) can be paid in that one, at an amount no line says.
 */
export function compareWithLine(
  line: PlanPrice,
  price: Stripe.Price,
): 'ok' | 'archived' | 'differs' {
  if (!price.active) return 'archived';
  const { recurring } = price;
  const same =
    price.livemode === line.livemode &&
    price.currency.toUpperCase() === line.currency &&
    price.unit_amount === stripeAmountOf(line) &&
    !otherCurrencies(price) &&
    !price.transform_quantity &&
    recurring?.interval === line.interval &&
    recurring.interval_count === 1 &&
    recurring.usage_type !== 'metered' &&
    price.tax_behavior === line.tax;
  return same ? 'ok' : 'differs';
}

/** What came of the check; `not_answered` says nothing about the price. */
export type LineCheck = 'ok' | 'archived' | 'differs' | 'missing' | 'not_answered';

type Read =
  | { check: 'ok' | 'archived' | 'differs'; price: Stripe.Price }
  | { check: 'missing' | 'not_answered'; price: null };

/**
 * The Stripe price of a line, read afresh, with its amounts in other currencies, and compared. Only
 * Stripe's own "no such price" is `missing`:
 * any other failure is thrown. The key of this process can say nothing of a line of the other mode (it
 * would answer "no such price"), so none is asked for: `not_answered`.
 */
async function readLine(line: PlanPrice, deps: BillingDeps): Promise<Read> {
  if (billingMode()?.livemode !== line.livemode) return { check: 'not_answered', price: null };
  if (!line.stripePriceId) return { check: 'missing', price: null };
  const stripe = deps.stripe ?? stripeClient();
  try {
    const price = await stripe.prices.retrieve(line.stripePriceId, {
      expand: ['currency_options'],
    });
    return { check: compareWithLine(line, price), price };
  } catch (error) {
    if (error instanceof stripe.errors.StripeError && error.code === 'resource_missing') {
      return { check: 'missing', price: null };
    }
    throw error;
  }
}

/** The check for a page of staff: it raises no alert, and a Stripe that fails is `not_answered`. */
export async function checkLine(line: PlanPrice, deps: BillingDeps = {}): Promise<LineCheck> {
  const stripe = deps.stripe ?? stripeClient();
  try {
    return (await readLine(line, { ...deps, stripe })).check;
  } catch (error) {
    if (error instanceof stripe.errors.StripeError) return 'not_answered';
    throw error;
  }
}

/**
 * The Stripe price to charge, read at this moment; null: nothing is sold. The price of a line that is
 * archived, gone or not what the line says is refused, and staff get the alert `billing_price_differs`
 * (one open per line). When Stripe does not answer, its error is thrown and no alert is raised. The
 * price on a subscription is charged as it is.
 */
export async function chargedPrice(
  choice: PriceChoice | null,
  deps: BillingDeps = {},
): Promise<Stripe.Price | null> {
  if (!choice) return null;
  if (choice.by === 'subscription') return choice.price;
  if (choice.by === 'lookup') {
    return priceObjectOf(deps.stripe ?? stripeClient(), choice.planKey, { fresh: true });
  }
  const { check, price } = await readLine(choice.line, deps);
  if (check === 'ok') return price;
  if (check !== 'not_answered') await apiOf(deps).billing_price_differs(choice.line.id, check);
  return null;
}
