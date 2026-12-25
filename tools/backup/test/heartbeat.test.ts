// The end of a run: the heartbeat (a local node:http listener) is requested once after every
// database succeeded and never after a failure, which exits 1; and no secret leaves the process:
// with a wrong password or a closed port, neither the URL nor the password nor the heartbeat
// address is in anything runBackup logs or backupDatabase throws.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BackupError, backupDatabase, parseDatabases, runBackup } from '../run.mjs';
import { openStore } from '../store.mjs';
import {
  assertPgDumpMatchesServer,
  collector,
  migratorUrl,
  scratch,
  superUrl,
  tempFolder,
} from './support.ts';

const dbs = scratch('heartbeat');
let db = '';
const cleanups: (() => unknown)[] = [];
const NOW = () => new Date('2026-12-07T02:00:00.000Z');

beforeAll(async () => {
  assertPgDumpMatchesServer();
  await dbs.dropLeftovers();
  db = await dbs.create('source');
}, 60_000);
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
afterAll(async () => {
  await dbs.dropLeftovers();
}, 60_000);

function folder(): string {
  const t = tempFolder('heartbeat');
  cleanups.push(t.remove);
  return t.dir;
}

/** A heartbeat receiver; `status` is what it answers. */
async function receiver(status = 200) {
  const hits: { method: string; url: string }[] = [];
  const server: Server = createServer((req, res) => {
    hits.push({ method: req.method ?? '', url: req.url ?? '' });
    res.writeHead(status).end('ok');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  cleanups.push(() => new Promise((r) => server.close(() => r(undefined))));
  const port = (server.address() as AddressInfo).port;
  return { hits, url: `http://127.0.0.1:${port}/ping/hb-token-5f2c9e` };
}

/** A port nothing listens on. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as AddressInfo).port;
  await new Promise((r) => server.close(() => r(undefined)));
  return port;
}

describe('the heartbeat', () => {
  it('is requested once, with GET, after every database succeeded', async () => {
    const hb = await receiver();
    const out = collector();
    const env = {
      BACKUP_DATABASES: `one=${superUrl(db)}, two=${superUrl(db)}`,
      BACKUP_STORE: `file:${folder()}`,
      BACKUP_HEARTBEAT_URL: hb.url,
    };
    expect(await runBackup({ env, now: NOW, log: out.log })).toBe(0);
    expect(hb.hits).toEqual([{ method: 'GET', url: '/ping/hb-token-5f2c9e' }]);
    expect(out.lines.at(-1)).toBe('backup: ok; heartbeat sent');
  }, 60_000);

  it('is never requested when one of two databases fails, the other is still copied, exit 1', async () => {
    const hb = await receiver();
    const dir = folder();
    const out = collector();
    const env = {
      BACKUP_DATABASES: `bad=${migratorUrl(db)},good=${superUrl(db)}`,
      BACKUP_STORE: `file:${dir}`,
      BACKUP_HEARTBEAT_URL: hb.url,
    };
    expect(await runBackup({ env, now: NOW, log: out.log })).toBe(1);
    expect(hb.hits).toEqual([]);
    expect(await openStore(`file:${dir}`).list()).toEqual([
      'good/daily/2026-12-07.dump',
      'good/daily/2026-12-07.dump.json',
    ]);
    expect(out.lines.join('\n')).toMatch(/backup bad: FAILED: role "erp_migrator"/);
  }, 60_000);

  it('a failed heartbeat exits 1', async () => {
    const hb = await receiver(500);
    const out = collector();
    const env = {
      BACKUP_DATABASES: `one=${superUrl(db)}`,
      BACKUP_STORE: `file:${folder()}`,
      BACKUP_HEARTBEAT_URL: hb.url,
    };
    expect(await runBackup({ env, now: NOW, log: out.log })).toBe(1);
    expect(hb.hits).toHaveLength(1);
    expect(out.lines.at(-1)).toMatch(/heartbeat answered 500/);
  }, 60_000);
});

describe('no secret leaves the process', () => {
  async function expectClean(url: string, password: string, heartbeat: string) {
    const out = collector();
    const env = {
      BACKUP_DATABASES: `main=${url}`,
      BACKUP_STORE: `file:${folder()}`,
      BACKUP_HEARTBEAT_URL: heartbeat,
    };
    let thrown: unknown = null;
    let code = -1;
    try {
      code = await runBackup({ env, now: NOW, log: out.log });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeNull();
    expect(code).toBe(1);
    expect(out.lines.join('\n')).toMatch(/backup main: FAILED: \S/);

    const error = await backupDatabase({
      name: 'main',
      url,
      store: openStore(`file:${folder()}`),
      now: NOW,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    const e = error as Error & { cause?: unknown };
    expect(e.cause).toBeUndefined();
    const everything = [
      ...out.lines,
      e.message,
      String(e),
      e.stack ?? '',
      JSON.stringify(e),
      JSON.stringify(Object.getOwnPropertyNames(e).map((k) => (e as never)[k])),
    ].join('\n');
    for (const secret of [url, password, heartbeat, 'hb-token-5f2c9e', 'postgres://']) {
      expect(everything).not.toContain(secret);
    }
    return everything;
  }

  it('with a wrong password', async () => {
    const hb = await receiver();
    const password = 'Wr0ng-Secret-Pw-7731';
    const text = await expectClean(
      `postgres://local_superuser:${password}@localhost:5432/${db}`,
      password,
      hb.url,
    );
    expect(text).toMatch(/password authentication failed/);
    expect(hb.hits).toEqual([]);
  }, 60_000);

  it('with a closed port', async () => {
    const port = await closedPort();
    const password = 'Cl0sed-Port-Pw-4410';
    await expectClean(
      `postgres://local_superuser:${password}@127.0.0.1:${port}/${db}`,
      password,
      `http://127.0.0.1:${port}/ping/hb-token-5f2c9e`,
    );
  }, 60_000);

  it('a heartbeat that cannot be reached is not named', async () => {
    const port = await closedPort();
    const heartbeat = `http://127.0.0.1:${port}/ping/hb-token-5f2c9e`;
    const out = collector();
    const env = {
      BACKUP_DATABASES: `one=${superUrl(db)}`,
      BACKUP_STORE: `file:${folder()}`,
      BACKUP_HEARTBEAT_URL: heartbeat,
    };
    expect(await runBackup({ env, now: NOW, log: out.log })).toBe(1);
    const text = out.lines.join('\n');
    expect(text).toMatch(/heartbeat failed/);
    expect(text).not.toContain('hb-token-5f2c9e');
    expect(text).not.toContain(heartbeat);
  }, 60_000);

  it('a heartbeat error that quotes the address without its scheme is cleaned', async () => {
    const heartbeat = 'https://hb.example/ping/hb-token-5f2c9e?key=hb-query-91ad';
    const out = collector();
    const env = {
      BACKUP_DATABASES: `one=${superUrl(db)}`,
      BACKUP_STORE: `file:${folder()}`,
      BACKUP_HEARTBEAT_URL: heartbeat,
    };
    const fetch = async (url: string) => {
      const u = new URL(url);
      throw new Error(`could not reach ${u.host}${u.pathname}${u.search} (${u.host}${u.pathname})`);
    };
    expect(await runBackup({ env, now: NOW, log: out.log, fetch })).toBe(1);
    const text = out.lines.join('\n');
    expect(text).toMatch(/heartbeat failed: could not reach \*\*\*/);
    expect(text).not.toContain('hb-token-5f2c9e');
    expect(text).not.toContain('hb-query-91ad');
  }, 60_000);

  it('configuration errors never repeat an entry', () => {
    const secret = 'postgres://u:Leaky-Pw-001@h/db';
    for (const text of [
      `Bad=${secret}`,
      secret,
      `a=${secret},a=${secret}`,
      `ok=mysql://u:Leaky-Pw-001@h`,
    ]) {
      let message = '';
      try {
        parseDatabases(text);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, text).not.toBe('');
      expect(message).not.toContain('Leaky-Pw-001');
    }
    expect(parseDatabases(` a=${secret} , b-2=${secret},`)).toEqual([
      { name: 'a', url: secret },
      { name: 'b-2', url: secret },
    ]);
  });
});
