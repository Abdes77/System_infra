// The portal's request limits (T20CS01, docs/design/part-20.md 2.18; spec Q20.35 and Q20.38): every
// answer about a tenant whose portal is on is charged once to the tenant's bucket and carries the
// `RateLimit-*` headers, the 402 of a shut tenant, a `429 TENANT_BUSY` and the `503 TENANT_MOVING`
// of a tenant that is moving included; a procedure
// call of a signed-in portal user is charged to `rate.portal` too; nothing else charges a subject;
// `enforce` answers 429, `observe` only counts. `/api/health` and the gate's 404s stay uncharged.
// Each test makes its own tenants and its own store with its own clock: nothing waits.
import { contractToJson, portalContract } from '@erp/api-contract';
import { platformApi, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  setTenantWorkWaitMs,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import {
  type MemoryRateStore,
  memoryRateStore,
  type RateStore,
  type RateSubject,
  rateKey,
} from '../../src/limits/rate.ts';
import {
  BOOTSTRAP_PATH,
  dropPortalSettings,
  PORTAL_LOGO_PATH,
  PORTAL_SIGNIN_START_PATH,
  PORTAL_SIGNIN_VERIFY_PATH,
  PORTAL_SIGNOUT_PATH,
  portalCookieName,
  portalDomain,
  portalHostFor,
  portalRateSubject,
} from '../../src/portal/index.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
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
  const GROUP = 10;
  let t: PortalFixture;
  // Made before the case: beside other files the making took 0.4 to 0.75 s of its 5.
  beforeAll(async () => {
    t = await portalWith({ 'limits.enforce': 1, 'db.concurrent': GROUP });
  });

  it('KP6: 600 requests in one minute of one portal user against rate.portal 120', async () => {
    const REQUESTS = 600;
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
    const forged = `${portalCookieName('https://portal.test/')}=${'A'.repeat(43)}`;
    const refused: [string, Request][] = [
      ['bootstrap', portalRequest(t.host, BOOTSTRAP_PATH)],
      ['start, known', portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: { email } })],
      [
        'start, unknown',
        portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: { email: 'no@one.test' } }),
      ],
      ['start, malformed', portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: '{' })],
      ['verify', portalRequest(t.host, PORTAL_SIGNIN_VERIFY_PATH, { body: {} })],
      // One that carries a session ends it whatever the bucket holds (signout.test.ts).
      ['signout', portalRequest(t.host, PORTAL_SIGNOUT_PATH, { cookie: forged, body: {} })],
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
        portalCall(
          t.host,
          'portal.me',
          `${portalCookieName('https://portal.test/')}=${'A'.repeat(43)}`,
        ),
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

  it('every procedure of the portal contract: one hit of the tenant and one of the visitor, whatever it answers', async () => {
    const t = await portalWith({});
    const { id, cookie } = first(t);
    const { store, taken } = recordingStore();
    const app = portalApp({ rateStore: store });
    const paths = contractToJson(portalContract).procedures.map((p) => p.path);
    expect(paths).toEqual(
      expect.arrayContaining(['portal.config', 'portal.records.create', 'portal.files.download']),
    );
    for (const path of paths) {
      const res = await app.fetch(portalCall(t.host, path, cookie));
      expect(res.status, path).toBeLessThan(500);
      expect(taken(), path).toEqual([tenantKey(t), userKey(t, id)]);
      expect(rateHeaders(res), path).not.toEqual(NO_RATE_HEADERS);
    }
  });

  it("503 TENANT_MOVING of the gate's settings read, the session read and a sign-in: one hit, with the headers; an empty bucket answers RATE_LIMITED", async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.tenant': 4 });
    const { store, taken } = recordingStore();
    const report = vi.fn();
    const kept = portalApp({ rateStore: store, reportError: report });
    // This app keeps the settings, so what follows is refused past its gate.
    expect((await kept.fetch(portalRequest(t.host, BOOTSTRAP_PATH))).status).toBe(200);
    taken();
    // This one has none kept yet: its gate reads them.
    const fresh = portalApp({ rateStore: store, reportError: report });
    const { email, cookie } = first(t);
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, null)', [t.tenantId, state]),
      );
    await setState('restored');
    try {
      const cases: [string, typeof kept, Request][] = [
        ['gate', fresh, portalRequest(t.host, BOOTSTRAP_PATH)],
        ['session', kept, portalCall(t.host, 'portal.me', cookie)],
        ['sign-in', kept, portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body: { email } })],
      ];
      for (const [i, [what, app, request]] of cases.entries()) {
        const res = await app.fetch(request);
        expect(res.status, what).toBe(503);
        expect(res.headers.get('Retry-After'), what).toBe('30');
        expect((await errorOf(res)).code, what).toBe('TENANT_MOVING');
        expect(taken(), what).toEqual([tenantKey(t)]);
        expect(rateHeaders(res), what).toMatchObject({ limit: '4', remaining: `${2 - i}` });
      }
      for (const app of [fresh, kept]) {
        const refused = await app.fetch(portalRequest(t.host, BOOTSTRAP_PATH));
        expect(refused.status).toBe(429);
        expect((await errorOf(refused)).code).toBe('RATE_LIMITED');
        expect(taken()).toEqual([tenantKey(t)]);
      }
    } finally {
      await setState(null);
    }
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

