// The Stripe plugin of the client sign-in instance (docs/ARCHITECTURE.md sections 11 and 12):
// subscriptions owned by the organization, priced per seat (the quantity is the seat count). Its
// plans are the public, active plans of `platform.plans` (`platform_api.plans_public`, cached five
// minutes in memory), each matched by the price whose lookup key is the plan key. Its tables are
// `auth.subscription` and the `stripe_customer_id` columns; of its routes only the webhook is
// reachable (../auth/allow-list.ts), and the instance answers that one itself (`receiveWebhook`). So the
// list is never used to find a plan: a price made as a line of ours has no lookup key and is not in it,
// and ./events.ts and ./checkout.ts go by ./prices.ts.
// The library's subscription endpoints refuse every reference, so no session can act on a
// subscription through them. `@better-auth/stripe` 1.7 takes `subscription.plans` as a list or as
// a function answering one (sync or async); the function is used.
import { stripe } from '@better-auth/stripe';
import { platformApi } from '@erp/db';
import { stripeClient, stripeWebhookSecret } from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** The plan of a signup that names none; its Stripe price carries the lookup key of the same name. */
export const PLAN_KEY = 'standard';

/** How long the plan list of the plugin is kept in memory. */
export const PLAN_LIST_TTL_MS = 5 * 60_000;

/** A plan as the plugin takes it: matched by the lookup key of its price. */
export interface PluginPlan {
  name: string;
  lookupKey: string;
}

/**
 * The plugin's plan list: the public, active plans, read through `plans_public` at most once per
 * `ttlMs` (a failed read is not kept, so the next call asks again).
 */
export function pluginPlans(
  deps: Pick<BillingDeps, 'platform'> = {},
  ttlMs: number = PLAN_LIST_TTL_MS,
  now: () => number = Date.now,
): () => Promise<PluginPlan[]> {
  let cached: { plans: PluginPlan[]; at: number } | null = null;
  return async () => {
    if (cached && now() - cached.at < ttlMs) return cached.plans;
    const list = await (deps.platform ?? platformApi()).plans_public();
    const plans = list.map((p) => ({ name: p.key, lookupKey: p.key }));
    cached = { plans, at: now() };
    return plans;
  };
}

export function billingPlugin(deps: BillingDeps = {}) {
  return stripe({
    stripeClient: deps.stripe ?? stripeClient(),
    // Empty: the plugin's own webhook handler refuses everything (it is never reached anyway).
    stripeWebhookSecret: deps.webhookSecret ?? stripeWebhookSecret() ?? '',
    createCustomerOnSignUp: false,
    organization: { enabled: true },
    subscription: {
      enabled: true,
      plans: pluginPlans(deps),
      authorizeReference: async () => false,
    },
  });
}
