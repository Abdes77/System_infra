// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cutText, jsonNumberText, numberText } from '../src/cells.ts';
import { DEFAULT_READ_LIMITS, type ReadLimits, readSource } from '../src/index.ts';
import { Budget, effectiveLimits, ReadStop } from '../src/limits.ts';
import { columnNames, nameTables } from '../src/names.ts';
import { Notices } from '../src/notices.ts';

const members = Object.keys(DEFAULT_READ_LIMITS) as (keyof ReadLimits)[];
/** The `ReadStop` that `work` throws, as the result `readSource` makes of it. */
function stopOf(work: () => void): { code: string; detail: string | undefined } | null {
  try {
    work();
    return null;
  } catch (error) {
    if (!(error instanceof ReadStop)) throw error;
    return { code: error.code, detail: error.detail };
  }
}

describe('effectiveLimits', () => {
  it('gives the defaults to a caller who asks for nothing', () => {
    expect(effectiveLimits()).toEqual(DEFAULT_READ_LIMITS);
    expect(effectiveLimits({})).toEqual(DEFAULT_READ_LIMITS);
  });

  it.each(members)('lowers %s alone, down to 0', (member) => {
    for (const value of [0, 1, DEFAULT_READ_LIMITS[member] - 1])
      expect(effectiveLimits({ [member]: value })).toEqual({
        ...DEFAULT_READ_LIMITS,
        [member]: value,
      });
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER,
    -1,
    0.5,
    '1',
    null,
    undefined,
    1n,
    [1],
    { valueOf: () => 1 },
  ])('takes %s for the default', (value) => {
    const asked = Object.fromEntries(members.map((member) => [member, value]));
    expect(effectiveLimits(asked as Partial<ReadLimits>)).toEqual(DEFAULT_READ_LIMITS);
  });

  it('knows no member but its own', () => {
    const asked = { maxSheets: 1 } as Partial<ReadLimits>;
    expect(effectiveLimits(asked)).toEqual(DEFAULT_READ_LIMITS);
  });
});

describe('Budget', () => {
  const limits: ReadLimits = {
    maxBytes: 10,
    maxUnpackedBytes: 9,
    maxEntries: 3,
    maxTables: 4,
    maxRows: 5,
    maxColumns: 6,
    maxCells: 7,
    maxCellChars: 8,
  };

  it('holds the file itself against maxBytes', () => {
    const budget = new Budget(limits);
    expect(stopOf(() => budget.checkFile(10))).toBeNull();
    expect(stopOf(() => budget.checkFile(11))).toEqual({ code: 'too_large', detail: 'maxBytes' });
  });

  it.each([
    ['takeBytes', 'bytes', 'maxUnpackedBytes', 'unpacked_too_large'],
    ['takeRow', 'rows', 'maxRows', 'too_many_rows'],
    ['takeColumns', 'columns', 'maxColumns', 'too_many_columns'],
    ['takeCells', 'cells', 'maxCells', 'too_many_cells'],
    ['takeCharacters', 'characters', 'maxUnpackedBytes', 'unpacked_too_large'],
  ] as const)('%s allows exactly the limit and refuses one more', (take, left, limit, code) => {
    const budget = new Budget(limits);
    const stop = { code, detail: limit };
    expect(budget.left[left]).toBe(limits[limit]);
    expect(stopOf(() => budget[take](limits[limit] + 1))).toEqual(stop);
    // What was refused is not taken.
    budget[take](limits[limit] - 1);
    expect(budget.left[left]).toBe(1);
    budget[take](1);
    expect(budget.left[left]).toBe(0);
    budget[take](0);
    expect(stopOf(() => budget[take](1))).toEqual(stop);
    expect(stopOf(() => budget[take](Number.NaN))).toEqual(stop);
    // Every other count is as it was.
    expect({ ...budget.left, [left]: null }).toEqual({ ...new Budget(limits).left, [left]: null });
  });

  it.each([
    ['takeEntry', 'maxEntries', 'too_many_entries'],
    ['takeTable', 'maxTables', 'too_many_tables'],
  ] as const)('%s allows exactly the limit and refuses one more', (take, limit, code) => {
    const budget = new Budget(limits);
    for (let i = 0; i < limits[limit]; i++) budget[take]();
    expect(stopOf(() => budget[take]())).toEqual({ code, detail: limit });
  });

  it('takeRow without a number is one row', () => {
    const budget = new Budget(limits);
    budget.takeRow();
    expect(budget.left.rows).toBe(4);
  });

  it('counts rows and columns for each table, and the rest over the whole read', () => {
    const budget = new Budget(limits);
    budget.takeTable();
    budget.takeRow(5);
    budget.takeColumns(6);
    budget.takeCells(3);
    budget.takeCharacters(2);
    budget.takeBytes(1);
    budget.takeValue();
    budget.takeKey(1, 10_001);
    budget.takeElements(1);
    budget.takeSteps(2);
    budget.takeLine();
    budget.takeDecoded();
    budget.takeText(4);
    budget.takeSurplusFields(3);
    budget.takeTextRow();
    budget.takeNames(['ab', 'c'.repeat(200_000)]);
    budget.takeRowElement();
    budget.takeCellElement();
    budget.takeTable();
    expect(budget.left).toEqual({
      // As much as `maxBytes`.
      text: 6,
      ...{ entries: 3, tables: 2, rows: 5, columns: 6, cells: 4, characters: 7, bytes: 8 },
      ...{ values: 6, keys: 199_999, rowElements: 4_999_999, cellElements: 4_999_999 },
      ...{
        allEntries: 20_000,
        directory: 50_000_000,
        longKeys: 49,
        lines: 9_999_999,
        decoded: 3_999_999,
        surplusFields: 9_999_997,
        textRows: 4_999_999,
      },
      ...{ elements: 39_999_999, steps: 79_999_997 },
      // Of a name only what is kept.
      names: 10_000_000 - 2 - limits.maxCellChars,
    });
  });

  it('counts entries for each archive', () => {
    const budget = new Budget(limits);
    for (let i = 0; i < 3; i++) budget.takeEntry();
    budget.startArchive();
    expect(budget.left.entries).toBe(3);
  });

  it('checkBytes refuses what does not fit and takes nothing', () => {
    const budget = new Budget(limits);
    budget.takeBytes(4);
    expect(stopOf(() => budget.checkBytes(5))).toBeNull();
    expect(stopOf(() => budget.checkBytes(6))?.code).toBe('unpacked_too_large');
    expect(budget.left.bytes).toBe(5);
  });
});

