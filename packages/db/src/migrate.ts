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
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { DatabaseIdentityError } from './contract.ts';
import { formatDatedPartAction, maintainDatedPartsOn } from './dated-parts.ts';
import { commandEnv, type Env, loadDbEnv, targetFromArgs } from './env.ts';
import { type ApplyGeneratedResult, applyGeneratedMigrations } from './generated/apply.ts';
import { JSON_TYPES } from './json-types.ts';

export type MigrationKind = 'platform' | 'tenant';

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
  log?: (line: string) => void;
  /**
   * The generated-migrations phase (design part 33, 2.2): `also` after the files (default),
   * `only` the phase (`--generated`), `skip` the files alone (`--no-generated`).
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
  /** What the generated-migrations phase did; absent when it was skipped. */
  generated?: ApplyGeneratedResult;
}

export class PoolerUrlError extends Error {
  constructor(host: string, why: string) {
    super(
      `refusing to run against ${host}: ${why}. Migrations and online steps take session ` +
        'advisory locks and per-file transactions, which a pooler breaks; use the direct database URL.',
    );
    this.name = 'PoolerUrlError';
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

export const defaultMigrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'migrations',
);

/** Throws PoolerUrlError for a pooler host (`-pooler` in the name) or `pgbouncer=true`. */
export function assertDirectUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('a database URL is not a valid URL');
  }
  if (parsed.hostname.includes('-pooler')) {
    throw new PoolerUrlError(parsed.hostname, 'the host name contains "-pooler"');
  }
  if (parsed.searchParams.get('pgbouncer') === 'true') {
    throw new PoolerUrlError(parsed.hostname, 'the URL says pgbouncer=true');
  }
}

