// `pnpm db:migrate --all` and `--database <id>` (TS6BS07; docs/design/part-30.md 2.9), and KDB3,
// first half: 12 empty databases on host `local`, known only to the registry, are migrated with
// the real files, four at a time, and each one's versions are recorded. Its second half (TS6BS08):
// `pnpm db:versions` finds all of them at this build, and names the one left behind. A slow test
// (ERP_SLOW_TESTS=1): the platform database and every tenant database are the file's own. The
// cases run in order: the databases that KDB3 migrated are what the later cases look at.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main as versionsCommand } from '../../../../tools/db/versions.mjs';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import {
  ALL_LOCK_WAIT_MS,
  defaultMigrationsDir,
  filesDigest,
  type MigrateOptions,
  type MigrateResult,
  migrate,
  migrateFlagsFromArgs,
  readDatabaseIdentity,
  readMigrationFiles,
} from '../../src/migrate.ts';
import { DatabasesError, setCredential } from '../../src/registry-write.ts';
import { databaseVersions } from '../../src/versions.ts';
import { createScratch, dropScratch, SCRATCH_TIMEOUT_MS } from '../registry/scratch.ts';
import {
  createEmpty,
  dropAll,
  dropStale,
  expectClean,
  migratorEnv,
  migratorUrlOf,
  newRing,
  register,
  wrongUrlOf,
} from './databases.ts';

const RUN_MS = 300_000;
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const RING = newRing();
const FILES = readMigrationFiles(defaultMigrationsDir, 'tenant');
/** What every fully migrated database has. */
const COMPLETE = {
  applied: FILES.length,
  latest: FILES.at(-1)?.name,
  files_sha256: filesDigest(FILES),
};
const IDS = Array.from({ length: 12 }, (_, i) => `kdb${String(i + 1).padStart(2, '0')}`);
const BROKEN = 'kdb07';

let scratch = '';
let fixtures = '';
let owner: postgres.Sql | undefined;
/** Database name by id. */
const names = new Map<string, string>();
const created: string[] = [];

const sql = (): postgres.Sql => {
  if (!owner) throw new Error('the scratch database is not ready');
  return owner;
};
const nameOf = (id: string): string => names.get(id) ?? '';
const env = (more: Env = {}): Env =>
  migratorEnv(scratch, { DATABASE_SECRET_KEYS: RING.text, ...more });

/** An empty database for `id`; it is registered by the caller. */
function database(id: string): string {
  const name = createEmpty();
  created.push(name);
  names.set(id, name);
  return name;
}

/** What the generated-migrations phase (part 33) answers and logs where no type moves. */
const NO_MOVES = { applied: [], failed: [] };
const PHASE_OK = 'migrate: generated ok, 0 applied, 0 failed';

/** The last lines of a run: the state of each database it reached (T12H; ops-role/migrate-all.test.ts). */
const STATE = /^env [a-z0-9_]+: A$/;

/** Runs `migrate` in this process; every line and the result hold no secret. */
async function run(
  options: MigrateOptions,
): Promise<{ result: MigrateResult; lines: string[]; states: string[] }> {
  const lines: string[] = [];
  const result = await migrate({
    env: env(),
    retryPauseMs: 50,
    log: (l) => lines.push(l),
    ...options,
  });
  expectClean([RING.text], lines.join('\n'), result);
  return {
    result,
    lines: lines.filter((line) => !STATE.test(line)),
    states: lines.filter((line) => STATE.test(line)),
  };
}

async function refusal(work: () => unknown): Promise<string> {
  const error = await Promise.resolve()
    .then(work)
    .then(
      () => null,
      (e: unknown) => e,
    );
  if (!(error instanceof DatabasesError)) throw new Error('not refused with a DatabasesError');
  expect(error.cause).toBeUndefined();
  expectClean([RING.text], error, error.stack);
  return error.message;
}

/** The process environment without the run's own database URLs, keys and hosts. */
const withoutDatabases = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !/DATABASE_URL|^DATABASE_SECRET_KEYS$|^NEON_/.test(name),
  ),
);

