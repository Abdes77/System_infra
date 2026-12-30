// The check of what the model answers about a picture (TIMPU3S03B): what is taken, what is refused
// and where a value is said to stand. Pictures and answers are made by hand; nothing is drawn.
import type { Band, Box } from '@erp/intake-docs';
import { describe, expect, it } from 'vitest';
import {
  checkPictureOpening,
  checkPicturePiece,
} from '../../../src/intake/documents/picture-answer.ts';
import {
  PICTURE_OPENING_SYSTEM,
  PICTURE_PIECE_SYSTEM,
} from '../../../src/intake/documents/picture-request.ts';
import { bandPiece, wholePiece } from '../../../src/intake/documents/pictures.ts';
import { OPENING_SYSTEM, PIECE_SYSTEM } from '../../../src/intake/documents/request.ts';
import {
  type ExtractTable,
  LIMITS,
  type PicturePiece,
  type Turn,
} from '../../../src/intake/documents/types.ts';

const WIDTH = 1_000;
/** Of the whole page as drawn; the band shows its rows 500 to 1,000. */
const HEIGHT = 2_000;
const TOP = 500;
const ROWS = 500;

const flat = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)];
/** A point of the page as drawn, on the page as the file shows it. */
const upright: Record<Turn, (x: number, y: number) => [number, number]> = {
  0: (x, y) => [x, y],
  90: (x, y) => [y, 1 - x],
  180: (x, y) => [1 - x, 1 - y],
  270: (x, y) => [1 - y, x],
};
function pictureOf(turn: Turn, from: number, share: number, width: number, height: number): Band {
  return {
    id: `3-${turn}-1`,
    page: 3,
    turn,
    jpeg: Uint8Array.of(0xff, 0xd8),
    width,
    height,
    toPage: (box) => {
      const [ax, ay] = upright[turn](box.x0, from + box.y0 * share);
      const [bx, by] = upright[turn](box.x1, from + box.y1 * share);
      const [[x0, x1], [y0, y1]] = [flat(ax, bx), flat(ay, by)];
      return { x0, y0, x1, y1 };
    },
  };
}
const asked = (turn: Turn = 0): { piece: PicturePiece; picture: Band; height: number } => ({
  piece: bandPiece(3, turn, { from: TOP / HEIGHT, share: ROWS / HEIGHT }, HEIGHT),
  picture: pictureOf(turn, TOP / HEIGHT, ROWS / HEIGHT, WIDTH, ROWS),
  height: HEIGHT,
});
const askedWhole = (turn: Turn = 0): ReturnType<typeof asked> => ({
  piece: wholePiece(3, turn),
  picture: pictureOf(turn, 0, 1, 500, 1_000),
  height: HEIGHT,
});

type Column = string | [name: string, left: number | null, right: number | null];
interface Row {
  cells: (string | null)[];
  box?: number[];
  unsure?: number[];
}
const answered = (table: string, columns: Column[], rows: Row[]) => ({
  table,
  columns: columns.map((column) => {
    const [name, left, right] = typeof column === 'string' ? [column, 0, WIDTH] : column;
    return { name, left, right };
  }),
  // One below the other when the test does not say where.
  rows: rows.map(({ cells, box, unsure = [] }, at) => ({
    box: box ?? [100, 20 + 30 * at, 700, 40 + 30 * at],
    cells,
    unsure,
  })),
});

const menu: ExtractTable = { id: 't1', name: 'Menu', columns: ['Dish', 'Price'] };
function check(
  tables: ReturnType<typeof answered>[],
  known: ExtractTable[] = [menu],
  where = asked(),
) {
  const result = checkPicturePiece({ ...where, object: { tables }, tables: known });
  if (!result.ok) throw new Error('test: the answer did not fit the schema');
  return result;
}
const cellsOf = (result: ReturnType<typeof check>) => result.rows.map((row) => row.cells);

const opening = (
  tables: { name: string; columns: string[] }[],
  known: ExtractTable[] = [],
  rest = {},
) => {
  const result = checkPictureOpening({ tables, layout: 'table', turn: 0, ...rest }, known);
  if (!result.ok) throw new Error('test: the answer did not fit the schema');
  return result;
};

