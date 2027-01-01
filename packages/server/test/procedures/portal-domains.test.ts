// `portalDomains.*` at the API level (T20ES03a, docs/design/part-20.md 2.23, 3.3 and 4.4; the page
// `settings/portal-domain` and its browser suite are deferred): a tenant admin requests a portal
// name with the hosting mock (the record to create; the name held by the portal project, not the
// client one), verifies it (pending, then active once the mock verifies), the portal answers on
// it, and removing it closes the name in this process, ends the sessions made on it and takes it
// off the hosting, while a session of the default portal host lives on. Each refusal of
// `request`; the feature, the grant and the session as for `domains.*`; the portal project's
// unavailable rule (production without HOSTING_PORTAL_PROJECT_ID, or a token without it): request
// and verify `NOT_FOUND` before anything is asked. The hosting adapter's two projects are proven
// here as well, the provider stubbed. Tenants and names of this file only; the hosting mock is
// driven by HOSTING_MOCK_VERIFIED (stubbed, undone after each case), never reset.
import { getTenantDb, PlatformApiError } from '@erp/db';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addDomain,
  checkDomain,
  HostingConflictError,
  HostingUnavailableError,
  mockHostedDomains,
  removeDomain,
} from '../../src/adapters/hosting.ts';
import { listDomains, requestDomain } from '../../src/custom-domains.ts';
import { appDomain, tenantDomain } from '../../src/domain.ts';
import { portalDomain, portalHostFor } from '../../src/portal/domain.ts';
import { readPortalSession, sessionHostOf } from '../../src/portal/session.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface DomainOut {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: string | null;
  failingSince: string | null;
  expiresAt: string | null;
  record: { type: string; name: string; value: string } | null;
}

const run = unique('pd');
/** A portal name of this file: under a parent no tenant's subdomain address has. */
const name = (label: string): string => `${label}.${run}.example.test`;

let a: Workspace;
let defaultHost: string;
let email: string;
let plain: { host: string; session: TestSession };
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  a = await crmWorkspace();
  await grantTenantFeature(a.tenantId, 'portal.domains');
  email = `pd-${run}@example.test`;
  await seedPortalUser({ tenantId: a.tenantId, email, status: 'active' });
  defaultHost = portalHostFor(a.host.split('.')[0] as string);
  // A tenant without `portal.domains`.
  const owner = `${unique('pdplain')}@example.test`;
  const seeded = await seedTenant({
    subdomain: unique('pdplain'),
    plan: 'standard',
    users: [owner],
  });
  plain = { host: seeded.host, session: await signInAs(owner, seeded.host) };
  app = testApp();
}, 60_000);

const call = <T>(procedure: string, input?: unknown) =>
  answer<T>(app.as(a.members.admin.session, a.host).call(procedure, input));
const request = (hostname: string) => call<DomainOut>('portalDomains.request', { hostname });
const verify = (hostname: string) => call<DomainOut>('portalDomains.verify', { hostname });
const remove = (hostname: string) =>
  call<{ hostname: string }>('portalDomains.remove', { hostname });
const list = async () => (await call<{ domains: DomainOut[] }>('portalDomains.list')).data.domains;

/** The issues of a `VALIDATION` answer, or the reason of a `CONFLICT`. */
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;
const reasonOf = (data: unknown) => (data as { data?: { reason?: string } }).data?.reason;
const codeOf = (data: unknown) => (data as { code?: string } | undefined)?.code;

/** A query in A's tenant database as the migrator. */
async function inA<T>(text: string, params: unknown[]): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

const sessionsOn = async (hostname: string): Promise<number> =>
  (
    await inA<{ n: string }>(
      'select count(*) as n from tenant.portal_sessions where tenant_id = $1::uuid and host = $2',
      [a.tenantId, hostname],
    )
  ).map((r) => Number(r.n))[0] ?? 0;

const auditOf = (hostname: string) =>
  inA<{ action: string; detail: Record<string, unknown> }>(
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [a.tenantId, hostname],
  );

async function bootstrap(portal: ReturnType<typeof portalApp>, host: string): Promise<number> {
  return (await portal.fetch(new Request(`https://${host}/api/portal/bootstrap`))).status;
}

/** The hosting provider stubbed: every call recorded, each answered with `body`. */
function stubProvider(body: Record<string, unknown> = { verified: true, misconfigured: false }) {
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal('fetch', async (input: URL | string | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://api.vercel.com'))
      calls.push({ method: init?.method ?? 'GET', url });
    return new Response(JSON.stringify(body), { status: 200 });
  });
  return calls;
}

