// The pages users made for themselves (TUP3S02, migration 4730): `tenant.personal_pages` as
// erp_client inside a tenant context, in every tenant database. What reads and writes it in the
// product is tested in `packages/server/test/personal/pages-part.test.ts`.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { ownRows, personalUser } from '../src/personal.ts';
import { TENANT_TABLES, UNEXPORTED_PERSONAL_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'personal_pages';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const CHECK = '23514';

const made: string[] = [];
/** A tenant of one case, purged at the end. */
const tenantOf = (): string => {
  const id = newTenantId();
  made.push(id);
  return id;
};
afterAll(async () => {
  for (const id of made) await purgeTenant(id);
});

/** A page of the factory, with `over` in it. */
const page = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[TABLE]?.(tenant).row as JsonObject),
  ...over,
});
/** Inserts `row` and answers 1, or the SQLSTATE of the refusal. */
const put = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** What each of `rows` is answered, in one transaction of `tenant`. */
const answers = (target: DbTarget, tenant: string, rows: readonly JsonObject[], commit = false) =>
  inTenant(
    'client',
    target,
    tenant,
    async (c) => {
      const out: (number | string)[] = [];
      for (const row of rows) out.push(await put(c, row));
      return out;
    },
    commit,
  );

const each = async (
  fn: (at: { id: string; target: DbTarget; a: string; b: string }) => unknown,
) => {
  for (const { id, target } of tenantDatabases()) {
    await fn({ id, target, a: tenantOf(), b: tenantOf() });
  }
};

