// `shell.module`: what a module does that the workspace does not have, what the plans with it cost
// and who may buy (autobuild/steps/TUI01S02.md). It answers only what `me.shell` shows locked, by
// the same rules (`locksOf`); everything else is the same `NOT_FOUND`, so nobody learns from it
// that a module exists, is switched off or is open. Prices are read here, when the page is opened.
import { type ShownPrice, salePrice, shownPrice } from '../billing/index.ts';
import { tenantContext } from '../middleware/context.ts';
import { locksOf } from '../shell/locks.ts';
import { shellEntries } from '../shell/registry.ts';
import { isBillingUser } from '../shell/rights.ts';
import { impl } from './base.ts';
import { payerOf, payingOf, priceToShow } from './billing.ts';

/** The most plans one answer offers. */
const PLANS_MAX = 3;

/** A price of the answer: per seat and interval. */
type ModulePrice = Pick<ShownPrice, 'unitAmount' | 'currency' | 'interval'>;

/** The price `read` gives of a plan; null without one, and while Stripe does not answer. */
async function priceOrNone(
  planKey: string,
  read: () => Promise<ShownPrice | null>,
): Promise<ModulePrice | null> {
  try {
    const price = await read();
    if (!price) return null;
    const { unitAmount, currency, interval } = price;
    return { unitAmount, currency, interval };
  } catch (error) {
    console.warn('shell.module.price_failed', {
      planKey,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export const shell = {
  module: impl.shell.module.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const [lock] = await locksOf(
      t,
      shellEntries().filter((entry) => entry.key === input.key),
    );
    if (!lock) throw errors.NOT_FOUND();
    const { entry, reason, inForce } = lock;
    const offered = lock.plans.slice(0, PLANS_MAX);
    const canBuy = isBillingUser(t);
    // What the workspace pays is its billing user's matter: nobody else is told the price it holds, and for
    // them the plan in force, when it is offered (a trial), has the price of now.
    const held = canBuy ? inForce?.key : undefined;
    const now = offered.map((plan) => plan.key).filter((key) => key !== held);
    const ofNow = async () =>
      Promise.all(
        now.map(async (key) => {
          const price = await priceOrNone(key, async () => shownPrice(await salePrice(key)));
          return [key, price] as const;
        }),
      );
    const ofHeld = async () =>
      held
        ? priceOrNone(
            held,
            async () => (await priceToShow(await payingOf(t.tenant.id), held)).price,
          )
        : null;
    const [prices, current, payer] = await Promise.all([
      ofNow(),
      ofHeld(),
      canBuy ? null : payerOf(t),
    ]);
    const priceOf = new Map(prices);
    return {
      key: entry.key,
      labelKey: entry.labelKey,
      aboutKey: entry.soldApart.aboutKey,
      ...(entry.icon && { icon: entry.icon }),
      reason,
      plans: offered.map(({ key, name }) => ({
        key,
        name,
        price: (key === held ? current : priceOf.get(key)) ?? null,
      })),
      current,
      canBuy,
      payer,
    };
  }),
};
