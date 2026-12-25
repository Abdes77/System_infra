// Keeps the local test database from growing. `pruneTestTenants` closes the active tenants that
// earlier test runs left, so the tests that walk every active tenant (sweep_tenants) stay fast;
// `deleteClosedTestTenants` then deletes closed test tenants with every row they own, except a
// tenant with an open restore run, which it keeps (as `tenants.delete` refuses it). Deleting
// only ever runs against local test databases (`assertLocalTestDatabases`).
//
//   pnpm exec tsx tools/db/prune-test-tenants.mjs --all
//     deletes every closed tenant closed more than 5 minutes ago, no time limit; exit 1 when a
//     tenant failed or is left, or when the guard refused.
import { pathToFileURL } from 'node:url';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { literal, lockedSql, psql, TEST_LOCKS } from './lib.mjs';

export const STALE_AFTER_MINUTES = 5;

/** The platform database of the test target: `erp_test`, or `erp_test_platform` under `split`. */
export function testPlatformDatabase() {
  return process.env.ERP_TEST_ENV === 'split' ? 'erp_test_platform' : 'erp_test';
}

/**
 * The plan of the tenants of the restore tests (`RESTORE_TEST_PLAN` of
 * `packages/server-admin/test/restore/support.ts`), which are made 10 minutes old at once, because
 * a restore goes back only to a time at which its tenant existed.
 */
const BACKDATED_PLAN = 'restore-test';

/** When the id of `t` was made: `newId()` writes the time in milliseconds into its first 48 bits. */
const ID_TIME = `to_timestamp(('x' || lpad(left(replace(t.id::text, '-', ''), 12), 16, '0'))::bit(64)::bigint
                     / 1000.0)`;

/**
 * Closes active tenants created more than `olderThanMinutes` ago; returns how many. A tenant of
 * `BACKDATED_PLAN` is as old as its id: by its `created_at` a vitest process that starts would close
 * the tenants of a restore test running in another one, whose jobs then end `skipped`. Holds the
 * prune lock of the database (`TEST_LOCKS`) for its one transaction.
 */
export function pruneTestTenants(database, olderThanMinutes = STALE_AFTER_MINUTES) {
  if (!Number.isInteger(olderThanMinutes) || olderThanMinutes < 1) {
    throw new Error(`olderThanMinutes must be a positive whole number, got ${olderThanMinutes}`);
  }
  const out = psql(
    lockedSql(
      'prune',
      `with closed as (
       update platform.tenants t
          set status = 'closed', closed_at = now()
        where t.status = 'active'
          and t.created_at < now() - make_interval(mins => ${olderThanMinutes})
          and (t.plan_key <> ${literal(BACKDATED_PLAN)}
               or ${ID_TIME} < now() - make_interval(mins => ${olderThanMinutes}))
        returning 1)
     select count(*) from closed`,
    ),
    { db: database },
  );
  return Number(out.split('\n').pop());
}

// ---------- the guard ----------

const PLATFORM_DATABASES = ['erp_test', 'erp_test_platform'];
const TENANT_DATABASES = ['erp_test', 'erp_test_tenant', 'erp_test_tenant_b'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];
// Parameters of a connection URL that name another host or database than the URL itself.
const REDIRECTING_PARAMS = ['host', 'hostaddr', 'service', 'servicefile', 'dbname', 'database'];

const refuse = (why) => new Error(`prune-test-tenants: refused: ${why}`);
const isSet = (value) => value !== undefined && value !== '';

/**
 * Throws, so that nothing is deleted, unless `env` points only at local test databases:
 * - every variable whose name contains `DATABASE_URL` parses (`new URL`) with the host
 *   `localhost`, `127.0.0.1` or `::1`, no parameter that names another host or database, and a
 *   database of the list: `erp_test` or `erp_test_platform` for a platform URL (a name with
 *   `PLATFORM`), `erp_test`, `erp_test_tenant` or `erp_test_tenant_b` for a tenant URL, either
 *   list for any other name;
 * - `PGHOST` and `PGHOSTADDR`, when set, are a local host or a socket path (start with `/`), each
 *   entry of a comma-separated list, and
 *   `PGSERVICE` and `PGSERVICEFILE` are not set (`psql` follows them);
 * - `APP_ENV`, `VERCEL_ENV` and `NODE_ENV` are not `production`, and no object-store bucket
 *   (`FILES_S3_BUCKET`) is set: the tenant deletion would empty that bucket's prefix.
 * An unset or empty variable is not looked at: it counts as unset, as `@erp/db` reads it.
 */
