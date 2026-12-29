// TDEPS04 review of the test hosting mode (QDEP.2, `DEPLOY_MODE=test`) on the client API: the ways
// the mode could be switched on or widened in a production configuration, each one closed. The
// mode is never honoured with `APP_ENV` production in any case or with spaces (also with control
// whitespace), unset or blank; an unknown mode or a mode with an inner space is refused; look-alike
// platform domains (`vercel.app.evil.com`, `evilvercel.app`, an IP address, a scheme, a path, an
// empty label) are refused; the list of shared domains is never read from the environment; the
// routes mounted before the host stage (cron, Stripe and email webhooks) answer 503 too; with
// `DEPLOY_MODE` unset `VERCEL_ENV=production` still counts as production.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { AUTH_BASE_PATH } from '../../src/auth/allow-list.ts';
import { STRIPE_WEBHOOK_PATH } from '../../src/billing/webhook.ts';
import {
  deployModeProblem,
  deployModeTest,
  domainSettingsProblem,
  isPlatformHost,
  PLATFORM_DOMAINS,
  platformAppHost,
  settingsRefusal,
} from '../../src/domain.ts';
import { EMAIL_EVENTS_PATH } from '../../src/routes/email-events.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const APP = 'erp-test.vercel.app';
const ADMIN = 'erp-test-admin.vercel.app';

/** The honoured shape, on the host's production deployment as a free Vercel project has it. */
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

afterEach(() => vi.unstubAllEnvs());

/** [case, the change to the honoured shape]: none may switch the mode on. */
const REFUSED: [string, Record<string, string | undefined>][] = [
  ['APP_ENV production with a tab and a newline', { APP_ENV: '\tproduction\n' }],
  ['APP_ENV PrOdUcTiOn', { APP_ENV: 'PrOdUcTiOn' }],
  ['APP_ENV empty', { APP_ENV: '' }],
  // TDEPS04 repair: production disguised, and APP_ENV values that are no plain name.
  ['APP_ENV "production" in double quotes', { APP_ENV: '"production"' }],
  ["APP_ENV 'Production' in single quotes", { APP_ENV: "'Production'" }],
  ['APP_ENV production with a zero-width space', { APP_ENV: 'production\u200b' }],
  ['APP_ENV production with a byte order mark', { APP_ENV: '\ufeffPRODUCTION' }],
  ['APP_ENV production with an inner space', { APP_ENV: 'pro duction' }],
  ['APP_ENV production with a final dot', { APP_ENV: 'production.' }],
  ['APP_ENV staging with an inner space', { APP_ENV: 'stag ing' }],
  ['APP_ENV staging with a semicolon', { APP_ENV: 'staging;' }],
  ['DEPLOY_MODE with an inner space', { DEPLOY_MODE: 'te st' }],
  ['DEPLOY_MODE test with a suffix', { DEPLOY_MODE: 'test,prod' }],
  ['DEPLOY_MODE production', { DEPLOY_MODE: 'production' }],
  ['TENANT_DOMAIN vercel.app.evil.com', { TENANT_DOMAIN: 'vercel.app.evil.com' }],
  ['TENANT_DOMAIN evilvercel.app', { TENANT_DOMAIN: 'evilvercel.app' }],
  ['TENANT_DOMAIN with a scheme', { TENANT_DOMAIN: 'https://vercel.app' }],
  ['TENANT_DOMAIN with a path', { TENANT_DOMAIN: 'vercel.app/x' }],
  ['TENANT_DOMAIN with a leading dot', { TENANT_DOMAIN: '.vercel.app' }],
  ['TENANT_DOMAIN with two trailing dots', { TENANT_DOMAIN: 'vercel.app..' }],
  ['TENANT_DOMAIN the bare app suffix', { TENANT_DOMAIN: 'app' }],
  ['TENANT_DOMAIN an IP address', { TENANT_DOMAIN: '76.76.21.21' }],
  ['APP_DOMAIN an IP address', { APP_DOMAIN: '76.76.21.21' }],
  ['APP_DOMAIN under vercel.app.evil.com', { APP_DOMAIN: 'erp-test.vercel.app.evil.com' }],
  ['APP_DOMAIN under evilvercel.app', { APP_DOMAIN: 'erp-test.evilvercel.app' }],
  ['APP_DOMAIN an empty label', { APP_DOMAIN: '.vercel.app' }],
  ['APP_DOMAIN two dots', { APP_DOMAIN: 'erp-test..vercel.app' }],
  ['APP_DOMAIN with a path', { APP_DOMAIN: `${APP}/x` }],
  ['APP_DOMAIN with user info', { APP_DOMAIN: `x@${APP}` }],
  ['APP_DOMAIN two labels deep', { APP_DOMAIN: `app.${APP}` }],
  ['APP_DOMAIN the reserved name admin', { APP_DOMAIN: 'admin.vercel.app' }],
  ['APP_DOMAIN equal to vercel.app with a trailing dot', { APP_DOMAIN: 'vercel.app.' }],
  ['ADMIN_HOST with a scheme', { ADMIN_HOST: `https://${ADMIN}` }],
  ['ADMIN_HOST an empty label', { ADMIN_HOST: '.vercel.app' }],
  ['ADMIN_HOST an IP address', { ADMIN_HOST: '127.0.0.1' }],
  ['ADMIN_HOST equal to vercel.app', { ADMIN_HOST: 'vercel.app' }],
  ['ADMIN_HOST the reserved name app', { ADMIN_HOST: 'app.vercel.app' }],
  ['ADMIN_HOST equal to APP_DOMAIN with a port and a dot', { ADMIN_HOST: `${APP}.:443` }],
  ['ADMIN_HOST blank', { ADMIN_HOST: '  ' }],
];

