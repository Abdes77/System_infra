// Migration platform/1200: the five new columns of staff.roles, the rows `owner` and `support`,
// and that running the file again cannot undo an edit. Test files share one database and other
// files read `owner` and `support`, so the edit happens in a transaction that is rolled back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAFF_PERMISSIONS, STAFF_ROLES } from '../../../api-contract-admin/src/roles.ts';
import { withConn } from '../../src/testing.ts';

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const MIGRATION = readFileSync(
  new URL('../../migrations/platform/1200_staff_roles_data.sql', import.meta.url),
  'utf8',
);
const sorted = (xs: readonly string[]) => [...xs].sort();

describe('staff.roles as data (migration 1200)', () => {
  it('has the five columns with their defaults', async () => {
    const cols = await sql(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'staff' and table_name = 'roles'
          and column_name in ('name', 'description', 'version', 'updated_at', 'updated_by')
        order by column_name`,
    );
    expect(cols.map((c) => [c.column_name, c.data_type, c.is_nullable])).toEqual([
      ['description', 'text', 'NO'],
      ['name', 'text', 'NO'],
      ['updated_at', 'timestamp with time zone', 'NO'],
      ['updated_by', 'uuid', 'YES'],
      ['version', 'integer', 'NO'],
    ]);
    const by = Object.fromEntries(cols.map((c) => [c.column_name, String(c.column_default)]));
    expect(by.name).toContain("''");
    expect(by.description).toContain("''");
    expect(by.version).toBe('1');
    expect(by.updated_at).toContain('now()');
    expect(by.updated_by).toBe('null');
  });

  it('holds owner with every permission, support with the seeded list, and their names', async () => {
    const rows = await sql(
      `select key, name, permissions from staff.roles where key in ('owner', 'support')`,
    );
    const role = (key: string) => rows.find((r) => r.key === key);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(STAFF_PERMISSIONS));
    expect(sorted(role('support')?.permissions as string[])).toEqual(sorted(STAFF_ROLES.support));
    expect(role('owner')?.name).toBe('Owner');
    expect(role('support')?.name).toBe('Support');
  });

  it('can run twice and leaves an edit and a single staff.manage intact', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        await c.query(MIGRATION);
        await c.query(
          `update staff.roles set permissions = '{usage.read}', name = 'Help desk'
            where key = 'support'`,
        );
        await c.query(MIGRATION);
        return await c.query(
          `select key, name, permissions,
                  (select count(*) from unnest(permissions) p where p = 'staff.manage')::int
                    as manage
             from staff.roles where key in ('owner', 'support')`,
        );
      } finally {
        await c.query('rollback');
      }
    });
    const role = (key: string) => result.find((r) => r.key === key);
    expect(role('support')?.permissions).toEqual(['usage.read']);
    expect(role('support')?.name).toBe('Help desk');
    expect(role('owner')?.manage).toBe(1);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(STAFF_PERMISSIONS));
  });

  // The state the old seed left on a database made before this migration: `owner` with the eleven
  // names of that time and no display names. The committed rows of the test database already hold
  // `staff.manage` and their names, so only this case reaches the two updates of the file.
  it('gives an owner seeded before staff.manage that one name more, and names the unnamed rows', async () => {
    const eleven = STAFF_PERMISSIONS.filter((p) => p !== 'staff.manage');
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // First, as in the case above: its first statement takes the table's exclusive lock.
        await c.query(MIGRATION);
        const [support] = await c.query(
          `select permissions from staff.roles where key = 'support'`,
        );
        await c.query(
          `update staff.roles set permissions = $1::text[], name = '' where key = 'owner'`,
          [eleven],
        );
        await c.query(`update staff.roles set name = '' where key = 'support'`);
        await c.query(MIGRATION);
        const once = await c.query(
          `select key, name, permissions from staff.roles where key in ('owner', 'support')`,
        );
        await c.query(MIGRATION);
        const twice = await c.query(
          `select key, name, permissions from staff.roles where key in ('owner', 'support')`,
        );
        return { support: support?.permissions as string[], once, twice };
      } finally {
        await c.query('rollback');
      }
    });
    expect(eleven).toHaveLength(STAFF_PERMISSIONS.length - 1);
    for (const rows of [result.once, result.twice]) {
      const role = (key: string) => rows.find((r) => r.key === key);
      const owner = role('owner')?.permissions as string[];
      // Every name the row held stays, `staff.manage` is there once, nothing else is added.
      expect(sorted(owner)).toEqual(sorted(STAFF_PERMISSIONS));
      expect(owner.filter((p) => p === 'staff.manage')).toHaveLength(1);
      expect(role('owner')?.name).toBe('Owner');
      expect(role('support')?.name).toBe('Support');
      // `support` never gains `staff.manage`: its list is what it was.
      expect(role('support')?.permissions).toEqual(result.support);
      expect(role('support')?.permissions).not.toContain('staff.manage');
    }
  });
});

// Migration platform/1201: the names `main` added to `STAFF_PERMISSIONS` while roles became rows
// (`credits.*` of T11C, `jobs.*` of T02A) reach the rows of a database made before them.
const MIGRATION_1201 = readFileSync(
  new URL('../../migrations/platform/1201_staff_roles_main_permissions.sql', import.meta.url),
  'utf8',
);
const MAIN_NAMES = ['credits.read', 'credits.manage', 'jobs.read', 'jobs.manage'];

describe('staff.roles after the merge of main (migration 1201)', () => {
  it('gives owner the four names and support credits.read and jobs.read, once, keeping an edit', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // The rows as migration 1200 wrote them before the merge, `support` edited by staff.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 3 where key = 'owner'`,
          [STAFF_PERMISSIONS.filter((p) => !MAIN_NAMES.includes(p))],
        );
        await c.query(
          `update staff.roles set permissions = '{tenants.read,usage.read,jobs.read}', version = 5
            where key = 'support'`,
        );
        const read = () =>
          c.query(
            `select key, permissions, version from staff.roles where key in ('owner', 'support')`,
          );
        await c.query(MIGRATION_1201);
        const once = await read();
        await c.query(MIGRATION_1201);
        const twice = await read();
        return { once, twice };
      } finally {
        await c.query('rollback');
      }
    });
    for (const rows of [result.once, result.twice]) {
      const role = (key: string) => rows.find((r) => r.key === key);
      expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(STAFF_PERMISSIONS));
      expect(role('owner')?.version).toBe(4);
      // Only added: the edit stays, `credits.read` is added, `jobs.read` is not doubled.
      expect(sorted(role('support')?.permissions as string[])).toEqual(
        sorted(['tenants.read', 'usage.read', 'jobs.read', 'credits.read']),
      );
      expect(role('support')?.version).toBe(6);
      expect(role('support')?.permissions).not.toContain('credits.manage');
      expect(role('support')?.permissions).not.toContain('jobs.manage');
    }
  });

  it('leaves rows that hold the names already untouched', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        const read = () =>
          c.query(
            `select key, permissions, version, updated_at from staff.roles
              where key in ('owner', 'support') order by key`,
          );
        const before = await read();
        await c.query(MIGRATION_1201);
        return { before, after: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.after).toEqual(result.before);
  });
});
