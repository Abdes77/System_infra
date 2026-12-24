// What holds for the result of every read, whatever the file: design part 40, 14.1, the limits, and
// A6 and G5 of TIMPR-DETAILS.md.
import type { ReadErrorCode, ReadLimits, ReadNoticeCode, ReadResult } from '../../src/index.ts';

const ERRORS: Record<ReadErrorCode, true> = {
  too_large: true,
  unknown_format: true,
  encrypted: true,
  corrupt: true,
  empty: true,
  too_many_entries: true,
  unpacked_too_large: true,
  too_many_tables: true,
  too_many_rows: true,
  too_many_columns: true,
  too_many_cells: true,
};
const NOTICES: Record<ReadNoticeCode, true> = {
  encoding_guessed: true,
  header_renamed: true,
  cell_cut: true,
  formula_without_value: true,
  entry_skipped: true,
  nested_archive_skipped: true,
  empty_table_dropped: true,
  ragged_rows: true,
};
const KINDS = ['csv', 'xlsx', 'vcard', 'json', 'zip'];
/** A table that is dropped may have had formulas too. */
const OF_DROPPED: ReadNoticeCode[] = ['empty_table_dropped', 'formula_without_value'];
/** Of each code 100 notices and one for the rest. */
const MOST_NOTICES = 101 * Object.keys(NOTICES).length;

const isText = (value: unknown): value is string => typeof value === 'string';

/** The first thing wrong with a result, or `null`. */
export function shapeFault(result: ReadResult, limits: Readonly<ReadLimits>): string | null {
  if (!result.ok) {
    if (!Object.hasOwn(ERRORS, result.code)) return `the code ${result.code}`;
    const { detail } = result;
    return detail === undefined || /^[A-Za-z]{1,40}$/.test(detail) ? null : 'the error detail';
  }
  const { bundle, notices } = result;
  const { tables } = bundle;
  if (!KINDS.includes(bundle.kind)) return `the kind ${bundle.kind}`;
  if (!tables.length || tables.length > limits.maxTables) return `${tables.length} tables`;
  const names = new Set(tables.map(({ name }) => name));
  if (names.size !== tables.length) return 'two tables of one name';
  let cells = 0;
  for (const { name, columns, rows } of tables) {
    if (!isText(name) || !name) return 'a table without a name';
    if (!columns.length || columns.length > limits.maxColumns) return `${columns.length} columns`;
    if (!columns.every((column) => isText(column) && column)) return 'a column without a name';
    if (new Set(columns).size !== columns.length) return 'two columns of one name';
    if (rows.length > limits.maxRows) return `${rows.length} rows`;
    cells += rows.length * columns.length;
    for (const row of rows) {
      if (row.length !== columns.length) return `a row of ${row.length} cells`;
      for (const cell of row) {
        if (cell === null) continue;
        if (!isText(cell) || !cell) return 'a cell that is neither text nor null';
        if (cell.length > limits.maxCellChars) return `a cell of ${cell.length} characters`;
      }
      if (row.every((cell) => cell === null)) return 'an empty row';
    }
  }
  if (cells > limits.maxCells) return `${cells} cells`;
  if (notices.length > MOST_NOTICES) return `${notices.length} notices`;
  for (const { code, table, count, detail } of notices) {
    if (!Object.hasOwn(NOTICES, code)) return `the notice ${code}`;
    if (detail !== undefined && (!isText(detail) || detail.length > 200)) return `${code}: detail`;
    if (count !== undefined && !(Number.isInteger(count) && count > 0)) return `${code}: count`;
    if (table !== undefined && !names.has(table) && !OF_DROPPED.includes(code))
      return `${code}: no table ${table}`;
  }
  return null;
}
