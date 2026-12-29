// The monthly restore check: each database of BACKUP_DATABASES is restored, in turn, into the
// scratch database, which is emptied before each restore and at the end when it is empty or holds
// its marker and is refused (untouched) when it holds tables and no marker or is a source; the
// heartbeat is requested once after success and never after a failure; `--log` appends a row; and
// with a wrong password or a closed port neither URL nor password leaves the process.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer as netServer } from 'node:net';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { psql } from '../../db/lib.mjs';
import { backupDatabase } from '../run.mjs';
import { openStore } from '../store.mjs';
import { verifyCopies } from '../verify.mjs';
import {
  assertPgDumpMatchesServer,
  collector,
  liveCounts,
  migratorUrl,
  scratch,
  superUrl,
  tempFolder,
} from './support.ts';

const dbs = scratch('verify');
let source = '';
const cleanups: (() => unknown)[] = [];
const NOW = () => new Date('2026-12-07T02:00:00.000Z');

beforeAll(async () => {
  assertPgDumpMatchesServer();
  await dbs.dropLeftovers();
  source = await dbs.create('source');
}, 60_000);
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
afterAll(async () => {
  await dbs.dropLeftovers();
}, 60_000);

function folder(label = 'store'): string {
  const t = tempFolder(label);
  cleanups.push(t.remove);
  return t.dir;
}

