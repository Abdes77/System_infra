// Making a price of a plan: our line and the price at Stripe (TOF2S03b; docs/design/part-42.md 3.3;
// Q42.204, Q42.205). The two have no common transaction, so every part can be done again:
//   - the line comes first and alone; its id is what the Stripe price carries (`planPriceId`);
//   - before a price is made, every price that could be this line's is looked through (Stripe forgets
//     an idempotency key after a day), and the key `price:<line id>` stops two at the same moment;
//   - the line gets the Stripe id last, and only of a price that says what the line says.
// So a line has one Stripe price at most, wherever a try stopped. No transaction is open while Stripe
// is asked. Nothing here puts a price in use.
import { type AuthDb, type PlanPrice, platformApiIn, type SqlRunner } from '@erp/db';
import {
  billingMode,
  compareWithLine,
  type StripeClient,
  StripeCurrencyError,
  stripeIdOf,
  toStripe,
} from '@erp/server';

export interface PriceToMake {
  /** The line's id, from `newId()`; the same id again is the same price. */
  id: string;
  planKey: string;
  /** Three capital letters. */
  currency: string;
  /** Per user and interval, in the minor units of `@erp/money`. */
  amountMinor: number;
  interval: 'month' | 'year';
  tax: 'exclusive' | 'inclusive';
}

export interface WriteLine {
  staffId: string;
  /**
   * In the transaction that ends the work, once for each request that ends well. `repeated`: the line
   * was finished before. A throw undoes that transaction.
   */
  written?(tx: SqlRunner, line: PlanPrice, repeated: boolean): Promise<void>;
}

/**
 * - `price_exists`: the id is that of a line with other content, or the Stripe price is another line's.
 * - `price_differs`: the Stripe price is not what the line says; the line cannot be put in use.
 * - `currency_not_supported`: Stripe has no such currency, or no exact form of the amount in it.
 * - `payments_not_set_up`: hosted without a billing key.
 * - `taken_over`, `no_price`, `seen_differs`, `tax_unspecified`: of `adoptPrice` only.
 */
export type PriceErrorCode =
  | 'price_exists'
  | 'price_differs'
  | 'unknown_plan'
  | 'currency_not_supported'
  | 'payments_not_set_up'
  | 'taken_over'
  | 'no_price'
  | 'seen_differs'
  | 'tax_unspecified';

export class PriceError extends Error {
  readonly code: PriceErrorCode;
  constructor(code: PriceErrorCode) {
    super(`prices: ${code}`);
    this.name = 'PriceError';
    this.code = code;
  }
}

/**
 * Who sells at a line: a line that is there keeps its seller; a new one gets the one active seller of
 * `platform.sellers`. With none or several there is no choosing, and nothing is written: the rule for
 * which of several sells comes with the second one (docs/design/part-42.md section 10).
 */
const SELLER_OF = `select coalesce(
    (select seller from platform.plan_prices where id = $1::uuid),
    (select min(key) from platform.sellers where active having count(*) = 1)) as seller`;

async function sellerOf(tx: SqlRunner, lineId: string): Promise<string> {
  const [row] = await tx.query<{ seller: string | null }>(SELLER_OF, [lineId]);
  if (!row?.seller) throw new Error('prices: there is not exactly one active seller');
  return row.seller;
}
/** The most Stripe gives in one page of a list. */
const PAGE = 100;

/** Whether the key of this process is of live mode; refused where there is none. */
export function modeNow(): boolean {
  const mode = billingMode();
  if (!mode) throw new PriceError('payments_not_set_up');
  return mode.livemode;
}

/** The plan's name; with `lock`, its row stays locked until the transaction ends. */
export async function planNamed(tx: SqlRunner, planKey: string, lock = false): Promise<string> {
  const [plan] = await tx.query<{ name: string }>(
    `select name from platform.plans where key = $1::text ${lock ? 'for no key update' : ''}`,
    [planKey],
  );
  if (!plan) throw new PriceError('unknown_plan');
  return plan.name;
}

