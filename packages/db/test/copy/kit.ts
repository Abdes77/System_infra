// Two databases for a test of the copy engine: `copyPair(name)`, called once at the top level of a
// test file, makes a source and a target from the run's scratch template before the file's tests
// and drops both after them. The grants the engine needs belong to the whole cluster and come from
// `pnpm db:setup`: no test changes one.
import type postgres from 'postgres';
import { beforeAll } from 'vitest';
import type { Row, SqlRunner } from '../../src/contract.ts';
import { MOVE_POLICIES, type TableName } from '../../src/copy/policies.ts';
import { type CopySide, writeTenant } from '../../src/copy/session.ts';
import { quoteIdent } from '../../src/migrate.ts';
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
