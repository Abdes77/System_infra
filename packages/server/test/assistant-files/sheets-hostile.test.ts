// Hostile workbooks for the assistant's reader of XLSX and ODS (TAS12S01c): bombs, repeats, floods,
// broken directories and files of another kind. Each ends in content or a code within the time,
// and all of them within the memory, measured in a process of their own.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repeatedly, zipped } from '../../../intake-files/test/make/archive.ts';
import { encryptedWorkbook, noise, oldWorkbook } from '../../../intake-files/test/make/compound.ts';
import {
  cell,
  contentXml,
  odsBook,
  odsPacked,
  row,
  table,
  texts,
} from '../../../intake-files/test/make/ods.ts';
import {
  line,
  type ShownBook,
  sheetXml,
  shownBook,
  solid,
  withPacked,
} from '../../../intake-files/test/make/shown.ts';

const one = (rows = '', after = ''): ShownBook => ({ sheets: [{ name: 'S', rows, after }] });
const HEAD = line(1, 'a', 'b');
const SHEET = 'xl/worksheets/sheet1.xml';

/** A workbook whose sheet holds `head`, then `block` `times` times and `tail`. */
function flood(head: string, block: string, times: number, tail = ''): Uint8Array {
  const [before = '', after = ''] = sheetXml({ name: 'S', rows: '<here/>' }).split('<here/>');
  return withPacked(one(), SHEET, {
    packed: repeatedly(before + head, block, times, tail + after),
  });
}

/** The same for the one table of a spreadsheet. */
function odsFlood(head: string, block: string, times: number, tail = ''): Uint8Array {
  const book = { body: table('S', '<here/>') };
  const [before = '', after = ''] = contentXml(book).split('<here/>');
  return odsPacked(book, repeatedly(before + head, block, times, tail + after));
}

const ODS_HEAD = texts('a', 'b');
const sheets = (n: number): ShownBook => ({
  sheets: Array.from({ length: n }, (_, i) => ({ name: `${i}`, rows: HEAD })),
});