/** Runs a function of migration 4220 that answers PRICE_EXISTS, then reads the line it was about. */
async function lineAfter(
  tx: SqlRunner,
  id: string,
  text: string,
  params: unknown[],
): Promise<PlanPrice> {
  try {
    await tx.query(text, params);
  } catch (error) {
    if (error instanceof Error && error.message === 'PRICE_EXISTS') {
      throw new PriceError('price_exists');
    }
    throw error;
  }
  const line = await platformApiIn(tx).plan_price_get(id);
  if (!line) throw new Error(`prices: the line ${id} is not there`);
  return line;
}

/** The line, written now or before; `createdBy` null: taken over from Stripe. */
export const addLine = async (
  tx: SqlRunner,
  price: PriceToMake,
  livemode: boolean,
  createdBy: string | null,
): Promise<PlanPrice> =>
  lineAfter(
    tx,
    price.id,
    `select id from platform_api.plan_price_add(
       $1::uuid, $2::text, $3::text, $4::bool, $5::text, $6::int8, $7::text, $8::text, $9::uuid)`,
    [
      price.id,
      price.planKey,
      await sellerOf(tx, price.id),
      livemode,
      price.currency,
      price.amountMinor,
      price.interval,
      price.tax,
      createdBy,
    ],
  );

/** Gives the line its Stripe price, for good. */
export const readyLine = (tx: SqlRunner, id: string, stripePriceId: string): Promise<PlanPrice> =>
  lineAfter(tx, id, 'select id from platform_api.plan_price_ready($1::uuid, $2::text)', [
    id,
    stripePriceId,
  ]);

/** A Stripe price, as the comparison takes it (this package has no `stripe` dependency). */
export type StripePrice = Parameters<typeof compareWithLine>[1];

/** Stripe leaves the amounts in other currencies out unless they are asked for. */
const WITH_CURRENCIES = { expand: ['currency_options'] };

const isCode = (stripe: StripeClient, error: unknown, code: string): boolean =>
  error instanceof stripe.errors.StripeError && error.code === code;

/** The price as it is now, with all its currencies; null when Stripe says there is none. */
export async function readPrice(stripe: StripeClient, id: string): Promise<StripePrice | null> {
  try {
    return await stripe.prices.retrieve(id, WITH_CURRENCIES);
  } catch (error) {
    if (isCode(stripe, error, 'resource_missing')) return null;
    throw error;
  }
}

/** The product of a plan's own, made with its first price. */
const ownProduct = (planKey: string): string => `erp_plan_${planKey}`;

interface Before {
  /** The price that carries the line's id. */
  priceId: string | null;
  /** The product of the plan's newest line with a Stripe price; null without one. */
  product: string | null;
}

/**
 * Looks for the price a try before this one made: through all prices, archived ones too, of the plan's
 * own product and of the product of every line of the plan (`priceIds`, newest first). Each try took
 * its product from these, and no line is ever removed, so a price that was made is on one of them.
 */
async function madeBefore(
  stripe: StripeClient,
  line: PlanPrice,
  priceIds: readonly string[],
): Promise<Before> {
  const productOf = new Map<string, string>();
  const looked = new Set<string>();

  async function on(product: string): Promise<string | null> {
    if (looked.has(product)) return null;
    looked.add(product);
    let after: string | undefined;
    for (;;) {
      let page: Awaited<ReturnType<StripeClient['prices']['list']>>;
      try {
        page = await stripe.prices.list({
          product,
          limit: PAGE,
          ...(after ? { starting_after: after } : {}),
        });
      } catch (error) {
        // No such product yet: it has no price. Later pages are of a product that is there.
        if (!after && isCode(stripe, error, 'resource_missing')) return null;
        throw error;
      }
      for (const price of page.data) {
        if (price.metadata?.planPriceId === line.id) return price.id;
        productOf.set(price.id, product);
      }
      after = page.data.at(-1)?.id;
      if (!page.has_more || !after) return null;
    }
  }

  let priceId = await on(ownProduct(line.planKey));
  let newest: string | null = null;
  for (const id of priceIds) {
    if (priceId) break;
    const product = productOf.get(id) ?? stripeIdOf((await readPrice(stripe, id))?.product);
    if (!product) continue;
    newest ??= product;
    priceId = await on(product);
  }
  return { priceId, product: newest };
}

