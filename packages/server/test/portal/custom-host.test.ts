// A tenant's own portal names (T20ES02, docs/design/part-20.md 2.3, 2.7, 2.23 and 4.2): an active
// name answers the portal API exactly as the tenant's default portal host, with case, a port and a
// trailing dot the same; a pending, unknown, removed name, a closed tenant's and a tenant's without
// `portal.domains` answer 404; a workspace host and a workspace custom domain never reach the portal
// API and a portal name never the member API; the preview name counts for nothing on a custom name;
// a portal session is read only on the host it was made on (tenancy §6.7); the custom names are
// cached 30 s per process, found rows only, and `dropPortalDomain` forgets one at once. The cache
// is proven through an injected reader and clock, never a module mock. Names are made with T20ES01's
// wrappers, under a parent of this file's own; tenants of this file only.
import { platformApi, resolveTenant, type TenantRef } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantDomain } from '../../src/domain.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { RUNTIME_TTL_MS } from '../../src/middleware/runtime.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import {
  dropPortalDomain,
  type PortalDomainRead,
  portalDomainResolver,
  portalHostStage,
  resolvePortalHost,
} from '../../src/portal/host.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

const run = newId().replaceAll('-', '').slice(-10);
/** A portal name of this file: under a parent no tenant's subdomain address has. */
const name = (label: string): string => `${label}.cph${run}.example.test`;
const api = platformApi();

const tenants: TestTenant[] = [];
/** Every name this file made, with its tenant, removed again at the end. */
const made: { tenantId: string; hostname: string }[] = [];

async function tenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  tenants.push(t);
  return t;
}

/** Requests `hostname` for the tenant and, unless `pending`, activates it. */
async function portalName(
  t: TestTenant,
  hostname: string,
  status: 'pending' | 'active' = 'active',
): Promise<string> {
  await api.portal_domain_request(t.tenantId, hostname);
  made.push({ tenantId: t.tenantId, hostname });
  if (status === 'active') await api.portal_domain_activate(t.tenantId, hostname);
  return hostname;
}

const defaultHost = (t: TestTenant): string => `${t.subdomain}.${portalDomain()}`;

let a: TestTenant;
let b: TestTenant;
let keyless: TestTenant;
let closed: TestTenant;
let email: string;
const names = {
  a: name('help'),
  pending: name('pending'),
  removed: name('removed'),
  keyless: name('keyless'),
  closed: name('closed'),
  unknown: name('nobody'),
  workspace: name('ws'),
};

beforeAll(async () => {
  [a, b, keyless, closed] = await Promise.all([tenant(), tenant(), tenant(), tenant()]);
  email = `custom-${run}@example.test`;
  await seedPortalUser({ tenantId: a.tenantId, email, status: 'active' });
  for (const t of [b, keyless, closed]) {
    await seedPortalUser({ tenantId: t.tenantId, email: `u-${run}@example.test` });
  }
  for (const t of [a, b, closed]) await grantTenantFeature(t.tenantId, 'portal.domains');
  await portalName(a, names.a);
  await portalName(a, names.pending, 'pending');
  await portalName(keyless, names.keyless);
  await portalName(closed, names.closed);
  // A's workspace custom domain: a workspace name, never a portal one.
  await api.domain_request(a.tenantId, names.workspace);
  await api.domain_activate(a.tenantId, names.workspace);
  await withConn('migrator', 'platform', (c) =>
    c.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [closed.tenantId]),
  );
});

afterAll(async () => {
  for (const { tenantId, hostname } of made) {
    await api.portal_domain_deactivate(tenantId, hostname).catch(() => {});
  }
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_domains where hostname = $1', [names.workspace]),
  );
  for (const t of tenants) await purgeTenant(t.tenantId);
});

