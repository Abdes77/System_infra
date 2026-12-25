// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, crc32, deflateRawSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ReadLimits, readSource } from '../src/index.ts';
import { Budget, effectiveLimits } from '../src/limits.ts';
import { rebuilt } from '../src/xlsx.ts';
import { isoText, NumberFormats, type NumberKind, serialText } from '../src/xlsx-formats.ts';
import { SheetScan } from '../src/xlsx-sheet.ts';
import { readXml, type XmlEvents } from '../src/xml.ts';
import { describeCases } from './cases/describe.ts';
import { archive, type Entry, type File, type Packed, repeatedly, zipped } from './make/archive.ts';
import { utf8, utf16 } from './make/bytes.ts';
import {
  type Book,
  type CellXml,
  num,
  parts,
  row,
  rows,
  shared,
  t,
  text,
  texts,
  withPart,
  worksheet,
} from './make/workbook.ts';
import { random } from './random.ts';

describeCases('xlsx');

const SHEET = 'xl/worksheets/sheet1.xml';
const partsOf = (rowsXml: string, book: Partial<Book> = {}) =>
  parts({ sheets: [{ name: 'S', rows: rowsXml }], ...book });

/** The code of a refusal with its detail, or the header and the rows of each table. */
async function readFiles(files: File[], limits: Partial<ReadLimits> = {}) {
  const result = await readSource({ bytes: zipped(files), limits });
  if (!result.ok) return result.detail ? `${result.code} (${result.detail})` : result.code;
  return result.bundle.tables.map(({ columns, rows: list }) => [columns, ...list]);
}
const read = (rowsXml: string, limits?: Partial<ReadLimits>, book?: Partial<Book>) =>
  readFiles(partsOf(rowsXml, book), limits);

const HEAD = row(1, text('a'), text('b'));
const TOO_MANY_CELLS = 'too_many_cells (maxCells)';

describe('row and column numbers', () => {
  it.each([
    ['a row number twice', HEAD + row(2, num(1)) + row(2, num(2))],
    ['a falling row number', HEAD + row(5, num(1)) + row(4, num(2))],
    ['a falling row number on an empty row', `${HEAD}<row r="5"/><row r="4"/>`],
    ['row 0', row(0, num(1))],
    ['a row number that is none', '<row r="1e3"><c><v>1</v></c></row>'],
    ['a negative row number', '<row r="-1"><c><v>1</v></c></row>'],
    ['a column twice', '<row r="1"><c r="B1"><v>1</v></c><c r="B1"><v>2</v></c></row>'],
    ['a falling column', '<row r="1"><c r="C1"><v>1</v></c><c r="B1"><v>2</v></c></row>'],
    ['a cell of another row', '<row r="1"><c r="A2"><v>1</v></c></row>'],
    ['a cell without a column', '<row r="1"><c r="1"><v>1</v></c></row>'],
    ['a cell without a row', '<row r="1"><c r="A"><v>1</v></c></row>'],
    ['a row number twice that no double can hold', `<row r="${'9'.repeat(400)}"/>`.repeat(2)],
    ['an attribute that cannot be read', '<row r="1" r=2><c><v>1</v></c></row>'],
  ])('refuses %s', async (_what, xml) => {
    expect(await read(xml)).toBe('corrupt');
  });

  it('go on where a row or a cell says none', async () => {
    const cell = (value: number, ref = '') => `<c${ref && ` r="${ref}"`}><v>${value}</v></c>`;
    const xml =
      `<row>${cell(1)}${cell(2, 'C1')}${cell(3)}</row>` +
      // The cell says the row that the row does not.
      `<row>${cell(4, 'b4')}${cell(5)}</row><row>${cell(6)}</row>`;
    expect(await read(xml)).toEqual([
      [
        ['1', 'column_2', '2', '3'],
        [null, '4', '5', null],
        ['6', null, null, null],
      ],
    ]);
  });

  it.each([
    ['a character reference', '<row r="&#51;0&#x30;0"><c r="A&#51;000"><v>1</v></c></row>'],
    ['a prefix', '<x:row r="3000"><x:c><x:v>1</x:v></x:c></x:row>'],
    ['the cell alone', '<row><c r="A3000"><v>1</v></c></row>'],
    ['single quotes and line ends', "<row\n\tr='3000'\n><c><v>1</v></c></row>"],
  ])('are seen behind %s', async (_what, far) => {
    expect(await read(HEAD + far, { maxCells: 5_998 })).toEqual([
      [
        ['a', 'b'],
        ['1', null],
      ],
    ]);
    expect(await read(HEAD + far, { maxCells: 5_997 })).toBe(TOO_MANY_CELLS);
  });

  it('count cells without a reference against the columns', async () => {
    const xml = `<row>${'<c><v>1</v></c>'.repeat(501)}</row>`;
    expect(await read(xml)).toBe('too_many_columns (maxColumns)');
    expect(await read(xml.replace('<v>1</v></c></row>', '</c></row>'))).toHaveLength(1);
  });

  it('count empty rows above the header like those between two rows', async () => {
    const xml = row(11, ...texts('a', 'b')) + row(12, num(1)) + row(14, num(2));
    expect(await read(xml, { maxCells: 26 })).toHaveLength(1);
    expect(await read(xml, { maxCells: 25 })).toBe(TOO_MANY_CELLS);
  });

  it('count padding when a late row makes the table wider', async () => {
    const xml = HEAD + row(2, num(1)) + row(3, num(1), null, null, num(2));
    expect(await read(xml, { maxCells: 8 })).toHaveLength(1);
    expect(await read(xml, { maxCells: 7 })).toBe(TOO_MANY_CELLS);
  });

  it('count nowhere without a value, be it the last row and column of Excel', async () => {
    const end = `<row r="1048575"/><row r="1048576"><c r="XFD1048576" s="1"/></row>`;
    const limits = { maxCells: 2, maxRows: 1, maxColumns: 2 };
    const want = [
      [
        ['a', 'b'],
        ['1', null],
      ],
    ];
    const book = { formats: [14] };
    expect(await read(HEAD + row(2, num(1)) + end, limits, book)).toEqual(want);
    const empties = `<row r="9"><c r="ZZ9" t="str"><v></v></c><c r="AAA9" t="inlineStr"/></row>`;
    expect(await read(HEAD + row(2, num(1)) + empties, limits)).toEqual(want);
  });

  it('stop the scan at the first limit they pass', async () => {
    // The rest of the sheet is no XML, which a scan that went on would find.
    const files = partsOf(`${HEAD}${row(9, num(1))}</broken>`);
    expect(await readFiles(files, { maxCells: 15 })).toBe(TOO_MANY_CELLS);
    expect(await readFiles(files)).toBe('corrupt');
  });
});