describe('who may use portalDomains.*', () => {
  it('adds and verifies nothing for a tenant without portal.domains; list and remove ask for the grant alone', async () => {
    const as = app.as(plain.session, plain.host);
    const own = { hostname: name('plain') };
    expect((await as.call('portalDomains.request', own)).status).toBe(404);
    expect((await as.call('portalDomains.verify', own)).status).toBe(404);
    // This member has no `customize`; an admin's calls are in ../domains/names-end.test.ts.
    expect((await as.call('portalDomains.list')).status).toBe(403);
    expect((await as.call('portalDomains.remove', own)).status).toBe(403);
  });

  it('needs the grant customize, and a session', async () => {
    const viewer = app.as(a.members.viewer.session, a.host);
    for (const [path, input] of [
      ['portalDomains.list', undefined],
      ['portalDomains.request', { hostname: name('viewer') }],
      ['portalDomains.verify', { hostname: name('viewer') }],
      ['portalDomains.remove', { hostname: name('viewer') }],
    ] as const) {
      expect((await viewer.call(path, input)).status, path).toBe(403);
    }
    expect((await app.as(null, a.host).call('portalDomains.list')).status).toBe(401);
    expect(await list()).not.toContainEqual(expect.objectContaining({ hostname: name('viewer') }));
  });
});

describe('request, verify, the portal on the name, remove', () => {
  it('runs the whole flow and ends exactly the sessions made on the name', async () => {
    const n = name('help');
    const requested = await request(n);
    expect(requested.status).toBe(200);
    expect(requested.data).toMatchObject({
      hostname: n,
      status: 'pending',
      verifiedAt: null,
      failingSince: null,
      expiresAt: expect.any(String),
      record: { type: 'CNAME', name: n },
    });
    expect(await list()).toContainEqual(requested.data);
    expect(mockHostedDomains('portal')).toContain(n);
    expect(mockHostedDomains('client')).not.toContain(n);

    // The record is not there yet: still pending, and the portal does not answer on it.
    const early = await verify(n);
    expect(early.status).toBe(200);
    expect(early.data).toMatchObject({ status: 'pending', record: { type: 'CNAME', name: n } });
    const portal = portalApp();
    expect(await bootstrap(portal, n)).toBe(404);

    // The record is created: the name activates and the portal answers on it.
    vi.stubEnv('HOSTING_MOCK_VERIFIED', n);
    const done = await verify(n);
    expect(done.data).toMatchObject({ hostname: n, status: 'active', record: null });
    expect(done.data.verifiedAt).not.toBeNull();
    expect((await verify(n)).data.status).toBe('active');
    expect(await bootstrap(portal, n)).toBe(200);
    const onName = await portalSignIn(email, n);
    const onDefault = await portalSignIn(email, defaultHost);
    const me = (session: { cookie: string }, host: string) =>
      portal.as(session, host).call('portal.me');
    expect((await me(onName, n)).status).toBe(200);
    expect((await me(onDefault, defaultHost)).status).toBe(200);
    expect(await sessionsOn(n)).toBe(1);

    // Removal: the name is closed in this process at once, its sessions end, the hosting lets go.
    expect((await remove(n)).data).toEqual({ hostname: n });
    expect(await bootstrap(portal, n)).toBe(404);
    const onNameAfter = await me(onName, n);
    expect(onNameAfter.status).toBe(404);
    expect(codeOf(onNameAfter.data)).toBe('NOT_FOUND');
    expect((await me(onName, defaultHost)).status).toBe(401);
    // What a process still holding the name for up to 30 s reads: no session on that host.
    const token = onName.cookie.split('=')[1];
    expect(
      await readPortalSession(getTenantDb(a.tenantId), token, sessionHostOf(`https://${n}/`)),
    ).toBeNull();
    expect(await sessionsOn(n)).toBe(0);
    expect((await me(onDefault, defaultHost)).status).toBe(200);
    expect(mockHostedDomains('portal')).not.toContain(n);
    expect(await list()).not.toContainEqual(expect.objectContaining({ hostname: n }));
    expect(await auditOf(n)).toEqual([
      { action: 'portal.domain.request', detail: { hostname: n } },
      { action: 'portal.domain.activate', detail: { hostname: n, sessionsEnded: 0 } },
      { action: 'portal.domain.removed', detail: { hostname: n, sessionsEnded: 1 } },
    ]);
    // A name the tenant no longer has: NOT_FOUND.
    expect((await remove(n)).status).toBe(404);
    expect((await verify(n)).status).toBe(404);
  });
});

