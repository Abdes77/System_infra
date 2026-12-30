// @vitest-environment node
// Hostile workbooks for `readShownSheets`, whose limits are lower than those of `readSource`: each
// kind of flood, merged ranges, styles. Each is read in a process of its own.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repeatedly } from '../make/archive.ts';
import { line, type ShownBook, sheetXml, shownBook, solid, withPacked } from '../make/shown.ts';

/** Alone the slowest takes about 0.7 s; a full verify runs other tests beside it. */
const MOST_MS = 2_000;
const MOST_MB = 128;
const SPAWN_TIMEOUT = 60_000;
const SHEET = 'xl/worksheets/sheet1.xml';

const one = (rows = '', after = ''): ShownBook => ({ sheets: [{ name: 'S', rows, after }] });
/** A workbook whose sheet holds `head`, then `block` `times` times and `tail`. */
function flood(head: string, block: string, times: number, tail = '', book = one()): Uint8Array {
  const [before = '', after = ''] = sheetXml({ name: 'S', rows: '<here/>' }).split('<here/>');
  const packed = repeatedly(before + head, block, times, tail + after);
  return withPacked(book, SHEET, { packed });
}
/** The same behind `</sheetData>`. */
function floodAfter(rows: string, block: string, times: number, tail: string): Uint8Array {
  const [before = ''] = sheetXml({ name: 'S', rows }).split('</worksheet>');
  return withPacked(one(), SHEET, {
    packed: repeatedly(before, block, times, `${tail}</worksheet>`),
  });
}
const HEAD = line(1, 'a', 'b');
const open = `${HEAD}<row r="2"><c r="A2"><v>1</v></c></row>`;
const cells = (n: number) => '<c s="1"/>'.repeat(n);
const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `<c t="str"><v>${i}</v></c>`).join('');

