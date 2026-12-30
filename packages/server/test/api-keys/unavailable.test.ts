// `/api/v1` while the workspace's database refuses it (a move or restore, design part 30, 2.4;
// track TS6A) or cannot be reached (design part 31, 2.10; track TS7A): the answers are those of
// `/api/rpc`, `TENANT_MOVING` and `SERVICE_UNAVAILABLE`, in the plain shape. A good key is never
// called bad (`401`) and never let through: not with a write in a move, nor when the read of the
// key, of the network list, of the workspace's state or of the role finds no database.
// The driver is the real one; from a chosen read on, connections are refused as Node raises it.
import { contract } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { closeConnections, dbUrlEnv, withConn } from '@erp/db/testing';
import { implement } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mintApiKey } from '../../src/api-keys/format.ts';
import { readApiKey } from '../../src/api-keys/store.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { forgetNetworkPolicy } from '../../src/network-policy.ts';
import { procedures } from '../../src/procedures/index.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { setNetworkPolicy } from '../network/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { keyFor, v1Request } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The database calls of the API's role: a transaction begun, or a platform function called. */
const wire = vi.hoisted(() => ({
  on: false,
  calls: [] as string[],
  /** From this call on (counted from 1) every connection is refused; 0: none. */
  refuse: 0,
  /** Only that one call finds no database, the next ones do again. */
  once: false,
}));
vi.mock('postgres', async (importOriginal) => {
  const real = (await importOriginal<{ default: (...args: unknown[]) => object }>()).default;
  /** Notes a call; a rejection once the database is gone. */
  const met = (call: string): Promise<never> | null => {
    if (!wire.on) return null;
    wire.calls.push(call);
    if (wire.refuse === 0 || wire.calls.length < wire.refuse) return null;
    if (wire.once && wire.calls.length > wire.refuse) return null;
    const refused = { errno: -111, code: 'ECONNREFUSED', syscall: 'connect' };
    return Promise.reject(Object.assign(new Error('connect ECONNREFUSED 10.0.0.1'), refused));
  };
  /** Inside a transaction the first statement that names a table (but the statement of its storage state and placements) says what it was for. */
  const inside = (tx: object, at: number): object =>
    new Proxy(tx, {
      get(target, name) {
        const value = Reflect.get(target, name, target);
        if (name !== 'unsafe') return typeof value === 'function' ? value.bind(target) : value;
        return (text: string, ...rest: unknown[]) => {
          const table =
            /(?:from|into|update)\s+(tenant\.(?!storage_state|record_type_placements)[a-z_]+)/.exec(
              text,
            )?.[1];
          if (wire.on && table && wire.calls[at] === 'begin') wire.calls[at] = `begin ${table}`;
          return Reflect.apply(value, target, [text, ...rest]);
        };
      },
    });
  const watched = (sql: object): object =>
    new Proxy(sql, {
      get(target, name) {
        const value = Reflect.get(target, name, target);
        if (name === 'unsafe') {
          return (text: string, ...rest: unknown[]) => {
            const fn = /platform_api\.([a-z_]+)/.exec(text)?.[1];
            const refused = fn ? met(fn) : null;
            return refused ?? Reflect.apply(value, target, [text, ...rest]);
          };
        }
        if (name === 'begin') {
          return (...args: unknown[]) => {
            const run = args.pop() as (tx: object) => unknown;
            const refused = met('begin');
            const at = wire.calls.length - 1;
            return (
              refused ??
              Reflect.apply(value, target, [...args, (tx: object) => run(inside(tx, at))])
            );
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  const connect = (...args: unknown[]) => {
    const sql = real(...args);
    return String(args[0]).includes('//erp_client:') ? watched(sql) : sql;
  };
  return { default: Object.assign(connect, real) };
});
vi.mock('../../src/api-keys/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/api-keys/store.ts')>();
  return { ...real, readApiKey: vi.fn(real.readApiKey) };
});
const keyReads = vi.mocked(readApiKey);
const readKey = keyReads.getMockImplementation() as typeof readApiKey;

const CASE_MS = 60_000;
const LIST = { typeId: DEAL };
const INSIDE = '203.0.113.7';
const OUTSIDE = '198.51.100.7';
const impl = implement(contract).$context<RequestContext>();

let a: Workspace;
let b: Workspace;
let key: { id: string; key: string };
let ofB: { id: string; key: string };

/** An app with its own caches that keeps what it reports. */
function newApp(deps: Parameters<typeof testApp>[0] = {}) {
  const reported: { error: unknown; requestId: string }[] = [];
  const app = testApp({
    usage: async () => {},
    reportError: (error, { requestId }) => void reported.push({ error, requestId }),
    ...deps,
  });
  return { app, reported };
}

interface Told {
  status: number;
  body: Record<string, unknown>;
  text: string;
  headers: Headers;
}
async function ask(
  app: TestApp,
  text: string,
  path = 'records/list',
  input: unknown = LIST,
  from = INSIDE,
  host = a.host,
): Promise<Told> {
  const res = await app.fetch(v1Request(host, text, path, input, { 'x-forwarded-for': from }));
  const body = await res.text();
  return { status: res.status, body: JSON.parse(body), text: body, headers: res.headers };
}

/** The refusal to come back later: plain, whole, and with the wait in the header too. */
function expectRetry(told: Told, code: 'TENANT_MOVING' | 'SERVICE_UNAVAILABLE', what = ''): void {
  const wait = code === 'TENANT_MOVING' ? 30 : 60;
  expect(told.body, what).toEqual({
    defined: true,
    code,
    status: 503,
    message: expect.any(String),
    data: { retryAfterSeconds: wait },
  });
  expect(told.status, what).toBe(503);
  expect(told.headers.get('retry-after'), what).toBe(String(wait));
  expect(told.headers.get('cache-control'), what).toContain('no-store');
  expect(told.headers.get('www-authenticate'), what).toBeNull();
  expect(told.text, what).not.toMatch(/ECONN|10\.0\.0\.1|postgres|hosting|elsewhere/i);
}

/** Sets the hosting row of a tenant, as the move tools do. */
const setState = (state: string, tenantId = a.tenantId) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
      tenantId,
      state,
      state === 'moved' ? 'elsewhere' : null,
    ]),
  );

