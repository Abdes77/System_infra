// `APP_REGION` on the client and the portal API (docs/design/part-31.md 2.15, 2.20): a value that
// is no region with a deployment of its own (`ca`, a typing mistake) answers 503 on every route
// with the health reason `app-region-invalid`, in every environment; unset, empty, `eu` and `na`
// start, and a healthy answer names the region served. `na` is healthy without a tenant database but
// not without a key of DATABASE_SECRET_KEYS, which `eu` never needs. The staff API's own refusal does
// not ask. The setting is read per request.
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { APP_REGION_INVALID, settingsRefusal, staffSettingsRefusal } from '../../src/domain.ts';
import { gatherReadinessFacts } from '../../src/health/facts.ts';
import { createPortalApp } from '../../src/portal/app.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const APPS = [
  [
    'client',
    createApp,
    [
      ['GET', '/api/health'],
      ['GET', '/api/health/ready'],
      ['GET', '/api/build'],
      ['POST', '/api/rpc/me/get'],
      ['GET', '/api/auth/get-session'],
      ['GET', '/api/handoff/redeem?token=x'],
      ['POST', '/api/internal/cron'],
      ['GET', '/elsewhere'],
    ],
  ],
  [
    'portal',
    createPortalApp,
    [
      ['GET', '/api/health'],
      ['POST', '/api/portal/rpc/portal/bootstrap'],
      ['GET', '/api/nowhere'],
      ['GET', '/elsewhere'],
    ],
  ],
] as const;

const request = (method: string, path: string) =>
  new Request(`http://app.localhost${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: '{}' } : {}),
  });

/** Removes the variables of every tenant database but the staff's and the migrator's. */
function noTenantDatabase(): void {
  for (const name of Object.keys(process.env)) {
    if (/^(?:CLIENT_|DISPATCH_)?TENANT_DATABASE/.test(name)) vi.stubEnv(name, undefined);
  }
}

const RING = `k1:${randomBytes(32).toString('base64')}`;

describe.each(APPS)('the %s API and APP_REGION', (_name, create, paths) => {
  it.each(['ca', 'xx', ' CA ', 'constructor'])(
    '%s: every route answers 503 app-region-invalid',
    async (region) => {
      vi.stubEnv('APP_REGION', region);
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const app = create();
      expect(log.mock.calls.flat().join('\n')).toMatch(
        /refusing to serve: APP_REGION is no region/,
      );
      for (const [method, path] of paths) {
        const res = await app.fetch(request(method, path));
        expect(res.status, `${method} ${path}`).toBe(503);
        expect(await res.json()).toEqual({ ok: false, reason: 'app-region-invalid' });
      }
    },
  );

  it.each([
    [undefined, 'eu'],
    ['', 'eu'],
    ['eu', 'eu'],
    ['na', 'na'],
    [' NA ', 'na'],
  ])('%s: starts, is healthy and says so for region %s', async (region, served) => {
    vi.stubEnv('APP_REGION', region);
    vi.stubEnv('DATABASE_SECRET_KEYS', served === 'eu' ? undefined : RING);
    const res = await create().fetch(request('GET', '/api/health'));
    expect(await res.json()).toEqual({ ok: true, region: served });
    expect(res.status).toBe(200);
  });

  it('na without DATABASE_SECRET_KEYS is 503 database-keys-missing, eu is not', async () => {
    const marker = 'marker-ring';
    const app = create();
    for (const keys of [undefined, '', ' ', `k1:${marker}`]) {
      vi.stubEnv('DATABASE_SECRET_KEYS', keys);
      vi.stubEnv('APP_REGION', 'na');
      const res = await app.fetch(request('GET', '/api/health'));
      expect(await res.json()).toEqual({ ok: false, reason: 'database-keys-missing' });
      expect(res.status).toBe(503);
      vi.stubEnv('APP_REGION', 'eu');
      expect((await app.fetch(request('GET', '/api/health'))).status).toBe(200);
    }
    // Per request too: with the key it serves.
    vi.stubEnv('APP_REGION', 'na');
    vi.stubEnv('DATABASE_SECRET_KEYS', RING);
    expect((await app.fetch(request('GET', '/api/health'))).status).toBe(200);
  });

  it('na is healthy without any tenant database, eu is not', async () => {
    noTenantDatabase();
    vi.stubEnv('APP_REGION', 'na');
    vi.stubEnv('DATABASE_SECRET_KEYS', RING);
    expect((await create().fetch(request('GET', '/api/health'))).status).toBe(200);
    vi.stubEnv('APP_REGION', '');
    const res = await create().fetch(request('GET', '/api/health'));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: 'database-unavailable' });
  });

  it('is read per request: a corrected value serves', async () => {
    vi.stubEnv('APP_REGION', 'na');
    const app = create();
    vi.stubEnv('APP_REGION', 'ca');
    expect((await app.fetch(request('GET', '/api/health'))).status).toBe(503);
    vi.stubEnv('APP_REGION', 'eu');
    expect((await app.fetch(request('GET', '/api/health'))).status).toBe(200);
  });
});

describe('the refusal of APP_REGION', () => {
  it('belongs to the client settings only: the staff API does not ask', () => {
    for (const region of ['ca', 'xx']) {
      vi.stubEnv('APP_REGION', region);
      expect(settingsRefusal()?.reason).toBe(APP_REGION_INVALID);
      expect(staffSettingsRefusal()).toBeNull();
    }
    vi.stubEnv('APP_REGION', 'na');
    expect(settingsRefusal()).toBeNull();
  });

  it('a regional deployment without a tenant database is readable by the readiness facts', async () => {
    noTenantDatabase();
    vi.stubEnv('APP_REGION', 'na');
    const facts = await gatherReadinessFacts();
    expect(facts).toMatchObject({ database: 'ok', queueLagSeconds: null, deadJobs: null });
  });
});
