// The Stripe webhook, POST /api/auth/stripe/webhook (the route of the Stripe plugin, allowed by
// ../auth/allow-list.ts). The client instance answers the route from a `before` hook with
// `receiveWebhook`, so the plugin's own handlers never run: they would write a repeated
// delivery's payload again, while `onBillingEvent` applies each event id once. An event that could
// not be applied is answered with a 500, one whose tenant is being moved with a 503 (`TENANT_MOVING`),
// so that Stripe delivers it again. The signature
// is always verified, with STRIPE_WEBHOOK_SECRET (or the stand-in's secret without a key);
// without a secret every webhook is refused.
// The route has no limit per client address (`customRules` of ../auth/instance.ts): Stripe sends the
// events of every tenant from few addresses, and an event refused with 429 arrives late. Refused
// signatures are not counted either: anybody can make Stripe send us theirs from the same addresses
// (`SIGNED_ROUTE_LIMITS` of ../middleware/route-limiter.ts). So nothing
// may be read from or written to the database, or logged per request, before the signature is
// verified; the body is at most 2 MB (`bodyLimitStage` of ../app.ts).
import type Stripe from 'stripe';
import type { HostingRefusal } from '../middleware/hosting.ts';
import { createMemoryRateLimiter, type MemoryRateLimiter } from '../middleware/route-limiter.ts';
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

/** When this process last said that a webhook request was refused before its event was known. */
let saidAt = Number.NEGATIVE_INFINITY;
const SAY_EVERY_MS = 60_000;

/** Says in the log, at most once a minute, that webhook requests are refused: signature or secret. */
export function sayRefused(reason: string): void {
  const now = performance.now();
  if (now - saidAt < SAY_EVERY_MS) return;
  saidAt = now;
  console.error(
    `billing: webhook_refused: ${reason}; if our own Stripe account shows it, check STRIPE_WEBHOOK_SECRET`,
  );
}

/** One line per tenant and minute; made at its first use, as the log of ../regions/guard.ts. */
let waitLines: MemoryRateLimiter | undefined;

/**
 * Says in the log, at most once a minute per tenant, that its database refused an event, which Stripe
 * sends again: `billing.webhook_waits {tenantId, databaseId, code}`. In a move that is as it should be;
 * a line that does not end tells of a tenant that is routed to a database that does not serve it, or
 * whose database was shut for good.
 */
export function sayWaits({ tenantId, databaseId, code }: HostingRefusal): void {
  waitLines ??= createMemoryRateLimiter({
    max: 1,
    windowSeconds: 60,
    maxKeys: 1_000,
    now: () => Date.now(),
  });
  if (!waitLines.hit(tenantId).allowed) return;
  console.warn(`billing.webhook_waits ${JSON.stringify({ tenantId, databaseId, code })}`);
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
