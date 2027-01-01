// The tables of a document in the shape every file has (TIMPU2, design part 40, D1 and 14.1): the
// tables found by code and the rows read by the model, in one bundle. `toBundle` and `placesOf` read
// one walk, so a value and its place cannot come apart; `marksOf` too. No value is changed: of rows
// read from pictures the double ones are joined first (join.ts).
import type { Cell } from '@erp/intake';
import { inOrder, isPictureRow, joinPictures, type Ordered } from './join.ts';
import { comparable } from './names.ts';
import type {
  ExtractedRow,
  ExtractState,
  ExtractTable,
  FoundTable,
  Place,
  RowPlaces,
  SourceBundle,
} from './types.ts';

/** How sure a value is that the model read. */
export type Mark = 'text' | 'picture' | 'unsure';
interface Row {
  cells: Cell[];
  places: (Place | null)[];
  /** Only of values the model read. */
  marks: (Mark | null)[];
  page: number;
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
  for (const { number, table, places, page } of sorted) {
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
        marks: Array.from({ length: width }, () => null),
        page: places[r]?.find((place) => place !== null)?.page ?? page,
      });
    }
  }
  return [...byNumber.values()];
}

/** Equal for two tables exactly when their columns are the same set, order aside. */
export const setKey = (columns: readonly string[]): string =>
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

/** The rows of each table, in their order. */
function rowsByTable(rows: readonly ExtractedRow[]): Map<string, Ordered[]> {
  const byTable = new Map<string, Ordered[]>();
  for (const one of inOrder(joinPictures(rows))) {
    const list = byTable.get(one.row.table);
    if (list) list.push(one);
    else byTable.set(one.row.table, [one]);
  }
  return byTable;
}

/** `order`: the column of the extracted table that fills each column of the bundle's table. */
function rowOf({ row, page }: Ordered, order: readonly string[]): Row {
  return {
    page,
    cells: order.map((name) => (Object.hasOwn(row.cells, name) ? (row.cells[name] ?? null) : null)),
    places: order.map((name) =>
      Object.hasOwn(row.places, name) ? (row.places[name]?.place ?? null) : null,
    ),
    marks: order.map((name) => {
      if (!Object.hasOwn(row.cells, name) || !Object.hasOwn(row.places, name)) return null;
      const { from, unsure } = row.places[name] as RowPlaces[string];
      return unsure ? 'unsure' : from;
    }),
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
  // Found tables that go on in a picture: by page, a page's rows as they stood.
  const goOn = new Set<Table>();
  for (const table of extracted) {
    const own = byTable.get(table.id) as Ordered[];
    let target = bySet.get(setKey(table.columns));
    let order = table.columns;
    if (target) {
      order = matchColumns(target.columns, table.columns);
      if (own.some(({ row }) => isPictureRow(row))) goOn.add(target);
    } else {
      target = { name: table.name, columns: [...table.columns], rows: [] };
      read.push(target);
    }
    for (const row of own) target.rows.push(rowOf(row, order));
  }
  for (const table of goOn) {
    table.rows.sort((a, b) => (a.page === b.page ? 0 : a.page < b.page ? -1 : 1));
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

/**
 * What a person is told of each cell, table, row, column as `toBundle` orders them: read by the
 * model from the text and found there, read from a picture, which nothing can check, or unsure. Null
 * for an empty cell and for one of a table found by code.
 */
export function marksOf(
  state: ExtractState,
  rows: readonly ExtractedRow[],
  found: readonly FoundTable[],
): (Mark | null)[][][] {
  return walk(state, rows, found).map((table) => table.rows.map((row) => row.marks));
}
