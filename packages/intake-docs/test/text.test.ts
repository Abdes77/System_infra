// @vitest-environment node
// Plain text (design 10.1, "Text"), read in the reading process, and the parts every reader uses:
// the collector and the names of columns.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Collector } from '../src/collect.ts';
import { columnNames } from '../src/columns.ts';
import type { ReadPart, ReadState } from '../src/process/protocol.ts';
import {
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
  scoreExtraction,
} from '../src/testing/index.ts';
import type { DocLine, DocNotice, DocResult, FoundTable, ReadDocument } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

const lines = (...all: string[]) => all.join('\n');

/** Each is read once, all in one process. */
const TEXTS = {
  tab: lines('Item\tPrice', 'Hose\t5', 'Rake\t7'),
  semicolon: lines('Item;Price', 'Hose;5', 'Rake;7'),
  pipe: lines('Item|Price', 'Hose|5', 'Rake|7'),
  comma: lines('Item,Price', 'Hose,5', 'Rake,7'),
  markdown: lines('| Item | Price |', '|---|:-:|', '| Hose | 5 |', '| Rake | |'),
  'half a frame': lines('|a|b', '|c|d', 'e|f|g'),
  'comma, one line uneven': lines('Item,Price', 'Hose,5', 'Rake,7', 'closed on Monday'),
  'comma, a space after one': lines('Item,Price', 'Hose, green', 'Rake,7'),
  'comma, a line ends with one': lines('Hello,', 'see the list,', 'best wishes,'),
  'decimal commas': lines('Bulle 2,50', 'Kaka 3,00', 'Limpa 41,50'),
  'decimal commas under a header': lines('Fika,pris', 'Bulle 2,50', 'Kaka 3,00'),
  'decimal commas, thousands': lines('Möbel,pris', 'Soffa 1234,50', 'Stol 2450,00'),
  'decimal commas after kr': lines('Fika,pris', 'Bulle kr2,50', 'Kaka kr3,00'),
  'decimal commas first': lines('Pris,fika', '2,50 Bulle', '3,00 Kaka'),
  'commas and dashes': lines('Bulle 2,-', 'Kaka 3,-', 'Limpa 41,-'),
  'commas and dashes under a header': lines('Fika,pris', 'Bulle 2,-', 'Kaka 3,-'),
  'comma and two numbers': lines('Count,Size', '2,50', '12,75'),
  'comma and numbers': lines('Item,Date,Count,Price', 'Hose,2026-01-05,12,3.50', 'Rake,,2,7'),
  'two lines': lines('Item;Price', 'Hose;5'),
  'three lines, one blank between': lines('Item;Price', 'Hose;5', '', 'Rake;7'),
  uneven: lines('Item;Price', 'Hose;5', 'Rake;7;new'),
  'uneven after a table': lines(
    'List',
    'Item;Price',
    'Hose;5',
    'Rake;7',
    'a;b;c',
    'd;e',
    'f;g',
    'h;i',
  ),
  'uneven before a table': lines('Item;Price', 'Hose;5;new', 'Rake;7;old', 'Spade;9;old'),
  'uneven in one separator, even in another': lines('a\tb', 'c\td\te;f', 'g\th\ti;j', 'k\tl\tm;n'),
  'one column over a rule': lines('bread|', '-|-', 'milk|'),
  'one column': lines('- bread;', '- milk;', '- cheese;'),
  'two tables': lines('A;B', '1;2', '3;4', '', 'C\tD', '5\t6', '7\t8'),
  'quotes around separators': lines('Item;Price', '"Hose; green";5', 'Rake;7'),
  'quotes that keep the count': lines('Item;Price', '"Hose;5"', 'Rake;7'),
  'quotes over a line end': lines('Item;Price', 'Hose;"5', '6";7', 'Rake;7'),
  'quotes inside parts': lines('Item;Size', '"Hose";5"', 'Rake;7"'),
  'names and spaces': lines(' Item ;;Item;Item', '  Hose;;5;', 'Rake; ;7;x'),
  'line ends': 'one\r\ntwo\rthree\n\n  \r\n\r\r four\u2028still four \r\n',
  'marks and controls': '\ufeffa\fb\u00ad\u202ec',
  blank: ' \n\t\r\n',
  'only a mark': '\ufeff',
  wide: Array(3).fill(Array(501).fill('a').join(';')).join('\n'),
  'not so wide': Array(3).fill(Array(500).fill('a').join(';')).join('\n'),
} satisfies Record<string, string>;
type Name = keyof typeof TEXTS;

