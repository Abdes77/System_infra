// What the owner's code shares with the migrate run (migrate.ts): its connection, the migration files of
// this build and what a tenant database says of itself. A file of its own because the run uses the
// registry's files (registry-write.ts, migrate-targets.ts, hosts/), which need these too: with them in
// migrate.ts, a command with a top-level await, every one of them stood in a circle of imports with it
// (packages/db/test/import-circles.test.ts). migrate.ts passes them on.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { quoteIdent } from './ident.ts';
import { JSON_TYPES } from './json-types.ts';
import { ownDatabaseId } from './ops-reach.ts';

export type MigrationKind = 'platform' | 'tenant';

export class PoolerUrlError extends Error {
  constructor(host: string, why: string) {
    super(
      `refusing to run against ${host}: ${why}. Migrations and online steps take session ` +
        'advisory locks and per-file transactions, which a pooler breaks; use the direct database URL.',
    );
    this.name = 'PoolerUrlError';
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

/** Opens the one connection a runner uses (the advisory lock belongs to this session). */
export function connect(url: string): postgres.Sql {
  assertDirectUrl(url);
  return postgres(url, { max: 1, max_lifetime: null, onnotice: () => {}, types: JSON_TYPES });
}

export interface MigrationFile {
  kind: MigrationKind;
  name: string;
  sql: string;
  checksum: string;
  /** First line `-- erp:no-transaction`: one statement, run outside a transaction. */
  noTransaction: boolean;
}

const fileName = /^\d{4}_[a-z0-9_]+\.sql$/;
const noTransactionMarker = /^\s*-- erp:no-transaction\s*$/m;

export const withoutComments = (sql: string): string =>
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

/** SHA-256 (hex) over the sorted `<name>:<checksum>` lines of applied files. */
export function filesDigest(rows: readonly { name: string; checksum: string }[]): string {
  const lines = rows.map((r) => `${r.name}:${r.checksum}`).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}
