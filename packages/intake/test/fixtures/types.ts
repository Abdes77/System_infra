import type { ColumnKind, ColumnProfile } from '../../src/index.ts';

/** What a careful person says of one column. */
export interface FixtureColumn {
  kind: ColumnKind;
  format?: ColumnProfile['format'];
  /** The key of a writable field of the table's type, or null. */
  field: string | null;
  note?: string;
}

export interface FixtureTable {
  id: string;
  group: 'english' | 'swedish' | 'mixed';
  name: string;
  type: 'person' | 'organisation' | 'sale' | null;
  columns: string[];
  expect: FixtureColumn[];
  /** A line per row, cells separated by `¦`, `⏎` a line break inside a cell, nothing trimmed. */
  rows: string;
}
