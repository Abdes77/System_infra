// Migration platform/4314 (track TAB2): `platform.deleted_signups`, when the people of deleted
// signups signed up. It holds a time and a number and nothing that names anybody; staff processes
// alone reach it, and change no time. What is written and read there is tested in
// packages/server-admin/test/experiments/baseline.test.ts and test/revenue/{deletion,daily}.test.ts.
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, Row } from '../src/contract.ts';
import { deletedSignups } from '../src/schema/platform.ts';
import { withConn } from '../src/testing.ts';

const DENIED = '42501';
/** A time no signup has. */
const AT = '1971-03-04T05:06:07.123456Z';

/** Runs the statements in one transaction that is rolled back; answers the last one's rows, or its error code. */
const attempt = (role: DbRole, ...texts: string[]): Promise<Row[] | string> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      let rows: Row[] = [];
      for (const text of texts) rows = await c.query(text);
      return rows;
    } catch (error) {
      return String((error as { code?: string }).code);
    } finally {
      await c.query('rollback');
    }
  });
const INSERT = `insert into platform.deleted_signups (signed_up_at, people) values ('${AT}', 1)`;
const ADD = `${INSERT} on conflict (signed_up_at) do update set people = deleted_signups.people + 1`;

describe('platform.deleted_signups', () => {
  it('erp_client and the other roles have no right on it, of a column neither', async () => {
    for (const text of [
      'select 1 from platform.deleted_signups',
      INSERT,
      'update platform.deleted_signups set people = 0',
      'delete from platform.deleted_signups',
    ]) {
      expect(await attempt('client', text), text).toBe(DENIED);
    }
    const holders = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select r.rolname::text as role
           from pg_roles r
          where r.rolname like 'erp\\_%' and not r.rolsuper
            and (has_any_column_privilege(r.oid, 'platform.deleted_signups', 'select, insert, update, references')
                 or has_table_privilege(r.oid, 'platform.deleted_signups', 'delete, truncate, trigger'))
          order by 1`,
      ),
    );
    expect(holders).toEqual([{ role: 'erp_admin' }, { role: 'erp_migrator' }]);
  });

  it('erp_admin adds, counts up, reads and deletes, and moves no time', async () => {
    const read = `select people from platform.deleted_signups where signed_up_at = '${AT}'`;
    expect(await attempt('admin', ADD, ADD, read)).toEqual([{ people: 2 }]);
    const remove = `delete from platform.deleted_signups where signed_up_at = '${AT}'`;
    expect(await attempt('admin', ADD, remove, read)).toEqual([]);
    expect(await attempt('admin', 'update platform.deleted_signups set signed_up_at = now()')).toBe(
      DENIED,
    );
    expect(await attempt('admin', 'truncate platform.deleted_signups')).toBe(DENIED);
  });

  it('refuses fewer than no people', async () => {
    expect(await attempt('admin', INSERT.replace(', 1)', ', -1)'))).toBe('23514');
    expect(await attempt('admin', INSERT.replace(', 1)', ', 0)'))).toEqual([]);
  });

  it('is what the Drizzle definition says: a time, a number, and no reference', async () => {
    const t = getTableConfig(deletedSignups);
    const [columns, constraints] = await withConn('migrator', 'platform', async (c) => [
      await c.query(
        `select attname::text as name, format_type(atttypid, atttypmod) as type, attnotnull as needed
           from pg_attribute
          where attrelid = 'platform.deleted_signups'::regclass and attnum > 0 and not attisdropped
          order by attnum`,
      ),
      await c.query(
        `select contype::text as type, pg_get_constraintdef(oid) as def from pg_constraint
          where conrelid = 'platform.deleted_signups'::regclass order by 1`,
      ),
    ]);
    expect(
      t.columns.map((c) => ({ name: c.name, type: c.getSQLType(), needed: c.notNull })),
    ).toEqual(columns);
    expect(columns).toEqual([
      { name: 'signed_up_at', type: 'timestamp with time zone', needed: true },
      { name: 'people', type: 'integer', needed: true },
    ]);
    expect(constraints).toEqual([
      { type: 'c', def: 'CHECK ((people >= 0))' },
      { type: 'p', def: 'PRIMARY KEY (signed_up_at)' },
    ]);
    expect(t.columns.filter((c) => c.primary).map((c) => c.name)).toEqual(['signed_up_at']);
    expect(t.foreignKeys).toEqual([]);
    const dialect = new PgDialect();
    expect(t.checks.map((x) => dialect.sqlToQuery(x.value).sql)).toEqual([
      '"platform"."deleted_signups"."people" >= 0',
    ]);
  });
});
