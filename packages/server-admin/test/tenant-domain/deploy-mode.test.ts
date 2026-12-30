// Test hosting mode on the staff API (QDEP.2, `DEPLOY_MODE=test`): the honoured shape serves on the
// admin project's own host (ADMIN_HOST), also on the host's production deployment; each failing
// condition (APP_ENV=Production included) makes every route answer 503 with
// `deploy-mode-invalid` and logs one line; with DEPLOY_MODE unset the nested setting stays refused
// under VERCEL_ENV=production. The staff sign-in's base URL for calls without a request is
// `https://<ADMIN_HOST>` in test mode and `admin.<APP_DOMAIN>` otherwise, and staff cannot give a
// workspace the name of a platform host.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import {
  createStaffAuthInstance,
  staffFallbackBaseUrl,
  staffInstanceOf,
} from '../../src/auth/instance.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

/** How many databases the last look of the process found in which state (T12HS04b). */
const COUNTS = { A: expect.any(Number), B: expect.any(Number), unknown: expect.any(Number) };

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

afterEach(() => vi.unstubAllEnvs());

const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const APP_LABEL = `erp-t${tag()}`;
const APP = `${APP_LABEL}.vercel.app`;
const ADMIN_LABEL = `${APP_LABEL}-admin`;
const ADMIN = `${ADMIN_LABEL}.vercel.app`;
const OTHER_ADMIN_LABEL = `erp-o${tag()}`;
const OTHER_ADMIN = `${OTHER_ADMIN_LABEL}.vercel.app`;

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

/** [case, the change to the honoured shape]: each one condition of the mode failing. */
const REFUSED: [string, Record<string, string | undefined>][] = [
  ['an unknown mode', { DEPLOY_MODE: 'preview' }],
  ['APP_ENV unset', { APP_ENV: undefined }],
  ['APP_ENV production', { APP_ENV: 'production' }],
  ['APP_ENV Production with a space', { APP_ENV: 'Production ' }],
  ['APP_ENV development (local defaults)', { APP_ENV: 'development' }],
  ['APP_ENV test (local defaults)', { APP_ENV: 'test' }],
  ['TENANT_DOMAIN unset', { TENANT_DOMAIN: undefined }],
  ['TENANT_DOMAIN a domain outside the list', { TENANT_DOMAIN: 'example.com' }],
  ['TENANT_DOMAIN under the listed domain', { TENANT_DOMAIN: 'x.vercel.app' }],
  ['APP_DOMAIN unset', { APP_DOMAIN: undefined }],
  ['APP_DOMAIN two labels under it', { APP_DOMAIN: `a.${APP}` }],
  ['APP_DOMAIN outside it', { APP_DOMAIN: `${APP_LABEL}.example.com` }],
  ['APP_DOMAIN not a hostname', { APP_DOMAIN: `https://${APP}` }],
  ['APP_DOMAIN a reserved name', { APP_DOMAIN: 'app.vercel.app' }],
  ['ADMIN_HOST unset', { ADMIN_HOST: undefined }],
  ['ADMIN_HOST two labels under it', { ADMIN_HOST: `admin.${APP}` }],
  ['ADMIN_HOST outside it', { ADMIN_HOST: 'admin.example.com' }],
  ['ADMIN_HOST a reserved name', { ADMIN_HOST: 'admin.vercel.app' }],
  ['ADMIN_HOST equal to APP_DOMAIN', { ADMIN_HOST: APP }],
];

const ROUTES = [
  ['/api/health', 'GET'],
  ['/api/auth/get-session', 'GET'],
  ['/api/rpc/tenants/list', 'POST'],
  ['/api/internal/cron', 'GET'],
  ['/api/nowhere', 'GET'],
] as const;

