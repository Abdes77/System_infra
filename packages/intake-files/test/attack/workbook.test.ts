// @vitest-environment node
// Attacks of the independent review (TIMPRS08) with workbooks. The time in a comment is what the file
// took before its repair; a test that has none of its own fails after the 5 s of vitest.
import { describe, expect, it } from 'vitest';
import { type ReadLimits, readSource } from '../../src/index.ts';
import { Budget, effectiveLimits } from '../../src/limits.ts';
import { columnNames } from '../../src/names.ts';
import { NumberFormats } from '../../src/xlsx-formats.ts';
import { SheetScan } from '../../src/xlsx-sheet.ts';
import { readXml, unescaped, type XmlEvents } from '../../src/xml.ts';
import { archive, type Entry, zipped } from '../make/archive.ts';
import { utf8 } from '../make/bytes.ts';
import { num, parts, row, rows, shared, t, text, texts, withPart } from '../make/workbook.ts';

async function read(bytes: Uint8Array, limits: Partial<ReadLimits> = {}) {
  const result = await readSource({ bytes, limits });
  if (!result.ok) return result.detail ? `${result.code} (${result.detail})` : result.code;
  return result.bundle.tables.map(({ columns, rows: list }) => [columns, ...list]);
}
const HEAD = row(1, text('a'));
const bookOf = (rowsXml: string) => parts({ sheets: [{ name: 'S', rows: rowsXml }] });
const full = () => new Budget(effectiveLimits());

async function* whole(xml: string): AsyncGenerator<Uint8Array> {
  yield utf8(xml);
}

describe('time a small workbook takes', () => {
  // 1.8 kB took 16.7 s: every split of the digits in two was tried.
  it('reads 300,000 digits that are no number in one pass', async () => {
    const digits = '1'.repeat(300_000);
    const cells = `<row><c><v>${digits}x</v></c><c><v>1.${digits}x</v></c><c><v>2</v></c></row>`;
    expect(await read(zipped(bookOf(HEAD + cells)))).toEqual([
      [
        ['a', 'column_2', 'column_3'],
        [null, null, '2'],
      ],
    ]);
  });

  // 2.7 kB took 25 s, and as long again for each repeat of the relationship.
  it('refuses the long path of a part before it is resolved', async () => {
    const target = `${'a'.repeat(400_000)}${'/b/..'.repeat(80_000)}`;
    const relation = `<Relationship Id="rId1" Type="x/worksheet" Target="${target}"/>`;
    const list = `<Relationships>${relation.repeat(2)}</Relationships>`;
    const files = withPart(bookOf(HEAD), 'xl/_rels/workbook.xml.rels', list);
    expect(await read(zipped(files))).toBe('corrupt');
  });

  it('resolves the path of a part named again and again once', async () => {
    const path = `${'a'.repeat(900)}${'/b/..'.repeat(200)}/../worksheets/sheet1.xml`;
    const relation = `<Relationship Id="rId1" Type="x/worksheet" Target="${path}"/>`;
    const list = `<Relationships>${relation.repeat(20_000)}</Relationships>`;
    const files = withPart(bookOf(HEAD), 'xl/_rels/workbook.xml.rels', list);
    expect(await read(zipped(files))).toEqual([[['a']]]);
  });

  // 60 ms for each such name, of which a zip of 50 kB may hold 8,000.
  it('looks for no part under a long name', async () => {
    const long = `${'a'.repeat(32_000)}${'/b/..'.repeat(6_000)}`;
    const entries = bookOf(HEAD).map(([name, data]): Entry => ({ name, data: utf8(String(data)) }));
    const others = Array.from({ length: 150 }, (_, i): Entry => ({ name: long + i }));
    expect(await read(archive([...entries, ...others]))).toEqual([[['a']]]);
  });
});

