// @vitest-environment node
// The tables of a PDF (TIMPU1S08): each rule just inside and just outside, tables over pages and
// calls, and the made-up documents. Pages are made of runs here, or are those of the documents.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Collector } from '../src/collect.ts';
import { DOC_LIMITS } from '../src/limits.ts';
import { rowsOf } from '../src/pdf/columns.ts';
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { type PdfRest, restOf } from '../src/pdf/resume.ts';
import { type PageRead, RUN_RULES, readPage, type TextRun } from '../src/pdf/runs.ts';
import { endOf, givePage, type Kept } from '../src/pdf/table-pages.ts';
import { TABLE_RULES } from '../src/pdf/tables.ts';
import { openReader, type Reader } from '../src/process/parent.ts';
import {
  MAX_REST,
  type ReadInput,
  type ReadPart,
  type ReadState,
} from '../src/process/protocol.ts';
import type { Cell } from '../src/table.ts';
import {
  borderDocuments,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '../src/testing/index.ts';
import type {
  DocLine,
  DocNotice,
  DocResult,
  DocResume,
  FoundTable,
  ReadDocument,
} from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';

/** Room for the start of a process while the whole suite runs (docs/DECISIONS.md). */
const SPAWN_TIMEOUT = 70_000;
const [WIDTH, HEIGHT] = [600, 800];

// ---------- pages of runs ----------

/** A run at a place, its letters 5 points wide at a size of 10. */
function run(text: string, x: number, baseline: number, size = 10): TextRun {
  const y0 = baseline - RUN_RULES.above * size;
  const y1 = baseline + RUN_RULES.below * size;
  const box = { x0: x, y0, x1: x + (text.length * size) / 2, y1 };
  return { text, box, height: size, baseline, dir: 'ltr' };
}
/** A run that ends at a place. */
const ending = (text: string, x: number, baseline: number, size = 10): TextRun =>
  run(text, x - (text.length * size) / 2, baseline, size);

interface Look {
  x?: number[];
  top?: number;
  step?: number;
  size?: number;
  /** Columns whose texts end at their place. */
  end?: number[];
}
/** The runs of a table: a row each `step` points, 20 when nothing is said. */
function rowsAt(rows: Cell[][], look: Look = {}): TextRun[] {
  const { x = [50, 150, 300, 400, 500], top = 100, step = 20, size = 10, end = [] } = look;
  return rows.flatMap((row, r) =>
    row.flatMap((cell, c) => {
      if (cell === null) return [];
      const at = end.includes(c) ? ending : run;
      return [at(cell, x[c] as number, top + step * r, size)];
    }),
  );
}

const HEADER = ['Part', 'Fits', 'Price'];
/** Rows of a price list, from number `from` on. */
const parts = (count: number, from = 1): string[][] =>
  Array.from({ length: count }, (_, i) => [
    `Part ${'abcdefghij'[i % 10]}${from + i}`,
    i % 2 ? 'all' : 'large wheels',
    `${from + i}.50`,
  ]);
const wide = (text: string, y: number): TextRun =>
  run(`${text}, a line that goes over the columns of the page`, 50, y);

interface Read {
  lines: DocLine[];
  tables: FoundTable[];
  notices: DocNotice[];
}
type Page = TextRun[] | 'unread' | PageRead;

/** Reads pages, `perCall` of them in a call: between two calls the state is JSON text. */
async function readAll(
  pages: Page[],
  perCall = pages.length,
): Promise<Read & { rests: PdfRest[] }> {
  const parted: ReadPart[] = [];
  const rests: PdfRest[] = [];
  const emit = { part: async (part: ReadPart) => void parted.push(part) };
  let collect = new Collector({ emit, limits: DOC_LIMITS, resume: null });
  let kept: Kept = {};
  let cells = 0;
  for (const [i, page] of pages.entries()) {
    if (i > 0 && i % perCall === 0) {
      const text = JSON.stringify({
        numbers: collect.numbers,
        ...(size(kept) && { tables: kept }),
      });
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_REST);
      const rest = restOf(JSON.parse(text)) as PdfRest;
      expect(rest).toEqual(JSON.parse(text));
      rests.push(rest);
      kept = rest.tables ?? {};
      cells = parted.flatMap((part) => part.tables ?? []).reduce(cellsOf, 0);
      const resume = { v: 1, page: i + 1, pages: pages.length, ended: 0, cells, rest };
      collect = new Collector({ emit, limits: DOC_LIMITS, resume: resume as ReadState });
    }
    if (page === 'unread') kept = endOf(collect, kept);
    else {
      const read: PageRead = Array.isArray(page)
        ? {
            width: WIDTH,
            height: HEIGHT,
            kind: 'text',
            runs: page,
            hidden: 0,
            unsure: 0,
            pictures: 0,
          }
        : page;
      const isLast = i === pages.length - 1;
      kept = await givePage(collect, { number: i + 1, read, isLast }, kept);
    }
    await collect.send();
  }
  expect(kept).toEqual({});
  return { ...joined(parted), rests };
}
const size = (kept: Kept) => Object.keys(kept).length;
const cellsOf = (sum: number, { table }: FoundTable) =>
  sum + table.rows.length * table.columns.length;

/** The parts of each table put together, as a caller does. */
function joined(all: Partial<Read>[]): Read {
  const tables = new Map<number, FoundTable>();
  for (const part of all.flatMap((one) => one.tables ?? [])) {
    const known = tables.get(part.number);
    if (!known) {
      expect(part.continues).toBeUndefined();
      tables.set(part.number, structuredClone(part));
      continue;
    }
    expect(part.continues).toBe(true);
    expect(part.table.columns).toEqual(known.table.columns);
    known.table.rows.push(...part.table.rows);
    known.places.push(...part.places);
  }
  return {
    lines: all.flatMap((one) => one.lines ?? []),
    tables: [...tables.values()],
    notices: all.flatMap((one) => one.notices ?? []),
  };
}

const texts = ({ lines }: Read): string[] => lines.map(({ text }) => text);
const grids = ({ tables }: Read) => tables.map(({ table }) => [table.columns, ...table.rows]);
/** The one table there is, and no word that something is uncertain. */
async function tableOf(runs: TextRun[]) {
  const read = await readAll([runs]);
  expect(read.notices.filter(({ code }) => code !== 'header_renamed')).toEqual([]);
  expect(read.tables).toHaveLength(1);
  return grids(read)[0];
}
/** All of `count` lines are lines, and one notice says so; 0: they do not even look like a table. */
async function isNone(runs: TextRun[], count: number) {
  const read = await readAll([runs]);
  expect(read.tables).toEqual([]);
  expect(read.notices).toEqual(count > 0 ? [{ code: 'table_uncertain', page: 1, count }] : []);
  expect(texts(read).join(' ').split(' ').sort()).toEqual(
    runs.flatMap(({ text }) => text.split(' ')).sort(),
  );
  return read;
}

