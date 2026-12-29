// Rebuilds the local test databases when they have grown. A test run deletes the tenants of the
// runs before it (prune-test-tenants.mjs), but users, sessions, staff audit and the empty space of
// the indexes stay, and every test that reads whole tables slows down with them until it passes its
// time limit. Emptying the databases takes seconds: they are dropped, `ensure.mjs` makes them again
// and the migrations of the global setup, which run in any case, fill them.
//
// Not beside another run. Every run holds a shared lock from its global setup to its end
// (`useTestDatabases`), and the rebuild needs that lock alone. A run of a checkout from before the
// lock (24 December 2026) holds none: it is seen as a vitest process of this machine, as a session
// that comes to the databases while the rebuild watches them, or as one that is there at the
// rename, which PostgreSQL then refuses. No session is ever forced out.
//
// Only the test databases by name, and only on the local server that holds the lock: every
// statement that drops or renames runs in a session that has just proved both.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { localDbEnv } from '../../packages/db/src/env.ts';
import { literal, psql, root, TEST_LOCKS } from './lib.mjs';
import { assertLocalTestDatabases } from './prune-test-tenants.mjs';

/** The databases of a target, rebuilt together: a tenant's rows are in all of them. */
const DATABASES = {
  test: ['erp_test'],
  split: ['erp_test_platform', 'erp_test_tenant', 'erp_test_tenant_b'],
  moved: ['erp_moved_platform', 'erp_moved_tenant'],
};

/**
 * The size of one database from which its target is rebuilt. A new one has 25 MB; one full
 * `pnpm verify` leaves 403 MB and 3,000 tenants, about what made the suites that read every table
 * three times slower (docs/DECISIONS.md, order 165). So a full run is followed by a rebuild, which
 * takes seconds, and a few files run again and again are not.
 */
export const REBUILD_ABOVE_MB = 300;

/** How long the rebuild watches for a session that comes to the databases. */
export const WATCH_MS = 3_000;

/** The name a database has between the rename and its drop. */
const OLD_NAME = /^erp_(test(_platform|_tenant|_tenant_b)?|moved_(platform|tenant))_grown_[0-9]+$/;

function ensureDatabases() {
  const r = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('node tools/db/ensure.mjs failed');
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The processes of this machine: id, parent and command line; none where there is no `/proc`. */
function processes() {
  let names = [];
  try {
    names = readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name));
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    try {
      const parent = /^PPid:\s+([0-9]+)$/m.exec(readFileSync(`/proc/${name}/status`, 'utf8'));
      const args = readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0');
      return [{ pid: Number(name), parent: Number(parent?.[1]), args }];
    } catch {
      return []; // it ended meanwhile
    }
  });
}

/**
 * The vitest processes of `list` that are not of this run: neither `self`, nor what started it,
 * nor what it started.
 */
export function otherVitests(list, self = process.pid) {
  const parentOf = new Map(list.map((p) => [p.pid, p.parent]));
  const lineOf = (pid) => {
    const line = new Set();
    for (let at = pid; at && !line.has(at); at = parentOf.get(at)) line.add(at);
    return line;
  };
  const own = lineOf(self);
  return list
    .filter(({ args }) => /(^|\/)node$/.test(args[0] ?? '') && args.some((a) => /vitest/.test(a)))
    .map((p) => p.pid)
    .filter((pid) => !own.has(pid) && !lineOf(pid).has(self));
}

/**
 * Refuses an environment that leads `psql` to another server or another user than the local ones.
 * What it cannot see (a tunnel on the port of the local server) `proof` refuses.
 */
function assertLocalServer(env) {
  assertLocalTestDatabases(env);
  if (env.PGPORT && env.PGPORT !== '5432') {
    throw new Error(`rebuild-grown: refused: PGPORT is "${env.PGPORT}", not 5432`);
  }
  if (env.PGUSER && env.PGUSER !== 'postgres') {
    throw new Error(`rebuild-grown: refused: PGUSER is "${env.PGUSER}", not postgres`);
  }
}

/**
 * SQL that fails unless its session came over a local socket to the server on which the backend
 * `lock.pid` holds the lock `lock.key` alone. In front of a statement, in the same session.
 */