describe('a part', () => {
  const doctype = '<!DOCTYPE worksheet>';
  const files = partsOf(HEAD);

  it.each<[string, string, File[1]]>([
    ['the sheet', SHEET, worksheet(HEAD, '', doctype)],
    ['the sheet, in UTF-16 without a mark', SHEET, utf16(worksheet(HEAD, '', doctype), 'le')],
    ['the sheet, in UTF-16 the other way', SHEET, utf16(worksheet(HEAD, '', doctype), 'be')],
    // The text is read in pieces of 65,536 bytes.
    ...[-8, -4, -1, 0].map((shift): [string, string, File[1]] => [
      `the sheet, ${-shift} bytes before a piece ends`,
      SHEET,
      `<worksheet>${' '.repeat(65_536 - 11 + shift)}${doctype}</worksheet>`,
    ]),
    ['the sheet, in small letters', SHEET, worksheet(HEAD, '', '<!doctype worksheet>')],
    // No document type, so the parser takes it: only the look at the text before it refuses this.
    ['a comment of the sheet', SHEET, worksheet(HEAD, '', `<!-- ${doctype} -->`)],
    ['the relationships', '_rels/.rels', `${doctype}<Relationships/>`],
  ])('with a DOCTYPE in %s refuses the workbook', async (_what, part, content) => {
    expect(await readFiles(files)).toEqual([[['a', 'b']]]);
    expect(await readFiles(withPart(files, part, content))).toBe('corrupt');
  });

  it('with a DOCTYPE does so though no reader needs it, a damaged one does not', async () => {
    const beside = (name: string, content: string): File[] => [...files, [name, content]];
    expect(await readFiles(beside('docProps/core.xml', `${doctype}<a/>`))).toBe('corrupt');
    expect(await readFiles(beside('docProps/core.xml', '<a>no XML'))).toHaveLength(1);
    expect(await readFiles(beside('xl/media/image1.svg', `${doctype}<svg/>`))).toHaveLength(1);
    const entries = files.map(([name, content]): Entry => ({ name, data: utf8(String(content)) }));
    const lying: Entry = { name: 'docProps/app.xml', data: utf8('<a/>'), crc: 1 };
    expect(await readSource({ bytes: archive([...entries, lying]) })).toMatchObject({ ok: true });
  });

  const sheets = ['One', 'Two'].map((name) => ({ name, rows: HEAD }));
  it.each<[string, (list: File[]) => File[]]>([
    [
      'used by two sheets',
      (list) =>
        list.map(([name, xml]) => [name, String(xml).replace('sheet2.xml"/>', 'sheet1.xml"/>')]),
    ],
    [
      'of a sheet without a relationship',
      (list) => list.map(([name, xml]) => [name, String(xml).replace('r:id="rId2"', 'r:id="x"')]),
    ],
    ['nested a thousand levels', (list) => withPart(list, SHEET, '<a>'.repeat(1_001))],
    ['that is empty', (list) => withPart(list, SHEET, '')],
    [
      'with a name of more than 2,000 characters',
      (list) =>
        list.map(([name, xml]) => {
          const long = (text: string) => text.replace('worksheets/sheet2', 'x'.repeat(2_000));
          return [long(name), name.endsWith('.rels') ? long(String(xml)) : xml];
        }),
    ],
  ])('%s refuses the workbook', async (_what, change) => {
    const list = parts({ sheets });
    expect(await readFiles(list)).toHaveLength(2);
    expect(await readFiles(change(list))).toBe('corrupt');
  });

  it('lies where the relationships say, from the root too', async () => {
    const main = parts({ sheets, shared: [t('x')], formats: [14] });
    const moved = main.map(
      ([name, content]): File => [
        name.replace('xl/worksheets/', 'Tables/').replace('xl/', 'book/'),
        String(content)
          .replaceAll('"xl/workbook.xml"', '"/book/workbook.xml"')
          .replace('"worksheets/sheet1.xml"', '"../Tables/sheet1.xml"')
          .replace('"worksheets/sheet2.xml"', '"/TABLES/sheet2.xml"'),
      ],
    );
    expect(await readFiles(moved)).toHaveLength(2);
  });

  it('without cells, such as a chart, is a sheet without a table', async () => {
    const list = parts({ sheets }).map(
      ([name, xml]): File => [
        name,
        String(xml).replace(/worksheet"( Target="worksheets\/sheet2)/, 'chartsheet"$1'),
      ],
    );
    expect(await readSource({ bytes: zipped(list) })).toMatchObject({
      bundle: { tables: [{ name: 'One' }] },
      notices: [{ code: 'empty_table_dropped', table: 'Two' }],
    });
  });
});

