// The request path of the client API (docs/ARCHITECTURE.md section 4, items 1 to 7): one named
// test per rule. Each test makes its own tenants, so nothing depends on test order.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { unsafeDbEnv } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../../src/middleware/context.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import type { RouteModule } from '../../src/routes/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { APP_HOST, allProcedures, closeTenant, lockTenant, seedPlan, unique } from './support.ts';

// A test that starts an entry with `spawnSync` gives the child 60 s: a cold `tsx` start on a busy
// runner can take longer than vitest's 5 s. The test waits a little longer than its child, so the
// child's own limit ends a slow start (the 19 December 2026 decision in docs/DECISIONS.md).
const SPAWN_TIMEOUT = 70_000;

afterEach(() => vi.unstubAllEnvs());

const email = (prefix: string): string => `${unique(prefix)}@example.test`;

async function oneTenant(plan = 'standard') {
  const owner = email('owner');
  const tenant = await seedTenant({ subdomain: unique('t'), plan, users: [owner] });
  return { tenant, owner, host: tenant.host };
}

const rpc = (host: string, path: string, init: RequestInit = {}, query = ''): Request =>
  new Request(`https://${host}/api/rpc/${path}${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
    body: '{}',
  });

describe('host (item 3)', () => {
  it('app.<domain> has scope app and no tenant', async () => {
    const seen: RequestContext[] = [];
    const router = {
      ...procedures,
      tenants: {
        mine: impl.tenants.mine.handler(({ context }) => {
          seen.push(context);
          return { tenants: [] };
        }),
      },
    };
    const { owner, tenant } = await oneTenant();
    const app = testApp({ router: router as never });
    const session = await signInAs(owner, APP_HOST);
    const res = await app.as(session, APP_HOST).call('tenants.mine');
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ tenants: [] });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.scope).toBe('app');
    expect(seen[0]?.tenant).toBeNull();
    expect(seen[0]?.db).toBeNull();
    // A tenant procedure is not found on app.<domain>, and an app procedure not on a tenant host.
    expect((await app.as(session, APP_HOST).call('me.get')).status).toBe(404);
    const onTenant = await signInAs(owner, tenant.host);
    expect((await app.as(onTenant, tenant.host).call('tenants.mine')).status).toBe(404);
  });

  it('the preview tenant parameter works when APP_ENV is preview', async () => {
    vi.stubEnv('APP_ENV', 'preview');
    const { tenant } = await oneTenant();
    const app = testApp();
    const byQuery = await app.fetch(
      rpc(APP_HOST, 'branding/get', {}, `?__tenant=${tenant.subdomain}`),
    );
    expect(byQuery.status).toBe(200);
    expect(((await byQuery.json()) as { json: { name: string } }).json.name).toBe(
      `Test ${tenant.subdomain}`,
    );
    const byHeader = await app.fetch(
      rpc(APP_HOST, 'branding/get', { headers: { 'x-tenant': tenant.subdomain } }),
    );
    expect(byHeader.status).toBe(200);
  });

  it('a preview tenant carries its own subdomain, not the label of the app host', async () => {
    vi.stubEnv('APP_ENV', 'preview');
    const seen: RequestContext[] = [];
    const router = {
      ...procedures,
      branding: {
        get: impl.branding.get.handler(({ context }) => {
          seen.push(context);
          return { name: 'x', logoUrl: null };
        }),
      },
    };
    const { tenant } = await oneTenant();
    const app = testApp({ router: router as never });
    const res = await app.fetch(
      rpc(APP_HOST, 'branding/get', {}, `?__tenant=${tenant.subdomain.toUpperCase()}`),
    );
    expect(res.status).toBe(200);
    expect(seen[0]?.tenant?.id).toBe(tenant.tenantId);
    expect(seen[0]?.tenant?.subdomain).toBe(tenant.subdomain);
  });

  it('the preview tenant parameter is ignored when APP_ENV is production', async () => {
    // A production API needs its own workspace domain (item 1.11); without it every route would
    // answer 503. The app host stays `app.<APP_DOMAIN>`. The tenant is made under that domain, so
    // a preview name that were honoured would reach it (the control below).
    vi.stubEnv('TENANT_DOMAIN', 'workspaces.example');
    const { tenant } = await oneTenant();
    expect(tenant.host).toBe(`${tenant.subdomain}.workspaces.example`);
    const app = testApp();
    vi.stubEnv('APP_ENV', 'test');
    const honoured = await app.fetch(
      rpc(APP_HOST, 'branding/get', {}, `?__tenant=${tenant.subdomain}`),
    );
    expect(honoured.status, 'control: outside production the preview name reaches the tenant').toBe(
      200,
    );
    for (const value of ['production', ' Production ', '']) {
      vi.stubEnv('APP_ENV', value);
      const byQuery = await app.fetch(
        rpc(APP_HOST, 'branding/get', {}, `?__tenant=${tenant.subdomain}`),
      );
      // The app host has no tenant, so a public tenant procedure is not found there.
      expect(byQuery.status, `APP_ENV='${value}'`).toBe(404);
      const byHeader = await app.fetch(
        rpc(APP_HOST, 'branding/get', { headers: { 'x-tenant': tenant.subdomain } }),
      );
      expect(byHeader.status, `APP_ENV='${value}'`).toBe(404);
    }
  });

  it('an unknown host answers 404', async () => {
    const app = testApp();
    for (const host of [`nobody${unique('x')}.erp.test`, 'example.com', 'localhost']) {
      const res = await app.as(null, host).call('branding.get');
      expect(res.status, host).toBe(404);
    }
    expect(
      (await app.as(null, `${unique('x')}.erp.test`).get('/api/auth/get-session')).status,
    ).toBe(404);
  });

  it('reserved names never resolve to a tenant', async () => {
    const app = testApp();
    const domain = APP_HOST.slice('app.'.length);
    for (const name of ['admin', 'api', 'www', 'staging']) {
      expect((await app.as(null, `${name}.${domain}`).call('branding.get')).status, name).toBe(404);
    }
    // The preview parameter cannot name a reserved label either.
    vi.stubEnv('APP_ENV', 'preview');
    for (const name of ['admin', 'app', 'api', 'www', 'staging']) {
      const res = await app.fetch(rpc(APP_HOST, 'branding/get', {}, `?__tenant=${name}`));
      expect(res.status, `__tenant=${name}`).toBe(404);
    }
  });

  it('a closed tenant answers 404', async () => {
    const { tenant, owner, host } = await oneTenant();
    const session = await signInAs(owner, host);
    const app = testApp();
    expect((await app.as(session, host).call('me.get')).status).toBe(200);
    await closeTenant(tenant.tenantId);
    const fresh = testApp();
    expect((await fresh.as(session, host).call('me.get')).status).toBe(404);
    expect((await fresh.as(null, host).call('branding.get')).status).toBe(404);
  });

  it('a route module listed in the route list is mounted, before or after the host stage', async () => {
    const seen: string[] = [];
    const extra: RouteModule[] = [
      {
        name: 'open-test',
        stage: 'open',
        mount: (app) => app.get('/api/open-test', (c) => c.json({ ok: true })),
      },
      {
        name: 'host-test',
        stage: 'host',
        mount: (app) =>
          app.get('/api/host-test', (c) => {
            seen.push(c.get('host').tenant?.id ?? '');
            return c.json({ ok: true });
          }),
      },
    ];
    const { tenant } = await oneTenant();
    const app = testApp({ routes: extra });
    expect((await app.as(null, 'nobody.erp.test').get('/api/open-test')).status).toBe(200);
    expect((await app.as(null, 'nobody.erp.test').get('/api/host-test')).status).toBe(404);
    expect((await app.as(null, tenant.host).get('/api/host-test')).status).toBe(200);
    expect(seen).toEqual([tenant.tenantId]);
  });
});

describe('build check (item 2)', () => {
  const MIN = '20261205T101500Z-ab12cd3';

  it('an old x-build-id answers 409 REFRESH_REQUIRED', async () => {
    vi.stubEnv('MIN_CLIENT_BUILD', MIN);
    const { host } = await oneTenant();
    const app = testApp();
    const old = await app.fetch(
      rpc(host, 'branding/get', { headers: { 'x-build-id': '20261205T101459Z-ffffff0' } }),
    );
    expect(old.status).toBe(409);
    const body = (await old.json()) as { json: { code: string; data: { minBuild: string } } };
    expect(body.json.code).toBe('REFRESH_REQUIRED');
    expect(body.json.data.minBuild).toBe(MIN);
    // It comes before the host: an unknown host with an old build is also told to refresh.
    const unknown = await app.fetch(
      rpc('nobody.erp.test', 'branding/get', { headers: { 'x-build-id': '2020' } }),
    );
    expect(unknown.status).toBe(409);
  });

  it('a sign-out of an old build ends the session all the same', async () => {
    const { host, owner } = await oneTenant();
    const session = await signInAs(owner, host);
    vi.stubEnv('MIN_CLIENT_BUILD', MIN);
    const app = testApp();
    const headers = { 'x-build-id': '20250101T000000Z-bbbbbbb', cookie: session.cookie };
    expect((await app.fetch(rpc(host, 'me/get', { headers }))).status).toBe(409);
    const res = await app.fetch(
      new Request(`https://${host}/api/auth/sign-out`, {
        method: 'POST',
        headers: { ...headers, origin: `https://${host}`, 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).toMatch(/session_token=;[^,]*Max-Age=0/);
    expect((await app.as(session, host).call('me.get')).status).toBe(401);
  });

  it('the same, a newer build, and a request without the header pass', async () => {
    vi.stubEnv('MIN_CLIENT_BUILD', MIN);
    const { host } = await oneTenant();
    const app = testApp();
    for (const build of [MIN, '20261205T101500Z-ab12cd4', '20270101T000000Z-0000000', undefined]) {
      const headers: Record<string, string> = build ? { 'x-build-id': build } : {};
      const res = await app.fetch(rpc(host, 'branding/get', { headers }));
      expect(res.status, String(build)).toBe(200);
    }
  });
});

