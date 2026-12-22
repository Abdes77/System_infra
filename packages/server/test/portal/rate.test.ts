// The portal's request limits (T20CS01, docs/design/part-20.md 2.18; spec Q20.35 and Q20.38): every
// answer about a tenant whose portal is on is charged once to the tenant's bucket and carries the
// `RateLimit-*` headers, the 402 of a shut tenant and a `429 TENANT_BUSY` included; a procedure
// call of a signed-in portal user is charged to `rate.portal` too; nothing else charges a subject;
// `enforce` answers 429, `observe` only counts. `/api/health` and the gate's 404s stay uncharged.
// Each test makes its own tenants and its own store with its own clock: nothing waits.
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import {
  type MemoryRateStore,
  memoryRateStore,
  type RateStore,
  rateKey,
} from '../../src/limits/rate.ts';
import {
  BOOTSTRAP_PATH,
  dropPortalSettings,
  PORTAL_COOKIE,
  PORTAL_LOGO_PATH,
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  PORTAL_SIGNOUT_PATH,
  portalDomain,
  portalHostFor,
  portalRateSubject,
} from '../../src/portal/index.ts';
import { portalApp, seedPortalUser } from '../../src/testing.ts';
import { lockTenant } from '../request-path/support.ts';
import {
  clock,
  errorOf,
  holdPlace,
  NO_RATE_HEADERS,
  type PortalFixture,
  portalCall,
  portalRequest,
  portalWith,
  purgePortals,
  rateHeaders,
  type SignedInPortalUser,
} from './limits-support.ts';

afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Tenants made here without `portalWith`. */
const others: string[] = [];
afterAll(async () => {
  await purgePortals();
  for (const id of others) await purgeTenant(id);
});

const first = (t: PortalFixture): SignedInPortalUser => t.users[0] as SignedInPortalUser;
const tenantKey = (t: { tenantId: string }): string => rateKey(t.tenantId);
const userKey = (t: { tenantId: string }, id: string): string =>
  rateKey(t.tenantId, portalRateSubject({ kind: 'user', id }));

/** A memory store that also keeps the key of every hit, in order. */
function recordingStore(): { store: RateStore & MemoryRateStore; taken: () => string[] } {
  const inner = memoryRateStore({ now: clock().now });
  let hits: string[] = [];
  return {
    store: {
      ...inner,
      hit(key, perMinute, cost) {
        hits.push(key);
        return inner.hit(key, perMinute, cost);
      },
    },
    /** The keys hit since the last call. */
    taken: () => {
      const seen = hits;
      hits = [];
      return seen;
    },
  };
}

