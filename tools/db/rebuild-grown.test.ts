// The rebuild of grown test databases: what it does and refuses (a stand-in for psql, no database),
// then the same on databases of this file's own, and the lock that keeps it away from a run.
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { psql } from './lib.mjs';
import {
  otherVitests,
  proof,
  REBUILD_ABOVE_MB,
  rebuildGrown,
  useTestDatabases,
} from './rebuild-grown.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const MB = 1024 * 1024;

/** The lock the caller holds; the server of the stand-in believes it. */
const LOCK = { pid: 42, key: 4 };
const PROOF = proof(LOCK);

/** A stand-in for `psql`: answers the questions and keeps every statement that changes something. */
function server({
  sizeMb = 1000,
  names = ['postgres', 'erp_test'],
  inUse = false,
  proven = true,
  seen = ['7/0', '7/0'],
  others = [] as number[],
} = {}) {
  const sent: string[] = [];
  const sessions = [...seen];
  const sql = (text: string | string[]) => {
    if (Array.isArray(text)) {
      expect(text[0]).toBe(PROOF);
      if (!proven) throw new Error('psql failed: ERROR:  rebuild-grown: not a local socket');
      sent.push(String(text.at(-1)));
      if (inUse && text.at(-1)?.includes('rename')) {
        throw new Error('psql failed: ERROR:  "erp_test" is being accessed by other users');
      }
      return '';
    }
    if (text.includes('pg_database_size')) return String(sizeMb * MB);
    if (text.includes('pg_stat_database')) return String(sessions.shift());
    if (text.startsWith('select datname')) return names.join('\n');
    throw new Error(`sent without the proof: ${text}`);
  };
  let ensured = 0;
  const options = {
    env: {},
    sql,
    ensure: () => (ensured += 1),
    others: () => others,
    wait: () => {},
  };
  return { options, sent, ensured: () => ensured };
}
const grown = (name: string) => `${name}_grown_${process.pid}`;

