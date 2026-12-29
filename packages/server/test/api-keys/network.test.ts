// The network allow-list on `/api/v1` (tenancy.md §6.8; the closing merge of T09A with T12F): an
// accepted credential, of whatever kind, is refused from outside the workspace's list as a member's
// session is on `/api/rpc`, by the same `networkRefuses`, and a refused one tells nothing of a list.
// The driver is the real one, watched: every statement of the API's role is written down, and a
// read of the list can be made to fail.
import { contract, publicPaths } from '@erp/api-contract';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { implement } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineApiCredentialKind } from '../../src/api-keys/credentials.ts';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { forgetNetworkPolicy } from '../../src/network-policy.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { callFrom, setNetworkPolicy, storedNetworkPolicy } from '../network/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { closeTenant, lockTenant } from '../request-path/support.ts';
import { keyFor, v1Request } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const wire = vi.hoisted(() => ({
  on: false,
  log: [] as string[],
  /** Thrown by every read of a list. */
  fail: null as Error | null,
}));
vi.mock('postgres', async (importOriginal) => {
  const real = (await importOriginal<{ default: (...args: unknown[]) => object }>()).default;
  const note = (text: string) => {
    if (wire.on) wire.log.push(text);
  };
  /** The connection or transaction `sql` with its statements written down. */
  const watched = (sql: object): object =>
    new Proxy(sql, {
      get(target, name) {
        const value = Reflect.get(target, name, target);
        if (name === 'unsafe') {
          return (text: string, ...rest: unknown[]) => {
            note(text);
            if (wire.fail && text.includes('network_policy')) return Promise.reject(wire.fail);
            return Reflect.apply(value, target, [text, ...rest]);
          };
        }
        if (name === 'begin') {
          return (...args: unknown[]) => {
            const run = args.pop() as (tx: object) => unknown;
            return Reflect.apply(value, target, [...args, (tx: object) => run(watched(tx))]);
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
      // A statement written as a tagged template; any other call of `sql` sends nothing.
      apply(target, self, args: unknown[]) {
        const [parts] = args;
        if (Array.isArray(parts) && 'raw' in parts) note(parts.join('?'));
        return Reflect.apply(target as (...args: unknown[]) => unknown, self, args);
      },
    });
  const connect = (...args: unknown[]) => {
    const sql = real(...args);
    return String(args[0]).includes('//erp_client:') ? watched(sql) : sql;
  };
  return { default: Object.assign(connect, real) };
});

/** The statements the API sends while `run` runs. */
async function sent(run: () => Promise<unknown>): Promise<string[]> {
  wire.log.length = 0;
  wire.on = true;
  try {
    await run();
  } finally {
    wire.on = false;
  }
  return [...wire.log];
}
const listReads = (statements: string[]) => statements.filter((s) => s.includes('network_policy'));

const CASE_MS = 60_000;
const LIST = { typeId: DEAL };
const KEY = 'signin.network';
const LISTS = ['203.0.113.0/24', '2001:db8:5::/48'];
const INSIDE = '203.0.113.7';
const OUTSIDE = '198.51.100.7';
const impl = implement(contract).$context<RequestContext>();

let a: Workspace;
let b: Workspace;
let key: { id: string; key: string };
let ofB: { id: string; key: string };

/** An app with caches and buckets of its own; its usage is kept in `usage`. */
function newApp(deps: Parameters<typeof testApp>[0] = {}) {
  const usage: UsageItem[] = [];
  const app = testApp({
    usage: async (batch) => void usage.push(...batch),
    rateStore: memoryRateStore(),
    reportError: () => {},
    ...deps,
  });
  return { app, usage };
}

/** An app whose handlers of `records.list` and `records.create` only count their runs. */
function countingApp(deps: Parameters<typeof testApp>[0] = {}) {
  const ran: string[] = [];
  const router = {
    ...procedures,
    records: {
      ...procedures.records,
      list: impl.records.list.handler(async () => {
        ran.push('list');
        return { rows: [], nextCursor: null };
      }),
      create: impl.records.create.handler(async () => {
        ran.push('create');
        throw new Error('not reached');
      }),
    },
  };
  return { ...newApp({ router: router as never, ...deps }), ran };
}

interface Sent {
  /** The `x-forwarded-for` header; null sends none. */
  from: string | null;
  path?: string;
  input?: unknown;
  headers?: Record<string, string>;
}
interface Told {
  status: number;
  code: string | undefined;
  text: string;
  headers: Record<string, string>;
}

/** `POST /api/v1/<path>` with a bearer text, from an address. */
async function ask(app: TestApp, host: string, text: string, given: Sent): Promise<Told> {
  const { from, path = 'records/list', input = LIST, headers = {} } = given;
  const res = await app.fetch(
    v1Request(host, text, path, input, {
      ...(from === null ? {} : { 'x-forwarded-for': from }),
      ...headers,
    }),
  );
  const body = await res.text();
  const { 'x-request-id': id, ...rest } = Object.fromEntries(res.headers);
  expect(id).toBeTruthy();
  const code = (JSON.parse(body) as { code?: string }).code;
  return { status: res.status, code, text: body, headers: rest };
}
const codeOf = ({ status, code }: Told) => ({ status, code });

const ok = { status: 200, code: undefined };
const refused = { status: 403, code: 'NETWORK_NOT_ALLOWED' };

const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const setLimits = (tenantId: string, limits: Record<string, number>) =>
  platformSql(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set limits = $2::jsonb`,
    [tenantId, JSON.stringify(limits)],
  );

/** The hour rows of one key, summed over the hours (a test may cross one). */
async function useOf(keyId: string) {
  const rows = (await withConn('admin', 'platform', (c) =>
    c.query('select calls, errors, addresses from platform.api_key_hours where key_id = $1::uuid', [
      keyId,
    ]),
  )) as { calls: number; errors: number; addresses: string[] }[];
  return {
    calls: rows.reduce((sum, row) => sum + Number(row.calls), 0),
    errors: rows.reduce((sum, row) => sum + Number(row.errors), 0),
    addresses: [...new Set(rows.flatMap((row) => row.addresses))],
  };
}

/** What a refused write would leave behind in the tenant's own tables. */
async function writtenIn(tenantId: string) {
  const [row] = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `select (select count(*)::int from tenant.records) as records,
              (select count(*)::int from tenant.audit_log) as audit,
              (select count(*)::int from tenant.outbox) as outbox,
              (select count(*)::int from tenant.command_log) as commands`,
    );
    await c.query('commit');
    return rows;
  });
  return row;
}

beforeAll(async () => {
  a = await crmWorkspace();
  b = await crmWorkspace();
  key = await keyFor(a, ROLE_IDS.admin);
  ofB = await keyFor(b, ROLE_IDS.admin);
}, 120_000);

beforeEach(async () => {
  for (const ws of [a, b]) await overrideFeatures(ws.tenantId, { 'api.keys': true, [KEY]: true });
  await setNetworkPolicy(a.tenantId, LISTS);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  wire.fail = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await setLimits(a.tenantId, {});
});

describe('an accepted key and the list', () => {
  it('inside answers, outside is 403 NETWORK_NOT_ALLOWED, for IPv4 and IPv6', async () => {
    const { app, ran } = countingApp();
    for (const from of [INSIDE, `${OUTSIDE}, ${INSIDE}`, '2001:db8:5::7', '::ffff:203.0.113.9']) {
      expect(codeOf(await ask(app, a.host, key.key, { from })), from).toEqual(ok);
    }
    expect(ran).toHaveLength(4);
    for (const from of [OUTSIDE, `${INSIDE}, ${OUTSIDE}`, '2001:db8:6::7', '::ffff:198.51.100.7']) {
      const reply = await ask(app, a.host, key.key, { from });
      expect(codeOf(reply), from).toEqual(refused);
      // The plain shape of `/api/v1`: no envelope, and nothing said beside the code.
      expect(JSON.parse(reply.text)).toEqual({
        defined: true,
        code: 'NETWORK_NOT_ALLOWED',
        status: 403,
        message: 'Not allowed from this network',
      });
      expect(reply.headers['cache-control']).toBe('private, no-store');
    }
    expect(ran).toHaveLength(4);
  });

  it('without an address that can be read it is refused', async () => {
    const { app, ran } = countingApp();
    for (const from of [null, '', 'unknown', '203.0.113', `${INSIDE}, `]) {
      expect(codeOf(await ask(app, a.host, key.key, { from })), String(from)).toEqual(refused);
    }
    // The fallback of the open routes' limiter is no address here.
    const real = await ask(app, a.host, key.key, { from: null, headers: { 'x-real-ip': INSIDE } });
    expect(codeOf(real)).toEqual(refused);
    // Nor any other header, once the edge's own is configured.
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(refused);
    const edge = { from: OUTSIDE, headers: { 'cf-connecting-ip': INSIDE } };
    expect(codeOf(await ask(app, a.host, key.key, edge))).toEqual(ok);
    expect(ran).toEqual(['list']);
  });

  it('every path is refused, one that is not there too', async () => {
    const { app } = newApp();
    const open = publicPaths(contract).map((name) => name.replaceAll('.', '/'));
    expect(open.length).toBeGreaterThan(5);
    for (const path of [...open, 'nothing/here', 'signin/networkSet', 'records//list']) {
      const reply = await ask(app, a.host, key.key, { from: OUTSIDE, path });
      expect(codeOf(reply), path).toEqual(refused);
    }
  });

  it('without a list any address passes; the feature switched off opens nothing', async () => {
    const { app } = countingApp();
    expect(await storedNetworkPolicy(b.tenantId)).toBeNull();
    for (const from of [OUTSIDE, INSIDE, null]) {
      expect(codeOf(await ask(app, b.host, ofB.key, { from }))).toEqual(ok);
    }
    // The feature switched off keeps the list and its force (J-3).
    expect(codeOf(await ask(app, a.host, key.key, { from: OUTSIDE }))).toEqual(refused);
    await overrideFeatures(a.tenantId, { [KEY]: false });
    expect(codeOf(await ask(app, a.host, key.key, { from: OUTSIDE }))).toEqual(refused);
    expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(ok);
    expect(await storedNetworkPolicy(a.tenantId)).toEqual(LISTS);
    await overrideFeatures(a.tenantId, { [KEY]: true });
    expect(codeOf(await ask(app, a.host, key.key, { from: OUTSIDE }))).toEqual(refused);
  });

  it("another tenant's list does not matter", async () => {
    await setNetworkPolicy(b.tenantId, ['198.51.100.0/24']);
    try {
      const { app } = countingApp();
      expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(ok);
      expect(codeOf(await ask(app, a.host, key.key, { from: OUTSIDE }))).toEqual(refused);
      expect(codeOf(await ask(app, b.host, ofB.key, { from: OUTSIDE }))).toEqual(ok);
      expect(codeOf(await ask(app, b.host, ofB.key, { from: INSIDE }))).toEqual(refused);
    } finally {
      await setNetworkPolicy(b.tenantId, ['0.0.0.0/0', '::/0']);
    }
  });

  it(
    'a list a member saves holds for keys from the next request in the process',
    async () => {
      const { app } = countingApp();
      const session = a.members.admin.session;
      const set = async (from: string, cidrs: string[]) => {
        const now = await callFrom(app, a.host, 'signin.networkGet', { from, session });
        const { version } = now.data as { version: number };
        const input = { cidrs, version };
        const saved = await callFrom(app, a.host, 'signin.networkSet', { from, session }, input);
        expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      };
      expect(codeOf(await ask(app, a.host, key.key, { from: '192.0.2.9' }))).toEqual(refused);
      await set(INSIDE, [...LISTS, '192.0.2.0/24']);
      expect(codeOf(await ask(app, a.host, key.key, { from: '192.0.2.9' }))).toEqual(ok);
      await set('192.0.2.9', ['192.0.2.0/24']);
      expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(refused);
      await set('192.0.2.9', []);
      expect(codeOf(await ask(app, a.host, key.key, { from: OUTSIDE }))).toEqual(ok);
    },
    CASE_MS,
  );
});

describe('what is told, and in which order', () => {
  it('a refused credential gets the one identical 401 from every address, and no list is read', async () => {
    const { app } = newApp();
    const revoked = await keyFor(a, ROLE_IDS.admin, { status: 'revoked' });
    const expired = await keyFor(a, ROLE_IDS.admin, { expiresAt: new Date(Date.now() - 1000) });
    const unknown = mintApiKey(a.tenantId, newId()).key;
    const bad = {
      malformed: 'erpk1_nothing',
      'an unknown id': unknown,
      'a wrong secret': `${key.key.slice(0, -43)}${unknown.slice(-43)}`,
      revoked: revoked.key,
      expired: expired.key,
      'of B': ofB.key,
    };
    // In a workspace without a list, from anywhere: what the same answer looks like.
    const one = await ask(app, b.host, 'erpk1_nothing', { from: null });
    expect(one.status).toBe(401);
    forgetNetworkPolicy(a.tenantId);
    const statements = await sent(async () => {
      for (const [name, text] of Object.entries(bad)) {
        for (const from of [INSIDE, OUTSIDE, null]) {
          const reply = await ask(app, a.host, text, { from });
          expect(reply, `${name} from ${from}`).toEqual(one);
        }
      }
    });
    expect(statements.length).toBeGreaterThan(0);
    expect(listReads(statements)).toEqual([]);
  });

  it(
    'outside, nothing else is told of an accepted key: its rate, its role, the payment, the quota, the feature',
    async () => {
      const { app } = newApp();
      const roleless = await keyFor(a, newId());
      const inside = async (text: string, path = 'records/list') =>
        codeOf(await ask(app, a.host, text, { from: INSIDE, path }));
      const outside = async (text: string, path = 'records/list') =>
        codeOf(await ask(app, a.host, text, { from: OUTSIDE, path }));

      expect(await inside(roleless.key)).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(await outside(roleless.key)).toEqual(refused);

      await overrideFeatures(a.tenantId, { 'records.search': false });
      expect(await inside(key.key, 'records/search')).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await outside(key.key, 'records/search')).toEqual(refused);

      await platformSql(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, (now() at time zone 'UTC')::date, 'api_key_calls', 5)
         on conflict (tenant_id, day, metric) do update set value = 5`,
        [a.tenantId],
      );
      await setLimits(a.tenantId, { 'api.calls_month': 1, 'limits.enforce': 1 });
      // A process keeps the usage 60 s, and has read it above.
      const kept = setQuotaUsage(quotaUsageCache());
      expect(await inside(key.key)).toEqual({ status: 402, code: 'QUOTA_EXCEEDED' });
      expect(await outside(key.key)).toEqual(refused);
      setQuotaUsage(kept);

      const slow = await keyFor(a, ROLE_IDS.admin);
      await setLimits(a.tenantId, { 'rate.key': 1, 'limits.enforce': 1 });
      expect(await inside(slow.key)).toEqual(ok);
      expect(await inside(slow.key)).toEqual({ status: 429, code: 'RATE_LIMITED' });
      expect(await outside(slow.key)).toEqual(refused);
      await setLimits(a.tenantId, {});

      const { app: other } = newApp();
      const c = await crmWorkspace();
      await overrideFeatures(c.tenantId, { 'api.keys': true, [KEY]: true });
      await setNetworkPolicy(c.tenantId, LISTS);
      const ofC = await keyFor(c, ROLE_IDS.admin);
      const askC = async (from: string) => codeOf(await ask(other, c.host, ofC.key, { from }));
      expect(await askC(INSIDE)).toEqual(ok);
      await lockTenant(c.tenantId);
      expect(await askC(INSIDE)).toEqual({ status: 402, code: 'TENANT_LOCKED' });
      expect(await askC(OUTSIDE)).toEqual(refused);
      // Closed since the kept state was read: a member hears of the network first too.
      await closeTenant(c.tenantId);
      expect(await askC(OUTSIDE)).toEqual(refused);
      // The state is known now, and answers before any credential is verified.
      expect(await askC(OUTSIDE)).toEqual({ status: 404, code: 'NOT_FOUND' });
      expect(await askC(INSIDE)).toEqual({ status: 404, code: 'NOT_FOUND' });
    },
    CASE_MS,
  );

  it("the tenant's rate comes first, as for a member, and the key's own bucket is not touched", async () => {
    const rateStore = memoryRateStore();
    const { app } = newApp({ rateStore });
    await setLimits(a.tenantId, { 'rate.tenant': 2, 'limits.enforce': 1 });
    for (let i = 0; i < 2; i += 1) {
      const reply = await ask(app, a.host, key.key, { from: OUTSIDE });
      expect(codeOf(reply)).toEqual(refused);
      expect(reply.headers['ratelimit-limit']).toBe('2');
    }
    const over = await ask(app, a.host, key.key, { from: OUTSIDE });
    expect(codeOf(over)).toEqual({ status: 429, code: 'RATE_LIMITED' });
    expect(JSON.parse(over.text)).toMatchObject({ data: { scope: 'tenant' } });
    const own = rateKey(a.tenantId, { kind: 'key', id: key.id });
    expect(rateStore.peek(own, 10).remaining).toBe(10);
  });
});