describe('the refusals of portalDomains.request', () => {
  it('refuses an invalid name, and one at or under the platform, tenant or portal domain before the platform is asked', async () => {
    for (const bad of ['not a host', '-bad-.example.test', 'a..example.test']) {
      const r = await request(bad);
      expect(r.status, bad).toBe(422);
      expect(issuesOf(r.data), bad).toEqual([{ path: 'hostname', code: 'invalid' }]);
    }
    // PORTAL_DOMAIN apart from the tenant domain: the platform knows nothing of it, so only the
    // check before it refuses `help.<portal domain>`.
    vi.stubEnv('PORTAL_DOMAIN', `portals-${run}.example`);
    for (const reserved of [
      `help.${portalDomain()}`,
      portalDomain(),
      `help.${tenantDomain()}`,
      tenantDomain(),
      `x.${appDomain()}`,
      a.host,
    ]) {
      const r = await request(reserved.toUpperCase());
      expect(r.status, reserved).toBe(422);
      expect(issuesOf(r.data), reserved).toEqual([{ path: 'hostname', code: 'reserved' }]);
    }
    expect(await list()).toEqual([]);
  });

  it('refuses a workspace domain at or under the portal domain before the platform is asked', async () => {
    // PORTAL_DOMAIN apart from the tenant domain: the platform would take `help.<portal domain>`
    // as a workspace domain, so only `requestDomain`'s own check refuses it.
    vi.stubEnv('PORTAL_DOMAIN', `wsportals-${run}.example`);
    const actor = { userId: a.members.admin.session.userId, staffId: null, requestId: `pd-${run}` };
    for (const reserved of [`help.${portalDomain()}`, portalDomain()]) {
      const refused = await requestDomain(a.tenantId, actor, reserved.toUpperCase()).then(
        () => null,
        (error: unknown) => error,
      );
      expect(refused, reserved).toBeInstanceOf(PlatformApiError);
      expect((refused as PlatformApiError).code, reserved).toBe('RESERVED_HOSTNAME');
      expect(mockHostedDomains('client'), reserved).not.toContain(reserved);
    }
    expect((await listDomains(a.tenantId)).map((d) => d.hostname)).toEqual([]);
  });

  it('refuses a name already taken, one the hosting holds elsewhere, and a sixth name', async () => {
    const own = name('own');
    expect((await request(own)).status).toBe(200);
    const again = await request(` ${own.toUpperCase()}. `);
    expect(again.status).toBe(409);
    expect(reasonOf(again.data)).toBe('hostname_taken');

    // The client hosting project holds the name: refused, and no row and no portal hosting kept.
    const held = name('held');
    await addDomain(held);
    try {
      const r = await request(held);
      expect(r.status).toBe(409);
      expect(reasonOf(r.data)).toBe('hostname_taken');
      expect(await list()).not.toContainEqual(expect.objectContaining({ hostname: held }));
      expect(mockHostedDomains('portal')).not.toContain(held);
    } finally {
      await removeDomain(held);
    }

    const more = [1, 2, 3, 4].map((i) => name(`more${i}`));
    for (const n of more) expect((await request(n)).status, n).toBe(200);
    const sixth = await request(name('sixth'));
    expect(sixth.status).toBe(422);
    expect(issuesOf(sixth.data)).toEqual([{ path: 'hostname', code: 'too_many' }]);
    for (const n of [own, ...more]) expect((await remove(n)).status, n).toBe(200);
    expect(await list()).toEqual([]);
  });
});