describe('DEPLOY_MODE review: never switched on or widened in production configuration', () => {
  it.each(REFUSED)('%s: refused (deploy-mode-invalid)', (_case, change) => {
    honour(change);
    expect(deployModeTest()).toBe(false);
    expect(deployModeProblem()).not.toBeNull();
    expect(settingsRefusal()?.reason).toBe('deploy-mode-invalid');
    // Refused, it lifts nothing: the app address stays `app.<APP_DOMAIN>`.
    expect(platformAppHost()).toMatch(/^(app\.|$)/);
  });

  it('the shared domains are never read from the environment', () => {
    for (const name of [
      'PLATFORM_DOMAINS',
      'SHARED_DOMAINS',
      'DEPLOY_DOMAINS',
      'PLATFORM_DOMAIN',
    ]) {
      honour({
        [name]: 'evil.example',
        TENANT_DOMAIN: 'evil.example',
        APP_DOMAIN: 'erp.evil.example',
        ADMIN_HOST: 'erp-admin.evil.example',
      });
      expect(deployModeTest(), name).toBe(false);
      expect(settingsRefusal()?.reason, name).toBe('deploy-mode-invalid');
    }
    expect(PLATFORM_DOMAINS).toEqual(['vercel.app']);
    expect(() => (PLATFORM_DOMAINS as string[]).push('evil.example')).toThrow();
  });

  it('a port and a single trailing dot are read as for the other settings, nothing more', () => {
    honour({
      TENANT_DOMAIN: ' VERCEL.APP.:443 ',
      APP_DOMAIN: `${APP}.`,
      ADMIN_HOST: `${ADMIN}:443`,
    });
    expect(deployModeTest()).toBe(true);
    expect(platformAppHost()).toBe(APP);
    expect(isPlatformHost(ADMIN)).toBe(true);
  });

  it('DEPLOY_MODE unset: VERCEL_ENV=production still counts as production', () => {
    // Real production domains, not nested: served as before.
    for (const env of [{}, { APP_ENV: undefined }, { APP_ENV: 'staging' }]) {
      honour({
        DEPLOY_MODE: undefined,
        TENANT_DOMAIN: 'example-workspaces.com',
        APP_DOMAIN: 'example.com',
        ...env,
      });
      expect(settingsRefusal()).toBeNull();
      expect(platformAppHost()).toBe('app.example.com');
    }
    // Nested, or with the tenant domain missing: refused under VERCEL_ENV=production alone.
    for (const env of [
      { APP_ENV: undefined },
      { APP_ENV: 'staging' },
      { APP_ENV: 'Production ' },
    ]) {
      honour({ DEPLOY_MODE: undefined, ...env });
      expect(domainSettingsProblem()).toMatch(/one under the other/);
      honour({ DEPLOY_MODE: undefined, TENANT_DOMAIN: undefined, ...env });
      expect(settingsRefusal()?.reason).toBe('tenant-domain-invalid');
    }
  });
});

describe('DEPLOY_MODE review: APP_ENV names that stay honoured', () => {
  it.each(['staging', ' Staging ', 'preview', 'qa-1', 'pre_prod'])('%s: honoured', (appEnv) => {
    honour({ APP_ENV: appEnv });
    expect(deployModeProblem()).toBeNull();
    expect(deployModeTest()).toBe(true);
  });

  it('a disguised production names production in the problem', () => {
    honour({ APP_ENV: '"production"' });
    expect(deployModeProblem()).toBe('DEPLOY_MODE=test is refused with APP_ENV=production');
    honour({ APP_ENV: 'stag ing' });
    expect(deployModeProblem()).toMatch(/plain name/);
  });
});

describe('DEPLOY_MODE review: the routes before the host stage are refused too', () => {
  const app = createApp();
  const ROUTES = [
    ['GET', '/api/internal/cron'],
    ['POST', '/api/internal/cron'],
    ['POST', `${AUTH_BASE_PATH}${STRIPE_WEBHOOK_PATH}`],
    ['POST', EMAIL_EVENTS_PATH],
    ['POST', `${AUTH_BASE_PATH}/email-otp/send-verification-otp`],
    ['GET', '/api/manifest.webmanifest'],
  ] as const;

  it.each([
    ['APP_ENV Production with a space', { APP_ENV: 'Production ' }],
    ['APP_ENV "production" in quotes', { APP_ENV: '"production"' }],
    ['TENANT_DOMAIN evilvercel.app', { TENANT_DOMAIN: 'evilvercel.app' }],
    ['an unknown mode', { DEPLOY_MODE: 'demo' }],
  ])('%s: 503 deploy-mode-invalid', async (_case, change) => {
    honour(change);
    for (const [method, path] of ROUTES) {
      const res = await app.fetch(
        new Request(`https://${APP}${path}`, {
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