describe('session and membership (item 5)', () => {
  it('no session answers 401', async () => {
    const { host } = await oneTenant();
    const app = testApp();
    expect((await app.as(null, host).call('me.get')).status).toBe(401);
    expect(
      (await app.as({ cookie: 'erp.session_token=garbage' }, host).call('me.get')).status,
    ).toBe(401);
  });

  it("a session issued on tenant A's host is rejected on tenant B's host", async () => {
    const a = await oneTenant();
    const b = await oneTenant();
    const session = await signInAs(a.owner, a.host);
    const app = testApp();
    expect((await app.as(session, a.host).call('me.get')).status).toBe(200);
    expect((await app.as(session, b.host).call('me.get')).status).toBe(401);
  });

  it('the cookie of a member of both tenants, obtained on A, is rejected on B', async () => {
    const multi = email('multi');
    const a = await seedTenant({ subdomain: unique('a'), plan: 'standard', users: [multi] });
    const b = await seedTenant({ subdomain: unique('b'), plan: 'standard', users: [multi] });
    expect(b.users[multi]).toBe(a.users[multi]);
    const onA = await signInAs(multi, a.host);
    const app = testApp();
    expect((await app.as(onA, a.host).call('me.get')).status).toBe(200);
    // 401, not 403 and not 200: the session rule runs before membership is looked at.
    expect((await app.as(onA, b.host).call('me.get')).status).toBe(401);
    expect((await app.as(onA, b.host).call('records.list')).status).toBe(401);
    // Signing in on B's own host gives a cookie that works there.
    expect((await app.as(await signInAs(multi, b.host), b.host).call('me.get')).status).toBe(200);
  });

  it('a signed-in user who is not a member of the tenant gets 403', async () => {
    const a = await oneTenant();
    const b = await oneTenant();
    // The owner of B signs in on A's host: the session is A's, the membership is not.
    const outsider = await signInAs(b.owner, a.host);
    const app = testApp();
    expect((await app.as(outsider, a.host).call('me.get')).status).toBe(403);
    expect((await app.as(outsider, a.host).call('records.list')).status).toBe(403);
  });

  it('a member gets me.get with the tenant, the user and the features that are on', async () => {
    const { host, tenant, owner } = await oneTenant();
    const session = await signInAs(owner, host);
    const res = await testApp().as(session, host).call('me.get');
    expect(res.status).toBe(200);
    const me = res.data as {
      user: { id: string; email: string };
      tenant: { id: string; subdomain: string };
      features: string[];
      locked: boolean;
      billingAlert: unknown;
      support: unknown;
    };
    expect(me.user).toMatchObject({ id: tenant.users[owner], email: owner });
    expect(me.tenant).toMatchObject({ id: tenant.tenantId, subdomain: tenant.subdomain });
    expect(me.features).toContain('core');
    expect(me.locked).toBe(false);
    expect(me.billingAlert).toBeNull();
    expect(me.support).toBeNull();
  });

  it('me.get answers with the signed-in member, not another member of the tenant', async () => {
    const owner = email('owner');
    const second = email('second');
    const tenant = await seedTenant({
      subdomain: unique('t'),
      plan: 'standard',
      users: [owner, second],
    });
    const session = await signInAs(second, tenant.host);
    const res = await testApp().as(session, tenant.host).call('me.get');
    expect(res.status).toBe(200);
    expect((res.data as { user: { id: string; email: string } }).user).toMatchObject({
      id: tenant.users[second],
      email: second,
    });
  });

  it('branding.get answers without a session', async () => {
    const { host, tenant } = await oneTenant();
    const res = await testApp().as(null, host).call('branding.get');
    expect(res).toEqual({
      status: 200,
      // `shortName` (T04S21): the name, as the tenant has no published theme.
      data: {
        name: `Test ${tenant.subdomain}`,
        logoUrl: null,
        shortName: `Test ${tenant.subdomain}`,
      },
    });
  });
});

