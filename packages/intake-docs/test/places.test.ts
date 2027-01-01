// @vitest-environment node
// Every place leads back to its value (Q40.410): the cases the made-up documents do not have, that
// the second reading finds a wrong place, and that the expected places of the documents are right.
import { strToU8, zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type { Box, DocFormat, DocLine, DocResult, Place, ReadDocument } from '../src/types.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { readMany } from './read-many.ts';
import { checkPlaces, faultAt, openSecond, plain } from './second-reading.ts';

/** Room for the start of a process while the whole suite runs (docs/DECISIONS.md). */
const SPAWN_TIMEOUT = 70_000;

/** How far, in text heights, a box may be from the estimated place of its value in a sentence:
 * letters are not all as wide as each other. At most 1.1 in these documents. */
const IN_A_SENTENCE = 1.5;

// ---------- the fixtures ----------

const GRID = [
  ['Part', 'Unit', 'Price'],
  ['Bell', 'each', '4.50'],
  ['Lamp', 'each', '9.50'],
  ['Oil', 'litre', '4.50'],
];
const [WIDTH, HEIGHT] = [400, 300];
const CONTENT =
  write('Bicycle parts', 40, 260, '', 16) +
  write('Prices hold until June', 40, 40) +
  GRID.map((row, r) => row.map((cell, c) => write(cell, 40 + 110 * c, 200 - 26 * r)).join('')).join(
    '',
  );

/** The same page, turned in the file by a mark, and cut out of a larger sheet. */
function turned(rotate: 0 | 90 | 180 | 270): Uint8Array {
  const [left, bottom] = [70, 30];
  const aside = rotate % 180 !== 0;
  const [w, h] = aside ? [HEIGHT, WIDTH] : [WIDTH, HEIGHT];
  const matrix = {
    0: `1 0 0 1 ${left} ${bottom}`,
    90: `0 1 -1 0 ${left + w} ${bottom}`,
    180: `-1 0 0 -1 ${left + w} ${bottom + h}`,
    270: `0 -1 1 0 ${left} ${bottom + h}`,
  }[rotate];
  const options = {
    box: [0, 0, left + w + 50, bottom + h + 90],
    crop: [left, bottom, left + w, bottom + h],
    ...(rotate > 0 && { rotate }),
  };
  return new PdfWriter().page(`${matrix} cm\n${CONTENT}`, options).bytes();
}

const TABS = [
  'Bicycle parts',
  '',
  ...GRID.slice(0, 3).map((row) => row.join('\t')),
  '\u{1F6B2} bell\t\t4.50',
  '   ',
  'Prices hold until June',
].join('\r\n');
const SEMICOLONS = `\uFEFF${GRID.map((row) => row.join('; ')).join('\n')}\n\nThank you`;

const HTML = `<!doctype html><title>x</title><h1>Bicycle parts</h1>
<table><tr><th>Part</th><th></th><th>Unit</th><th>Price</th></tr>
<tr><td rowspan=2>Bell</td><td></td><td>each</td><td>4.50</td></tr>
<tr><td></td><td>pair</td><td>8.00</td></tr>
<tr><td></td><td></td><td></td><td></td></tr>
<tr><td>Lamp</td><td></td><td colspan=2>ask us</td></tr></table>
<p>Second list,<br>for <b>winter</b></p>
<table><tr><th>Part</th><th>Unit</th></tr><tr><td>Bell</td><td>each</td></tr>
<tr><td>Oil</td><td>litre</td></tr></table><p>Prices hold until June</p>`;

function word(): Uint8Array {
  const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const cell = (text: string, look = '') => `<w:tc><w:tcPr>${look}</w:tcPr>${p(text)}</w:tc>`;
  const table = (rows: string[][]) =>
    `<w:tbl>${rows.map((row) => `<w:tr>${row.join('')}</w:tr>`).join('')}</w:tbl>`;
  const plainTable = (rows: string[][]) => table(rows.map((row) => row.map((t) => cell(t))));
  const over = '<w:gridSpan w:val="2"/>';
  const merged = table([
    [cell('Part'), cell('Unit'), cell('Price')],
    [cell('Bell', '<w:vMerge w:val="restart"/>'), cell('each'), cell('4.50')],
    [cell('', '<w:vMerge/>'), cell('pair'), cell('8.00')],
    [cell('Lamp'), cell('ask us', over)],
  ]);
  const body = `${p('Bicycle parts')}${plainTable(GRID)}${p('Second list')}${merged}${p('Until June')}`;
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
  const relation =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        `<Override PartName="/word/document.xml" ContentType="${type}"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="r1" Type="${relation}" Target="word/document.xml"/></Relationships>`,
    ),
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body>${body}</w:body></w:document>`,
    ),
  });
}

interface Fixture {
  name: string;
  format: DocFormat;
  bytes: Uint8Array;
  hint?: 'text' | 'html' | 'eml';
  /** The numbers of its lines, and the rows of its tables without their header. */
  lines: number[];
  rows: (string | null)[][][];
}
const MERGED = [
  ['Bell', 'each', '4.50'],
  [null, 'pair', '8.00'],
  ['Lamp', 'ask us', null],
];
const FIXTURES: Fixture[] = [
  ...([0, 90, 180, 270] as const).map((rotate) => ({
    name: `a page cut out of its sheet, turned by ${rotate}`,
    format: 'pdf' as const,
    bytes: turned(rotate),
    lines: [1, 2],
    rows: [GRID.slice(1)],
  })),
  {
    name: 'a text with tabs, blank lines and an empty cell',
    format: 'text',
    bytes: strToU8(TABS),
    hint: 'text',
    lines: [1, 6],
    rows: [[...GRID.slice(1, 3), ['\u{1F6B2} bell', null, '4.50']]],
  },
  {
    name: 'a text with a byte order mark and spaces around its cells',
    format: 'text',
    bytes: strToU8(SEMICOLONS),
    hint: 'text',
    lines: [5],
    rows: [GRID.slice(1).map(([part, ...rest]) => [part as string, ...rest.map((t) => ` ${t}`)])],
  },
  {
    name: 'a page with two tables, merged cells, an empty row and an empty column',
    format: 'html',
    bytes: strToU8(HTML),
    hint: 'html',
    lines: [1, 2, 3, 4],
    rows: [
      MERGED,
      [
        ['Bell', 'each'],
        ['Oil', 'litre'],
      ],
    ],
  },
  {
    name: 'a Word file with two tables and merged cells',
    format: 'docx',
    bytes: word(),
    lines: [1, 2, 3],
    rows: [GRID.slice(1), MERGED],
  },
];

/** The height of a box, some points farther down the page. */
const down = ({ y0, y1 }: Box, points: number) => ({
  y0: y0 + points / HEIGHT,
  y1: y1 + points / HEIGHT,
});

describe('the places of small documents', () => {
  let results: DocResult[] = [];
  beforeAll(async () => {
    results = await readMany(FIXTURES.map(({ bytes, hint }) => ({ bytes, ...(hint && { hint }) })));
  }, SPAWN_TIMEOUT);

  function readOf(index: number): ReadDocument {
    const result = results[index];
    if (!result?.ok) throw new Error(result?.code ?? 'not read');
    return result.document;
  }

  it.each(FIXTURES.map((fixture, index) => ({ ...fixture, index })))(
    'lead to the values of $name',
    async ({ index, format, bytes, lines, rows }) => {
      const read = readOf(index);
      expect(read.lines.map(({ line }) => line)).toEqual(lines);
      expect(read.tables.map(({ table }) => table.rows)).toEqual(rows);
      const second = await openSecond(bytes, format);
      const { places, faults } = await checkPlaces(read, second);
      await second.close();
      expect(faults).toEqual([]);
      const values = rows.flat(2).filter((value) => value !== null);
      expect(places).toBe(lines.length + values.length);
    },
  );

  it('are the same on a page however it is turned', () => {
    const [upright, ...others] = [0, 1, 2, 3].map((i) => {
      const { lines, tables } = readOf(i);
      const boxes = [...lines, ...tables.flatMap(({ places }) => places.flat())];
      return boxes.flatMap((place) => {
        const { x0, y0, x1, y1 } = place?.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
        return [x0, y0, x1, y1].map((side) => Number(side.toFixed(4)));
      });
    });
    for (const other of others) expect(other).toEqual(upright);
  });

  describe('when they are wrong', () => {
    /** The faults after `change` of a reading that has none. */
    async function faultsOf(index: number, change: (read: ReadDocument) => void) {
      const read = structuredClone(readOf(index));
      change(read);
      const { bytes, format } = FIXTURES[index] as Fixture;
      const second = await openSecond(bytes, format);
      const { faults } = await checkPlaces(read, second);
      await second.close();
      return faults;
    }
    const placeOf = (read: ReadDocument, row: number, column: number) =>
      read.tables[0]?.places[row]?.[column] as Place;
    const PDF = 0;
    const TEXT = 4;
    const HTML_PAGE = 6;

    it.each<[string, (box: Box) => void, RegExp]>([
      ['a row too low', (box) => Object.assign(box, down(box, 26)), /reads "Lamp"/],
      ['between two rows', (box) => Object.assign(box, down(box, 13)), /nothing there/],
      ['half cut off', (box) => Object.assign(box, { x1: box.x0 + 3 / WIDTH }), /nothing there/],
      ['with its neighbour', (box) => Object.assign(box, { x1: 0.6 }), /reads "Bell each"/],
      ['with much white beside it', (box) => Object.assign(box, { x1: 0.3 }), /far .* at x1/],
      ['with much white over it', (box) => Object.assign(box, { y0: box.y0 - 0.03 }), /at y0/],
      ['turned round', (box) => Object.assign(box, { x0: box.x1, x1: box.x0 }), /no box/],
      ['off the page', (box) => Object.assign(box, { y1: 1.2 }), /no box/],
    ])('finds a box %s', async (_, change, fault) => {
      const faults = await faultsOf(PDF, (read) => change(placeOf(read, 0, 0).box as Box));
      expect(faults).toHaveLength(1);
      expect(faults[0]).toMatch(fault);
    });

    it('finds a place on another page and none at all', async () => {
      const page = (read: ReadDocument) => Object.assign(placeOf(read, 0, 0), { page: 2 });
      expect(await faultsOf(PDF, page)).toEqual(['table 1 row 0 column 0 "Bell": nothing there']);
      const none = (read: ReadDocument) => read.tables[0]?.places[0]?.splice(0, 1, null);
      expect(await faultsOf(PDF, none)).toEqual(['table 1 row 0 column 0 "Bell": no place']);
    });

    it('finds two equal values with one place', async () => {
      const same = (read: ReadDocument) =>
        read.tables[0]?.places[1]?.splice(1, 1, placeOf(read, 0, 1));
      for (const index of [PDF, TEXT]) {
        expect(await faultsOf(index, same)).toEqual([
          'table 1 row 1 column 1 "each": the place of table 1 row 0 column 1',
        ]);
      }
    });

    it('finds characters, lines and cells beside the right ones', async () => {
      const shifted = (read: ReadDocument) => {
        (placeOf(read, 0, 0).to as number)++;
        placeOf(read, 0, 1).line = 9;
        (placeOf(read, 1, 1).from as number)++;
      };
      expect(await faultsOf(TEXT, shifted)).toEqual([
        'table 1 row 0 column 0 "Bell": reads "Bell\t"',
        'table 1 row 0 column 1 "each": nothing there',
        'table 1 row 1 column 1 "each": reads "ach"',
      ]);
      const covered = (read: ReadDocument) =>
        Object.assign(placeOf(read, 0, 0).cell as object, { row: 1 });
      expect(await faultsOf(HTML_PAGE, covered)).toEqual([
        'table 1 row 0 column 0 "Bell": nothing there',
      ]);
      const filled = (read: ReadDocument) =>
        read.tables[0]?.places[1]?.splice(0, 1, { page: 1, cell: { table: 1, row: 1, column: 0 } });
      expect(await faultsOf(HTML_PAGE, filled)).toEqual([
        'table 1 row 1 column 0: a place for an empty cell',
      ]);
    });

    it('finds a box beside its value inside of a sentence', async () => {
      const { bytes, format } = FIXTURES[PDF] as Fixture;
      const { page, box, text } = readOf(PDF).lines[1] as DocLine;
      expect(text).toBe('Prices hold until June');
      const all = box as Box;
      const second = await openSecond(bytes, format);
      // "Prices " is as wide as a third of the line, "June" begins at 0.79 of it.
      const part = (from: number, to: number) => {
        const [x0, width] = [all.x0, all.x1 - all.x0];
        return { page, box: { ...all, x0: x0 + from * width, x1: x0 + to * width } };
      };
      expect(await second.off(part(0.79, 1), 'June')).toBeLessThan(IN_A_SENTENCE);
      expect(await second.off(part(0, 0.3), 'Prices')).toBeLessThan(IN_A_SENTENCE);
      expect(await second.off(part(0, 0.3), 'June')).toBeGreaterThan(IN_A_SENTENCE);
      expect(await second.off(part(0, 1), 'June')).toBeGreaterThan(IN_A_SENTENCE);
      expect(await second.off(part(0, 1), 'July')).toBeNull();
      await second.close();
    });

    it('finds a line with the number of another', async () => {
      for (const index of [TEXT, HTML_PAGE]) {
        const other = (read: ReadDocument) => Object.assign(read.lines[0] as object, { line: 2 });
        expect((await faultsOf(index, other))[0]).toMatch(/^line 2 "Bicycle parts": reads "/);
      }
    });
  });
});
/** Values over two lines, whose place is their beginning up to the end of the line (docs/DECISIONS.md, TIMPU1S02B). */
const OVER_TWO_LINES = {
  'text-14': ['Båtsmansgränd 7, 452 10 Sandhamra'],
  'text-16': ['lamb and apricot tagine'],
  'text-21': [
    'Walnut and fig loaf on a rye starter, 600 g',
    'Bag of twelve plain rolls, order the day before',
    'Slice of tray bake, changes with the season and with my mood',
  ],
};

describe('the expected places of the made-up documents', () => {
  const written = madeUpDocuments().filter(
    ({ group, tables }) => (group === 'clean' || group === 'text') && tables.length > 0,
  );

  it.each(written)('of $id lead to the values', async (document) => {
    const { id, format, group } = document;
    const second = await openSecond(documentBytes(document), format);
    const faults: string[] = [];
    const over: string[] = [];
    for (const { table, places } of document.tables) {
      for (const [r, row] of table.rows.entries()) {
        for (const [c, value] of row.entries()) {
          const place = places[r]?.[c];
          if (value === null || !place) continue;
          if (format === 'pdf' && group === 'text') {
            // pdf.js gives a sentence as one text: where a value stands in it is estimated.
            if ((await faultAt(second, place, value)) === null) continue;
            const off = await second.off(place, value);
            if (off === null || off > IN_A_SENTENCE) faults.push(`${value}: ${off} off`);
            continue;
          }
          const fault = await faultAt(second, place, value);
          if (!fault) continue;
          const beginning = plain((await second.at(place))?.text ?? '-');
          const goesOn = plain(await second.near(place)).includes(plain(value));
          if (value.startsWith(beginning) && goesOn) over.push(value);
          else faults.push(`${value}: ${fault}`);
        }
      }
    }
    await second.close();
    expect(faults).toEqual([]);
    expect(over).toEqual(OVER_TWO_LINES[id as keyof typeof OVER_TWO_LINES] ?? []);
  });
});
