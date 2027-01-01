// TDEPS04 review of the test hosting mode (QDEP.2, `DEPLOY_MODE=test`) on the staff API: the mode
// widens nothing of the staff sign-in. On the admin host a state-changing call started from the
// app host or a workspace (`*.vercel.app`) is still refused (F-08); the allowed hosts stay `['*']`
// and the trusted origin is still the request's own origin only; cookies stay secure and are never
// shared across subdomains; the fallback base URL is `https://<ADMIN_HOST>` only while the mode is
// honoured. Look-alike platform domains are refused on every route with `deploy-mode-invalid`.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import {
  createStaffAuthInstance,
  staffFallbackBaseUrl,
  staffInstanceOf,
} from '../../src/auth/instance.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

const APP = 'erp-test.vercel.app';
const ADMIN = 'erp-test-admin.vercel.app';

function honour(extra: Record<string, string | undefined> = {}): void {
  const values: Record<string, string | undefined> = {
    DEPLOY_MODE: 'test',
    APP_ENV: 'staging',
    TENANT_DOMAIN: 'vercel.app',
    APP_DOMAIN: APP,
    ADMIN_HOST: ADMIN,
    VERCEL_ENV: 'production',
    ...extra,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

interface StaffOptions {
  baseURL: { allowedHosts: string[]; fallback: string; protocol: string };
  trustedOrigins: (request?: Request) => string[];
  advanced: {
    cookiePrefix: string;
    defaultCookieAttributes: { secure: boolean };
    crossSubDomainCookies: { enabled: boolean };
  };
}
const optionsOf = () =>
  (staffInstanceOf(createStaffAuthInstance()) as unknown as { options: StaffOptions }).options;

describe('the staff API in test hosting widens nothing', () => {
  const app = createAdminApp({ fleetTick: false, rolloutTick: false, capacityTick: false });

  it('F-08: a state-changing call from the app host or a workspace is refused on the admin host', async () => {
    honour();
    for (const origin of [`https://${APP}`, 'https://acme.vercel.app', 'https://vercel.app']) {
      for (const path of ['/api/rpc/tenants/list', '/api/auth/sign-in/email-otp']) {
        const res = await app.fetch(
          new Request(`https://${ADMIN}${path}`, {
            method: 'POST',
            headers: { origin, 'content-type': 'application/json' },
            body: '{}',
          }),
        );
        expect(res.status, `${origin} ${path}`).toBe(403);
      }
    }
  });

  it('allowed hosts, trusted origins and cookies are as outside the mode', () => {
    const shapes: Record<string, string | undefined>[] = [
      {},
      { DEPLOY_MODE: undefined, TENANT_DOMAIN: 'ws.example.com', APP_DOMAIN: 'example.com' },
    ];
    for (const shape of shapes) {
      honour(shape);
      const options = optionsOf();
      expect(options.baseURL.allowedHosts).toEqual(['*']);
      expect(options.baseURL.protocol).toBe('auto');
      expect(options.trustedOrigins(new Request(`https://${ADMIN}/api/auth/x`))).toEqual([
        `https://${ADMIN}`,
      ]);
      expect(options.trustedOrigins(new Request(`https://${APP}/api/auth/x`))).toEqual([
        `https://${APP}`,
      ]);
      expect(options.trustedOrigins(undefined)).toEqual([]);
      // `__Host-`: only this very host can set them, over https (repairs 16, SR-8).
      expect(options.advanced.cookiePrefix).toMatch(/^__Host-/);
      expect(options.advanced.defaultCookieAttributes.secure).toBe(true);
      expect(options.advanced.crossSubDomainCookies.enabled).toBe(false);
    }
  });

  it('the fallback base URL is https://<ADMIN_HOST> only while the mode is honoured', () => {
    honour();
    expect(optionsOf().baseURL.fallback).toBe(`https://${ADMIN}`);
    for (const change of [
      { APP_ENV: ' production' },
      { TENANT_DOMAIN: 'vercel.app.evil.com' },
      { ADMIN_HOST: 'evil.example' },
      { DEPLOY_MODE: 'Test2' },
      { DEPLOY_MODE: undefined },
    ]) {
      honour(change);
      expect(staffFallbackBaseUrl(), JSON.stringify(change)).toBe(`https://admin.${APP}`);
    }
  });

  it.each([
    ['TENANT_DOMAIN vercel.app.evil.com', { TENANT_DOMAIN: 'vercel.app.evil.com' }],
    ['TENANT_DOMAIN evilvercel.app', { TENANT_DOMAIN: 'evilvercel.app' }],
    ['APP_DOMAIN an IP address', { APP_DOMAIN: '76.76.21.21' }],
    ['ADMIN_HOST with a scheme', { ADMIN_HOST: `https://${ADMIN}` }],
    ['ADMIN_HOST equal to vercel.app', { ADMIN_HOST: 'vercel.app' }],
    ['APP_ENV production with a tab', { APP_ENV: '\tPRODUCTION' }],
    ['APP_ENV "production" in quotes (TDEPS04 repair)', { APP_ENV: '"production"' }],
    [
      'APP_ENV production with a zero-width space (TDEPS04 repair)',
      { APP_ENV: 'production\u200b' },
    ],
  ])('%s: every route answers 503 deploy-mode-invalid', async (_case, change) => {
    honour(change);
    for (const [method, path] of [
      ['GET', '/api/health'],
      ['POST', '/api/rpc/tenants/create'],
      ['POST', '/api/auth/sign-in/email-otp'],
      ['POST', '/api/internal/cron'],
    ] as const) {
      const res = await app.fetch(
        new Request(`https://${ADMIN}${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          ...(method === 'POST' ? { body: '{}' } : {}),
        }),
      );
      expect(res.status, `${method} ${path}`).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: 'deploy-mode-invalid' });
    }
  });
});