/** What a write would leave in the tenant's own tables. */
async function written() {
  const [row] = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
    const rows = await c.query(
      `select (select count(*)::int from tenant.records where deleted_at is null) as records,
              (select count(*)::int from tenant.audit_log) as audit,
              (select count(*)::int from tenant.audit_log_v2) as audit_v2,
              (select count(*)::int from tenant.command_log) as commands`,
    );
    await c.query('commit');
    return rows;
  });
  return row;
}

/** The calls and errors counted for a key. */
async function useOf(keyId: string) {
  const [row] = await withConn('admin', 'platform', (c) =>
    c.query(
      `select coalesce(sum(calls), 0)::int as calls, coalesce(sum(errors), 0)::int as errors
         from platform.api_key_hours where key_id = $1::uuid`,
      [keyId],
    ),
  );
  return row;
}

const wrongSecret = () =>
  `${key.key.slice(0, -43)}${mintApiKey(a.tenantId, newId()).key.slice(-43)}`;
const values = (name: string) => ({ [NAME]: name, [STAGE]: 'lead' });

beforeAll(async () => {
  a = await crmWorkspace();
  b = await crmWorkspace();
  for (const ws of [a, b]) {
    await overrideFeatures(ws.tenantId, { 'api.keys': true, 'signin.network': true });
  }
  await setNetworkPolicy(a.tenantId, ['203.0.113.0/24']);
  key = await keyFor(a, ROLE_IDS.admin);
  ofB = await keyFor(b, ROLE_IDS.admin);
}, 120_000);

afterEach(async () => {
  wire.on = false;
  wire.refuse = 0;
  wire.once = false;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  keyReads.mockImplementation(readKey);
  await setState('active');
});

