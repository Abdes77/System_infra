// T02BS01: the storage state of a tenant's records (docs/design/part-02.md 2.15, section 3,
// docs/contracts/tenancy.md §4.1). Every tenant transaction carries the state on `tx.storage` and
// `currentTenantStorage()`; a write of an app role holds the tenant's shared records lock; the
// guard triggers on `tenant.records` and `tenant.record_index` note or refuse writes by state; the
// app roles cannot write a state or read the noted ids. No case asserts the default of the shared
// test database: a later step changes it, so a tenant without a row is compared with it.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  Change,
  DbRole,
  RecordStorage,
  SqlRunner,
  TenantStorage,
  TenantWriteTx,
  TestTenant,
} from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { commitChange, currentTenantStorage, getTenantDb } from '../src/index.ts';
import { recordStorageDefault, setRecordStorage } from '../src/storage.ts';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, inTenant } from './contract/support.ts';

const STATES: RecordStorage[] = ['legacy', 'copying', 'split'];
const ROLES: Exclude<DbRole, 'dispatch'>[] = ['client', 'admin', 'migrator'];
const MOVED = 'records of this tenant moved to the split table';
const KEY = `select hashtextextended('erp.records:' || $1::uuid::text, 0)::text as key`;
// The advisory locks a backend holds on one 64-bit key: pg_locks splits it into two oids.
const LOCKS = `select l.mode, l.granted from pg_locks l
  where l.locktype = 'advisory' and l.pid = $1 and l.objsubid = 1
    and l.classid::bigint = (($2::bigint >> 32) & 4294967295)
    and l.objid::bigint = ($2::bigint & 4294967295)`;
const ADVISORY = `select count(*)::int as n from pg_locks
  where locktype = 'advisory' and pid = $1`;

const errorOf = (p: Promise<unknown>): Promise<{ code?: string; message: string } | 'accepted'> =>
  p.then(
    () => 'accepted' as const,
    (e: { code?: string; message: string }) => e,
  );