describe('KP6, the limit of one portal user', () => {
  it('KP6: 600 requests in one minute of one portal user against rate.portal 120', async () => {
    const REQUESTS = 600;
    const GROUP = 10;
    const t = await portalWith({ 'limits.enforce': 1, 'db.concurrent': GROUP });
    const time = clock();
    const app = portalApp({
      rateStore: memoryRateStore({ now: time.now }),
      usage: async () => {},
    });
    const answers: { status: number; retryAfter: number; scope: string | null }[] = [];
    const groups = REQUESTS / GROUP;
    for (let g = 0; g < groups; g += 1) {
      time.set((g * 59_000) / (groups - 1));
      answers.push(
        ...(await Promise.all(
          Array.from({ length: GROUP }, async () => {
            const res = await app.fetch(portalCall(t.host, 'portal.me', first(t).cookie));
            const error = res.status === 429 ? await errorOf(res) : null;
            return {
              status: res.status,
              retryAfter: Number(res.headers.get('Retry-After')),
              scope: (error?.data as { scope?: string } | undefined)?.scope ?? null,
            };
          }),
        )),
      );
    }
    expect(time.now()).toBe(1_000_000 + 59_000);
    expect(answers).toHaveLength(REQUESTS);
    const accepted = answers.filter((a) => a.status === 200).length;
    expect(accepted).toBeGreaterThanOrEqual(118);
    expect(accepted).toBeLessThanOrEqual(122);
    const wrong = answers.filter(
      (a) => a.status !== 200 && !(a.status === 429 && a.retryAfter >= 1 && a.scope === 'portal'),
    );
    expect(wrong).toEqual([]);
  });

  it('enforce: the 429 names the scope and the wait; the window lets the user in again', async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.portal': 2 });
    const time = clock();
    const app = portalApp({ rateStore: memoryRateStore({ now: time.now }) });
    const me = () => app.fetch(portalCall(t.host, 'portal.me', first(t).cookie));
    const one = await me();
    expect(one.status).toBe(200);
    expect(rateHeaders(one)).toEqual({ limit: '2', remaining: '1', reset: '0' });
    time.add(20_000);
    expect((await me()).status).toBe(200);
    const refused = await me();
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('40');
    expect(rateHeaders(refused)).toEqual({ limit: '2', remaining: '0', reset: '40' });
    expect(refused.headers.get('cache-control')).toBe('private, no-store');
    expect(refused.headers.get('x-request-id')).toMatch(/^p-/);
    expect(await errorOf(refused)).toEqual({
      code: 'RATE_LIMITED',
      data: { scope: 'portal', retryAfterSeconds: 40 },
    });
    time.add(40_000);
    expect((await me()).status).toBe(200);
  });

  it('a second portal user and another tenant are unaffected; refused calls draw on rate.tenant', async () => {
    const limits = { 'limits.enforce': 1, 'rate.portal': 2, 'rate.tenant': 6 };
    const [a, b] = [await portalWith(limits, 2), await portalWith(limits)];
    const store = memoryRateStore({ now: clock().now });
    const app = portalApp({ rateStore: store });
    const [x, y] = a.users as [SignedInPortalUser, SignedInPortalUser];
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      statuses.push((await app.fetch(portalCall(a.host, 'portal.me', x.cookie))).status);
    }
    expect(statuses).toEqual([200, 200, 429, 429]);
    // The two refused calls drew on the tenant's bucket as the two admitted ones did.
    expect(store.peek(tenantKey(a), 6).remaining).toBe(2);
    expect((await app.fetch(portalCall(a.host, 'portal.me', y.cookie))).status).toBe(200);
    expect(store.peek(tenantKey(b), 6).remaining).toBe(6);
    expect((await app.fetch(portalCall(b.host, 'portal.me', first(b).cookie))).status).toBe(200);
  });

  it('portalRateSubject: a user and a link with the same id give two keys', () => {
    const id = newId();
    const user = portalRateSubject({ kind: 'user', id });
    const link = portalRateSubject({ kind: 'link', id });
    expect(user).toEqual({ kind: 'portal', id: `u:${id}` });
    expect(link).toEqual({ kind: 'portal', id: `l:${id}` });
    expect(rateKey('t', user)).not.toBe(rateKey('t', link));
  });
});

describe('observe', () => {
  it("refuses nothing and counts over.rate.portal and over.rate.tenant in the request's own usage, for this tenant only", async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    // The tenant's own 0 holds although the environment enforces.
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const a = await portalWith({ 'limits.enforce': 0, 'rate.portal': 2, 'rate.tenant': 3 });
    const b = await portalWith({ 'limits.enforce': 0 });
    const batches: UsageItem[][] = [];
    const app = portalApp({
      rateStore: memoryRateStore({ now: clock().now }),
      usage: async (batch) => void batches.push(batch),
    });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await app.fetch(portalCall(a.host, 'portal.me', first(a).cookie))).status);
    }
    statuses.push((await app.fetch(portalCall(b.host, 'portal.me', first(b).cookie))).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200]);
    // One batch per request: what `observe` counted is in the request's own.
    expect(batches.map((batch) => batch.map((i) => [i.tenantId, i.metric, i.value]))).toEqual([
      [[a.tenantId, 'api_calls', 1]],
      [[a.tenantId, 'api_calls', 1]],
      [
        [a.tenantId, 'api_calls', 1],
        [a.tenantId, 'over.rate.portal', 1],
      ],
      [
        [a.tenantId, 'api_calls', 1],
        [a.tenantId, 'over.rate.tenant', 1],
        [a.tenantId, 'over.rate.portal', 1],
      ],
      [
        [a.tenantId, 'api_calls', 1],
        [a.tenantId, 'over.rate.tenant', 1],
        [a.tenantId, 'over.rate.portal', 1],
      ],
      [[b.tenantId, 'api_calls', 1]],
    ]);
  });
});

