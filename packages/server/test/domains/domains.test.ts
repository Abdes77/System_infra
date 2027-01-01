// Custom domains (step S097, SPEC R61): a tenant admin requests a domain, the mock hosting says
// whether its DNS record verifies, and only an active domain answers for the tenant. Another
// tenant can neither request nor activate a hostname that is taken; removing a domain stops
// resolution. The hosting is the mock, driven by `setMockDomains`.
import { platformApi, resolveTenant } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockHostedDomains, setMockDomains } from '../../src/adapters/hosting.ts';
import { jobs } from '../../src/cron.ts';
import { domainRecheckJob, recheckPendingDomains } from '../../src/custom-domains.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  setMockDomains({});
});

interface DomainOut {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: string | null;
  record: { type: string; name: string; value: string } | null;
}

const app = testApp();
let a: Workspace;
let b: Workspace;
/** A tenant that never gets the feature. */
let plain: Workspace;

async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'domains.custom',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"domains.custom": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"domains.custom": true}'::jsonb`,
      [tenantId],
    );
  });
}

const host = (label = 'shop') => `${unique(label)}.example.test`;
const admin = (w: Workspace) => app.as(w.members.admin.session, w.host);
const call = <T>(w: Workspace, procedure: string, input?: unknown) =>
  answer<T>(admin(w).call(procedure, input));
const request = (w: Workspace, hostname: string) =>
  call<DomainOut>(w, 'domains.request', { hostname });
const verify = (w: Workspace, hostname: string) =>
  call<DomainOut>(w, 'domains.verify', { hostname });
const list = async (w: Workspace) =>
  (await call<{ domains: DomainOut[] }>(w, 'domains.list')).data.domains;
/** The `branding.get` answer on a hostname: what a visitor of that address sees. */
const visit = (hostname: string) => app.as(null, hostname).call('branding.get');
const auditActions = (tenantId: string, hostname: string) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      'select action from tenant.audit_log where object_id = $1 order by at, id',
      [hostname],
    );
    await c.query('commit');
    return rows.map((r) => String(r.action));
  });

beforeAll(async () => {
  a = await crmWorkspace();
  b = await crmWorkspace();
  plain = await crmWorkspace(await seedPlan(['core', 'builder']));
  await grant(a.tenantId);
  await grant(b.tenantId);
}, 180_000);
beforeEach(() => setMockDomains({}));

describe('who may use the procedures', () => {
  it('answers NOT_FOUND for a tenant without the feature, like an unknown path', async () => {
    const r = await call(plain, 'domains.list');
    expect(r.status).toBe(404);
    expect((await request(plain, host())).status).toBe(404);
  });

  it('needs the grant customize: a viewer is refused', async () => {
    const viewer = app.as(a.members.viewer.session, a.host);
    for (const [path, input] of [
      ['domains.list', undefined],
      ['domains.request', { hostname: host() }],
      ['domains.verify', { hostname: host() }],
      ['domains.remove', { hostname: host() }],
    ] as const) {
      expect((await viewer.call(path, input)).status, path).toBe(403);
    }
  });

  it('needs a session', async () => {
    expect((await app.as(null, a.host).call('domains.list')).status).toBe(401);
  });
});