const encode = (text: string) => new TextEncoder().encode(text);
const latin1 = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

describe('a text', () => {
  const runner = nodeRunner();
  const read = new Map<string, DocResult>();
  const madeUp = madeUpDocuments().filter(({ format }) => format === 'text');
  let guessed: DocResult | undefined;
  let marked: DocResult | undefined;

  beforeAll(async () => {
    const names = Object.keys(TEXTS) as Name[];
    const utf16 = Uint8Array.from([0xff, 0xfe, ...latin1('S\0m\0\xf6\0r\0\t\0\x35\0')]);
    const inputs = [
      ...names.map((name) => ({ bytes: encode(TEXTS[name]), hint: 'text' as const })),
      ...madeUp.map((document) => ({ bytes: documentBytes(document), hint: document.hint })),
      { bytes: latin1('Sm\xf6r 5 \x80') },
      { bytes: utf16 },
    ];
    const results = await readMany(inputs, { runner });
    [...names, ...madeUp.map(({ id }) => id)].forEach((name, i) => {
      read.set(name, results[i] as DocResult);
    });
    [guessed, marked] = results.slice(-2);
  }, SPAWN_TIMEOUT);

  afterAll(() => {
    expect(runner.pids).toHaveLength(1);
  });

  function document(result: DocResult | undefined): ReadDocument {
    if (!result?.ok) throw new Error(`not read: ${JSON.stringify(result)}`);
    return result.document;
  }
  /** What a case gave, short: names, rows, and the other lines with their numbers. */
  function got(name: Name) {
    const { tables, lines, notices } = document(read.get(name));
    return {
      tables: tables.map(({ table }) => [table.columns, ...table.rows]),
      lines: lines.map(({ line, text }) => [line, text]),
      notices,
    };
  }
  /** Every line of a case is a line, and nothing is a table. */
  const onlyLines = (name: Name, notices: DocNotice[] = []) => ({
    tables: [],
    lines: TEXTS[name]
      .split('\n')
      .filter((text) => text !== '')
      .map((text, i) => [i + 1, text]),
    notices,
  });
  const uncertain = (count: number): DocNotice[] => [{ code: 'table_uncertain', page: 1, count }];

  /** Each cell stands at its place, and a place is there for each cell and no other. */
  function expectPlaces(text: string, tables: FoundTable[]) {
    const numbered = text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '');
    for (const { table, places } of tables) {
      const found = places.map((row) =>
        row.map((place) => place && numbered[(place.line ?? 0) - 1]?.slice(place.from, place.to)),
      );
      expect(found).toEqual(table.rows);
    }
  }

  it.each<Name>(['tab', 'semicolon', 'pipe', 'comma'])('separated by %s is a table', (name) => {
    const { tables, lines, notices } = document(read.get(name));
    const place = (line: number, from: number, to: number) => ({ page: 1, line, from, to });
    expect(tables).toEqual([
      {
        number: 1,
        page: 1,
        table: {
          name: 'table_1',
          columns: ['Item', 'Price'],
          rows: [
            ['Hose', '5'],
            ['Rake', '7'],
          ],
        },
        places: [
          [place(2, 0, 4), place(2, 5, 6)],
          [place(3, 0, 4), place(3, 5, 6)],
        ],
      },
    ]);
    expect([lines, notices]).toEqual([[], []]);
  });

  it('in a frame of | is a table without the frame, and the rule under its header is a line', () => {
    expect(got('markdown')).toEqual({
      tables: [
        [
          [' Item ', ' Price '],
          [' Hose ', ' 5 '],
          [' Rake ', ' '],
        ],
      ],
      lines: [[2, '|---|:-:|']],
      notices: [],
    });
    expect(got('half a frame').tables).toEqual([
      [
        ['column_1', 'a', 'b'],
        [null, 'c', 'd'],
        ['e', 'f', 'g'],
      ],
    ]);
  });

  it('separated by commas is a table only when every line agrees and no comma has a space', () => {
    for (const name of [
      'comma, one line uneven',
      'comma, a space after one',
      'comma, a line ends with one',
    ] as const) {
      expect(got(name), name).toEqual(onlyLines(name));
    }
  });

  it('has no table where a comma can be the one of a price', () => {
    for (const name of [
      'decimal commas',
      'decimal commas under a header',
      'decimal commas, thousands',
      'decimal commas after kr',
      'decimal commas first',
      'commas and dashes',
      'commas and dashes under a header',
    ] as const) {
      expect(got(name), name).toEqual(onlyLines(name));
    }
    expect(got('comma and two numbers').tables).toEqual([
      [
        ['Count', 'Size'],
        ['2', '50'],
        ['12', '75'],
      ],
    ]);
    expect(got('comma and numbers').tables).toEqual([
      [
        ['Item', 'Date', 'Count', 'Price'],
        ['Hose', '2026-01-05', '12', '3.50'],
        ['Rake', null, '2', '7'],
      ],
    ]);
  });

  it('has no table in two lines, in uneven ones or in one column', () => {
    for (const name of [
      'two lines',
      'three lines, one blank between',
      'uneven',
      'one column',
      'one column over a rule',
    ] as const) {
      expect(got(name), name).toEqual(onlyLines(name));
    }
  });

  it('has no table where the header is not sure, and says so', () => {
    expect(got('uneven before a table')).toEqual(onlyLines('uneven before a table', uncertain(3)));
    expect(got('uneven in one separator, even in another')).toEqual(
      onlyLines('uneven in one separator, even in another', uncertain(3)),
    );
    expect(got('uneven after a table')).toEqual({
      tables: [
        [
          ['Item', 'Price'],
          ['Hose', '5'],
          ['Rake', '7'],
        ],
      ],
      lines: [
        [1, 'List'],
        [5, 'a;b;c'],
        [6, 'd;e'],
        [7, 'f;g'],
        [8, 'h;i'],
      ],
      notices: uncertain(3),
    });
  });

  it('gives tables their numbers', () => {
    const { tables } = document(read.get('two tables'));
    expect(tables.map(({ number, table }) => [number, table.name, table.columns])).toEqual([
      [1, 'table_1', ['A', 'B']],
      [2, 'table_2', ['C', 'D']],
    ]);
  });

  it('is no table when quotes change its parts', () => {
    // 'quotes around separators' is uneven, and only two of its lines agree.
    expect(got('quotes around separators')).toEqual(onlyLines('quotes around separators'));
    expect(got('quotes that keep the count')).toEqual(
      onlyLines('quotes that keep the count', uncertain(3)),
    );
    expect(got('quotes over a line end')).toEqual(
      onlyLines('quotes over a line end', uncertain(4)),
    );
    expect(got('quotes inside parts').tables).toEqual([
      [
        ['Item', 'Size'],
        ['"Hose"', '5"'],
        ['Rake', '7"'],
      ],
    ]);
  });

  it('keeps cells as they are and names the columns', () => {
    const { tables, notices } = document(read.get('names and spaces'));
    expect(tables[0]?.table).toEqual({
      name: 'table_1',
      columns: [' Item ', 'column_2', 'Item', 'Item_2'],
      rows: [
        ['  Hose', null, '5', null],
        ['Rake', ' ', '7', 'x'],
      ],
    });
    expect(notices).toEqual([{ code: 'header_renamed', page: 1, count: 2 }]);
  });

  it('has a place for every cell', () => {
    for (const name of Object.keys(TEXTS) as Name[]) {
      const result = read.get(name);
      if (result?.ok) expectPlaces(TEXTS[name], result.document.tables);
    }
  });

  it('ends a line at CR LF, CR or LF, and counts no blank one', () => {
    expect(got('line ends').lines).toEqual([
      [1, 'one'],
      [2, 'two'],
      [3, 'three'],
      [4, ' four\u2028still four '],
    ]);
    expect(got('marks and controls').lines).toEqual([[1, 'a\fbc']]);
    expect(got('marks and controls').notices).toEqual([{ code: 'hidden_text', page: 1, count: 1 }]);
  });

  it('with nothing but blank lines is empty', () => {
    expect(read.get('blank')).toEqual({ ok: false, code: 'empty' });
    expect(read.get('only a mark')).toEqual({ ok: false, code: 'empty' });
  });

  it('with more than 500 columns is lines', () => {
    expect(got('wide')).toEqual(onlyLines('wide', uncertain(3)));
    expect(got('not so wide').tables[0]?.[0]).toHaveLength(500);
  });

  it('is read in its encoding, with a notice for a guess', () => {
    expect(document(guessed).lines.map(({ text }) => text)).toEqual(['Smör 5 €']);
    expect(document(guessed).notices).toEqual([
      { code: 'encoding_guessed', page: 1, detail: 'windows-1252' },
    ]);
    expect(document(marked).lines.map(({ text }) => text)).toEqual(['Smör\t5']);
    expect(document(marked).notices).toEqual([]);
  });

  it('of the made-up documents has no wrong cell, and the places lead to its lines', () => {
    expect(madeUp.length).toBeGreaterThan(0);
    for (const expected of madeUp) {
      const { tables, lines } = document(read.get(expected.id));
      const text = new TextDecoder().decode(documentBytes(expected));
      expectPlaces(text, tables);
      if (tables.length > 0) {
        const score = scoreExtraction(
          expected.tables,
          tables.map(({ table }) => table),
          text,
        );
        expect([score.wrong, score.invented], expected.id).toEqual([0, 0]);
      }
      expect(valuesNotAt(expected, lines), expected.id).toEqual([]);
    }
  });

  /** Expected values whose place does not hold them: one over two lines has the place of its
   * beginning. */
  function valuesNotAt({ tables }: ExpectedDocument, lines: DocLine[]): unknown[] {
    const textOf = new Map(lines.map(({ line, text }) => [line, text]));
    return tables.flatMap(({ table, places }) =>
      places.flatMap((row, r) =>
        row.filter((place, c) => {
          if (place === null) return false;
          const found = textOf.get(place.line ?? 0)?.slice(place.from, place.to);
          return !found || !table.rows[r]?.[c]?.startsWith(found);
        }),
      ),
    );
  }
});

