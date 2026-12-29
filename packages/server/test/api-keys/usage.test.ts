// The limits and the metering of a key's requests (docs/design/part-09.md 2.12; step T09AS08):
// `rate.key` and `api.calls_month` in both modes, the metric `api_key_calls`, and the hour rows of
// `platform.api_key_hours`: what counts in them, from which address, and in how many writes.
// `platformApi`, `noteKeyUse` and `withKeyAccess` are the real ones, watched.
import { contract } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { implement } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withKeyAccess } from '../../src/api-keys/access.ts';
import { defineApiCredentialKind } from '../../src/api-keys/credentials.ts';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { noteKeyUse } from '../../src/api-keys/usage.ts';
import { memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { procedures } from '../../src/procedures/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { keyFor, v1, v1Request } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type Add = [
  tenantId: string,
  keyId: string,
  hour: Date,
  calls: number,
  errors: number,
  address: string | null,
];

/** The calls of `api_key_usage_add`, and what a test puts in front of them. */
const watch = vi.hoisted(() => ({
  adds: [] as unknown[][],
  /** Of the adds that run now, per key, and the most there ever were of one key. */
  running: new Map<string, number>(),
  most: 0,
  /** Runs before each add; a throw is a failed write. */
  before: null as ((args: unknown[]) => Promise<void>) | null,
  /** The requests that handed in their use. */
  noted: 0,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...given: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...given);
      const add: typeof api.api_key_usage_add = async (...args) => {
        const key = `${args[0]}|${args[1]}`;
        const now = (watch.running.get(key) ?? 0) + 1;
        watch.adds.push(args);
        watch.running.set(key, now);
        watch.most = Math.max(watch.most, now);
        try {
          await watch.before?.(args);
          await api.api_key_usage_add(...args);
        } finally {
          watch.running.set(key, (watch.running.get(key) ?? 0) - 1);
        }
      };
      return { ...api, api_key_usage_add: add };
    },
  };
});
vi.mock('../../src/api-keys/usage.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/api-keys/usage.ts')>();
  return {
    ...real,
    noteKeyUse: (use: Parameters<typeof real.noteKeyUse>[0]) => {
      const done = real.noteKeyUse(use);
      watch.noted += 1;
      return done;
    },
  };
});
vi.mock('../../src/api-keys/access.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/api-keys/access.ts')>();
  return { ...real, withKeyAccess: vi.fn(real.withKeyAccess) };
});

const CASE_MS = 60_000;
const LIST = { typeId: DEAL };
const impl = implement(contract).$context<RequestContext>();

let a: Workspace;
let b: Workspace;
const errors: string[] = [];

const setLimits = (tenantId: string, limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );

/** The hour rows of a tenant, one per key, summed over the hours (a test may cross one). */
async function hoursOf(tenantId: string) {
  const rows = (await withConn('admin', 'platform', (c) =>
    c.query(
      `select key_id::text as key, hour, calls, errors, addresses from platform.api_key_hours
        where tenant_id = $1::uuid order by hour`,
      [tenantId],
    ),
  )) as { key: string; hour: Date; calls: number; errors: number; addresses: string[] }[];
  const byKey: Record<string, { calls: number; errors: number; addresses: string[] }> = {};
  for (const row of rows) {
    expect(new Date(row.hour).getTime() % 3_600_000).toBe(0);
    expect(row.addresses.length).toBeLessThanOrEqual(5);
    const sum = byKey[row.key] ?? { calls: 0, errors: 0, addresses: [] };
    byKey[row.key] = sum;
    sum.calls += Number(row.calls);
    sum.errors += Number(row.errors);
    sum.addresses = [...new Set([...sum.addresses, ...row.addresses])];
  }
  return byKey;
}

/** The tenant's stored usage, metric to sum. */
async function usageOf(tenantId: string): Promise<Record<string, number>> {
  const rows = (await withConn('admin', 'platform', (c) =>
    c.query(
      `select metric, sum(value)::int as value from platform.usage_daily
        where tenant_id = $1::uuid group by metric`,
      [tenantId],
    ),
  )) as { metric: string; value: number }[];
  return Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]));
}

/** What the usage of a tenant grew by while `run` ran. */
async function grown(tenantId: string, run: () => Promise<unknown>) {
  const was = await usageOf(tenantId);
  await run();
  const now = await usageOf(tenantId);
  return (metric: string) => (now[metric] ?? 0) - (was[metric] ?? 0);
}

