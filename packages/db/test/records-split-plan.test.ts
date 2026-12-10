// T02BS18a: every per-batch statement of the split engine (packages/db/src/records-split.ts)
// reaches the tenant's rows only by index lookups, so the cost of a batch does not grow with what
// is already copied. T02BS18 found the copy batch joining the CTE `batch` to `records_v2`: with no
// statistics for the CTE the planner picked a merge join that scanned and sorted the tenant's
// whole v2 part on every batch, and the split of a large tenant became quadratic.
//
// The tenant of this file is in the state of a late copy batch: PLAN_ROWS old records, most of
// them already in the split tables, every table analysed as autovacuum leaves it (the leaf
// partitions, not the partitioned parents). Each statement comes from the engine (`SPLIT_SQL`)
// and is explained as the migrator with the tenant set, inside a transaction that is rolled back.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Row, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { SPLIT_BATCH, SPLIT_SQL } from '../src/records-split.ts';
import { createTestTenant, purgeTenant, withConn } from '../src/testing.ts';

/** Old records of the tenant; at this size the old copy batch already planned its merge join. */
const PLAN_ROWS = 60_000;
/** Of them, already in the split tables (the state of a late batch). */
const COPIED = 54_000;
const F1 = newId();
const F2 = newId();
const TYPE = newId();

let t: TestTenant;
/** Every old record id, in id order. */
let ids: string[] = [];

type Query = (text: string, params?: unknown[]) => Promise<Row[]>;

/** Plain SQL as the migrator with the tenant set; committed with `commit`, else rolled back. */
async function asTenant<T>(fn: (q: Query) => Promise<T>, commit = false): Promise<T> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const result = await fn((text, params = []) => c.query(text, params));
      await c.query(commit ? 'commit' : 'rollback');
      return result;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

beforeAll(async () => {
  t = await createTestTenant();
  ids = Array.from({ length: PLAN_ROWS }, () => newId()).sort();
  const items = ids.map((id, i) => ({ id, n: i + 1 }));
  const cut = ids[COPIED - 1];
  await asTenant(async (q) => {
    for (let i = 0; i < items.length; i += 10_000) {
      const chunk = JSON.stringify(items.slice(i, i + 10_000));
      await q(
        `insert into tenant.records (tenant_id, id, type_id, data)
         select $1::uuid, x.id, $2::uuid, jsonb_build_object('n', x.n)
           from jsonb_to_recordset($3::jsonb) as x(id uuid, n int)`,
        [t.tenantId, TYPE, chunk],
      );
      await q(
        `insert into tenant.record_index (tenant_id, type_id, record_id, field_id, v_num)
         select $1::uuid, $2::uuid, x.id, k.field, x.n * k.m
           from jsonb_to_recordset($3::jsonb) as x(id uuid, n int)
          cross join (values ($4::uuid, 1), ($5::uuid, 2)) as k(field, m)`,
        [t.tenantId, TYPE, chunk, F1, F2],
      );
    }
    // What the earlier batches copied.
    await q(
      `insert into tenant.records_v2
         (tenant_id, id, type_id, owner_id, created_at, created_by, updated_at, updated_by,
          version, deleted_at, data, data_long)
       select r.tenant_id, r.id, r.type_id, r.owner_id, r.created_at, r.created_by, r.updated_at,
              r.updated_by, r.version, r.deleted_at, r.data, '{}'::jsonb
         from tenant.records r where r.tenant_id = $1::uuid and r.id <= $2::uuid`,
      [t.tenantId, cut],
    );
    await q(
      `insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, v_num)
       select i.tenant_id, i.type_id, i.record_id, i.field_id, i.v_num
         from tenant.record_index i where i.tenant_id = $1::uuid and i.record_id <= $2::uuid`,
      [t.tenantId, cut],
    );
  }, true);
  // Statistics as autovacuum leaves them: the plain tables and the tenant's leaf partitions.
  const leaves = await asTenant(async (q) => [
    ...(await q(
      `select tableoid::regclass::text as part from tenant.records_v2
                  where tenant_id = $1::uuid limit 1`,
      [t.tenantId],
    )),
    ...(await q(
      `select tableoid::regclass::text as part from tenant.record_index_v2
                  where tenant_id = $1::uuid limit 1`,
      [t.tenantId],
    )),
  ]);
  const parts = leaves.map((r) => String(r.part));
  expect(parts).toHaveLength(2);
  for (const part of parts) expect(part).toMatch(/^tenant_part\.record(s|_index)_v2_p\d+$/);
  await withConn('migrator', t.target, async (c) => {
    for (const table of ['tenant.records', 'tenant.record_index', ...parts]) {
      await c.query(`analyze ${table}`);
    }
  });
}, 120_000);

afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
}, 120_000);

// ---------- plans ----------

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  'Sort Key'?: string[];
  'Parent Relationship'?: string;
  Plans?: PlanNode[];
}

/**
 * The scans of a table (its leaf partitions included) in a plan, and the sorts whose input they
 * feed (a sort above a subplan or init plan does not sort that plan's rows).
 */
function scansOf(root: PlanNode, table: string): { scans: PlanNode[]; sorted: PlanNode[] } {
  const leaf = new RegExp(`^${table}(_p\\d+)?$`);
  const scans: PlanNode[] = [];
  const sorted: PlanNode[] = [];
  const walk = (node: PlanNode, sorts: PlanNode[]): void => {
    const own = /^(SubPlan|InitPlan)$/.test(node['Parent Relationship'] ?? '') ? [] : sorts;
    const here = node['Node Type'] === 'Sort' ? [...own, node] : own;
    if (node['Node Type'].endsWith('Scan') && leaf.test(node['Relation Name'] ?? '')) {
      scans.push(node);
      sorted.push(...here);
    }
    for (const child of node.Plans ?? []) walk(child, here);
  };
  walk(root, []);
  return { scans, sorted };
}

/** `explain (format json)` of an engine statement, as the migrator with the tenant set. */
async function planOf(sql: string, params: unknown[]): Promise<PlanNode> {
  const [row] = await asTenant((q) => q(`explain (format json) ${sql}`, params));
  const plan = (row as Row)['QUERY PLAN'] as [{ Plan: PlanNode }];
  return plan[0].Plan;
}

const describePlan = (node: PlanNode): string =>
  node['Node Type'] === 'Sort'
    ? `Sort by ${(node['Sort Key'] ?? []).join(', ')}`
    : `${node['Node Type']} on ${node['Relation Name'] ?? '?'}${
        node['Index Cond'] ? ` (${node['Index Cond']})` : ''
      }`;

/**
 * Every scan of `table` in the plan is an index lookup whose condition names the column `key` by
 * equality (one id of the batch, or the batch's ids as an array), with no sort of its rows unless
 * `sorted` allows one (the batch's own rows, put in id order); and the plan reaches the table at
 * all, so a plan without it does not pass.
 */
function expectLookups(plan: PlanNode, table: string, key: string, sorted = false): void {
  const found = scansOf(plan, table);
  const scans = found.scans;
  expect(scans.length, `a scan of ${table}`).toBeGreaterThan(0);
  const keyed = new RegExp(`\\b${key} = `);
  for (const scan of scans) {
    const shape = describePlan(scan);
    expect(['Index Scan', 'Index Only Scan'], shape).toContain(scan['Node Type']);
    expect(scan['Index Cond'] ?? '', shape).toMatch(keyed);
  }
  if (!sorted) expect(found.sorted.map(describePlan), `sorts of ${table}`).toEqual([]);
}

/** Every scan of `table` is an index scan of the tenant (a keyset range of the primary key is one). */
function expectIndexed(plan: PlanNode, table: string): void {
  const { scans } = scansOf(plan, table);
  expect(scans.length, `a scan of ${table}`).toBeGreaterThan(0);
  for (const scan of scans) {
    expect(['Index Scan', 'Index Only Scan'], describePlan(scan)).toContain(scan['Node Type']);
    expect(scan['Index Cond'] ?? '', describePlan(scan)).toMatch(/tenant_id = /);
  }
}

// ---------- the statements ----------