describe('a text with a limit', { timeout: SPAWN_TIMEOUT }, () => {
  // These two side by side; the third is measured, so it runs alone.
  it.concurrent('is cut at maxChars: a line there, a row before it', async () => {
    const text = lines('12345', 'A;B', '1;2', '3;45', '6;7', '', 'end');
    const at = async (maxChars: number) => {
      const [result] = await readMany([{ bytes: encode(text) }], { limits: { maxChars } });
      if (!result?.ok) throw new Error('not read');
      const { lines, tables, notices } = result.document;
      return [lines.map((line) => line.text), tables[0]?.table.rows, notices];
    };
    const cut = (count: number) => [{ code: 'text_cut', page: 1, count }];
    const rows = [
      ['1', '2'],
      ['3', '45'],
      ['6', '7'],
    ];
    const [all, line, row, first] = await Promise.all([at(17), at(16), at(11), at(4)]);
    expect(all).toEqual([['12345', 'end'], rows, []]);
    expect(line).toEqual([['12345', 'en'], rows, cut(1)]);
    // The row 3, 45 needs a twelfth character. Two rows of two cells and a line are left out.
    expect(row).toEqual([['12345'], rows.slice(0, 1), cut(5)]);
    expect(first).toEqual([['1234'], undefined, cut(8)]);
  });

  it.concurrent('is not cut for its separators, which are no characters of the document', async () => {
    const count = 190_000;
    const text = '|a|b|\n'.repeat(count);
    // 380,000 characters in cells and two of the names, in lines of 950,000.
    const [result] = await readMany([{ bytes: encode(text) }], { limits: { maxChars: 400_000 } });
    if (!result?.ok) throw new Error('not read');
    expect(result.document.tables[0]?.table.rows).toHaveLength(count - 1);
    expect([result.document.lines, result.document.notices]).toEqual([[], []]);
  });

  it('of 5,000,000 characters comes back while the event loop goes on', async () => {
    const row = 'A row of the list\t12345\tand a longer text to describe it\t1.50\n';
    const text = row.repeat(Math.ceil(5_000_000 / row.length)).slice(0, 5_000_000 - 1);
    const bytes = encode(`${text}.`);
    let ticks = 0;
    let held = 0;
    let last = performance.now();
    const started = last;
    const clock = setInterval(() => {
      ticks++;
      held = Math.max(held, performance.now() - last);
      last = performance.now();
    }, 1);
    const [result] = await readMany([{ bytes }]);
    clearInterval(clock);
    const ms = Math.round(performance.now() - started);
    console.log(`Text of 5,000,000 characters: ${ms} ms, event loop held ${Math.round(held)} ms`);
    if (!result?.ok) throw new Error('not read');
    expect(ticks).toBeGreaterThan(20);
    const { tables, lines, notices } = result.document;
    const given = tables.flatMap(({ table }) => [table.columns, ...table.rows]);
    expect(given.length + lines.length).toBe(Math.ceil(5_000_000 / row.length));
    // The names of repeated columns are not in it: here the header is a row like the others.
    expect(new Set(given.slice(1).map((cells) => cells.join('\t')))).toEqual(
      new Set([row.trimEnd()]),
    );
    expect(notices).toEqual([]);
  });
});

