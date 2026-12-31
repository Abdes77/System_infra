// pnpm db:repair-5984 [--target dev|test|split|e2e|perf]: runs the statements of the migration
// platform/5984_trial_limits_repair.sql once more. A server of the version before it still stores
// limits of trial offers and descriptions of plans as one JSON string, also after the migration;
// `pnpm db:migrate` skips a file it applied, and an online step is recorded as done and never runs
// again, so this is a command of its own. It has the file itself and no copy of its SQL, takes no
// other file, and may run any number of times (docs/RUNBOOK.md, "Release migrations 5980 and 5981").
// It connects as `pnpm db:migrate` does (erp_migrator, the direct URL of the platform database), on
// the primary only: a standby gets the rows from there. It says which host and database it wrote to.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { commandEnv, DbEnvError, type Env, loadDbEnv, targetFromArgs } from './env.ts';
import {
  connect,
  defaultMigrationsDir,
  isTransient,
  MigrationChangedError,
  readMigrationFile,
  whereIs,
  withMigrationLock,
} from './migrate.ts';

const FILE = '5984_trial_limits_repair.sql';

export interface Repair5984Options {
  /** Variables to read the URL from without a `target`; default: the process environment. */
  env?: Env;
  target?: string;
  /** `lock_timeout` of the transaction, in milliseconds. */
  lockTimeoutMs?: number;
  /** How often it is tried again after a lock timeout, a deadlock or a lost connection. */
  retries?: number;
  /** First pause before a retry; it grows with every retry. */
  retryPauseMs?: number;
  log?: (line: string) => void;
}

/** The strings of one column after the run. */
export interface StringsLeft {
  /** The text of an object: the fault. More than 0: an old server stored one during the run. */
  objects: number;
  /** Any other text, which the file leaves alone. */
  other: number;
}

export type Repair5984Result =
  /** Nothing was done. */
  | { state: 'not_applied' | 'standby' | 'wrong_role' }
  | {
      state: 'ran';
      repaired: { plans: number; offers: number };
      left: { plans: StringsLeft; offers: StringsLeft };
      retries: number;
    };

/**
 * The role of the connection when it may not write the two tables as `pnpm db:migrate` does (it is no
 * member of their owner); null when it may. Read from the catalog, which every role may read.
 */
async function wrongRole(sql: postgres.Sql): Promise<{ role: string; owner: string } | null> {
  const [found] = await sql.unsafe(
    `select current_user::text as role, pg_get_userbyid(c.relowner)::text as owner
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'platform' and c.relname in ('plans', 'trial_offers')
        and not pg_has_role(current_user, c.relowner, 'usage')
      limit 1`,
  );
  return found ? { role: String(found.role), owner: String(found.owner) } : null;
}

/** Why the database is not to be written here; null when it is. */
async function refusal(
  sql: postgres.Sql,
  checksum: string,
): Promise<'not_applied' | 'standby' | null> {
  const [found] = await sql.unsafe(
    `select pg_is_in_recovery() as recovery,
            to_regclass('standby.state') is not null as roles,
            to_regclass('meta.schema_migrations') is not null as recorded`,
  );
  if (found?.recovery) return 'standby';
  if (found?.roles) {
    const [own] = await sql.unsafe('select role from standby.state where id = 1');
    if (own?.role === 'standby') return 'standby';
  }
  if (!found?.recorded) return 'not_applied';
  const [applied] = await sql.unsafe(
    `select checksum from meta.schema_migrations where kind = 'platform' and name = $1`,
    [FILE],
  );
  if (!applied) return 'not_applied';
  if (applied.checksum !== checksum) throw new MigrationChangedError('platform', FILE);
  return null;
}

