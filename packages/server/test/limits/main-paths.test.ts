// T06C merge of main (T09D, T06A): the tenant limits reach the request paths main brought. The
// lazy procedure `changes.since` (`meta.access: 'lazy'`) is charged to the tenant's and the user's
// buckets, passes the front door and runs its lazy access under the tenant's database cap, while
// main's rule that a poll writes no `api_calls` holds: what a limit counted in observe is written
// as its own `over.<key>` item. `records.totals` with `fresh: true` is charged, capped and counted
// as any procedure. Every procedure marked `publicApi` (T09D) is a tenant procedure of `/api/rpc`
// and is charged there; on `/api/v1` a request whose key is refused charges no bucket, and one with
// a real key (T09AS08) is charged to its tenant and its key and passes both caps on work in flight.
import { contract, publicPaths } from '@erp/api-contract';
import { getTenantDb, setTenantWorkLimit, tenantWorkInUse, type UsageItem } from '@erp/db';
import { setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FrontDoor, frontDoor } from '../../src/limits/front-door.ts';
import { memoryRateStore, type RateStore, rateKey } from '../../src/limits/rate.ts';
import { USAGE_EXEMPT_PATH } from '../../src/middleware/usage.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, ROLE_IDS } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const CASE_MS = 30_000;
const WAIT_MS = 100;

beforeEach(() => {
  setTenantWorkWaitMs(WAIT_MS);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function setLimits(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

/** A tenant with `changes.feed` on and these limits, before its first request. */
async function feedTenant(limits: Record<string, number>) {
  const email = `${unique('member')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('t'), plan: 'standard', users: [email] });
  await overrideFeatures(tenant.tenantId, { 'changes.feed': true });
  await setLimits(tenant.tenantId, limits);
  const session = await signInAs(email, tenant.host);
  return { tenant, cookie: session.cookie };
}

const post = (host: string, path: string, input: unknown, cookie?: string): Request =>
  new Request(`https://${host}${path}`, {
    method: 'POST',
    headers: {
      origin: `https://${host}`,
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ json: input }),
  });

const rateHeaders = (res: Response) => ({
  limit: res.headers.get('RateLimit-Limit'),
  remaining: res.headers.get('RateLimit-Remaining'),
});

const codeOf = async (res: Response) =>
  ((await res.json()) as { json: { code: string; data: unknown } }).json;

/** The tenant's stored usage, metric to sum. */
async function usageOf(tenantId: string): Promise<Record<string, number>> {
  const rows = (await withConn('admin', 'platform', (c) =>
    c.query(
      'select metric, sum(value)::int as value from platform.usage_daily where tenant_id = $1 group by metric',
      [tenantId],
    ),
  )) as { metric: string; value: number }[];
  return Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]));
}

/** A transaction of the tenant that holds its place until `release()`. */
async function hold(tenantId: string) {
  let release: () => void = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started: () => void = () => {};
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const done = getTenantDb(tenantId).read(async () => {
    started();
    await until;
  });
  await running;
  return { release, done };
}

