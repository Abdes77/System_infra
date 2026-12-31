// Target `multi` for the tests of part 30 (docs/design/part-30.md 2.8): a platform database
// (`erp_multi_platform`) and two tenant databases, `erp_multi_a` as `main` and `erp_multi_b` as
// `b`, apart from `test` and `split`, so every test run has two tenant databases. The global setup
// migrates it once per run, registers `b` and sets the flag `logs` of both tenant databases
// (tools/db/global-setup.mjs), so no file depends on another one having run before it; no test file
// migrates it. A test passes
// `await multiEnv()` to `tenantDbFor` and the tools, and makes its tenants with
// `createMultiTenant`, whose cleanup removes the tenant's rows in every database of the target.
import postgres from 'postgres';
import { onTestFinished } from 'vitest';
import { type Env, loadDbEnv, localDbEnv } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { quoteIdent } from '../src/migrate.ts';

/** What the name of every tenant `createMultiTenant` makes starts with. */
const NAME_PREFIX = 'Multi test ';
/** A tenant of an earlier run older than this is deleted by the first `multiEnv` of a process. */
const STALE_AFTER_MINUTES = 60;
/** The plan of the tenants; created when missing. */
const PLAN = 'testing';
/** SQLSTATE foreign_key_violation. */
const FOREIGN_KEY_VIOLATION = '23503';

export interface MultiTenant {
  tenantId: string;
  databaseId: string;
  /** Deletes the tenant everywhere; safe to call again. */
  remove(): Promise<void>;
}

let pruned: Promise<number> | undefined;

/**
 * The environment of target `multi` (`localDbEnv('multi')`). The first call of a process also
 * deletes the tenants of earlier runs that `createMultiTenant` made more than an hour ago (a
 * killed run leaves them).
 */
export async function multiEnv(): Promise<Env> {
  const env = localDbEnv('multi');
  pruned ??= deleteStaleMultiTenants(env);
  await pruned;
  return env;
}

/** Runs `fn` on one connection as the migrator to `url`; the connection ends afterwards. */
async function asMigrator<T>(url: string, fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, max_lifetime: null, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Inserts a tenant placed in the database `databaseId` of `env` (`main` or `b`) into
 * `erp_multi_platform`, as the migrator, with the `platform.databases` row of a further id when
 * missing (as `createTestTenant` does). Inside a running test its removal is registered with
 * `onTestFinished`; elsewhere (a `beforeAll`) the caller calls `remove()` in its `afterAll`.
 */
export async function createMultiTenant(env: Env, databaseId: string): Promise<MultiTenant> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const id = databaseId.toLowerCase();
  if (!tenantUrls[id]) throw new Error(`target multi has no tenant database "${databaseId}"`);
  const tenantId = newId();
  const subdomain = `mt${tenantId.replaceAll('-', '').slice(-14)}`;
  let removing: Promise<void> | undefined;
  const tenant: MultiTenant = {
    tenantId,
    databaseId: id,
    remove: () => {
      removing ??= removeMultiTenant(env, tenantId);
      return removing;
    },
  };
  try {
    onTestFinished(() => tenant.remove());
  } catch {
    // Not inside a running test: the caller removes it.
  }
  await asMigrator(platformUrl, (sql) =>
    sql.begin(async (tx) => {
      await tx.unsafe(
        `insert into platform.databases (id, region, note)
         select $1, region, 'created by createMultiTenant' from platform.databases where id = 'main'
         on conflict (id) do nothing`,
        [id],
      );
      await tx.unsafe(
        `insert into platform.plans (key, name) values ($1, 'Testing') on conflict (key) do nothing`,
        [PLAN],
      );
      const rows = await tx.unsafe(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         select $1::uuid, $2, $3, 'active', d.region, d.id, $4
           from platform.databases d where d.id = $5
         returning database_id`,
        [tenantId, `${NAME_PREFIX}${subdomain}`, subdomain, PLAN, id],
      );
      // The placement trigger keeps an active, accepting shared database; anything else is a
      // setup the caller did not ask for.
      if (rows[0]?.database_id !== id) {
        throw new Error(`createMultiTenant: the tenant was placed in "${rows[0]?.database_id}"`);
      }
    }),
  );
  return tenant;
}

/**
 * Deletes one tenant of target `multi`: in every tenant database its rows of schema `tenant`
 * (`tenant_fn.purge_tenant`), its job rows and its `hosting.tenants` row; then every platform
 * row naming it and the tenant row itself.
 */
export async function removeMultiTenant(env: Env, tenantId: string): Promise<void> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  for (const url of new Set(Object.values(tenantUrls))) {
    await asMigrator(url, (sql) =>
      sql.begin(async (tx) => {
        // `jobs.due` and `hosting.tenants` bind their owner too (forced row-level security).
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await tx.unsafe('select tenant_fn.purge_tenant($1::uuid)', [tenantId]);
        const [present] = await tx.unsafe(
          `select to_regclass('jobs.due') is not null as due,
                  to_regclass('jobs.failures') is not null as failures,
                  to_regclass('hosting.tenants') is not null as hosting`,
        );
        if (present?.due) await tx.unsafe('delete from jobs.due where tenant_id = $1', [tenantId]);
        if (present?.failures) {
          await tx.unsafe('delete from jobs.failures where tenant_id = $1', [tenantId]);
        }
        if (present?.hosting) {
          await tx.unsafe('select hosting.set_state($1::uuid, null, null)', [tenantId]);
        }
      }),
    );
  }
  await asMigrator(platformUrl, async (sql) => {
    const tables = await sql.unsafe(
      `select c.table_name from information_schema.columns c
         join information_schema.tables t
           on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'platform' and c.column_name = 'tenant_id'
          and t.table_type = 'BASE TABLE'
        order by 1`,
    );
    // Rows that reference each other go over a few passes, in whatever order the catalog lists.
    let left = tables.map((t) => String(t.table_name));
    for (let pass = 0; pass < 5 && left.length > 0; pass++) {
      const blocked: string[] = [];
      for (const table of left) {
        try {
          await sql.unsafe(`delete from platform.${quoteIdent(table)} where tenant_id = $1`, [
            tenantId,
          ]);
        } catch (error) {
          if ((error as { code?: string }).code !== FOREIGN_KEY_VIOLATION) throw error;
          blocked.push(table);
        }
      }
      left = blocked;
    }
    await sql.unsafe('delete from platform.tenants where id = $1::uuid', [tenantId]);
  });
}

/** Deletes the tenants `createMultiTenant` made more than an hour ago; answers how many. */
async function deleteStaleMultiTenants(env: Env): Promise<number> {
  const { platformUrl } = loadDbEnv('migrator', env);
  const stale = await asMigrator(platformUrl, (sql) =>
    sql.unsafe(
      `select id::text as id from platform.tenants
        where name like $1 and created_at < now() - make_interval(mins => $2::int)
        order by created_at`,
      [`${NAME_PREFIX}%`, STALE_AFTER_MINUTES],
    ),
  );
  for (const row of stale) await removeMultiTenant(env, String(row.id));
  return stale.length;
}