// ---------- the rules ----------

describe('a table', () => {
  const list = [HEADER, ...parts(5)];

  it('has its numbers in one frozen constant', () => {
    expect(Object.isFrozen(TABLE_RULES)).toBe(true);
    expect(TABLE_RULES).toMatchObject({ rows: 3, columns: 2, filled: 0.8 });
  });

  it('gives each value with the box it stands in, and the rest of the page as lines', async () => {
    const title = run('Prices', 50, 60, 16);
    const read = await readAll([[title, ...rowsAt(list), wide('The end', 240)]]);
    expect(grids(read)).toEqual([list]);
    expect(texts(read)).toEqual([
      'Prices',
      'The end, a line that goes over the columns of the page',
    ]);
    expect(read.lines[0]?.role).toBe('heading');
    expect(read.notices).toEqual([]);
    const [found] = read.tables;
    expect(found).toMatchObject({ number: 1, page: 1, table: { name: 'table_1' } });
    const { box } = run('Part a1', 50, 120);
    expect(found?.places[0]?.[0]).toEqual({
      page: 1,
      box: {
        x0: box.x0 / WIDTH,
        y0: box.y0 / HEIGHT,
        x1: box.x1 / WIDTH,
        y1: box.y1 / HEIGHT,
      },
    });
  });

  it('has 3 rows or more, its header included', async () => {
    expect(await tableOf(rowsAt(list.slice(0, 3)))).toEqual(list.slice(0, 3));
    await isNone(rowsAt(list.slice(0, 2)), 0);
  });

  it('has 2 columns or more', async () => {
    const two = list.map(([part = '', , price = '']) => [part, price]);
    expect(await tableOf(rowsAt(two))).toEqual(two);
    await isNone(rowsAt(list.map(([part = '']) => [part])), 0);
  });

  it('has 80 % of its cells filled', async () => {
    const rows = (empty: number): Cell[][] => {
      const all: Cell[][] = Array.from({ length: 20 }, (_, r) =>
        ['Code', 'Paint', 'Colour', 'Tin', 'Price'].map((name) => `${name} ${r + 10}`),
      );
      // Two in a row at most, so that every row has most of its cells.
      for (let i = 0; i < empty; i++) (all[i % 20] as Cell[])[i < 20 ? 3 : 1] = null;
      return [['Code', 'Paint', 'Colour', 'Tin', 'Price'], ...all];
    };
    const look = { x: [50, 150, 250, 350, 450] };
    expect(await tableOf(rowsAt(rows(19), look))).toEqual(rows(19));
    expect(await tableOf(rowsAt(rows(20), look))).toEqual(rows(20));
    await isNone(rowsAt(rows(21), look), 21);
  });

  it('has a header without a number', async () => {
    await isNone(rowsAt([['Part', 'Fits', '2026'], ...parts(5)]), 6);
    await isNone(rowsAt(parts(5)), 5);
    // A card of names and values is no table with a header either.
    await isNone(
      rowsAt([
        ['Name:', 'Anna Lindgren'],
        ['Town:', 'Lillvik'],
        ['Trade:', 'Baker'],
      ]),
      3,
    );
  });

  it('takes no second line of a header for a row', async () => {
    await isNone(rowsAt([HEADER, ['name', 'to', 'pounds'], ...parts(4)]), 6);
    // Words over words can be a row.
    const words = [
      HEADER,
      ['Bell', 'all', 'free'],
      ['Lamp', 'all', 'free'],
      ['Oil', 'all', 'free'],
    ];
    expect(await tableOf(rowsAt(words))).toEqual(words);
  });

  it('has each text in the range of one column', async () => {
    // The third price moves to the left until it touches the column beside it.
    const moved = (x: number) => [
      ...rowsAt(list.map((row, r) => (r === 3 ? [row[0] as string, null, null] : row))),
      run('large wheels', 150, 160),
      run('3.50', x, 160),
    ];
    expect((await tableOf(moved(296)))?.[3]).toEqual(['Part c3', 'large wheels', '3.50']);
    await isNone(moved(280), 6);
    await isNone(moved(212), 6);
    // Two texts in one column.
    await isNone([...rowsAt(list), run('or', 240, 200), run('new', 196, 140)], 5);
  });

  it('has columns that stand apart', async () => {
    const near = (x: number) => rowsAt(list, { x: [50, 90 + x, 300] });
    expect(await tableOf(near(5))).toEqual(list);
    await isNone(near(-3), 6);
  });

  it('has rows at an even distance', async () => {
    const last = (gap: number) => [
      ...rowsAt(list),
      ...rowsAt(parts(1, 9), { top: 200 + gap }),
      ...rowsAt(parts(1, 10), { top: 220 + gap }),
    ];
    expect(await tableOf(last(29))).toHaveLength(8);
    // Too far apart for one table, too near for two.
    await isNone(last(31), 8);
    const far = await readAll([last(70)]);
    expect(grids(far)).toEqual([list]);
    expect(far.lines).toHaveLength(2);
  });

  it('has rows with more than half of their cells', async () => {
    const four = [['Code', ...HEADER], ...parts(8).map((row, i) => [`K-${i}`, ...row])] as Cell[][];
    const look = { x: [50, 150, 300, 400] };
    four[4] = ['K-3', null, 'all', '4.50'];
    expect(await tableOf(rowsAt(four, look))).toEqual(four);
    four[4] = ['K-3', null, null, '4.50'];
    await isNone(rowsAt(four, look), 9);
  });

  it('has numbers set to the end, and values beside their name but in its column', async () => {
    const wider = list.map((row, r) => (r === 2 ? [...row.slice(0, 2), '1 249.00'] : row));
    expect(await tableOf(rowsAt(wider, { end: [2], x: [50, 150, 400] }))).toEqual(wider);
    // The name of the prices stands where none of them does.
    const beside = [
      ...rowsAt(list.map((row) => row.slice(0, 2))),
      run('Price', 300, 100),
      ...rowsAt(
        parts(5).map((row) => row.slice(2)),
        { x: [420], top: 120, end: [0] },
      ),
    ];
    await isNone(beside, 6);
  });

  it('has an empty column, or one without a name', async () => {
    const five = [
      ['Code', ...HEADER, 'Note'],
      ...parts(5).map((row, i) => [`K-${i}`, ...row, null]),
    ] as Cell[][];
    const look = { x: [50, 150, 300, 400, 500] };
    expect(await tableOf(rowsAt(five, look))).toEqual(five);
    const nameless = [
      ['Code', null, 'Fits', 'Price'],
      ...five.slice(1).map((row) => row.slice(0, 4)),
    ];
    const read = await readAll([rowsAt(nameless, look)]);
    expect(read.tables[0]?.table.columns).toEqual(['Code', 'column_2', 'Fits', 'Price']);
    expect(read.notices).toEqual([{ code: 'header_renamed', page: 1, count: 1 }]);
    // One value alone between two columns belongs to neither.
    const alone = [HEADER, ...parts(9)];
    await isNone([...rowsAt(alone), run('new', 240, 120)], 10);
  });

  it('is not made of texts that stand as near as the lines of an address', async () => {
    const two = [
      ['Hadley Tools', 'Brindle Lane Catering'],
      ['14 Foundry Yard', '22 Mill Lane'],
      ['ZZ4 7QT Marlow', 'ZX9 2AT Saltmarsh'],
    ];
    await isNone(rowsAt(two, { step: 12, x: [50, 300] }), 3);
    // Numbers under a name are a table at any distance.
    expect(await tableOf(rowsAt(list, { step: 12 }))).toEqual(list);
  });

  it('is no list', async () => {
    const marks = ['Wash the car', 'Paint the fence', 'Mow the lawn'].map((text) => ['•', text]);
    await isNone(rowsAt(marks, { x: [50, 62] }), 0);
  });

  it('is uncertain under a header that is turned', async () => {
    const turned = run('Weight', 305, 95);
    turned.box = { x0: 305, x1: 315, y0: 60, y1: 95 };
    const read = await readAll([[turned, ...rowsAt([['Part', 'Fits', null], ...parts(5)])]]);
    expect(read.tables).toEqual([]);
    expect(read.notices).toMatchObject([{ code: 'table_uncertain' }]);
  });

  it('is read from right to left when its header is', async () => {
    const arabic = [
      ['السعر', 'الاسم', 'الرقم'],
      ['9.50', 'خبز', '101'],
      ['7.25', 'حليب', '102'],
    ];
    const runs = rowsAt(arabic, { end: [0, 1, 2], x: [150, 300, 450] }).map((one) => ({
      ...one,
      dir: /\d/.test(one.text) ? ('ltr' as const) : ('rtl' as const),
    }));
    expect(await tableOf(runs)).toEqual(arabic.map((row) => row.toReversed()));
  });

  it('of 500 columns goes, one more does not', async () => {
    // Another name for each: the same ones again would be tables beside each other.
    const nameOf = (c: number) => [...`${c}`].map((digit) => 'abcdefghij'[Number(digit)]).join('');
    const many = (count: number) =>
      ['name', '1', '2'].map((text, r) =>
        Array.from({ length: count }, (_, c) => (r === 0 ? nameOf(c) : `${text}${c % 10}`)),
      );
    const look = (count: number) => ({ x: Array.from({ length: count }, (_, c) => 20 * c) });
    const read = await readAll([rowsAt(many(500), look(500))]);
    expect(read.tables[0]?.table.columns).toHaveLength(500);
    await isNone(rowsAt(many(501), look(501)), 3);
  });
});