describe('the names of columns', () => {
  it('are unique and never empty, and leave the names of the header alone', () => {
    const names = (...header: (string | null)[]) => {
      const { columns, renamed } = columnNames(header);
      return [...columns, renamed];
    };
    expect(names('a', 'b')).toEqual(['a', 'b', 0]);
    expect(names(null, '', '  ', 'a')).toEqual(['column_1', 'column_2', 'column_3', 'a', 3]);
    expect(names('a', 'a', 'a')).toEqual(['a', 'a_2', 'a_3', 2]);
    expect(names('a', 'a', 'a_2', 'a')).toEqual(['a', 'a_3', 'a_2', 'a_4', 2]);
    expect(names(null, 'column_1')).toEqual(['column_1_2', 'column_1', 1]);
    expect(names('a_2', 'a_2', 'a', 'a')).toEqual(['a_2', 'a_2_2', 'a', 'a_3', 2]);
  });
});

describe('the collector', () => {
  const state = (rest?: unknown): ReadState => ({
    v: 1,
    page: 2,
    pages: 3,
    ended: 0,
    cells: 0,
    ...(rest !== undefined && { rest }),
  });
  function collector(resume: ReadState | null = null, maxChars = 1_000) {
    const parts: ReadPart[] = [];
    const emit = {
      async part(part: ReadPart) {
        parts.push(part);
      },
    };
    return { collect: new Collector({ emit, limits: { maxChars }, resume }), parts };
  }

  it('goes on in the next call with the numbers, and with a table that is open', async () => {
    const before = collector();
    before.collect.line({ page: 1, text: 'List', role: 'heading' });
    const table = before.collect.table({ page: 1, name: 'Prices', header: ['Item'] });
    before.collect.row(table, ['Hose'], [{ page: 1, line: before.collect.takeLine() }]);
    await before.collect.send();
    before.collect.row(table, ['Rake'], [{ page: 1 }]);
    await before.collect.send();
    expect(before.parts.map(({ tables }) => tables?.map((one) => one.continues))).toEqual([
      [undefined],
      [true],
    ]);

    const rest = JSON.parse(JSON.stringify({ numbers: before.collect.numbers, table }));
    expect(rest.numbers).toEqual({ line: 3, table: 2, chars: 16 });
    const after = collector(state(rest));
    after.collect.row(rest.table, ['Spade'], [{ page: 2 }]);
    expect(after.collect.line({ page: 2, text: 'End' })).toBe(3);
    expect(after.collect.table({ page: 2, header: ['A'] }).name).toBe('table_2');
    await after.collect.send();
    expect(after.parts[0]?.tables).toEqual([
      {
        number: 1,
        continues: true,
        page: 1,
        table: { name: 'Prices', columns: ['Item'], rows: [['Spade']] },
        places: [[{ page: 2 }]],
      },
      { number: 2, page: 2, table: { name: 'table_2', columns: ['A'], rows: [] }, places: [] },
    ]);
  });

  it('counts the characters and the cells of the calls before, and stays cut', async () => {
    const full = collector(state({ numbers: { line: 4, table: 1, chars: 998 } }));
    expect(full.collect.line({ page: 2, text: 'a\u{1f33b}' })).toBe(4);
    full.collect.line({ page: 3, text: 'b' });
    await full.collect.send();
    // Half a pair of the second character is not given.
    expect(full.parts[0]?.lines).toEqual([{ line: 4, page: 2, text: 'a', role: 'text' }]);
    expect(full.parts[0]?.notices).toEqual([{ code: 'text_cut', page: 2, count: 2 }]);

    const next = collector(state({ numbers: full.collect.numbers }));
    next.collect.line({ page: 3, text: 'c' });
    await next.collect.send();
    expect(next.parts).toEqual([
      { lines: [], tables: [], notices: [{ code: 'text_cut', page: 3, count: 1 }] },
    ]);

    // This call has a smaller limit than what the calls before gave.
    const less = collector(state({ numbers: { line: 4, table: 1, chars: 8 } }), 5);
    less.collect.line({ page: 2, text: 'abcdefghij' });
    await less.collect.send();
    expect(less.parts).toEqual([
      { lines: [], tables: [], notices: [{ code: 'text_cut', page: 2, count: 1 }] },
    ]);

    const cells = collector({ ...state(), cells: 499_999 });
    const table = cells.collect.table({ page: 2, header: ['a', 'b'] });
    cells.collect.row(table, ['1', null], [{ page: 2 }, null]);
    await cells.collect.send();
    expect(cells.parts[0]?.tables?.[0]?.table.rows).toEqual([]);
    expect(cells.parts[0]?.notices).toEqual([{ code: 'text_cut', page: 2, count: 2 }]);
  });

  it('refuses numbers that are none, a row of another width and too many columns', () => {
    for (const rest of [
      'x',
      null,
      {},
      { numbers: { line: 0, table: 1, chars: 0 } },
      { numbers: { line: 1, table: 1, chars: -1 } },
      { numbers: { line: 1, table: '1', chars: 0 } },
      { numbers: { line: 1, table: 1, chars: 0, cut: 'yes' } },
    ]) {
      expect(() => collector(state(rest)), JSON.stringify(rest)).toThrow();
    }
    const { collect } = collector();
    const table = collect.table({ page: 1, header: ['a', 'b'] });
    expect(() => collect.row(table, ['1'], [null])).toThrow(RangeError);
    expect(() => collect.table({ page: 1, header: [] })).toThrow(RangeError);
    expect(() => collect.table({ page: 1, header: Array(501).fill('a') })).toThrow(RangeError);
  });
});
