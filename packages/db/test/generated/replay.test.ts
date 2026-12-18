// TS10AS12: `replayGeneratedMigrations` (design docs/design/part-33.md 4.1, 10; part 30's tenant
// moves). Two scratch tenant databases of their own, copied from the run's template and dropped at
// the end: the source, where the phase makes tables for tenants A and B, and a fresh target.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import {
  GeneratedReplayError,
  replayGeneratedMigrations,
  verifyLedgerRow,
} from '../../src/generated/replay.ts';
import { newId } from '../../src/id.ts';
import * as entry from '../../src/index.ts';
import { withConn } from '../../src/testing.ts';
import {
  ensureMoved,
  generatedTablesIn,
  movedTenant,
  requestPlanChange,
  SCRATCH_REPLAY_FROM_PREFIX,
  SCRATCH_REPLAY_TO_PREFIX,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
  scratchTenantDatabases,
  seedPlanned,
  tableShape,
} from './support.ts';

let source: ScratchTenantDatabase | undefined;
let target: ScratchTenantDatabase | undefined;
const src = (): ScratchTenantDatabase => source as ScratchTenantDatabase;
const dst = (): ScratchTenantDatabase => target as ScratchTenantDatabase;
const quiet = () => {};
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

type Column = TypeTablePlan['columns'][number];
const numeric = (indexed: boolean): Column => ({
  fieldId: newId(),
  kind: 'numeric',
  text: false,
  indexed,
});

const on = <T>(db: ScratchTenantDatabase, sql: string, params: unknown[] = []) =>
  withConn('migrator', db.target, (c) => c.query<T>(sql, params), db.env);

interface Row {
  name: string;
  tenant_id: string;
  type_id: string;
  kind: string;
  sql: string;
  checksum: string;
}
const ledger = (db: ScratchTenantDatabase, tenantId: string) =>
  on<Row>(
    db,
    `select name, tenant_id::text as tenant_id, type_id::text as type_id, kind, sql, checksum
       from meta.generated_migrations where tenant_id = $1 order by name`,
    [tenantId],
  );

/** The migrator's URL of a scratch database (the form part 30 passes for a target). */
const urlOf = (db: ScratchTenantDatabase): string =>
  db.env[`MIGRATOR_TENANT_DATABASE_URL_${db.id.toUpperCase()}`] as string;

const phase = (ids: string[]) =>
  applyGeneratedMigrations({ env: src().env, tenantIds: ids, log: quiet, retryPauseMs: 50 });

const replay = (tenantId: string) =>
  replayGeneratedMigrations({ tenantId, from: src().env, to: urlOf(dst()), log: quiet });

beforeAll(async () => {
  await ensureMoved();
  source = await scratchTenantDatabase(SCRATCH_REPLAY_FROM_PREFIX);
  target = await scratchTenantDatabase(SCRATCH_REPLAY_TO_PREFIX);
}, 120_000);

afterAll(async () => {
  await source?.drop();
  await target?.drop();
  expect(scratchTenantDatabases(SCRATCH_REPLAY_FROM_PREFIX)).toEqual([]);
  expect(scratchTenantDatabases(SCRATCH_REPLAY_TO_PREFIX)).toEqual([]);
}, 60_000);

