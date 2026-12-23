// `pnpm staff:owner` in test hosting (QDEP.2): the address it prints is the admin project's own
// host, `https://<ADMIN_HOST>`, while DEPLOY_MODE=test is honoured (decided by `deployModeTest` of
// packages/server/src/domain.ts, on the command's environment); otherwise exactly as before.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { adminAddress } from '../owner.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

const TEST_HOSTING = {
  DEPLOY_MODE: 'test',
  APP_ENV: 'staging',
  TENANT_DOMAIN: 'vercel.app',
  APP_DOMAIN: 'erp-test.vercel.app',
  ADMIN_HOST: 'erp-test-admin.vercel.app',
};

describe('staff:owner in test hosting', () => {
  it('prints https://<ADMIN_HOST> when the mode is honoured', () => {
    expect(adminAddress(TEST_HOSTING)).toBe('https://erp-test-admin.vercel.app');
    expect(adminAddress({ ...TEST_HOSTING, DEPLOY_MODE: ' TEST ', VERCEL_ENV: 'production' })).toBe(
      'https://erp-test-admin.vercel.app',
    );
    expect(adminAddress({ ...TEST_HOSTING, ADMIN_HOST: ' ERP-Other.vercel.app. ' })).toBe(
      'https://erp-other.vercel.app',
    );
  });

  it('prints admin.<APP_DOMAIN> as before when the mode is refused or unset', () => {
    for (const change of [
      { DEPLOY_MODE: undefined },
      { DEPLOY_MODE: '' },
      { DEPLOY_MODE: 'preview' },
      { APP_ENV: 'Production ' },
      { APP_ENV: undefined },
      { APP_ENV: 'development' },
      { TENANT_DOMAIN: 'example.com' },
      { ADMIN_HOST: 'admin.vercel.app' },
      { ADMIN_HOST: 'erp-test.vercel.app' },
      { ADMIN_HOST: undefined },
    ]) {
      expect(adminAddress({ ...TEST_HOSTING, ...change }), JSON.stringify(change)).toBe(
        'https://admin.erp-test.vercel.app',
      );
    }
    expect(adminAddress({ ADMIN_HOST: 'erp-test-admin.vercel.app' })).toBe(
      'http://admin.localhost',
    );
  });

  it('reads the environment it is given, not the process environment', () => {
    for (const [name, value] of Object.entries(TEST_HOSTING)) vi.stubEnv(name, value);
    expect(adminAddress({ APP_DOMAIN: 'example.com' })).toBe('https://admin.example.com');
    vi.unstubAllEnvs();
    expect(adminAddress(TEST_HOSTING)).toBe('https://erp-test-admin.vercel.app');
  });
});
