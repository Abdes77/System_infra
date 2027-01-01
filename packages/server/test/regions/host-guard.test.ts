// The region guard of the host stages (docs/design/part-31.md 2.18, Q31.43): a tenant that another
// region's deployment serves is answered as an unknown host on the client and the portal API, by
// every way a hostname names a tenant, before anything of it is read; the same tenant answers in
// its own region. `platformApi` and `getTenantDb` of `@erp/db` are counted, not replaced, so a test
// sees what a request asked of either database. Tenants of this file only, each in a database of
// its region (`twoRegions`).
import type { ConfigObject } from '@erp/config';
import type { TenantRef } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { createHook } from '../../src/workflows/hooks.ts';
import { setHookRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket, handoffUsed, workspaceHostname } from '../workspace/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What requests asked while `on`: the names of platform functions, `<tenant>` for a tenant read. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[] }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...args), {
        get(target, name) {
          if (probe.on) probe.log.push(String(name));
          return Reflect.get(target, name, target);
        },
      }),
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      if (probe.on) probe.log.push('<tenant>');
      return real.getTenantDb(...args);
    },
  };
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

const { platformApi, setDbRole } = await import('@erp/db');
const { hostStage } = await import('../../src/middleware/host.ts');
const { portalDomain } = await import('../../src/portal/domain.ts');
const { portalHostStage } = await import('../../src/portal/host.ts');
const { misroutedLog, servedHere } = await import('../../src/regions/guard.ts');
const { portalApp, seedPortalUser, testApp } = await import('../../src/testing.ts');
const { crmWorkspace } = await import('../procedures/support.ts');

const REGIONS = ['eu', 'na', 'ca'] as const;
type Region = (typeof REGIONS)[number];
const DATABASES = {
  eu: ['main', 'tenant'],
  na: ['na1', 'tenant:na1'],
  ca: ['ca1', 'tenant:ca1'],
} as const;

let regions: TwoRegions;

/** This process is the deployment with this `APP_REGION` from here on. */
function deploy(region: string | undefined): void {
  const vars = regions.stubWithHelpers(region === 'na' ? 'na' : 'eu');
  for (const [name, value] of Object.entries({ ...vars, APP_REGION: region })) {
    vi.stubEnv(name, value);
  }
}

interface World {
  tenantId: string;
  userId: string;
  /** Its own hostname, its subdomain, its custom domain, its custom portal name. */
  host: string;
  subdomain: string;
  domain: string;
  portalName: string;
  fileId: string;
  hook: { id: string; secret: string };
}

const run = unique('rg');
const seedActor = { userId: null, staffId: null, requestId: 'host-guard-seed' };
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const worlds = {} as Record<Region, World>;