describe('shared texts', () => {
  const long = 'x'.repeat(1_000);
  const xml = rows([shared(1)], ...Array.from({ length: 50 }, () => [shared(0)]));
  const book = { shared: [t(long), t('n')] };

  it('count for every cell that names them', async () => {
    expect(await read(xml, { maxUnpackedBytes: 50_001 }, book)).toHaveLength(1);
    expect(await read(xml, { maxUnpackedBytes: 50_000 }, book)).toBe(
      'unpacked_too_large (maxUnpackedBytes)',
    );
  });

  it('are cut before they are counted, and noticed for every cell', async () => {
    const limits = { maxUnpackedBytes: 10_000, maxCellChars: 100 };
    const result = await readSource({ bytes: zipped(partsOf(xml, book)), limits });
    expect(result).toMatchObject({ notices: [{ code: 'cell_cut', count: 50 }] });
  });

  it('may not be more than all cells and headers could name', async () => {
    const limits = { maxCells: 2, maxTables: 1, maxColumns: 2 };
    const many = (count: number) => ({ shared: Array.from({ length: count }, () => t('')) });
    expect(await read(HEAD, limits, many(4))).toHaveLength(1);
    expect(await read(HEAD, limits, many(5))).toBe(TOO_MANY_CELLS);
  });
});

