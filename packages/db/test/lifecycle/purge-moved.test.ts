// The batch deletion of part 11 (T11FS01; `purgeOrder`, `purgeTenantBatch`) on a tenant whose
// record type moved to its own table (`tenant.rt_m_<40 hex>`, docs/design/part-33.md 2.3; main's
// TS10A, merged into T11F with 406ae9800). On the target `moved`, the only one where a generated
// table may exist: tenants A and B each get the table of the same type id from the generated
// phase, a row of B is planted in A's table, and A is purged the way the deletion runner does it
// (`lifecycle/delete.ts`): `purge_order` names both generated tables and the three tables of
// 3301, and `purge_tenant_batch`, called on the admin role, empties A's generated table, its
// column rows and its placement in state `created` (which no app role may delete by itself: the
// function runs as the owner), and leaves every row of B, also the one in A's table.
//
// Only this file's own tables are purged, never the whole order: other files make and drop
// generated tables on `moved` meanwhile.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import type { TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { closeTenantToChanges, purgeOrder, purgeTenantBatch } from '../../src/purge.ts';
import { withConn } from '../../src/testing.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  movedEnv,
  movedTenant,
  seedPlanned,
} from '../generated/support.ts';

const env = movedEnv();
const PLACEMENT_TABLES = [
  'record_type_columns',
  'record_type_move_dirty',
  'record_type_placements',
];

let a = '';
let b = '';
let tableA = '';
let tableB = '';
const typeId = newId();
const rows = { a: newId(), b: newId(), bInA: newId() };

/** The rows of `tenantId` in each of this file's tables, read as the migrator with it set. */
function countsOf(tenantId: string): Promise<Record<string, number>> {
  return asMovedTenant(tenantId, async (c) => {
    const out: Record<string, number> = {};
    for (const table of [tableA, tableB, ...PLACEMENT_TABLES]) {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from tenant."${table}" where tenant_id = $1::uuid`,
        [tenantId],
      );
      out[table] = Number(row?.n);
    }
    return out;
  });
}

beforeAll(async () => {
  await ensureMoved();
  a = await movedTenant();
  b = await movedTenant();
  const plan: TypeTablePlan = {
    v: 1,
    typeId,
    columns: [
      { fieldId: newId(), kind: 'text', text: true, indexed: true },
      { fieldId: newId(), kind: 'money', text: false, indexed: false },
    ],
  };
  tableA = await seedPlanned(a, plan);
  tableB = await seedPlanned(b, plan);
  const made = await applyGeneratedMigrations({
    env,
    tenantIds: [a, b],
    log: () => {},
    retryPauseMs: 50,
  });
  expect(made.failed).toEqual([]);
  const insert = (table: string) =>
    `insert into tenant."${table}" (tenant_id, id, type_id) values ($1, $2, $3)`;
  const dirty =
    'insert into tenant.record_type_move_dirty (tenant_id, type_id, id) values ($1, $2, $3)';
  await asMovedTenant(a, async (c) => {
    await c.query(insert(tableA), [a, rows.a, typeId]);
    await c.query(dirty, [a, typeId, rows.a]);
  });
  await asMovedTenant(b, async (c) => {
    await c.query(insert(tableB), [b, rows.b, typeId]);
    await c.query(insert(tableA), [b, rows.bInA, typeId]);
    await c.query(dirty, [b, typeId, rows.b]);
  });
}, 60_000);

afterAll(async () => {
  const tenants = [a, b].filter((id) => id !== '');
  await dropGeneratedTables([tableA, tableB].filter((t) => t !== ''));
  for (const id of tenants) {
    await asMovedTenant(id, (c) =>
      c.query('delete from tenant.record_type_move_dirty where tenant_id = $1::uuid', [id]),
    );
  }
  await deleteMovedRows(tenants);
  await deleteMovedTenants(tenants);
}, 60_000);

describe('the batch purge of a tenant with a moved record type (target moved)', () => {
  it('purge_order names the generated tables and the tables of the placements, each once', async () => {
    const order = await purgeOrder('main', env);
    for (const table of [tableA, tableB, ...PLACEMENT_TABLES]) {
      expect(
        order.filter((name) => name === table),
        table,
      ).toEqual([table]);
    }
  });

  it("purge_tenant_batch empties A's generated table, column rows and placement, and leaves every row of B", async () => {
    const [placement] = await asMovedTenant(a, (c) =>
      c.query<{ state: string; table_name: string }>(
        'select state, table_name from tenant.record_type_placements where type_id = $1::uuid',
        [typeId],
      ),
    );
    // A state in which an app role may not delete the placement itself (3301).
    expect(placement).toEqual({ state: 'created', table_name: tableA });
    const refused = await withConn(
      'admin',
      'tenant',
      async (c) => {
        await c.query('begin');
        try {
          await c.query("select set_config('app.tenant_id', $1, true)", [a]);
          await c.query('delete from tenant.record_type_placements where type_id = $1::uuid', [
            typeId,
          ]);
          return 'deleted';
        } catch (error) {
          return (error as Error).message;
        } finally {
          await c.query('rollback');
        }
      },
      env,
    );
    expect(refused).toBe('RECORD_TYPE_DELETE');

    const before = { a: await countsOf(a), b: await countsOf(b) };
    expect(before).toEqual({
      a: {
        [tableA]: 1,
        [tableB]: 0,
        record_type_columns: 2,
        record_type_move_dirty: 1,
        record_type_placements: 1,
      },
      b: {
        [tableA]: 1,
        [tableB]: 1,
        record_type_columns: 2,
        record_type_move_dirty: 1,
        record_type_placements: 1,
      },
    });

    // As the deletion runner: each table in the order of `purge_order`, until a call answers 0.
    const mine = new Set([tableA, tableB, ...PLACEMENT_TABLES]);
    const order = (await purgeOrder('main', env)).filter((name) => mine.has(name));
    await closeTenantToChanges(a, env);
    const purged: Record<string, number> = {};
    for (const table of order) {
      purged[table] = 0;
      for (;;) {
        const n = await purgeTenantBatch(a, table, 1_000, env);
        if (n === 0) break;
        purged[table] += n;
      }
    }
    expect(purged).toEqual(before.a);
    expect(await countsOf(a)).toEqual(
      Object.fromEntries(Object.keys(before.a).map((table) => [table, 0])),
    );
    expect(await countsOf(b)).toEqual(before.b);
    // B's row in A's table is the one planted, untouched.
    expect(
      await asMovedTenant(b, (c) =>
        c.query<{ id: string }>(`select id::text as id from tenant."${tableA}"`),
      ),
    ).toEqual([{ id: rows.bInA }]);
  });
});