const attempt = (fn: () => unknown): unknown => {
  try {
    return fn();
  } catch (error) {
    return error;
  }
};
const deferred = () => {
  let resolve = (): void => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

/** A change that only runs `apply`; the audit row and the event are what commitChange writes. */
function change(apply: (tx: TenantWriteTx) => Promise<void>): Change<void> {
  return {
    actor: { userId: null, staffId: null, requestId: 'storage-state-test' },
    action: 'test.storage_state',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.storage_state', payload: {} }],
  };
}

/** `tx.storage` and `currentTenantStorage()` of one read and one write transaction of `role`. */
async function seenBy(tenant: TestTenant, role: Exclude<DbRole, 'dispatch'>) {
  const db = getTenantDb(tenant.tenantId, role);
  const read = await db.read(async (tx) => ({
    storage: tx.storage,
    current: currentTenantStorage(),
  }));
  let write: { storage: TenantStorage; current: TenantStorage } | undefined;
  await commitChange(
    db,
    change(async (tx) => {
      write = { storage: tx.storage, current: currentTenantStorage() };
    }),
  );
  return { read, write };
}

describe('the storage state of a tenant transaction (§4.1, design 2.15)', () => {
  const tenants: TestTenant[] = [];
  const tenant = async (database?: string): Promise<TestTenant> => {
    const t = await createTestTenant(database ? { database } : {});
    tenants.push(t);
    return t;
  };
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  it('is the default of the database for a tenant without a row, in every database', async () => {
    for (const db of tenantDatabases()) {
      const t = await tenant(db.id);
      const expected = await recordStorageDefault(t.databaseId);
      for (const role of ROLES) {
        const { read, write } = await seenBy(t, role);
        expect(read, `${db.id} ${role} read`).toEqual({
          storage: { records: expected },
          current: { records: expected },
        });
        expect(write, `${db.id} ${role} write`).toEqual({
          storage: { records: expected },
          current: { records: expected },
        });
      }
    }
  });

  it.each(STATES)(
    'is %s for a tenant whose row says so, for every role, read and write',
    async (value) => {
      const t = await tenant();
      await setRecordStorage(t.tenantId, value);
      for (const role of ROLES) {
        const { read, write } = await seenBy(t, role);
        expect(read.storage, `${role} read`).toEqual({ records: value });
        expect(read.current, `${role} read`).toBe(read.storage);
        expect(write?.storage, `${role} write`).toEqual({ records: value });
        expect(write?.current, `${role} write`).toBe(write?.storage);
      }
      // Removing the row puts the tenant back on the default.
      await setRecordStorage(t.tenantId, null);
      const expected = await recordStorageDefault(t.databaseId);
      const after = await getTenantDb(t.tenantId).read(async (tx) => tx.storage);
      expect(after).toEqual({ records: expected });
    },
  );

  it('currentTenantStorage throws outside a tenant transaction and once it has ended', async () => {
    const t = await tenant();
    await setRecordStorage(t.tenantId, 'copying');
    expect(attempt(currentTenantStorage)).toBeInstanceOf(Error);
    let late: Promise<unknown> = Promise.resolve();
    let kept: () => unknown = () => null;
    await getTenantDb(t.tenantId).read(async (tx) => {
      expect(currentTenantStorage()).toBe(tx.storage);
      // A timer started inside the transaction runs after it ended, in its async context.
      late = new Promise((resolve) => setTimeout(() => resolve(attempt(currentTenantStorage)), 30));
      kept = () => attempt(currentTenantStorage);
    });
    expect(await late).toBeInstanceOf(Error);
    expect(kept()).toBeInstanceOf(Error);
    // Also after a write and after a failed transaction.
    let lateWrite: Promise<unknown> = Promise.resolve();
    await commitChange(
      getTenantDb(t.tenantId),
      change(async () => {
        lateWrite = new Promise((r) => setTimeout(() => r(attempt(currentTenantStorage)), 30));
      }),
    );
    expect(await lateWrite).toBeInstanceOf(Error);
    let lateFailed: Promise<unknown> = Promise.resolve();
    const failed = getTenantDb(t.tenantId).read(async () => {
      lateFailed = new Promise((r) => setTimeout(() => r(attempt(currentTenantStorage)), 30));
      throw new Error('fn failed');
    });
    await expect(failed).rejects.toThrow('fn failed');
    expect(await lateFailed).toBeInstanceOf(Error);
  });

  it('gives two tenants interleaved in one process each their own value', async () => {
    const a = await tenant();
    const b = await tenant();
    await setRecordStorage(a.tenantId, 'split');
    await setRecordStorage(b.tenantId, 'copying');
    const aIn = deferred();
    const bIn = deferred();
    const seen = (tx: { storage: TenantStorage; query: SqlRunner['query'] }) => async () => {
      const first = currentTenantStorage();
      await tx.query('select pg_sleep(0.02)');
      const second = currentTenantStorage();
      return [tx.storage.records, first === tx.storage, second === tx.storage];
    };
    let inB: unknown[] = [];
    const [inA] = await Promise.all([
      getTenantDb(a.tenantId).read(async (tx) => {
        aIn.resolve();
        await bIn.promise;
        return seen(tx)();
      }),
      commitChange(
        getTenantDb(b.tenantId),
        change(async (tx) => {
          bIn.resolve();
          await aIn.promise;
          inB = await seen(tx)();
        }),
      ),
    ]);
    expect(inA).toEqual(['split', true, true]);
    expect(inB).toEqual(['copying', true, true]);
  });

  it('is kept in one store on globalThis, which a second copy of the package reads too', async () => {
    const t = await tenant();
    await setRecordStorage(t.tenantId, 'split');
    const { AsyncLocalStorage } = await import('node:async_hooks');
    const holder = globalThis as Record<symbol, unknown>;
    expect(holder[Symbol.for('erp.db.tenantStorage')]).toBeInstanceOf(AsyncLocalStorage);
    vi.resetModules();
    const copy = await import('../src/tenant-db.ts');
    expect(copy.currentTenantStorage).not.toBe(currentTenantStorage);
    const both = await getTenantDb(t.tenantId).read(async (tx) => [
      copy.currentTenantStorage() === tx.storage,
      currentTenantStorage() === tx.storage,
    ]);
    expect(both).toEqual([true, true]);
  });
});

describe('the shared records lock of a write (§4.1, design 2.15)', () => {
  let t: TestTenant;
  let key = '';
  beforeAll(async () => {
    t = await createTestTenant();
    const [row] = await withConn('migrator', t.target, (c) =>
      c.query<{ key: string }>(KEY, [t.tenantId]),
    );
    key = String(row?.key);
  });
  afterAll(async () => {
    await purgeTenant(t.tenantId);
  });

  it.each(['client', 'admin'] as const)(
    'a %s write holds it shared: pg_locks shows it and another connection cannot take it',
    async (role) => {
      let locks: unknown[] = [];
      let taken: unknown;
      await commitChange(
        getTenantDb(t.tenantId, role),
        change(async (tx) => {
          const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
          locks = await withConn('migrator', t.target, (c) => c.query(LOCKS, [me?.pid, key]));
          const [row] = await withConn('client', t.target, (c) =>
            c.query<{ ok: boolean }>('select pg_try_advisory_xact_lock($1::bigint) as ok', [key]),
          );
          taken = row?.ok;
        }),
      );
      expect(locks).toEqual([{ mode: 'ShareLock', granted: true }]);
      expect(taken).toBe(false);
      // Released with the transaction.
      const [after] = await withConn('client', t.target, (c) =>
        c.query<{ ok: boolean }>('select pg_try_advisory_xact_lock($1::bigint) as ok', [key]),
      );
      expect(after?.ok).toBe(true);
    },
  );

  it.each(ROLES)('a %s read holds no advisory lock', async (role) => {
    const held = await getTenantDb(t.tenantId, role).read(async (tx) => {
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      const [row] = await withConn('migrator', t.target, (c) =>
        c.query<{ n: number }>(ADVISORY, [me?.pid]),
      );
      return row?.n;
    });
    expect(held).toBe(0);
  });

  it('the state of a write is read after the lock: a state committed while it waited is seen', async () => {
    const u = await createTestTenant();
    try {
      const [row] = await withConn('migrator', u.target, (c) =>
        c.query<{ key: string }>(KEY, [u.tenantId]),
      );
      await setRecordStorage(u.tenantId, 'copying');
      let seen: RecordStorage | undefined;
      // The flip of the online step: exclusive lock, state `split`, commit after a while.
      await withConn('migrator', u.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [u.tenantId]);
        await c.query('select pg_advisory_xact_lock($1::bigint)', [row?.key]);
        await c.query(
          `update tenant.storage_state set value = 'split' where tenant_id = $1::uuid and key = 'records'`,
          [u.tenantId],
        );
        const writing = commitChange(
          getTenantDb(u.tenantId),
          change(async (tx) => {
            seen = tx.storage.records;
          }),
        );
        await new Promise((r) => setTimeout(r, 150));
        expect(seen).toBeUndefined();
        await c.query('commit');
        await writing;
      });
      expect(seen).toBe('split');
    } finally {
      await purgeTenant(u.tenantId);
    }
  });
});

