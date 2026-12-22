import { describe, expect, it } from 'vitest';
import { assertTable, type SourceTable } from '../src/index.ts';

const table = (over: Partial<SourceTable>): SourceTable => ({
  name: 'contacts',
  columns: ['name', 'email'],
  rows: [['Secret Person', null]],
  ...over,
});

/** The message of the `TypeError` that `assertTable` throws. */
function refusal(input: SourceTable): string {
  try {
    assertTable(input);
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    const { message } = error as TypeError;
    expect(message).toContain('contacts');
    expect(message).not.toContain('Secret');
    return message;
  }
  throw new Error('the table was accepted');
}

describe('assertTable', () => {
  it('accepts a good table', () => {
    expect(() => assertTable(table({}))).not.toThrow();
    expect(() => assertTable(table({ columns: ['a', 'A', ' a'], rows: [] }))).not.toThrow();
    expect(() => assertTable(table({ columns: [], rows: [] }))).not.toThrow();
  });

  it('refuses a column name that is empty or only white space', () => {
    expect(refusal(table({ columns: ['name', ''] }))).toBe(
      'table "contacts": column 1 has an empty name',
    );
    expect(refusal(table({ columns: [' \t ', 'email'] }))).toContain('column 0 has an empty name');
  });

  it('refuses a repeated column name', () => {
    expect(refusal(table({ columns: ['name', 'name'] }))).toBe(
      'table "contacts": column 1 repeats the name of an earlier column',
    );
  });

  it('refuses a row whose length is not the number of columns', () => {
    const rows = [['a', 'b'], ['Secret Person']];
    expect(refusal(table({ rows }))).toBe('table "contacts": row 1 has 1 cells, expected 2');
    expect(refusal(table({ rows: [['a', 'b', 'c']] }))).toContain('row 0 has 3 cells, expected 2');
  });

  it('refuses a cell that is neither text nor null', () => {
    const rows = [['Secret Person', 7]] as unknown as SourceTable['rows'];
    expect(refusal(table({ rows }))).toBe(
      'table "contacts": row 0, column 1 is neither text nor null',
    );
    // A hole in a sparse row is `undefined`, not an empty cell.
    expect(refusal(table({ rows: [new Array(2)] }))).toContain('row 0, column 0');
  });

  it('names the first broken rule in the order of the rules', () => {
    expect(refusal(table({ columns: ['x', 'x', ''], rows: [[]] }))).toContain('empty name');
    expect(refusal(table({ columns: ['x', 'x'], rows: [[]] }))).toContain('repeats');
    const rows = [[1, 'b'], ['a']] as unknown as SourceTable['rows'];
    expect(refusal(table({ rows }))).toContain('row 1 has 1 cells');
  });
});