describe('tenant state and features (items 6 and 7)', () => {
  // One case per slice of the contract: it grows with every track, and one case over all of it
  // came near the runner's time limit. Together the slices are the whole list (checked first).
  const onTenant = allProcedures.filter((p) => p.meta.scope !== 'app');
  const SLICE = 64;
  const slices = Array.from({ length: Math.ceil(onTenant.length / SLICE) }, (_, n) => ({
    part: `${n + 1}`,
    procedures: onTenant.slice(n * SLICE, (n + 1) * SLICE),
  }));

  it('the slices of the 402 cases are every procedure a tenant serves, each once', () => {
    expect(onTenant.length).toBeGreaterThan(10);
    expect(onTenant.some((p) => p.name === 'records.list')).toBe(true);
    expect(slices.flatMap((s) => s.procedures.map((p) => p.name))).toEqual(
      onTenant.map((p) => p.name),
    );
  });

  it.each(slices)(
    'a locked tenant answers 402 on every procedure except those marked lockExempt (part $part)',
    async ({ procedures }) => {
      const { host, tenant, owner } = await oneTenant();
      const session = await signInAs(owner, host);
      await lockTenant(tenant.tenantId);
      const app = testApp();
      for (const p of procedures) {
        const res = await app.as(session, host).call(p.name);
        if (p.meta.lockExempt) expect(res.status, p.name).not.toBe(402);
        else expect(res.status, p.name).toBe(402);
      }
      // The session outlived the walk, so no answer above was a dead session's.
      const me = await app.as(session, host).call('me.get');
      expect(me.status).toBe(200);
      expect((me.data as { locked: boolean }).locked).toBe(true);
    },
  );

  it('a locked tenant’s workspace still learns that it is locked', async () => {
    const { host, tenant, owner } = await oneTenant();
    const session = await signInAs(owner, host);
    await lockTenant(tenant.tenantId);
    const app = testApp();
    const me = await app.as(session, host).call('me.get');
    expect(me.status).toBe(200);
    expect((me.data as { locked: boolean }).locked).toBe(true);
    expect(((await app.as(null, host).call('branding.get')) as { status: number }).status).toBe(
      402,
    );
  });

  it('a procedure whose feature key the tenant lacks answers 404 and is absent from me.get', async () => {
    const coreOnly = await seedPlan(['core']);
    const withBuilder = await seedPlan(['core', 'builder']);
    const a = await oneTenant(coreOnly);
    const b = await oneTenant(withBuilder);
    const app = testApp();
    const sa = await signInAs(a.owner, a.host);
    const sb = await signInAs(b.owner, b.host);

    const meA = await app.as(sa, a.host).call('me.get');
    expect((meA.data as { features: string[] }).features).toEqual(['core']);
    const meB = await app.as(sb, b.host).call('me.get');
    expect((meB.data as { features: string[] }).features).toEqual(['builder', 'core']);

    // builder.versions needs feature `builder`: not found without it, and past the feature
    // gate with it (where the grant `customize` is then asked of the user, who holds none yet).
    expect((await app.as(sa, a.host).call('builder.versions')).status).toBe(404);
    expect((await app.as(sb, b.host).call('builder.versions')).status).toBe(403);
  });

  it('a tenant without feature core gets 404 even on me.get', async () => {
    const builderOnly = await seedPlan(['builder']);
    const { host, owner } = await oneTenant(builderOnly);
    const session = await signInAs(owner, host);
    expect((await testApp().as(session, host).call('me.get')).status).toBe(404);
  });

  it('an unknown path answers 404', async () => {
    const { host, owner } = await oneTenant();
    const session = await signInAs(owner, host);
    const app = testApp();
    expect((await app.as(session, host).call('nothing.here')).status).toBe(404);
    expect((await app.as(session, host).get('/api/nothing')).status).toBe(404);
  });
});