// ---------- the attacks of T20CS03 (docs/THREAT_MODEL.md, "Portal fair use") ----------

/** A request of any method; `portalRequest` sends only GET and POST. */
const asMethod = (request: Request, method: string): Request =>
  new Request(request.url, { method, headers: request.headers });

describe('attacks on the keys and the paths', () => {
  it('T20C attack 12: no id, whatever it looks like, shares a bucket with another kind, another tenant or the tenant itself', () => {
    const tenantIds = ['t', 'u:t', 't:user:t', 't","tenant', 't","portal","u:t'];
    const quoted = ['', '"', 't","tenant"]', '\\"', 'u:t"]'];
    const ids = ['t', 'u:t', 'l:t', 'u:u:t', 't:tenant', 'tenant', ...quoted];
    const subjects: RateSubject[] = ids.flatMap((id) => [
      { kind: 'user', id },
      { kind: 'key', id },
      portalRateSubject({ kind: 'user', id }),
      portalRateSubject({ kind: 'link', id }),
    ]);
    // `u:t` of a portal user `t` and an id that spells the marker itself are apart too.
    const keys = tenantIds.flatMap((t) => [rateKey(t), ...subjects.map((s) => rateKey(t, s))]);
    expect(new Set(keys).size).toBe(tenantIds.length * (1 + subjects.length));
  });

  it('T20C attack 13: no spelling of a path and no method goes uncharged, is charged twice or is left out of usage', async () => {
    const t = await portalWith({});
    const { id, cookie } = first(t);
    const { store, taken } = recordingStore();
    const batches: UsageItem[][] = [];
    const app = portalApp({ rateStore: store, usage: async (b) => void batches.push(b) });
    const me = (path: string) => portalRequest(t.host, path, { cookie, body: {} });
    const get = (path: string) => portalRequest(t.host, path, { cookie });
    const onlyTenant = [tenantKey(t)];
    const both = [tenantKey(t), userKey(t, id)];
    const cases: [string, Request, number, string[]][] = [
      ['the procedure', me('/api/rpc/portal/me'), 200, both],
      ['a trailing slash', me('/api/rpc/portal/me/'), 200, both],
      ['a double slash before the procedure', me('/api/rpc//portal/me'), 404, both],
      ['a double slash inside it', me('/api/rpc/portal//me'), 404, onlyTenant],
      ['a double slash first', me('//api/rpc/portal/me'), 404, onlyTenant],
      ['an encoded slash', me('/api/rpc/portal%2Fme'), 404, onlyTenant],
      ['an encoded letter of the procedure', me('/api/rpc/portal/%6de'), 404, onlyTenant],
      ['an encoded letter of the prefix', me('/api/%72pc/portal/me'), 404, onlyTenant],
      ['a broken escape', me('/api/rpc/portal/%zz'), 404, onlyTenant],
      ['a batch of calls', me('/api/rpc/__batch__'), 404, onlyTenant],
      ['a member procedure', me('/api/rpc/records/list'), 404, onlyTenant],
      ["the change feed's path", me('/api/rpc/changes/since'), 404, onlyTenant],
      ['the same, encoded', me('/api/rpc/changes/%73ince'), 404, onlyTenant],
      ['GET of a procedure', get('/api/rpc/portal/me'), 405, both],
      ['HEAD of the bootstrap', asMethod(get(BOOTSTRAP_PATH), 'HEAD'), 200, onlyTenant],
      ['an encoded bootstrap', get('/api/portal/%62ootstrap'), 200, onlyTenant],
      ['OPTIONS of the start', asMethod(get(PORTAL_SIGNIN_START_PATH), 'OPTIONS'), 404, onlyTenant],
      ['PUT of the start', asMethod(get(PORTAL_SIGNIN_START_PATH), 'PUT'), 404, onlyTenant],
      ['POST of the health path', me('/api/health'), 404, onlyTenant],
      ['a slash after the health path', get('/api/health/'), 404, onlyTenant],
    ];
    for (const [what, request, status, keys] of cases) {
      batches.length = 0;
      const res = await app.fetch(request);
      expect(res.status, what).toBe(status);
      expect(taken(), what).toEqual(keys);
      expect(rateHeaders(res), what).not.toEqual(NO_RATE_HEADERS);
      expect(
        batches.flat().map((i) => [i.tenantId, i.metric, i.value]),
        what,
      ).toEqual([[t.tenantId, 'api_calls', 1]]);
    }
  });

  it("T20C attack 14: the change feed's path is counted as any unknown path, also over the limit and refused", async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    // What `over` writes on its own goes to the default writer, never to the app's.
    const own = vi.spyOn(platformApi(), 'usage_add').mockResolvedValue(undefined);
    const observed = await portalWith({ 'limits.enforce': 0, 'rate.tenant': 1 });
    const enforced = await portalWith({ 'limits.enforce': 1, 'rate.tenant': 1 });
    for (const path of ['/api/rpc/changes/since', '/api/rpc/changes/nothing']) {
      const batches: UsageItem[][] = [];
      const app = portalApp({
        rateStore: memoryRateStore({ now: clock().now }),
        usage: async (batch) => void batches.push(batch),
      });
      const statuses: number[] = [];
      for (const t of [observed, observed, enforced, enforced]) {
        statuses.push((await app.fetch(portalRequest(t.host, path, { body: {} }))).status);
      }
      expect(statuses, path).toEqual([404, 404, 404, 429]);
      // One batch per request, written before its answer.
      expect(
        batches.map((batch) => batch.map((i) => [i.tenantId, i.metric, i.value])),
        path,
      ).toEqual([
        [[observed.tenantId, 'api_calls', 1]],
        [
          [observed.tenantId, 'api_calls', 1],
          [observed.tenantId, 'over.rate.tenant', 1],
        ],
        [[enforced.tenantId, 'api_calls', 1]],
        [[enforced.tenantId, 'api_calls', 1]],
      ]);
    }
    expect(own).not.toHaveBeenCalled();
  });

  it("T20C attack 15: the tenant's own portal name and its default host draw on one set of buckets", async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.portal': 2 });
    const { id, email, cookie } = first(t);
    const name = `help.rate${newId().slice(-10)}.example.test`;
    await grantTenantFeature(t.tenantId, 'portal.domains');
    await platformApi().portal_domain_request(t.tenantId, name);
    try {
      await platformApi().portal_domain_activate(t.tenantId, name);
      const there = await portalSignIn(email, name);
      const { store, taken } = recordingStore();
      const app = portalApp({ rateStore: store });
      const answers = [
        await app.fetch(portalCall(t.host, 'portal.me', cookie)),
        await app.fetch(portalCall(name, 'portal.me', there.cookie)),
        await app.fetch(portalCall(name.toUpperCase(), 'portal.me', there.cookie)),
        await app.fetch(portalCall(t.host, 'portal.me', cookie)),
      ];
      expect(answers.map((r) => r.status)).toEqual([200, 200, 429, 429]);
      expect(taken()).toEqual(answers.flatMap(() => [tenantKey(t), userKey(t, id)]));
      expect(store.peek(tenantKey(t), 6000).remaining).toBe(5996);
    } finally {
      await platformApi().portal_domain_deactivate(t.tenantId, name);
    }
  });
});

