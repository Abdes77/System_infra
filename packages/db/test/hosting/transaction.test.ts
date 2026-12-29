// The tenant transaction calls `hosting.enter` (docs/design/part-30.md 2.4 and the attack cases 2
// to 4 of 5.1; TS6AS06). The states are set on a tenant of the test target with
// `hosting.set_state` as the migrator, for that tenant only: `hosting.settings` of the shared
// databases is never touched. The mismatch case works in a platform database and a tenant database
// of this file's own (copies of the run's scratch template, whose own id is `main`), dropped in
// `afterAll`. Lookups of `tenant_runtime` are counted through a module mock of platform-api.ts.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Change,
  DatabaseMismatchError,
  type DbRole,
  type TenantDb,
  TenantMovedError,
  TenantMovingError,
  TenantNotHostedError,
  type TestTenant,
} from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import * as db from '../../src/index.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { endTenantPools, getTenantDb, tenantDbFor } from '../../src/tenant-db.ts';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from '../registry/scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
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
const APP_ROLES: AppRole[] = ['client', 'admin'];
const ALL_ROLES: Exclude<DbRole, 'dispatch'>[] = ['client', 'admin', 'migrator'];
type State = 'active' | 'read_only' | 'incoming' | 'moved' | 'restored';

/** How often the caller's function ran (a read's function, a change's authorize and apply). */
const calls = { read: 0, change: 0 };

const readFn = async () => {
  calls.read += 1;
  return 'read';
};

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

const write = (handle: TenantDb, request = newId()) => commitChange(handle, change(request));

/** The error a promise rejects with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error & { code?: string }> {
  try {
    await promise;
  } catch (error) {
    return error as Error & { code?: string };
  }
  throw new Error('expected a rejection');
}

/** Sets the tenant's row of `hosting.tenants` as the move and restore tools do (null deletes). */
async function setState(t: TestTenant, state: State | null, movedTo: string | null = null) {
  await withConn('migrator', t.target, (c) =>
    c.query('select hosting.set_state($1::uuid, $2, $3)', [t.tenantId, state, movedTo]),
  );
}

/** The tenant's row of `hosting.tenants` as the owner sees it under the forced policy. */
async function rowOf(t: TestTenant): Promise<{ state: string } | null> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const [row] = await c.query<{ state: string }>(
        'select state from hosting.tenants where tenant_id = $1::uuid',
        [t.tenantId],
      );
      return row ?? null;
    } finally {
      await c.query('rollback');
    }
  });
}

let tenant: TestTenant;

beforeAll(async () => {
  tenant = await createTestTenant();
  // Warm: the tenant's database id is cached for every role, so the counts below are the retry's.
  for (const role of ALL_ROLES) await getTenantDb(tenant.tenantId, role).read(async () => {});
});

afterAll(async () => {
  await setState(tenant, null);
  await purgeTenant(tenant.tenantId);
  await endTenantPools();
});

beforeEach(() => {
  calls.read = 0;
  calls.change = 0;
  lookups.n = 0;
});

describe('the errors of design 2.4', () => {
  it('are exported from @erp/db with their codes and ids only', () => {
    const moved = new db.TenantMovedError('t', 'main', 'b');
    expect(moved).toMatchObject({ code: 'TENANT_MOVED', movedTo: 'b', databaseId: 'main' });
    expect(new db.TenantMovingError('t', 'main').code).toBe('TENANT_MOVING');
    expect(new db.TenantNotHostedError('t', 'main').code).toBe('TENANT_NOT_HOSTED');
    const mismatch = new db.DatabaseMismatchError('x', 'main');
    expect(mismatch).toMatchObject({ code: 'DATABASE_MISMATCH', routedId: 'x', ownId: 'main' });
    for (const e of [moved, mismatch]) expect(e).toBeInstanceOf(Error);
  });
});

