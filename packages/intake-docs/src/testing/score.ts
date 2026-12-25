// Counts what a reader got right (design part-40-documents.md section 9, "Counting"). Whatever the
// section leaves open is settled so that nothing given falsely goes uncounted (docs/DECISIONS.md,
// TIMPU1S03).
import type { Cell, SourceTable } from '../table.ts';
import type { ExpectedTable } from './index.ts';

export interface ExtractionScore {
  expectedValues: number;
  right: number;
  /** Expected, and `null` or its row absent. */
  missing: number;
  /** Given and not right, but it stands in the document. */
  wrong: number;
  /** Given, and it stands nowhere in the document. */
  invented: number;
  /** `(missing + wrong + 2 * invented) / expectedValues`. */
  error: number;
  expectedRows: number;
  /** Rows with every expected value right and none given besides. */
  rowsRight: number;
  /** Rows given that belong to no expected row. */
  extraRows: number;
}

/** A row with its spaces joined, and the number of its table. */
interface Row {
  table: number;
  cells: Cell[];
}
interface Pair {
  expected: number;
  actual: number;
  agreement: number;
}

const joined = (text: string): string => text.trim().replace(/\s+/g, ' ');

/** A cell with its spaces joined; one that holds only spaces holds nothing. */
const cellOf = (cell: Cell | undefined): Cell => joined(cell ?? '') || null;

const rowsOf = (tables: SourceTable[]): Row[] =>
  tables.flatMap(({ rows }, table) =>
    rows
      .map((row) => ({ table, cells: row.map(cellOf) }))
      .filter(({ cells }) => cells.some((cell) => cell !== null)),
  );

/** Takes the pairs by their agreement, the best first and equal ones in order, each side once. */
function bestPairs(pairs: Pair[]): Pair[] {
  const [left, taken] = [new Set<number>(), new Set<number>()];
  return pairs
    .filter(({ agreement }) => agreement > 0)
    .sort((a, b) => b.agreement - a.agreement || a.expected - b.expected || a.actual - b.actual)
    .filter(({ expected, actual }) => {
      if (left.has(expected) || taken.has(actual)) return false;
      left.add(expected);
      taken.add(actual);
      return true;
    });
}

/** How many values two columns share, each used once. */
function shared(expected: Row[], column: number, actual: Row[], other: number): number {
  const counts = new Map<string, number>();
  for (const { cells } of expected) {
    const value = cells[column] ?? null;
    if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let sum = 0;
  for (const { cells } of actual) {
    const value = cells[other] ?? null;
    const rest = value === null ? 0 : (counts.get(value) ?? 0);
    if (value === null || rest === 0) continue;
    counts.set(value, rest - 1);
    sum += 1;
  }
  return sum;
}

/** For each column of `expected` the column of `actual` it is compared with: by name, else by values. */
function columnPairs(
  expected: SourceTable,
  expectedRows: Row[],
  actual: SourceTable,
  actualRows: Row[],
): Map<number, number> {
  const nameOf = (name: string) => joined(name).toLowerCase();
  const out = new Map<number, number>();
  const free = new Set(actual.columns.keys());
  expected.columns.forEach((name, column) => {
    const same = [...free].find((other) => nameOf(actual.columns[other] ?? '') === nameOf(name));
    if (same === undefined) return;
    out.set(column, same);
    free.delete(same);
  });
  const pairs = [...expected.columns.keys()]
    .filter((column) => !out.has(column))
    .flatMap((column) =>
      [...free].map((other) => ({
        expected: column,
        actual: other,
        agreement: shared(expectedRows, column, actualRows, other),
      })),
    );
  for (const pair of bestPairs(pairs)) out.set(pair.expected, pair.actual);
  return out;
}

/**
 * Counts `actual` against `expected`. `documentText` is the whole text of the document: a value given
 * wrongly is `wrong` when it is found there and `invented` when it is not.
 */
export function scoreExtraction(
  expected: ExpectedTable[],
  actual: SourceTable[],
  documentText: string,
): ExtractionScore {
  const text = joined(documentText);
  const wantedTables = expected.map(({ table }) => table);
  const wanted = rowsOf(wantedTables);
  const given = rowsOf(actual);
  const inTable = (rows: Row[], table: number) => rows.filter((row) => row.table === table);
  const columns = wantedTables.map((table, t) =>
    actual.map((other, o) => columnPairs(table, inTable(wanted, t), other, inTable(given, o))),
  );
  const columnsOf = (row: Row, other: Row): Map<number, number> =>
    columns[row.table]?.[other.table] ?? new Map();

  const pairs = wanted.flatMap((row, r) =>
    given.map((other, o) => {
      let agreement = 0;
      for (const [column, at] of columnsOf(row, other)) {
        const value = row.cells[column] ?? null;
        if (value !== null && value === other.cells[at]) agreement += 1;
      }
      return { expected: r, actual: o, agreement };
    }),
  );
  const rowPairs = new Map(bestPairs(pairs).map((pair) => [pair.expected, pair.actual]));

  const score = { right: 0, missing: 0, wrong: 0, invented: 0 };
  /** Counts a value that is given and not right. */
  const countFalse = (value: string) => {
    score[text.includes(value) ? 'wrong' : 'invented'] += 1;
  };
  let expectedValues = 0;
  let rowsRight = 0;
  wanted.forEach((row, r) => {
    const values = row.cells.filter((cell) => cell !== null).length;
    expectedValues += values;
    const other = given[rowPairs.get(r) ?? -1];
    if (!other) {
      score.missing += values;
      return;
    }
    const pairOf = new Map([...columnsOf(row, other)].map(([column, at]) => [at, column]));
    let rightHere = 0;
    let falseHere = 0;
    let answered = 0;
    other.cells.forEach((value, at) => {
      if (value === null) return;
      const column = pairOf.get(at);
      const want = column === undefined ? null : (row.cells[column] ?? null);
      if (want !== null) answered += 1;
      if (value === want) rightHere += 1;
      else {
        falseHere += 1;
        countFalse(value);
      }
    });
    score.right += rightHere;
    score.missing += values - answered;
    if (rightHere === values && falseHere === 0) rowsRight += 1;
  });

  const paired = new Set(rowPairs.values());
  const extra = given.filter((_, o) => !paired.has(o));
  for (const value of extra.flatMap(({ cells }) => cells)) if (value !== null) countFalse(value);

  const faults = score.missing + score.wrong + 2 * score.invented;
  return {
    expectedValues,
    ...score,
    error: expectedValues > 0 ? faults / expectedValues : Number(given.length > 0),
    expectedRows: wanted.length,
    rowsRight,
    extraRows: extra.length,
  };
}
