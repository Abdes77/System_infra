// Two databases for a test of the copy engine: `copyPair(name)`, called once at the top level of a
// test file, makes a source and a target from the run's scratch template before the file's tests
// and drops both after them. The grants the engine needs belong to the whole cluster and come from
// `pnpm db:setup`: no test changes one.
import type postgres from 'postgres';
import { beforeAll, expect } from 'vitest';
import type { Row, SqlRunner } from '../../src/contract.ts';
import type { Throttle } from '../../src/copy/bulk.ts';
import { readHorizon } from '../../src/copy/catchup.ts';
import { MOVE_POLICIES, type TableName } from '../../src/copy/policies.ts';
import { type CopySide, readTenant, writeTenant } from '../../src/copy/session.ts';
import { quoteIdent } from '../../src/migrate.ts';
import { pollUntil } from '../../src/testing.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from '../dated/scratch.ts';
import { tenantRows } from '../tenant-rows.ts';

const LANES = 4;

/** One dedicated connection as a lane. A JSON value travels as text: `$1::text::jsonb`. */
function laneOn(sql: postgres.Sql): SqlRunner {
  return {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
}

export interface TestSide extends CopySide {
  readonly db: ScratchDb;
  /** The first of its four lanes, each a connection of `erp_migrator`. */
  readonly lane: SqlRunner;
  /** The same database with one new lane of another role. */
  as(role: ScratchRole): CopySide;
}

/** Filled before the first test of the file. */
export interface CopyPair {
  source: TestSide;
  target: TestSide;
}

/** The databases `source` and `target` of one test file; `name`: lower-case letters and digits. */
export function copyPair(name: string): CopyPair {
  const scratch = scratchDatabases(`erp_ts6d_${name}_`);
  const pair = {} as CopyPair;
  const side = async (databaseId: string): Promise<TestSide> => {
    const db = await scratch.createMigrated();
    const lanes = Array.from({ length: LANES }, () => laneOn(db.connect('migrator')));
    return {
      databaseId,
      lanes,
      db,
      lane: lanes[0] as SqlRunner,
      as: (role) => ({ databaseId, lanes: [laneOn(db.connect(role))] }),
    };
  };
  beforeAll(async () => {
    pair.source = await side('source');
    pair.target = await side('target');
  }, SCRATCH_TIMEOUT_MS);
  return pair;
}

/**
 * The side with a catalog that is read once, for a case that starts a copy or a round again and
 * again; with `tables`, that catalog has only those.
 */
export function withOneCatalog(side: CopySide, tables?: readonly TableName[]): CopySide {
  let catalog: Promise<Row[]> | undefined;
  const lanes = side.lanes.map(
    (lane): SqlRunner => ({
      query(text, params) {
        if (!text.includes('"uniqueIndexes"')) return lane.query(text, params);
        catalog ??= lane
          .query<{ name: TableName }>(text, params)
          .then((all) => all.filter(({ name }) => !tables || tables.includes(name)));
        return catalog as never;
      },
    }),
  );
  return { ...side, lanes };
}

/** Gives a tenant its platform row in the side's database, so that `tenantDbFor` finds it there. */
export function registerTenant(side: TestSide, tenantId: string): void {
  side.db.psql(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict do nothing;
     insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select '${tenantId}', 'Test', 't${tenantId.replaceAll('-', '').slice(-14)}', region, id, 'testing'
         from platform.databases where id = 'main'`,
  );
}

/** The migrator's URL of a side, as the replay of generated migrations takes it. */
export const migratorUrl = (side: TestSide): string =>
  side.db.env.MIGRATOR_TENANT_DATABASE_URL as string;

/** The side, with the text of every statement its lanes run added to `texts`. */
export const recording = (side: CopySide, texts: string[]): CopySide => ({
  ...side,
  lanes: side.lanes.map(
    (lane): SqlRunner => ({
      query(text, params) {
        texts.push(text);
        return lane.query(text, params);
      },
    }),
  ),
});

/**
 * Resolves once every transaction that has a number now has ended, so a round names all that was
 * committed before the call. The horizon belongs to the whole cluster: another test file's open
 * transaction holds it back, so a test waits here, at most `timeoutMs`.
 */
export async function horizonPassed(lane: SqlRunner, timeoutMs = 20_000): Promise<void> {
  const [row] = await lane.query<{ next: string }>(
    'select pg_snapshot_xmax(pg_current_snapshot())::text as next',
  );
  const next = BigInt(row?.next as string);
  await pollUntil(async () => (await readHorizon(lane)) >= next, timeoutMs);
}

/** Every table a move copies, in name order. */
export const COPIED_TABLES = (Object.keys(MOVE_POLICIES) as TableName[])
  .filter((name) => MOVE_POLICIES[name]?.policy !== 'skip')
  .sort();

/** Inserts one row given as JSON (`tenant-rows.ts`); a row whose key exists already stays. */
export async function insertRow(tx: SqlRunner, table: TableName, row: Row): Promise<void> {
  const into = table.split('.').map(quoteIdent).join('.');
  const columns = Object.keys(row).map(quoteIdent).join(', ');
  await tx.query(
    `insert into ${into} (${columns})
     select ${columns} from jsonb_populate_record(null::${into}, $1::text::jsonb)
     on conflict do nothing`,
    [JSON.stringify(row)],
  );
}

/** The throttle of a test: no waiting. */
export const FAST: Throttle = { rowsPerSecond: Number.POSITIVE_INFINITY };

/** A new row of a table, from `tenantRows`, without the rows it depends on. */
export function newRow(table: TableName, tenantId: string): Row {
  const factory = tenantRows[table.slice('tenant.'.length)];
  if (!factory) throw new Error(`${table} has no row in tenant-rows.ts`);
  return factory(tenantId).row;
}

/** Inserts rows of one tenant that all have the same columns, in one statement. */
export async function addRows(
  side: CopySide,
  table: TableName,
  rows: readonly Row[],
): Promise<void> {
  const [first] = rows;
  if (!first) return;
  const columns = Object.keys(first).map(quoteIdent).join(', ');
  await writeTenant(side.lanes[0] as SqlRunner, first.tenant_id as string, (tx) =>
    tx.query(
      `insert into ${table} (${columns})
       select ${columns} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`,
      [JSON.stringify(rows)],
    ),
  );
}

/**
 * Gives the tenant at least one row in every copied table, from `tenantRows`, in one transaction.
 * Called again it adds rows, except where the table holds one row per tenant.
 */
export async function seedEveryTable(lane: SqlRunner, tenantId: string): Promise<void> {
  await writeTenant(lane, tenantId, async (tx) => {
    for (const table of COPIED_TABLES) {
      const factory = tenantRows[table.slice('tenant.'.length)];
      if (!table.startsWith('tenant.') || !factory) {
        throw new Error(`seedEveryTable: ${table} has no row in tenant-rows.ts`);
      }
      const { row, parents = [] } = factory(tenantId);
      for (const parent of parents) await insertRow(tx, `tenant.${parent.table}`, parent.row);
      await insertRow(tx, table, row);
    }
  });
}

/**
 * The tenant's rows per table, each as one text of every column in name order (generated ones
 * too), sorted. A JSON null and an SQL null differ in it.
 */
export async function rowsByTable(
  side: CopySide,
  tenantId: string,
  tables: readonly TableName[] = COPIED_TABLES,
): Promise<Record<TableName, string[]>> {
  const found = await readTenant(side.lanes[0] as SqlRunner, tenantId, async (tx) => {
    const selects = await tx.query<{ text: string }>(
      `select format('select %L as name, row(%s)::text as row from %s where tenant_id = $1::uuid',
                     t.name, string_agg(format('%I', a.attname), ', ' order by a.attname),
                     t.name::regclass) as text
         from json_array_elements_text($1::text::json) as t(name)
         join pg_attribute a on a.attrelid = t.name::regclass and a.attnum > 0 and not a.attisdropped
        group by t.name`,
      [JSON.stringify(tables)],
    );
    return tx.query<{ name: TableName; row: string }>(
      selects.map(({ text }) => text).join(' union all '),
      [tenantId],
    );
  });
  const rows = Object.fromEntries(tables.map((name) => [name, [] as string[]]));
  for (const { name, row } of found) rows[name]?.push(row);
  for (const name of tables) rows[name]?.sort();
  return rows;
}

/** `rowsByTable` of one table. */
export const rowsOf = async (
  side: CopySide,
  tenantId: string,
  table: TableName,
): Promise<string[]> => (await rowsByTable(side, tenantId, [table]))[table] ?? [];

/** Expects the tenant's rows of a table to be the same on both sides, and answers how many. */
export async function sameRows(
  source: CopySide,
  target: CopySide,
  tenantId: string,
  table: TableName,
): Promise<number> {
  const rows = await rowsOf(source, tenantId, table);
  expect(await rowsOf(target, tenantId, table), table).toEqual(rows);
  return rows.length;
}

/** `sameRows` of every copied table at once; answers how many rows each has. */
export async function sameTenant(
  source: CopySide,
  target: CopySide,
  tenantId: string,
): Promise<Record<TableName, number>> {
  const rows = await rowsByTable(source, tenantId);
  expect(await rowsByTable(target, tenantId)).toEqual(rows);
  return Object.fromEntries(Object.entries(rows).map(([name, of]) => [name, of.length]));
}