describe('readSource', () => {
  const read = (length: number, limits?: Partial<ReadLimits>) =>
    readSource({ bytes: new Uint8Array(length), ...(limits && { limits }) });

  it('holds the file against maxBytes before anything else', async () => {
    const tooLarge = { ok: false, code: 'too_large', detail: 'maxBytes' };
    expect(await read(3, { maxBytes: 3 })).toEqual({ ok: false, code: 'unknown_format' });
    expect(await read(4, { maxBytes: 3 })).toEqual(tooLarge);
    expect(await read(DEFAULT_READ_LIMITS.maxBytes + 1, { maxBytes: 1e9 })).toEqual(tooLarge);
  });

  it('gives a code for any exception', async () => {
    const limits = {
      get maxRows(): number {
        throw new Error('a value from the file');
      },
    };
    expect(await read(1, limits)).toEqual({ ok: false, code: 'corrupt' });
    const bytes = undefined as unknown as Uint8Array;
    expect(await readSource({ bytes })).toEqual({ ok: false, code: 'corrupt' });
  });
});

describe('Notices', () => {
  it('gives each notice only the members it has', () => {
    const notices = new Notices();
    notices.add('encoding_guessed', { table: { name: 'a' }, detail: 'utf-8' });
    notices.add('ragged_rows', { table: { name: 'a' }, count: 2 });
    notices.add('entry_skipped');
    expect(notices.list()).toStrictEqual([
      { table: 'a', code: 'encoding_guessed', detail: 'utf-8' },
      { table: 'a', code: 'ragged_rows', count: 2 },
      { code: 'entry_skipped' },
    ]);
  });

  it('gives the name a table has in the end', () => {
    const tables = [{ name: 'a' }, { name: 'a' }];
    const notices = new Notices();
    for (const table of tables) notices.add('cell_cut', { table, count: 1 });
    nameTables(tables);
    expect(notices.list().map((n) => n.table)).toEqual(['a', 'a_2']);
  });

  it('gives the first 100 of a code and counts the rest in one last notice', () => {
    const notices = new Notices();
    for (let i = 1; i <= 100; i++) notices.add('entry_skipped', { detail: `${i}` });
    expect(notices.list()).toHaveLength(100);
    for (let i = 101; i <= 100_000; i++) notices.add('entry_skipped', { detail: `${i}` });
    notices.add('cell_cut', { count: 1 });
    const list = notices.list();
    expect(list).toHaveLength(102);
    const skipped = list.filter((n) => n.code === 'entry_skipped');
    expect(skipped[99]).toEqual({ code: 'entry_skipped', detail: '100' });
    expect(skipped[100]).toStrictEqual({ code: 'entry_skipped', detail: 'more', count: 99_900 });
  });

  it('gives at most 200 characters of a detail, whole ones', () => {
    const notices = new Notices();
    for (const detail of ['x'.repeat(200), 'x'.repeat(201), `${'x'.repeat(199)}😀`])
      notices.add('entry_skipped', { detail });
    expect(notices.list().map((n) => n.detail?.length)).toEqual([200, 200, 199]);
  });
});

