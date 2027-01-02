// The restore command against scratch databases: a restored copy equals its sidecar and keeps its
// owners; a dump with one changed byte fails on the checksum before anything is restored; a changed
// row count in the sidecar fails after the restore; a target that is not empty, a target that is a
// source of BACKUP_DATABASES, a target role without BYPASSRLS and a copy whose table is owned by
// (or granted to) a role dropped since are each refused with the target unchanged; and with a wrong
// password or a closed port neither URL nor password leaves the process.
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { psql } from '../../db/lib.mjs';
import { RestoreError, restoreCopy, rolesOfScripts, runRestore } from '../restore.mjs';
import { backupDatabase } from '../run.mjs';
import { openStore } from '../store.mjs';
import {
  assertPgDumpMatchesServer,
  collector,
  liveCounts,
  migratorUrl,
  scratch,
  superUrl,
  tempFolder,
} from './support.ts';

const dbs = scratch('restore');
let source = '';
const cleanups: (() => void)[] = [];
const NOW = () => new Date('2026-12-07T02:00:00.000Z');
const KEY = 'main/daily/2026-12-07.dump';

beforeAll(async () => {
  assertPgDumpMatchesServer();
  await dbs.dropLeftovers();
  source = await dbs.create('source');
}, 60_000);
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c();
});
afterAll(async () => {
  psql('drop role if exists erp_gone_owner_restore');
  psql('drop role if exists erp_gone_grantee_restore');
  await dbs.dropLeftovers();
}, 60_000);

function folder(label = 'store'): string {
  const t = tempFolder(label);
  cleanups.push(t.remove);
  return t.dir;
}

/** A store with one copy of `db` named `main`. */
async function copyOf(db: string) {
  const dir = folder();
  const store = openStore(`file:${dir}`);
  await backupDatabase({ name: 'main', url: superUrl(db), store, now: NOW });
  return { dir, store };
}

const tableList = (db: string) => Object.keys(liveCounts(db));
const rejection = (p: Promise<unknown>) => p.catch((e: unknown) => e) as Promise<RestoreError>;

