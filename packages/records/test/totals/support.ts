// T14ES09: what the tests of `moneyCounts` share. A tenant handle that records the text of every
// statement its read transactions send (and runs it on the real test database), a `StoreContext`
// over `sampleSchema()` with `systemPolicy()` as `createRecordStore` builds it, and the fixed set of
// totals queries whose statement texts `sql-text.test.ts` compares.
import type { TenantDb } from '@erp/db';
import { effectivePolicy } from '../../src/formula/classify.ts';
import type { RecordTypeDef, TotalsQuery, TotalsResult } from '../../src/index.ts';
import type { StoreContext } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

/** The record layout of this run (`pnpm test:legacy` sets `RECORDS_TEST_LAYOUT=legacy`). */
export const LAYOUT: 'legacy' | 'split' =
  process.env.RECORDS_TEST_LAYOUT === 'legacy' ? 'legacy' : 'split';

export function sampleType(storage: Storage): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}

export const idOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};

/** Values by field key as values by field id. */
export const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;

/** `db` whose read transactions push the text of every statement to `sent`, then run it. */
export function recordingDb(db: TenantDb, sent: string[]): TenantDb {
  return {
    tenantId: db.tenantId,
    read: (fn) =>
      db.read((tx) =>
        fn({
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: (text, params) => {
            sent.push(text);
            return tx.query(text, params);
          },
        }),
      ),
  };
}

const actor = {
  userId: '0190a5e0-0000-7000-8000-00000000beef',
  staffId: null,
  requestId: 'totals',
};

/** The context `createRecordStore` builds from these deps, with a fixed clock. */
export function contextOf(db: TenantDb): StoreContext {
  const schema = sampleSchema();
  return {
    db,
    schema,
    policy: effectivePolicy(systemPolicy(), schema),
    actor,
    now: () => new Date('2026-12-20T12:00:00.000Z'),
  };
}

/** The `totals` of a store module: `src/store/totals.ts`, or main's copy beside it. */
export type TotalsFn = (ctx: StoreContext, q: TotalsQuery) => Promise<TotalsResult>;

/**
 * The fixed queries of `sql-text.test.ts` on `type`, by name: count, sum and avg of money and of a
 * number, ungrouped, by a choice, by a month and by a week, with a filter, and with `thenBy`.
 */
export function textQueries(type: RecordTypeDef): [string, TotalsQuery][] {
  const f = (key: string) => idOf(type, key);
  const filter = {
    v: 1,
    root: { op: 'ne', left: { field: f('choice') }, right: { value: 'done' } },
  } as TotalsQuery['filter'];
  const month = { field: f('date'), period: 'month' } as const;
  return [
    ['count', { typeId: type.id, measures: [{ fn: 'count' }] }],
    [
      'count and money sum',
      { typeId: type.id, measures: [{ fn: 'count' }, { fn: 'sum', field: f('money') }] },
    ],
    ['money avg', { typeId: type.id, measures: [{ fn: 'avg', field: f('money') }] }],
    [
      'count by choice',
      { typeId: type.id, groupBy: { field: f('choice') }, measures: [{ fn: 'count' }] },
    ],
    [
      'money sum and avg by choice',
      {
        typeId: type.id,
        groupBy: { field: f('choice') },
        measures: [
          { fn: 'sum', field: f('money') },
          { fn: 'avg', field: f('money') },
        ],
      },
    ],
    [
      'number sum and avg by month',
      {
        typeId: type.id,
        groupBy: month,
        measures: [
          { fn: 'sum', field: f('number') },
          { fn: 'avg', field: f('number') },
        ],
      },
    ],
    [
      'money avg by month with a filter',
      { typeId: type.id, filter, groupBy: month, measures: [{ fn: 'avg', field: f('money') }] },
    ],
    [
      'number sum by choice with a filter',
      {
        typeId: type.id,
        filter,
        groupBy: { field: f('choice') },
        measures: [{ fn: 'sum', field: f('number') }, { fn: 'count' }],
      },
    ],
    [
      'money sum by week of the date-time',
      {
        typeId: type.id,
        groupBy: { field: f('date_time'), period: 'week' },
        measures: [{ fn: 'sum', field: f('money') }],
      },
    ],
    [
      'money avg by choice then by month',
      {
        typeId: type.id,
        groupBy: { field: f('choice') },
        thenBy: month,
        measures: [{ fn: 'count' }, { fn: 'avg', field: f('money') }],
      },
    ],
  ];
}

/** The statement texts each query of `textQueries(type)` sends through `run`, by query name. */
export async function textsOf(
  run: TotalsFn,
  db: TenantDb,
  type: RecordTypeDef,
  extra: Partial<TotalsQuery> = {},
): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const [name, q] of textQueries(type)) {
    const sent: string[] = [];
    await run(contextOf(recordingDb(db, sent)), { ...q, ...extra });
    out[name] = sent;
  }
  return out;
}