describe('a cell', () => {
  const textOf = async (cell: string, book?: Partial<Book>) => {
    const table = await read(`${row(1, text('h'))}<row>${cell}<c><v>7</v></c></row>`, {}, book);
    return typeof table === 'string' ? table : table[0]?.[1]?.[0];
  };

  it.each([
    ['a number that is none', '<c><v>1,5</v></c>'],
    ['a hexadecimal number', '<c><v>0x10</v></c>'],
    ['white space for a number', '<c><v> </v></c>'],
    ['a number beyond every double', '<c><v>1e400</v></c>'],
    ['a shared text that does not exist', '<c t="s"><v>5</v></c>'],
    ['a shared text -1', '<c t="s"><v>-1</v></c>'],
    ['a shared text without a number', '<c t="s"/>'],
    ['a boolean that is none', '<c t="b"><v>2</v></c>'],
    ['an unknown type', '<c t="z"><v>1</v></c>'],
    ['a date that is none', '<c t="d"><v>2024-02-30</v></c>'],
  ])('is null for %s and spoils no other', async (_what, cell) => {
    expect(await textOf(cell)).toBeNull();
  });

  it.each([
    ['a style that does not exist', '<c s="99"><v>45292</v></c>', '45292'],
    ['CDATA', '<c t="inlineStr"><is><t><![CDATA[a<b&amp;]]></t></is></c>', 'a<b&amp;'],
    ['a comment inside', '<c t="str"><v>a<!-- <v>x</v> -->b</v></c>', 'ab'],
    ['line ends', '<c t="str"><v>a\r\nb\rc&#13;d</v></c>', 'a\nb\nc\rd'],
    ['escaped characters', '<c t="str"><v>a_x000D_b_x005F_x000D_</v></c>', 'a\rb_x000D_'],
    ['an unknown entity', '<c t="str"><v>&nbsp;&amp;#65;</v></c>', '&nbsp;&#65;'],
    ['an element of the same name deeper', '<c><x><v>1</v></x><v>2</v></c>', '2'],
    ['white space around a number', '<c><v> 1.50\n</v></c>', '1.5'],
    ['a type written out', '<c t="n"><v>+1.E2</v></c>', '100'],
  ])('is read with %s', async (_what, cell, want) => {
    expect(await textOf(cell)).toBe(want);
  });

  it('never gives the text of a formula', async () => {
    const f = '<f>SECRET(1)</f>';
    const xml = `<row><c t="str">${f}<v>h</v></c></row><row><c>${f}</c><c>${f}<v/></c><c t="str">${f}<v></v></c><c t="str"><f><![CDATA[SECRET]]></f><v>x</v></c></row>`;
    const result = await readSource({ bytes: zipped(partsOf(xml)) });
    expect(result).toMatchObject({
      bundle: { tables: [{ rows: [[null, null, null, 'x']] }] },
      // The empty text is a value a formula may have.
      notices: [{ code: 'formula_without_value', count: 2 }, { code: 'header_renamed' }],
    });
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });

  it('without the value of its formula is noticed also when the sheet has no other', async () => {
    const files = parts({
      sheets: [
        { name: 'A', rows: '<row><c><f>1</f></c></row>' },
        { name: 'B', rows: HEAD },
      ],
    });
    expect(await readSource({ bytes: zipped(files) })).toMatchObject({
      notices: [
        { table: 'A', code: 'formula_without_value', count: 1 },
        { table: 'A', code: 'empty_table_dropped' },
      ],
    });
  });
});

