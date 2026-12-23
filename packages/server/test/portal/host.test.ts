// The portal's host stage (T20AS02, docs/design/part-20.md 2.3, 4.2): a portal host
// `<label>.<portal domain>` answers the tenant of `<label>.<tenant domain>`, with case, a port and
// a trailing dot ignored; two labels, an unknown or reserved label, a closed tenant, a workspace
// host and the portal domain itself are 404; the preview name counts only where the member API
// honours it. Tenants of this file only, on the suite's tenant domain.
import { resolveTenant } from '@erp/db';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantDomain } from '../../src/domain.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { portalHostStage, resolvePortalHost } from '../../src/portal/host.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

let a: TestTenant;
let b: TestTenant;
let closed: TestTenant;

beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  closed = await createTestTenant({ status: 'closed' });
});

afterAll(async () => {
  for (const t of [a, b, closed]) if (t) await purgeTenant(t.tenantId);
});

/** A small app: the portal host stage, then one route that answers what it set. */
const app = new Hono<AppEnv>();
app.use('*', portalHostStage());
app.get('*', (c) => {
  const host = c.get('host');
  return c.json({
    scope: host.scope,
    hostname: host.hostname,
    tenantId: host.tenant?.id,
    subdomain: host.tenant?.subdomain,
    workspace: host.workspace,
  });
});

const portalHost = (t: TestTenant): string => `${t.subdomain}.${portalDomain()}`;

async function visit(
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

describe('portalHostStage', () => {
  it('a portal host answers its tenant, with the label as the subdomain, never as the staff workspace host', async () => {
    for (const t of [a, b]) {
      const { status, body } = await visit(portalHost(t));
      expect(status).toBe(200);
      // `workspace` is false: a portal host is never the staff workspace's alias (main's
      // `HostInfo.workspace`, T20A merge of main), so no workspace-only rule applies to it.
      expect(body).toEqual({
        scope: 'tenant',
        hostname: portalHost(t),
        tenantId: t.tenantId,
        subdomain: t.subdomain,
        workspace: false,
      });
    }
  });

  it('case, a port and a trailing dot give the same tenant', async () => {
    const host = portalHost(a);
    for (const on of [
      host.toUpperCase(),
      `${host}:8443`,
      `${host}.`,
      `${host.toUpperCase()}.:8443`,
    ]) {
      const { status, body } = await visit(on);
      expect(status, on).toBe(200);
      expect(body.tenantId, on).toBe(a.tenantId);
      expect(body.subdomain, on).toBe(a.subdomain);
    }
  });

  it('two labels, an unknown or reserved label, a closed tenant, a workspace host and the portal domain are 404', async () => {
    const hosts = [
      `x.${portalHost(a)}`,
      `${a.subdomain}.${a.subdomain}.${portalDomain()}`,
      `nobody-${a.subdomain}.${portalDomain()}`,
      `app.${portalDomain()}`,
      `admin.${portalDomain()}`,
      portalHost(closed),
      a.host,
      `${a.subdomain}.${tenantDomain()}`,
      portalDomain(),
      `${portalHost(a)}..`,
      `${a.subdomain}.portal-x.${tenantDomain()}`,
    ];
    for (const host of hosts) {
      const { status, body } = await visit(host);
      expect(status, host).toBe(404);
      expect((body.json as { code?: string } | undefined)?.code ?? body.code, host).toBe(
        'NOT_FOUND',
      );
    }
  });

  it('honours the preview name with APP_ENV=development, on a portal host only', async () => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', '');
    const byQuery = await visit(portalHost(a), { query: `?__tenant=${b.subdomain.toUpperCase()}` });
    expect(byQuery.status).toBe(200);
    expect(byQuery.body.tenantId).toBe(b.tenantId);
    expect(byQuery.body.subdomain).toBe(b.subdomain);
    const byHeader = await visit(`nobody.${portalDomain()}`, {
      headers: { 'x-tenant': b.subdomain },
    });
    expect(byHeader.status).toBe(200);
    expect(byHeader.body.tenantId).toBe(b.tenantId);
    // An unknown preview name replaces the host and has no fall-back.
    expect((await visit(portalHost(a), { query: '?__tenant=nobody-at-all' })).status).toBe(404);
    // A closed tenant stays closed by preview name too.
    expect((await visit(portalHost(a), { query: `?__tenant=${closed.subdomain}` })).status).toBe(
      404,
    );
    // Not a portal host: the preview name does not make it one.
    expect((await visit(a.host, { headers: { 'x-tenant': b.subdomain } })).status).toBe(404);
    expect((await visit(portalDomain(), { headers: { 'x-tenant': b.subdomain } })).status).toBe(
      404,
    );
  });

  it('ignores the preview name with APP_ENV=production', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', '');
    const res = await visit(portalHost(a), {
      query: `?__tenant=${b.subdomain}`,
      headers: { 'x-tenant': b.subdomain },
    });
    expect(res.status).toBe(200);
    expect(res.body.tenantId).toBe(a.tenantId);
    expect(res.body.subdomain).toBe(a.subdomain);
    expect(
      (await visit(`nobody.${portalDomain()}`, { query: `?__tenant=${b.subdomain}` })).status,
    ).toBe(404);
  });

  it('ignores the preview name with VERCEL_ENV=production', async () => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', 'production');
    const res = await visit(portalHost(a), { headers: { 'x-tenant': b.subdomain } });
    expect(res.status).toBe(200);
    expect(res.body.tenantId).toBe(a.tenantId);
    expect(res.body.subdomain).toBe(a.subdomain);
  });
});

