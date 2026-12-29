// The staff workspace's address (docs/design/part-19.md 2.36, section 5 case 11): `createApp`'s
// option `workspace` serves one hostname as an alias of one tenant's own host, only for a tenant
// whose features hold `staff`, and nothing else; without the option nothing changes.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { brandingColors } from '../../../../apps/client/server/index.ts';
import { type AppDeps, createApp } from '../../src/app.ts';
import type { HostInfo } from '../../src/middleware/context.ts';
import { EMAIL_EVENTS_PATH } from '../../src/routes/email-events.ts';
import { INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { type RouteModule, routes } from '../../src/routes/index.ts';
import { testApp } from '../../src/testing.ts';
import type { UsageItem } from '../../src/usage.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { APP_HOST, closeTenant } from '../request-path/support.ts';
import { seedWorkspaceTenant, workspaceHostname } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

/** A `host` route that gives back what the host stage found. */
const probe: RouteModule = {
  name: 'probe-host',
  stage: 'host',
  mount(app) {
    app.get('/api/probe/host', (c) => c.json(c.get('host')));
  },
};
const allRoutes = [...routes, brandingColors, probe];

type Tenant = Awaited<ReturnType<typeof seedWorkspaceTenant>>;
let a: Tenant;
let b: Tenant;

beforeAll(async () => {
  [a, b] = await Promise.all([seedWorkspaceTenant(true), seedWorkspaceTenant(false)]);
});

/** A test app with every route and the probe; `workspace` as given. */
const appWith = (workspace?: AppDeps['workspace'], deps: AppDeps = {}) =>
  testApp({ routes: allRoutes, ...(workspace ? { workspace } : {}), ...deps });

/** The answers of the five paths of the "other hostname" cases on `host`. */
async function fivePaths(app: ReturnType<typeof testApp>, host: string): Promise<number[]> {
  const client = app.as(null, host);
  return [
    (await client.call('branding.get')).status,
    (await client.call('me.get')).status,
    (await client.get('/api/auth/get-session')).status,
    (await client.get('/api/manifest.webmanifest')).status,
    (await client.get('/api/health')).status,
  ];
}

const post = (host: string, path: string, body = '{}', headers: Record<string, string> = {}) =>
  new Request(`https://${host}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });

async function probeHost(app: ReturnType<typeof testApp>, url: string, headers = {}) {
  const res = await app.fetch(new Request(url, { headers }));
  return { status: res.status, host: res.status === 200 ? ((await res.json()) as HostInfo) : null };
}

describe('other hostnames', () => {
  it("on A's own host none of the five paths is a 404 without the option", async () => {
    expect(await fivePaths(appWith(), a.host)).toEqual([200, 401, 200, 200, 200]);
  });

  it("A's own host, B's host, app.<APP_DOMAIN> and an unknown name answer 404 on every path", async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    for (const host of [a.host, b.host, APP_HOST, workspaceHostname()]) {
      expect(await fivePaths(app, host), host).toEqual([404, 404, 404, 404, 404]);
      const res = await app.as(null, host).get('/api/health');
      expect(await res.json()).toMatchObject({ json: { code: 'NOT_FOUND' } });
    }
  });

  it('the workspace host in upper case, with a port and with a trailing dot is served', async () => {
    const work = workspaceHostname();
    // The option itself may carry a port and capitals (the local `work.localhost:5175`).
    const app = appWith({ host: `${work.toUpperCase()}:5175`, tenantHost: a.host.toUpperCase() });
    for (const host of [work.toUpperCase(), `${work}:8443`, `${work}.`]) {
      expect((await app.as(null, host).call('branding.get')).status, host).toBe(200);
      const seen = await probeHost(app, `https://${host}/api/probe/host`);
      expect(seen.host?.hostname).toBe(work);
      expect(seen.host?.tenant?.host).toBe(work);
    }
  });
});