describe('number formats and dates', () => {
  const kindsOf = async (...formats: (number | string)[]) => {
    const styles = partsOf(HEAD, { formats }).find(([name]) => name === 'xl/styles.xml')?.[1];
    const read = new NumberFormats();
    await readXml(piecesOf(utf8(String(styles)), 1_000), read, new Budget(effectiveLimits()));
    return formats.map((_, i) => read.kindOf(String(i + 1)));
  };

  it.each<[NumberKind, (number | string)[]]>([
    ['date', [14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 47]],
    ['date', [27, 36, 50, 58, 71, 81]],
    ['elapsed', [46, 79]],
    ['number', [0, 1, 2, 9, 10, 11, 12, 13, 23, 37, 44, 48, 49, 59, 70, 82]],
    ['date', ['yyyy\\-mm\\-dd', 'D.M.YY', 'mmm', 'yyyy', 'h', 'h:mm AM/PM', 'mm:ss.0']],
    ['date', ['[$-407]d\\. mmmm\\ yyyy;@', '[Red]yyyy', '[$-411]ggge"年"m"月"d"日"', '"day" d']],
    ['elapsed', ['[h]:mm', '[hh]:mm:ss', '[mm]:ss', '[s]', '[$-409][h]:mm;@', '-[h]:mm']],
    ['number', ['General', '0', '#,##0.00', '0%', '0.0E+00', '# ?/?', '@', '#,##0;[Red]General']],
    ['number', ['0.00" days"', '[Red]0.00', '0\\h', '0 [$MDH-1]', '0" [h]"', '0_d', '0.00 USD']],
    ['number', [`${'y'.repeat(300)}`]],
  ])('are a %s: %j', async (kind, formats) => {
    expect(await kindsOf(...formats)).toEqual(formats.map(() => kind));
  });

  it('are those of the cells, not of the conditional formats', async () => {
    const styles =
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="14" formatCode="0"/></numFmts>' +
      '<cellStyleXfs><xf numFmtId="0"/><xf numFmtId="22"/></cellStyleXfs>' +
      '<cellXfs><xf numFmtId="164"/><xf numFmtId="14"/><xf xfId="1"/><xf/></cellXfs>' +
      '<dxfs><dxf><numFmt numFmtId="164" formatCode="yyyy"/></dxf></dxfs></styleSheet>';
    const formats = new NumberFormats();
    await readXml(piecesOf(utf8(styles), 50), formats, new Budget(effectiveLimits()));
    const kinds = ['0', '1', '2', '3', '4', 'x', undefined].map((s) => formats.kindOf(s));
    // The third takes the format of the style it builds on.
    expect(kinds).toEqual(['number', 'number', 'date', ...Array(4).fill('number')]);
  });

  it.each<[serial: number, in1900: string, in1904: string]>([
    [0, '00:00:00', '00:00:00'],
    [0.5, '12:00:00', '12:00:00'],
    [0.999999, '23:59:59', '23:59:59'],
    [1, '1900-01-01', '1904-01-02'],
    [1.25, '1900-01-01T06:00:00', '1904-01-02T06:00:00'],
    [59, '1900-02-28', '1904-02-29'],
    [59.999999, '1900-03-01T00:00:00', '1904-03-01T00:00:00'],
    [60, '60', '1904-03-01'],
    [60.5, '60.5', '1904-03-01T12:00:00'],
    [61, '1900-03-01', '1904-03-02'],
    [366, '1900-12-31', '1905-01-01'],
    [43_830, '2019-12-31', '2024-01-01'],
    [45_292.000006, '2024-01-01T00:00:01', '2028-01-02T00:00:01'],
    [2_957_003, '9995-12-30', '9999-12-31'],
    [2_957_004, '9995-12-31', '2957004'],
    [2_958_465, '9999-12-31', '2958465'],
    [2_958_465.999999, '2958465.999999', '2958465.999999'],
    [2_958_466, '2958466', '2958466'],
    [1e21, '1000000000000000000000', '1000000000000000000000'],
    [-0.5, '-0.5', '-0.5'],
    [-1, '-1', '-1'],
  ])('give the day %s as %s, from 1904 as %s', (serial, in1900, in1904) => {
    expect(serialText(serial, 'date', false)).toBe(in1900);
    expect(serialText(serial, 'date', true)).toBe(in1904);
  });

  it.each([
    [27.5 / 24, '27:30:00'],
    [0, '00:00:00'],
    [0.999999, '24:00:00'],
    [60, '1440:00:00'],
    [-1.5, '-36:00:00'],
    [-0.000001, '00:00:00'],
    [1e300, `1${'0'.repeat(300)}`],
  ])('give %s days of elapsed time as a total', (serial, want) => {
    expect(serialText(serial, 'elapsed', false)).toBe(want);
    expect(serialText(serial, 'elapsed', true)).toBe(want);
  });

  it.each([
    ['2023-03-15', '2023-03-15'],
    ['2023-03-15T00:00:00.000', '2023-03-15'],
    ['2023-03-15T18:05:09.700', '2023-03-15T18:05:10'],
    ['2023-03-15T18:05', '2023-03-15T18:05:00'],
    ['2023-03-15T00:00:00Z', '2023-03-15T00:00:00Z'],
    ['2023-12-31T23:59:59.9+02:00', '2024-01-01T00:00:00+02:00'],
    ['06:00:00.000', '06:00:00'],
    ['23:59:59.9', '23:59:59'],
    ['9999-12-31T23:59:59.9', null],
    ['2023-13-01', null],
    ['15.3.2023', null],
    ['', null],
  ])('of the strict standard: %j is %j', (iso, want) => {
    expect(isoText(iso)).toBe(want);
  });

  it('follow the system of the workbook, the first one it names', async () => {
    const files = partsOf(rows([text('h')], [num(1, 1)]), { formats: [14], date1904: true });
    const twice = files.map(
      ([name, xml]): File => [
        name,
        String(xml).replace(
          '<workbookPr date1904="1"/>',
          '<workbookPr date1904="true"/><workbookPr/>',
        ),
      ],
    );
    expect(await readFiles(twice)).toEqual([[['h'], ['1904-01-02']]]);
  });
});

