// @vitest-environment node
// Hostile OpenDocument spreadsheets for `readShownSheets`: repeats, floods, styles and tricks of the
// parts. Each is read in a process of its own.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repeatedly } from '../make/archive.ts';
import { utf8 } from '../make/bytes.ts';
import {
  cell,
  cellStyle,
  column,
  contentXml,
  hiding,
  type OdsBook,
  odsBook,
  odsPacked,
  row,
  table,
  texts,
} from '../make/ods.ts';

/** Alone the slowest takes about 0.7 s; a full verify runs other tests beside it. */
const MOST_MS = 2_000;
const MOST_MB = 128;
const SPAWN_TIMEOUT = 60_000;
const HUGE = 2 ** 31;

/** A spreadsheet whose one sheet holds `head`, then `block` `times` times and `tail`. */
function flood(
  head: string,
  block: string,
  times: number,
  tail = '',
  book: Omit<OdsBook, 'body'> = {},
): Uint8Array {
  const [before = '', after = ''] = contentXml({ ...book, body: table('S', '<here/>') }).split(
    '<here/>',
  );
  return odsPacked({ ...book, body: '' }, repeatedly(before + head, block, times, tail + after));
}
const HEAD = texts('a', 'b');
const repeated = (cells: number, rows: number) =>
  row(cell('x', { 'table:number-columns-repeated': cells }), {
    'table:number-rows-repeated': rows,
  });
const values = '<table:table-cell office:value-type="float" office:value="1"/>';

