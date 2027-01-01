// The keys of tenant payments: which mode a process is in, and that the billing keys never count.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONNECT_SECRET } from '../../../../tools/stripe-mock/connect.mjs';
import {
  connectConfig,
  connectWebhookSecret,
  STANDIN_CONNECT_WEBHOOK_SECRET,
} from '../../src/tenant-payments/config.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const BILLING = { STRIPE_SECRET_KEY: 'sk_live_billing', STRIPE_WEBHOOK_SECRET: 'whsec_billing' };
const NAMES = [
  'STRIPE_CONNECT_SECRET_KEY',
  'STRIPE_CONNECT_WEBHOOK_SECRET',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_MOCK_URL',
  'APP_ENV',
];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('connectConfig', () => {
  it.each([
    ['sk_live_abc', true],
    ['rk_live_abc', true],
    ['sk_test_abc', false],
    ['rk_test_abc', false],
    ['  sk_test_abc\n', false],
  ])('with the key %j is Stripe, livemode %s, in every environment', (key, livemode) => {
    for (const APP_ENV of ['production', 'preview', 'staging', 'development', 'test', undefined]) {
      expect(connectConfig({ APP_ENV, STRIPE_CONNECT_SECRET_KEY: key })).toEqual({
        mode: 'stripe',
        livemode,
      });
    }
  });

  it.each([undefined, '', '   '])('without a key (%j) is the stand-in only when local', (key) => {
    const of = (APP_ENV?: string) =>
      connectConfig({ ...BILLING, APP_ENV, STRIPE_CONNECT_SECRET_KEY: key });
    for (const local of ['development', 'test', ' Test ']) {
      expect(of(local)).toEqual({ mode: 'standin', livemode: false });
    }
    for (const hosted of ['production', 'preview', 'staging', '', undefined]) {
      expect(of(hosted)).toBeNull();
    }
  });
});

describe('connectWebhookSecret', () => {
  it('is the variable when it is set, with or without a key', () => {
    for (const APP_ENV of ['production', 'test']) {
      const env = { ...BILLING, APP_ENV, STRIPE_CONNECT_WEBHOOK_SECRET: ' whsec_ours ' };
      expect(connectWebhookSecret(env)).toBe('whsec_ours');
      expect(connectWebhookSecret({ ...env, STRIPE_CONNECT_SECRET_KEY: 'sk_test_a' })).toBe(
        'whsec_ours',
      );
    }
  });

  it('is the stand-in’s only in mode standin, else null, and never that of billing', () => {
    expect(STANDIN_CONNECT_WEBHOOK_SECRET).toBe(DEFAULT_CONNECT_SECRET);
    expect(connectWebhookSecret({ ...BILLING, APP_ENV: 'development' })).toBe(
      STANDIN_CONNECT_WEBHOOK_SECRET,
    );
    expect(connectWebhookSecret({ ...BILLING, APP_ENV: 'production' })).toBeNull();
    // A key without a secret on a developer's machine: the public secret would open the real one.
    const env = { ...BILLING, APP_ENV: 'test', STRIPE_CONNECT_SECRET_KEY: 'sk_test_a' };
    expect(connectWebhookSecret(env)).toBeNull();
  });
});

describe('paymentProvider', () => {
  it('is imported and answers null with nothing set, and reads the variables at each call', async () => {
    for (const name of NAMES) vi.stubEnv(name, undefined);
    vi.resetModules();
    const fresh = await import('../../src/tenant-payments/provider/index.ts');
    const config = await import('../../src/tenant-payments/config.ts');
    expect(config.connectConfig()).toBeNull();
    expect(config.connectWebhookSecret()).toBeNull();
    expect(fresh.paymentProvider()).toBeNull();
    vi.stubEnv('STRIPE_SECRET_KEY', BILLING.STRIPE_SECRET_KEY);
    expect(fresh.paymentProvider()).toBeNull();
    vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', 'sk_live_abc');
    expect(fresh.paymentProvider()?.livemode).toBe(true);
    vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', 'sk_test_abc');
    expect(fresh.paymentProvider({ budgetMs: 8_000 })?.livemode).toBe(false);
  });

  it('gives way to the test seam, which works only with APP_ENV=test', () => {
    vi.stubEnv('STRIPE_CONNECT_SECRET_KEY', undefined);
    const fake = { livemode: true } as PaymentProvider;
    try {
      setPaymentProviderForTests(fake);
      expect(paymentProvider()).toBe(fake);
      setPaymentProviderForTests(null);
      expect(paymentProvider()).toBeNull();
    } finally {
      setPaymentProviderForTests(undefined);
    }
    expect(paymentProvider()?.livemode).toBe(false);
    vi.stubEnv('APP_ENV', 'production');
    expect(() => setPaymentProviderForTests(fake)).toThrow('only with APP_ENV=test');
    expect(paymentProvider()).toBeNull();
  });
});
