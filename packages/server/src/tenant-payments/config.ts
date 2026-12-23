// The keys of tenant payments (docs/ARCHITECTURE.md, "Tenant payments (track TWS9)"): the
// platform's own Stripe key for connected accounts, and the secret their events are signed with.
// They are separate from the billing keys and never fall back to them. Everything is read at each
// call, and a missing variable switches the feature off; it never throws.

type Env = Record<string, string | undefined>;

export interface ConnectConfig {
  /** `standin`: tools/stripe-mock, in a local environment without a key. */
  mode: 'stripe' | 'standin';
  livemode: boolean;
}

/**
 * The secret shared with `tools/stripe-mock/connect.mjs` when neither side is given one. Public
 * on purpose: it is used only in a local environment without a key.
 */
export const STANDIN_CONNECT_WEBHOOK_SECRET = 'whsec_erp_local_stripe_connect_mock';

/** The environments that run only on a developer's machine or in CI, never hosted. */
const LOCAL_ENVS = new Set(['development', 'test']);

/** Whether this process runs on a developer's machine or in CI. */
export const localEnvironment = (env: Env = process.env): boolean =>
  LOCAL_ENVS.has((env.APP_ENV ?? '').trim().toLowerCase());

const textOf = (text: string | undefined): string | null => text?.trim() || null;

/** The platform's key for connected accounts; null when it is not set. */
export function connectKey(env: Env = process.env): string | null {
  return textOf(env.STRIPE_CONNECT_SECRET_KEY);
}

/** Who answers for Stripe in this process; null: tenant payments are not configured here. */
export function connectConfig(env: Env = process.env): ConnectConfig | null {
  const key = connectKey(env);
  if (key !== null) return { mode: 'stripe', livemode: !key.includes('_test_') };
  return localEnvironment(env) ? { mode: 'standin', livemode: false } : null;
}

/** The secret of connected accounts' events; null: every event is refused. */
export function connectWebhookSecret(env: Env = process.env): string | null {
  const secret = textOf(env.STRIPE_CONNECT_WEBHOOK_SECRET);
  if (secret !== null) return secret;
  return connectConfig(env)?.mode === 'standin' ? STANDIN_CONNECT_WEBHOOK_SECRET : null;
}