export function proof(lock) {
  if (!Number.isInteger(lock?.pid) || !Number.isInteger(lock?.key)) {
    throw new Error('rebuild-grown: the caller must hold the lock');
  }
  return `do $$ begin
    if inet_server_addr() is not null then
      raise exception 'rebuild-grown: not a local socket connection';
    end if;
    if not exists (
      select 1 from pg_locks
       where locktype = 'advisory' and granted and mode = 'ExclusiveLock' and objsubid = 2
         and classid = ${TEST_LOCKS.namespace} and objid = ${lock.key} and pid = ${lock.pid})
    then
      raise exception 'rebuild-grown: this server does not hold the lock of the test databases';
    end if;
  end $$`;
}

/**
 * Empties the databases of `target` when one of them is larger than `aboveMb`: `'small'` when none
 * is, `'in use'` when another run or a session is seen (nothing changed), else `'rebuilt'`.
 * Throws, nothing changed, unless every URL and host is local and `lock` (the backend and the key
 * of the lock held alone, from `useTestDatabases`) is held on the very server. `sql` (as `psql`:
 * an array is one session), `ensure`, `others` and `wait` are seams for the test.
 */
export function rebuildGrown(
  target,
  lock,
  {
    aboveMb = REBUILD_ABOVE_MB,
    env = process.env,
    sql = psql,
    ensure = ensureDatabases,
    others = () => otherVitests(processes()),
    wait = sleep,
  } = {},
) {
  const names = DATABASES[target];
  if (!names) throw new Error(`rebuild-grown: no test target "${target}"`);
  assertLocalServer(env);
  const proven = proof(lock);
  const inTarget = `datname in (${names.map(literal).join(', ')})`;
  const left = sql('select datname from pg_database')
    .split('\n')
    .filter((name) => OLD_NAME.test(name));
  const largest = Number(
    sql(`select coalesce(max(pg_database_size(datname)), 0) from pg_database where ${inTarget}`),
  );
  // What a run that was stopped between the rename and the drop left.
  for (const old of left) sql([proven, `drop database if exists ${old}`]);
  if (largest <= aboveMb * 1024 * 1024) return 'small';

  if (others().length > 0) return 'in use';
  // How many sessions ever came (counted since the statistics began), and how many are there.
  const seen = () =>
    sql(
      `select coalesce(sum(sessions), 0) || '/' || coalesce(sum(numbackends), 0)
         from pg_stat_database where ${inTarget}`,
    );
  const before = seen();
  if (!before.endsWith('/0')) return 'in use';
  wait(WATCH_MS);
  if (seen() !== before) return 'in use';

  const old = (name) => `${name}_grown_${process.pid}`;
  try {
    // One statement string is one transaction: all of them are moved away, or none.
    const rename = names.map((name) => `alter database ${name} rename to ${old(name)}`).join(';\n');
    // The refusal is told from another failure by its text.
    sql([proven, `set lc_messages = 'C'`, rename]);
  } catch (error) {
    if (/being accessed by other users/.test(String(error?.message))) return 'in use';
    throw error;
  }
  for (const name of names) sql([proven, `drop database ${old(name)}`]);
  ensure();
  return 'rebuilt';
}

/**
 * Declares that this process uses the test databases, until `end()` is called or the process ends:
 * a shared lock on a connection of its own to the local server, in every environment. When no
 * other process holds it, `whenAlone` runs first, with the backend and the key of the lock held
 * alone; its answer is `alone`, undefined when another run is there. What it throws is `failure`:
 * the lock is held all the same. Waits while another process rebuilds.
 */
export async function useTestDatabases(whenAlone, { key = TEST_LOCKS.inUse } = {}) {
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
    let failure;
    const [row] = await conn.unsafe(
      'select pg_try_advisory_lock($1, $2) as got, pg_backend_pid() as pid',
      lock,
    );
    if (row.got) {
      try {
        alone = await whenAlone({ pid: Number(row.pid), key });
      } catch (error) {
        failure = error;
      }
      // First the shared lock, then the end of the exclusive one: no gap for another process.
      await conn.unsafe('select pg_advisory_lock_shared($1, $2)', lock);
      await conn.unsafe('select pg_advisory_unlock($1, $2)', lock);
    } else {
      await conn.unsafe('select pg_advisory_lock_shared($1, $2)', lock);
    }
    return { alone, failure, end: () => conn.end({ timeout: 5 }) };
  } catch (error) {
    await conn.end({ timeout: 5 });
    throw error;
  }
}
