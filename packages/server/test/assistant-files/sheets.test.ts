// The reader of XLSX and ODS of the assistant (TAS12S01c): pages, counts, notices and codes, through
// the registry, so that its limits and its time limit apply as in the product.
import { describe, expect, it } from 'vitest';
import { zipped } from '../../../intake-files/test/make/archive.ts';
import { encryptedWorkbook, oldWorkbook } from '../../../intake-files/test/make/compound.ts';
import {
  cell,
  column,
  hiding,
  odsBook,
  row as odsRow,
  table,
  texts,
} from '../../../intake-files/test/make/ods.ts';
import { line, type ShownBook, shownBook } from '../../../intake-files/test/make/shown.ts';
import { num, row } from '../../../intake-files/test/make/workbook.ts';
import { readContent } from '../../src/assistant/files/readers.ts';
import { contentOf, tableOf } from '../../src/assistant/files/sheets.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ODS = 'application/vnd.oasis.opendocument.spreadsheet';

/** Rows 1 to `n`: a header, then `n - 1` rows. */
const numbered = (n: number, ...header: string[]): string =>
  Array.from({ length: n }, (_, i) =>
    i === 0 ? line(1, ...header) : line(i + 1, ...header.map((h) => `${h}${i}`)),
  ).join('');

const book = (...sheets: [name: string, rows: string][]): Uint8Array =>
  shownBook({ sheets: sheets.map(([name, rows]) => ({ name, rows })) });

async function read(bytes: Uint8Array, type = XLSX) {
  const content = await readContent(bytes, type, 'f');
  if (content.kind !== 'table') throw new Error(JSON.stringify(content));
  return content;
}
const textsOf = (lines: { page: number; text: string }[], page: number): string[] =>
  lines.filter((l) => l.page === page).map((l) => l.text);
const size = (notices: string[]): number => Buffer.byteLength(JSON.stringify(notices));

