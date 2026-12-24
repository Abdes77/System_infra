// Shared by tools/db/*.mjs: how to reach the local PostgreSQL as its superuser, and the fixed
// local roles and databases. Local passwords are not secrets: they only protect a dev machine.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const roles = {
  erp_migrator: 'erp_migrator_local',
  erp_client: 'erp_client_local',
  erp_admin: 'erp_admin_local',
  // Moves work into the job queue: rights on schemas `jobs` and `pgboss` only (tenancy.md §1.8).
  erp_dispatch: 'erp_dispatch_local',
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

// The command line that runs `cmd` as the local superuser. As root (the build machine) that is
// the `postgres` operating-system user (`runuser`); elsewhere the current user is expected to be
// one. Run it with `cwd: '/'`: `postgres` may not read the current folder.
export function asPostgres(cmd, args) {
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  return asRoot && hasCommand('runuser')
    ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]]
    : [cmd, args];
}

// Runs psql as the local superuser over the socket. An array is run one after the other in one
// session, each on its own; the first that fails ends it.
export function psql(sql, { db = 'postgres' } = {}) {
  const commands = [sql].flat().flatMap((text) => ['-c', text]);
  const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db, ...commands];
  const [cmd, cmdArgs] = asPostgres('psql', args);
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    const why = r.error ? r.error.message : r.stderr.trim();
    throw new Error(`psql failed: ${why}`);
  }
  return r.stdout.trim();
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