describe('the split engine reaches a large tenant only by index lookups', () => {
  /** The last id the earlier batches copied: the copy goes on after it. */
  const after = (): string => ids[COPIED - 1] as string;
  /** A batch of ids around the copied edge: some in v2, some not yet. */
  const batchIds = (): string[] => ids.slice(COPIED - SPLIT_BATCH / 2, COPIED + SPLIT_BATCH / 2);
  const batchKeys = (): string =>
    JSON.stringify(batchIds().map((id) => ({ type_id: TYPE, record_id: id })));

  it('the copy batch looks up the v2 row of each batch id', async () => {
    const plan = await planOf(SPLIT_SQL.COPY_AFTER, [t.tenantId, after()]);
    expectLookups(plan, 'records_v2', 'id');
    expectIndexed(plan, 'records');
  });

  it('the catch-up copy looks up its ids in both tables', async () => {
    const plan = await planOf(SPLIT_SQL.COPY_IDS, [t.tenantId, JSON.stringify(batchIds())]);
    expectLookups(plan, 'records_v2', 'id');
    // The batch's rows are locked in id order: a sort of at most the given ids.
    expectLookups(plan, 'records', 'id', true);
  });

  it('removing gone ids looks up its ids in both tables', async () => {
    const plan = await planOf(SPLIT_SQL.DELETE_GONE, [t.tenantId, JSON.stringify(batchIds())]);
    expectLookups(plan, 'records_v2', 'id');
    expectLookups(plan, 'records', 'id');
  });

  it('the index rows of a batch are looked up by record', async () => {
    const remove = await planOf(SPLIT_SQL.DELETE_INDEX, [t.tenantId, batchKeys()]);
    expectLookups(remove, 'record_index_v2', 'record_id');
    const fill = await planOf(SPLIT_SQL.COPY_INDEX, [t.tenantId, batchKeys()]);
    expectLookups(fill, 'record_index', 'record_id');
  });

  it('the check batch looks up the v2 row of each batch id', async () => {
    const plan = await planOf(SPLIT_SQL.CHECK_BATCH, [t.tenantId, after()]);
    expectLookups(plan, 'records_v2', 'id');
    expectIndexed(plan, 'records');
  });

  it('the read before a batch takes the next id from the primary key', async () => {
    for (const at of [null, after(), ids[PLAN_ROWS - 2] as string]) {
      expectIndexed(await planOf(SPLIT_SQL.MORE_AFTER, [t.tenantId, at]), 'records');
    }
  });

  it('the statements still do what the engine needs on this tenant', async () => {
    // The copy batch after the copied edge writes the next rows; `current` and `written` are true
    // for a row v2 did not hold, and an id already copied comes back neither written nor newer.
    await asTenant(async (q) => {
      const rows = await q(SPLIT_SQL.COPY_AFTER, [t.tenantId, after()]);
      expect(rows).toHaveLength(SPLIT_BATCH);
      expect(rows[0]).toMatchObject({ id: ids[COPIED], written: true, current: true });
      const again = await q(SPLIT_SQL.COPY_IDS, [t.tenantId, JSON.stringify(batchIds())]);
      expect(again).toHaveLength(SPLIT_BATCH);
      expect(again.every((r) => r.written === false && r.current === true)).toBe(true);
      const [more] = await q(SPLIT_SQL.MORE_AFTER, [t.tenantId, ids[PLAN_ROWS - 1]]);
      expect(more?.more).toBe(false);
      const [next] = await q(SPLIT_SQL.MORE_AFTER, [t.tenantId, ids[PLAN_ROWS - 2]]);
      expect(next?.more).toBe(true);
    });
  });

  it('the copy keeps `written` and `current` for a missing, older, equal and newer v2 row', async () => {
    // Review of T02BS18a: `current` now comes from a subselect instead of a join; it must still
    // read the v2 row as it was before the statement, and the version rule must hold per row.
    const [equal, older, newer] = ids.slice(0, 3) as [string, string, string];
    const missing = ids[COPIED] as string;
    await asTenant(async (q) => {
      // The old row of `older` was written since its copy; v2 holds a row of `newer` written since.
      await q(
        `update tenant.records set version = 2 where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, older],
      );
      await q(
        `update tenant.records_v2 set data_long = '{"x": 1}'::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, older],
      );
      await q(
        `update tenant.records_v2 set version = 3, data = '{"n": -1}'::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, newer],
      );
      const rows = await q(SPLIT_SQL.COPY_IDS, [
        t.tenantId,
        JSON.stringify([missing, newer, equal, older]),
      ]);
      const flags = Object.fromEntries(rows.map((r) => [r.id, [r.written, r.current]]));
      expect(rows.map((r) => r.id)).toEqual([...rows.map((r) => r.id as string)].sort());
      expect(flags).toEqual({
        [missing]: [true, true],
        [older]: [true, true],
        [equal]: [false, true],
        [newer]: [false, false],
      });
      const v2 = await q(
        `select id::text as id, version, data, data_long from tenant.records_v2
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [t.tenantId, [missing, older, newer]],
      );
      const byId = Object.fromEntries(v2.map((r) => [r.id, r]));
      expect(byId[missing]).toMatchObject({ version: 1, data_long: {} });
      expect(byId[older]).toMatchObject({ version: 2, data_long: {} });
      expect(byId[newer]).toMatchObject({ version: 3, data: { n: -1 } });
    });
  });
});
