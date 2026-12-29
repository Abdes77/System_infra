// The region guard and the answers of a switch-over together (docs/design/part-31.md 2.10, 2.18,
// 2.20; merge of TS7A into TS7B). The setting `APP_REGION` is judged before any database, the guard
// before anything of a tenant is read: so while the tenant database refuses connections, a tenant
// served here answers `503 SERVICE_UNAVAILABLE` and one of another region stays an unknown host,
// and an unfit `APP_REGION` answers its own 503 even while the platform database is away. The
// refused connection is real: a URL on a port nothing listens on. Each tenant lies in a database of
// its region (`twoRegions`), played from the EU's deployment.
import { createServer } from 'node:net';
import { closeConnections, dbUrlEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { portalApp, seedPortalUser, seedTenant, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The tenant database `createTestTenant` places a tenant of these fixtures in. */
const place = vi.hoisted(() => ({ database: 'main' }));

vi.mock('@erp/db/testing', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/testing')>();
  return {
    ...real,
    createTestTenant: (opts?: Parameters<typeof real.createTestTenant>[0]) =>
      real.createTestTenant({ database: place.database, ...opts }),
  };
});

let regions: TwoRegions;

function deploy(region: 'eu' | 'na'): void {
  for (const [name, value] of Object.entries(regions.stubWithHelpers(region))) {
    vi.stubEnv(name, value);
  }
}

const tenants = {} as Record<'eu' | 'na', { id: string; host: string; portalHost: string }>;

beforeAll(async () => {
  regions = await twoRegions();
  for (const region of ['eu', 'na'] as const) {
    // Made by its own region's deployment.
    deploy(region);
    place.database = region === 'eu' ? 'main' : 'na1';
    const subdomain = unique(`rgu${region}`);
    const users = [`${unique('owner')}@example.test`];
    const { tenantId, host } = await seedTenant({ subdomain, plan: 'standard', users });
    await seedPortalUser({ tenantId, email: `${unique('p')}@example.test` });
    tenants[region] = { id: tenantId, host, portalHost: `${subdomain}.${portalDomain()}` };
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  deploy('eu');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Points `target` at a port nothing listens on. */
async function refuseConnections(target: 'platform' | 'tenant'): Promise<void> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const url = `postgres://erp_client:x@127.0.0.1:${port}/x`;
  for (const [name, value] of Object.entries(dbUrlEnv(target, { url }))) vi.stubEnv(name, value);
}

const quiet = { reportError: () => {} };
const APPS = {
  client: {
    app: () => testApp(quiet),
    hostOf: (region: 'eu' | 'na') => tenants[region].host,
    request: (host: string) =>
      new Request(`https://${host}/api/rpc/branding/get`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
  },
  portal: {
    app: () => portalApp(quiet),
    hostOf: (region: 'eu' | 'na') => tenants[region].portalHost,
    request: (host: string) => new Request(`https://${host}/api/portal/bootstrap`),
  },
};

describe.each(Object.entries(APPS))('the %s API', (_name, { app, hostOf, request }) => {
  it('without its tenant database: 503 for a tenant served here, 404 for one of another region', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await app().fetch(request(hostOf('eu')))).status).toBe(200);
    await refuseConnections('tenant');
    const served = await app().fetch(request(hostOf('eu')));
    expect(served.status).toBe(503);
    expect(served.headers.get('retry-after')).toBe('60');
    expect(await served.json()).toMatchObject({ json: { code: 'SERVICE_UNAVAILABLE' } });
    const foreign = await app().fetch(request(hostOf('na')));
    expect(foreign.status).toBe(404);
    expect(foreign.headers.get('retry-after')).toBeNull();
    expect(await foreign.json()).toMatchObject({ json: { code: 'NOT_FOUND' } });
    warn.mockRestore();
  });

  it('without the platform database: an unfit APP_REGION answers its own 503, a fit one asks to come back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await refuseConnections('platform');
    const fit = await app().fetch(request(hostOf('na')));
    expect(fit.status).toBe(503);
    expect(await fit.json()).toMatchObject({ json: { code: 'SERVICE_UNAVAILABLE' } });
    vi.stubEnv('APP_REGION', 'ca');
    const unfit = await app().fetch(request(hostOf('eu')));
    expect(unfit.status).toBe(503);
    expect(await unfit.json()).toEqual({ ok: false, reason: 'app-region-invalid' });
  });
});
