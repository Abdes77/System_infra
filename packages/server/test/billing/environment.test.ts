// Where the Stripe client and the webhook secret come from (review of step S064): the local
// stand-in and its public webhook secret only in a local environment (APP_ENV development or
// test); a hosted environment without keys refuses every call and every webhook.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createAuth } from '../../src/auth/index.ts';
import {
  createStripeClient,
  STRIPE_MOCK_WEBHOOK_SECRET,
  stripeWebhookSecret,
  usesStripeMock,
  verifiedEvent,
} from '../../src/billing/index.ts';
import { signature } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function withoutKeys(appEnv: string): void {
  vi.stubEnv('APP_ENV', appEnv);
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
}

describe('the Stripe stand-in fallback', () => {
  it.each(['development', 'test'])('is used without keys in the local environment %s', (env) => {
    withoutKeys(env);
    expect(usesStripeMock()).toBe(true);
    expect(stripeWebhookSecret()).toBe(STRIPE_MOCK_WEBHOOK_SECRET);
  });

  it.each(['production', 'staging', 'preview', ''])(
    'is never used in the hosted or unnamed environment "%s"',
    async (env) => {
      withoutKeys(env);
      expect(usesStripeMock()).toBe(false);
      expect(stripeWebhookSecret()).toBeUndefined();
      await expect(createStripeClient().prices.list({ limit: 1 })).rejects.toMatchObject({
        type: 'StripeConnectionError',
        detail: { message: 'STRIPE_SECRET_KEY is not set' },
      });
    },
  );

  // A hosted function is killed after 30 seconds: a call that waited longer would leave its event claimed.
  it('one call to Stripe, repeats included, gives up before a hosted function ends', () => {
    const client = createStripeClient({ key: 'sk_test_none' });
    const of = (field: string) =>
      Number((client as unknown as { getApiField(name: string): unknown }).getApiField(field));
    expect(of('timeout') * (1 + of('maxNetworkRetries'))).toBeLessThan(28_000);
  });

  it('refuses a webhook signed with the public stand-in secret in a hosted environment', async () => {
    withoutKeys('staging');
    const payload = JSON.stringify({ id: 'evt_forged', type: 'invoice.paid', data: {} });
    const request = new Request('https://app.erp.test/api/auth/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': signature(payload, STRIPE_MOCK_WEBHOOK_SECRET) },
      body: payload,
    });
    await expect(verifiedEvent(request)).rejects.toMatchObject({ status: 500 });
  });

  it('a hosted server without Stripe keys still starts (its billing calls fail)', () => {
    withoutKeys('production');
    vi.stubEnv('AUTH_SECRET', 'a-secret-from-the-environment-0123456789');
    expect(() => createAuth({})).not.toThrow();
  });

  it('a set webhook secret is used in every environment', () => {
    withoutKeys('staging');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_set');
    expect(stripeWebhookSecret()).toBe('whsec_set');
  });
});
