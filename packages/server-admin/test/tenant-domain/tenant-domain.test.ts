// The staff API and workspaces under their own domain (item 1.11, docs/design/part-01.md section
// 2.8): with `APP_ENV=production` and `TENANT_DOMAIN` missing, equal to `APP_DOMAIN`, or one under
// the other, the staff API serves nothing (503, `/api/health` with `tenant-domain-invalid`);
// `support.start` links to `<subdomain>.<TENANT_DOMAIN>`, never to another row of the tenant.
import { closeConnections, withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';
import { workspaceOrigin } from '../../src/procedures/support.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** How many databases the last look of the process found in which state (T12HS04b). */
const COUNTS = { A: expect.any(Number), B: expect.any(Number), unknown: expect.any(Number) };

afterEach(() => vi.unstubAllEnvs());

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

const settings = (appDomain: string | undefined, tenant: string | undefined, appEnv: string) => {
  vi.stubEnv('APP_DOMAIN', appDomain);
  vi.stubEnv('TENANT_DOMAIN', tenant);
  vi.stubEnv('APP_ENV', appEnv);
};

const BAD: [string, string, string | undefined][] = [
  ['missing', 'example.com', undefined],
  ['equal', 'example.com', 'EXAMPLE.com:443'],
  ['nested under APP_DOMAIN', 'example.com', 'ws.example.com'],
  ['APP_DOMAIN nested under it', 'app.example-ws.com', 'example-ws.com'],
];

describe('the staff API with unfit domain settings in production', () => {
  const app = createAdminApp();
  const get = (path: string, method = 'GET') =>
    app.fetch(
      new Request(`https://admin.example.com${path}`, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      }),
    );

  it.each(BAD)('%s: every route answers 503 with the reason', async (_case, appDomain, tenant) => {
    settings(appDomain, tenant, 'production');
    for (const [path, method] of [
      ['/api/health', 'GET'],
      ['/api/auth/get-session', 'GET'],
      ['/api/rpc/tenants/list', 'POST'],
      ['/api/nowhere', 'GET'],
    ] as const) {
      const res = await get(path, method);
      expect(res.status, path).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
    }
  });

  it.each(BAD)('%s: outside production the setting passes', async (_case, appDomain, tenant) => {
    settings(appDomain, tenant, 'test');
    expect((await get('/api/health')).status).toBe(200);
  });

  it('APP_DOMAIN missing or not a hostname, and a production deployment of the host with another APP_ENV, are refused too', async () => {
    for (const [appDomain, tenant, appEnv, vercelEnv] of [
      [undefined, 'example-workspaces.com', 'production', undefined],
      ['https://example.com', 'example-workspaces.com', 'production', undefined],
      ['example.com', '.example-workspaces.com', 'production', undefined],
      ['example.com', undefined, 'prod', 'production'],
      ['example.com', 'ws.example.com', '', ' Production '],
    ] as const) {
      settings(appDomain, tenant, appEnv);
      vi.stubEnv('VERCEL_ENV', vercelEnv);
      for (const [path, method] of [
        ['/api/health', 'GET'],
        ['/api/rpc/tenants/list', 'POST'],
      ] as const) {
        const res = await get(path, method);
        expect(res.status, `${appDomain} ${tenant} ${appEnv} ${path}`).toBe(503);
        expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
      }
    }
    // A preview deployment of the host is not production.
    settings('example.com', undefined, 'preview');
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await get('/api/health')).status).toBe(200);
  });

  it('a valid production setting serves', async () => {
    settings('example.com', 'example-workspaces.com', 'production');
    const res = await get('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, staffReach: COUNTS });
  });
});

describe('support.start with TENANT_DOMAIN', () => {
  it('links to <subdomain>.<TENANT_DOMAIN>, not to an older or custom row of the tenant', async () => {
    const ws = `${unique('ws')}.example`;
    vi.stubEnv('TENANT_DOMAIN', ws);
    const email = `${unique('member')}@example.test`;
    const tenant = await seedTenant({ subdomain: unique('sup'), plan: 'standard', users: [email] });
    expect(tenant.host).toBe(`${tenant.subdomain}.${ws}`);
    // Rows that sort before it: the address under APP_DOMAIN and a custom domain.
    const others = [`${tenant.subdomain}.${process.env.APP_DOMAIN}`, `a-${tenant.subdomain}.test`];
    await withConn('migrator', 'platform', async (c) => {
      for (const [hostname, kind] of [
        [others[0], 'subdomain'],
        [others[1], 'custom'],
      ]) {
        await c.query(
          `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
           values ($1, $2::uuid, $3, 'active', now())`,
          [hostname, tenant.tenantId, kind],
        );
      }
    });
    const support = await signInStaff('support');
    const app = staffApp();
    const input = {
      tenantId: tenant.tenantId,
      userId: tenant.users[email],
      reason: 'Ticket 1',
      staffId: support.staffId,
    };
    const res = await app.call('support.start', input, support.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(new URL((res.data as { url: string }).url).hostname).toBe(tenant.host);

    // Without its workspace row the tenant gets no link at all.
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenant_domains set status = 'pending' where hostname = $1`, [
        tenant.host,
      ]),
    );
    const none = await app.call('support.start', input, support.cookie);
    expect(none.status).toBe(404);
  });
});

describe('workspaceOrigin with TENANT_DOMAIN', () => {
  it('takes the port of a local TENANT_DOMAIN; a blank one counts as unset', () => {
    settings('localhost:3000', 'ws.localhost:3100', 'test');
    expect(workspaceOrigin('acme.ws.localhost')).toBe('http://acme.ws.localhost:3100');
    settings('localhost:3000', '   ', 'test');
    expect(workspaceOrigin('acme.localhost')).toBe('http://acme.localhost:3000');
    settings('example.com', 'example-workspaces.com', 'production');
    expect(workspaceOrigin('acme.example-workspaces.com')).toBe(
      'https://acme.example-workspaces.com',
    );
  });
});