describe('restoreCopy', () => {
  it('restores a copy that equals its sidecar and keeps the owners', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('equal', { empty: true });
    const out = collector();
    const tmp = folder('tmp');
    const seen: number[] = [];
    const watching = {
      ...store,
      async get(key: string, file: string) {
        await store.get(key, file);
        seen.push(statSync(file).mode & 0o777);
      },
    };
    const result = await restoreCopy({
      store: watching as never,
      name: 'main',
      to: superUrl(target),
      databases: [{ name: 'main', url: superUrl(source) }],
      log: out.log,
      tmpDir: tmp,
    });
    const sidecar = JSON.parse((await store.read(`${KEY}.json`)).toString());
    expect(liveCounts(target)).toEqual(sidecar.tables);
    expect(liveCounts(target)).toEqual(liveCounts(source));
    expect(result).toMatchObject({ key: KEY, takenAt: '2026-12-07T02:00:00.000Z', tables: 3 });
    expect(result.rows).toBe(7 + 3 + 5);
    expect(result.seconds).toBeGreaterThanOrEqual(0);
    expect(out.lines.at(-1)).toMatch(
      /^restore main: ok, main\/daily\/2026-12-07\.dump .*3 tables and 15 rows/,
    );
    expect(psql(`select tableowner from pg_tables where tablename = 'items'`, { db: target })).toBe(
      'erp_migrator',
    );
    // A new database gives PUBLIC the right to create temporary objects, and a dump says nothing of it.
    const mayMake = (role: string) =>
      psql(`select pg_catalog.has_database_privilege('${role}', '${target}', 'TEMPORARY')`);
    expect([mayMake('public'), mayMake('erp_ops')]).toEqual(['f', 'f']);
    expect(out.lines.join('\n')).not.toContain('REVOKE');
    // The temporary dump was private and is gone.
    expect(seen).toEqual([0o600]);
    expect(readdirSync(tmp)).toEqual([]);
  }, 60_000);

  it('says what the owner of the target runs when its role may not take TEMPORARY away', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('not_owner', { empty: true });
    const role = 'erp_not_owner_restore';
    psql(
      `drop role if exists ${role}; create role ${role} login bypassrls password 'not-owner-pw';`,
    );
    try {
      psql(
        `grant create on database ${target} to ${role}; grant create on schema public to ${role};`,
        {
          db: target,
        },
      );
      const to = new URL(superUrl(target));
      to.username = role;
      to.password = 'not-owner-pw';
      const out = collector();
      const result = await restoreCopy({
        store,
        name: 'main',
        to: to.toString(),
        owners: false,
        log: out.log,
      });
      expect(result.rows).toBe(7 + 3 + 5);
      expect(out.lines[0]).toBe(
        `restore main: the owner of the database runs there: REVOKE TEMPORARY ON DATABASE ${target} FROM PUBLIC;`,
      );
      expect(out.lines.join('\n')).not.toContain('not-owner-pw');
    } finally {
      psql(`drop owned by ${role}`, { db: target });
      psql(`drop role ${role}`);
    }
  }, 60_000);

  it('a dump with one changed byte fails on the checksum before anything is restored', async () => {
    const { dir, store } = await copyOf(source);
    const dump = join(dir, ...KEY.split('/'));
    chmodSync(dump, 0o600);
    const bytes = readFileSync(dump);
    bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    writeFileSync(dump, bytes);
    const target = await dbs.create('checksum', { empty: true });
    const tmp = folder('tmp');
    const error = await rejection(
      restoreCopy({ store, name: 'main', to: superUrl(target), tmpDir: tmp }),
    );
    expect(error).toBeInstanceOf(RestoreError);
    expect(error.code).toBe('BAD_COPY');
    expect(error.message).toMatch(/sha256.*nothing was restored/);
    expect(tableList(target)).toEqual([]);
    expect(readdirSync(tmp)).toEqual([]);
  }, 60_000);

  it('a dump of another size fails on the size before anything is restored', async () => {
    const { dir, store } = await copyOf(source);
    const dump = join(dir, ...KEY.split('/'));
    chmodSync(dump, 0o600);
    writeFileSync(dump, readFileSync(dump).subarray(0, 100));
    const target = await dbs.create('size', { empty: true });
    const error = await rejection(restoreCopy({ store, name: 'main', to: superUrl(target) }));
    expect(error.code).toBe('BAD_COPY');
    expect(error.message).toMatch(/is 100 bytes but its sidecar says/);
    expect(tableList(target)).toEqual([]);
  }, 60_000);

  it('a changed row count in the sidecar fails after the restore, naming the table', async () => {
    const { dir, store } = await copyOf(source);
    const file = join(dir, ...`${KEY}.json`.split('/'));
    chmodSync(file, 0o600);
    const sidecar = JSON.parse(readFileSync(file, 'utf8'));
    sidecar.tables['public.notes'] += 1;
    writeFileSync(file, JSON.stringify(sidecar));
    const target = await dbs.create('count', { empty: true });
    const error = await rejection(restoreCopy({ store, name: 'main', to: superUrl(target) }));
    expect(error.code).toBe('ROW_COUNT');
    expect(error.message).toBe(
      'table public.notes has 7 rows after the restore but the sidecar says 8',
    );
    // A table missing from the sidecar is a difference as well.
    sidecar.tables['public.notes'] = 7;
    sidecar.tables['public.ghost'] = 1;
    writeFileSync(file, JSON.stringify(sidecar));
    const other = await dbs.create('count2', { empty: true });
    const second = await rejection(restoreCopy({ store, name: 'main', to: superUrl(other) }));
    expect(second.message).toBe('table public.ghost of the copy is missing after the restore');
  }, 60_000);

  it('refuses a target that is not empty and leaves it unchanged', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('full');
    psql('insert into public.notes values (100, $$mine$$)', { db: target });
    const before = liveCounts(target);
    const error = await rejection(restoreCopy({ store, name: 'main', to: superUrl(target) }));
    expect(error.code).toBe('TARGET_NOT_EMPTY');
    expect(error.message).toMatch(/not empty \(it holds 3 tables/);
    expect(liveCounts(target)).toEqual(before);
  }, 60_000);

  it('refuses a target equal to an entry of BACKUP_DATABASES before any statement', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('listed', { empty: true });
    // Same host, port and database; another password and another spelling of the host.
    for (const to of [
      superUrl(target),
      `postgres://other:pw-other@127.0.0.1:5432/${target}`,
      `postgres://other@LOCALHOST/${target}`,
    ]) {
      const error = await rejection(
        restoreCopy({
          store,
          name: 'main',
          to,
          databases: [
            { name: 'one', url: superUrl(source) },
            { name: 'listed', url: superUrl(target) },
          ],
        }),
      );
      expect(error.code).toBe('TARGET_IS_SOURCE');
      expect(error.message).toContain('"listed"');
      expect(error.message).not.toContain('pw-other');
    }
    expect(tableList(target)).toEqual([]);
    // The same name on another host is another database.
    const elsewhere = `postgres://u:p@db.example:5432/${target}`;
    const other = await rejection(
      restoreCopy({
        store,
        name: 'main',
        to: elsewhere,
        databases: [{ name: 'listed', url: superUrl(target) }],
      }),
    );
    expect(other.code).not.toBe('TARGET_IS_SOURCE');
  }, 60_000);

  it('refuses a target role without BYPASSRLS and names it', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('role', { empty: true });
    const error = await rejection(restoreCopy({ store, name: 'main', to: migratorUrl(target) }));
    expect(error.code).toBe('TARGET_ROLE');
    expect(error.message).toContain('"erp_migrator"');
    expect(error.message).toContain('BYPASSRLS');
    expect(error.message).toContain('no tenant rows');
    expect(tableList(target)).toEqual([]);
  }, 60_000);

  it('refuses a copy whose table is owned by a role dropped since, naming it', async () => {
    const db = await dbs.create('gone-owner-src');
    psql(
      `drop role if exists erp_gone_owner_restore;
       create role erp_gone_owner_restore;
       create table public.orphan (n int);
       alter table public.orphan owner to erp_gone_owner_restore;`,
      { db },
    );
    const { store } = await copyOf(db);
    psql('drop table public.orphan; drop role erp_gone_owner_restore', { db });
    const target = await dbs.create('gone-owner', { empty: true });
    const error = await rejection(restoreCopy({ store, name: 'main', to: superUrl(target) }));
    expect(error.code).toBe('ROLES_MISSING');
    expect(error.message).toContain('erp_gone_owner_restore');
    expect(error.message).toContain('nothing was restored');
    expect(tableList(target)).toEqual([]);
  }, 60_000);

  it('refuses a copy with a privilege granted to a role dropped since, naming it', async () => {
    const db = await dbs.create('gone-grantee-src');
    psql(
      `drop role if exists erp_gone_grantee_restore;
       create role erp_gone_grantee_restore;
       grant select on public.notes to erp_gone_grantee_restore;`,
      { db },
    );
    const { store } = await copyOf(db);
    psql(
      'revoke all on public.notes from erp_gone_grantee_restore; drop role erp_gone_grantee_restore',
      {
        db,
      },
    );
    const target = await dbs.create('gone-grantee', { empty: true });
    const error = await rejection(restoreCopy({ store, name: 'main', to: superUrl(target) }));
    expect(error.code).toBe('ROLES_MISSING');
    expect(error.message).toContain('erp_gone_grantee_restore');
    expect(tableList(target)).toEqual([]);
  }, 60_000);

  it('restores a copy of a database with an extension (an object without an owner)', async () => {
    const db = await dbs.create('ext-src');
    psql('create extension if not exists pgcrypto', { db });
    const { store } = await copyOf(db);
    const target = await dbs.create('ext', { empty: true });
    const result = await restoreCopy({ store, name: 'main', to: superUrl(target) });
    expect(result.tables).toBe(3);
    expect(liveCounts(target)).toEqual(liveCounts(db));
    expect(
      psql(`select count(*) from pg_extension where extname = 'pgcrypto'`, { db: target }),
    ).toBe('1');
  }, 60_000);

  it('a socket folder as host is this machine as well', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('socket', { empty: true });
    const error = await rejection(
      restoreCopy({
        store,
        name: 'main',
        to: `postgres://other@db.example/${target}?host=/var/run/postgresql`,
        databases: [{ name: 'listed', url: superUrl(target) }],
      }),
    );
    expect(error.code).toBe('TARGET_IS_SOURCE');
    expect(tableList(target)).toEqual([]);
  }, 60_000);

  it('refuses a name or date without a copy', async () => {
    const { store } = await copyOf(source);
    const target = await dbs.create('nocopy', { empty: true });
    const none = await rejection(restoreCopy({ store, name: 'absent', to: superUrl(target) }));
    expect(none.code).toBe('NO_COPY');
    const day = await rejection(
      restoreCopy({ store, name: 'main', date: '2026-11-30', to: superUrl(target) }),
    );
    expect(day.code).toBe('NO_COPY');
    expect(tableList(target)).toEqual([]);
  }, 60_000);
});