describe('what a refused request leaves', () => {
  it('no handler runs and nothing is written but the call in the hour of its key', async () => {
    const mine = await keyFor(a, ROLE_IDS.admin);
    const values = { [NAME]: 'From outside', [STAGE]: 'lead' };
    const create = {
      path: 'records/create',
      input: { typeId: DEAL, values, commandId: newId() },
    };
    const counting = countingApp();
    const real = newApp();
    const before = await writtenIn(a.tenantId);
    for (const { app } of [counting, real]) {
      expect(codeOf(await ask(app, a.host, mine.key, { from: OUTSIDE, ...create }))).toEqual(
        refused,
      );
    }
    expect(counting.ran).toEqual([]);
    expect(await writtenIn(a.tenantId)).toEqual(before);
    // The use of a leaked key from outside is seen in `apiKeys.usage`; it spends no quota.
    expect(await useOf(mine.id)).toEqual({ calls: 2, errors: 0, addresses: [OUTSIDE] });
    const metrics = real.usage.map((item) => item.metric);
    expect(metrics).toContain('api_calls');
    expect(metrics).not.toContain('api_key_calls');
    // The control: from inside the same call writes.
    const made = await ask(real.app, a.host, mine.key, { from: INSIDE, ...create });
    expect(codeOf(made)).toEqual(ok);
    expect(await writtenIn(a.tenantId)).not.toEqual(before);
    expect(real.usage.map((item) => item.metric)).toContain('api_key_calls');
  });

  it('a list that cannot be read is a 500 from inside and outside, reported without the key', async () => {
    const report = vi.fn();
    const { app, ran } = countingApp({ reportError: report });
    // A list this process knew does not stand in for the one it cannot read.
    expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(ok);
    forgetNetworkPolicy(a.tenantId);
    wire.fail = new Error('connection lost');
    for (const from of [INSIDE, OUTSIDE, null]) {
      const reply = await ask(app, a.host, key.key, { from });
      expect(codeOf(reply)).toEqual({ status: 500, code: 'INTERNAL_SERVER_ERROR' });
      expect(reply.text).not.toContain('connection lost');
    }
    expect(ran).toEqual(['list']);
    expect(report).toHaveBeenCalledTimes(3);
    for (const [error, { requestId }] of report.mock.calls as [Error, { requestId: string }][]) {
      const all = `${error.stack} ${envelopeOf(error, requestId, 'https://k@s/1')}`;
      expect(all).toContain('connection lost');
      expect(all).not.toContain(key.key.slice(-43));
    }
    // A bad key is still the 401: nothing of the failure shows.
    const bad = mintApiKey(a.tenantId, newId()).key;
    expect((await ask(app, a.host, bad, { from: OUTSIDE })).status).toBe(401);
    wire.fail = null;
    expect(codeOf(await ask(app, a.host, key.key, { from: OUTSIDE }))).toEqual(refused);
    expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(ok);
  });
});

