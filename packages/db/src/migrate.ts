// pnpm db:migrate [--target dev|test|split|e2e|perf|rehearsal] [--extra <kind>=<file>]: applies
// packages/db/migrations/platform to the platform database and packages/db/migrations/tenant to
// every tenant database, as erp_migrator, in file order, each file in one transaction. See
// docs/ARCHITECTURE.md §15. After the files of a tenant database it tops up the parts of the
// dated tables as their owner (`maintainDatedPartsOn`, part 11). `--extra tenant=<file>`
// (repeatable) adds one more file of that kind after the folder's files: the rehearsal migration
// of `pnpm rehearse:upgrade`, which never belongs in packages/db/migrations.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { formatDatedPartAction, maintainDatedPartsOn } from './dated-parts.ts';
import { commandEnv, type Env, loadDbEnv, targetFromArgs } from './env.ts';

export type MigrationKind = 'platform' | 'tenant';

export interface MigrateOptions {
  /** Variables to read the URLs from; default: the process environment, else target `dev`. */
  env?: Env;
  /** `dev`, `test`, `split`, `e2e` or `perf`: the local databases of that target. */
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
}

export interface MigrateResult {
  applied: { database: string; kind: MigrationKind; name: string }[];
  /** Number of retries over all files. */
  retries: number;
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
  return postgres(url, { max: 1, max_lifetime: null, onnotice: () => {} });
}

/** How often a runner asks again for the lock another one holds. */
const LOCK_POLL_MS = 200;

/**
 * Holds a session advisory lock named `name` on `sql` while `fn` runs. A second runner asks again
 * and again instead of waiting inside one statement: such a statement keeps a snapshot, which
 * `create index concurrently` of the first runner waits for, so the two would block each other
 * until PostgreSQL ends one of them.
 */
export async function withAdvisoryLock<T>(
  sql: postgres.Sql,
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  const take = 'select pg_try_advisory_lock(hashtextextended($1, 0)) as taken';
  while ((await sql.unsafe(take, [name]))[0]?.taken !== true) await sleep(LOCK_POLL_MS);
  try {
    return await fn();
  } finally {
    await sql.unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [name]);
  }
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

async function applyFile(sql: postgres.Sql, file: MigrationFile, s: Settings): Promise<void> {
  const record = `insert into ${quoteIdent(s.schema)}.schema_migrations (kind, name, checksum)
    values ($1, $2, $3)`;
  const params = [file.kind, file.name, file.checksum];
  if (file.noTransaction) {
    await sql.unsafe(`set lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    try {
      await runStatement(sql, file);
    } finally {
      await sql.unsafe('reset lock_timeout').simple();
    }
    await sql.unsafe(record, params);
    return;
  }
  await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    await tx.unsafe(file.sql).simple();
    await tx.unsafe(record, params);
  });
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
  groups: { kind: MigrationKind; files: MigrationFile[] }[],
  s: Settings,
  result: MigrateResult,
): Promise<void> {
  const database = databaseName(url);
  const sql = connect(url);
  try {
    // The lock comes first: a second runner waits here, then finds every file recorded.
    await withAdvisoryLock(sql, `erp:migrate:${s.schema}`, async () => {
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
              await applyFile(sql, file, s);
              break;
            } catch (e) {
              if (attempt >= s.retries || !isTransient(e)) throw e;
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
      if (groups.some((g) => g.kind === 'tenant' && g.files.length > 0)) {
        await maintainParts(sql, database, s);
      }
    });
  } finally {
    await sql.end({ timeout: 5 });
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
  const plan = new Map<string, { kind: MigrationKind; files: MigrationFile[] }[]>();
  plan.set(platformUrl, [{ kind: 'platform', files: platform }]);
  for (const url of Object.values(tenantUrls)) {
    const groups = plan.get(url) ?? [];
    if (!groups.some((g) => g.kind === 'tenant')) groups.push({ kind: 'tenant', files: tenant });
    plan.set(url, groups);
  }
  const result: MigrateResult = { applied: [], retries: 0 };
  for (const [url, groups] of plan) await migrateDatabase(url, groups, s, result);
  s.log(`migrate: ok, ${result.applied.length} file(s) applied`);
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const argv = process.argv.slice(2);
    await migrate({ target: targetFromArgs(argv), extraFiles: extraFilesFromArgs(argv) });
  } catch (e) {
    console.error(`migrate: ${(e as Error).message}`);
    process.exit(1);
  }
}