async function bootstrap(
  app: ReturnType<typeof portalApp>,
  host: string,
  init: { query?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.fetch(
    new Request(`https://${host}/api/portal/bootstrap${init.query ?? ''}`, {
      headers: init.headers,
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const codeOf = (body: Record<string, unknown>): unknown =>
  (body.json as { code?: string } | undefined)?.code ?? body.code;

describe('a custom portal name on the portal API', () => {
  it("an active name of A answers A's bootstrap as A's default portal host, with case, a port and a trailing dot the same", async () => {
    const app = portalApp();
    const own = await bootstrap(app, defaultHost(a));
    expect(own.status).toBe(200);
    for (const host of [
      names.a,
      names.a.toUpperCase(),
      `${names.a}:8443`,
      `${names.a}.`,
      `${names.a.toUpperCase()}.:8443`,
    ]) {
      const answer = await bootstrap(app, host);
      expect(answer.status, host).toBe(200);
      expect(answer.body, host).toEqual(own.body);
    }
  });

  it("pending, unknown, removed, a closed tenant's and a key-less tenant's names answer 404", async () => {
    const removed = await portalName(a, names.removed);
    const app = portalApp();
    expect((await bootstrap(app, removed)).status).toBe(200);
    await api.portal_domain_deactivate(a.tenantId, removed);
    dropPortalDomain(removed);
    // The key-less tenant's own default host still answers: only its custom name is closed.
    expect((await bootstrap(app, defaultHost(keyless))).status).toBe(200);
    for (const host of [names.pending, names.unknown, removed, names.closed, names.keyless]) {
      const answer = await bootstrap(app, host);
      expect(answer.status, host).toBe(404);
      expect(codeOf(answer.body), host).toBe('NOT_FOUND');
    }
    // The closed tenant's name is found as closed, and the host stage answers 404 for it.
    expect((await resolvePortalHost(names.closed))?.status).toBe('closed');
  });

  it("A's workspace host and A's active workspace custom domain answer 404 on the portal API", async () => {
    expect((await resolveTenant(names.workspace))?.tenantId).toBe(a.tenantId);
    const app = portalApp();
    for (const host of [a.host, names.workspace, `${a.subdomain}.${tenantDomain()}`]) {
      const answer = await bootstrap(app, host);
      expect(answer.status, host).toBe(404);
      expect(codeOf(answer.body), host).toBe('NOT_FOUND');
    }
  });

  it("A's portal name answers 404 on the member API", async () => {
    const member = testApp();
    expect((await member.as(null, a.host).call('me.get')).status).toBe(401);
    const answer = await member.as(null, names.a).call('me.get');
    expect(answer.status).toBe(404);
    expect((answer.data as { code?: string } | undefined)?.code).toBe('NOT_FOUND');
  });

  it('a preview name on a custom name changes nothing', async () => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', '');
    const app = portalApp();
    const own = await bootstrap(app, names.a);
    expect(own.status).toBe(200);
    expect(
      await bootstrap(app, names.a, {
        query: `?__tenant=${b.subdomain}`,
        headers: { 'x-tenant': b.subdomain },
      }),
    ).toEqual(own);
    // B's default host differs, so the preview name would have shown in the answer.
    expect((await bootstrap(app, defaultHost(b))).body).not.toEqual(own.body);
    for (const host of [names.unknown, names.pending]) {
      expect((await bootstrap(app, host, { headers: { 'x-tenant': a.subdomain } })).status).toBe(
        404,
      );
    }
  });
});

describe('a portal session works only on the host it was made on', () => {
  it('a session of the default host is refused on the custom name and the reverse; each works on its own host', async () => {
    const onDefault = await portalSignIn(email, defaultHost(a));
    const onCustom = await portalSignIn(email, names.a);
    const app = portalApp();
    const me = (session: { cookie: string }, host: string) =>
      app.as(session, host).call('portal.me');
    expect((await me(onDefault, defaultHost(a))).status).toBe(200);
    expect((await me(onCustom, names.a)).status).toBe(200);
    expect((await me(onCustom, `${names.a.toUpperCase()}.:8443`)).status).toBe(200);
    const refused = [await me(onDefault, names.a), await me(onCustom, defaultHost(a))];
    for (const answer of refused) {
      expect(answer.status).toBe(401);
      expect((answer.data as { code?: string }).code).toBe('UNAUTHENTICATED');
    }
    // Signing out on the other host does not end the session: the sign-out reads on its host.
    expect((await app.as(onDefault, names.a).post('/api/portal/signout', {})).status).toBe(200);
    expect((await me(onDefault, defaultHost(a))).status).toBe(200);
    expect((await app.as(onDefault, defaultHost(a)).post('/api/portal/signout', {})).status).toBe(
      200,
    );
    expect((await me(onDefault, defaultHost(a))).status).toBe(401);
    expect((await me(onCustom, names.a)).status).toBe(200);
  });
});

describe('the cache of custom names (this process)', () => {
  /** A small app: the portal host stage with an injected resolver, answering the tenant id. */
  function stageApp(read: PortalDomainRead, now: () => number) {
    const domains = portalDomainResolver({ read, now });
    const app = new Hono<AppEnv>();
    app.use('*', portalHostStage({ domains }));
    app.get('*', (c) => c.json({ tenantId: c.get('host').tenant?.id }));
    const visit = async (host: string): Promise<number> =>
      (await app.fetch(new Request(`https://${host}/api/portal/bootstrap`))).status;
    return { domains, visit };
  }

  function counting(): { read: PortalDomainRead; asked: string[] } {
    const asked: string[] = [];
    const read: PortalDomainRead = (hostname) => {
      asked.push(hostname);
      return api.portal_domain_resolve(hostname);
    };
    return { read, asked };
  }

  it('a found row is read once within 30 s and again after; a null is never cached', async () => {
    let clock = 1_000_000;
    const { read, asked } = counting();
    const { visit } = stageApp(read, () => clock);
    expect(await visit(names.a)).toBe(200);
    clock += RUNTIME_TTL_MS - 1;
    expect(await visit(names.a.toUpperCase())).toBe(200);
    expect(await visit(`${names.a}.:8443`)).toBe(200);
    expect(asked).toEqual([names.a]);
    clock += 1;
    expect(await visit(names.a)).toBe(200);
    expect(asked).toEqual([names.a, names.a]);
    for (let i = 0; i < 3; i += 1) {
      expect(await visit(names.unknown)).toBe(404);
      expect(await visit(names.pending)).toBe(404);
    }
    expect(asked.filter((h) => h === names.unknown)).toHaveLength(3);
    expect(asked.filter((h) => h === names.pending)).toHaveLength(3);
  });

  it('the drop makes the next request ask again, also for a read the drop overtook', async () => {
    const { read, asked } = counting();
    const { domains, visit } = stageApp(read, () => 0);
    expect(await visit(names.a)).toBe(200);
    expect(await visit(names.a)).toBe(200);
    expect(asked).toHaveLength(1);
    dropPortalDomain(`${names.a.toUpperCase()}.:8443`);
    expect(await visit(names.a)).toBe(200);
    expect(asked).toHaveLength(2);
    // A read that a drop overtook is not kept.
    let dropDuring = true;
    const racing = portalDomainResolver({
      now: () => 0,
      read: async (hostname) => {
        asked.push(hostname);
        const ref: TenantRef | null = await api.portal_domain_resolve(hostname);
        if (dropDuring) dropPortalDomain(hostname);
        dropDuring = false;
        return ref;
      },
    });
    expect((await racing.get(names.a))?.tenantId).toBe(a.tenantId);
    expect((await racing.get(names.a))?.tenantId).toBe(a.tenantId);
    expect((await racing.get(names.a))?.tenantId).toBe(a.tenantId);
    expect(asked).toHaveLength(4);
    expect((await domains.get(names.a))?.tenantId).toBe(a.tenantId);
  });

  it('a name that can never be a portal name asks nothing', async () => {
    const { read, asked } = counting();
    const domains = portalDomainResolver({ read, now: () => 0 });
    for (const host of [
      a.host,
      `x.${a.host}`,
      tenantDomain(),
      portalDomain(),
      `x.y.${portalDomain()}`,
      `${names.a}..`,
      'not a host',
      `${names.a}/path`,
      'münchen.example.test',
      '',
    ]) {
      expect(await resolvePortalHost(host, { domains }), host).toBeNull();
    }
    expect(asked).toEqual([]);
  });
});
