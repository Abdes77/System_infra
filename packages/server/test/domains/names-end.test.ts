// A name of a workspace's own always ends (keeper's repairs 19). Two parts:
// - a portal name of a workspace that no longer has `portal.domains` is still expired, checked and
//   disconnected by the job, its admin still lists and removes it, and another company can then
//   have it; adding and activating a name keep asking for the feature;
// - a request that fails after the hosting took the name takes the name off the hosting again, and
//   when that fails too the pending row stays as the note, so that the job tries again.
// The hosting is the mock for the first part and, for the second, a stand-in for the provider's API
// behind `fetch` that answers as the provider's documentation says. Nothing leaves the process.
import { platformApi } from '@erp/db';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDomain,
  HostingConflictError,
  mockHostedDomains,
  setMockDomains,
} from '../../src/adapters/hosting.ts';
import { type DomainJobHosting, domainRecheckJob } from '../../src/custom-domains.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const DAY = 24 * 60 * 60_000;
const KEY = 'portal.domains';
/** Made again where a feature was taken away: an app keeps a tenant's features for 30 seconds. */
let app = testApp();
let x: Workspace;
let y: Workspace;

const name = (label: string) => `${unique(label)}.example.test`;
const call = <T>(w: Workspace, procedure: string, input?: unknown) =>
  answer<T>(app.as(w.members.admin.session, w.host).call(procedure, input));
const budget = { remainingMs: () => 1000, expired: () => false };

const platformRows = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const portalNames = async (w: Workspace) =>
  (
    await platformRows<{ hostname: string }>(
      'select hostname from platform.portal_domains where tenant_id = $1 order by hostname',
      [w.tenantId],
    )
  ).map((r) => r.hostname);
/** Time passes for the workspace's own names. */
async function age(w: Workspace, ms: number): Promise<void> {
  for (const table of ['portal_domains', 'tenant_domains']) {
    await platformRows(
      `update platform.${table}
          set requested_at = requested_at - $2 * interval '1 millisecond',
              checked_at = checked_at - $2 * interval '1 millisecond',
              failing_since = failing_since - $2 * interval '1 millisecond'
        where tenant_id = $1`,
      [w.tenantId, ms],
    );
  }
}
const loseKey = (w: Workspace) =>
  platformRows(
    'update platform.tenant_overrides set features = features - $2::text where tenant_id = $1',
    [w.tenantId, KEY],
  );