describe('role safety', () => {
  const entry = resolve(__dirname, '../../../../apps/client/server/index.ts');

  it('/api/health answers 200 with the safe role of the test environment', async () => {
    const res = await testApp().as(null, 'whatever.erp.test').get('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, region: 'eu' });
  });

  it("with unsafeDbEnv('superuser') /api/health answers 503 with the reason", async () => {
    for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
    const res = await testApp().as(null, 'whatever.erp.test').get('/api/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: 'superuser' });
  });

  it(
    "with unsafeDbEnv('superuser') the server entry refuses to start",
    () => {
      const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
        cwd: resolve(__dirname, '../../../..'),
        env: { ...process.env, ...unsafeDbEnv('superuser'), PORT: '0' },
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('superuser');
      expect(run.stdout).not.toContain('listening');
    },
    SPAWN_TIMEOUT,
  );

  it(
    'the server entry starts with the safe role',
    async () => {
      const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', entry], {
        cwd: resolve(__dirname, '../../../..'),
        env: { ...process.env, PORT: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      try {
        const out = await new Promise<string>((done, fail) => {
          let text = '';
          const timer = setTimeout(() => fail(new Error(`no start: ${text}`)), 45_000);
          child.stdout?.on('data', (d) => {
            text += String(d);
            if (text.includes('listening')) {
              clearTimeout(timer);
              done(text);
            }
          });
          child.stderr?.on('data', (d) => {
            text += String(d);
          });
          child.on('exit', (code) => fail(new Error(`exited ${code}: ${text}`)));
        });
        expect(out).toContain('client API listening');
      } finally {
        child.kill('SIGKILL');
      }
    },
    SPAWN_TIMEOUT,
  );
});
