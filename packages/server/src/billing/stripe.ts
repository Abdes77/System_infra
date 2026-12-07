// The Stripe client of the product (docs/ARCHITECTURE.md section 12). With STRIPE_SECRET_KEY set
// it talks to Stripe; unset, it talks to the local stand-in of tools/stripe-mock (STRIPE_MOCK_URL,
// default http://127.0.0.1:12111), so the whole signup runs with no account. Only a local
// environment (APP_ENV development or test) falls back to the stand-in: in a hosted one
// (production, preview, staging, ...) a missing key makes every call fail and every webhook is
// refused, because the stand-in's webhook secret is public.
import Stripe from 'stripe';

/** Where `tools/stripe-mock` listens by default (`pnpm dev:stack` starts it there). */
export const STRIPE_MOCK_URL = 'http://127.0.0.1:12111';
/**
 * The webhook secret shared with `tools/stripe-mock` when neither side is given one. Public on
 * purpose: it is used only while STRIPE_SECRET_KEY is unset, in a local environment.
 */
export const STRIPE_MOCK_WEBHOOK_SECRET = 'whsec_erp_local_stripe_mock';
const MOCK_KEY = 'sk_test_erp_local_stripe_mock';

/** The environments that run only on a developer's machine or in CI, never hosted. */
const LOCAL_ENVS = new Set(['development', 'test']);

const isLocal = (): boolean => LOCAL_ENVS.has((process.env.APP_ENV ?? '').trim().toLowerCase());

/** True when no Stripe key is set in a local environment: the client talks to the stand-in. */
export function usesStripeMock(): boolean {
  return !process.env.STRIPE_SECRET_KEY && isLocal();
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

/** The transport of a hosted environment without a key: every request fails at once. */
class NoKeyHttpClient extends Stripe.HttpClient {
  override getClientName(): string {
    return 'no-key';
  }
  override makeRequest(): Promise<never> {
    return Promise.reject(new Error('STRIPE_SECRET_KEY is not set'));
  }
}

/** A Stripe client: the real API with a key, the stand-in without one (only when local). */
export function createStripeClient(options: StripeClientOptions = {}): Stripe {
  const key =
    options.mockUrl === undefined ? (options.key ?? process.env.STRIPE_SECRET_KEY ?? '') : '';
  if (key) return new Stripe(key, { maxNetworkRetries: 2, telemetry: false });
  if (!isLocal() && options.mockUrl === undefined) {
    // Nothing leaves the process: every request fails with STRIPE_SECRET_KEY named.
    return new Stripe(MOCK_KEY, {
      httpClient: new NoKeyHttpClient(),
      maxNetworkRetries: 0,
      telemetry: false,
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
 * while there is no key in a local environment. Undefined means every webhook is refused.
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
