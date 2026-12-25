// The fence against a real server (docs/design/part-31.md 2.7, 2.9; finding F-A5 of chain F): on a
// private cluster, sessions of an application role, of a role that came later (erp_finder_import)
// and of one nobody has named write until the fence; after it only the allowed roles are left, and
// a role that keeps a way in is named. A host's own admin role, a member of erp_migrator, does not
// stop the fence. The shared cluster is not touched.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { endApplicationBackends, fenceDatabase, openApplicationRoles } from '../fence.mjs';
import { startCluster } from '../pg-local.mjs';
import { CLUSTER_START_MS } from './support.ts';

const LATER = ['erp_finder_import', 'x_later'];
let c: Awaited<ReturnType<typeof startCluster>>;
const open: postgres.Sql[] = [];
const connect = (url: string): postgres.Sql => {
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
  open.push(sql);
  return sql;
};
const urlOf = (role: string) => `postgres://${role}:probe@127.0.0.1:${c.port}/erp`;
const write = (sql: postgres.Sql, who: string): Promise<string> =>
  sql`insert into probe.t (who) values (${who})`.then(
    () => 'written',
    (e: { code?: string }) => `refused ${e.code}`,
  );

beforeAll(async () => {
  c = await startCluster();
  await c.createDatabase('erp');
  await c.query(
    'postgres',
    `alter role erp_finder_import login password 'probe';
     create role x_later login password 'probe';
     create role x_host login password 'probe';
     grant erp_migrator to x_host;`,
  );
  await c.query(
    'erp',
    `create schema probe;
     create table probe.t (who text not null);
     grant usage on schema probe to public;
     grant insert, select on probe.t to public;`,
  );
}, CLUSTER_START_MS);

afterAll(async () => {
  await Promise.all(open.map((s) => s.end({ timeout: 1 }).catch(() => {})));
  await c?.stop();
});

describe('the fence', () => {
  it('ends every session whose role is not allowed, and keeps those roles out', async () => {
    const migrator = connect(c.url('erp', 'migrator'));
    const replicator = connect(c.url('erp', 'replicator'));
    const sessions = [connect(c.url('erp', 'client')), ...LATER.map((r) => connect(urlOf(r)))];
    for (const s of sessions) expect(await write(s, 'before')).toBe('written');
    await replicator`select 1`;

    await migrator.begin((tx) => fenceDatabase(tx as never, 'the probe'));
    expect(await endApplicationBackends(migrator as never, 'the probe', 10_000)).toBe(3);
    const left = await migrator`
      select distinct usename::text as role from pg_catalog.pg_stat_activity
       where datname = current_database() and usename is not null order by 1`;
    expect(left.map((r) => r.role)).toEqual(['erp_migrator', 'erp_replicator']);
    for (const s of sessions) expect(await write(s, 'after')).toMatch(/^refused/);
    for (const role of LATER) {
      expect(await write(connect(urlOf(role)), 'after')).toBe('refused 42501');
    }
    expect(await migrator`select who from probe.t where who = 'after'`).toHaveLength(0);
    expect(await openApplicationRoles(migrator as never)).toEqual([]);
  }, 60_000);

  it('ends the session of a role that was dropped', async () => {
    const migrator = connect(c.url('erp', 'migrator'));
    await c.query(
      'postgres',
      `create role x_dropped login password 'probe'; grant connect on database erp to public;`,
    );
    const session = connect(urlOf('x_dropped'));
    expect(await write(session, 'dropped before')).toBe('written');
    await c.query('postgres', 'drop role x_dropped');
    await migrator.begin((tx) => fenceDatabase(tx as never, 'the probe'));
    expect(await endApplicationBackends(migrator as never, 'the probe', 10_000)).toBe(1);
    expect(await write(session, 'dropped after')).toMatch(/^refused/);
    expect(await migrator`select who from probe.t where who = 'dropped after'`).toHaveLength(0);
  }, 60_000);

  it('names a later role that keeps a way in', async () => {
    const migrator = connect(c.url('erp', 'migrator'));
    await c.query('postgres', 'grant erp_backup to x_later');
    await expect(migrator.begin((tx) => fenceDatabase(tx as never, 'the probe'))).rejects.toThrow(
      'the fence of the probe leaves x_later able to connect',
    );
  }, 60_000);
});
