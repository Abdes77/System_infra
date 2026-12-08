// `buildXlsx` writes the file by hand, so the test reads it back the way a reader would: the zip
// is opened with fflate, every part is parsed as XML (happy-dom), and every written value is
// found again with its type and style. The structure rules of the package (parts named, targets
// present, styles defined) are checked on every file the tests make; the hostile corpus goes
// through cells, column titles and sheet names.
import { strFromU8, unzipSync } from 'fflate';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { PRINT_LIMITS, PrintLimitError, type XlsxCell, type XlsxSheet } from '../src/index.ts';
import { buildXlsx } from '../src/xlsx.ts';
import HOSTILE from './fixtures/hostile.json';

const CORPUS: string[] = HOSTILE;
const parser = new new Window().DOMParser();

/** The text of an XML part, checked to be well formed: no forbidden character, no stray `&`. */
function parseXml(name: string, xml: string): Document {
  expect(xml, name).not.toMatch(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the test names the forbidden range
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/,
  );
  expect(xml, name).not.toMatch(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
  );
  expect(xml, name).not.toMatch(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);
  const doc = parser.parseFromString(xml, 'application/xml') as unknown as Document;
  expect(doc.querySelector('parsererror'), name).toBeNull();
  expect(doc.documentElement, name).not.toBeNull();
  return doc;
}

interface Read {
  type: 'string' | 'number' | 'boolean' | 'empty' | 'other';
  value: string;
  style: number;
  formula: boolean;
}

interface Sheet {
  name: string;
  grid: Map<string, Read>;
  doc: Document;
  panes: Element[];
  cols: { min: number; max: number; width: number }[];
}

interface Book {
  files: Record<string, string>;
  sheets: Sheet[];
  styles: Document;
  xfCount: number;
}

const rel = (path: string, target: string) =>
  target.startsWith('/')
    ? target.slice(1)
    : `${path.split('/').slice(0, -1).join('/')}/${target}`.replace(/^\//, '');

/** Opens a workbook and checks the structure rules; returns the cells by reference (`B2`). */
function open(bytes: Uint8Array): Book {
  const unzipped = unzipSync(bytes);
  const files: Record<string, string> = {};
  for (const [name, data] of Object.entries(unzipped)) files[name] = strFromU8(data);
  const docs = Object.fromEntries(Object.entries(files).map(([n, x]) => [n, parseXml(n, x)]));
  const need = (name: string): Document => {
    const d = docs[name];
    if (!d) throw new Error(`missing part ${name}`);
    return d;
  };

  // [Content_Types].xml names parts that exist
  const types = need('[Content_Types].xml');
  const overrides = [...types.querySelectorAll('Override')].map((o) => o.getAttribute('PartName'));
  for (const part of overrides) expect(files[(part ?? '').slice(1)], `part ${part}`).toBeDefined();
  expect(Object.keys(files).sort()).toEqual(
    [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      ...overrides.map((p) => (p ?? '').slice(1)).filter((p) => p.startsWith('xl/worksheets/')),
    ].sort(),
  );
  // every relationship target exists
  for (const relsPath of ['_rels/.rels', 'xl/_rels/workbook.xml.rels']) {
    const base = relsPath === '_rels/.rels' ? '_rels/x' : 'xl/_rels/x';
    for (const r of need(relsPath).querySelectorAll('Relationship')) {
      const target = r.getAttribute('Target') ?? '';
      const from = relsPath === '_rels/.rels' ? '' : 'xl/';
      const path = target.startsWith('/') ? target.slice(1) : `${from}${target}`;
      expect(files[path], `${base} -> ${target}`).toBeDefined();
    }
  }
  // every sheet of workbook.xml points to an existing relationship; names are unique
  const workbook = need('xl/workbook.xml');
  const relsById = new Map(
    [...need('xl/_rels/workbook.xml.rels').querySelectorAll('Relationship')].map((r) => [
      r.getAttribute('Id') ?? '',
      r.getAttribute('Target') ?? '',
    ]),
  );
  const names: string[] = [];
  const sheets: Sheet[] = [];
  for (const s of workbook.querySelectorAll('sheet')) {
    const name = s.getAttribute('name') ?? '';
    names.push(name);
    expect(name.length).toBeLessThanOrEqual(PRINT_LIMITS.xlsxSheetName);
    expect(name).not.toMatch(/[[\]:*?/\\]/);
    expect(name).not.toBe('');
    const target = relsById.get(s.getAttribute('r:id') ?? '');
    expect(target, `sheet ${name}`).toBeDefined();
    const path = rel('xl/workbook.xml', target ?? '');
    const doc = need(path);
    const grid = new Map<string, Read>();
    for (const c of doc.querySelectorAll('c')) {
      const t = c.getAttribute('t');
      const style = Number(c.getAttribute('s') ?? 0);
      const v = c.querySelector('v')?.textContent ?? '';
      const is = c.querySelector('is');
      const inlineText = is ? [...is.querySelectorAll('t')].map((x) => x.textContent).join('') : '';
      let read: Read;
      if (t === 'inlineStr') read = { type: 'string', value: inlineText, style, formula: false };
      else if (t === 'b') read = { type: 'boolean', value: v, style, formula: false };
      else if (t === null || t === 'n') {
        read =
          v === ''
            ? { type: 'empty', value: '', style, formula: false }
            : { type: 'number', value: v, style, formula: false };
      } else read = { type: 'other', value: v, style, formula: false };
      grid.set(c.getAttribute('r') ?? '', read);
    }
    const cols = [...doc.querySelectorAll('col')].map((c) => ({
      min: Number(c.getAttribute('min')),
      max: Number(c.getAttribute('max')),
      width: Number(c.getAttribute('width')),
    }));
    sheets.push({ name, grid, doc, panes: [...doc.querySelectorAll('pane')], cols });
    expect(doc.querySelectorAll('f'), `formula in ${name}`).toHaveLength(0);
  }
  expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);

  // every style index used by a cell exists
  const styles = need('xl/styles.xml');
  const xfCount = styles.querySelectorAll('cellXfs > xf').length;
  expect(Number(styles.querySelector('cellXfs')?.getAttribute('count'))).toBe(xfCount);
  for (const sheet of sheets) {
    for (const [ref, c] of sheet.grid)
      expect(c.style, `${sheet.name}!${ref}`).toBeLessThan(xfCount);
  }
  return { files, sheets, styles, xfCount };
}