const from = (host: string, key: string, address: string, path = 'records/list') =>
  v1Request(host, key, path, LIST, { 'x-forwarded-for': address });

/** An app with buckets of its own. */
const newApp = (deps: Parameters<typeof testApp>[0] = {}) =>
  testApp({ rateStore: memoryRateStore(), reportError: () => {}, ...deps });

beforeAll(async () => {
  a = await crmWorkspace();
  b = await crmWorkspace();
  for (const ws of [a, b]) await overrideFeatures(ws.tenantId, { 'api.keys': true });
}, 120_000);

beforeEach(() => {
  watch.adds.length = 0;
  watch.running.clear();
  watch.most = 0;
  watch.before = null;
  watch.noted = 0;
  errors.length = 0;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args.map((x) => (x instanceof Error ? x.stack : JSON.stringify(x))).join(' '));
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await setLimits(a.tenantId, {});
});

describe('enforce', () => {
  it(
    'the call over rate.key is 429 for that key alone, and writes no use',
    async () => {
      const key = await keyFor(a, ROLE_IDS.admin);
      const other = await keyFor(a, ROLE_IDS.admin);
      const ofB = await keyFor(b, ROLE_IDS.admin);
      await setLimits(a.tenantId, { 'rate.key': 2, 'limits.enforce': 1 });
      const app = newApp();
      expect((await v1(app, b.host, ofB.key, 'records/list', LIST)).status).toBe(200);
      const counted = await grown(a.tenantId, async () => {
        for (const left of ['1', '0']) {
          const res = await v1(app, a.host, key.key, 'records/list', LIST);
          expect(res.status).toBe(200);
          expect(res.headers.get('RateLimit-Remaining')).toBe(left);
        }
        const res = await v1(app, a.host, key.key, 'records/list', LIST);
        expect(res.status).toBe(429);
        const wait = Number(res.headers.get('Retry-After'));
        expect(wait).toBeGreaterThan(0);
        expect(wait).toBeLessThanOrEqual(61);
        expect(res.headers.get('RateLimit-Limit')).toBe('2');
        expect(res.headers.get('RateLimit-Remaining')).toBe('0');
        expect(res.headers.get('RateLimit-Reset')).toBe(String(wait));
        // The whole answer: nothing of another key, member or tenant.
        expect(res.body).toEqual({
          defined: true,
          code: 'RATE_LIMITED',
          status: 429,
          message: expect.any(String),
          data: { scope: 'key', retryAfterSeconds: wait },
        });
      });
      expect(counted('api_key_calls')).toBe(2);
      expect(counted('over.rate.key')).toBe(0);
      expect((await hoursOf(a.tenantId))[key.id]?.calls).toBe(2);

      expect((await v1(app, a.host, other.key, 'records/list', LIST)).status).toBe(200);
      const member = app.as(a.members.admin.session, a.host);
      expect((await member.call('records.list', LIST)).status).toBe(200);
      expect((await v1(app, b.host, ofB.key, 'records/list', LIST)).status).toBe(200);
    },
    CASE_MS,
  );

  it(
    'a call over api.calls_month is 402 with the key, the used and the limit; it is seen in the hour',
    async () => {
      const ws = await crmWorkspace();
      await overrideFeatures(ws.tenantId, { 'api.keys': true });
      await setLimits(ws.tenantId, { 'api.calls_month': 2, 'limits.enforce': 1 });
      const key = await keyFor(ws, ROLE_IDS.admin);
      const second = await keyFor(ws, ROLE_IDS.admin);
      const app = newApp();
      for (const { key: text } of [key, second]) {
        expect((await v1(app, ws.host, text, 'records/list', LIST)).status).toBe(200);
      }
      const res = await v1(app, ws.host, key.key, 'records/list', LIST);
      expect(res.status).toBe(402);
      expect(res.body).toEqual({
        defined: true,
        code: 'QUOTA_EXCEEDED',
        status: 402,
        message: expect.any(String),
        data: { key: 'api.calls_month', used: 2, limit: 2 },
      });
      // An unknown path stays unknown, and a member has no such quota.
      expect((await v1(app, ws.host, key.key, 'builder/publish', {})).status).toBe(404);
      const member = app.as(ws.members.admin.session, ws.host);
      expect((await member.call('records.list', LIST)).status).toBe(200);
      const usage = await usageOf(ws.tenantId);
      expect(usage.api_key_calls).toBe(2);
      expect(usage['over.api.calls_month']).toBeUndefined();
      expect(await hoursOf(ws.tenantId)).toEqual({
        [key.id]: { calls: 3, errors: 0, addresses: [] },
        [second.id]: { calls: 1, errors: 0, addresses: [] },
      });
    },
    CASE_MS,
  );
});

