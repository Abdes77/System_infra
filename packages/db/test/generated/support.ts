// Helpers of every test that makes a generated table (`tenant.rt_m_<40 hex>`, design part 33,
// 2.3 and 2.15). Such a test runs on the local target `moved` (`erp_moved_platform`,
// `erp_moved_tenant`), never on `test`: the frozen catalog tests (`client-role`, `rls-catalog`,
// `sql-isolation`) and the restore manifest test read every table of schema `tenant` there, and
// `no-generated-in-test.test.ts` fails when one appears.
//
// A generated table a test makes is that test's own scratch object: the test drops it in
// `afterAll` (test cleanup only; product code never drops a generated table, docs/DECISIONS.md,
// TS10AS01). The global setup migrates `moved` beside `test`, so `ensureMoved` finds it ready.

import type { SqlRunner } from '../../src/contract.ts';
import { type Env, localDbEnv } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import type { MigrationKind } from '../../src/migrate.ts';
import { defaultMigrationsDir, migrate, readMigrationFiles } from '../../src/migrate.ts';
import { withConn } from '../../src/testing.ts';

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
 * every file recorded, so two processes never race.
 */
export async function ensureMoved(): Promise<void> {
  if ((await movedMissingMigrations()).length === 0) return;
  await migrate({ env: movedEnv(), log: () => {}, retryPauseMs: 50 });
  const still = await movedMissingMigrations();
  if (still.length > 0) throw new Error(`moved is not migrated: ${still.join(', ')}`);
}

/**
 * Inserts a `platform.tenants` row on `erp_moved_platform` as the migrator, with `database_id`
 * `main` (the migrator's own rule: the tenant's rows live in `erp_moved_tenant`), and returns its
 * id. The platform rows of later generated-table tests reference it.
 */
export async function movedTenant(): Promise<string> {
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
           from platform.databases d where d.id = 'main'`,
        [id, `Moved ${subdomain}`, subdomain],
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
