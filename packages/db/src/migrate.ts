// pnpm db:migrate [--target dev|test|split|e2e|perf|rehearsal] [--extra <kind>=<file>]: applies
// packages/db/migrations/platform to the platform database and packages/db/migrations/tenant to
// every tenant database, as erp_migrator, in file order, each file in one transaction. See
// docs/ARCHITECTURE.md §15. After the files of a tenant database it tops up the parts of the
// dated tables as their owner (`maintainDatedPartsOn`, part 11). `--extra tenant=<file>`
// (repeatable) adds one more file of that kind after the folder's files: the rehearsal migration
// of `pnpm rehearse:upgrade`, which never belongs in packages/db/migrations. Then the
// generated-migrations phase (design part 33, 2.2): `--generated` runs that phase alone,
// `--no-generated` leaves it out.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { formatDatedPartAction, maintainDatedPartsOn } from './dated-parts.ts';
import { commandEnv, type Env, loadDbEnv, targetFromArgs } from './env.ts';
import { type ApplyGeneratedResult, applyGeneratedMigrations } from './generated/apply.ts';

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

/** Holds a session advisory lock named `name` on `sql` while `fn` runs. */
export async function withAdvisoryLock<T>(
  sql: postgres.Sql,
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  await sql.unsafe('select pg_advisory_lock(hashtextextended($1, 0))', [name]);
  try {
    return await fn();
  } finally {
    await sql.unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [name]);
  }
}

/** The connection that held a session advisory lock is gone, and the lock with it. */
export class LockLostError extends Error {
  /** One of the driver's connection codes: such an error ends a run and is never retried. */
  readonly code = 'CONNECTION_LOCK_LOST';
  constructor() {
    super('the connection that held the migration lock was lost');
    this.name = 'LockLostError';
  }
}

/**
 * Holds a session advisory lock named `name` on `sql` while `fn` runs, taking it with
 * `pg_try_advisory_lock` in a short loop: a session waiting in a lock statement holds a snapshot,
 * which a `create index concurrently` of the lock's holder waits for (a deadlock). Without `wait`
 * it tries until it has the lock, with it it throws `wait.busy()` after `wait.ms`. `onWait` is
 * called once, when the first try found the lock taken. `fn` gets the backend that holds the lock:
 * the driver opens a new connection without an error when one ends between two statements, so work
 * that needs the lock compares it (`assertLockHolder`).
 */
export async function withTryLock<T>(
  sql: postgres.Sql,
  name: string,
  fn: (backend: number) => Promise<T>,
  wait?: { ms: number; busy: () => Error },
  onWait?: () => void,
): Promise<T> {
  const started = Date.now();
  let backend: number;
  let waiting = false;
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
    if (!waiting) onWait?.();
    waiting = true;
    await sleep(100);
  }
  try {
    return await fn(backend);
  } finally {
    await sql.unsafe('select pg_advisory_unlock(hashtextextended($1, 0))', [name]);
  }
}

/** Throws `LockLostError` unless `backend`, read on the connection now, is the lock's holder. */
export function assertLockHolder(holder: number, backend: unknown): void {
  if (Number(backend) !== holder) throw new LockLostError();
}

// lock_not_available, serialization_failure, deadlock_detected, query_canceled, and the
// connection classes: a later attempt can succeed. A syntax error or a missing table cannot.
const transientCodes = new Set(['55P03', '40001', '40P01', '57014']);
export function isTransient(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    typeof code === 'string' &&
    (transientCodes.has(code) || code.startsWith('08') || code === 'CONNECTION_CLOSED')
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
    const code = sql
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();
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

async function applyFile(sql: postgres.Sql, file: MigrationFile, s: Settings): Promise<void> {
  const record = `insert into ${quoteIdent(s.schema)}.schema_migrations (kind, name, checksum)
    values ($1, $2, $3)`;
  const params = [file.kind, file.name, file.checksum];
  if (file.noTransaction) {
    await sql.unsafe(`set lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    try {
      await sql.unsafe(file.sql).simple();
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
    // The lock comes first: a second runner waits here, then finds every file recorded. It waits
    // without a snapshot, as the generated phase that may hold the lock builds indexes concurrently.
    const work = async (): Promise<void> => {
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
    };
    await withTryLock(sql, `erp:migrate:${s.schema}`, work, undefined, () =>
      s.log(`migrate: ${database}: another run holds the migration lock; waiting for it`),
    );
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
  const mode = options.generated ?? 'also';
  if (mode !== 'only') {
    for (const [url, groups] of plan) await migrateDatabase(url, groups, s, result);
    s.log(`migrate: ok, ${result.applied.length} file(s) applied`);
  }
  if (mode !== 'skip') result.generated = await migrateGenerated(env, options, s);
  return result;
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
