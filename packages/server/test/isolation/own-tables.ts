// The tables of schema `tenant` that are there for this suite. In a run of `pnpm test:moved` the files
// of `packages/records/test/move` and `record-type-moves.test.ts` make and drop generated tables of
// their own in the same database while this suite reads its catalog: a list taken then would name a
// table that is gone at the next statement, or one no file here seeded. Those tables have their K1 cases
// in `record-type-moves.test.ts`. The generated table of the run itself stays in every list. Every other
// run has no such tables, and there the lists are the whole catalog.
import { movedSampleTable, testRecordPlacement } from '@erp/db/testing';
import { testJsonTypeId } from '@erp/records/testing';

/** The generated table of the run, which all test tenants share; null in every other run. */
export const RUN_TABLE: string | null =
  testRecordPlacement() === 'moved' ? movedSampleTable(testJsonTypeId()) : null;

/** SQL to put behind a condition of a catalog query over `pg_class c`; empty but in a moved run. */
export const OWN_TABLES: string =
  RUN_TABLE === null
    ? ''
    : ` and (c.relname !~ '^rt_m_[0-9a-f]{40}$' or c.relname = '${RUN_TABLE}')`;

/** The same choice on a list of tables that was read without `OWN_TABLES`. */
export const ownTables = <T extends { name: string }>(tables: readonly T[]): T[] =>
  tables.filter(
    ({ name }) => RUN_TABLE === null || name === RUN_TABLE || !/^rt_m_[0-9a-f]{40}$/.test(name),
  );
