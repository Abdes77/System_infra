// Frozen contract test: docs/contracts/records.md §6.7 (R8, R36, R43). Totals of the record store
// on both storage settings: every total case of store-cases.json; count, sum and average; groups by
// a field and by a period in UTC; money per currency; empty results; the group limit.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  TOTALS_GROUPS_MAX,
  type TotalsQuery,
  ValidationError,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import table from './store-cases.json';
import { STORAGES, sampleType, valuesById, withIds } from './support.ts';

const actor = { userId: table.userId, staffId: null, requestId: 'contract.store-totals' };
const storeOf = (db: TenantDb): RecordStore =>
  createRecordStore({
    db,
    schema: sampleSchema(),
    policy: systemPolicy(),
    actor,
    now: () => new Date(table.now),
  });

/** The first issue of the ValidationError `fn` throws, as `{ path, code }`; else what happened. */
async function issueOf(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ValidationError) return { path: e.issues[0]?.path, code: e.issues[0]?.code };
    return e;
  }
  return 'no error was thrown';
}

/** Writes the rows with `insertRawRecord`, with ids that ascend in the order given. */
async function insertInOrder(
  db: TenantDb,
  type: RecordTypeDef,
  rows: { values: object; createdAt?: string; deletedAt?: string }[],
) {
  const ids = rows.map(() => newId()).sort();
  for (const [i, { values, ...system }] of rows.entries()) {
    await insertRawRecord(db, type.id, valuesById(type, values), {
      ...system,
      id: ids[i] as string,
    });
  }
}

/** A query on `type` written with `$<key>` field names. */
const on = (type: RecordTypeDef, q: object): TotalsQuery =>
  ({ typeId: type.id, ...withIds(type, q) }) as TotalsQuery;
const one = (...values: unknown[]) => ({ groups: [{ key: null, values }], truncated: false });
const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });

describe.each(STORAGES)('store totals on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  let type: RecordTypeDef;
  let empty: RecordTypeDef;

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    empty = sampleType(storage === 'json' ? 'table' : 'json');
    const rows = table.rows.map(({ deleted, createdAt, values }) => ({
      values,
      createdAt,
      ...(deleted ? { deletedAt: createdAt } : {}),
    }));
    await insertInOrder(db, type, rows);
    store = storeOf(db);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each(table.totals)('$name ($clause)', async (c) => {
    const q = on(type, c.query);
    if ('error' in c.expected) {
      expect(await issueOf(() => store.totals(q))).toMatchObject({ code: c.expected.error });
    } else {
      expect(await store.totals(q)).toEqual(c.expected);
    }
  });

  it('a type without rows: one group of zeros, or no group at all (§6.7)', async () => {
    const measures = [
      { fn: 'count' },
      { fn: 'sum', field: '$number' },
      { fn: 'avg', field: '$number' },
      { fn: 'sum', field: '$money' },
      { fn: 'avg', field: '$money' },
    ];
    expect(await store.totals(on(empty, { measures }))).toEqual(one(0, 0, null, [], []));
    const grouped = on(empty, { groupBy: { field: '$choice' }, measures });
    expect(await store.totals(grouped)).toEqual({ groups: [], truncated: false });
  });

  it('a reference is groupable; rows without a value form the null group (§6.7)', async () => {
    const byRef = on(type, { groupBy: { field: '$reference' }, measures: [{ fn: 'count' }] });
    expect(await store.totals(byRef)).toEqual(one(7));
  });

  it('takes 1 to 10 measures of a known function (§6.7)', async () => {
    const ten = Array.from({ length: 10 }, () => ({ fn: 'count' }));
    expect(await store.totals(on(type, { measures: ten }))).toEqual(one(...ten.map(() => 7)));
    const refused = [[], [...ten, { fn: 'count' }], [{ fn: 'max', field: '$number' }]];
    for (const measures of refused) {
      expect(await issueOf(() => store.totals(on(type, { measures })))).toEqual({
        path: 'measures',
        code: 'invalid_measures',
      });
    }
  });

  it('refuses sum and avg on a field that is not a number or money (§6.7, §2.1)', async () => {
    for (const [fn, field] of [
      ['avg', '$date'],
      ['sum', '$boolean'],
      ['avg', '$choice'],
    ]) {
      const q = on(type, { measures: [{ fn, field }] });
      expect(await issueOf(() => store.totals(q))).toEqual({
        path: 'measures',
        code: 'not_totalable',
      });
    }
  });

  it('refuses a group field that is unknown or not groupable (§6.7, §2.1, §2.5)', async () => {
    const groups: [object, string][] = [
      [{ field: 'nope' }, 'unknown_field'],
      [{ field: 'id' }, 'not_groupable'],
      [{ field: '$long_text' }, 'not_groupable'],
      [{ field: '$money' }, 'not_groupable'],
      [{ field: '$text', period: 'month' }, 'not_groupable'],
    ];
    for (const [groupBy, code] of groups) {
      const q = on(type, { groupBy, measures: [{ fn: 'count' }] });
      expect(await issueOf(() => store.totals(q)), JSON.stringify(groupBy)).toEqual({
        path: 'groupBy',
        code,
      });
    }
  });

  it('a filter error is a ValidationError at path filter (§6.2, §6.7)', async () => {
    const filter = { v: 1, root: { op: 'eq', left: { field: '$number' }, right: { value: 'x' } } };
    const q = on(type, { filter, measures: [{ fn: 'count' }] });
    expect(await issueOf(() => store.totals(q))).toEqual({ path: 'filter', code: 'type_mismatch' });
  });

  it('a type that is not in the schema is NotFoundError (§6.1)', async () => {
    const q = { typeId: newId(), measures: [{ fn: 'count' as const }] };
    await expect(store.totals(q)).rejects.toBeInstanceOf(NotFoundError);
  });
});

