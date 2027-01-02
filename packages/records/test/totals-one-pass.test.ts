// `totals` reads the rows once (step S026): groups, number measures and per-currency money
// totals all come from one statement. These cases mix several money and number measures in one
// query, where the one-pass aggregation by key and currency must still give the results of
// records.md §6.7; and they check the planner settings of the store's read transactions.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, poolProbe, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const STORAGES = ['json', 'table'] as const;
const actor = { userId: newId(), staffId: null, requestId: 'test.totals-one-pass' };

function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}
const idOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;

const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });

const ROWS: Record<string, unknown>[] = [
  { choice: 'todo', money: eur(1050), number: 1 },
  { choice: 'todo', money: usd(-3), number: 2.5 },
  { choice: 'todo', money: usd(-2) },
  { choice: 'todo', money: eur(2) },
  { choice: 'done', number: 4 },
  { money: usd(7), number: -1 },
  { choice: 'doing', money: eur(5) },
];

interface Settings {
  jit: string;
  enable_sort: string;
  workers: string;
  tuple_cost: string;
}
const SETTINGS =
  `select current_setting('jit') as jit, current_setting('enable_sort') as enable_sort, ` +
  `current_setting('max_parallel_workers_per_gather') as workers, ` +
  `current_setting('parallel_tuple_cost') as tuple_cost`;

/**
 * A db whose read transactions report the planner settings they ran their statements with. Each
 * begins with `jit` on: the databases have it off (migration 6192), and the store must not lean on it.
 */
function recording(db: TenantDb, seen: Settings[]): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read(async (tx) => {
        await tx.query(`select set_config('jit', 'on', true)`);
        const result = await fn(tx);
        const [s] = await tx.query<Settings>(SETTINGS);
        if (s) seen.push(s);
        return result;
      }),
  };
}

describe.each(STORAGES)('totals in one pass on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;
  const type = sampleType(storage);
  const measures = [
    { fn: 'count' },
    { fn: 'sum', field: idOf(type, 'money') },
    { fn: 'avg', field: idOf(type, 'money') },
    { fn: 'sum', field: idOf(type, 'number') },
    { fn: 'avg', field: idOf(type, 'number') },
  ] as TotalsQuery['measures'];

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const values of ROWS) await insertRawRecord(db, type.id, byId(type, values));
    // A deleted row is in no total.
    await insertRawRecord(db, type.id, byId(type, { choice: 'doing', money: eur(1000) }), {
      deletedAt: new Date().toISOString(),
    });
    store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('totals several money and number measures per group and currency', async () => {
    const q = { typeId: type.id, groupBy: { field: idOf(type, 'choice') }, measures };
    expect(await store.totals(q)).toEqual({
      groups: [
        // An average of -2.5 is rounded half away from zero.
        { key: 'todo', values: [4, [eur(1052), usd(-5)], [eur(526), usd(-3)], 3.5, 1.75] },
        { key: 'doing', values: [1, [eur(5)], [eur(5)], 0, null] },
        { key: 'done', values: [1, [], [], 4, 4] },
        { key: null, values: [1, [usd(7)], [usd(7)], -1, -1] },
      ],
      truncated: false,
    });
  });

  it('totals every row in one group without groupBy', async () => {
    expect(await store.totals({ typeId: type.id, measures })).toEqual({
      groups: [{ key: null, values: [7, [eur(1057), usd(2)], [eur(352), usd(1)], 6.5, 1.625] }],
      truncated: false,
    });
  });

  it('keeps only the money groups that are returned, in key order', async () => {
    const q = {
      typeId: type.id,
      groupBy: { field: idOf(type, 'choice') },
      measures: [{ fn: 'sum', field: idOf(type, 'money') }] as TotalsQuery['measures'],
      filter: { v: 1, root: { op: 'empty', arg: { field: idOf(type, 'number') } } },
    } as TotalsQuery;
    expect(await store.totals(q)).toEqual({
      groups: [
        { key: 'todo', values: [[eur(2), usd(-2)]] },
        { key: 'doing', values: [[eur(5)]] },
      ],
      truncated: false,
    });
  });

  it('reads without JIT, and groups totals by hashing with three parallel workers', async () => {
    const [server] = await db.read((tx) => tx.query<Settings>(SETTINGS));
    const seen: Settings[] = [];
    const watched = createRecordStore({
      db: recording(db, seen),
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor,
    });
    await watched.list({ typeId: type.id, limit: 2 });
    await watched.totals({ typeId: type.id, measures: [{ fn: 'count' }] });
    // A list keeps the server's parallel settings; totals ask for at least 3 workers, never
    // fewer than the server's own setting (K3 repair, TK3S02; T02BS18), at tuple cost 0.01.
    expect(server?.workers).toBeDefined();
    const workers = String(Math.max(Number(server?.workers), 3));
    expect(seen).toEqual([
      { jit: 'off', enable_sort: 'on', workers: server?.workers, tuple_cost: server?.tuple_cost },
      { jit: 'off', enable_sort: 'off', workers, tuple_cost: '0.01' },
    ]);
    // The settings are local to the read transaction.
    const after = await db.read((tx) => tx.query<Settings>(SETTINGS));
    expect(after[0]).toEqual(server);
    expect(after[0]?.enable_sort).toBe('on');
  });
});