describe('a wrapped cell', () => {
  const list: Cell[][] = [
    ['No.', 'Name', 'Address', 'Phone'],
    ['1', 'Anna Lindgren', 'Bridge Street 14,', '070-1'],
    ['2', 'The Corner', 'Hill Road 7, second', '070-2'],
    ['3', 'Karl Berg', 'Mill Lane 3', '070-3'],
  ];
  const look = { x: [50, 80, 160, 280] };
  const steps = (gaps: number[], rows: Cell[][]): TextRun[] => {
    let y = 100;
    return rows.flatMap((row, i) => {
      y += gaps[i - 1] ?? 0;
      return rowsAt([row], { ...look, top: y });
    });
  };
  const lines = [
    list[0] as Cell[],
    list[1] as Cell[],
    [null, null, 'flat number 12', null],
    list[2] as Cell[],
    [null, 'Bookshop', 'floor, by the stairs', null],
    list[3] as Cell[],
  ];

  it('is one, with one space, and its place is around all its lines', async () => {
    const read = await readAll([steps([20, 12, 20, 12, 20], lines)]);
    expect(read.notices).toEqual([]);
    expect(grids(read)[0]?.slice(1)).toEqual([
      ['1', 'Anna Lindgren', 'Bridge Street 14, flat number 12', '070-1'],
      ['2', 'The Corner Bookshop', 'Hill Road 7, second floor, by the stairs', '070-2'],
      list[3],
    ]);
    const box = read.tables[0]?.places[0]?.[2]?.box;
    expect(box?.y0).toBeCloseTo((120 - RUN_RULES.above * 10) / HEIGHT);
    expect(box?.y1).toBeCloseTo((132 + RUN_RULES.below * 10) / HEIGHT);
  });

  it('is uncertain when its line is as far as a row, or could be one', async () => {
    await isNone(steps([14, 12, 14, 12, 14], lines), 6);
    // Runs in all columns: two rows that stand together.
    const pairs = [
      ...list.slice(0, 2),
      ['2', 'The Corner', 'Hill Road 7', '070-2'],
      ...list.slice(3),
    ];
    await isNone(steps([20, 12, 20], pairs), 4);
    // The next word had room: it was no wrapped text.
    const short = lines
      .with(3, ['2', 'Joe', 'Hill Road 7, second', '070-2'])
      .with(4, [null, 'Lee', null, null]);
    await isNone(steps([20, 12, 20, 12, 20], short), 6);
    // A second item under the first.
    const items = [
      ['No.', 'Item', 'Count'],
      ['1', 'Hammer', '2'],
      [null, 'Nails', '50'],
      ['2', 'Saw', '1'],
      [null, 'Screws', '20'],
    ];
    await isNone(steps([20, 12, 20, 12], items), 5);
    // Texts in all columns, but nearer than the rows, and none had room in the line over it.
    const two = [
      ['Kind', 'Address'],
      ['sale', 'Bridge Street 14'],
      ['long word', 'Harbour Street 26 at the'],
      ['another', 'workshop entrance'],
    ];
    await isNone(
      rowsAt(two.slice(0, 3), { x: [50, 150] }).concat(
        rowsAt([two[3] as Cell[]], { x: [50, 150], top: 158 }),
      ),
      4,
    );
    // Lines that run into each other: the texts of a row stand at different heights.
    await isNone(steps([20, 6, 20, 6, 20], lines), 6);
  });

  it('is uncertain when the word itself was broken', async () => {
    const broken = lines.with(1, ['1', 'Anna Lindgren', 'anna.lindgren@exa', '070-1']);
    await isNone(steps([20, 12, 20, 12, 20], broken), 6);
    const hyphen = lines.with(1, ['1', 'Anna Lindgren', 'Bridge Street-', '070-1']);
    await isNone(steps([20, 12, 20, 12, 20], hyphen), 6);
  });

  it('stands in the header too', async () => {
    const header = [['Article', 'Name', 'Price'], ['number', null, 'with VAT'], ...parts(3)];
    const x = [50, 105, 200];
    const runs = header.flatMap((row, r) =>
      rowsAt([row], { x, top: r < 2 ? 100 + 12 * r : 92 + 20 * r }),
    );
    expect((await tableOf(runs))?.[0]).toEqual(['Article number', 'Name', 'Price with VAT']);
  });
});