describe('the lazy changes.since path under the tenant limits', () => {
  it(
    'enforce: a poll is charged to the tenant and the user, refused 429 RATE_LIMITED, and writes no api_calls',
    async () => {
      const { tenant, cookie } = await feedTenant({ 'rate.user': 2, 'limits.enforce': 1 });
      const batches: UsageItem[][] = [];
      const app = testApp({
        rateStore: memoryRateStore(),
        usage: async (b) => void batches.push(b),
      });
      const first = await app.fetch(post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie));
      expect(first.status).toBe(200);
      expect(rateHeaders(first)).toEqual({ limit: '2', remaining: '1' });
      const second = await app.fetch(
        post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie),
      );
      expect(second.status).toBe(200);
      expect(rateHeaders(second)).toEqual({ limit: '2', remaining: '0' });
      const refused = await app.fetch(
        post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie),
      );
      expect(refused.status).toBe(429);
      expect(refused.headers.get('Retry-After')).not.toBeNull();
      expect(await codeOf(refused)).toMatchObject({
        code: 'RATE_LIMITED',
        data: { scope: 'user' },
      });
      // Main's rule holds beside the limits: a poll writes no usage of the request.
      expect(batches).toEqual([]);
    },
    CASE_MS,
  );

  it(
    "enforce: a poll is charged to the tenant's own bucket, refused 429 RATE_LIMITED scope tenant; another tenant's poll is not",
    async () => {
      // Independent review of the merge (T06CmergeT06A): the case above empties `rate.user`
      // only, so it passed with the `rate.tenant` step of `chargeRate` skipped for the poll.
      const { tenant, cookie } = await feedTenant({
        'rate.tenant': 2,
        'rate.user': 100,
        'limits.enforce': 1,
      });
      const other = await feedTenant({ 'rate.tenant': 2, 'rate.user': 100, 'limits.enforce': 1 });
      const batches: UsageItem[][] = [];
      const app = testApp({
        rateStore: memoryRateStore(),
        usage: async (b) => void batches.push(b),
      });
      const poll = (host: string, c: string) =>
        app.fetch(post(host, USAGE_EXEMPT_PATH, { cursor: null }, c));
      const first = await poll(tenant.host, cookie);
      expect(first.status).toBe(200);
      expect(rateHeaders(first)).toEqual({ limit: '2', remaining: '1' });
      expect((await poll(tenant.host, cookie)).status).toBe(200);
      const refused = await poll(tenant.host, cookie);
      expect(refused.status).toBe(429);
      expect(refused.headers.get('Retry-After')).not.toBeNull();
      expect(await codeOf(refused)).toMatchObject({
        code: 'RATE_LIMITED',
        data: { scope: 'tenant' },
      });
      // The other tenant's bucket is its own: its first poll is answered with its full bucket.
      const theirs = await poll(other.tenant.host, other.cookie);
      expect(theirs.status).toBe(200);
      expect(rateHeaders(theirs)).toEqual({ limit: '2', remaining: '1' });
      expect(batches).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'observe: nothing is refused, over.rate.user is written for the tenant, api_calls is not',
    async () => {
      const { tenant, cookie } = await feedTenant({ 'rate.user': 1, 'limits.enforce': 0 });
      vi.stubEnv('LIMITS_ENFORCE', '1');
      const app = testApp({ rateStore: memoryRateStore() });
      const statuses: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const res = await app.fetch(post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie));
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 200]);
      await vi.waitFor(async () => {
        const usage = await usageOf(tenant.tenantId);
        expect(usage['over.rate.user']).toBe(2);
        expect(usage.api_calls).toBeUndefined();
      });
    },
    CASE_MS,
  );

  it(
    'a poll the front door refused answers 429 TENANT_BUSY',
    async () => {
      const { tenant, cookie } = await feedTenant({ 'limits.enforce': 1 });
      const entered: string[] = [];
      const busy: FrontDoor = {
        enter: async (tenantId) => {
          entered.push(tenantId);
          return { ok: false, retryAfterSeconds: 1 };
        },
        inFlight: () => 0,
        waiting: () => 0,
      };
      const app = testApp({ frontDoor: busy });
      const res = await app.fetch(post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie));
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe('1');
      expect((await codeOf(res)).code).toBe('TENANT_BUSY');
      expect(entered).toEqual([tenant.tenantId]);
    },
    CASE_MS,
  );

  it(
    'the lazy access, built in the handler, runs under the database cap: 429 TENANT_BUSY, not 500',
    async () => {
      const { tenant, cookie } = await feedTenant({ 'db.concurrent': 1, 'limits.enforce': 1 });
      const report = vi.fn();
      const app = testApp({ reportError: report });
      setTenantWorkLimit(tenant.tenantId, { max: 1, enforce: true });
      const held = await hold(tenant.tenantId);
      // A first poll (no cursor) takes the database way, so its handler builds the access.
      const res = await app.fetch(post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie));
      held.release();
      await held.done;
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe('1');
      expect(await codeOf(res)).toMatchObject({
        code: 'TENANT_BUSY',
        data: { retryAfterSeconds: 1 },
      });
      expect(report).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(tenantWorkInUse(tenant.tenantId)).toBe(0));
      // Once the place is free the same poll is answered.
      const again = await app.fetch(post(tenant.host, USAGE_EXEMPT_PATH, { cursor: null }, cookie));
      expect(again.status).toBe(200);
    },
    CASE_MS,
  );
});

