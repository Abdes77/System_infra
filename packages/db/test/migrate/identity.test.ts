// The own id `pnpm db:migrate` writes into every tenant database (docs/design/part-30.md 2.5 and
// attack case 10 of 5.1; TS6AS05a). The cases write, remove and change `hosting.settings`, which in
// a shared database would refuse the transactions other files run at the same time, so the file
// works only on scratch databases of its own (copies of the run's scratch template, and one empty
// database), created in `beforeAll` and dropped in `afterAll`; never on `multi`, `erp_test` or the
// split databases.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseIdentityError } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import {
  assertOneIdPerUrl,
  defaultMigrationsDir,
  migrate,
  readDatabaseIdentity,
  readMigrationFiles,
} from '../../src/migrate.ts';
import {
  createScratch,
  dropScratch,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from '../registry/scratch.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const SCRATCH_PREFIX = 'erp_ts6a_identity_';
const PASSWORD = 'erp_migrator_local';

type Sql = ReturnType<typeof postgres>;

const created: string[] = [];
const conns: Sql[] = [];
/** Two template copies (their own id removed first) and, for one read, a database never migrated. */
let twoForms = '';
let steady = '';
let empty = '';

/** The migrator's URL of the scratch database `db` with the host `host`. */
function urlOf(db: string, host = 'localhost'): string {
  const url = platformUrlFor('migrator', db);
  url.hostname = host;
  return url.toString();
}

/** A migrator connection to `db`; the file ends it in `afterAll`. */
function connect(db: string): Sql {
  const sql = postgres(urlOf(db), { max: 1, onnotice: () => {} });
  conns.push(sql);
  return sql;
}

/** The migrator environment of one run: the platform and `main` at `db`, further ids as given. */
function envOf(db: string, further: Record<string, string> = {}): Env {
  const env: Env = {
    MIGRATOR_PLATFORM_DATABASE_URL: urlOf(db),
    MIGRATOR_TENANT_DATABASE_URL: urlOf(db),
  };
  for (const [id, url] of Object.entries(further)) {
    env[`MIGRATOR_TENANT_DATABASE_URL_${id.toUpperCase()}`] = url;
  }
  return env;
}

const run = (env: Env) => migrate({ env, log: () => {}, retryPauseMs: 50 });

interface SettingsRow {
  value: string;
  updated_at: string;
}

/** The `database_id` row of `hosting.settings` in `db`, or undefined. */
async function ownRow(db: string): Promise<SettingsRow | undefined> {
  const rows = await connect(db).unsafe<SettingsRow[]>(
    `select value, updated_at::text as updated_at from hosting.settings where key = 'database_id'`,
  );
  return rows[0];
}

/** Removes the own id of `db` (a copy of the template holds the id the template was built with). */
async function forgetOwnId(db: string): Promise<void> {
  await connect(db).unsafe(`delete from hosting.settings where key = 'database_id'`);
}

beforeAll(async () => {
  twoForms = await createScratch(SCRATCH_PREFIX);
  created.push(twoForms);
  steady = await createScratch(SCRATCH_PREFIX);
  created.push(steady);
  empty = `${SCRATCH_PREFIX}${Math.floor(Date.now() / 1000)}_e${process.pid.toString(16)}`;
  superuserSql(`create database "${empty}" owner erp_migrator`);
  created.push(empty);
  await forgetOwnId(twoForms);
  await forgetOwnId(steady);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await Promise.all(conns.map((sql) => sql.end({ timeout: 5 })));
  for (const name of created) dropScratch(name);
}, SCRATCH_TIMEOUT_MS);

describe('hosting: 10. two ids that resolve to one database stop pnpm db:migrate', () => {
  it('hosting: 10. two ids naming one URL stop the run before any connection', async () => {
    // A host that does not resolve: a connection attempt would fail with another error.
    const url = `postgres://erp_migrator:${PASSWORD}@db.example.invalid:5432/erp_two`;
    const env: Env = {
      MIGRATOR_PLATFORM_DATABASE_URL: `postgres://erp_migrator:${PASSWORD}@db.example.invalid:5432/erp_p`,
      MIGRATOR_TENANT_DATABASE_URL: url,
      MIGRATOR_TENANT_DATABASE_URL_B: url,
    };
    const error = await run(env).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseIdentityError);
    const message = (error as Error).message;
    expect(message).toContain('db.example.invalid:5432/erp_two');
    expect(message).toMatch(/\bmain\b/);
    expect(message).toMatch(/\bb\b/);
    expect(message).not.toContain(PASSWORD);
    expect(message).not.toContain('erp_migrator');
  });

  it('hosting: 10. one database named by two URLs that differ in the case of the host, the default port, the user or a parameter counts as one', async () => {
    const platform = `postgres://erp_migrator:${PASSWORD}@db.example.invalid/erp_p`;
    const main = `postgres://erp_migrator:${PASSWORD}@db.example.invalid/erp_two`;
    for (const b of [
      `postgres://erp_migrator:${PASSWORD}@DB.Example.Invalid/erp_two`,
      `postgres://erp_migrator:${PASSWORD}@db.example.invalid:5432/erp_two`,
      `postgres://erp_admin:erp_admin_local@db.example.invalid/erp_two?sslmode=disable`,
    ]) {
      const error = await run({
        MIGRATOR_PLATFORM_DATABASE_URL: platform,
        MIGRATOR_TENANT_DATABASE_URL: main,
        MIGRATOR_TENANT_DATABASE_URL_B: b,
      }).catch((e: unknown) => e);
      expect(error, b).toBeInstanceOf(DatabaseIdentityError);
      expect((error as Error).message).not.toContain(PASSWORD);
      expect((error as Error).message).not.toContain('erp_admin_local');
    }
  });

  it('hosting: 10. two URLs without a database name reach the databases of their users: not one', () => {
    // postgres connects a URL without a path to the database named like its user.
    expect(() =>
      assertOneIdPerUrl({
        main: `postgres://erp_a:${PASSWORD}@db.example.invalid:5432`,
        b: `postgres://erp_b:${PASSWORD}@db.example.invalid:5432/`,
      }),
    ).not.toThrow();
    expect(() =>
      assertOneIdPerUrl({
        main: `postgres://erp_a:${PASSWORD}@db.example.invalid:5432`,
        b: `postgres://erp_b:${PASSWORD}@db.example.invalid:5432/erp_a`,
      }),
    ).toThrow(DatabaseIdentityError);
  });

  it(
    'hosting: 10. two ids naming one database through two URL forms stop the run after the first id is written',
    async () => {
      expect(await ownRow(twoForms)).toBeUndefined();
      const env = envOf(twoForms, { b: urlOf(twoForms, '127.0.0.1') });
      const error = await run(env).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DatabaseIdentityError);
      expect((error as Error).message).toBe(
        `the database at 127.0.0.1:5432/${twoForms} says it is main; this run calls it b`,
      );
      expect((error as Error).message).not.toContain(PASSWORD);
      expect((error as Error).message).not.toContain('erp_migrator');
      // `main` was written by the first database of the run, and stays.
      expect((await ownRow(twoForms))?.value).toBe('main');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'hosting: 10. a second run with the right ids leaves the row as it is; a wrong id never overwrites it',
    async () => {
      await run(envOf(steady));
      const first = await ownRow(steady);
      expect(first?.value).toBe('main');
      await run(envOf(steady));
      expect(await ownRow(steady)).toEqual(first);

      // The database that says it is `main` named `b` (a URL pasted under the wrong id): refused,
      // and its row is left as it was.
      const error = await run(envOf(twoForms, { b: urlOf(steady) })).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DatabaseIdentityError);
      expect((error as Error).message).toBe(
        `the database at localhost:5432/${steady} says it is main; this run calls it b`,
      );
      expect(await ownRow(steady)).toEqual(first);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'hosting: 10. readDatabaseIdentity gives the own id and the tenant files not yet applied',
    async () => {
      const files = readMigrationFiles(defaultMigrationsDir, 'tenant').map((f) => f.name);
      expect(files.length).toBeGreaterThan(0);
      const copy = await createScratch(SCRATCH_PREFIX);
      created.push(copy);
      const sql = connect(copy);
      // A copy of the template holds the id the template was built with.
      expect(await readDatabaseIdentity(sql)).toEqual({
        databaseId: 'main',
        pendingTenantMigrations: [],
      });
      const last = files[files.length - 1] ?? '';
      await sql.unsafe(`delete from meta.schema_migrations where kind = 'tenant' and name = $1`, [
        last,
      ]);
      await forgetOwnId(copy);
      expect(await readDatabaseIdentity(sql)).toEqual({
        databaseId: null,
        pendingTenantMigrations: [last],
      });
      // A database never migrated: no own id, every tenant file pending.
      expect(await readDatabaseIdentity(connect(empty))).toEqual({
        databaseId: null,
        pendingTenantMigrations: files,
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});