/** The number format code of a style index (the built-in ones are not looked up). */
function formatOf(book: Book, style: number): string | null {
  const xf = book.styles.querySelectorAll('cellXfs > xf')[style];
  const id = xf?.getAttribute('numFmtId') ?? '';
  const fmt = [...book.styles.querySelectorAll('numFmts > numFmt')].find(
    (f) => f.getAttribute('numFmtId') === id,
  );
  return fmt?.getAttribute('formatCode') ?? null;
}

const sheet = (
  rows: XlsxCell[][],
  columns: XlsxSheet['columns'] = [],
  name = 'Data',
): XlsxSheet => ({
  name,
  columns,
  rows,
});
const one = (rows: XlsxCell[][], columns: XlsxSheet['columns'] = []): Sheet => {
  const first = open(buildXlsx([sheet(rows, columns)])).sheets[0];
  if (!first) throw new Error('no sheet');
  return first;
};

/** Characters XML 1.0 forbids, removed by an independent implementation. */
const stripXml = (s: string) =>
  s
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the test names the forbidden range
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');

describe('values', () => {
  it('writes strings as inline strings, XML-escaped', () => {
    const s = one([['plain', 'R&D <b> "q" \'a\'', 'tab\there\nline\r\nend', '']]);
    expect(s.grid.get('A2')).toMatchObject({ type: 'string', value: 'plain', style: 0 });
    expect(s.grid.get('B2')?.value).toBe('R&D <b> "q" \'a\'');
    expect(s.grid.get('C2')?.value).toBe('tab\there\nline\r\nend');
    expect(s.grid.get('D2')).toMatchObject({ type: 'string', value: '' });
  });

  it('writes finite numbers, booleans and nothing for null or a number that is not finite', () => {
    const s = one([
      [1, -2.5, 0, 1e21, 0.1 + 0.2, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
      [true, false, null],
    ]);
    const num = (ref: string) => s.grid.get(ref);
    expect(num('A2')).toMatchObject({ type: 'number', value: '1', style: 0 });
    expect(Number(num('B2')?.value)).toBe(-2.5);
    expect(Number(num('C2')?.value)).toBe(0);
    expect(Number(num('D2')?.value)).toBe(1e21);
    expect(Number(num('E2')?.value)).toBe(0.1 + 0.2);
    for (const ref of ['F2', 'G2', 'H2']) expect(num(ref), ref).toBeUndefined();
    expect(num('A3')).toMatchObject({ type: 'boolean', value: '1' });
    expect(num('B3')).toMatchObject({ type: 'boolean', value: '0' });
    expect(num('C3')).toBeUndefined();
    expect(s.doc.querySelectorAll('row')).toHaveLength(2);
  });

  it('writes a date as the serial day number with a date style, an invalid one as its text', () => {
    const book = open(
      buildXlsx([
        sheet([
          [
            { date: '2024-02-29' },
            { date: '1900-03-01' },
            { date: '2000-01-01' },
            { date: '9999-12-31' },
          ],
          [
            { date: '2023-02-29' },
            { date: '2024-1-1' },
            { date: '0001-01-01' },
            { date: '=1+1' },
            { date: 5 } as never,
          ],
        ]),
      ]),
    );
    const g = book.sheets[0]?.grid;
    expect(g?.get('A2')).toMatchObject({ type: 'number', value: '45351' });
    expect(g?.get('B2')?.value).toBe('61');
    expect(g?.get('C2')?.value).toBe('36526');
    expect(g?.get('D2')?.value).toBe('2958465');
    const style = g?.get('A2')?.style ?? 0;
    expect(style).toBeGreaterThan(0);
    for (const ref of ['B2', 'C2', 'D2']) expect(g?.get(ref)?.style).toBe(style);
    expect(formatOf(book, style)).toBe('yyyy-mm-dd');
    for (const [ref, text] of [
      ['A3', '2023-02-29'],
      ['B3', '2024-1-1'],
      ['C3', '0001-01-01'],
      ['D3', '=1+1'],
    ] as const) {
      expect(g?.get(ref), ref).toMatchObject({ type: 'string', value: text, style: 0 });
    }
    expect(g?.get('E3')).toBeUndefined();
  });

  it('writes money as the exact decimal of the minor units with a format of its digits and currency', () => {
    const book = open(
      buildXlsx([
        sheet([
          [
            { money: 1234, currency: 'EUR', digits: 2 },
            { money: -5, currency: 'EUR', digits: 2 },
            { money: 0, currency: 'KWD', digits: 3 },
            { money: 777, currency: 'JPY', digits: 0 },
            { money: Number.MAX_SAFE_INTEGER, currency: 'USD', digits: 2 },
            { money: 1234, currency: 'eur', digits: 2 },
            { money: 1234, currency: 'EURO', digits: 2 },
            { money: Number.NaN, currency: 'EUR', digits: 2 },
            { money: 12, currency: 'EUR', digits: 2 },
          ],
        ]),
      ]),
    );
    const g = book.sheets[0]?.grid;
    const read = (ref: string) => {
      const c = g?.get(ref);
      return [c?.value, c ? formatOf(book, c.style) : undefined];
    };
    expect(read('A2')).toEqual(['12.34', '#,##0.00 "EUR"']);
    expect(read('B2')).toEqual(['-0.05', '#,##0.00 "EUR"']);
    expect(read('C2')).toEqual(['0.000', '#,##0.000 "KWD"']);
    expect(read('D2')).toEqual(['777', '#,##0 "JPY"']);
    expect(read('E2')).toEqual(['90071992547409.91', '#,##0.00 "USD"']);
    expect(read('F2')).toEqual(['12.34', '#,##0.00']);
    expect(read('G2')).toEqual(['12.34', '#,##0.00']);
    expect(g?.get('H2')).toBeUndefined();
    expect(g?.get('A2')?.style).toBe(g?.get('I2')?.style);
  });

  it('uses digits only as an integer from 0 to 6', () => {
    const book = open(
      buildXlsx([
        sheet([
          [
            { money: 1234, currency: 'EUR', digits: -1 },
            { money: 1234, currency: 'EUR', digits: 2.5 },
            { money: 1234, currency: 'EUR', digits: 9 },
            { money: 1234, currency: 'EUR', digits: Number.POSITIVE_INFINITY },
            { money: 1234, currency: 'EUR', digits: 6 },
            { money: 1234, currency: 'EUR', digits: '3' as never },
            { money: 5, currency: 'EUR', digits: 9 },
          ],
        ]),
      ]),
    );
    const g = book.sheets[0]?.grid;
    const read = (ref: string) => [g?.get(ref)?.value, formatOf(book, g?.get(ref)?.style ?? 0)];
    expect(read('A2')).toEqual(['1234', '#,##0 "EUR"']);
    expect(read('B2')).toEqual(['12.34', '#,##0.00 "EUR"']);
    expect(read('C2')).toEqual(['0.001234', '#,##0.000000 "EUR"']);
    expect(read('D2')).toEqual(['0.001234', '#,##0.000000 "EUR"']);
    expect(read('E2')).toEqual(['0.001234', '#,##0.000000 "EUR"']);
    expect(read('F2')).toEqual(['12.34', '#,##0.00 "EUR"']);
    expect(read('G2')).toEqual(['0.000005', '#,##0.000000 "EUR"']);
  });

  it('never writes a formula, whatever a string starts with', () => {
    const texts = ['=1+1', '+A1', '-1+2', '@SUM(A1)', '=HYPERLINK("http://x","y")', '\t=1', ' =1'];
    const bytes = buildXlsx([
      sheet(
        [texts],
        texts.map((title) => ({ title })),
        '=1+1',
      ),
    ]);
    const book = open(bytes);
    const s = book.sheets[0];
    texts.forEach((t, i) => {
      const col = String.fromCharCode(65 + i);
      expect(s?.grid.get(`${col}2`), t).toMatchObject({ type: 'string', value: t });
      expect(s?.grid.get(`${col}1`), t).toMatchObject({ type: 'string', value: t });
    });
    for (const [name, xml] of Object.entries(book.files)) expect(xml, name).not.toMatch(/<f[\s>/]/);
  });

  it('cuts a string at 32,767 characters', () => {
    const s = one([['x'.repeat(40000), `${'y'.repeat(32766)}😀`, 'z'.repeat(32767)]]);
    expect(s.grid.get('A2')?.value).toBe('x'.repeat(32767));
    expect(s.grid.get('B2')?.value).toBe('y'.repeat(32766));
    expect(s.grid.get('C2')?.value).toHaveLength(32767);
  });

  it('removes the characters XML 1.0 forbids', () => {
    const raw = `a\u0000b\u0008c\u000bd\u000ce\u001ff￾g￿h${String.fromCharCode(0xd800)}i${String.fromCharCode(0xdc00)}j😀k`;
    const s = one([[raw]], [{ title: raw }]);
    expect(s.grid.get('A2')?.value).toBe('abcdefghij😀k');
    expect(s.grid.get('A1')?.value).toBe('abcdefghij😀k');
  });

  it('writes cells of a type it does not know as empty', () => {
    const s = one([
      [undefined as never, {} as never, [] as never, 10n as never, { date: 1 } as never],
      'row' as never,
    ]);
    expect(s.grid.size).toBe(0);
  });

  it('is the same file for the same workbook', () => {
    const rows: XlsxCell[][] = [['a', 1, { date: '2024-01-01' }]];
    expect(buildXlsx([sheet(rows)])).toEqual(buildXlsx([sheet(rows)]));
  });
});

describe('structure', () => {
  it('holds the parts of a workbook, a frozen header row and column widths', () => {
    const book = open(
      buildXlsx([
        sheet(
          [['a', 1]],
          [{ title: 'Name', width: 30 }, { title: 'Count' }, { title: 'Wide', width: 900 }],
        ),
        sheet(
          [[2]],
          [
            { title: 'N', width: 0 },
            { title: 'M', width: Number.NaN },
          ],
          'Second',
        ),
      ]),
    );
    expect(Object.keys(book.files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    const [first, second] = book.sheets;
    expect(first?.name).toBe('Data');
    expect(first?.panes).toHaveLength(1);
    expect(first?.panes[0]?.getAttribute('ySplit')).toBe('1');
    expect(first?.panes[0]?.getAttribute('state')).toBe('frozen');
    expect(first?.cols).toEqual([
      { min: 1, max: 1, width: 30 },
      { min: 3, max: 3, width: 255 },
    ]);
    expect(first?.grid.get('A1')).toMatchObject({ type: 'string', value: 'Name' });
    expect(first?.grid.get('A1')?.style).toBeGreaterThan(0);
    expect(first?.grid.get('A2')?.style).toBe(0);
    expect(second?.cols).toEqual([]);
    expect(second?.panes).toHaveLength(1);
    const bold = book.styles.querySelectorAll('cellXfs > xf')[first?.grid.get('A1')?.style ?? 0];
    const font = book.styles.querySelectorAll('fonts > font')[Number(bold?.getAttribute('fontId'))];
    expect(font?.querySelector('b')).not.toBeNull();
  });

  it('writes a workbook with one empty sheet for no sheets, and a sheet without rows or columns', () => {
    const none = open(buildXlsx([]));
    expect(none.sheets.map((s) => s.name)).toEqual(['Sheet1']);
    const empty = open(buildXlsx([{ name: 'E', columns: [], rows: [] }]));
    expect(empty.sheets[0]?.grid.size).toBe(0);
  });

  it('puts the cells of a row in the columns of its position', () => {
    const wide = Array.from({ length: 30 }, (_, i) => i);
    const s = one([wide]);
    expect(s.grid.get('Z2')?.value).toBe('25');
    expect(s.grid.get('AA2')?.value).toBe('26');
    expect(s.grid.get('AD2')?.value).toBe('29');
  });

  it('cuts the columns at the 16,384 of a sheet', () => {
    const s = one([Array.from({ length: 16400 }, (_, i) => i)]);
    expect(s.grid.get('XFD2')?.value).toBe('16383');
    expect(s.grid.size).toBe(16384);
  });

  it('cleans, cuts and uniquifies the sheet names', () => {
    const names = [
      'R&D',
      'a/b:c*d?e[f]g\\h',
      '',
      'x'.repeat(40),
      'x'.repeat(40),
      'Data',
      'data',
      'DATA',
      "'quoted'",
      'tab\tname\n',
      '<b>"q"</b>',
      '😀'.repeat(20),
    ];
    const book = open(buildXlsx(names.map((n) => sheet([['v']], [], n))));
    expect(book.sheets.map((s) => s.name)).toEqual([
      'R&D',
      'a_b_c_d_e_f_g_h',
      'Sheet3',
      'x'.repeat(31),
      `${'x'.repeat(27)} (2)`,
      'Data',
      'data (2)',
      'DATA (3)',
      '_quoted_',
      'tab name ',
      '<b>"q"<_b>',
      '😀'.repeat(15),
    ]);
    expect(open(buildXlsx([sheet([], [], 7 as never)])).sheets[0]?.name).toBe('Sheet1');
  });

  it('never splits a surrogate pair when it makes a duplicate name unique', () => {
    const name = '😀'.repeat(20);
    const book = open(buildXlsx([sheet([['v']], [], name), sheet([['v']], [], name)]));
    expect(book.sheets.map((s) => s.name)).toEqual(['😀'.repeat(15), `${'😀'.repeat(13)} (2)`]);
  });

  it('writes a title of a column that is not a string as an empty cell', () => {
    const s = one([[1]], [{ title: 5 as never }, { title: 'B' }]);
    expect(s.grid.get('A1')).toBeUndefined();
    expect(s.grid.get('B1')?.value).toBe('B');
  });

  it('refuses more than 20 sheets and more than 100,000 rows in a sheet', () => {
    const ok = Array.from({ length: PRINT_LIMITS.xlsxSheets }, (_, i) => sheet([], [], `S${i}`));
    expect(() => buildXlsx(ok)).not.toThrow();
    expect(() => buildXlsx([...ok, sheet([])])).toThrow(PrintLimitError);
    const full = Array.from({ length: PRINT_LIMITS.xlsxRows }, () => [] as XlsxCell[]);
    expect(() => buildXlsx([sheet(full)])).not.toThrow();
    let error: unknown;
    try {
      buildXlsx([sheet([]), sheet([...full, []])]);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(PrintLimitError);
    expect((error as PrintLimitError).limit).toBe('xlsxRows');
    try {
      buildXlsx([...ok, sheet([])]);
    } catch (e) {
      expect((e as PrintLimitError).limit).toBe('xlsxSheets');
    }
  });

  it('holds at most 200 money formats and gives the rest the format without a currency', () => {
    const codes: string[] = [];
    for (let i = 0; i < 260; i += 1) {
      codes.push(String.fromCharCode(65 + (i % 26), 65 + (Math.floor(i / 26) % 26), 65));
    }
    const book = open(
      buildXlsx([sheet([codes.map((currency) => ({ money: 1, currency, digits: 2 }))])]),
    );
    const formats = new Set(
      [...(book.sheets[0]?.grid.values() ?? [])].map((c) => formatOf(book, c.style)),
    );
    expect(formats.size).toBe(201);
    expect(formats.has('#,##0.00')).toBe(true);
  });
});

describe('the hostile corpus', () => {
  it('survives in cells and column titles, every part parses and every value reads back', () => {
    const cols = (strings: string[]) => strings.map((title) => ({ title }));
    for (let start = 0; start < CORPUS.length; start += 20) {
      const strings = CORPUS.slice(start, start + 20);
      const s = one([strings], cols(strings));
      strings.forEach((raw, i) => {
        const ref = columnLetter(i);
        const expected = stripXml(raw).slice(0, 32767);
        expect(s.grid.get(`${ref}2`)?.value, `cell ${JSON.stringify(raw.slice(0, 40))}`).toBe(
          expected,
        );
        expect(s.grid.get(`${ref}2`)?.type).toBe('string');
        expect(s.grid.get(`${ref}1`)?.value, `title ${JSON.stringify(raw.slice(0, 40))}`).toBe(
          expected,
        );
      });
    }
  });

  it('survives as a date text, a currency and a digits value', () => {
    for (let start = 0; start < CORPUS.length; start += 20) {
      const strings = CORPUS.slice(start, start + 20);
      const row: XlsxCell[] = [
        ...strings.map((date): XlsxCell => ({ date })),
        ...strings.map((currency): XlsxCell => ({ money: 123, currency, digits: 2 })),
        ...strings.map(
          (digits): XlsxCell => ({ money: 123, currency: 'EUR', digits: digits as never }),
        ),
      ];
      const s = one([row]);
      strings.forEach((raw, i) => {
        expect(s.grid.get(`${columnLetter(i)}2`)?.value).toBe(stripXml(raw).slice(0, 32767));
        expect(s.grid.get(`${columnLetter(i + strings.length)}2`)?.value).toBe('1.23');
        expect(s.grid.get(`${columnLetter(i + 2 * strings.length)}2`)?.value).toBe('1.23');
      });
    }
  });

  it('survives in sheet names: cleaned, cut, unique and still XML', () => {
    for (let start = 0; start < CORPUS.length; start += 20) {
      const strings = CORPUS.slice(start, start + 20);
      const book = open(buildXlsx(strings.map((n) => sheet([['v']], [{ title: n }], n))));
      book.sheets.forEach((s, i) => {
        const raw = strings[i] ?? '';
        const cleaned = Array.from(
          stripXml(raw)
            .replace(/[[\]:*?/\\]/g, '_')
            .replace(/[\t\n\r]/g, ' '),
        )
          .slice(0, 40)
          .join('');
        const cut = cleaned.slice(0, 31).replace(/[\uD800-\uDBFF]$/, '');
        const base = (cut === '' || cut.trim() === '' ? `Sheet${i + 1}` : cut).replace(
          /^'|'$/g,
          '_',
        );
        const exact = s.name === base;
        const numbered = /^.* \(\d+\)$/.test(s.name) && s.name.startsWith(base.slice(0, 5));
        expect(
          exact || numbered,
          `${JSON.stringify(raw.slice(0, 40))} -> ${JSON.stringify(s.name)}`,
        ).toBe(true);
        expect(s.grid.get('A1')?.value).toBe(stripXml(raw).slice(0, 32767));
      });
    }
  });
});

function columnLetter(i: number): string {
  let name = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}
