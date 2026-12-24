// Rebuilds the local test databases when they have grown. A test run deletes the tenants of the
// runs before it (prune-test-tenants.mjs), but users, sessions, staff audit and the empty space of
// the indexes stay, and every test that reads whole tables slows down with them until it passes its
// time limit. Emptying the databases takes seconds: they are dropped, `ensure.mjs` makes them again
// and the migrations of the global setup, which run in any case, fill them.
//
// Never while another run uses them: a run holds a shared lock from its global setup to its end
// (`useTestDatabases`), the rebuild needs that lock alone, and it asks for a rename, which
// PostgreSQL refuses while any session is in the database (a run of an older checkout, a server).
// Only ever the test databases by name, on a local server (`assertLocalTestDatabases`).
import { spawnSync } from 'node:child_process';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { literal, psql, root, TEST_LOCKS } from './lib.mjs';
import { assertLocalTestDatabases } from './prune-test-tenants.mjs';

/** The databases of a target, rebuilt together: a tenant's rows are in all of them. */
const DATABASES = {
  test: ['erp_test'],
  split: ['erp_test_platform', 'erp_test_tenant', 'erp_test_tenant_b'],
};

/**
 * The size of one database from which its target is rebuilt. Above what one full run leaves in a
 * new database, below the 624 MB at which the suites that read every table were three times slower
 * (docs/DECISIONS.md, order 165).
 */
export const REBUILD_ABOVE_MB = 400;

/** The name a database has between the rename and its drop. */
const OLD_NAME = /^erp_test(_platform|_tenant|_tenant_b)?_grown_[0-9]+$/;

function ensureDatabases() {
  const r = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('node tools/db/ensure.mjs failed');
}

/**
 * Empties the databases of `target` when one of them is larger than `aboveMb`: `'small'` when none
 * is, `'in use'` when a session is in one of them (nothing changed), else `'rebuilt'`. Throws,
 * nothing changed, unless every URL and host is local. The caller holds the lock alone. `sql` and
 * `ensure` are seams for the test.
 */
export function rebuildGrown(
  target,
  { aboveMb = REBUILD_ABOVE_MB, env = process.env, sql = psql, ensure = ensureDatabases } = {},
) {
  const names = DATABASES[target];
  if (!names) throw new Error(`rebuild-grown: no test target "${target}"`);
  assertLocalTestDatabases(env);
  // What a run that was stopped between the rename and the drop left.
  for (const old of sql('select datname from pg_database').split('\n')) {
    if (OLD_NAME.test(old)) sql(`drop database if exists ${old}`);
  }
  const largest = Number(
    sql(
      `select coalesce(max(pg_database_size(datname)), 0) from pg_database
        where datname in (${names.map(literal).join(', ')})`,
    ),
  );
  if (largest <= aboveMb * 1024 * 1024) return 'small';
  const old = (name) => `${name}_grown_${process.pid}`;
  try {
    // One statement string is one transaction: all of them are moved away, or none.
    sql(names.map((name) => `alter database ${name} rename to ${old(name)}`).join(';\n'));
  } catch (error) {
    if (/being accessed by other users/.test(String(error?.message))) return 'in use';
    throw error;
  }
  for (const name of names) sql(`drop database ${old(name)}`);
  ensure();
  return 'rebuilt';
}

/**
 * Declares that this process uses the test databases, until `end()` is called or the process ends:
 * a shared lock on a connection of its own to the database `postgres`. When no other process holds
 * it, `whenAlone` runs first; its answer is `alone`, undefined when another run is there. Waits
 * while another process rebuilds.
 */
export async function useTestDatabases(whenAlone, { key = TEST_LOCKS.inUse } = {}) {
  assertLocalTestDatabases(process.env);
  const { default: postgres } = await import('postgres');
  const url = new URL(localDbEnv('test').MIGRATOR_PLATFORM_DATABASE_URL);
  url.pathname = '/postgres';
  // One connection for the whole run: the lock is the session's.
  const conn = postgres(url.toString(), {
    max: 1,
    idle_timeout: 0,
    max_lifetime: null,
    onnotice: () => {},
  });
  const lock = [TEST_LOCKS.namespace, key];
  try {
    let alone;
    const [row] = await conn.unsafe('select pg_try_advisory_lock($1, $2) as got', lock);
    if (row.got) {
      alone = await whenAlone();
      // First the shared lock, then the end of the exclusive one: no gap for another process.
      await conn.unsafe('select pg_advisory_lock_shared($1, $2)', lock);
      await conn.unsafe('select pg_advisory_unlock($1, $2)', lock);
    } else {
      await conn.unsafe('select pg_advisory_lock_shared($1, $2)', lock);
    }
    return { alone, end: () => conn.end({ timeout: 5 }) };
  } catch (error) {
    await conn.end({ timeout: 5 });
    throw error;
  }
}
