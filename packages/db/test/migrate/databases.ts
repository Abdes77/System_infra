// The tenant databases of the tests of `pnpm db:migrate --all` (TS6BS07): empty databases named
// `erp_ts6b_<unix seconds>_<hex>`, their rows and sealed credentials in a platform database of the
// file's own, and the look that no text of a run holds a secret. A file drops what it made in
// `afterAll`; `dropStale` drops what a killed run left behind over an hour ago.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import type postgres from 'postgres';
import { expect } from 'vitest';
import type { DatabaseKind, DatabaseState } from '../../src/contract.ts';
import { type Env, loadDbEnv, localDbEnv } from '../../src/env.ts';
import { connect, withTryLock } from '../../src/migrate.ts';
import { addDatabase, setCredential } from '../../src/registry-write.ts';
import { loadSecretKeys, type RingKey } from '../../src/seal.ts';
import { platformUrlFor, superuserSql } from '../registry/scratch.ts';

/** A key ring of one key made for the file, as the variable holds it and parsed. */
export function newRing(kid = 'k1'): { text: string; keys: RingKey[] } {
  const text = `${kid}:${randomBytes(32).toString('base64')}`;
  return { text, keys: loadSecretKeys({ DATABASE_SECRET_KEYS: text }) };
}

/** Creates an empty database and returns its name. */
export function createEmpty(): string {
  const name = `erp_ts6b_${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  superuserSql(`create database "${name}" owner erp_migrator`);
  return name;
}

export function dropAll(names: readonly string[]): void {
  for (const name of names) superuserSql(`drop database if exists "${name}" with (force)`);
}

/** Drops the databases of this form that are older than an hour. */
export function dropStale(): void {
  dropAll(
    superuserSql(
      `select datname from pg_database
        where datname ~ '^erp_ts6b_[0-9]{1,12}_[0-9a-f]+$'
          and split_part(datname, '_', 3)::bigint < extract(epoch from now()) - 3600`,
    )
      .split('\n')
      .filter(Boolean),
  );
}

/** The migrator's URL of the database `name`. */
export const migratorUrlOf = (name: string): string => platformUrlFor('migrator', name).toString();

/** The same URL with a password that is not the migrator's. */
export const wrongPassword = `wrong${randomBytes(9).toString('hex')}`;
export const wrongUrlOf = (name: string): string =>
  platformUrlFor('migrator', name, { name: 'erp_migrator', password: wrongPassword }).toString();

/** The migrator's variables of a run: `platform` is also the tenant database `main`. */
export function migratorEnv(platform: string, more: Env = {}): Env {
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: migratorUrlOf(platform),
    MIGRATOR_TENANT_DATABASE_URL: migratorUrlOf(platform),
    ...more,
  };
}

/**
 * Registers `id` on host `local` in `state` and in `region` (default `eu`); with `url`, its
 * migrator credential is sealed.
 */
export async function register(
  sql: postgres.Sql,
  id: string,
  options: {
    kind?: DatabaseKind;
    region?: string;
    state?: DatabaseState;
    url?: string;
    keys?: RingKey[];
  } = {},
): Promise<void> {
  const { kind = 'shared', region = 'eu' } = options;
  await addDatabase(sql, { id, kind, region, host: 'local' });
  await sql.unsafe('update platform.databases set state = $2 where id = $1', [
    id,
    options.state ?? 'active',
  ]);
  if (options.url !== undefined) {
    await setCredential(sql, { id, role: 'migrator' }, options.url, options.keys ?? []);
  }
}

/**
 * The migrator's variables of an operator for whom only the registry knows the database of
 * `scratch`: without its own URL, with the key ring. `seal` writes its credential to the registry
 * of `moved`, `unseal` takes it away again.
 */
export function sealedOnly(scratch: { id: string; env: Env }): {
  env: Env;
  ring: string;
  seal(): Promise<void>;
  unseal(): Promise<void>;
} {
  const own = `MIGRATOR_TENANT_DATABASE_URL_${scratch.id.toUpperCase()}`;
  const { text, keys } = newRing();
  const entries = Object.entries(scratch.env).filter(
    ([name]) => name.startsWith('MIGRATOR_') && name !== own,
  );
  const env: Env = { ...Object.fromEntries(entries), DATABASE_SECRET_KEYS: text };
  const onPlatform = async (fn: (sql: postgres.Sql) => Promise<unknown>): Promise<void> => {
    const sql = connect(env.MIGRATOR_PLATFORM_DATABASE_URL ?? '');
    try {
      await fn(sql);
    } finally {
      await sql.end({ timeout: 5 });
    }
  };
  return {
    env,
    ring: text,
    seal: () =>
      onPlatform((sql) =>
        setCredential(sql, { id: scratch.id, role: 'migrator' }, scratch.env[own] ?? '', keys),
      ),
    unseal: () =>
      onPlatform((sql) =>
        sql.unsafe('delete from platform.database_credentials where database_id = $1', [
          scratch.id,
        ]),
      ),
  };
}

/** Deletes registry rows with their credentials and versions. */
async function unregister(sql: postgres.Sql, ids: readonly string[]): Promise<void> {
  const list = [...ids];
  await sql.unsafe('delete from platform.database_versions where database_id = any($1)', [list]);
  await sql.unsafe('delete from platform.database_credentials where database_id = any($1)', [list]);
  await sql.unsafe('delete from platform.databases where id = any($1)', [list]);
}

export interface MultiHold {
  /** A migrator connection to `erp_multi_platform`; it holds the lock. */
  sql: postgres.Sql;
  /** The id the file registers there, `ts6b_<unix seconds>_<hex>`. */
  id: string;
  /** Deletes the file's rows, then gives the lock back. */
  release(): Promise<void>;
}

/**
 * For a file with a `--target multi` case: the advisory lock `ts6b:multi` on the platform database
 * of that target, which other files and commands read too; held from here until `release`. Each
 * file has a key ring of its own, so another file's row would not open. Rows of this form older
 * than an hour (a killed run) are deleted first. Call it in `beforeAll`, `release` in `afterAll`.
 */
export async function holdMulti(): Promise<MultiHold> {
  const sql = connect(loadDbEnv('migrator', localDbEnv('multi')).platformUrl);
  const id = `ts6b_${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  let letGo = (): void => {};
  let held: Promise<void> | undefined;
  try {
    await new Promise<void>((locked, fail) => {
      held = withTryLock(sql, 'ts6b:multi', () => {
        locked();
        return new Promise<void>((done) => {
          letGo = done;
        });
      });
      held.catch(fail);
    });
    const stale = await sql.unsafe(
      `select id from platform.databases
        where id ~ '^ts6b_[0-9]{1,12}_[0-9a-f]+$'
          and split_part(id, '_', 2)::bigint < extract(epoch from now()) - 3600`,
    );
    await unregister(
      sql,
      stale.map((r) => String(r.id)),
    );
  } catch (e) {
    letGo();
    await sql.end({ timeout: 5 });
    throw e;
  }
  return {
    sql,
    id,
    release: async () => {
      try {
        await unregister(sql, [id]);
      } finally {
        letGo();
        await held;
        await sql.end({ timeout: 5 });
      }
    },
  };
}

/** Expects no URL, password, key or sealed value in any of `values` (texts and errors, whole). */
export function expectClean(rings: readonly string[], ...values: unknown[]): void {
  const text = values.map((v) => (typeof v === 'string' ? v : inspect(v, { depth: 6 }))).join('\n');
  const secrets = [
    new URL(migratorUrlOf('postgres')).password,
    wrongPassword,
    ...rings.map((ring) => ring.slice(ring.indexOf(':') + 1)),
  ];
  // The secrets themselves are never the message of a failed assertion.
  expect(secrets.filter((secret) => text.includes(secret)).length).toBe(0);
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
  expect(text).not.toMatch(/\bv1\.k\d\./);
}