describe("the tenant's bucket", () => {
  it('empty: bootstrap, sign-in and rpc answer 429 with scope tenant, before any body or session is read', async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.tenant': 2 });
    const batches: UsageItem[][] = [];
    const app = portalApp({
      rateStore: memoryRateStore({ now: clock().now }),
      usage: async (batch) => void batches.push(batch),
    });
    for (let i = 0; i < 2; i += 1) {
      expect((await app.fetch(portalRequest(t.host, BOOTSTRAP_PATH))).status).toBe(200);
    }
    batches.length = 0;
    const since = Date.now();
    const { cookie, email } = first(t);
    const refused: [string, Request][] = [
      ['bootstrap', portalRequest(t.host, BOOTSTRAP_PATH)],
      ['start, known', portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: { email } })],
      [
        'start, unknown',
        portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: { email: 'no@one.test' } }),
      ],
      ['start, malformed', portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: '{' })],
      ['verify', portalRequest(t.host, PORTAL_SIGNIN_VERIFY_PATH, { body: {} })],
      ['signout', portalRequest(t.host, PORTAL_SIGNOUT_PATH, { cookie, body: {} })],
      ['rpc', portalCall(t.host, 'portal.me', cookie)],
      ['rpc, no session', portalCall(t.host, 'portal.me')],
      ['unknown path', portalRequest(t.host, '/nothing')],
    ];
    const bodies = new Set<string>();
    for (const [what, request] of refused) {
      const res = await app.fetch(request);
      expect(res.status, what).toBe(429);
      expect(res.headers.get('Retry-After'), what).toBe('60');
      expect(rateHeaders(res), what).toEqual({ limit: '2', remaining: '0', reset: '60' });
      expect(res.headers.getSetCookie(), what).toEqual([]);
      bodies.add(await res.text());
    }
    // One and the same body: nothing about an address or a session.
    expect(bodies.size).toBe(1);
    expect(JSON.parse([...bodies][0] as string).json).toMatchObject({
      code: 'RATE_LIMITED',
      data: { scope: 'tenant', retryAfterSeconds: 60 },
    });
    expect(await readFakeInboxSince(email, since)).toEqual([]);
    // A refused request is counted in usage, as on the member API.
    expect(batches.flat().map((i) => [i.metric, i.value])).toEqual(
      refused.map(() => ['api_calls', 1]),
    );
  });

  it('the sign-in routes and a request without a valid session charge the tenant and no subject', async () => {
    const t = await portalWith({});
    const { id, email, cookie } = first(t);
    const store = memoryRateStore({ now: clock().now });
    const app = portalApp({ rateStore: store });
    const requests: [string, Request, number][] = [
      ['bootstrap', portalRequest(t.host, BOOTSTRAP_PATH, { cookie }), 200],
      ['logo', portalRequest(t.host, PORTAL_LOGO_PATH, { cookie }), 404],
      ['unknown path', portalRequest(t.host, '/nothing', { cookie }), 404],
      ['unknown procedure', portalCall(t.host, 'portal.nothing', cookie), 404],
      ['start', portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { cookie, body: { email } }), 200],
      ['verify', portalRequest(t.host, PORTAL_SIGNIN_VERIFY_PATH, { cookie, body: {} }), 400],
      ['no session', portalCall(t.host, 'portal.me'), 401],
      [
        'a forged session',
        portalCall(t.host, 'portal.me', `${PORTAL_COOKIE}=${'A'.repeat(43)}`),
        401,
      ],
      // The valid session is ended here; the next request comes with an ended one.
      ['signout', portalRequest(t.host, PORTAL_SIGNOUT_PATH, { cookie, body: {} }), 200],
      ['an ended session', portalCall(t.host, 'portal.me', cookie), 401],
    ];
    let left = 6000;
    for (const [what, request, status] of requests) {
      const res = await app.fetch(request);
      expect(res.status, what).toBe(status);
      left -= 1;
      expect(rateHeaders(res), what).toEqual({ limit: '6000', remaining: `${left}`, reset: '0' });
    }
    expect(store.size()).toBe(1);
    expect(store.peek(tenantKey(t), 6000).remaining).toBe(left);
    expect(store.peek(userKey(t, id), 120).remaining).toBe(120);
  });
});

