// The request limits of link requests (T20DS04a, docs/design/part-20.md 2.18): a request under
// `/api/rpc/` with the header `x-portal-link` is charged to buckets of its own in place of the
// tenant's: one of the tenant and the client address (`rate.links`), the ceiling of the tenant
// (`rate.linksTenant`) and, once a link's row is read, one of the link (`rate.perLink`). They act
// in every mode. No link can be opened yet, so a case asks only whether a request was let past its
// limits, never what it was then answered. Each test has its own store and clock: nothing waits.
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, setTenantWorkWaitMs } from '@erp/db/testing';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindRateStore,
  type MemoryRateStore,
  memoryRateStore,
  type RateStore,
  rateKey,
} from '../../src/limits/rate.ts';
import {
  BOOTSTRAP_PATH,
  PORTAL_RPC_PREFIX,
  PORTAL_SIGNIN_START_PATH,
  type PortalEnv,
  portalHostFor,
  portalRateStage,
  portalRateSubject,
} from '../../src/portal/index.ts';
import {
  isLinkRequest,
  linkAddressKey,
  linkCeilingKey,
  PORTAL_LINK_HEADER,
  portalLinkRefusal,
} from '../../src/portal/rate.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  testApp,
} from '../../src/testing.ts';
import {
  clock,
  errorOf,
  holdPlace,
  type PortalFixture,
  portalCall,
  portalRequest,
  portalWith,
  purgePortals,
  rateHeaders,
  type SignedInPortalUser,
  setLimits,
  stillBuckets,
} from './limits-support.ts';

// `limits.enforce` absent leaves the mode to the environment: here it observes.
beforeEach(() => {
  vi.stubEnv('LIMITS_ENFORCE', '');
});
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const others: string[] = [];
afterAll(async () => {
  await purgePortals();
  for (const id of others) await purgeTenant(id);
});

const HOME = '198.51.100.7';
const AWAY = '203.0.113.9';
const TOKEN = 'k'.repeat(43);

const first = (t: PortalFixture): SignedInPortalUser => t.users[0] as SignedInPortalUser;
const still = (): MemoryRateStore => memoryRateStore({ now: clock().now });

/** What a link request may carry beside its token; `ip` null sends no address. */
interface LinkCall {
  ip?: string | null;
  token?: string;
  cookie?: string;
  path?: string;
}
const linkCall = (host: string, opts: LinkCall = {}): Request =>
  portalRequest(host, opts.path ?? '/api/rpc/portal/me', {
    cookie: opts.cookie,
    body: {},
    headers: {
      [PORTAL_LINK_HEADER]: opts.token ?? TOKEN,
      ...(opts.ip === null ? {} : { 'x-forwarded-for': opts.ip ?? HOME }),
    },
  });
const addressBucket = (tenantId: string, ip: string | null): string =>
  linkAddressKey(tenantId, linkCall('any.test', { ip }));

/** The answer of an empty link bucket: `429 RATE_LIMITED`, scope `portal`, that bucket's headers. */
async function expectRefused(res: Response, limit: number, wait = 60): Promise<void> {
  expect(res.status).toBe(429);
  expect(res.headers.get('Retry-After')).toBe(`${wait}`);
  expect(rateHeaders(res)).toEqual({ limit: `${limit}`, remaining: '0', reset: `${wait}` });
  expect(await errorOf(res)).toEqual({
    code: 'RATE_LIMITED',
    data: { scope: 'portal', retryAfterSeconds: wait },
  });
}

/** Sends link requests one after the other; for each, whether it was let past its limits. */
async function passed(
  app: { fetch: (request: Request) => Promise<Response> },
  host: string,
  calls: LinkCall[],
): Promise<boolean[]> {
  const out: boolean[] = [];
  for (const call of calls) out.push((await app.fetch(linkCall(host, call))).status !== 429);
  return out;
}

