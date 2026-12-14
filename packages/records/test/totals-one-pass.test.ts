// `totals` reads the rows once (step S026): groups, number measures and per-currency money
// totals all come from one statement. These cases mix several money and number measures in one
// query, where the one-pass aggregation by key and currency must still give the results of
// records.md §6.7; and they check the planner settings of the store's read transactions.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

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

/** A db whose read transactions report the planner settings they ran their statements with. */
function recording(db: TenantDb, seen: Settings[]): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read(async (tx) => {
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
