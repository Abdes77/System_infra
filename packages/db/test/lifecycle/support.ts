// Shared by the tests of the batch deletion (T11FS01; docs/design/part-11.md 2.10): the tables of
// schema `tenant` with their primary keys and the foreign keys between them, read from the
// catalog; rows planted from the factories of packages/db/test/tenant-rows.ts; and, per tenant,
// the rows of every table counted or fingerprinted (primary key, `xmin`, `md5(row::text)`) in one
// statement. Rows are planted and read as the migrator with the tenant set: the forced policy
// binds it too.
import type { DbTarget, SqlRunner } from '../../src/contract.ts';
import { localDbEnv } from '../../src/env.ts';
import { withConn } from '../../src/testing.ts';
import { insertSql, inTenant } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

export interface TenantTable {
  name: string;
  /** The primary key's columns in key order. */
  key: string[];
}

const TABLES = `
  select c.relname::text as name,
         array(select a.attname::text
                 from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
                 join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                where i.indrelid = c.oid and i.indisprimary order by k.pos) as key
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;

/** Every table of schema `tenant` (no part), by name. */
export async function tenantTables(target: DbTarget): Promise<TenantTable[]> {
  const rows = await withConn('migrator', target, (c) =>
    c.query<{ name: string; key: string[] }>(TABLES),
  );
  return rows.map((r) => ({ name: r.name, key: r.key }));
}

/** [holder, target] of every foreign key between two different tables of schema `tenant`. */
export async function tenantForeignKeys(
  target: DbTarget,
  conn?: SqlRunner,
): Promise<[string, string][]> {
  const text = `
    select h.relname::text as holder, r.relname::text as target
      from pg_constraint k
      join pg_class h on h.oid = k.conrelid join pg_namespace hn on hn.oid = h.relnamespace
      join pg_class r on r.oid = k.confrelid join pg_namespace rn on rn.oid = r.relnamespace
     where k.contype = 'f' and hn.nspname = 'tenant' and rn.nspname = 'tenant'
       and not h.relispartition and not r.relispartition and h.oid <> r.oid
     order by 1, 2`;
  const read = (c: SqlRunner) => c.query<{ holder: string; target: string }>(text);
  const rows = conn ? await read(conn) : await withConn('migrator', target, read);
  return rows.map((r) => [r.holder, r.target]);
}

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;

/**
 * Plants `times` rows (with their parents) of every table that has a factory for `tenantId`, in
 * one committed transaction. A row a table keeps once per tenant (a second one breaks a unique
 * key) is planted once. Answers the tables planted.
 */
export async function plantEveryTable(
  target: DbTarget,
  tenantId: string,
  times = 1,
): Promise<string[]> {
  const planted: string[] = [];
  await inTenant(
    'migrator',
    target,
    tenantId,
    async (c) => {
      const tables = new Set((await c.query<{ name: string }>(TABLES)).map((r) => r.name));
      for (const [table, factory] of Object.entries(tenantRows)) {
        if (!tables.has(table)) continue;
        for (let i = 0; i < times; i++) {
          const made = factory(tenantId);
          await c.query('savepoint plant');
          try {
            for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
              const { text, params } = insertSql(p.table, p.row);
              await c.query(text, params);
            }
            await c.query('release savepoint plant');
          } catch (error) {
            if ((error as { code?: string }).code !== '23505' || i === 0) throw error;
            await c.query('rollback to savepoint plant');
          }
        }
        planted.push(table);
      }
    },
    true,
  );
  return planted;
}

/** The rows of `tenantId` in each table, in one statement. */
export async function rowCounts(
  target: DbTarget,
  tenantId: string,
  tables: readonly string[],
): Promise<Record<string, number>> {
  if (tables.length === 0) return {};
  const text = tables
    .map(
      (t) =>
        `select ${literal(t)} as t, count(*)::int as n from "tenant".${ident(t)} where tenant_id = $1::uuid`,
    )
    .join(' union all ');
  const rows = await inTenant('migrator', target, tenantId, (c) =>
    c.query<{ t: string; n: number }>(text, [tenantId]),
  );
  return Object.fromEntries(rows.map((r) => [r.t, Number(r.n)]));
}

/**
 * Every row of `tenantId` in each table as `<table> <key> <xmin> <md5 of the row>`, sorted: two
 * equal fingerprints mean no row was added, removed, changed or written again.
 */
export async function fingerprint(
  target: DbTarget,
  tenantId: string,
  tables: readonly TenantTable[],
): Promise<string[]> {
  if (tables.length === 0) return [];
  const text = tables
    .map(
      ({ name, key }) =>
        `select ${literal(name)} || ' ' || row(${key.map((k) => `t.${ident(k)}`).join(', ')})::text
                || ' ' || t.xmin::text || ' ' || md5(t::text) as line
           from "tenant".${ident(name)} t where t.tenant_id = $1::uuid`,
    )
    .join(' union all ');
  const rows = await inTenant('migrator', target, tenantId, (c) =>
    c.query<{ line: string }>(text, [tenantId]),
  );
  return rows.map((r) => r.line).sort();
}

/**
 * The URL variables of a process that may reach the scratch database of `env` (`ScratchDb.env`) and
 * no other: those of `env`, the dispatch role's on the same database, and every other database URL
 * of the process emptied.
 */
export function onlyDatabaseEnv(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of Object.keys(process.env)) {
    if (/_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name)) out[name] = '';
  }
  const dispatch = new URL(localDbEnv('test').DISPATCH_TENANT_DATABASE_URL as string);
  dispatch.pathname = new URL(env.ADMIN_TENANT_DATABASE_URL as string).pathname;
  return { ...out, ...env, DISPATCH_TENANT_DATABASE_URL: dispatch.toString() };
}
