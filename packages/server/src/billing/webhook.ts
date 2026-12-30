// The Stripe webhook, POST /api/auth/stripe/webhook (the route of the Stripe plugin, allowed by
// ../auth/allow-list.ts). The client instance answers the route from a `before` hook with
// `receiveWebhook`, so the plugin's own handlers never run: they would write a repeated
// delivery's payload again, while `onBillingEvent` applies each event id once. An event that could
// not be applied is answered with a 500, so that Stripe delivers it again. The signature
// is always verified, with STRIPE_WEBHOOK_SECRET (or the stand-in's secret without a key);
// without a secret every webhook is refused.
import type Stripe from 'stripe';
import { BillingEventBusy, onBillingEvent } from './events.ts';
import { stripeClient, stripeWebhookSecret } from './stripe.ts';
import type { BillingDeps } from './types.ts';

export const STRIPE_WEBHOOK_PATH = '/stripe/webhook';

/**
 * Why a webhook was refused; `status` is the HTTP answer. 409: another run is working on the
 * same event (`onBillingEvent`), so the sender must come again: never 200 for work not done.
 */
export class WebhookError extends Error {
  constructor(
    readonly status: 400 | 409 | 500,
    message: string,
  ) {
    super(message);
    this.name = 'WebhookError';
  }
}

/** The event of a webhook request, once its `stripe-signature` header proved it. */
export async function verifiedEvent(
  request: Request | undefined,
  deps: BillingDeps = {},
): Promise<Stripe.Event> {
  const secret = deps.webhookSecret ?? stripeWebhookSecret();
  if (!secret) throw new WebhookError(500, 'no webhook secret is set');
  const signature = request?.headers.get('stripe-signature');
  if (!request || !signature) throw new WebhookError(400, 'missing signature');
  const payload = await request.text();
  const stripe = deps.stripe ?? stripeClient();
  try {
    return await stripe.webhooks.constructEventAsync(payload, signature, secret);
  } catch {
    throw new WebhookError(400, 'invalid signature');
  }
}

/** Verifies a webhook request and applies its event. */
export async function receiveWebhook(
  request: Request | undefined,
  deps: BillingDeps = {},
): Promise<{ received: true; processed: boolean }> {
  const event = await verifiedEvent(request, deps);
  try {
    return { received: true, processed: await onBillingEvent(event, deps) };
  } catch (error) {
    if (error instanceof BillingEventBusy) throw new WebhookError(409, error.message);
    throw error;
  }
}