// ---------- the settings end with the transaction of the total (TK3.3, step T12DS03d) ----------

/** The backend process of a connection and the planner settings a total changes. */
const SESSION =
  `select pg_backend_pid() as pid, current_setting('jit') as jit, ` +
  `current_setting('enable_sort') as enable_sort, ` +
  `current_setting('max_parallel_workers_per_gather') as workers, ` +
  `current_setting('parallel_tuple_cost') as tuple_cost`;
interface Session {
  pid: number;
  jit: string;
  enable_sort: string;
  workers: string;
  tuple_cost: string;
}

/** A db whose read transactions note the backend process they run on, before their callback. */
function notingBackend(db: TenantDb, pids: number[]): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read(async (tx) => {
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        pids.push(Number(row?.pid));
        return fn(tx);
      }),
  };
}

/**
 * The session of backend `pid` once its transaction has ended: probes one at a time on the pool of
 * the tenant database (no transaction, no tenant) until one runs on that very connection. The
 * pool hands a freed connection to the next statement, so this is the first or an early probe;
 * it fails when none runs there, which would make the check say nothing about that connection.
 */
async function sessionOn(databaseId: string, pid: number): Promise<Session> {
  for (let i = 0; i < 50; i++) {
    const [session] = await poolProbe<Session>(databaseId, SESSION);
    if (session?.pid === pid) return session;
  }
  throw new Error(`no probe of the pool ran on backend ${pid}`);
}

describe.each(STORAGES)(
  'the settings of a total end with its transaction, %s storage',
  (storage) => {
    let tenant: TestTenant;
    let db: TenantDb;
    let server: Session;
    const type = sampleType(storage);
    const choice = idOf(type, 'choice');

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      for (const value of ['todo', 'todo', 'done']) {
        await insertRawRecord(db, type.id, byId(type, { choice: value }));
      }
      [server] = await poolProbe<Session>(tenant.databaseId, SESSION);
    });
    afterAll(async () => {
      await purgeTenant(tenant.tenantId);
    });

    it("are the server's again on the same connection after a commit", async () => {
      expect(server.enable_sort).toBe('on');
      expect(server.tuple_cost).not.toBe('0.01');
      const pids: number[] = [];
      const inside: Settings[] = [];
      const store = createRecordStore({
        db: recording(notingBackend(db, pids), inside),
        schema: sampleSchema(),
        policy: systemPolicy(),
        actor,
      });
      const result = await store.totals({
        typeId: type.id,
        groupBy: { field: choice },
        measures: [{ fn: 'count' }],
      });
      expect(result.groups).toHaveLength(2);
      // The total ran with its own settings, so that "back" means something.
      expect(inside).toEqual([expect.objectContaining({ enable_sort: 'off', tuple_cost: '0.01' })]);
      const after = await sessionOn(tenant.databaseId, pids[0] as number);
      expect(after).toEqual({ ...server, pid: pids[0] });
    });
  },
);

describe('the settings of a total end with its transaction when the total fails', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let server: Session;
  const type = sampleType('json');

  beforeAll(async () => {
    // An indexed field cannot hold a stored date that is no date (as in `totals-k3-repair`).
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    await insertRawRecord(db, type.id, byId(type, { choice: 'todo', date: '2024-01-05' }));
    await insertRawRecord(db, type.id, byId(type, { choice: 'todo', date: 'soon' }));
    [server] = await poolProbe<Session>(tenant.databaseId, SESSION);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    vi.unstubAllEnvs();
  });

  it("are the server's again on the same connection after the error 22007", async () => {
    expect(server.enable_sort).toBe('on');
    const pids: number[] = [];
    const store = createRecordStore({
      db: notingBackend(db, pids),
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor,
    });
    await expect(
      store.totals({
        typeId: type.id,
        groupBy: { field: idOf(type, 'date'), period: 'month' },
        measures: [{ fn: 'count' }],
      }),
    ).rejects.toMatchObject({ code: '22007' });
    expect(pids).toHaveLength(1);
    const after = await sessionOn(tenant.databaseId, pids[0] as number);
    expect(after).toEqual({ ...server, pid: pids[0] });
  });
});
