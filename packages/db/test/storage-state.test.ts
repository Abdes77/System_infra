// T02BS01: the storage state of a tenant's records (docs/design/part-02.md 2.15, section 3,
// docs/contracts/tenancy.md §4.1). Every tenant transaction carries the state on `tx.storage` and
// `currentTenantStorage()`; a write of an app role holds the tenant's shared records lock; the
// guard triggers on `tenant.records` and `tenant.record_index` note or refuse writes by state; the
// app roles cannot write a state or read the noted ids. No case asserts the default of the shared
// test database: a later step changes it, so a tenant without a row is compared with it.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
import {
  commitChange,
  currentTenantStorage,
  getTenantDb,
  isWriteHeldUp,
  setTransactionLimitMs,
  TransactionTimeoutError,
} from '../src/index.ts';
import { recordStorageDefault, setRecordStorage } from '../src/storage.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  tenantDatabases,
  withConn,
} from '../src/testing.ts';
import { DENIED, inTenant } from './contract/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const STATES: RecordStorage[] = ['legacy', 'copying', 'split'];
const ROLES: Exclude<DbRole, 'dispatch'>[] = ['client', 'admin', 'migrator'];
const MOVED = 'records of this tenant moved to the split table';
const KEY = `select hashtextextended('erp.records:' || $1::uuid::text, 0)::text as key`;
// The advisory locks a backend holds on one 64-bit key: pg_locks splits it into two oids.
const LOCKS = `select l.mode, l.granted from pg_locks l
  where l.locktype = 'advisory' and l.pid = $1 and l.objsubid = 1
    and l.classid::bigint = (($2::bigint >> 32) & 4294967295)
    and l.objid::bigint = ($2::bigint & 4294967295)`;
// The backends that wait for an advisory lock on one 64-bit key.
const WAITING = `select count(*)::int as n from pg_locks l
  where l.locktype = 'advisory' and not l.granted and l.objsubid = 1
    and l.classid::bigint = (($1::bigint >> 32) & 4294967295)
    and l.objid::bigint = ($1::bigint & 4294967295)`;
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
/**
 * Called inside a transaction: `seen` is what `currentTenantStorage` gives, from a timer in the
 * async context of the call, once the test has called `release`. The test does that after the
 * transaction's call has settled: a timer started inside the transaction could fire before a slow
 * commit, while the state is rightly still there.
 */