export function assertLocalTestDatabases(env) {
  for (const name of Object.keys(env)) {
    if (!name.includes('DATABASE_URL') || !isSet(env[name])) continue;
    let url;
    try {
      url = new URL(env[name]);
    } catch {
      throw refuse(`${name} is not a URL`);
    }
    if (!LOCAL_HOSTS.includes(url.hostname)) {
      throw refuse(`${name} names the host "${url.hostname}", not a local one`);
    }
    for (const param of url.searchParams.keys()) {
      if (REDIRECTING_PARAMS.includes(param.toLowerCase())) {
        throw refuse(`${name} carries the parameter "${param}"`);
      }
    }
    let database;
    try {
      database = decodeURIComponent(url.pathname.replace(/^\//, ''));
    } catch {
      throw refuse(`${name} has a database name that cannot be read`);
    }
    const allowed = name.includes('PLATFORM')
      ? PLATFORM_DATABASES
      : name.includes('TENANT')
        ? TENANT_DATABASES
        : [...PLATFORM_DATABASES, ...TENANT_DATABASES];
    if (!allowed.includes(database)) {
      throw refuse(`${name} names the database "${database}", not a local test database`);
    }
  }
  for (const name of ['PGHOST', 'PGHOSTADDR']) {
    const value = env[name];
    // libpq takes a comma-separated list and tries the next host when one fails: every entry
    // must be local.
    const local = (host) => LOCAL_HOSTS.includes(host) || host.startsWith('/');
    if (isSet(value) && !value.split(',').every(local)) {
      throw refuse(`${name} is "${value}", not a local host`);
    }
  }
  for (const name of ['PGSERVICE', 'PGSERVICEFILE']) {
    if (isSet(env[name])) throw refuse(`${name} is set`);
  }
  for (const name of ['APP_ENV', 'VERCEL_ENV', 'NODE_ENV']) {
    if ((env[name] ?? '').trim().toLowerCase() === 'production') {
      throw refuse(`${name} is production`);
    }
  }
  if (isSet((env.FILES_S3_BUCKET ?? '').trim())) {
    throw refuse('FILES_S3_BUCKET is set: the deletion would empty tenant files of that bucket');
  }
}

/**
 * Makes `process.env` ready for the deletion: the guard runs on the environment as the process
 * received it, then the unset variables are filled from the local target (`@erp/db` would
 * otherwise fall back to `erp_dev`), then the guard runs again on the final URLs, which must
 * also name the platform database of the target.
 */
function prepareLocalEnv() {
  assertLocalTestDatabases(process.env);
  const filled = localDbEnv(process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test');
  for (const [name, value] of Object.entries(filled)) {
    if (!isSet(process.env[name])) process.env[name] = value;
  }
  assertLocalTestDatabases(process.env);
  const platform = testPlatformDatabase();
  for (const name of Object.keys(process.env)) {
    if (!name.includes('PLATFORM_DATABASE_URL') || !isSet(process.env[name])) continue;
    const database = new URL(process.env[name]).pathname.replace(/^\//, '');
    if (database !== platform) {
      throw refuse(
        `${name} names the database "${database}", the target's platform database is "${platform}"`,
      );
    }
  }
}

// ---------- deleting ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Closed tenants past both cutoffs, oldest closed first, after the cursor `(closed_at, id)`. */
function listClosed(platform, closedMinutes, createdMinutes, after, limit) {
  const out = psql(
    `select id, closed_at::text from platform.tenants
      where status = 'closed'
        and closed_at < now() - make_interval(mins => ${closedMinutes})
        and created_at < now() - make_interval(mins => ${createdMinutes})
        ${after ? `and (closed_at, id) > (${literal(after.closedAt)}::timestamptz, ${literal(after.id)}::uuid)` : ''}
      order by closed_at, id
      limit ${limit}`,
    { db: platform },
  );
  return out === ''
    ? []
    : out.split('\n').map((line) => {
        const [id, closedAt] = line.split('|');
        return { id, closedAt };
      });
}

function countClosed(platform, closedMinutes, createdMinutes) {
  return Number(
    psql(
      `select count(*) from platform.tenants
        where status = 'closed'
          and closed_at < now() - make_interval(mins => ${closedMinutes})
          and created_at < now() - make_interval(mins => ${createdMinutes})`,
      { db: platform },
    ),
  );
}

/**
 * Removes the pointers and failures of the tenants from `jobs.due` and `jobs.failures`, and their
 * `active` and `read_only` rows of `hosting.tenants` (design part 30, 2.4), which `purge_tenant` leaves
 * (`read_only`: a deletion past its line, chain F repairs 22): a `moved` row (or any other state) stays, since it is what refuses a stale route to the old copy.
 */
function deleteJobRows(database, ids) {
  const list = `array[${ids.map(literal).join(', ')}]::uuid[]`;
  psql(
    `do $$ begin
       if to_regclass('jobs.due') is not null then
         delete from jobs.due where tenant_id = any(${list});
       end if;
       if to_regclass('jobs.failures') is not null then
         delete from jobs.failures where tenant_id = any(${list});
       end if;
       if to_regclass('hosting.tenants') is not null then
         delete from hosting.tenants where tenant_id = any(${list}) and state in ('active', 'read_only');
       end if;
     end $$`,
    { db: database },
  );
}

/** Points the tenants whose database id is not one of `configured` at `main`. */
function pointAtConfiguredDatabase(platform, ids, configured) {
  psql(
    `update platform.tenants set database_id = 'main'
      where id = any(array[${ids.map(literal).join(', ')}]::uuid[])
        and database_id <> all(array[${configured.map(literal).join(', ')}]::text[])`,
    { db: platform },
  );
}

/**
 * Removes what `deleteTenant` leaves in the platform tables that have a `tenant_id` column but no
 * foreign key to `platform.tenants` (`service_credits` today), read from the catalog so that a
 * later table is covered. Runs after `deleteTenant`, as the local superuser.
 */
function deleteStrayPlatformRows(platform, ids) {
  const list = `array[${ids.map(literal).join(', ')}]::uuid[]`;
  psql(
    `do $$ declare t text; begin
       for t in select c.table_name from information_schema.columns c
                 join information_schema.tables x
                   on x.table_schema = c.table_schema and x.table_name = c.table_name
                where c.table_schema = 'platform' and c.column_name = 'tenant_id'
                  and x.table_type = 'BASE TABLE'
       loop
         execute format('delete from platform.%I where tenant_id = any(%L::uuid[])', t, ${list}::text);
       end loop;
     end $$`,
    { db: platform },
  );
}

/**
 * Deletes closed tenants of the test platform database with every row they own, oldest closed
 * first: `closedMinutes` (default 5) and `createdMinutes` (default 0) are the cutoffs, `timeLimitMs`
 * (default none) stops the run between tenants, `onProgress(deleted)` is called every
 * `progressEvery` (default 1000) tenants; `clock` (default `Date.now`) is read for the time limit,
 * `groupSize` (default 25) tenants share one statement for their job rows. For each tenant, in this order: `tenant_fn.purge_tenant`
 * in every tenant database of the target, its rows of `jobs.due` and `jobs.failures` and its
 * `active` or `read_only` row of `hosting.tenants` (never a `moved` one) in every tenant database, then its platform and sign-in rows through `deleteTenant` (which also empties
 * its prefix of the local object store). A tenant that fails is skipped and counted; a second run
 * deletes what the first left. A tenant with an open restore run (`hasOpenRestoreRun`, the check
 * of `tenants.delete`) is kept untouched, its run and staged rows included: `onKept(id, reason)`
 * is called with the reason `restore_open`, and it counts in `left`. Refuses (throws, nothing
 * deleted) unless every URL is local. Returns `{ deleted, failed, left }`; `left` counts the closed
 * tenants past both cutoffs that are still there.
 *
 * The whole run holds the delete lock of the platform database (`TEST_LOCKS`), so two processes
 * never delete at the same time: with `wait` (default true) it waits for the lock; without, it
 * deletes nothing when another process holds it and returns `{ deleted: 0, failed: 0, left, busy:
 * true }`. With no tenant past both cutoffs it answers at once, without the lock. Within a group, `parallel` (default 4) tenants are checked, purged and deleted at once,
 * each tenant still in its own `purge_tenant` call and its own `deleteTenant`, in the order above.
 */
export async function deleteClosedTestTenants(options = {}) {
  const {
    closedMinutes = 5,
    createdMinutes = 0,
    timeLimitMs,
    onProgress,
    progressEvery = 1000,
    groupSize = 25,
    onError,
    onKept,
    clock = Date.now,
    wait = true,
    parallel = 4,
  } = options;
  for (const [name, value] of [
    ['closedMinutes', closedMinutes],
    ['createdMinutes', createdMinutes],
  ]) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${name} must be a whole number from 0, got ${value}`);
    }
  }
  if (timeLimitMs !== undefined && !(timeLimitMs >= 0)) {
    throw new Error(`timeLimitMs must be a number from 0, got ${timeLimitMs}`);
  }
  if (!Number.isInteger(parallel) || parallel < 1) {
    throw new Error(`parallel must be a whole number from 1, got ${parallel}`);
  }
  prepareLocalEnv();

  // Most runs find nothing to delete: no lock and none of the server's modules then (3.5 s).
  if (countClosed(testPlatformDatabase(), closedMinutes, createdMinutes) === 0) {
    return { deleted: 0, failed: 0, left: 0 };
  }

  // Loaded only now, after the guard: they read the URLs of the environment.
  const { tenantDatabases, withConn } = await import('../../packages/db/src/testing.ts');
  const { deleteTenant, hasOpenRestoreRun } = await import(
    '../../packages/server-admin/src/procedures/delete.ts'
  );
  const configured = tenantDatabases().map((d) => d.id);
  const databases = [...new Set(tenantDatabases().map((d) => d.name))];
  const platform = testPlatformDatabase();
  return withConn('migrator', 'platform', async (lock) => {
    const key = [TEST_LOCKS.namespace, TEST_LOCKS.delete];
    if (wait) {
      await lock.query('select pg_advisory_lock($1, $2)', key);
    } else {
      const [row] = await lock.query('select pg_try_advisory_lock($1, $2) as got', key);
      if (!row?.got) {
        return {
          deleted: 0,
          failed: 0,
          left: countClosed(platform, closedMinutes, createdMinutes),
          busy: true,
        };
      }
    }
    // The connection's end releases the lock, also when the run throws.
    return deleteLocked({
      platform,
      databases,
      configured,
      closedMinutes,
      createdMinutes,
      timeLimitMs,
      onProgress,
      progressEvery,
      groupSize,
      onError,
      onKept,
      clock,
      parallel,
      tenantDatabases,
      withConn,
      deleteTenant,
      hasOpenRestoreRun,
    });
  });
}

/** Runs `fn` over `items`, at most `limit` at a time; settles when every call has settled. */
async function inParallel(items, limit, fn) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

/** The body of `deleteClosedTestTenants`, under its lock. */
async function deleteLocked(o) {
  const {
    platform,
    databases,
    configured,
    closedMinutes,
    createdMinutes,
    timeLimitMs,
    onProgress,
    progressEvery,
    groupSize,
    onError,
    onKept,
    clock,
    parallel,
    tenantDatabases,
    withConn,
    deleteTenant,
    hasOpenRestoreRun,
  } = o;
  const started = clock();
  const timeUp = () => timeLimitMs !== undefined && clock() - started >= timeLimitMs;
  const fail = (id, error) => {
    failed += 1;
    onError?.(id, error);
  };

  let deleted = 0;
  let failed = 0;
  let after = null;
  let stopped = false;
  while (!stopped) {
    const batch = listClosed(platform, closedMinutes, createdMinutes, after, groupSize);
    if (batch.length === 0) break;
    after = batch[batch.length - 1];

    // 1. the tenant's rows in every tenant database: `tenant_fn.purge_tenant`, one call per
    // tenant and database, over `parallel` connections per database for the whole group
    const candidates = [];
    for (const { id } of batch) {
      if (timeUp()) {
        stopped = true;
        break;
      }
      if (!UUID.test(id)) throw new Error(`prune-test-tenants: unexpected tenant id "${id}"`);
      candidates.push(id);
    }
    // A tenant with an open restore run is kept whole: `tenants.delete` refuses it too.
    const open = new Map();
    await inParallel(candidates, parallel, async (id) => {
      try {
        open.set(id, await hasOpenRestoreRun(id));
      } catch (error) {
        open.set(id, error);
      }
    });
    const taken = [];
    for (const id of candidates) {
      const answer = open.get(id);
      if (answer instanceof Error || typeof answer !== 'boolean') fail(id, answer);
      else if (answer) onKept?.(id, 'restore_open');
      else taken.push(id);
    }
    const purged = new Set(taken);
    for (const database of tenantDatabases()) {
      if (purged.size === 0) break;
      const ids = [...purged];
      const lanes = Array.from({ length: Math.min(parallel, ids.length) }, (_, n) =>
        ids.filter((_, i) => i % parallel === n),
      );
      await Promise.all(
        lanes.map(async (lane) => {
          try {
            await withConn('admin', database.target, async (conn) => {
              for (const id of lane) {
                try {
                  await conn.query('select tenant_fn.purge_tenant($1::uuid)', [id]);
                } catch (error) {
                  purged.delete(id);
                  fail(id, error);
                }
              }
            });
          } catch (error) {
            // the database could not be reached: none of this lane is purged there
            for (const id of lane) {
              if (purged.delete(id)) fail(id, error);
            }
          }
        }),
      );
    }
    if (purged.size === 0) continue;

    // 2. its job pointers and failures and its `active` hosting row: `tenant_id` columns that
    // purge_tenant does not reach
    let ready = [...purged];
    try {
      for (const database of databases) deleteJobRows(database, ready);
    } catch (error) {
      for (const id of purged) fail(id, error);
      ready = [];
    }

    // 3. its platform and sign-in rows, and its object-store prefix. A tenant whose database id
    // names a database this target does not have (a test made it) is pointed at `main` first: its
    // rows are gone from every tenant database already, and `deleteTenant` purges once more in
    // the tenant's own database.
    try {
      pointAtConfiguredDatabase(platform, ready, configured);
    } catch (error) {
      for (const id of ready) fail(id, error);
      continue;
    }
    const done = new Set();
    await inParallel(ready, parallel, async (id) => {
      try {
        // Local test tenants: their Stripe ids are stand-ins, nothing to cancel at Stripe.
        await deleteTenant(id, undefined, { cancelSubscriptions: false });
        done.add(id);
      } catch (error) {
        fail(id, error);
      }
    });
    const gone = ready.filter((id) => done.has(id));
    if (gone.length === 0) continue;
    try {
      deleteStrayPlatformRows(platform, gone);
    } catch (error) {
      for (const id of gone) fail(id, error);
      continue;
    }
    for (const id of gone) {
      deleted += 1;
      if (onProgress && deleted % progressEvery === 0) onProgress(deleted);
    }
  }
  return {
    deleted,
    failed,
    left: countClosed(platform, closedMinutes, createdMinutes),
  };
}

// ---------- the command ----------

async function main(argv) {
  if (!argv.includes('--all')) {
    console.error('usage: pnpm exec tsx tools/db/prune-test-tenants.mjs --all');
    return 2;
  }
  try {
    const { deleted, failed, left } = await deleteClosedTestTenants({
      onProgress: (n) => console.log(`prune-test-tenants: ${n} tenants deleted so far`),
      onError: (id, error) =>
        console.error(`prune-test-tenants: tenant ${id} not deleted: ${error?.message ?? error}`),
      onKept: (id, reason) =>
        console.error(`prune-test-tenants: tenant ${id} kept: ${reason} (an open restore run)`),
    });
    console.log(
      `prune-test-tenants: deleted ${deleted}, failed ${failed}, left ${left} closed tenants past the cutoff`,
    );
    return failed === 0 && left === 0 ? 0 : 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The connection pools of the product code stay open until they idle out: leave now.
  process.exit(await main(process.argv.slice(2)));
}
