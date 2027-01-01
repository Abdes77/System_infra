// A refused tenant is retried once (docs/design/part-30.md 2.4 and attack case 1 of 5.1; TS6AS06),
// on target `multi`: `erp_multi_a` is `main`, `erp_multi_b` is `b`. A tenant on `main` writes a
// row; then, as a move would, its row in `erp_multi_a` becomes `moved` to `b` (`hosting.set_state`
// as the migrator) and `platform.tenants.database_id` becomes `b`. Each role's cached database id
// still names `main`, so its next transaction is refused there once, looks the tenant up and runs
// on `b`. Lookups of `tenant_runtime` are counted through a module mock of platform-api.ts.
import { createServer } from 'node:net';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDbUnavailable, raisedInTransaction } from '../../src/connection-failure.ts';
import {
  type Change,
  type DbRole,
  type TenantDb,
  TenantMovedError,
  TenantNotHostedError,
  type TenantReadTx,
} from '../../src/contract.ts';
import { type Env, loadDbEnv } from '../../src/env.ts';
import { platformApi } from '../../src/platform-api.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import { createMultiTenant, type MultiTenant, multiEnv } from '../multi.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const lookups = vi.hoisted(() => ({ n: 0 }));

vi.mock('../../src/platform-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/platform-api.ts')>();
  return {
    ...actual,
    platformApi: (...args: Parameters<typeof actual.platformApi>) => {
      const api = actual.platformApi(...args);
      return {
        ...api,
        tenant_runtime: (tenantId: string) => {
          lookups.n += 1;
          return api.tenant_runtime(tenantId);
        },
      };
    },
  };
});

type AppRole = 'client' | 'admin';
type Sql = ReturnType<typeof postgres>;

let env: Env = {};
let platform: Sql | undefined;
const owners: Partial<Record<string, Sql>> = {};

/** How often the caller's function ran (a read's function, a change's authorize and apply). */
const calls = { read: 0, change: 0 };

function change(request: string): Change<string> {
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.hosting',
    object: { kind: 'test', id: request },
    authorize: async () => {
      calls.change += 1;
    },
    validate: async () => {},
    apply: async () => {
      calls.change += 1;
      return 'written';
    },
    audit: () => ({ request }),
    events: () => [{ topic: 'test.hosting', payload: { request } }],
  };
}

const handle = (t: MultiTenant, role: DbRole): TenantDb => tenantDbFor(t.tenantId, role, env);

/** The database the transaction ran in and the requests of the tenant's outbox rows there. */
async function seen(tx: TenantReadTx): Promise<{ database: string; requests: string[] }> {
  calls.read += 1;
  const [db] = await tx.query<{ name: string }>('select current_database() as name');
  const rows = await tx.query<{ request: string }>(
    `select payload->>'request' as request from tenant.outbox
      where tenant_id = $1::uuid and topic = 'test.hosting' order by created_at, id`,
    [tx.tenantId],
  );
  return { database: String(db?.name), requests: rows.map((r) => r.request) };
}

/** The migrator's connection to the tenant database `id` of target `multi`. */
function owner(id: string): Sql {
  const url = loadDbEnv('migrator', env).tenantUrls[id];
  if (!url) throw new Error(`target multi has no tenant database "${id}"`);
  owners[id] ??= postgres(url, { max: 1, onnotice: () => {} });
  return owners[id];
}

const setState = (id: string, t: MultiTenant, state: string, movedTo: string | null = null) =>
  owner(id).unsafe('select hosting.set_state($1::uuid, $2, $3)', [t.tenantId, state, movedTo]);

const route = async (t: MultiTenant, databaseId: string) => {
  await platform?.unsafe('update platform.tenants set database_id = $2 where id = $1::uuid', [
    t.tenantId,
    databaseId,
  ]);
};

/** The error a promise rejects with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error & { code?: string }> {
  try {
    await promise;
  } catch (error) {
    return error as Error & { code?: string };
  }
  throw new Error('expected a rejection');
}

/** A tenant on `main` that wrote one row there, each role's database id cached as `main`. */
async function writtenOnMain(): Promise<MultiTenant> {
  const t = await createMultiTenant(env, 'main');
  await commitChange(handle(t, 'client'), change('on main'));
  await handle(t, 'admin').read(async () => {});
  calls.read = 0;
  calls.change = 0;
  lookups.n = 0;
  return t;
}

const NAMES = { main: '', b: '' };

