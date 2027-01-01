// pnpm db:migrate [--target dev|test|split|e2e|perf|rehearsal] [--extra <kind>=<file>]: applies
// packages/db/migrations/platform to the platform database and packages/db/migrations/tenant to
// every tenant database, as erp_migrator, in file order, each file in one transaction. See
// docs/ARCHITECTURE.md §15. After the files of a tenant database the run writes that database's
// own id (`hosting.settings`, design part 30, 2.5), stops with DatabaseIdentityError when the
// database already holds another one, and then tops up the parts of the dated tables as their
// owner (`maintainDatedPartsOn`, part 11). `--extra tenant=<file>` (repeatable) adds one more file
// of that kind after the folder's files: the rehearsal migration of `pnpm rehearse:upgrade`,
// which never belongs in packages/db/migrations. Then the generated-migrations phase (design part
// 33, 2.2): `--generated` runs that phase alone, `--no-generated` leaves it out.
// `erp_ops` holds in each tenant database what `erp_admin` holds there (track T12H, ops-reach.ts):
// inside the transaction of each file and once more at the end of each database's run. The last
// lines name the state of each tenant database, as `pnpm db:ops-reach --state` does. A database in
// state B stays there: `erp_ops` keeps the rights and `erp_admin` gets none. No run changes the state
// but of a local database, and only while `OPS_REACH_GATE` is `open` (`flipsByItself`).
//
// `--all` (docs/design/part-30.md 2.9; TS6BS07) migrates every database of `migrationTargets`
// (migrate-targets.ts), also those only the registry knows: the platform database first (when it
// fails the run stops), then the tenant databases, `--parallel <n>` at a time (default 4); one that
// fails does not stop the others, nor does one whose migration lock another run holds for longer
// than `ALL_LOCK_WAIT_MS`. `--database <id>` migrates that tenant database only. Both record
// what each registered database has in `platform.database_versions`, name databases by their id,
// and end with exit code 1 when one failed. Both refuse, before anything is written there, a
// database without an own id that a stored credential reaches where one in use was migrated before
// (`mustHoldOwnId`). Without these flags nothing of this happens. The
// generated phase follows `--all` once every database is migrated; `--database` leaves it out, and
// `--generated` goes with neither. In each of its forms the phase visits the databases of the
// environment and those of the registry in use (TS6BS09b), whose sealed URLs need
// DATABASE_SECRET_KEYS; a type move it cannot reach is a failed item.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { DatabaseIdentityError } from './contract.ts';
import { formatDatedPartAction, maintainDatedPartsOn } from './dated-parts.ts';
import { commandEnv, type Env, isMigrateTarget, loadDbEnv, targetFromArgs } from './env.ts';
import { type ApplyGeneratedResult, applyGeneratedMigrations } from './generated/apply.ts';
import { quoteIdent } from './ident.ts';
import {
  codeSuffix,
  type MigrationTarget,
  migrationTarget,
  migrationTargets,
  mustHoldOwnId,
  registryEnv,
  TARGET_PROBLEMS,
} from './migrate-targets.ts';
import {
  assertDirectUrl,
  connect,
  databaseName,
  defaultMigrationsDir,
  filesDigest,
  type MigrationFile,
  type MigrationKind,
  PoolerUrlError,
  readMigrationFile,
  readMigrationFiles,
  withoutComments,
} from './migrator.ts';
import {
  flipToOps,
  followInFile,
  followInStateB,
  formatReachState,
  hasReachRecord,
  heldByOps,
  listHoldsBooks,
  lockReach,
  lostRights,
  mayGiveToOps,
  type NamedRight,
  ownDatabaseId,
  ReachBrokenError,
  ReachRefusedError,
  type ReachState,
  ReachStoppedError,
  reachGate,
  reachPass,
  reachState,
  readyInStateA,
  readyInStateB,
  stateBProblems,
  unsafeInStateB,
} from './ops-reach.ts';
import { DatabasesError } from './registry-write.ts';
import { LockLostError, requireLock, withTryLock } from './runner-lock.ts';
import { scrubUrlText } from './url-scrub.ts';

export { quoteIdent } from './ident.ts';
export {
  assertDirectUrl,
  connect,
  type DatabaseIdentity,
  databaseName,
  defaultMigrationsDir,
  filesDigest,
  type MigrationKind,
  PoolerUrlError,
  readDatabaseIdentity,
  readMigrationFile,
  readMigrationFiles,
} from './migrator.ts';
export { ownDatabaseId } from './ops-reach.ts';
export { assertLockHolder, LockLostError, requireLock, withTryLock } from './runner-lock.ts';

export interface MigrateOptions {
  /** Variables to read the URLs from; default: the process environment, else target `dev`. */
  env?: Env;
  /** A target of `dbTargets` (env.ts): the local databases of that target. */
  target?: string;
  /** Folder holding `platform/` and `tenant/`; default `packages/db/migrations`. */
  migrationsDir?: string;
  /** Files applied after those of the folder, each of its kind (named like a migration). */
  extraFiles?: { kind: MigrationKind; path: string }[];
  /** Schema of the bookkeeping tables; `meta` except in tests. */
  schema?: string;
  /** `lock_timeout` of each file, in milliseconds. */
  lockTimeoutMs?: number;
  /** How often a failed file is tried again. */
  retries?: number;
  /** First pause before a retry; it grows with every retry. */
  retryPauseMs?: number;
  /** Every database of `migrationTargets`, and their versions recorded. Not with `databaseId`. */
  all?: boolean;
  /** Only the tenant database of this id, of the environment or the registry. */
  databaseId?: string;
  /** With `all`: how many tenant databases at a time, 1 to 16; default 4. */
  parallel?: number;
  /**
   * With `all`: how long to wait for the migration lock of one database, all tries of the run
   * together; default `ALL_LOCK_WAIT_MS`.
   */
  lockWaitMs?: number;
  log?: (line: string) => void;
  /**
   * The generated-migrations phase (design part 33, 2.2): `also` after the files (default),
   * `only` the phase (`--generated`; not with `all` or `databaseId`), `skip` the files alone
   * (`--no-generated`). With `databaseId` the files alone, whatever this says.
   */
  generated?: GeneratedMode;
  /** The phase acts on the platform rows of these tenants only (tests); default: every tenant. */
  generatedTenantIds?: string[];
  /** Stops the phase before its next item. */
  signal?: AbortSignal;
}

export type GeneratedMode = 'also' | 'only' | 'skip';

export interface MigrateResult {
  applied: { database: string; kind: MigrationKind; name: string }[];
  /** Number of retries over all files. */
  retries: number;
  /**
   * With `all` or `databaseId`: the tenant databases that could not be migrated, in the order of
   * the run. The promise then resolves all the same, so the caller looks here. A run without
   * these options rejects at its first failure and leaves this empty.
   */
  failed: { databaseId: string; message: string }[];
  /** What the generated-migrations phase did; absent when it was skipped. */
  generated?: ApplyGeneratedResult;
  /**
   * The tenant files applied to a database in state B that name `erp_admin`, and whether each may take a
   * right from it (`takesFromAdmin`); absent when none.
   */
  namedAdmin?: { database: string; name: string; takes: boolean }[];
  /** What is still true of them at the end of the run, one line each (`namedLines`); absent when nothing. */
  namedLines?: string[];
}

/** A database in state B whose `erp_ops` is missing or no safe role: the run did its work and fails. */
export class ReachUnsafeError extends Error {
  constructor(problems: string[]) {
    super(`${problems.join('; ')}: it holds the rights of a database in state B`);
    this.name = 'ReachUnsafeError';
  }
}

export class MigrationChangedError extends Error {
  constructor(kind: string, name: string) {
    super(`migration ${kind}/${name} was applied before and its file has changed since`);
    this.name = 'MigrationChangedError';
  }
}