describe('tenant.personal_pages', () => {
  it('personal_pages columns: their types, which may be null, and their defaults', async () => {
    await each(async ({ id, target }) => {
      const columns = await withConn('migrator', target, (c) =>
        c.query<{ line: string }>(
          `select concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod),
                            case when a.attnotnull then 'not null' end,
                            pg_get_expr(d.adbin, d.adrelid)) as line
             from pg_attribute a
             left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
            where a.attrelid = 'tenant.personal_pages'::regclass and a.attnum > 0
              and not a.attisdropped
            order by a.attnum`,
        ),
      );
      expect(
        columns.map(({ line }) => line),
        id,
      ).toEqual([
        'tenant_id uuid not null',
        'id uuid not null',
        'user_id uuid not null',
        'title text not null',
        'screen jsonb not null',
        'position integer not null',
        'version integer not null 1',
        'command_id uuid not null',
        'created_at timestamp with time zone not null now()',
        'updated_at timestamp with time zone not null now()',
      ]);
    });
  });

  it('personal_pages required: every column without a default refuses null', async () => {
    await each(async ({ id, target, a }) => {
      const required = ['user_id', 'title', 'screen', 'position', 'command_id'];
      const rows = required.map((column) => page(a, { [column]: null }));
      expect(await answers(target, a, rows), id).toEqual(required.map(() => NOT_NULL));
    });
  });

  it('personal_pages key and unique: an id once a tenant, a command once a user', async () => {
    await each(async ({ id, target, a, b }) => {
      const [user, other] = [newId(), newId()];
      const first = page(a, { user_id: user });
      const command = { command_id: first.command_id as string };
      const rows = [
        first,
        // The same id, of another user and command.
        page(a, { id: first.id as string }),
        // The same command: refused for the user, free for a colleague.
        page(a, { ...command, user_id: user }),
        page(a, { ...command, user_id: other }),
      ];
      expect(await answers(target, a, rows, true), id).toEqual([1, UNIQUE, UNIQUE, 1]);
      expect(await answers(target, b, [{ ...first, tenant_id: b }], true), id).toEqual([1]);
    });
  });

  it('personal_pages indexes: these three, no foreign key, no trigger, and the menu is read by its own', async () => {
    await each(async ({ id, target, a }) => {
      const { indexes, fks, triggers } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'personal_pages'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.personal_pages'::regclass in (conrelid, confrelid)`,
        ),
        triggers: await c.query(
          `select tgname::text from pg_trigger where tgrelid = 'tenant.personal_pages'::regclass`,
        ),
      }));
      expect(
        Object.fromEntries(
          indexes.map((r) => [r.name, r.def.replace(/^CREATE (UNIQUE )?.* USING /, '$1')]),
        ),
        id,
      ).toEqual({
        personal_pages_pkey: 'UNIQUE btree (tenant_id, id)',
        personal_pages_command_idx: 'UNIQUE btree (tenant_id, user_id, command_id)',
        personal_pages_user_idx: 'btree (tenant_id, user_id, "position")',
      });
      expect([fks, triggers], id).toEqual([[], []]);

      const own = ownRows(TABLE, personalUser(a, newId()));
      const plan = await inTenant('client', target, a, async (c) => {
        // The test's table is nearly empty, where any plan costs the same. Without a whole read and a
        // whole sort only an index that gives the order of the menu is left.
        await c.query('set local enable_seqscan = off');
        await c.query('set local enable_sort = off');
        return c.query(
          `explain select id, title, position from tenant.personal_pages
            where ${own.text} order by position, id`,
          [...own.params],
        );
      });
      expect(JSON.stringify(plan), id).toContain('personal_pages_user_idx');
    });
  });

  it('personal_pages protection: the one policy of protect, row security on and forced', async () => {
    await each(async ({ id, target }) => {
      const { policies, table } = await withConn('migrator', target, async (c) => ({
        policies: await c.query(
          `select cmd::text, permissive::text, qual = with_check as same,
                  qual like '%tenant_id%app.tenant_id%' as by_tenant
             from pg_policies where schemaname = 'tenant' and tablename = 'personal_pages'`,
        ),
        table: await c.query(
          `select relrowsecurity as on, relforcerowsecurity as forced from pg_class
            where oid = 'tenant.personal_pages'::regclass`,
        ),
      }));
      expect(policies, id).toEqual([
        { cmd: 'ALL', permissive: 'PERMISSIVE', same: true, by_tenant: true },
      ]);
      expect(table, id).toEqual([{ on: true, forced: true }]);
    });
  });

  it('personal_pages of another tenant: not read, changed, deleted or added to', async () => {
    await each(async ({ id, target, a, b }) => {
      expect(await answers(target, a, [page(a)], true), id).toEqual([1]);
      const n = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;
      const reach = (tenant: string) =>
        inTenant('client', target, tenant, async (c) => [
          await countOrCode(c, 'select count(*)::int as n from tenant.personal_pages'),
          await countOrCode(c, n(`update tenant.personal_pages set title = 'theirs'`)),
          await countOrCode(c, n('delete from tenant.personal_pages')),
          await put(c, page(a)),
        ]);
      expect(await reach(b), id).toEqual([0, 0, 0, DENIED]);
      // The control: the tenant itself reaches it.
      expect(await reach(a), id).toEqual([1, 1, 1, 1]);
    });
  });

  it('personal_pages title: 1 to 120 characters', async () => {
    await each(async ({ id, target, a }) => {
      // Characters, not bytes: the letter has two.
      const rows = ['', 'x', 'å'.repeat(120), 'å'.repeat(121)].map((title) => page(a, { title }));
      expect(await answers(target, a, rows), id).toEqual([CHECK, 1, 1, CHECK]);
    });
  });

  it('personal_pages position: 0 and above', async () => {
    await each(async ({ id, target, a }) => {
      const rows = [-1, 0, 1].map((position) => page(a, { position }));
      expect(await answers(target, a, rows), id).toEqual([CHECK, 1, 1]);
    });
  });

  it('personal_pages screen: at most 65,536 bytes as the database writes it', async () => {
    await each(async ({ id, target, a }) => {
      // `{"t": "…"}` is nine bytes around the text, and the letter has two.
      const of = (letters: string) => page(a, { screen: { t: letters } });
      const rows = ['x', 'xx'].map((end) => of(`${'å'.repeat((65_536 - 9 - 1) / 2)}${end}`));
      expect(await answers(target, a, rows), id).toEqual([1, CHECK]);
      const names = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where contype = 'c' and conrelid = 'tenant.personal_pages'::regclass order by 1`,
        ),
      );
      expect(
        names.map(({ name }) => name),
        id,
      ).toEqual([
        'personal_pages_position_check',
        'personal_pages_screen_size',
        'personal_pages_title_len',
      ]);
    });
  });

  it('personal_pages lists: it goes back with a restore and is in no export', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'restore' });
    expect(UNEXPORTED_PERSONAL_TABLES).toContain(TABLE);
  });
});