describe('what stands in and around a table', () => {
  const list = [HEADER, ...parts(5)];

  it('is another table', async () => {
    const other = [
      ['Service', 'Price'],
      ['Repair', '20.00'],
      ['Cleaning', '15.00'],
    ];
    const runs = [
      run('Parts', 50, 80, 14),
      ...rowsAt(list),
      run('Services', 50, 240, 14),
      ...rowsAt(other, { x: [50, 350], top: 260 }),
    ];
    const read = await readAll([runs]);
    expect(grids(read)).toEqual([list, other]);
    expect(texts(read)).toEqual(['Parts', 'Services']);
    // The same columns, but a header of its own.
    const again = [
      ...rowsAt(list),
      run('Used parts', 50, 230, 14),
      ...rowsAt([HEADER, ...parts(3, 20)], { top: 250 }),
    ];
    expect(grids(await readAll([again]))).toEqual([list, [HEADER, ...parts(3, 20)]]);
  });

  it('is another table beside it with the same names: a row would hold two of theirs', async () => {
    const two = [
      ['Part', 'Price', 'Part', 'Price'],
      ['Bell', '1.50', 'Lamp', '2.50'],
      ['Oil', '3.50', 'Rack', '4.50'],
      ['Tube', '5.50', 'Rim', '6.50'],
    ];
    await isNone(rowsAt(two, { x: [50, 120, 300, 400] }), 4);
    const names = [['Part', 'Price', 'Fits', 'Price'], ...two.slice(1)];
    const read = await readAll([rowsAt(names, { x: [50, 120, 300, 400] })]);
    expect(read.tables[0]?.table.columns).toEqual(['Part', 'Price', 'Fits', 'Price_2']);
  });

  it('is a heading inside of it: uncertain, with the rows after it', async () => {
    const inside = (heading: TextRun) => [
      ...rowsAt(list),
      heading,
      ...rowsAt(parts(3, 20), { top: 240 }),
    ];
    for (const heading of [
      wide('Wheels', 220),
      run('Wheels', 50, 220),
      run('Wheels', 200, 220, 14),
    ]) {
      const read = await readAll([inside(heading)]);
      expect(read.tables).toEqual([]);
      expect(read.notices).toEqual([{ code: 'table_uncertain', page: 1, count: 10 }]);
      expect(read.lines).toHaveLength(10);
    }
    // Words without a number after it are rows as well, and no header.
    const words = [
      ...rowsAt(list),
      wide('Wheels', 220),
      ...rowsAt([['Bell', 'all', 'free'], ...parts(3, 20)], { top: 240 }),
    ];
    expect((await readAll([words])).tables).toEqual([]);
  });

  it('is a total line, which is none of its rows', async () => {
    const total = [run('Total for all of the parts', 100, 220), run('62.50', 300, 220)];
    const read = await readAll([[...rowsAt(list), ...total]]);
    expect(grids(read)).toEqual([list]);
    expect(texts(read)).toEqual(['Total for all of the parts 62.50']);
  });

  it('is prose beside it', async () => {
    const prose = Array.from({ length: 12 }, (_, i) =>
      run(`words of line ${'abcdefghijkl'[i]} that run on and`, 50, 95 + 13.5 * i),
    );
    const read = await readAll([[...prose, ...rowsAt(list, { x: [300, 400, 500] })]]);
    expect(grids(read)).toEqual([list]);
    expect(texts(read)).toEqual(prose.map(({ text }) => text));
    // On the same lines nobody can tell it from a column of the table.
    const same = prose.map((one, i) => run(one.text, 50, 100 + 13.5 * i));
    const both = await readAll([[...same, ...rowsAt(list, { x: [300, 400, 500], step: 13.5 })]]);
    expect(both.tables).toEqual([]);
  });

  it('is no prose beside it when it stands between its columns, or under its own name', async () => {
    const story = [
      'words of a text',
      'that goes on in',
      'the next line of',
      'one column only',
      'with five lines',
    ];
    const long = [
      run('Note', 150, 100),
      ...story.map((text, i) => run(text, 150, 113.5 + 13.5 * i)),
    ];
    const rows = rowsAt(
      [
        ['Part', 'Price'],
        ['a', '1.50'],
        ['b', '2.50'],
        ['c', '3.50'],
      ],
      { x: [50, 300], step: 21 },
    );
    const left = rows.map((one) => ({
      ...one,
      box: { ...one.box, x0: one.box.x0 + 250, x1: one.box.x1 + 250 },
    }));
    // Read without the column between them, the others would be a table that lacks it.
    for (const runs of [rows, left]) {
      const read = await readAll([[...runs, ...long]]);
      expect(read.tables).toEqual([]);
    }
  });

  it('is prose in two columns, which is no table and is read column by column', async () => {
    const side = (name: string, x: number, off = 0) =>
      Array.from({ length: 8 }, (_, i) =>
        run(`${name} ${'abcdefgh'[i]} words of a text that goes on`, x, 100 + off + 13.5 * i),
      );
    for (const off of [0, 5]) {
      const [left, right] = [side('left', 50), side('right', 320, off)];
      const read = await isNone([...left, ...right], 0);
      expect(texts(read)).toEqual([...left, ...right].map(({ text }) => text));
    }
  });

  it('is text of many words in every column: still its rows', async () => {
    const rows = [
      ['Things we have for you', 'Where to look for them'],
      ...Array.from({ length: 6 }, (_, i) => [`Long garden hose ${i}`, 'kept in the shed']),
    ];
    expect(await tableOf(rowsAt(rows, { x: [50, 300] }))).toEqual(rows);
    // As near as lines of prose it is not certain, but its rows are not torn apart.
    const near = await isNone(rowsAt(rows, { x: [50, 300], step: 12 }), 7);
    expect(texts(near)).toEqual(rows.map((row) => row.join(' ')));
  });
});

// ---------- over pages ----------

