// The two homes of a test and what belongs to it: schema `platform`, and schema `tenant` in every
// tenant database of the run. What the tests of those tables share: rows written as JSON with their
// SQLSTATE as the answer, the checks of a table, and its shape in the catalog.
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { expect } from 'vitest';
import type { DbRole, DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { tenantDatabases, withConn } from '../src/testing.ts';
import { inTenant } from './contract/support.ts';

export interface Home<T extends string = string> {
  name: string;
  schema: 'platform' | 'tenant';
  target: DbTarget;
  /** The roles a program of the app signs in as. */
  apps: DbRole[];
  tables: readonly T[];
}

/** Every home; `shared` tables are in all of them, `platformOnly` in schema `platform` alone. */
export function homesOf<T extends string>(
  shared: readonly T[],
  platformOnly: readonly T[],
): Home<T>[] {
  return [
    {
      name: 'platform',
      schema: 'platform',
      target: 'platform',
      apps: ['admin'],
      tables: [...shared, ...platformOnly],
    },
    ...tenantDatabases().map(
      ({ id, target }): Home<T> => ({
        name: `tenant database ${id}`,
        schema: 'tenant',
        target,
        apps: ['client', 'admin'],
        tables: shared,
      }),
    ),
  ];
}

/** `<SQLSTATE> <constraint>` of an error of the database. */
export function codeOf(e: unknown): string {
  const { code, constraint_name } = e as { code?: string; constraint_name?: string };
  return `${code ?? String(e)} ${constraint_name ?? ''}`.trim();
}

/** Runs one statement in a savepoint: the rows it reached, or `<SQLSTATE> <constraint>`. */
export async function attempt(
  c: SqlRunner,
  text: string,
  params: readonly unknown[],
): Promise<number | string> {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(`with x as (${text} returning 1) select count(*)::int as n from x`, [
      ...params,
    ]);
    await c.query('release savepoint attempt');
    return Number(rows[0]?.n);
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return codeOf(e);
  }
}

// `::text::jsonb`: the parameter is the JSON text, whatever a client does with a jsonb parameter.
export const columnsOf = (row: JsonObject) => Object.keys(row).map((k) => `"${k}"`);
/** The statement that inserts `row`, its values in one parameter. */
export function insertText(home: Home, table: string, row: JsonObject): string {
  const cols = columnsOf(row).join(', ');
  return `insert into ${home.schema}.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb)`;
}
export const insert = (c: SqlRunner, home: Home, table: string, row: JsonObject) =>
  attempt(c, insertText(home, table, row), [JSON.stringify(row)]);
/** Sets `change` on the row with this id. */
export const update = (c: SqlRunner, home: Home, table: string, id: unknown, change: JsonObject) =>
  attempt(
    c,
    `update ${home.schema}.${table} t
        set ${columnsOf(change)
          .map((k) => `${k} = r.${k}`)
          .join(', ')}
       from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb) r where t.id = $2::uuid`,
    [JSON.stringify(change), id],
  );

/** One transaction as `role` with the tenant set (platform tables do not look at it), rolled back. */
export const inHome = <T>(
  home: Home,
  role: DbRole,
  tenant: string,
  fn: (c: SqlRunner) => Promise<T>,
) => inTenant(role, home.target, tenant, fn);
export const appOf = (home: Home): DbRole => home.apps[0] ?? 'client';

/** The checks of a table with their conditions, from the catalog. */
export const checksOf = (c: SqlRunner, home: Home, table: string) =>
  c.query<{ name: string; expr: string }>(
    `select o.conname::text as name, pg_get_expr(o.conbin, o.conrelid) as expr
       from pg_constraint o
      where o.conrelid = $1::regclass and o.contype = 'c' order by 1`,
    [`${home.schema}.${table}`],
  );