describe('request, verify, resolve', () => {
  it('shows the record to create, and the host resolves only after it verifies', async () => {
    const name = host();
    const requested = await request(a, name);
    expect(requested.status).toBe(200);
    expect(requested.data).toMatchObject({
      hostname: name,
      status: 'pending',
      verifiedAt: null,
      record: { type: 'CNAME', name },
    });
    expect(await list(a)).toEqual([requested.data]);
    expect(mockHostedDomains()).toContain(name);

    // A pending domain does not resolve, on the API or through resolveTenant.
    expect(await resolveTenant(name)).toBeNull();
    expect((await visit(name)).status).toBe(404);

    // The DNS record is not there yet: still pending.
    const early = await verify(a, name);
    expect(early.status).toBe(200);
    expect(early.data.status).toBe('pending');
    expect(early.data.record).not.toBeNull();
    expect(await resolveTenant(name)).toBeNull();

    // The record is created: the domain activates and answers for the tenant.
    setMockDomains({ [name]: { verified: true } });
    const done = await verify(a, name);
    expect(done.data).toMatchObject({ hostname: name, status: 'active', record: null });
    expect(done.data.verifiedAt).not.toBeNull();
    expect((await resolveTenant(name))?.tenantId).toBe(a.tenantId);
    const seen = await visit(name);
    expect(seen.status).toBe(200);
    expect(seen.data).toMatchObject({ name: expect.any(String) });
    expect((await list(a)).find((d) => d.hostname === name)?.status).toBe('active');
    expect(await auditActions(a.tenantId, name)).toEqual(['domain.request', 'domain.activate']);

    // Verifying an active domain is a no-op.
    expect((await verify(a, name)).data.status).toBe('active');
  });

  it('shows a record the hosting scripted', async () => {
    const name = host();
    setMockDomains({
      [name]: { verified: false, record: { type: 'TXT', name: `_verify.${name}`, value: 'proof' } },
    });
    expect((await request(a, name)).data.record).toEqual({
      type: 'TXT',
      name: `_verify.${name}`,
      value: 'proof',
    });
  });

  it('normalises the name: spaces, case and a final dot', async () => {
    const name = host();
    const r = await request(a, `  ${name.toUpperCase()}.  `);
    expect(r.status).toBe(200);
    expect(r.data.hostname).toBe(name);
  });

  it.each([
    ['not a name', 'not a name', 'invalid'],
    ['a single label', 'localhost', 'invalid'],
    ['an address', '10.0.0.1', 'invalid'],
    ['a url', 'https://example.test/x', 'invalid'],
    ['an empty name', '', 'invalid'],
    ['the app domain', process.env.APP_DOMAIN ?? 'erp.test', 'reserved'],
    [
      'a name under the app domain',
      `x${unique('')}.${process.env.APP_DOMAIN ?? 'erp.test'}`,
      'reserved',
    ],
  ])('refuses %s', async (_what, hostname, code) => {
    const r = await request(a, hostname);
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject({ data: { issues: [{ path: 'hostname', code }] } });
  });

  it('refuses a name the tenant or any tenant has, and one the tenant itself already holds', async () => {
    const name = host();
    expect((await request(a, name)).status).toBe(200);
    const again = await request(a, name);
    expect(again.status).toBe(409);
    expect(again.data).toMatchObject({ data: { reason: 'hostname_taken' } });
    // The workspace's own address is taken too.
    expect((await request(a, a.host)).status).toBe(422);
  });

  it('refuses a name whose first label is app: the client takes it for the shared address', async () => {
    const r = await request(a, `app.${unique('co')}.example.test`);
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject({ data: { issues: [{ path: 'hostname', code: 'reserved' }] } });
    // A label that only starts with app is fine.
    expect((await request(a, `apps.${unique('co')}.example.test`)).status).toBe(200);
  });

  it('refuses a name the hosting already holds, and keeps no row for it', async () => {
    const name = host();
    setMockDomains({ [name]: { verified: true, taken: true } });
    const r = await request(a, name);
    expect(r.status).toBe(409);
    expect(r.data).toMatchObject({ data: { reason: 'hostname_taken' } });
    expect(await list(a)).not.toContainEqual(expect.objectContaining({ hostname: name }));
    expect(await resolveTenant(name)).toBeNull();
    expect(mockHostedDomains()).not.toContain(name);
  });

  it('gives a name asked for by two tenants at once to exactly one of them', async () => {
    const name = host();
    const api = platformApi();
    const results = await Promise.allSettled([
      api.domain_request(a.tenantId, name),
      api.domain_request(b.tenantId, name),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: 'HOSTNAME_TAKEN' });
    for (const t of [a, b]) await api.domain_activate(t.tenantId, name, true);
  });

  it('answers NOT_FOUND for a domain the tenant does not have', async () => {
    expect((await verify(a, host())).status).toBe(404);
    expect((await call(a, 'domains.remove', { hostname: host() })).status).toBe(404);
    // A subdomain row is not a custom domain.
    expect((await call(a, 'domains.remove', { hostname: a.host })).status).toBe(404);
    expect((await resolveTenant(a.host))?.tenantId).toBe(a.tenantId);
  });

  it('takes a session of the tenant on the custom host, and refuses one issued for another tenant', async () => {
    const name = host();
    await request(a, name);
    setMockDomains({ [name]: { verified: true } });
    await verify(a, name);
    // The cookie is host-only, so a browser signs in again on the custom host; the server accepts
    // a session whose tenant is the host's tenant (tenancy.md 6.2) and no other.
    expect((await app.as(a.members.admin.session, name).call('domains.list')).status).toBe(200);
    expect((await app.as(b.members.admin.session, name).call('domains.list')).status).toBe(401);
  });
});

describe('another tenant', () => {
  it('cannot request a taken hostname, nor activate or remove it', async () => {
    const name = host();
    await request(a, name);

    const taken = await request(b, name);
    expect(taken.status).toBe(409);
    expect(JSON.stringify(taken.data)).not.toContain(a.tenantId);

    // The platform function trusts the tenant id it is given; it still changes only that tenant's rows.
    const api = platformApi();
    expect(await api.domain_activate(b.tenantId, name)).toEqual([]);
    expect(await api.domain_activate(b.tenantId, name, true)).toEqual([]);
    await expect(api.domain_request(b.tenantId, name)).rejects.toMatchObject({
      code: 'HOSTNAME_TAKEN',
    });

    setMockDomains({ [name]: { verified: true } });
    expect((await verify(b, name)).status).toBe(404);
    expect((await call(b, 'domains.remove', { hostname: name })).status).toBe(404);

    // A's domain is still there, still pending, and does not resolve.
    expect((await list(a)).find((d) => d.hostname === name)?.status).toBe('pending');
    expect(await resolveTenant(name)).toBeNull();
    expect(await list(b)).not.toContainEqual(expect.objectContaining({ hostname: name }));

    // Once A has it active it answers for A, never for B.
    await verify(a, name);
    expect((await resolveTenant(name))?.tenantId).toBe(a.tenantId);
    expect((await request(b, name)).status).toBe(409);
  });

  it('is not shown the domains of this tenant', async () => {
    const name = host();
    await request(a, name);
    expect(JSON.stringify(await list(b))).not.toContain(name);
  });
});