describe('setRecordStorage', () => {
  it('writes one audit row record_storage.set and one event record_storage.changed', async () => {
    const t = await createTestTenant();
    try {
      await setRecordStorage(t.tenantId, 'copying');
      const rows = await inTenant('migrator', t.target, t.tenantId, async (c) => ({
        audit: await c.query(
          `select action, object_kind, object_id, detail from tenant.audit_log
            where action = 'record_storage.set'`,
        ),
        outbox: await c.query(
          `select topic, payload from tenant.outbox where topic = 'record_storage.changed'`,
        ),
        state: await c.query(`select key, value from tenant.storage_state`),
      }));
      expect(rows).toEqual({
        audit: [
          {
            action: 'record_storage.set',
            object_kind: 'tenant_storage',
            object_id: t.tenantId,
            detail: { key: 'records', value: 'copying' },
          },
        ],
        outbox: [
          { topic: 'record_storage.changed', payload: { key: 'records', value: 'copying' } },
        ],
        state: [{ key: 'records', value: 'copying' }],
      });
      await expect(setRecordStorage(t.tenantId, 'moved' as RecordStorage)).rejects.toThrow(
        TypeError,
      );
    } finally {
      await purgeTenant(t.tenantId);
    }
  });
});

describe('the guard triggers on tenant.records and tenant.record_index (design part-02 section 3)', () => {
  const tenants: TestTenant[] = [];
  const tenantIn = async (value: RecordStorage): Promise<TestTenant> => {
    const t = await createTestTenant();
    tenants.push(t);
    await setRecordStorage(t.tenantId, value);
    return t;
  };
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  const typeId = newId();
  const INSERT = `insert into tenant.records (tenant_id, id, type_id) values ($1::uuid, $2::uuid, $3::uuid)`;
  const UPDATE = `update tenant.records set version = version + 1 where tenant_id = $1::uuid and id = $2::uuid`;
  const DELETE = `delete from tenant.records where tenant_id = $1::uuid and id = $2::uuid`;
  const INDEX = `insert into tenant.record_index (tenant_id, type_id, record_id, field_id, v_num)
    values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 1)`;
  const INDEX_UPDATE = `update tenant.record_index set v_num = 2
    where tenant_id = $1::uuid and record_id = $2::uuid`;
  const INDEX_DELETE = `delete from tenant.record_index where tenant_id = $1::uuid and record_id = $2::uuid`;

  /** Records written by the migrator, which the guard never refuses. */
  const seed = (t: TestTenant, ids: string[]) =>
    inTenant(
      'migrator',
      t.target,
      t.tenantId,
      async (c) => {
        for (const id of ids) {
          await c.query(INSERT, [t.tenantId, id, typeId]);
          await c.query(INDEX, [t.tenantId, typeId, id, newId()]);
        }
      },
      true,
    );
  const noted = (t: TestTenant): Promise<string[]> =>
    inTenant('migrator', t.target, t.tenantId, async (c) =>
      (await c.query<{ id: string }>('select id from tenant.records_copy_dirty order by seq')).map(
        (r) => r.id,
      ),
    );
  /** Insert, update and delete of records and of index rows as `role`, committed. */
  const writeAll = (t: TestTenant, role: DbRole, ids: Record<string, string>) =>
    inTenant(
      role,
      t.target,
      t.tenantId,
      async (c) => {
        await c.query(INSERT, [t.tenantId, ids.inserted, typeId]);
        await c.query(UPDATE, [t.tenantId, ids.updated]);
        await c.query(DELETE, [t.tenantId, ids.deleted]);
        if (role !== 'admin') {
          // The admin role may only read the index (migration 0111).
          await c.query(INDEX, [t.tenantId, typeId, ids.indexInserted, newId()]);
          await c.query(INDEX_UPDATE, [t.tenantId, ids.indexUpdated]);
          await c.query(INDEX_DELETE, [t.tenantId, ids.indexDeleted]);
        }
      },
      true,
    );
  const freshIds = () => ({
    inserted: newId(),
    updated: newId(),
    deleted: newId(),
    indexInserted: newId(),
    indexUpdated: newId(),
    indexDeleted: newId(),
  });

  it('legacy: notes nothing', async () => {
    const t = await tenantIn('legacy');
    const ids = freshIds();
    await seed(t, [ids.updated, ids.deleted, ids.indexUpdated, ids.indexDeleted]);
    await writeAll(t, 'client', ids);
    expect(await noted(t)).toEqual([]);
  });

  it('copying: notes the ids of every insert, update and delete, record_id for the index', async () => {
    const t = await tenantIn('copying');
    const ids = freshIds();
    await seed(t, [ids.updated, ids.deleted, ids.indexUpdated, ids.indexDeleted]);
    const before = await noted(t);
    await writeAll(t, 'client', ids);
    const after = (await noted(t)).slice(before.length);
    expect(after).toEqual([
      ids.inserted,
      ids.updated,
      ids.deleted,
      ids.indexInserted,
      ids.indexUpdated,
      ids.indexDeleted,
    ]);
  });

  it('copying: notes the writes of the admin role too, and a statement that reached no row notes nothing', async () => {
    const t = await tenantIn('copying');
    const ids = freshIds();
    await seed(t, [ids.updated, ids.deleted]);
    const before = await noted(t);
    await writeAll(t, 'admin', ids);
    await inTenant(
      'client',
      t.target,
      t.tenantId,
      async (c) => {
        await c.query(UPDATE, [t.tenantId, newId()]);
        await c.query(DELETE, [t.tenantId, newId()]);
      },
      true,
    );
    expect((await noted(t)).slice(before.length)).toEqual([ids.inserted, ids.updated, ids.deleted]);
  });

  it('split: refuses the app roles with the message, passes a zero-row statement, lets the migrator write', async () => {
    const t = await tenantIn('split');
    const old = newId();
    await seed(t, [old]);
    for (const role of ['client', 'admin'] as const) {
      const attempts = [
        [INSERT, [t.tenantId, newId(), typeId]],
        [UPDATE, [t.tenantId, old]],
        [DELETE, [t.tenantId, old]],
        ...(role === 'client'
          ? [
              [INDEX, [t.tenantId, typeId, newId(), newId()]],
              [INDEX_UPDATE, [t.tenantId, old]],
              [INDEX_DELETE, [t.tenantId, old]],
            ]
          : []),
      ] as [string, string[]][];
      for (const [text, params] of attempts) {
        const failure = await errorOf(
          inTenant(role, t.target, t.tenantId, (c) => c.query(text, params)),
        );
        expect(failure === 'accepted' ? failure : failure.message, `${role}: ${text}`).toBe(MOVED);
      }
      // Statements that reach no row pass.
      const passed = await errorOf(
        inTenant(role, t.target, t.tenantId, async (c) => {
          await c.query(UPDATE, [t.tenantId, newId()]);
          await c.query(DELETE, [t.tenantId, newId()]);
          await c.query(
            `insert into tenant.records (tenant_id, id, type_id) select $1::uuid, $2::uuid, $3::uuid where false`,
            [t.tenantId, newId(), typeId],
          );
        }),
      );
      expect(passed, role).toBe('accepted');
    }
    const ids = freshIds();
    await seed(t, [ids.updated, ids.deleted, ids.indexUpdated, ids.indexDeleted]);
    expect(await errorOf(writeAll(t, 'migrator', ids))).toBe('accepted');
    expect(await noted(t)).toEqual([]);
  });

  it('purgeTenant of a split tenant with rows in the old tables works', async () => {
    const t = await createTestTenant();
    await setRecordStorage(t.tenantId, 'split');
    await seed(t, [newId(), newId()]);
    await purgeTenant(t.tenantId);
    const left = await inTenant('migrator', t.target, t.tenantId, (c) =>
      c.query(
        `select (select count(*) from tenant.records)::int as records,
                (select count(*) from tenant.record_index)::int as entries,
                (select count(*) from tenant.storage_state)::int as states`,
      ),
    );
    expect(left).toEqual([{ records: 0, entries: 0, states: 0 }]);
  });
});

