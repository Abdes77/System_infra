// @vitest-environment node
// Of a large sheet `readShownSheets` keeps the first rows and counts all of them.
import { describe, expect, it } from 'vitest';
import { readShownSheets, type ShownSheets } from '../src/index.ts';
import { line, type ShownBook, shownBook } from './make/shown.ts';
import { t } from './make/workbook.ts';

type Read = Extract<ShownSheets, { ok: true }>;
const KEEP = { rows: 500, tables: 20 };
/** Each of these reads a large workbook, which takes a while beside a busy run. */
const SLOW = 30_000;

async function shown(book: ShownBook, keep = KEEP): Promise<Read> {
  const result = await readShownSheets({ bytes: shownBook(book), keep });
  if (!result.ok) throw new Error(`${result.code} (${result.detail})`);
  return result;
}

const COLUMNS = 'ABCDEFGHIJ';
/** A header and then `count` rows of 10 cells, the n-th holding what `cell` gives for it. */
function grid(count: number, cell: (ref: string, index: number) => string): string {
  const rows = [line(1, ...COLUMNS)];
  for (let r = 0; r < count; r++)
    rows.push(
      `<row r="${r + 2}">${Array.from(COLUMNS, (c, i) => cell(c + (r + 2), r * 10 + i)).join('')}</row>`,
    );
  return rows.join('');
}
const numbers = (count: number) => grid(count, (ref, i) => `<c r="${ref}"><v>${i}</v></c>`);
const book = (rows: string, more: Partial<ShownBook['sheets'][number]> = {}): ShownBook => ({
  sheets: [{ name: 'S', rows, ...more }],
});