/** What each does, the file, whether rows are kept as by the assistant and how it ends. */
const HOSTILE: [string, () => Uint8Array, keep: boolean, end: RegExp][] = [
  [
    'rows repeated 2^31',
    () => odsBook({ body: table('S', HEAD + repeated(1, HUGE)) }),
    false,
    /too_many/,
  ],
  [
    'rows repeated 2^31, kept',
    () => odsBook({ body: table('S', HEAD + repeated(2, HUGE)) }),
    true,
    new RegExp(`500/${HUGE} `),
  ],
  [
    'a header repeated 2^31',
    () => odsBook({ body: table('S', repeated(1, HUGE)) }),
    true,
    new RegExp(`500/${HUGE - 1} `),
  ],
  [
    'cells repeated 2^31',
    () => odsBook({ body: table('S', repeated(HUGE, 1)) }),
    true,
    /too_many_columns/,
  ],
  [
    'both repeated 2^31',
    () => odsBook({ body: table('S', repeated(HUGE, HUGE)) }),
    true,
    /too_many_columns/,
  ],
  [
    'nested repeats in groups',
    () =>
      odsBook({
        body: table(
          'S',
          `${'<table:table-row-group>'.repeat(100)}${repeated(100, HUGE).repeat(1_000)}${'</table:table-row-group>'.repeat(100)}`,
        ),
      }),
    true,
    /500\//,
  ],
  [
    'repeated cells in hidden columns',
    () =>
      flood(
        column({ 'table:number-columns-repeated': HUGE, 'table:visibility': 'collapse' }),
        repeated(16_384, 1),
        50_000,
      ),
    true,
    /too_many_cells \(steps\)/,
  ],
  [
    'a doctype and an entity',
    () => flood('<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa">]>', '<table:table-row/>', 1),
    false,
    /corrupt/,
  ],
  [
    'a part that lies about its size',
    () => {
      const bytes = utf8(contentXml({ body: table('S', HEAD) }));
      const packed = repeatedly('', ' '.repeat(10_000), 9_000, '');
      return odsPacked({ body: '' }, { ...packed, size: bytes.length, crc: crc32(bytes) });
    },
    false,
    /corrupt/,
  ],
  [
    'empty cells',
    () =>
      flood(
        `${HEAD}<table:table-row>`,
        '<table:table-cell/>'.repeat(1_000),
        2_000,
        '</table:table-row>',
      ),
    false,
    /too_many/,
  ],
  [
    'cells with a style',
    () =>
      flood(
        `${HEAD}<table:table-row>`,
        '<table:table-cell table:style-name="x"/>'.repeat(1_000),
        1_500,
        '</table:table-row>',
      ),
    false,
    /too_many_cells/,
  ],
  ['empty rows', () => flood(HEAD, '<table:table-row/>'.repeat(1_000), 2_000), false, /too_many/],
  ['comments', () => flood(HEAD, '<!---->'.repeat(1_000), 8_000), false, /too_many/],
  [
    'escaped characters',
    () =>
      flood(
        `${HEAD}<table:table-row><table:table-cell><text:p>`,
        '&lt;'.repeat(1_000),
        3_900,
        '</text:p></table:table-cell></table:table-row>',
      ),
    false,
    /corrupt/,
  ],
  [
    'spans and spaces',
    () =>
      flood(
        `${HEAD}<table:table-row><table:table-cell><text:p>`,
        `<text:s text:c="${HUGE}"/><text:span>x</text:span>`.repeat(1_000),
        1_000,
        '</text:p></table:table-cell></table:table-row>',
      ),
    false,
    /too_many/,
  ],
  [
    'counted rows',
    () => flood(HEAD, `<table:table-row>${cell('1')}</table:table-row>`.repeat(1_000), 500),
    true,
    /500\/\d+\+/,
  ],
  [
    'counted rows of 10 cells',
    () =>
      flood(HEAD, `<table:table-row>${cell('1').repeat(10)}</table:table-row>`.repeat(100), 600),
    true,
    /500\/60000 /,
  ],
  [
    'counted rows of values without a paragraph',
    () => flood(HEAD, `<table:table-row>${values.repeat(10)}</table:table-row>`.repeat(100), 600),
    true,
    /500\//,
  ],
  [
    'deep nesting',
    () => flood(HEAD, '<table:table-row-group>'.repeat(1_000), 1_000),
    false,
    /corrupt/,
  ],
  [
    'deep nesting in a cell',
    () =>
      flood(`${HEAD}<table:table-row><table:table-cell><text:p>`, '<text:span>'.repeat(1_000), 100),
    false,
    /corrupt/,
  ],
  [
    'spans over one another',
    () =>
      flood(
        HEAD,
        row(cell('x', { 'table:number-rows-spanned': HUGE, 'table:number-columns-spanned': HUGE })),
        90_000,
      ),
    false,
    /too_many|more=0/,
  ],
  [
    'empty cells over others',
    () =>
      flood(
        `${HEAD}<table:table-row>`,
        '<table:table-cell table:number-columns-spanned="2"/>'.repeat(1_000),
        1_500,
        '</table:table-row>',
      ),
    true,
    /too_many_cells \(steps\)/,
  ],
  [
    'spans of a cell over 16,000 columns, each with a style',
    () =>
      flood(
        Array.from({ length: 16_000 }, (_, i) =>
          column({ 'table:default-cell-style-name': `c${i}` }),
        ).join(''),
        row(
          `<table:table-cell table:number-columns-repeated="16000"><text:p>${'<text:span text:style-name="s">x</text:span>'.repeat(1_000)}</text:p></table:table-cell>`,
        ),
        10,
        '',
        { common: Array.from({ length: 16_000 }, (_, i) => cellStyle(`c${i}`, {})).join('') },
      ),
    true,
    /too_many_cells \(steps\)/,
  ],
  [
    'a chain of 100,000 parents',
    () =>
      odsBook({
        common: Array.from({ length: 99_990 }, (_, i) =>
          cellStyle(`c${i}`, { parent: `c${i + 1}`, text: 'fo:color="#000000"' }),
        ).join(''),
        body: table(
          'S',
          HEAD +
            Array.from({ length: 5_000 }, (_, i) =>
              row(cell('1', { 'table:style-name': `c${i}` })),
            ).join(''),
        ),
      }),
    false,
    /too_many_cells \(styles\)/,
  ],
  [
    '100,000 styles',
    () =>
      odsBook({
        common: Array.from({ length: 99_990 }, (_, i) =>
          cellStyle(`c${i}`, { parent: `c${i % 90}`, text: 'fo:color="#000000"' }),
        ).join(''),
        body: table(
          'S',
          HEAD +
            Array.from({ length: 5_000 }, (_, i) =>
              row(cell('1', { 'table:style-name': `c${i}` })),
            ).join(''),
        ),
      }),
    false,
    /5000\/5000/,
  ],
  [
    'more styles than are kept',
    () =>
      odsBook({
        styles: Array.from({ length: 100_001 }, (_, i) => cellStyle(`c${i}`, {})).join(''),
        body: table('S', HEAD),
      }),
    false,
    /too_many_cells \(styles\)/,
  ],
  [
    'a style that is its own parent',
    () =>
      odsBook({
        common:
          cellStyle('a', { parent: 'a' }) +
          cellStyle('b', { parent: 'c' }) +
          cellStyle('c', { parent: 'b' }),
        body: table(
          'S',
          HEAD +
            row(cell('1', { 'table:style-name': 'a' }) + cell('2', { 'table:style-name': 'b' })),
        ),
      }),
    false,
    /1\/1/,
  ],
  [
    'many sheets with hidden columns and nothing to see',
    () =>
      odsBook({
        styles: hiding('h', 'table', 'table:display="true"'),
        body: table(
          'S',
          column({ 'table:visibility': 'collapse' }) + row('<table:table-cell/>'),
          'h',
        ).repeat(20_000),
      }),
    false,
    /empty/,
  ],
  [
    'many hidden sheets with a value',
    () =>
      odsBook({
        common: hiding('no', 'table', 'table:display="false"'),
        body: table('S', HEAD, 'no').repeat(20_000),
      }),
    true,
    /more=0/,
  ],
  [
    'sheets unread behind a count that ends',
    () =>
      flood(
        `${HEAD}${'<table:table-row><table:table-cell><text:p>1</text:p></table:table-cell></table:table-row>'.repeat(450_000)}`,
        '<table:table-row/>'.repeat(1_000),
        500,
      ),
    true,
    /\+ /,
  ],
  // Styles, then kept cells, then the count and the bytes behind it: each its own budget once.
  ...(
    [
      [30_000, 80],
      [5_000, 190],
    ] as const
  ).map(([styles, width]): (typeof HOSTILE)[number] => [
    `${styles} styles, ${width * 500} kept cells and a count that ends`,
    () =>
      flood(
        HEAD +
          Array.from({ length: 500 }, (_, r) =>
            row(
              Array.from({ length: width }, (_, c) =>
                cell('v', { 'table:style-name': `c${(r * width + c) % styles}` }),
              ).join(''),
            ),
          ).join(''),
        texts('1').repeat(1_000),
        500,
        '',
        {
          common: Array.from({ length: styles }, (_, i) =>
            cellStyle(`c${i}`, { text: 'fo:color="#000000"' }),
          ).join(''),
        },
      ),
    true,
    /500\/\d+\+ /,
  ]),
  [
    '60,000 rows of 10 columns as LibreOffice writes them',
    () =>
      flood(
        HEAD,
        `<table:table-row table:style-name="ro1">${cell('some text', { 'zz:value-type': 'string' }).repeat(10)}</table:table-row>`,
        60_000,
        '',
        { styles: hiding('ro1', 'table-row', 'style:row-height="0.2in"') },
      ),
    true,
    /500\/60000 /,
  ],
  [
    'what looks like a sheet, behind a count that ends',
    () => flood(HEAD + texts('1').repeat(250_000), '<a:table '.repeat(1_000), 4_000),
    true,
    /\+ more=0 unread=10000/,
  ],
];

describe('every hostile ODS ends under 2 s', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'tas12-ods-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(HOSTILE)(
    '%s',
    (what, make, keep, end) => {
      const path = join(dir, `${what.replace(/\W/g, '-')}.ods`);
      writeFileSync(path, make());
      const script = fileURLToPath(new URL('../shown-peak.ts', import.meta.url));
      const run = spawnSync(process.execPath, [script, path, ...(keep ? ['keep'] : [])], {
        encoding: 'utf8',
      });
      expect(run.stderr).toBe('');
      const read = JSON.parse(run.stdout) as {
        end: string;
        ms: number;
        gapMs: number;
        raisedMb: number;
      };
      console.log(what, JSON.stringify(read));
      expect(read.end).toMatch(end);
      expect(read.ms).toBeLessThan(MOST_MS);
      expect(read.raisedMb).toBeLessThan(MOST_MB);
    },
    SPAWN_TIMEOUT,
  );
});