/** The names of the `checks` that `row` breaks, all of them: an insert names only the first. */
export async function brokenOf(
  c: SqlRunner,
  home: Home,
  table: string,
  checks: readonly { name: string; expr: string }[],
  row: JsonObject,
): Promise<string | undefined> {
  const broken = checks.map((x) => `case when (${x.expr}) is false then '${x.name}' end`);
  const [found] = await c.query<{ broken: string }>(
    `select array_to_string(array[${broken.join(', ')}], ',') as broken
       from jsonb_populate_record(null::${home.schema}.${table}, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
  return found?.broken;
}

/** Columns, constraints, indexes and triggers of the tables of a home, from the catalog. */
export const shapeOf = (home: Home) =>
  withConn('migrator', home.target, async (c) => {
    const like = [home.schema, [...home.tables]];
    const columns = await c.query<{ t: string; name: string; def: string; opt: boolean }>(
      `select c.relname::text as t, a.attname::text as name, not a.attnotnull as opt,
              concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                        case when a.attnotnull then 'not null' end,
                        pg_get_expr(d.adbin, d.adrelid)) as def
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_namespace n on n.oid = c.relnamespace
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where n.nspname = $1 and c.relname = any($2::text[]) and a.attnum > 0
        order by c.relname, a.attnum`,
      like,
    );
    const constraints = await c.query<{ t: string; kind: string; name: string; def: string }>(
      `select c.relname::text as t, o.contype::text as kind, o.conname::text as name,
              pg_get_constraintdef(o.oid) as def
         from pg_constraint o
         join pg_class c on c.oid = o.conrelid
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = $1 and c.relname = any($2::text[]) order by 1, 3`,
      like,
    );
    const indexes = await c.query<{ name: string; def: string }>(
      `select indexname::text as name, indexdef::text as def from pg_indexes
        where schemaname = $1 and tablename = any($2::text[]) order by 1`,
      like,
    );
    const guards = await c.query<{ t: string; name: string; src: string; def: string }>(
      `select c.relname::text as t, g.tgname::text as name, p.prosrc as src,
              pg_get_triggerdef(g.oid) as def
         from pg_trigger g
         join pg_class c on c.oid = g.tgrelid
         join pg_namespace n on n.oid = c.relnamespace
         join pg_proc p on p.oid = g.tgfoid
        where n.nspname = $1 and c.relname = any($2::text[]) and not g.tgisinternal order by 1, 2`,
      like,
    );
    return { columns, constraints, indexes, guards };
  });

const VERBS = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'];
/** What erp_client and erp_admin hold on each table of a home, as `select,insert`. */
export const rightsOf = (home: Home) =>
  withConn('migrator', home.target, (c) =>
    c.query<{ t: string; role: string; verbs: string }>(
      `select t, r as role,
              coalesce((select string_agg(v, ',' order by array_position($4::text[], v))
                 from unnest($4::text[]) v
                where has_table_privilege(r, format('%I.%I', $1::text, t), v)), '') as verbs
         from unnest($2::text[]) t, unnest($3::text[]) r`,
      [home.schema, [...home.tables], ['erp_client', 'erp_admin'], VERBS],
    ),
  );

/** Expects the tables of `home` to be what the Drizzle definitions of `schema` say. */
export async function expectDefined(home: Home, schema: Record<string, unknown>): Promise<void> {
  const { columns, constraints } = await shapeOf(home);
  const defined = Object.values(schema)
    .filter((t): t is PgTable => is(t, PgTable))
    .map((t) => getTableConfig(t))
    .filter((t) => home.tables.includes(t.name));
  expect(defined.map((t) => t.name).sort()).toEqual([...home.tables].sort());
  for (const t of defined) {
    const real = columns.filter((x) => x.t === t.name);
    expect(
      t.columns.map((x) => [x.name, x.notNull, x.getSQLType()]),
      t.name,
    ).toEqual(real.map((x) => [x.name, !x.opt, x.def.replace(/ not null.*$/, '')]));
    expect(
      t.columns.filter((x) => x.default !== undefined).map((x) => x.name),
      `${t.name}: defaults`,
    ).toEqual(real.filter((x) => / not null ./.test(x.def)).map((x) => x.name));
    expect(t.checks.map((x) => x.name).sort(), `${t.name}: checks`).toEqual(
      constraints.filter((o) => o.t === t.name && o.kind === 'c').map((o) => o.name),
    );
  }
}