describe('the workspace host', () => {
  it('serves /api/health', async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    const res = await app.as(null, work).get('/api/health');
    expect(res.status).toBe(200);
  });

  it('answers 404 on cron, email events, the inbox test hook and the Stripe webhook', async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    const answers = [
      await app.fetch(new Request(`https://${work}/api/internal/cron`)),
      await app.fetch(post(work, '/api/internal/cron')),
      await app.fetch(post(work, EMAIL_EVENTS_PATH)),
      await app.fetch(post(work, INBOX_TEST_HOOK_PATH)),
      await app.fetch(post(work, '/api/auth/stripe/webhook', '{}', { 'stripe-signature': 'x' })),
    ];
    for (const res of answers) {
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ json: { code: 'NOT_FOUND' } });
    }
  });

  it("branding.get answers A's branding and me.get without a cookie 401", async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    const onWork = await app.as(null, work).call('branding.get');
    expect(onWork.status).toBe(200);
    const plain = appWith();
    expect(onWork.data).toEqual((await plain.as(null, a.host).call('branding.get')).data);
    expect(onWork.data).not.toEqual((await plain.as(null, b.host).call('branding.get')).data);
    expect((await app.as(null, work).call('me.get')).status).toBe(401);
  });

  it("a host route reads HostInfo with workspace true, A's id and the normalised hostname", async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    const seen = await probeHost(app, `https://${work.toUpperCase()}/api/probe/host`);
    expect(seen.status).toBe(200);
    expect(seen.host).toMatchObject({
      hostname: work,
      scope: 'tenant',
      workspace: true,
      tenant: { id: a.tenantId, host: work, subdomain: a.subdomain },
    });
  });

  it('a preview tenant naming B (APP_ENV=test) still serves A', async () => {
    vi.stubEnv('APP_ENV', 'test');
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    const byQuery = await probeHost(app, `https://${work}/api/probe/host?__tenant=${b.subdomain}`);
    const byHeader = await probeHost(app, `https://${work}/api/probe/host`, {
      'x-tenant': b.subdomain,
    });
    for (const seen of [byQuery, byHeader]) {
      expect(seen.status).toBe(200);
      expect(seen.host?.tenant?.id).toBe(a.tenantId);
      expect(seen.host?.tenant?.subdomain).toBe(a.subdomain);
    }
  });

  it("a workspace hostname that is also a tenant's address answers 404", async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host });
    expect((await app.as(null, work).call('branding.get')).status).toBe(200);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'custom', 'active', now())`,
        [work, b.tenantId],
      ),
    );
    try {
      // Every route of the host stage; the health check runs before it and names no tenant.
      expect(await fivePaths(app, work)).toEqual([404, 404, 404, 404, 200]);
      expect((await probeHost(app, `https://${work}/api/probe/host`)).status).toBe(404);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.tenant_domains where hostname = $1', [work]),
      );
    }
  });
});

describe('the staff gate', () => {
  /** Every route after the host stage that the gate covers, on `host`. */
  async function gatedPaths(app: ReturnType<typeof testApp>, host: string): Promise<number[]> {
    const client = app.as(null, host);
    return [
      (await client.call('branding.get')).status,
      (await client.get('/api/auth/get-session')).status,
      (await client.get(`/api/files/${newId()}`)).status,
      (await app.fetch(post(host, `/api/hooks/${newId()}`))).status,
      (await client.get('/api/manifest.webmanifest')).status,
      (await client.get('/api/branding/colors')).status,
      (await client.get('/api/probe/host')).status,
    ];
  }

  it('a tenant without staff answers 404 on every route after the host stage and writes no usage', async () => {
    const usage: UsageItem[][] = [];
    const work = workspaceHostname();
    const app = appWith(
      { host: work, tenantHost: b.host },
      { usage: async (x) => void usage.push(x) },
    );
    expect(await gatedPaths(app, work)).toEqual([404, 404, 404, 404, 404, 404, 404]);
    expect(usage).toEqual([]);
    // The health check is an open route: no tenant, no gate.
    expect((await app.as(null, work).get('/api/health')).status).toBe(200);
    expect(usage).toEqual([]);
  });

  it('a tenant with staff is served on the same routes, and its usage is written', async () => {
    const usage: UsageItem[][] = [];
    const work = workspaceHostname();
    const app = appWith(
      { host: work, tenantHost: a.host },
      { usage: async (x) => void usage.push(x) },
    );
    const [branding, session, file, hook, manifest, colors, probed] = await gatedPaths(app, work);
    expect([branding, session, manifest, colors, probed]).toEqual([200, 200, 200, 200, 200]);
    // An unknown file and an unknown hook are not found by their own routes.
    expect([file, hook]).toEqual([404, 404]);
    expect(usage).toHaveLength(7);
    expect(usage.flat().every((item) => item.tenantId === a.tenantId)).toBe(true);
  });

  it('a tenant whose staff is switched off answers 404 once the injected clock passed 30 s', async () => {
    const c = await seedWorkspaceTenant(true);
    let now = 1_000_000;
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: c.host }, { now: () => now });
    expect((await app.as(null, work).call('branding.get')).status).toBe(200);
    await overrideFeatures(c.tenantId, { staff: false });
    // The state is cached for 30 s (one reader for the gate and the oRPC stage).
    now += 29_000;
    expect((await app.as(null, work).call('branding.get')).status).toBe(200);
    now += 2_000;
    expect((await app.as(null, work).call('branding.get')).status).toBe(404);
    expect((await app.as(null, work).get('/api/manifest.webmanifest')).status).toBe(404);
    expect((await app.as(null, work).get('/api/health')).status).toBe(200);
  });

  it('a closed tenant answers 404', async () => {
    const d = await seedWorkspaceTenant(true);
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: d.host });
    expect((await app.as(null, work).call('branding.get')).status).toBe(200);
    await closeTenant(d.tenantId);
    const fresh = appWith({ host: work, tenantHost: d.host });
    for (const client of [app, fresh]) {
      expect(await fivePaths(client, work).then((s) => s.slice(0, 4))).toEqual([
        404, 404, 404, 404,
      ]);
      expect((await probeHost(client, `https://${work}/api/probe/host`)).status).toBe(404);
    }
  });
});

