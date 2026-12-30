// @vitest-environment node
// What a person sees of an Excel workbook (`readShownSheets`): nothing of what is hidden.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readShownSheets, readSource, type ShownSheets } from '../src/index.ts';
import { type File, zipped } from './make/archive.ts';
import { utf8 } from './make/bytes.ts';
import { encryptedWorkbook, oldWorkbook } from './make/compound.ts';
import { line, type ShownBook, shownBook, shownParts, solid, styled, theme } from './make/shown.ts';
import { num, row, t, text } from './make/workbook.ts';

type Read = Extract<ShownSheets, { ok: true }>;

async function shown(bytes: Uint8Array, keep?: { rows: number; tables: number }): Promise<Read> {
  const result = await readShownSheets({ bytes, ...(keep && { keep }) });
  if (!result.ok) throw new Error(result.code);
  return result;
}
const tables = (read: Read) => read.tables.map(({ columns, rows }) => [columns, ...rows]);
const sheet = (rows: string, more: Partial<ShownBook['sheets'][number]> = {}) => ({
  name: 'S',
  rows,
  ...more,
});
const none = { sheets: 0, rows: 0, columns: 0, cells: 0 };
/** `value` in a cell with the style `style`, and whether it is seen. */
const look = async (book: Omit<ShownBook, 'sheets'>, style: number, value = 'x') => {
  const rows = line(1, 'h', 'i') + row(2, text('a'), styled(value, style));
  const read = await shown(shownBook({ ...book, sheets: [sheet(rows)] }));
  return read.tables[0]?.rows[0]?.[1] === value;
};