describe('a tenant of the test target, its state set by hosting.set_state', () => {
  it('the lazy active row appears at the first write of an app role, not at a read', async () => {
    await setState(tenant, null);
    for (const role of ALL_ROLES) await getTenantDb(tenant.tenantId, role).read(readFn);
    await write(getTenantDb(tenant.tenantId, 'migrator'));
    expect(await rowOf(tenant)).toBeNull();
    await write(getTenantDb(tenant.tenantId, 'client'));
    expect(await rowOf(tenant)).toEqual({ state: 'active' });
    expect(calls).toEqual({ read: 3, change: 4 });
  });

  it('hosting: 4. read_only: reads pass, writes reject with TenantMovingError, never retried', async () => {
    await setState(tenant, 'read_only');
    for (const role of APP_ROLES) {
      expect(await getTenantDb(tenant.tenantId, role).read(readFn)).toBe('read');
      lookups.n = 0;
      const e = await rejection(write(getTenantDb(tenant.tenantId, role)));
      expect(e).toBeInstanceOf(TenantMovingError);
      expect(e).toMatchObject({ code: 'TENANT_MOVING', databaseId: 'main' });
      expect(lookups.n).toBe(0);
    }
    expect(calls).toEqual({ read: 2, change: 0 });
  });

  it.each(['incoming', 'restored'] as const)(
    'hosting: 3. %s: reads and writes reject with TenantNotHostedError after one lookup',
    async (state) => {
      await setState(tenant, state);
      for (const role of APP_ROLES) {
        lookups.n = 0;
        const r = await rejection(getTenantDb(tenant.tenantId, role).read(readFn));
        expect(r).toBeInstanceOf(TenantNotHostedError);
        expect(r).toMatchObject({ code: 'TENANT_NOT_HOSTED', databaseId: 'main' });
        expect(lookups.n).toBe(1);
        lookups.n = 0;
        const w = await rejection(write(getTenantDb(tenant.tenantId, role)));
        expect(w).toBeInstanceOf(TenantNotHostedError);
        expect(lookups.n).toBe(1);
      }
      expect(calls).toEqual({ read: 0, change: 0 });
    },
  );

  it('moved with an unchanged platform route: TenantMovedError with movedTo', async () => {
    await setState(tenant, 'moved', 'elsewhere');
    for (const role of APP_ROLES) {
      for (const run of [
        () => getTenantDb(tenant.tenantId, role).read(readFn),
        () => write(getTenantDb(tenant.tenantId, role)),
      ]) {
        lookups.n = 0;
        const e = await rejection(run());
        expect(e).toBeInstanceOf(TenantMovedError);
        expect(e).toMatchObject({ code: 'TENANT_MOVED', movedTo: 'elsewhere', databaseId: 'main' });
        expect(lookups.n).toBe(1);
      }
    }
    expect(calls).toEqual({ read: 0, change: 0 });
  });

  it('the migrator passes in every state', async () => {
    for (const state of ['active', 'read_only', 'incoming', 'moved', 'restored'] as const) {
      await setState(tenant, state, state === 'moved' ? 'elsewhere' : null);
      const migrator = getTenantDb(tenant.tenantId, 'migrator');
      expect(await migrator.read(readFn)).toBe('read');
      expect(await write(migrator)).toBe('written');
    }
    expect(calls).toEqual({ read: 5, change: 10 });
  });

  it("only the enter statement's refusal is mapped: the same text raised by the caller is not", async () => {
    await setState(tenant, 'active');
    const e = await rejection(
      getTenantDb(tenant.tenantId, 'client').read((tx) =>
        tx.query(`do $$ begin raise exception 'TENANT_MOVED' using detail = 'b'; end $$`),
      ),
    );
    expect(e).not.toBeInstanceOf(TenantMovedError);
    expect(e).toMatchObject({ code: 'P0001', message: 'TENANT_MOVED' });
    expect(lookups.n).toBe(0);
  });
});

describe('a database whose own id is not the id it was routed by', () => {
  const run = `x_${randomBytes(4).toString('hex')}`;
  let platformDb = '';
  let tenantDb = '';
  let env: Env = {};
  let tenantId = '';

  beforeAll(async () => {
    [platformDb, tenantDb] = [
      await createScratch('erp_ts6a_txplat_'),
      await createScratch('erp_ts6a_txtenant_'),
    ];
    env = envFor(platformDb);
    // The role's own form of the variable, so each role reaches the copy as itself.
    for (const role of APP_ROLES) {
      env[`${role.toUpperCase()}_TENANT_DATABASE_URL_${run.toUpperCase()}`] = platformUrlFor(
        role,
        tenantDb,
      ).toString();
    }
    const sql = postgres(platformUrlFor('migrator', platformDb).toString(), {
      max: 1,
      onnotice: () => {},
    });
    try {
      tenantId = newId();
      await sql.unsafe(
        `insert into platform.databases (id, region, kind, host, state)
         values ($1, 'eu', 'shared', 'local', 'active')`,
        [run],
      );
      await sql.unsafe(
        `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
      );
      await sql.unsafe(
        `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
         values ($1::uuid, 'Mismatch', $2, 'active', $3, 'testing', now())`,
        [tenantId, `m${tenantId.replaceAll('-', '').slice(-20)}`, run],
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
    // A `moved` row in the copy: were it read, the refusal would be TENANT_MOVED and retried.
    const owner = postgres(platformUrlFor('migrator', tenantDb).toString(), {
      max: 1,
      onnotice: () => {},
    });
    try {
      await owner.unsafe(`select hosting.set_state($1::uuid, 'moved', 'b')`, [tenantId]);
    } finally {
      await owner.end({ timeout: 5 });
    }
  }, SCRATCH_TIMEOUT_MS);

  afterAll(async () => {
    resetRegistryCaches();
    await endTenantPools();
    dropScratch(platformDb);
    dropScratch(tenantDb);
  }, SCRATCH_TIMEOUT_MS);

  it.each(APP_ROLES)(
    'hosting: 2. tenantDbFor(id, %s, env) rejects with DatabaseMismatchError before any row is read, never retried',
    async (role) => {
      lookups.n = 0;
      const r = await rejection(tenantDbFor(tenantId, role, env).read(readFn));
      expect(r).toBeInstanceOf(DatabaseMismatchError);
      expect(r).toMatchObject({ code: 'DATABASE_MISMATCH', routedId: run, ownId: 'main' });
      expect(r.message).not.toMatch(/postgres(ql)?:\/\//);
      expect(lookups.n).toBe(1);
      lookups.n = 0;
      const w = await rejection(write(tenantDbFor(tenantId, role, env)));
      expect(w).toBeInstanceOf(DatabaseMismatchError);
      expect(lookups.n).toBe(0);
      expect(calls).toEqual({ read: 0, change: 0 });
    },
  );
});
