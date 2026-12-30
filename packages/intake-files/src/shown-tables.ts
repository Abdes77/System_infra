// The answer of `readShownSheets` from what was scanned of the sheets of a workbook or a spreadsheet:
// the header, the columns, the padded rows, the counts and the notices.
import { cutText } from './cells.ts';
import type { Budget } from './limits.ts';
import { columnNames, nameTables } from './names.ts';
import { Notices } from './notices.ts';
import type { ShownSheets, ShownTable } from './shown.ts';
import type { KeptRow, SharedRef } from './shown-sheet.ts';
import { giveWay } from './stretch.ts';
import type { Cell } from './table.ts';

export interface ScannedRows {
  readonly rows: KeptRow[];
  ordinalOf(column: number): number;
  readonly cuts: number;
  readonly formulasWithoutValue: number;
  readonly hiddenRows: number;
  readonly hiddenColumns: ReadonlySet<number>;
  hiddenCells: number;
  readonly counted: number;
}

export interface ScannedTable {
  name: string;
  isNameCut: boolean;
  scan: ScannedRows;
  isCounted: boolean;
}

/** What a shared text shows: `null` for no value and `false` when all of it is hidden. */
export type Resolve = (ref: SharedRef) => { text: string; isCut: boolean } | null | false;

export async function answer(
  kind: 'xlsx' | 'ods',
  scanned: ScannedTable[],
  resolve: Resolve,
  found: {
    hidden: { sheets: number; rows: number; columns: number; cells: number };
    more: number;
    unread: number;
  },
  keep: { rows: number; tables: number } | undefined,
  budget: Budget,
): Promise<ShownSheets> {
  const { hidden, unread } = found;
  let { more } = found;
  const notices = new Notices();
  const tables: ShownTable[] = [];
  for (const { name, isNameCut, scan, isCounted } of scanned) {
    if (scan.rows.length) await giveWay();
    const table: ShownTable = {
      name: cutText(name, budget.limits.maxCellChars),
      columns: [],
      rows: [],
      count: 0,
      isCounted,
    };
    let { cuts } = scan;
    const rows: [ordinals: number[], values: string[]][] = [];
    let width = 0;
    for (const { columns, values } of scan.rows) {
      const ordinals: number[] = [];
      const shown: string[] = [];
      for (const [i, value] of values.entries()) {
        let text: string | null = null;
        if (typeof value === 'string') text = value;
        else if (value) {
          const found = resolve(value);
          if (found === false) scan.hiddenCells++;
          if (found) {
            text = found.text;
            if (found.isCut) cuts++;
            budget.takeCharacters(text.length);
          }
        }
        if (text === null) continue;
        const ordinal = scan.ordinalOf(columns[i] as number);
        ordinals.push(ordinal);
        shown.push(text);
        width = Math.max(width, ordinal);
      }
      if (shown.length) rows.push([ordinals, shown]);
    }
    hidden.rows += scan.hiddenRows;
    hidden.columns += scan.hiddenColumns.size;
    hidden.cells += scan.hiddenCells;

    const all: Cell[][] = rows.map(([ordinals, values]) => {
      const row: Cell[] = new Array(width).fill(null);
      for (const [i, ordinal] of ordinals.entries()) row[ordinal - 1] = values[i] as string;
      return row;
    });
    const header = all.shift();
    if (!header) {
      // Rows were counted behind kept ones of which nothing is seen.
      if (scan.counted) more++;
      else if (!scan.hiddenRows && !scan.hiddenColumns.size && !scan.hiddenCells)
        notices.add('empty_table_dropped', { table });
      continue;
    }
    if (keep && tables.length >= keep.tables) {
      more++;
      continue;
    }
    const given = header.map((cell) => cell ?? '');
    budget.takeNames(given);
    const { names, changed } = columnNames(given);
    table.columns = names;
    // Rows that waited for their shared texts may be more than were asked for.
    table.rows = keep ? all.slice(0, keep.rows) : all;
    table.count = all.length + scan.counted;
    if (scan.formulasWithoutValue)
      notices.add('formula_without_value', { table, count: scan.formulasWithoutValue });
    if (changed) notices.add('header_renamed', { table, count: changed });
    if (isNameCut) cuts++;
    if (cuts) notices.add('cell_cut', { table, count: cuts });
    tables.push(table);
  }

  const isHidden = Object.values(hidden).some(Boolean);
  if (!tables.length && !isHidden && !more && !unread) return { ok: false, code: 'empty' };
  nameTables(tables);
  return { ok: true, kind, tables, more, unread, hidden, notices: notices.list() };
}
