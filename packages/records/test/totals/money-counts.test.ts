// T14ES09: `moneyCounts` (docs/contracts/records.md §6.7, design part-14 D9). With the option each
// per-currency money entry also carries `count` (rows with a value in that currency) and, for an
// average, `sum` (their exact sum), so server code can convert an average exactly; without it the
// result is what it was. The totals memory never gives a total kept without the counts to a query
// with them, or the reverse. Both storage settings.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  createTotalsMemory,
  type MoneyTotal,
  type RecordStore,
  type TotalsQuery,
  type TotalsResult,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import { byId, idOf, STORAGES, sampleType } from './support.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.money-counts' };

const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });
/** A money entry with its counts: `count` rows, and for an average their exact `sum`. */
const entry = (currency: string, amount: number, count: number, sum?: number): MoneyTotal => ({
  currency,
  amount,
  count,
  ...(sum !== undefined ? { sum } : {}),
});

const ROWS: Record<string, unknown>[] = [
  { choice: 'todo', money: eur(1), number: 1, date: '2026-01-05' },
  { choice: 'todo', money: eur(2), number: 2, date: '2026-01-20' },
  { choice: 'todo', money: usd(10), date: '2026-02-01' },
  { choice: 'todo', number: 4, date: '2026-01-10' },
  { choice: 'done', money: eur(5), date: '2026-02-03' },
  { choice: 'done', money: usd(-3) },
  { choice: 'done', money: usd(-4), number: 3 },
  { money: eur(7) },
];

/** The result with every `count` and `sum` of a money entry taken out. */
function withoutCounts(result: TotalsResult): TotalsResult {
  return {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      values: g.values.map((v) =>
        Array.isArray(v) ? v.map((e) => ({ currency: e.currency, amount: e.amount })) : v,
      ),
    })),
  };
}

/** True when no money entry of `result` has a `count` or a `sum` member. */
const noCounts = (result: TotalsResult): boolean =>
  result.groups.every((g) =>
    g.values.every((v) => !Array.isArray(v) || v.every((e) => !('count' in e) && !('sum' in e))),
  );