describe('rebuildGrown', () => {
  it('leaves databases up to the limit alone', () => {
    const s = server({ sizeMb: REBUILD_ABOVE_MB });
    expect(rebuildGrown('test', LOCK, s.options)).toBe('small');
    expect(s.sent).toEqual([]);
    expect(s.ensured()).toBe(0);
  });

  it('rebuilds both databases of the moved target, and drops what a stopped run left of them', () => {
    const s = server({ names: ['erp_moved_tenant', 'erp_moved_tenant_grown_7'] });
    expect(rebuildGrown('moved', LOCK, s.options)).toBe('rebuilt');
    expect(s.sent).toEqual([
      'drop database if exists erp_moved_tenant_grown_7',
      `alter database erp_moved_platform rename to ${grown('erp_moved_platform')};\n` +
        `alter database erp_moved_tenant rename to ${grown('erp_moved_tenant')}`,
      `drop database ${grown('erp_moved_platform')}`,
      `drop database ${grown('erp_moved_tenant')}`,
    ]);
  });

  it('moves a grown database away, drops it and has it made again', () => {
    const s = server();
    expect(rebuildGrown('test', LOCK, s.options)).toBe('rebuilt');
    expect(s.sent).toEqual([
      `alter database erp_test rename to ${grown('erp_test')}`,
      `drop database ${grown('erp_test')}`,
    ]);
    expect(s.ensured()).toBe(1);
  });

  it('moves the databases of the split target together, in one statement string', () => {
    const s = server();
    expect(rebuildGrown('split', LOCK, s.options)).toBe('rebuilt');
    const names = ['erp_test_platform', 'erp_test_tenant', 'erp_test_tenant_b'];
    expect(s.sent[0]?.split(';\n')).toEqual(
      names.map((n) => `alter database ${n} rename to ${grown(n)}`),
    );
    expect(s.sent.slice(1)).toEqual(names.map((n) => `drop database ${grown(n)}`));
  });

  it('changes nothing while a session is in the database, and never forces one out', () => {
    const s = server({ inUse: true });
    expect(rebuildGrown('test', LOCK, s.options)).toBe('in use');
    expect(s.sent).toHaveLength(1);
    expect(s.ensured()).toBe(0);
    const ok = server();
    rebuildGrown('split', LOCK, ok.options);
    expect(ok.sent.join('\n')).not.toMatch(/force|terminate/i);
  });

  it('drops what a stopped rebuild left, and no other database', () => {
    const s = server({
      sizeMb: 1,
      names: ['erp_test', 'erp_test_grown_12', 'erp_dev_grown_12', 'erp_test_grown', 'erp_dev'],
    });
    expect(rebuildGrown('test', LOCK, s.options)).toBe('small');
    expect(s.sent).toEqual(['drop database if exists erp_test_grown_12']);
  });

  it.each([
    ['another host', { CLIENT_TENANT_DATABASE_URL: 'postgres://u:p@db.example.com/erp_test' }],
    ['another database', { CLIENT_TENANT_DATABASE_URL: 'postgres://u:p@localhost/erp_dev' }],
    ['psql pointed elsewhere', { PGHOST: 'db.example.com' }],
    ['production', { APP_ENV: 'production' }],
    ['another port', { PGHOST: 'localhost', PGPORT: '6543' }],
    ['another user', { PGUSER: 'somebody' }],
  ])('refuses %s before any statement', (_what, env) => {
    const s = server();
    expect(() => rebuildGrown('test', LOCK, { ...s.options, env })).toThrow(/refused/);
    expect(s.sent).toEqual([]);
  });

  it('changes nothing on a server that is not the local one with the lock', () => {
    const s = server({ proven: false });
    expect(() => rebuildGrown('test', LOCK, s.options)).toThrow(/not a local socket/);
    expect(s.sent).toEqual([]);
    expect(() => rebuildGrown('test', undefined as never, s.options)).toThrow(/hold the lock/);
  });

  it.each([
    ['another vitest runs on the machine', { others: [77] }],
    ['a session is there', { seen: ['7/1'] }],
    ['a session came and went while it watched', { seen: ['7/0', '8/0'] }],
  ])('changes nothing when %s', (_what, given) => {
    const s = server(given);
    expect(rebuildGrown('test', LOCK, s.options)).toBe('in use');
    expect(s.sent).toEqual([]);
  });

  it('knows the test targets only', () => {
    const s = server();
    expect(() => rebuildGrown('dev' as 'test', LOCK, s.options)).toThrow(/no test target/);
    expect(s.sent).toEqual([]);
  });
});

describe('otherVitests', () => {
  const p = (pid: number, parent: number, ...args: string[]) => ({ pid, parent, args });
  const node = '/usr/bin/node';
  it('are those of another run: not this one, what started it nor what it started', () => {
    const list = [
      p(1, 0, 'init'),
      p(10, 1, 'node', 'pnpm', 'exec', 'vitest', 'run'),
      p(11, 10, node, 'node_modules/vitest/vitest.mjs', 'run'),
      p(12, 11, node, 'node_modules/vitest/dist/workers/forks.js'),
      p(20, 1, 'node', '/other/node_modules/vitest/vitest.mjs', 'run'),
      p(21, 1, 'vim', 'vitest.config.ts'),
      p(22, 1, node, 'server.js'),
    ];
    expect(otherVitests(list, 11)).toEqual([20]);
    expect(otherVitests([], 11)).toEqual([]);
  });
});

