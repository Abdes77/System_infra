// Shared by the backup tests: the server is reached only through psql() and `superuser` of
// tools/db/lib.mjs and URLs on localhost:5432. Each test file has a prefix of its own
// (`erp_backup_<file>_`) and drops only the databases left under it, since files run side by side.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { literal, psql, superuser } from '../../db/lib.mjs';

export const HOST = 'localhost:5432';
export const superUrl = (db: string) =>
  `postgres://${superuser.name}:${superuser.password}@${HOST}/${db}`;
export const migratorUrl = (db: string) =>
  `postgres://erp_migrator:erp_migrator_local@${HOST}/${db}`;

let versionChecked = false;

/** pg_dump refuses a server of a newer major version; say so clearly instead of failing later. */
export function assertPgDumpMatchesServer(): void {
  if (versionChecked) return;
  const r = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(
      `pg_dump is not on the PATH (${r.error?.message ?? r.stderr}); install the PostgreSQL client`,
    );
  }
  const client = Number(/\)\s*(\d+)/.exec(r.stdout)?.[1]);
  const server = Math.floor(Number(psql('show server_version_num')) / 10000);
  if (!client || client !== server) {
    throw new Error(
      `pg_dump is major version ${client || '?'} (${r.stdout.trim()}) but the server is ${server}; ` +
        'install the PostgreSQL client of the server version',
    );
  }
  versionChecked = true;
}

const quoteIdent = (name: string) => `"${name.replaceAll('"', '""')}"`;

export function dropDatabase(db: string): void {
  psql(`drop database if exists ${quoteIdent(db)} with (force)`);
}

// A few small tables: an ordinary one, a partitioned one, and `app.items`, owned by erp_migrator
// with forced row-level security (a policy erp_migrator never passes: it would see no rows).
const SCRATCH_TABLES = `
  create table public.notes (id int primary key, body text not null);
  insert into public.notes select g, 'note ' || g from generate_series(1, 7) g;
  create table public.events (at date not null, n int not null) partition by range (at);
  create table public.events_2026 partition of public.events
    for values from ('2026-01-01') to ('2027-01-01');
  insert into public.events values ('2026-03-01', 1), ('2026-04-01', 2), ('2026-05-01', 3);
  create schema app authorization erp_migrator;
  create table app.items (tenant_id text not null, id int not null, primary key (tenant_id, id));
  alter table app.items owner to erp_migrator;
  alter table app.items enable row level security;
  alter table app.items force row level security;
  create policy items_tenant on app.items
    using (tenant_id = current_setting('app.tenant_id', true));
  insert into app.items select 't' || (g % 2), g from generate_series(1, 5) g;
`;

/** The scratch databases of one test file. */
export function scratch(file: string) {
  const prefix = `erp_backup_${file}_`;
  return {
    prefix,
    /** Drops the databases an earlier run of this file left behind (never another file's). */
    dropLeftovers(): void {
      const left = psql(
        `select datname from pg_database where starts_with(datname, ${literal(prefix)})`,
      )
        .split('\n')
        .filter(Boolean);
      for (const db of left) dropDatabase(db);
    },
    /** A new database `<prefix><suffix>`, with the scratch tables unless `empty`. */
    create(suffix: string, { empty = false } = {}): string {
      const db = `${prefix}${suffix}`;
      dropDatabase(db);
      psql(`create database ${quoteIdent(db)}`);
      if (!empty) psql(SCRATCH_TABLES, { db });
      return db;
    },
  };
}

/** Row count of every ordinary and partitioned table outside the system schemas, by name. */
export function liveCounts(db: string): Record<string, number> {
  const tables = psql(
    `select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and not c.relispartition
        and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
      order by 1`,
    { db },
  )
    .split('\n')
    .filter(Boolean);
  const out: Record<string, number> = {};
  for (const t of tables) {
    const q = t
      .split('.')
      .map((p) => quoteIdent(p))
      .join('.');
    out[t] = Number(psql(`select count(*) from ${q}`, { db }));
  }
  return out;
}

/** A temporary folder, removed by the returned function. */
export function tempFolder(label: string): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), `erp-backup-test-${label}-`));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Collects the lines a run logs. */
export function collector(): { lines: string[]; log: (line: string) => void } {
  const lines: string[] = [];
  return { lines, log: (line: string) => lines.push(String(line)) };
}