/** The plan's own product, found or made. Its name is what a customer reads at the payment. */
async function findOrMakeProduct(
  stripe: StripeClient,
  planKey: string,
  name: string,
): Promise<string> {
  const id = ownProduct(planKey);
  try {
    return (await stripe.products.retrieve(id)).id;
  } catch (error) {
    if (!isCode(stripe, error, 'resource_missing')) throw error;
  }
  try {
    await stripe.products.create({ id, name });
  } catch (error) {
    // Made by another request since.
    if (!isCode(stripe, error, 'resource_already_exists')) throw error;
  }
  return id;
}

/** The amount as Stripe takes it, exactly. */
function stripeAmount({ amountMinor, currency }: PriceToMake): number {
  let amount: number;
  try {
    amount = toStripe(amountMinor, currency);
  } catch (error) {
    if (error instanceof StripeCurrencyError) throw new PriceError('currency_not_supported');
    throw error;
  }
  if (!Number.isSafeInteger(amount)) throw new PriceError('currency_not_supported');
  return amount;
}

/** The Stripe price of a line that has none yet: the one made before, else a new one. */
async function stripePriceOf(
  db: AuthDb,
  stripe: StripeClient,
  line: PlanPrice,
  plan: { name: string; amount: number },
): Promise<string> {
  const lines = await db.query<{ stripe_price_id: string }>(
    `select stripe_price_id from platform.plan_prices
      where plan_key = $1::text and livemode = $2::bool and stripe_price_id is not null
      order by created_at desc, id desc`,
    [line.planKey, line.livemode],
  );
  const before = await madeBefore(
    stripe,
    line,
    lines.map((l) => l.stripe_price_id),
  );
  const price = before.priceId
    ? await readPrice(stripe, before.priceId)
    : await stripe.prices.create(
        {
          currency: line.currency.toLowerCase(),
          product: before.product ?? (await findOrMakeProduct(stripe, line.planKey, plan.name)),
          unit_amount: plan.amount,
          recurring: { interval: line.interval },
          tax_behavior: line.tax,
          metadata: { planPriceId: line.id },
          ...WITH_CURRENCIES,
        },
        { idempotencyKey: `price:${line.id}` },
      );
  if (!price || compareWithLine(line, price) !== 'ok') throw new PriceError('price_differs');
  return price.id;
}

/**
 * Makes the price, or goes on where an earlier call with the same id and content stopped, or answers
 * the finished line. A failure of Stripe or of the database is thrown; the same call later ends it.
 */
export async function makePrice(
  db: AuthDb,
  stripe: StripeClient,
  price: PriceToMake,
  by: WriteLine,
): Promise<PlanPrice> {
  const livemode = modeNow();
  const amount = stripeAmount(price);
  const { line, name } = await db.transaction(async (tx) => ({
    name: await planNamed(tx, price.planKey),
    line: await addLine(tx, price, livemode, by.staffId),
  }));
  const stripePriceId =
    line.stripePriceId ?? (await stripePriceOf(db, stripe, line, { name, amount }));
  return db.transaction(async (tx) => {
    // Of several at once, each sees here what the one before it did.
    await planNamed(tx, line.planKey, true);
    const before = await platformApiIn(tx).plan_price_get(line.id);
    const ready = await readyLine(tx, line.id, stripePriceId);
    await by.written?.(tx, ready, before?.stripePriceId != null);
    return ready;
  });
}