describe('records.totals with fresh under the tenant limits', () => {
  it(
    'is charged and counted, refused 429 RATE_LIMITED in enforce, and its database work is capped',
    async () => {
      const ws = await crmWorkspace();
      await overrideFeatures(ws.tenantId, { 'changes.feed': true });
      await setLimits(ws.tenantId, { 'rate.user': 2, 'db.concurrent': 1, 'limits.enforce': 1 });
      const cookie = ws.members.admin.session.cookie;
      const input = { typeId: DEAL, measures: [{ fn: 'count' }], fresh: true };
      const batches: UsageItem[][] = [];
      const app = testApp({
        rateStore: memoryRateStore(),
        usage: async (b) => void batches.push(b),
        reportError: () => {},
      });

      const ok = await app.fetch(post(ws.host, '/api/rpc/records/totals', input, cookie));
      expect(ok.status).toBe(200);
      expect(rateHeaders(ok)).toEqual({ limit: '2', remaining: '1' });
      expect(batches.flat()).toContainEqual(
        expect.objectContaining({ tenantId: ws.tenantId, metric: 'api_calls', value: 1 }),
      );

      // The database cap: a fresh total waits for a place of the tenant and is refused busy.
      setTenantWorkLimit(ws.tenantId, { max: 1, enforce: true });
      const held = await hold(ws.tenantId);
      const busy = await app.fetch(post(ws.host, '/api/rpc/records/totals', input, cookie));
      held.release();
      await held.done;
      expect(busy.status).toBe(429);
      expect((await codeOf(busy)).code).toBe('TENANT_BUSY');

      // The user's bucket of 2 is now empty.
      const refused = await app.fetch(post(ws.host, '/api/rpc/records/totals', input, cookie));
      expect(refused.status).toBe(429);
      expect(await codeOf(refused)).toMatchObject({
        code: 'RATE_LIMITED',
        data: { scope: 'user' },
      });
    },
    CASE_MS,
  );
});

describe('the public procedures of T09D under the tenant limits', () => {
  it(
    'every publicApi procedure is charged on /api/rpc; a refused key on /api/v1 charges nothing',
    async () => {
      const paths = publicPaths(contract);
      expect(paths.length).toBeGreaterThan(0);
      const email = `${unique('member')}@example.test`;
      const tenant = await seedTenant({ subdomain: unique('t'), plan: 'standard', users: [email] });
      const limit = paths.length + 5;
      await setLimits(tenant.tenantId, { 'rate.user': limit, 'limits.enforce': 1 });
      const { cookie } = await signInAs(email, tenant.host);
      const app = testApp({ rateStore: memoryRateStore(), reportError: () => {} });

      let remaining = limit;
      for (const path of paths) {
        const res = await app.fetch(
          post(tenant.host, `/api/rpc/${path.replaceAll('.', '/')}`, {}, cookie),
        );
        remaining -= 1;
        expect(rateHeaders(res), path).toEqual({
          limit: String(limit),
          remaining: String(remaining),
        });
      }

      // An operation under /api/v1 with a bad key is refused before any bucket is charged.
      const v1 = await app.fetch(
        new Request(`https://${tenant.host}/api/v1/records/list`, {
          method: 'POST',
          headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' },
          body: '{}',
        }),
      );
      expect(v1.status).toBe(401);
      expect(v1.headers.get('RateLimit-Limit')).toBeNull();
    },
    CASE_MS,
  );
});

