// Shared by the tests of the tables of own fields and own values (TUP2S02, migrations 4720, 4721).
import { afterAll } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { insertSql, inTenant } from './contract/support.ts';

export interface At {
  id: string;
  target: DbTarget;
  /** Two tenants and two users of this case alone. */
  a: string;
  b: string;
  u: string;
  v: string;
}

const made: string[] = [];
afterAll(async () => {
  for (const id of made) await purgeTenant(id);
});

/** Runs `fn` for every tenant database, with tenants of its own, purged at the end of the file. */
export async function each(fn: (at: At) => Promise<void>): Promise<void> {
  for (const { id, target } of tenantDatabases()) {
    const [a, b] = [newTenantId(), newTenantId()];
    made.push(a, b);
    await fn({ id, target, a, b, u: newId(), v: newId() });
  }
}

/** Inserts `row`: `ok`, or the name of the constraint that refused it (else its SQLSTATE). */
export async function put(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint put');
  try {
    await c.query(text, params);
    await c.query('release savepoint put');
    return 'ok';
  } catch (error) {
    await c.query('rollback to savepoint put');
    const { constraint_name: name, code } = error as { constraint_name?: string; code?: string };
    return name || code || String(error);
  }
}

/** What the catalog says of `tenant.<table>`. */
export function catalogOf(target: DbTarget, table: string) {
  const oid = `tenant.${table}`;
  return withConn('migrator', target, async (c) => {
    const columns = await c.query<{ name: string; is: string }>(
      `select a.attname::text as name,
              concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                case when a.attnotnull then 'not null' end,
                'default ' || pg_get_expr(d.adbin, d.adrelid)) as is
         from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`,
      [oid],
    );
    const indexes = await c.query<{ name: string; def: string }>(
      `select indexname::text as name, indexdef::text as def from pg_indexes
        where schemaname = 'tenant' and tablename = $1`,
      [table],
    );
    const constraints = await c.query<{ name: string; type: string; def: string }>(
      `select conname::text as name, contype::text as type, pg_get_constraintdef(oid) as def
         from pg_constraint where $1::regclass in (conrelid, confrelid) order by conname`,
      [oid],
    );
    const triggers = await c.query(
      'select tgname::text from pg_trigger where tgrelid = $1::regclass',
      [oid],
    );
    const policies = await c.query(
      `select cmd::text, permissive::text, qual = with_check as same,
              qual like '%tenant_id%app.tenant_id%' as by_tenant
         from pg_policies where schemaname = 'tenant' and tablename = $1`,
      [table],
    );
    const security = await c.query(
      `select relrowsecurity as on, relforcerowsecurity as forced from pg_class
        where oid = $1::regclass`,
      [oid],
    );
    return {
      columns: Object.fromEntries(columns.map((x) => [x.name, x.is])),
      indexes: Object.fromEntries(indexes.map((x) => [x.name, x.def.replace(/^.* USING /, '')])),
      constraints,
      triggers,
      policies,
      security,
    };
  });
}

/** The one policy of `tenant_fn.protect`, as `catalogOf` answers it. */
export const PROTECTED = {
  policies: [{ cmd: 'ALL', permissive: 'PERMISSIVE', same: true, by_tenant: true }],
  security: [{ on: true, forced: true }],
};

/** The indexes a statement of erp_client in `tenant` is answered by, sequential reading aside. */
export function indexesUsed(
  target: DbTarget,
  tenant: string,
  text: string,
  params: readonly unknown[],
): Promise<string[]> {
  return inTenant('client', target, tenant, async (c) => {
    await c.query('set local enable_seqscan = off');
    const [row] = await c.query<{ 'QUERY PLAN': unknown }>(`explain (format json) ${text}`, params);
    const plan = JSON.stringify(row?.['QUERY PLAN']);
    return [...plan.matchAll(/"Index Name":"([^"]+)"/g)].map((m) => m[1] as string);
  });
}
