// Grouped totals on the parallel plan with another tenant's rows in the same table (TK3.1, the
// non-blocking notes of autobuild/merge-checks/TK3.md; step T12DS03d). Tenants A and B each hold a
// few hundred records of the same sample type in the same shared table, B's with other values and
// counts. One read transaction of A forces the planner to a parallel plan (settings local to the
// transaction), runs `EXPLAIN (ANALYZE)` of the very statement `totals` builds, asserts that
// workers were launched, and runs the statement; its groups and sums must be those computed in
// JavaScript from A's rows only. Workers get `app.tenant_id` and the row-level security of the
// table with the rest of the leader's settings; this keeps that from changing unseen.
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
const actor = { userId: newId(), staffId: null, requestId: 'test.totals-tenant-parallel' };
const CHOICES = ['todo', 'doing', 'done'];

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

interface Row {
  choice: string | null;
  date: string | null;
  number: number | null;
}

/** A's rows: three choices, every month of 2024, a missing choice, date and number now and then. */
function rowsOfA(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    choice: i % 11 === 0 ? null : (CHOICES[i % 3] as string),
    date:
      i % 13 === 0
        ? null
        : `2024-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
    number: i % 7 === 0 ? null : (i % 9) + 1,
  }));
}
/** B's rows: other counts, other values, a choice and months A has none of, and big numbers. */
function rowsOfB(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    choice: i % 5 === 0 ? 'done' : 'todo',
    date: `2023-${String((i % 12) + 1).padStart(2, '0')}-15`,
    number: 1000 + i,
  }));
}

async function insertAll(
  db: TenantDb,
  type: RecordTypeDef,
  rows: Row[],
  chunk = 10,
): Promise<void> {
  for (let start = 0; start < rows.length; start += chunk) {
    await Promise.all(
      rows.slice(start, start + chunk).map((r) => {
        const values: Record<string, unknown> = {};
        if (r.choice !== null) values.choice = r.choice;
        if (r.date !== null) values.date = r.date;
        if (r.number !== null) values.number = r.number;
        return insertRawRecord(db, type.id, byId(type, values));
      }),
    );
  }
}

/** The highest `Workers Launched` of any node of a JSON plan from `EXPLAIN (ANALYZE)`. */
function launchedWorkers(node: unknown): number {
  if (typeof node !== 'object' || node === null) return 0;
  const n = node as { 'Workers Launched'?: number; Plans?: unknown[]; Plan?: unknown };
  const children = [...(n.Plans ?? []), ...(n.Plan ? [n.Plan] : [])];
  return Math.max(n['Workers Launched'] ?? 0, ...children.map(launchedWorkers));
}

/**
 * A test-only handle on `db`: its read transaction forces the planner to parallel plans with
 * settings local to that transaction, and for the statement of a `totals` call (the one that
 * starts with `with p as`) first runs `EXPLAIN (ANALYZE)` of it in the same transaction and
 * notes the workers it launched, then runs the statement itself, so the store gets the rows of
 * the statement that was explained.
 */
function forcingParallel(db: TenantDb, launched: number[]): TenantDb {
  return {
    ...db,
    tenantId: db.tenantId,
    read: (fn) =>
      db.read((tx) =>
        fn({
          ...tx,
          query: async (text: string, params?: unknown[]) => {
            if (!text.startsWith('with p as')) return tx.query(text, params);
            // After `readSettings` of `totals` (which sets the tuple cost to 0.01): the test
            // table is small and sparse, so the planner would use an index or one process.
            await tx.query(
              `select set_config('enable_indexscan', 'off', true), ` +
                `set_config('enable_bitmapscan', 'off', true), ` +
                `set_config('min_parallel_table_scan_size', '0', true), ` +
                `set_config('parallel_setup_cost', '0', true), ` +
                `set_config('parallel_tuple_cost', '0', true), ` +
                `set_config('seq_page_cost', '0', true)`,
            );
            const [plan] = await tx.query<{ 'QUERY PLAN': unknown }>(
              `explain (analyze, format json) ${text}`,
              params,
            );
            launched.push(launchedWorkers(((plan?.['QUERY PLAN'] ?? []) as unknown[])[0]));
            return tx.query(text, params);
          },
        } as typeof tx),
      ),
  };
}

const sumBy = <T>(items: T[], key: (t: T) => string | null, value: (t: T) => number | null) => {
  const out = new Map<string | null, { count: number; sum: number }>();
  for (const item of items) {
    const k = key(item);
    const g = out.get(k) ?? { count: 0, sum: 0 };
    g.count += 1;
    g.sum += value(item) ?? 0;
    out.set(k, g);
  }
  return out;
};

describe.each(STORAGES)(
  'totals on the parallel plan beside another tenant, %s storage',
  (storage) => {
    let a: TestTenant;
    let b: TestTenant;
    let dbA: TenantDb;
    let dbB: TenantDb;
    const type = sampleType(storage);
    const rowsA = rowsOfA(240);
    const rowsB = rowsOfB(310);
    const measures = [
      { fn: 'count' },
      { fn: 'sum', field: idOf(type, 'number') },
    ] as TotalsQuery['measures'];

    beforeAll(async () => {
      a = await createTestTenant();
      b = await createTestTenant();
      dbA = getTenantDb(a.tenantId);
      dbB = getTenantDb(b.tenantId);
      await insertAll(dbA, type, rowsA);
      await insertAll(dbB, type, rowsB);
    }, 60_000);
    afterAll(async () => {
      await Promise.all([a, b].map((t) => (t ? purgeTenant(t.tenantId) : undefined)));
    });

    /** The totals of A through the forced parallel plan; one more try when no worker started. */
    async function parallelTotals(q: TotalsQuery) {
      const launched: number[] = [];
      const store: RecordStore = createRecordStore({
        db: forcingParallel(dbA, launched),
        schema: sampleSchema(),
        policy: systemPolicy(),
        actor,
      });
      let result = await store.totals(q);
      // The workers come from the server-wide pool, which can be busy while other files run.
      if (Math.max(...launched) < 1) result = await store.totals(q);
      return { result, launched };
    }

    const groupsOf = (result: Awaited<ReturnType<RecordStore['totals']>>) =>
      new Map(result.groups.map((g) => [g.key, g.values]));

    it('keeps the other tenant out of a total by choice that runs with parallel workers', async () => {
      const { result, launched } = await parallelTotals({
        typeId: type.id,
        groupBy: { field: idOf(type, 'choice') },
        measures,
      });
      expect(Math.max(...launched)).toBeGreaterThanOrEqual(1);
      const want = sumBy(
        rowsA,
        (r) => r.choice,
        (r) => r.number,
      );
      expect(result.truncated).toBe(false);
      expect(groupsOf(result)).toEqual(new Map([...want].map(([k, g]) => [k, [g.count, g.sum]])));
      // B's rows exist and differ: counted as A's, the totals would not be these.
      const own = [...want.values()].reduce((n, g) => n + g.count, 0);
      expect(own).toBe(rowsA.length);
      expect(rowsB.length).not.toBe(rowsA.length);
    });

    it('keeps the other tenant out of a total by month that runs with parallel workers', async () => {
      const { result, launched } = await parallelTotals({
        typeId: type.id,
        groupBy: { field: idOf(type, 'date'), period: 'month' },
        measures,
      });
      expect(Math.max(...launched)).toBeGreaterThanOrEqual(1);
      const want = sumBy(
        rowsA,
        (r) => (r.date === null ? null : `${r.date.slice(0, 7)}-01`),
        (r) => r.number,
      );
      expect(groupsOf(result)).toEqual(new Map([...want].map(([k, g]) => [k, [g.count, g.sum]])));
      // None of B's months (2023) is among the groups.
      expect(result.groups.some((g) => typeof g.key === 'string' && g.key.startsWith('2023'))).toBe(
        false,
      );
    });

    it("totals the other tenant's own rows with its own handle", async () => {
      const result = await createRecordStore({
        db: dbB,
        schema: sampleSchema(),
        policy: systemPolicy(),
        actor,
      }).totals({ typeId: type.id, groupBy: { field: idOf(type, 'choice') }, measures });
      const want = sumBy(
        rowsB,
        (r) => r.choice,
        (r) => r.number,
      );
      expect(groupsOf(result)).toEqual(new Map([...want].map(([k, g]) => [k, [g.count, g.sum]])));
    });
  },
);