describe('each request is charged once', () => {
  it('200, 401 and 404: one hit of the tenant, and one of the subject for a call with a session', async () => {
    const t = await portalWith({});
    const { id, cookie } = first(t);
    const { store, taken } = recordingStore();
    const app = portalApp({ rateStore: store });
    const cases: [Request, number, string[]][] = [
      [portalCall(t.host, 'portal.me', cookie), 200, [tenantKey(t), userKey(t, id)]],
      [
        portalCall(t.host, 'portal.profileSet', cookie, { name: 'Renamed' }),
        200,
        [tenantKey(t), userKey(t, id)],
      ],
      [portalCall(t.host, 'portal.me'), 401, [tenantKey(t)]],
      [portalRequest(t.host, '/nothing'), 404, [tenantKey(t)]],
      [portalRequest(t.host, BOOTSTRAP_PATH), 200, [tenantKey(t)]],
    ];
    for (const [request, status, keys] of cases) {
      const { pathname } = new URL(request.url);
      const res = await app.fetch(request);
      expect(res.status, pathname).toBe(status);
      expect(taken(), pathname).toEqual(keys);
      expect(rateHeaders(res), pathname).not.toEqual(NO_RATE_HEADERS);
    }
  });

  it('a shut tenant: its 402 and the 200 of its bootstrap are charged, carry the headers and are counted in usage', async () => {
    const t = await portalWith({});
    await lockTenant(t.tenantId);
    const { store, taken } = recordingStore();
    const batches: UsageItem[][] = [];
    const app = portalApp({ rateStore: store, usage: async (b) => void batches.push(b) });
    const cases: [Request, number][] = [
      [portalCall(t.host, 'portal.me', first(t).cookie), 402],
      [portalRequest(t.host, PORTAL_LOGO_PATH), 402],
      [portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: { email: first(t).email } }), 402],
      [portalRequest(t.host, BOOTSTRAP_PATH), 200],
    ];
    let left = 6000;
    for (const [request, status] of cases) {
      const { pathname } = new URL(request.url);
      const res = await app.fetch(request);
      expect(res.status, pathname).toBe(status);
      if (status === 402) expect((await errorOf(res)).code).toBe('TENANT_LOCKED');
      left -= 1;
      expect(rateHeaders(res)).toEqual({ limit: '6000', remaining: `${left}`, reset: '0' });
      expect(taken(), pathname).toEqual([tenantKey(t)]);
    }
    expect(batches.flat().map((i) => [i.tenantId, i.metric, i.value])).toEqual(
      cases.map(() => [t.tenantId, 'api_calls', 1]),
    );
  });

  it('a shut tenant at an empty bucket answers 429, not 402', async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.tenant': 1 });
    await lockTenant(t.tenantId);
    const app = portalApp({ rateStore: memoryRateStore({ now: clock().now }) });
    const logo = () => app.fetch(portalRequest(t.host, PORTAL_LOGO_PATH));
    expect((await logo()).status).toBe(402);
    expect((await logo()).status).toBe(429);
  });

  it('429 TENANT_BUSY of the session read: one hit, with the headers', async () => {
    setTenantWorkWaitMs(50);
    const t = await portalWith({ 'limits.enforce': 1, 'db.concurrent': 1 });
    const { store, taken } = recordingStore();
    const report = vi.fn();
    const app = portalApp({ rateStore: store, reportError: report });
    const me = () => app.fetch(portalCall(t.host, 'portal.me', first(t).cookie));
    // The first call reads the settings, which the app then keeps.
    expect((await me()).status).toBe(200);
    taken();
    const held = await holdPlace(t.tenantId);
    const res = await me();
    await held.release();
    expect(res.status).toBe(429);
    expect((await errorOf(res)).code).toBe('TENANT_BUSY');
    expect(taken()).toEqual([tenantKey(t)]);
    expect(rateHeaders(res)).toEqual({ limit: '6000', remaining: '5998', reset: '0' });
    expect(report).not.toHaveBeenCalled();
  });

  it("429 TENANT_BUSY of the gate's settings read: one hit, with the headers; an empty bucket answers RATE_LIMITED", async () => {
    setTenantWorkWaitMs(50);
    const t = await portalWith({ 'limits.enforce': 1, 'db.concurrent': 1, 'rate.tenant': 1 });
    const { store, taken } = recordingStore();
    const report = vi.fn();
    // A new app has no settings kept: the gate's own read asks for a place.
    const app = portalApp({ rateStore: store, reportError: report });
    const held = await holdPlace(t.tenantId);
    const busy = await app.fetch(portalRequest(t.host, BOOTSTRAP_PATH));
    const busyHits = taken();
    const refused = await app.fetch(portalRequest(t.host, BOOTSTRAP_PATH));
    const refusedHits = taken();
    await held.release();
    expect(busy.status).toBe(429);
    expect(busy.headers.get('Retry-After')).toBe('1');
    expect((await errorOf(busy)).code).toBe('TENANT_BUSY');
    expect(busyHits).toEqual([tenantKey(t)]);
    expect(rateHeaders(busy)).toEqual({ limit: '1', remaining: '0', reset: '60' });
    expect(refused.status).toBe(429);
    expect(await errorOf(refused)).toEqual({
      code: 'RATE_LIMITED',
      data: { scope: 'tenant', retryAfterSeconds: 60 },
    });
    expect(refusedHits).toEqual([tenantKey(t)]);
    expect(rateHeaders(refused)).toEqual({ limit: '1', remaining: '0', reset: '60' });
    expect(report).not.toHaveBeenCalled();
  });
});