describe('remove', () => {
  it('stops resolution and takes the name off the hosting', async () => {
    const name = host();
    await request(a, name);
    setMockDomains({ [name]: { verified: true } });
    await verify(a, name);
    expect((await resolveTenant(name))?.tenantId).toBe(a.tenantId);

    const removed = await call(a, 'domains.remove', { hostname: name });
    expect(removed.status).toBe(200);
    expect(removed.data).toEqual({ hostname: name });
    expect(await resolveTenant(name)).toBeNull();
    expect((await visit(name)).status).toBe(404);
    expect(mockHostedDomains()).not.toContain(name);
    expect(await list(a)).not.toContainEqual(expect.objectContaining({ hostname: name }));
    expect(await auditActions(a.tenantId, name)).toEqual([
      'domain.request',
      'domain.activate',
      'domain.remove',
    ]);
    // The name is free again: for this tenant as before, for another one with a proof of its own
    // (./names-change-hands.test.ts).
    const other = await request(b, name);
    expect(other.status).toBe(409);
    expect(other.data).toMatchObject({ data: { reason: 'hostname_proof' } });
    expect((await request(a, name)).status).toBe(200);
    await call(a, 'domains.remove', { hostname: name });
  });

  it('removes a pending domain too', async () => {
    const name = host();
    await request(a, name);
    expect((await call(a, 'domains.remove', { hostname: name })).status).toBe(200);
    expect(await list(a)).not.toContainEqual(expect.objectContaining({ hostname: name }));
  });
});

describe('the platform functions', () => {
  it('refuse a tenant that does not exist', async () => {
    await expect(
      platformApi().domain_request('0190f300-0000-7000-8000-00000000dead', host()),
    ).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });
  });

  it('refuse a hostname that is not lower case, and the eleventh domain', async () => {
    const api = platformApi();
    await expect(api.domain_request(a.tenantId, 'Upper.example.test')).rejects.toMatchObject({
      code: 'INVALID_HOSTNAME',
    });
    const own = (await api.domain_activate(a.tenantId, null)).length;
    for (let i = own; i < 10; i++) await api.domain_request(a.tenantId, host());
    await expect(api.domain_request(a.tenantId, host())).rejects.toMatchObject({
      code: 'TOO_MANY_DOMAINS',
    });
    for (const d of await api.domain_activate(a.tenantId, null)) {
      await api.domain_activate(a.tenantId, d.hostname, true);
    }
    expect(await api.domain_activate(a.tenantId, null)).toEqual([]);
  });
});

describe('the scheduled re-check', () => {
  it('is one of the jobs of the scheduled route', () => {
    expect(jobs.map((j) => j.name)).toContain('domain-recheck');
  });

  it('activates the pending domains that now verify, and only those', async () => {
    const ok = host();
    const waiting = host();
    await request(a, ok);
    await request(a, waiting);
    setMockDomains({ [ok]: { verified: true } });
    expect(await recheckPendingDomains(a.tenantId)).toEqual([ok]);
    expect((await resolveTenant(ok))?.tenantId).toBe(a.tenantId);
    expect(await resolveTenant(waiting)).toBeNull();
    expect(await recheckPendingDomains(a.tenantId)).toEqual([]);
    expect((await auditActions(a.tenantId, ok)).at(-1)).toBe('domain.activate');
  });

  it('runs as a job and leaves a workspace without the feature alone', async () => {
    const name = host();
    await request(a, name);
    setMockDomains({ [name]: { verified: true } });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features || '{"domains.custom": false}'::jsonb
          where tenant_id = $1`,
        [a.tenantId],
      ),
    );
    await domainRecheckJob().run(a.tenantId, { remainingMs: () => 1000, expired: () => false });
    expect(await resolveTenant(name)).toBeNull();
    await grant(a.tenantId);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features || '{"domains.custom": true}'::jsonb
          where tenant_id = $1`,
        [a.tenantId],
      ),
    );
    await domainRecheckJob().run(a.tenantId, { remainingMs: () => 1000, expired: () => false });
    expect((await resolveTenant(name))?.tenantId).toBe(a.tenantId);
  });
});