describe('every kind of credential', () => {
  it('another kind is checked alike, whatever its principal says of itself', async () => {
    const prefix = 'erpt7_';
    const id = newId();
    const verify = vi.fn(async () => ({
      // What exempts a session (a portal user, a support session) is nothing a kind can claim.
      kind: 'portal',
      supportStaffId: newId(),
      network: false,
      id,
      name: 'Test',
      roleId: ROLE_IDS.admin,
      expiresAt: null,
      rate: { kind: 'key' as const, id },
      meter: 'test_calls',
      requestIdPrefix: `test:${id}`,
    }));
    defineApiCredentialKind({ prefix, tenantOf: (text) => text.slice(prefix.length), verify });
    const { app, ran, usage } = countingApp();
    const text = `${prefix}${a.tenantId}`;
    expect(codeOf(await ask(app, a.host, text, { from: OUTSIDE }))).toEqual(refused);
    expect(codeOf(await ask(app, a.host, text, { from: null }))).toEqual(refused);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(ran).toEqual([]);
    expect(usage.map((item) => item.metric)).not.toContain('test_calls');
    expect(codeOf(await ask(app, a.host, text, { from: INSIDE }))).toEqual(ok);
    expect(ran).toEqual(['list']);
    expect(await useOf(id)).toEqual({ calls: 0, errors: 0, addresses: [] });
  });
});

describe('what the check costs', () => {
  it('one read per 30 s, with the feature and without it', async () => {
    // The clock of the tenant state stands still, so nothing is read again in between.
    const { app } = newApp({ now: () => 0 });
    const statements = () =>
      sent(async () => {
        expect(codeOf(await ask(app, a.host, key.key, { from: INSIDE }))).toEqual(ok);
      });
    await statements();
    const warm = await statements();
    expect(warm.length).toBeGreaterThan(0);
    expect(listReads(warm)).toEqual([]);
    forgetNetworkPolicy(a.tenantId);
    const cold = await statements();
    expect(listReads(cold)).toHaveLength(1);
    expect(cold.length).toBeGreaterThan(warm.length);

    // The list holds while the feature is off (J-3), at the same cost.
    await overrideFeatures(a.tenantId, { [KEY]: false });
    expect(await statements()).toEqual(warm);
    forgetNetworkPolicy(a.tenantId);
    expect(listReads(await statements())).toHaveLength(1);
  });
});