describe('what is charged to nobody', () => {
  /** A tenant with a portal nobody signed in to, then one statement on the platform database. */
  async function portalThen(platformText?: string): Promise<{ tenantId: string; host: string }> {
    const t = await createTestTenant();
    others.push(t.tenantId);
    await seedPortalUser({ tenantId: t.tenantId, email: `gate-${newId()}@portal-limits.test` });
    if (platformText)
      await withConn('migrator', 'platform', (c) => c.query(platformText, [t.tenantId]));
    return { tenantId: t.tenantId, host: portalHostFor(t.subdomain) };
  }
  /** One statement on the settings row of such a tenant. */
  async function onSettings(tenantId: string, text: string): Promise<void> {
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(text, [tenantId]);
      await c.query('commit');
    });
    dropPortalSettings(tenantId);
  }

  it('/api/health and the 404s of the gate: no hit, no headers, no usage', async () => {
    const open = await portalThen();
    const closed = await portalThen(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    );
    const featureOff = await portalThen(
      `update platform.tenant_overrides set features = features || '{"portal": false}'::jsonb
        where tenant_id = $1::uuid`,
    );
    const noRow = await portalThen();
    await onSettings(
      noRow.tenantId,
      'delete from tenant.portal_settings where tenant_id = $1::uuid',
    );
    const off = await portalThen();
    await onSettings(
      off.tenantId,
      'update tenant.portal_settings set enabled = false where tenant_id = $1::uuid',
    );
    const store = memoryRateStore({ now: clock().now });
    const batches: UsageItem[][] = [];
    const app = portalApp({ rateStore: store, usage: async (b) => void batches.push(b) });

    const health = await app.fetch(portalRequest(open.host, '/api/health'));
    expect(health.status).toBe(200);
    expect(rateHeaders(health)).toEqual(NO_RATE_HEADERS);
    const hosts: [string, string][] = [
      ['unknown host', `nobody-${newId().slice(-10)}.${portalDomain()}`],
      ['closed tenant', closed.host],
      ['feature off', featureOff.host],
      ['no settings row', noRow.host],
      ['portal switched off', off.host],
    ];
    for (const [what, host] of hosts) {
      for (const request of [
        portalRequest(host, BOOTSTRAP_PATH),
        portalCall(host, 'portal.me'),
        portalRequest(host, PORTAL_SIGNIN_START_PATH, { body: { email: 'a@b.test' } }),
      ]) {
        const res = await app.fetch(request);
        expect(res.status, what).toBe(404);
        expect((await errorOf(res)).code, what).toBe('NOT_FOUND');
        expect(rateHeaders(res), what).toEqual(NO_RATE_HEADERS);
      }
    }
    expect(store.size()).toBe(0);
    expect(batches).toEqual([]);
    // The control: the same app charges the tenant whose portal is on.
    const boot = await app.fetch(portalRequest(open.host, BOOTSTRAP_PATH));
    expect(boot.status).toBe(200);
    expect(rateHeaders(boot)).toEqual({ limit: '6000', remaining: '5999', reset: '0' });
    expect(store.size()).toBe(1);
  });
});