beforeAll(async () => {
  x = await crmWorkspace();
  y = await crmWorkspace();
  for (const w of [x, y]) await grantTenantFeature(w.tenantId, 'domains.custom');
}, 180_000);
beforeEach(async () => {
  setMockDomains({});
  app = testApp();
  for (const w of [x, y]) {
    await grantTenantFeature(w.tenantId, KEY);
    await platformRows('delete from platform.portal_domains where tenant_id = $1', [w.tenantId]);
    await platformRows(
      `delete from platform.tenant_domains where tenant_id = $1 and kind = 'custom'`,
      [w.tenantId],
    );
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => setMockDomains({}));

describe('a workspace that lost portal.domains', () => {
  /** A portal hosting on which `failing` does not verify. */
  const hosting = (failing: string[]): DomainJobHosting & { removed: string[] } => {
    const removed: string[] = [];
    return {
      removed,
      check: async (h) => ({ verified: !failing.includes(h) }),
      remove: async (h) => void removed.push(h),
    };
  };

  it('loses its pending name after 7 days and its failing one after 48 hours; both are free again', async () => {
    const pending = name('pend');
    const active = name('act');
    const api = platformApi();
    expect((await call(x, 'portalDomains.request', { hostname: pending })).status).toBe(200);
    await api.portal_domain_request(x.tenantId, active);
    await api.portal_domain_activate(x.tenantId, active);
    await api.portal_domain_check_record(x.tenantId, active, false);
    await loseKey(x);
    await age(x, 8 * DAY);

    const portalHosting = hosting([active]);
    await domainRecheckJob({ portalHosting }).run(x.tenantId, budget);
    expect(await portalNames(x)).toEqual([]);
    expect(portalHosting.removed.sort()).toEqual([active, pending].sort());

    setMockDomains({});
    expect((await call(y, 'portalDomains.request', { hostname: pending })).status).toBe(200);
  });

  it('has its active name checked, so that a name whose DNS left starts its 48 hours', async () => {
    const active = name('gone');
    await platformApi().portal_domain_request(x.tenantId, active);
    await platformApi().portal_domain_activate(x.tenantId, active);
    await loseKey(x);
    await domainRecheckJob({ portalHosting: hosting([active]) }).run(x.tenantId, budget);
    expect(await portalNames(x)).toEqual([active]);
    await age(x, 2 * DAY);
    await domainRecheckJob({ portalHosting: hosting([active]) }).run(x.tenantId, budget);
    expect(await portalNames(x)).toEqual([]);
  });

  it('still lists and removes its names, but adds, verifies and activates none', async () => {
    const own = name('own');
    expect((await call(x, 'portalDomains.request', { hostname: own })).status).toBe(200);
    await loseKey(x);
    app = testApp();
    const listed = await call<{ domains: { hostname: string }[] }>(x, 'portalDomains.list');
    expect(listed.status).toBe(200);
    expect(listed.data.domains.map((d) => d.hostname)).toEqual([own]);

    expect((await call(x, 'portalDomains.request', { hostname: name('no') })).status).toBe(404);
    expect((await call(x, 'portalDomains.verify', { hostname: own })).status).toBe(404);
    setMockDomains({ [own]: { verified: true } });
    await domainRecheckJob({ portalHosting: hosting([]) }).run(x.tenantId, budget);
    expect(await platformApi().portal_domain_resolve(own)).toBeNull();

    // Not another company's, and not by a member without the grant.
    expect((await call(y, 'portalDomains.remove', { hostname: own })).status).toBe(404);
    const viewer = app.as(x.members.viewer.session, x.host);
    expect((await viewer.call('portalDomains.list')).status).toBe(403);
    expect((await viewer.call('portalDomains.remove', { hostname: own })).status).toBe(403);

    expect((await call(x, 'portalDomains.remove', { hostname: own })).status).toBe(200);
    expect(await portalNames(x)).toEqual([]);
  });
});

// ---------- the provider ----------

/**
 * The provider's domain API as its documentation has it: a project refuses with 409 a name any
 * project holds, itself included. `fail` scripts an answer instead: `{ method, path, status }`;
 * `after` carries the call out first (the answer is lost, the work is done).
 */
function provider() {
  const held = new Map<string, string>();
  const calls: string[] = [];
  const fails: { method: string; path: RegExp; status: number; after?: boolean }[] = [];
  const json = (status: number, body: unknown = {}) =>
    new Response(JSON.stringify(body), { status });
  vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
  vi.stubEnv('HOSTING_PROJECT_ID', 'prj_client');
  vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_portal');
  vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url.pathname}`);
    const answerOf = (): Response => {
      const config = /^\/v6\/domains\/([^/]+)\/config$/.exec(url.pathname);
      if (config) return json(200, { misconfigured: true });
      const at = /^\/v\d+\/projects\/([^/]+)\/domains(?:\/([^/]+))?(\/verify)?$/.exec(url.pathname);
      if (!at) return json(404);
      const [, project = '', host] = at;
      if (method === 'POST' && !host) {
        const wanted = (JSON.parse(String(init?.body)) as { name: string }).name;
        if (held.has(wanted)) return json(409);
        held.set(wanted, project);
        return json(200, { name: wanted, verified: true });
      }
      if (held.get(host as string) !== project) return json(404);
      if (method === 'DELETE') held.delete(host as string);
      return json(200, { name: host, verified: true });
    };
    const fail = fails.find((f) => f.method === method && f.path.test(url.pathname));
    if (!fail) return answerOf();
    if (fail.after) answerOf();
    return json(fail.status);
  });
  return { held, calls, fails };
}

describe('expired requests the hosting does not give up', () => {
  it('keep no connected name from its check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = platformApi();
    for (let i = 0; i < 5; i++) await api.domain_request(x.tenantId, name('old'));
    await age(x, 8 * DAY);
    const active = name('live');
    await api.domain_request(x.tenantId, active);
    await api.domain_activate(x.tenantId, active);
    const checked: string[] = [];
    const hosting: DomainJobHosting = {
      check: async (h) => {
        checked.push(h);
        return { verified: true };
      },
      remove: async () => {
        throw new Error('hosting: the provider answered 500');
      },
    };
    await expect(domainRecheckJob({ hosting }).run(x.tenantId, budget)).rejects.toThrow();
    expect(checked).toEqual([active]);
  });
});

describe('connected names the hosting cannot be asked about', () => {
  it('keep no expired request from its end', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = platformApi();
    for (let i = 0; i < 6; i++) {
      const n = name('conn');
      await api.domain_request(x.tenantId, n);
      await api.domain_activate(x.tenantId, n);
    }
    const old = name('old');
    await api.domain_request(x.tenantId, old);
    await age(x, 8 * DAY);
    const removed: string[] = [];
    const hosting: DomainJobHosting = {
      check: async () => {
        throw new Error('hosting: the provider answered 500');
      },
      remove: async (h) => void removed.push(h),
    };
    await domainRecheckJob({ hosting }).run(x.tenantId, budget);
    expect(removed).toEqual([old]);
  });
});

describe('the mock hosting', () => {
  it('refuses a name the same project already holds, as the provider does', async () => {
    const n = name('twice');
    await addDomain(n);
    await expect(addDomain(n)).rejects.toBeInstanceOf(HostingConflictError);
    expect(mockHostedDomains()).toEqual([n]);
  });
});

describe.each([
  ['a workspace name', 'domains', 'tenant_domains'],
  ['a portal name', 'portalDomains', 'portal_domains'],
])('a request for %s that fails after the hosting took it', (_what, router, table) => {
  const rowOf = async (n: string) =>
    (await platformRows(`select status from platform.${table} where hostname = $1`, [n]))[0];

  it.each([
    ['the check behind it fails', { method: 'GET', path: /\/config$/, status: 500 }],
    [
      'its answer is lost',
      { method: 'POST', path: /\/domains$/, status: 502, after: true } as const,
    ],
  ])('leaves nothing at the hosting: %s', async (_case, fail) => {
    const n = name('lost');
    const p = provider();
    p.fails.push(fail);
    expect((await call(x, `${router}.request`, { hostname: n })).status).toBe(500);
    expect(p.held.has(n)).toBe(false);
    expect(await rowOf(n)).toBeUndefined();
    p.fails.length = 0;
    expect((await call(y, `${router}.request`, { hostname: n })).status).toBe(200);
  });

  it('keeps the pending row while the hosting cannot take the name off, and the job tries again', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const n = name('stuck');
    const p = provider();
    p.fails.push(
      { method: 'GET', path: /\/config$/, status: 500 },
      { method: 'DELETE', path: /./, status: 500 },
    );
    expect((await call(x, `${router}.request`, { hostname: n })).status).toBe(500);
    expect(p.held.has(n)).toBe(true);
    expect(await rowOf(n)).toMatchObject({ status: 'pending' });
    expect(logged.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(/still holds/);

    // Removed by hand while the hosting still fails: refused, not forgotten.
    expect((await call(x, `${router}.remove`, { hostname: n })).status).toBe(500);
    expect(await rowOf(n)).toMatchObject({ status: 'pending' });

    // The job: a failure while the hosting fails, and nobody is mailed for it; then it ends.
    await age(x, 7 * DAY);
    await expect(domainRecheckJob().run(x.tenantId, budget)).rejects.toThrow(/1 domain\(s\)/);
    expect(await rowOf(n)).toMatchObject({ status: 'pending' });
    p.fails.length = 0;
    await domainRecheckJob().run(x.tenantId, budget);
    expect(p.held.has(n)).toBe(false);
    expect(await rowOf(n)).toBeUndefined();
  });

  it.each([
    ['the add lands after the removal is done', 'after'],
    ['the add lands while the removal is under way', 'during'],
  ])('removed while it is being requested leaves nothing at the hosting: %s', async (_w, when) => {
    const n = name('race');
    const p = provider();
    const real = globalThis.fetch;
    let asked = () => {};
    const adding = new Promise<void>((done) => {
      asked = done;
    });
    let go = () => {};
    const gate = new Promise<void>((done) => {
      go = done;
    });
    let deletes = 0;
    vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
      if (init?.method === 'POST' && String(input).includes('/domains')) {
        asked();
        await gate;
      }
      const response = await real(input, init);
      // The removal has asked the hosting for the first time, and only now the add arrives.
      if (init?.method === 'DELETE' && when === 'during' && ++deletes === 1) {
        go();
        await vi.waitFor(() => expect(p.held.has(n)).toBe(true));
      }
      return response;
    });
    const requested = call(x, `${router}.request`, { hostname: n });
    await adding;
    expect((await call(x, `${router}.remove`, { hostname: n })).status).toBe(200);
    go();
    await requested;
    expect(p.held.has(n)).toBe(false);
    expect(await rowOf(n)).toBeUndefined();
    expect((await call(y, `${router}.request`, { hostname: n })).status).toBe(200);
  });

  it('asked for, removed and asked for again: a late refusal of the first takes nothing from the second', async () => {
    const n = name('twice');
    const p = provider();
    const real = globalThis.fetch;
    let go = () => {};
    const gate = new Promise<void>((done) => {
      go = done;
    });
    let adds = 0;
    vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
      // The first add is carried out last.
      if (init?.method === 'POST' && String(input).includes('/domains') && ++adds === 1) await gate;
      return real(input, init);
    });
    const first = call(x, `${router}.request`, { hostname: n });
    await vi.waitFor(() => expect(adds).toBe(1));
    expect((await call(x, `${router}.remove`, { hostname: n })).status).toBe(200);
    expect((await call(x, `${router}.request`, { hostname: n })).status).toBe(200);
    go();
    expect((await first).status).toBe(409);
    expect(await rowOf(n)).toMatchObject({ status: 'pending' });
    expect(p.held.has(n)).toBe(true);

    // Long after the request the hosting is asked once only.
    await age(x, DAY);
    p.calls.length = 0;
    expect((await call(x, `${router}.remove`, { hostname: n })).status).toBe(200);
    expect(p.calls.filter((c) => c.startsWith('DELETE'))).toHaveLength(1);
    expect(p.held.has(n)).toBe(false);
  });

  it('never takes off a name the hosting held before the request', async () => {
    const n = name('theirs');
    const p = provider();
    const project = router === 'domains' ? 'prj_client' : 'prj_portal';
    p.held.set(n, project);
    expect((await call(x, `${router}.request`, { hostname: n })).status).toBe(409);
    // Also when the answer to the request is an error and not the refusal.
    p.fails.push({ method: 'POST', path: /\/domains$/, status: 502 });
    expect((await call(x, `${router}.request`, { hostname: n })).status).toBeGreaterThan(399);
    expect(p.held.get(n)).toBe(project);
    expect(p.calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);
    expect(await rowOf(n)).toBeUndefined();
  });
});
