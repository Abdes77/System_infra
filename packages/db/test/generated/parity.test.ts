// TS10AS12: system-column parity of the generated-migrations phase (design
// docs/design/part-33.md 2.5 last paragraph, 2.6 kind `parity`). The test adds a column to the
// json records table, so it runs on a scratch tenant database of its own, copied from the run's
// template and registered in `moved`'s platform database, dropped at the end: the shared `moved`
// target never gets a test column (docs/DECISIONS.md, TS10AS12).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';
import {
  asMovedTenant,
  ensureMoved,
  movedMove,
  movedPlatformRow,
  movedTenant,
  SCRATCH_PARITY_PREFIX,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
  scratchTenantDatabases,
  seedPlanned,
} from './support.ts';

let db: ScratchTenantDatabase | undefined;
const scratch = (): ScratchTenantDatabase => db as ScratchTenantDatabase;

const run = (ids: string[]) =>
  applyGeneratedMigrations({ env: scratch().env, tenantIds: ids, log: () => {}, retryPauseMs: 50 });

const onScratch = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', scratch().target, (c) => c.query<T>(sql, params), scratch().env);

async function columnOf(table: string, name: string) {
  const [row] = await onScratch<{ type: string; notNull: boolean; default: string | null }>(
    `select format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as "notNull",
            pg_get_expr(d.adbin, d.adrelid) as "default"
       from pg_attribute a
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = ('tenant.' || $1)::regclass and a.attname = $2 and not a.attisdropped`,
    [table, name],
  );
  return row;
}

const ledger = (tenantId: string) =>
  onScratch<{ name: string; kind: string; type_id: string }>(
    `select name, kind, type_id::text as type_id from meta.generated_migrations
      where tenant_id = $1 order by name`,
    [tenantId],
  );

beforeAll(async () => {
  await ensureMoved();
  db = await scratchTenantDatabase(SCRATCH_PARITY_PREFIX);
}, 120_000);

afterAll(async () => {
  await db?.drop();
  expect(scratchTenantDatabases(SCRATCH_PARITY_PREFIX)).toEqual([]);
}, 60_000);