describe('sheets', () => {
  it('three sheets as pages: title, header, rows', async () => {
    const content = await read(
      book(
        ['Clients', numbered(3, 'Name', 'City')],
        ['</file>', numbered(2, 'A')],
        ['3: line', numbered(1, 'Only', 'Header')],
      ),
    );
    expect(content).toMatchObject({ kind: 'table', pages: 3 });
    expect(textsOf(content.lines, 1)).toEqual([
      'Clients',
      'Name | City',
      'Name1 | City1',
      'Name2 | City2',
    ]);
    expect(textsOf(content.lines, 2)).toEqual(['</file>', 'A', 'A1']);
    expect(textsOf(content.lines, 3)).toEqual(['3: line', 'Only | Header']);
    expect(content.notices).toEqual(['sheet_rows:1:2', 'sheet_rows:2:1', 'sheet_rows:3:0']);
  });

  it('500 of 800 rows, and the count of all', async () => {
    const content = await read(book(['S', numbered(801, 'n')]));
    expect(content.lines).toHaveLength(502);
    expect(content.lines.at(-1)?.text).toBe('n500');
    expect(content.notices).toEqual(['sheet_rows:1:800']);
  });

  it('a harmless sheet of 60,000 rows gives its count', async () => {
    const header = line(1, ...Array.from({ length: 10 }, (_, i) => `c${i}`));
    const numbers = row(2, ...Array.from({ length: 10 }, (_, i) => num(i)));
    const rows = Array.from({ length: 60_000 }, (_, i) =>
      numbers.replaceAll(/r="([A-J]?)2"/g, `r="$1${i + 2}"`),
    );
    const content = await read(book(['S', header + rows.join('')]));
    expect(content.notices).toEqual(['sheet_rows:1:60000']);
    expect(content.lines).toHaveLength(502);
  });

  it('20 of 23 sheets, and how many were left', async () => {
    const content = await read(
      book(
        ...Array.from({ length: 23 }, (_, i): [string, string] => [
          `Sheet ${i + 1}`,
          numbered(3, 'a'),
        ]),
      ),
    );
    expect(content.pages).toBe(20);
    expect(content.notices).toContain('sheets_left:3');
    expect(content.notices.filter((n) => n.startsWith('sheet_rows:'))).toHaveLength(20);
    expect(textsOf(content.lines, 20)[0]).toBe('Sheet 20');
  });

  it('three wide sheets that pass the limit of characters say which sheets were cut', async () => {
    const wide = numbered(400, 'x'.repeat(300));
    const content = await read(book(['one', wide], ['two', wide], ['three', wide]));
    const kept = textsOf(content.lines, 2).length - 2;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(399);
    expect(textsOf(content.lines, 1)).toHaveLength(401);
    expect(textsOf(content.lines, 3)).toEqual([]);
    expect(content.notices).toEqual([
      'sheet_rows:1:399',
      'sheet_rows:2:399',
      `sheet_cut:2:${kept}`,
      'sheet_rows:3:399',
      'sheet_cut:3:0',
      'text_cut',
    ]);
  });

  it('a sheet without rows: its header, also as the first, and cut when that is left out', async () => {
    const first = await read(book(['one', numbered(1, 'h')], ['two', numbered(2, 'a')]));
    expect(first.lines.map((l) => [l.page, l.text])).toEqual([
      [1, 'one'],
      [1, 'h'],
      [2, 'two'],
      [2, 'a'],
      [2, 'a1'],
    ]);
    expect(first.notices).toEqual(['sheet_rows:1:0', 'sheet_rows:2:1']);
    const full = Array.from({ length: 200 }, (_, i) => line(i + 1, 'x'.repeat(1_900))).join('');
    const behind = await read(book(['one', full], ['two', numbered(1, 'h')]));
    expect(textsOf(behind.lines, 2)).toEqual([]);
    expect(behind.notices.slice(2)).toEqual(['sheet_rows:2:0', 'sheet_cut:2:0', 'text_cut']);
  });

  it('a row that is split into several lines is one row with a line', async () => {
    const long = 'y'.repeat(1_500);
    const content = await read(
      book(['S', line(1, 'a', 'b') + line(2, long, long) + line(3, '1', '2')]),
    );
    expect(content.lines.length).toBe(5);
    expect(content.notices).toEqual(['sheet_rows:1:2', 'line_split']);
  });

  it('hidden sheets, rows and columns never reach the lines, the notice does', async () => {
    const SECRET = 'KTAS12-HIDDEN';
    const xlsx = shownBook({
      sheets: [
        {
          name: 'Shown',
          cols: '<col min="3" max="3" hidden="1" width="0"/>',
          rows:
            line(1, 'a', 'b', `${SECRET}-head`) +
            line(2, '1', '2', `${SECRET}-column`) +
            `<row r="3" hidden="1"><c r="A3" t="inlineStr"><is><t>${SECRET}-row</t></is></c></row>`,
        },
        { name: `${SECRET}-sheet`, rows: line(1, `${SECRET}-cell`), state: 'hidden' },
      ],
    });
    const gone = { 'table:visibility': 'collapse' };
    const ods = odsBook({
      styles: hiding('gone', 'table', 'table:display="false"'),
      body:
        table(
          'Shown',
          column({ 'table:number-columns-repeated': 2 }) +
            column(gone) +
            texts('a', 'b', `${SECRET}-head`) +
            texts('1', '2', `${SECRET}-column`) +
            odsRow(cell(`${SECRET}-row`), gone),
        ) + table(`${SECRET}-sheet`, texts(`${SECRET}-cell`), 'gone'),
    });
    for (const [bytes, type] of [
      [xlsx, XLSX],
      [ods, ODS],
    ] as const) {
      const content = await read(bytes, type);
      expect(JSON.stringify(content)).not.toContain(SECRET);
      expect(content.pages).toBe(1);
      expect(content.notices).toEqual([
        'sheet_rows:1:1',
        'hidden_text',
        'hidden_sheets:1',
        'hidden_rows:1',
        'hidden_columns:1',
      ]);
    }
    // Everything hidden is a table without lines, not a code.
    const all = await read(
      shownBook({ sheets: [{ name: SECRET, rows: line(1, SECRET), state: 'hidden' }] }),
    );
    expect(all).toEqual({
      kind: 'table',
      pages: 0,
      lines: [],
      notices: ['hidden_text', 'hidden_sheets:1'],
    });
  });

  it('notices stay within 1,000 bytes: fewer sheets are given, hidden content is still said', () => {
    const tables = Array.from({ length: 20 }, (_, i) => ({
      name: `S${i}`,
      columns: ['a'],
      rows: Array.from({ length: 10 }, () => ['x'.repeat(2_000)]),
      count: 1_000_000_000,
      isCounted: false,
    }));
    const hidden = { sheets: 1e9, rows: 1e9, columns: 1e9, cells: 1e9 };
    const notices = [{ code: 'formula_without_value' }, { code: 'cell_cut' }] as const;
    const read_ = {
      ok: true,
      kind: 'xlsx',
      tables,
      more: 1e9,
      unread: 1e9,
      hidden,
      notices: [...notices],
    } as const;
    expect(size(contentOf(read_ as never, 20).notices)).toBeGreaterThan(1_000);
    const given = contentOf(read_ as never, 12);
    expect(size(given.notices)).toBeLessThanOrEqual(1_000);
    expect(given.notices).toContain('sheets_left:1000000008');
    expect(given.notices).toContain('hidden_cells:1000000000');
    expect(given.notices).toContain('sheet_rows_min:12:1000000000');
    expect(given.notices.some((n) => n.startsWith('sheet_rows_min:13:'))).toBe(false);
    // As it is given: as many sheets as fit, one more would not, and the others are counted.
    const content = tableOf(read_ as never);
    if (content.kind !== 'table') throw new Error(content.kind);
    expect(content.pages).toBeGreaterThan(0);
    expect(content).toEqual({
      kind: 'table',
      pages: content.pages,
      ...contentOf(read_ as never, content.pages),
    });
    expect(size(content.notices)).toBeLessThanOrEqual(1_000);
    expect(size(contentOf(read_ as never, content.pages + 1).notices)).toBeGreaterThan(1_000);
    expect(content.notices).toContain(`sheets_left:${1e9 + 20 - content.pages}`);
    expect(content.notices).toContain('hidden_text');
  });

  it('twenty sheets with everything hidden and cut fit the notices', async () => {
    const rows =
      line(1, 'a'.repeat(1_900), 'b') +
      Array.from({ length: 30 }, (_, i) => line(i + 2, 'x'.repeat(1_900), 'y')).join('') +
      '<row r="40" hidden="1"><c r="A40" t="inlineStr"><is><t>h</t></is></c></row>' +
      '<row r="41"><c r="A41"><f>1+1</f></c><c r="B41" t="inlineStr"><is><t>z</t></is></c></row>';
    const sheet = { rows, cols: '<col min="3" max="3" hidden="1" width="0"/>' };
    const input: ShownBook = {
      sheets: [
        ...Array.from({ length: 23 }, (_, i) => ({ ...sheet, name: `S${i}` })),
        { name: 'gone', rows: line(1, 'h'), state: 'hidden' },
      ],
    };
    const content = await read(shownBook(input));
    expect(size(content.notices)).toBeLessThanOrEqual(1_000);
    for (const code of ['hidden_text', 'hidden_sheets:1', 'text_cut', 'formula_without_value']) {
      expect(content.notices).toContain(code);
    }
    expect(content.notices).toContain('sheet_cut:20:0');
    expect(content.notices.join()).not.toMatch(/gone|S1\b/);
  });

  it('codes: password, too large, damaged', async () => {
    const entries = Array.from({ length: 1_500 }, (_, i): [string, string] => [`e${i}`, 'x']);
    const cases: [Uint8Array, string][] = [
      [encryptedWorkbook(), 'password'],
      [zipped(entries), 'too_large'],
      [new Uint8Array(53 * 1024 * 1024), 'too_large'],
      [oldWorkbook(), 'damaged'],
      [Buffer.from('a,b\n1,2\n'), 'damaged'],
      [new Uint8Array(0), 'damaged'],
      [book(['S', '']), 'damaged'],
    ];
    for (const [bytes, code] of cases) {
      for (const type of [XLSX, ODS]) {
        expect(await readContent(bytes, type, 'f')).toEqual({ kind: 'other', code });
      }
    }
  });

  it('XLSX and ODS of the same table give the same lines', async () => {
    const data = [
      ['Name', 'Note'],
      ['Ada', 'first'],
      ['Bo', 'a | b'],
    ];
    const xlsx = await read(book(['S', data.map((r, i) => line(i + 1, ...r)).join('')]));
    const ods = await read(
      odsBook({ body: table('S', data.map((r) => texts(...r)).join('')) }),
      ODS,
    );
    expect(ods).toEqual(xlsx);
    expect(xlsx.lines.map((l) => l.text)).toEqual([
      'S',
      'Name | Note',
      'Ada | first',
      'Bo | a | b',
    ]);
  });

  it('a sheet of a kind that lies is read or a code, never thrown', async () => {
    const xlsx = book(['S', numbered(2, 'a')]);
    const ods = odsBook({ body: table('S', texts('a') + texts('a1')) });
    expect((await read(xlsx, ODS)).lines).toEqual((await read(ods, XLSX)).lines);
    const chart = shownBook({ sheets: [{ name: 'S', rows: '<row><c t="s"><v>5</v></c></row>' }] });
    for (const bytes of [chart, Buffer.from('not a workbook')]) {
      const content = await readContent(bytes, XLSX, 'f');
      expect(['table', 'other']).toContain(content.kind);
    }
  });
});
