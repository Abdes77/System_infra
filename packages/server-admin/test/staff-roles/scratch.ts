// A platform database of its own for the tests of the staff rules (T12AS03, reused by T12AS04 and
// T12AS05). In the shared test database many owners exist, so "the last manager" cannot be staged
// there. `createScratchPlatform(prefix)` drops the databases of that prefix a killed run left,
// creates `erp_t12a_<prefix>_<random>` (owner erp_migrator) as the local superuser, as a copy of
// the run's scratch template (`createFromScratchTemplate` of `@erp/db/testing`, built by the global
// setup) or, without one, migrated with `pnpm db:migrate` and the role URLs of that database, and
// hands out erp_admin connections;
// `drop()` removes it. `withScratchPlatform(prefix, fn)` is the pair with a `finally`. Call them
// from hooks with an explicit timeout (`SCRATCH_TIMEOUT_MS`).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AuthDb, authDb } from '@erp/db';
import { createFromScratchTemplate } from '@erp/db/testing';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** The timeout for a hook that creates or drops a scratch database. */
export const SCRATCH_TIMEOUT_MS = 120_000;

/** What every scratch database name starts with. */
export const SCRATCH_DB_PREFIX = 'erp_t12a_';

const ROLES = ['client', 'admin', 'migrator'] as const;

export interface ScratchPlatform {
  /** The database name, `erp_t12a_<prefix>_<random>`. */
  name: string;
  /** The connection variables of the three roles for this database (platform and tenant). */
  env: Record<string, string>;
  /** The URL of each role to this database. */
  urls: Record<(typeof ROLES)[number], string>;
  /** Pooled connections of erp_admin to this database, with transactions. */
  admin: AuthDb;
  /** Drops the database (`with (force)`); safe to call twice. */
  drop(): void;
}

/**
 * Runs one statement with psql as the local superuser, as `tools/db/lib.mjs` does: as root (the
 * build machine) the `postgres` operating-system user over the socket, elsewhere the current user.
 */
function psql(sql: string): string {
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

const isDbUrl = (value: string): boolean => /^postgres(ql)?:\/\//.test(value);

/**
 * The environment of the migration and the connections: the run's own (vitest's `.env.test`), with
 * each role's platform and tenant URL pointed at database `db`, as `roleEnv` of
 * tools/rehearse/recovery.mjs builds them (same roles and local passwords). The variables are
 * not named here: `pnpm check` (db-access) keeps their names inside packages/db. URLs of further
 * tenant databases (a name with a suffix after `URL`) are left out, so nothing reaches another
 * database.
 */
function scratchEnv(db: string): {
  base: Record<string, string>;
  env: Record<string, string>;
  urls: ScratchPlatform['urls'];
} {
  const base: Record<string, string> = {};
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (!isDbUrl(value)) base[key] = value;
    else if (key.endsWith('URL')) {
      const url = new URL(value);
      url.pathname = `/${db}`;
      env[key] = url.toString();
    }
  }
  const urls = {} as ScratchPlatform['urls'];
  for (const role of ROLES) {
    const prefix = `${role.toUpperCase()}_PLATFORM_`;
    const url = Object.entries(env).find(([key]) => key.startsWith(prefix))?.[1];
    if (!url) throw new Error(`no platform URL of erp_${role} in the environment of the run`);
    urls[role] = url;
  }
  return { base, env, urls };
}

/** The scratch databases that exist, of one prefix or of all. */
export function scratchDatabases(prefix?: string): string[] {
  const like = `${SCRATCH_DB_PREFIX}${prefix === undefined ? '' : `${prefix}_`}`.replaceAll(
    '_',
    '\\_',
  );
  return psql(`select datname from pg_database where datname like '${like}%' order by 1`)
    .split('\n')
    .filter(Boolean);
}

function dropDatabase(name: string): void {
  psql(`drop database if exists "${name}" with (force)`);
}

/** Creates a migrated scratch platform database; the caller drops it (`drop()`). */
export function createScratchPlatform(prefix: string): ScratchPlatform {
  if (!/^[a-z][a-z0-9]{0,19}$/.test(prefix)) throw new Error(`bad scratch prefix "${prefix}"`);
  for (const stale of scratchDatabases(prefix)) dropDatabase(stale);
  const name = `${SCRATCH_DB_PREFIX}${prefix}_${randomBytes(4).toString('hex')}`;
  // A copy of the migrated template of the run; without one, a new database migrated below.
  const copied = createFromScratchTemplate(name, psql);
  if (!copied) psql(`create database "${name}" owner erp_migrator`);
  const dropped = { done: false };
  const drop = (): void => {
    if (dropped.done) return;
    dropDatabase(name);
    dropped.done = true;
  };
  try {
    // Only this database's URLs: no URL of the shared test database reaches the migration.
    const { base, env, urls } = scratchEnv(name);
    if (!copied) {
      const run = spawnSync('pnpm', ['db:migrate'], {
        cwd: root,
        env: { ...base, ...env },
        encoding: 'utf8',
      });
      if (run.status !== 0) {
        throw new Error(`pnpm db:migrate of ${name} failed: ${run.stderr || run.stdout}`);
      }
    }
    return { name, env, urls, admin: authDb('admin', env), drop };
  } catch (error) {
    drop();
    throw error;
  }
}

/** Runs `fn` with a fresh scratch platform database and drops it afterwards, also on failure. */
export async function withScratchPlatform<T>(
  prefix: string,
  fn: (scratch: ScratchPlatform) => Promise<T>,
): Promise<T> {
  const scratch = createScratchPlatform(prefix);
  try {
    return await fn(scratch);
  } finally {
    scratch.drop();
  }
}
