// @vitest-environment node
// `scoreExtraction` (Q40.414) against cases worked by hand. The sum in a comment is
// error = (missing + wrong + 2 * invented) / expected values.
import { describe, expect, it } from 'vitest';
import type { Cell, SourceTable } from '../src/table.ts';
import {
  type ExpectedTable,
  type ExtractionScore,
  madeUpDocuments,
  scoreExtraction,
} from '../src/testing/index.ts';

const COLUMNS = ['Item', 'Unit', 'Price'];
const ROWS: Cell[][] = [
  ['Nails', 'box', '4.10'],
  ['Screws', 'bag', '6.25'],
  ['Hinge', 'pair', '3.80'],
];
/** Holds every value of ROWS and a few that no row has. */
const TEXT =
  'Prices 2026. Nails, box 4.10. Screws, bag 6.25.\nHinge, pair 3.80. Delivery 9.95 by van.';

const table = (rows: Cell[][], columns = COLUMNS, name = 'Prices'): SourceTable => ({
  name,
  columns,
  rows,
});
/** The counting takes no notice of places. */
const wanted = (...tables: SourceTable[]): ExpectedTable[] =>
  tables.map((one) => ({ table: one, places: one.rows.map((row) => row.map(() => null)) }));
const expected = wanted(table(ROWS));

/** ROWS with the row `r` changed. */
const withRow = (r: number, row: Cell[]) => ROWS.map((old, i) => (i === r ? row : old));

/** All 9 values and 3 rows right; a case names what differs. */
const PERFECT: ExtractionScore = {
  expectedValues: 9,
  right: 9,
  missing: 0,
  wrong: 0,
  invented: 0,
  error: 0,
  expectedRows: 3,
  rowsRight: 3,
  extraRows: 0,
};

