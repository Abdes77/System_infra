// The K3 repair of `totals` (track TK3, step TK3S02, docs/ARCHITECTURE.md "K3 repair (track
// TK3)"): a date is grouped by period from its stored value, a sum is computed without a count
// of the rows with a value, and both K3 statements stay parallel with the three workers of the
// totals settings. The results are those of records.md §6.7, on both storage settings.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, testRecordPlacement } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
} from '../src/index.ts';
import { readSettings } from '../src/store/get.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts); the one stub is in the last suite.
afterAll(() => {
  vi.unstubAllEnvs();
});

const STORAGES = ['json', 'table'] as const;
const actor = { userId: newId(), staffId: null, requestId: 'test.totals-k3-repair' };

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

// `2024-1-7` is another spelling of 7 January 2024: a date column stores it as that date, and
// in `data` it stays the text it was written as. A GBP money value has no amount; a table
// column holds no such value (its amount and currency are set together), so there the row has
// no money.
const ROWS: Record<string, unknown>[] = [
  { choice: 'todo', date: '2024-01-05', number: 1, money: eur(10) },
  { choice: 'todo', date: '2024-1-7', number: 2, money: { currency: 'GBP', amount: null } },
  { choice: 'todo', date: '2024-01-31', money: eur(5) },
  { choice: 'doing', date: '2024-02-01', number: 4, money: usd(3) },
  { choice: 'doing', date: '2025-03-15', money: { currency: 'GBP', amount: null } },
  { choice: 'done', number: 8 },
];

describe.each(STORAGES)('totals of the K3 repair on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  const type = sampleType(storage);

  beforeAll(async () => {
    tenant = await createTestTenant();
    // In a run of `pnpm test:moved` the json type has a table with typed columns too.
    const typed = storage === 'table' || testRecordPlacement() === 'moved';
    const db = getTenantDb(tenant.tenantId);
    for (const values of ROWS) {
      const { money, ...rest } = values as { money?: { amount: number | null } };
      const row = typed && money?.amount === null ? rest : values;
      await insertRawRecord(db, type.id, byId(type, row));
    }
    store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('groups dates by period from the stored value, one group per period', async () => {
    const measures = [
      { fn: 'count' },
      { fn: 'sum', field: idOf(type, 'number') },
      { fn: 'avg', field: idOf(type, 'number') },
    ] as TotalsQuery['measures'];
    const by = (period: 'month' | 'year' | 'day') =>
      store.totals({ typeId: type.id, groupBy: { field: idOf(type, 'date'), period }, measures });
    expect(await by('month')).toEqual({
      groups: [
        { key: '2024-01-01', values: [3, 3, 1.5] },
        { key: '2024-02-01', values: [1, 4, 4] },
        { key: '2025-03-01', values: [1, 0, null] },
        { key: null, values: [1, 8, 8] },
      ],
      truncated: false,
    });
    expect(await by('year')).toEqual({
      groups: [
        { key: '2024-01-01', values: [4, 7, 7 / 3] },
        { key: '2025-01-01', values: [1, 0, null] },
        { key: null, values: [1, 8, 8] },
      ],
      truncated: false,
    });
    const days = await by('day');
    expect(days.groups.map((g) => g.key)).toEqual([
      '2024-01-05',
      '2024-01-07',
      '2024-01-31',
      '2024-02-01',
      '2025-03-15',
      null,
    ]);
  });

  it('sums and averages money only in the currencies that have an amount', async () => {
    const money = idOf(type, 'money');
    const q = {
      typeId: type.id,
      groupBy: { field: idOf(type, 'choice') },
      measures: [
        { fn: 'sum', field: money },
        { fn: 'avg', field: money },
      ],
    } as TotalsQuery;
    expect(await store.totals(q)).toEqual({
      groups: [
        { key: 'todo', values: [[eur(15)], [eur(8)]] },
        { key: 'doing', values: [[usd(3)], [usd(3)]] },
        { key: 'done', values: [[], []] },
      ],
      truncated: false,
    });
  });
});

/** The text and parameters of the statement of each `totals` call through the store. */
function capturing(db: TenantDb, seen: { text: string; params: unknown[] }[]): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read((tx) =>
        fn({
          ...tx,
          query: (text: string, params?: unknown[]) => {
            if (text.startsWith('with p as')) seen.push({ text, params: params ?? [] });
            return tx.query(text, params);
          },
        } as typeof tx),
      ),
  };
}

/** The `Workers Planned` of every node of a JSON plan. */
function plannedWorkers(node: unknown): number[] {
  if (typeof node !== 'object' || node === null) return [];
  const n = node as { 'Workers Planned'?: number; Plans?: unknown[]; Plan?: unknown };
  const own = n['Workers Planned'] === undefined ? [] : [n['Workers Planned']];
  const children = [...(n.Plans ?? []), ...(n.Plan ? [n.Plan] : [])];
  return [...own, ...children.flatMap(plannedWorkers)];
}

