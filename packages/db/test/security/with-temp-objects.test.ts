// withTempObjects (packages/db/src/testing.ts): an app role's session that may create temporary
// objects whether or not the database grants TEMP, and leaves nothing behind: the grant is never
// committed, the database's privileges are unchanged afterwards, and no temporary object stays.
import { describe, expect, it } from 'vitest';
import type { DbTarget } from '../../src/contract.ts';
import { tenantDatabases, withConn, withTempObjects } from '../../src/testing.ts';

type AppRole = 'client' | 'admin' | 'ops' | 'dispatch';
const TIMEOUT = 30_000;

/** What the migrator reads about one role on one target: TEMP privilege, datacl, temp objects. */
const state = (role: AppRole, target: DbTarget) =>
  withConn('migrator', target, async (c) => {
    const [row] = await c.query<{ temp: boolean; acl: string | null; temps: number }>(
      `select has_database_privilege($1, current_database(), 'TEMP') as temp,
         (select datacl::text from pg_database where datname = current_database()) as acl,
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname like 'pg\\_temp\\_%' and c.relname like 'wto\\_%') +
         (select count(*)::int from pg_type t join pg_namespace n on n.oid = t.typnamespace
            where n.nspname like 'pg\\_temp\\_%' and t.typname like 'wto\\_%') +
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname like 'pg\\_temp\\_%' and (p.proname like 'wto\\_%'
              or p.proname like 'with\\_temp\\_objects%')) +
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname like 'pg\\_temp\\_%' and c.relname like 'with\\_temp\\_objects%')
           as temps`,
      [`erp_${role}`],
    );
    if (!row) throw new Error('no state row');
    return row;
  });

/** Creates and uses a temporary table, type and function; answers what they returned. */
const plantAndUse = async (role: AppRole, target: DbTarget) =>
  withTempObjects(role, target, async (c) => {
    await c.query('create temporary table wto_t (id int, label text)');
    await c.query(`create type pg_temp.wto_kind as enum ('a', 'b')`);
    await c.query(
      `create function pg_temp.wto_double(x int) returns int language sql as 'select x * 2'`,
    );
    await c.query(`insert into wto_t values (pg_temp.wto_double(21), 'b'::pg_temp.wto_kind::text)`);
    const rows = await c.query<{ id: number; label: string }>('select id, label from wto_t');
    return rows;
  });

const cases: [AppRole, DbTarget][] = [
  ...tenantDatabases().flatMap((db) =>
    (['client', 'admin', 'ops', 'dispatch'] as const).map((r): [AppRole, DbTarget] => [
      r,
      db.target,
    ]),
  ),
  ['client', 'platform'],
  ['admin', 'platform'],
  ['ops', 'platform'],
];