describe('on a server', () => {
  // The statements of the target `test`, on a database of this file's own.
  const mine = `erp_rbt_${randomBytes(4).toString('hex')}`;
  const sql = (text: string | string[]) =>
    psql([text].flat().map((part) => part.replaceAll('erp_test', mine)));
  // A lock of this file's own: the run it is part of holds the real one.
  const ownKey = () => 1000 + randomBytes(3).readUIntBE(0, 3);
  // Where psql comes to the server over the network (PGHOST, as on GitHub) the proof refuses every
  // change, and the cases below hold that refusal instead.
  const socket = psql('select inet_server_addr() is null') === 't';
  const REFUSED = /not a local socket connection/;
  const make = () => psql(`create database ${mine} owner erp_migrator`);
  const databases = () =>
    psql(`select datname from pg_database where datname like '${mine}%' order by 1`)
      .split('\n')
      .filter(Boolean);
  afterAll(() => {
    for (const name of databases()) psql(`drop database if exists ${name} with (force)`);
  });

  it('empties a grown database, and leaves one with a session in it', async () => {
    make();
    psql('create table public.left_over (n int)', { db: mine });
    const options = {
      aboveMb: 0,
      env: {},
      sql,
      ensure: make,
      others: () => [],
      wait: () => {},
    };
    const { default: postgres } = await import('postgres');
    const session = postgres(`postgres://erp_migrator:erp_migrator_local@localhost:5432/${mine}`, {
      max: 1,
    });
    const claim = async (more: object = {}) => {
      const run = await useTestDatabases(
        (lock) => rebuildGrown('test', lock, { ...options, ...more }),
        { key: ownKey() },
      );
      await run.end();
      return run;
    };
    await session`select 1`;
    expect((await claim()).alone).toBe('in use');
    // Seen by the rename alone, when the statistics do not show it.
    const blind = (text: string | string[]) =>
      String(text).includes('pg_stat_database') ? '0/0' : sql(text);
    const unseen = await claim({ sql: blind });
    if (socket) expect(unseen.alone).toBe('in use');
    else expect(String(unseen.failure)).toMatch(REFUSED);
    await session.end();
    expect(databases()).toEqual([mine]);
    expect(psql(`select to_regclass('public.left_over')`, { db: mine })).toBe('left_over');

    // The server counts a session until its backend has ended, a moment after the client has gone
    // (here, and `psql` just above), and autovacuum as one: until then `in use` is the right answer.
    let rebuilt = await claim();
    for (let tries = 0; rebuilt.alone === 'in use' && tries < 50; tries += 1) {
      await new Promise((done) => setTimeout(done, 200));
      rebuilt = await claim();
    }
    if (socket) expect([rebuilt.failure, rebuilt.alone]).toEqual([undefined, 'rebuilt']);
    else expect(String(rebuilt.failure)).toMatch(REFUSED);
    expect(databases()).toEqual([mine]);
    expect(psql(`select to_regclass('public.left_over')`, { db: mine })).toBe(
      socket ? '' : 'left_over',
    );
  }, 30_000);

  it('the proof holds for the backend with the lock alone, and for no other', async () => {
    const key = ownKey();
    const other = socket ? /does not hold/ : REFUSED;
    let own = 0;
    const run = await useTestDatabases(
      ({ pid }) => {
        own = pid;
        const right = () => psql([proof({ pid, key }), 'select 1']);
        if (socket) right();
        else expect(right).toThrow(REFUSED);
        expect(() => psql([proof({ pid: pid + 1, key }), 'select 1'])).toThrow(other);
        expect(() => psql([proof({ pid, key: key + 1 }), 'select 1'])).toThrow(other);
      },
      { key },
    );
    expect(run.failure).toBeUndefined();
    // Shared now: no longer enough.
    expect(() => psql([proof({ pid: own, key }), 'select 1'])).toThrow(other);
    await run.end();
  });

  it('keeps the lock of a run whose rebuild was refused, in any environment', async () => {
    const key = ownKey();
    const first = await useTestDatabases(
      (lock) => rebuildGrown('test', lock, { env: { NODE_ENV: 'production' }, sql }),
      { key },
    );
    expect(String(first.failure)).toMatch(/refused/);
    const second = await useTestDatabases(() => 'alone', { key });
    expect(second.alone).toBeUndefined();
    await Promise.all([first.end(), second.end()]);
  });

  it('runs the work alone only while no other run holds the databases', async () => {
    const key = ownKey();
    let worked = 0;
    const work = () => {
      worked += 1;
      return 'done';
    };
    const first = await useTestDatabases(work, { key });
    expect(first.alone).toBe('done');
    const second = await useTestDatabases(work, { key });
    expect(second.alone).toBeUndefined();
    await first.end();
    const third = await useTestDatabases(work, { key });
    expect(third.alone).toBeUndefined();
    await Promise.all([second.end(), third.end()]);
    const fourth = await useTestDatabases(work, { key });
    expect(fourth.alone).toBe('done');
    await fourth.end();
    expect(worked).toBe(2);
  });
});