describe('attacks of a stranger', () => {
  it("T20C attack 16: forged and ended cookies and unknown hosts make no bucket and push no visitor's out of a full store", async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.portal': 1 }, 2);
    const [visitor, gone] = t.users as [SignedInPortalUser, SignedInPortalUser];
    // Room for the tenant's bucket and one more: any further bucket would drop the visitor's.
    const store = memoryRateStore({ now: clock().now, max: 2 });
    const app = portalApp({ rateStore: store });
    const me = (cookie?: string) => app.fetch(portalCall(t.host, 'portal.me', cookie));
    const signout = portalRequest(t.host, PORTAL_SIGNOUT_PATH, { cookie: gone.cookie, body: {} });
    expect((await app.fetch(signout)).status).toBe(200);
    expect((await me(visitor.cookie)).status).toBe(200);
    expect(store.size()).toBe(2);

    const forged = () =>
      `${portalCookieName('https://portal.test/')}=${`${newId()}${newId()}`.replaceAll('-', '').slice(0, 43)}`;
    for (let i = 0; i < 5; i += 1) {
      for (const cookie of [
        undefined,
        forged(),
        gone.cookie,
        `${portalCookieName('https://portal.test/')}=u:${visitor.id}`,
      ]) {
        expect((await me(cookie)).status).toBe(401);
      }
      const unknown = `nobody-${newId().slice(-10)}`;
      for (const host of [`${unknown}.${portalDomain()}`, `${unknown}.example.test`]) {
        expect((await app.fetch(portalCall(host, 'portal.me', visitor.cookie))).status).toBe(404);
      }
    }
    expect(store.size()).toBe(2);
    expect((await me(visitor.cookie)).status).toBe(429);
  });
});