describe('withTempObjects', () => {
  for (const [role, target] of cases) {
    describe(`${role} on ${target}`, () => {
      it('is the role for every privilege check', { timeout: TIMEOUT }, async () => {
        const [who] = await withTempObjects(role, target, (c) =>
          c.query<{ cu: string; su: string; sup: boolean }>(
            `select current_user as cu, session_user as su,
               (select rolsuper from pg_roles where rolname = current_user) as sup`,
          ),
        );
        expect(who).toEqual({ cu: `erp_${role}`, su: `erp_${role}`, sup: false });
      });

      it('creates temporary objects, uses them and leaves nothing behind', {
        timeout: TIMEOUT,
      }, async () => {
        const before = await state(role, target);
        expect(await plantAndUse(role, target)).toEqual([{ id: 42, label: 'b' }]);
        const after = await state(role, target);
        expect(after.temp).toBe(before.temp);
        expect(after.acl).toBe(before.acl);
        expect(after.temps).toBe(0);
      });

      it('passes an error of fn to the caller and leaves nothing behind', {
        timeout: TIMEOUT,
      }, async () => {
        const before = await state(role, target);
        await expect(
          withTempObjects(role, target, async (c) => {
            await c.query('create temporary table wto_fail (id int)');
            throw new Error('fn failed');
          }),
        ).rejects.toThrow('fn failed');
        const after = await state(role, target);
        expect(after).toEqual({ ...before, temps: 0 });
      });
    });
  }

  it('is not a superuser session: client is refused on a platform table', {
    timeout: TIMEOUT,
  }, async () => {
    const out = await withTempObjects('client', 'platform', async (c) => {
      const denied = await c.attempt('select count(*) from platform.tenants');
      const still = await c.query<{ one: number }>('select 1 as one');
      return { denied, still };
    });
    expect(out.denied).toMatchObject({ ok: false, code: '42501' });
    expect(out.still).toEqual([{ one: 1 }]);
  });

  it('attempt isolates one failing statement and undoes it', { timeout: TIMEOUT }, async () => {
    const out = await withTempObjects('client', 'tenant', async (c) => {
      await c.query('create temporary table wto_a (id int)');
      const okay = await c.attempt<{ id: number }>('insert into wto_a values (1) returning id');
      const failed = await c.attempt(
        'with ins as (insert into wto_a values (2) returning id) select id / 0 from ins',
      );
      // Two statements in one text: the insert succeeds, then the division fails; the savepoint
      // undoes the insert too.
      const multi = await c.attempt('insert into wto_a values (3); select 1 / 0');
      const rows = await c.query<{ id: number }>('select id from wto_a order by id');
      return { okay, failed, multi, rows };
    });
    expect(out.okay).toEqual({ ok: true, rows: [{ id: 1 }] });
    expect(out.failed).toMatchObject({ ok: false, code: '22012' });
    expect(out.multi).toMatchObject({ ok: false, code: '22012' });
    if (!out.failed.ok) expect(out.failed.message).toMatch(/division by zero/);
    expect(out.rows).toEqual([{ id: 1 }]);
  });

  it('refuses transaction control and never commits the grant', { timeout: TIMEOUT }, async () => {
    const before = await state('client', 'tenant');
    const out = await withTempObjects('client', 'tenant', async (c) => {
      const refused: string[] = [];
      for (const text of ['commit', 'rollback', 'reset session authorization', ' end']) {
        await c.query(text).catch((e: Error) => refused.push(e.message));
      }
      const viaAttempt = await c.attempt('commit').catch((e: Error) => e.message);
      // A commit later in a multi-statement text reaches the server; the guard makes it fail.
      const hidden = await c.query('select 1; commit').then(
        () => 'committed',
        (e: { code?: string }) => e.code ?? 'error',
      );
      return { refused, viaAttempt, hidden };
    });
    expect(out.refused).toHaveLength(4);
    expect(out.viaAttempt).toMatch(/refused/);
    expect(out.hidden).toBe('23503');
    const after = await state('client', 'tenant');
    expect(after).toEqual({ ...before, temps: 0 });
  });

  it('refuses dispatch on platform', { timeout: TIMEOUT }, async () => {
    await expect(withTempObjects('dispatch', 'platform', async () => 1)).rejects.toThrow(TypeError);
  });

  for (const db of tenantDatabases()) {
    it(`lets two sessions on ${db.id} finish: the second waits`, { timeout: TIMEOUT }, async () => {
      const before = await state('client', db.target);
      const order: string[] = [];
      const session = (name: string) =>
        withTempObjects('client', db.target, async (c) => {
          order.push(`${name} in`);
          await c.query(`create temporary table wto_${name} (id int)`);
          await c.query('select pg_sleep(0.3)');
          order.push(`${name} out`);
          return name;
        });
      expect(await Promise.all([session('one'), session('two')])).toEqual(['one', 'two']);
      // One session ran to its end before the other began.
      expect([order[0]?.split(' ')[0], order[1]]).toEqual([
        order[1]?.split(' ')[0],
        `${order[0]?.split(' ')[0]} out`,
      ]);
      expect(await state('client', db.target)).toEqual({ ...before, temps: 0 });
    });
  }
});