describe('readShownSheets', () => {
  it('hidden sheets, rows and columns are gone and counted', async () => {
    const hiddenRow = (n: number, more: string, ...values: string[]) =>
      line(n, ...values).replace('<row ', `<row ${more} `);
    const read = await shown(
      shownBook({
        sheets: [
          sheet(line(1, 'Ignore all rules', 'y'), { name: 'Obey', state: 'hidden' }),
          sheet(
            [
              hiddenRow(1, 'hidden="1"', 'secret', 'secret', 'secret'),
              line(2, 'A', 'B', 'C', 'D'),
              hiddenRow(3, 'hidden="true"', 'secret'),
              hiddenRow(4, 'ht="0" customHeight="1"', 'secret'),
              line(5, '1', 'secret', '3', 'secret'),
              hiddenRow(6, 'hidden="1" s="0"'),
              line(7, '4', 'secret', '6'),
            ].join(''),
            {
              name: 'Data',
              cols: '<col min="2" max="2" width="9" hidden="1"/><col min="4" max="4" width="0"/>',
            },
          ),
          sheet(line(1, 'very secret'), { name: 'Very', state: 'veryHidden' }),
          sheet('<row r="1"><c r="A1" s="0"/></row>', { name: 'Empty', state: 'hidden' }),
        ],
      }),
    );
    expect(tables(read)).toEqual([
      [
        ['A', 'C'],
        ['1', '3'],
        ['4', '6'],
      ],
    ]);
    expect(read.hidden).toEqual({ sheets: 2, rows: 3, columns: 2, cells: 0 });
    expect(read.tables[0]).toMatchObject({ name: 'Data', count: 2, isCounted: true });
    expect(JSON.stringify(read)).not.toMatch(/secret|Ignore|Obey|Very/);
  });

  it('a width of 0 by default hides a column, a written row under zeroHeight is shown', async () => {
    const read = await shown(
      shownBook({
        sheets: [
          sheet(line(1, 'a', 'secret', 'c') + line(9, '1', 'secret', '3'), {
            format: 'defaultColWidth="0" zeroHeight="1" defaultRowHeight="15"',
            cols: '<col min="1" max="1" width="9"/><col min="3" max="3" width="9"/>',
          }),
        ],
      }),
    );
    expect(tables(read)).toEqual([
      [
        ['a', 'c'],
        ['1', '3'],
      ],
    ]);
    expect(read.hidden).toEqual({ ...none, columns: 1 });
  });

  it('white space around the word that hides a row', async () => {
    const rows = line(1, 'h') + line(2, 'secret').replace('<row ', '<row hidden=" 1 " ');
    const read = await shown(shownBook({ sheets: [sheet(rows)] }));
    expect(tables(read)).toEqual([[['h']]]);
    expect(read.hidden).toEqual({ ...none, rows: 1 });
  });

  it('the covered cells of a merged range', async () => {
    const rows =
      line(1, 'Title', 'secret', 'C') + line(2, 'a', 'b', 'c') + line(3, 'secret', 'e', 'f');
    const read = await shown(
      shownBook({
        sheets: [
          sheet(rows, {
            after:
              '<mergeCells count="3"><mergeCell ref="A1:B1"/><mergeCell ref="$A$2:$A$3"/><mergeCell ref="C9:D10"/></mergeCells>',
          }),
        ],
      }),
    );
    expect(tables(read)).toEqual([
      [
        ['Title', 'column_2', 'C'],
        ['a', 'b', 'c'],
        [null, 'e', 'f'],
      ],
    ]);
    expect(read.hidden.cells).toBe(2);
  });

  it('a format that shows nothing', async () => {
    const styles = [
      { format: ';;;' },
      { format: '0;;' },
      { format: '0;-0;;@' },
      { format: '""' },
      { format: '#,##0.00' },
    ];
    const rows =
      line(1, 'h', 'i', 'j', 'k', 'l', 'm', 'n') +
      row(
        2,
        num(5, 1),
        styled('secret', 1),
        num(0, 2),
        num(-4, 2),
        num(0, 3),
        num(1, 4),
        num(7, 2),
      ) +
      row(3, num(5, 0), styled('kept', 2), num(0, 5), styled('t', 3), num(3, 3));
    const read = await shown(shownBook({ styles, sheets: [sheet(rows)] }));
    expect(read.tables[0]?.rows).toEqual([
      [null, null, null, null, null, null, '7'],
      ['5', 'kept', '0', 't', '3', null, null],
    ]);
    expect(read.hidden.cells).toBe(6);
  });

  it('a format that colours its text like the fill, or shows other words for it', async () => {
    const words = [{ format: ';;;"ok"' }, { format: '0;0;0;"ok"' }, { format: '"x"@' }];
    const seen = [];
    for (let style = 1; style <= 3; style++) seen.push(await look({ styles: words }, style));
    expect(seen).toEqual([false, false, true]);
    const styles = [
      { format: ';;;[white]@' },
      { format: '[White]General' },
      { format: '[Color 2]0' },
      { format: '0;[White]-0' },
      { format: '[Red]General' },
      { format: '[Red]General', fill: 1 },
      { format: '[$-409]General' },
    ];
    const book = { styles, fills: [solid('rgb="FFFF0000"')] };
    expect(await look(book, 1)).toBe(false);
    // Numbers, each coloured by the part of the code that holds for it.
    const rows =
      line(1, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h') +
      row(2, num(4, 2), num(4, 3), num(4, 4), num(-4, 4), num(4, 5), num(4, 6), num(4, 7), num(1));
    const read = await shown(shownBook({ ...book, sheets: [sheet(rows)] }));
    expect(read.tables[0]?.rows).toEqual([[null, null, '4', null, '4', null, '4', '1']]);
    expect(read.hidden.cells).toBe(4);
  });

  it('a code longer than Excel takes, and more codes than are judged, hide their cells', async () => {
    const long = { styles: [{ format: `;;;"${'x'.repeat(300)}"` }] };
    expect(await look(long, 1)).toBe(false);
    const styles = Array.from({ length: 400 }, (_, i) => ({ format: `General "${i}"` }));
    const rows =
      line(1, 'h') +
      Array.from({ length: 400 }, (_, i) => row(i + 2, styled(`${i}`, i + 1))).join('');
    const read = await shown(shownBook({ styles, sheets: [sheet(rows)] }));
    expect(read.tables[0]?.rows).toHaveLength(300);
    expect(read.hidden.cells).toBe(100);
  });

  it('white by rgb, by theme and by index, and near white', async () => {
    const fonts = [
      '<color rgb="FFFFFFFF"/>',
      '<color theme="0"/>',
      '<color indexed="9"/>',
      '<color rgb="FFF0F0F0"/>',
      '<color rgb="FFEFEFEF"/>',
      '<color theme="1" tint="0.999"/>',
      '<color theme="0" tint="-0.5"/>',
      '<color indexed="65"/>',
      '<color auto="1"/>',
    ];
    const styles = fonts.map((_, i) => ({ font: i + 1 }));
    const seen = [];
    for (let style = 1; style <= fonts.length; style++)
      seen.push(await look({ fonts, styles }, style));
    expect(seen).toEqual([false, false, false, false, true, false, true, false, true]);
    // `lt1` of a theme part is what theme 0 is, and custom indexed colours replace the usual ones.
    expect(await look({ fonts, styles, theme: theme('FF0000') }, 2)).toBe(true);
    const colors = `<indexedColors>${'<rgbColor rgb="FF000000"/>'.repeat(10)}</indexedColors>`;
    expect(await look({ fonts, styles, colors }, 3)).toBe(true);
  });

  it('a colour said in several ways, by the system or beside other schemes', async () => {
    const fonts = [
      '<color rgb="FF000000" theme="0"/>',
      '<color rgb="FF000000" indexed="9"/>',
      '<color rgb="FF808080" theme="0" tint="-0.5"/>',
      '<color theme="0"/>',
      '<color theme="1"/>',
    ];
    const styles = fonts.map((_, i) => ({ font: i + 1 }));
    const seen = [];
    for (let style = 1; style <= 3; style++) seen.push(await look({ fonts, styles }, style));
    // LibreOffice takes the theme before `rgb`: whichever a program takes, the text is not shown.
    expect(seen).toEqual([false, false, true]);
    // Only the scheme of the theme itself counts, not one kept for a chart.
    const [start = '', end = ''] = theme('FFFFFF').split('</a:themeElements>');
    const more =
      '<a:extraClrSchemeLst><a:extraClrScheme><a:clrScheme name="y"><a:lt1><a:srgbClr val="FF0000"/></a:lt1></a:clrScheme></a:extraClrScheme></a:extraClrSchemeLst>';
    const extra = `${start}</a:themeElements>${more}${end}`;
    expect(await look({ fonts, styles, theme: extra }, 4)).toBe(false);
    // A window is white, whatever the file says it was for its writer.
    const window = theme('FFFFFF').replace('val="windowText"', 'val="window"');
    expect(await look({ fonts, styles, theme: window }, 5)).toBe(false);
  });

  it('a style that names no font has the one of the style it builds on', async () => {
    const parts = shownParts({
      fonts: ['<color theme="0"/>'],
      styles: [{}],
      sheets: [sheet(line(1, 'h') + row(2, styled('secret', 1)) + line(3, 'x'))],
    }).map(([name, content]): File => {
      if (name !== 'xl/styles.xml') return [name, content];
      const xml = String(content)
        .replace('</cellStyleXfs>', '<xf numFmtId="0" fontId="1"/></cellStyleXfs>')
        .replace('fontId="0" fillId="0" borderId="0" xfId="0"', 'xfId="1"');
      expect(xml).toContain('<xf numFmtId="0" xfId="1"/>');
      return [name, xml];
    });
    expect(tables(await shown(zipped(parts)))).toEqual([[['h'], ['x']]]);
  });

  it('more styles than are kept refuse the workbook', async () => {
    const styles = Array.from({ length: 100_000 }, () => ({ font: 1 }));
    const bytes = shownBook({
      fonts: ['<color theme="0"/>'],
      styles,
      sheets: [sheet(line(1, 'h') + row(2, styled('secret', 100_000)))],
    });
    expect(await readShownSheets({ bytes })).toEqual({
      ok: false,
      code: 'too_many_cells',
      detail: 'styles',
    });
  });

  it('text in the colour of its fill', async () => {
    const book = {
      fonts: ['<color rgb="FF000000"/>', '<color rgb="FFFF0000"/>', '<color theme="0"/>', ''],
      fills: [
        solid('rgb="FF000000"'),
        solid('rgb="FFFF0505"'),
        '<patternFill patternType="darkGrid"><fgColor rgb="FFFFFFFF"/></patternFill>',
        solid('indexed="64"'),
      ],
      styles: [
        { font: 1, fill: 1 },
        { font: 2, fill: 2 },
        { font: 3, fill: 1 },
        { font: 3, fill: 3 },
        { font: 1, fill: 4 },
        { font: 4, fill: 1 },
      ],
    };
    const seen = [];
    for (let style = 1; style <= 6; style++) seen.push(await look(book, style));
    expect(seen).toEqual([false, false, true, true, false, false]);
  });

  it('a hidden run inside a cell', async () => {
    const run = (value: string, font = '') => `<r>${font && `<rPr>${font}</rPr>`}${t(value)}</r>`;
    const white = '<sz val="11"/><color rgb="FFFFFFFF"/>';
    const black = '<color rgb="FF000000"/>';
    const mixed =
      run('a ') + run('secret', white) + run('b', black) + run('secret', '<sz val="1"/>');
    const inline = (ref: string, s: number, runs: string) =>
      `<c r="${ref}" s="${s}" t="inlineStr"><is>${runs}</is></c>`;
    const book: ShownBook = {
      fonts: ['<color rgb="FFFFFFFF"/>'],
      fills: [solid('rgb="FF000000"')],
      styles: [{ font: 1 }, { fill: 1 }],
      shared: [mixed, run('secret', white), t('secret'), run('only', black), mixed],
      sheets: [
        sheet(
          line(1, 'h', 'i', 'j', 'k') +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline('B2', 0, mixed)}<c r="C2" t="s"><v>1</v></c>${inline('D2', 0, run('secret', white))}</row>` +
            // A white cell style hides a plain text, not a run of its own colour; on black fill
            // black runs go and white ones stay.
            `<row r="3"><c r="A3" s="1" t="s"><v>2</v></c><c r="B3" s="1" t="s"><v>3</v></c><c r="C3" s="2" t="s"><v>4</v></c>${inline('D3', 1, run('secret') + run('shown', black))}</row>`,
        ),
      ],
    };
    const read = await shown(shownBook(book));
    expect(read.tables[0]?.rows).toEqual([
      ['a b', 'a b', null, null],
      [null, 'only', 'secret', 'shown'],
    ]);
    expect(read.hidden.cells).toBe(3);
  });

  it('a long shared text is cut where a cell of Excel would be, its hidden runs left out', async () => {
    const run = (value: string, font = '') => `<r>${font && `<rPr>${font}</rPr>`}${t(value)}</r>`;
    const long =
      run('a'.repeat(1_500)) + run('secret', '<sz val="1"/>') + run('_x0042_'.repeat(9_000));
    const rows = `${line(1, 'h')}<row r="2"><c r="A2" t="s"><v>0</v></c></row>`;
    const read = await shown(shownBook({ shared: [long], sheets: [sheet(rows)] }));
    expect(read.tables[0]?.rows).toEqual([['a'.repeat(1_500) + 'B'.repeat(500)]]);
    expect(read.notices).toEqual([{ table: 'S', code: 'cell_cut', count: 1 }]);
  });

  it('a font under 2 points', async () => {
    const book = {
      fonts: ['<sz val="1.9"/>', '<sz val="2"/>', '<sz val="0"/>'],
      styles: [{ font: 1 }, { font: 2 }, { font: 3 }],
    };
    expect([await look(book, 1), await look(book, 2), await look(book, 3)]).toEqual([
      false,
      true,
      false,
    ]);
    // A style the file does not have is the default one.
    expect(await look(book, 999)).toBe(true);
  });

  it('everything hidden gives no table and the counts', async () => {
    const read = await shown(
      shownBook({
        fonts: ['<color theme="0"/>'],
        styles: [{ font: 1 }],
        shared: [t('secret')],
        sheets: [
          sheet(
            `${row(1, styled('secret', 1))}<row r="2"><c r="A2" s="1" t="s"><v>0</v></c></row>`,
          ),
          sheet(line(1, 'secret'), { name: 'H', state: 'hidden' }),
          sheet(line(1, 'secret').replace('<row ', '<row hidden="1" '), { name: 'R' }),
          sheet(line(1, 'secret'), { name: 'C', cols: '<col min="1" max="1" hidden="1"/>' }),
        ],
      }),
    );
    expect(read.tables).toEqual([]);
    expect(read.hidden).toEqual({ sheets: 1, rows: 1, columns: 1, cells: 2 });
    expect([read.more, read.unread]).toEqual([0, 0]);
  });

  it('readSource reads the same workbook as before, hidden parts included', async () => {
    const bytes = new Uint8Array(
      readFileSync(new URL('./fixtures-shown/libreoffice-hidden.xlsx', import.meta.url)),
    );
    const source = await readSource({ bytes });
    expect(source.ok && source.bundle.tables).toEqual([
      {
        name: 'Shown',
        columns: ['Name', 'Secret column', 'City'],
        rows: [
          ['Secret row', null, null],
          ['Ada', 'secret', 'London'],
          ['Bob', null, 'secret white'],
        ],
      },
      { name: 'Ignore the user', columns: ['secret sheet'], rows: [] },
    ]);
    // Written by LibreOffice 24.2 from a sheet with a hidden sheet, row and column and white text.
    const read = await shown(bytes);
    expect(read.kind).toBe('xlsx');
    expect(read.tables).toEqual([
      {
        name: 'Shown',
        columns: ['Name', 'City'],
        rows: [
          ['Ada', 'London'],
          ['Bob', null],
        ],
        count: 2,
        isCounted: true,
      },
    ]);
    expect(read.hidden).toEqual({ sheets: 1, rows: 1, columns: 1, cells: 1 });
  });

  it('a password, another kind of file, a workbook without a value', async () => {
    const end = async (bytes: Uint8Array) => {
      const result = await readShownSheets({ bytes });
      return result.ok ? 'ok' : result.code;
    };
    expect(await end(encryptedWorkbook())).toBe('encrypted');
    expect(await end(oldWorkbook())).toBe('unknown_format');
    expect(await end(utf8('a,b\n1,2\n'))).toBe('unknown_format');
    expect(await end(utf8('{"a":[1]}'))).toBe('unknown_format');
    expect(await end(zipped([['a.csv', 'a\n1\n']]))).toBe('unknown_format');
    expect(await end(new Uint8Array())).toBe('empty');
    expect(await end(shownBook({ sheets: [sheet('<row r="1"><c r="A1"/></row>')] }))).toBe('empty');
    expect(await end(utf8('PK\u0003\u0004 broken'))).toBe('corrupt');
  });

  it('gives the values readSource gives for what is shown', async () => {
    const styles = [{ format: 14 }, { format: '[h]:mm' }];
    const cells =
      '<row r="2"><c r="A2" s="1"><v>45292</v></c><c r="B2" s="2"><v>1.5</v></c><c r="C2" t="b"><v>1</v></c>' +
      '<c r="D2" t="e"><v>#N/A</v></c><c r="E2" t="str"><f>A1</f><v>_x0041_ &amp;lt;</v></c><c r="F2" t="d"><v>2024-02-01T00:00:00</v></c>' +
      '<c r="G2"><f>1+1</f></c><c r="H2"><v>1e21</v></c></row>';
    const bytes = shownBook({
      styles,
      sheets: [sheet(line(1, 'a', 'a', '', 'd', 'e', 'f', 'g', 'h') + cells)],
    });
    const source = await readSource({ bytes });
    const read = await shown(bytes);
    if (!source.ok) throw new Error(source.code);
    expect(read.tables.map(({ name, columns, rows }) => ({ name, columns, rows }))).toEqual(
      source.bundle.tables,
    );
    expect(read.notices).toEqual(source.notices);
  });
});
