// The bundle of a document and the places of its values (TIMPU2S05).
import { assertTable } from '@erp/intake';
import { describe, expect, it } from 'vitest';
import { placesOf, toBundle } from '../../../src/intake/documents/bundle.ts';
import type {
  ExtractedRow,
  ExtractState,
  ExtractTable,
  FoundTable,
  Place,
  RowPlaces,
} from '../../../src/intake/documents/types.ts';

const stateOf = (tables: ExtractTable[]): ExtractState => ({
  v: 1,
  tables,
  layout: 'table',
  turns: {},
  openingTries: 1,
  done: [],
  open: [],
  unread: [],
  budget: 0,
  tokens: 0,
  turnsUsed: 0,
  rows: 0,
  pagesCounted: [],
  notices: {},
});

const table = (id: string, name: string, columns: string[]): ExtractTable => ({
  id,
  name,
  columns,
});

const at = (line: number): Place => ({ page: 1, line, from: 0, to: 1 });

const row = (
  id: string,
  tableId: string,
  cells: Record<string, string>,
  line = 1,
): ExtractedRow => ({
  id,
  table: tableId,
  cells,
  places: Object.fromEntries(
    Object.keys(cells).map((name) => [name, { place: at(line), from: 'text' }]),
  ) as RowPlaces,
});

const found = (
  number: number,
  name: string,
  columns: string[],
  rows: (string | null)[][],
  continues = false,
): FoundTable => ({
  number,
  ...(continues ? { continues: true as const } : {}),
  page: 1,
  table: { name, columns, rows },
  places: rows.map((cells, r) =>
    cells.map((cell, c) =>
      cell === null ? null : { page: 1, cell: { table: number, row: r, column: c } },
    ),
  ),
});

const menu = table('t1', 'Menu', ['Dish', 'Price']);
const firstCells = (bundle: ReturnType<typeof toBundle>, t = 0): (string | null)[] =>
  (bundle.tables[t]?.rows ?? []).map((cells) => cells[0] ?? null);