describe('replay of generated migrations', () => {
  it('is exported from @erp/db', () => {
    expect(entry.replayGeneratedMigrations).toBe(replayGeneratedMigrations);
  });

  it('carries only the requested tenant’s rows, in their order, and refuses a tampered row before running anything', async () => {
    const a = await movedTenant(src().id);
    const b = await movedTenant(src().id);
    // A: create_1, then a column (columns_2), then its index (index_3). The text order of these
    // names puts `columns_2` before `create_1`: the replay must run them in the counter's order.
    const first = numeric(true);
    const plan: TypeTablePlan = { v: 1, typeId: newId(), columns: [first] };
    const tableA = await seedPlanned(a, plan, src().target, src().env);
    const planB: TypeTablePlan = { v: 1, typeId: newId(), columns: [numeric(true)] };
    const tableB = await seedPlanned(b, planB, src().target, src().env);
    expect((await phase([a, b])).failed).toEqual([]);
    const added = numeric(false);
    await requestPlanChange(a, { ...plan, columns: [first, added] }, src().target, src().env);
    expect((await phase([a])).applied).toEqual([`g_${tableA}_columns_2`]);
    await requestPlanChange(
      a,
      { ...plan, columns: [first, { ...added, indexed: true }] },
      src().target,
      src().env,
    );
    expect(await phase([a])).toEqual({ applied: [`g_${tableA}_index_3`], failed: [] });

    const result = await replay(a);
    expect(result).toEqual({
      applied: [`g_${tableA}_create_1`, `g_${tableA}_columns_2`, `g_${tableA}_index_3`],
      present: [],
    });
    expect(await ledger(dst(), a)).toEqual(await ledger(src(), a));
    expect(await ledger(dst(), b)).toEqual([]);
    const tablesThere = await withConn('migrator', dst().target, generatedTablesIn, dst().env);
    expect(tablesThere).toEqual([tableA]);
    expect(tablesThere).not.toContain(tableB);
    const shapeHere = await withConn(
      'migrator',
      src().target,
      (c) => tableShape(c, tableA),
      src().env,
    );
    const shapeThere = await withConn(
      'migrator',
      dst().target,
      (c) => tableShape(c, tableA),
      dst().env,
    );
    expect(shapeThere).toEqual(shapeHere);
    expect(shapeThere).toMatchObject({ rel: { rls: true, forced: true, owner: 'erp_migrator' } });

    // A second replay runs nothing.
    expect(await replay(a)).toEqual({
      applied: [],
      present: [`g_${tableA}_columns_2`, `g_${tableA}_create_1`, `g_${tableA}_index_3`],
    });

    // A second type of A, then each tampering of its row on the source stops the replay before it
    // runs: no table, no ledger row on the target.
    const plan2: TypeTablePlan = { v: 1, typeId: newId(), columns: [numeric(false)] };
    const table2 = await seedPlanned(a, plan2, src().target, src().env);
    expect((await phase([a])).applied).toEqual([`g_${table2}_create_1`]);
    const [row] = (await ledger(src(), a)).filter((r) => r.name === `g_${table2}_create_1`);
    const original = row as Row;
    const [rowB] = await ledger(src(), b);
    const forB = rowB as Row;
    const tamperings: [string, string, string][] = [
      // The SQL changed, the checksum left as it was.
      [
        'checksum_mismatch',
        original.sql.replace('"extra" jsonb', '"extra" text'),
        original.checksum,
      ],
      // The checksum changed.
      ['checksum_mismatch', original.sql, sha256('another')],
      // B's table in A's row, with a checksum that matches: the names are not A's.
      ['table_mismatch', forB.sql, sha256(forB.sql)],
    ];
    for (const [code, sql, checksum] of tamperings) {
      await on(
        src(),
        'update meta.generated_migrations set sql = $2, checksum = $3 where name = $1',
        [original.name, sql, checksum],
      );
      const error = await replay(a).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(GeneratedReplayError);
      expect((error as GeneratedReplayError).code).toBe(code);
      expect(await withConn('migrator', dst().target, generatedTablesIn, dst().env)).toEqual([
        tableA,
      ]);
      expect((await ledger(dst(), a)).map((r) => r.name)).not.toContain(original.name);
    }
    await on(
      src(),
      'update meta.generated_migrations set sql = $2, checksum = $3 where name = $1',
      [original.name, original.sql, original.checksum],
    );
    expect((await replay(a)).applied).toEqual([`g_${table2}_create_1`]);
    expect(generatedTableName(a, plan2.typeId)).toBe(table2);
  });

  it('holds the migration lock of both sides: a lock taken on either one stops it before it reads', async () => {
    const tenantId = newId();
    const holding = (db: ScratchTenantDatabase) =>
      withConn(
        'migrator',
        db.target,
        async (c) => {
          await c.query('select pg_advisory_lock(hashtextextended($1, 0))', ['erp:migrate:meta']);
          try {
            return await replayGeneratedMigrations({
              tenantId,
              from: urlOf(src()),
              to: urlOf(dst()),
              log: quiet,
              lockWaitMs: 300,
            }).catch((e: unknown) => e);
          } finally {
            await c.query('select pg_advisory_unlock(hashtextextended($1, 0))', [
              'erp:migrate:meta',
            ]);
          }
        },
        db.env,
      );
    for (const side of [src(), dst()]) {
      const error = await holding(side);
      expect(error).toBeInstanceOf(GeneratedReplayError);
      expect((error as GeneratedReplayError).code).toBe('lock_busy');
    }
    // Both locks are free again afterwards: the replay of a tenant without rows runs, empty.
    expect(
      await replayGeneratedMigrations({
        tenantId,
        from: urlOf(src()),
        to: urlOf(dst()),
        log: quiet,
      }),
    ).toEqual({ applied: [], present: [] });
  });

  it('checks each row: another tenant, a name of another kind, the no-transaction line', () => {
    const tenantId = newId();
    const typeId = newId();
    const table = generatedTableName(tenantId, typeId);
    const sql = `alter table "tenant"."${table}" add column "probe" integer default 0;\n`;
    const row = {
      name: `g_${table}_parity_2`,
      tenant_id: tenantId,
      type_id: typeId,
      kind: 'parity',
      sql,
      checksum: sha256(sql),
    };
    expect(verifyLedgerRow(row, tenantId)).toMatchObject({ table, n: 2, noTransaction: false });
    const code = (r: typeof row, t = tenantId) => {
      try {
        verifyLedgerRow(r, t);
        return 'none';
      } catch (e) {
        return (e as GeneratedReplayError).code;
      }
    };
    expect(code(row, newId())).toBe('tenant_mismatch');
    expect(code({ ...row, name: `g_${table}_create_2` })).toBe('name_mismatch');
    expect(code({ ...row, kind: 'index', name: `g_${table}_index_2` })).toBe('kind_mismatch');
    const drop = `drop table "tenant"."${table}";\n`;
    expect(code({ ...row, sql: drop, checksum: sha256(drop) })).toBe('sql_refused');
  });
});