/** The statement of a file ended well, but the index it names is there and not valid. */
export class IndexNotValidError extends Error {
  constructor(index: string) {
    super(`the index ${index} of another session is not valid`);
    this.name = 'IndexNotValidError';
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// lock_not_available, serialization_failure, deadlock_detected, query_canceled, and the
// connection classes: a later attempt can succeed. A syntax error or a missing table cannot.
const transientCodes = new Set(['55P03', '40001', '40P01', '57014']);
export function isTransient(error: unknown): boolean {
  if (error instanceof IndexNotValidError) return true;
  const code = (error as { code?: unknown } | null)?.code;
  return (
    typeof code === 'string' &&
    (transientCodes.has(code) ||
      code.startsWith('08') ||
      code === 'CONNECTION_CLOSED' ||
      (code === 'XX000' && isCatalogRace(error)))
  );
}

/**
 * Another session committed a change to the catalog row this statement was about to change. The
 * known case: `create index concurrently` gives its table lock back just before it commits
 * `indisvalid`, so a drop that waited for that lock meets the uncommitted row. No lock or look
 * beforehand closes that gap. PostgreSQL has only its internal error for it, so the routine that
 * raised it decides too, and the message, which PostgreSQL never translates for internal errors:
 * the same routine also says `tuple already updated by self`, a fault that repeating cannot mend.
 */
function isCatalogRace(error: unknown): boolean {
  const { routine, message } = error as { routine?: unknown; message?: unknown };
  return (
    (routine === 'simple_heap_update' || routine === 'simple_heap_delete') &&
    (message === 'tuple concurrently updated' || message === 'tuple concurrently deleted')
  );
}

/**
 * Refuses an argument that holds a URL or a `user:password@`: what is typed here is repeated by
 * later messages (an unknown target, a file that is not there), partly in another form.
 */
function refuseUrls(args: readonly string[]): void {
  if (args.some((arg) => /:\/\/|:.*@/s.test(arg))) {
    throw new DatabasesError(
      'a database URL was given as an argument; the URLs come from the environment or from --target <name>',
    );
  }
}

/** Parses the values of `--extra <kind>=<file>`; a file path is taken from the working folder. */
export function extraFilesFromArgs(argv: string[]): { kind: MigrationKind; path: string }[] {
  const out: { kind: MigrationKind; path: string }[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    const value = arg === '--extra' ? argv[++i] : arg.startsWith('--extra=') ? arg.slice(8) : null;
    if (value === null) continue;
    const m = /^(platform|tenant)=(.+)$/.exec(value ?? '');
    if (!m?.[1] || !m[2]) throw new Error('--extra needs <platform|tenant>=<file>');
    refuseUrls([m[2]]);
    out.push({ kind: m[1] as MigrationKind, path: resolve(m[2]) });
  }
  return out;
}

const DEFAULT_PARALLEL = 4;
const MAX_PARALLEL = 16;
/**
 * How long a run with `--all` waits for the migration lock of one database; it is then a failed one
 * and the others go on. Longer than the hourly job of the generated tables, which takes the same
 * lock, may run (15 minutes, .github/workflows/generated-migrations.yml), so that job never makes a
 * healthy release red. A run without `--all` waits as long as it takes.
 */
export const ALL_LOCK_WAIT_MS = 20 * 60_000;

/** Refuses options that do not go together; no message repeats a value (it could be a URL). */
function checkRunOptions(
  options: Pick<MigrateOptions, 'all' | 'databaseId' | 'parallel' | 'lockWaitMs'>,
): void {
  const { all, databaseId, parallel } = options;
  if (options.lockWaitMs !== undefined && !all) {
    throw new DatabasesError('a limit for the lock goes only with --all');
  }
  if (all && databaseId !== undefined) {
    throw new DatabasesError('--all and --database do not go together');
  }
  if (databaseId !== undefined && !/^[A-Za-z0-9_-]{1,63}$/.test(databaseId)) {
    throw new DatabasesError('--database needs the id of a tenant database');
  }
  if (parallel === undefined) return;
  if (!all) throw new DatabasesError('--parallel goes only with --all');
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > MAX_PARALLEL) {
    throw new DatabasesError(`--parallel needs a whole number from 1 to ${MAX_PARALLEL}`);
  }
}

/**
 * Reads `--all`, `--database <id>` and `--parallel <n>` (or `--flag=value`) and refuses what does
 * not go together; a flag that is not given gives no key.
 */
export function migrateFlagsFromArgs(argv: string[]): {
  all?: true;
  databaseId?: string;
  parallel?: number;
} {
  const flags: { all?: true; databaseId?: string; parallel?: number } = {};
  for (let i = 0; i < argv.length; i++) {
    const [, name, inline] = /^(--all|--database|--parallel)(?:=(.*))?$/s.exec(argv[i] ?? '') ?? [];
    if (name === undefined) continue;
    if (name === '--all') {
      if (inline !== undefined) throw new DatabasesError('--all takes no value');
      flags.all = true;
      continue;
    }
    const value = inline ?? argv[++i] ?? '';
    if (name === '--database') {
      if (flags.databaseId !== undefined) throw new DatabasesError('--database is given twice');
      flags.databaseId = value.startsWith('--') ? '' : value;
    } else {
      if (flags.parallel !== undefined) throw new DatabasesError('--parallel is given twice');
      flags.parallel = /^\d{1,3}$/.test(value) ? Number(value) : Number.NaN;
    }
  }
  checkRunOptions(flags);
  return flags;
}

/**
 * The bookkeeping schema and its tables, and who on the staff side reads them: `erp_admin` where the
 * database has the platform side or no record of a state, and the role of the state where it has the
 * record (as `staff_reach.staff_role()` names it). In state A `erp_ops` follows `erp_admin` at once,
 * on these objects alone: an online run has no pass after it. In state B its list takes them in; what
 * the list holds already and `erp_ops` lost is not given again. It reads the state to write rights, so
 * it runs in one transaction under the lock of ops-reach.ts. With `lockHolder`, the backend that took
 * the lock of the run, it writes nothing on another connection (`LockLostError`).
 */
export async function ensureMetaTables(
  sql: postgres.Sql,
  schema: string,
  lockHolder?: number,
): Promise<void> {
  const s = quoteIdent(schema);
  await sql.begin(async (tx) => {
    if (lockHolder !== undefined) await requireLock(tx, lockHolder);
    const state = await lockReach(tx);
    await tx.unsafe(`create schema if not exists ${s}`);
    await tx.unsafe(`create table if not exists ${s}.schema_migrations (
      kind text not null check (kind in ('platform', 'tenant')),
      name text not null,
      checksum text not null,
      applied_at timestamptz not null default now(),
      primary key (kind, name)
    )`);
    await tx.unsafe(`create table if not exists ${s}.online_steps (
      id text primary key,
      status text not null default 'running' check (status in ('running', 'done')),
      state jsonb,
      started_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`);
    // The tenant restore (design part 38, 2.11) reads which migrations and online steps a database
    // and its snapshot have, as the staff role: reading only, and only these two tables. A grant
    // writes its catalog row even when it is there already, so only what lacks is granted.
    const [platform] = await tx.unsafe(
      `select pg_catalog.to_regnamespace('platform') is not null as present`,
    );
    const admin = state !== 'B' || platform?.present === true;
    const [ops] = await tx.unsafe(
      `select pg_catalog.has_schema_privilege(r.oid, '${schema}', 'USAGE')
              and pg_catalog.has_table_privilege(r.oid, '${s}.schema_migrations', 'SELECT')
              and pg_catalog.has_table_privilege(r.oid, '${s}.online_steps', 'SELECT') as reads
         from pg_catalog.pg_roles r where r.rolname = 'erp_ops'`,
    );
    const lacks = ops?.reads === false;
    const follows = state === 'A' && lacks && (await mayGiveToOps(tx));
    const takesIn =
      state === 'B' &&
      lacks &&
      (await unsafeInStateB(tx)) === null &&
      !(await listHoldsBooks(tx, schema));
    const lost = takesIn ? await lostRights(tx) : null;
    await tx.unsafe(`do $grant$
    declare
      v_role name;
      v_table regclass;
    begin
      for v_role in
        select r.rolname from pg_catalog.pg_roles r
         where (r.rolname = 'erp_admin' and ${admin})
            or (r.rolname = 'erp_ops' and ${follows || takesIn})
      loop
        if not pg_catalog.has_schema_privilege(v_role, '${schema}', 'USAGE') then
          execute pg_catalog.format('grant usage on schema ${s} to %I', v_role);
        end if;
        foreach v_table in array array['${s}.schema_migrations', '${s}.online_steps']::regclass[]
        loop
          if not pg_catalog.has_table_privilege(v_role, v_table, 'SELECT') then
            execute pg_catalog.format('grant select on %s to %I', v_table, v_role);
          end if;
        end loop;
      end loop;
    end $grant$`);
    if (takesIn) await followInStateB(tx, lost);
    await ensureGeneratedLedger(tx, schema);
  });
}

/**
 * The ledger of generated migrations (design part 33, 2.6), beside `schema_migrations` on
 * purpose: generated migrations differ per database, and `pnpm db:versions` compares
 * `schema_migrations` with the build's files. No app role is granted anything on it.
 */
export async function ensureGeneratedLedger(sql: postgres.ISql, schema: string): Promise<void> {
  await sql.unsafe(`create table if not exists ${quoteIdent(schema)}.generated_migrations (
    name text primary key,
    tenant_id uuid,
    type_id uuid,
    kind text not null,
    sql text not null,
    checksum text not null,
    applied_at timestamptz not null default now()
  )`);
}

interface Settings {
  schema: string;
  lockTimeoutMs: number;
  retries: number;
  retryPauseMs: number;
  /** The longest wait for the migration lock; without it a run waits until it is free. */
  lockWaitMs?: number;
  log: (line: string) => void;
  /** What the run calls its databases (`targetName`). */
  target: string;
  /** Whether a job of GitHub runs it on databases of its environment: a warning is then the job's too. */
  onGitHub: boolean;
}

/** The lines of the pass over `database`, as those of the runner. */
export function reachLines(
  database: string,
  s: { log: (line: string) => void; onGitHub?: boolean },
): { log: (line: string) => void; warn: (line: string) => void } {
  return {
    log: (line) => s.log(`migrate: reach ${database}: ${line}`),
    warn: (line) => {
      s.log(`migrate: reach ${database}: warning: ${line}`);
      if (s.onGitHub) s.log(`::warning::migrate: reach ${database}: ${line}`);
    },
  };
}

/** A name as SQL writes it, its quotes included. */
const sqlName = '(?:"(?:[^"]|"")+"|[^\\s".(]+)';
/** The index and the table of the statement, each as the file writes it. */
const concurrentIndex = new RegExp(
  '^\\s*create\\s+(?:unique\\s+)?index\\s+concurrently\\s+if\\s+not\\s+exists\\s+' +
    `(${sqlName})\\s+on\\s+(?:only\\s+)?(${sqlName}(?:\\s*\\.\\s*${sqlName})?)`,
  'i',
);

/**
 * The index a file builds with `create index concurrently if not exists`, when it is there and not
 * valid: the name as SQL writes it, else null. PostgreSQL itself reads the names the file writes
 * (`parse_ident`, `to_regclass`): capitals fold unless they are quoted, and a name is cut to the
 * length PostgreSQL keeps (`::name`; `parse_ident` alone does not cut).
 */
async function invalidIndex(sql: postgres.Sql, file: MigrationFile): Promise<string | null> {
  const [, index, table] = concurrentIndex.exec(withoutComments(file.sql)) ?? [];
  if (!index || !table) return null;
  const [invalid] = await sql.unsafe(
    `select pg_catalog.format('%I.%I', n.nspname, x.relname) as name
       from pg_catalog.pg_index i
       join pg_catalog.pg_class x on x.oid = i.indexrelid
       join pg_catalog.pg_namespace n on n.oid = x.relnamespace
      where i.indrelid = pg_catalog.to_regclass($1) and not i.indisvalid
        and x.relname = (pg_catalog.parse_ident($2))[1]::name`,
    [table, index],
  );
  return invalid ? String(invalid.name) : null;
}

/**
 * Runs the one statement of a no-transaction file. A concurrent index build that was stopped (a
 * lock timeout, a lost connection) leaves an invalid index behind, and `if not exists` would then
 * skip it: the file would be recorded without an index any query uses. So the invalid one is
 * dropped first, and looked for once more afterwards: another session may have begun a build of
 * that name in between and failed. Every attempt looks again, so an index that has become valid
 * meanwhile is kept.
 */
async function runStatement(sql: postgres.Sql, file: MigrationFile): Promise<void> {
  const stale = await invalidIndex(sql, file);
  if (stale) await sql.unsafe(`drop index concurrently if exists ${stale}`).simple();
  await sql.unsafe(file.sql).simple();
  const left = await invalidIndex(sql, file);
  if (left) throw new IndexNotValidError(left);
}

/**
 * Applies one file and records it, on the connection `holder` that holds the lock or not at all, and
 * answers the state of the database it was applied in.
 */
async function applyFile(
  sql: postgres.Sql,
  file: MigrationFile,
  s: Settings,
  holder: number,
): Promise<ReachState | null> {
  const record = `insert into ${quoteIdent(s.schema)}.schema_migrations (kind, name, checksum)
    values ($1, $2, $3)`;
  const params = [file.kind, file.name, file.checksum];
  if (file.noTransaction) {
    await sql.unsafe(`set lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    try {
      await requireLock(sql, holder);
      await runStatement(sql, file);
    } finally {
      await sql.unsafe('reset lock_timeout').simple();
    }
    // The statement can repeat (`if not exists`): without the lock it is left to the next try.
    await requireLock(sql, holder);
    await sql.unsafe(record, params);
    return reachState(sql);
  }
  return (await sql.begin(async (tx) => {
    // One connection from here to the commit: what follows the file is written under the lock too.
    await requireLock(tx, holder);
    // Before the lock timeout: waiting for another run is no failure of the file.
    const recorded = await hasReachRecord(tx);
    let state = recorded ? await lockReach(tx) : null;
    const lost = state === 'B' ? await lostRights(tx) : null;
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    await tx.unsafe(file.sql).simple();
    await tx.unsafe(record, params);
    // The file that makes the record: nobody else sees it before this transaction ends.
    if (!recorded) state = await reachState(tx);
    await followInFile(tx, state, lost);
    return state;
  })) as ReachState | null;
}

/** Whether the SQL of a file names `erp_admin`, comments aside. */
export function namesAdmin(file: { sql: string }): boolean {
  return /\berp_admin\b/.test(withoutComments(file.sql));
}

/** One plain role after another behind `from`, to the end of the statement. */
const plainTargets = /\bfrom\s+("?\w+"?(?:\s*,\s*"?\w+"?)*)\s*(?:cascade|restrict)?\s*$/i;

/**
 * Whether a file that names `erp_admin` may take a right from it: a `revoke` from that role, or from one
 * that the text does not name (`%I`, a variable). One whose every `revoke` names other roles takes none.
 */
export function takesFromAdmin(file: { sql: string }): boolean {
  const revokes = withoutComments(file.sql).match(/\brevoke\b[^;]*/gi) ?? [];
  return (
    namesAdmin(file) &&
    revokes.some((revoke) => {
      const targets = plainTargets.exec(revoke)?.[1];
      return targets === undefined || /\berp_admin\b/i.test(targets);
    })
  );
}

/** The items of a list as SQL writes it; a comma inside brackets separates nothing. */
const itemsOf = (list: string): string[] =>
  (list.match(/(?:[^,()]|\([^()]*\))+/g) ?? []).map((item) => item.trim().replace(/\s+/g, ' '));

/** A `revoke` or a `grant` on objects named one by one: its verbs, the kind, the objects, the roles. */
const rightsStatement =
  /^(?:revoke|grant)\s+(.+?)\s+on\s+(?:(table|sequence|schema|function|procedure|routine)\s+)?(.+?)\s+(?:from|to)\s+("?\w+"?(?:\s*,\s*"?\w+"?)*)\s*(?:cascade|restrict)?\s*$/is;

/** A name with its schema: one without is found by a `search_path` that the file has set. */
const wholeName = '(?:"(?:[^"]|"")+"|[\\w$]+)';
const withSchema = `${wholeName}\\s*\\.\\s*${wholeName}`;
/** How an object of each kind has to be written for the text to say which one it is. */
const OBJECT: Record<NamedRight['kind'], RegExp> = {
  relation: new RegExp(`^${withSchema}$`),
  schema: new RegExp(`^${wholeName}$`),
  function: new RegExp(`^${withSchema}\\s*\\(.*\\)$`, 's'),
};

/** What may stand behind the roles of a statement and says nothing of the right. */
const withoutTail = (statement: string): string =>
  statement
    .replace(/\s+granted\s+by\s+"?\w+"?(?=\s*(?:cascade|restrict)?\s*$)/i, '')
    .replace(/\s+with\s+grant\s+option\s*$/i, '');

/** The rights such a statement is about, when it names `erp_admin`; null when its text does not say. */
function rightsNamed(statement: string): NamedRight[] | null {
  const [, verbs = '', word, list = '', roles = ''] = rightsStatement.exec(statement) ?? [];
  if (!/\berp_admin\b/i.test(roles)) return null;
  const objects = itemsOf(list);
  const kind =
    word === undefined || /^(?:table|sequence)$/i.test(word)
      ? 'relation'
      : /^schema$/i.test(word)
        ? 'schema'
        : 'function';
  // Not so `all tables in schema x`, a function without its arguments, or an object of another kind
  // (`type x.y`, `database x`), which has its word before the name.
  if (objects.length === 0 || objects.some((o) => !OBJECT[kind].test(o))) return null;
  const rights = itemsOf(verbs).flatMap((item) => {
    const [, verb = '', columns] = /^(\w+)(?:\s+privileges)?\s*(?:\((.*)\))?$/is.exec(item) ?? [];
    return columns === undefined
      ? [verb.toUpperCase()]
      : itemsOf(columns).map((column) => `${verb.toUpperCase()} (${column})`);
  });
  if (rights.length === 0 || rights.some((right) => !/^\w/.test(right))) return null;
  return objects.flatMap((object) => rights.map((right) => ({ kind, object, right })));
}

/** What the text of a file takes from `erp_admin`. */
export interface TakenByText {
  /** Each right a `revoke` names and no later `grant` of the file gives that role again. */
  rights: NamedRight[];
  /** A `revoke` that may be of `erp_admin`, and whose text does not say of what, or from whom. */
  unread: boolean;
}

/**
 * Reads the `revoke` statements of a file that may be of `erp_admin` (as `takesFromAdmin`). One of the
 * role that `staff_reach.staff_role()` names takes from the role of the state, so from the right one.
 */
export function takenByText(file: { sql: string }): TakenByText {
  const text = withoutComments(file.sql);
  let rights: NamedRight[] = [];
  let unread = false;
  for (const found of text.matchAll(/\b(?:revoke|grant)\b[^;]*/gi)) {
    const statement = withoutTail(found[0]);
    const named = rightsNamed(statement)?.flatMap(everyVerb) ?? null;
    if (/^grant/i.test(statement)) {
      for (const given of named ?? []) {
        rights = rights.filter((r) => !gives(given, r));
      }
      continue;
    }
    if (/^revoke\s+grant\s+option\b/i.test(statement) || /\bstaff_role\s*\(/.test(statement))
      continue;
    const roles = plainTargets.exec(statement)?.[1];
    if (roles !== undefined && !/\berp_admin\b/i.test(roles)) continue;
    const before = text.slice(0, found.index);
    const begun = before.slice(before.lastIndexOf(';') + 1);
    if (named === null || /\balter\s+default\s+privileges\b/i.test(begun)) unread = true;
    else rights.push(...named);
  }
  return { rights, unread };
}

const VERBS = {
  relation: ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'USAGE'],
  schema: ['USAGE', 'CREATE'],
  function: ['EXECUTE'],
} as const;
const COLUMN_VERBS = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'];
/** `ALL` in its verbs, so that a later `grant` of one of them leaves the others. */
const everyVerb = (one: NamedRight): NamedRight[] => {
  const all = /^ALL( \(.*\))?$/s.exec(one.right);
  if (!all) return [one];
  const verbs = all[1] === undefined ? VERBS[one.kind] : COLUMN_VERBS;
  return verbs.map((verb) => ({ ...one, right: `${verb}${all[1] ?? ''}` }));
};

/** A name as SQL writes it, without quotes, as `<schema>.<name>`. */
const plainName = (name: string): string => name.replace(/["\s]/g, '').toLowerCase();

/** Whether a grant of `given` gives `right` too: the same one, or a column of a right on the table. */
const gives = (given: NamedRight, right: NamedRight): boolean =>
  given.kind === right.kind &&
  plainName(given.object) === plainName(right.object) &&
  (plainName(given.right) === plainName(right.right) ||
    plainName(right.right).startsWith(`${plainName(given.right)}(`));

/**
 * The code a file makes or changes, as `codeOfAdminAlone` names it: functions and views, policies and
 * triggers (`<name> on <table>`), and each table whose statement itself names `erp_admin` (a check, a
 * default: `table <table>`).
 */
function codeOfFile(file: { sql: string }): Set<string> {
  const text = withoutComments(file.sql);
  const name = `(${sqlName}(?:\\s*\\.\\s*${sqlName})?)`;
  const all = (pattern: string) => [...text.matchAll(new RegExp(pattern, 'gi'))];
  const replace = '\\bcreate\\s+(?:or\\s+replace\\s+)?';
  const plain = [
    ...all(`${replace}(?:function|procedure)\\s+${name}\\s*\\(`),
    ...all(
      `${replace}(?:recursive\\s+|materialized\\s+)?view\\s+(?:if\\s+not\\s+exists\\s+)?${name}`,
    ),
  ];
  const onTable = [
    ...all(`\\b(?:create|alter)\\s+policy\\s+(${sqlName})\\s+on\\s+(?:only\\s+)?${name}`),
    ...all(`${replace}(?:constraint\\s+)?trigger\\s+(${sqlName})\\s[^;]*?\\son\\s+${name}`),
  ];
  const tables = all(
    `\\b(?:create|alter)\\s+table\\s+(?:if\\s+(?:not\\s+)?exists\\s+|only\\s+)*${name}[^;]*?\\berp_admin\\b`,
  );
  return new Set([
    ...plain.map((m) => plainName(m[1] ?? '')),
    ...onTable.map((m) => `${plainName(m[1] ?? '')} on ${plainName(m[2] ?? '')}`),
    ...tables.map((m) => `table ${plainName(m[1] ?? '')}`),
  ]);
}

/** Whether code that names `erp_admin` knows the other role of the staff side as well. */
const knowsOps = (code: string): boolean => /\berp_ops\b|\bstaff_role\b/.test(code);

/** The code in force that names `erp_admin` alone, each text by its name as `codeOfFile` has it. */
async function codeOfAdminAlone(sql: postgres.Sql): Promise<{ name: string; code: string }[]> {
  const rows = await sql.unsafe(
    `select f.name, f.code from (
     select n.nspname || '.' || p.proname as name,
            coalesce(nullif(p.prosrc, ''), pg_catalog.pg_get_function_sqlbody(p.oid)) as code
       from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
     union all
     select x.name || n.nspname || '.' || c.relname, x.code
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace,
            lateral (
              select '', pg_catalog.pg_get_viewdef(c.oid) where c.relkind in ('v', 'm')
              union all
              select p.polname || ' on ',
                     pg_catalog.concat_ws(' ', pg_catalog.pg_get_expr(p.polqual, p.polrelid),
                                          pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid))
                from pg_catalog.pg_policy p where p.polrelid = c.oid
              union all
              select t.tgname || ' on ', pg_catalog.pg_get_triggerdef(t.oid)
                from pg_catalog.pg_trigger t
               where t.tgrelid = c.oid and not t.tgisinternal and t.tgqual is not null
              union all
              select 'table ', pg_catalog.pg_get_constraintdef(k.oid)
                from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.contype = 'c'
              union all
              select 'table ', pg_catalog.pg_get_expr(d.adbin, d.adrelid)
                from pg_catalog.pg_attrdef d where d.adrelid = c.oid) x (name, code)
      where n.nspname !~ '^pg_' and n.nspname <> 'information_schema') f
      where pg_catalog.strpos(f.code, 'erp_admin') > 0`,
  );
  return rows
    .map((row) => ({
      name: String(row.name).toLowerCase(),
      code: withoutComments(String(row.code)),
    }))
    .filter(({ code }) => namesAdmin({ sql: code }) && !knowsOps(code));
}

/** Whether `name` of a file is the object `full`; one without a schema is that of any schema. */
const isNamed = (name: string, full: string): boolean =>
  name === full || name === full.replace(/[^\s.]+\.(?=[^\s.]+$)/, '');

const asksWhoWorks = /\b(?:current_user|session_user|current_role)\b/i;

/**
 * What is true at the end of a run of each file that names `erp_admin` and was applied to the database
 * of `sql` in state B; a file of which nothing is left to say gives no line. Said is: `erp_ops` holds
 * what the file took from `erp_admin`, unless a later file took it from the staff role; the text does
 * not show what the file takes; code it made is in force and asks about `erp_admin` alone.
 */
async function namedLines(
  sql: postgres.Sql,
  database: string,
  files: readonly MigrationFile[],
): Promise<string[]> {
  const line = (file: MigrationFile, what: string) =>
    `migrate: tenant/${file.name} names erp_admin, and ${database} is in state B: ${what}`;
  const taken = files.map(takenByText);
  let held: Set<number>;
  let unfound: Set<number>;
  let code: { name: string; code: string }[];
  try {
    ({ held, unfound } = await heldByOps(
      sql,
      taken.flatMap((t) => t.rights),
    ));
    code = await codeOfAdminAlone(sql);
  } catch (error) {
    const why = codeSuffix(error);
    return files.map((file) => line(file, `what of it holds could not be looked at${why}`));
  }
  let first = 0;
  return files.flatMap((file, n) => {
    const { rights, unread } = taken[n] as TakenByText;
    const from = first;
    first += rights.length;
    const lines: string[] = [];
    if (rights.some((_, i) => held.has(from + i))) {
      lines.push(line(file, 'what the file takes from erp_admin was not taken from erp_ops'));
    } else if (unread || rights.some((_, i) => unfound.has(from + i))) {
      lines.push(
        line(
          file,
          'its text does not show what it takes from erp_admin; erp_ops may hold it still',
        ),
      );
    }
    const names = [...codeOfFile(file)];
    const alone = code.flatMap((c) => (names.some((n) => isNamed(n, c.name)) ? [c.code] : []));
    if (alone.some((text) => !asksWhoWorks.test(text))) {
      const nothing = takesFromAdmin(file) ? '' : 'it takes nothing from erp_admin, but ';
      lines.push(line(file, `${nothing}code of it that asks what erp_admin may do finds no right`));
    }
    if (alone.some((text) => asksWhoWorks.test(text))) {
      lines.push(line(file, 'code of it asks whether erp_admin is at work, and here erp_ops is'));
    }
    return lines;
  });
}

/** Names the scratch databases of the tests (`<prefix><unix seconds>_<8 hex>`) and a template being built. */
const SCRATCH_DATABASE = /^erp_(?:[a-z0-9_]+_[0-9]{10}_[0-9a-f]{8}|tpl_[0-9a-f]{16}_new_[0-9]+)$/;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Whether a migrate run takes the database at `url` to state B by itself: only while the gate
 * (`OPS_REACH_GATE`, closed unless it says `open`) is open, only at a loopback address, and only when
 * the run names one of the local targets (`dbTargets`) or builds a scratch database of the tests. A
 * hosted database changes its state by command alone (docs/design/part-12.md).
 */
export function flipsByItself(run: {
  gate: 'open' | 'closed';
  /** What the run calls its databases (`targetName`). */
  target: string;
  url: string;
}): boolean {
  if (run.gate !== 'open') return false;
  const { hostname, searchParams } = new URL(run.url);
  // A `host` parameter would lead the driver elsewhere than the address says.
  if (!LOOPBACK_HOSTS.includes(hostname.toLowerCase()) || searchParams.has('host')) return false;
  return isMigrateTarget(run.target) || SCRATCH_DATABASE.test(databaseName(run.url));
}

/** `<host>/<database name>` of a URL: never its user or password. */
export function whereIs(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}/${databaseName(url)}`;
}

/**
 * Writes the database's own id once (design part 30, 2.5) and reads it back: a database that
 * already holds another id stops the run. The row is never changed here; a database without
 * `hosting.settings` (the fixture folders of the migration tests) is left alone.
 */
async function writeDatabaseIdentity(
  sql: postgres.Sql,
  url: string,
  databaseId: string,
): Promise<void> {
  const [table] = await sql.unsafe(`select to_regclass('hosting.settings') is not null as present`);
  if (!table?.present) return;
  await sql.unsafe(
    `insert into hosting.settings (key, value) values ('database_id', $1) on conflict do nothing`,
    [databaseId],
  );
  const stored = await ownDatabaseId(sql);
  if (stored !== databaseId) {
    throw new DatabaseIdentityError(
      `the database at ${whereIs(url)} says it is ${stored}; this run calls it ${databaseId}`,
    );
  }
}

interface PlannedDatabase {
  groups: { kind: MigrationKind; files: MigrationFile[] }[];
  /** The tenant database id the run gives this URL; undefined for a platform database alone. */
  databaseId?: string;
  /** With `--all` and `--database`: what the lines call the database instead of its name. */
  label?: string;
  /** The same runs: what the run is doing there, as the sentence of a failure. */
  doing?: string;
  /** The same runs: called first, before the lock is asked for and anything is written there. */
  begin?: (sql: postgres.Sql) => Promise<void>;
  /** The same runs: called last on the database's own connection, under its lock. */
  finish?: (sql: postgres.Sql) => Promise<void>;
}

/**
 * The owner run of the dated parts (docs/design/part-11.md 2.5; T11AS02a) on the runner's own
 * connection, after the files of a tenant database and inside its advisory lock, when the
 * database has the registry: every release tops the parts up. One log line per action, nothing
 * when there is nothing to do; an error ends the command with its reason (the files stay recorded).
 */
async function maintainParts(sql: postgres.Sql, database: string, s: Settings): Promise<void> {
  const [row] = await sql.unsafe(
    `select pg_catalog.to_regclass('lifecycle.dated_tables') is not null as present`,
  );
  if (!row?.present) return;
  let actions: Awaited<ReturnType<typeof maintainDatedPartsOn>>;
  try {
    actions = await maintainDatedPartsOn(sql);
  } catch (e) {
    const err = e as { message?: unknown; detail?: unknown };
    const detail = typeof err.detail === 'string' && err.detail ? ` (${err.detail})` : '';
    throw new Error(`parts ${database}: ${String(err.message ?? e)}${detail}`, { cause: e });
  }
  for (const action of actions) {
    s.log(`migrate: parts ${database}: ${formatDatedPartAction(action)}`);
  }
}

/** Takes a local database to state B, or says why it stays in state A. */
async function flipLocal(
  sql: postgres.Sql,
  database: string,
  databaseId: string,
  s: Settings,
): Promise<void> {
  const { log, warn } = reachLines(database, s);
  try {
    await flipToOps(sql, databaseId, { log });
    log('erp_ops holds the rights now, and erp_admin none (OPS_REACH_GATE=open)');
  } catch (error) {
    if (!(error instanceof ReachRefusedError)) throw error;
    warn(`it stays in state A: ${error.message}`);
  }
}

async function migrateDatabase(
  url: string,
  planned: PlannedDatabase,
  s: Settings,
  result: MigrateResult,
): Promise<void> {
  const { groups, databaseId, label } = planned;
  const database = databaseName(url);
  const shown = label ?? database;
  const sql = connect(url);
  /** The files applied here in state B that name `erp_admin`. */
  const named: MigrationFile[] = [];
  try {
    await planned.begin?.(sql);
    // The lock comes first: a second runner waits here, then finds every file recorded. It waits
    // without a snapshot, as the generated phase that may hold the lock builds indexes concurrently.
    const work = async (holder: number): Promise<void> => {
      await ensureMetaTables(sql, s.schema, holder);
      const rows = await sql.unsafe(
        `select kind, name, checksum from ${quoteIdent(s.schema)}.schema_migrations`,
      );
      const done = new Map(rows.map((r) => [`${r.kind}/${r.name}`, String(r.checksum)]));
      const pending = groups.some(({ files }) =>
        files.some((file) => !done.has(`${file.kind}/${file.name}`)),
      );
      await readyInStateB(sql, {
        pending,
        log: reachLines(shown, s).log,
        lockHolder: holder,
      });
      if (pending) await readyInStateA(sql, holder);
      for (const { files } of groups) {
        for (const file of files) {
          const key = `${file.kind}/${file.name}`;
          const before = done.get(key);
          if (before !== undefined) {
            if (before !== file.checksum) throw new MigrationChangedError(file.kind, file.name);
            continue;
          }
          let state: ReachState | null;
          planned.doing = `migration ${key} failed`;
          for (let attempt = 0; ; attempt++) {
            try {
              state = await applyFile(sql, file, s, holder);
              break;
            } catch (e) {
              if (e instanceof LockLostError || attempt >= s.retries || !isTransient(e)) throw e;
              result.retries++;
              const pause = s.retryPauseMs * (attempt + 1);
              const what =
                label === undefined
                  ? `${key} failed (${(e as Error).message})`
                  : `${key} failed on ${label}${codeSuffix(e)}`;
              s.log(`migrate: ${what}; retrying in ${pause} ms`);
              await sleep(pause);
            }
          }
          result.applied.push({ database, kind: file.kind, name: file.name });
          s.log(`migrate: applied ${key} to ${shown}`);
          if (state === 'B' && file.kind === 'tenant' && namesAdmin(file)) {
            const one = { database: shown, name: file.name, takes: takesFromAdmin(file) };
            result.namedAdmin = [...(result.namedAdmin ?? []), one];
            named.push(file);
          }
        }
      }
      // After the tenant files, still under the lock: the database's own id.
      planned.doing = 'its own id could not be written';
      await requireLock(sql, holder);
      if (databaseId !== undefined) await writeDatabaseIdentity(sql, url, databaseId);
      planned.doing = 'the parts of its dated tables could not be maintained';
      if (groups.some((g) => g.kind === 'tenant' && g.files.length > 0)) {
        await maintainParts(sql, shown, s);
      }
      planned.doing = 'the rights of erp_ops could not be brought up to date';
      await reachPass(sql, { ...reachLines(shown, s), lockHolder: holder });
      // The flip takes the lock of a run itself, on whatever connection it finds: a run that lost its
      // own begins again instead.
      await requireLock(sql, holder);
      if (
        databaseId !== undefined &&
        flipsByItself({ gate: reachGate(), target: s.target, url }) &&
        (await reachState(sql)) === 'A'
      ) {
        await flipLocal(sql, shown, databaseId, s);
      }
      planned.doing = 'its versions could not be recorded';
      // Cut during the parts, this run may be behind a newer one by now, whose record must stand.
      await requireLock(sql, holder);
      await planned.finish?.(sql);
    };
    // The limit holds for all the waiting on this database together, however often the lock is lost.
    let waited = 0;
    // The driver opens a new connection when one is cut, and the lock is gone with the old one:
    // it is taken again, behind a run that has it by now, and `work` reads anew what is applied.
    for (let lost = 0; ; lost++) {
      const asked = performance.now();
      const locked = (holder: number): Promise<void> => {
        waited += performance.now() - asked;
        return work(holder);
      };
      const limit =
        s.lockWaitMs === undefined
          ? undefined
          : { ms: Math.max(0, s.lockWaitMs - waited), busy: lockHeld };
      try {
        await withTryLock(sql, `erp:migrate:${s.schema}`, locked, limit, () =>
          s.log(`migrate: ${shown}: another run holds the migration lock; waiting for it`),
        );
        break;
      } catch (e) {
        if (!(e instanceof LockLostError) || lost >= s.retries) throw e;
        result.retries++;
        delete planned.doing;
        s.log(`migrate: ${shown}: ${e.message}; taking the lock again`);
      }
    }
  } finally {
    // After a failure too: the next run does not apply those files again, so it would not name them.
    if (named.length > 0) {
      const lines = await namedLines(sql, shown, named);
      if (lines.length > 0) result.namedLines = [...(result.namedLines ?? []), ...lines];
    }
    await sql.end({ timeout: 5 });
  }
}

/** Two tenant database ids whose URLs name one database (the rule of `assertOneIdPerUrl`), or null. */
function idsOfOneUrl(tenantUrls: Record<string, string>): [string, string] | null {
  const seen = new Map<string, string>();
  for (const [databaseId, url] of Object.entries(tenantUrls)) {
    const parsed = new URL(url);
    // A URL without a database name connects to the database named like its user.
    const name = databaseName(url) || parsed.username;
    const key = `${parsed.hostname.toLowerCase()}:${parsed.port || '5432'}/${name}`;
    const other = seen.get(key);
    if (other !== undefined) return [other, databaseId];
    seen.set(key, databaseId);
  }
  return null;
}

/**
 * Throws DatabaseIdentityError when two tenant database ids name one database by its URL: the
 * same host (any case), port (5432 when left out) and database name, whatever user, password or
 * parameters each URL carries; one database cannot be two. Two forms of one database (`localhost`
 * and `127.0.0.1`) pass here and are stopped by the own id the first one writes.
 */
export function assertOneIdPerUrl(tenantUrls: Record<string, string>): void {
  const same = idsOfOneUrl(tenantUrls);
  if (same === null) return;
  const [other, databaseId] = same;
  throw new DatabaseIdentityError(
    `the database ids ${other} and ${databaseId} both name the database at ${whereIs(tenantUrls[databaseId] ?? '')}`,
  );
}

/** Writes what the tenant database behind `sql` has into its row of `platform.database_versions`. */
async function recordVersion(
  sql: postgres.Sql,
  platformUrl: string,
  databaseId: string,
  s: Settings,
): Promise<void> {
  const rows = (
    await sql.unsafe(
      `select name, checksum from ${quoteIdent(s.schema)}.schema_migrations where kind = 'tenant'`,
    )
  ).map((r) => ({ name: String(r.name), checksum: String(r.checksum) }));
  const latest = rows.map((r) => r.name).sort()[rows.length - 1] ?? '';
  const platform = connect(platformUrl);
  try {
    await platform.unsafe(
      `insert into platform.database_versions (database_id, applied, latest, files_sha256)
       values ($1, $2, $3, $4)
       on conflict (database_id)
       do update set applied = excluded.applied, latest = excluded.latest,
                     files_sha256 = excluded.files_sha256, migrated_at = now()`,
      [databaseId, rows.length, latest, filesDigest(rows)],
    );
  } finally {
    await platform.end({ timeout: 5 });
  }
}

const lockHeld = (): Error => new DatabasesError('another run held its migration lock too long');

/**
 * Refuses a database without an own id where one was migrated before (`mustHoldOwnId`): the stored
 * credential now names another, empty one, which would get every file and the id, and the release
 * would go out over the database that serves the tenants and never got the new files.
 */
async function requireOwnId(sql: postgres.Sql): Promise<void> {
  if ((await ownDatabaseId(sql)) !== null) return;
  throw new DatabasesError(
    'the database its URL reaches holds no id of its own, although this one was migrated before',
  );
}

/** The reason of a failed database: a fixed sentence with a file name and an error code at most. */
function failureOf(error: unknown, doing = 'it could not be opened as the migrator'): string {
  // Each of them says a fixed sentence, with names of the database's own at most.
  if (
    error instanceof MigrationChangedError ||
    error instanceof DatabasesError ||
    error instanceof ReachStoppedError ||
    error instanceof ReachBrokenError
  ) {
    return error.message;
  }
  if (error instanceof DatabaseIdentityError) {
    return 'the database its URL reaches holds the id of another database';
  }
  // `maintainParts` wraps the driver's error.
  return `${doing}${codeSuffix(error) || codeSuffix((error as Error | null)?.cause)}`;
}

/** The tenant databases of a run with `all` or `databaseId`, checked before any is migrated. */
async function tenantTargets(options: MigrateOptions, env: Env): Promise<MigrationTarget[]> {
  let targets: MigrationTarget[];
  if (options.databaseId === undefined) {
    targets = (await migrationTargets(env)).filter((t) => t.kind !== 'platform');
  } else {
    const target = await migrationTarget(options.databaseId, env);
    if (target === null) {
      throw new DatabasesError(
        `no database ${options.databaseId} in the environment or the registry, or it is retired`,
      );
    }
    targets = [target];
  }
  const urls: Record<string, string> = {};
  for (const { id, url } of targets) {
    if (url === null) continue;
    try {
      assertDirectUrl(url);
    } catch (e) {
      throw new DatabasesError(
        e instanceof PoolerUrlError
          ? `the migrator URL of ${id} names a pooler; migrations need the direct database URL`
          : `the migrator URL of ${id} is not a valid URL`,
      );
    }
    urls[id] = url;
  }
  // As `assertOneIdPerUrl`, without the host: here it can be that of a sealed credential.
  const same = idsOfOneUrl(urls);
  if (same !== null) {
    throw new DatabaseIdentityError(
      `the database ids ${same[0]} and ${same[1]} both name one database by their URLs`,
    );
  }
  return targets;
}

/**
 * The run of `all` and `databaseId`. A database that serves as platform and tenant database is
 * done as the one, then as the other; two targets never share a URL (`tenantTargets`), so no
 * database is migrated twice at once. Answers the tenant databases that did not fail.
 */
async function migrateTargets(
  options: MigrateOptions,
  env: Env,
  files: { platform: MigrationFile[]; tenant: MigrationFile[] },
  s: Settings,
  result: MigrateResult,
): Promise<{ id: string; url: string }[]> {
  const { platformUrl } = loadDbEnv('migrator', env);
  if (options.all) {
    const planned: PlannedDatabase = {
      groups: [{ kind: 'platform', files: files.platform }],
      label: 'platform',
    };
    try {
      await migrateDatabase(platformUrl, planned, s, result);
    } catch (e) {
      throw new DatabasesError(
        `the platform database failed, so no tenant database was migrated: ${failureOf(e, planned.doing)}`,
      );
    }
  }
  const targets = await tenantTargets(options, env);
  const mustHold = await mustHoldOwnId(targets, env);
  const failed = new Map<string, string>();
  const one = async ({ id, url, registered, problem }: MigrationTarget): Promise<void> => {
    if (url === null) {
      failed.set(id, TARGET_PROBLEMS[problem ?? 'no_credential']);
      return;
    }
    const planned: PlannedDatabase = {
      groups: [{ kind: 'tenant', files: files.tenant }],
      databaseId: id,
      label: id,
    };
    if (mustHold.has(id)) planned.begin = requireOwnId;
    if (registered) planned.finish = (sql) => recordVersion(sql, platformUrl, id, s);
    try {
      await migrateDatabase(url, planned, s, result);
    } catch (e) {
      failed.set(id, failureOf(e, planned.doing));
    }
  };
  const queue = [...targets];
  const lane = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) await one(next);
  };
  await Promise.all(Array.from({ length: options.parallel ?? DEFAULT_PARALLEL }, lane));
  for (const { id } of targets) {
    const message = failed.get(id);
    if (message !== undefined) result.failed.push({ databaseId: id, message });
  }
  return targets.flatMap(({ id, url }) => (url === null || failed.has(id) ? [] : [{ id, url }]));
}

/** The line of the state of one tenant database; a warning of the GitHub job too where one is due. */
function tellReach({ line, state, lost }: DatabaseReach, s: Settings): void {
  s.log(line);
  if (s.onGitHub && (state !== 'B' || lost)) s.log(`::warning::${line}`);
}

/**
 * The end of a run with `all` or `databaseId`: the state of each of `databases`, in their order. One
 * whose `erp_ops` may not hold the rights of state B, or whose state cannot be read, is a failed one:
 * its files stay applied, and the others are told all the same.
 */
async function tellReachOf(
  databases: readonly { id: string; url: string }[],
  s: Settings,
  result: MigrateResult,
): Promise<void> {
  for (const { id, url } of databases) {
    try {
      for (const reach of await reachStates(s.target, { [id]: url })) {
        tellReach(reach, s);
        if (reach.unsafe) {
          const { message } = new ReachUnsafeError([reach.unsafe]);
          result.failed.push({ databaseId: id, message });
        }
      }
    } catch (e) {
      // Never what the driver said: it can name the host of the sealed URL.
      const message = failureOf(e, 'the state of its rights could not be read');
      result.failed.push({ databaseId: id, message });
    }
  }
}

/** Tells what is still true of the files that name `erp_admin` where `erp_ops` holds the rights. */
function tellNamedAdmin(result: MigrateResult, s: Settings): void {
  for (const line of result.namedLines ?? []) {
    s.log(line);
    if (s.onGitHub) s.log(`::warning::${line}`);
  }
}

export async function migrate(options: MigrateOptions = {}): Promise<MigrateResult> {
  checkRunOptions(options);
  const wide = options.all === true || options.databaseId !== undefined;
  if (wide && options.generated === 'only') {
    throw new DatabasesError('--generated goes with neither --all nor --database');
  }
  const env = (wide ? registryEnv : commandEnv)(options.target, options.env);
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const dir = options.migrationsDir ?? defaultMigrationsDir;
  const s: Settings = {
    schema: options.schema ?? 'meta',
    lockTimeoutMs: options.lockTimeoutMs ?? 5000,
    retries: options.retries ?? 5,
    retryPauseMs: options.retryPauseMs ?? 500,
    ...(options.all ? { lockWaitMs: options.lockWaitMs ?? ALL_LOCK_WAIT_MS } : {}),
    log: options.log ?? ((line) => console.log(line)),
    target: targetName(options.target, options.env),
    onGitHub: warnsOnGitHub(options.target, options.env),
  };
  // Refuse before any connection is made.
  for (const url of [platformUrl, ...Object.values(tenantUrls)]) assertDirectUrl(url);
  assertOneIdPerUrl(tenantUrls);

  const platform = readMigrationFiles(dir, 'platform');
  const tenant = readMigrationFiles(dir, 'tenant');
  for (const extra of options.extraFiles ?? []) {
    const file = readMigrationFile(extra.path, extra.kind);
    const list = extra.kind === 'platform' ? platform : tenant;
    if (list.some((f) => f.name === file.name)) {
      throw new Error(`migration ${extra.kind}/${file.name} is in the folder already`);
    }
    list.push(file);
  }
  const result: MigrateResult = { applied: [], retries: 0, failed: [] };
  const mode = options.generated ?? 'also';
  if (wide) {
    try {
      const migrated = await migrateTargets(options, env, { platform, tenant }, s, result);
      const { applied, failed } = result;
      s.log(
        failed.length === 0
          ? `migrate: ok, ${applied.length} file(s) applied`
          : `migrate: ${applied.length} file(s) applied, ${failed.length} database(s) failed`,
      );
      // As without the flags, the phase needs every file applied; `--database` is one database's files.
      if (options.all && mode !== 'skip' && failed.length === 0) {
        result.generated = await migrateGenerated(options, s);
      }
      await tellReachOf(migrated, s, result);
    } finally {
      tellNamedAdmin(result, s);
    }
    return result;
  }
  // One database may serve several targets (the default); it is then migrated once, platform first.
  const plan = new Map<string, PlannedDatabase>();
  plan.set(platformUrl, { groups: [{ kind: 'platform', files: platform }] });
  for (const [databaseId, url] of Object.entries(tenantUrls)) {
    const planned = plan.get(url) ?? { groups: [] };
    planned.groups.push({ kind: 'tenant', files: tenant });
    planned.databaseId = databaseId;
    plan.set(url, planned);
  }
  try {
    if (mode !== 'only') {
      for (const [url, planned] of plan) await migrateDatabase(url, planned, s, result);
      s.log(`migrate: ok, ${result.applied.length} file(s) applied`);
    }
    if (mode !== 'skip') result.generated = await migrateGenerated(options, s);
  } catch (error) {
    // The next run does not apply those files again, so it would not name them: a run that fails
    // at a later file or in the generated phase names them before it ends.
    tellNamedAdmin(result, s);
    throw error;
  }
  tellNamedAdmin(result, s);
  const problems: string[] = [];
  for (const reach of await reachStates(s.target, tenantUrls)) {
    tellReach(reach, s);
    if (reach.unsafe) problems.push(`${reach.line}: ${reach.unsafe}`);
  }
  if (problems.length > 0) throw new ReachUnsafeError(problems);
  return result;
}

/** What a run calls its databases: the target, `dev` when `env` names none, else `env`. */
export function targetName(target: string | undefined, env: Env = process.env): string {
  if (target !== undefined) return target;
  return commandEnv(undefined, env) === env ? 'env' : 'dev';
}

/**
 * Whether a warning of a run is one of the GitHub job as well: in a job of GitHub, and only when the
 * addresses come from the environment. The local databases of a named target are nobody's news, and
 * neither is the local `dev` a job without addresses falls back to (the two `pnpm db:migrate` of
 * `.github/workflows/ci.yml`).
 */
export function warnsOnGitHub(target: string | undefined, env: Env = process.env): boolean {
  return env.GITHUB_ACTIONS === 'true' && targetName(target, env) === 'env';
}

/** The state of one tenant database, as `reachStates` answers it. */
export interface DatabaseReach {
  line: string;
  state: ReachState | null;
  /** State B: `erp_ops` lacks something of its list. */
  lost: boolean;
  /** State B: why `erp_ops` may not hold the rights, or null. */
  unsafe: string | null;
}

/** The state of each tenant database, with its line; a database of several ids has one for each. */
export async function reachStates(
  target: string,
  tenantUrls: Record<string, string>,
): Promise<DatabaseReach[]> {
  const out: DatabaseReach[] = [];
  for (const [databaseId, url] of Object.entries(tenantUrls)) {
    const sql = connect(url);
    try {
      const state = await reachState(sql);
      const lost = state === 'B' && (await stateBProblems(sql)).lost.length > 0;
      const unsafe = state === 'B' ? await unsafeInStateB(sql) : null;
      out.push({ line: formatReachState(target, databaseId, state, lost), state, lost, unsafe });
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
  return out;
}

/** What `pnpm db:migrate` says when it refuses (docs/design/part-31.md 2.4). */
export const STANDBY_REFUSAL =
  'a standby is configured: run pnpm standby:migrate, which migrates it first';

/**
 * The refusal of `pnpm db:migrate` while a standby is configured (`STANDBY_URLS` non-empty; an
 * empty CI secret counts as unset), else undefined: logical replication does not copy changes of
 * structure, so the standby must be migrated before its primary, which `pnpm standby:migrate` does.
 */
export function standbyRefusal(env: Env): string | undefined {
  const urls = env.STANDBY_URLS;
  return typeof urls === 'string' && urls.trim() !== '' ? STANDBY_REFUSAL : undefined;
}

/**
 * The generated-migrations phase with the runner's settings. In every form of the command it visits
 * the databases of the registry too, so it gets the caller's keys also beside a target.
 */
function migrateGenerated(options: MigrateOptions, s: Settings): Promise<ApplyGeneratedResult> {
  return applyGeneratedMigrations({
    env: registryEnv(options.target, options.env),
    schema: s.schema,
    lockTimeoutMs: s.lockTimeoutMs,
    retries: s.retries,
    retryPauseMs: s.retryPauseMs,
    log: s.log,
    onGitHub: s.onGitHub,
    ...(options.generatedTenantIds ? { tenantIds: options.generatedTenantIds } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

/** `--generated`: the phase alone; `--no-generated`: the files alone; neither: both. */
export function generatedFromArgs(argv: string[]): GeneratedMode {
  const only = argv.includes('--generated');
  const skip = argv.includes('--no-generated');
  if (only && skip) throw new Error('--generated and --no-generated exclude each other');
  return only ? 'only' : skip ? 'skip' : 'also';
}

/**
 * The exit code of `pnpm db:migrate` (docs/DECISIONS.md, TS10AS06): 0 when every file applied,
 * whatever one tenant's generated item did (it is logged and retried at the next run, so it never
 * blocks a release); with `--generated` (the hourly workflow) 1 when an item failed.
 */
export function migrateExitCode(mode: GeneratedMode, result: MigrateResult): 0 | 1 {
  return mode === 'only' && (result.generated?.failed.length ?? 0) > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Before any argument is read or connection made; the message names no value.
  const refusal = standbyRefusal(process.env);
  if (refusal) {
    console.error(`migrate: ${refusal}`);
    process.exit(1);
  }
  try {
    const argv = process.argv.slice(2);
    refuseUrls(argv);
    const generated = generatedFromArgs(argv);
    const result = await migrate({
      target: targetFromArgs(argv),
      extraFiles: extraFilesFromArgs(argv),
      generated,
      ...migrateFlagsFromArgs(argv),
    });
    for (const { databaseId, message } of result.failed) {
      console.error(`migrate: database ${databaseId} failed: ${message}`);
    }
    if (result.failed.length > 0) process.exit(1);
    if (migrateExitCode(generated, result) !== 0) {
      console.error(`migrate: ${result.generated?.failed.length} generated item(s) failed`);
      process.exit(1);
    }
  } catch (e) {
    // `refuseUrls` stops a typed URL; this is for what a driver or another function says.
    console.error(`migrate: ${scrubUrlText((e as Error).message, [])}`);
    process.exit(1);
  }
}