async function receiver(status = 200) {
  const hits: { method: string; url: string }[] = [];
  const server: Server = createServer((req, res) => {
    hits.push({ method: req.method ?? '', url: req.url ?? '' });
    res.writeHead(status).end('ok');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cleanups.push(() => new Promise((r) => server.close(() => r(undefined))));
  return {
    hits,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/ping/vhb-token-77d1`,
  };
}

async function closedPort(): Promise<number> {
  const server = netServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as AddressInfo).port;
  await new Promise((r) => server.close(() => r(undefined)));
  return port;
}

/** A store with a copy of `source` under each of `names`. */
async function storeWith(...names: string[]) {
  const dir = folder();
  const store = openStore(`file:${dir}`);
  for (const name of names) {
    await backupDatabase({ name, url: superUrl(source), store, now: NOW });
  }
  return { dir, store };
}

const tablesOf = (db: string) => Object.keys(liveCounts(db));

describe('verifyCopies', () => {
  it('restores each database in turn, empties the scratch database and requests the heartbeat once', async () => {
    const { dir } = await storeWith('one', 'two');
    const target = await dbs.create('scratch', { empty: true });
    const hb = await receiver();
    const out = collector();
    const env = {
      BACKUP_DATABASES: `one=${superUrl(source)},two=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: superUrl(target),
      BACKUP_VERIFY_HEARTBEAT_URL: hb.url,
    };
    expect(await verifyCopies({ env, log: out.log })).toBe(0);
    const text = out.lines.join('\n');
    expect(text).toMatch(
      /verify one: ok, one\/daily\/2026-12-07\.dump restored, 3 tables and 15 rows equal/,
    );
    expect(text).toMatch(/verify two: ok/);
    expect(out.lines.at(-2)).toMatch(/^verify: 2 databases restored and equal in [\d.]+ s$/);
    expect(out.lines.at(-1)).toBe('verify: ok; heartbeat sent');
    expect(hb.hits).toEqual([{ method: 'GET', url: '/ping/vhb-token-77d1' }]);
    expect(tablesOf(target)).toEqual([]);
    // The source is untouched.
    expect(tablesOf(source)).toEqual(['app.items', 'public.events', 'public.notes']);
  }, 90_000);

  it('empties a scratch database that has its marker, and uses it again', async () => {
    const { dir } = await storeWith('main');
    const target = await dbs.create('marked', { empty: true });
    psql(
      `create table public.leftover (n int);
       create schema backup_scratch;
       create table backup_scratch.marker (written_at timestamptz default now());`,
      { db: target },
    );
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: superUrl(target),
    };
    expect(await verifyCopies({ env, log: () => {} })).toBe(0);
    expect(tablesOf(target)).toEqual([]);
    // Emptied at the end, it is an empty database again, so a second run is fine too.
    expect(await verifyCopies({ env, log: () => {} })).toBe(0);
  }, 90_000);

  it('refuses a scratch database with tables and no marker, and leaves it untouched', async () => {
    const { dir } = await storeWith('main');
    const target = await dbs.create('foreign');
    const before = liveCounts(target);
    const hb = await receiver();
    const out = collector();
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: superUrl(target),
      BACKUP_VERIFY_HEARTBEAT_URL: hb.url,
    };
    expect(await verifyCopies({ env, log: out.log })).toBe(1);
    expect(out.lines.join('\n')).toMatch(
      /SCRATCH_NOT_EMPTY|holds 3 tables and no backup_scratch\.marker/,
    );
    expect(liveCounts(target)).toEqual(before);
    expect(hb.hits).toEqual([]);
  }, 90_000);

  it('refuses a scratch role without BYPASSRLS before it empties anything', async () => {
    const { dir } = await storeWith('main');
    const target = await dbs.create('role', { empty: true });
    // A database the role owns, with a schema and no table: it could empty it, but must not.
    psql(`alter database "${target}" owner to erp_migrator`);
    psql("create schema keep authorization erp_migrator; create type keep.mood as enum ('ok')", {
      db: target,
    });
    const out = collector();
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: migratorUrl(target),
    };
    expect(await verifyCopies({ env, log: out.log })).toBe(1);
    expect(out.lines.join('\n')).toMatch(
      /role "erp_migrator" is neither a superuser nor has BYPASSRLS/,
    );
    expect(
      psql(
        `select string_agg(nspname, ',' order by nspname) from pg_namespace where nspname in ('keep', 'backup_scratch')`,
        {
          db: target,
        },
      ),
    ).toBe('keep');
  }, 90_000);

  it('refuses a scratch database that is a source, before anything is sent', async () => {
    const { dir } = await storeWith('main');
    const before = liveCounts(source);
    const out = collector();
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: `postgres://other:other-pw@127.0.0.1:5432/${source}`,
    };
    expect(await verifyCopies({ env, log: out.log })).toBe(1);
    expect(out.lines.join('\n')).toMatch(/which is being copied/);
    expect(out.lines.join('\n')).not.toContain('other-pw');
    expect(liveCounts(source)).toEqual(before);
  }, 90_000);

  it('fails and requests no heartbeat on a damaged copy or a missing one, and still empties', async () => {
    const { dir } = await storeWith('good', 'bad');
    const dump = join(dir, 'bad', 'daily', '2026-12-07.dump');
    chmodSync(dump, 0o600);
    const bytes = readFileSync(dump);
    bytes[Math.floor(bytes.length / 2)] ^= 0x55;
    writeFileSync(dump, bytes);
    const target = await dbs.create('damaged', { empty: true });
    const hb = await receiver();
    const out = collector();
    const env = {
      BACKUP_DATABASES: `good=${superUrl(source)},bad=${superUrl(source)},absent=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: superUrl(target),
      BACKUP_VERIFY_HEARTBEAT_URL: hb.url,
    };
    expect(await verifyCopies({ env, log: out.log })).toBe(1);
    const text = out.lines.join('\n');
    expect(text).toMatch(/verify good: ok/);
    expect(text).toMatch(/verify bad: FAILED: .*sha256/);
    expect(text).toMatch(/verify absent: FAILED: no complete copy of "absent"/);
    expect(out.lines.at(-1)).toBe('verify: FAILED for bad, absent; the heartbeat is not requested');
    expect(hb.hits).toEqual([]);
    expect(tablesOf(target)).toEqual([]);
  }, 90_000);

  it('a heartbeat that answers an error exits 1', async () => {
    const { dir } = await storeWith('main');
    const target = await dbs.create('hb500', { empty: true });
    const hb = await receiver(500);
    const out = collector();
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: superUrl(target),
      BACKUP_VERIFY_HEARTBEAT_URL: hb.url,
    };
    expect(await verifyCopies({ env, log: out.log })).toBe(1);
    expect(hb.hits).toHaveLength(1);
    expect(out.lines.at(-1)).toMatch(/heartbeat answered 500/);
    expect(out.lines.join('\n')).not.toContain('vhb-token-77d1');
  }, 90_000);

  it('--log appends a row, only after success', async () => {
    const { dir } = await storeWith('main');
    const target = await dbs.create('log', { empty: true });
    const root = folder('root');
    mkdirSync(join(root, 'docs'));
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: superUrl(target),
      RECOVERY_STEP: 'T01CS04',
    };
    expect(
      await verifyCopies({
        env: { ...env, BACKUP_STORE: 'file:/nonexistent-store' },
        log: () => {},
        root,
        kpi: true,
        now: NOW,
      }),
    ).toBe(1);
    expect(() => readFileSync(join(root, 'docs', 'KPI_LOG.md'))).toThrow();
    expect(await verifyCopies({ env, log: () => {}, root, kpi: true, now: NOW })).toBe(0);
    const rows = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
      .trim()
      .split('\n');
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatch(
      /^\| 2026-12-07 \| T01CS04 \| restore-check \| 1 databases restored and equal in [\d.]+ s \| pnpm backup:verify \|$/,
    );
  }, 90_000);
});

describe('no secret leaves the process', () => {
  async function expectClean(scratchUrl: string, password: string, heartbeat: string) {
    const { dir } = await storeWith('main');
    const out = collector();
    const env = {
      BACKUP_DATABASES: `main=${superUrl(source)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_SCRATCH_URL: scratchUrl,
      BACKUP_VERIFY_HEARTBEAT_URL: heartbeat,
    };
    let thrown: unknown = null;
    let code = -1;
    try {
      code = await verifyCopies({ env, log: out.log });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeNull();
    expect(code).toBe(1);
    const text = out.lines.join('\n');
    expect(text).toMatch(/verify: FAILED: \S/);
    for (const secret of [scratchUrl, password, heartbeat, 'vhb-token-77d1', 'postgres://']) {
      expect(text).not.toContain(secret);
    }
    return text;
  }

  it('with a wrong password', async () => {
    const hb = await receiver();
    const password = 'Wr0ng-Verify-Pw-3308';
    const text = await expectClean(
      `postgres://local_superuser:${password}@localhost:5432/postgres`,
      password,
      hb.url,
    );
    expect(text).toMatch(/password authentication failed/);
    expect(hb.hits).toEqual([]);
  }, 90_000);

  it('with a closed port', async () => {
    const port = await closedPort();
    await expectClean(
      `postgres://local_superuser:Cl0sed-Verify-Pw-6644@127.0.0.1:${port}/x`,
      'Cl0sed-Verify-Pw-6644',
      `http://127.0.0.1:${port}/ping/vhb-token-77d1`,
    );
  }, 90_000);
});