describe('a table over pages', () => {
  const [top, step] = [100, 20];
  const page = (rows: Cell[][], ...others: TextRun[]) => [
    ...rowsAt(rows, { top, step }),
    ...others,
  ];
  const foot = (n: number) => run(`Page ${n} of 3`, 270, 780, 8);
  const head = (n: number) => [run('Hadley Tools', 50, 30, 8), run(`Sheet ${n}`, 500, 30, 8)];

  /** One table in one call, and the same in calls of one and two pages. */
  async function overCalls(pages: Page[]): Promise<Read> {
    const { rests: _, ...whole } = await readAll(pages);
    for (const perCall of [1, 2]) {
      const { rests: _, ...inCalls } = await readAll(pages, perCall);
      expect(inCalls).toEqual(whole);
    }
    return whole;
  }

  it('goes on, with its header or without, with heads and page numbers', async () => {
    const all = [HEADER, ...parts(9)];
    const [one, two, three] = [parts(3), parts(3, 4), parts(3, 7)];
    const cases = [
      [page([HEADER, ...one]), page([HEADER, ...two]), page([HEADER, ...three])],
      [page([HEADER, ...one]), page(two), page(three)],
      [
        page([HEADER, ...one], ...head(1), foot(1)),
        page([HEADER, ...two], ...head(2), foot(2)),
        page(three, ...head(3), foot(3)),
      ],
    ];
    for (const [i, pages] of cases.entries()) {
      const read = await overCalls(pages);
      expect(read.notices).toEqual([]);
      expect(grids(read)).toEqual([[HEADER, ...one, ...parts(3, 4), ...parts(3, 7)]]);
      expect(all).toHaveLength(10);
      expect(read.tables[0]?.page).toBe(1);
      expect(read.tables[0]?.places.map((row) => row[0]?.page)).toEqual([
        1, 1, 1, 2, 2, 2, 3, 3, 3,
      ]);
      const running = [1, 2, 3].flatMap((n) => [`Hadley Tools Sheet ${n}`, `Page ${n} of 3`]);
      expect(texts(read)).toEqual(i === 2 ? running : []);
    }
  });

  it('begins with rows at the end of a page that are none yet', async () => {
    for (const waiting of [[HEADER], [HEADER, ...parts(1)]]) {
      const rest = parts(4, waiting.length);
      const read = await overCalls([page(waiting, foot(1)), page(rest, foot(2))]);
      expect(grids(read)).toEqual([[...waiting, ...rest]]);
      expect(read.tables[0]?.page).toBe(1);
      expect(texts(read)).toEqual(['Page 1 of 3', 'Page 2 of 3']);
      const { rests, tables } = await readAll([page(waiting), page(rest)], 1);
      expect(rests[0]?.tables?.waiting?.lines).toHaveLength(waiting.length);
      expect(tables).toHaveLength(1);
      // They stay lines of their page when nothing goes on.
      for (const next of [[wide('Other', 100)], 'unread' as const, []]) {
        const alone = await overCalls([page(waiting), next, [wide('Last', 100)]]);
        expect(alone.tables).toEqual([]);
        expect(texts(alone).slice(0, waiting.length)).toEqual(waiting.map((row) => row.join(' ')));
        expect(alone.lines[0]).toMatchObject({ line: 1, page: 1 });
      }
    }
  });

  // The last row waits here, as its first cell could go on on the next page.
  const hoses = (count: number, from = 1): string[][] =>
    Array.from({ length: count }, (_, i) => [
      `Long hose of ${from + i} m`,
      'all of it',
      `${from + i}.50`,
    ]);

  it('goes on over running feet that stand in columns', async () => {
    const feet = () => [run('Hadley Tools', 50, 780, 8), run('Confidential', 300, 780, 8)];
    const read = await overCalls([
      page([HEADER, ...hoses(3)], ...feet()),
      page(hoses(3, 4), ...feet()),
      page([HEADER, ...hoses(3, 7)], ...feet()),
    ]);
    expect(grids(read)).toEqual([[HEADER, ...hoses(9)]]);
    expect(texts(read)).toEqual(Array(3).fill('Hadley Tools Confidential'));
    expect(read.notices).toEqual([]);
    // Feet on a page without a table are no header of what the next page begins with.
    const town = [
      ['Name', 'Town'],
      ['Anna', 'Lillvik'],
      ['Karl', 'Marlow'],
    ];
    const after = await overCalls([
      [wide('A letter', 100), ...feet()],
      [...rowsAt(town, { x: [50, 300] }), ...feet()],
    ]);
    expect(grids(after)).toEqual([town]);
    expect(after.notices).toEqual([]);
  });

  it('ends over the beginning of another one at the foot of its page', async () => {
    const other = [
      ['Service', 'Where'],
      ['Repair', 'Marlow'],
      ['Cleaning', 'Lillvik'],
      ['Wash', 'Marlow'],
    ];
    const x = [50, 300];
    for (const count of [1, 2]) {
      const first = page(
        [HEADER, ...hoses(3)],
        run('Services', 50, 235, 14),
        ...rowsAt(other.slice(0, count), { x, top: 260 }),
      );
      const read = await overCalls([first, rowsAt(other.slice(count), { x })]);
      // `Repair` could be the rest of the last hose as well, so that row is a line.
      expect(grids(read)).toEqual([[HEADER, ...hoses(2)], other]);
      expect(texts(read)).toEqual(['Services', ...hoses(1, 3).map((row) => row.join(' '))]);
      expect(read.notices).toEqual([{ code: 'table_uncertain', page: 1, count: 1 }]);
      // Nothing is lost when no page goes on with them.
      const lost = await overCalls([first, 'unread', [wide('Last', 100)]]);
      expect(grids(lost)).toEqual([[HEADER, ...hoses(2)]]);
      expect(texts(lost).slice(0, -1).sort()).toEqual(
        [
          'Services',
          ...hoses(1, 3).map((row) => row.join(' ')),
          ...other.slice(0, count).map((row) => row.join(' ')),
        ].sort(),
      );
    }
  });

  it('loses no row when other texts in columns come under it', async () => {
    const feet = [
      ['Hadley Tools', 'Bank of Marlow'],
      ['Mill Lane 3', 'Account 12'],
      ['Marlow', 'Branch 4'],
    ];
    const read = await overCalls([
      page([HEADER, ...hoses(3)], ...rowsAt(feet, { x: [50, 300], top: 750, step: 9, size: 7 })),
      [wide('Last', 100)],
    ]);
    expect(grids(read)).toEqual([[HEADER, ...hoses(2)]]);
    expect(texts(read).slice(0, 4)).toEqual([...hoses(1, 3), ...feet].map((row) => row.join(' ')));
    expect(read.notices).toEqual([
      { code: 'table_uncertain', page: 1, count: 1 },
      { code: 'table_uncertain', page: 1, count: 3 },
    ]);
  });

  it('ends where another text, a page that cannot be read or other columns come', async () => {
    const one = page([HEADER, ...parts(3)]);
    const rows = parts(4, 4);
    // Its rows would have the first as their header if they were a table of their own.
    const words = [
      ['Bell', 'all', 'free'],
      ['Lamp', 'all', 'free'],
      ['Oil', 'all', 'free'],
    ];
    for (const own of [rows, words]) {
      for (const pages of [
        [one, page(own, wide('A line that is on no other page', 60))],
        [one, 'unread' as const, page(own)],
        [one, [], page(own)],
        [page([HEADER, ...parts(3)], run('Not on the next page', 50, 780)), page(own)],
      ]) {
        const read = await overCalls(pages);
        expect(grids(read)).toEqual([[HEADER, ...parts(3)]]);
        expect(read.notices).toEqual([
          { code: 'table_uncertain', page: pages.length, count: own.length },
        ]);
      }
    }
    const moved = await overCalls([one, rowsAt(rows, { x: [70, 175, 330] })]);
    expect(grids(moved)).toEqual([[HEADER, ...parts(3)]]);
    const other = [
      ['Service', 'Price'],
      ['Repair', '20.00'],
      ['Cleaning', '15.00'],
    ];
    const two = await overCalls([one, rowsAt(other, { x: [50, 350] })]);
    expect(grids(two)).toEqual([[HEADER, ...parts(3)], other]);
    // Names over the same columns, one of them the same, are the header of another table.
    const named = [
      ['Service', 'Fits', 'Price'],
      ['Repair', 'here', '20.00'],
      ['Oil', 'here', '15.00'],
    ];
    expect(grids(await overCalls([one, page(named)]))).toHaveLength(2);
    // None the same: a row of words, or a header? Not certain.
    const strange = await overCalls([one, page([['Service', 'Where', 'Cost'], ...rows])]);
    expect(strange.tables).toHaveLength(1);
    expect(strange.notices).toMatchObject([{ code: 'table_uncertain', page: 2, count: 5 }]);
  });

  it('stays one when a later page breaks its rules, whose rows are lines', async () => {
    const pages = [
      page([HEADER, ...parts(3)]),
      [...page(parts(3, 4)), wide('Wheels', 160), ...rowsAt(parts(2, 7), { top: 180 })],
      page([
        ['Bell', 'all', 'free'],
        ['Lamp', 'all', 'free'],
        ['Oil', 'all', 'free'],
      ]),
      page([HEADER, ...parts(3)]),
    ];
    const read = await overCalls(pages);
    expect(grids(read)).toEqual([
      [HEADER, ...parts(3)],
      [HEADER, ...parts(3)],
    ]);
    expect(read.tables.map(({ number, page: on }) => [number, on])).toEqual([
      [1, 1],
      [2, 4],
    ]);
    expect(read.notices).toEqual([
      { code: 'table_uncertain', page: 2, count: 6 },
      { code: 'table_uncertain', page: 3, count: 3 },
    ]);
  });

  it('gives a row that was cut by the end of the page as lines, with its rest', async () => {
    const header = ['No.', 'Name', 'Address'];
    const rows = [
      ['1', 'Anna Lindgren', 'Bridge Street 14, up'],
      ['2', 'The Corner', 'Hill Road 7, second'],
    ];
    const x = [50, 80, 160];
    const next = rowsAt(
      [
        [null, 'Bookshop', 'floor, by the stairs'],
        ['3', 'Karl Berg', 'Mill Lane 3'],
      ],
      { x },
    );
    const read = await overCalls([rowsAt([header, ...rows], { x }), next]);
    expect(grids(read)).toEqual([[header, ...rows.slice(0, 1)]]);
    expect(read.notices).toEqual([
      { code: 'table_uncertain', page: 1, count: 1 },
      { code: 'table_uncertain', page: 2, count: 2 },
    ]);
  });

  it('takes no name that goes over two lines for a running head', async () => {
    const page = (n: number) => [
      run('Price with', 50, 60),
      ...rowsAt([['VAT', 'Fits', 'Price'], ...parts(3, n)], { top: 74, step: 24 }),
    ];
    const read = await overCalls([page(1), page(4), page(7)]);
    expect(read.tables).toEqual([]);
    expect(read.notices.map(({ code }) => code)).toEqual(Array(3).fill('table_uncertain'));
  });

  it('is as uncertain under its repeated header as it was before', async () => {
    const bad: Cell[][] = [HEADER, ...parts(4)];
    bad[3] = ['Heading over all of the columns of it', null, null];
    const read = await overCalls([page(bad), page([HEADER, ...parts(3, 5)])]);
    expect(read.tables).toEqual([]);
    expect(read.notices.map(({ page }) => page)).toEqual([1, 2]);
  });

  it('is no table with text in it that is perhaps hidden: its rows are marked lines', async () => {
    const all = [HEADER, ...parts(4)];
    const mark = (runs: TextRun[], at: number) =>
      runs.map((one, i): TextRun => (i === at ? { ...one, maybeHidden: true } : one));
    const marked = ({ lines }: Read) =>
      lines.filter(({ maybeHidden }) => maybeHidden).map(({ text }) => text);
    // In a cell and in the header.
    for (const [at, text] of [
      [4, 'Part a1 large wheels 1.50'],
      [1, 'Part Fits Price'],
    ] as const) {
      const read = await overCalls([mark(rowsAt(all), at)]);
      expect(read.tables).toEqual([]);
      expect(read.lines).toHaveLength(all.length);
      expect(marked(read)).toEqual([text]);
      expect(read.notices).toEqual([{ code: 'table_uncertain', page: 1, count: all.length }]);
    }
    // In a row on the next page, and in rows that wait there for the header to end.
    const next = await overCalls([page(all), mark(page(parts(3, 5)), 2)]);
    expect(grids(next)).toEqual([all]);
    expect(marked(next)).toHaveLength(1);
    expect(next.notices).toEqual([{ code: 'table_uncertain', page: 2, count: 3 }]);
    const waits = await overCalls([mark(page([HEADER, ...parts(1)]), 4), page(parts(3, 2))]);
    expect(waits.tables.flatMap(({ table }) => table.rows.flat())).not.toContain('large wheels');
    expect(marked(waits)).toHaveLength(1);
  });

  it('ends when what is known of it does not fit into the state', async () => {
    const long = (n: number) => `${'long name '.repeat(300)}${'abcdef'[n]}`;
    const x = [50, 20_000, 40_000, 60_000, 80_000, 100_000];
    const header = Array.from({ length: 6 }, (_, c) => long(c));
    const row = (n: number) => Array.from({ length: 6 }, (_, c) => `${n}${c}`);
    const words = Array.from({ length: 6 }, () => 'word');
    const open = await overCalls([
      rowsAt([header, row(1), row(2)], { x }),
      rowsAt([words, row(3), row(4)], { x }),
    ]);
    expect(open.tables.map(({ table }) => table.rows)).toEqual([[row(1), row(2)]]);
    expect(open.notices).toEqual([{ code: 'table_uncertain', page: 2, count: 3 }]);
    const waiting = await overCalls([
      rowsAt([header, row(1)], { x }),
      rowsAt([row(2), row(3)], { x }),
    ]);
    expect(waiting.tables).toEqual([]);
    expect(waiting.notices).toContainEqual({ code: 'table_uncertain', page: 1, count: 2 });
    expect(waiting.lines).toHaveLength(4);
    // So many columns that they alone do not fit: the next page begins with nothing certain.
    const many = Array.from({ length: 300 }, (_, c) => 20.13 * c);
    const line = (text: string) => many.map(() => text);
    const names = many.map((_, c) =>
      [...`${c}`].map((digit) => 'abcdefghij'[Number(digit)]).join(''),
    );
    const broad = await overCalls([
      rowsAt([names, line('1'), line('2')], { x: many }),
      rowsAt([names.toReversed(), line('no'), line('yes')], { x: many }),
    ]);
    expect(broad.tables.map(({ table }) => table.rows)).toEqual([[line('1'), line('2')]]);
    expect(broad.notices).toEqual([{ code: 'table_uncertain', page: 2, count: 3 }]);
  });
});