/** A tenant of `region` with a public file, an incoming hook, a custom domain and a portal. */
async function world(region: Region): Promise<World> {
  // Made by the deployment that serves it, in a database of its region.
  deploy(region === 'eu' ? undefined : 'na');
  const [database, target] = DATABASES[region];
  place.database = database;
  const workflowId = newId();
  const start = newId();
  const ws = await crmWorkspace('standard', [
    {
      id: workflowId,
      kind: 'workflow',
      key: 'x_wf_guard',
      rev: 1,
      body: {
        name: { en: 'Incoming' },
        enabled: true,
        start,
        trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
        runAs: { kind: 'role', roleId: ROLE_IDS.sales },
        steps: [{ id: start, type: 'condition', when: { formula: '1 = 1' } }],
      },
    } as ConfigObject,
  ]);
  const { tenantId, host } = ws;
  worlds[region] = {
    tenantId,
    userId: ws.members.admin.userId,
    host,
    subdomain: host.split('.')[0] as string,
    domain: `ws-${region}.${run}.example.test`,
    portalName: `help-${region}.${run}.example.test`,
    fileId: newId(),
    hook: { id: '', secret: '' },
  };
  const made = worlds[region];
  await overrideFeatures(tenantId, {
    'workflows.core': true,
    'workflows.incoming': true,
    staff: true,
  });
  const hook = await createHook(ws.db, seedActor, { id: newId(), workflowId }, async () => {});
  made.hook = { id: hook.id, secret: hook.secret };
  await withConn('migrator', target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
       values ($1::uuid, $2::uuid, 'logo', 'image/png', $3::int, $4)`,
      [tenantId, made.fileId, PNG.length, PNG],
    );
    await c.query('commit');
  });
  await seedPortalUser({ tenantId, email: `${unique('p')}@example.test` });
  await grantTenantFeature(tenantId, 'portal.domains');
  const api = platformApi();
  await api.domain_request(tenantId, made.domain);
  await api.domain_activate(tenantId, made.domain);
  await api.portal_domain_request(tenantId, made.portalName);
  await api.portal_domain_activate(tenantId, made.portalName);
  return made;
}

afterAll(removeSupportStaff);

beforeAll(async () => {
  regions = await twoRegions();
  // The first tenant of `ca` adds its database.
  await regions.createTenant('ca');
  for (const region of REGIONS) await world(region);
  setHookRuntime(runtimeReader());
}, SCRATCH_TIMEOUT_MS + 180_000);

afterAll(async () => {
  setHookRuntime(null);
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  deploy(undefined);
});

afterEach(() => {
  probe.on = false;
  setDbRole('client');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Where a request goes: a hostname and, for a preview tenant, its query or header. */
interface Address {
  host: string;
  query?: string;
  header?: string;
}
type Addresses = Record<
  string,
  (w: { host: string; subdomain: string } & Partial<World>) => Address
>;

const MEMBER: Addresses = {
  hostname: (w) => ({ host: w.host }),
  'preview query': (w) => ({ host: APP_HOST, query: w.subdomain }),
  'preview header': (w) => ({ host: APP_HOST, header: w.subdomain }),
  'custom domain': (w) => ({ host: w.domain ?? `ws-nobody.${run}.example.test` }),
};
const PORTAL: Addresses = {
  'portal label': (w) => ({ host: `${w.subdomain}.${portalDomain()}` }),
  'preview tenant on a portal label': (w) => ({
    host: `${worlds.eu.subdomain}.${portalDomain()}`,
    query: w.subdomain,
  }),
  'custom portal name': (w) => ({ host: w.portalName ?? `help-nobody.${run}.example.test` }),
};
/** An address no tenant has, in the form of each of the above. */
const nobody = () => ({
  host: `nobody-${run}.${worlds.eu.host.slice(worlds.eu.subdomain.length + 1)}`,
  subdomain: `nobody-${run}`,
});

function request(at: Address, method: string, path: string, init: RequestInit = {}): Request {
  const url = new URL(`https://${at.host}${path}`);
  if (at.query) url.searchParams.set('__tenant', at.query);
  const headers = new Headers(init.headers);
  headers.set('origin', `https://${at.host}`);
  headers.set('content-type', 'application/json');
  if (at.header) headers.set('x-tenant', at.header);
  return new Request(url, { ...init, method, headers, redirect: 'manual' });
}

let calls = 0;
/** The signed call of a tenant's hook; each has a body of its own, so none is a replay. */
function hookCall(at: Address, hook: World['hook']): Request {
  calls += 1;
  const body = JSON.stringify({ title: `call ${calls}` });
  const signature = signWebhookBody(hook.secret, body, new Date());
  return request(at, 'POST', `/api/hooks/${hook.id}`, {
    body,
    headers: { [SIGNATURE_HEADER]: signature },
  });
}

/** The member routes of "Done when", for the tenant `w` at `at`, with the status when served. */
const memberRequests = (w: World, at: Address, token: string): [string, number, Request][] => [
  ['rpc', 200, request(at, 'POST', '/api/rpc/branding/get', { body: '{}' })],
  ['auth', 200, request(at, 'GET', '/api/auth/get-session')],
  ['file', 200, request(at, 'GET', `/api/files/${w.fileId}`)],
  ['hook', 202, hookCall(at, w.hook)],
  ['redeem', 302, request(at, 'GET', `/api/handoff/redeem?token=${token}`)],
];
const portalRequests = (at: Address): [string, number, Request][] => [
  ['bootstrap', 200, request(at, 'GET', '/api/portal/bootstrap')],
  ['rpc', 401, request(at, 'POST', '/api/rpc/portal/me', { body: '{}' })],
];

/** Everything of an answer a caller sees but the id of the request. */
async function seen(res: Response) {
  const headers = [...res.headers].filter(([name]) => name !== 'x-request-id').sort();
  return { status: res.status, headers, body: await res.text() };
}

/** Runs `fn`; the platform functions and tenant reads it asked for. */
async function asked<T>(fn: () => Promise<T>): Promise<{ result: T; log: string[] }> {
  probe.log = [];
  probe.on = true;
  try {
    return { result: await fn(), log: [...probe.log] };
  } finally {
    probe.on = false;
  }
}
/** The lookups that turn a hostname into a tenant: all a refused request may ask. */
const LOOKUPS = ['resolve_host', 'portal_domain_resolve'];
const beyondLookup = (log: readonly string[]) => log.filter((name) => !LOOKUPS.includes(name));

const usageRows = (tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('select metric, value::int as value from platform.usage_daily where tenant_id = $1', [
      tenantId,
    ]),
  );

/** The `region.misrouted` lines written from now on. */
function misroutedLines(): () => string[] {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () =>
    warn.mock.calls.map((args) => args.join(' ')).filter((l) => l.startsWith('region.misrouted'));
}

/** `APP_REGION`, the regions this deployment serves, and those it does not. */
const DEPLOYMENTS: [string | undefined, Region[], Region[]][] = [
  [undefined, ['eu'], ['na', 'ca']],
  ['na', ['na', 'ca'], ['eu']],
];

describe.each(DEPLOYMENTS)('with APP_REGION %s', (appRegion, served, foreign) => {
  it.each(foreign)(
    'a tenant of %s is an unknown host on every route, and nothing of it is read',
    async (region) => {
      deploy(appRegion);
      misroutedLines();
      const w = worlds[region];
      const before = await usageRows(w.tenantId);
      const app = testApp();
      const portal = portalApp();
      const tokens = [
        await handoffTicket('support', w.userId, w.tenantId),
        await handoffTicket('self', w.userId, w.tenantId),
      ];
      for (const token of tokens) {
        for (const [way, addressOf] of Object.entries(MEMBER)) {
          const unknown = memberRequests(w, addressOf(nobody()), token);
          for (const [i, [route, , req]] of memberRequests(w, addressOf(w), token).entries()) {
            const { result, log } = await asked(() => app.fetch(req));
            expect(beyondLookup(log), `${way} ${route}`).toEqual([]);
            const answer = await seen(result);
            expect(answer.status, `${way} ${route}`).toBe(404);
            const other = await app.fetch(unknown[i]?.[2] as Request);
            expect(answer, `${way} ${route}`).toEqual(await seen(other));
          }
        }
        expect(await handoffUsed(token)).toBe(false);
      }
      for (const [way, addressOf] of Object.entries(PORTAL)) {
        const unknown = portalRequests(addressOf(nobody()));
        for (const [i, [route, , req]] of portalRequests(addressOf(w)).entries()) {
          const { result, log } = await asked(() => portal.fetch(req));
          expect(beyondLookup(log), `${way} ${route}`).toEqual([]);
          const answer = await seen(result);
          expect(answer.status, `${way} ${route}`).toBe(404);
          const other = await portal.fetch(unknown[i]?.[2] as Request);
          expect(answer, `${way} ${route}`).toEqual(await seen(other));
        }
      }
      expect(await usageRows(w.tenantId)).toEqual(before);
    },
  );

  it.each(foreign)(
    'the hostname of a tenant of %s serves no preview tenant of this region either',
    async (region) => {
      deploy(appRegion);
      const lines = misroutedLines();
      const w = worlds[region];
      const here = worlds[served[0] as Region];
      const app = testApp();
      const token = await handoffTicket('support', here.userId, here.tenantId);
      for (const at of [
        { host: w.host, query: here.subdomain },
        { host: w.host, header: here.subdomain },
        { host: w.domain, query: here.subdomain },
      ]) {
        // The sign-in library takes its tenant from the hostname: a code sent here would be `w`'s.
        const code = request(at, 'POST', '/api/auth/email-otp/send-verification-otp', {
          body: JSON.stringify({ email: `${unique('g')}@example.test`, type: 'sign-in' }),
        });
        const routes = memberRequests(here, at, token);
        for (const [route, , req] of [...routes, ['code', 200, code] as const]) {
          const { result, log } = await asked(() => app.fetch(req));
          expect(result.status, route).toBe(404);
          expect(beyondLookup(log), route).toEqual([]);
        }
      }
      expect(await handoffUsed(token)).toBe(false);
      // Whatever line is written names the tenant of the hostname, never the preview tenant.
      expect(lines().filter((line) => !line.includes(w.tenantId))).toEqual([]);
      // A hostname served here still gives way to a preview tenant.
      const last = worlds[served.at(-1) as Region];
      const swapped = request(
        { host: last.host, query: here.subdomain },
        'GET',
        `/api/files/${here.fileId}`,
      );
      expect((await app.fetch(swapped)).status).toBe(200);
    },
  );

  it.each(served)('a tenant of %s answers on every route', async (region) => {
    deploy(appRegion);
    const lines = misroutedLines();
    const w = worlds[region];
    const app = testApp();
    const portal = portalApp();
    for (const [way, addressOf] of Object.entries(MEMBER)) {
      const token = await handoffTicket('support', w.userId, w.tenantId);
      for (const [route, status, req] of memberRequests(w, addressOf(w), token)) {
        // A session belongs to a hostname of the tenant: none is redeemed for a preview tenant.
        if (route === 'redeem' && way.startsWith('preview')) continue;
        const { result, log } = await asked(() => app.fetch(req));
        expect(result.status, `${way} ${route}`).toBe(status);
        // The probe sees what a refused request must not do.
        expect(log, `${way} ${route}`).toContain('usage_add');
        if (route !== 'auth') expect(log, `${way} ${route}`).toContain('<tenant>');
        if (route === 'redeem') expect(await handoffUsed(token)).toBe(true);
      }
    }
    // The preview label is the EU tenant's: the name before it counts, not the label.
    for (const [way, addressOf] of Object.entries(PORTAL)) {
      for (const [route, status, req] of portalRequests(addressOf(w))) {
        expect((await portal.fetch(req)).status, `${way} ${route}`).toBe(status);
      }
    }
    expect(lines()).toEqual([]);
  });

  it('app.<domain> and /api/health answer', async () => {
    deploy(appRegion);
    const app = testApp();
    expect((await app.as(null, APP_HOST).call('tenants.mine')).status).toBe(401);
    expect((await app.as(null, APP_HOST).get('/api/auth/get-session')).status).toBe(200);
    for (const host of [APP_HOST, ...REGIONS.map((r) => worlds[r].host)]) {
      expect((await app.as(null, host).get('/api/health')).status, host).toBe(200);
      expect((await portalApp().as(null, host).get('/api/health')).status, host).toBe(200);
    }
  });

  it("the staff workspace's address answers only for a tenant served here", async () => {
    deploy(appRegion);
    misroutedLines();
    for (const region of REGIONS) {
      const host = workspaceHostname();
      const app = testApp({ workspace: { host, tenantHost: worlds[region].host } });
      const { result, log } = await asked(() => app.as(null, host).call('branding.get'));
      expect(result.status, region).toBe(served.includes(region) ? 200 : 404);
      if (!served.includes(region)) expect(beyondLookup(log), region).toEqual([]);
      expect((await app.as(null, host).get('/api/health')).status, region).toBe(200);
    }
  });
});

describe('the log line region.misrouted', () => {
  const MINUTE = 60_000;
  const lineOf = (tenantId: string, tenantRegion: string, appRegion: string) =>
    `region.misrouted {"tenantId":"${tenantId}","tenantRegion":"${tenantRegion}","appRegion":"${appRegion}"}`;

  it('is written once a minute per tenant, whatever its hostname, route or app', async () => {
    deploy(undefined);
    const lines = misroutedLines();
    const app = testApp();
    const portal = portalApp();
    // A minute no other test of this file wrote a line in.
    const minute = (Math.floor(Date.now() / MINUTE) + 10) * MINUTE;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(minute);
    const visitAll = async () => {
      for (const region of ['na', 'ca'] as const) {
        const w = worlds[region];
        for (const addressOf of Object.values(MEMBER)) {
          for (const [, , req] of memberRequests(w, addressOf(w), 'f'.repeat(64))) {
            expect((await app.fetch(req)).status).toBe(404);
          }
        }
        for (const addressOf of Object.values(PORTAL)) {
          for (const [, , req] of portalRequests(addressOf(w))) {
            expect((await portal.fetch(req)).status).toBe(404);
          }
        }
      }
    };
    const once = [lineOf(worlds.na.tenantId, 'na', 'eu'), lineOf(worlds.ca.tenantId, 'ca', 'eu')];
    await visitAll();
    expect(lines()).toEqual(once);
    clock.mockReturnValue(minute + MINUTE - 1);
    await visitAll();
    expect(lines()).toEqual(once);
    clock.mockReturnValue(minute + MINUTE);
    await visitAll();
    expect(lines()).toEqual([...once, ...once]);
  });

  it('remembers a thousand tenants at most, on the clock it is given', () => {
    deploy('na');
    const lines = misroutedLines();
    let now = 10 * MINUTE;
    const log = misroutedLog(() => now);
    const ids = Array.from({ length: 1_001 }, (_, i) => `tenant-${i}`);
    for (let round = 0; round < 2; round += 1) {
      for (const id of ids.slice(0, 1_000)) log({ id, region: 'eu' });
    }
    expect(lines()).toEqual(ids.slice(0, 1_000).map((id) => lineOf(id, 'eu', 'na')));
    // One more: it is named, and the oldest made room for it.
    log({ id: 'tenant-1000', region: 'eu' });
    log({ id: 'tenant-1000', region: 'eu' });
    log({ id: 'tenant-999', region: 'eu' });
    log({ id: 'tenant-0', region: 'eu' });
    expect(lines().slice(1_000)).toEqual([
      lineOf('tenant-1000', 'eu', 'na'),
      lineOf('tenant-0', 'eu', 'na'),
    ]);
    now += MINUTE;
    log({ id: 'tenant-999', region: 'eu' });
    expect(lines()).toHaveLength(1_003);
  });
});

describe('who is guarded', () => {
  it.each([
    [undefined, 'eu', true],
    [undefined, 'na', false],
    [undefined, 'ca', false],
    ['na', 'na', true],
    ['na', 'ca', true],
    ['na', 'eu', false],
    ['eu', 'unknown', false],
    ['na', 'constructor', false],
  ])('APP_REGION %s, a tenant of %s: %s', (appRegion, region, expected) => {
    deploy(appRegion);
    expect(servedHere(region)).toBe(expected);
  });

  /** A small app per host stage whose hostname always names `ref`. */
  const statuses = async (ref: TenantRef): Promise<number[]> => {
    const member = new Hono<AppEnv>();
    member.use('*', hostStage(null, { resolve: async () => ref }));
    const portal = new Hono<AppEnv>();
    portal.use('*', portalHostStage({ domains: { get: async () => ref } }));
    return Promise.all(
      [member, portal].map(async (app) => {
        app.get('*', (c) => c.text('served'));
        return (await app.fetch(new Request(`https://shop.${run}.example.test/api/x`))).status;
      }),
    );
  };
  const ref = (status: TenantRef['status']): TenantRef => ({
    tenantId: newId(),
    status,
    databaseId: 'main',
    region: 'na',
    name: 'Elsewhere',
    branding: {} as TenantRef['branding'],
  });

  it('the role client only: staff code serves every region', async () => {
    deploy(undefined);
    const lines = misroutedLines();
    setDbRole('admin');
    expect(await statuses(ref('active'))).toEqual([200, 200]);
    expect(lines()).toEqual([]);
    setDbRole('client');
    expect(await statuses(ref('active'))).toEqual([404, 404]);
    expect(lines()).toHaveLength(1);
  });

  it('a closed tenant of another region is refused as closed, without a line', async () => {
    deploy(undefined);
    const lines = misroutedLines();
    expect(await statuses(ref('closed'))).toEqual([404, 404]);
    expect(lines()).toEqual([]);
  });

  it('a preview tenant is not served on the address of a closed tenant of another region', async () => {
    deploy(undefined);
    misroutedLines();
    const statusOn = async (own: TenantRef | null) => {
      const app = new Hono<AppEnv>();
      const here = { ...ref('active'), region: 'eu' };
      const resolve = async (_host: string, opts?: { previewTenant?: string }) =>
        opts?.previewTenant ? here : own;
      app.use('*', hostStage(null, { resolve }));
      app.get('*', (c) => c.text('served'));
      const url = `https://shop.${run}.example.test/api/x?__tenant=here`;
      return (await app.fetch(new Request(url))).status;
    };
    expect(await statusOn(ref('closed'))).toBe(404);
    expect(await statusOn({ ...ref('closed'), region: 'eu' })).toBe(200);
    expect(await statusOn(null)).toBe(200);
  });
});