describe('the unavailable portal project', () => {
  it('in production without HOSTING_PORTAL_PROJECT_ID: request and verify NOT_FOUND, nothing asked; list answers', async () => {
    const pending = name('prod');
    expect((await request(pending)).status).toBe(200);
    const fresh = name('prodnew');
    // Production as a deployment has it: a tenant domain apart from the platform's.
    vi.stubEnv('DEPLOY_MODE', '');
    vi.stubEnv('TENANT_DOMAIN', tenantDomain());
    vi.stubEnv('APP_DOMAIN', `platform-${run}.example`);
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('HOSTING_API_TOKEN', '');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', '');
    const calls = stubProvider();
    for (const [answerOf, hostname] of [
      [request, fresh],
      [verify, pending],
    ] as const) {
      const r = await answerOf(hostname);
      expect(r.status, hostname).toBe(404);
      expect(codeOf(r.data), hostname).toBe('NOT_FOUND');
    }
    const listed = await list();
    expect(listed.map((d) => [d.hostname, d.status, d.record])).toEqual([
      [pending, 'pending', null],
    ]);
    expect(mockHostedDomains('portal')).not.toContain(fresh);
    expect(calls).toEqual([]);
    vi.unstubAllEnvs();
    expect((await remove(pending)).status).toBe(200);
  });

  it('with a token and no portal project: request and verify NOT_FOUND, no provider call; remove ends the row without asking the hosting', async () => {
    const pending = name('token');
    expect((await request(pending)).status).toBe(200);
    const fresh = name('tokennew');
    vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
    vi.stubEnv('HOSTING_PROJECT_ID', 'prj_client');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', '');
    const calls = stubProvider();
    expect((await request(fresh)).status).toBe(404);
    expect((await verify(pending)).status).toBe(404);
    expect((await list()).map((d) => [d.hostname, d.record])).toEqual([[pending, null]]);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await remove(pending)).status).toBe(200);
      expect(logged.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(
        /hosting was not asked/,
      );
    } finally {
      logged.mockRestore();
    }
    expect(await list()).toEqual([]);
    expect(calls).toEqual([]);
    expect(await auditOf(pending)).toEqual([
      { action: 'portal.domain.request', detail: { hostname: pending } },
      { action: 'portal.domain.removed', detail: { hostname: pending, sessionsEnded: 0 } },
    ]);
    // The mock still holds it: nothing asked the hosting. Taken off again for this file.
    vi.unstubAllEnvs();
    expect(mockHostedDomains('portal')).toContain(pending);
    await removeDomain(pending, 'portal');
  });
});

describe('the hosting adapter: two projects', () => {
  it('the mock keeps one set per project and refuses a name the other project holds', async () => {
    const n = name('split');
    await addDomain(n, 'portal');
    try {
      expect(mockHostedDomains('portal')).toContain(n);
      expect(mockHostedDomains()).not.toContain(n);
      await expect(addDomain(n)).rejects.toBeInstanceOf(HostingConflictError);
      await removeDomain(n);
      expect(mockHostedDomains('portal')).toContain(n);
    } finally {
      await removeDomain(n, 'portal');
    }
    await addDomain(n);
    try {
      await expect(addDomain(n, 'portal')).rejects.toBeInstanceOf(HostingConflictError);
      expect(mockHostedDomains('portal')).not.toContain(n);
    } finally {
      await removeDomain(n);
    }
  });

  it('the portal project is HOSTING_PORTAL_PROJECT_ID at the provider, never HOSTING_PROJECT_ID', async () => {
    vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
    vi.stubEnv('HOSTING_PROJECT_ID', 'prj_client');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_portal');
    const calls = stubProvider();
    const n = name('provider');
    expect((await addDomain(n, 'portal')).verified).toBe(true);
    expect((await checkDomain(n, 'portal')).verified).toBe(true);
    await removeDomain(n, 'portal');
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls.filter((x) => x.url.includes('/projects/'))) {
      expect(c.url).toContain('/projects/prj_portal/');
    }
    expect(calls.map((c) => c.method)).toEqual(expect.arrayContaining(['POST', 'GET', 'DELETE']));
    calls.length = 0;
    await checkDomain(n);
    expect(calls[0]?.url).toContain('/projects/prj_client/');
  });

  it('every portal-project call throws when it is unavailable, never an answer; the mock serves when it is set', async () => {
    const n = name('unavailable');
    const calls = stubProvider();
    const refused = async () => {
      await expect(addDomain(n, 'portal')).rejects.toBeInstanceOf(HostingUnavailableError);
      await expect(checkDomain(n, 'portal')).rejects.toBeInstanceOf(HostingUnavailableError);
      await expect(removeDomain(n, 'portal')).rejects.toBeInstanceOf(HostingUnavailableError);
    };
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', '');
    vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
    vi.stubEnv('HOSTING_PROJECT_ID', 'prj_client');
    await refused();
    vi.stubEnv('HOSTING_API_TOKEN', '');
    vi.stubEnv('APP_ENV', 'production');
    await refused();
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('VERCEL_ENV', 'production');
    await refused();
    expect(calls).toEqual([]);
    // Set, without a token: the mock answers, in production too.
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_portal');
    expect((await addDomain(n, 'portal')).verified).toBe(false);
    await removeDomain(n, 'portal');
    expect(mockHostedDomains('portal')).not.toContain(n);
  });
});