it('a state of a table is checked member by member', () => {
  const numbers = { line: 7, table: 2, chars: 40 };
  const column = {
    from: 1,
    to: 2,
    edges: [1, null, 1.5],
    wide: 1,
    digits: false,
    last: null,
  };
  const open = {
    columns: [column, { ...column, from: 3, to: 4 }],
    header: [['a', null]],
    height: 10,
    distance: 20,
    cells: 4,
    filled: 4,
    wraps: false,
    rtl: false,
    isSure: true,
    number: 1,
    page: 1,
  };
  const [{ text, box, height, baseline, dir }] = [run('a', 1, 2)];
  const waiting = {
    page: 1,
    text: { width: 1, height: 1, usual: 10, rtl: false },
    lines: [{ baseline: 1, height: 10, gap: null, runs: [{ text, box, height, baseline, dir }] }],
  };
  const edge = [{ text: 'Page #', baseline: 9, foot: true }];
  const [line] = waiting.lines;
  const one = { text, box, height, baseline, dir };
  const held = {
    ...waiting,
    lines: [{ ...line, runs: [{ text, box: { ...box, x0: 1, x1: 2 }, height, baseline, dir }] }],
  };
  for (const tables of [
    { open },
    { waiting },
    { open, edge },
    { open: { ...open, held, under: waiting } },
    { waiting: { ...waiting, lines: [{ ...line, runs: [{ ...one, maybeHidden: true }] }] } },
  ]) {
    expect(restOf({ numbers, tables: { ...tables, more: 1 } })).toEqual({ numbers, tables });
  }
  const wrong = [
    null,
    {},
    { open, waiting },
    { open, edge: [{}] },
    { open: { ...open, number: 2 } },
    { open: { ...open, number: undefined } },
    { open: { ...open, wraps: 1 } },
    { open: { ...open, isSure: undefined } },
    { open: { ...open, held: {} } },
    { open: { ...open, under: {} } },
    { open: { ...open, number: undefined, page: undefined, under: waiting } },
    // Its text stands in two columns.
    { open: { ...open, held: waiting } },
    { open: { ...open, columns: [column] } },
    { open: { ...open, columns: [column, column] } },
    { open: { ...open, columns: [column, { ...column, from: '3', to: 4 }] } },
    { open: { ...open, header: [['a']] } },
    { open: { ...open, header: [['a', 1]] } },
    { open: { ...open, filled: 5 } },
    { open: { ...open, distance: null } },
    { waiting: { ...waiting, page: 0 } },
    { waiting: { ...waiting, lines: [] } },
    { waiting: { ...waiting, lines: [{ ...line, runs: [] }] } },
    { waiting: { ...waiting, lines: [{ ...line, runs: [{ text: 'a' }] }] } },
    { waiting: { ...waiting, lines: [{ ...line, runs: [{ ...one, maybeHidden: false }] }] } },
    { waiting: { ...waiting, text: {} } },
  ];
  expect(wrong.map((tables) => restOf({ numbers, tables }))).toEqual(wrong.map(() => null));
});

