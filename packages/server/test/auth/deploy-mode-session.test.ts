// TDEPS04 review of the test hosting mode (QDEP.2, `DEPLOY_MODE=test`): the session rule of
// tenancy.md §6 holds when the platform address is `APP_DOMAIN` itself (`<label>.vercel.app`, one
// label under `TENANT_DOMAIN=vercel.app`, beside the workspaces). A session made on the app host is
// refused on a workspace host and the other way round (§6.1, §6.2); the hand-off from the app host
// gives a session of that workspace only, and its token is refused on the app host, on the admin
// host and on another workspace (§6.3); on the host's production deployment (`VERCEL_ENV=production`)
// a preview tenant (`__tenant`, `x-tenant`) is still ignored on the app host (F-15).
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { secureCookies } from '../../src/auth/instance.ts';
import { type SeededTenant, seedTenant, testApp } from '../../src/testing.ts';
import { cookieOf, signInAtDeployment as signInAs } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const APP = `erp-r${tag()}.vercel.app`;
const ADMIN = `erp-r${tag()}-admin.vercel.app`;
/** The sign-in secret the suite's own environment (APP_ENV=test) derives, so cookies stay valid. */
const AUTH_SECRET = 'local-only-auth-secret-for-test-0123456789abcdef';

/** The honoured shape, on the host's production deployment as a free Vercel project has it. */
function honour(extra: Record<string, string | undefined> = {}): void {
  const values: Record<string, string | undefined> = {
    DEPLOY_MODE: 'test',
    APP_ENV: 'staging',
    TENANT_DOMAIN: 'vercel.app',
    APP_DOMAIN: APP,
    ADMIN_HOST: ADMIN,
    VERCEL_ENV: 'production',
    AUTH_SECRET,
    ...extra,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

afterEach(() => vi.unstubAllEnvs());

const client = testApp();

/** The tenants of a user's sessions, newest first ('' for none). */
const sessionTenants = async (userId: string): Promise<string[]> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query<{ tenant: string }>(
        `select coalesce(tenant_id::text, '') as tenant from auth.session
          where user_id = $1::uuid order by created_at desc, id desc`,
        [userId],
      ),
    )
  ).map((r) => r.tenant);

describe('DEPLOY_MODE=test: sessions between the app host and the workspaces', () => {
  let a: SeededTenant;
  let b: SeededTenant;
  let owner: string;

  beforeAll(async () => {
    honour();
    owner = `owner${tag()}@example.test`;
    a = await seedTenant({ subdomain: `wa${tag()}`, plan: `plan${tag()}`, users: [owner] });
    b = await seedTenant({ subdomain: `wb${tag()}`, plan: `plan${tag()}`, users: [owner] });
    vi.unstubAllEnvs();
  }, 60_000);

  it('cookies are secure and the platform hosts are no workspace', () => {
    honour();
    expect(secureCookies()).toBe(true);
    expect(a.host).toBe(`${a.subdomain}.vercel.app`);
  });

  it('a session made on the app host is refused on a workspace host, and the other way round (§6.1, §6.2)', async () => {
    honour();
    const onApp = await signInAs(owner, APP);
    expect((await sessionTenants(onApp.userId))[0]).toBe('');
    expect((await client.as(onApp, APP).call('tenants.mine')).status).toBe(200);
    for (const ws of [a, b]) {
      expect((await client.as(onApp, ws.host).call('me.get')).status, ws.host).toBe(401);
    }

    const onA = await signInAs(owner, a.host);
    expect((await sessionTenants(onA.userId))[0]).toBe(a.tenantId);
    expect((await client.as(onA, a.host).call('me.get')).status).toBe(200);
    // On the app host (the platform address is APP_DOMAIN itself) and on another workspace.
    expect((await client.as(onA, APP).call('tenants.mine')).status).toBe(401);
    expect(
      (await client.as(onA, APP).call('tenants.handoff', { tenantId: a.tenantId })).status,
    ).toBe(401);
    expect((await client.as(onA, b.host).call('me.get')).status).toBe(401);
    // The admin host is no host of the client API: nothing is served there for either session.
    for (const session of [onApp, onA]) {
      expect((await client.as(session, ADMIN).call('me.get')).status).toBe(404);
      expect((await client.as(session, ADMIN).call('tenants.mine')).status).toBe(404);
    }
  }, 60_000);

  it('the hand-off from the app host gives a session of that workspace only (§6.3)', async () => {
    honour();
    const onApp = await signInAs(owner, APP);
    const handoff = async (tenantId: string): Promise<URL> => {
      const res = await client.as(onApp, APP).call('tenants.handoff', { tenantId });
      expect(res.status).toBe(200);
      return new URL((res.data as { url: string }).url);
    };
    const redeem = (url: URL, host: string) =>
      client.as(null, host).get(`${url.pathname}${url.search}`);

    const url = await handoff(a.tenantId);
    expect(url.origin).toBe(`https://${a.host}`);
    const res = await redeem(url, a.host);
    expect(Math.floor(res.status / 100)).toBe(3);
    expect(new URL(res.headers.get('location') ?? 'x:', `https://${a.host}`).href).toBe(
      `https://${a.host}/`,
    );
    const cookie = cookieOf(res);
    expect((await sessionTenants(onApp.userId))[0]).toBe(a.tenantId);
    expect((await client.as({ cookie }, a.host).call('me.get')).status).toBe(200);
    expect((await client.as({ cookie }, b.host).call('me.get')).status).toBe(401);
    expect((await client.as({ cookie }, APP).call('tenants.mine')).status).toBe(401);

    // A fresh token of workspace A redeemed on the app host, on the admin host or on another
    // workspace: no session, no cookie.
    for (const host of [APP, ADMIN, b.host]) {
      const other = await redeem(await handoff(a.tenantId), host);
      expect([Math.floor(other.status / 100), cookieOf(other)], host).toEqual([4, '']);
    }
  }, 60_000);

  it('a preview tenant on the app host is ignored on the production deployment (F-15)', async () => {
    honour();
    const onApp = await signInAs(owner, APP);
    for (const via of ['query', 'header'] as const) {
      const request = (path: string, cookie = '') =>
        new Request(
          `https://${APP}/api/rpc/${path}${via === 'query' ? `?__tenant=${a.subdomain}` : ''}`,
          {
            method: 'POST',
            headers: {
              origin: `https://${APP}`,
              'content-type': 'application/json',
              ...(via === 'header' ? { 'x-tenant': a.subdomain } : {}),
              ...(cookie ? { cookie } : {}),
            },
            body: JSON.stringify({ json: {} }),
          },
        );
      // Still the app host: its procedure answers, a workspace's does not.
      expect((await client.fetch(request('tenants/mine', onApp.cookie))).status, via).toBe(200);
      expect((await client.fetch(request('branding/get'))).status, via).toBe(404);
      expect((await client.fetch(request('me/get', onApp.cookie))).status, via).toBe(404);
    }
  }, 60_000);
});