/** Bytes in pieces of `size`. */
async function* piecesOf(bytes: Uint8Array, size: number): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

describe('readXml', () => {
  async function eventsOf(bytes: Uint8Array, size: number) {
    const events: string[] = [];
    let last = '';
    const on: XmlEvents = {
      open: (name, parent, attribute) => {
        events.push(`<${name} in ${parent}: ${attribute('a')}, ${attribute(':id')}`);
        last = '';
      },
      text: (value, name) => {
        last += value;
        events.push(`${name}: ${value}`);
      },
      close: (name, parent) => events.push(`>${name} in ${parent}: ${last}`),
    };
    await readXml(piecesOf(bytes, size), on, new Budget(effectiveLimits()));
    return events;
  }
  const XML = `<?xml version="1.0"?><!-- <a> --><x:r a='1>"2' xmlns:x="u"><b r:id="&#x1F600;&lt;"/>é😀 <c><![CDATA[<d>]]>&#128512;</c>${'long '.repeat(40_000)}</x:r>\n`;

  it('gives names, parents, attributes and texts', async () => {
    const events = await eventsOf(utf8(XML), 1_000_000);
    expect(events.map((e) => e.slice(0, 40))).toEqual([
      '<r in : 1>"2, undefined',
      '<b in r: undefined, 😀<',
      '>b in r: ',
      'r: é😀 ',
      '<c in r: undefined, undefined',
      'c: <d>',
      'c: 😀',
      '>c in r: <d>😀',
      `r: ${'long '.repeat(8)}`.slice(0, 40),
      `>r in : <d>😀${'long '.repeat(8)}`.slice(0, 40),
    ]);
  });

  it.each([2, 3, 7, 1_001, 65_537])('gives the same from pieces of %i bytes', async (size) => {
    const want = await eventsOf(utf8(XML), 1_000_000);
    expect(await eventsOf(utf8(XML), size)).toEqual(want);
    for (const order of ['le', 'be'] as const)
      expect(await eventsOf(utf16(`\uFEFF${XML}`, order), size)).toEqual(want);
  });
});