// ---------- documents ----------

interface Known {
  document: ExpectedDocument;
  pages: PageRead[];
}
let reading: Promise<Known[]> | undefined;
/** The runs of the made-up PDFs, read once. The page of a scan has none, whatever lies under it, as
 * pdf-runs.test.ts reads it: here it is only measured, for its picture takes long to be decoded. */
function madeUp(): Promise<Known[]> {
  reading ??= (async () => {
    const known: Known[] = [];
    for (const document of [...madeUpDocuments(), ...borderDocuments()]) {
      if (document.format !== 'pdf') continue;
      const pdf = (await openPdf(documentBytes(document), DOC_LIMITS)) as OpenPdf;
      const pages: PageRead[] = [];
      for (let page = 1; page <= pdf.pages; page++) {
        if (document.group !== 'scan' && document.group !== 'hand') {
          pages.push(await readPage(pdf, page));
          continue;
        }
        const { width, height } = (await pdf.document.getPage(page)).getViewport({ scale: 1 });
        pages.push({ width, height, kind: 'picture', runs: [], hidden: 0, unsure: 0, pictures: 1 });
      }
      await pdf.close();
      known.push({ document, pages });
    }
    return known;
  })();
  return reading;
}

describe('over the calls of a reading process', { timeout: SPAWN_TIMEOUT }, () => {
  let reader: Reader;
  beforeAll(() => {
    reader = openReader(nodeRunner(), DOC_LIMITS);
    // This process has nothing to do while the other reads; a failure shows where they are used.
    madeUp().catch(() => {});
  });
  afterAll(() => reader.close());

  /** Reads a document to its end from page `page` on, in calls of `pagesPerCall` pages. */
  async function readWhole(
    bytes: Uint8Array,
    pagesPerCall: number,
    from?: DocResume,
  ): Promise<{ whole: Read; calls: number }> {
    const own =
      pagesPerCall === DOC_LIMITS.pagesPerCall
        ? reader
        : openReader(nodeRunner(), { ...DOC_LIMITS, pagesPerCall });
    const documents: ReadDocument[] = [];
    try {
      for (let resume: DocResume | null | undefined = from; resume !== null; ) {
        const input: ReadInput = { bytes, resume };
        const result: DocResult = await own.run({ task: 'read', input });
        if (!result.ok) throw new Error(result.code);
        documents.push(result.document);
        resume = result.resume && JSON.parse(JSON.stringify(result.resume));
      }
    } finally {
      if (own !== reader) await own.close();
    }
    return { whole: joined(documents), calls: documents.length };
  }

  it('the two documents whose table runs over the end of a call are read whole', async () => {
    for (const document of borderDocuments()) {
      const bytes = documentBytes(document);
      const [expected] = document.tables;
      const { whole, calls } = await readWhole(bytes, 25);
      expect(calls).toBe(2);
      expect(grids(whole)).toEqual([[expected?.table.columns, ...(expected?.table.rows ?? [])]]);
      expect(whole.tables[0]?.page).toBe(25);
      expect(whole.notices).toEqual([]);
    }
  });

  it('gives what waited when the last page cannot be read', async () => {
    const file = new PdfWriter();
    const row = (cells: string[], y: number) =>
      cells.map((cell, c) => write(cell, 20 + 100 * c, y)).join('');
    file.page(row(['Part', 'Price'], 60) + row(['Bell', '4.50'], 40));
    file.page(row(['Lamp', '9.50'], 280) + row(['Oil', '2.50'], 260));
    const bytes = file.bytes();
    const { whole } = await readWhole(bytes, 25);
    expect(grids(whole)).toEqual([
      [
        ['Part', 'Price'],
        ['Bell', '4.50'],
        ['Lamp', '9.50'],
        ['Oil', '2.50'],
      ],
    ]);
    // As the caller leaves it when the last page ended its process.
    const first = openReader(nodeRunner(), { ...DOC_LIMITS, pagesPerCall: 1 });
    const result = await first.run({ task: 'read', input: { bytes } });
    await first.close();
    if (!result.ok || !result.resume) throw new Error('no state');
    expect(result.document.lines).toEqual([]);
    const ended = { ...result.resume, page: 3, ended: 1, broken: true } as DocResume;
    const { whole: rest, calls } = await readWhole(bytes, 25, ended);
    expect(calls).toBe(1);
    expect(texts(rest)).toEqual(['Part Price', 'Bell 4.50']);
  });
});

