// TDEPS04 review of `pnpm staff:owner` in the test hosting mode (QDEP.2): outside the honoured
// mode the printed address is exactly what it was before the mode existed (`admin.<APP_DOMAIN>`,
// plain HTTP with its port on a local domain), whatever ADMIN_HOST and DEPLOY_MODE say; look-alike
// shared domains never make it print ADMIN_HOST.
import { afterAll, describe, expect, it, vi } from 'vitest';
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

/** The address as `adminAddress` built it before TDEPS03 (git show b163b873^:tools/staff/owner.mjs). */
function before(env: Record<string, string | undefined>): string {
  const raw = (env.APP_DOMAIN ?? '').trim().toLowerCase();
  const domain = raw.replace(/:\d+$/, '') || 'localhost';
  const local = domain === 'localhost' || domain.endsWith('.localhost');
  if (!local) return `https://admin.${domain}`;
  const port = /:(\d+)$/.exec(raw)?.[1];
  return `http://admin.${domain}${port ? `:${port}` : ''}`;
}

const TEST_HOSTING = {
  DEPLOY_MODE: 'test',
  APP_ENV: 'staging',
  TENANT_DOMAIN: 'vercel.app',
  APP_DOMAIN: 'erp-test.vercel.app',
  ADMIN_HOST: 'erp-test-admin.vercel.app',
};

describe('staff:owner outside test hosting prints the address as before', () => {
  it('for every refused or unset mode, also with ADMIN_HOST set', () => {
    const changes: Record<string, string | undefined>[] = [
      { TENANT_DOMAIN: 'vercel.app.evil.com' },
      { TENANT_DOMAIN: 'evilvercel.app' },
      { APP_DOMAIN: 'erp-test.vercel.app.evil.com' },
      { ADMIN_HOST: 'evil.example' },
      { ADMIN_HOST: 'https://erp-test-admin.vercel.app' },
      { APP_ENV: '\tproduction\n' },
      { APP_ENV: '"production"' },
      { APP_ENV: 'production\u200b' },
      { DEPLOY_MODE: 'te st' },
      { DEPLOY_MODE: undefined, APP_DOMAIN: 'example.com' },
      { DEPLOY_MODE: undefined, APP_DOMAIN: 'localhost:3000' },
      { DEPLOY_MODE: undefined, APP_DOMAIN: ' X.Localhost:8080 ' },
      { DEPLOY_MODE: 'preview', APP_DOMAIN: 'Example.com:443' },
      { DEPLOY_MODE: undefined, APP_DOMAIN: undefined },
    ];
    for (const change of changes) {
      const env = { ...TEST_HOSTING, ...change };
      expect(adminAddress(env), JSON.stringify(change)).toBe(before(env));
      expect(adminAddress(env), JSON.stringify(change)).not.toContain('erp-test-admin');
    }
  });
});
