// The tenant databases of the tests of `pnpm db:migrate --all` (TS6BS07): empty databases named
// `erp_ts6b_<unix seconds>_<hex>`, their rows and sealed credentials in a platform database of the
// file's own, and the look that no text of a run holds a secret. A file drops what it made in
// `afterAll`; `dropStale` drops what a killed run left behind over an hour ago.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import type postgres from 'postgres';
import { expect } from 'vitest';
import type { DatabaseKind, DatabaseState } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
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

/** Registers `id` on host `local` in `state`; with `url`, its migrator credential is sealed. */
export async function register(
  sql: postgres.Sql,
  id: string,
  options: { kind?: DatabaseKind; state?: DatabaseState; url?: string; keys?: RingKey[] } = {},
): Promise<void> {
  await addDatabase(sql, { id, kind: options.kind ?? 'shared', region: 'eu', host: 'local' });
  await sql.unsafe('update platform.databases set state = $2 where id = $1', [
    id,
    options.state ?? 'active',
  ]);
  if (options.url !== undefined) {
    await setCredential(sql, { id, role: 'migrator' }, options.url, options.keys ?? []);
  }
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