describe('rolesOfScripts', () => {
  it('reads owners, grantees and default-privilege roles, and skips PUBLIC', () => {
    const list = [
      '; Archive created at 2026-12-07',
      '5; 2615 16399 SCHEMA - app erp_migrator',
      '3612; 0 0 ENCODING - ENCODING -',
      // Objects without an owner end with a space: their name is no role.
      '2; 3079 64166 EXTENSION - pgcrypto ',
      '3433; 0 0 COMMENT - EXTENSION pgcrypto ',
      '7; 1259 16400 TABLE app items erp_migrator',
    ].join('\n');
    const schema = [
      'ALTER TABLE app.items OWNER TO erp_migrator;',
      'ALTER TABLE app."odd one" OWNER TO "Odd Role";',
      'GRANT SELECT,INSERT ON TABLE app.items TO erp_client;',
      'GRANT ALL ON SCHEMA app TO erp_admin, "Other Role" WITH GRANT OPTION;',
      'REVOKE ALL ON TABLE app.items FROM PUBLIC;',
      'GRANT USAGE ON SCHEMA public TO PUBLIC;',
      'ALTER DEFAULT PRIVILEGES FOR ROLE erp_migrator IN SCHEMA app GRANT SELECT ON TABLES TO erp_reader;',
      '    ALTER TABLE x OWNER TO inside_a_body;',
    ].join('\n');
    expect(rolesOfScripts(list, schema)).toEqual([
      'Odd Role',
      'Other Role',
      'erp_admin',
      'erp_client',
      'erp_migrator',
      'erp_reader',
    ]);
  });
});