describe('the K3 totals statements', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  const type = sampleType('json');
  const seen: { text: string; params: unknown[] }[] = [];
  let store: RecordStore;

  beforeAll(async () => {
    // The statement on a date kept as text in `data`, which the shared record table has.
    tenant = await createTestTenant({ placement: 'shared' });
    db = getTenantDb(tenant.tenantId);
    // Enough rows for some pages of `tenant.records` in this tenant alone.
    for (let i = 0; i < 300; i++) {
      const day = `2024-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`;
      await insertRawRecord(
        db,
        type.id,
        byId(type, { choice: ['todo', 'doing', 'done'][i % 3], date: day, money: eur(i) }),
      );
    }
    store = createRecordStore({
      db: capturing(db, seen),
      schema: sampleSchema(),
      policy: systemPolicy(),
      actor,
    });
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('read the stored date text, count no rows for a sum, and plan three parallel workers', async () => {
    const status = await store.totals({
      typeId: type.id,
      groupBy: { field: idOf(type, 'choice') },
      measures: [{ fn: 'count' }, { fn: 'sum', field: idOf(type, 'money') }],
    });
    expect(status.groups.map((g) => g.values[0])).toEqual([100, 100, 100]);
    const month = await store.totals({
      typeId: type.id,
      groupBy: { field: idOf(type, 'date'), period: 'month' },
      measures: [{ fn: 'count' }],
    });
    expect(month.groups).toHaveLength(12);
    expect(seen).toHaveLength(2);
    const [statusSql, monthSql] = seen as [(typeof seen)[0], (typeof seen)[0]];
    expect(statusSql.text).not.toContain('count(b.v');
    expect(monthSql.text).toContain(`(r.data->>'${idOf(type, 'date')}') as k`);
    expect(monthSql.text).not.toContain(`(r.data->>'${idOf(type, 'date')}')::date`);

    // K3's tenant holds nearly all rows of a table of 1.4 GB, which the planner reads with a
    // parallel sequential scan. The test tenant is a few rows of a small table: the planner
    // reads them through an index, skips a parallel plan below 8 MB of table, and when starting
    // workers costs more than the rows. Without those choices, as for K3's tenant, both
    // statements are parallel safe and get the three workers of the totals settings.
    // K3's scan reads its pages from the OS cache and is bound by the work per row (TK3S01), so
    // the stand-in also prices a page read at 0: the shared test table can hold hundreds of
    // pages left empty by other files' tenants, with statistics (an ANALYZE by another file)
    // that count only a few live rows, and then reading those pages would outweigh the rows
    // (`pnpm test:legacy`, where every tenant's rows are in the one `tenant.records`).
    for (const { text, params } of [statusSql, monthSql]) {
      const plan = await db.read(async (tx) => {
        await readSettings(tx, { hashGroups: true });
        await tx.query(
          `select set_config('enable_indexscan', 'off', true), ` +
            `set_config('enable_bitmapscan', 'off', true), ` +
            `set_config('min_parallel_table_scan_size', '0', true), ` +
            `set_config('parallel_setup_cost', '0', true), ` +
            `set_config('seq_page_cost', '0', true)`,
        );
        const [row] = await tx.query<{ 'QUERY PLAN': unknown }>(
          `explain (format json) ${text}`,
          params,
        );
        return row?.['QUERY PLAN'];
      });
      expect(plannedWorkers((plan as unknown[])[0])).toEqual([3]);
    }
  });
});

describe('a stored date that is no date', () => {
  let tenant: TestTenant;
  let store: RecordStore;
  const type = sampleType('json');

  beforeAll(async () => {
    // An indexed field cannot hold `'soon'` (the index entry casts it while it is written), so
    // only this suite writes its records unindexed under `pnpm test:contract:indexed`; every
    // other case of the file still runs indexed there (TK3.4, step T12DS03d).
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    // Only `data` of the shared record table can hold such a date; a date column refuses it.
    tenant = await createTestTenant({ placement: 'shared' });
    const db = getTenantDb(tenant.tenantId);
    await insertRawRecord(db, type.id, byId(type, { choice: 'todo', date: '2024-01-05' }));
    await insertRawRecord(db, type.id, byId(type, { choice: 'todo', date: 'soon' }));
    store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    vi.unstubAllEnvs();
  });

  // Read as a date per group instead of per row, the text still fails as PostgreSQL's invalid
  // date input (22007), as it did when every row was read as a date (TK3S02 review).
  it('fails a grouping by period with the error of reading each row as a date', async () => {
    const date = idOf(type, 'date');
    const grouped = store.totals({
      typeId: type.id,
      groupBy: { field: date, period: 'month' },
      measures: [{ fn: 'count' }],
    });
    await expect(grouped).rejects.toMatchObject({ code: '22007' });
    // Grouping by the date itself, without a period, reads each row as a date: the same error.
    await expect(
      store.totals({ typeId: type.id, groupBy: { field: date }, measures: [{ fn: 'count' }] }),
    ).rejects.toMatchObject({ code: '22007' });
  });
});