describe('what a refusal tells', () => {
  it('T20C attack 17: the 429 of the start and the verify is one answer for every address and challenge, at once and without a read', async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.tenant': 3, 'db.concurrent': 1 });
    const { id, email } = first(t);
    const disabled = `disabled-${newId().slice(-10)}@portal-limits.test`;
    await seedPortalUser({ tenantId: t.tenantId, email: disabled, status: 'disabled' });
    const sleep = vi.fn(async () => {});
    const app = portalApp({
      rateStore: memoryRateStore({ now: clock().now }),
      startMinMs: 800,
      sleep,
    });
    const start = (body: unknown) => portalRequest(t.host, PORTAL_SIGNIN_START_PATH, { body });
    const verify = (challengeId: string) =>
      portalRequest(t.host, PORTAL_SIGNIN_VERIFY_PATH, { body: { challengeId, code: '123456' } });
    const real = (await (await app.fetch(start({ email }))).json()) as { challengeId: string };
    for (let i = 0; i < 2; i += 1) {
      expect((await app.fetch(portalRequest(t.host, BOOTSTRAP_PATH))).status).toBe(200);
    }
    sleep.mockClear();
    // The tenant's one database place is taken: an answer that asked for it would wait and then be
    // `TENANT_BUSY`.
    const held = await holdPlace(t.tenantId);
    const answers: { status: number; headers: [string, string][]; text: string }[] = [];
    for (const request of [
      start({ email }),
      start({ email: `no-one-${newId().slice(-10)}@portal-limits.test` }),
      start({ email: disabled }),
      verify(real.challengeId),
      verify(newId()),
    ]) {
      const res = await app.fetch(request);
      answers.push({
        status: res.status,
        headers: [...res.headers].filter(([name]) => name !== 'x-request-id'),
        text: await res.text(),
      });
    }
    await held.release();
    expect(answers[0]?.status).toBe(429);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(JSON.parse(answers[0]?.text as string).json).toMatchObject({
      code: 'RATE_LIMITED',
      data: { scope: 'tenant', retryAfterSeconds: 60 },
    });
    // No floor is waited for, and nobody is named.
    expect(sleep).not.toHaveBeenCalled();
    const told = JSON.stringify(answers);
    for (const secret of [id, email, disabled, real.challengeId, t.tenantId]) {
      expect(told).not.toContain(secret);
    }
  });
});