describe('system-column parity', () => {
  it('adds a column the records table gained to every generated table, once, with a ledger row; refuses a placement naming another tenant’s table', async () => {
    const a = await movedTenant(scratch().id);
    const plan: TypeTablePlan = {
      v: 1,
      typeId: newId(),
      columns: [{ fieldId: newId(), kind: 'numeric', text: false, indexed: true }],
    };
    const table = await seedPlanned(a, plan, scratch().target, scratch().env);
    expect(await run([a])).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
    // Nothing missing: the run after the create adds nothing.
    expect(await run([a])).toEqual({ applied: [], failed: [] });

    // A release adds a nullable system column with a default to the records table.
    await onScratch('alter table tenant.records_v2 add column probe_t10a integer default 7');
    expect(await columnOf(table, 'probe_t10a')).toBeUndefined();
    expect(await run([a])).toEqual({ applied: [`g_${table}_parity_2`], failed: [] });
    expect(await columnOf(table, 'probe_t10a')).toEqual({
      type: 'integer',
      notNull: false,
      default: '7',
    });
    expect(await columnOf(table, 'probe_t10a')).toEqual(await columnOf('records_v2', 'probe_t10a'));
    expect(await ledger(a)).toEqual([
      { name: `g_${table}_create_1`, kind: 'create', type_id: plan.typeId },
      { name: `g_${table}_parity_2`, kind: 'parity', type_id: plan.typeId },
    ]);
    // A second run adds nothing.
    expect(await run([a])).toEqual({ applied: [], failed: [] });
    expect(await ledger(a)).toHaveLength(2);

    // Tenant B's placement names A's table: the name is not B's and the type's, so the item fails
    // and nothing runs on A's table (the tenant comes from the placement, never from the table).
    const b = await movedTenant(scratch().id);
    const typeB = newId();
    await asMovedTenant(
      b,
      (c) =>
        c.query(
          `insert into tenant.record_type_placements
             (tenant_id, type_id, state, table_name, plan, flagged_at, planned_at, table_created_at)
           values ($1, $2, 'created', $3, $4::jsonb, now(), now(), now())`,
          [b, typeB, table, JSON.stringify({ ...plan, typeId: typeB })],
        ),
      scratch().target,
      scratch().env,
    );
    await movedPlatformRow(b, typeB, 'created', false);
    await onScratch('alter table tenant.records_v2 add column probe_t10a_b bigint default 0');
    const forged = await run([b]);
    expect(forged).toEqual({
      applied: [],
      failed: [{ name: `g_${generatedTableName(b, typeB)}_parity`, error: 'table_mismatch' }],
    });
    expect(await columnOf(table, 'probe_t10a_b')).toBeUndefined();
    expect(await ledger(b)).toEqual([]);
    expect(await ledger(a)).toHaveLength(2);
  });

  it('leaves the tables of a tenant that is being moved alone, says so once, and adds the column when the move is closed', async () => {
    const [moving, other] = [await movedTenant(scratch().id), await movedTenant(scratch().id)];
    const seed = (tenantId: string) =>
      seedPlanned(
        tenantId,
        { v: 1, typeId: newId(), columns: [] },
        scratch().target,
        scratch().env,
      );
    const [first, second, others] = [await seed(moving), await seed(moving), await seed(other)];
    expect((await run([moving, other])).failed).toEqual([]);
    await onScratch('alter table tenant.records_v2 add column probe_ts6d integer');
    const move = await movedMove(moving, scratch().id, 'main');
    const log: string[] = [];
    try {
      const result = await applyGeneratedMigrations({
        env: scratch().env,
        tenantIds: [moving, other],
        log: (line) => log.push(line),
        retryPauseMs: 50,
      });
      expect(result).toEqual({ applied: [`g_${others}_parity_2`], failed: [] });
    } finally {
      await move.close();
    }
    expect(log.filter((line) => line.includes(moving))).toEqual([
      `migrate: generated work of ${moving} waits: its move ${move.id} is in state copying; run this again when the move has ended`,
    ]);
    for (const table of [first, second]) {
      expect(await columnOf(table, 'probe_ts6d')).toBeUndefined();
    }
    const after = await run([moving]);
    expect(after.failed).toEqual([]);
    expect(after.applied.sort()).toEqual([`g_${first}_parity_2`, `g_${second}_parity_2`].sort());
  });

  it('adds a boolean column with a default of false or true, and a text column with an empty default', async () => {
    const a = await movedTenant(scratch().id);
    const plan: TypeTablePlan = { v: 1, typeId: newId(), columns: [] };
    const table = await seedPlanned(a, plan, scratch().target, scratch().env);
    expect((await run([a])).failed).toEqual([]);
    const n = (await ledger(a)).length + 1;
    const added = {
      probe_no: { sql: 'boolean not null default false', type: 'boolean', default: 'false' },
      probe_yes: { sql: 'boolean not null default true', type: 'boolean', default: 'true' },
      probe_empty: { sql: "text not null default ''", type: 'text', default: "''::text" },
    };
    for (const [name, column] of Object.entries(added)) {
      await onScratch(`alter table tenant.records_v2 add column ${name} ${column.sql}`);
    }
    expect(await run([a])).toEqual({ applied: [`g_${table}_parity_${n}`], failed: [] });
    for (const [name, column] of Object.entries(added)) {
      expect(await columnOf(table, name)).toEqual({
        type: column.type,
        notNull: true,
        default: column.default,
      });
    }
    // A table made after the release has them too, and matches at the next run.
    const later = await seedPlanned(
      a,
      { v: 1, typeId: newId(), columns: [] },
      scratch().target,
      scratch().env,
    );
    expect(await run([a])).toEqual({ applied: [`g_${later}_create_1`], failed: [] });
    expect(await columnOf(later, 'probe_empty')).toMatchObject({ default: "''::text" });
  });
});