/** A tenant with a signed-in member and a signed-in portal user, then these limits. */
async function workspace(limits: Record<string, number>) {
  const tag = newId().slice(-12);
  const memberEmail = `member-${tag}@link-rate.test`;
  const visitorEmail = `visitor-${tag}@link-rate.test`;
  const tenant = await seedTenant({
    subdomain: `linkrate${tag}`,
    plan: 'standard',
    users: [memberEmail],
  });
  others.push(tenant.tenantId);
  const portalHost = portalHostFor(tenant.subdomain);
  await seedPortalUser({ tenantId: tenant.tenantId, email: visitorEmail });
  const member = await signInAs(memberEmail, tenant.host);
  const visitor = await portalSignIn(visitorEmail, portalHost);
  await setLimits(tenant.tenantId, limits);
  /** The call of the member on the member API. */
  const memberCall = (headers?: Record<string, string>): Request =>
    portalRequest(tenant.host, '/api/rpc/me/get', {
      cookie: member.cookie,
      body: {},
      ...(headers ? { headers } : {}),
    });
  return { tenantId: tenant.tenantId, portalHost, member, visitor, visitorEmail, memberCall };
}

describe('which requests are link requests', () => {
  it('the header under /api/rpc/, whatever its value; nothing else', () => {
    const at = (path: string, value?: string): boolean =>
      isLinkRequest(
        new Request(`https://a.portal.test${path}`, {
          headers: value === undefined ? {} : { 'X-Portal-Link': value },
        }),
      );
    for (const value of ['', 'x', TOKEN]) {
      expect(at(`${PORTAL_RPC_PREFIX}/portal/me`, value)).toBe(true);
      expect(at(`${PORTAL_RPC_PREFIX}/no/such?x=1`, value)).toBe(true);
      expect(at(PORTAL_RPC_PREFIX, value)).toBe(false);
      expect(at('/api/rpcs/portal/me', value)).toBe(false);
      expect(at(BOOTSTRAP_PATH, value)).toBe(false);
      expect(at(`/x?${PORTAL_RPC_PREFIX}/portal/me`, value)).toBe(false);
    }
    expect(at(`${PORTAL_RPC_PREFIX}/portal/me`)).toBe(false);
  });
});

