// TS10AS06: the generated-migrations phase (design docs/design/part-33.md 2.2, 2.6, 4.1, 5.1;
// Q33.7, Q33.8). On `moved`, with tenants of this file alone (`movedTenant`); every phase call
// names its tenants; every table it makes is dropped in `afterAll` (test cleanup only), with the
// rows, the ledger rows and the tenants. The last case runs `migrate` on `test`, where no
// generated table may ever appear.
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, SqlRunner } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import {
  type ApplyGeneratedResult,
  applyGeneratedMigrations,
  isConnectionError,
  isRetryable,
} from '../../src/generated/apply.ts';
import { generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import { type BaseColumn, renderCreate, renderIndex } from '../../src/generated/render.ts';
import { newId } from '../../src/id.ts';
import { generatedFromArgs, migrate, migrateExitCode } from '../../src/migrate.ts';
import { pollUntil, tenantDatabases, withConn } from '../../src/testing.ts';
import {
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  generatedTablesIn,
  movedEnv,
  movedMove,
  movedTenant,
  requestPlanChange,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
} from './support.ts';

const quiet = () => {};
const tenants: string[] = [];
const tables: string[] = [];

type Column = TypeTablePlan['columns'][number];
const col = (kind: Column['kind'], indexed: boolean, text = false): Column => ({
  fieldId: newId(),
  kind,
  text,
  indexed,
});
const planOf = (typeId: string, columns: Column[]): TypeTablePlan => ({ v: 1, typeId, columns });

/** As the migrator on a tenant database of `moved`, with `tenantId` set for the session. */
function asTenant<T>(
  tenantId: string,
  fn: (c: SqlRunner) => Promise<T>,
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<T> {
  return withConn(
    'migrator',
    target,
    async (c) => {
      await c.query("select set_config('app.tenant_id', $1, false)", [tenantId]);
      return fn(c);
    },
    env,
  );
}

const onPlatform = <T>(fn: (c: SqlRunner) => Promise<T>) =>
  withConn('migrator', 'platform', fn, movedEnv());

async function newTenant(databaseId = 'main'): Promise<string> {
  const id = await movedTenant(databaseId);
  tenants.push(id);
  return id;
}

/** A placement `planned` with its column rows, and the platform row `ddl_pending`. */
async function seed(
  tenantId: string,
  plan: TypeTablePlan,
  options: { target?: DbTarget; env?: Env; platformRow?: boolean } = {},
): Promise<string> {
  await asTenant(
    tenantId,
    async (c) => {
      await c.query(
        `insert into tenant.record_type_placements
           (tenant_id, type_id, state, plan, flagged_at, planned_at)
         values ($1, $2, 'planned', $3::jsonb, now(), now())`,
        [tenantId, plan.typeId, JSON.stringify(plan)],
      );
      for (const column of plan.columns) {
        await c.query(
          `insert into tenant.record_type_columns
             (tenant_id, type_id, field_id, kind, text_class, state, index_state)
           values ($1, $2, $3, $4, $5, 'requested', $6)`,
          [
            tenantId,
            plan.typeId,
            column.fieldId,
            column.kind,
            column.text,
            // No index exists for a boolean or a jsonb field (2.5): the tenant side asks none.
            column.indexed && column.kind !== 'boolean' && column.kind !== 'jsonb'
              ? 'requested'
              : 'none',
          ],
        );
      }
    },
    options.target,
    options.env,
  );
  if (options.platformRow !== false) await pending(tenantId, plan.typeId, 'planned');
  const table = generatedTableName(tenantId, plan.typeId);
  tables.push(table);
  return table;
}

/** Inserts or sets the platform row of a type `ddl_pending`. */
async function pending(tenantId: string, typeId: string, state = 'created'): Promise<void> {
  await onPlatform((c) =>
    c.query(
      `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
       values ($1, $2, $3, true)
       on conflict (tenant_id, type_id) do update set ddl_pending = true, state = $3`,
      [tenantId, typeId, state],
    ),
  );
}

async function platformRow(tenantId: string, typeId: string) {
  const [row] = await onPlatform((c) =>
    c.query<{ ddl_pending: boolean; state: string; last_error: unknown }>(
      `select ddl_pending, state, last_error from platform.record_type_moves
        where tenant_id = $1 and type_id = $2`,
      [tenantId, typeId],
    ),
  );
  return row;
}

async function placement(tenantId: string, typeId: string, target?: DbTarget, env?: Env) {
  const [row] = await asTenant(
    tenantId,
    (c) =>
      c.query<{
        state: string;
        table_name: string | null;
        table_created_at: Date | null;
        last_error: unknown;
      }>(
        `select state, table_name, table_created_at, last_error
           from tenant.record_type_placements where type_id = $1`,
        [typeId],
      ),
    target,
    env,
  );
  return row;
}

async function columnRows(tenantId: string, typeId: string) {
  const rows = await asTenant(tenantId, (c) =>
    c.query<{ field_id: string; state: string; index_state: string; index_attempts: number }>(
      `select field_id::text as field_id, state, index_state, index_attempts
         from tenant.record_type_columns where type_id = $1`,
      [typeId],
    ),
  );
  return new Map(rows.map((r) => [r.field_id, r]));
}

async function ledger(tenantId: string, target: DbTarget = 'tenant', env: Env = movedEnv()) {
  return withConn(
    'migrator',
    target,
    (c) =>
      c.query<{ name: string; type_id: string; kind: string; sql: string; checksum: string }>(
        `select name, type_id::text as type_id, kind, sql, checksum
           from meta.generated_migrations where tenant_id = $1 order by applied_at, name`,
        [tenantId],
      ),
    env,
  );
}

async function indexes(table: string): Promise<{ name: string; oid: number; valid: boolean }[]> {
  return withConn(
    'migrator',
    'tenant',
    (c) =>
      c.query(
        `select c.relname as name, c.oid::int as oid, i.indisvalid as valid
           from pg_index i join pg_class c on c.oid = i.indexrelid
          where i.indrelid = ('tenant.' || $1)::regclass order by 1`,
        [table],
      ),
    movedEnv(),
  );
}

async function tablesOn(target: DbTarget = 'tenant', env: Env = movedEnv()): Promise<string[]> {
  return withConn('migrator', target, generatedTablesIn, env);
}

const run = (ids: string[], env: Env = movedEnv()): Promise<ApplyGeneratedResult> =>
  applyGeneratedMigrations({ env, tenantIds: ids, log: quiet, retryPauseMs: 50 });

/** The base columns of the json records table, as the phase reads them. */
async function baseColumns(): Promise<BaseColumn[]> {
  const rows = await withConn(
    'migrator',
    'tenant',
    (c) =>
      c.query<BaseColumn>(
        `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
                a.attnotnull as "notNull", pg_get_expr(d.adbin, d.adrelid) as "default"
           from pg_attribute a
           join pg_class c on c.oid = a.attrelid
           join pg_namespace n on n.oid = c.relnamespace
           left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
          where n.nspname = 'tenant' and c.relname = 'records_v2'
            and a.attnum > 0 and not a.attisdropped and a.attname not in ('data', 'data_long')
          order by a.attnum`,
      ),
    movedEnv(),
  );
  return rows;
}

/** Runs rendered SQL as the migrator, one statement at a time. */
async function runSql(
  sql: string,
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<void> {
  await withConn(
    'migrator',
    target,
    async (c) => {
      for (const statement of sql.split(';\n')) {
        if (statement.trim()) await c.query(statement);
      }
    },
    env,
  );
}

/** A type made through the phase: `created`, with its table. */
async function created(tenantId: string, plan: TypeTablePlan): Promise<string> {
  const table = await seed(tenantId, plan);
  const result = await run([tenantId]);
  expect(result).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
  return table;
}

/** Marks one column's index requested in the plan and its row, and the platform row pending. */
async function requestIndex(tenantId: string, plan: TypeTablePlan, fieldId: string) {
  const next = planOf(
    plan.typeId,
    plan.columns.map((c) => (c.fieldId === fieldId ? { ...c, indexed: true } : c)),
  );
  await asTenant(tenantId, async (c) => {
    await c.query('update tenant.record_type_placements set plan = $2::jsonb where type_id = $1', [
      plan.typeId,
      JSON.stringify(next),
    ]);
    await c.query(
      `update tenant.record_type_columns set index_state = 'requested'
        where type_id = $1 and field_id = $2`,
      [plan.typeId, fieldId],
    );
  });
  await pending(tenantId, plan.typeId);
  return next;
}

/**
 * Runs `fn` while a session of its own holds what `take` took in an open transaction (the lock of a
 * tenant that is slow or hostile); `release` ends that transaction early, the end of `fn` always.
 */
function whileHolding<T>(
  role: DbRole,
  target: DbTarget,
  env: Env,
  take: (c: SqlRunner) => Promise<unknown>,
  fn: (release: () => Promise<void>) => Promise<T>,
): Promise<T> {
  return withConn(
    role,
    target,
    async (c) => {
      await c.query('begin');
      let open = true;
      const release = async () => {
        if (!open) return;
        open = false;
        await c.query('rollback');
      };
      try {
        await take(c);
        return await fn(release);
      } finally {
        await release();
      }
    },
    env,
  );
}

beforeAll(async () => {
  await ensureMoved();
}, 120_000);

afterAll(async () => {
  await dropGeneratedTables(tables);
  await deleteMovedRows(tenants);
  await deleteMovedTenants(tenants);
}, 60_000);

describe('the generated-migrations phase', () => {
  it('creates the table, then adds columns and an index, each recorded with its states; a second run applies nothing', async () => {
    const tenantId = await newTenant();
    const text = col('text', true, true);
    const money = col('money', true);
    const plain = col('numeric', false);
    const flag = col('boolean', true);
    const plan = planOf(newId(), [text, money, plain, flag]);
    const table = await seed(tenantId, plan);
    expect(table).toBe(generatedTableName(tenantId, plan.typeId));

    const first = await run([tenantId]);
    expect(first).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
    expect(await tablesOn()).toContain(table);
    expect((await indexes(table)).map((i) => [i.name.slice(46), i.valid])).toEqual([
      ['created', true],
      ['i1', true],
      ['i1u', true],
      ['i2', true],
      ['owner', true],
      ['pkey', true],
      ['type', true],
    ]);
    const [rel] = await withConn(
      'migrator',
      'tenant',
      (c) =>
        c.query<{ rls: boolean; forced: boolean; policies: number; comment: string }>(
          `select relrowsecurity as rls, relforcerowsecurity as forced,
                  (select count(*)::int from pg_policy where polrelid = c.oid) as policies,
                  obj_description(c.oid, 'pg_class') as comment
             from pg_class c where c.oid = ('tenant.' || $1)::regclass`,
          [table],
        ),
      movedEnv(),
    );
    expect(rel).toMatchObject({ rls: true, forced: true, policies: 1 });
    expect(JSON.parse(rel?.comment ?? '{}')).toMatchObject({ tenantId, typeId: plan.typeId });

    const rows = await ledger(tenantId);
    expect(rows.map((r) => [r.name, r.kind, r.type_id])).toEqual([
      [`g_${table}_create_1`, 'create', plan.typeId],
    ]);
    expect(rows[0]?.checksum).toBe(
      createHash('sha256')
        .update(rows[0]?.sql ?? '')
        .digest('hex'),
    );
    const p = await placement(tenantId, plan.typeId);
    expect(p).toMatchObject({ state: 'created', table_name: table });
    expect(p?.table_created_at).not.toBeNull();
    const columns = await columnRows(tenantId, plan.typeId);
    expect([text, money, plain, flag].map((c) => columns.get(c.fieldId)?.state)).toEqual([
      'live',
      'live',
      'live',
      'live',
    ]);
    expect([text, money, plain, flag].map((c) => columns.get(c.fieldId)?.index_state)).toEqual([
      'ready',
      'ready',
      'none',
      'none',
    ]);
    expect(await platformRow(tenantId, plan.typeId)).toMatchObject({
      ddl_pending: false,
      state: 'created',
      last_error: null,
    });

    // A field added later: one `columns`, then its `index`, built alone.
    const added = col('numeric', true);
    const wider = planOf(plan.typeId, [...plan.columns, added]);
    await asTenant(tenantId, async (c) => {
      await c.query(
        'update tenant.record_type_placements set plan = $2::jsonb where type_id = $1',
        [plan.typeId, JSON.stringify(wider)],
      );
      await c.query(
        `insert into tenant.record_type_columns
           (tenant_id, type_id, field_id, kind, state, index_state)
         values ($1, $2, $3, 'numeric', 'requested', 'requested')`,
        [tenantId, plan.typeId, added.fieldId],
      );
    });
    await pending(tenantId, plan.typeId);
    const second = await run([tenantId]);
    expect(second).toEqual({
      applied: [`g_${table}_columns_2`, `g_${table}_index_3`],
      failed: [],
    });
    const after = await columnRows(tenantId, plan.typeId);
    expect(after.get(added.fieldId)).toMatchObject({ state: 'added', index_state: 'ready' });
    expect((await indexes(table)).map((i) => i.name.slice(46))).toContain('i5');
    expect((await ledger(tenantId)).map((r) => r.kind)).toEqual(['create', 'columns', 'index']);
    expect(await platformRow(tenantId, plan.typeId)).toMatchObject({
      ddl_pending: false,
      state: 'created',
    });

    // Again: nothing to do, nothing applied, no new ledger row.
    await pending(tenantId, plan.typeId);
    expect(await run([tenantId])).toEqual({ applied: [], failed: [] });
    expect(await ledger(tenantId)).toHaveLength(3);
    expect((await platformRow(tenantId, plan.typeId))?.ddl_pending).toBe(false);
  });

  it('drops an index that ends invalid, counts the attempt, and leaves the request failed after three', async () => {
    const tenantId = await newTenant();
    const field = col('text', false);
    let plan = planOf(newId(), [field]);
    const table = await created(tenantId, plan);
    plan = await requestIndex(tenantId, plan, field.fieldId);
    const column = `f_${field.fieldId.replaceAll('-', '')}`;
    const indexName = `${table}_i1`;
    // A value no btree entry can hold (it does not compress below a third of a page): the phase's
    // own build fails half way and leaves its index behind, invalid.
    await asTenant(tenantId, (c) =>
      c.query(
        `insert into tenant."${table}" (tenant_id, id, type_id, "${column}") values ($1, $2, $3, $4)`,
        [tenantId, newId(), plan.typeId, randomBytes(9600).toString('base64')],
      ),
    );
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect((await indexes(table)).map((i) => i.name)).not.toContain(indexName);
      const log: string[] = [];
      const result = await applyGeneratedMigrations({
        env: movedEnv(),
        tenantIds: [tenantId],
        log: (line) => log.push(line),
        retryPauseMs: 50,
      });
      expect(result).toEqual({
        applied: [],
        failed: [{ name: `g_${table}_index_2`, error: 'index_failed' }],
      });
      expect(log.join('\n')).toContain(
        `the build ended invalid (attempt ${attempt} of 3${attempt < 3 ? '' : ', left failed'})`,
      );
      expect((await indexes(table)).map((i) => i.name)).not.toContain(indexName);
      const row = (await columnRows(tenantId, plan.typeId)).get(field.fieldId);
      expect(row).toMatchObject({
        index_attempts: attempt,
        index_state: attempt < 3 ? 'requested' : 'failed',
      });
      const error = { code: 'index_failed', fieldId: field.fieldId };
      expect(await platformRow(tenantId, plan.typeId)).toMatchObject({
        ddl_pending: attempt < 3,
        last_error: error,
      });
      if (attempt === 3) {
        expect((await placement(tenantId, plan.typeId))?.last_error).toEqual(error);
      }
    }
    expect((await ledger(tenantId)).map((r) => r.kind)).toEqual(['create']);
  });

  it('an invalid index a killed run left behind is dropped first and built: it costs no attempt', async () => {
    const tenantId = await newTenant();
    const field = col('numeric', false);
    let plan = planOf(newId(), [field]);
    const table = await created(tenantId, plan);
    plan = await requestIndex(tenantId, plan, field.fieldId);
    const column = `f_${field.fieldId.replaceAll('-', '')}`;
    const indexName = `${table}_i1`;
    // Two rows with one value: a unique index of the expected name, built concurrently, fails and
    // stays behind invalid, as the index of a run killed half way does.
    await asTenant(tenantId, async (c) => {
      for (let i = 0; i < 2; i++) {
        await c.query(
          `insert into tenant."${table}" (tenant_id, id, type_id, "${column}") values ($1, $2, $3, 7)`,
          [tenantId, newId(), plan.typeId],
        );
      }
    });
    const planted = await withConn(
      'migrator',
      'tenant',
      (c) =>
        c
          .query(
            `create unique index concurrently "${indexName}" on tenant."${table}" ("${column}")`,
          )
          .then(
            () => 'built',
            (e: { code?: string }) => e.code,
          ),
      movedEnv(),
    );
    expect(planted).toBe('23505');
    expect((await indexes(table)).find((i) => i.name === indexName)?.valid).toBe(false);
    expect(await run([tenantId])).toEqual({ applied: [`g_${table}_index_2`], failed: [] });
    expect((await indexes(table)).find((i) => i.name === indexName)?.valid).toBe(true);
    expect((await columnRows(tenantId, plan.typeId)).get(field.fieldId)).toMatchObject({
      index_attempts: 0,
      index_state: 'ready',
    });
  });

  it('names in applied, and logs as applied, only what committed: a lock on the column rows rolls the table, then the index entry, back', async () => {
    const indexing = await newTenant();
    const creating = await newTenant();
    const field = col('numeric', false);
    let built = planOf(newId(), [field]);
    const builtTable = await created(indexing, built);
    built = await requestIndex(indexing, built, field.fieldId);
    const plan = planOf(newId(), [col('numeric', true)]);
    const table = await seed(creating, plan);
    const log: string[] = [];
    const result = await whileHolding(
      'client',
      'tenant',
      movedEnv(),
      async (c) => {
        for (const id of [indexing, creating]) {
          await c.query("select set_config('app.tenant_id', $1, true)", [id]);
          await c.query('select 1 from tenant.record_type_columns for update');
        }
      },
      () =>
        applyGeneratedMigrations({
          env: movedEnv(),
          tenantIds: [indexing, creating],
          log: (line) => log.push(line),
          lockTimeoutMs: 300,
          retries: 0,
        }),
    );
    expect(result.applied).toEqual([]);
    expect(result.failed.map((f) => f.name).sort()).toEqual(
      [`g_${table}_create_1`, `g_${builtTable}_index_2`].sort(),
    );
    expect(log.filter((line) => line.startsWith('migrate: generated applied'))).toEqual([]);
    expect(await tablesOn()).not.toContain(table);
    expect(await ledger(creating)).toEqual([]);
    expect((await ledger(indexing)).map((r) => r.name)).toEqual([`g_${builtTable}_create_1`]);
    // With the lock gone the next run does both.
    expect(await run([indexing, creating])).toEqual({
      applied: [`g_${builtTable}_index_2`, `g_${table}_create_1`],
      failed: [],
    });
  });

  it('waits for the locks of one tenant once a run: its other types are left for the next one, another tenant is served', async () => {
    const slow = await newTenant();
    const other = await newTenant();
    const held: string[] = [];
    for (let i = 0; i < 3; i++) held.push(await seed(slow, planOf(newId(), [col('date', false)])));
    const table = await seed(other, planOf(newId(), [col('date', false)]));
    const log: string[] = [];
    const result = await whileHolding(
      'client',
      'tenant',
      movedEnv(),
      async (c) => {
        await c.query("select set_config('app.tenant_id', $1, true)", [slow]);
        await c.query('select 1 from tenant.record_type_placements for update');
      },
      () =>
        applyGeneratedMigrations({
          env: movedEnv(),
          tenantIds: [slow, other],
          log: (line) => log.push(line),
          lockTimeoutMs: 200,
          retries: 0,
        }),
    );
    expect(result.applied).toEqual([`g_${table}_create_1`]);
    expect(result.failed).toHaveLength(1);
    expect(log.filter((line) => line.includes('left for the next run'))).toHaveLength(2);
    const next = await run([slow, other]);
    expect(next.failed).toEqual([]);
    expect(next.applied.sort()).toEqual(held.map((x) => `g_${x}_create_1`).sort());
  });

  it('stop point (a): the tenant committed, the platform row not: the next run only clears ddl_pending', async () => {
    const tenantId = await newTenant();
    const plan = planOf(newId(), [col('date', true)]);
    await created(tenantId, plan);
    await pending(tenantId, plan.typeId, 'planned');
    expect(await run([tenantId])).toEqual({ applied: [], failed: [] });
    expect(await platformRow(tenantId, plan.typeId)).toMatchObject({
      ddl_pending: false,
      state: 'created',
    });
    expect(await ledger(tenantId)).toHaveLength(1);
  });

  it('stop point (b): an index built and not recorded is found valid, recorded, and not built again', async () => {
    const tenantId = await newTenant();
    const field = col('uuid', false);
    let plan = planOf(newId(), [field]);
    const table = await created(tenantId, plan);
    plan = await requestIndex(tenantId, plan, field.fieldId);
    await runSql(renderIndex({ tenantId, plan, fieldId: field.fieldId, n: 1 }).sql);
    const before = (await indexes(table)).find((i) => i.name === `${table}_i1`);
    expect(before?.valid).toBe(true);
    expect(await run([tenantId])).toEqual({ applied: [`g_${table}_index_2`], failed: [] });
    expect((await indexes(table)).find((i) => i.name === `${table}_i1`)?.oid).toBe(before?.oid);
    expect((await columnRows(tenantId, plan.typeId)).get(field.fieldId)?.index_state).toBe('ready');
  });

  it('stop point (c): a table without its ledger row is recorded without DDL when it matches', async () => {
    const tenantId = await newTenant();
    const plan = planOf(newId(), [col('text', true, true), col('money', true)]);
    const table = await seed(tenantId, plan);
    await runSql(renderCreate({ tenantId, plan, base: await baseColumns(), n: 1 }).sql);
    const before = await indexes(table);
    expect(await run([tenantId])).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
    expect(await indexes(table)).toEqual(before);
    expect(await placement(tenantId, plan.typeId)).toMatchObject({
      state: 'created',
      table_name: table,
    });
    expect((await platformRow(tenantId, plan.typeId))?.ddl_pending).toBe(false);
  });

  it('stop point (c): a table with a forged comment, or another index, fails the item and nothing runs', async () => {
    const forged = await newTenant();
    const differs = await newTenant();
    const other = newId();
    const plans = [forged, differs].map(() => planOf(newId(), [col('numeric', true)]));
    const [forgedPlan, differsPlan] = plans as [TypeTablePlan, TypeTablePlan];
    const forgedTable = await seed(forged, forgedPlan);
    const differsTable = await seed(differs, differsPlan);
    const base = await baseColumns();
    const create = renderCreate({ tenantId: forged, plan: forgedPlan, base, n: 1 });
    // The same table, its comment naming another tenant.
    await runSql(create.sql.replace(`"tenantId":"${forged}"`, `"tenantId":"${other}"`));
    await runSql(renderCreate({ tenantId: differs, plan: differsPlan, base, n: 1 }).sql);
    await runSql(`drop index tenant."${differsTable}_created"`);

    // Through `migrate`, the phase alone (`--generated`): the exit rule fails it, the deploy's
    // `pnpm db:migrate` (files and phase) would not.
    const migrated = await migrate({
      env: movedEnv(),
      generated: 'only',
      generatedTenantIds: [forged, differs],
      log: quiet,
      retryPauseMs: 50,
    });
    expect(migrated.applied).toEqual([]);
    expect(migrateExitCode('only', migrated)).toBe(1);
    expect(migrateExitCode('also', migrated)).toBe(0);
    const result = migrated.generated as ApplyGeneratedResult;
    expect(result.applied).toEqual([]);
    expect(result.failed.sort((a, b) => a.name.localeCompare(b.name))).toEqual(
      [
        { name: `g_${forgedTable}_create_1`, error: 'table_mismatch' },
        { name: `g_${differsTable}_create_1`, error: 'table_mismatch' },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    );
    for (const [tenantId, plan] of [
      [forged, forgedPlan],
      [differs, differsPlan],
    ] as const) {
      expect(await ledger(tenantId)).toEqual([]);
      expect((await placement(tenantId, plan.typeId))?.state).toBe('planned');
      expect(await platformRow(tenantId, plan.typeId)).toMatchObject({
        ddl_pending: true,
        state: 'planned',
        last_error: { code: 'table_mismatch' },
      });
    }
    expect((await indexes(differsTable)).map((i) => i.name)).not.toContain(
      `${differsTable}_created`,
    );
  });

  it('a forged platform row naming tenant A for a placement of B makes no table at all', async () => {
    const a = await newTenant();
    const b = await newTenant();
    const plan = planOf(newId(), [col('text', true)]);
    // B's placement, with no platform row; A's platform row, with no placement.
    await seed(b, plan, { platformRow: false });
    await pending(a, plan.typeId, 'planned');
    // A's own type in the same run: the transaction does hold A, so what is skipped is B's alone.
    const own = planOf(newId(), [col('text', true)]);
    const ownTable = await seed(a, own);
    const log: string[] = [];
    const result = await applyGeneratedMigrations({
      env: movedEnv(),
      tenantIds: [a],
      log: (line) => log.push(line),
    });
    expect(result).toEqual({ applied: [`g_${ownTable}_create_1`], failed: [] });
    expect(log).toContain(`migrate: generated ${a}/${plan.typeId} skipped: no placement`);
    const present = await tablesOn();
    expect(present).not.toContain(generatedTableName(a, plan.typeId));
    expect(present).not.toContain(generatedTableName(b, plan.typeId));
    // The row needs no DDL: it no longer waits (review S5); its reported state stays.
    expect(await platformRow(a, plan.typeId)).toMatchObject({
      ddl_pending: false,
      state: 'planned',
    });
    expect((await placement(b, plan.typeId))?.state).toBe('planned');
  });

  it('clears ddl_pending of a placement that asks for no DDL', async () => {
    const tenantId = await newTenant();
    const typeId = newId();
    await asTenant(tenantId, (c) =>
      c.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state, flagged_at)
         values ($1, $2, 'flagged', now())`,
        [tenantId, typeId],
      ),
    );
    await pending(tenantId, typeId, 'planned');
    expect(await run([tenantId])).toEqual({ applied: [], failed: [] });
    expect(await platformRow(tenantId, typeId)).toMatchObject({
      ddl_pending: false,
      state: 'flagged',
    });
  });

  it('leaves the row of a tenant whose database id is a member of every object, and goes on', async () => {
    // Before `main` and before every scratch id, so the phase reads it first.
    const databaseId = 'constructor';
    await onPlatform((c) =>
      c.query(
        `insert into platform.databases (id, region, note)
         select $1, d.region, 'TS10AS17 test' from platform.databases d where d.id = 'main'
         on conflict (id) do nothing`,
        [databaseId],
      ),
    );
    const odd = await movedTenant(databaseId);
    try {
      const typeId = newId();
      await pending(odd, typeId, 'planned');
      const tenantId = await newTenant();
      const table = await seed(tenantId, planOf(newId(), [col('numeric', false)]));
      const log: string[] = [];
      const result = await applyGeneratedMigrations({
        env: movedEnv(),
        tenantIds: [odd, tenantId],
        log: (line) => log.push(line),
        retryPauseMs: 50,
      });
      expect(result).toEqual({
        applied: [`g_${table}_create_1`],
        failed: [{ name: `${odd}/${typeId}`, error: 'database_not_reached' }],
      });
      expect(log).toContain(
        `migrate: generated ${odd}/${typeId} failed: database_not_reached: ` +
          'database constructor: it has no migrator credential in the registry',
      );
      expect((await platformRow(odd, typeId))?.ddl_pending).toBe(true);
    } finally {
      await deleteMovedTenants([odd]);
      await onPlatform((c) =>
        c.query('delete from platform.databases where id = $1', [databaseId]),
      );
    }
  });

  it('gives up on a locked platform table after its lock timeout instead of waiting', async () => {
    const tenantId = await newTenant();
    const outcome = await whileHolding(
      'admin',
      'platform',
      movedEnv(),
      (c) => c.query('lock table platform.record_type_moves in access exclusive mode'),
      () => {
        const phase = applyGeneratedMigrations({
          env: movedEnv(),
          tenantIds: [tenantId],
          log: quiet,
          lockTimeoutMs: 200,
          retries: 0,
        }).then(
          () => 'done',
          (e: { code?: string }) => e.code,
        );
        const late = new Promise((r) => setTimeout(() => r('still waiting'), 3000));
        return Promise.race([phase, late]);
      },
    );
    expect(outcome).toBe('55P03');
  });

  describe('two tenant databases', () => {
    let second: ScratchTenantDatabase | undefined;
    beforeAll(async () => {
      second = await scratchTenantDatabase();
    }, 120_000);
    afterAll(async () => {
      await second?.drop();
    }, 60_000);

    it('groups the rows by database_id and applies each in its own database', async () => {
      const db = second as ScratchTenantDatabase;
      const here = await newTenant();
      const there = await newTenant(db.id);
      const herePlan = planOf(newId(), [col('numeric', true)]);
      const therePlan = planOf(newId(), [col('numeric', true)]);
      const hereTable = await seed(here, herePlan);
      const thereTable = await seed(there, therePlan, { target: db.target, env: db.env });
      tables.splice(tables.indexOf(thereTable), 1);
      const result = await run([here, there], db.env);
      expect(result.failed).toEqual([]);
      expect(result.applied.sort()).toEqual(
        [`g_${hereTable}_create_1`, `g_${thereTable}_create_1`].sort(),
      );
      const main = await tablesOn();
      const scratch = await tablesOn(db.target, db.env);
      expect(main).toContain(hereTable);
      expect(main).not.toContain(thereTable);
      expect(scratch).toEqual([thereTable]);
      expect((await ledger(there, db.target, db.env)).map((r) => r.name)).toEqual([
        `g_${thereTable}_create_1`,
      ]);
      expect(await ledger(there)).toEqual([]);
      expect((await placement(there, therePlan.typeId, db.target, db.env))?.state).toBe('created');
      expect(await platformRow(there, therePlan.typeId)).toMatchObject({ ddl_pending: false });
    });

    it('stop point (c): a table without a check, with other grants, with a trigger, or unlogged fails the item', async () => {
      // On the scratch database: a table granted to everyone would be found on `moved` by other files.
      const db = second as ScratchTenantDatabase;
      const onDb = (sql: string) => runSql(sql, db.target, db.env);
      const tenantId = await newTenant(db.id);
      const base = await baseColumns();
      const changes: Record<string, (table: string) => string[]> = {
        'without its checks': (t) => [
          `alter table tenant."${t}" drop constraint "${t}_cv"`,
          `alter table tenant."${t}" drop constraint "${t}_cx"`,
          `alter table tenant."${t}" drop constraint "${t}_c1"`,
        ],
        'with a check that lets more through': (t) => [
          `alter table tenant."${t}" drop constraint "${t}_cv"`,
          `alter table tenant."${t}" add constraint "${t}_cv" check (version >= 0)`,
        ],
        'granted to everyone': (t) => [`grant all on tenant."${t}" to public`],
        'a column granted to everyone': (t) => [`grant select (id) on tenant."${t}" to public`],
        'the app roles revoked': (t) => [`revoke all on tenant."${t}" from erp_client, erp_admin`],
        'with a trigger': (t) => [
          `create trigger probe before update on tenant."${t}" for each row
           execute function suppress_redundant_updates_trigger()`,
        ],
        unlogged: (t) => [`alter table tenant."${t}" set unlogged`],
      };
      const seeded: { what: string; table: string }[] = [];
      for (const [what, change] of Object.entries(changes)) {
        const plan = planOf(newId(), [col('money', false)]);
        const table = await seed(tenantId, plan, { target: db.target, env: db.env });
        tables.splice(tables.indexOf(table), 1);
        await onDb(renderCreate({ tenantId, plan, base, n: 1 }).sql);
        for (const statement of change(table)) await onDb(statement);
        seeded.push({ what, table });
      }
      const result = await run([tenantId], db.env);
      const recorded = seeded.filter((x) => result.applied.includes(`g_${x.table}_create_1`));
      expect(recorded.map((x) => x.what)).toEqual([]);
      expect(result.failed.map((f) => `${f.name} ${f.error}`).sort()).toEqual(
        seeded.map((x) => `g_${x.table}_create_1 table_mismatch`).sort(),
      );
      expect(await ledger(tenantId, db.target, db.env)).toEqual([]);
    });

    // The scratch database is this file's alone: the holder of its migration lock is the phase of
    // the case, and a lock or a session ended here meets no other file.
    const phasePid = (c: SqlRunner) =>
      pollUntil(async () => {
        const [row] = await c.query<{ pid: number }>(
          `select pid from pg_locks where locktype = 'advisory' and granted
              and database = (select oid from pg_database where datname = current_database())`,
        );
        return row?.pid;
      });
    const seedThere = async (tenantId: string): Promise<{ table: string; typeId: string }> => {
      const db = second as ScratchTenantDatabase;
      const plan = planOf(newId(), [col('numeric', true)]);
      const table = await seed(tenantId, plan, { target: db.target, env: db.env });
      tables.splice(tables.indexOf(table), 1);
      return { table, typeId: plan.typeId };
    };

    it('a lock on the placements table fails the items and parity of the tenant; the phase ends normally', async () => {
      const db = second as ScratchTenantDatabase;
      const there = await newTenant(db.id);
      const first = await seedThere(there);
      expect((await run([there], db.env)).applied).toEqual([`g_${first.table}_create_1`]);
      const url = new URL(db.env.CLIENT_TENANT_DATABASE_URL ?? '');
      url.pathname = `/${db.name}`;
      const env = { ...db.env, [`CLIENT_TENANT_DATABASE_URL_${db.id.toUpperCase()}`]: url.href };
      const locked = () =>
        whileHolding(
          'client',
          db.target,
          env,
          (c) => c.query('lock table tenant.record_type_placements in access exclusive mode'),
          () =>
            applyGeneratedMigrations({
              env: db.env,
              tenantIds: [there],
              log: quiet,
              lockTimeoutMs: 200,
              retries: 0,
            }),
        );
      // Nothing asked: parity alone meets the lock.
      expect(await locked()).toEqual({
        applied: [],
        failed: [{ name: `g_parity_${there}`, error: 'ddl_failed' }],
      });
      // An item asked: it meets the lock, and parity does not wait for the same tenant again.
      const next = await seedThere(there);
      const result = await locked();
      expect(result.applied).toEqual([]);
      expect(new Set(result.failed.map((f) => f.name))).toEqual(new Set([`g_${next.table}`]));
      expect(await run([there], db.env)).toEqual({
        applied: [`g_${next.table}_create_1`],
        failed: [],
      });
    });

    it('parity leaves out a tenant whose item met its own lock, says so, and calls none of its tables unclaimed', async () => {
      const db = second as ScratchTenantDatabase;
      const slow = await newTenant(db.id);
      const other = await newTenant(db.id);
      const ofSlow = await seedThere(slow);
      const ofOther = await seedThere(other);
      expect((await run([slow, other], db.env)).failed).toEqual([]);
      // Both tables lack a system column, so parity has work for both tenants.
      for (const { table } of [ofSlow, ofOther]) {
        await runSql(`alter table tenant."${table}" drop column updated_by`, db.target, db.env);
      }
      const next = await seedThere(slow);
      // A run for every tenant of the scratch database alone: `main` names a database without
      // placements here, so no tenant of another file is touched.
      const env: Env = {
        ...db.env,
        MIGRATOR_TENANT_DATABASE_URL: movedEnv().MIGRATOR_PLATFORM_DATABASE_URL,
      };
      const log: string[] = [];
      const result = await whileHolding(
        'migrator',
        db.target,
        db.env,
        async (c) => {
          await c.query("select set_config('app.tenant_id', $1, true)", [slow]);
          await c.query(
            'select 1 from tenant.record_type_placements where type_id = $1 for update',
            [next.typeId],
          );
        },
        () =>
          applyGeneratedMigrations({
            env,
            log: (line) => log.push(line),
            lockTimeoutMs: 200,
            retries: 0,
          }),
      );
      expect(result.applied).toContain(`g_${ofOther.table}_parity_2`);
      expect(result.applied).not.toContain(`g_${ofSlow.table}_parity_2`);
      // Other tests of this file left tenants with refused items in this database: theirs aside.
      const mine = [ofSlow.table, ofOther.table, next.table, slow, other];
      const failed = result.failed.map((f) => f.name);
      expect(failed.filter((name) => mine.some((x) => name.includes(x)))).toEqual([
        `g_${next.table}`,
      ]);
      expect(log.filter((line) => line.includes(`parity of ${slow} `))).toHaveLength(1);
      expect(log.filter((line) => line.includes(`parity ${ofSlow.table}`))).toEqual([]);
      expect(await run([slow], db.env)).toEqual({
        applied: [`g_${next.table}_create_1`, `g_${ofSlow.table}_parity_2`],
        failed: [],
      });
    });

    it('an index build that gives up on an old snapshot leaves the other index builds of the database for the next run, and nothing else', async () => {
      const db = second as ScratchTenantDatabase;
      const b = await newTenant(db.id);
      const c = await newTenant(db.id);
      const madeThere = async (tenantId: string, fields: Column[]) => {
        const plan = planOf(newId(), fields);
        const table = await seed(tenantId, plan, { target: db.target, env: db.env });
        tables.splice(tables.indexOf(table), 1);
        expect((await run([tenantId], db.env)).applied).toEqual([`g_${table}_create_1`]);
        return { plan, table };
      };
      const indexed = (plan: TypeTablePlan, more: Column[] = []) =>
        planOf(plan.typeId, [...plan.columns.map((x) => ({ ...x, indexed: true })), ...more]);
      const ofB = await madeThere(b, [col('numeric', false), col('date', false)]);
      const ofC = await madeThere(c, [col('numeric', false)]);
      await requestPlanChange(b, indexed(ofB.plan), db.target, db.env);
      await requestPlanChange(c, indexed(ofC.plan, [col('date', false)]), db.target, db.env);
      const plannedB = [await seedThere(b), await seedThere(b)];
      const log: string[] = [];
      const result = await whileHolding(
        'migrator',
        db.target,
        db.env,
        async (s) => {
          // A snapshot and no lock on anything of B or C: a report, a backup, another tenant.
          await s.query('set transaction isolation level repeatable read');
          await s.query('select count(*) from meta.schema_migrations');
        },
        () =>
          applyGeneratedMigrations({
            env: db.env,
            tenantIds: [b, c],
            log: (line) => log.push(line),
            lockTimeoutMs: 300,
            retries: 0,
          }),
      );
      expect({ ...result, applied: [...result.applied].sort() }).toEqual({
        applied: [
          ...plannedB.map((x) => `g_${x.table}_create_1`),
          `g_${ofC.table}_columns_2`,
        ].sort(),
        failed: [{ name: `g_${ofB.table}_index_2`, error: 'ddl_failed' }],
      });
      const left = log.filter((line) => line.includes('left for the next run'));
      expect(left).toHaveLength(2);
      expect(left[0]).toContain(`${b}/${ofB.plan.typeId}`);
      expect(left[1]).toContain(`${c}/${ofC.plan.typeId}`);
      expect(await platformRow(b, ofB.plan.typeId)).toMatchObject({ ddl_pending: true });
      expect(await platformRow(c, ofC.plan.typeId)).toMatchObject({
        ddl_pending: true,
        last_error: null,
      });
      expect(await run([b, c], db.env)).toEqual({
        applied: [`g_${ofB.table}_index_2`, `g_${ofB.table}_index_3`, `g_${ofC.table}_index_3`],
        failed: [],
      });
    });

    it('stops when its connection was lost between two statements: the new one does not hold the lock', async () => {
      const db = second as ScratchTenantDatabase;
      const a = await newTenant(db.id);
      const b = await newTenant(db.id);
      const ofA = await seedThere(a);
      const ofB = await seedThere(b);
      const outcome = await whileHolding(
        'migrator',
        db.target,
        db.env,
        async (c) => {
          await c.query("select set_config('app.tenant_id', $1, true)", [a]);
          await c.query('select 1 from tenant.record_type_placements for update');
        },
        async (release) => {
          let paused = () => {};
          const pause = new Promise<void>((r) => {
            paused = r;
          });
          const phase = applyGeneratedMigrations({
            env: db.env,
            tenantIds: [a, b],
            log: (line) => {
              if (line.includes('retrying in')) paused();
            },
            lockTimeoutMs: 200,
            retries: 3,
            retryPauseMs: 1000,
          }).then(
            (r) => ({ applied: r.applied }),
            (e: unknown) => ({ stopped: isConnectionError(e) }),
          );
          // In the pause before a retry the phase's session is idle: its end is no error of a query.
          await pause;
          await withConn(
            'migrator',
            db.target,
            async (c) => c.query('select pg_terminate_backend($1)', [await phasePid(c)]),
            db.env,
          );
          await release();
          return phase;
        },
      );
      expect(outcome).toEqual({ stopped: true });
      const present = await tablesOn(db.target, db.env);
      expect(present).not.toContain(ofA.table);
      expect(present).not.toContain(ofB.table);
      // The next run, with the lock, makes both.
      expect((await run([a, b], db.env)).applied.sort()).toEqual(
        [`g_${ofA.table}_create_1`, `g_${ofB.table}_create_1`].sort(),
      );
    });

    it('looks again under the lock whether a tenant is being moved: its items wait, those of another tenant run', async () => {
      const db = second as ScratchTenantDatabase;
      const [moving, gone, other] = [
        await newTenant(db.id),
        await newTenant(db.id),
        await newTenant(db.id),
      ];
      const ofMoving = [await seedThere(moving), await seedThere(moving)];
      const ofGone = await seedThere(gone);
      const ofOther = await seedThere(other);
      const all = [moving, gone, other];
      const home = (databaseId: string) =>
        onPlatform((c) =>
          c.query('update platform.tenants set database_id = $2 where id = $1', [gone, databaseId]),
        );
      const lock = "hashtextextended('erp:migrate:meta', 0)";
      const log: string[] = [];
      let move: Awaited<ReturnType<typeof movedMove>> | undefined;
      try {
        const phase = await withConn(
          'migrator',
          db.target,
          async (c) => {
            await c.query(`select pg_advisory_lock(${lock})`);
            let running: Promise<ApplyGeneratedResult>;
            try {
              running = applyGeneratedMigrations({
                env: db.env,
                tenantIds: all,
                log: (line) => log.push(line),
                retryPauseMs: 50,
              });
              // It has read its rows when it asks for the lock; the move starts only now, and the
              // move of `gone` is over already.
              await pollUntil(async () => {
                const [row] = await c.query<{ n: number }>(
                  `select count(*)::int as n from pg_stat_activity
                    where datname = current_database() and pid <> pg_backend_pid()
                      and query like '%advisory_lock%'`,
                );
                return row?.n === 1 || undefined;
              });
              move = await movedMove(moving, db.id, 'main');
              await home('main');
            } finally {
              await c.query(`select pg_advisory_unlock(${lock})`);
            }
            return { running };
          },
          db.env,
        );
        expect(await phase.running).toEqual({
          applied: [`g_${ofOther.table}_create_1`],
          failed: [],
        });
        const lines = (tenantId: string) => log.filter((line) => line.includes(tenantId));
        expect(lines(moving)).toEqual([
          `migrate: generated work of ${moving} waits: its move ${move?.id} is in state copying; run this again when the move has ended`,
        ]);
        expect(lines(gone)).toEqual([
          `migrate: generated work of ${gone} waits: it was moved to another database`,
        ]);
        for (const [tenantId, typeId] of [
          ...ofMoving.map((x) => [moving, x.typeId] as const),
          [gone, ofGone.typeId] as const,
        ]) {
          expect(await platformRow(tenantId, typeId)).toEqual({
            ddl_pending: true,
            state: 'planned',
            last_error: null,
          });
        }
      } finally {
        await move?.close();
        await home(db.id);
      }
      const after = await run(all, db.env);
      expect(after.failed).toEqual([]);
      expect(after.applied.sort()).toEqual(
        [...ofMoving, ofGone].map(({ table }) => `g_${table}_create_1`).sort(),
      );
    });

    it('waits for the migration lock without a snapshot: the holder can build an index concurrently', async () => {
      const db = second as ScratchTenantDatabase;
      const there = await newTenant(db.id);
      const { table } = await seedThere(there);
      const lock = "hashtextextended('erp:migrate:meta', 0)";
      const { built, phase } = await withConn(
        'migrator',
        db.target,
        async (c) => {
          await c.query(`select pg_advisory_lock(${lock})`);
          try {
            const phase = run([there], db.env);
            await pollUntil(async () => {
              const [row] = await c.query<{ n: number }>(
                `select count(*)::int as n from pg_stat_activity
                  where datname = current_database() and pid <> pg_backend_pid()
                    and query like '%advisory_lock%'`,
              );
              return row?.n === 1 || undefined;
            });
            const built = await c
              .query('create index concurrently probe_ts10as17 on meta.generated_migrations (kind)')
              .then(
                () => 'built',
                (e: { code?: string }) => e.code,
              );
            return { built, phase };
          } finally {
            await c.query(`select pg_advisory_unlock(${lock})`);
          }
        },
        db.env,
      ).then(async (r) => ({ built: r.built, phase: await r.phase }));
      expect(built).toBe('built');
      expect(phase).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
    });

    it('a release waits for the migration lock without a snapshot: the phase that holds it can build an index concurrently', async () => {
      const db = second as ScratchTenantDatabase;
      const url = db.env[`MIGRATOR_TENANT_DATABASE_URL_${db.id.toUpperCase()}`];
      // The scratch database alone, as a deployment with one database.
      const env: Env = { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url };
      const lock = "hashtextextended('erp:migrate:meta', 0)";
      const { built, release } = await withConn(
        'migrator',
        db.target,
        async (c) => {
          await c.query(`select pg_advisory_lock(${lock})`);
          try {
            const release = migrate({ env, generated: 'skip', log: quiet }).then(
              (r) => ({ applied: r.applied }),
              (e: { code?: string }) => ({ threw: e.code }),
            );
            await pollUntil(async () => {
              const [row] = await c.query<{ n: number }>(
                `select count(*)::int as n from pg_stat_activity
                  where datname = current_database() and pid <> pg_backend_pid()
                    and query like '%advisory_lock%'`,
              );
              return row?.n === 1 || undefined;
            });
            const built = await c
              .query('create index concurrently probe_ts10as19 on meta.generated_migrations (kind)')
              .then(
                () => 'built',
                (e: { code?: string }) => e.code,
              );
            return { built, release };
          } finally {
            await c.query(`select pg_advisory_unlock(${lock})`);
          }
        },
        db.env,
      ).then(async (r) => ({ built: r.built, release: await r.release }));
      expect({ built, release }).toEqual({ built: 'built', release: { applied: [] } });
    });
  });
});

describe('the phase on the test target', () => {
  it('skips platform rows without a placement: migrate exits normally and makes no rt_m_ table', async () => {
    const tenantId = newId();
    const typeId = newId();
    const sql = (text: string, params: unknown[] = []) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    await sql(
      `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
    );
    await sql(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select $1::uuid, 'Generated skip', $2, 'active', d.region, d.id, 'testing'
         from platform.databases d where d.id = 'main'`,
      [tenantId, `g${tenantId.replaceAll('-', '').slice(-14)}`],
    );
    try {
      await sql(
        `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
         values ($1, $2, 'planned', true)`,
        [tenantId, typeId],
      );
      const log: string[] = [];
      const result = await migrate({
        // The databases this run's rows are in (`pnpm test:split` has its own).
        target: process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test',
        generatedTenantIds: [tenantId],
        log: (line) => log.push(line),
        retryPauseMs: 50,
      });
      expect(result.generated).toEqual({ applied: [], failed: [] });
      expect(log).toContain(`migrate: generated ${tenantId}/${typeId} skipped: no placement`);
      const [row] = await sql(
        'select ddl_pending from platform.record_type_moves where tenant_id = $1',
        [tenantId],
      );
      expect(row).toEqual({ ddl_pending: false });
      for (const db of tenantDatabases()) {
        expect(await withConn('migrator', db.target, generatedTablesIn)).toEqual([]);
      }
    } finally {
      await sql('delete from platform.tenants where id = $1', [tenantId]);
    }
  });
});

describe('the flags and the exit rule of pnpm db:migrate', () => {
  it('reads --generated and --no-generated', () => {
    expect(generatedFromArgs(['--target', 'moved'])).toBe('also');
    expect(generatedFromArgs(['--generated', '--target', 'moved'])).toBe('only');
    expect(generatedFromArgs(['--no-generated'])).toBe('skip');
    expect(() => generatedFromArgs(['--generated', '--no-generated'])).toThrow(/exclude/);
  });

  it('never retries a lost connection: a new one would not hold the advisory lock', () => {
    for (const code of [
      'CONNECTION_CLOSED',
      'CONNECTION_ENDED',
      'CONNECT_TIMEOUT',
      '08006',
      '57P01',
    ]) {
      expect(isConnectionError({ code })).toBe(true);
      expect(isRetryable({ code })).toBe(false);
    }
    for (const code of ['55P03', '40001', '40P01', '57014'])
      expect(isRetryable({ code })).toBe(true);
    for (const code of ['42601', '23505', undefined]) expect(isRetryable({ code })).toBe(false);
  });

  it('exits 1 only for the phase alone with a failed item', () => {
    const failed = {
      applied: [],
      retries: 0,
      generated: { applied: [], failed: [{ name: 'g_x', error: 'ddl_failed' }] },
    };
    const clean = { applied: [], retries: 0, generated: { applied: ['g_y'], failed: [] } };
    expect(migrateExitCode('only', failed)).toBe(1);
    expect(migrateExitCode('also', failed)).toBe(0);
    expect(migrateExitCode('only', clean)).toBe(0);
    expect(migrateExitCode('skip', { applied: [], retries: 0 })).toBe(0);
  });
});
