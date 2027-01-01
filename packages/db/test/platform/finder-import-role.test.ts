// The role `erp_finder_import` (track TLFC, migration 3902; docs/contracts/tenancy.md 1.10), signed in
// for real: what it can do, one by one; that a scan of the catalog finds nothing more, so that a
// later migration that gives it more turns this file red; that everything else is refused; and that
// a role made after the migration gets the same rights as one that was there before.
//
// What it writes is written in transactions that are rolled back.
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { commandEnv, loadDbEnv } from '../../src/env.ts';
import { tenantDatabases, unsafeDbEnv, withConn } from '../../src/testing.ts';
import { scratchDatabases } from '../dated/scratch.ts';
import { asImport, EXPECTED_RIGHTS, rightsOf } from '../finder-import.ts';

// A release of its own: tests that hold the lock of finder-catalogue.ts commit `2000-01-01.0`.
const RELEASE = '2000-01-09.0';
const PUT = `select platform_api.finder_catalogue_put($1::text, 'overture', $2::text, 1::int8,
  '{"SE": {"places": 1}}'::jsonb, '{}'::jsonb) as v`;
const CLEAN = 'select platform_api.finder_catalogue_clean($1::text) as v';

/** 'accepted', the message of an error of ours, or the SQLSTATE. */
const code = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'accepted',
    (e: { code?: unknown; message?: unknown }) =>
      e.code === 'P0001' ? String(e.message) : String(e.code ?? e),
  );

