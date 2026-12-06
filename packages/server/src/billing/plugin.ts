// The Stripe plugin of the client sign-in instance (docs/ARCHITECTURE.md sections 11 and 12):
// subscriptions owned by the organization, one plan `standard` priced per seat (the quantity is
// the seat count), no trial. Its tables are `auth.subscription` and the `stripe_customer_id`
// columns; of its routes only the webhook is reachable (../auth/allow-list.ts), and the instance
// answers that one itself (`receiveWebhook`). The library's subscription endpoints refuse every
// reference, so no session can act on a subscription through them.
import { stripe } from '@better-auth/stripe';
import { stripeClient, stripeWebhookSecret } from './stripe.ts';
import type { BillingDeps } from './types.ts';

/** The plan key whose Stripe price carries the lookup key of the same name. */
export const PLAN_KEY = 'standard';

export function billingPlugin(deps: BillingDeps = {}) {
  return stripe({
    stripeClient: deps.stripe ?? stripeClient(),
    // Empty: the plugin's own webhook handler refuses everything (it is never reached anyway).
    stripeWebhookSecret: deps.webhookSecret ?? stripeWebhookSecret() ?? '',
    createCustomerOnSignUp: false,
    organization: { enabled: true },
    subscription: {
      enabled: true,
      // Matched by the price's lookup key: the client role cannot read `platform.plans`.
      plans: [{ name: PLAN_KEY, lookupKey: PLAN_KEY }],
      authorizeReference: async () => false,
    },
  });
}