describe('observe', () => {
  it(
    'the same calls pass, and what would have refused is counted',
    async () => {
      const ws = await crmWorkspace();
      await overrideFeatures(ws.tenantId, { 'api.keys': true });
      await setLimits(ws.tenantId, { 'rate.key': 2, 'api.calls_month': 1, 'limits.enforce': 0 });
      const key = await keyFor(ws, ROLE_IDS.admin);
      const app = newApp();
      for (let i = 0; i < 3; i += 1) {
        const res = await v1(app, ws.host, key.key, 'records/list', LIST);
        expect(res.status).toBe(200);
        expect(res.headers.get('RateLimit-Limit')).toBe('2');
      }
      expect(await usageOf(ws.tenantId)).toMatchObject({
        api_calls: 3,
        api_key_calls: 3,
        'over.rate.key': 1,
        'over.api.calls_month': 2,
      });
      expect((await hoursOf(ws.tenantId))[key.id]).toMatchObject({ calls: 3, errors: 0 });
    },
    CASE_MS,
  );
});

describe('what is counted', () => {
  it(
    'a refused credential charges no bucket and writes no use, whichever check refused it',
    async () => {
      const ws = await crmWorkspace();
      await overrideFeatures(ws.tenantId, { 'api.keys': true });
      const good = await keyFor(ws, ROLE_IDS.admin);
      const refused: Record<string, string | null> = {
        none: null,
        malformed: 'erpk1_nothing',
        'an unknown prefix': good.key.replace('erpk1_', 'erpk2_'),
        "another tenant's": (await keyFor(b, ROLE_IDS.admin)).key,
        'an unknown id': mintApiKey(ws.tenantId, newId()).key,
        'a wrong secret': `${good.key.slice(0, -43)}${mintApiKey(ws.tenantId, newId()).key.slice(-43)}`,
        revoked: (await keyFor(ws, ROLE_IDS.admin, { status: 'revoked' })).key,
        expired: (await keyFor(ws, ROLE_IDS.admin, { expiresAt: new Date(Date.now() - 1000) })).key,
      };
      const rateStore = memoryRateStore();
      const app = newApp({ rateStore });
      const ofB = await hoursOf(b.tenantId);
      for (const [name, key] of Object.entries(refused)) {
        const res = await v1(app, ws.host, key, 'records/list', LIST);
        expect(res.status, name).toBe(401);
        expect(res.headers.get('RateLimit-Limit'), name).toBeNull();
        expect(rateStore.size(), name).toBe(0);
        expect(watch.noted, name).toBe(0);
      }
      expect(watch.adds).toEqual([]);
      expect(await hoursOf(ws.tenantId)).toEqual({});
      expect(await hoursOf(b.tenantId)).toEqual(ofB);
      // The mails are the sign-ins of the members.
      const { emails_sent: _mails, ...usage } = await usageOf(ws.tenantId);
      expect(usage).toEqual({ api_calls: Object.keys(refused).length });
      // The control: the same app counts the good key everywhere.
      expect((await v1(app, ws.host, good.key, 'records/list', LIST)).status).toBe(200);
      expect(rateStore.size()).toBe(2);
      expect((await hoursOf(ws.tenantId))[good.id]?.calls).toBe(1);
      expect((await usageOf(ws.tenantId)).api_key_calls).toBe(1);
    },
    CASE_MS,
  );

  it(
    'every answer after the rate counts as a call, one of 500 or more also as an error',
    async () => {
      const router = {
        ...procedures,
        records: {
          ...procedures.records,
          get: impl.records.get.handler(async () => {
            throw new Error('broken on purpose');
          }),
        },
      };
      const app = newApp({ router: router as never });
      const key = await keyFor(a, ROLE_IDS.admin);
      const ask = async (path: string, input: unknown = LIST) =>
        (await v1(app, a.host, key.key, path, input)).status;
      expect(await ask('records/list')).toBe(200);
      expect(await ask('records/list', { typeId: 7 })).toBe(400);
      expect(await ask('records/nothing')).toBe(404);
      const row = async (id = key.id) => (await hoursOf(a.tenantId))[id];
      expect(await row()).toEqual({ calls: 3, errors: 0, addresses: [] });
      expect(await ask('records/get', { typeId: DEAL, id: newId() })).toBe(500);
      expect(await row()).toEqual({ calls: 4, errors: 1, addresses: [] });
      // An error past every handler, answered by the app's own error answer.
      vi.mocked(withKeyAccess).mockRejectedValueOnce(new Error('connection lost'));
      expect(await ask('records/list')).toBe(500);
      expect(await row()).toEqual({ calls: 5, errors: 2, addresses: [] });

      const roleless = await keyFor(a, newId());
      expect((await v1(app, a.host, roleless.key, 'records/list', LIST)).status).toBe(403);
      expect(await row(roleless.id)).toEqual({ calls: 1, errors: 0, addresses: [] });
    },
    CASE_MS,
  );

  it(
    'the address is the one the proxy wrote, never what the caller put before it; five are kept',
    async () => {
      const app = newApp();
      const key = await keyFor(a, ROLE_IDS.admin);
      const spoofed = await app.fetch(from(a.host, key.key, '198.51.100.66, 203.0.113.1'));
      expect(spoofed.status).toBe(200);
      expect((await hoursOf(a.tenantId))[key.id]?.addresses).toEqual(['203.0.113.1']);
      for (let i = 1; i <= 7; i += 1) {
        const res = await app.fetch(from(a.host, key.key, `203.0.113.${i}`));
        expect(res.status).toBe(200);
      }
      const row = (await hoursOf(a.tenantId))[key.id];
      expect(row?.calls).toBe(8);
      expect(row?.addresses.length).toBeGreaterThanOrEqual(5);
      expect(row?.addresses).not.toContain('198.51.100.66');
    },
    CASE_MS,
  );

  it('a session request writes none of it', async () => {
    const app = newApp();
    const before = await hoursOf(a.tenantId);
    const counted = await grown(a.tenantId, async () => {
      const member = app.as(a.members.admin.session, a.host);
      expect((await member.call('records.list', LIST)).status).toBe(200);
    });
    expect(counted('api_calls')).toBe(1);
    expect(counted('api_key_calls')).toBe(0);
    expect([watch.noted, watch.adds.length]).toEqual([0, 0]);
    expect(await hoursOf(a.tenantId)).toEqual(before);
  });

  it('another kind of credential is charged and metered as it says, without an hour row', async () => {
    const prefix = 'erpt8_';
    const id = newId();
    defineApiCredentialKind({
      prefix,
      tenantOf: (text) => text.slice(prefix.length),
      verify: async () => ({
        kind: 'test',
        id,
        name: 'Test',
        roleId: ROLE_IDS.admin,
        expiresAt: null,
        rate: { kind: 'key', id },
        meter: 'test_calls',
        requestIdPrefix: `test:${id}`,
      }),
    });
    const rateStore = memoryRateStore();
    const app = newApp({ rateStore });
    const counted = await grown(a.tenantId, async () => {
      const res = await v1(app, a.host, `${prefix}${a.tenantId}`, 'records/list', LIST);
      expect(res.status).toBe(200);
    });
    expect(rateStore.peek(rateKey(a.tenantId, { kind: 'key', id }), 10).remaining).toBe(9);
    expect([counted('test_calls'), counted('api_key_calls')]).toEqual([1, 0]);
    expect(watch.noted).toBe(0);
  });
});