describe('erp_finder_import: what it can do', () => {
  it('signs in as itself and has no power of a role', async () => {
    const [row] = await asImport((c) =>
      c.query(`
        select session_user::text as me, r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
               r.rolreplication, r.rolcanlogin,
               (select count(*)::int from pg_auth_members m
                 where m.member = r.oid or m.roleid = r.oid) as members
          from pg_roles r where r.rolname = current_user`),
    );
    expect(row).toEqual({
      me: 'erp_finder_import',
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolreplication: false,
      rolcanlogin: true,
      members: 0,
    });
  });

  it('holds exactly the list of the contract, whatever the source, and owns nothing', async () => {
    expect(await withConn('migrator', 'platform', (c) => rightsOf(c))).toEqual(EXPECTED_RIGHTS);
  });

  it('holds nothing on a tenant database but what PUBLIC has on any', async () => {
    const [{ name }] = (await withConn('migrator', 'platform', (c) =>
      c.query('select current_database()::text as name'),
    )) as [{ name: string }];
    for (const db of tenantDatabases().filter((d) => d.name !== name)) {
      expect(await withConn('migrator', db.target, (c) => rightsOf(c)), db.id).toEqual([
        'CONNECT on database',
        'USAGE on schema public',
      ]);
    }
  });

  it('notes an import from `importing` to `ready`, asks what may be cleaned, and reads the table', async () => {
    await asImport(async (c) => {
      await c.query('begin');
      try {
        expect(await c.query(PUT, [RELEASE, 'importing'])).toEqual([{ v: 'importing' }]);
        expect(await c.query(PUT, [RELEASE, 'ready'])).toEqual([{ v: 'ready' }]);
        expect(
          await c.query('select state from platform.finder_catalogues where release = $1::text', [
            RELEASE,
          ]),
        ).toEqual([{ state: 'ready' }]);
        const [answer] = await c.query(CLEAN, [RELEASE]);
        expect(typeof answer?.v).toBe('boolean');
        expect(await c.query(CLEAN, ['2000-01-02.0'])).toEqual([{ v: false }]);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('reads the ids of the businesses taken out, and never who or why', async () => {
    await asImport(async (c) => {
      const ids = await c.query('select place_id, source, record_id from platform.finder_removals');
      expect(Array.isArray(ids)).toBe(true);
      for (const column of ['reason', 'by', 'at', 'id', '*']) {
        expect(await code(c.query(`select ${column} from platform.finder_removals`)), column).toBe(
          '42501',
        );
      }
      expect(
        await code(c.query(`select place_id from platform.finder_removals where reason like 'a%'`)),
      ).toBe('42501');
    });
  });

  it('hears the id of this database, always the same; erp_admin and erp_client do not', async () => {
    const ask = 'select platform_api.finder_database_id() as v';
    const [stored] = await withConn('migrator', 'platform', (c) =>
      c.query('select id::text as v from platform.finder_identity'),
    );
    expect(stored?.v).toMatch(/^[0-9a-f-]{36}$/);
    expect(await asImport((c) => c.query(ask))).toEqual([stored]);
    expect(await withConn('migrator', 'platform', (c) => c.query(ask))).toEqual([stored]);
    expect(await code(withConn('admin', 'platform', (c) => c.query(ask)))).toBe('NOT_ALLOWED');
    expect(await code(withConn('client', 'platform', (c) => c.query(ask)))).toBe('42501');
  });

  it('the identity is one row and stays so; no app role reads it', async () => {
    const add = 'insert into platform.finder_identity (only_row) values ($1::bool)';
    expect(await code(withConn('migrator', 'platform', (c) => c.query(add, [true])))).toBe('23505');
    expect(await code(withConn('migrator', 'platform', (c) => c.query(add, [false])))).toBe(
      '23514',
    );
    for (const role of ['admin', 'client'] as const) {
      const read = 'select id from platform.finder_identity';
      expect(await code(withConn(role, 'platform', (c) => c.query(read))), role).toBe('42501');
    }
  });
});

describe('erp_finder_import: everything else fails', () => {
  it.each([
    ['a user', 'select 1 from auth."user"'],
    ['a staff member', 'select 1 from staff.users'],
    ['the tenants', 'select 1 from platform.tenants'],
    ['the record of the changes', 'select 1 from platform.finder_changes'],
    ['the identity', 'select 1 from platform.finder_identity'],
    [
      'a catalogue row',
      `insert into platform.finder_catalogues (release, source, state)
         values ('${RELEASE}', 'overture', 'ready')`,
    ],
    ['a changed catalogue', `update platform.finder_catalogues set state = 'active'`],
    ['no catalogue', 'delete from platform.finder_catalogues'],
    ['an empty catalogue', 'truncate platform.finder_catalogues'],
    [
      'a lock on the catalogue',
      'do $$ begin lock table platform.finder_catalogues in exclusive mode; end $$',
    ],
    [
      'a removal',
      `insert into platform.finder_removals (id, place_id, reason, by)
         values (gen_random_uuid(), 'x', 'because', gen_random_uuid())`,
    ],
    ['a changed removal', `update platform.finder_removals set place_id = 'y'`],
    ['no removal', 'delete from platform.finder_removals'],
    ['activate', `select platform_api.finder_catalogue_activate('${RELEASE}', null)`],
    ['the release in use', 'select platform_api.finder_catalogue_in_use()'],
    ['active', 'select platform_api.finder_catalogue_active()'],
    ['removed', `select platform_api.finder_removed('{x}')`],
    [
      'the function that adds a removal',
      `select platform_api.finder_removal_add(gen_random_uuid(), 'x', null, null, 'because',
         gen_random_uuid())`,
    ],
    [
      'the function that takes one back',
      `select platform_api.finder_removal_take_back(gen_random_uuid(), '{}', null)`,
    ],
    ['its own grants', 'select platform.finder_import_grants()'],
    ['the tenants of the platform', 'select * from platform_api.sweep_tenants(null, 1)'],
    ['a table', 'create table public.finder_x (id int)'],
    ['a table in platform', 'create table platform.finder_x (id int)'],
    ['a schema', 'create schema finder_x'],
    ['a function', `create function public.finder_x() returns int language sql as 'select 1'`],
    ['a temporary table', 'create temporary table finder_x (id int)'],
    ['a role', 'create role finder_x'],
    ['the owner', 'set role erp_migrator'],
    ['the admin', 'set role erp_admin'],
    ['the owner as the session', 'set session authorization erp_migrator'],
  ])('%s: 42501', async (_what, statement) => {
    expect(await asImport((c) => code(c.query(statement)))).toBe('42501');
  });

  // On the tenant databases themselves: with split databases the platform one has no such table.
  it.each([
    ['a tenant table', 'select 1 from tenant.records'],
    ['the audit log of a tenant', 'select 1 from tenant.audit_log'],
    ['a table there', 'create table public.finder_x (id int)'],
    ['a temporary table there', 'create temporary table finder_x (id int)'],
  ])('%s, on every tenant database: 42501', async (_what, statement) => {
    const { tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
    expect(Object.keys(tenantUrls).length).toBeGreaterThan(0);
    for (const [id, url] of Object.entries(tenantUrls))
      expect(await asImport((c) => code(c.query(statement)), url), id).toBe('42501');
  });

  it('has what PostgreSQL gives every role, as the contract names it, on each database', async () => {
    const { platformUrl, tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
    for (const url of new Set([platformUrl, ...Object.values(tenantUrls)]))
      await asImport(async (c) => {
        await c.query('begin');
        try {
          for (const statement of [
            'select pg_advisory_xact_lock(39023902)',
            'listen finder_x',
            `select pg_notify('finder_x', 'y')`,
            `select lo_from_bytea(0, 'x')`,
            'do $$ begin perform 1; end $$',
            'select n_live_tup from pg_stat_user_tables limit 1',
            'select prosrc from pg_proc limit 1',
          ])
            expect(await code(c.query(statement)), statement).toBe('accepted');
          // Who is signed in, never what they ask.
          expect(
            await c.query(
              `select query from pg_stat_activity
                where usename <> current_user and query not in ('', '<insufficient privilege>')`,
            ),
          ).toEqual([]);
        } finally {
          await c.query('rollback');
        }
      }, url);
  });

  it('erp_admin and erp_client are refused by the functions of the import as before', async () => {
    for (const [text, params] of [
      [PUT, [RELEASE, 'importing']],
      [CLEAN, [RELEASE]],
    ] as const) {
      const as = (role: 'admin' | 'client') =>
        code(withConn(role, 'platform', (c) => c.query(text, [...params])));
      expect(await as('admin')).toBe('NOT_ALLOWED');
      expect(await as('client')).toBe('42501');
    }
  });
});

describe('the migration and the role, in either order', () => {
  const scratch = scratchDatabases('erp_finder_role_');
  const FILE = readFileSync(
    new URL('../../migrations/platform/3902_finder_import_role.sql', import.meta.url),
    'utf8',
  );
  const GRANTS = 'select platform.finder_import_grants() as v';

  it('without the role it runs and grants nothing; the role made later gets the same; a role with powers gets nothing', {
    timeout: 180_000,
  }, async () => {
    const db = await scratch.createMigrated();
    // Everything in one transaction of the superuser that is rolled back: roles are of the whole
    // server, so nobody else ever sees this one gone.
    const url = new URL(String(unsafeDbEnv('superuser').ADMIN_PLATFORM_DATABASE_URL));
    url.pathname = `/${db.name}`;
    const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const c: SqlRunner = {
      query: async (text, params = []) =>
        [...(await sql.unsafe(text, params as never[]))] as never[],
    };
    try {
      await c.query('begin');
      expect(await rightsOf(c)).toEqual(EXPECTED_RIGHTS);
      const nothing = ['CONNECT on database', 'USAGE on schema public'];

      // The database as it was before the file, and no role.
      await c.query('set local role erp_migrator');
      for (const statement of [
        'drop function platform.finder_import_grants()',
        'drop function platform_api.finder_database_id()',
        'drop function platform_api.finder_catalogue_in_use()',
        'drop function platform_api.finder_removed(text[])',
        'drop function platform_api.finder_removal_add(uuid, text, text, text, text, uuid)',
        'drop function platform_api.finder_removal_take_back(uuid, jsonb, jsonb)',
        'drop table platform.finder_identity, platform.finder_removals',
        'revoke all on platform.finder_catalogues from erp_finder_import',
        'revoke all on schema platform, platform_api from erp_finder_import',
        `revoke all on function platform_api.finder_catalogue_clean(text),
             platform_api.finder_catalogue_put(text, text, text, int8, jsonb, jsonb)
             from erp_finder_import`,
      ]) {
        await c.query(statement);
      }
      expect(await rightsOf(c)).toEqual(nothing);
      await c.query('reset role');
      await c.query('alter role erp_finder_import rename to erp_finder_import_gone');

      await c.query('set local role erp_migrator');
      await sql.unsafe(FILE);
      expect(await c.query(GRANTS)).toEqual([{ v: 'no role' }]);
      expect(await rightsOf(c, 'erp_finder_import_gone')).toEqual(nothing);

      // Made with a power it must not have, as a host's console may make it.
      await c.query('reset role');
      await c.query('create role erp_finder_import login createdb');
      const grant = async () => {
        await c.query('set local role erp_migrator');
        const [answer] = await c.query(GRANTS);
        await c.query('reset role');
        return answer?.v;
      };
      expect(await grant()).toBe('not granted');
      await c.query('alter role erp_finder_import nocreatedb');
      await c.query('grant erp_client to erp_finder_import');
      expect(await grant()).toBe('not granted');
      await c.query('revoke erp_client from erp_finder_import');
      expect(await rightsOf(c)).toEqual(nothing);

      // Made as it should be: the same rights, and a second time changes nothing.
      expect(await grant()).toBe('granted');
      expect(await rightsOf(c)).toEqual(EXPECTED_RIGHTS);
      expect(await grant()).toBe('granted');
      expect(await rightsOf(c)).toEqual(EXPECTED_RIGHTS);

      // Powers that came after the grant: with `not granted` nothing of the grant stands any more.
      await c.query('alter role erp_finder_import createdb');
      expect(await rightsOf(c)).toEqual(EXPECTED_RIGHTS);
      expect(await grant()).toBe('not granted');
      expect(await rightsOf(c)).toEqual(nothing);
      await c.query('alter role erp_finder_import nocreatedb');
      expect(await grant()).toBe('granted');
      expect(await rightsOf(c)).toEqual(EXPECTED_RIGHTS);
    } finally {
      await c.query('rollback');
      await sql.end({ timeout: 5 });
    }
  });

  it('only the owner may run the function of the grants', async () => {
    for (const role of ['admin', 'client'] as const) {
      expect(await code(withConn(role, 'platform', (c) => c.query(GRANTS))), role).toBe('42501');
    }
  });
});
