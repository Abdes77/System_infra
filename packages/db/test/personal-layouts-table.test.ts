// How a user arranged the app (TUP1S05, migration 4710): `tenant.personal_layouts` as erp_client
// inside a tenant context, in every tenant database. What the product writes there is tested in
// packages/server/test/personal/layout-part.test.ts.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { localDbEnv } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { migrate } from '../src/migrate.ts';
import { ownRows, personalUser } from '../src/personal.ts';
import { UNEXPORTED_PERSONAL_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';

const TABLE = 'personal_layouts';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const NAV = 'navigation';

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

/** A layout whose menu begins with `id`. */
const first = (id: string) => ({ root: { order: [id], hidden: [] } });
const rowOf = (tenant: string, user: string, over: JsonObject = {}): JsonObject => ({
  ...{ tenant_id: tenant, user_id: user, target: NAV, layout: first('a') },
  ...over,
});
/** Inserts `row` and answers 1, or the SQLSTATE of the refusal. */
const put = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
const add = (target: DbTarget, tenant: string, rows: readonly JsonObject[]) =>
  inTenant(
    'client',
    target,
    tenant,
    async (c) => {
      const answers = [];
      for (const row of rows) answers.push(await put(c, row));
      return answers;
    },
    true,
  );
/** How many rows a statement changed, or its SQLSTATE. */
const hit = (c: SqlRunner, dml: string, params?: readonly unknown[]) =>
  countOrCode(c, `with x as (${dml} returning 1) select count(*)::int as n from x`, params);
const rowsOf = (target: DbTarget, tenant: string) =>
  inTenant('client', target, tenant, (c) =>
    c.query(
      `select user_id::text as "user", target, layout, previous, version
         from tenant.personal_layouts order by user_id, target`,
    ),
  );
/** A row of `rowsOf` as the database fills it in. */
const seen = (user: string, over: object = {}) => ({
  ...{ user, target: NAV, layout: first('a'), previous: null, version: 1 },
  ...over,
});

/** Runs `fn` for every tenant database, with two tenants and two users of its own. */
const each = async (
  fn: (at: { id: string; target: DbTarget; a: string; b: string; u: string; v: string }) => unknown,
) => {
  for (const { id, target } of tenantDatabases()) {
    const [u, v] = [newId(), newId()].sort() as [string, string];
    await fn({ id, target, a: tenantOf(), b: tenantOf(), u, v });
  }
};

describe('tenant.personal_layouts', () => {
  it('table 1: one row for a user and a target of a tenant', async () => {
    await each(async ({ id, target, a, b, u, v }) => {
      const page = newId();
      const rows = [rowOf(a, u), rowOf(a, u), rowOf(a, u, { target: page }), rowOf(a, v)];
      expect(await add(target, a, rows), id).toEqual([1, UNIQUE, 1, 1]);
      expect(await add(target, b, [rowOf(b, u)]), id).toEqual([1]);
      const keys = await withConn('migrator', target, (c) =>
        c.query<{ def: string }>(
          `select pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = 'tenant.personal_layouts'::regclass and contype in ('p', 'f', 'u')`,
        ),
      );
      expect(keys, id).toEqual([{ def: 'PRIMARY KEY (tenant_id, user_id, target)' }]);
    });
  });

  it('table 2: another tenant neither reads nor changes nor adds a row, by the one policy of protect', async () => {
    await each(async ({ id, target, a, b, u }) => {
      await add(target, a, [rowOf(a, u)]);
      expect(await rowsOf(target, b), id).toEqual([]);
      const reached = await inTenant('client', target, b, async (c) => [
        await hit(c, "update tenant.personal_layouts set layout = '{}'"),
        await hit(c, 'delete from tenant.personal_layouts'),
        await put(c, rowOf(a, newId())),
      ]);
      expect(reached, id).toEqual([0, 0, DENIED]);
      expect(await rowsOf(target, a), id).toEqual([seen(u)]);
      const { policies, table } = await withConn('migrator', target, async (c) => ({
        policies: await c.query(
          `select cmd::text, permissive::text, qual = with_check as same,
                  qual like '%tenant_id%app.tenant_id%' as by_tenant
             from pg_policies where schemaname = 'tenant' and tablename = 'personal_layouts'`,
        ),
        table: await c.query(
          `select relrowsecurity as on, relforcerowsecurity as forced from pg_class
            where oid = 'tenant.personal_layouts'::regclass`,
        ),
      }));
      expect(policies, id).toEqual([
        { cmd: 'ALL', permissive: 'PERMISSIVE', same: true, by_tenant: true },
      ]);
      expect(table, id).toEqual([{ on: true, forced: true }]);
    });
  });

  it('table 3: with no tenant set nothing is read, changed or added', async () => {
    await each(async ({ id, target, a, u }) => {
      await add(target, a, [rowOf(a, u)]);
      const reached = await inTenant('client', target, null, async (c) => [
        await countOrCode(c, 'select count(*)::int as n from tenant.personal_layouts'),
        await hit(c, "update tenant.personal_layouts set layout = '{}'"),
        await hit(c, 'delete from tenant.personal_layouts'),
        await put(c, rowOf(a, newId())),
      ]);
      expect(reached, id).toEqual([0, 0, 0, DENIED]);
      expect(await rowsOf(target, a), id).toEqual([seen(u)]);
    });
  });

  it('table 4: a statement with `ownRows` leaves the row of a colleague as it is', async () => {
    await each(async ({ id, target, a, u, v }) => {
      await add(target, a, [rowOf(a, u), rowOf(a, v)]);
      const own = ownRows(TABLE, personalUser(a, u));
      const params = [...own.params];
      const changed = await inTenant(
        'client',
        target,
        a,
        (c) =>
          hit(
            c,
            `update tenant.personal_layouts set previous = layout, layout = '{}', version = 2
              where ${own.text}`,
            params,
          ),
        true,
      );
      expect(changed, id).toBe(1);
      const after = seen(u, { layout: {}, previous: first('a'), version: 2 });
      expect(await rowsOf(target, a), id).toEqual([after, seen(v)]);
      const gone = await inTenant(
        'client',
        target,
        a,
        (c) => hit(c, `delete from tenant.personal_layouts where ${own.text}`, params),
        true,
      );
      expect(gone, id).toBe(1);
      expect(await rowsOf(target, a), id).toEqual([seen(v)]);
    });
  });

  it('table 5: version 1, nothing before it and the time of now; a layout, a user and a target are never null', async () => {
    await each(async ({ id, target, a, u }) => {
      const nulls = ['user_id', 'target', 'layout', 'version', 'updated_at'];
      const rows = nulls.map((column) => rowOf(a, newId(), { [column]: null }));
      expect(await add(target, a, [rowOf(a, u), ...rows]), id).toEqual([
        1,
        ...nulls.map(() => NOT_NULL),
      ]);
      expect(await rowsOf(target, a), id).toEqual([seen(u)]);
      const [age] = await inTenant('client', target, a, (c) =>
        c.query<{ s: number }>(
          `select abs(extract(epoch from now() - updated_at))::int as s
             from tenant.personal_layouts`,
        ),
      );
      expect(age?.s, id).toBeLessThan(60);
      // Whoever gets the workspace's archive is not told how somebody arranged their app.
      expect(UNEXPORTED_PERSONAL_TABLES).toContain(TABLE);
    });
  });

  it('table 6: the migrations run twice more and change nothing', async () => {
    const catalog = async () => {
      const all: unknown[] = [];
      for (const { target } of tenantDatabases()) {
        all.push(
          await withConn('migrator', target, async (c) => [
            await c.query(
              `select column_name::text, data_type::text, is_nullable::text, column_default::text
                 from information_schema.columns
                where table_schema = 'tenant' and table_name = 'personal_layouts'
                order by ordinal_position`,
            ),
            await c.query(
              `select 'tenant.personal_layouts'::regclass::oid::int as oid,
                      array(select polname::text from pg_policy
                             where polrelid = 'tenant.personal_layouts'::regclass) as policies`,
            ),
          ]),
        );
      }
      return all;
    };
    const before = await catalog();
    for (const run of ['first', 'second']) {
      const env = localDbEnv('test');
      const { applied } = await migrate({ env, generated: 'skip', log: () => {} });
      expect(applied, run).toEqual([]);
    }
    expect(await catalog()).toEqual(before);
    expect(before[0]).toMatchObject([
      ['tenant_id', 'user_id', 'target', 'layout', 'previous', 'version', 'updated_at'].map(
        (column_name) => ({ column_name }),
      ),
      [{ policies: [expect.any(String)] }],
    ]);
  });
});
