// @vitest-environment node
// The table shape of design part 40, 14.1 is what `@erp/intake-files` reads and `@erp/intake`
// understands (Q40.101). Until the first imports the three types from the second, each declares
// them itself: the type checks here (`pnpm verify`, phase typecheck) fail the day they differ.
import { type Cell, detectColumns, type SourceBundle, type SourceTable } from '@erp/intake';
import {
  type SourceBundle as FileBundle,
  type Cell as FileCell,
  type SourceTable as FileTable,
  readSource,
} from '@erp/intake-files';
import { describe, expect, expectTypeOf, it } from 'vitest';

describe('the table types of the two intake packages', () => {
  it('are assignable in both directions, member for member', () => {
    expectTypeOf<FileCell>().toExtend<Cell>();
    expectTypeOf<Cell>().toExtend<FileCell>();
    expectTypeOf<FileTable>().toExtend<SourceTable>();
    expectTypeOf<SourceTable>().toExtend<FileTable>();
    expectTypeOf<FileBundle>().toExtend<SourceBundle>();
    expectTypeOf<SourceBundle>().toExtend<FileBundle>();
    // Assignability alone would let an optional member of one side pass.
    expectTypeOf<FileCell>().toEqualTypeOf<Cell>();
    expectTypeOf<FileTable>().toEqualTypeOf<SourceTable>();
    expectTypeOf<FileBundle>().toEqualTypeOf<SourceBundle>();
  });

  it('let a read file go into detectColumns as it is', async () => {
    const bytes = new TextEncoder().encode('Name,Email\nAda,ada@example.com\nBo,\n');
    const result = await readSource({ bytes, fileName: 'people.csv' });
    if (!result.ok) throw new Error(result.code);
    const [table] = result.bundle.tables;
    if (!table) throw new Error('no table');

    expect(detectColumns(table).map(({ name, kind, filled }) => [name, kind, filled])).toEqual([
      ['Name', expect.any(String), 2],
      ['Email', 'email', 1],
    ]);
  });
});