describe('a real key on /api/v1 under the tenant limits', () => {
  const LIST = { typeId: DEAL };

  /** A workspace with one key of its admin role and these limits, before its first request. */
  async function keyWorkspace(limits: Record<string, number>) {
    const ws = await crmWorkspace();
    await overrideFeatures(ws.tenantId, { 'api.keys': true });
    await setLimits(ws.tenantId, limits);
    return { ws, key: await keyFor(ws, ROLE_IDS.admin) };
  }

  /** The plain answer of a full workspace, without the envelope of `/api/rpc`. */
  const busy = (res: Awaited<ReturnType<typeof v1>>) => {
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    expect(res.body).toEqual({
      defined: true,
      code: 'TENANT_BUSY',
      status: 429,
      message: expect.any(String),
      data: { retryAfterSeconds: 1 },
    });
  };

  /** A rate store that has `act` done once the key is verified and before its access is read. */
  const storeThat = (act: () => Promise<void>): RateStore => {
    const store = memoryRateStore();
    let done = false;
    return {
      peek: store.peek,
      async hit(...args) {
        if (!done) {
          done = true;
          await act();
        }
        return store.hit(...args);
      },
    };
  };

  it(
    "a call is charged once to the tenant's bucket and once to the key's, with the headers",
    async () => {
      const { ws, key } = await keyWorkspace({
        'rate.tenant': 50,
        'rate.key': 10,
        'limits.enforce': 1,
      });
      const store = memoryRateStore();
      const app = testApp({ rateStore: store });
      for (const used of [1, 2]) {
        const res = await v1(app, ws.host, key.key, 'records/list', LIST);
        expect(res.status).toBe(200);
        expect(store.peek(rateKey(ws.tenantId), 50).remaining).toBe(50 - used);
        expect(store.peek(rateKey(ws.tenantId, { kind: 'key', id: key.id }), 10).remaining).toBe(
          10 - used,
        );
        expect(store.size()).toBe(2);
        expect(res.headers.get('RateLimit-Limit')).toBe('10');
        expect(res.headers.get('RateLimit-Remaining')).toBe(String(10 - used));
        expect(res.headers.get('RateLimit-Reset')).toBe('0');
      }
    },
    CASE_MS,
  );

  it(
    'enforce: a full front door and a full database cap, at the key and at its access, answer 429 TENANT_BUSY',
    async () => {
      const { ws, key } = await keyWorkspace({ 'db.concurrent': 1, 'limits.enforce': 1 });
      const report = vi.fn();
      const call = (deps: Parameters<typeof testApp>[0]) =>
        v1(testApp({ reportError: report, ...deps }), ws.host, key.key, 'records/list', LIST);

      const door = frontDoor({ waitMs: WAIT_MS });
      const taken = await door.enter(ws.tenantId, { 'db.concurrent': 1, 'limits.enforce': 1 });
      if (!taken.ok) throw new Error('the empty front door refused');
      busy(await call({ frontDoor: door }));
      taken.place.release();

      setTenantWorkLimit(ws.tenantId, { max: 1, enforce: true });
      const atVerify = await hold(ws.tenantId);
      const store = memoryRateStore();
      busy(await call({ rateStore: store }));
      // Refused before the key was accepted: no bucket was charged.
      expect(store.size()).toBe(0);
      atVerify.release();
      await atVerify.done;

      let atAccess: Awaited<ReturnType<typeof hold>> | null = null;
      const later = storeThat(async () => {
        atAccess = await hold(ws.tenantId);
      });
      busy(await call({ rateStore: later }));
      const held = atAccess as Awaited<ReturnType<typeof hold>> | null;
      if (!held) throw new Error('the place was not taken between the key and its access');
      expect((await later.peek(rateKey(ws.tenantId), 50)).remaining).toBe(49);
      held.release();
      await held.done;

      expect(report).not.toHaveBeenCalled();
      // Of the three only the last was a call of an accepted key; a full cap is not an error of it.
      const uses = await withConn('admin', 'platform', (c) =>
        c.query(
          `select sum(calls)::int as calls, sum(errors)::int as errors
             from platform.api_key_hours where tenant_id = $1::uuid and key_id = $2::uuid`,
          [ws.tenantId, key.id],
        ),
      );
      expect(uses).toEqual([{ calls: 1, errors: 0 }]);
      expect((await call({})).status).toBe(200);
    },
    CASE_MS,
  );

  it(
    'observe: the same three pass and are counted as over.db.concurrent',
    async () => {
      const over = async (
        run: (ws: Awaited<ReturnType<typeof keyWorkspace>>) => Promise<{ status: number }>,
      ) => {
        const made = await keyWorkspace({ 'db.concurrent': 1, 'limits.enforce': 0 });
        expect((await run(made)).status).toBe(200);
        return (await usageOf(made.ws.tenantId))['over.db.concurrent'] ?? 0;
      };
      const list = (deps: Parameters<typeof testApp>[0], host: string, key: string) =>
        v1(testApp(deps), host, key, 'records/list', LIST);

      const atDoor = await over(async ({ ws, key }) => {
        const door = frontDoor();
        const taken = await door.enter(ws.tenantId, { 'db.concurrent': 1, 'limits.enforce': 0 });
        const res = await list({ frontDoor: door }, ws.host, key.key);
        if (taken.ok) taken.place.release();
        return res;
      });
      expect(atDoor).toBe(1);

      const atVerify = await over(async ({ ws, key }) => {
        setTenantWorkLimit(ws.tenantId, { max: 1, enforce: false });
        const held = await hold(ws.tenantId);
        const res = await list({}, ws.host, key.key);
        held.release();
        await held.done;
        return res;
      });
      expect(atVerify).toBeGreaterThan(0);

      const atAccess = await over(async ({ ws, key }) => {
        let held: Awaited<ReturnType<typeof hold>> | undefined;
        const rateStore = storeThat(async () => {
          held = await hold(ws.tenantId);
        });
        const res = await list({ rateStore }, ws.host, key.key);
        held?.release();
        await held?.done;
        return res;
      });
      // The key was read before the place was taken: one less than above.
      expect(atAccess).toBe(atVerify - 1);
    },
    CASE_MS * 2,
  );
});