/** The command itself, as `pnpm db:migrate <args>` runs it. */
function command(args: string[], vars: Env): Promise<{ code: number | null; output: string }> {
  return new Promise((done, fail) => {
    const child = spawn('pnpm', ['exec', 'tsx', 'packages/db/src/migrate.ts', ...args], {
      cwd: ROOT,
      env: { ...withoutDatabases, ...vars },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (c) => (output += c));
    child.stderr.on('data', (c) => (output += c));
    child.on('error', fail);
    child.on('close', (code) => {
      expectClean([RING.text], output);
      done({ code, output });
    });
  });
}

async function on<T>(name: string, fn: (db: postgres.Sql) => Promise<T>): Promise<T> {
  const db = postgres(migratorUrlOf(name), { max: 1, onnotice: () => {} });
  try {
    return await fn(db);
  } finally {
    await db.end({ timeout: 5 });
  }
}

/** The recorded versions by id. */
async function versions(): Promise<Record<string, unknown>> {
  const rows = await sql().unsafe(
    'select database_id, applied, latest, files_sha256 from platform.database_versions',
  );
  return Object.fromEntries(rows.map(({ database_id, ...row }) => [String(database_id), row]));
}

/** `pnpm db:versions --gate` in this process; no line holds a secret. */
async function gate(): Promise<{ code: number; out: string[]; err: string }> {
  let out = '';
  let err = '';
  const code = await versionsCommand(
    ['--gate'],
    { stdout: { write: (t: string) => (out += t) }, stderr: { write: (t: string) => (err += t) } },
    env(),
  );
  expectClean([RING.text], out, err);
  return { code, out: out.trimEnd().split('\n'), err };
}

/** The most of this file's databases that held a migration's lock at one moment of `work`. */
async function mostAtOnce<T>(work: Promise<T>): Promise<{ most: number; value: T }> {
  const watch = postgres(migratorUrlOf(scratch), { max: 1, onnotice: () => {} });
  let done = false;
  let most = 0;
  const watching = (async () => {
    while (!done) {
      const [row] = await watch.unsafe(
        `select count(distinct l.database)::int as n
           from pg_locks l join pg_database d on d.oid = l.database
          where l.locktype = 'advisory' and l.granted and d.datname = any($1)`,
        [[...names.values()]],
      );
      most = Math.max(most, Number(row?.n));
      await new Promise((r) => setTimeout(r, 10));
    }
  })();
  try {
    const value = await work;
    return { most, value };
  } finally {
    done = true;
    await watching;
    await watch.end({ timeout: 5 });
  }
}

/** A migrations folder of its own; used with a bookkeeping schema of its own. */
function folder(name: string, files: Record<string, string>): string {
  const dir = join(fixtures, name);
  for (const kind of ['platform', 'tenant']) mkdirSync(join(dir, kind), { recursive: true });
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
  return dir;
}

beforeAll(async () => {
  dropStale();
  fixtures = mkdtempSync(join(tmpdir(), 'erp-migrate-all-'));
  scratch = await createScratch('erp_ts6a_all_');
  // The template of the scratch database can be of an earlier day: its dated tables then lack the
  // part of the newest day, which the next run makes and says (TS6B-F10).
  await migrate({ env: migratorEnv(scratch), generated: 'skip', log: () => {} });
  owner = postgres(migratorUrlOf(scratch), { max: 1, onnotice: () => {} });
  for (const id of IDS) {
    await register(owner, id, { url: migratorUrlOf(database(id)), keys: RING.keys });
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
  dropAll(created);
  if (fixtures) rmSync(fixtures, { recursive: true, force: true });
}, SCRATCH_TIMEOUT_MS);

describe('the flags', () => {
  it('are read as --flag value and --flag=value; one that is not given gives no key', () => {
    expect(migrateFlagsFromArgs([])).toEqual({});
    expect(Object.keys(migrateFlagsFromArgs(['--target', 'multi', '--extra', 'x']))).toEqual([]);
    expect(migrateFlagsFromArgs(['--all'])).toEqual({ all: true });
    expect(migrateFlagsFromArgs(['--all', '--parallel', '16'])).toEqual({
      all: true,
      parallel: 16,
    });
    expect(migrateFlagsFromArgs(['--parallel=1', '--all'])).toEqual({ all: true, parallel: 1 });
    expect(migrateFlagsFromArgs(['--database', 'kdb01'])).toEqual({ databaseId: 'kdb01' });
    expect(migrateFlagsFromArgs(['--database=kdb01'])).toEqual({ databaseId: 'kdb01' });
  });

  it('are refused when they do not go together or hold no fitting value, which is not repeated', async () => {
    const refused: [string[], string][] = [
      [['--all', '--database', 'b'], '--all and --database do not go together'],
      [['--database=b', '--parallel=2'], '--parallel goes only with --all'],
      [['--parallel', '2'], '--parallel goes only with --all'],
      [['--all=yes'], '--all takes no value'],
      [['--database'], '--database needs the id of a tenant database'],
      [['--database='], '--database needs the id of a tenant database'],
      [['--database', '--all'], '--database needs the id of a tenant database'],
      [['--database', migratorUrlOf('x')], '--database needs the id of a tenant database'],
      [['--database=a', '--database=b'], '--database is given twice'],
      [['--all', '--parallel=2', '--parallel=3'], '--parallel is given twice'],
      ...['', '0', '17', '1.5', '-1', 'four'].map((n): [string[], string] => [
        ['--all', `--parallel=${n}`],
        '--parallel needs a whole number from 1 to 16',
      ]),
    ];
    for (const [argv, sentence] of refused) {
      expect(await refusal(() => migrateFlagsFromArgs(argv)), sentence).toBe(sentence);
    }
    expect(await refusal(() => migrate({ all: true, databaseId: 'b' }))).toBe(
      '--all and --database do not go together',
    );
    expect(await refusal(() => migrate({ parallel: 2 }))).toBe('--parallel goes only with --all');
    for (const wide of [{ all: true }, { databaseId: 'b' }]) {
      expect(await refusal(() => migrate({ ...wide, generated: 'only' }))).toBe(
        '--generated goes with neither --all nor --database',
      );
    }
    expect(await refusal(() => migrate({ all: true, parallel: 0 }))).toBe(
      '--parallel needs a whole number from 1 to 16',
    );
  });
});

describe('platform.database_versions', () => {
  it('is read by erp_admin and written by the migrator only', async () => {
    const [row] = await sql().unsafe(
      `select r.rolname,
              has_table_privilege(r.rolname, 'platform.database_versions', 'select') as reads,
              has_table_privilege(r.rolname, 'platform.database_versions',
                                  'insert, update, delete, truncate') as writes
         from pg_roles r where r.rolname = 'erp_admin'`,
    );
    expect(row).toEqual({ rolname: 'erp_admin', reads: true, writes: false });
    const [client] = await sql().unsafe(
      `select has_table_privilege('erp_client', 'platform.database_versions',
                                  'select, insert, update, delete, truncate') as any_right`,
    );
    expect(client?.any_right).toBe(false);
  });
});

describe('KDB3: pnpm db:migrate --all over 12 databases of the registry', () => {
  it(
    'a plain run leaves the registry’s databases alone and records no versions',
    async () => {
      const { result, lines } = await run({});
      expect(result).toEqual({ applied: [], retries: 0, failed: [], generated: NO_MOVES });
      expect(lines).toEqual(['migrate: ok, 0 file(s) applied', PHASE_OK]);
      expect(await versions()).toEqual({});
      const identity = await on(nameOf('kdb01'), readDatabaseIdentity);
      expect(identity.pendingTenantMigrations).toHaveLength(FILES.length);
    },
    RUN_MS,
  );

  it(
    'gives each database every file, its own id and its versions, at most four at once',
    async () => {
      const { most, value } = await mostAtOnce(run({ all: true }));
      expect(value.result.failed).toEqual([]);
      expect(value.result.applied).toHaveLength(12 * FILES.length);
      expect(most).toBe(4);
      for (const id of IDS) {
        expect(await on(nameOf(id), readDatabaseIdentity), id).toEqual({
          databaseId: id,
          pendingTenantMigrations: [],
        });
      }
      const expected = Object.fromEntries(['main', ...IDS].map((id) => [id, COMPLETE]));
      expect(await versions()).toEqual(expected);
      // The lines name the id, not the database.
      expect(value.lines).toContain(`migrate: applied tenant/${COMPLETE.latest} to kdb01`);
      expect(value.lines.join('\n')).not.toContain('erp_ts6b_');
      expect(value.states).toEqual(['main', ...IDS].map((id) => `env ${id}: A`));
      expect(value.lines.slice(-2)).toEqual([
        `migrate: ok, ${12 * FILES.length} file(s) applied`,
        PHASE_OK,
      ]);
    },
    RUN_MS,
  );

  it(
    'pnpm db:versions finds all 13 at this build, and the gate names the one left behind',
    async () => {
      const seen = await databaseVersions(env());
      expect(seen.map((v) => v.id)).toEqual(['platform', 'main', ...IDS]);
      // The 13 tenant databases, and the platform database that is also `main`.
      for (const v of seen) {
        expect(v, v.id).toMatchObject({ status: 'ok', missing: [], unknown: [] });
      }
      expect(await gate()).toMatchObject({ code: 0, err: '' });

      const last = FILES.at(-1);
      const where = [last?.name ?? ''];
      await on(nameOf('kdb05'), (db) =>
        db.unsafe(`delete from meta.schema_migrations where kind = 'tenant' and name = $1`, where),
      );
      try {
        const { code, out, err } = await gate();
        expect(code).toBe(1);
        expect(err).toBe('db:versions: without the migrations of this build: kdb05 (behind)\n');
        expect(out.filter((line) => !line.endsWith(' status=ok'))).toEqual([
          `kdb05 kind=shared state=active status=behind missing=1 (${last?.name})`,
        ]);
      } finally {
        await on(nameOf('kdb05'), (db) =>
          db.unsafe(
            `insert into meta.schema_migrations (kind, name, checksum) values ('tenant', $1, $2)`,
            [last?.name ?? '', last?.checksum ?? ''],
          ),
        );
      }
      expect((await gate()).code).toBe(0);
    },
    RUN_MS,
  );

  it(
    'a second run applies nothing and records the same versions',
    async () => {
      const before = await versions();
      const { result, lines } = await run({ all: true });
      expect(result).toEqual({ applied: [], retries: 0, failed: [], generated: NO_MOVES });
      expect(lines.slice(-2)).toEqual(['migrate: ok, 0 file(s) applied', PHASE_OK]);
      expect(await versions()).toEqual(before);
    },
    RUN_MS,
  );

  it(
    'reaches the pending type move of a tenant in a registry database, which has no placement',
    async () => {
      const [tenantId, typeId] = [newId(), newId()];
      await sql().unsafe(
        `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
      );
      const accept = (yes: boolean) =>
        sql().unsafe(`update platform.databases set accepts_new = $1 where id = 'kdb01'`, [yes]);
      await accept(true);
      try {
        // Without `accepts_new` the placement trigger would put the tenant on `main`.
        await sql().unsafe(
          `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
           values ($1, 'Move', $2, 'active', 'kdb01', 'standard', now())`,
          [tenantId, `ts6b-${tenantId.slice(-12)}`],
        );
        await sql().unsafe(
          `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
           values ($1, $2, 'planned', true)`,
          [tenantId, typeId],
        );
        const { result, lines } = await run({ all: true });
        expect(result).toEqual({ applied: [], retries: 0, failed: [], generated: NO_MOVES });
        expect(lines).toEqual([
          'migrate: ok, 0 file(s) applied',
          `migrate: generated ${tenantId}/${typeId} skipped: no placement`,
          PHASE_OK,
        ]);
        const [row] = await sql().unsafe(
          'select ddl_pending, state from platform.record_type_moves where tenant_id = $1',
          [tenantId],
        );
        expect(row).toEqual({ ddl_pending: false, state: 'planned' });
      } finally {
        await sql().unsafe('delete from platform.tenants where id = $1', [tenantId]);
        await accept(false);
      }
    },
    RUN_MS,
  );

  it(
    '--parallel limits how many databases are migrated at once',
    async () => {
      const dir = folder('sleep', { 'tenant/0001_sleep.sql': 'select pg_sleep(0.3);' });
      const { most, value } = await mostAtOnce(
        run({ all: true, parallel: 2, migrationsDir: dir, schema: 'meta_ts6b_sleep' }),
      );
      expect(value.result.failed).toEqual([]);
      expect(value.result.applied).toHaveLength(13);
      expect(most).toBe(2);
      // The versions row now says what this run's bookkeeping holds; the next real run rights it.
      await run({ all: true });
      expect((await versions()).kdb01).toEqual(COMPLETE);
    },
    RUN_MS,
  );

  it(
    'one database that fails leaves the others done and is named; the command exits 1',
    async () => {
      const extra = join(fixtures, '9999_ts6b_extra.sql');
      writeFileSync(extra, 'create table public.ts6b_extra (id int);');
      const key = { id: BROKEN, role: 'migrator' };
      await setCredential(sql(), key, wrongUrlOf(nameOf(BROKEN)), RING.keys);
      await register(sql(), 'nocred');
      try {
        const { code, output } = await command(['--all', '--extra', `tenant=${extra}`], env());
        expect(code).toBe(1);
        expect(output).toContain('migrate: 12 file(s) applied, 2 database(s) failed\n');
        expect(output.split('\n').filter((l) => l.startsWith('migrate: database '))).toEqual([
          `migrate: database ${BROKEN} failed: it could not be opened as the migrator (28P01)`,
          'migrate: database nocred failed: it has no migrator credential in the registry',
        ]);
      } finally {
        await setCredential(sql(), key, migratorUrlOf(nameOf(BROKEN)), RING.keys);
        await sql().unsafe(`delete from platform.databases where id = 'nocred'`);
      }
      const recorded = await versions();
      for (const id of IDS) {
        const [row] = await on(nameOf(id), (db) =>
          db.unsafe(`select to_regclass('public.ts6b_extra') is not null as there`),
        );
        expect(row?.there, id).toBe(id !== BROKEN);
        expect(recorded[id], id).toMatchObject(
          id === BROKEN ? COMPLETE : { applied: FILES.length + 1, latest: '9999_ts6b_extra.sql' },
        );
      }
    },
    RUN_MS,
  );

  it(
    'names the file or the reason of a failure, and never what the database said about the data',
    async () => {
      // One database refuses the file, one had another text of it before, one holds another id.
      const dir = folder('fails', {
        'tenant/0001_fails.sql': `do $x$ begin
          if current_database() = '${nameOf('kdb01')}' then raise exception 'secret row'; end if;
        end $x$;`,
      });
      const schema = 'meta_ts6b_fails';
      await on(nameOf('kdb02'), async (db) => {
        await db.unsafe(`create schema ${schema}`);
        await db.unsafe(`create table ${schema}.schema_migrations
          (kind text, name text, checksum text, applied_at timestamptz default now())`);
        await db.unsafe(`insert into ${schema}.schema_migrations (kind, name, checksum)
          values ('tenant', '0001_fails.sql', 'other')`);
      });
      const setId = (id: string) =>
        on(nameOf('kdb03'), (db) =>
          db.unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [id]),
        );
      await setId('someone_else');
      try {
        const { result, lines } = await run({ all: true, migrationsDir: dir, schema });
        expect(result.failed).toEqual([
          { databaseId: 'kdb01', message: 'migration tenant/0001_fails.sql failed (P0001)' },
          {
            databaseId: 'kdb02',
            message:
              'migration tenant/0001_fails.sql was applied before and its file has changed since',
          },
          {
            databaseId: 'kdb03',
            message: 'the database its URL reaches holds the id of another database',
          },
        ]);
        expect(lines.join('\n')).not.toContain('secret row');
        // The generated-migrations phase waits until every database is migrated.
        expect(result).not.toHaveProperty('generated');
      } finally {
        await setId('kdb03');
      }
    },
    RUN_MS,
  );

  it(
    'stops when the platform database fails, before any tenant database',
    async () => {
      const dir = folder('platform', {
        'platform/0001_broken.sql': 'select * from no_such_table;',
        'tenant/0001_mark.sql': 'create table public.ts6b_after_platform (id int);',
      });
      const options = { all: true, migrationsDir: dir, schema: 'meta_ts6b_platform' };
      expect(await refusal(() => run(options))).toBe(
        'the platform database failed, so no tenant database was migrated: migration platform/0001_broken.sql failed (42P01)',
      );
      for (const name of [scratch, ...IDS.map(nameOf)]) {
        const [row] = await on(name, (db) =>
          db.unsafe(`select to_regclass('public.ts6b_after_platform') is null as untouched`),
        );
        expect(row?.untouched, name).toBe(true);
      }
    },
    RUN_MS,
  );

  it(
    'refuses a pooled URL and two ids of one URL before any tenant database is migrated',
    async () => {
      const dir = folder('refused', {
        'tenant/0001_mark.sql': 'create table public.ts6b_refused (id int);',
      });
      const options = { all: true, migrationsDir: dir, schema: 'meta_ts6b_refused' };
      const key = { id: 'odd', role: 'migrator' };
      const pooled = new URL(migratorUrlOf('erp_x'));
      pooled.hostname = 'db-pooler.example.invalid';
      await register(sql(), 'odd', { url: pooled.toString(), keys: RING.keys });
      try {
        expect(await refusal(() => run(options))).toBe(
          'the migrator URL of odd names a pooler; migrations need the direct database URL',
        );
        await setCredential(sql(), key, migratorUrlOf(nameOf('kdb01')), RING.keys);
        const error = await run(options).catch((e: unknown) => e);
        expect(error).toMatchObject({ name: 'DatabaseIdentityError' });
        // Neither the host nor the database name of a sealed credential.
        expect((error as Error).message).toBe(
          'the database ids kdb01 and odd both name one database by their URLs',
        );
        expectClean([RING.text], error);
      } finally {
        await sql().unsafe(`delete from platform.database_credentials where database_id = 'odd'`);
        await sql().unsafe(`delete from platform.databases where id = 'odd'`);
      }
      const [row] = await on(nameOf('kdb01'), (db) =>
        db.unsafe(`select to_regclass('public.ts6b_refused') is null as untouched`),
      );
      expect(row?.untouched).toBe(true);
    },
    RUN_MS,
  );
});

describe('a database that was migrated before and holds no id of its own now', () => {
  /** What of a migration stands in the database: its schemas and its bookkeeping. */
  const untouched = (name: string) =>
    on(name, async (db) => {
      const [row] = await db.unsafe(
        `select to_regnamespace('hosting') is null and to_regnamespace('meta') is null as empty`,
      );
      return row?.empty === true;
    });
  const NO_ID =
    'the database its URL reaches holds no id of its own, although this one was migrated before';

  it(
    'is refused before its first file, so a credential of an empty database is not taken for it (F15)',
    async () => {
      const key = { id: 'x', role: 'migrator' };
      const right = database('x');
      await register(sql(), 'x', { url: migratorUrlOf(right), keys: RING.keys });
      // Registered `active` on an empty database: its first run gives it everything.
      expect((await run({ all: true })).result.failed).toEqual([]);
      expect((await versions()).x).toEqual(COMPLETE);
      expect((await on(right, readDatabaseIdentity)).databaseId).toBe('x');

      const path = join(fixtures, '9999_ts6b_wrong.sql');
      writeFileSync(path, 'create table if not exists public.ts6b_wrong (id int);');
      const extraFiles = [{ kind: 'tenant' as const, path }];
      const wrong = database('x_wrong');
      await setCredential(sql(), key, migratorUrlOf(wrong), RING.keys);
      // It serves a tenant, so it is refused while it is `draining` too.
      const tenantId = newId();
      await sql().unsafe(
        `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
      );
      await sql().unsafe(`update platform.databases set accepts_new = true where id = 'x'`);
      await sql().unsafe(
        `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
         values ($1, 'Served', $2, 'active', 'x', 'standard', now())`,
        [tenantId, `ts6b-${tenantId.slice(-12)}`],
      );
      try {
        for (const state of ['active', 'draining']) {
          await sql().unsafe(`update platform.databases set state = $1 where id = 'x'`, [state]);
          for (const which of [{ all: true }, { databaseId: 'x' }]) {
            const { result } = await run({ ...which, extraFiles });
            expect(result.failed, state).toEqual([{ databaseId: 'x', message: NO_ID }]);
            expect(await untouched(wrong), state).toBe(true);
          }
        }
        // What the registry says of it is what the right database has.
        expect((await versions()).x).toEqual(COMPLETE);
      } finally {
        await sql().unsafe('delete from platform.tenants where id = $1', [tenantId]);
        await setCredential(sql(), key, migratorUrlOf(right), RING.keys);
      }
      const { result } = await run({ all: true, extraFiles });
      expect(result.failed).toEqual([]);
      expect(result.applied).toEqual([
        { database: right, kind: 'tenant', name: '9999_ts6b_wrong.sql' },
      ]);
      expect((await versions()).x).toMatchObject({ applied: FILES.length + 1 });
    },
    RUN_MS,
  );

  it(
    'is migrated all the same when the environment names it, or when it serves nobody',
    async () => {
      // Being made, and one that was lost and made anew: `draining` without a tenant.
      for (const [id, state] of [
        ['named', 'preparing'],
        ['anew', 'draining'],
      ] as const) {
        const url = migratorUrlOf(database(id));
        await register(sql(), id, { state, url, keys: RING.keys });
        await sql().unsafe(
          `insert into platform.database_versions (database_id, applied, latest, files_sha256)
           values ($1, 1, 'x', 'x')`,
          [id],
        );
        expect((await run({ databaseId: id })).result.failed, id).toEqual([]);
      }

      const again = migratorUrlOf(database('named_again'));
      await sql().unsafe(`update platform.databases set state = 'active' where id = 'named'`);
      const vars = env({ MIGRATOR_TENANT_DATABASE_URL_NAMED: again });
      expect((await run({ databaseId: 'named', env: vars })).result.failed).toEqual([]);
      expect((await on(nameOf('named_again'), readDatabaseIdentity)).databaseId).toBe('named');
    },
    RUN_MS,
  );
});

describe('a migration lock another session holds', () => {
  const HELD_MS = 60_000;
  const HELD = 'another run held its migration lock too long';

  it(
    '--all gives up one database after its limit and names it, and does the others',
    async () => {
      const dir = folder('held', { 'tenant/0001_held.sql': 'create table public.ts6b_held ();' });
      const schema = 'meta_ts6b_held';
      const there = (id: string) =>
        on(nameOf(id), async (db) => {
          const [row] = await db.unsafe(
            `select to_regclass('public.ts6b_held') is not null as yes`,
          );
          return row?.yes;
        });
      await on(nameOf('kdb02'), async (holder) => {
        await holder.unsafe('select pg_advisory_lock(hashtextextended($1, 0))', [
          `erp:migrate:${schema}`,
        ]);
        const started = Date.now();
        const { result, lines } = await run({
          all: true,
          // One lane: the databases behind it are reached all the same.
          parallel: 1,
          migrationsDir: dir,
          schema,
          lockWaitMs: 500,
        });
        expect(Date.now() - started).toBeGreaterThanOrEqual(500);
        expect(result.failed).toEqual([{ databaseId: 'kdb02', message: HELD }]);
        expect(lines).toContain(
          'migrate: kdb02: another run holds the migration lock; waiting for it',
        );
      });
      expect([await there('kdb01'), await there('kdb02'), await there('kdb03')]).toEqual([
        true,
        false,
        true,
      ]);
    },
    HELD_MS,
  );

  it(
    '--all ends and says so when it is the lock of the platform database',
    async () => {
      const dir = folder('held_platform', { 'tenant/0001_x.sql': 'select 1;' });
      const schema = 'meta_ts6b_held_platform';
      await on(scratch, async (holder) => {
        await holder.unsafe('select pg_advisory_lock(hashtextextended($1, 0))', [
          `erp:migrate:${schema}`,
        ]);
        const options = { all: true, migrationsDir: dir, schema, lockWaitMs: 300 };
        expect(await refusal(() => run(options))).toBe(
          `the platform database failed, so no tenant database was migrated: ${HELD}`,
        );
      });
    },
    HELD_MS,
  );

  it('the limit is longer than the hourly job may hold a lock, and goes with --all only', async () => {
    const hourly = readFileSync(join(ROOT, '.github/workflows/generated-migrations.yml'), 'utf8');
    const minutes = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(hourly)?.[1]);
    expect(ALL_LOCK_WAIT_MS).toBe(20 * 60_000);
    expect(ALL_LOCK_WAIT_MS).toBeGreaterThan(minutes * 60_000);
    expect(await refusal(() => migrate({ lockWaitMs: 1 }))).toBe(
      'a limit for the lock goes only with --all',
    );
  });
});

describe('pnpm db:migrate --database <id>', () => {
  it(
    'migrates that database only, also a disabled one, and records its versions',
    async () => {
      for (const id of ['one', 'two']) {
        await register(sql(), id, {
          state: 'disabled',
          url: migratorUrlOf(database(id)),
          keys: RING.keys,
        });
      }
      const { code, output } = await command(['--database', 'one'], env());
      expect(output).toContain(`migrate: ok, ${FILES.length} file(s) applied`);
      expect(code).toBe(0);
      expect((await on(nameOf('one'), readDatabaseIdentity)).databaseId).toBe('one');
      expect((await on(nameOf('two'), readDatabaseIdentity)).databaseId).toBeNull();
      const recorded = await versions();
      expect(recorded.one).toEqual(COMPLETE);
      expect(recorded).not.toHaveProperty('two');
    },
    RUN_MS,
  );

  it(
    'records nothing for a database of the environment that is not registered',
    async () => {
      const vars = env({ MIGRATOR_TENANT_DATABASE_URL_FREE: migratorUrlOf(database('free')) });
      const { result } = await run({ databaseId: 'free', env: vars });
      expect(result.applied).toHaveLength(FILES.length);
      expect(result.failed).toEqual([]);
      expect((await on(nameOf('free'), readDatabaseIdentity)).databaseId).toBe('free');
      expect(await versions()).not.toHaveProperty('free');
    },
    RUN_MS,
  );

  it(
    'names a database it cannot open as failed, and refuses an unknown or retired one',
    async () => {
      await register(sql(), 'later', { state: 'preparing' });
      expect((await run({ databaseId: 'later' })).result.failed).toEqual([
        { databaseId: 'later', message: 'it has no migrator credential in the registry' },
      ]);
      // Without the keys nothing sealed opens; `main` comes from the environment and needs none.
      const vars = env({ DATABASE_SECRET_KEYS: undefined });
      expect((await run({ databaseId: 'kdb01', env: vars })).result.failed).toEqual([
        {
          databaseId: 'kdb01',
          message: 'its migrator credential does not open with DATABASE_SECRET_KEYS',
        },
      ]);
      const one = (await run({ databaseId: 'main', env: vars })).result;
      expect(one.failed).toEqual([]);
      // One database's files, without the phase of part 33.
      expect(one).not.toHaveProperty('generated');
      await register(sql(), 'gone', { state: 'retired' });
      for (const id of ['gone', 'nobody']) {
        const sentence = `no database ${id} in the environment or the registry, or it is retired`;
        expect(await refusal(() => run({ databaseId: id }))).toBe(sentence);
      }
      const { code, output } = await command(['--database=nobody'], env());
      expect(code).toBe(1);
      expect(output).toBe(
        'migrate: no database nobody in the environment or the registry, or it is retired\n',
      );
    },
    RUN_MS,
  );
});