describe('resolvePortalHost', () => {
  it('answers a portal host and nothing else', async () => {
    expect((await resolvePortalHost(portalHost(a)))?.tenantId).toBe(a.tenantId);
    expect(await resolvePortalHost(a.host)).toBeNull();
    expect(await resolvePortalHost(portalDomain())).toBeNull();
    expect(await resolvePortalHost(`x.${portalHost(a)}`)).toBeNull();
  });

  it('follows a set PORTAL_DOMAIN', async () => {
    vi.stubEnv('PORTAL_DOMAIN', 'clients.portal-test.example:3002');
    expect((await resolvePortalHost(`${a.subdomain}.clients.portal-test.example`))?.tenantId).toBe(
      a.tenantId,
    );
    expect(await resolvePortalHost(`${a.subdomain}.portal.${tenantDomain()}`)).toBeNull();
  });
});

describe('test hosting (DEPLOY_MODE=test)', () => {
  // The client project's host is one label under the shared platform domain, so its portal
  // twin `<that label>.portal.vercel.app` maps to it: only `resolveWorkspace` keeps it from
  // resolving, even with a `tenant_domains` row for the platform host (review of T20AS02).
  const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const APP_LABEL = `erp-pt${tag()}`;
  const WS_LABEL = `ws-pt${tag()}`;
  const APP = `${APP_LABEL}.vercel.app`;
  const WS = `${WS_LABEL}.vercel.app`;

  function honour(): void {
    for (const [name, value] of Object.entries({
      DEPLOY_MODE: 'test',
      APP_ENV: 'staging',
      TENANT_DOMAIN: 'vercel.app',
      APP_DOMAIN: APP,
      ADMIN_HOST: `erp-pa${tag()}.vercel.app`,
      PORTAL_DOMAIN: '',
      VERCEL_ENV: 'preview',
    })) {
      vi.stubEnv(name, value);
    }
  }

  beforeAll(async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         select h, $2::uuid, 'subdomain', 'active', now() from unnest($1::text[]) h`,
        [[APP, WS], a.tenantId],
      ),
    );
  });

  afterAll(async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.tenant_domains where hostname = any($1::text[])', [[APP, WS]]),
    );
  });

  it('the portal twin of the platform host finds no tenant, by host or by preview name', async () => {
    honour();
    expect(portalDomain()).toBe('portal.vercel.app');
    // The rows bite without the wrapper, and an ordinary workspace label still maps.
    expect((await resolveTenant(APP))?.tenantId).toBe(a.tenantId);
    expect((await resolvePortalHost(`${WS_LABEL}.portal.vercel.app`))?.tenantId).toBe(a.tenantId);
    expect((await visit(`${WS_LABEL}.portal.vercel.app`)).status).toBe(200);

    expect(await resolvePortalHost(`${APP_LABEL}.portal.vercel.app`)).toBeNull();
    expect(
      await resolvePortalHost(`${WS_LABEL}.portal.vercel.app`, { previewTenant: APP_LABEL }),
    ).toBeNull();
    expect((await visit(`${APP_LABEL.toUpperCase()}.portal.vercel.app.`)).status).toBe(404);
    expect(
      (await visit(`${WS_LABEL}.portal.vercel.app`, { headers: { 'x-tenant': APP_LABEL } })).status,
    ).toBe(404);
  });
});