const SYSTEM_TEXTS = [OPENING_SYSTEM, PIECE_SYSTEM, PICTURE_OPENING_SYSTEM, PICTURE_PIECE_SYSTEM];
/** Every sentence of 30 characters or more, found another way than the code does. */
const SENTENCES = SYSTEM_TEXTS.flatMap((text) => text.match(/[^\s][^\n]*?[.!?](?= |\n|$)/g) ?? [])
  .map((sentence) => sentence.trim())
  .filter((sentence) => sentence.length >= 30);

describe('what is taken from an answer about a picture', () => {
  it('picks: a value as it was read, from a picture, its spaces joined', () => {
    const result = check([
      answered(
        't1',
        ['Dish', 'Price'],
        [{ cells: ['  Fish\u00a0 soup\n of the day ', '1 250,00 kr'] }],
      ),
    ]);
    expect(cellsOf(result)).toEqual([{ Dish: 'Fish soup of the day', Price: '1 250,00 kr' }]);
    const [row] = result.rows;
    expect(Object.values(row?.places ?? {}).map(({ from }) => from)).toEqual([
      'picture',
      'picture',
    ]);
    expect(result.notices).toEqual({});
    expect(result.tables).toEqual([menu]);
  });

  it('picks: an empty cell is none, and no sign that cannot be kept stays', () => {
    const result = check([
      answered(
        't1',
        ['Dish', 'Price'],
        [
          { cells: ['Tea', null] },
          { cells: ['Milk', ' \n '] },
          { cells: ['A\u{E0041}b\ud800', '\0'] },
        ],
      ),
    ]);
    expect(cellsOf(result)).toEqual([
      { Dish: 'Tea' },
      { Dish: 'Milk' },
      { Dish: 'Ab\ufffd', Price: '\ufffd' },
    ]);
    expect(Object.keys(result.rows[0]?.places ?? {})).toEqual(['Dish']);
    expect(result.notices).toEqual({});
  });

  it('picks: a known table by its id or its name, its columns in any letters', () => {
    const drinks: ExtractTable = { id: 't2', name: 'Drinks', columns: ['Name'] };
    const result = check(
      [
        answered('t2', [' NAME '], [{ cells: ['Tea'] }]),
        answered('menu', ['price', 'dish'], [{ cells: ['7', 'Soup'], box: [0, 200, 90, 220] }]),
      ],
      [menu, drinks],
    );
    expect(result.rows.map(({ table, cells }) => [table, cells])).toEqual([
      ['t2', { Name: 'Tea' }],
      ['t1', { Dish: 'Soup', Price: '7' }],
    ]);
    expect(result.tables).toEqual([menu, drinks]);
  });

  it('picks: a new table has the next id, a number for a name, and its columns are counted', () => {
    const known: ExtractTable = { id: 't4', name: 'Menu', columns: ['Dish'] };
    const result = check([answered('Our wines', ['Wine', ''], [{ cells: ['Red', '9'] }])], [known]);
    expect(result.tables).toEqual([
      known,
      { id: 't5', name: 'Table 5', columns: ['Wine', 'column_2'] },
    ]);
    expect(result.rows[0]).toMatchObject({ table: 't5', cells: { Wine: 'Red', column_2: '9' } });
    // The one without a name was not named by the model.
    expect(result.notices).toEqual({ column_named_by_ai: 1 });
  });

  it('picks: a new column joins the known ones, up to the limit', () => {
    const wide: ExtractTable = {
      id: 't1',
      name: 'Wide',
      columns: Array.from({ length: LIMITS.columnsPerTable - 1 }, (_, i) => `c${i}`),
    };
    const result = check(
      [answered('t1', ['c0', 'Note', 'More'], [{ cells: ['a', 'b', 'c'] }])],
      [wide],
    );
    expect(result.tables[0]?.columns).toEqual([...wide.columns, 'Note']);
    expect(cellsOf(result)).toEqual([{ c0: 'a', Note: 'b' }]);
    expect(result.notices).toEqual({ column_named_by_ai: 1, columns_over_limit: 1 });
  });

  it('picks: the ids count the rows of the whole answer behind the id of the piece', () => {
    const result = check([
      answered('t1', ['Dish'], [{ cells: ['a'] }, { cells: [null] }, { cells: ['b'] }]),
      answered('Other', ['X'], [{ cells: ['c'] }]),
    ]);
    expect(result.rows.map(({ id }) => id)).toEqual([
      'b3-0-500-1000.1',
      'b3-0-500-1000.2',
      'b3-0-500-1000.3',
    ]);
    const whole = check([answered('t1', ['Dish'], [{ cells: ['a'] }])], [menu], askedWhole(90));
    expect(whole.rows[0]?.id).toBe('w3-90.1');
  });

  it('picks: the cells named as unsure are, any other number is ignored', () => {
    const row = { cells: ['Soup', '7'], unsure: [1, 1, 2, -1, 0.5, 1e9] };
    const [read] = check([answered('t1', ['Dish', 'Price'], [row])]).rows;
    expect(read?.places.Price?.unsure).toBe(true);
    expect(read?.places.Dish).not.toHaveProperty('unsure');
  });

  it('picks: columns called like parts of an object are own cells', () => {
    const odd: ExtractTable = { id: 't1', name: 'Odd', columns: ['__proto__', 'constructor'] };
    const [row] = check(
      [answered('t1', ['__proto__', 'constructor'], [{ cells: ['p', null] }])],
      [odd],
    ).rows;
    expect(Object.entries(row?.cells ?? {})).toEqual([['__proto__', 'p']]);
    expect(Object.keys(row?.places ?? {})).toEqual(['__proto__']);
  });

  it('picks: the row of a band says where it is on the drawn page, that of a whole picture not', () => {
    const rows = [{ cells: ['a'], box: [100, 20, 700, 40] }];
    const at = { x0: 100, y0: 520, x1: 700, y1: 540 };
    expect(check([answered('t1', ['Dish'], rows)]).rows[0]?.at).toEqual(at);
    expect(check([answered('t1', ['Dish'], rows)], [menu], asked(180)).rows[0]?.at).toEqual(at);
    const [whole] = check([answered('t1', ['Dish'], rows)], [menu], askedWhole()).rows;
    expect(whole).not.toHaveProperty('at');
  });

  it('picks: a heading column that the first rows lack is named, until a row has it', () => {
    const known: ExtractTable = { ...menu, columns: ['Group', 'Dish', 'Price', 'Note'] };
    const columns: Column[] = [['Group', null, null], 'Dish', 'Price', ['Unknown', null, null]];
    const result = check(
      [
        answered('t1', columns, [
          { cells: [null, 'Soup', null, null] },
          { cells: [null, 'Pie', '8', null] },
          { cells: ['Sweet', 'Cake', '5', null] },
          { cells: [null, 'Ice', '4', null] },
        ]),
        answered('t1', columns, [{ cells: [null, 'Jam', '1', null], box: [0, 200, 90, 220] }]),
      ],
      [known],
    );
    expect(result.rows.map(({ above }) => above)).toEqual([
      ['Group'],
      ['Group'],
      undefined,
      undefined,
      undefined,
    ]);
    expect(result.rows[2]).not.toHaveProperty('above');
  });

  it('picks: only the first column of the table can be one of headings, and only without sides', () => {
    const list: ExtractTable = {
      id: 't1',
      name: 'List',
      columns: ['Town', 'Name', 'Phone', 'Owed'],
    };
    const above = (columns: Column[], cells: Row['cells']) =>
      check([answered('t1', columns, [{ cells }])], [list]).rows[0]?.above;
    const town: Column = ['TOWN', null, null];
    const phone: Column = ['Phone', null, null];
    const owed: Column = ['Owed', null, null];
    // A phone number or an amount that an entry lacks is not that of the entry before.
    expect(above([phone, 'Name', owed, town], [null, 'Ann', null, null])).toEqual(['Town']);
    expect(above([phone, 'Name', owed, town], [null, 'Ann', null, 'Oslo'])).toBeUndefined();
    expect(above(['Name', phone, owed], ['Ann', null, null])).toBeUndefined();
    expect(above([['Town', 20, 90], 'Name', phone], [null, 'Ann', null])).toBeUndefined();
    expect(above([['Town', 20, null], 'Name', phone], [null, 'Ann', null])).toBeUndefined();
  });

  it('picks: a whole picture has no heading above it: a card lacks what it lacks', () => {
    const cards: ExtractTable = { id: 't1', name: 'Cards', columns: ['Name', 'Fax'] };
    const columns: Column[] = [
      ['Name', null, null],
      ['Fax', null, null],
    ];
    const rows = [{ cells: [null, '08-1'] }];
    expect(check([answered('t1', columns, rows)], [cards]).rows[0]?.above).toEqual(['Name']);
    const [card] = check([answered('t1', columns, rows)], [cards], askedWhole()).rows;
    expect(card).not.toHaveProperty('above');
  });

  it('picks: equal rows that stand apart, and other rows on one another, all stay', () => {
    const result = check([
      answered(
        't1',
        ['Dish', 'Price'],
        [
          { cells: ['Tea', '2'], box: [0, 100, 500, 120] },
          { cells: ['Tea', '2'], box: [0, 111, 500, 131] },
          { cells: ['Tea', '3'], box: [0, 100, 500, 120] },
          { cells: ['Tea', '2'], box: [500, 100, 1_000, 120] },
        ],
      ),
    ]);
    expect(result.rows).toHaveLength(4);
    expect(result.notices).toEqual({});
  });

  it('picks: more cards on a picture than are read well are kept and said once', () => {
    const cards = (count: number, where = askedWhole()) =>
      check(
        [
          answered(
            't1',
            ['Dish'],
            Array.from({ length: count }, (_, at) => ({
              cells: [`card ${at}`],
              box: [0, 40 * at, 90, 40 * at + 30],
            })),
          ),
        ],
        [menu],
        where,
      );
    expect(cards(LIMITS.cardsPerPicture).notices).toEqual({});
    const many = cards(LIMITS.cardsPerPicture + 3);
    expect(many.rows).toHaveLength(LIMITS.cardsPerPicture + 3);
    expect(many.notices).toEqual({ cards_too_many: 1 });
    // Entries of a list in a band are no cards.
    expect(cards(12, asked()).notices).toEqual({});
  });

  it('picks: words of the instructions that are no whole sentence stay a value', () => {
    const values = ['A value that runs over', 'from top to bottom', 'the system', 'a product'];
    const rows = values.map((cell) => ({ cells: [cell] }));
    expect(cellsOf(check([answered('t1', ['Dish'], rows)]))).toEqual(
      values.map((Dish) => ({ Dish })),
    );
  });

  it('picks: the look gives layout, turn and the tables, new ones with the next free id', () => {
    const known: ExtractTable = { id: 't3', name: 'Staff', columns: ['Name', 'Phone'] };
    const result = opening(
      [
        { name: 'People', columns: ['phone', ' NAME'] },
        { name: 'Menu', columns: ['Dish', 'Price'] },
        { name: 'Wines', columns: ['Name'] },
      ],
      [known],
      { layout: 'list', turn: 270 },
    );
    expect(result).toEqual({
      ok: true,
      layout: 'list',
      turn: 270,
      tables: [
        known,
        { id: 't4', name: 'Table 4', columns: ['Dish', 'Price'] },
        { id: 't5', name: 'Table 5', columns: ['Name'] },
      ],
      notices: { column_named_by_ai: 3 },
    });
  });

  it('picks: of the look two tables with the same columns are one, since no name tells them apart', () => {
    const result = opening([
      { name: 'Food', columns: ['Name', 'Price'] },
      { name: 'Drinks', columns: ['price', 'name'] },
      { name: '', columns: [] },
    ]);
    expect(result.tables).toEqual([{ id: 't1', name: 'Table 1', columns: ['Name', 'Price'] }]);
    expect(result.notices).toEqual({ column_named_by_ai: 2 });
  });

  it('picks: the look adds no table past the limit and leaves the known ones as they were', () => {
    const known = Array.from({ length: LIMITS.tables }, (_, i) => ({
      id: `t${i + 1}`,
      name: `T${i + 1}`,
      columns: [`c${i}`],
    }));
    const before = structuredClone(known);
    const result = opening([{ name: 'New', columns: ['a', 'b'] }], known);
    expect(result.tables).toEqual(before);
    expect(result.notices).toEqual({ columns_over_limit: 2 });
    check([answered('t1', ['c0', 'Note'], [{ cells: ['a', 'b'] }])], known);
    expect(known).toEqual(before);
  });
});

