// The rebuild of grown test databases: what it does and refuses (a stand-in for psql, no database),
// then the same on databases of this file's own, and the lock that keeps it away from a run.
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { psql } from './lib.mjs';
import { REBUILD_ABOVE_MB, rebuildGrown, useTestDatabases } from './rebuild-grown.mjs';

const MB = 1024 * 1024;

/** A stand-in for `psql`: answers the two questions and keeps every statement. */
function server({ sizeMb = 1000, names = ['postgres', 'erp_test'], inUse = false } = {}) {
  const sent: string[] = [];
  const sql = (text: string) => {
    if (text.includes('pg_database_size')) return String(sizeMb * MB);
    if (text.startsWith('select datname')) return names.join('\n');
    sent.push(text);
    if (inUse && text.includes('rename')) {
      throw new Error(
        'psql failed: ERROR:  database "erp_test" is being accessed by other users\nDETAIL: …',
      );
    }
    return '';
  };
  let ensured = 0;
  const options = { env: {}, sql, ensure: () => (ensured += 1) };
  return { options, sent, ensured: () => ensured };
}
const grown = (name: string) => `${name}_grown_${process.pid}`;

describe('rebuildGrown', () => {
  it('leaves databases up to the limit alone', () => {
    const s = server({ sizeMb: REBUILD_ABOVE_MB });
    expect(rebuildGrown('test', s.options)).toBe('small');
    expect(s.sent).toEqual([]);
    expect(s.ensured()).toBe(0);
  });

  it('moves a grown database away, drops it and has it made again', () => {
    const s = server();
    expect(rebuildGrown('test', s.options)).toBe('rebuilt');
    expect(s.sent).toEqual([
      `alter database erp_test rename to ${grown('erp_test')}`,
      `drop database ${grown('erp_test')}`,
    ]);
    expect(s.ensured()).toBe(1);
  });

  it('moves the databases of the split target together, in one statement string', () => {
    const s = server();
    expect(rebuildGrown('split', s.options)).toBe('rebuilt');
    const names = ['erp_test_platform', 'erp_test_tenant', 'erp_test_tenant_b'];
    expect(s.sent[0]?.split(';\n')).toEqual(
      names.map((n) => `alter database ${n} rename to ${grown(n)}`),
    );
    expect(s.sent.slice(1)).toEqual(names.map((n) => `drop database ${grown(n)}`));
  });

  it('changes nothing while a session is in the database, and never forces one out', () => {
    const s = server({ inUse: true });
    expect(rebuildGrown('test', s.options)).toBe('in use');
    expect(s.sent).toHaveLength(1);
    expect(s.ensured()).toBe(0);
    const ok = server();
    rebuildGrown('split', ok.options);
    expect(ok.sent.join('\n')).not.toMatch(/force|terminate/i);
  });

  it('drops what a stopped rebuild left, and no other database', () => {
    const s = server({
      sizeMb: 1,
      names: ['erp_test', 'erp_test_grown_12', 'erp_dev_grown_12', 'erp_test_grown', 'erp_dev'],
    });
    expect(rebuildGrown('test', s.options)).toBe('small');
    expect(s.sent).toEqual(['drop database if exists erp_test_grown_12']);
  });

  it.each([
    ['another host', { CLIENT_TENANT_DATABASE_URL: 'postgres://u:p@db.example.com/erp_test' }],
    ['another database', { CLIENT_TENANT_DATABASE_URL: 'postgres://u:p@localhost/erp_dev' }],
    ['psql pointed elsewhere', { PGHOST: 'db.example.com' }],
    ['production', { APP_ENV: 'production' }],
  ])('refuses %s before any statement', (_what, env) => {
    const s = server();
    expect(() => rebuildGrown('test', { ...s.options, env })).toThrow(/refused/);
    expect(s.sent).toEqual([]);
  });

  it('knows the test targets only', () => {
    const s = server();
    expect(() => rebuildGrown('dev' as 'test', s.options)).toThrow(/no test target/);
    expect(s.sent).toEqual([]);
  });
});

describe('on a server', () => {
  // The statements of the target `test`, on a database of this file's own.
  const mine = `erp_rbt_${randomBytes(4).toString('hex')}`;
  const sql = (text: string) => psql(text.replaceAll('erp_test', mine));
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
    const options = { aboveMb: 0, env: {}, sql, ensure: make };
    const { default: postgres } = await import('postgres');
    const session = postgres(`postgres://erp_migrator:erp_migrator_local@localhost:5432/${mine}`, {
      max: 1,
    });
    await session`select 1`;
    expect(rebuildGrown('test', options)).toBe('in use');
    await session.end();
    expect(databases()).toEqual([mine]);
    expect(psql(`select to_regclass('public.left_over')`, { db: mine })).toBe('left_over');

    expect(rebuildGrown('test', options)).toBe('rebuilt');
    expect(databases()).toEqual([mine]);
    expect(psql(`select to_regclass('public.left_over')`, { db: mine })).toBe('');
  }, 30_000);

  it('runs the work alone only while no other run holds the databases', async () => {
    // A key of this file's own: the run it is part of holds the real one.
    const key = 1000 + randomBytes(3).readUIntBE(0, 3);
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