describe('the buckets of link requests', () => {
  it("unknown tokens are limited and never use up the members' bucket", async () => {
    const w = await workspace({ 'limits.enforce': 1, 'rate.links': 3, 'rate.tenant': 3 });
    const store = still();
    const [portals, members] = [portalApp({ rateStore: store }), testApp({ rateStore: store })];
    // Malformed and unknown tokens are charged alike; the portal user's cookie changes nothing.
    const calls = [
      { token: '' },
      { token: 'x' },
      { cookie: w.visitor.cookie },
      { token: 'y'.repeat(43) },
      { cookie: w.visitor.cookie },
    ];
    expect(await passed(portals, w.portalHost, calls)).toEqual([true, true, true, false, false]);
    await expectRefused(await portals.fetch(linkCall(w.portalHost)), 3);
    expect(store.peek(rateKey(w.tenantId), 3).remaining).toBe(3);
    expect((await members.fetch(w.memberCall())).status).toBe(200);
    const me = await portals.fetch(portalCall(w.portalHost, 'portal.me', w.visitor.cookie));
    expect(me.status).toBe(200);
    expect(store.peek(rateKey(w.tenantId), 3).remaining).toBe(1);
  });

  it('a flood from one address does not hold off a link request from another', async () => {
    const t = await portalWith({ 'rate.links': 2 });
    const time = clock();
    const app = portalApp({ rateStore: memoryRateStore({ now: time.now }) });
    const flood = Array.from({ length: 6 }, () => ({ ip: HOME }));
    expect(await passed(app, t.host, flood)).toEqual([true, true, false, false, false, false]);
    expect(await passed(app, t.host, [{ ip: AWAY }, { ip: null }])).toEqual([true, true]);
    // What the client wrote before the proxy's own entry chooses no other bucket.
    const forged = { ip: `192.0.2.1, ${HOME}` };
    expect(await passed(app, t.host, [forged])).toEqual([false]);
    // Requests without an address share a bucket: one of its two places is gone.
    expect(await passed(app, t.host, [{ ip: null }, { ip: null }])).toEqual([true, false]);
    time.add(60_000);
    expect(await passed(app, t.host, [{ ip: HOME }])).toEqual([true]);
  });

  it('the ceiling of a tenant holds off its link requests only', async () => {
    const limits = { 'limits.enforce': 1, 'rate.linksTenant': 2 };
    const [a, b] = [await workspace(limits), await portalWith(limits)];
    const store = still();
    const [portals, members] = [portalApp({ rateStore: store }), testApp({ rateStore: store })];
    const calls = [{ ip: HOME }, { ip: AWAY }, { ip: '192.0.2.44' }];
    expect(await passed(portals, a.portalHost, calls)).toEqual([true, true, false]);
    await expectRefused(await portals.fetch(linkCall(a.portalHost)), 2);
    const me = await portals.fetch(portalCall(a.portalHost, 'portal.me', a.visitor.cookie));
    expect(me.status).toBe(200);
    expect((await members.fetch(a.memberCall())).status).toBe(200);
    expect((await portals.fetch(portalCall(b.host, 'portal.me', first(b).cookie))).status).toBe(
      200,
    );
    // The other tenant's link requests are held off by its own ceiling only, from any address.
    expect(await passed(portals, b.host, calls)).toEqual([true, true, false]);
  });

  it('a refused address does not use up the ceiling', async () => {
    const t = await portalWith({ 'rate.links': 1, 'rate.linksTenant': 3 });
    const store = still();
    const app = portalApp({ rateStore: store });
    const flood = Array.from({ length: 5 }, () => ({ ip: HOME }));
    expect(await passed(app, t.host, flood)).toEqual([true, false, false, false, false]);
    expect(store.peek(linkCeilingKey(t.tenantId), 3).remaining).toBe(2);
    expect(await passed(app, t.host, [{ ip: AWAY }])).toEqual([true]);
  });

  it('an empty ceiling adds no bucket', async () => {
    const t = await portalWith({ 'rate.linksTenant': 2 });
    const store = still();
    const app = portalApp({ rateStore: store });
    expect(await passed(app, t.host, [{ ip: HOME }, { ip: AWAY }])).toEqual([true, true]);
    // The ceiling and the two addresses.
    expect(store.size()).toBe(3);
    const fresh = Array.from({ length: 20 }, (_, i) => ({ ip: `192.0.2.${i}` }));
    expect(await passed(app, t.host, fresh)).toEqual(fresh.map(() => false));
    expect(store.size()).toBe(3);
  });

  it('addresses of one IPv6 /64 are one', async () => {
    const t = await portalWith({ 'rate.links': 2 });
    const app = portalApp({ rateStore: still() });
    const calls = ['2001:db8:1:2::1', '2001:db8:1:2:ffff::9', '2001:db8:1:2:a:b:c:d'];
    expect(
      await passed(
        app,
        t.host,
        calls.map((ip) => ({ ip })),
      ),
    ).toEqual([true, true, false]);
    expect(await passed(app, t.host, [{ ip: '2001:db8:1:3::1' }])).toEqual([true]);
  });

  it('the address is in no log, no usage and no answer', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => {
        lines.push(JSON.stringify(args));
      });
    }
    const t = await portalWith({ 'rate.links': 1 });
    const batches: UsageItem[][] = [];
    const app = portalApp({ rateStore: still(), usage: async (b) => void batches.push(b) });
    const seen: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await app.fetch(linkCall(t.host));
      seen.push(JSON.stringify([...res.headers]), await res.text());
    }
    // A refusal here is the limit at work: it is counted as a request and as nothing `over`.
    expect(batches.flat().map((i) => [i.tenantId, i.metric, i.value])).toEqual(
      [1, 2, 3].map(() => [t.tenantId, 'api_calls', 1]),
    );
    for (const text of [...lines, ...seen, JSON.stringify(batches)]) {
      expect(text).not.toContain(HOME);
      expect(text).not.toContain(TOKEN);
    }
  });
});

/** A portal host whose one route charges the bucket of a link, as the reader of its row will. */
function linkApp(tenantId: string, limits: Record<string, number>, store: RateStore) {
  const app = new Hono<PortalEnv>();
  app.use('*', (c, next) => {
    c.set('host', { hostname: 'a.portal.test', tenant: { id: tenantId } } as never);
    c.set('runtime', { limits } as never);
    c.set('requestId', 'p-test');
    bindRateStore(c.req.raw, store);
    return next();
  });
  app.use('*', portalRateStage());
  app.all('*', async (c) => {
    const linkId = c.req.query('link');
    const refused = linkId ? await portalLinkRefusal(c, { tenantId, limits, linkId }) : null;
    return refused ?? c.json({ ok: true });
  });
  return (linkId?: string, ip = HOME): Promise<Response> =>
    Promise.resolve(
      app.fetch(
        linkCall('a.portal.test', {
          ip,
          path: `/api/rpc/portal/me${linkId ? `?link=${linkId}` : ''}`,
        }),
      ),
    );
}