// Rows at the edges of rounding and of UTC periods; `$date_time` keys are UTC days.
const EDGE_ROWS = [
  { money: eur(1), date_time: '2026-01-04T23:30:00.000Z' }, // a Sunday in UTC
  { money: eur(2), date_time: '2026-01-05T00:00:00.000Z' }, // the Monday after
  { money: usd(-1), date_time: '2025-12-31T23:59:59.999Z' },
  { money: usd(-2), date: '2024-02-29', number: 0 },
];

describe.each(STORAGES)('totals at the edges on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  let type: RecordTypeDef;
  const count = (groupBy: object) =>
    store.totals(on(type, { groupBy, measures: [{ fn: 'count' }] }));
  const groups = (...pairs: [unknown, number][]) => ({
    groups: pairs.map(([key, n]) => ({ key, values: [n] })),
    truncated: false,
  });

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    await insertInOrder(
      db,
      type,
      EDGE_ROWS.map((values) => ({ values })),
    );
    store = storeOf(db);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a money average is rounded half away from zero, per currency (§6.7, R43)', async () => {
    const measures = [
      { fn: 'sum', field: '$money' },
      { fn: 'avg', field: '$money' },
    ];
    const want = one([eur(3), usd(-3)], [eur(2), usd(-2)]);
    expect(await store.totals(on(type, { measures }))).toEqual(want);
  });

  it('zero is a value: counted by sum and avg (§6.7)', async () => {
    const measures = [
      { fn: 'sum', field: '$number' },
      { fn: 'avg', field: '$number' },
    ];
    expect(await store.totals(on(type, { measures }))).toEqual(one(0, 0));
  });

  it('periods of a date-time are UTC days, weeks from Monday, quarters, years (§6.7, R43)', async () => {
    const field = '$date_time';
    expect(await count({ field, period: 'day' })).toEqual(
      groups(['2025-12-31', 1], ['2026-01-04', 1], ['2026-01-05', 1], [null, 1]),
    );
    expect(await count({ field, period: 'week' })).toEqual(
      groups(['2025-12-29', 2], ['2026-01-05', 1], [null, 1]),
    );
    expect(await count({ field, period: 'month' })).toEqual(
      groups(['2025-12-01', 1], ['2026-01-01', 2], [null, 1]),
    );
    expect(await count({ field, period: 'quarter' })).toEqual(
      groups(['2025-10-01', 1], ['2026-01-01', 2], [null, 1]),
    );
    expect(await count({ field, period: 'year' })).toEqual(
      groups(['2025-01-01', 1], ['2026-01-01', 2], [null, 1]),
    );
  });

  it('periods of a date: a leap day falls in its week, month, quarter and year (§6.7)', async () => {
    const field = '$date';
    const periods = { day: '2024-02-29', week: '2024-02-26', month: '2024-02-01' };
    for (const [period, key] of Object.entries({
      ...periods,
      quarter: '2024-01-01',
      year: '2024-01-01',
    })) {
      expect(await count({ field, period }), period).toEqual(groups([key, 1], [null, 3]));
    }
  });
});

describe.each(STORAGES)('the group limit on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  let type: RecordTypeDef;

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    const ids = Array.from({ length: TOTALS_GROUPS_MAX + 1 }, () => newId());
    for (let i = 0; i < ids.length; i += 25) {
      const batch = ids.slice(i, i + 25).map((id, j) => {
        const values = valuesById(type, { number: TOTALS_GROUPS_MAX - (i + j) });
        return insertRawRecord(db, type.id, values, { id });
      });
      await Promise.all(batch);
    }
    store = storeOf(db);
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('returns the first 1000 groups in key order and says it truncated (§6.7)', async () => {
    const q = on(type, { groupBy: { field: '$number' }, measures: [{ fn: 'count' }] });
    const { groups, truncated } = await store.totals(q);
    expect(truncated).toBe(true);
    expect(groups).toEqual(
      Array.from({ length: TOTALS_GROUPS_MAX }, (_, key) => ({ key, values: [1] })),
    );
  });

  it('is not truncated at exactly 1000 groups (§6.7)', async () => {
    const root = { op: 'lt', left: { field: '$number' }, right: { value: TOTALS_GROUPS_MAX } };
    const q = on(type, {
      filter: { v: 1, root },
      groupBy: { field: '$number' },
      measures: [{ fn: 'count' }],
    });
    const { groups, truncated } = await store.totals(q);
    expect([groups.length, truncated]).toEqual([TOTALS_GROUPS_MAX, false]);
  });
});