describe('what the app roles may do with the state tables', () => {
  let t: TestTenant;
  let other: TestTenant;
  beforeAll(async () => {
    t = await createTestTenant();
    other = await createTestTenant();
    await setRecordStorage(t.tenantId, 'copying');
    await setRecordStorage(other.tenantId, 'split');
    await inTenant(
      'migrator',
      t.target,
      t.tenantId,
      (c) =>
        c.query(
          'insert into tenant.records_copy_dirty (tenant_id, id) values ($1::uuid, $2::uuid)',
          [t.tenantId, newId()],
        ),
      true,
    );
  });
  afterAll(async () => {
    await purgeTenant(t.tenantId);
    await purgeTenant(other.tenantId);
  });

  it.each(['client', 'admin'] as const)(
    '%s gets 42501 writing a state or a default, reading or deleting noted ids',
    async (role) => {
      const refused = [
        `insert into tenant.storage_state (tenant_id, key, value) values ($1::uuid, 'k1.probe', 'x')`,
        `update tenant.storage_state set value = 'split' where tenant_id = $1::uuid`,
        `delete from tenant.storage_state where tenant_id = $1::uuid`,
        `insert into storage.defaults (key, value) select 'k1.' || $1, 'x'`,
        `update storage.defaults set value = 'split' where key = 'records' and $1::text is not null`,
        `delete from storage.defaults where key = 'k1.' || $1`,
        `select count(*) from tenant.records_copy_dirty where tenant_id = $1::uuid`,
        `delete from tenant.records_copy_dirty where tenant_id = $1::uuid`,
        `update tenant.records_copy_dirty set id = id where tenant_id = $1::uuid`,
      ];
      for (const text of refused) {
        const failure = await errorOf(
          inTenant(role, t.target, t.tenantId, (c) => c.query(text, [t.tenantId])),
        );
        expect(failure === 'accepted' ? failure : failure.code, `${role}: ${text}`).toBe(DENIED);
      }
    },
  );

  it.each(['client', 'admin'] as const)(
    '%s reads its own state and the default, never another tenant’s state',
    async (role) => {
      const seen = await inTenant(role, t.target, t.tenantId, async (c) => ({
        all: await c.query('select tenant_id, key, value from tenant.storage_state'),
        other: await c.query('select value from tenant.storage_state where tenant_id = $1::uuid', [
          other.tenantId,
        ]),
        defaults: (await c.query(`select key from storage.defaults where key = 'records'`)).length,
      }));
      expect(seen).toEqual({
        all: [{ tenant_id: t.tenantId, key: 'records', value: 'copying' }],
        other: [],
        defaults: 1,
      });
    },
  );
});