describe('with the open routes of track TOBX', () => {
  /** A limit of two calls a minute on the probe route, per address. */
  const probeLimit = { openRouteLimits: [{ route: '/api/probe/*', windowSeconds: 60, max: 2 }] };
  const fromAddress = (host: string, address: string) =>
    new Request(`https://${host}/api/probe/host`, { headers: { 'x-forwarded-for': address } });

  it('/api/health/ready is not served on the workspace host', async () => {
    const work = workspaceHostname();
    for (const tenantHost of [a.host, b.host]) {
      const app = appWith({ host: work, tenantHost });
      const res = await app.as(null, work).get('/api/health/ready');
      expect(res.status, tenantHost).toBe(404);
      expect(await res.json()).toMatchObject({ json: { code: 'NOT_FOUND' } });
    }
  });

  it('another hostname is refused before the limiter counts it; the workspace host is counted', async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: a.host }, probeLimit);
    const address = '203.0.113.7';
    for (const host of [a.host, b.host, APP_HOST, workspaceHostname()]) {
      for (let call = 0; call < 3; call += 1) {
        expect((await app.fetch(fromAddress(host, address))).status, host).toBe(404);
      }
    }
    const answers = [];
    for (let call = 0; call < 3; call += 1) {
      answers.push((await app.fetch(fromAddress(work, address))).status);
    }
    expect(answers).toEqual([200, 200, 429]);
  });

  it('the limiter answers 429 before the staff gate reads the tenant state', async () => {
    const work = workspaceHostname();
    const app = appWith({ host: work, tenantHost: b.host }, probeLimit);
    const answers = [];
    for (let call = 0; call < 3; call += 1) {
      answers.push((await app.fetch(fromAddress(work, '203.0.113.8'))).status);
    }
    expect(answers).toEqual([404, 404, 429]);
  });
});

describe('without the option', () => {
  it("the workspace hostname is not found and A's own host is served as before", async () => {
    const work = workspaceHostname();
    // Only the option makes the alias: the deployment's variables are never read here.
    vi.stubEnv('WORKSPACE_HOST', work);
    vi.stubEnv('WORKSPACE_TENANT_HOST', a.host);
    const app = appWith();
    expect((await app.as(null, work).call('branding.get')).status).toBe(404);
    expect((await app.as(null, work).get('/api/manifest.webmanifest')).status).toBe(404);
    const seen = await probeHost(app, `https://${a.host}/api/probe/host`);
    expect(seen.status).toBe(200);
    expect(seen.host).toMatchObject({
      hostname: a.host,
      scope: 'tenant',
      workspace: false,
      tenant: { id: a.tenantId, host: a.host },
    });
    const onApp = await probeHost(app, `https://${APP_HOST}/api/probe/host`);
    expect(onApp.host).toMatchObject({ scope: 'app', tenant: null, workspace: false });
    // B, without staff, is served on its own host: the gate exists only with the option.
    expect((await app.as(null, b.host).call('branding.get')).status).toBe(200);
  });

  it('createApp throws on a blank, malformed or equal option', () => {
    const work = workspaceHostname();
    const bad: AppDeps['workspace'][] = [
      { host: '', tenantHost: a.host },
      { host: '   ', tenantHost: a.host },
      { host: work, tenantHost: '' },
      { host: 'https://x.example.test/path', tenantHost: a.host },
      { host: 'a b.example.test', tenantHost: a.host },
      { host: work, tenantHost: 'under_score..example.test' },
      { host: work, tenantHost: work },
      { host: `${work.toUpperCase()}:5175`, tenantHost: `${work}.` },
    ];
    for (const workspace of bad) {
      expect(() => createApp({ workspace }), JSON.stringify(workspace)).toThrow(/createApp/);
    }
    expect(() => createApp({ workspace: { host: work, tenantHost: a.host } })).not.toThrow();
  });

  it('createApp throws when the workspace host is a platform address', () => {
    vi.stubEnv('APP_DOMAIN', 'erp.test');
    vi.stubEnv('ADMIN_HOST', 'staff-console.example.test');
    for (const host of [
      'app.erp.test',
      'admin.erp.test',
      'staff-console.example.test',
      'erp.test',
    ]) {
      for (const given of [host, `${host.toUpperCase()}:3000`]) {
        expect(() => createApp({ workspace: { host: given, tenantHost: a.host } }), given).toThrow(
          /platform address/,
        );
      }
    }
  });
});
