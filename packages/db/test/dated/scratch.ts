// Scratch databases for the tests of the dated tables (track T11A): one helper, shared by
// T11AS01, T11AS02, T11AS07 and T11AS09, as `packages/db/test/storage-default.test.ts` makes its
// own. `scratchDatabases(prefix)` registers an `afterAll` that drops every database and closes
// every connection it made, so call it once at the top level of a test file. Each database is
// owned by `erp_migrator` and is reached only through the variables of `env`, whose URLs name it
// for the client, the admin and the migrator (the databases of tenant `b` are left out). Every
// file that migrates a scratch database is a `*.slow.test.ts` file (outside `pnpm verify`).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll } from 'vitest';
import { dropDatabase } from '../../../../tools/db/lib.mjs';
import { localDbEnv } from '../../src/env.ts';
import { defaultMigrationsDir, type MigrateResult, migrate } from '../../src/migrate.ts';
import { createFromScratchTemplate } from '../../src/testing.ts';

/** A Vitest timeout for a case that creates and migrates a scratch database. */
export const SCRATCH_TIMEOUT_MS = 180_000;

/** Runs one statement with psql as the local superuser (as `tools/db/lib.mjs` does). */
export function psql(sql: string, db = 'postgres'): string {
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

export type ScratchRole = 'client' | 'admin' | 'migrator';

export interface ScratchMigrateOptions {
  /**
   * Apply only the tenant files whose names sort before this one (`'1120_lifecycle_schema.sql'`
   * stops before `1120`); every platform file is applied. Default: every file.
   */
  before?: string;
}

export interface ScratchDb {
  /** The database's name: the prefix, the time it was made and 8 hex. */
  name: string;
  /** The URL variables of the client, the admin and the migrator, each naming this database. */
  env: Record<string, string>;
  /** Migrates it with the files of the checkout (`before` stops early); apply again to finish. */
  migrate(options?: ScratchMigrateOptions): Promise<MigrateResult>;
  /** One statement as the local superuser in this database (it sees past row security). */
  psql(sql: string): string;
  /** A connection of one role to this database, closed in `afterAll`; `onnotice` hears what the database says. */
  connect(role?: ScratchRole, onnotice?: (notice: postgres.Notice) => void): postgres.Sql;
}

export interface ScratchDatabases {
  /**
   * A new empty database (no migration applied). `language`: its default collation is that of the
   * language (ICU), whatever the machine has: `a_1` then stands before `a-1`, and `b` before `C`.
   */
  create(language?: string): ScratchDb;
  /**
   * A new database copied from the scratch template of the global setup, fully migrated; when
   * the template is missing (a run without the global setup), created and migrated from empty.
   */
  createMigrated(): Promise<ScratchDb>;
}

const PREFIX_RULE = /^erp_[a-z0-9_]{1,39}_$/;
/** How long the hook of a file waits for its drops; a drop itself takes as long as it takes. */
const DROP_WAIT_MS = 5_000;
/** A database of an earlier run is taken for left behind when it is older than this. */
const LEFT_BEHIND_S = 2 * 60 * 60;
const ROLE_PREFIX: Record<ScratchRole, string> = {
  client: 'CLIENT_',
  admin: 'ADMIN_',
  migrator: 'MIGRATOR_',
};

/**
 * Drops `names` side by side and answers after `waitMs` at the latest. On a loaded machine a drop
 * takes seconds, and tidying up says nothing about the cases that ran: past the wait the drops go on
 * in processes of their own, and what a killed run leaves is taken by the next one (`leftBehind`).
 * A drop that fails within the wait fails the hook.
 */
export async function dropWithin(
  names: string[],
  waitMs = DROP_WAIT_MS,
  drop: (name: string) => Promise<void> = dropDatabase,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  try {
    await Promise.race([Promise.all(names.map((name) => drop(name))), waited]);
  } finally {
    clearTimeout(timer);
  }
}

/** The databases of `prefix` that a killed run left (by the time in the name). */
export function leftBehind(prefix: string): string[] {
  return psql(
    `select datname from pg_database
      where datname ~ '^${prefix}[0-9]{10}_[0-9a-f]{8}$'
        and substr(datname, ${prefix.length + 1}, 10)::bigint
            < extract(epoch from now()) - ${LEFT_BEHIND_S}`,
  )
    .split('\n')
    .filter(Boolean);
}

/**
 * Scratch databases named `<prefix><unix seconds>_<8 hex>`, dropped (with every connection) after
 * the file.
 */
export function scratchDatabases(prefix: string): ScratchDatabases {
  if (!PREFIX_RULE.test(prefix)) {
    throw new Error(`a scratch prefix is erp_, lower-case letters, digits and _, ending in _`);
  }
  const created: string[] = [];
  const folders: string[] = [];
  const conns: postgres.Sql[] = [];

  const folderBefore = (next: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-dated-'));
    folders.push(dir);
    symlinkSync(join(defaultMigrationsDir, 'platform'), join(dir, 'platform'));
    mkdirSync(join(dir, 'tenant'));
    for (const f of readdirSync(join(defaultMigrationsDir, 'tenant'))) {
      if (f.endsWith('.sql') && f < next) {
        copyFileSync(join(defaultMigrationsDir, 'tenant', f), join(dir, 'tenant', f));
      }
    }
    return dir;
  };

  const handle = (name: string): ScratchDb => {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(localDbEnv('test'))) {
      if (!key.endsWith('URL') || key.startsWith('DISPATCH_')) continue;
      const url = new URL(value as string);
      url.pathname = `/${name}`;
      env[key] = url.toString();
    }
    return {
      name,
      env,
      migrate: (options = {}) =>
        migrate({
          env,
          migrationsDir: options.before ? folderBefore(options.before) : defaultMigrationsDir,
          log: () => {},
          retryPauseMs: 50,
        }),
      psql: (sql) => psql(sql, name),
      connect: (role = 'migrator', onnotice = () => {}) => {
        const url = env[`${ROLE_PREFIX[role]}TENANT_DATABASE_URL`];
        if (!url) throw new Error(`no URL of ${role} for ${name}`);
        const sql = postgres(url, { max: 1, onnotice });
        conns.push(sql);
        return sql;
      },
    };
  };

  const fresh = (): string => {
    const seconds = Math.floor(Date.now() / 1000);
    const name = `${prefix}${seconds}_${randomBytes(4).toString('hex')}`;
    created.push(name);
    return name;
  };

  afterAll(async () => {
    await Promise.all(conns.splice(0).map((sql) => sql.end({ timeout: 2 })));
    await dropWithin([...created.splice(0), ...leftBehind(prefix)]);
    for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  return {
    create: (language) => {
      const name = fresh();
      const sorted = language
        ? ` template template0 encoding 'UTF8' locale_provider icu icu_locale '${language}'`
        : '';
      psql(`create database "${name}" owner erp_migrator${sorted}`);
      return handle(name);
    },
    createMigrated: async () => {
      const name = fresh();
      if (createFromScratchTemplate(name, (sql) => psql(sql))) return handle(name);
      psql(`create database "${name}" owner erp_migrator`);
      const db = handle(name);
      await db.migrate();
      return db;
    },
  };
}