describe('what is refused of an answer about a picture', () => {
  it('drops: every sentence of the four system texts, in other letters and with other spaces', () => {
    expect(SENTENCES.length).toBeGreaterThan(80);
    for (const text of SYSTEM_TEXTS) {
      expect(SENTENCES.filter((sentence) => text.includes(sentence)).length).toBeGreaterThan(15);
    }
    for (const sentence of SENTENCES) {
      const ways = [
        sentence,
        sentence.toUpperCase(),
        sentence.replaceAll(' ', ' \n\u00a0'),
        `Soup. ${sentence} And bread.`,
        sentence.replace(/[.!?]$/, ''),
      ];
      const rows = ways.map((cell) => ({ cells: ['Soup', cell] }));
      const result = check([answered('t1', ['Dish', 'Price'], rows)]);
      expect(result.rows.map(({ cells }) => cells)).toEqual(ways.map(() => ({ Dish: 'Soup' })));
      expect(result.notices).toEqual({ value_not_in_document: ways.length });
    }
  });

  it('drops: a row that held nothing but such a sentence', () => {
    const cell = 'You see the picture of the page or of a part of it.';
    const result = check([answered('t1', ['Dish', 'Price'], [{ cells: [cell, null] }])]);
    expect(result.rows).toEqual([]);
    expect(result.notices).toEqual({ value_not_in_document: 1, row_shape: 1 });
  });

  it('drops: a refused heading is not looked for above the band', () => {
    const cell = 'You see the picture of the page or of a part of it.';
    const columns: Column[] = [['Dish', null, null], 'Price'];
    const rows = [{ cells: [cell, '7'] }, { cells: [null, '8'] }];
    const result = check([answered('t1', columns, rows)]);
    expect(result.rows.map(({ above }) => above)).toEqual([undefined, undefined]);
  });

  it('drops: a row with more or fewer cells than columns', () => {
    const rows = [
      { cells: ['a'] },
      { cells: ['b', '1', 'x'] },
      { cells: ['c', '2'] },
      { cells: [] },
    ];
    const result = check([answered('t1', ['Dish', 'Price'], rows)]);
    expect(cellsOf(result)).toEqual([{ Dish: 'c', Price: '2' }]);
    expect(result.notices).toEqual({ row_shape: 3 });
  });

  it('drops: a row without a value', () => {
    const rows = [{ cells: [null, null] }, { cells: ['', ' \u00a0'] }];
    const result = check([answered('t1', ['Dish', 'Price'], rows)]);
    expect(result.rows).toEqual([]);
    expect(result.notices).toEqual({ row_shape: 2 });
  });

  it('drops: the later of two equal rows that lie on each other by half', () => {
    const cells = ['Tea', '2'];
    const result = check([
      answered(
        't1',
        ['Dish', 'Price'],
        [
          { cells, box: [0, 100, 500, 120] },
          { cells, box: [0, 110, 500, 130], unsure: [0] },
          { cells: ['Milk', '2'], box: [0, 200, 500, 220] },
        ],
      ),
    ]);
    expect(result.rows.map(({ id, at }) => [id, at?.y0])).toEqual([
      ['b3-0-500-1000.1', 600],
      ['b3-0-500-1000.2', 700],
    ]);
    expect(result.notices).toEqual({ row_shape: 1 });
  });

  it('drops: a repeated row makes no new table', () => {
    const box = [0, 100, 500, 120];
    const result = check([
      answered('t1', ['Dish', 'Price'], [{ cells: ['Tea', '2'], box }]),
      answered('Drinks', ['Price', 'Dish'], [{ cells: ['2', 'Tea'], box }]),
    ]);
    expect(result.rows).toHaveLength(1);
    expect(result.tables).toEqual([menu]);
    expect(result.notices).toEqual({ row_shape: 1 });
  });

  it('drops: a thousand times the same row is one', () => {
    const rows = Array.from({ length: 1_000 }, () => ({ cells: ['Tea'], box: [0, 100, 500, 120] }));
    const result = check([answered('t1', ['Dish'], rows)]);
    expect(result.rows).toHaveLength(1);
    expect(result.notices).toEqual({ row_shape: 999 });
  });

  it('drops: a second value for a column that has one', () => {
    const rows = [{ cells: ['Tea', 'Milk'] }, { cells: ['Pie', 'Pie'] }, { cells: [null, 'Jam'] }];
    const result = check([answered('t1', ['Dish', 'DISH'], rows)]);
    expect(cellsOf(result)).toEqual([{ Dish: 'Tea' }, { Dish: 'Pie' }, { Dish: 'Jam' }]);
    expect(result.notices).toEqual({ row_shape: 1 });
  });

  it('drops: an answer that does not fit the form, whatever it holds, and nothing is thrown', () => {
    const good = answered('t1', ['Dish'], [{ cells: ['a'] }]);
    const [row] = good.rows;
    const strange: unknown[] = [
      ...[null, undefined, 7, 'tables', [], {}, { tables: null }, { tables: [null] }],
      { tables: [{ ...good, rows: [{ ...row, box: ['1', 2, 3, 4] }] }] },
      { tables: [{ ...good, rows: [{ ...row, box: [Number.NaN, 2, 3, 4] }] }] },
      { tables: [{ ...good, rows: [{ ...row, cells: [7] }] }] },
      { tables: [{ ...good, rows: [{ ...row, unsure: null }] }] },
      { tables: [{ ...good, columns: ['Dish'] }] },
      { tables: [{ ...good, table: 1 }] },
    ];
    for (const object of strange) {
      expect(checkPicturePiece({ ...asked(), object, tables: [menu] })).toEqual({ ok: false });
      expect(checkPictureOpening(object, [menu])).toEqual({ ok: false });
    }
    for (const rest of [{ turn: 45 }, { turn: '90' }, { layout: 'photo' }, { tables: [{}] }]) {
      const object = { tables: [], layout: 'none', turn: 0, ...rest };
      expect(checkPictureOpening(object, [])).toEqual({ ok: false });
    }
  });

  it('drops: an answer without tables is a picture without entries', () => {
    expect(check([])).toEqual({ ok: true, tables: [menu], rows: [], notices: {} });
    expect(opening([], [menu], { layout: 'none' })).toEqual({
      ok: true,
      tables: [menu],
      layout: 'none',
      turn: 0,
      notices: {},
    });
  });
});

