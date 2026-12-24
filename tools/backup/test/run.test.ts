// The nightly copy against a scratch database: the sidecar equals the dump and the row counts of
// its snapshot, a second run the same day copies nothing, the first of a month adds the monthly
// copy to a daily one, a half-written copy is never replaced, a role without BYPASSRLS stops
// before anything is dumped, and the temporary dump is private and removed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { dropDatabase, psql } from '../../db/lib.mjs';
import { pgChildEnv, pgEnv } from '../pg.mjs';
import { assertCanReadAll, BackupRoleError, backupDatabase, runBackup } from '../run.mjs';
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

const dbs = scratch('run');
let db = '';
const cleanups: (() => void)[] = [];

beforeAll(async () => {
  assertPgDumpMatchesServer();
  await dbs.dropLeftovers();
  db = await dbs.create('source');
}, 60_000);
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});
afterAll(async () => {
  await dbs.dropLeftovers();
}, 60_000);

const ORDINARY = new Date('2026-12-07T02:00:00.000Z');
const FIRST = new Date('2026-12-01T02:00:00.000Z');

function folder(label: string): string {
  const t = tempFolder(label);
  cleanups.push(t.remove);
  return t.dir;
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

describe('pgEnv', () => {
  it('turns a URL into the PG* variables, and the child gets no other PG* variable', () => {
    expect(pgEnv('postgres://us%40er:p%2Cw%3Dx@db.example:6543/the_db?sslmode=require')).toEqual({
      PGHOST: 'db.example',
      PGPORT: '6543',
      PGUSER: 'us@er',
      PGPASSWORD: 'p,w=x',
      PGDATABASE: 'the_db',
      PGSSLMODE: 'require',
    });
    expect(pgEnv('postgresql://me@localhost/db')).toEqual({
      PGHOST: 'localhost',
      PGUSER: 'me',
      PGDATABASE: 'db',
    });
    const env = pgChildEnv(superUrl('x'), { PATH: '/bin', PGSERVICE: 'other', PGPASSFILE: '/p' });
    expect(env).toEqual({ PATH: '/bin', ...pgEnv(superUrl('x')) });
    expect(() => pgEnv('mysql://a@b/c')).toThrow();
  });
});

describe('backupDatabase', () => {
  it('writes the dump and a sidecar that equals it and the live row counts', async () => {
    const store = openStore(`file:${folder('sidecar')}`);
    const counts = liveCounts(db);
    expect(counts['app.items']).toBe(5);
    expect(counts['public.events']).toBe(3);

    const result = await backupDatabase({
      name: 'main',
      url: superUrl(db),
      store,
      now: () => ORDINARY,
    });
    expect(result).toEqual({ name: 'main', keys: ['main/daily/2026-12-07.dump'] });
    expect(await store.list()).toEqual([
      'main/daily/2026-12-07.dump',
      'main/daily/2026-12-07.dump.json',
    ]);

    const out = join(folder('sidecar-out'), 'copy.dump');
    await store.get('main/daily/2026-12-07.dump', out);
    const sidecar = JSON.parse((await store.read('main/daily/2026-12-07.dump.json')).toString());
    expect(sidecar).toEqual({
      version: 1,
      database: 'main',
      key: 'main/daily/2026-12-07.dump',
      takenAt: '2026-12-07T02:00:00.000Z',
      size: statSync(out).size,
      sha256: sha256(out),
      pgVersion: psql('show server_version', { db }),
      tables: counts,
    });

    // The dump is a custom-format archive that holds the rows of the forced-RLS table too.
    const list = spawnSync('pg_restore', ['--list', out], { encoding: 'utf8' });
    expect(list.status, list.stderr).toBe(0);
    expect(list.stdout).toMatch(/TABLE DATA app items/);
    expect(list.stdout).toMatch(/TABLE DATA public notes/);
  }, 60_000);

  it('takes the counts and the dump from one snapshot', async () => {
    const store = openStore(`file:${folder('snapshot')}`);
    const before = liveCounts(db);
    await backupDatabase({
      name: 'snap',
      url: superUrl(db),
      store,
      now: () => ORDINARY,
      // Rows committed after the snapshot are in neither the counts nor the dump.
      onSnapshot: async () => {
        psql(
          `insert into public.notes select g, 'late' from generate_series(1001, 1004) g;
           insert into app.items values ('t9', 99);`,
          { db },
        );
      },
    });
    const after = liveCounts(db);
    expect(after['public.notes']).toBe((before['public.notes'] ?? 0) + 4);
    const sidecar = JSON.parse((await store.read('snap/daily/2026-12-07.dump.json')).toString());
    expect(sidecar.tables).toEqual(before);

    // Restored, the dump has exactly the counts of the sidecar.
    const copy = await dbs.create('restored', { empty: true });
    const file = join(folder('snapshot-out'), 'copy.dump');
    await store.get('snap/daily/2026-12-07.dump', file);
    const r = spawnSync('pg_restore', ['--exit-on-error', '--no-owner', '--dbname', copy, file], {
      encoding: 'utf8',
      env: pgChildEnv(superUrl(copy)),
    });
    expect(r.status, r.stderr).toBe(0);
    expect(liveCounts(copy)).toEqual(sidecar.tables);
    await dropDatabase(copy);
    psql(`delete from public.notes where id > 1000; delete from app.items where tenant_id = 't9'`, {
      db,
    });
  }, 60_000);

  it('counts a table whose schema or name holds a dot or a quote', async () => {
    const odd = await dbs.create('odd', { empty: true });
    psql(
      `create schema "we.ird";
       create table "we.ird"."odd.na'me""x" (n int);
       insert into "we.ird"."odd.na'me""x" values (1), (2);
       create table public.plain (n int);
       insert into public.plain values (1), (2), (3);`,
      { db: odd },
    );
    const store = openStore(`file:${folder('odd')}`);
    await backupDatabase({ name: 'odd', url: superUrl(odd), store, now: () => ORDINARY });
    const sidecar = JSON.parse((await store.read('odd/daily/2026-12-07.dump.json')).toString());
    expect(sidecar.tables).toEqual({ 'public.plain': 3, 'we.ird.odd.na\'me"x': 2 });
    await dropDatabase(odd);
  }, 60_000);

  it('a role without BYPASSRLS stops with BackupRoleError and leaves no key', async () => {
    const dir = folder('role');
    const store = openStore(`file:${dir}`);
    const error = await backupDatabase({
      name: 'main',
      url: migratorUrl(db),
      store,
      now: () => ORDINARY,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupRoleError);
    const message = (error as Error).message;
    expect(message).toContain('"erp_migrator"');
    expect(message).toContain('BYPASSRLS');
    expect(message).toContain('no tenant rows');
    expect(await store.list()).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);

    await expect(assertCanReadAll(migratorUrl(db))).rejects.toBeInstanceOf(BackupRoleError);
    await expect(assertCanReadAll(superUrl(db))).resolves.toBeUndefined();
  }, 60_000);

  it('writes the temporary dump with mode 0600 in a folder of its own and removes it', async () => {
    const tmpDir = folder('tmp');
    const real = openStore(`file:${folder('tmp-store')}`);
    const seen: { file: string; mode: number; dirMode: number; siblings: string[] }[] = [];
    const watching = {
      ...real,
      async put(key: string, source: { file?: string; body?: string }) {
        if (source.file) {
          const parent = join(source.file, '..');
          seen.push({
            file: source.file,
            mode: statSync(source.file).mode & 0o777,
            dirMode: statSync(parent).mode & 0o777,
            siblings: readdirSync(parent),
          });
        }
        return real.put(key, source as { body: string });
      },
    };
    await backupDatabase({
      name: 'tmp',
      url: superUrl(db),
      store: watching,
      now: () => FIRST,
      tmpDir,
    });
    expect(seen).toHaveLength(2);
    for (const s of seen) {
      expect(s.mode).toBe(0o600);
      expect(s.dirMode).toBe(0o700);
      expect(s.siblings).toEqual(['tmp.dump']);
      expect(s.file.startsWith(tmpDir)).toBe(true);
      expect(existsSync(s.file)).toBe(false);
    }
    expect(readdirSync(tmpDir)).toEqual([]);

    // Also when the store fails.
    const failing = {
      ...real,
      put: async () => {
        throw new Error('the store is down');
      },
    };
    await expect(
      backupDatabase({ name: 'down', url: superUrl(db), store: failing, now: () => FIRST, tmpDir }),
    ).rejects.toThrow('the store is down');
    expect(readdirSync(tmpDir)).toEqual([]);
  }, 60_000);
});

describe('runBackup', () => {
  it('a second run the same day copies nothing and succeeds', async () => {
    const dir = folder('again');
    const env = { BACKUP_DATABASES: `main=${superUrl(db)}`, BACKUP_STORE: `file:${dir}` };
    const first = collector();
    expect(await runBackup({ env, now: () => ORDINARY, log: first.log })).toBe(0);
    const dump = join(dir, 'main', 'daily', '2026-12-07.dump');
    const before = { sha: sha256(dump), ino: statSync(dump).ino };

    const second = collector();
    expect(await runBackup({ env, now: () => ORDINARY, log: second.log })).toBe(0);
    expect(second.lines.join('\n')).toContain('nothing to do');
    expect(await openStore(`file:${dir}`).list()).toEqual([
      'main/daily/2026-12-07.dump',
      'main/daily/2026-12-07.dump.json',
    ]);
    expect({ sha: sha256(dump), ino: statSync(dump).ino }).toEqual(before);
  }, 60_000);

  it('on the first of a month, a run that finds only the daily copy writes the monthly one', async () => {
    // Today's daily copy, as an earlier run of the day left it.
    const earlier = openStore(`file:${folder('first-earlier')}`);
    await backupDatabase({ name: 'main', url: superUrl(db), store: earlier, now: () => FIRST });
    const dir = folder('first');
    const store = openStore(`file:${dir}`);
    for (const key of ['main/daily/2026-12-01.dump', 'main/daily/2026-12-01.dump.json']) {
      await store.put(key, { body: await earlier.read(key) });
    }
    const daily = JSON.parse((await store.read('main/daily/2026-12-01.dump.json')).toString());

    const out = collector();
    const env = { BACKUP_DATABASES: `main=${superUrl(db)}`, BACKUP_STORE: `file:${dir}` };
    expect(await runBackup({ env, now: () => FIRST, log: out.log })).toBe(0);
    expect(out.lines[0]).toBe('backup main: ok, wrote main/monthly/2026-12.dump');
    expect(await store.list()).toEqual([
      'main/daily/2026-12-01.dump',
      'main/daily/2026-12-01.dump.json',
      'main/monthly/2026-12.dump',
      'main/monthly/2026-12.dump.json',
    ]);
    const monthly = JSON.parse((await store.read('main/monthly/2026-12.dump.json')).toString());
    expect(monthly.key).toBe('main/monthly/2026-12.dump');
    expect(monthly.tables).toEqual(liveCounts(db));
    const file = join(folder('first-out'), 'm.dump');
    await store.get('main/monthly/2026-12.dump', file);
    expect(monthly.sha256).toBe(sha256(file));
    // The daily copy is untouched.
    expect(JSON.parse((await store.read('main/daily/2026-12-01.dump.json')).toString())).toEqual(
      daily,
    );
  }, 60_000);

  it('a dump of today without its sidecar is not replaced, and the run says why', async () => {
    const dir = folder('half');
    const store = openStore(`file:${dir}`);
    await store.put('main/daily/2026-12-07.dump', { body: 'cut off' });
    const out = collector();
    const env = { BACKUP_DATABASES: `main=${superUrl(db)}`, BACKUP_STORE: `file:${dir}` };
    expect(await runBackup({ env, now: () => ORDINARY, log: out.log })).toBe(1);
    expect(out.lines.join('\n')).toMatch(
      /main\/daily\/2026-12-07\.dump is in the store without its sidecar/,
    );
    expect(await store.list()).toEqual(['main/daily/2026-12-07.dump']);
  }, 60_000);
});