describe('a workspace that is moving', () => {
  it.each(['moved', 'incoming', 'restored'])(
    '%s: TENANT_MOVING for every key that names it, good or bad, and no handler runs',
    async (state) => {
      const ran: string[] = [];
      const list = impl.records.list.handler(async () => {
        ran.push('list');
        return { rows: [], nextCursor: null };
      });
      const router = { ...procedures, records: { ...procedures.records, list } };
      const { app, reported } = newApp({ router: router as never });
      const own = await keyFor(a, ROLE_IDS.admin);
      await setState(state);
      for (const from of [INSIDE, OUTSIDE]) {
        // The same answer, so it does not tell which of them is good.
        const told = [own.key, wrongSecret(), mintApiKey(a.tenantId, newId()).key];
        for (const text of told) {
          expectRetry(await ask(app, text, undefined, undefined, from), 'TENANT_MOVING');
        }
      }
      // What the text alone refuses stays the 401, and the neighbour is served.
      for (const text of ['erpk1_x', ofB.key]) expect((await ask(app, text)).status).toBe(401);
      expect((await ask(app, ofB.key, undefined, LIST, OUTSIDE, b.host)).status).toBe(200);
      expect(ran).toEqual(['list']);
      expect(reported).toEqual([]);
      expect(await useOf(own.id)).toEqual({ calls: 0, errors: 0 });
      await setState('active');
      expect((await ask(app, own.key)).status).toBe(200);
    },
    CASE_MS,
  );

  it(
    'read_only: reads answer, every write is TENANT_MOVING and leaves nothing, and is done once after',
    async () => {
      const { app, reported } = newApp();
      const own = await keyFor(a, ROLE_IDS.admin);
      const made = await ask(app, own.key, 'records/create', {
        typeId: DEAL,
        values: values('Before the move'),
      });
      expect(made.status, made.text).toBe(200);
      const { id, version } = made.body as { id: string; version: number };
      const commandId = newId();
      const create = { typeId: DEAL, values: values('During the move'), commandId };
      const writes: [string, unknown][] = [
        ['records/create', create],
        ['records/update', { typeId: DEAL, id, expectedVersion: version, values: values('Moved') }],
        ['records/remove', { typeId: DEAL, id, expectedVersion: version }],
      ];
      await setState('read_only');
      const before = await written();
      for (const [path, input] of writes) {
        expectRetry(await ask(app, own.key, path, input), 'TENANT_MOVING', path);
      }
      expect(await written()).toEqual(before);
      expect((await ask(app, own.key, 'records/get', { typeId: DEAL, id })).body).toMatchObject({
        version,
        values: { [NAME]: 'Before the move' },
      });
      // Neither a bad key nor one from outside learns that the workspace moves.
      expect((await ask(app, wrongSecret(), ...(writes[0] as [string, unknown]))).status).toBe(401);
      const outside = await ask(app, own.key, 'records/create', create, OUTSIDE);
      expect([outside.status, outside.body.code]).toEqual([403, 'NETWORK_NOT_ALLOWED']);
      expect(reported).toEqual([]);
      // The hours are in the platform's database, which does not move: they count on.
      expect(await useOf(own.id)).toEqual({ calls: 6, errors: 3 });

      await setState('active');
      const first = await ask(app, own.key, 'records/create', create);
      expect(first.status, first.text).toBe(200);
      const again = await ask(app, own.key, 'records/create', create);
      expect(again.body.id).toBe(first.body.id);
    },
    CASE_MS,
  );

  it('a move that begins once the key was accepted is TENANT_MOVING too, with the rate headers', async () => {
    const { app, reported } = newApp();
    expect((await ask(app, key.key)).status).toBe(200);
    keyReads.mockImplementationOnce(async (...args) => {
      const row = await readKey(...args);
      await setState('moved');
      return row;
    });
    const told = await ask(app, key.key);
    expectRetry(told, 'TENANT_MOVING');
    expect(told.headers.get('ratelimit-remaining')).toBeTruthy();
    expect(reported).toEqual([]);
  });
});