describe('what an XML reader does beside elements', () => {
  const STEPS = 80_000_000;
  const none: XmlEvents = {};
  /** Asks for an attribute of each element. */
  const asking: XmlEvents = { open: (_name, _parent, attribute) => void attribute('r') };
  const xml = (inside: string) => `<a>${inside}</a>`;
  const attributes = (count: number) =>
    xml(`<b${Array.from({ length: count }, (_, i) => ` r${i}=""`).join('')}/>`);

  // Up to 15 s for 0.3 to 3 MB of file; the number of steps bounds each kind to about 5 s.
  it.each<[what: string, steps: number, xml: string, on: XmlEvents]>([
    ['elements', 4, xml('<b/><c></c><b/>'), none],
    ['comments', 7, xml('<!----><!-- <b/> --><!---->'), none],
    ['processing instructions', 5, xml('<?b?><?c?>'), none],
    ['CDATA', 3, xml('<![CDATA[]]>'), none],
    ['escaped characters', 1 + 4 * 3, xml('&lt;x&#60;&#x3c;'), none],
    ['line ends that are written as one', 1 + 4, xml('\ra\r\n\n\r\r\n'), none],
    ['attributes that are read', 2 + 3 * 5, attributes(5), asking],
    ['more attributes than usual', 2 + 3 * 20 + 6 * 10, attributes(30), asking],
    ['escaped characters in an attribute', 1 + 3 + 4 * 2, '<a r="&lt;&gt;"/>', asking],
    ['attributes that are not read', 2, attributes(5), none],
  ])('counts %s', async (_what, steps, content, on) => {
    const exact = full();
    exact.takeSteps(STEPS - steps);
    await readXml(whole(content), on, exact);
    expect(exact.left.steps).toBe(0);
    const over = full();
    over.takeSteps(STEPS - steps + 1);
    await expect(readXml(whole(content), on, over)).rejects.toMatchObject({
      code: 'too_many_cells',
      detail: 'steps',
    });
  });

  it('counts the characters a workbook escapes in its own way', () => {
    const budget = full();
    expect(unescaped('_x0041_b_x000D_', budget)).toBe('Ab\r');
    expect(budget.left.steps).toBe(STEPS - 8);
  });
});

describe('time a small workbook takes in its parts', () => {
  // 1.8 MB with 10 million formats of one number took 6.7 s: only different numbers were counted.
  it('reads 100,000 formats, whatever their numbers', () => {
    const formats = new NumberFormats();
    const asked: string[] = [];
    const attribute = (name: string) => {
      asked.push(name);
      return name === 'numFmtId' ? '164' : 'yyyy';
    };
    for (let i = 0; i < 100_001; i++) formats.open('numFmt', 'numFmts', attribute);
    expect(asked).toHaveLength(200_000);
  });

  // 0.4 MB of file took 6.7 s: a tag cut at each `<` in it was read from its beginning every time.
  it('counts what the parser reads again', async () => {
    const xml = `<a b="${'<'.repeat(500_000)}"/>`;
    const budget = new Budget(effectiveLimits());
    await readXml(whole(xml), {}, budget);
    const steps = 80_000_000 - budget.left.steps;
    // All of it at least once more, and no more than a few times.
    expect(steps).toBeGreaterThan(500_000 / 4);
    expect(steps).toBeLessThan((4 * 500_000) / 4);
    // A long text is read once.
    const plain = new Budget(effectiveLimits());
    await readXml(whole(`<a>${'x'.repeat(500_000)}</a>`), {}, plain);
    expect(plain.left.steps).toBe(80_000_000 - 1);
  });
});

