// Grouped totals on the parallel plan with another tenant's rows in the same table (TK3.1, the
// non-blocking notes of autobuild/merge-checks/TK3.md; step T12DS03d). Tenants A and B each hold a
// few hundred records of the same sample type in the same shared table, B's with other values and
// counts. One read transaction of A forces the planner to a parallel plan (settings local to the
// transaction), runs `EXPLAIN (ANALYZE)` of the very statement `totals` builds, asserts that
// workers were launched, and runs the statement; its groups and sums must be those computed in
// JavaScript from A's rows only. The planner's counts of the tables are taken again once the rows
// are there, so that it never takes the tables for empty. The leader reads no rows itself: on
// tables this small it is often done before a worker starts, and rows that only a worker would
// have shown stay unseen. The server has one pool of workers for all its sessions, so a file that
// runs beside this one may hold every one of them: the total is asked again until a worker was
// free, each answer must be right, and the test fails when none ever was. The statement that
// answers cannot say itself which workers it had: it is explained before and after, and both must
// have had one. Workers get `app.tenant_id` and the row-level security of the table with the rest
// of the leader's settings; this keeps that from changing unseen.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema, testRecordTable } from '../src/testing.ts';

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

interface PlanNode {
  'Workers Planned'?: number;
  'Workers Launched'?: number;
  Plans?: PlanNode[];
}
/** The highest `key` of any node of a plan from `EXPLAIN (ANALYZE)`. */
const highest = (node: PlanNode, key: 'Workers Planned' | 'Workers Launched'): number =>
  Math.max(node[key] ?? 0, ...(node.Plans ?? []).map((n) => highest(n, key)));

interface Workers {
  planned: number;
  launched: number;
}
/** How often, and how many milliseconds apart, a total is asked while no worker is free: 30 s. */
const TRIES = 120;
const PAUSE = 250;

/**
 * A test-only handle on `db`: its read transaction forces the planner to parallel plans with
 * settings local to that transaction, and for the statement of a `totals` call (the one that
 * starts with `with p as`) runs `EXPLAIN (ANALYZE)` of it before and after the statement itself in
 * the same transaction, and notes the fewest workers the two planned and launched.
 */
function forcingParallel(db: TenantDb, workers: Workers[]): TenantDb {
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
                `set_config('seq_page_cost', '0', true), ` +
                `set_config('parallel_leader_participation', 'off', true)`,
            );
            const explained = async (): Promise<Workers> => {
              const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
                `explain (analyze, format json) ${text}`,
                params,
              );
              const plan = row?.['QUERY PLAN'][0]?.Plan;
              if (!plan) throw new Error('no plan');
              return {
                planned: highest(plan, 'Workers Planned'),
                launched: highest(plan, 'Workers Launched'),
              };
            };
            const before = await explained();
            const answer = await tx.query(text, params);
            const after = await explained();
            workers.push({
              planned: Math.min(before.planned, after.planned),
              launched: Math.min(before.launched, after.launched),
            });
            return answer;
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
      // Other files fill and empty these tables too. Counted while empty, a table has "no rows" for
      // the planner: every plan costs nothing, and the one without workers is taken. From here on
      // each count finds the rows above.
      await withConn('migrator', 'tenant', (c) =>
        c.query(`analyze ${testRecordTable()}, tenant.rt_sample`),
      );
    }, 60_000);
    afterAll(async () => {
      await Promise.all([a, b].map((t) => (t ? purgeTenant(t.tenantId) : undefined)));
    });

    /**
     * The totals of A through the forced parallel plan, handed to `check` at every try, until a
     * worker took part. Never without one: then it fails and says so.
     */
    async function parallelTotals(
      q: TotalsQuery,
      check: (result: Awaited<ReturnType<RecordStore['totals']>>) => void,
    ): Promise<void> {
      for (let tries = 1; tries <= TRIES; tries += 1) {
        const workers: Workers[] = [];
        const store = createRecordStore({
          db: forcingParallel(dbA, workers),
          schema: sampleSchema(),
          policy: systemPolicy(),
          actor,
        });
        check(await store.totals(q));
        expect(workers).toHaveLength(1);
        const [{ planned, launched }] = workers as [Workers];
        // A plan without workers is no matter of a busy server: waiting would not help.
        expect(planned, 'workers planned').toBeGreaterThanOrEqual(1);
        if (launched >= 1) return;
        await new Promise((resolve) => setTimeout(resolve, PAUSE));
      }
      throw new Error(`no parallel worker free after ${TRIES} tries`);
    }

    const groupsOf = (result: Awaited<ReturnType<RecordStore['totals']>>) =>
      new Map(result.groups.map((g) => [g.key, g.values]));

    it('keeps the other tenant out of a total by choice that runs with parallel workers', async () => {
      const want = sumBy(
        rowsA,
        (r) => r.choice,
        (r) => r.number,
      );
      await parallelTotals(
        { typeId: type.id, groupBy: { field: idOf(type, 'choice') }, measures },
        (result) => {
          expect(result.truncated).toBe(false);
          expect(groupsOf(result)).toEqual(
            new Map([...want].map(([k, g]) => [k, [g.count, g.sum]])),
          );
        },
      );
      // B's rows exist and differ: counted as A's, the totals would not be these.
      const own = [...want.values()].reduce((n, g) => n + g.count, 0);
      expect(own).toBe(rowsA.length);
      expect(rowsB.length).not.toBe(rowsA.length);
    }, 60_000);

    it('keeps the other tenant out of a total by month that runs with parallel workers', async () => {
      const want = sumBy(
        rowsA,
        (r) => (r.date === null ? null : `${r.date.slice(0, 7)}-01`),
        (r) => r.number,
      );
      await parallelTotals(
        { typeId: type.id, groupBy: { field: idOf(type, 'date'), period: 'month' }, measures },
        (result) => {
          expect(groupsOf(result)).toEqual(
            new Map([...want].map(([k, g]) => [k, [g.count, g.sum]])),
          );
          // None of B's months (2023) is among the groups.
          expect(
            result.groups.some((g) => typeof g.key === 'string' && g.key.startsWith('2023')),
          ).toBe(false);
        },
      );
    }, 60_000);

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