describe('the made-up PDFs', () => {
  let known: Known[] = [];
  beforeAll(async () => {
    known = await madeUp();
  });
  const inClean = () => known.filter(({ document }) => document.group === 'clean');

  it('have no wrong cell, and their clean tables are found whole', async () => {
    let [whole, wanted, found] = [0, 0, 0];
    const wrong: string[] = [];
    for (const { document, pages } of known) {
      const read = await readAll(pages);
      const calls = await readAll(pages, 1);
      expect(joined([calls])).toEqual(joined([read]));
      found += read.tables.length;
      if (document.group === 'clean') {
        expect(read.tables.length).toBeLessThanOrEqual(document.tables.length);
        for (const [t, { table }] of document.tables.entries()) {
          wanted++;
          const own = read.tables[t]?.table;
          const all = [table.columns, ...table.rows];
          const given = own ? [own.columns, ...own.rows] : [];
          given.forEach((row, r) => {
            row.forEach((cell, c) => {
              if (cell !== all[r]?.[c]) wrong.push(`${document.id} ${t} ${r} ${c} ${cell}`);
            });
          });
          if (given.length === all.length) whole++;
        }
        continue;
      }
      const rows = document.tables.flatMap(({ table }) => table.rows);
      const printed = pages.flatMap(({ runs }) =>
        rowsOf(runs).map((line) => line.runs.map(({ text }) => text)),
      );
      for (const row of read.tables.flatMap(({ table }) => table.rows)) {
        const cells = row.filter((cell) => cell !== null);
        const isOfOne = rows.some((one) => cells.every((cell) => one.includes(cell)));
        const isPrinted = printed.some((line) => cells.every((cell) => line.includes(cell)));
        if (!isOfOne && !isPrinted) {
          wrong.push(`${document.id} ${row.join(' | ')}`);
        }
      }
    }
    console.log(
      `PDF tables: ${wrong.length} wrong cells in ${found} found tables; ${whole} of ${wanted} clean tables whole`,
    );
    expect(wrong).toEqual([]);
    expect(whole).toBeGreaterThanOrEqual(0.9 * wanted);
  });

  it('never have a cell in a wrong column after a small change of a page', async () => {
    // The same numbers every time (mulberry32).
    let seed = 8;
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
    /** Where each run of a table stands in it: row 0 is the header. */
    const placesOf = ({ document, pages }: Known) => {
      const out = new Map<TextRun, { table: number; row: string; column: number }>();
      pages.forEach(({ runs, width, height }, p) => {
        document.tables.forEach(({ table, places }, t) => {
          places.forEach((row, r) => {
            row.forEach((place, column) => {
              if (place?.page !== p + 1 || !place.box) return;
              const { box } = place;
              for (const one of runs) {
                const x = (one.box.x0 + one.box.x1) / 2 / width;
                const y = (one.box.y0 + one.box.y1) / 2 / height;
                if (x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1) {
                  out.set(one, { table: t, row: `${r}`, column });
                }
              }
            });
          });
          for (const one of runs) {
            const column = table.columns.indexOf(one.text);
            if (column >= 0 && !out.has(one)) out.set(one, { table: t, row: 'header', column });
          }
        });
      });
      return out;
    };
    const documents = inClean().map((one) => ({ ...one, truth: placesOf(one) }));
    const wrong: string[] = [];
    let [cells, tables] = [0, 0];
    for (let i = 0; i < 100; i++) {
      const { document, pages, truth } = pick(documents);
      const p = pick(
        [...pages.keys()].filter((at) => pages[at]?.runs.some((one) => truth.has(one))),
      );
      const { runs, width, height } = pages[p] as PageRead;
      const inTable = runs.filter((one) => truth.has(one));
      const [one, two] = [pick(inTable), pick(inTable)];
      const change = pick(['moved', 'left out', 'swapped'] as const);
      const where = new Map(truth);
      const moveTo = (from: TextRun, x: number, y: number): TextRun => ({
        ...from,
        baseline: from.baseline + y,
        box: {
          x0: from.box.x0 + x,
          x1: from.box.x1 + x,
          y0: from.box.y0 + y,
          y1: from.box.y1 + y,
        },
      });
      const changed = runs.flatMap((own): TextRun[] => {
        if (change === 'left out') return own === one ? [] : [own];
        let next = own;
        if (change === 'moved' && own === one) {
          next = moveTo(own, 6 * random() - 3, 6 * random() - 3);
          where.set(next, truth.get(own) as { table: number; row: string; column: number });
        } else if (change === 'swapped' && (own === one || own === two)) {
          const to = own === one ? two : one;
          next = moveTo(own, to.box.x0 - own.box.x0, to.baseline - own.baseline);
          where.set(next, truth.get(to) as { table: number; row: string; column: number });
        }
        return [next];
      });
      if (change === 'swapped') changed.reverse();
      const all = pages.map((page, at) => (at === p ? { ...page, runs: changed } : page));
      const read = await readAll(all);
      tables += read.tables.length;
      for (const { table, places } of read.tables) {
        table.rows.forEach((row, r) => {
          const rowsHere = new Set<string>();
          row.forEach((cell, c) => {
            const place = places[r]?.[c];
            if (cell === null || !place?.box) return;
            cells++;
            const { box } = place;
            const page = all[place.page - 1] as PageRead;
            const inside = page.runs.filter((own) => {
              const x = (own.box.x0 + own.box.x1) / 2 / width;
              const y = (own.box.y0 + own.box.y1) / 2 / height;
              return x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;
            });
            const isRight =
              inside.length > 0 && inside.every((own) => where.get(own)?.column === c);
            for (const own of inside) rowsHere.add(where.get(own)?.row ?? 'none');
            if (!isRight) wrong.push(`${i} ${document.id} ${change} ${r} ${c} ${cell}`);
          });
          if (rowsHere.size > 1) wrong.push(`${i} ${document.id} ${change} ${r}: two rows`);
        });
      }
    }
    console.log(`100 small changes: ${tables} tables found, ${cells} cells, ${wrong.length} wrong`);
    expect(wrong).toEqual([]);
    expect(tables).toBeGreaterThan(50);
  });
});