beforeAll(async () => {
  env = await multiEnv();
  const urls = loadDbEnv('migrator', env);
  NAMES.main = new URL(urls.tenantUrls.main ?? '').pathname.slice(1);
  NAMES.b = new URL(urls.tenantUrls.b ?? '').pathname.slice(1);
  platform = postgres(urls.platformUrl, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await endTenantPools();
  await platform?.end({ timeout: 5 });
  for (const sql of Object.values(owners)) await sql?.end({ timeout: 5 });
});

beforeEach(() => {
  calls.read = 0;
  calls.change = 0;
  lookups.n = 0;
});

describe('a tenant that moved from main to b', () => {
  it.each([
    ['client', 'admin'],
    ['admin', 'client'],
  ] as [AppRole, AppRole][])(
    'hosting: 1. a write of %s and a read of %s reach b after one refusal and see only its rows',
    async (writer, reader) => {
      const t = await writtenOnMain();
      expect(await handle(t, reader).read(seen)).toEqual({
        database: NAMES.main,
        requests: ['on main'],
      });
      await setState('main', t, 'moved', 'b');
      await route(t, 'b');
      calls.read = 0;
      calls.change = 0;
      lookups.n = 0;

      expect(await commitChange(handle(t, writer), change('on b'))).toBe('written');
      expect(lookups.n).toBe(1);
      expect(calls.change).toBe(2);

      lookups.n = 0;
      expect(await handle(t, reader).read(seen)).toEqual({ database: NAMES.b, requests: ['on b'] });
      expect(lookups.n).toBe(1);
      expect(calls.read).toBe(1);

      // Both caches name b now: no refusal and no lookup.
      lookups.n = 0;
      expect(await handle(t, writer).read(seen)).toEqual({ database: NAMES.b, requests: ['on b'] });
      expect(lookups.n).toBe(0);
    },
  );

  it('hosting: 1. without the platform update the refusal is thrown after one lookup', async () => {
    const t = await writtenOnMain();
    await setState('main', t, 'moved', 'b');
    for (const role of ['client', 'admin'] as const) {
      for (const run of [
        () => handle(t, role).read(seen),
        () => commitChange(handle(t, role), change('never')),
      ]) {
        lookups.n = 0;
        const e = await rejection(run());
        expect(e).toBeInstanceOf(TenantMovedError);
        expect(e).toMatchObject({ code: 'TENANT_MOVED', movedTo: 'b', databaseId: 'main' });
        expect(lookups.n).toBe(1);
      }
    }
    expect(calls).toEqual({ read: 0, change: 0 });
  });

  it('whoever just read the state of a tenant opens its database without asking again', async () => {
    for (const role of ['client', 'admin'] as const) {
      const t = await createMultiTenant(env, 'main');
      lookups.n = 0;
      expect((await platformApi(role, env).tenant_runtime(t.tenantId))?.databaseId).toBe('main');
      expect(await handle(t, role).read(seen)).toEqual({ database: NAMES.main, requests: [] });
      expect(lookups.n).toBe(1);

      // What it read is refused once the tenant moved, and then asked for anew like any other.
      await setState('main', t, 'moved', 'b');
      await route(t, 'b');
      expect(await handle(t, role).read(seen)).toEqual({ database: NAMES.b, requests: [] });
      expect(lookups.n).toBe(2);
    }
  });

  it('a tenant not hosted on main is found on b once its route changed', async () => {
    const t = await writtenOnMain();
    await setState('main', t, 'restored');
    await route(t, 'b');
    lookups.n = 0;
    expect(await handle(t, 'admin').read(seen)).toEqual({ database: NAMES.b, requests: [] });
    expect(lookups.n).toBe(1);
    expect(calls.read).toBe(1);
  });

  it('a read of a reporting handle is refused by the copy as well, then finds b; its function runs once', async () => {
    // The stand-in for main's copy: main itself under another application_name (TS9A). It has the
    // tenant's hosting row, so a stale route is refused there before a row of the tenant is read.
    const copy = new URL(loadDbEnv('client', env).tenantUrls.main ?? '');
    copy.searchParams.set('application_name', 'erp_reporting_moved');
    const reporting = { ...env, REPORTING_TENANT_DATABASE_URL: copy.toString() };
    const t = await writtenOnMain();
    const db = tenantDbFor(t.tenantId, 'client', reporting, { copy: 'reporting' });
    const where = async (tx: TenantReadTx) => ({ ...(await seen(tx)), source: tx.source });
    expect(await db.read(where)).toEqual({
      database: NAMES.main,
      requests: ['on main'],
      source: 'reporting',
    });
    await setState('main', t, 'moved', 'b');
    calls.read = 0;
    lookups.n = 0;
    // Without the platform update both refuse, and the database's own refusal is thrown.
    expect(await rejection(db.read(where))).toBeInstanceOf(TenantMovedError);
    expect(calls.read).toBe(0);
    await route(t, 'b');
    lookups.n = 0;
    // `b` has no copy, so its rows come from the database itself.
    expect(await db.read(where)).toEqual({ database: NAMES.b, requests: [], source: 'main' });
    expect(lookups.n).toBe(1);
    expect(calls.read).toBe(1);
  });

  it('a refusal that reaches the transaction from its function is thrown, the function never runs twice', async () => {
    const t = await writtenOnMain();
    // The route changed while the read ran on main, and its function ends with a refusal it got
    // elsewhere (as a nested transaction's would reach it): the read is not run again on b.
    const e = await rejection(
      handle(t, 'client').read(async (tx) => {
        await seen(tx);
        await route(t, 'b');
        throw new TenantMovedError(t.tenantId, 'main', 'b');
      }),
    );
    expect(e).toBeInstanceOf(TenantMovedError);
    expect(calls.read).toBe(1);
    expect(lookups.n).toBe(0);
  });

  it('never tries a third time: a refusal on the new database is thrown', async () => {
    const t = await writtenOnMain();
    await setState('main', t, 'moved', 'b');
    await setState('b', t, 'incoming');
    await route(t, 'b');
    lookups.n = 0;
    const e = await rejection(handle(t, 'client').read(seen));
    expect(e).toBeInstanceOf(TenantNotHostedError);
    expect(e).toMatchObject({ databaseId: 'b' });
    expect(lookups.n).toBe(1);
    lookups.n = 0;
    // The cache names b now; b refuses, the lookup names b again: thrown, no third attempt.
    const w = await rejection(commitChange(handle(t, 'client'), change('never')));
    expect(w).toBeInstanceOf(TenantNotHostedError);
    expect(lookups.n).toBe(1);
    expect(calls).toEqual({ read: 0, change: 0 });
  });
});

// Independent review of the merge of TS6A and TS7A: the mark of a started transaction
// (`markInTransaction`, docs/design/part-31.md 2.10) belongs to each attempt. The refusal on `main`
// marks the first attempt's error only; what the second attempt on `b` meets is judged by itself.
describe('the started-transaction mark on the second attempt', () => {
  /** A written tenant whose move to `b` the caches do not know yet. */
  async function movedToB(): Promise<MultiTenant> {
    const t = await writtenOnMain();
    await setState('main', t, 'moved', 'b');
    await route(t, 'b');
    return t;
  }

  it('b refuses the connection: unmarked, so "try again" is right, and nothing of the caller ran', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const down: Env = {
      ...env,
      CLIENT_TENANT_DATABASE_URL_B: `postgres://erp_client:x@127.0.0.1:${port}/x`,
    };
    for (const run of [
      (db: TenantDb) => db.read(seen),
      (db: TenantDb) => commitChange(db, change('never')),
    ]) {
      const t = await movedToB();
      const e = await rejection(run(tenantDbFor(t.tenantId, 'client', down)));
      expect(lookups.n).toBe(1);
      expect(e.code).toBe('ECONNREFUSED');
      expect(raisedInTransaction(e)).toBe(false);
      expect(isDbUnavailable(e)).toBe(true);
      expect(calls).toEqual({ read: 0, change: 0 });
    }
  });

  it('b loses the connection inside the transaction: marked, never "try again"', async () => {
    const lose = (tx: TenantReadTx) => tx.query('select pg_terminate_backend(pg_backend_pid())');
    for (const run of [
      (db: TenantDb) => db.read(lose),
      (db: TenantDb) =>
        commitChange(db, {
          ...change('lost'),
          apply: async (tx) => {
            await lose(tx);
            return 'not reached';
          },
        }),
    ]) {
      const t = await movedToB();
      const e = await rejection(run(handle(t, 'client')));
      expect(lookups.n).toBe(1);
      expect(e).not.toBeInstanceOf(TenantMovedError);
      expect(raisedInTransaction(e)).toBe(true);
      expect(isDbUnavailable(e)).toBe(false);
    }
  });
});
