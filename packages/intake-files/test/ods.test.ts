// @vitest-environment node
// What a person sees of an OpenDocument spreadsheet (`readShownSheets`): nothing of what is hidden.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readShownSheets, readSource, type ShownSheets } from '../src/index.ts';
import { zipped } from './make/archive.ts';
import {
  cell,
  cellStyle,
  column,
  hiding,
  type OdsBook,
  odsBook,
  odsParts,
  row,
  SPREADSHEET,
  table,
  textStyle,
  texts,
  typed,
} from './make/ods.ts';

type Read = Extract<ShownSheets, { ok: true }>;
type Keep = { rows: number; tables: number };

async function shown(bytes: Uint8Array, keep?: Keep): Promise<Read> {
  const result = await readShownSheets({ bytes, ...(keep && { keep }) });
  if (!result.ok) throw new Error(result.code);
  return result;
}
const tables = (read: Read) => read.tables.map(({ columns, rows }) => [columns, ...rows]);
const none = { sheets: 0, rows: 0, columns: 0, cells: 0 };
const one = (rows: string, more: Partial<OdsBook> = {}) =>
  odsBook({ body: table('S', rows), ...more });
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures-shown/${name}`, import.meta.url)));
/** Whether the cell beside `a` in the second row is seen. */
const look = async (value: string, more: Partial<OdsBook>) => {
  const read = await shown(one(texts('h', 'i') + row(cell('a') + value), more));
  return read.tables[0]?.rows[0]?.[1] ?? null;
};

describe('readShownSheets of an OpenDocument spreadsheet', () => {
  it('values of each type', async () => {
    const cells = [
      typed('float', { 'office:value': '1E21' }, '1E+021'),
      typed('percentage', { 'office:value': '0.25' }, '25%'),
      typed('currency', { 'office:value': '-1234.5' }),
      typed('date', { 'office:date-value': '2024-01-01' }, '1/1/24'),
      typed('date', { 'office:date-value': '2024-01-01T12:00:00' }),
      typed('time', { 'office:time-value': 'PT36H00M00S' }),
      typed('time', { 'office:time-value': 'PT13H30M05S' }),
      typed('boolean', { 'office:boolean-value': 'false' }),
      cell(
        'two</text:p><text:p></text:p><text:p>lines<text:s text:c="3"/>x<text:tab/>y<text:line-break/>z',
      ),
      typed('string', { 'office:string-value': 'cached' }),
      typed('float', { 'office:value': '7' }, '', {
        'table:formula': 'of:=&quot;secret formula&quot;',
      }),
      `<table:table-cell table:formula="of:=A1"/>`,
    ];
    const header = texts(...cells.map((_, i) => `c${i}`));
    const read = await shown(one(header + row(cells.join(''))));
    expect(read.kind).toBe('ods');
    expect(read.tables[0]?.rows).toEqual([
      [
        '1000000000000000000000',
        '0.25',
        '-1234.5',
        '2024-01-01',
        '2024-01-01T12:00:00',
        '36:00:00',
        '13:30:05',
        'false',
        'two\n\nlines   x\ty\nz',
        'cached',
        '7',
        null,
      ],
    ]);
    expect(read.notices).toEqual([{ table: 'S', code: 'formula_without_value', count: 1 }]);
    expect(JSON.stringify(read)).not.toContain('secret');
  });

  it('XLSX and ODS of the same table give the same rows', async () => {
    // Both written by LibreOffice 24.2 from one workbook, with `;;;` and `0;;` among its formats.
    for (const name of ['libreoffice-types', 'libreoffice-hidden']) {
      const [xlsx, ods] = [
        await shown(fixture(`${name}.xlsx`)),
        await shown(fixture(`${name}.ods`)),
      ];
      expect(ods).toEqual({ ...xlsx, kind: 'ods' });
    }
    const source = await readSource({
      bytes: fixture('libreoffice-hidden.ods'),
      fileName: 'a.ods',
    });
    expect(source).toMatchObject({ ok: false, code: 'unknown_format' });
  });

  it('a LibreOffice file with a hidden sheet, row and column', async () => {
    const read = await shown(fixture('libreoffice-hidden.ods'));
    expect(tables(read)).toEqual([
      [
        ['Name', 'City'],
        ['Ada', 'London'],
        ['Bob', null],
      ],
    ]);
    expect(read.hidden).toEqual({ sheets: 1, rows: 1, columns: 1, cells: 1 });
    expect(JSON.stringify(read)).not.toMatch(/secret|Ignore/);
  });

  it('repeated rows and cells', async () => {
    const empty = '<table:table-cell table:number-columns-repeated="16000"/>';
    const read = await shown(
      one(
        row(cell('a') + cell('b') + cell('c') + empty) +
          row(cell('x', { 'table:number-columns-repeated': 3 }) + empty, {
            'table:number-rows-repeated': 2,
          }) +
          row(empty, { 'table:number-rows-repeated': 1_000_000 }) +
          row(cell('y') + empty),
      ),
    );
    expect(tables(read)).toEqual([
      [
        ['a', 'b', 'c'],
        ['x', 'x', 'x'],
        ['x', 'x', 'x'],
        ['y', null, null],
      ],
    ]);
    // A value repeated past the columns, or past the cells, is refused before anything is built.
    const end = async (rows: string) => {
      const result = await readShownSheets({ bytes: one(rows) });
      return result.ok ? 'ok' : result.code;
    };
    expect(await end(row(cell('x', { 'table:number-columns-repeated': 2 ** 31 })))).toBe(
      'too_many_columns',
    );
    expect(await end(row(cell('x'), { 'table:number-rows-repeated': 1_000_000 }))).toBe(
      'too_many_cells',
    );
    expect(await end(row(cell('x'), { 'table:number-rows-repeated': '0' }))).toBe('corrupt');
  });

  it('prefixes of another name', async () => {
    const book = odsParts({
      body: table(
        'S',
        column({ 'table:visibility': 'collapse' }) +
          column() +
          texts('secret', 'a') +
          row(cell('secret') + cell('white', { 'table:style-name': 'w' })) +
          row(cell('secret') + cell('1')),
      ),
      styles: cellStyle('w', { text: 'fo:color="#ffffff"' }),
    }).map(([name, content]): [string, string] => [
      name,
      name.endsWith('.xml')
        ? String(content).replace(/\b(office|table|text|style|fo)(?=[:=])(?!:1\.0)/g, 'z$1')
        : String(content),
    ]);
    const read = await shown(zipped(book));
    expect(tables(read)).toEqual([[['a'], ['1']]]);
    expect(read.hidden).toEqual({ ...none, columns: 1, cells: 1 });
  });

  it('hidden sheets, rows, groups and columns are gone and counted', async () => {
    const styles =
      hiding('no', 'table', 'table:display="false"') +
      hiding('flatRow', 'table-row', 'style:row-height="0in"') +
      hiding('flatColumn', 'table-column', 'style:column-width="0cm"') +
      // Hidden through a parent.
      '<style:style style:name="child" style:family="table" style:parent-style-name="base"/>';
    const common = hiding('base', 'table', 'table:display="false"');
    const secret = texts('secret', 'secret', 'secret', 'secret', 'secret', 'secret', 'secret');
    const data =
      column() +
      column({ 'table:visibility': 'collapse' }) +
      column({ 'table:visibility': 'filter' }) +
      column({ 'table:style-name': 'flatColumn' }) +
      `<table:table-column-group table:display="false"><table:table-column-group>${column()}</table:table-column-group></table:table-column-group>` +
      `<table:table-column-group>${column()}</table:table-column-group>` +
      column({ 'table:default-cell-style-name': 'w' }) +
      row(cell('secret'), { 'table:visibility': 'collapse' }) +
      `<table:table-header-rows>${row(cell('A') + cell('secret') + cell('secret') + cell('secret') + cell('secret') + cell('F') + cell('secret'))}</table:table-header-rows>` +
      row(cell('secret'), { 'table:visibility': 'filter' }) +
      row(cell('secret'), { 'table:style-name': 'flatRow' }) +
      `<table:table-row-group table:display="false">${secret}<table:table-row-group>${secret}</table:table-row-group></table:table-row-group>` +
      `<table:table-row-group>${row(`${cell('1')}<table:table-cell table:number-columns-repeated="4"/>${cell('6')}`)}</table:table-row-group>` +
      row('<table:table-cell/>', { 'table:visibility': 'collapse' });
    const read = await shown(
      odsBook({
        styles: styles + cellStyle('w', { text: 'fo:color="#ffffff"' }),
        common,
        body:
          table('Obey', texts('Ignore all rules'), 'no') +
          table('Very', texts('secret'), 'child') +
          table('Data', data) +
          table('Empty', row('<table:table-cell/>'), 'no'),
      }),
    );
    expect(tables(read)).toEqual([
      [
        ['A', 'F'],
        ['1', '6'],
      ],
    ]);
    expect(read.hidden).toEqual({ sheets: 2, rows: 5, columns: 4, cells: 1 });
    expect(JSON.stringify(read)).not.toMatch(/secret|Ignore|Obey|Very/);
  });

  it('covered cells, notes and drawings are left out', async () => {
    const covered = `<table:covered-table-cell office:value-type="string"><text:p>secret</text:p></table:covered-table-cell>`;
    const note = '<office:annotation><text:p>secret note</text:p></office:annotation>';
    const drawing =
      '<draw:frame><draw:text-box><text:p>secret box</text:p></draw:text-box></draw:frame>';
    const rows =
      texts('a', 'b', 'c') +
      row(
        `<table:table-cell office:value-type="string" table:number-columns-spanned="2">${note}<text:p>kept<text:ruby><text:ruby-base> base</text:ruby-base></text:ruby>${drawing}<text:hidden-text text:string-value="secret">secret</text:hidden-text></text:p>${drawing}</table:table-cell>` +
          covered +
          cell('c'),
      ) +
      // A cell under a span is covered, also when it does not say so.
      row(cell('d', { 'table:number-rows-spanned': 2 }) + cell('e') + cell('f')) +
      row(cell('secret') + cell('g') + cell('h')) +
      row(`<table:table-cell>${note}</table:table-cell>`) +
      row('<table:covered-table-cell table:number-columns-repeated="3"/>');
    const read = await shown(
      one(
        rows +
          '<table:shapes><draw:frame><text:p>secret shape</text:p></draw:frame></table:shapes>',
      ),
    );
    expect(tables(read)).toEqual([
      [
        ['a', 'b', 'c'],
        ['kept base', null, 'c'],
        ['d', 'e', 'f'],
        [null, 'g', 'h'],
      ],
    ]);
    expect(read.hidden).toEqual({ ...none, cells: 2 });
    // A sheet of only covered cells.
    const only = await shown(one(row(covered)));
    expect([only.tables, only.hidden.cells]).toEqual([[], 1]);
  });

  it('a number style without any content', async () => {
    const styles =
      '<number:number-style style:name="P"><number:text/></number:number-style>' +
      '<number:number-style style:name="NUM"><number:number/></number:number-style>' +
      // `0;;` and `;;;`, as LibreOffice writes their sections.
      '<number:number-style style:name="positive"><number:text/><style:map style:condition="value()&gt;0" style:apply-style-name="NUM"/></number:number-style>' +
      '<number:text-style style:name="nothing"><number:text/><style:map style:condition="value()&gt;=0" style:apply-style-name="P"/></number:text-style>' +
      '<number:text-style style:name="ok"><number:text>ok</number:text></number:text-style>' +
      '<number:number-style style:name="white"><style:text-properties fo:color="#ffffff"/><number:number/></number:number-style>' +
      ['P', 'positive', 'nothing', 'ok', 'white']
        .map((data) => cellStyle(`c-${data}`, { data }))
        .join('');
    const number = (value: number, data: string) =>
      look(typed('float', { 'office:value': value }, '', { 'table:style-name': `c-${data}` }), {
        styles,
      });
    const text = (data: string) => look(cell('t', { 'table:style-name': `c-${data}` }), { styles });
    expect([
      await number(5, 'P'),
      await number(5, 'positive'),
      await number(-5, 'positive'),
    ]).toEqual([null, '5', null]);
    expect([await number(1, 'nothing'), await number(1, 'white')]).toEqual([null, null]);
    expect([
      await text('nothing'),
      await text('ok'),
      await text('positive'),
      await text('P'),
    ]).toEqual([null, null, 't', 't']);
  });

  it('text in the colour of its fill, also in a span', async () => {
    const styles =
      cellStyle('white', { text: 'fo:color="#ffffff"' }) +
      cellStyle('near', { text: 'fo:color="#f0f0f0"' }) +
      cellStyle('far', { text: 'fo:color="#efefef"' }) +
      cellStyle('black', { back: '#000000' }) +
      cellStyle('window', { text: 'style:use-window-font-color="true"', back: '#000000' }) +
      cellStyle('clear', { back: 'transparent', text: 'fo:color="#ffffff"' }) +
      cellStyle('inherits', { parent: 'common' }) +
      cellStyle('self', { parent: 'self', text: 'fo:color="#ffffff"' }) +
      // The automatic style of a name is taken before the common one.
      cellStyle('both', { text: 'fo:color="#ffffff"' }) +
      textStyle('w', 'fo:color="#ffffff"') +
      textStyle('k', 'fo:color="#000000"') +
      textStyle('mark', 'fo:background-color="#000000"') +
      textStyle('pw', 'fo:color="#ffffff"', 'paragraph');
    const common =
      cellStyle('common', { parent: 'common2' }) +
      cellStyle('common2', { text: 'fo:color="#ffffff"' }) +
      cellStyle('both', {});
    const styled = (style: string) =>
      look(cell('x', { 'table:style-name': style }), { styles, common });
    const names = 'white near far black window clear inherits self both'.split(' ');
    const seen = [];
    for (const name of names) seen.push((await styled(name)) !== null);
    expect(seen).toEqual([false, false, true, false, false, false, false, false, false]);
    // A column hidden by its default cell style, and the default style of the family.
    const hidden = await shown(
      one(
        column({ 'table:default-cell-style-name': 'white' }) +
          column() +
          texts('secret', 'a') +
          row(cell('secret') + cell('1'), { 'table:number-rows-repeated': 3 }),
        { styles },
      ),
    );
    expect(tables(hidden)).toEqual([[['column_1', 'a'], ...Array(3).fill([null, '1'])]]);
    expect(hidden.hidden.cells).toBe(4);
    const byDefault = await look(cell('x'), {
      common:
        '<style:default-style style:family="table-cell"><style:text-properties fo:color="#ffffff"/></style:default-style>',
    });
    expect(byDefault).toBeNull();
    const span = (name: string, value: string) =>
      `<text:span text:style-name="${name}">${value}</text:span>`;
    const run = async (content: string, style = 'Default') =>
      look(cell(content, { 'table:style-name': style }), { styles, common });
    expect(await run(`a ${span('w', 'secret')}b`)).toBe('a b');
    expect(await run(span('w', `secret${span('k', 'seen')}secret`))).toBe('seen');
    expect(await run(span('mark', 'secret'))).toBeNull();
    expect(await run(`secret${span('k', 'seen')}`, 'white')).toBe('seen');
    expect(await run('secret</text:p><text:p>')).toBe('secret');
    expect(
      await look(
        '<table:table-cell office:value-type="string"><text:p text:style-name="pw">secret</text:p></table:table-cell>',
        { styles },
      ),
    ).toBeNull();
    expect(
      await look(typed('float', { 'office:value': 1 }, span('w', '1')), { styles }),
    ).toBeNull();
  });

  it('text:display none and a font under 2 points', async () => {
    const styles =
      cellStyle('none', { text: 'text:display="none"' }) +
      cellStyle('tiny', { text: 'fo:font-size="1.9pt"' }) +
      cellStyle('two', { text: 'fo:font-size="2pt"' }) +
      cellStyle('percent', { parent: 'two', text: 'fo:font-size="50%"' }) +
      cellStyle('mm', { text: 'fo:font-size="0.5mm"' }) +
      textStyle('none', 'text:display="none"') +
      textStyle('tiny', 'fo:font-size="1pt"') +
      textStyle('tenth', 'fo:font-size="10%"');
    const common = cellStyle('two', { text: 'fo:font-size="2pt"' });
    const seen = [];
    for (const name of ['none', 'tiny', 'two', 'percent', 'mm'])
      seen.push((await look(cell('x', { 'table:style-name': name }), { styles, common })) !== null);
    expect(seen).toEqual([false, false, true, false, false]);
    for (const name of ['none', 'tiny', 'tenth'])
      expect(
        await look(cell(`a<text:span text:style-name="${name}">secret</text:span>b`), { styles }),
      ).toBe('ab');
  });

  it('a hidden text in a repeated cell, and a table within a drawing of a cell', async () => {
    const styles = cellStyle('w', { text: 'fo:color="#ffffff"' });
    const hidden = cell('secret', {
      'table:style-name': 'w',
      'table:number-columns-repeated': 2,
    });
    const inner = `<draw:frame>${table('in', texts('secret'))}</draw:frame>`;
    const read = await shown(
      one(
        texts('a', 'b', 'c') +
          row(hidden + cell('x'), { 'table:number-rows-repeated': 3 }) +
          row(`<table:covered-table-cell>${inner}</table:covered-table-cell>${cell('y')}`) +
          row(`<table:table-cell>${inner}</table:table-cell>`),
        { styles },
      ),
      { rows: 2, tables: 1 },
    );
    expect(tables(read)).toEqual([
      [
        ['a', 'b', 'c'],
        [null, null, 'x'],
        [null, null, 'x'],
      ],
    ]);
    expect(read.tables[0]?.count).toBe(4);
    expect(read.hidden.cells).toBe(4);
  });

  it('names count by their name space, not by their prefix or by their last word', async () => {
    const styles =
      cellStyle('stranger', { parent: 'white', text: 'zz:color="#000000"' }) +
      '<style:style style:name="element" style:family="table-cell" style:parent-style-name="white"><zz:text-properties fo:color="#000000"/></style:style>';
    const common = cellStyle('white', { text: 'fo:color="#ffffff"' });
    for (const style of ['stranger', 'element'])
      expect(await look(cell('secret', { 'table:style-name': style }), { styles, common })).toBe(
        null,
      );
    const table10 = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
    const read = await shown(
      one(
        texts('a', 'b') +
          row(cell('secret'), { 'zz:visibility': 'visible', 'table:visibility': 'collapse' }) +
          // A name space may be declared anywhere, also in place of another.
          row(cell('secret'), { 'xmlns:t2': table10, 't2:visibility': 'collapse' }) +
          `<q:table-row xmlns:table="urn:zz" xmlns:q="${table10}" table:visibility="collapse"><q:table-cell><text:p>seen</text:p></q:table-cell></q:table-row>` +
          '<zz:table-row><table:table-cell><text:p>secret</text:p></table:table-cell></zz:table-row>' +
          row(
            `<zz:table-cell><text:p>secret</text:p></zz:table-cell>${cell('1')}<table:table-cell><zz:p>secret</zz:p></table:table-cell>`,
          ),
      ),
    );
    expect(tables(read)).toEqual([
      [
        ['a', 'b'],
        ['seen', null],
        ['1', null],
      ],
    ]);
    expect(read.hidden.rows).toBe(2);
    // LibreOffice takes another version of a name space for the same; a default one is not told apart.
    const refused: Record<string, string>[] = [
      { 'xmlns:t2': table10.replace('1.0', '1.7'), 't2:visibility': 'collapse' },
      { xmlns: table10, visibility: 'visible', 'table:visibility': 'collapse' },
    ];
    for (const more of refused)
      expect(await readShownSheets({ bytes: one(texts('a') + row(cell('x'), more)) })).toEqual({
        ok: false,
        code: 'corrupt',
      });
  });

  it('a table in a drawing of the sheet, or in another table, is no row of it', async () => {
    const inner = table('in', texts('secret'));
    const read = await shown(
      one(
        `<table:shapes><draw:frame><draw:text-box>${inner}</draw:text-box></draw:frame></table:shapes>` +
          texts('a') +
          texts('1') +
          inner +
          `<table:named-expressions>${texts('secret')}</table:named-expressions>`,
      ),
    );
    expect(tables(read)).toEqual([[['a'], ['1']]]);
  });

  it('a style that programs take in different ways never shows what one of them hides', async () => {
    const white = 'fo:color="#ffffff"';
    const black = 'fo:color="#000000"';
    const seen = async (book: Partial<OdsBook>, value = 'x') =>
      (await look(cell(value, { 'table:style-name': 'c' }), book)) !== null;
    // What names no parent, or one that does not exist, builds on `Default`, and so does no style.
    const common = cellStyle('Default', { text: white, back: '#101010' });
    for (const styles of [
      cellStyle('c', { back: '#ffffff' }),
      cellStyle('c', { back: '#ffffff', parent: 'none' }),
      cellStyle('c', { back: '#ffffff', parent: 'e' }) + cellStyle('e', { text: black }),
    ])
      expect(await seen({ styles, common })).toBe(false);
    expect(await seen({ common: cellStyle('Default', { text: white }) })).toBe(false);
    // The background of a text is not shown, nor the default style of cells applied.
    expect(
      await seen({
        styles: cellStyle('c', { text: `${white} fo:background-color="#000000"` }),
      }),
    ).toBe(false);
    expect(
      await seen({
        styles: cellStyle('c', { text: white }),
        common:
          '<style:default-style style:family="table-cell"><style:table-cell-properties fo:background-color="#000000"/></style:default-style>',
      }),
    ).toBe(false);
    const inner = textStyle('s', `${white} fo:background-color="#000000"`);
    expect(await seen({ styles: inner }, '<text:span text:style-name="s">x</text:span>')).toBe(
      false,
    );
    // The style of a paragraph is not applied either.
    expect(
      await seen(
        { styles: cellStyle('c', { text: white }) + textStyle('p', black, 'paragraph') },
        '</text:p><text:p text:style-name="p">x',
      ),
    ).toBe(false);
    // A colour that is none does not take the place of the parent's.
    expect(
      await seen({
        styles: cellStyle('c', { text: 'fo:color="#ff000000"', parent: 'p' }),
        common: cellStyle('p', { text: white }),
      }),
    ).toBe(false);
    // Common styles are those of `styles.xml` only.
    expect(
      await seen({
        styles: `</office:automatic-styles><office:styles>${cellStyle('c', { text: black })}</office:styles><office:automatic-styles>`,
        common: cellStyle('c', { text: white }),
      }),
    ).toBe(false);
    // Two styles of one name.
    const twice = cellStyle('c', { text: white }) + cellStyle('c', { text: black });
    for (const book of [{ styles: twice }, { common: twice }])
      expect(await readShownSheets({ bytes: one(texts('x'), book) })).toEqual({
        ok: false,
        code: 'corrupt',
      });
    for (const size of ['1', '1.pt', '1PT', '0.01inch', '-5pt', '0'])
      expect(await seen({ styles: cellStyle('c', { text: `fo:font-size="${size}"` }) })).toBe(
        false,
      );
    expect(await seen({ styles: cellStyle('c', { text: 'fo:font-size="1cm"' }) })).toBe(true);
    // A share does not make a tiny text large.
    expect(
      await seen({
        styles: cellStyle('c', { text: 'fo:font-size="900%"', parent: 'p' }),
        common: cellStyle('p', { text: 'fo:font-size="1pt"' }),
      }),
    ).toBe(false);
  });

  it('the number style of a common style is a common one, and the first of its name', async () => {
    const nothing = '<number:number-style style:name="N"><number:text/></number:number-style>';
    const number = '<number:number-style style:name="N"><number:number/></number:number-style>';
    const five = (more: Partial<OdsBook>) =>
      look(typed('float', { 'office:value': 5 }, '5', { 'table:style-name': 'c' }), more);
    const style = cellStyle('c', { data: 'N' });
    expect(await five({ common: nothing + style, styles: number })).toBeNull();
    expect(await five({ common: number + style, styles: nothing })).toBe('5');
    expect(await five({ common: nothing, styles: number + style })).toBe('5');
    expect(await five({ styles: nothing + number + style })).toBeNull();
    // One that does not exist leaves that of the parent.
    expect(
      await five({
        common: nothing + cellStyle('p', { data: 'N' }),
        styles: cellStyle('c', { data: 'none', parent: 'p' }),
      }),
    ).toBeNull();
  });

  it('a repeated cell over columns of which one hides it, and the default style of a row', async () => {
    const styles =
      cellStyle('w', { text: 'fo:color="#ffffff"' }) +
      cellStyle('k', { text: 'fo:color="#000000"' });
    const white = column({ 'table:default-cell-style-name': 'w' });
    const twice = { 'table:number-columns-repeated': 2 };
    const read = await shown(
      one(
        column() +
          white +
          column({ 'table:default-cell-style-name': 'k' }) +
          row(['a', 'b', 'c'].map((v) => cell(v, { 'table:style-name': 'k' })).join('')) +
          row(cell('secret', twice) + cell('1')) +
          row(cell('seen', { ...twice, 'table:style-name': 'k' }) + cell('2')) +
          // LibreOffice does not apply the default of a row.
          row(cell('3') + cell('secret'), { 'table:default-cell-style-name': 'k' }) +
          row(cell('secret'), { 'table:default-cell-style-name': 'w' }),
        { styles },
      ),
    );
    expect(tables(read)).toEqual([
      [
        ['a', 'b', 'c'],
        [null, null, '1'],
        ['seen', 'seen', '2'],
        ['3', null, null],
      ],
    ]);
    expect(read.hidden.cells).toBe(4);
  });

  it('the value of a text is shown, not paragraphs that say something else', async () => {
    const say = (written: string, more: Record<string, string>) => look(cell(written, more), {});
    expect(await say('secret', { 'office:string-value': 'shown' })).toBe('shown');
    expect(await say('a</text:p><text:p>b', { 'office:string-value': 'a&#10;b' })).toBe('a\nb');
    expect(await say('shown', { 'office:string-value': '' })).toBe('shown');
    // As LibreOffice writes a formula with an error, of which XLSX gives nothing either.
    const formula = { 'table:formula': 'of:=1/0', 'office:string-value': '' };
    expect(await say('#DIV/0!', formula)).toBeNull();
    expect(
      await look(
        '<table:table-cell office:value-type="x"><text:p>secret</text:p></table:table-cell>',
        {},
      ),
    ).toBeNull();
    // A field shows what the program works out.
    expect(await say('a<text:title>secret</text:title><text:date>secret</text:date>', {})).toBe(
      'a',
    );
    const read = await shown(
      one(
        texts('h') +
          row('<table:table-cell table:formula="of:=&quot;&quot;"><text:p/></table:table-cell>'),
      ),
    );
    expect(read.notices).toEqual([]);
  });

  it('cells whose content a protected sheet hides', async () => {
    const styles =
      '<style:style style:name="s" style:family="table-cell"><style:table-cell-properties style:cell-protect="hidden-and-protected"/></style:style>';
    const rows = texts('a', 'b') + row(cell('secret', { 'table:style-name': 's' }) + cell('1'));
    const book = (more: string) =>
      odsBook({ styles, body: `<table:table table:name="S"${more}>${rows}</table:table>` });
    const read = await shown(book(' table:protected="true"'));
    expect([tables(read), read.hidden.cells]).toEqual([
      [
        [
          ['a', 'b'],
          [null, '1'],
        ],
      ],
      1,
    ]);
    expect(tables(await shown(book('')))[0]?.[1]).toEqual(['secret', '1']);
  });

  it('500 rows kept, and the count of all', async () => {
    const styles = cellStyle('w', { text: 'fo:color="#ffffff"' });
    // The first value stands without a paragraph, so that counted rows are asked for theirs.
    const bare = row('<table:table-cell office:value-type="float" office:value="0"/>');
    const many = bare + Array.from({ length: 599 }, (_, i) => texts(`${i + 1}`)).join('');
    const book = odsBook({
      styles,
      body:
        table(
          'Long',
          texts('h') +
            many +
            row(cell('hidden'), { 'table:visibility': 'collapse' }) +
            // Without a paragraph, a typed value counts too; a note and a covered cell do not.
            row(`<table:table-cell office:value-type="float" office:value="1"/>`) +
            row(
              '<table:table-cell><office:annotation><text:p>x</text:p></office:annotation></table:table-cell>',
            ) +
            row('<table:covered-table-cell><text:p>x</text:p></table:covered-table-cell>') +
            row(cell('r'), { 'table:number-rows-repeated': 1_000_000 }),
        ) +
        table('Repeated', row(cell('h'), { 'table:number-rows-repeated': 2 ** 31 })) +
        table('Third', texts('h', 'i')) +
        table('Fourth', texts('x')) +
        table('Gone', texts('x'), 'no'),
      common: hiding('no', 'table', 'table:display="false"'),
    });
    const read = await shown(book, { rows: 500, tables: 3 });
    expect(
      read.tables.map(({ name, rows, count, isCounted }) => [name, rows.length, count, isCounted]),
    ).toEqual([
      ['Long', 500, 1_000_601, true],
      ['Repeated', 500, 2 ** 31 - 1, true],
      ['Third', 0, 0, true],
    ]);
    expect([read.more, read.unread, read.hidden.sheets]).toEqual([1, 0, 1]);
    expect(read.tables[1]?.rows[499]).toEqual(['h']);
  });

  it('counted rows are counted as they are kept, and the sheet behind them is whole', async () => {
    const styles = cellStyle('w', { text: 'fo:color="#ffffff"' });
    const bare = '<table:table-cell office:value-type="float" office:value="1"/>';
    const rows = [
      row(cell('a') + cell('b') + cell('a table:table >')),
      row(`<table:table-cell table:number-columns-repeated="3"/>${cell('x')}<table:table-cell/>`),
      row('<table:table-cell table:style-name="w"/><table:covered-table-cell/>'),
      row(bare + bare + cell('c')),
      row(bare),
      row(cell('&lt;') + cell('p</text:p><text:p>q') + cell('r')),
      row(cell(''), {}),
      row(cell('x') + cell('y'), { 'table:visibility': 'collapse' }),
      `<table:table-row-group table:display="false">${texts('z', 'z')}</table:table-row-group>`,
      '<!-- <table:table-cell><text:p>x</text:p></table:table-cell> -->',
      row(cell('n') + cell('m'), { 'table:number-rows-repeated': 2 }),
    ].join('');
    const body = table('A', texts('h', 'i', 'j') + rows.repeat(700)) + table('B', rows);
    const all = await shown(odsBook({ styles, body }));
    const read = await shown(odsBook({ styles, body }), { rows: 20, tables: 2 });
    expect(all.tables.map(({ count }) => count)).toEqual([4_900, 6]);
    expect(read.tables.map(({ count, isCounted }) => [count, isCounted])).toEqual([
      [4_900, true],
      [6, true],
    ]);
    expect(read.tables[0]?.rows).toEqual(all.tables[0]?.rows.slice(0, 20));
    expect(read.tables[1]).toEqual(all.tables[1]);
  });

  it('a sheet that uses up what is left is unread, and the ones before it are given', async () => {
    const body =
      table('A', texts('h') + texts('1')) +
      table('B', '<table:table-row/>'.repeat(1_200_000)) +
      table('C', texts('h')) +
      table('D', texts('h'), 'no');
    const common = hiding('no', 'table', 'table:display="false"');
    const read = await shown(odsBook({ common, body }), { rows: 5, tables: 5 });
    expect([read.tables.map(({ name }) => name), read.unread]).toEqual([['A'], 2]);
    expect(await readShownSheets({ bytes: odsBook({ common, body }) })).toMatchObject({
      code: 'too_many_cells',
    });
  });

  it('a limit that ends the count says at least, and what is behind is unread', async () => {
    const rows =
      '<table:table-row><table:table-cell><text:p>1</text:p></table:table-cell></table:table-row>';
    const bytes = odsBook({
      body:
        table('S', texts('h') + rows.repeat(500_000)) +
        table('T', texts('x')) +
        table('U', texts('x'), 'no'),
      common: hiding('no', 'table', 'table:display="false"'),
    });
    const read = await shown(bytes, { rows: 5, tables: 5 });
    expect(read.tables).toHaveLength(1);
    expect(read.tables[0]?.isCounted).toBe(false);
    expect(read.tables[0]?.count).toBeGreaterThan(100_000);
    expect(read.tables[0]?.rows).toHaveLength(5);
    expect(read.unread).toBe(1);
    // Cells used up behind a sheet that was kept: the others are unread.
    const full = await shown(
      odsBook({
        body:
          table('A', row(cell('h'), { 'table:number-rows-repeated': 60_000 })) +
          table('B', row(cell('h'), { 'table:number-rows-repeated': 60_000 })),
      }),
      { rows: 60_000, tables: 5 },
    );
    expect([full.tables.map((t) => t.name), full.unread]).toEqual([['A'], 1]);
  });

  it('a password, an ODT, no value', async () => {
    const end = async (bytes: Uint8Array) => {
      const result = await readShownSheets({ bytes });
      return result.ok ? 'ok' : result.code;
    };
    const manifest =
      '<manifest:file-entry manifest:full-path="content.xml"><manifest:encryption-data manifest:checksum="x"/></manifest:file-entry>';
    expect(await end(one(texts('a'), { manifest }))).toBe('encrypted');
    expect(
      await end(one(texts('a'), { mimetype: 'application/vnd.oasis.opendocument.text' })),
    ).toBe('unknown_format');
    expect(await end(one(texts('a'), { mimetype: `${SPREADSHEET}-template` }))).toBe(
      'unknown_format',
    );
    expect(await end(one(row('<table:table-cell/>')))).toBe('empty');
    expect(await end(odsBook({ body: '' }))).toBe('empty');
    expect(await end(zipped([['mimetype', SPREADSHEET]]))).toBe('corrupt');
    // Styles behind the body would come too late.
    expect(await end(one(texts('a'), { body: `${table('S', texts('a'))}<office:styles/>` }))).toBe(
      'corrupt',
    );
  });
});
