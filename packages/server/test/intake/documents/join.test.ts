// The rows of overlapping bands, the headings above a band, the order of a document of text and
// pictures, and the mark of each cell (TIMPU3S03B). Rows are made by hand, as the check gives them.
import { describe, expect, it } from 'vitest';
import { marksOf, placesOf, toBundle } from '../../../src/intake/documents/bundle.ts';
import { joinPictures, onEachOther, type Rect } from '../../../src/intake/documents/join.ts';
import type {
  ExtractedRow,
  ExtractState,
  ExtractTable,
  FoundTable,
  RowPlaces,
} from '../../../src/intake/documents/types.ts';

const HEIGHT = 2_520;
/** The bands of a page of 2,520 pixel rows, and the halves of the second one. */
const [A, B, C] = ['b2-0-0-896', 'b2-0-812-1708', 'b2-0-1624-2520'];
const [B1, B2] = ['b2-0-812-1302', 'b2-0-1218-1708'];

type Cells = Record<string, string>;
/** A row read from a band: `y0` to `y1` in pixel rows of the page. */
function read(
  id: string,
  [y0, y1]: [number, number],
  cells: Cells,
  {
    above,
    table = 't1',
    x = [100, 1_200],
  }: { above?: string[]; table?: string; x?: [number, number] } = {},
): ExtractedRow {
  const page = Number(/^[bw](\d+)/.exec(id)?.[1]);
  const box = { x0: x[0] / 1_344, y0: y0 / HEIGHT, x1: x[1] / 1_344, y1: y1 / HEIGHT };
  return {
    id,
    table,
    cells,
    places: Object.fromEntries(
      Object.keys(cells).map((name) => [name, { place: { page, box }, from: 'picture' }]),
    ) as RowPlaces,
    at: { x0: x[0], y0, x1: x[1], y1 },
    ...(above ? { above } : {}),
  };
}
/** A row read from the text of a page. */
const text = (page: number, line: number, cells: Cells, table = 't1'): ExtractedRow => ({
  id: `l${line}-${line}.1`,
  table,
  cells,
  places: Object.fromEntries(
    Object.keys(cells).map((name) => [
      name,
      { place: { page, line, from: 0, to: 1 }, from: 'text' },
    ]),
  ) as RowPlaces,
});
const ids = (rows: readonly ExtractedRow[]): string[] => rows.map(({ id }) => id);
const joined = (...rows: ExtractedRow[]): string[] => ids(joinPictures(rows));

function shuffled<T>(items: readonly T[], seed: number): T[] {
  let state = seed;
  const left = [...items];
  return Array.from({ length: items.length }, () => {
    state = (state * 48_271) % 2_147_483_647;
    return left.splice(state % left.length, 1)[0] as T;
  });
}