describe('what read-excel-file gets', () => {
  it('is an archive of three parts, not compressed', async () => {
    const bytes = rebuilt('<row><c><v>1</v></c></row>');
    expect(Object.keys(unzipSync(bytes))).toEqual([
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/sheet.xml',
    ]);
    expect(Buffer.from(bytes).toString('latin1')).toContain(
      '<sheetData><row><c><v>1</v></c></row>',
    );
  });

  it('holds what the scan accepted and nothing else of the sheet', async () => {
    const xml =
      '<worksheet><sheetViews/><sheetData><row r="3" spans="1:2" s="7"><c r="B3" s="1"><f>A1</f><v>45292</v></c><c r="C3"/><c r="D3" t="e"><v>#N/A</v></c></row>' +
      '<row r="900"><c r="A900" t="s"><v> 1 </v></c><c r="C900" t="str"><v>a&amp;&#60;_x000D__x005F_x0041_</v></c><c t="b"><v>0</v></c></row>' +
      '</sheetData><mergeCells><mergeCell ref="A1:B2"/></mergeCells></worksheet>';
    const formats = new NumberFormats();
    formats.open('xf', 'cellXfs', () => '0');
    formats.open('xf', 'cellXfs', () => '14');
    const budget = new Budget(effectiveLimits());
    const book = { budget, texts: ['', 'x'], cutTexts: new Set<number>(), formats, is1904: false };
    const scan = new SheetScan(book);
    await readXml(piecesOf(utf8(xml), 100), scan, budget);
    expect(scan.take()).toBe(
      '<row><c/><c><v>2024-01-01</v></c></row>' +
        '<row><c><v>s1</v></c><c/><c t="str"><v>a&amp;&lt;\r_x005F_x0041_</v></c><c><v>false</v></c></row>',
    );
    expect(scan.take()).toBe('');
  });

  it('comes back as the same grid, for 300 sheets of gaps and odd texts', async () => {
    const { pick, upTo } = random(4);
    const odd = [
      'a',
      ' ',
      '\n',
      '&',
      '<b>',
      '_x0041_',
      '_x005F_',
      ']]>',
      '😀',
      's1',
      'true',
      '\t"',
    ];
    for (let i = 0; i < 300; i++) {
      const grid = Array.from({ length: 1 + upTo(12) }, () =>
        Array.from({ length: 1 + upTo(8) }, () =>
          upTo(3) ? Array.from({ length: 1 + upTo(3) }, () => pick(odd)).join('') : null,
        ),
      );
      const known = grid.flat().filter((cell) => cell !== null);
      const asText = (value: string) => value.replaceAll(/_(?=x[0-9A-F]{4}_)/g, '_x005F_');
      const write = (value: string | null): CellXml => {
        if (value === null) return null;
        return upTo(1) ? text(asText(value)) : shared(known.indexOf(value));
      };
      const xml = grid.map((cells, r) => row(r * 2 + 1, ...cells.map(write))).join('');
      const filled = grid.filter((cells) => cells.some((cell) => cell !== null));
      const width = Math.max(0, ...filled.map((c) => c.findLastIndex((cell) => cell !== null) + 1));
      const want = filled.map((cells) => Array.from({ length: width }, (_, c) => cells[c] ?? null));
      const got = await read(xml, {}, { shared: known.map((value) => t(asText(value))) });
      if (!want.length) expect(got).toBe('empty');
      // The header has names in place of empty and repeated texts, which have their own tests.
      else expect(got[0]?.slice(1), `sheet ${i}`).toEqual(want.slice(1));
    }
  });

  it('comes in blocks, and a late column belongs to the rows of all', async () => {
    const count = 30_000;
    const line = (n: number) => row(n + 1, num(n), n % 1_000 ? null : text(`t${n}`));
    const xml = HEAD + Array.from({ length: count }, (_, i) => line(i + 1)).join('');
    const got = await read(xml + row(count + 2, null, null, text('last')));
    expect(got[0]).toHaveLength(count + 2);
    expect(got[0]?.[0]).toEqual(['a', 'b', 'column_3']);
    const list = (got[0] ?? []).slice(1, -1) as (string | null)[][];
    const isRight = ([n, word, last]: (string | null)[], i: number) =>
      n === String(i + 1) && word === ((i + 1) % 1_000 ? null : `t${n}`) && last === null;
    expect(list.findIndex((cells, i) => !isRight(cells, i))).toBe(-1);
    expect(got[0]?.at(-1)).toEqual([null, null, 'last']);
  });
});