const HOSTILE: Record<string, () => Uint8Array> = {
  // Floods of XLSX.
  'empty-cells.xlsx': () => flood(`${HEAD}<row>`, '<c/>'.repeat(1_000), 2_000, '</row>'),
  'empty-rows.xlsx': () => flood(HEAD, '<row/>'.repeat(1_000), 2_000),
  'comments.xlsx': () => flood(HEAD, '<!---->'.repeat(1_000), 8_000),
  'long-text.xlsx': () =>
    flood(`${HEAD}<row><c t="str"><v>`, '&lt;'.repeat(1_000), 3_900, '</v></c></row>'),
  'counted-rows.xlsx': () => flood(HEAD, '<row><c><v>1</v></c></row>'.repeat(1_000), 700),
  'wide-rows.xlsx': () =>
    flood(HEAD, `<row>${'<c><v>1</v></c>'.repeat(10)}</row>`.repeat(100), 2_000),
  'merges.xlsx': () =>
    shownBook(
      one(HEAD, `<mergeCells>${'<mergeCell ref="A1:XFD1048576"/>'.repeat(200_000)}</mergeCells>`),
    ),
  'styles.xlsx': () =>
    shownBook({
      fills: [solid('theme="4" tint="0.5"')],
      styles: Array.from({ length: 99_999 }, () => ({ fill: 1, format: '0;;' })),
      sheets: [{ name: 'S', rows: HEAD }],
    }),
  'repeated-shared-text.xlsx': () =>
    shownBook({
      shared: [`<t>${'x'.repeat(100_000)}</t>`],
      sheets: [
        {
          name: 'S',
          rows: Array.from(
            { length: 500 },
            () => `<row>${'<c t="s"><v>0</v></c>'.repeat(200)}</row>`,
          ).join(''),
        },
      ],
    }),
  'many-sheets.xlsx': () => shownBook(sheets(500)),
  // Bombs, wrong kinds and broken directories.
  'bomb.xlsx': () => flood(HEAD, ' '.repeat(1_000_000), 200),
  'many-entries.xlsx': () =>
    zipped(Array.from({ length: 3_000 }, (_, i) => [`x${i}.xml`, 'x'] as [string, string])),
  'cut-off.xlsx': () => shownBook(one(HEAD)).slice(0, 600),
  'no-directory.xlsx': () => shownBook(one(HEAD)).slice(0, -22),
  'directory-overwritten.xlsx': () => {
    const bytes = Buffer.from(shownBook(one(HEAD)));
    bytes.fill(0xff, bytes.length - 80, bytes.length - 22);
    return bytes;
  },
  'encrypted.xlsx': () => encryptedWorkbook(),
  'old-format.xlsx': () => oldWorkbook(),
  'noise.xlsx': () => noise(2_000_000),
  'signature-only.ods': () =>
    Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(noise(1_000_000))]),
  'other-archive.ods': () => zipped([['mimetype', 'application/vnd.oasis.opendocument.text']]),
  // Floods and repeats of ODS.
  'repeated-rows.ods': () =>
    odsBook({
      body: table(
        'S',
        ODS_HEAD + row(cell('1'), { 'table:number-rows-repeated': 2_000_000_000 }).repeat(1_000),
      ),
    }),
  'repeated-cells.ods': () =>
    odsBook({
      body: table(
        'S',
        ODS_HEAD + row(cell('x', { 'table:number-columns-repeated': 2_000_000_000 })).repeat(500),
      ),
    }),
  'repeated-both.ods': () =>
    odsBook({
      body: table(
        'S',
        ODS_HEAD +
          row(cell('x', { 'table:number-columns-repeated': 16_000 }), {
            'table:number-rows-repeated': 1_000_000,
          }),
      ),
    }),
  'empty-cells.ods': () =>
    odsFlood(
      `${ODS_HEAD}<table:table-row>`,
      '<table:table-cell/>'.repeat(1_000),
      2_000,
      '</table:table-row>',
    ),
  'empty-rows.ods': () => odsFlood(ODS_HEAD, '<table:table-row/>'.repeat(1_000), 2_000),
  'comments.ods': () => odsFlood(ODS_HEAD, '<!---->'.repeat(1_000), 8_000),
  'long-text.ods': () =>
    odsFlood(
      `${ODS_HEAD}<table:table-row><table:table-cell office:value-type="string"><text:p>`,
      '&lt;'.repeat(1_000),
      3_900,
      '</text:p></table:table-cell></table:table-row>',
    ),
  'spaces.ods': () =>
    odsBook({
      body: table('S', ODS_HEAD + row(cell('<text:s text:c="2000000000"/>x')).repeat(1_000)),
    }),
  'many-tables.ods': () =>
    odsBook({ body: Array.from({ length: 5_000 }, (_, i) => table(`${i}`, ODS_HEAD)).join('') }),
  'bomb.ods': () => odsFlood(ODS_HEAD, ' '.repeat(1_000_000), 200),
};

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tas12-sheets-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('hostile workbooks', () => {
  it('30 hostile workbooks end under 2 s each and 128 MB together', () => {
    const names = Object.keys(HOSTILE);
    expect(names.length).toBeGreaterThanOrEqual(30);
    for (const name of names) writeFileSync(join(dir, name), (HOSTILE[name] as () => Uint8Array)());
    const out = execFileSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--expose-gc',
        fileURLToPath(new URL('./fixtures/memory-sheets.ts', import.meta.url)),
        dir,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 },
    );
    const { files, grownMb } = JSON.parse(out) as {
      files: { name: string; end: string; ms: number }[];
      grownMb: number;
    };
    expect(files.length).toBe(names.length);
    const slowest = [...files].sort((a, b) => b.ms - a.ms)[0];
    console.log(
      `TAS12S01c sheets: slowest ${slowest?.name} ${slowest?.ms} ms, memory ${grownMb.toFixed(1)} MB over ${files.length} files`,
    );
    console.log(files.map(({ name, end, ms }) => `${name} ${end} ${ms}`).join('\n'));
    for (const { name, end, ms } of files) {
      expect(ms, name).toBeLessThan(2000);
      expect(['table', 'damaged', 'too_large', 'password'], name).toContain(end);
    }
    expect(files.find(({ name }) => name === 'encrypted.xlsx')?.end).toBe('password');
    expect(grownMb).toBeLessThanOrEqual(128);
  }, 150_000);
});