describe('no secret leaves the process', () => {
  async function closedPort(): Promise<number> {
    const server = createServer();
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as AddressInfo).port;
    await new Promise((r) => server.close(() => r(undefined)));
    return port;
  }

  async function expectClean(to: string, password: string) {
    const { dir, store } = await copyOf(source);
    const out = collector();
    const env = {
      BACKUP_STORE: `file:${dir}`,
      BACKUP_DATABASES: `main=${superUrl(source)}`,
    };
    const code = await runRestore({ argv: ['--to', to], env, log: out.log });
    expect(code).toBe(1);
    expect(out.lines.join('\n')).toMatch(/restore: FAILED: \S/);

    const error = await rejection(restoreCopy({ store, name: 'main', to }));
    expect(error).toBeInstanceOf(RestoreError);
    expect((error as { cause?: unknown }).cause).toBeUndefined();
    const everything = [
      ...out.lines,
      error.message,
      String(error),
      error.stack ?? '',
      JSON.stringify(Object.getOwnPropertyNames(error).map((k) => (error as never)[k])),
    ].join('\n');
    for (const secret of [to, password, 'postgres://']) expect(everything).not.toContain(secret);
    return everything;
  }

  it('with a wrong password', async () => {
    const password = 'Wr0ng-Restore-Pw-5521';
    const text = await expectClean(
      `postgres://local_superuser:${password}@localhost:5432/postgres`,
      password,
    );
    expect(text).toMatch(/password authentication failed/);
  }, 60_000);

  it('with a closed port', async () => {
    const port = await closedPort();
    await expectClean(
      `postgres://local_superuser:Cl0sed-Restore-Pw-9012@127.0.0.1:${port}/x`,
      'Cl0sed-Restore-Pw-9012',
    );
  }, 60_000);

  it('the command line refuses what it cannot use, and exits 1', async () => {
    const out = collector();
    const base = { BACKUP_STORE: `file:${folder()}` };
    const url = 'postgres://u:Leaky-Cli-Pw-17@h/d';
    expect(await runRestore({ argv: [], env: base, log: out.log })).toBe(1);
    expect(await runRestore({ argv: ['--to', url], env: base, log: out.log })).toBe(1);
    expect(out.lines.at(-1)).toMatch(/--name <name> is needed/);
    expect(
      await runRestore({
        argv: ['--to', url],
        env: { ...base, BACKUP_DATABASES: `a=${url},b=${url}` },
        log: out.log,
      }),
    ).toBe(1);
    expect(out.lines.at(-1)).toMatch(/names a, b/);
    expect(out.lines.join('\n')).not.toContain('Leaky-Cli-Pw-17');
  });
});