describe('rows kept and all rows counted', () => {
  it(
    '500 rows kept of 60,000, and the count of all',
    async () => {
      const read = await shown(book(numbers(59_999)));
      const [table] = read.tables;
      expect(table?.rows).toHaveLength(500);
      expect(table?.rows[499]?.[9]).toBe('4999');
      expect(table).toMatchObject({ count: 59_999, isCounted: true });
      // Hidden rows behind the kept ones are not counted, nor rows without a value.
      const more = `${numbers(600)}<row r="700" hidden="1"><c r="A700"><v>1</v></c></row><row r="701"><c r="A701"/></row><row r="702"><c r="A702"><v>1</v></c></row>`;
      const after = await shown(book(more));
      expect(after.tables[0]).toMatchObject({ count: 601, isCounted: true });
      expect(after.hidden.rows).toBe(0);
      const all = await readShownSheets({ bytes: shownBook(book(numbers(700))) });
      expect(all.ok && all.tables[0]?.rows.length).toBe(700);
    },
    SLOW,
  );

  it(
    '600,000 different shared texts',
    async () => {
      const rows = grid(59_999, (ref, i) => `<c r="${ref}" t="s"><v>${i}</v></c>`);
      const si = Array.from({ length: 600_000 }, (_, i) => t(`text ${i}`));
      const read = await shown({ ...book(rows), shared: si });
      const [table] = read.tables;
      expect(table?.rows).toHaveLength(500);
      expect(table?.rows[499]?.[9]).toBe('text 4999');
      expect(table).toMatchObject({ count: 59_999, isCounted: true });
    },
    SLOW,
  );

  it(
    'a sorted sheet whose first rows name the last of 600,000 shared texts',
    async () => {
      const rows = grid(59_999, (ref, i) => `<c r="${ref}" t="s"><v>${599_999 - i}</v></c>`);
      const si = Array.from({ length: 600_000 }, (_, i) => t(`text ${i}`));
      const read = await shown({ ...book(rows), shared: si });
      const [table] = read.tables;
      expect(table?.rows).toHaveLength(500);
      expect([table?.rows[0]?.[0], table?.rows[499]?.[9]]).toEqual(['text 599999', 'text 595000']);
      expect(table).toMatchObject({ count: 59_999, isCounted: true });
    },
    SLOW,
  );

  it('shared texts nobody wants do not change the numbers of the others', async () => {
    const rows = `${line(1, 'h')}<row><c t="s"><v>5</v></c><c t="s"><v>9</v></c></row>`;
    const texts = Array.from({ length: 10 }, (_, i) => t(`${i}`));
    const read = async (shared: string[]) =>
      (await shown({ ...book(rows), shared })).tables[0]?.rows;
    expect(await read(texts)).toEqual([['5', '9']]);
    // One with runs, an empty one, one in a comment, which is none, and the name used for the others.
    expect(await read(texts.with(1, '<r><t>x</t></r>').with(2, ''))).toEqual([['5', '9']]);
    expect(await read(texts.with(1, `${t('1')}<!--</si><si>${t('x')}</si><si>-->`))).toEqual([
      ['5', '9'],
    ]);
    expect(await read(texts.with(3, `${t('3')}</si><erp-skipped/><si>${t('4')}`))).toEqual([
      ['4', '8'],
    ]);
  });

  it(
    'a limit that ends the count says at least',
    async () => {
      const read = await shown({
        sheets: [
          { name: 'S', rows: numbers(90_000) },
          { name: 'Behind', rows: line(1, 'a') },
          { name: 'Hidden', rows: line(1, 'a'), state: 'hidden' },
        ],
      });
      const [table] = read.tables;
      expect(table?.rows).toHaveLength(500);
      expect(table?.isCounted).toBe(false);
      expect(table?.count).toBeGreaterThan(60_000);
      expect(table?.count).toBeLessThan(90_000);
      expect([read.tables.length, read.unread]).toEqual([1, 1]);
      // Before anything was kept it is the code of that limit.
      const empty = '<row/>'.repeat(1_600_000);
      expect(await readShownSheets({ bytes: shownBook(book(empty)), keep: KEEP })).toEqual({
        ok: false,
        code: 'too_many_cells',
        detail: 'elements',
      });
      // As is a limit on the kept rows themselves.
      expect(await readShownSheets({ bytes: shownBook(book(numbers(20_000))) })).toMatchObject({
        code: 'too_many_cells',
        detail: 'maxCells',
      });
    },
    SLOW,
  );

  it(
    'a merged range behind an unfinished count',
    async () => {
      const after =
        '<mergeCells count="1"><mergeCell ref="A2:B3"/></mergeCells>' +
        "<!-- <x:mergeCell a='>' ref = '&#67;5:D5'/> -->";
      const read = await shown(book(numbers(90_000), { after }));
      const [table] = read.tables;
      expect(table?.isCounted).toBe(false);
      expect(table?.rows.slice(0, 2).map((row) => row.slice(0, 3))).toEqual([
        ['0', null, '2'],
        [null, null, '12'],
      ]);
      expect(table?.rows[3]?.slice(2, 4)).toEqual(['32', null]);
      expect(read.hidden.cells).toBe(4);
    },
    SLOW,
  );

  it('sheets behind the last kept cell are unread, and the ones before it are given', async () => {
    const hidden = { name: 'x', rows: line(1, 'h'), state: 'hidden' as const };
    // 501 rows of 10 cells each: 19 sheets have fewer than 100,000 cells and 20 have more.
    const sheets = Array.from({ length: 22 }, (_, i) => ({ name: `${i}`, rows: numbers(500) }));
    const read = await shown({ sheets: [...sheets, hidden] }, { rows: 500, tables: 30 });
    expect(read.tables).toHaveLength(19);
    expect(read.tables[18]).toMatchObject({ name: '18', count: 500, isCounted: true });
    expect([read.more, read.unread]).toEqual([0, 3]);
  });

  it('three tables kept of five', async () => {
    const sheets = ['a', 'b', 'c', 'd', 'e'].map((name) => ({
      name,
      rows: line(1, 'h') + line(2, name) + line(3, name),
    }));
    const hidden = { name: 'x', rows: line(1, 'h'), state: 'hidden' as const };
    const blank = { name: 'y', rows: '<row r="1"><c r="A1"/></row>' };
    const read = await shown({ sheets: [...sheets, hidden, blank] }, { rows: 1, tables: 3 });
    expect(read.tables.map(({ name, count, rows }) => [name, count, rows.length])).toEqual([
      ['a', 2, 1],
      ['b', 2, 1],
      ['c', 2, 1],
    ]);
    expect([read.more, read.unread, read.hidden.sheets]).toEqual([2, 0, 1]);
  });
});