describe('memory a small workbook takes', () => {
  // 390 kB of `&amp;` raised the peak by 2 GB: each text was escaped, packed and unpacked once more.
  it('does not write long texts down again', async () => {
    const book = {
      ...{ budget: full(), texts: [], cutTexts: new Set<number>() },
      ...{ formats: new NumberFormats(), is1904: false },
    };
    const scan = new SheetScan(book);
    const long = '&'.repeat(1_001);
    const cell = (value: string) => `<c t="str"><v>${value.replaceAll('&', '&#38;')}</v></c>`;
    const sheet = `<sheetData><row>${cell(long)}${cell('&')}${cell(`${long}2`)}</row></sheetData>`;
    await readXml(whole(sheet), scan, book.budget);
    expect(scan.take()).toBe(
      '<row><c><v>x0</v></c><c t="str"><v>&amp;</v></c><c><v>x1</v></c></row>',
    );
    expect([scan.takeLong(1), scan.takeLong(0), scan.takeLong(0)]).toEqual([`${long}2`, long, '']);
  });

  it('gives long texts to their cells, also when a row is read in several blocks', async () => {
    const long = (i: number) => `x${i} ${'&<_x0041_ é'.repeat(i % 3 ? 200 : 9_000)}`;
    const written = (i: number) => long(i).replaceAll('_x', '_x005F_x');
    const grid = Array.from({ length: 60 }, (_, r) => [r * 3, r * 3 + 1, r * 3 + 2]);
    const xml = grid.map(([a = 0, b = 0, c = 0], r) =>
      row(r + 2, text(written(a)), r % 7 ? num(b) : null, text(written(c))),
    );
    const files = zipped(bookOf(row(1, ...texts('a', 'b', 'c')) + xml.join('')));
    expect(await read(files)).toEqual([
      [
        ['a', 'b', 'c'],
        ...grid.map(([a = 0, b = 0, c = 0], r) => [long(a), r % 7 ? String(b) : null, long(c)]),
      ],
    ]);
  });

  // 5 kB gave 9 tables of 499 such names, took 22 s and raised the peak by 890 MB.
  it('refuses a long text that is the name of many columns', async () => {
    const sheet = `<row>${'<c t="s"><v>0</v></c>'.repeat(499)}</row>`;
    const files = parts({
      sheets: Array.from({ length: 9 }, (_, i) => ({ name: `S${i}`, rows: sheet })),
      shared: [t('x'.repeat(100_000))],
    });
    expect(await read(zipped(files))).toBe('unpacked_too_large (names)');
  });

  it('allows 10,000,000 characters of the names of columns and sheets, and not one more', async () => {
    const names = Array.from({ length: 100 }, (_, i) => `${i}`.padEnd(99_990, 'x'));
    const book = (last: string) =>
      zipped(
        parts({
          sheets: [
            { name: 'S', rows: rows(names.map((_, i) => shared(i))) },
            { name: 'T', rows: rows([text(last)]) },
          ],
          shared: names.map(t),
        }),
      );
    expect(await read(book('y'.repeat(998)))).toHaveLength(2);
    expect(await read(book('y'.repeat(999)))).toBe('unpacked_too_large (names)');
  });

  // 1,990 sheets of 100,000 characters each in 0.6 MB raised the peak by 237 MB, or by twice as much
  // with a character beyond Latin among them.
  it('refuses long names of many sheets', async () => {
    const names = Array.from({ length: 101 }, (_, i) => ({
      name: `${i}`.padEnd(1e5, 'x'),
      rows: '',
    }));
    expect(await read(zipped(parts({ sheets: names })))).toBe('unpacked_too_large (names)');
  });

  it('makes long names unique as fast as they are allowed to be many', () => {
    const { names, changed } = columnNames(Array.from({ length: 500 }, () => 'x'.repeat(20_000)));
    expect(changed).toBe(499);
    expect(names.at(-1)).toBe(`${'x'.repeat(20_000)}_500`);
  });
});

describe('what a workbook says of its size', () => {
  it('is not believed: `<dimension>`, `spans` and merges of all cells there are', async () => {
    const cells = '<row r="1" spans="1:16384"><c r="A1"><v>1</v></c></row>';
    const merge = '<mergeCells count="4000000000"><mergeCell ref="A1:XFD1048576"/></mergeCells>';
    const xml = `<worksheet><dimension ref="A1:XFD1048576"/><cols><col min="1" max="16384"/></cols><sheetData>${cells}</sheetData>${merge}</worksheet>`;
    const files = withPart(bookOf(''), 'xl/worksheets/sheet1.xml', xml);
    expect(await read(zipped(files))).toEqual([[['1']]]);
  });
});

describe('a document type', () => {
  const type = '<!DOCTYPE a [<!ENTITY b "bbbbbbbb">]>';
  const main = 'xl/workbook.xml';
  const xml = String(bookOf(HEAD).find(([name]) => name === main)?.[1]);
  const after = xml.indexOf('?>') + 2;
  it.each([
    ['behind a comment', `${xml.slice(0, after)}<!-- - ->${' '.repeat(70_000)}-->${type}`],
    ['between instructions', `${xml.slice(0, after)}<?a <!-- ?>${type}<?b?>`],
    ['in small letters', `${xml.slice(0, after)}${type.toLowerCase()}`],
  ])('is refused %s', async (_what, head) => {
    for (const mark of ['', '\uFEFF'])
      for (const order of ['utf8', 'utf16le'] as const) {
        const bytes = new Uint8Array(Buffer.from(mark + head + xml.slice(after), order));
        expect(await read(zipped(withPart(bookOf(HEAD), main, bytes)))).toBe('corrupt');
      }
  });
});