describe('the writes', () => {
  it('a write that fails changes no answer and is logged without a secret', async () => {
    const app = newApp();
    const key = await keyFor(a, ROLE_IDS.admin);
    const good = await v1(app, a.host, key.key, 'records/list', LIST);
    watch.before = async () => {
      throw new Error(`refused for ${key.key}`);
    };
    const list = await v1(app, a.host, key.key, 'records/list', LIST);
    expect([list.status, list.body]).toEqual([200, good.body]);
    expect((await v1(app, a.host, key.key, 'records/nothing', LIST)).status).toBe(404);
    expect(watch.adds).toHaveLength(3);
    expect(errors).toHaveLength(2);
    expect(errors.join()).toContain('refused for');
    expect(errors.join()).not.toContain(key.key.slice(-43));
    // The next one is written again.
    watch.before = null;
    expect((await v1(app, a.host, key.key, 'records/list', LIST)).status).toBe(200);
    expect((await hoursOf(a.tenantId))[key.id]?.calls).toBe(2);
  });

  it.each([
    { addresses: 1, writes: 2 },
    // The first alone, then one batch: five addresses, and the calls of the others without one.
    { addresses: 20, writes: 7 },
  ])(
    '50 calls of one key at once from $addresses address(es) count 50 in $writes writes, one at a time',
    async ({ addresses, writes }) => {
      const app = newApp();
      const key = await keyFor(a, ROLE_IDS.admin);
      let release: () => void = () => {};
      const all = new Promise<void>((resolve) => {
        release = resolve;
      });
      // The first write lasts until every other call has ended and waits for the next batch.
      watch.before = () => all;
      const calls = Array.from({ length: 50 }, (_, i) =>
        app.fetch(from(a.host, key.key, `203.0.113.${(i % addresses) + 1}`)),
      );
      await vi.waitFor(() => expect(watch.noted).toBe(50), { timeout: 40_000, interval: 20 });
      expect(watch.adds).toHaveLength(1);
      release();
      const answers = await Promise.all(calls);
      expect(answers.map((res) => res.status)).toEqual(Array(50).fill(200));
      const adds = watch.adds as Add[];
      // A run that crosses an hour splits the batch's sums over two hours.
      const hours = new Set(adds.map((add) => add[2].getTime())).size;
      expect(adds.length).toBeLessThanOrEqual(1 + (writes - 1) * hours);
      if (hours === 1) expect(adds).toHaveLength(writes);
      expect(watch.most).toBe(1);
      expect(adds.reduce((sum, add) => sum + add[3], 0)).toBe(50);
      expect((await hoursOf(a.tenantId))[key.id]).toMatchObject({ calls: 50, errors: 0 });
    },
    CASE_MS,
  );

  it('two hours of one batch are two rows, each with its own calls and errors', async () => {
    const keyId = newId();
    const use = { tenantId: a.tenantId, keyId, address: '203.0.113.9' };
    let release: () => void = () => {};
    const first = new Promise<void>((resolve) => {
      release = resolve;
    });
    watch.before = () => first;
    const early = new Date('2026-12-21T09:59:59.999Z');
    const late = new Date('2026-12-21T10:00:00.000Z');
    const notes = [
      noteKeyUse({ ...use, status: 200, at: early }),
      noteKeyUse({ ...use, status: 503, at: early }),
      noteKeyUse({ ...use, status: 499, at: late }),
      noteKeyUse({ ...use, status: 500, at: late }),
    ];
    release();
    await Promise.all(notes);
    const [nine, ten] = [new Date('2026-12-21T09:00:00Z'), new Date('2026-12-21T10:00:00Z')];
    expect(watch.adds).toEqual([
      [a.tenantId, keyId, nine, 1, 0, use.address],
      [a.tenantId, keyId, nine, 1, 1, use.address],
      [a.tenantId, keyId, ten, 2, 1, use.address],
    ]);
  });

  it(
    'while a write of a key hangs in the database, another tenant is answered',
    async () => {
      const app = newApp();
      const key = await keyFor(a, ROLE_IDS.admin);
      expect((await app.fetch(from(a.host, key.key, '203.0.113.1'))).status).toBe(200);
      watch.noted = 0;
      let calls: Promise<Response>[] = [];
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        try {
          // The row of the key stays locked, so its write holds a platform connection and waits.
          await c.query('select 1 from platform.api_key_hours where key_id = $1::uuid for update', [
            key.id,
          ]);
          calls = Array.from({ length: 12 }, (_, i) =>
            app.fetch(from(a.host, key.key, `203.0.113.${i + 1}`)),
          );
          await vi.waitFor(() => expect(watch.noted).toBe(12), { timeout: 30_000, interval: 20 });
          expect([...watch.running.values()]).toEqual([1]);
          const member = app.as(b.members.admin.session, b.host);
          let timer: ReturnType<typeof setTimeout> | undefined;
          const stuck = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), 20_000);
          });
          const answered = await Promise.race([member.call('records.list', LIST), stuck]);
          clearTimeout(timer);
          expect(answered?.status).toBe(200);
          expect([...watch.running.values()]).toEqual([1]);
        } finally {
          await c.query('rollback');
        }
      });
      expect((await Promise.all(calls)).every((res) => res.status === 200)).toBe(true);
      expect((await hoursOf(a.tenantId))[key.id]?.calls).toBe(13);
    },
    CASE_MS,
  );
});