/** Runs the file in one transaction; how many rows it changed, by table. */
async function runFile(
  sql: postgres.Sql,
  file: string,
  lockTimeoutMs: number,
): Promise<Map<string, number>> {
  const results = await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(lockTimeoutMs)}`).simple();
    return tx.unsafe(file).simple();
  });
  // One result for each statement, in the order of the file.
  const tables = [...file.matchAll(/^update (platform\.\w+)$/gm)].map((m) => String(m[1]));
  const counts = (results as unknown as { count: number }[]).map((r) => Number(r.count));
  if (counts.length !== tables.length) throw new Error(`${FILE}: not one update per statement`);
  return new Map(tables.map((table, i) => [table, counts[i] ?? 0]));
}

async function stringsLeft(
  sql: postgres.Sql,
  table: 'platform.plans' | 'platform.trial_offers',
  column: 'description' | 'limits',
): Promise<StringsLeft> {
  const [row] = await sql.unsafe(
    `select count(*) filter (where s.object)::int as objects,
            count(*) filter (where not s.object)::int as other
       from (select case when pg_input_is_valid(${column} #>> '{}', 'jsonb')
                      then jsonb_typeof((${column} #>> '{}')::jsonb) = 'object'
                      else false end as object
               from ${table} where jsonb_typeof(${column}) = 'string') s`,
  );
  return { objects: Number(row?.objects), other: Number(row?.other) };
}

export async function repair5984(options: Repair5984Options = {}): Promise<Repair5984Result> {
  const env = options.env ?? process.env;
  // Unlike `pnpm db:migrate` it never falls back to the local database: a forgotten variable would
  // end with "nothing is left" and exit 0, read as the answer of the hosted one.
  if (
    options.target === undefined &&
    !env.MIGRATOR_PLATFORM_DATABASE_URL &&
    !env.PLATFORM_DATABASE_URL
  ) {
    throw new DbEnvError(
      'no database is named: set MIGRATOR_PLATFORM_DATABASE_URL, or give --target for a local one',
    );
  }
  const { platformUrl } = loadDbEnv('migrator', commandEnv(options.target, env));
  const log = options.log ?? ((line) => console.log(line));
  const file = readMigrationFile(join(defaultMigrationsDir, 'platform', FILE), 'platform');
  const sql = connect(platformUrl);
  // With the host: databases of two hosts often have one name. Never the user or the password.
  const database = whereIs(platformUrl);
  try {
    // The lock of `pnpm db:migrate`, so the two never run beside each other.
    return await withMigrationLock(
      sql,
      'meta',
      (what) =>
        log(
          `repair-5984: ${database}: ${what.replace('another run holds the migration lock', 'a migration holds the lock')}`,
        ),
      async (): Promise<Repair5984Result> => {
        const other = await wrongRole(sql);
        if (other) {
          log(
            `repair-5984: ${database}: connected as ${other.role}, but only the migrator role (${other.owner}) may run this; nothing was done, set MIGRATOR_PLATFORM_DATABASE_URL to the address with that role`,
          );
          return { state: 'wrong_role' };
        }
        const refused = await refusal(sql, file.checksum);
        if (refused) {
          log(
            refused === 'standby'
              ? `repair-5984: ${database} is a standby; nothing was done, run it on the primary`
              : `repair-5984: ${FILE} is not applied to ${database}; nothing was done, run pnpm db:migrate first`,
          );
          return { state: refused };
        }
        let changed: Map<string, number>;
        for (let retries = 0; ; retries++) {
          try {
            changed = await runFile(sql, file.sql, options.lockTimeoutMs ?? 5000);
          } catch (e) {
            if (retries >= (options.retries ?? 5) || !isTransient(e)) throw e;
            const pause = (options.retryPauseMs ?? 500) * (retries + 1);
            log(`repair-5984: failed (${(e as Error).message}); retrying in ${pause} ms`);
            await new Promise((resolve) => setTimeout(resolve, pause));
            continue;
          }
          const repaired = {
            plans: changed.get('platform.plans') ?? 0,
            offers: changed.get('platform.trial_offers') ?? 0,
          };
          // Read after the commit, so a string that was stored meanwhile is counted.
          const left = {
            plans: await stringsLeft(sql, 'platform.plans', 'description'),
            offers: await stringsLeft(sql, 'platform.trial_offers', 'limits'),
          };
          log(
            `repair-5984: ${database}: repaired ${repaired.plans} plan(s) and ${repaired.offers} offer(s)`,
          );
          for (const [name, n] of Object.entries(left)) {
            log(
              `repair-5984: ${name}: ${n.objects} string(s) left that hold an object, ${n.other} other(s), left alone`,
            );
          }
          return { state: 'ran', repaired, left, retries };
        }
      },
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** 0: it ran and no string is left that holds an object. 1: one is, or nothing was done. */
export const repair5984ExitCode = (result: Repair5984Result): 0 | 1 =>
  result.state === 'ran' && result.left.plans.objects + result.left.offers.objects === 0 ? 0 : 1;

/** The target of the command line; any other argument is refused, above all a file. */
export function repair5984Target(argv: string[]): string | undefined {
  const known = argv[0] === '--target' ? 2 : argv[0]?.startsWith('--target=') ? 1 : 0;
  if (argv.length > known) throw new Error('it takes no argument but --target <name>');
  return targetFromArgs(argv);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const target = repair5984Target(process.argv.slice(2));
    const result = await repair5984(target === undefined ? {} : { target });
    if (repair5984ExitCode(result) !== 0) {
      if (result.state === 'ran') {
        console.error(
          'repair-5984: an old server still stores strings; stop it and run this again',
        );
      }
      process.exit(1);
    }
  } catch (e) {
    console.error(`repair-5984: ${(e as Error).message}`);
    process.exit(1);
  }
}
