// T06CS11a (KL1, docs/DECISIONS.md): the short cache of hostname to tenant of the host stage
// (`workspaceResolver`, `HOST_CACHE_MS`). Its rules of isolation: the key is the hostname
// `resolveTenant` looks up (normalised, after the preview substitution) and nothing else; an entry
// lives `HOST_CACHE_MS` at most and is dropped when this process changes a hostname's tenant; no
// tenant (null) is never kept; a closed or locked tenant is refused (the host stage and the
// tenant-state stage still run for every request). Each test makes its own tenants and its own app
// with its own clock.

import { hostChanges, platformApi, type UsageItem } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOST_CACHE_MS, workspaceResolver } from '../../src/domain.ts';
import { RUNTIME_TTL_MS } from '../../src/middleware/tenant-state.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { closeTenant, lockTenant, unique } from '../request-path/support.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    add: (ms: number) => {
      t += ms;
    },
  };
}

const tenant = (users = [`${unique('owner')}@example.test`]) =>
  seedTenant({ subdomain: unique('hc'), plan: 'standard', users });

const post = (host: string, path: string, headers: Record<string, string> = {}): Request =>
  new Request(`https://${host}/api/rpc/${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json', ...headers },
    body: '{}',
  });

/** An app whose usage writes are kept: each request's batch names the tenant it was counted for. */
function countingApp(now: () => number) {
  const batches: UsageItem[][] = [];
  const app = testApp({ now, usage: async (batch) => void batches.push(batch) });
  /** `branding.get` (public) on `host`: the status and the tenant the request was counted for. */
  const ask = async (host: string, headers: Record<string, string> = {}) => {
    const before = batches.length;
    const res = await app.fetch(post(host, 'branding/get', headers));
    await res.text();
    const tenants = batches.slice(before).flatMap((b) => b.map((item) => item.tenantId));
    return { status: res.status, tenant: tenants[0] ?? null, writes: batches.length - before };
  };
  return { app, ask };
}

/** A custom domain of `tenantId`, requested and activated through `platformApi` as the app does. */
async function activeDomain(tenantId: string, hostname: string): Promise<void> {
  await platformApi().domain_request(tenantId, hostname);
  await platformApi().domain_activate(tenantId, hostname);
}

/** Moves a custom domain to another tenant behind the process's back (another process did it). */
const moveBySql = (hostname: string, tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update platform.tenant_domains set tenant_id = $2::uuid where hostname = $1', [
      hostname,
      tenantId,
    ]),
  );

const dropDomain = (hostname: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_domains where hostname = $1', [hostname]),
  );

describe('front door: the hostname cache of the host stage', () => {
  it('two tenants never get each other’s answer through the cache, whatever the order', async () => {
    const [a, b] = await Promise.all([tenant(), tenant()]);
    const time = clock();
    const resolver = workspaceResolver(time.now);
    const { ask } = countingApp(time.now);
    for (let round = 0; round < 3; round++) {
      for (const [t, other] of [
        [a, b],
        [b, a],
      ] as const) {
        expect((await resolver.resolve(t.host))?.tenantId).toBe(t.tenantId);
        // The same host as a request may write it: case, a port, a trailing dot.
        expect((await resolver.resolve(`${t.host.toUpperCase()}:443`))?.tenantId).toBe(t.tenantId);
        expect((await resolver.resolve(`${t.host}.`))?.tenantId).toBe(t.tenantId);
        const answer = await ask(t.host);
        expect(answer.status).toBe(200);
        expect(answer.tenant, 'the request is counted for the tenant of its host').toBe(t.tenantId);
        expect(answer.tenant).not.toBe(other.tenantId);
      }
      time.add(HOST_CACHE_MS / 3);
    }
  });

  it('keys on the hostname after the preview substitution, never on the raw hostname', async () => {
    vi.stubEnv('APP_ENV', 'test');
    const [a, b] = await Promise.all([tenant(), tenant()]);
    const time = clock();
    const { ask } = countingApp(time.now);
    // A's host with B's preview name resolves B (the preview tenant replaces the hostname)...
    const preview = await ask(a.host, { 'x-tenant': b.subdomain });
    expect(preview).toMatchObject({ status: 200, tenant: b.tenantId });
    // ...and A's host alone right after still resolves A: the cached entry is B's own host.
    expect(await ask(a.host)).toMatchObject({ status: 200, tenant: a.tenantId });
    expect(await ask(b.host)).toMatchObject({ status: 200, tenant: b.tenantId });
    expect(await ask(a.host, { 'x-tenant': b.subdomain })).toMatchObject({ tenant: b.tenantId });
    // In production the preview name is ignored: A's host is A's, cache or not.
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('TENANT_DOMAIN', 'erp-tenant.test');
    expect(
      (await workspaceResolver(time.now).resolve(a.host, { previewTenant: b.subdomain }))?.tenantId,
    ).not.toBe(b.tenantId);
  });

  it('a host moved from A to B answers B at once after the change in this process, and after the TTL when another process moved it', async () => {
    const [a, b] = await Promise.all([tenant(), tenant()]);
    const hostname = `${unique('moved')}.example.test`;
    try {
      const time = clock();
      const resolver = workspaceResolver(time.now);
      const { ask } = countingApp(time.now);

      // This process moves it (`platformApi`): the cache is dropped at once, no time passes.
      const changes = hostChanges();
      await activeDomain(a.tenantId, hostname);
      expect(hostChanges()).toBeGreaterThan(changes);
      expect((await resolver.resolve(hostname))?.tenantId).toBe(a.tenantId);
      expect(await ask(hostname)).toMatchObject({ status: 200, tenant: a.tenantId });
      await platformApi().domain_deactivate(a.tenantId, hostname);
      expect(await resolver.resolve(hostname)).toBeNull();
      expect((await ask(hostname)).status).toBe(404);
      await activeDomain(b.tenantId, hostname);
      expect((await resolver.resolve(hostname))?.tenantId).toBe(b.tenantId);
      expect(await ask(hostname)).toMatchObject({ status: 200, tenant: b.tenantId });

      // Another process moves it back (no change counted here): the old answer lives at most
      // `HOST_CACHE_MS`, then the new owner answers.
      await moveBySql(hostname, a.tenantId);
      time.add(HOST_CACHE_MS - 1);
      expect((await resolver.resolve(hostname))?.tenantId).toBe(b.tenantId);
      time.add(1);
      expect((await resolver.resolve(hostname))?.tenantId).toBe(a.tenantId);
      expect(await ask(hostname)).toMatchObject({ status: 200, tenant: a.tenantId });
    } finally {
      await dropDomain(hostname);
    }
  });

  it('an unknown host is not kept: a tenant made right after resolves at once', async () => {
    const time = clock();
    const resolver = workspaceResolver(time.now);
    const { ask } = countingApp(time.now);
    const hostname = `${unique('late')}.example.test`;
    expect(await resolver.resolve(hostname)).toBeNull();
    expect(await ask(hostname)).toMatchObject({ status: 404, writes: 0 });
    const late = await tenant();
    try {
      // Written behind the process's back (no change counted here), no time passes.
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
           values ($1, $2::uuid, 'custom', 'active', now())`,
          [hostname, late.tenantId],
        ),
      );
      expect((await resolver.resolve(hostname))?.tenantId).toBe(late.tenantId);
      expect(await ask(hostname)).toMatchObject({ status: 200, tenant: late.tenantId });
    } finally {
      await dropDomain(hostname);
    }
  });

  it('a closed tenant is refused by the host stage, at once in a new app and within the TTL in a running one', async () => {
    const t = await tenant();
    const time = clock();
    const { ask } = countingApp(time.now);
    expect(await ask(t.host)).toMatchObject({ status: 200, tenant: t.tenantId });
    await closeTenant(t.tenantId);
    expect((await countingApp(time.now).ask(t.host)).status).toBe(404);
    time.add(HOST_CACHE_MS);
    expect((await ask(t.host)).status).toBe(404);
    expect(await workspaceResolver(time.now).resolve(t.host)).toMatchObject({ status: 'closed' });
  });

  it('a locked (suspended) tenant is refused by the tenant-state stage, which still runs for every request', async () => {
    const email = `${unique('locked')}@example.test`;
    const t = await tenant([email]);
    const session = await signInAs(email, t.host);
    const time = clock();
    const app = testApp({ now: time.now });
    const list = () => app.fetch(post(t.host, 'records/list', { cookie: session.cookie }));
    expect((await list()).status).not.toBe(402);
    await lockTenant(t.tenantId);
    // A new app sees it at once; the running one when its tenant-state cache (30 s) expires, as
    // before the hostname cache: that cache holds the host's tenant, never its state.
    const fresh = testApp({ now: time.now });
    expect(
      (await fresh.fetch(post(t.host, 'records/list', { cookie: session.cookie }))).status,
    ).toBe(402);
    time.add(RUNTIME_TTL_MS);
    expect((await list()).status).toBe(402);
  });
});
