// T02BS04: the default records layout of a new database (docs/design/part-02.md section 3,
// `0253_records_storage_default.sql`). A database migrated from empty starts `split`; one whose
// `tenant.records` held a row stays `legacy`, even after the row was deleted (the table keeps its
// pages), and the online step moves it (T02BS07). Every case runs on scratch databases that
// this file creates and drops; the default of the shared test database is never touched.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { localDbEnv } from '../src/env.ts';
import { defaultMigrationsDir, migrate } from '../src/migrate.ts';

const SCRATCH_TIMEOUT_MS = 180_000;
const PREFIX = 'erp_t02b_default_';
const NEXT = '0253_records_storage_default.sql';

/** Runs one statement with psql as the local superuser (as `tools/db/lib.mjs` does). */
function psql(sql: string, db = 'postgres'): string {
  const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', db, '-c', sql];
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

const created: string[] = [];
const folders: string[] = [];

/** A new scratch database owned by erp_migrator, and the variables that reach only it. */
function scratch(): { name: string; env: Record<string, string> } {
  const name = `${PREFIX}${randomBytes(4).toString('hex')}`;
  psql(`create database "${name}" owner erp_migrator`);
  created.push(name);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(localDbEnv('test'))) {
    if (!key.endsWith('URL')) continue; // the databases of tenant `b` are left out
    const url = new URL(value as string);
    url.pathname = `/${name}`;
    env[key] = url.toString();
  }
  return { name, env };
}

/** A migrations folder with the platform files and the tenant files before `0253`. */
function folderBefore0253(): string {
  const dir = mkdtempSync(join(tmpdir(), 'erp-default-'));
  folders.push(dir);
  symlinkSync(join(defaultMigrationsDir, 'platform'), join(dir, 'platform'));
  mkdirSync(join(dir, 'tenant'));
  const files = readdirSync(join(defaultMigrationsDir, 'tenant')).filter(
    (f) => f.endsWith('.sql') && f < NEXT,
  );
  for (const f of files)
    copyFileSync(join(defaultMigrationsDir, 'tenant', f), join(dir, 'tenant', f));
  return dir;
}

const run = (env: Record<string, string>, migrationsDir: string) =>
  migrate({ env, migrationsDir, log: () => {}, retryPauseMs: 50 });

const defaultOf = (name: string): string =>
  psql(`select value from storage.defaults where key = 'records'`, name);

afterAll(() => {
  for (const name of created) psql(`drop database if exists "${name}" with (force)`);
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

describe('0253: the default layout of a new database', () => {
  it(
    'a database migrated from empty starts split',
    async () => {
      const { name, env } = scratch();
      await run(env, defaultMigrationsDir);
      expect(defaultOf(name)).toBe('split');
      // Not a one-off: another run changes nothing.
      const again = await run(env, defaultMigrationsDir);
      expect(again.applied).toEqual([]);
      expect(defaultOf(name)).toBe('split');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a database before 0253 is legacy, and stays legacy when tenant.records held a row',
    async () => {
      const { name, env } = scratch();
      await run(env, folderBefore0253());
      expect(defaultOf(name)).toBe('legacy');
      // The table of a database that holds a record (the superuser sees past the row security).
      psql(
        `insert into tenant.records (tenant_id, id, type_id)
         values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())`,
        name,
      );
      const applied = await run(env, defaultMigrationsDir);
      expect(applied.applied.map((a) => a.name)).toContain(NEXT);
      expect(defaultOf(name)).toBe('legacy');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a table whose only row was deleted still counts as having held a record',
    async () => {
      const { name, env } = scratch();
      await run(env, folderBefore0253());
      psql(
        `insert into tenant.records (tenant_id, id, type_id)
         values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())`,
        name,
      );
      psql('delete from tenant.records', name);
      const sql = postgres(env.MIGRATOR_TENANT_DATABASE_URL as string, { max: 1 });
      try {
        const [size] = await sql.unsafe(`select pg_relation_size('tenant.records')::int as n`);
        expect(size?.n).toBeGreaterThan(0);
      } finally {
        await sql.end({ timeout: 5 });
      }
      await run(env, defaultMigrationsDir);
      expect(defaultOf(name)).toBe('legacy');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a default already set to split stays split, whatever the table holds',
    async () => {
      // 0253 only moves a `legacy` default of an empty table to `split`; it never goes back.
      const { name, env } = scratch();
      await run(env, folderBefore0253());
      psql(
        `insert into tenant.records (tenant_id, id, type_id)
         values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())`,
        name,
      );
      psql(`update storage.defaults set value = 'split' where key = 'records'`, name);
      await run(env, defaultMigrationsDir);
      expect(defaultOf(name)).toBe('split');
    },
    SCRATCH_TIMEOUT_MS,
  );
});