describe("the tenant's state", () => {
  it("T20C attack 18: a trial offer's rate.portal and limits.enforce hold over the plan's", async () => {
    const t = await portalWith({ 'limits.enforce': 0, 'rate.portal': 100 });
    const offer = newId();
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, limits,
           created_by)
         select $1::uuid, 'campaign', $2, plan_key, 14, false, $3::jsonb, $4::uuid
           from platform.tenants where id = $5::uuid`,
        [
          offer,
          `pr-${offer.slice(-12)}`,
          JSON.stringify({ 'rate.portal': 1, 'limits.enforce': 1 }),
          newId(),
          t.tenantId,
        ],
      );
      await c.query(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
         values ($1::uuid, now() + interval '10 days', $2::uuid, now())
         on conflict (tenant_id) do update
           set trial_ends_at = now() + interval '10 days', trial_offer_id = $2::uuid,
               updated_at = now()`,
        [t.tenantId, offer],
      );
    });
    const app = portalApp({ rateStore: memoryRateStore({ now: clock().now }) });
    const me = () => app.fetch(portalCall(t.host, 'portal.me', first(t).cookie));
    const one = await me();
    const two = await me();
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `update platform.tenant_billing set trial_ends_at = null, trial_offer_id = null
          where tenant_id = $1::uuid`,
        [t.tenantId],
      );
      await c.query('delete from platform.trial_offers where id = $1::uuid', [offer]);
    });
    expect(one.status).toBe(200);
    expect(rateHeaders(one)).toEqual({ limit: '1', remaining: '0', reset: '60' });
    expect(two.status).toBe(429);
    expect((await errorOf(two)).data).toEqual({ scope: 'portal', retryAfterSeconds: 60 });
  });

  it('T20C attack 19: a restricted tenant still answers reads and refuses changes, each charged once', async () => {
    const t = await portalWith({ 'limits.enforce': 1, 'rate.portal': 2 });
    await platformApi('migrator').billing_set_past_due(
      t.tenantId,
      new Date(Date.now() - 15 * 86_400_000),
    );
    const { store, taken } = recordingStore();
    const app = portalApp({ rateStore: store });
    const { id, cookie } = first(t);
    const me = await app.fetch(portalCall(t.host, 'portal.me', cookie));
    const change = await app.fetch(portalCall(t.host, 'portal.profileSet', cookie, { name: 'No' }));
    const over = await app.fetch(portalCall(t.host, 'portal.profileSet', cookie, { name: 'No' }));
    expect([me.status, change.status, over.status]).toEqual([200, 402, 429]);
    expect((await errorOf(change)).code).toBe('TENANT_READ_ONLY');
    expect(taken()).toEqual([1, 2, 3].flatMap(() => [tenantKey(t), userKey(t, id)]));
  });
});