describe('link limits act in observe too', () => {
  const MODES: [string, Record<string, number>][] = [
    ['limits.enforce 0', { 'limits.enforce': 0 }],
    ['limits.enforce absent', {}],
  ];

  describe.each(MODES)('%s', (_mode, mode) => {
    it('rate.links and rate.linksTenant: override and default', async () => {
      const t = await portalWith(mode);
      const own = (tenantId: string) => ({
        'rate.links': addressBucket(tenantId, HOME),
        'rate.linksTenant': linkCeilingKey(tenantId),
      });
      for (const [key, fallback] of [
        ['rate.links', 600],
        ['rate.linksTenant', 6000],
      ] as const) {
        // The default: all but one place of the bucket is taken before the first request.
        const store = still();
        expect(store.hit(own(t.tenantId)[key], fallback, fallback - 1).ok).toBe(true);
        const app = portalApp({ rateStore: store });
        expect(await passed(app, t.host, [{}]), key).toEqual([true]);
        await expectRefused(await app.fetch(linkCall(t.host)), fallback);
      }
      // The override, one tenant for each key.
      for (const key of ['rate.links', 'rate.linksTenant']) {
        const o = await portalWith({ ...mode, [key]: 2 });
        const app = portalApp({ rateStore: still() });
        expect(await passed(app, o.host, [{}, {}]), key).toEqual([true, true]);
        await expectRefused(await app.fetch(linkCall(o.host)), 2);
      }
    });

    it('rate.perLink: override and default', async () => {
      const [tenantId, link, other] = [newId(), newId(), newId()];
      for (const [limits, limit] of [
        [{ ...mode, 'rate.perLink': 7 }, 7],
        [mode, 120],
      ] as const) {
        const store = still();
        const key = rateKey(tenantId, portalRateSubject({ kind: 'link', id: link }));
        expect(store.hit(key, limit, limit - 1).ok).toBe(true);
        const call = linkApp(tenantId, limits, store);
        expect((await call(link)).status).toBe(200);
        // From another address too: the bucket is the link's.
        await expectRefused(await call(link, AWAY), limit);
        expect((await call(other)).status).toBe(200);
      }
    });
  });
});

describe('a limit of 0', () => {
  it('T20D attack 8: a limit of 0 refuses every link request and nobody else, in both modes', async () => {
    for (const mode of [0, 1]) {
      for (const key of ['rate.links', 'rate.linksTenant']) {
        const t = await workspace({ 'limits.enforce': mode, [key]: 0 });
        const store = still();
        const app = portalApp({ rateStore: store });
        for (const ip of [HOME, AWAY, null]) {
          const res = await app.fetch(linkCall(t.portalHost, { ip }));
          expect(res.status, key).toBe(429);
          expect(res.headers.get('Retry-After'), key).toBe('1');
          expect(rateHeaders(res), key).toEqual({ limit: '0', remaining: '0', reset: '0' });
        }
        // A refusal by a limit of 0 keeps nothing in memory.
        expect(store.size(), key).toBe(0);
        const visitor = portalCall(t.portalHost, 'portal.me', t.visitor.cookie);
        expect((await app.fetch(visitor)).status, key).toBe(200);
        expect((await testApp({ rateStore: store }).fetch(t.memberCall())).status, key).toBe(200);
      }
      const call = linkApp(newId(), { 'limits.enforce': mode, 'rate.perLink': 0 }, still());
      expect((await call(newId())).status).toBe(429);
    }
  });
});

describe('the bucket of one link', () => {
  it('the bucket of a link is in the headers of its own refusal only', async () => {
    const tenantId = newId();
    const link = newId();
    const store = still();
    const call = linkApp(tenantId, { 'rate.perLink': 2 }, store);
    // Two answers about a link that exists and one about none: they count one bucket down, that of
    // the address, though the link's has fewer places left.
    const answers = [await call(link), await call(), await call(link)];
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(answers.map(rateHeaders)).toEqual(
      ['599', '598', '597'].map((remaining) => ({ limit: '600', remaining, reset: '0' })),
    );
    await expectRefused(await call(link), 2);
    expect(rateHeaders(await call())).toEqual({ limit: '600', remaining: '595', reset: '0' });
  });
});

