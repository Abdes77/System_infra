// `shell.module`: what a module does that the workspace does not have, what the plans with it cost
// and who may buy (autobuild/steps/TUI01S02.md). It answers only what `me.shell` shows locked, by
// the same rules (`locksOf`); everything else is the same `NOT_FOUND`, so nobody learns from it
// that a module exists, is switched off or is open. Prices are read here, when the page is opened.
import { priceObjectOf, stripeClient } from '../billing/index.ts';
import { tenantContext } from '../middleware/context.ts';
import { locksOf } from '../shell/locks.ts';
import { shellEntries } from '../shell/registry.ts';
import { isBillingUser } from '../shell/rights.ts';
import { impl } from './base.ts';
import { payerOf, priceView } from './billing.ts';

/** The most plans one answer offers. */
const PLANS_MAX = 3;

/** The price of a plan; null without one, and while Stripe does not answer. */
async function priceOrNone(planKey: string): Promise<ReturnType<typeof priceView>> {
  try {
    return priceView(planKey, await priceObjectOf(stripeClient(), planKey));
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
    // Each plan once: for a trial the plan offered is the plan in force.
    const keys = [...new Set([...offered, ...(inForce ? [inForce] : [])].map((plan) => plan.key))];
    const [prices, payer] = await Promise.all([
      Promise.all(keys.map(async (key) => [key, await priceOrNone(key)] as const)),
      canBuy ? null : payerOf(t),
    ]);
    const priceOf = new Map(prices);
    return {
      key: entry.key,
      labelKey: entry.labelKey,
      aboutKey: entry.soldApart.aboutKey,
      ...(entry.icon && { icon: entry.icon }),
      reason,
      plans: offered.map(({ key, name }) => ({ key, name, price: priceOf.get(key) ?? null })),
      current: (inForce && priceOf.get(inForce.key)) ?? null,
      canBuy,
      payer,
    };
  }),
};
