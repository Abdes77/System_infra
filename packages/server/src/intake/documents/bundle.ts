// The tables of a document in the shape every file has (TIMPU2, design part 40, D1 and 14.1): the
// tables found by code and the rows read by the model, in one bundle. `toBundle` and `placesOf` read
// one walk, so a value and its place cannot come apart. No value is changed.
import type { Cell } from '@erp/intake';
import { comparable } from './names.ts';
import type {
  ExtractedRow,
  ExtractState,
  ExtractTable,
  FoundTable,
  Place,
  SourceBundle,
} from './types.ts';

interface Row {
  cells: Cell[];
  places: (Place | null)[];
}
interface Table {
  name: string;
  columns: string[];
  rows: Row[];
}

/** The found tables by number; the entries of one number are one table. */
function foundTables(found: readonly FoundTable[]): Table[] {
  const sorted = [...found].sort(
    (a, b) => a.number - b.number || Number(a.continues ?? false) - Number(b.continues ?? false),
  );
  const byNumber = new Map<number, Table>();
  for (const { number, table, places } of sorted) {
    let kept = byNumber.get(number);
    if (!kept) {
      kept = { name: table.name, columns: [...table.columns], rows: [] };
      byNumber.set(number, kept);
    }
    const width = kept.columns.length;
    for (let r = 0; r < table.rows.length; r++) {
      kept.rows.push({
        cells: Array.from({ length: width }, (_, c) => table.rows[r]?.[c] ?? null),
        places: Array.from({ length: width }, (_, c) => places[r]?.[c] ?? null),
      });
    }
  }
  return [...byNumber.values()];
}

/** Equal for two tables exactly when their columns are the same set, order aside. */
const setKey = (columns: readonly string[]): string =>
  JSON.stringify(columns.map(comparable).sort());

/** For each column of `target` the column of `own` with its name; their sets are equal. */
function matchColumns(target: readonly string[], own: readonly string[]): string[] {
  const left = new Set(own);
  // The same characters first, for all columns, so that none is taken by a merely similar name.
  const exact = target.map((name) => left.delete(name));
  const similar = new Map<string, string[]>();
  for (const name of left) {
    const key = comparable(name);
    similar.set(key, [...(similar.get(key) ?? []), name]);
  }
  return target.map((name, c) =>
    exact[c] ? name : (similar.get(comparable(name))?.shift() ?? name),
  );
}

/** A row and what it is ordered by: its smallest line, then the numbers of its id. */
interface Keyed {
  row: ExtractedRow;
  line: number;
  numbers: number[];
}

function keyed(row: ExtractedRow): Keyed {
  let line = Number.POSITIVE_INFINITY;
  for (const { place } of Object.values(row.places)) {
    if (place.line !== undefined && place.line < line) line = place.line;
  }
  return { row, line, numbers: (row.id.match(/\d+/g) ?? []).map(Number) };
}

function compareRows(a: Keyed, b: Keyed): number {
  // Not a difference: two rows without a line are both at infinity.
  if (a.line !== b.line) return a.line < b.line ? -1 : 1;
  const length = Math.max(a.numbers.length, b.numbers.length);
  for (let i = 0; i < length; i++) {
    const by = (a.numbers[i] ?? -1) - (b.numbers[i] ?? -1);
    if (by !== 0) return by;
  }
  return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0;
}

/** The rows of each table, in their order, each id once. */
function rowsByTable(rows: readonly ExtractedRow[]): Map<string, ExtractedRow[]> {
  const seen = new Set<string>();
  const byTable = new Map<string, ExtractedRow[]>();
  for (const { row } of rows.map(keyed).sort(compareRows)) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const list = byTable.get(row.table);
    if (list) list.push(row);
    else byTable.set(row.table, [row]);
  }
  return byTable;
}

/** `order`: the column of the extracted table that fills each column of the bundle's table. */
function rowOf(row: ExtractedRow, order: readonly string[]): Row {
  return {
    cells: order.map((name) => (Object.hasOwn(row.cells, name) ? (row.cells[name] ?? null) : null)),
    places: order.map((name) =>
      Object.hasOwn(row.places, name) ? (row.places[name]?.place ?? null) : null,
    ),
  };
}

/**
 * Names that differ from each other: a repeated one gets `_2`, `_3`, ..., passing over every name
 * that is already there.
 */
function different(names: readonly string[]): string[] {
  const taken = new Set(names);
  // For each name met the number to try next: a document can have thousands of tables of one name.
  const next = new Map<string, number>();
  return names.map((name) => {
    let n = next.get(name);
    if (n === undefined) {
      next.set(name, 2);
      return name;
    }
    while (taken.has(`${name}_${n}`)) n += 1;
    next.set(name, n + 1);
    return `${name}_${n}`;
  });
}

function walk(
  state: { tables: readonly ExtractTable[] },
  rows: readonly ExtractedRow[],
  found: readonly FoundTable[],
): Table[] {
  const tables = foundTables(found);
  const byTable = rowsByTable(rows);
  const read: Table[] = [];
  const extracted = state.tables.filter((table) => byTable.has(table.id));
  // The first found table of each set of columns, compared only where the number of columns fits.
  const widths = new Set(extracted.map((table) => table.columns.length));
  const bySet = new Map<string, Table>();
  for (const table of tables) {
    if (!widths.has(table.columns.length)) continue;
    const key = setKey(table.columns);
    if (!bySet.has(key)) bySet.set(key, table);
  }
  for (const table of extracted) {
    const own = byTable.get(table.id) as ExtractedRow[];
    let target = bySet.get(setKey(table.columns));
    let order = table.columns;
    if (target) {
      order = matchColumns(target.columns, table.columns);
    } else {
      target = { name: table.name, columns: [...table.columns], rows: [] };
      read.push(target);
    }
    for (const row of own) target.rows.push(rowOf(row, order));
  }
  const kept = [...tables, ...read].filter((table) => table.rows.length > 0);
  const names = different(kept.map((table) => table.name));
  return kept.map((table, t) => ({
    name: names[t] as string,
    // A column without a name is named by its position: 14.1 allows no empty name.
    columns: different(table.columns.map((name, c) => (name.trim() === '' ? `_${c + 1}` : name))),
    rows: table.rows,
  }));
}

export function toBundle(
  state: ExtractState,
  rows: readonly ExtractedRow[],
  found: readonly FoundTable[],
): SourceBundle {
  return {
    kind: 'document',
    tables: walk(state, rows, found).map(({ name, columns, rows: kept }) => ({
      name,
      columns,
      rows: kept.map((row) => row.cells),
    })),
  };
}

/** Table, row, column: exactly as `toBundle` orders them. */
export function placesOf(
  state: ExtractState,
  rows: readonly ExtractedRow[],
  found: readonly FoundTable[],
): (Place | null)[][][] {
  return walk(state, rows, found).map((table) => table.rows.map((row) => row.places));
}