/** What each does, the file and whether rows are kept as by the assistant. */
const HOSTILE: [string, () => Uint8Array, keep: boolean][] = [
  ['empty cells', () => flood(`${HEAD}<row>`, '<c/>'.repeat(1_000), 2_000, '</row>'), false],
  ['cells with a style', () => flood(`${HEAD}<row>`, cells(1_000), 2_000, '</row>'), false],
  ['empty rows', () => flood(HEAD, '<row/>'.repeat(1_000), 2_000), false],
  [
    'escaped characters',
    () => flood(`${HEAD}<row><c t="str"><v>`, '&lt;'.repeat(1_000), 125, '</v></c></row>'),
    false,
  ],
  [
    'one long text',
    () => flood(`${HEAD}<row><c t="str"><v>`, 'x'.repeat(10_000), 50, '</v></c></row>'),
    false,
  ],
  ['comments', () => flood(HEAD, '<!---->'.repeat(1_000), 8_000), false],
  [
    'a text of 16 million escaped characters',
    () => flood(`${HEAD}<row><c t="str"><v>`, '&lt;'.repeat(1_000), 3_900, '</v></c></row>'),
    false,
  ],
  ['rows of 100 cells with values', () => flood(HEAD, `<row>${names(100)}</row>`, 2_000), false],
  ['counted rows', () => flood(HEAD, '<row><c><v>1</v></c></row>'.repeat(1_000), 700), true],
  ['counted rows without values', () => flood(open.repeat(1), '<row/>'.repeat(1_000), 2_000), true],
  [
    'counted rows of 10 cells',
    () => flood(HEAD, `<row>${'<c><v>1</v></c>'.repeat(10)}</row>`.repeat(100), 2_000),
    true,
  ],
  [
    '1,000,000 merged ranges',
    () => floodAfter(open, '<mergeCell ref="A1:B2"/>'.repeat(1_000), 1_000, ''),
    false,
  ],
  [
    'merged ranges behind an unfinished count',
    () =>
      floodAfter(
        `${HEAD}${'<row><c><v>1</v></c></row>'.repeat(90_000)}${'<row><c><v>1</v></c></row>'.repeat(500_000)}`,
        '<mergeCell ref="A1:XFD1048576"/>'.repeat(1_000),
        1_000,
        '',
      ),
    true,
  ],
  [
    '100,000 styles',
    () =>
      shownBook({
        fills: [solid('theme="4" tint="0.5"')],
        // With the default one; a workbook with more is refused.
        styles: Array.from({ length: 99_999 }, () => ({ fill: 1, format: '0;;' })),
        sheets: [
          {
            name: 'S',
            rows: `${HEAD}${Array.from({ length: 49_000 }, (_, i) => `<row><c s="${i + 1}"><v>1</v></c><c s="${99_999 - i}"><v>2</v></c></row>`).join('')}`,
          },
        ],
      }),
    false,
  ],
  [
    'a style that names none',
    () => flood(HEAD, `<row>${'<c s="123456789"><v>1</v></c>'.repeat(10)}</row>`, 9_900),
    false,
  ],
  [
    'runs of hidden text',
    () =>
      shownBook({
        shared: ['<r><rPr><sz val="1"/></rPr><t>x</t></r><r><t>y</t></r>'.repeat(2_000)],
        fills: Array.from({ length: 2_000 }, (_, i) => solid(`theme="0" tint="-${i / 3_000}"`)),
        styles: Array.from({ length: 2_000 }, (_, i) => ({ fill: i + 1 })),
        sheets: [
          {
            name: 'S',
            rows: Array.from(
              { length: 4_000 },
              (_, i) => `<row><c s="${(i % 2_000) + 1}" t="s"><v>0</v></c></row>`,
            ).join(''),
          },
        ],
      }),
    false,
  ],
  [
    'a text of a million characters in 45,000 styles',
    () =>
      shownBook({
        shared: [`<r><t>${'x'.repeat(500_000)}</t></r>`.repeat(2)],
        styles: Array.from({ length: 45_000 }, () => ({})),
        sheets: [
          {
            name: 'S',
            rows: Array.from(
              { length: 45_000 },
              (_, i) => `<row><c s="${i + 1}" t="s"><v>0</v></c></row>`,
            ).join(''),
          },
        ],
      }),
    false,
  ],
  [
    'numbers in a long format',
    () =>
      flood(HEAD, `<row>${'<c s="1"><v>1234.5678</v></c>'.repeat(10)}</row>`, 9_900, '', {
        ...one(),
        styles: [{ format: `${'0'.repeat(240)};;` }],
      }),
    false,
  ],
  [
    'hidden sheets with a value behind empty rows',
    () =>
      shownBook({
        sheets: Array.from({ length: 900 }, (_, i) => ({
          name: `${i}`,
          rows: `${'<row/>'.repeat(12_000)}${line(12_001, 'x')}`,
          state: 'hidden' as const,
        })),
      }),
    false,
  ],
  [
    'column ranges over each other',
    () =>
      shownBook({
        sheets: [
          {
            name: 'S',
            rows: HEAD,
            cols: '<col min="1" max="16384" width="0"/>'.repeat(100_000),
          },
        ],
      }),
    false,
  ],
  // Styles, then kept cells, then the count: each its own budget once.
  ...(
    [
      [60_000, 120],
      [5_000, 190],
    ] as const
  ).map(([styles, width]): (typeof HOSTILE)[number] => [
    `${styles} styles, ${width * 500} kept cells and a count that ends`,
    () =>
      flood(
        HEAD +
          Array.from(
            { length: 500 },
            (_, r) =>
              `<row>${Array.from({ length: width }, (_, c) => `<c s="${((r * width + c) % styles) + 1}"><v>1</v></c>`).join('')}</row>`,
          ).join(''),
        '<row><c><v>1</v></c></row>'.repeat(1_000),
        700,
        '',
        {
          ...one(),
          fills: [solid('theme="4" tint="0.5"')],
          styles: Array.from({ length: styles }, () => ({ fill: 1, format: '0;;' })),
        },
      ),
    true,
  ]),
  [
    '95,000 kept cells of shared texts and a count that ends',
    () =>
      shownBook({
        shared: Array.from({ length: 95_000 }, (_, i) => `<r><t>text number ${i}</t></r>`),
        sheets: [
          {
            name: 'S',
            rows: `${Array.from(
              { length: 500 },
              (_, r) =>
                `<row>${Array.from({ length: 190 }, (_, c) => `<c t="s"><v>${r * 190 + c}</v></c>`).join('')}</row>`,
            ).join('')}${'<row><c><v>1</v></c></row>'.repeat(500_000)}`,
          },
        ],
      }),
    true,
  ],
  [
    'the word of a merged range behind a count that ends',
    () =>
      flood(HEAD + '<row><c><v>1</v></c></row>'.repeat(600_000), 'mergeCell '.repeat(40), 100_000),
    true,
  ],
];

describe('every hostile workbook ends under 2 s', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'tas12-shown-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(HOSTILE)(
    '%s',
    (what, make, keep) => {
      const path = join(dir, `${what.replace(/\W/g, '-')}.xlsx`);
      writeFileSync(path, make());
      const script = fileURLToPath(new URL('../shown-peak.ts', import.meta.url));
      const run = spawnSync(process.execPath, [script, path, ...(keep ? ['keep'] : [])], {
        encoding: 'utf8',
      });
      expect(run.stderr).toBe('');
      const read = JSON.parse(run.stdout) as { ms: number; raisedMb: number };
      expect(read.ms).toBeLessThan(MOST_MS);
      expect(read.raisedMb).toBeLessThan(MOST_MB);
    },
    SPAWN_TIMEOUT,
  );
});