describe('bundle', () => {
  it('bundle: nothing found and nothing read is an empty bundle of a document', () => {
    expect(toBundle(stateOf([]), [], [])).toEqual({ kind: 'document', tables: [] });
    expect(placesOf(stateOf([]), [], [])).toEqual([]);
  });

  it('bundle: found tables come first by number, then the read ones in state order', () => {
    const state = stateOf([table('t1', 'B', ['x']), table('t2', 'A', ['y'])]);
    const bundle = toBundle(
      state,
      [row('l1-2.1', 't2', { y: '1' }), row('l3-4.1', 't1', { x: '2' })],
      [found(2, 'Second', ['b'], [['2']]), found(1, 'First', ['a'], [['1']])],
    );
    expect(bundle.tables.map((t) => t.name)).toEqual(['First', 'Second', 'B', 'A']);
  });

  it('bundle: entries of one number are one table with their rows in order', () => {
    const tables = [
      found(1, 'Long', ['a'], [['1'], ['2']]),
      found(2, 'Other', ['b'], [['x']]),
      found(1, 'Long', ['a'], [['3']], true),
    ];
    const bundle = toBundle(stateOf([]), [], tables);
    expect(bundle.tables.map((t) => t.name)).toEqual(['Long', 'Other']);
    expect(bundle.tables[0]?.rows).toEqual([['1'], ['2'], ['3']]);
    expect(placesOf(stateOf([]), [], tables)[0]?.[2]?.[0]?.cell?.row).toBe(0);
  });

  it('bundle: a table without a row is left out', () => {
    const state = stateOf([table('t1', 'Empty', ['x']), table('t2', 'Full', ['y'])]);
    const bundle = toBundle(
      state,
      [row('l1-2.1', 't2', { y: '1' })],
      [found(1, 'None', ['a'], [])],
    );
    expect(bundle.tables.map((t) => t.name)).toEqual(['Full']);
  });

  it('bundle: a read table with the columns of a found one is joined in its order', () => {
    const state = stateOf([table('t1', 'Read', ['price', ' dish '])]);
    const rows = [row('l5-9.1', 't1', { price: '7', ' dish ': 'Soup' }, 5)];
    const tables = [found(1, 'Menu', ['Dish', 'Price'], [['Bread', '2']])];
    expect(toBundle(state, rows, tables).tables).toEqual([
      {
        name: 'Menu',
        columns: ['Dish', 'Price'],
        rows: [
          ['Bread', '2'],
          ['Soup', '7'],
        ],
      },
    ]);
    expect(placesOf(state, rows, tables)[0]?.[1]).toEqual([at(5), at(5)]);
  });

  it('bundle: of several found tables with the same columns the first is joined', () => {
    const bundle = toBundle(
      stateOf([menu]),
      [row('l1-2.1', 't1', { Dish: 'c', Price: '3' })],
      [
        found(2, 'Later', ['Dish', 'Price'], [['b', '2']]),
        found(1, 'Earlier', ['Price', 'Dish'], [['1', 'a']]),
      ],
    );
    expect(bundle.tables[0]?.rows).toEqual([
      ['1', 'a'],
      ['3', 'c'],
    ]);
    expect(bundle.tables[1]?.rows).toEqual([['b', '2']]);
  });

  it('bundle: a column takes the one written the same before one that is only similar', () => {
    const state = stateOf([table('t1', 'Read', ['Price', 'price '])]);
    const rows = [row('l1-2.1', 't1', { Price: 'large', 'price ': 'small' })];
    const tables = [found(1, 'Sizes', ['PRICE', 'Price'], [['1', '2']])];
    expect(toBundle(state, rows, tables).tables[0]?.rows).toEqual([
      ['1', '2'],
      ['small', 'large'],
    ]);
  });

  it('bundle: a table with one column more or less is not joined', () => {
    const state = stateOf([
      table('t1', 'Wide', ['Dish', 'Price', 'Note']),
      table('t2', 'Thin', ['Dish']),
    ]);
    const bundle = toBundle(
      state,
      [row('l1-2.1', 't1', { Dish: 'a' }), row('l3-4.1', 't2', { Dish: 'b' })],
      [found(1, 'Menu', ['Dish', 'Price'], [['x', '1']])],
    );
    expect(bundle.tables.map((t) => t.name)).toEqual(['Menu', 'Wide', 'Thin']);
  });

  it('bundle: a row read before a column was added has null there', () => {
    const state = stateOf([table('t1', 'Menu', ['Dish', 'Price', 'Note'])]);
    const rows = [row('l1-2.1', 't1', { Dish: 'a', Price: '1' })];
    expect(toBundle(state, rows, []).tables[0]?.rows).toEqual([['a', '1', null]]);
    expect(placesOf(state, rows, [])[0]?.[0]).toEqual([at(1), at(1), null]);
  });

  it('bundle: a cell that names no column of its table is ignored', () => {
    const rows = [row('l1-2.1', 't1', { Dish: 'a', Price: '1', Wine: 'red' })];
    expect(toBundle(stateOf([menu]), rows, []).tables[0]?.rows).toEqual([['a', '1']]);
  });

  it('bundle: a row of a table the state does not know is ignored', () => {
    expect(toBundle(stateOf([menu]), [row('l1-2.1', 't9', { Dish: 'a' })], []).tables).toEqual([]);
  });

  it('bundle: columns called like parts of an object are read as own cells only', () => {
    const state = stateOf([table('t1', 'Odd', ['__proto__', 'constructor', 'toString'])]);
    const cells = JSON.parse('{"__proto__":"p"}') as Record<string, string>;
    const places = JSON.parse(
      '{"__proto__":{"place":{"page":1,"line":1},"from":"text"}}',
    ) as RowPlaces;
    const rows = [{ id: 'l1-1.1', table: 't1', cells, places }];
    expect(toBundle(state, rows, []).tables[0]?.rows).toEqual([['p', null, null]]);
    expect(placesOf(state, rows, [])[0]?.[0]).toEqual([{ page: 1, line: 1 }, null, null]);
  });

  it('bundle: rows stand by their smallest line, whatever order they are given in', () => {
    const late = row('l1-9.1', 't1', { Dish: 'late' }, 8);
    const early = row('l20-29.1', 't1', { Dish: 'early' }, 9);
    early.places.Price = { place: at(2), from: 'text' };
    const rows = [late, early];
    expect(firstCells(toBundle(stateOf([menu]), rows, []))).toEqual(['early', 'late']);
    expect(firstCells(toBundle(stateOf([menu]), [...rows].reverse(), []))).toEqual([
      'early',
      'late',
    ]);
  });

  it('bundle: rows of one line stand by piece and number of the id as numbers', () => {
    const rows = ['l10-19.1', 'l5-9.10', 'l5-9.2', 'l5-10.1'].map((id) =>
      row(id, 't1', { Dish: id }, 5),
    );
    expect(firstCells(toBundle(stateOf([menu]), rows, []))).toEqual([
      'l5-9.2',
      'l5-9.10',
      'l5-10.1',
      'l10-19.1',
    ]);
  });

  it('bundle: an id given twice counts once', () => {
    const one = row('l1-2.1', 't1', { Dish: 'a' });
    expect(toBundle(stateOf([menu]), [one, { ...one }], []).tables[0]?.rows).toHaveLength(1);
  });

  it('bundle: repeated column names are numbered and pass the rules of a table', () => {
    const tables = [
      found(1, 'T', ['Price', 'Price', 'Price_2', '', ' '], [['1', '2', '3', '4', '5']]),
    ];
    const [made] = toBundle(stateOf([]), [], tables).tables;
    expect(made?.columns).toEqual(['Price', 'Price_3', 'Price_2', '_4', '_5']);
    expect(() => assertTable(made as NonNullable<typeof made>)).not.toThrow();
  });

  it('bundle: repeated table names are numbered', () => {
    const state = stateOf([table('t1', 'Prices', ['x']), table('t2', 'Prices', ['y'])]);
    const bundle = toBundle(
      state,
      [row('l1-2.1', 't1', { x: '1' }), row('l1-2.2', 't2', { y: '2' })],
      [found(1, 'Prices', ['a'], [['0']])],
    );
    expect(bundle.tables.map((t) => t.name)).toEqual(['Prices', 'Prices_2', 'Prices_3']);
  });

  it('bundle: no value is changed and the input is left as it was', () => {
    const value = '  1 250,00 kr \u200f<5  ';
    const tables = [found(1, 'T', ['a', 'b'], [[value, null]])];
    const state = stateOf([table('t1', 'R', ['c'])]);
    const rows = [row('l1-2.1', 't1', { c: value })];
    const before = structuredClone({ state, rows, tables });
    const bundle = toBundle(state, rows, tables);
    expect(bundle.tables.map((t) => t.rows)).toEqual([[[value, null]], [[value]]]);
    expect({ state, rows, tables }).toEqual(before);
  });

  it('bundle: 1,000 generated states and rows keep the rules and the shape of the places', () => {
    let seed = 7;
    const next = (below: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const names = ['Price', 'price ', 'Dish', '__proto__', 'constructor', '', 'Note', 'Price_2'];
    const some = (most: number): string[] =>
      Array.from({ length: 1 + next(most) }, () => names[next(names.length)] as string);
    for (let run = 0; run < 1_000; run++) {
      const tables = Array.from({ length: next(4) }, (_, i) =>
        table(`t${i + 1}`, names[next(names.length)] as string, [...new Set(some(4))]),
      );
      const foundOnes = Array.from({ length: next(4) }, () => {
        const columns = some(4);
        const rows = Array.from({ length: next(3) }, () =>
          columns.map(() => (next(3) === 0 ? null : 'v')),
        );
        return found(1 + next(3), names[next(names.length)] as string, columns, rows);
      });
      const rows = Array.from({ length: next(10) }, () =>
        row(
          `l${next(30)}-${next(30)}.${next(12)}`,
          `t${1 + next(4)}`,
          Object.fromEntries(some(5).map((name) => [name, `r${next(9)}`])),
          1 + next(40),
        ),
      );
      const state = stateOf(tables);
      const bundle = toBundle(state, rows, foundOnes);
      const places = placesOf(state, rows, foundOnes);
      expect(places).toHaveLength(bundle.tables.length);
      bundle.tables.forEach((made, t) => {
        expect(() => assertTable(made)).not.toThrow();
        expect(made.rows.length).toBeGreaterThan(0);
        // A place where a value is and none where none is, so the two are in the same order too.
        expect(places[t]?.map((r) => r.map((place) => place !== null))).toEqual(
          made.rows.map((r) => r.map((cell) => cell !== null)),
        );
      });
      expect(new Set(bundle.tables.map((t) => t.name)).size).toBe(bundle.tables.length);
    }
  });

  it('bundle: 20,000 rows of 50 columns are made in under 2 s', () => {
    const columns = Array.from({ length: 50 }, (_, i) => `column ${i}`);
    const cells = Object.fromEntries(columns.map((name) => [name, 'value']));
    const rows = Array.from({ length: 20_000 }, (_, i) => row(`l${i}-${i}.1`, 't1', cells, i + 1));
    const state = stateOf([table('t1', 'Big', columns)]);
    const start = performance.now();
    const bundle = toBundle(state, rows, []);
    const took = performance.now() - start;
    expect(bundle.tables[0]?.rows).toHaveLength(20_000);
    console.info(`toBundle, 20,000 x 50: ${Math.round(took)} ms`);
    expect(took).toBeLessThan(2_000);
  });

  it('bundle: thousands of found tables of one name and nearly the same columns take no longer', () => {
    const columns = (last: string): string[] => [
      ...Array.from({ length: 49 }, (_, i) => `Column ${i}`),
      last,
    ];
    const cells = columns('').map(() => 'v');
    const wide = Array.from({ length: 2_000 }, (_, i) =>
      found(i + 1, 'Prices', columns(`found ${i}`), [cells]),
    );
    const small = Array.from({ length: 20_000 }, (_, i) =>
      found(wide.length + i + 1, 'Prices', ['a'], [['v']]),
    );
    const tables = Array.from({ length: 50 }, (_, i) =>
      table(
        `t${i + 1}`,
        'Prices',
        columns(`read ${i}`).map((name) => name.toUpperCase()),
      ),
    );
    const rows = tables.map((t, i) => row(`l1-2.${i + 1}`, t.id, { 'COLUMN 0': 'x' }));
    const start = performance.now();
    const bundle = toBundle(stateOf(tables), rows, [...wide, ...small]);
    const took = performance.now() - start;
    expect(bundle.tables.at(-1)?.name).toBe('Prices_22050');
    expect(took).toBeLessThan(2_000);
  });
});