describe('scoreExtraction', () => {
  it('counts every value right', () => {
    // 9 right: (0 + 0 + 0) / 9
    expect(scoreExtraction(expected, [table(ROWS)], TEXT)).toEqual(PERFECT);
  });

  it('counts an empty cell as missing', () => {
    // "bag" is not given: (1 + 0 + 0) / 9
    const actual = [table(withRow(1, ['Screws', null, '6.25']))];
    const score = { ...PERFECT, right: 8, missing: 1, error: 1 / 9, rowsRight: 2 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('counts every value of an absent row as missing', () => {
    // the row Screws has 3 values: (3 + 0 + 0) / 9
    const actual = [table(ROWS.filter(([item]) => item !== 'Screws'))];
    const score = { ...PERFECT, right: 6, missing: 3, error: 3 / 9, rowsRight: 2 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('counts another value of the document as wrong', () => {
    // 9.95 is the delivery and not the price: (0 + 1 + 0) / 9
    const actual = [table(withRow(0, ['Nails', 'box', '9.95']))];
    const score = { ...PERFECT, right: 8, wrong: 1, error: 1 / 9, rowsRight: 2 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('counts a value that stands nowhere as invented, double in the error', () => {
    // 4.70 is not in the text: (0 + 0 + 2 * 1) / 9
    const actual = [table(withRow(0, ['Nails', 'box', '4.70']))];
    const score = { ...PERFECT, right: 8, invented: 1, error: 2 / 9, rowsRight: 2 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('adds the kinds up', () => {
    // missing "bag", wrong 9.95, invented "Hook": (1 + 1 + 2 * 1) / 9
    const rows = [
      ['Nails', 'box', '9.95'],
      ['Screws', null, '6.25'],
      ['Hook', 'pair', '3.80'],
    ];
    const kinds = { right: 6, missing: 1, wrong: 1, invented: 1 };
    const score = { ...PERFECT, ...kinds, error: 4 / 9, rowsRight: 0 };
    expect(scoreExtraction(expected, [table(rows)], TEXT)).toEqual(score);
  });

  it('pairs rows whatever order and table they stand in', () => {
    // 9 right, the rows turned round and parted over two tables: 0 / 9
    const [nails = [], screws = [], hinge = []] = ROWS;
    expect(scoreExtraction(expected, [table([hinge, screws, nails])], TEXT)).toEqual(PERFECT);
    const parted = [table([hinge]), table([nails, screws], COLUMNS, 'Other')];
    expect(scoreExtraction(expected, parted, TEXT)).toEqual(PERFECT);
    // and two expected tables given as one
    const two = wanted(table([nails, screws]), table([hinge], COLUMNS, 'Fittings'));
    expect(scoreExtraction(two, [table(ROWS)], TEXT)).toEqual(PERFECT);
  });

  it('pairs a row with the one it agrees with best, not with the first that agrees', () => {
    // Expected (Nails, box, 4.10) and (Nails, bag, 6.25); given only (Nails, bag, 9.95).
    // It shares 1 value with the first row and 2 with the second, so the first is absent:
    // right "Nails" and "bag", missing 3, wrong 9.95: (3 + 1 + 0) / 6
    const two = wanted(
      table([
        ['Nails', 'box', '4.10'],
        ['Nails', 'bag', '6.25'],
      ]),
    );
    expect(scoreExtraction(two, [table([['Nails', 'bag', '9.95']])], TEXT)).toEqual({
      expectedValues: 6,
      right: 2,
      missing: 3,
      wrong: 1,
      invented: 0,
      error: 4 / 6,
      expectedRows: 2,
      rowsRight: 0,
      extraRows: 0,
    });
  });

  it('counts an extra row with values of the document as wrong', () => {
    // "Delivery", "van" and 9.95 stand in the text: (0 + 3 + 0) / 9
    const actual = [table([...ROWS, ['Delivery', 'van', '9.95']])];
    const score = { ...PERFECT, wrong: 3, error: 3 / 9, extraRows: 1 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('counts an extra row with invented values double', () => {
    // "Bolts" and 7.77 stand nowhere, "box" does: (0 + 1 + 2 * 2) / 9
    const actual = [table([...ROWS, ['Bolts', 'box', '7.77']])];
    const score = { ...PERFECT, wrong: 1, invented: 2, error: 5 / 9, extraRows: 1 };
    // It shares "box" with the row Nails, which has a better partner.
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('counts a row that agrees in nothing as absent and extra', () => {
    // the row Hinge is absent (3), "Hook", "each" and 1.11 are invented: (3 + 0 + 2 * 3) / 9
    const actual = [table(withRow(2, ['Hook', 'each', '1.11']))];
    const kinds = { right: 6, missing: 3, invented: 3, error: 1, rowsRight: 2, extraRows: 1 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual({ ...PERFECT, ...kinds });
  });

  it('uses each row once when a value or a whole row stands twice', () => {
    // Two equal rows expected and given once: the second is absent, (2 + 0 + 0) / 4
    const columns = ['Dish', 'Price'];
    const pie = ['Pie', '8.50'];
    const twice = wanted(table([pie, pie], columns));
    const text = 'Monday Pie 8.50 Friday Pie 8.50';
    const score = {
      expectedValues: 4,
      right: 2,
      missing: 2,
      wrong: 0,
      invented: 0,
      error: 2 / 4,
      expectedRows: 2,
      rowsRight: 1,
      extraRows: 0,
    };
    expect(scoreExtraction(twice, [table([pie], columns)], text)).toEqual(score);
    // Given three times: the third is extra and its 2 values stand in the text, (0 + 2 + 0) / 4
    const more = { ...score, right: 4, missing: 0, wrong: 2, rowsRight: 2, extraRows: 1 };
    expect(scoreExtraction(twice, [table([pie, pie, pie], columns)], text)).toEqual(more);
    // One price for two dishes, given in another order: 0 / 4
    const same = wanted(table([pie, ['Stew', '8.50']], columns));
    const all = { ...score, right: 4, missing: 0, error: 0, rowsRight: 2 };
    expect(scoreExtraction(same, [table([['Stew', '8.50'], pie], columns)], text)).toEqual(all);
  });

  it('counts a document without rows: 0 when nothing is given, else 1', () => {
    const nothing = {
      expectedValues: 0,
      right: 0,
      missing: 0,
      wrong: 0,
      invented: 0,
      error: 0,
      expectedRows: 0,
      rowsRight: 0,
      extraRows: 0,
    };
    expect(scoreExtraction([], [], TEXT)).toEqual(nothing);
    expect(scoreExtraction([], [table([])], TEXT)).toEqual(nothing);
    expect(scoreExtraction([], [table([[null, ' ', null]])], TEXT)).toEqual(nothing);
    // "Nails" stands in the text, "Rope" does not; the error is 1 however much is given
    const given = { ...nothing, wrong: 1, invented: 1, error: 1, extraRows: 1 };
    expect(scoreExtraction([], [table([['Nails', 'Rope', null]])], TEXT)).toEqual(given);
  });

  it('pairs columns by name in any order, small and capital letters and spaces aside', () => {
    // 9 right: 0 / 9
    const turned = ROWS.map(([item = null, unit = null, price = null]) => [price, item, unit]);
    const actual = [table(turned, [' PRICE', 'item', 'Unit '])];
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(PERFECT);
  });

  it('pairs a column of another name by its values', () => {
    // "Cost" holds two of the prices and "Sold as" the units; 4.70 is invented: (0 + 0 + 2) / 9
    const rows = [
      ['4.70', 'box', 'Nails'],
      ['6.25', 'bag', 'Screws'],
      ['3.80', 'pair', 'Hinge'],
    ];
    const actual = [table(rows, ['Cost', 'Sold as', 'Item'])];
    const score = { ...PERFECT, right: 8, invented: 1, error: 2 / 9, rowsRight: 2 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('holds a column to its name even when its values belong to another', () => {
    // Item and Unit are swapped under their names; the prices pair the rows:
    // 3 right, 6 wrong: (0 + 6 + 0) / 9
    const actual = [table(ROWS, ['Unit', 'Item', 'Price'])];
    const score = { ...PERFECT, right: 3, wrong: 6, error: 6 / 9, rowsRight: 0 };
    expect(scoreExtraction(expected, actual, TEXT)).toEqual(score);
  });

  it('counts values given where none is expected', () => {
    // Row 2 has no unit: "van" stands in the text, so it is wrong: (0 + 1 + 0) / 8
    const open = wanted(table(withRow(1, ['Screws', null, '6.25'])));
    const actual = [table(withRow(1, ['Screws', 'van', '6.25']))];
    const score = { ...PERFECT, expectedValues: 8, right: 8, wrong: 1, error: 1 / 8, rowsRight: 2 };
    expect(scoreExtraction(open, actual, TEXT)).toEqual(score);
    // A fourth column nobody asked for, one value in the text and two not: (0 + 1 + 2 * 2) / 9
    const wide = ROWS.map((row, i) => [...row, ['2026', 'red', 'blue'][i] ?? null]);
    const more = { ...PERFECT, wrong: 1, invented: 2, error: 5 / 9, rowsRight: 0 };
    const columns = [...COLUMNS, 'Colour'];
    expect(scoreExtraction(expected, [table(wide, columns)], TEXT)).toEqual(more);
    // and one in a cell beyond the last column: (0 + 0 + 2 * 1) / 9
    const long = [table(withRow(0, ['Nails', 'box', '4.10', 'red']))];
    const beyond = { ...PERFECT, invented: 1, error: 2 / 9, rowsRight: 2 };
    expect(scoreExtraction(expected, long, TEXT)).toEqual(beyond);
  });

  it('joins spaces in values and in the document, and nothing else', () => {
    // A line end and a hard space are spaces: 2 right, 0 / 2
    const one = wanted(table([['Oak  board', '1\u00a0250 kr']], ['Item', 'Price']));
    const text = 'Oak\nboard 1\u202f250 kr, pine\n board';
    const right = scoreExtraction(
      one,
      [table([[' Oak\nboard', '1 250 kr']], ['Item', 'Price'])],
      text,
    );
    expect(right).toMatchObject({ right: 2, wrong: 0, invented: 0, error: 0, rowsRight: 1 });
    // "pine board" stands over two lines: wrong. "1250 kr" and "oak board" are other texts: invented
    const count = (row: Cell[]) => scoreExtraction(one, [table([row], ['Item', 'Price'])], text);
    expect(count(['pine board', '1 250 kr'])).toMatchObject({ right: 1, wrong: 1, error: 1 / 2 });
    expect(count(['Oak board', '1250 kr'])).toMatchObject({ right: 1, invented: 1, error: 2 / 2 });
    expect(count(['oak board', '1 250 kr'])).toMatchObject({ right: 1, invented: 1, error: 2 / 2 });
  });

  it('finds no fault in the expected tables of the made-up documents themselves', () => {
    for (const { id, tables } of madeUpDocuments()) {
      const own = tables.map((one) => one.table);
      const score = scoreExtraction(tables, [...own].reverse(), '');
      expect(score, id).toMatchObject({
        missing: 0,
        wrong: 0,
        invented: 0,
        error: 0,
        extraRows: 0,
      });
      expect(score.rowsRight, id).toBe(own.reduce((sum, { rows }) => sum + rows.length, 0));
      expect(score.right, id).toBe(own.flatMap(({ rows }) => rows.flat()).filter(Boolean).length);
    }
  });
});