describe('the rows that two overlapping bands both gave', () => {
  it('joins: rows of text alone are given back as they came', () => {
    const rows = [text(1, 7, { a: '1' }), text(1, 2, { a: '2' }), text(1, 7, { a: '1' })];
    expect(joinPictures(rows)).toEqual(rows);
    expect(joinPictures([])).toEqual([]);
  });

  it('joins: a row that the edge cuts in one band and the other shows whole', () => {
    // At the edge of A only its first line is seen; in B it stands 48 rows from the edge.
    const cut = read(`${A}.9`, [860, 896], { Dish: 'Fish soup' });
    const whole = read(`${B}.1`, [860, 930], { Dish: 'Fish soup with cream' });
    expect(joinPictures([cut, whole])).toEqual([whole]);
    // And one that the upper edge of B cuts.
    const upper = read(`${A}.8`, [790, 830], { Dish: 'Rye bread' });
    const lower = read(`${B}.1`, [812, 830], { Dish: 'bread' });
    expect(joinPictures([upper, lower])).toEqual([upper]);
  });

  it('joins: the one farther from the edge that cuts its band is kept, at a tie the upper', () => {
    const of = (y0: number, y1: number): string[] =>
      joined(read(`${A}.1`, [y0, y1], { a: 'x' }), read(`${B}.1`, [y0, y1], { a: 'x' }));
    expect(of(820, 850)).toEqual([`${A}.1`]);
    expect(of(839, 869)).toEqual([`${A}.1`]);
    expect(of(840, 870)).toEqual([`${B}.1`]);
    expect(of(860, 890)).toEqual([`${B}.1`]);
  });

  it('joins: at half of the smaller one, not at less', () => {
    const upper = read(`${A}.1`, [830, 850], { a: 'x' });
    expect(joined(upper, read(`${B}.1`, [840, 860], { a: 'x' }))).toHaveLength(1);
    expect(joined(upper, read(`${B}.1`, [841, 861], { a: 'x' }))).toHaveLength(2);
    // Of the smaller: a box around the first line of an entry of three.
    expect(joined(upper, read(`${B}.1`, [830, 890], { a: 'x' }))).toHaveLength(1);
    // Half across and all of the height, and the same a little less.
    const beside = (x: [number, number]) => read(`${B}.1`, [830, 850], { a: 'x' }, { x });
    expect(joined(upper, beside([650, 1_344]))).toHaveLength(1);
    expect(joined(upper, beside([700, 1_800]))).toHaveLength(2);
  });

  it('joins: two different rows close together stay two, also with equal cells', () => {
    const rows = [
      read(`${A}.1`, [820, 842], { Dish: 'Tea', Price: '2' }),
      read(`${B}.1`, [840, 862], { Dish: 'Tea', Price: '2' }),
    ];
    expect(joinPictures(rows)).toEqual(rows);
  });

  it('joins: equal entries one below the other, each seen twice, are each one row', () => {
    const cells = { Dish: 'Tea', Price: '2' };
    const rows = [820, 845, 870].flatMap((y, n) => [
      read(`${A}.${n + 1}`, [y, y + 22], cells),
      read(`${B}.${n + 1}`, [y + 4, y + 26], cells),
    ]);
    expect(joined(...rows)).toEqual([`${A}.1`, `${B}.2`, `${B}.3`]);
  });

  it('joins: entries side by side in two columns stay two', () => {
    const [left, right]: [number, number][] = [
      [60, 640],
      [700, 1_300],
    ];
    const rows = [
      read(`${A}.1`, [850, 880], { Name: 'Ann' }, { x: left }),
      read(`${B}.1`, [850, 880], { Name: 'Bo' }, { x: right }),
    ];
    expect(joinPictures(rows)).toEqual(rows);
    const both = [
      ...rows,
      read(`${A}.2`, [851, 881], { Name: 'Bo' }, { x: right }),
      read(`${B}.2`, [851, 881], { Name: 'Ann' }, { x: left }),
    ];
    expect(joined(...both).sort()).toEqual([`${B}.1`, `${B}.2`]);
  });

  it('joins: three bands in a row, each overlap by itself', () => {
    const rows = [
      read(`${A}.1`, [400, 430], { a: '1' }),
      read(`${A}.2`, [820, 850], { a: '2' }),
      read(`${B}.1`, [820, 850], { a: '2' }),
      read(`${B}.2`, [1_200, 1_230], { a: '3' }),
      read(`${B}.3`, [1_670, 1_700], { a: '4' }),
      read(`${C}.1`, [1_670, 1_700], { a: '4' }),
      read(`${C}.2`, [2_000, 2_030], { a: '5' }),
    ];
    const kept = joinPictures(rows);
    expect(ids(kept)).toEqual([`${A}.1`, `${A}.2`, `${B}.2`, `${C}.1`, `${C}.2`]);
    expect(kept.map(({ cells }) => cells.a)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('joins: the halves of a band with each other and with the bands beside them', () => {
    const rows = [
      read(`${A}.1`, [860, 890], { a: '1' }),
      read(`${B1}.1`, [860, 890], { a: '1' }),
      read(`${B1}.2`, [1_260, 1_290], { a: '2' }),
      read(`${B2}.1`, [1_260, 1_290], { a: '2' }),
      read(`${B2}.2`, [1_630, 1_660], { a: '3' }),
      read(`${C}.1`, [1_630, 1_660], { a: '3' }),
    ];
    expect(joined(...rows)).toEqual([`${B1}.1`, `${B2}.1`, `${B2}.2`]);
  });

  it('joins: the best pairs first, each row in one', () => {
    // The box of A lies on both of B, and better on the second.
    const rows = [
      read(`${A}.1`, [840, 870], { a: 'long' }),
      read(`${B}.1`, [826, 856], { a: 'other' }),
      read(`${B}.2`, [842, 872], { a: 'long' }),
    ];
    expect(joined(...rows)).toEqual([`${B}.1`, `${B}.2`]);
    // Two boxes in one larger one: that of nearly its size.
    const inside = [
      read(`${A}.1`, [830, 890], { a: 'x' }),
      read(`${B}.1`, [835, 850], { a: 'y' }),
      read(`${B}.2`, [832, 888], { a: 'x' }),
    ];
    expect(joined(...inside)).toEqual([`${B}.1`, `${B}.2`]);
  });

  it('joins: also when the two bands gave the entry to different tables', () => {
    const rows = [
      read(`${A}.1`, [850, 890], { Dish: 'Tea' }),
      read(`${B}.1`, [850, 890], { Name: 'Tea' }, { table: 't2' }),
    ];
    expect(joined(...rows)).toEqual([`${B}.1`]);
  });

  it('joins: never rows of one band, of another page or of another turn', () => {
    const cells = { a: 'x' };
    const pairs = [
      [`${A}.1`, `${A}.2`],
      [`${A}.1`, 'b3-0-812-1708.1'],
      [`${A}.1`, 'b2-180-812-1708.1'],
      [`${A}.1`, `${C}.1`],
    ];
    for (const [one, other] of pairs as [string, string][]) {
      const rows = [read(one, [850, 890], cells), read(other, [850, 890], cells)];
      expect(joinPictures(rows)).toHaveLength(2);
    }
  });

  it('joins: a row without a box and the rows of whole pictures stay as they are', () => {
    const { at: _, ...boxless } = read(`${B}.1`, [850, 890], { a: 'x' });
    const cards = [1, 2].map((n) => {
      const { at, ...card } = read(`w3-0.${n}`, [0, 10], { a: 'x' });
      return card;
    });
    const rows = [read(`${A}.1`, [850, 890], { a: 'x' }), boxless, ...cards];
    expect(joinPictures(rows)).toEqual(rows);
  });

  it('joins: a row given twice counts once and leaves no other behind', () => {
    const upper = read(`${A}.1`, [860, 890], { a: 'x' });
    const lower = read(`${B}.1`, [860, 890], { a: 'x' });
    expect(joined(upper, { ...upper }, lower, { ...lower })).toEqual([`${B}.1`]);
  });

  it('joins: any order of the rows gives the same, and they are left as they were', () => {
    const bands = [A, B1, B2, C].map((id) => {
      const [, , top = 0, bottom = 0] = id.slice(1).split('-').map(Number);
      return { id, top, bottom };
    });
    const rows: ExtractedRow[] = [text(1, 1, { Group: 'Cold', Dish: 'Ice' })];
    for (const { id, top, bottom } of bands) {
      let n = 0;
      for (let y = 6; y < HEIGHT; y += 26) {
        if (y < top || y + 20 > bottom) continue;
        n += 1;
        const shift = id === B1 ? 3 : 0;
        const above = top > 0 && y < top + 200 ? ['Group'] : [];
        const cells = {
          ...(above.length > 0 ? {} : { Group: `G${Math.floor(y / 500)}` }),
          Dish: `D${y}`,
        };
        rows.push(read(`${id}.${n}`, [y + shift, y + shift + 20], cells, { above }));
      }
    }
    const before = structuredClone(rows);
    const once = joinPictures(rows);
    expect(rows).toEqual(before);
    const dishes = once.map(({ cells }) => cells.Dish);
    expect(new Set(dishes).size).toBe(dishes.length);
    expect(dishes).toHaveLength(1 + Math.ceil((HEIGHT - 26) / 26));
    for (let seed = 1; seed <= 50; seed++) {
      expect(joinPictures(shuffled(rows, seed))).toEqual(once);
    }
  });

  it('joins: the pairs are those that comparing each with each finds', () => {
    let state = 5;
    const next = (below: number): number => {
      state = (state * 48_271) % 2_147_483_647;
      return state % below;
    };
    const some = (wide: boolean): Rect[] =>
      Array.from({ length: 40 }, () => {
        const [x0, y0] = [next(wide ? 100 : 1_200), next(wide ? 800 : 60)];
        return { x0, y0, x1: x0 + 1 + next(wide ? 900 : 60), y1: y0 + 1 + next(40) };
      });
    const size = ({ x0, y0, x1, y1 }: Rect): number => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    let found = 0;
    for (let run = 0; run < 200; run++) {
      const [a, b] = [some(run % 2 === 0), some(run % 2 === 0)];
      const wanted: string[] = [];
      for (const [i, p] of a.entries()) {
        for (const [j, q] of b.entries()) {
          const width = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
          const height = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
          if (width <= 0 || height <= 0) continue;
          if ((width * height) / Math.min(size(p), size(q)) >= 0.5) wanted.push(`${i} ${j}`);
        }
      }
      found += wanted.length;
      expect(
        onEachOther(a, b)
          .map((pair) => `${pair.a} ${pair.b}`)
          .sort(),
      ).toEqual(wanted.sort());
    }
    expect(found).toBeGreaterThan(1_000);
  });
});

const group = (rows: readonly ExtractedRow[]): (string | undefined)[] =>
  joinPictures(rows).map(({ cells }) => cells.Group);

describe('a heading above a band', () => {
  const above = ['Group'];

  it('heading: the first rows get the value of the nearest earlier row, unsure, with its place', () => {
    const rows = [
      read(`${A}.1`, [300, 330], { Group: 'Meat', Dish: 'Steak' }),
      read(`${A}.2`, [340, 370], { Group: 'Meat', Dish: 'Ham' }),
      read(`${A}.3`, [600, 630], { Group: 'Fish', Dish: 'Cod' }),
      read(`${B}.1`, [950, 980], { Dish: 'Eel' }, { above }),
      read(`${B}.2`, [1_000, 1_030], { Dish: 'Ray' }, { above }),
      read(`${B}.3`, [1_100, 1_130], { Group: 'Sweet', Dish: 'Cake' }),
      read(`${B}.4`, [1_150, 1_180], { Dish: 'Ice' }),
    ];
    const made = joinPictures(rows);
    // A row that is not one of the first stays without: nothing says that it has a heading.
    expect(group(rows)).toEqual(['Meat', 'Meat', 'Fish', 'Fish', 'Fish', 'Sweet', undefined]);
    const cod = made[2]?.places.Group;
    expect(made[3]?.places.Group).toEqual({ ...cod, unsure: true });
    expect(made[4]?.places.Group).toEqual({ ...cod, unsure: true });
    expect(cod).not.toHaveProperty('unsure');
    expect(made[3]?.places.Dish).not.toHaveProperty('unsure');
  });

  it('heading: a column that divides no entries is none, and its cell stays empty', () => {
    // A list of customers; of the first one in B the edge cut the name off, or it cannot be read.
    const names = ['Ann', 'Bo', 'Cai'].map((Name, n) =>
      read(`${A}.${n + 1}`, [300 + 100 * n, 330 + 100 * n], { Name, Phone: '08-1' }),
    );
    const nameless = read(`${B}.1`, [950, 980], { Phone: '08-4' }, { above: ['Name'] });
    const after = read(`${B}.2`, [1_050, 1_080], { Name: 'Di', Phone: '08-5' });
    const rows = [...names, nameless, after];
    expect(joinPictures(rows)).toEqual(rows);
    // Nor does one that both bands gave, with boxes too different to be joined.
    const [upper, lower] = [
      read(`${A}.4`, [812, 830], { Name: 'Eli' }),
      read(`${B}.1`, [835, 890], { Name: 'Eli', Phone: '08-6' }),
    ];
    const next = read('b3-0-0-896.1', [40, 70], { Phone: '08-7' }, { above: ['Name'] });
    const doubled = [...names, upper, lower, next];
    expect(joinPictures(doubled)).toEqual(doubled);
  });

  it('heading: that a column divides the entries may show only after the piece', () => {
    const rows = [
      read(`${A}.1`, [300, 330], { Group: 'Fish', Dish: 'Cod' }),
      read(`${B}.1`, [950, 980], { Dish: 'Eel' }, { above }),
      read(`${C}.1`, [1_800, 1_830], { Group: 'Sweet', Dish: 'Cake' }),
      read(`${C}.2`, [1_900, 1_930], { Group: 'Sweet', Dish: 'Ice' }),
    ];
    expect(group(rows)).toEqual(['Fish', 'Fish', 'Sweet', 'Sweet']);
    expect(group(rows.slice(0, 3))).toEqual(['Fish', undefined, 'Sweet']);
  });

  it('heading: from an earlier page, also from a row of its text', () => {
    const rows = [
      text(1, 9, { Group: 'Meat', Dish: 'Ham' }),
      text(1, 4, { Group: 'Fish', Dish: 'Cod' }),
      read(`${A}.1`, [40, 70], { Dish: 'Steak' }, { above }),
      read('b3-0-0-896.1', [40, 70], { Dish: 'Pork' }, { above }),
      read('b3-0-0-896.2', [140, 170], { Group: 'Sweet', Dish: 'Cake' }),
      read('b3-0-0-896.3', [240, 270], { Group: 'Sweet', Dish: 'Ice' }),
    ];
    expect(group(rows)).toEqual(['Fish', 'Meat', 'Meat', 'Meat', 'Sweet', 'Sweet']);
    expect(joinPictures(rows)[3]?.places.Group).toEqual({
      place: { page: 1, line: 9, from: 0, to: 1 },
      from: 'text',
      unsure: true,
    });
  });

  it('heading: none before it, or only in another table or a later row, and it stays empty', () => {
    const rows = [
      read(`${A}.1`, [40, 70], { Group: 'Wine', Dish: 'Red' }, { table: 't2' }),
      read(`${A}.2`, [100, 130], { Dish: 'Cod' }, { above }),
      read(`${A}.3`, [200, 230], { Group: 'Meat', Dish: 'Ham' }),
      read(`${A}.4`, [300, 330], { Group: 'Meat', Dish: 'Steak' }),
    ];
    const made = joinPictures(rows);
    expect(made[1]?.cells).toEqual({ Dish: 'Cod' });
    expect(Object.keys(made[1]?.places ?? {})).toEqual(['Dish']);
  });

  it('heading: of an entry that both bands gave, the one that saw the heading says it', () => {
    // "Fish" stands above B, between the last row of A and the entry both show.
    const rows = [
      read(`${A}.1`, [600, 630], { Group: 'Meat', Dish: 'Steak' }),
      read(`${A}.2`, [700, 730], { Group: 'Meat', Dish: 'Ham' }),
      read(`${A}.3`, [860, 888], { Group: 'Fish', Dish: 'Cod' }),
      read(`${B}.1`, [860, 888], { Dish: 'Cod' }, { above }),
      read(`${B}.2`, [910, 938], { Dish: 'Eel' }, { above }),
    ];
    expect(joined(...rows)).toEqual([`${A}.1`, `${A}.2`, `${B}.1`, `${B}.2`]);
    expect(group(rows)).toEqual(['Meat', 'Meat', 'Fish', 'Fish']);
    expect(joinPictures(rows)[2]?.places.Group?.unsure).toBe(true);
    // It is the same entry, so nothing has to show that the column divides them.
    expect(group(rows.slice(1, 4))).toEqual(['Meat', 'Fish']);
  });

  it('heading: only the columns that are named, each from its own nearest row', () => {
    const rows = [
      read(`${A}.1`, [100, 130], { Day: 'Monday', Group: 'Meat', Note: 'hot' }),
      read(`${A}.2`, [200, 230], { Day: 'Monday', Group: 'Fish', Dish: 'Cod' }),
      read(`${A}.3`, [300, 330], { Group: 'Fish', Dish: 'Ray', Note: 'hot' }),
      read(`${B}.1`, [950, 980], { Dish: 'Eel' }, { above: ['Day', 'Group'] }),
    ];
    expect(joinPictures(rows)[3]?.cells).toEqual({ Day: 'Monday', Group: 'Fish', Dish: 'Eel' });
  });

  it('heading: a value moves no row, though its place may be in a line of the text', () => {
    const state = stateOf([menu]);
    const rows = [
      read(`${A}.2`, [200, 230], { Dish: 'second', Price: '2' }),
      read(`${A}.3`, [300, 330], { Dish: 'second', Price: '3' }),
      read(`${A}.1`, [100, 130], { Price: '1' }, { above: ['Dish'] }),
      text(1, 3, { Dish: 'text', Price: '0' }),
    ];
    expect(toBundle(state, rows, []).tables[0]?.rows).toEqual([
      ['text', '0'],
      ['text', '1'],
      ['second', '2'],
      ['second', '3'],
    ]);
    expect(placesOf(state, rows, [])[0]?.[1]?.[0]?.line).toBe(3);
  });

  it('heading: a column called like a part of an object', () => {
    const cells = JSON.parse('{"__proto__":"p","Dish":"a"}') as Cells;
    const rows = [
      read(`${A}.1`, [100, 130], cells),
      read(`${A}.2`, [200, 230], cells),
      read(`${B}.1`, [950, 980], { Dish: 'b' }, { above: ['__proto__', 'constructor'] }),
    ];
    const [, , made] = joinPictures(rows);
    expect(Object.entries(made?.cells ?? {})).toEqual([
      ['Dish', 'b'],
      ['__proto__', 'p'],
    ]);
    expect(Object.keys(made?.places ?? {})).toEqual(['Dish', '__proto__']);
  });
});

const menu: ExtractTable = { id: 't1', name: 'Menu', columns: ['Dish', 'Price'] };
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
const found = (number: number, page: number, dishes: string[], continues = false): FoundTable => ({
  number,
  ...(continues ? { continues: true as const } : {}),
  page,
  table: {
    name: `Found ${number}`,
    columns: ['Dish', 'Price'],
    rows: dishes.map((d) => [d, null]),
  },
  places: dishes.map((_, row) => [{ page, cell: { table: number, row, column: 0 } }, null]),
});
const dishesOf = (rows: readonly ExtractedRow[], tables: FoundTable[] = []) =>
  toBundle(stateOf([menu]), rows, tables).tables.map((table) => table.rows.map((row) => row[0]));

describe('the order of a document of text and pictures', () => {
  it('order: a page of text, one of pictures, one of text', () => {
    const rows = [
      text(3, 41, { Dish: 'three' }),
      read(`${B}.1`, [950, 980], { Dish: 'two, below' }),
      read(`${A}.2`, [200, 230], { Dish: 'two, second' }),
      text(1, 5, { Dish: 'one' }),
      read(`${A}.1`, [100, 130], { Dish: 'two, first' }),
    ];
    const wanted = ['one', 'two, first', 'two, second', 'two, below', 'three'];
    expect(dishesOf(rows)).toEqual([wanted]);
    expect(dishesOf([...rows].reverse())).toEqual([wanted]);
  });

  it('order: cards, bands and pages by their numbers, not by their letters', () => {
    const rows = ['b10-0-0-896.1', 'w9-0.10', 'w9-0.9', `${B}.1`, `${A}.10`, `${A}.9`].map((id) =>
      read(id, [100, 130], { Dish: id }),
    );
    expect(dishesOf(rows)).toEqual([
      [`${A}.9`, `${A}.10`, `${B}.1`, 'w9-0.9', 'w9-0.10', 'b10-0-0-896.1'],
    ]);
  });

  it('order: a found table that goes on in a picture and in the text after it', () => {
    const tables = [found(1, 1, ['one', 'two']), found(1, 3, ['five'], true)];
    const rows = [
      text(3, 40, { Dish: 'six' }),
      read(`${A}.2`, [200, 230], { Dish: 'four' }),
      read(`${A}.1`, [100, 130], { Dish: 'three' }),
    ];
    expect(dishesOf(rows, tables)).toEqual([['one', 'two', 'three', 'four', 'five', 'six']]);
    const places = placesOf(stateOf([menu]), rows, tables)[0];
    expect(places?.map((row) => row[0]?.page)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('order: without a row from a picture a found table keeps its rows before the read ones', () => {
    const tables = [found(1, 1, ['one']), found(1, 3, ['three'], true)];
    expect(dishesOf([text(2, 20, { Dish: 'two' })], tables)).toEqual([['one', 'three', 'two']]);
  });

  it('order: a found table without a picture row is left alone beside one that has some', () => {
    const other: FoundTable = {
      number: 2,
      page: 3,
      table: { name: 'Staff', columns: ['Name'], rows: [['Bo'], ['Ann']] },
      places: [[{ page: 3 }], [{ page: 1 }]],
    };
    const rows = [read(`${A}.1`, [100, 130], { Dish: 'two' })];
    expect(dishesOf(rows, [other, found(1, 3, ['three'])])).toEqual([
      ['two', 'three'],
      ['Bo', 'Ann'],
    ]);
  });

  it('order: the double rows of two bands are once in the bundle', () => {
    const rows = [
      read(`${A}.1`, [850, 880], { Dish: 'x' }),
      read(`${B}.1`, [850, 880], { Dish: 'x' }),
    ];
    expect(dishesOf(rows)).toEqual([['x']]);
    expect(placesOf(stateOf([menu]), rows, [])[0]).toHaveLength(1);
  });
});

describe('the mark of each cell', () => {
  const unsure = (row: ExtractedRow, name: string): ExtractedRow => ({
    ...row,
    places: { ...row.places, [name]: { ...(row.places[name] as RowPlaces[string]), unsure: true } },
  });

  it('marks: text, picture, unsure, and null for an empty cell', () => {
    const rows = [
      text(1, 1, { Dish: 'a', Price: '1' }),
      unsure(read(`${A}.1`, [100, 130], { Dish: 'b', Price: '2' }), 'Price'),
      read(`${A}.2`, [200, 230], { Price: '3' }),
    ];
    expect(marksOf(stateOf([menu]), rows, [])).toEqual([
      [
        ['text', 'text'],
        ['picture', 'unsure'],
        [null, 'picture'],
      ],
    ]);
  });

  it('marks: null for each cell of a found table, also where rows are read into it', () => {
    const rows = [read(`${A}.1`, [100, 130], { Dish: 'two', Price: '2' })];
    expect(
      marksOf(stateOf([menu]), rows, [found(1, 1, ['one']), found(1, 3, ['3'], true)]),
    ).toEqual([
      [
        [null, null],
        ['picture', 'picture'],
        [null, null],
      ],
    ]);
    expect(marksOf(stateOf([]), [], [])).toEqual([]);
  });

  it('marks: a heading from above is unsure, wherever it was read', () => {
    const rows = [
      text(1, 1, { Dish: 'a', Price: '1' }),
      read(`${A}.1`, [100, 130], { Price: '2' }, { above: ['Dish'] }),
      read(`${A}.2`, [200, 230], { Dish: 'b', Price: '3' }),
      read(`${A}.3`, [300, 330], { Dish: 'b', Price: '4' }),
    ];
    expect(marksOf(stateOf([menu]), rows, [])[0]?.[1]).toEqual(['unsure', 'picture']);
  });

  it('marks: in the order and the shape of the bundle and the places', () => {
    const state = stateOf([
      { id: 't1', name: 'Read', columns: ['price', ' dish '] },
      { id: 't2', name: 'Other', columns: ['X', 'Y', 'Z'] },
    ]);
    const rows = [
      read(`${A}.2`, [200, 230], { Z: '1' }, { table: 't2' }),
      unsure(read(`${A}.1`, [100, 130], { price: '7', ' dish ': 'Pie' }), 'price'),
      text(1, 3, { Y: '2' }, 't2'),
    ];
    const tables = [found(1, 1, ['one'])];
    const marks = marksOf(state, rows, tables);
    expect(marks).toEqual([
      [
        [null, null],
        ['picture', 'unsure'],
      ],
      [
        [null, 'text', null],
        [null, null, 'picture'],
      ],
    ]);
    const bundle = toBundle(state, rows, tables);
    expect(marks.map((t) => t.length)).toEqual(bundle.tables.map((t) => t.rows.length));
    // Every value the model read has a mark and a place; only a found one has a place alone.
    const places = placesOf(state, rows, tables);
    for (const [t, table] of marks.entries()) {
      for (const [r, row] of table.entries()) {
        for (const [c, mark] of row.entries()) {
          const cell = bundle.tables[t]?.rows[r]?.[c] ?? null;
          if (mark !== null) expect(cell).not.toBeNull();
          expect(places[t]?.[r]?.[c] !== null).toBe(cell !== null);
        }
      }
    }
  });
});