describe('a database that cannot be reached', () => {
  it('a tenant database on a closed port: SERVICE_UNAVAILABLE for a good and a bad key', async () => {
    const { app } = newApp();
    expect((await ask(app, key.key)).status).toBe(200);
    for (const [name, value] of Object.entries(
      dbUrlEnv('tenant', { url: 'postgres://erp_client:x@127.0.0.1:1/x' }),
    )) {
      vi.stubEnv(name, value);
    }
    for (const text of [key.key, wrongSecret()]) {
      expectRetry(await ask(app, text), 'SERVICE_UNAVAILABLE');
    }
    expect((await ask(app, 'erpk1_x')).status).toBe(401);
  });

  it(
    'whichever read of the request finds it gone, the key is neither refused nor let through',
    async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let ran = 0;
      const router = {
        ...procedures,
        records: {
          ...procedures.records,
          list: impl.records.list.handler(async () => {
            ran += 1;
            return { rows: [], nextCursor: null };
          }),
        },
      };
      /** One request of an app that knows nothing yet; the database is gone from call `refuse` on. */
      const cold = async (refuse: number) => {
        const { app, reported } = newApp({ router: router as never });
        forgetNetworkPolicy(a.tenantId);
        wire.calls.length = 0;
        wire.refuse = refuse;
        wire.on = true;
        const told = await ask(app, key.key);
        wire.on = false;
        return { told, reported, calls: [...wire.calls] };
      };
      const whole = await cold(0);
      expect(whole.told.status, whole.told.text).toBe(200);
      expect(ran).toBe(1);
      const { calls } = whole;
      // What the request reads before its handler: the host, the state twice (kept and now), the
      // key, the list and the role's configuration; last, the use of the key is counted.
      expect(calls).toEqual(
        expect.arrayContaining([
          'resolve_host',
          'tenant_runtime',
          'billing_state',
          'begin tenant.api_keys',
          'begin tenant.network_policy',
          'begin tenant.config_state',
          'api_key_usage_add',
        ]),
      );
      expect(calls.filter((call) => call === 'tenant_runtime').length).toBeGreaterThan(1);
      const verified = calls.indexOf('begin tenant.api_keys');
      let refusals = 0;
      for (const once of [false, true]) {
        wire.once = once;
        for (const [i, call] of calls.entries()) {
          const what = `${i + 1}: ${call}, ${once ? 'once' : 'from then on'}`;
          const { told, reported } = await cold(i + 1);
          // Counting comes after the answer is made: its failure changes none. And a state the
          // front door could not read once is read again by the stage before the key is.
          if (call === 'api_key_usage_add' || (once && i < verified && told.status === 200)) {
            expect(told.status, what).toBe(200);
            continue;
          }
          refusals += 1;
          expectRetry(told, 'SERVICE_UNAVAILABLE', what);
          expect(reported, what).toHaveLength(1);
          const { error, requestId } = reported[0] as { error: Error; requestId: string };
          const report = `${error.stack} ${envelopeOf(error, requestId, 'https://k@s/1')}`;
          expect(report).toContain('ECONNREFUSED');
          expect(report).not.toContain(key.key.slice(-43));
        }
      }
      // Every read from the key's on, once and for good, and those before it for good.
      expect(refusals).toBeGreaterThanOrEqual(calls.length - 1 + (calls.length - 1 - verified));
    },
    CASE_MS,
  );

  it('a connection lost inside a handler is plain SERVICE_UNAVAILABLE with Retry-After', async () => {
    const lost = { code: 'ECONNRESET', syscall: 'read' };
    const list = impl.records.list.handler(() => {
      throw Object.assign(new Error('read ECONNRESET'), lost);
    });
    const router = { ...procedures, records: { ...procedures.records, list } };
    const { app, reported } = newApp({ router: router as never });
    expectRetry(await ask(app, key.key), 'SERVICE_UNAVAILABLE');
    expect(reported).toHaveLength(1);
  });
});