describe('the memory of a small workbook, in a process of its own', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'timpr-xlsx-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** The workbook with one part put in its place, already packed. */
  function peakOf(
    part: string,
    packed: Packed,
    book: Partial<Book> = {},
    limits: Partial<ReadLimits> = {},
  ) {
    const entries = partsOf(HEAD, book).map(
      ([name, content]): Entry =>
        name === part ? { name, packed } : { name, data: utf8(String(content)), method: 8 },
    );
    const path = join(dir, 'book.xlsx');
    writeFileSync(path, archive(entries));
    const script = fileURLToPath(new URL('./read-peak.ts', import.meta.url));
    const run = spawnSync('node', [script, path, JSON.stringify(limits)], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    console.log(
      `peak: ${part} of ${packed.bytes.length} to ${packed.size} bytes: ${run.stdout.trim()}`,
    );
    return JSON.parse(run.stdout) as { end: string; raisedMb: number };
  }
  const START = '<worksheet><sheetData>';
  const END = '</sheetData></worksheet>';
  /**
   * The names all differ: a name that comes twice is refused for itself, whatever the tag costs. A block
   * is shorter than `LONGEST_TAG`: with a `<` in each, only what the parser holds shows how long the tag is.
   */
  const attributesOf = (block: number) =>
    Array.from({ length: 50_000 }, (_, i) => ` a${block}_${i}=""`).join('');
  /**
   * `head`, then `piece(i)` and `filler` `count` times, then `tail`. The pieces differ from each other,
   * unlike those of `repeatedly`; the filler is packed once, since packing each took as long as the read.
   */
  function inPieces(
    head: string,
    count: number,
    piece: (i: number) => string,
    filler: string,
    tail: string,
  ): Packed {
    const pack = (content: string): [bytes: Uint8Array, packed: Uint8Array] => {
      const bytes = utf8(content);
      return [bytes, deflateRawSync(bytes, { finishFlush: constants.Z_FULL_FLUSH })];
    };
    const packed: Uint8Array[] = [];
    let size = 0;
    let crc = 0;
    const add = ([bytes, small]: [Uint8Array, Uint8Array]) => {
      packed.push(small);
      size += bytes.length;
      crc = crc32(bytes, crc);
    };
    const fill = pack(filler);
    add(pack(head));
    for (let i = 0; i < count; i++) {
      add(pack(piece(i)));
      add(fill);
    }
    add(pack(tail));
    // The last block of the stream, empty.
    return { bytes: Buffer.concat([...packed, Uint8Array.of(3, 0)]), size, crc };
  }
  /** Fills a piece of the XML; the sign makes each of its characters take two bytes in memory. */
  const FILLER = `<!--€${'x'.repeat(65_536)}-->`;

  /** `most`: the peak may rise by so many MB. */
  type Small = [
    most: number,
    what: string,
    end: string,
    part: string,
    packed: () => Packed,
    book?: Partial<Book>,
    limits?: Partial<ReadLimits>,
  ];
  it.each<Small>([
    [
      200,
      'a row far down in one column',
      '1 x 1',
      SHEET,
      () => repeatedly(`${START}${row(1, text('a'))}`, row(4_900_000, num(1)), 1, END),
    ],
    [
      200,
      'a row far down in three columns',
      'too_many_cells',
      SHEET,
      () => repeatedly(START + HEAD, row(3_000_000, ...texts('1', '2', '3')), 1, END),
    ],
    [
      200,
      'a text of 100 MB in one cell',
      'corrupt',
      SHEET,
      () =>
        repeatedly(
          `${START}<row><c t="str"><v>`,
          'x'.repeat(1_000_000),
          100,
          `</v></c></row>${END}`,
        ),
    ],
    [
      200,
      'a tag of millions of attributes',
      'corrupt',
      SHEET,
      () => inPieces(`${START}<row`, 40, attributesOf, ' ', `/>${END}`),
    ],
    [
      200,
      'such a tag with `<` in a value now and then',
      'corrupt',
      SHEET,
      () => inPieces(`${START}<row`, 40, (i) => `${attributesOf(i)} b${i}="<"`, ' ', `/>${END}`),
    ],
    [
      100,
      '100 million shared texts without a letter',
      'too_many_cells',
      'xl/sharedStrings.xml',
      () => repeatedly('<sst>', '<si/>'.repeat(200_000), 500, '</sst>'),
      { shared: [t('x')] },
      // Half of the default, so that half as many are read before the end.
      { maxCells: 2_500_000 },
    ],
    // What is kept of a part may not keep the XML around it.
    [
      100,
      'short shared texts far apart',
      '0 x 2',
      'xl/sharedStrings.xml',
      () =>
        repeatedly('<sst>', `<si><t>twenty characters it is</t></si>${FILLER}`, 2_000, '</sst>'),
      { shared: [t('x')] },
    ],
    [
      100,
      'short codes of formats far apart',
      '0 x 2',
      'xl/styles.xml',
      () =>
        inPieces(
          '<styleSheet><numFmts>',
          2_000,
          (i) => `<numFmt numFmtId="${i}" formatCode="yyyy-mm-dd hh:mm:ss"/>`,
          FILLER,
          '</numFmts></styleSheet>',
        ),
      { formats: [14] },
    ],
    [
      100,
      'a text with a comment after each character',
      '1 x 2',
      SHEET,
      () =>
        repeatedly(
          `${START}${HEAD}<row><c t="str"><v>`,
          'a<!---->'.repeat(100_000),
          50,
          `</v></c></row>${END}`,
        ),
    ],
    [
      200,
      'open elements with long names',
      'corrupt',
      SHEET,
      // Most of each is a value, which the parser passes ten times as fast as a name.
      () => repeatedly('<worksheet>', `<${'a'.repeat(1e5)} b="${'x'.repeat(9e5)}">`, 300),
    ],
  ])('stays within %i MB for %s', (most, _what, end, part, packed, book, limits) => {
    const peak = peakOf(part, packed(), book, limits);
    expect(peak.end).toBe(end);
    expect(peak.raisedMb).toBeLessThan(most);
  });
});