describe('columnNames', () => {
  it.each<[string[], string[], number]>([
    [['a', 'b'], ['a', 'b'], 0],
    // A2's own example: `_2` is in use, though only later.
    [['a', 'a', 'a_2'], ['a', 'a_3', 'a_2'], 1],
    [['a', 'a', 'a', 'a_3'], ['a', 'a_2', 'a_4', 'a_3'], 2],
    [['a', 'a', 'a_2', 'a_2'], ['a', 'a_3', 'a_2', 'a_2_2'], 2],
    [['', 'x', ''], ['column_1', 'x', 'column_3'], 2],
    [['', 'column_1'], ['column_1', 'column_1_2'], 2],
    // White space is text, and names differ by it and by case.
    [['a', ' a', 'A', ' '], ['a', ' a', 'A', ' '], 0],
    [
      ['__proto__', '__proto__', 'constructor', 'toString', 'hasOwnProperty'],
      ['__proto__', '__proto___2', 'constructor', 'toString', 'hasOwnProperty'],
      1,
    ],
    [[], [], 0],
  ])('%j gives %j', (header, names, changed) => {
    expect(columnNames(header)).toEqual({ names, changed });
  });

  // Trying every suffix again for each name would take 5,000 million steps and run out of time.
  it('is linear in equal names, also when their suffixes are taken', () => {
    const count = 100_000;
    const equal = Array.from({ length: count }, () => 'a');
    expect(columnNames(equal).names.at(-1)).toBe(`a_${count}`);
    const taken = equal.map((_, i) => `a_${i + 2}`);
    const { names } = columnNames([...equal, ...taken]);
    expect(names[count - 1]).toBe(`a_${2 * count}`);
    expect(new Set(names).size).toBe(2 * count);
  });
});

describe('nameTables', () => {
  it('makes the names of a bundle unique in place, and gives one to a table without', () => {
    const tables = ['a', '', 'a', 'a_2', '', '__proto__'].map((name) => ({ name, rows: [] }));
    nameTables(tables);
    expect(tables.map((t) => t.name)).toEqual(['a', 'table', 'a_3', 'a_2', 'table_2', '__proto__']);
  });
});

describe('numberText', () => {
  it.each<[number, string | null]>([
    [0, '0'],
    [-0, '0'],
    [42, '42'],
    [-12.5, '-12.5'],
    [0.1 + 0.2, '0.30000000000000004'],
    [1e21, '1000000000000000000000'],
    [-1e21, '-1000000000000000000000'],
    [1.5e21, '1500000000000000000000'],
    [1.2345678901234567e30, '1234567890123456700000000000000'],
    [0.000001, '0.000001'],
    [1e-7, '0.0000001'],
    [-1.25e-7, '-0.000000125'],
    [2 ** 53, '9007199254740992'],
    [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null],
  ])('%d is %s', (value, text) => {
    expect(numberText(value)).toBe(text);
  });

  it('reads back to the same double at the ends of the range', () => {
    for (const value of [Number.MAX_VALUE, Number.MIN_VALUE, -Number.MIN_VALUE, 2 ** -1022]) {
      const text = numberText(value) ?? '';
      expect(text).toMatch(/^-?\d+(\.\d+)?$/);
      expect(Number(text)).toBe(value);
    }
  });
});

describe('jsonNumberText', () => {
  it.each<[string, string | null]>([
    ['12345678901234567890', '12345678901234567890'],
    ['9007199254740993', '9007199254740993'],
    ['-9007199254740993', '-9007199254740993'],
    [`1${'0'.repeat(400)}`, `1${'0'.repeat(400)}`],
    ['42', '42'],
    ['-0', '0'],
    ['1.50', '1.5'],
    ['1E3', '1000'],
    ['1e21', '1000000000000000000000'],
    ['1e400', null],
  ])('%s is %s', (source, text) => {
    expect(jsonNumberText(source)).toBe(text);
  });
});

describe('cutText', () => {
  it.each<[string, number, string]>([
    ['abc', 3, 'abc'],
    ['abcd', 3, 'abc'],
    ['', 0, ''],
    ['abc', 0, ''],
    // A pair is two units: it is kept whole or left out whole.
    ['ab😀', 4, 'ab😀'],
    ['ab😀', 3, 'ab'],
    ['ab😀c', 4, 'ab😀'],
    ['😀', 1, ''],
    ['😀', 0, ''],
    // Half a pair in the file itself is kept as it is.
    ['a\uD83Dbc', 2, 'a\uD83D'],
  ])('%j at %d is %j', (text, max, want) => {
    expect(cutText(text, max)).toBe(want);
  });
});
