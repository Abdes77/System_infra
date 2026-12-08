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
});