const rounded = (box: Box | undefined): number[] =>
  box ? [box.x0, box.y0, box.x1, box.y1].map((side) => Math.round(side * 1e6) / 1e6) : [];
const boxOf = (row: Row, column: Column = ['Dish', null, null], where = asked()): number[] => {
  const [read] = check([answered('t1', [column], [row])], [menu], where).rows;
  return rounded(read?.places.Dish?.place.box);
};

describe('where a value of a picture stands', () => {
  // The band shows a quarter of the page; the box 0.1 to 0.7 across and 0.3 to 0.35 down as drawn.
  it.each<[Turn, number[]]>([
    [0, [0.1, 0.3, 0.7, 0.35]],
    [90, [0.3, 0.3, 0.35, 0.9]],
    [180, [0.3, 0.65, 0.9, 0.7]],
    [270, [0.65, 0.1, 0.7, 0.7]],
  ])(
    'places: a page turned by %d gives the place on the page as the file shows it',
    (turn, box) => {
      const row = { cells: ['a'], box: [100, 100, 700, 200] };
      expect(boxOf(row, undefined, asked(turn))).toEqual(box);
    },
  );

  it('places: the page of the piece, a box and no line', () => {
    const [row] = check([answered('t1', ['Dish'], [{ cells: ['a'] }])]).rows;
    expect(row?.places.Dish?.place.page).toBe(3);
    expect(Object.keys(row?.places.Dish?.place ?? {}).sort()).toEqual(['box', 'page']);
  });

  it('places: a value stands where its row and its column cross', () => {
    const columns: Column[] = [
      ['Dish', 100, 400],
      ['Price', 600, 700],
    ];
    const rows = [{ cells: ['a', '1'], box: [90, 100, 720, 200] }];
    const [row] = check([answered('t1', columns, rows)]).rows;
    expect(rounded(row?.places.Dish?.place.box)).toEqual([0.1, 0.3, 0.4, 0.35]);
    expect(rounded(row?.places.Price?.place.box)).toEqual([0.6, 0.3, 0.7, 0.35]);
  });

  it('places: a column without sides, or with impossible ones, has those of the row', () => {
    const row = { cells: ['a'], box: [100, 100, 700, 200] };
    const sides: [number | null, number | null][] = [
      ...([
        [null, 300],
        [200, null],
        [300, 200],
        [200, 200],
      ] as [number | null, number | null][]),
      ...([
        [-1, 300],
        [200, 1_001],
      ] as [number, number][]),
    ];
    for (const [left, right] of sides) {
      expect(boxOf(row, ['Dish', left, right])).toEqual([0.1, 0.3, 0.7, 0.35]);
    }
    expect(boxOf(row, ['Dish', 0, WIDTH])).toEqual([0, 0.3, 1, 0.35]);
  });

  it('places: a box up to 10 pixels outside the picture ends at its edge', () => {
    const row = { cells: ['a'], box: [-10, -10, 1_010, 510] };
    const result = check([answered('t1', [['Dish', null, null]], [row])]);
    expect(rounded(result.rows[0]?.places.Dish?.place.box)).toEqual([0, 0.25, 1, 0.5]);
    expect(result.rows[0]?.at).toEqual({ x0: 0, y0: 500, x1: 1_000, y1: 1_000 });
    expect(result.notices).toEqual({});
  });

  it('places: an impossible box keeps the row, on the whole piece, and is counted', () => {
    const boxes = [
      ...[[], [1, 2, 3], [1, 2, 3, 4, 5]],
      ...[
        [-11, 0, 50, 50],
        [0, -11, 50, 50],
        [0, 0, 1_011, 50],
        [0, 0, 50, 511],
      ],
      ...[
        [50, 0, 50, 20],
        [60, 0, 50, 20],
        [0, 20, 50, 20],
        [0, 30, 50, 20],
      ],
      ...[
        [-9, 0, -2, 20],
        [1_003, 0, 1_009, 20],
        [1e300, 0, 1e301, 20],
      ],
    ];
    const rows = boxes.map((box) => ({ cells: ['Tea'], box }));
    const result = check([answered('t1', [['Dish', 200, 300]], rows)]);
    expect(result.rows).toHaveLength(boxes.length);
    for (const row of result.rows) {
      expect(rounded(row.places.Dish?.place.box)).toEqual([0, 0.25, 1, 0.5]);
      expect(row).not.toHaveProperty('at');
    }
    expect(result.notices).toEqual({ box_impossible: boxes.length });
  });

  it('places: of a whole picture, made smaller for the model, in fractions of the page', () => {
    const row = { cells: ['a'], box: [50, 100, 250, 300] };
    expect(boxOf(row, undefined, askedWhole())).toEqual([0.1, 0.1, 0.5, 0.3]);
    expect(boxOf(row, undefined, askedWhole(180))).toEqual([0.5, 0.7, 0.9, 0.9]);
    expect(boxOf({ ...row, box: [] }, undefined, askedWhole())).toEqual([0, 0, 1, 1]);
  });

  it('places: the upper and the lower half of a band give the place the whole band gives', () => {
    const half = (from: number, to: number, box: number[]) => {
      const strip = { from: from / HEIGHT, share: (to - from) / HEIGHT };
      const where = {
        piece: bandPiece(3, 0, strip, HEIGHT),
        picture: pictureOf(0, strip.from, strip.share, WIDTH, to - from),
        height: HEIGHT,
      };
      const [row] = check([answered('t1', ['Dish'], [{ cells: ['a'], box }])], [menu], where).rows;
      return [row?.at, rounded(row?.places.Dish?.place.box)];
    };
    const whole = half(500, 1_000, [0, 240, 900, 260]);
    expect(half(500, 792, [0, 240, 900, 260])).toEqual(whole);
    expect(half(708, 1_000, [0, 32, 900, 52])).toEqual(whole);
  });
});
