// The Stripe client of the product (docs/ARCHITECTURE.md section 12). With STRIPE_SECRET_KEY set
// it talks to Stripe; unset, it talks to the local stand-in of tools/stripe-mock (STRIPE_MOCK_URL,
// default http://127.0.0.1:12111), so the whole signup runs with no account. Production never
// falls back to the stand-in: there a missing key makes every call fail.
import Stripe from 'stripe';

/** Where `tools/stripe-mock` listens by default (`pnpm dev:stack` starts it there). */
export const STRIPE_MOCK_URL = 'http://127.0.0.1:12111';
/**
 * The webhook secret shared with `tools/stripe-mock` when neither side is given one. Public on
 * purpose: it is used only while STRIPE_SECRET_KEY is unset, outside production.
 */
export const STRIPE_MOCK_WEBHOOK_SECRET = 'whsec_erp_local_stripe_mock';
const MOCK_KEY = 'sk_test_erp_local_stripe_mock';

const isProduction = (): boolean =>
  (process.env.APP_ENV ?? '').trim().toLowerCase() === 'production';

/** True when no Stripe key is set: the client talks to the local stand-in. */
export function usesStripeMock(): boolean {
  return !process.env.STRIPE_SECRET_KEY && !isProduction();
}

export interface StripeClientOptions {
  /** The secret key; default STRIPE_SECRET_KEY. */
  key?: string;
  /**
   * The stand-in's address. Given, the client always talks to it (tests); otherwise it is used
   * when there is no key: STRIPE_MOCK_URL, else STRIPE_MOCK_URL of this file.
   */
  mockUrl?: string;
}

/** A Stripe client: the real API with a key, the stand-in without one (never in production). */
export function createStripeClient(options: StripeClientOptions = {}): Stripe {
  const key =
    options.mockUrl === undefined ? (options.key ?? process.env.STRIPE_SECRET_KEY ?? '') : '';
  if (key) return new Stripe(key, { maxNetworkRetries: 2, telemetry: false });
  if (isProduction() && options.mockUrl === undefined) {
    return new Stripe(MOCK_KEY, {
      telemetry: false,
      authenticator: async () => {
        throw new Error('STRIPE_SECRET_KEY is not set');
      },
    });
  }
  const url = new URL(options.mockUrl || process.env.STRIPE_MOCK_URL || STRIPE_MOCK_URL);
  const protocol = url.protocol === 'https:' ? 'https' : 'http';
  return new Stripe(MOCK_KEY, {
    host: url.hostname,
    port: Number(url.port || (protocol === 'https' ? 443 : 80)),
    protocol,
    maxNetworkRetries: 0,
    telemetry: false,
  });
}

/**
 * The secret webhook signatures are checked with: STRIPE_WEBHOOK_SECRET, else the stand-in's
 * while there is no key outside production. Undefined means every webhook is refused.
 */
export function stripeWebhookSecret(): string | undefined {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (secret) return secret;
  return usesStripeMock() ? STRIPE_MOCK_WEBHOOK_SECRET : undefined;
}

let shared: Stripe | undefined;

/** The process's client, made on first use. */
export function stripeClient(): Stripe {
  shared ??= createStripeClient();
  return shared;
}
