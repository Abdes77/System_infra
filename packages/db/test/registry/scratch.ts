// A platform database of its own for a registry test file (TS6AS01, shared with TS6AS02): the
// cases change `platform.databases` rows (state, acceptance, further databases), which in the
// shared test platform database would move or refuse the tenants other files create at the same
// time. The database is a copy of the run's scratch template (`createFromScratchTemplate`), or,
// without one, migrated here as the global setup migrates the template; the file drops it in
// `afterAll`. Names are `<prefix><unix seconds>_<random>`; a file's databases older than 15
// minutes (a killed run) are dropped first.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { DbRole } from '../../src/contract.ts';
import { commandEnv, type Env, loadDbEnv, localDbEnv } from '../../src/env.ts';
import { migrate } from '../../src/migrate.ts';
import { createFromScratchTemplate, LOCAL_SUPERUSER } from '../../src/testing.ts';

/** The timeout of a hook that creates or drops a scratch database. */
export const SCRATCH_TIMEOUT_MS = 120_000;

/** A URL of the run's platform database with another database name, user or password. */
export function platformUrlFor(
  role: DbRole,
  db?: string,
  as?: { name: string; password: string },
): URL {
  const url = new URL(loadDbEnv(role, commandEnv(undefined)).platformUrl);
  if (db !== undefined) url.pathname = `/${db}`;
  if (as) {
    url.username = as.name;
    url.password = as.password;
  }
  return url;
}

/** One statement as the local superuser in the database `postgres` (psql, as the helpers do). */
export function superuserSql(text: string): string {
  // The password travels in the environment of psql, not in its arguments.
  const url = platformUrlFor('migrator', 'postgres', { name: LOCAL_SUPERUSER.name, password: '' });
  const r = spawnSync(
    'psql',
    ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', url.toString(), '-c', text],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD: LOCAL_SUPERUSER.password } },
  );
  if (r.error || r.status !== 0) {
    throw new Error(`psql failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  return r.stdout.trim();
}

/**
 * Creates a scratch platform database named `<prefix><unix seconds>_<random>`. `prefix` is
 * `erp_ts6a_<word>_` (three underscores, so the fourth part of the name is the time).
 */
export async function createScratch(prefix: string): Promise<string> {
  if (!/^erp_ts6a_[a-z]+_$/.test(prefix)) throw new Error(`bad scratch prefix "${prefix}"`);
  const stale = superuserSql(
    `select datname from pg_database
      where datname ~ '^${prefix}[0-9]+_[0-9a-f]+$'
        and split_part(datname, '_', 4)::bigint < extract(epoch from now()) - 900`,
  )
    .split('\n')
    .filter(Boolean);
  for (const name of stale) superuserSql(`drop database if exists "${name}" with (force)`);
  const name = `${prefix}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  if (!createFromScratchTemplate(name, superuserSql)) {
    superuserSql(`create database "${name}" owner erp_migrator`);
    const env: Env = {};
    for (const [key, value] of Object.entries(localDbEnv('test'))) {
      if (!value) continue;
      const url = new URL(value);
      url.pathname = `/${name}`;
      env[key] = url.toString();
    }
    await migrate({ env, log: () => {}, retryPauseMs: 50 });
  }
  return name;
}

/** Drops a scratch database (`with (force)`); safe for a name that is gone. */
export function dropScratch(name: string): void {
  if (name) superuserSql(`drop database if exists "${name}" with (force)`);
}

/** The process environment with every database URL pointed at `db` (for `platformApi`). */
export function envFor(db: string): Env {
  const env: Env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.endsWith('URL') && /^postgres(ql)?:\/\//.test(value)) {
      const url = new URL(value);
      url.pathname = `/${db}`;
      env[key] = url.toString();
    } else {
      env[key] = value;
    }
  }
  return env;
}

/**
 * The variables that route the tenant database `main` of `roles` to the database `db` (its
 * `<ROLE>_TENANT_DATABASE_URL`, with the role's credentials), the platform database unchanged:
 * for `vi.stubEnv` in a test of another package, which may not name the variables (`pnpm check`,
 * db-access). A wrong registry URL, as the hosting check's case 2 needs it (TS6AS10).
 */
export function mainTenantAt(
  db: string,
  roles: readonly Exclude<DbRole, 'dispatch'>[] = ['client', 'admin', 'migrator'],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const role of roles) {
    const url = new URL(loadDbEnv(role, commandEnv(undefined)).tenantUrls.main as string);
    url.pathname = `/${db}`;
    out[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url.toString();
  }
  return out;
}
