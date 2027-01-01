// Shared by tools/db/*.mjs: how to reach the local PostgreSQL as its superuser, and the fixed
// local roles and databases. Local passwords are not secrets: they only protect a dev machine.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const roles = {
  erp_migrator: 'erp_migrator_local',
  erp_client: 'erp_client_local',
  erp_admin: 'erp_admin_local',
  // Moves work into the job queue: rights on schemas `jobs` and `pgboss` only (tenancy.md §1.8).
  erp_dispatch: 'erp_dispatch_local',
  // Signs in for the monthly import of the place catalogue alone (tenancy.md §1.10).
  erp_finder_import: 'erp_finder_import_local',
};

// A login superuser for the tests of the role checks (assertSafeDbRole); no app code uses it.
// Its name does not start with `erp_`, so queries over the roles of the application skip it.
export const superuser = { name: 'local_superuser', password: 'local_superuser_pw' };

export const databases = [
  'erp_dev',
  'erp_test',
  'erp_test_platform',
  'erp_test_tenant',
  'erp_test_tenant_b',
  // Target `multi` (packages/db/src/env.ts): two tenant databases for every test run.
  'erp_multi_platform',
  'erp_multi_a',
  'erp_multi_b',
  // Target `regions`: the platform database, `main` in region `eu` and `na1` in region `na`.
  // Only created here; tools/db/regions-target.mjs migrates and registers them on first use.
  'erp_reg_platform',
  'erp_reg_eu',
  'erp_reg_na',
  // The target `moved`: tests that make generated tables (design part 33, 2.3).
  'erp_moved_platform',
  'erp_moved_tenant',
];

export function hasCommand(name) {
  return spawnSync('sh', ['-c', `command -v ${name}`], { stdio: 'ignore' }).status === 0;
}

/** Whether `runuser` is there: asked once a process, not before every command. */
let runuser;
const hasRunuser = () => {
  runuser ??= hasCommand('runuser');
  return runuser;
};

/**
 * psql itself where Debian and Ubuntu put it. Their `psql` in the path is a Perl script that looks for
 * the cluster first, which takes three quarters of a call, and a test run makes thousands.
 */
const PSQL_16 = '/usr/lib/postgresql/16/bin/psql';
/** The command `psql`; the script decides after all where somebody names a cluster (`PGCLUSTER`). */
export const psqlCommandName = (env = process.env, exists = existsSync) =>
  !env.PGCLUSTER && exists(PSQL_16) ? PSQL_16 : 'psql';

// The command line that runs `cmd` as the local superuser. As root (the build machine) that is
// the `postgres` operating-system user (`runuser`); elsewhere the current user is expected to be
// one. Run it with `cwd: '/'`: `postgres` may not read the current folder.
export function asPostgres(cmd, args) {
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  return asRoot && hasRunuser() ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]] : [cmd, args];
}

/** The command line that runs `sql` (one text or several) with psql as the local superuser. */
function psqlCommand(sql, db) {
  const commands = [sql].flat().flatMap((text) => ['-c', text]);
  return asPostgres(psqlCommandName(), [
    '-X',
    '-q',
    '-v',
    'ON_ERROR_STOP=1',
    '-At',
    '-d',
    db,
    ...commands,
  ]);
}

// Runs psql as the local superuser over the socket. An array is run one after the other in one
// session, each on its own; the first that fails ends it.
export function psql(sql, { db = 'postgres' } = {}) {
  const [cmd, cmdArgs] = psqlCommand(sql, db);
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    const why = r.error ? r.error.message : r.stderr.trim();
    throw new Error(`psql failed: ${why}`);
  }
  return r.stdout.trim();
}

/** `psql`, but this process goes on meanwhile: its timers and its other connections are served. */
export function psqlAsync(sql, { db = 'postgres' } = {}) {
  const [cmd, cmdArgs] = psqlCommand(sql, db);
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { cwd: '/', stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (text) => {
      out += text;
    });
    child.stderr.setEncoding('utf8').on('data', (text) => {
      err += text;
    });
    child.on('error', (e) => reject(new Error(`psql failed: ${e.message}`)));
    child.on('close', (code, signal) => {
      if (code === 0) resolve(out.trim());
      else reject(new Error(`psql failed: ${err.trim() || (signal ?? `exit ${code}`)}`));
    });
  });
}

/**
 * Drops a scratch database, whoever is connected to it. In a test, use this and not `psql`:
 * `drop database` waits for every backend of the server, one that is still signing its client in
 * included. When that client is another connection of this process, a synchronous psql keeps it from
 * answering, and both wait until `authentication_timeout` (60 s) ends it.
 */
export async function dropDatabase(name) {
  await psqlAsync(`drop database if exists "${name.replaceAll('"', '""')}" with (force)`);
}

export const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

/**
 * Why the variables of `env` may lead `psql` to a server of another machine, or null. What it
 * cannot see is a tunnel on a port of this machine.
 */
export function whyNotLocal(env) {
  const isSet = (value) => value !== undefined && value !== '';
  for (const name of ['PGHOST', 'PGHOSTADDR']) {
    const value = env[name];
    // libpq takes a comma-separated list and tries the next host when one fails: every entry
    // must be local.
    const local = (host) => LOCAL_HOSTS.includes(host) || host.startsWith('/');
    if (isSet(value) && !value.split(',').every(local)) {
      return `${name} is "${value}", not a local host`;
    }
  }
  for (const name of ['PGSERVICE', 'PGSERVICEFILE']) {
    if (isSet(env[name])) return `${name} is set`;
  }
  return null;
}

export function literal(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// True when the server accepts connections.
export function answers() {
  if (hasCommand('pg_isready')) {
    return spawnSync('pg_isready', ['-q'], { stdio: 'ignore' }).status === 0;
  }
  try {
    psql('select 1');
    return true;
  } catch {
    return false;
  }
}

// Names of the roles and databases that do not exist yet.
export function missing() {
  const haveRoles = psql('select rolname from pg_roles').split('\n');
  const haveDbs = psql('select datname from pg_database').split('\n');
  return [
    ...[...Object.keys(roles), superuser.name]
      .filter((r) => !haveRoles.includes(r))
      .map((r) => `role ${r}`),
    ...databases.filter((d) => !haveDbs.includes(d)).map((d) => `database ${d}`),
  ];
}

/**
 * PostgreSQL advisory locks of the test upkeep, two-key form `(namespace, key)` (a space of its
 * own, apart from the one-key locks of the migrations): the delete of closed test tenants, the
 * prune of tenants, job pointers and scratch queues, the build of the scratch template, and
 * `inUse`, which every test run holds shared to its end (rebuild-grown.mjs). An advisory lock is
 * per database, so two vitest processes on one database never run the same upkeep at the same
 * time.
 */
export const TEST_LOCKS = { namespace: 0x7e57, delete: 1, prune: 2, template: 3, inUse: 4 };

/** `sql` preceded by a transaction lock of `kind` (psql runs one `-c` string as one transaction). */
export function lockedSql(kind, sql) {
  const key = TEST_LOCKS[kind];
  if (!Number.isInteger(key)) throw new Error(`unknown test lock "${kind}"`);
  return `select pg_advisory_xact_lock(${TEST_LOCKS.namespace}, ${key});\n${sql}`;
}

/**
 * Runs `fn` over `items`, started in their order and at most `limit` at a time; settles when every call
 * has settled, or with the first error when a call throws.
 */
export async function inParallel(items, limit, fn) {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}
