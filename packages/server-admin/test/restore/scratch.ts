// Scratch databases of the tenant restore's whole-database test (TRST1S11a;
// `other-tenants.test.ts`). Other test files write to the shared test databases at any time, so a
// comparison of every row of every schema is only possible in databases nobody else uses.
// `createScratchLayout(label)` copies the layout of the run's environment: one scratch database
// per distinct database its connection URLs name (one under `pnpm test`; a platform and the
// tenant databases `main` and `b` under `pnpm test:split`), each `erp_trst1_<label>_<ms>_<hex>_<n>`
// (owner erp_migrator), created as the local superuser and migrated once with `pnpm db:migrate`
// and the role URLs pointed at them, as `../staff-roles/scratch.ts` does for one database; one
// database alone is a copy of the run's scratch template instead (`createFromScratchTemplate`),
// when there is one.
// `layout.env` holds every connection URL of the run rewritten to its scratch database (the
// variable names are not spelled out here: `pnpm check` keeps them inside packages/db);
// `drop()` removes the databases. `psqlRows` runs one query as the local superuser in a database,
// which reads every row whatever its row-level security.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFromScratchTemplate } from '@erp/db/testing';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** What every scratch database of this test starts with. */
export const TRST1_DB_PREFIX = 'erp_trst1_';
/** The timeout of a hook that creates or drops the scratch databases. */
export const SCRATCH_LAYOUT_TIMEOUT_MS = 120_000;
/** A scratch database older than this is one a killed run left: the next run drops it. */
const STALE_MS = 15 * 60_000;
const MAX_BUFFER = 512 * 1024 * 1024;

/**
 * Runs SQL with psql as the local superuser, as `tools/db/lib.mjs` does: as root (the build
 * machine) the `postgres` operating-system user over the socket, elsewhere the current user.
 * Answers the unaligned output, one line per row, fields separated by the unit separator.
 */
function psql(sql: string, db = 'postgres'): string {
  const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\x1f', '-d', db, '-c', sql];
  const asRoot = process.getuid?.() === 0;
  const hasRunuser =
    spawnSync('sh', ['-c', 'command -v runuser'], { stdio: 'ignore' }).status === 0;
  const [cmd, cmdArgs] =
    asRoot && hasRunuser ? ['runuser', ['-u', 'postgres', '--', 'psql', ...args]] : ['psql', args];
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8', maxBuffer: MAX_BUFFER });
  if (r.error || r.status !== 0) {
    throw new Error(`psql failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  return r.stdout;
}

/** The rows of one query in `db` as the local superuser: each row its fields as text. */
export function psqlRows(db: string, sql: string): string[][] {
  return psql(sql, db)
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split('\x1f'));
}

const likeOf = (prefix: string): string => `${prefix.replaceAll('_', '\\_')}%`;

/** The databases of the server whose name starts with `prefix`. */
export function databasesStartingWith(prefix: string): string[] {
  if (!/^[a-z0-9_]+$/.test(prefix)) throw new Error(`bad database prefix "${prefix}"`);
  return psql(`select datname from pg_database where datname like '${likeOf(prefix)}' order by 1`)
    .split('\n')
    .filter(Boolean);
}

function dropDatabase(name: string): void {
  psql(`drop database if exists "${name}" with (force)`);
}

const isDbUrl = (value: string): boolean => /^postgres(ql)?:\/\//.test(value);

export interface ScratchLayout {
  /** The scratch databases, in the order of the run's databases they stand for. */
  databases: string[];
  /** Scratch database by the name of the run's database it stands for. */
  byOriginal: Record<string, string>;
  /** Every connection URL variable of the run, pointed at its scratch database. */
  env: Record<string, string>;
  /** Drops every scratch database (`with (force)`); safe to call twice. */
  drop(): void;
}

/**
 * Creates and migrates one scratch database per database the run's connection URLs name; the
 * caller drops them (`drop()`). Scratch databases of the label older than 15 minutes (a killed
 * run's) are dropped first; younger ones may belong to a run beside this one and are left.
 */
export function createScratchLayout(label: string): ScratchLayout {
  if (!/^[a-z][a-z0-9]{0,11}$/.test(label)) throw new Error(`bad scratch label "${label}"`);
  const prefix = `${TRST1_DB_PREFIX}${label}_`;
  const now = Date.now();
  for (const name of databasesStartingWith(prefix)) {
    const stamp = Number(name.slice(prefix.length).split('_')[0]);
    if (Number.isFinite(stamp) && stamp < now - STALE_MS) dropDatabase(name);
  }

  const base: Record<string, string> = {};
  const urls: [string, URL][] = [];
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (isDbUrl(value)) urls.push([key, new URL(value)]);
    else base[key] = value;
  }
  const originals = [...new Set(urls.map(([, url]) => url.pathname.replace(/^\//, '')))].sort();
  if (originals.length === 0) throw new Error('no database URL in the environment of the run');
  const run = `${prefix}${now}_${randomBytes(3).toString('hex')}`;
  const byOriginal: Record<string, string> = {};
  originals.forEach((original, i) => {
    byOriginal[original] = `${run}_${i}`;
  });
  const databases = originals.map((o) => byOriginal[o] as string);
  const made: string[] = [];
  const dropped = { done: false };
  const drop = (): void => {
    if (dropped.done) return;
    for (const name of made) dropDatabase(name);
    dropped.done = true;
  };
  try {
    // One database (the layout of `pnpm test`): a copy of the migrated template of the run.
    const only = databases.length === 1 ? (databases[0] as string) : undefined;
    const copied = only !== undefined && createFromScratchTemplate(only, (sql) => psql(sql));
    if (copied) made.push(only);
    else {
      for (const name of databases) {
        psql(`create database "${name}" owner erp_migrator`);
        made.push(name);
      }
    }
    const env: Record<string, string> = {};
    for (const [key, url] of urls) {
      const copy = new URL(url.toString());
      copy.pathname = `/${byOriginal[url.pathname.replace(/^\//, '')]}`;
      env[key] = copy.toString();
    }
    // Only the scratch URLs: no URL of the shared test databases reaches the migration.
    if (!copied) {
      const migrate = spawnSync('pnpm', ['db:migrate'], {
        cwd: root,
        env: { ...base, ...env },
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER,
      });
      if (migrate.status !== 0) {
        throw new Error(`pnpm db:migrate of ${run} failed: ${migrate.stderr || migrate.stdout}`);
      }
    }
    return { databases, byOriginal, env, drop };
  } catch (error) {
    drop();
    throw error;
  }
}