describe.each(STORAGES)('moneyCounts on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;
  const type = sampleType(storage);
  const f = (key: string) => idOf(type, key);
  const measures = [
    { fn: 'count' },
    { fn: 'sum', field: f('money') },
    { fn: 'avg', field: f('money') },
    { fn: 'avg', field: f('number') },
  ] as TotalsQuery['measures'];

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const values of ROWS) await insertRawRecord(db, type.id, byId(type, values));
    // A deleted row is in no count.
    await insertRawRecord(db, type.id, byId(type, { choice: 'todo', money: eur(1000) }), {
      deletedAt: new Date().toISOString(),
    });
    store = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('gives count and, for avg, the exact sum per currency in each group', async () => {
    const q: TotalsQuery = { typeId: type.id, groupBy: { field: f('choice') }, measures };
    const result = await store.totals({ ...q, moneyCounts: true });
    expect(result).toEqual({
      groups: [
        {
          key: 'todo',
          values: [
            4,
            [entry('EUR', 3, 2), entry('USD', 10, 1)],
            // EUR: 3 / 2 = 1.5 is rounded to 2, and 2 × 2 = 4 is not the exact sum 3.
            [entry('EUR', 2, 2, 3), entry('USD', 10, 1, 10)],
            // A number average carries no counts.
            7 / 3,
          ],
        },
        {
          key: 'done',
          values: [
            3,
            [entry('EUR', 5, 1), entry('USD', -7, 2)],
            // USD: -3.5 is rounded half away from zero to -4; the exact sum is -7.
            [entry('EUR', 5, 1, 5), entry('USD', -4, 2, -7)],
            3,
          ],
        },
        { key: null, values: [1, [entry('EUR', 7, 1)], [entry('EUR', 7, 1, 7)], null] },
      ],
      truncated: false,
    });
    // Without the option: the same result without the counts, and no entry has them.
    const plain = await store.totals(q);
    expect(noCounts(plain)).toBe(true);
    expect(plain).toEqual(withoutCounts(result));
    expect(plain.groups[0]?.values[2]).toEqual([eur(2), usd(10)]);
  });

  it('gives the counts without groupBy, with a capped count beside them', async () => {
    const q: TotalsQuery = { typeId: type.id, measures };
    const result = await store.totals({ ...q, moneyCounts: true });
    expect(result).toEqual({
      groups: [
        {
          key: null,
          values: [
            8,
            [entry('EUR', 15, 4), entry('USD', 3, 3)],
            // EUR: 15 / 4 = 3.75 is rounded to 4, and 4 × 4 = 16 is not the exact sum 15.
            [entry('EUR', 4, 4, 15), entry('USD', 1, 3, 3)],
            10 / 4,
          ],
        },
      ],
      truncated: false,
    });
    const plain = await store.totals(q);
    expect(noCounts(plain)).toBe(true);
    expect(plain).toEqual(withoutCounts(result));
    // `moneyCounts: false` is the option absent.
    expect(await store.totals({ ...q, moneyCounts: false })).toEqual(plain);
  });

  it('counts per currency in groups by a month, with a filter', async () => {
    const q: TotalsQuery = {
      typeId: type.id,
      filter: { v: 1, root: { op: 'eq', left: { field: f('choice') }, right: { value: 'todo' } } },
      groupBy: { field: f('date'), period: 'month' },
      measures: [
        { fn: 'sum', field: f('money') },
        { fn: 'avg', field: f('money') },
      ],
    };
    const result = await store.totals({ ...q, moneyCounts: true });
    expect(result).toEqual({
      groups: [
        { key: '2026-01-01', values: [[entry('EUR', 3, 2)], [entry('EUR', 2, 2, 3)]] },
        { key: '2026-02-01', values: [[entry('USD', 10, 1)], [entry('USD', 10, 1, 10)]] },
      ],
      truncated: false,
    });
    const plain = await store.totals(q);
    expect(noCounts(plain)).toBe(true);
    expect(plain).toEqual(withoutCounts(result));
  });

  it('gives the counts of each pair with thenBy as without it', async () => {
    const q: TotalsQuery = {
      typeId: type.id,
      groupBy: { field: f('choice') },
      thenBy: { field: f('date'), period: 'month' },
      measures: [{ fn: 'count' }, { fn: 'avg', field: f('money') }],
    };
    const result = await store.totals({ ...q, moneyCounts: true });
    expect(result).toEqual({
      groups: [
        { key: 'todo', key2: '2026-01-01', values: [3, [entry('EUR', 2, 2, 3)]] },
        { key: 'todo', key2: '2026-02-01', values: [1, [entry('USD', 10, 1, 10)]] },
        { key: 'done', key2: '2026-02-01', values: [1, [entry('EUR', 5, 1, 5)]] },
        { key: 'done', key2: null, values: [2, [entry('USD', -4, 2, -7)]] },
        { key: null, key2: null, values: [1, [entry('EUR', 7, 1, 7)]] },
      ],
      truncated: false,
    });
    const plain = await store.totals(q);
    expect(noCounts(plain)).toBe(true);
    expect(plain).toEqual(withoutCounts(result));
  });

  it('refuses a hidden money field with moneyCounts as without it', async () => {
    const hidden: AccessPolicy = {
      ...systemPolicy(),
      types: { [type.id]: { ...systemPolicy().all, hidden: [f('money')] } },
    };
    const reader = createRecordStore({ db, schema: sampleSchema(), policy: hidden, actor });
    const q: TotalsQuery = {
      typeId: type.id,
      measures: [{ fn: 'sum', field: f('money') }],
      moneyCounts: true,
    };
    const error = await reader.totals(q).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).issues).toEqual([
      { path: 'measures', code: 'unknown_field' },
    ]);
  });

  it('never gives a total kept without the counts to a query with them, nor the reverse', async () => {
    const q: TotalsQuery = {
      typeId: type.id,
      groupBy: { field: f('choice') },
      measures: [{ fn: 'avg', field: f('money') }],
    };
    const storeWith = (memory: ReturnType<typeof createTotalsMemory>) =>
      createRecordStore({
        db,
        schema: sampleSchema(),
        policy: systemPolicy(),
        actor,
        totals: { memory, head: () => 1n, version: 1 },
      });

    // Kept without the counts first: the query with them computes its own total.
    const first = createTotalsMemory();
    const a = storeWith(first);
    const plain = await a.totals(q);
    expect(noCounts(plain)).toBe(true);
    expect(first.size).toBe(1);
    const counted = await a.totals({ ...q, moneyCounts: true });
    expect(counted.groups[0]?.values[0]).toEqual([entry('EUR', 2, 2, 3), entry('USD', 10, 1, 10)]);
    expect(first.size).toBe(2);
    // Each is given again from memory to an equal query.
    expect(await a.totals(q)).toEqual(plain);
    expect(await a.totals({ ...q, moneyCounts: true })).toEqual(counted);
    expect(first.size).toBe(2);

    // Kept with the counts first: the query without them gets none.
    const second = createTotalsMemory();
    const b = storeWith(second);
    expect(await b.totals({ ...q, moneyCounts: true })).toEqual(counted);
    const after = await b.totals(q);
    expect(noCounts(after)).toBe(true);
    expect(after).toEqual(plain);
    expect(second.size).toBe(2);
  });
});
