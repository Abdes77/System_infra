// Helpers of every test that makes a generated table (`tenant.rt_m_<40 hex>`, design part 33,
// 2.3 and 2.15). Such a test runs on the local target `moved` (`erp_moved_platform`,
// `erp_moved_tenant`), never on `test`: the frozen catalog tests (`client-role`, `rls-catalog`,
// `sql-isolation`) and the restore manifest test read every table of schema `tenant` there, and
// `no-generated-in-test.test.ts` fails when one appears.
//
// A generated table a test makes is that test's own scratch object: the test drops it in
// `afterAll` (test cleanup only; product code never drops a generated table, docs/DECISIONS.md,
// TS10AS01). The global setup migrates `moved` beside `test`, so `ensureMoved` finds it ready.

import { spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import type { DbTarget, SqlRunner } from '../../src/contract.ts';
import { type Env, localDbEnv } from '../../src/env.ts';
import { generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import type { MigrationKind } from '../../src/migrate.ts';
import { defaultMigrationsDir, migrate, readMigrationFiles } from '../../src/migrate.ts';
import { createFromScratchTemplate, withConn } from '../../src/testing.ts';

/** The environment of the `moved` target: connect with it through `withConn(role, target, fn, env)`. */
export function movedEnv(): Env {
  return localDbEnv('moved');
}

/**
 * The migration files `moved` lacks, as `platform/<name>` and `tenant/<name>`; an empty list when
 * both databases answer and `meta.schema_migrations` holds every file. A database that does not
 * answer counts every file of its kind as missing.
 */
export async function movedMissingMigrations(): Promise<string[]> {
  const env = movedEnv();
  const missing: string[] = [];
  for (const [kind, target] of [
    ['platform', 'platform'],
    ['tenant', 'tenant'],
  ] as const satisfies readonly [MigrationKind, 'platform' | 'tenant'][]) {
    const files = readMigrationFiles(defaultMigrationsDir, kind).map((f) => f.name);
    let have = new Set<string>();
    try {
      have = await withConn(
        'migrator',
        target,
        async (conn) => {
          const rows = await conn.query<{ name: string }>(
            'select name from meta.schema_migrations where kind = $1',
            [kind],
          );
          return new Set(rows.map((r) => r.name));
        },
        env,
      );
    } catch {
      // not created, or not migrated: every file is missing
    }
    for (const name of files) if (!have.has(name)) missing.push(`${kind}/${name}`);
  }
  return missing;
}

/**
 * Makes sure both databases of `moved` answer and hold every migration. It migrates only when
 * not, through the migrator, which takes its advisory lock: a second process waits and then finds
 * every file recorded, so two processes never race. Then the tables of killed runs go.
 */
export async function ensureMoved(): Promise<void> {
  await migrateMoved();
  await dropStaleGeneratedTables();
}

async function migrateMoved(): Promise<void> {
  if ((await movedMissingMigrations()).length === 0) return;
  // The files alone: a test runs the generated phase for its own tenants only.
  await migrate({ env: movedEnv(), log: () => {}, retryPauseMs: 50, generated: 'skip' });
  const still = await movedMissingMigrations();
  if (still.length > 0) throw new Error(`moved is not migrated: ${still.join(', ')}`);
}

/**
 * Inserts a `platform.tenants` row on `erp_moved_platform` as the migrator, with `database_id`
 * `main` (the migrator's own rule: the tenant's rows live in `erp_moved_tenant`) or the one given,
 * and returns its id. The platform rows of later generated-table tests reference it.
 */
export async function movedTenant(databaseId = 'main'): Promise<string> {
  const id = newId();
  const subdomain = `m${id.replaceAll('-', '').slice(-14)}`;
  await withConn(
    'migrator',
    'platform',
    async (conn) => {
      await conn.query(
        `insert into platform.plans (key, name) values ('testing', 'Testing')
         on conflict (key) do nothing`,
      );
      await conn.query(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         select $1::uuid, $2, $3, 'active', d.region, d.id, 'testing'
           from platform.databases d where d.id = $4`,
        [id, `Moved ${subdomain}`, subdomain, databaseId],
      );
    },
    movedEnv(),
  );
  return id;
}

/**
 * The names of the generated tables (`tenant.rt_m_…`) in the database `conn` is on: schema
 * `tenant`, ordinary and partitioned tables (`relkind` `r` and `p`), the `_` escaped so it is
 * not a wildcard. It is the guard's query, exported so the K1 suite can run it on a scratch
 * database.
 */
export async function generatedTablesIn(conn: SqlRunner): Promise<string[]> {
  const rows = await conn.query<{ name: string }>(
    `select c.relname as name
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant'
        and c.relkind in ('r', 'p')
        and c.relname like 'rt\\_m\\_%' escape '\\'
      order by c.relname`,
  );
  return rows.map((r) => r.name);
}

/** The advisory lock of the migration runner and of the generated phase (`erp:migrate:<schema>`). */
const MIGRATE_LOCK = 'erp:migrate:meta';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Runs `fn` while the session of `conn` holds the lock of the migration runner and the generated
 * phase, so it never meets a phase or a drop of generated tables half way (test steps only: the
 * drops below, and a purge of a tenant on `moved`, which walks every table of schema `tenant`).
 * The lock is taken with `pg_try_advisory_lock` in a short retry loop, never a waiting lock
 * statement: a session that waits on a lock holds a snapshot, and the phase's `create index
 * concurrently` waits for every older snapshot of the database, while the phase holds the lock: a
 * deadlock.
 */
export async function underGeneratedLock<T>(conn: SqlRunner, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const [row] = await conn.query<{ ok: boolean }>(
      'select pg_try_advisory_lock(hashtextextended($1, 0)) as ok',
      [MIGRATE_LOCK],
    );
    if (row?.ok) break;
    if (attempt >= 200) throw new Error('the migration lock stayed taken for 20 s');
    await sleep(100);
  }
  try {
    return await fn();
  } finally {
    await conn.query('select pg_advisory_unlock(hashtextextended($1, 0))', [MIGRATE_LOCK]);
  }
}

/**
 * Drops generated tables a test made (test cleanup only), as the migrator, under the lock of the
 * migration runner and the generated phase (`underGeneratedLock`).
 */
export async function dropGeneratedTables(
  tables: readonly string[],
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<void> {
  const names = tables.filter((t) => /^rt_m_[0-9a-f]{40}$/.test(t));
  if (names.length !== tables.length) throw new Error('not a generated table name');
  if (names.length === 0) return;
  await withConn(
    'migrator',
    target,
    (conn) =>
      underGeneratedLock(conn, async () => {
        for (const name of names) await conn.query(`drop table if exists tenant."${name}"`);
      }),
    env,
  );
}

/** Longer than any test run takes: a generated table of an older tenant has no test any more. */
const STALE_TABLE_MS = 3 * 60 * 60 * 1000;

/**
 * Drops the generated tables a killed run left behind: it never came to its `afterAll`, and the
 * phase makes no table once a database holds `max_tables_per_database` of them (TS10BS12), so
 * leftovers would end every later run. The age is that of the tenant in the table's comment (its id
 * holds the time it was made); a table without one is left. Answers the names dropped.
 */
export async function dropStaleGeneratedTables(
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<string[]> {
  const rows = await withConn(
    'migrator',
    target,
    (conn) =>
      conn.query<{ name: string; tenant: string }>(
        `select c.relname::text as name,
                substring(obj_description(c.oid, 'pg_class')
                          from '"tenantId":"([0-9a-f-]{36})"') as tenant
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind = 'r' and c.relname ~ '^rt_m_[0-9a-f]{40}$'
            and obj_description(c.oid, 'pg_class') ~ '"tenantId":"[0-9a-f-]{36}"'`,
      ),
    env,
  );
  const madeAt = (id: string) => Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);
  const stale = rows
    .filter((row) => madeAt(row.tenant) < Date.now() - STALE_TABLE_MS)
    .map((row) => row.name);
  await dropGeneratedTables(stale, target, env);
  return stale;
}

/**
 * Deletes what a generated-table test wrote for its tenants on one tenant database of `moved`:
 * their ledger rows, column rows and placements (as the migrator, each tenant set in turn, as row
 * security asks).
 */
export async function deleteMovedRows(
  tenantIds: readonly string[],
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<void> {
  if (tenantIds.length === 0) return;
  await withConn(
    'migrator',
    target,
    async (conn) => {
      await conn.query('delete from meta.generated_migrations where tenant_id = any ($1::uuid[])', [
        tenantIds,
      ]);
      for (const id of tenantIds) {
        await conn.query("select set_config('app.tenant_id', $1, false)", [id]);
        await conn.query('delete from tenant.record_type_columns where tenant_id = $1', [id]);
        await conn.query('delete from tenant.record_type_placements where tenant_id = $1', [id]);
      }
      await conn.query("select set_config('app.tenant_id', '', false)");
    },
    env,
  );
}

/** Deletes platform tenants of `moved` (their move rows go by cascade). */
export async function deleteMovedTenants(tenantIds: readonly string[]): Promise<void> {
  if (tenantIds.length === 0) return;
  await withConn(
    'migrator',
    'platform',
    (conn) => conn.query('delete from platform.tenants where id = any ($1::uuid[])', [tenantIds]),
    movedEnv(),
  );
}

/**
 * A whole number of `length` random digits, for a `numeric` column: at 8,000 digits (4,000 bytes that
 * do not compress) no btree entry holds it, so the build of its index ends invalid.
 */
export function randomDigits(length: number): string {
  let digits = '1';
  while (digits.length < length) digits += String(randomInt(1e9)).padStart(9, '0');
  return digits.slice(0, length);
}

/** What every scratch tenant database of these tests is named with. */
export const SCRATCH_TENANT_PREFIX = 'erp_t10a_apply_';

/** One statement as the local superuser in database `postgres` (as tools/db/lib.mjs does). */
function superuserPsql(sql: string): string {
  const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', 'postgres', '-c', sql];
  const asRoot = process.getuid?.() === 0;
  const hasRunuser =
    spawnSync('sh', ['-c', 'command -v runuser'], { stdio: 'ignore' }).status === 0;
  const [cmd, cmdArgs] =
    asRoot && hasRunuser ? ['runuser', ['-u', 'postgres', '--', 'psql', ...args]] : ['psql', args];
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(`psql failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  return r.stdout.trim();
}

/**
 * What the scratch database of the guard case of `no-generated-in-test.test.ts` is named with: a
 * prefix of its own, so neither file's clean-up of stale databases drops the other's.
 */
export const SCRATCH_GUARD_PREFIX = 'erp_t10a_guard_';

/**
 * What the scratch database of the guard case of the K1 suite
 * (`packages/server/test/isolation/record-type-moves.test.ts`, TS10AS09) is named with: a prefix
 * of its own, for the same reason.
 */
export const SCRATCH_K1_PREFIX = 'erp_t10a_kone_';

/**
 * The prefixes of the scratch databases of the parity and replay tests (TS10AS12): one per test
 * file and side, none a prefix of another, so the stale-drop of one file never drops a database
 * another file (running at the same time) uses.
 */
export const SCRATCH_PARITY_PREFIX = 'erp_t10a_parity_';
export const SCRATCH_REPLAY_FROM_PREFIX = 'erp_t10a_rfrom_';
export const SCRATCH_REPLAY_TO_PREFIX = 'erp_t10a_rto_';

/**
 * The scratch tenant databases with `prefix` that exist (a killed run leaves one); default: those
 * of `apply`.
 */
export function scratchTenantDatabases(prefix = SCRATCH_TENANT_PREFIX): string[] {
  if (!/^erp_t10a_[a-z]+_$/.test(prefix)) throw new Error('not a scratch prefix');
  const like = prefix.replaceAll('_', '\\_');
  return superuserPsql(`select datname from pg_database where datname like '${like}%' order by 1`)
    .split('\n')
    .filter(Boolean);
}

export interface ScratchTenantDatabase {
  /** The database id in `platform.databases` of `moved` and in the URLs of `env`. */
  id: string;
  name: string;
  /** `moved`'s variables plus the migrator's, the client's and the queue's URL of this database under `id`. */
  env: Env;
  /** The target of `withConn` for this database (with `env`). */
  target: DbTarget;
  /** Drops the database and its `platform.databases` row (its tenants deleted first). */
  drop(): Promise<void>;
}

/**
 * Creates the database `name` as a copy of the run's scratch template or, without one, as a new
 * database migrated with the files alone (every URL of `base` pointed at it).
 */
async function createScratchDatabase(name: string, base: Env): Promise<void> {
  if (createFromScratchTemplate(name, superuserPsql)) return;
  superuserPsql(`create database "${name}" owner erp_migrator`);
  const own: Env = {};
  for (const [key, value] of Object.entries(base)) {
    if (!value) continue;
    const u = new URL(value);
    u.pathname = `/${name}`;
    own[key] = u.toString();
  }
  await migrate({ env: own, log: () => {}, retryPauseMs: 50, generated: 'skip' });
}

/**
 * A tenant database no other test file uses, for the guard case of `no-generated-in-test.test.ts`
 * (and, with `SCRATCH_K1_PREFIX`, of the K1 suite): a copy of the run's scratch template (or a
 * newly migrated database) named `prefix` and 8 hex, reached with `withConn(role, target, fn,
 * env)`. It is not registered in `platform.databases` of `moved`, so nothing of the shared
 * databases changes. Stale ones of earlier runs with that prefix are dropped first; `drop()`
 * drops it.
 */
export async function scratchGuardDatabase(
  prefix = SCRATCH_GUARD_PREFIX,
): Promise<Pick<ScratchTenantDatabase, 'name' | 'env' | 'target' | 'drop'>> {
  for (const stale of scratchTenantDatabases(prefix)) {
    superuserPsql(`drop database if exists "${stale}" with (force)`);
  }
  const tag = randomBytes(4).toString('hex');
  const name = `${prefix}${tag}`;
  const id = `t10g${tag}`;
  const base = movedEnv();
  const url = new URL(base.MIGRATOR_TENANT_DATABASE_URL ?? '');
  url.pathname = `/${name}`;
  const drop = async (): Promise<void> => {
    superuserPsql(`drop database if exists "${name}" with (force)`);
  };
  try {
    await createScratchDatabase(name, base);
  } catch (err) {
    await drop();
    throw err;
  }
  return {
    name,
    env: { ...base, [`MIGRATOR_TENANT_DATABASE_URL_${id.toUpperCase()}`]: url.toString() },
    target: `tenant:${id}` as DbTarget,
    drop,
  };
}

/**
 * A second tenant database for `moved`: a copy of the run's scratch template (or, without one, a
 * new database migrated with the files alone), registered in `platform.databases` of
 * `erp_moved_platform` under an id of its own. Stale ones of earlier runs are dropped first.
 */
export async function scratchTenantDatabase(
  prefix = SCRATCH_TENANT_PREFIX,
): Promise<ScratchTenantDatabase> {
  for (const stale of scratchTenantDatabases(prefix)) {
    superuserPsql(`drop database if exists "${stale}" with (force)`);
  }
  const tag = randomBytes(4).toString('hex');
  const name = `${prefix}${tag}`;
  const id = `t10a${tag}`;
  const base = movedEnv();
  const env: Env = { ...base };
  // The migrator's URL, the app role's for a test that asks as `erp_client`, and the queue's.
  for (const role of ['MIGRATOR', 'CLIENT', 'DISPATCH']) {
    const url = new URL(base[`${role}_TENANT_DATABASE_URL`] ?? '');
    url.pathname = `/${name}`;
    env[`${role}_TENANT_DATABASE_URL_${id.toUpperCase()}`] = url.toString();
  }
  await createScratchDatabase(name, base);
  await withConn(
    'migrator',
    'platform',
    (conn) =>
      conn.query(
        `insert into platform.databases (id, region, note)
         select $1, d.region, 'TS10AS06 test' from platform.databases d where d.id = 'main'`,
        [id],
      ),
    base,
  );
  return {
    id,
    name,
    env,
    target: `tenant:${id}` as DbTarget,
    async drop() {
      await withConn(
        'migrator',
        'platform',
        async (conn) => {
          await conn.query('delete from platform.tenants where database_id = $1', [id]);
          await conn.query('delete from platform.databases where id = $1', [id]);
        },
        base,
      );
      superuserPsql(`drop database if exists "${name}" with (force)`);
    },
  };
}

/** As the migrator on a tenant database of `moved` (or `env`), with `tenantId` set for the session. */
export function asMovedTenant<T>(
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

/** Inserts or sets the platform row of a type on `moved` (`ddl_pending` as given). */
export async function movedPlatformRow(
  tenantId: string,
  typeId: string,
  state: string,
  ddlPending = true,
): Promise<void> {
  await withConn(
    'migrator',
    'platform',
    (c) =>
      c.query(
        `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
         values ($1, $2, $3, $4)
         on conflict (tenant_id, type_id) do update set ddl_pending = $4, state = $3`,
        [tenantId, typeId, state, ddlPending],
      ),
    movedEnv(),
  );
}

/**
 * A placement `planned` with its column rows on the tenant database `target` of `env`, and the
 * platform row `ddl_pending` (as TS10AS06's tests seed one). Answers the table name the phase makes.
 */
export async function seedPlanned(
  tenantId: string,
  plan: TypeTablePlan,
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<string> {
  await asMovedTenant(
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
            column.indexed && column.kind !== 'boolean' && column.kind !== 'jsonb'
              ? 'requested'
              : 'none',
          ],
        );
      }
    },
    target,
    env,
  );
  await movedPlatformRow(tenantId, plan.typeId, 'planned');
  return generatedTableName(tenantId, plan.typeId);
}

/**
 * Writes `next` as the placement's plan and asks for what it adds over the stored rows: a column
 * row `requested` per new field, `index_state` `requested` per field newly indexed; the platform
 * row is set `ddl_pending`.
 */
export async function requestPlanChange(
  tenantId: string,
  next: TypeTablePlan,
  target: DbTarget = 'tenant',
  env: Env = movedEnv(),
): Promise<void> {
  await asMovedTenant(
    tenantId,
    async (c) => {
      await c.query(
        'update tenant.record_type_placements set plan = $2::jsonb where type_id = $1',
        [next.typeId, JSON.stringify(next)],
      );
      const rows = await c.query<{ field_id: string; index_state: string }>(
        `select field_id::text as field_id, index_state from tenant.record_type_columns
          where type_id = $1`,
        [next.typeId],
      );
      const known = new Map(rows.map((r) => [r.field_id, r.index_state]));
      for (const column of next.columns) {
        const state = known.get(column.fieldId);
        if (state === undefined) {
          await c.query(
            `insert into tenant.record_type_columns
               (tenant_id, type_id, field_id, kind, text_class, state, index_state)
             values ($1, $2, $3, $4, $5, 'requested', 'none')`,
            [tenantId, next.typeId, column.fieldId, column.kind, column.text],
          );
        } else if (column.indexed && state === 'none') {
          await c.query(
            `update tenant.record_type_columns set index_state = 'requested'
              where type_id = $1 and field_id = $2`,
            [next.typeId, column.fieldId],
          );
        }
      }
    },
    target,
    env,
  );
  await movedPlatformRow(tenantId, next.typeId, 'created');
}

/**
 * What a generated table is, as the catalog shows it: columns (name, type, not null, default, in
 * order), indexes (name, definition, valid), comment, row security, owner and policy count.
 */
export async function tableShape(conn: SqlRunner, table: string): Promise<unknown> {
  const columns = await conn.query(
    `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
            a.attnotnull as "notNull", pg_get_expr(d.adbin, d.adrelid) as "default"
       from pg_attribute a
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = ('tenant.' || $1)::regclass and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [table],
  );
  const indexes = await conn.query(
    `select c.relname::text as name, pg_get_indexdef(i.indexrelid) as def, i.indisvalid as valid
       from pg_index i join pg_class c on c.oid = i.indexrelid
      where i.indrelid = ('tenant.' || $1)::regclass order by 1`,
    [table],
  );
  const constraints = await conn.query(
    `select conname::text as name, pg_get_constraintdef(oid) as def, convalidated as validated
       from pg_constraint where conrelid = ('tenant.' || $1)::regclass order by 1`,
    [table],
  );
  const [rel] = await conn.query(
    `select obj_description(c.oid, 'pg_class') as comment, c.relrowsecurity as rls,
            c.relforcerowsecurity as forced, pg_get_userbyid(c.relowner)::text as owner,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
       from pg_class c where c.oid = ('tenant.' || $1)::regclass`,
    [table],
  );
  return { columns, indexes, constraints, rel };
}