export const databaseName = (url: string): string => new URL(url).pathname.replace(/^\//, '');

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a plain identifier: ${name}`);
  return `"${name}"`;
}

/** Opens the one connection a runner uses (the advisory lock belongs to this session). */
export function connect(url: string): postgres.Sql {
  assertDirectUrl(url);
  return postgres(url, { max: 1, max_lifetime: null, onnotice: () => {}, types: JSON_TYPES });
}

/** The connection that held a session advisory lock is gone, and the lock with it. */
export class LockLostError extends Error {
  /** One of the driver's connection codes: no statement is tried again after it. */
  readonly code = 'CONNECTION_LOCK_LOST';
  constructor() {
    super('the connection that held the lock of this run was lost');
    this.name = 'LockLostError';
  }
}

/**
 * Holds a session advisory lock named `name` on `sql` while `fn` runs, taking it with
 * `pg_try_advisory_lock` in a short loop: a session waiting in a lock statement holds a snapshot,
 * which a `create index concurrently` of the lock's holder waits for (a deadlock). Without `wait`
 * it tries until it has the lock, with it it throws `wait.busy()` after `wait.ms`. `onBusy` is
 * called after each try that found the lock taken. `fn` gets the backend that holds the lock:
 * the driver opens a new connection without an error when one ends between two statements, so work
 * that needs the lock compares it (`assertLockHolder`).
 */
export async function withTryLock<T>(
  sql: postgres.Sql,
  name: string,
  fn: (backend: number) => Promise<T>,
  wait?: { ms: number; busy: () => Error },
  onBusy?: () => Promise<void>,
): Promise<T> {
  const started = Date.now();
  let backend: number;
  for (;;) {
    const [row] = await sql.unsafe(
      'select pg_try_advisory_lock(hashtextextended($1, 0)) as ok, pg_backend_pid() as backend',
      [name],
    );
    if (row?.ok === true) {
      backend = Number(row.backend);
      break;
    }
    if (wait && Date.now() - started >= wait.ms) throw wait.busy();
    await onBusy?.();
    await sleep(100);
  }
  try {
    return await fn(backend);
  } finally {
    await sql.unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [name]);
  }
}

/** The lock of whoever changes the tables of a tenant database: files, and the generated phase. */
export const migrationLock = (schema: string): string => `erp:migrate:${schema}`;
/**
 * Held by a session that waits for `migrationLock`. The window of a move holds that lock shared, so
 * windows that follow each other could keep a migration out for ever; none opens while this one is held
 * (`keepMigrationsOut` of `copy/window.ts`). It ends with its session, as every lock here does.
 */
export const migrationWaitingLock = (schema: string): string => `${migrationLock(schema)}:waiting`;

const WINDOW_NAME = 'erp-move:';
/** What a connection of a move's window calls itself (`application_name`) while it keeps migrations out. */
export const windowName = (moveId: string): string => `${WINDOW_NAME}${moveId}`;

/** So often a session that waits looks who has the lock now. */
const LOOK_AGAIN_MS = 5_000;

/** Who holds the lock, for the log; undefined when it was let go meanwhile. */
async function migrationLockHolder(sql: postgres.Sql, schema: string): Promise<string | undefined> {
  const rows = await sql.unsafe(
    `select distinct coalesce(a.application_name, '') as name
       from pg_catalog.pg_locks l
       join pg_catalog.pg_database d on d.oid = l.database and d.datname = current_database()
       left join pg_catalog.pg_stat_activity a on a.pid = l.pid
      where l.locktype = 'advisory' and l.objsubid = 1 and l.granted
        and (l.classid::bigint << 32) | l.objid::bigint = hashtextextended($1, 0)
      order by 1`,
    [migrationLock(schema)],
  );
  if (rows.length === 0) return undefined;
  const moves = rows
    .map((row) => String(row.name))
    .filter((name) => name.startsWith(WINDOW_NAME))
    .map((name) => name.slice(WINDOW_NAME.length));
  if (moves.length === 0) return 'another run holds the migration lock; waiting for it';
  return (
    `the window of the move ${moves.join(', ')} holds the migration lock; waiting for its end, and ` +
    'no other window opens before this run ("pnpm db:move list --open")'
  );
}

/**
 * `withTryLock` for the lock of the migrations, without an end. While it waits it holds
 * `migrationWaitingLock`, so only the windows that are open already come before it, and `say` is told
 * what it waits for: at first, and again when that is something else.
 */
export async function withMigrationLock<T>(
  sql: postgres.Sql,
  schema: string,
  say: (what: string) => void,
  fn: (backend: number) => Promise<T>,
): Promise<T> {
  const waiting = migrationWaitingLock(schema);
  /** The backend that holds `waiting`: a new connection of the driver has it no more. */
  let claimed: number | null = null;
  let said: string | undefined;
  let looked = 0;
  const onBusy = async (): Promise<void> => {
    // Not taken twice by one backend, which would have to let it go twice.
    const [row] = await sql.unsafe(
      `select pg_backend_pid() as backend,
              case when pg_backend_pid() = $2::int then true
                   else pg_try_advisory_lock(hashtextextended($1, 0)) end as ok`,
      [waiting, claimed],
    );
    claimed = row?.ok === true ? Number(row.backend) : null;
    if (said !== undefined && Date.now() - looked < LOOK_AGAIN_MS) return;
    looked = Date.now();
    const holder = await migrationLockHolder(sql, schema);
    if (holder === undefined || holder === said) return;
    said = holder;
    say(holder);
  };
  const run = async (backend: number): Promise<T> => {
    // Windows are kept out by the lock itself from here on.
    if (claimed === backend) {
      await sql.unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [waiting]);
    }
    return fn(backend);
  };
  return withTryLock(sql, migrationLock(schema), run, undefined, onBusy);
}

/** Throws `LockLostError` unless `backend`, read on the connection now, is the lock's holder. */
export function assertLockHolder(holder: number, backend: unknown): void {
  if (Number(backend) !== holder) throw new LockLostError();
}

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

interface MigrationFile {
  kind: MigrationKind;
  name: string;
  sql: string;
  checksum: string;
  /** First line `-- erp:no-transaction`: one statement, run outside a transaction. */
  noTransaction: boolean;
}

const fileName = /^\d{4}_[a-z0-9_]+\.sql$/;
const noTransactionMarker = /^\s*-- erp:no-transaction\s*$/m;

const withoutComments = (sql: string): string =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();

export function readMigrationFiles(dir: string, kind: MigrationKind): MigrationFile[] {
  let names: string[];
  try {
    names = readdirSync(join(dir, kind)).filter((n) => n.endsWith('.sql'));
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT') return [];
    throw e;
  }
  names.sort();
  return names.map((name) => readMigrationFile(join(dir, kind, name), kind));
}

/** One migration file of `kind`, read from `path`; its name follows the folder's rule. */
export function readMigrationFile(path: string, kind: MigrationKind): MigrationFile {
  const name = basename(path);
  if (!fileName.test(name)) {
    throw new Error(`migration ${kind}/${name}: the name must look like 0001_what_it_does.sql`);
  }
  const sql = readFileSync(path, 'utf8');
  const noTransaction = noTransactionMarker.test(sql.split('\n').slice(0, 5).join('\n'));
  if (noTransaction) {
    const code = withoutComments(sql);
    if (code.replace(/;\s*$/, '').includes(';')) {
      throw new Error(`migration ${kind}/${name}: a no-transaction file holds one statement`);
    }
  }
  const checksum = createHash('sha256').update(sql).digest('hex');
  return { kind, name, sql, checksum, noTransaction };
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
    out.push({ kind: m[1] as MigrationKind, path: resolve(m[2]) });
  }
  return out;
}

export async function ensureMetaTables(sql: postgres.Sql, schema: string): Promise<void> {
  const s = quoteIdent(schema);
  await sql.unsafe(`create schema if not exists ${s}`);
  await sql.unsafe(`create table if not exists ${s}.schema_migrations (
    kind text not null check (kind in ('platform', 'tenant')),
    name text not null,
    checksum text not null,
    applied_at timestamptz not null default now(),
    primary key (kind, name)
  )`);
  await sql.unsafe(`create table if not exists ${s}.online_steps (
    id text primary key,
    status text not null default 'running' check (status in ('running', 'done')),
    state jsonb,
    started_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`);
  // The tenant restore (design part 38, 2.11) reads which migrations and online steps a database
  // and its snapshot have, as the admin role: reading only, and only these two tables.
  await sql.unsafe(`do $grant$ begin
    if exists (select from pg_catalog.pg_roles where rolname = 'erp_admin') then
      grant usage on schema ${s} to erp_admin;
      grant select on ${s}.schema_migrations, ${s}.online_steps to erp_admin;
    end if;
  end $grant$`);
  await ensureGeneratedLedger(sql, schema);
}

/**
 * The ledger of generated migrations (design part 33, 2.6), beside `schema_migrations` on
 * purpose: generated migrations differ per database, and `pnpm db:versions` compares
 * `schema_migrations` with the build's files. No app role is granted anything on it.
 */
export async function ensureGeneratedLedger(sql: postgres.Sql, schema: string): Promise<void> {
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
  log: (line: string) => void;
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

/** Throws `LockLostError` when the connection is no longer the one that took the lock. */
export async function requireLock(
  sql: postgres.Sql | postgres.TransactionSql,
  holder: number,
): Promise<void> {
  const [row] = await sql.unsafe('select pg_backend_pid() as backend');
  assertLockHolder(holder, row?.backend);
}

/** Applies one file and records it, on the connection `holder` that holds the lock or not at all. */
async function applyFile(
  sql: postgres.Sql,
  file: MigrationFile,
  s: Settings,
  holder: number,
): Promise<void> {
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
    return;
  }
  await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    await requireLock(tx, holder);
    await tx.unsafe(file.sql).simple();
    await tx.unsafe(record, params);
  });
}

/** `<host>/<database name>` of a URL: never its user or password. */
export function whereIs(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}/${databaseName(url)}`;
}

/** The own id a database holds in `hosting.settings`, or null (no row, or no such table). */
async function ownDatabaseId(sql: postgres.Sql): Promise<string | null> {
  const [table] = await sql.unsafe(`select to_regclass('hosting.settings') is not null as present`);
  if (!table?.present) return null;
  const [row] = await sql.unsafe(`select value from hosting.settings where key = 'database_id'`);
  return row ? String(row.value) : null;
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

export interface DatabaseIdentity {
  /** The own id of `hosting.settings`, or null when the database holds none yet. */
  databaseId: string | null;
  /** The tenant files of this build (folder order) not yet recorded as applied there. */
  pendingTenantMigrations: string[];
}

/**
 * What a tenant database says about itself, read on a connection of the caller: its own id and
 * the tenant migrations of this build it lacks. Reads only; a database never migrated (no
 * bookkeeping table) lacks every file.
 */
export async function readDatabaseIdentity(
  sql: postgres.Sql,
  options: { migrationsDir?: string; schema?: string } = {},
): Promise<DatabaseIdentity> {
  const schema = options.schema ?? 'meta';
  const files = readMigrationFiles(options.migrationsDir ?? defaultMigrationsDir, 'tenant');
  const databaseId = await ownDatabaseId(sql);
  const [table] = await sql.unsafe(`select to_regclass($1) is not null as present`, [
    `${quoteIdent(schema)}.schema_migrations`,
  ]);
  const applied = new Set<string>();
  if (table?.present) {
    const rows = await sql.unsafe(
      `select name from ${quoteIdent(schema)}.schema_migrations where kind = 'tenant'`,
    );
    for (const row of rows) applied.add(String(row.name));
  }
  return {
    databaseId,
    pendingTenantMigrations: files.map((f) => f.name).filter((name) => !applied.has(name)),
  };
}

interface PlannedDatabase {
  groups: { kind: MigrationKind; files: MigrationFile[] }[];
  /** The tenant database id the run gives this URL; undefined for a platform database alone. */
  databaseId?: string;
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

async function migrateDatabase(
  url: string,
  { groups, databaseId }: PlannedDatabase,
  s: Settings,
  result: MigrateResult,
): Promise<void> {
  const database = databaseName(url);
  const sql = connect(url);
  try {
    // The lock comes first: a second runner waits here, then finds every file recorded. It waits
    // without a snapshot, as the generated phase that may hold the lock builds indexes concurrently.
    const work = async (holder: number): Promise<void> => {
      await ensureMetaTables(sql, s.schema);
      const rows = await sql.unsafe(
        `select kind, name, checksum from ${quoteIdent(s.schema)}.schema_migrations`,
      );
      const done = new Map(rows.map((r) => [`${r.kind}/${r.name}`, String(r.checksum)]));
      for (const { files } of groups) {
        for (const file of files) {
          const key = `${file.kind}/${file.name}`;
          const before = done.get(key);
          if (before !== undefined) {
            if (before !== file.checksum) throw new MigrationChangedError(file.kind, file.name);
            continue;
          }
          for (let attempt = 0; ; attempt++) {
            try {
              await applyFile(sql, file, s, holder);
              break;
            } catch (e) {
              if (e instanceof LockLostError || attempt >= s.retries || !isTransient(e)) throw e;
              result.retries++;
              const pause = s.retryPauseMs * (attempt + 1);
              s.log(`migrate: ${key} failed (${(e as Error).message}); retrying in ${pause} ms`);
              await sleep(pause);
            }
          }
          result.applied.push({ database, kind: file.kind, name: file.name });
          s.log(`migrate: applied ${key} to ${database}`);
        }
      }
      // After the tenant files, still under the lock: the database's own id.
      await requireLock(sql, holder);
      if (databaseId !== undefined) await writeDatabaseIdentity(sql, url, databaseId);
      if (groups.some((g) => g.kind === 'tenant' && g.files.length > 0)) {
        await maintainParts(sql, database, s);
      }
    };
    // The driver opens a new connection when one is cut, and the lock is gone with the old one:
    // it is taken again, behind a run that has it by now, and `work` reads anew what is applied.
    for (let lost = 0; ; lost++) {
      try {
        await withMigrationLock(
          sql,
          s.schema,
          (what) => s.log(`migrate: ${database}: ${what}`),
          work,
        );
        break;
      } catch (e) {
        if (!(e instanceof LockLostError) || lost >= s.retries) throw e;
        result.retries++;
        s.log(`migrate: ${database}: ${e.message}; taking the lock again`);
      }
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Throws DatabaseIdentityError when two tenant database ids name one database by its URL: the
 * same host (any case), port (5432 when left out) and database name, whatever user, password or
 * parameters each URL carries; one database cannot be two. Two forms of one database (`localhost`
 * and `127.0.0.1`) pass here and are stopped by the own id the first one writes.
 */
export function assertOneIdPerUrl(tenantUrls: Record<string, string>): void {
  const seen = new Map<string, string>();
  for (const [databaseId, url] of Object.entries(tenantUrls)) {
    const parsed = new URL(url);
    // A URL without a database name connects to the database named like its user.
    const name = databaseName(url) || parsed.username;
    const key = `${parsed.hostname.toLowerCase()}:${parsed.port || '5432'}/${name}`;
    const other = seen.get(key);
    if (other !== undefined) {
      throw new DatabaseIdentityError(
        `the database ids ${other} and ${databaseId} both name the database at ${whereIs(url)}`,
      );
    }
    seen.set(key, databaseId);
  }
}

export async function migrate(options: MigrateOptions = {}): Promise<MigrateResult> {
  const env = commandEnv(options.target, options.env);
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const dir = options.migrationsDir ?? defaultMigrationsDir;
  const s: Settings = {
    schema: options.schema ?? 'meta',
    lockTimeoutMs: options.lockTimeoutMs ?? 5000,
    retries: options.retries ?? 5,
    retryPauseMs: options.retryPauseMs ?? 500,
    log: options.log ?? ((line) => console.log(line)),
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
  // One database may serve several targets (the default); it is then migrated once, platform first.
  const plan = new Map<string, PlannedDatabase>();
  plan.set(platformUrl, { groups: [{ kind: 'platform', files: platform }] });
  for (const [databaseId, url] of Object.entries(tenantUrls)) {
    const planned = plan.get(url) ?? { groups: [] };
    planned.groups.push({ kind: 'tenant', files: tenant });
    planned.databaseId = databaseId;
    plan.set(url, planned);
  }
  const result: MigrateResult = { applied: [], retries: 0 };
  const mode = options.generated ?? 'also';
  if (mode !== 'only') {
    for (const [url, planned] of plan) await migrateDatabase(url, planned, s, result);
    s.log(`migrate: ok, ${result.applied.length} file(s) applied`);
  }
  if (mode !== 'skip') result.generated = await migrateGenerated(env, options, s);
  return result;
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

/** The generated-migrations phase with the runner's settings. */
function migrateGenerated(
  env: Env,
  options: MigrateOptions,
  s: Settings,
): Promise<ApplyGeneratedResult> {
  return applyGeneratedMigrations({
    env,
    schema: s.schema,
    lockTimeoutMs: s.lockTimeoutMs,
    retries: s.retries,
    retryPauseMs: s.retryPauseMs,
    log: s.log,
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
    const generated = generatedFromArgs(argv);
    const result = await migrate({
      target: targetFromArgs(argv),
      extraFiles: extraFilesFromArgs(argv),
      generated,
    });
    if (migrateExitCode(generated, result) !== 0) {
      console.error(`migrate: ${result.generated?.failed.length} generated item(s) failed`);
      process.exit(1);
    }
  } catch (e) {
    console.error(`migrate: ${(e as Error).message}`);
    process.exit(1);
  }
}
