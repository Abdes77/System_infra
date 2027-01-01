// Whether an offer may name a price (TOF3S04c, requirement Q42.303): a line of the offer's plan, of the
// mode of this server, finished at Stripe and there what the line says. It need not be in use. While the
// plan is still sold by its lookup key, that price is taken over first, as `plans.priceUse` asks: else the
// offer would be the only one sold by a line. It reads and asks Stripe, so no transaction is open here.
import { authDb, type PlanPrice, platformApi } from '@erp/db';
import { billingMode, checkLine, priceObjectOf, stripeClient } from '@erp/server';
import { scrubError } from '@erp/server/adapters';

/** Each is an issue of the field `priceId`; the last one says nothing about the price. */
export type OfferPriceProblem =
  | 'unknown_price'
  | 'other_plan'
  | 'payments_not_set_up'
  | 'other_mode'
  | 'not_ready'
  | 'price_differs'
  | 'take_over_first'
  | 'not_answered';

/** Why an offer of the plan cannot be sold at this price; null: it can. */
export async function offerPriceProblem(
  planKey: string,
  priceId: string,
): Promise<OfferPriceProblem | null> {
  const api = platformApi('admin');
  const line: PlanPrice | null = await api.plan_price_get(priceId);
  if (!line) return 'unknown_price';
  if (line.planKey !== planKey) return 'other_plan';
  const mode = billingMode();
  if (!mode) return 'payments_not_set_up';
  if (line.livemode !== mode.livemode) return 'other_mode';
  if (line.stripePriceId === null) return 'not_ready';
  const check = await checkLine(line);
  if (check === 'not_answered') return check;
  if (check !== 'ok') return 'price_differs';
  if ((await api.plan_prices_in_use(planKey, mode.livemode)).everInUse) return null;
  try {
    const keyed = await priceObjectOf(stripeClient(), planKey, { fresh: true });
    return keyed ? 'take_over_first' : null;
  } catch (error) {
    if (!(error instanceof stripeClient().errors.StripeError)) throw error;
    console.error(`trials: Stripe failed for the price of the plan ${planKey}`, scrubError(error));
    return 'not_answered';
  }
}

/** The price a version names now, read without a lock; null: none, or no such version. */
export async function priceOfVersion(offerId: string): Promise<string | null> {
  const [row] = await authDb('admin').query<{ price_id: string | null }>(
    'select price_id::text as price_id from platform.trial_offers where id = $1::uuid',
    [offerId],
  );
  return row?.price_id ?? null;
}