describe('the staff API in test hosting', () => {
  const app = createAdminApp({ fleetTick: false, rolloutTick: false, capacityTick: false });
  const get = (host: string, path: string, method = 'GET') =>
    app.fetch(
      new Request(`https://${host}${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      }),
    );

  it('the honoured shape serves on the admin host, also on the production deployment', async () => {
    honour();
    const health = await get(ADMIN, '/api/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, staffReach: COUNTS });
    // A preview deployment, and APP_ENV in any case, serve as well.
    honour({ VERCEL_ENV: 'preview', APP_ENV: ' Staging ' });
    expect((await get(ADMIN, '/api/health')).status).toBe(200);
  });

  it.each(REFUSED)('%s: every route answers 503 deploy-mode-invalid', async (_case, change) => {
    honour(change);
    for (const [path, method] of ROUTES) {
      for (const host of [ADMIN, `admin.${APP}`]) {
        const res = await get(host, path, method);
        expect(res.status, `${method} ${host}${path}`).toBe(503);
        expect(await res.json()).toEqual({ ok: false, reason: 'deploy-mode-invalid' });
      }
    }
  });

  it('logs one line naming the problem when the API is made', () => {
    honour({ APP_ENV: 'Production ' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      createAdminApp({ fleetTick: false, rolloutTick: false, capacityTick: false });
      expect(log.mock.calls.map((c) => c.join(' '))).toEqual([
        'admin api: refusing to serve: DEPLOY_MODE=test is refused with APP_ENV=production',
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it('DEPLOY_MODE unset with nested domains: still refused under VERCEL_ENV=production', async () => {
    honour({ DEPLOY_MODE: undefined });
    for (const [path, method] of ROUTES) {
      const res = await get(`admin.${APP}`, path, method);
      expect(res.status, path).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
    }
  });
});

describe('the staff sign-in base URL', () => {
  const fallbackOf = () =>
    (
      staffInstanceOf(createStaffAuthInstance()) as unknown as {
        options: { baseURL: { fallback: string; allowedHosts: string[] } };
      }
    ).options.baseURL;

  it('is https://<ADMIN_HOST> in test hosting; the allowed hosts are unchanged', () => {
    honour();
    expect(staffFallbackBaseUrl()).toBe(`https://${ADMIN}`);
    expect(fallbackOf()).toMatchObject({ fallback: `https://${ADMIN}`, allowedHosts: ['*'] });
    honour({ ADMIN_HOST: ` ${OTHER_ADMIN.toUpperCase()} ` });
    expect(staffFallbackBaseUrl()).toBe(`https://${OTHER_ADMIN}`);
  });

  it('is admin.<APP_DOMAIN> otherwise, as before, also with ADMIN_HOST set', () => {
    honour({ DEPLOY_MODE: undefined });
    expect(staffFallbackBaseUrl()).toBe(`https://admin.${APP}`);
    honour({ APP_ENV: 'production' });
    expect(staffFallbackBaseUrl()).toBe(`https://admin.${APP}`);
    vi.unstubAllEnvs();
    vi.stubEnv('APP_DOMAIN', 'localhost:3000');
    expect(staffFallbackBaseUrl()).toBe('http://admin.localhost');
    expect(fallbackOf()).toMatchObject({ fallback: 'http://admin.localhost', allowedHosts: ['*'] });
  });
});

describe('staff provisioning in test hosting', () => {
  const app = staffApp();
  let owner: StaffTestSession;

  beforeAll(async () => {
    owner = await signInStaff('owner');
  });

  it('refuses the name of a platform host as reserved, before anything is made', async () => {
    for (const [admin, subdomain] of [
      [ADMIN, APP_LABEL],
      [ADMIN, ADMIN_LABEL],
      [OTHER_ADMIN, OTHER_ADMIN_LABEL],
      [OTHER_ADMIN, APP_LABEL.toUpperCase()],
    ] as const) {
      honour({ ADMIN_HOST: admin });
      const res = await app.call(
        'tenants.create',
        {
          name: 'Platform name',
          subdomain,
          ownerEmail: `owner${tag()}@example.test`,
          planKey: 'standard',
        },
        owner.cookie,
      );
      expect(res.status, subdomain).toBe(422);
      expect(res.data, subdomain).toMatchObject({
        data: { issues: [{ path: 'subdomain', code: 'reserved_subdomain' }] },
      });
    }
  });
});