describe('where a request is charged', () => {
  it('a busy tenant charges a link request to the link buckets', async () => {
    setTenantWorkWaitMs(50);
    const t = await portalWith({ 'limits.enforce': 1, 'db.concurrent': 1, 'rate.links': 1 });
    const { store: recording, hits } = stillBuckets();
    const store = still();
    // New apps have no settings kept: the gate's own read asks for a place.
    const [counted, limited] = [
      portalApp({ rateStore: recording }),
      portalApp({ rateStore: store }),
    ];
    const held = await holdPlace(t.tenantId);
    const answers = [
      await counted.fetch(linkCall(t.host)),
      await limited.fetch(linkCall(t.host)),
      await limited.fetch(linkCall(t.host)),
    ] as [Response, Response, Response];
    await held.release();
    expect(hits).toEqual([addressBucket(t.tenantId, HOME), linkCeilingKey(t.tenantId)]);
    for (const busy of answers.slice(0, 2)) {
      expect(busy.status).toBe(429);
      expect((await errorOf(busy)).code).toBe('TENANT_BUSY');
      expect(rateHeaders(busy).limit).toBe('1');
    }
    await expectRefused(answers[2], 1);
    expect(store.peek(rateKey(t.tenantId), 6000).remaining).toBe(6000);
  });

  it('a link request is charged once to its two buckets, whatever its token, path and cookie', async () => {
    const t = await portalWith({});
    const { store, hits } = stillBuckets();
    const app = portalApp({ rateStore: store });
    const calls: LinkCall[] = [
      {},
      { token: '' },
      { token: 'not a token' },
      { path: '/api/rpc/portal/nothing' },
      { path: '/api/rpc/portal/config' },
    ];
    const own = [addressBucket(t.tenantId, HOME), linkCeilingKey(t.tenantId)];
    for (const call of calls) {
      await app.fetch(linkCall(t.host, call));
      expect(hits.splice(0), JSON.stringify(call)).toEqual(own);
    }
    await app.fetch(linkCall(t.host, { cookie: first(t).cookie }));
    expect(hits.slice(0, 2)).toEqual(own);
    expect(hits).not.toContain(rateKey(t.tenantId));
  });

  it("the header on another path still draws on the tenant's bucket", async () => {
    const w = await workspace({});
    const { store, hits } = stillBuckets();
    const [portals, members] = [portalApp({ rateStore: store }), testApp({ rateStore: store })];
    const headers = { [PORTAL_LINK_HEADER]: TOKEN, 'x-forwarded-for': HOME };
    for (const path of [BOOTSTRAP_PATH, '/nothing', PORTAL_RPC_PREFIX]) {
      await portals.fetch(portalRequest(w.portalHost, path, { headers }));
      expect(hits.splice(0), path).toEqual([rateKey(w.tenantId)]);
    }
    const start = { body: { email: w.visitorEmail }, headers };
    await portals.fetch(portalRequest(w.portalHost, PORTAL_SIGNIN_START_PATH, start));
    expect(hits.splice(0)).toEqual([rateKey(w.tenantId)]);
    // The member API knows no link: the header means nothing there on any path.
    expect((await members.fetch(w.memberCall(headers))).status).toBe(200);
    expect(hits).toEqual([
      rateKey(w.tenantId),
      rateKey(w.tenantId, { kind: 'user', id: w.member.userId }),
    ]);
  });

  it('a request without the header hits the buckets it hit before', async () => {
    const w = await workspace({});
    const { store, hits } = stillBuckets();
    const [portals, members] = [portalApp({ rateStore: store }), testApp({ rateStore: store })];
    expect((await members.fetch(w.memberCall())).status).toBe(200);
    expect(hits.splice(0)).toEqual([
      rateKey(w.tenantId),
      rateKey(w.tenantId, { kind: 'user', id: w.member.userId }),
    ]);
    const me = portalCall(w.portalHost, 'portal.me', w.visitor.cookie);
    expect((await portals.fetch(me)).status).toBe(200);
    expect(hits.splice(0)).toEqual([
      rateKey(w.tenantId),
      rateKey(w.tenantId, portalRateSubject({ kind: 'user', id: w.visitor.portalUserId })),
    ]);
    const start = portalRequest(w.portalHost, PORTAL_SIGNIN_START_PATH, {
      body: { email: w.visitorEmail },
    });
    expect((await portals.fetch(start)).status).toBe(200);
    expect(hits).toEqual([rateKey(w.tenantId)]);
  });
});