const lateRead = () => {
  const { promise, resolve: release } = deferred();
  const seen = promise.then(
    () => new Promise<unknown>((r) => setTimeout(() => r(attempt(currentTenantStorage)), 0)),
  );
  return { seen, release };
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
          storage: { records: expected, types: {} },
          current: { records: expected, types: {} },
        });
        expect(write, `${db.id} ${role} write`).toEqual({
          storage: { records: expected, types: {} },
          current: { records: expected, types: {} },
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
        expect(read.storage, `${role} read`).toEqual({ records: value, types: {} });
        expect(read.current, `${role} read`).toBe(read.storage);
        expect(write?.storage, `${role} write`).toEqual({ records: value, types: {} });
        expect(write?.current, `${role} write`).toBe(write?.storage);
      }
      // Removing the row puts the tenant back on the default.
      await setRecordStorage(t.tenantId, null);
      const expected = await recordStorageDefault(t.databaseId);
      const after = await getTenantDb(t.tenantId).read(async (tx) => tx.storage);
      expect(after).toEqual({ records: expected, types: {} });
    },
  );

  it('currentTenantStorage throws outside a tenant transaction and once it has ended', async () => {
    const t = await tenant();
    await setRecordStorage(t.tenantId, 'copying');
    expect(attempt(currentTenantStorage)).toBeInstanceOf(Error);
    let late: ReturnType<typeof lateRead> | undefined;
    let kept: () => unknown = () => null;
    await getTenantDb(t.tenantId).read(async (tx) => {
      expect(currentTenantStorage()).toBe(tx.storage);
      // What the transaction started runs after it ended, in its async context.
      late = lateRead();
      kept = () => attempt(currentTenantStorage);
    });
    late?.release();
    expect(await late?.seen).toBeInstanceOf(Error);
    expect(kept()).toBeInstanceOf(Error);
    // Also after a write and after a failed transaction.
    let lateWrite: ReturnType<typeof lateRead> | undefined;
    await commitChange(
      getTenantDb(t.tenantId),
      change(async () => {
        lateWrite = lateRead();
      }),
    );
    lateWrite?.release();
    expect(await lateWrite?.seen).toBeInstanceOf(Error);
    let lateFailed: ReturnType<typeof lateRead> | undefined;
    const failed = getTenantDb(t.tenantId).read(async () => {
      lateFailed = lateRead();
      throw new Error('fn failed');
    });
    await expect(failed).rejects.toThrow('fn failed');
    lateFailed?.release();
    expect(await lateFailed?.seen).toBeInstanceOf(Error);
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

  it('a transaction of another tenant started inside one has its own value, and never the outer one', async () => {
    const a = await tenant();
    const b = await tenant();
    await setRecordStorage(a.tenantId, 'copying');
    await setRecordStorage(b.tenantId, 'split');
    let lateInner: ReturnType<typeof lateRead> | undefined;
    const seen = await getTenantDb(a.tenantId).read(async (outer) => {
      const before = currentTenantStorage() === outer.storage;
      const inner = await getTenantDb(b.tenantId).read(async (tx) => {
        // Runs once B's transaction has ended, while A's is still open.
        lateInner = lateRead();
        return [tx.storage.records, currentTenantStorage() === tx.storage];
      });
      lateInner?.release();
      const late = await lateInner?.seen;
      return { before, inner, late, after: currentTenantStorage() === outer.storage };
    });
    expect(seen).toMatchObject({ before: true, inner: ['split', true], after: true });
    // What B's transaction started does not fall back to A's state.
    expect(seen.late).toBeInstanceOf(Error);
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

  describe('a write that waits for the lock', () => {
    const saved = {
      limit: process.env.TENANT_TX_LIMIT_MS,
      statement: process.env.TENANT_STATEMENT_TIMEOUT_MS,
    };
    afterEach(() => {
      setTransactionLimitMs(5000);
      for (const [name, value] of [
        ['TENANT_TX_LIMIT_MS', saved.limit],
        ['TENANT_STATEMENT_TIMEOUT_MS', saved.statement],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });

    /** What a client write gets while the migrator holds the lock exclusively, within 4 s. */
    const blockedWrite = () =>
      withConn('migrator', t.target, async (c) => {
        await c.query('begin');
        await c.query('select pg_advisory_xact_lock($1::bigint)', [key]);
        let ran = false;
        const writing = errorOf(
          commitChange(
            getTenantDb(t.tenantId, 'client'),
            change(async () => {
              ran = true;
            }),
          ),
        );
        // The write does wait for this lock before it ends.
        let waited = false;
        for (let round = 0; round < 100 && !waited; round++) {
          const [row] = await c.query<{ n: number }>(WAITING, [key]);
          waited = row?.n === 1;
          if (!waited) await new Promise((r) => setTimeout(r, 10));
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const failure = await Promise.race([
          writing,
          new Promise<'still waiting'>((resolve) => {
            timer = setTimeout(() => resolve('still waiting'), 4000);
          }),
        ]);
        clearTimeout(timer);
        // Nothing of the write is left waiting for the lock of this tenant.
        const waiting = await c.query<{ n: number }>(WAITING, [key]);
        await c.query('rollback');
        await writing;
        return { failure, ran, waited, waiting: waiting[0]?.n };
      });

    it('ends at the deadline of its transaction with TransactionTimeoutError', async () => {
      delete process.env.TENANT_TX_LIMIT_MS;
      delete process.env.TENANT_STATEMENT_TIMEOUT_MS;
      setTransactionLimitMs(300);
      const { failure, ran, waited, waiting } = await blockedWrite();
      expect(waited).toBe(true);
      expect(failure).toBeInstanceOf(TransactionTimeoutError);
      expect(isWriteHeldUp(failure)).toBe(true);
      expect(ran).toBe(false);
      expect(waiting).toBe(0);
    });

    it('ends at the statement timeout of the server when the limit is off', async () => {
      // The server's backstop (design 2.10) covers the wait: the timeout is set in the statement
      // before the one that takes the lock.
      process.env.TENANT_TX_LIMIT_MS = '0';
      process.env.TENANT_STATEMENT_TIMEOUT_MS = '300';
      const { failure, ran, waited, waiting } = await blockedWrite();
      expect(waited).toBe(true);
      expect(failure === 'accepted' || failure === 'still waiting' ? failure : failure.code).toBe(
        '57014',
      );
      expect(isWriteHeldUp(failure)).toBe(true);
      expect(ran).toBe(false);
      expect(waiting).toBe(0);
    });

    it('a write that got the lock and ran out of time in its own work is not marked as held up', async () => {
      delete process.env.TENANT_TX_LIMIT_MS;
      delete process.env.TENANT_STATEMENT_TIMEOUT_MS;
      setTransactionLimitMs(300);
      const failure = await errorOf(
        commitChange(
          getTenantDb(t.tenantId, 'client'),
          change(async (tx) => {
            await tx.query('select pg_sleep(2)');
          }),
        ),
      );
      expect(failure).toBeInstanceOf(TransactionTimeoutError);
      expect(isWriteHeldUp(failure)).toBe(false);
    });

    it('goes on once the lock is free, with its tenant and its limits set', async () => {
      delete process.env.TENANT_TX_LIMIT_MS;
      process.env.TENANT_STATEMENT_TIMEOUT_MS = '700';
      setTransactionLimitMs(4000);
      let seen: unknown;
      await commitChange(
        getTenantDb(t.tenantId, 'client'),
        change(async (tx) => {
          [seen] = await tx.query(
            `select current_setting('app.tenant_id', true) as tenant,
                    current_setting('statement_timeout') as statement,
                    current_setting('idle_in_transaction_session_timeout') as idle`,
          );
        }),
      );
      expect(seen).toEqual({ tenant: t.tenantId, statement: '700ms', idle: '6s' });
    });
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

  it('purgeTenant of a copying tenant works and leaves no noted id', async () => {
    const t = await createTestTenant();
    await setRecordStorage(t.tenantId, 'copying');
    await seed(t, [newId(), newId()]);
    expect((await noted(t)).length).toBeGreaterThan(0);
    await purgeTenant(t.tenantId);
    const left = await inTenant('migrator', t.target, t.tenantId, (c) =>
      c.query(
        `select (select count(*) from tenant.records)::int as records,
                (select count(*) from tenant.record_index)::int as entries,
                (select count(*) from tenant.records_copy_dirty)::int as noted,
                (select count(*) from tenant.storage_state)::int as states`,
      ),
    );
    expect(left).toEqual([{ records: 0, entries: 0, noted: 0, states: 0 }]);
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
        // Not through the insert it may do, and not through the sequence of `seq`.
        `insert into tenant.records_copy_dirty (tenant_id, id) values ($1::uuid, $1::uuid) returning id`,
        `select last_value from tenant.records_copy_dirty_seq_seq where $1::text is not null`,
        `select nextval('tenant.records_copy_dirty_seq_seq') where $1::text is not null`,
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
