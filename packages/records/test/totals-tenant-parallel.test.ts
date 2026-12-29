// Grouped totals on the parallel plan with another tenant's rows in the same table (TK3.1, the
// non-blocking notes of autobuild/merge-checks/TK3.md; step T12DS03d). Tenants A and B each hold a
// few hundred records of the same sample type in the same shared table, B's with other values and
// counts. One read transaction of A forces the planner to a parallel plan (settings local to the
// transaction), runs `EXPLAIN (ANALYZE)` of the very statement `totals` builds, asserts that the
// plan reads the table with workers, and runs the statement; its groups and sums must be those
// computed in JavaScript from A's rows only, and one of the answers must have had workers. The
// leader reads no rows itself: on tables this small it is often done before a worker starts, and
// rows that only a worker would have shown stay unseen. The statement that answers cannot say
// itself which workers it had: it is explained before and after, and both must have had one.
// Workers get `app.tenant_id` and the row-level security of the table with the rest of the
// leader's settings; this keeps that from changing unseen.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, recordTablesOf, sampleSchema } from '../src/testing.ts';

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
  'Relation Name'?: string;
  'Parallel Aware'?: boolean;
  'Workers Planned'?: number;
  'Workers Launched'?: number;
  Plans?: PlanNode[];
}
const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];
/** The most workers of any node of a plan: asked for (`Planned`) or had (`Launched`). */
const workers = (nodes: PlanNode[], what: 'Planned' | 'Launched'): number =>
  Math.max(0, ...nodes.map((n) => n[`Workers ${what}`] ?? 0));

/**
 * A test-only handle on `db`: its read transaction forces the planner to parallel plans with
 * settings local to that transaction, and for the statement of a `totals` call (the one that
 * starts with `with p as`) runs `EXPLAIN (ANALYZE)` of it before and after the statement itself in
 * the same transaction and notes the nodes of the two plans, so the store gets the rows of the
 * statement that was explained. Only a row costs anything, so that workers pay off as soon as the
 * planner expects rows at all; that it does is what the `analyze` of `beforeAll` sees to.
 */
function forcingParallel(db: TenantDb, plans: PlanNode[][]): TenantDb {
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
                `set_config('cpu_tuple_cost', '100', true), ` +
                `set_config('parallel_leader_participation', 'off', true)`,
            );
            const explain = async () => {
              const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
                `explain (analyze, format json) ${text}`,
                params,
              );
              const [plan] = row?.['QUERY PLAN'] ?? [];
              if (!plan) throw new Error('no plan');
              plans.push(nodesOf(plan.Plan));
            };
            await explain();
            const answer = await tx.query(text, params);
            await explain();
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
    let table: string;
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
      // Other test files fill and empty the table: statistics taken while it was empty make the
      // planner expect no rows, and then no setting makes it ask for workers.
      table = type.table ? `tenant.${type.table}` : (await recordTablesOf(dbA)).records;
      await withConn('migrator', 'tenant', (c) => c.query(`analyze ${table}`));
    }, 60_000);
    afterAll(async () => {
      await Promise.all([a, b].map((t) => (t ? purgeTenant(t.tenantId) : undefined)));
    });

    type Result = Awaited<ReturnType<RecordStore['totals']>>;
    const groupsOf = (result: Result) => new Map(result.groups.map((g) => [g.key, g.values]));

    /**
     * The totals of A through the forced parallel plan, until an answer had workers: they come from
     * the server-wide pool, which other test files may hold whole for a moment. Every answer goes
     * through `check`, and every plan must ask for workers on the table of the records.
     */
    async function parallelTotals(q: TotalsQuery, check: (result: Result) => void) {
      await pollUntil(async () => {
        const plans: PlanNode[][] = [];
        const store: RecordStore = createRecordStore({
          db: forcingParallel(dbA, plans),
          schema: sampleSchema(),
          policy: systemPolicy(),
          actor,
        });
        check(await store.totals(q));
        // The plan before the answer and the plan after it.
        expect(plans).toHaveLength(2);
        for (const nodes of plans) {
          // The table itself, or the one of its parts that holds A's rows.
          const scans = nodes.filter(
            (n) => `tenant.${n['Relation Name']}`.replace(/_p\d+$/, '') === table,
          );
          expect(scans.map((n) => n['Parallel Aware'])).toEqual([true]);
          expect(workers(nodes, 'Planned')).toBeGreaterThanOrEqual(1);
        }
        return plans.every((nodes) => workers(nodes, 'Launched') >= 1);
      }, 30_000);
    }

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
          const keys = result.groups.map((g) => String(g.key));
          expect(keys.some((k) => k.startsWith('2023'))).toBe(false);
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
