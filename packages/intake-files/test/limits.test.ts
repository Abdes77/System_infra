// @vitest-environment node
// Each limit stops a read before the memory it protects is used: a file far over a limit raises the
// peak of a process of its own by what the limit allows, not by what the file would take.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReadLimits } from '../src/index.ts';
import { describeCases } from './cases/describe.ts';
import { archive, type Entry, repeatedly, zipped } from './make/archive.ts';
import { joined, lines, repeated, utf8 } from './make/bytes.ts';
import { type Book, num, parts, row, rows, type Sheet, text, texts } from './make/workbook.ts';

describeCases('limits');

/** A test here starts a process and may write 50 MB; 5 s are short for that beside a full verify. */
const SPAWN_TIMEOUT = 60_000;

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'timpr-limits-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function peakOf(bytes: Uint8Array, limits: Partial<ReadLimits> = {}) {
  const path = join(dir, 'input');
  writeFileSync(path, bytes);
  const script = fileURLToPath(new URL('./read-peak.ts', import.meta.url));
  const args = [script, path, JSON.stringify(limits)];
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' });
  expect(run.stderr).toBe('');
  return JSON.parse(run.stdout) as { end: string; raisedMb: number };
}

const MB = 1_000_000;
const HEAD = row(1, text('Name'));
/** 1 MB of a table: 10,000 lines of 100 bytes. */
const LINES = `${'x'.repeat(98)}\r\n`.repeat(10_000);
/** 1 MB of a sheet: 10,000 rows. */
const ROWS = `<row><c><v>${'1'.padStart(75, '0')}</v></c></row>`.repeat(10_000);

/** A workbook whose first sheet is `head` and then `block` `times` times, packed small. */
function workbook(head: string, block = '', times = 0, more: Partial<Book> = {}): Uint8Array {
  const marker = '<row r="0"/>';
  const sheets: Sheet[] = [{ name: 'First', rows: marker }, ...(more.sheets ?? [])];
  return archive(
    parts({ ...more, sheets }).map(([name, content]): Entry => {
      const [before = '', after] = String(content).split(marker);
      return after === undefined
        ? { name, data: utf8(before), method: 8 }
        : { name, packed: repeatedly(before + head, block, times, after) };
    }),
  );
}
const inZip = (name: string, data: Uint8Array) => archive([{ name, data, method: 8 }]);

/** The archive with the last record of its directory written `times` times more. */
function manyEntries(bytes: Uint8Array, times: number): Uint8Array {
  const file = Buffer.from(bytes);
  const end = file.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  const last = file.lastIndexOf('PK\x01\x02', undefined, 'latin1');
  const record = file.subarray(last, end);
  const tail = Buffer.from(file.subarray(end));
  tail.writeUInt32LE(tail.readUInt32LE(12) + record.length * times, 12);
  return joined(file.subarray(0, end), Buffer.alloc(record.length * times, record), tail);
}
/** `count` texts joined by `,`. */
const listOf = (count: number, item: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => item(i)).join();
/** 200,000 cards, 11 MB. */
const cards = () => repeated(lines('BEGIN:VCARD', 'FN:Ada', 'TEL:0123456', 'END:VCARD'), 200_000);

type Stop = [
  what: string,
  limits: Partial<ReadLimits>,
  end: string,
  /**
   * The peak may rise by so many MB. A comment gives what it rose by, and what it rose by at the
   * default limits when these read on.
   */
  bound: number,
  bytes: () => Uint8Array,
];
const STOPS: Record<string, Stop[]> = {
  maxBytes: [
    [
      'a file of 50 MB',
      { maxBytes: 10 * MB },
      'too_large', // 0, not 103.
      10,
      () => repeated(LINES, 50),
    ],
  ],
  maxUnpackedBytes: [
    [
      'a table of 400 MB in a zip',
      { maxUnpackedBytes: 10 * MB },
      'unpacked_too_large',
      // 0, not 1,249.
      30,
      () => archive([{ name: 'a.csv', packed: repeatedly('Name\r\n', LINES, 400) }]),
    ],
    [
      'such a table that declares 9 MB',
      { maxUnpackedBytes: 10 * MB },
      'corrupt',
      // 9.
      40,
      () =>
        archive([{ name: 'a.csv', packed: repeatedly('Name\r\n', LINES, 400), declared: 9 * MB }]),
    ],
    [
      '40 tables of 10 MB in a zip',
      { maxUnpackedBytes: 10 * MB },
      'unpacked_too_large',
      // 1, not 1,389.
      30,
      () => {
        const packed = repeatedly('Name\r\n', LINES, 10);
        return archive(Array.from({ length: 40 }, (_, i) => ({ name: `${i}.csv`, packed })));
      },
    ],
    [
      'a sheet of 400 MB',
      { maxUnpackedBytes: 10 * MB },
      'unpacked_too_large',
      // 1, not 77.
      30,
      () => workbook(HEAD, ROWS, 400),
    ],
    [
      'a sheet of 400 MB in a workbook in a zip',
      { maxUnpackedBytes: 10 * MB },
      'unpacked_too_large',
      // 3, not 79.
      30,
      () => inZip('book.xlsx', workbook(HEAD, ROWS, 400)),
    ],
    [
      '20,000 cells of one text of 100,000 characters',
      { maxUnpackedBytes: 10 * MB },
      'unpacked_too_large',
      // 3.
      30,
      () =>
        workbook(HEAD, '<row><c t="s"><v>0</v></c></row>', 20_000, {
          shared: [`<t>${'x'.repeat(100_000)}</t>`],
        }),
    ],
  ],
  maxEntries: [
    [
      'a zip of a million entries',
      {},
      'too_many_entries',
      // 0.
      30,
      () => manyEntries(zipped([['a.csv', 'a\n1\n']]), MB),
    ],
    [
      'a workbook of 600,000 parts',
      {},
      'too_many_entries',
      // 0.
      30,
      () => manyEntries(workbook(HEAD), 600_000),
    ],
    [
      'a workbook of 200,000 parts in a zip',
      {},
      'too_many_entries',
      // 29.
      60,
      () => inZip('book.xlsx', manyEntries(workbook(HEAD), 200_000)),
    ],
  ],
  maxTables: [
    [
      'a workbook of 40 sheets of 1,000 long texts',
      { maxTables: 2 },
      'too_many_tables',
      // 25, not 401.
      60,
      () => {
        const long = rows(...Array.from({ length: 1_000 }, () => texts('x'.repeat(5_000))));
        const sheets = Array.from({ length: 39 }, (_, i) => ({ name: `s${i}`, rows: long }));
        return workbook(HEAD, '', 0, { sheets });
      },
    ],
    [
      'a zip of 40 tables of 2 MB',
      { maxTables: 2 },
      'too_many_tables',
      // 50, not 378.
      80,
      () => {
        const packed = repeatedly('Name\r\n', LINES, 2);
        return archive(Array.from({ length: 40 }, (_, i) => ({ name: `${i}.csv`, packed })));
      },
    ],
    [
      'JSON of 400,000 tables',
      {},
      'too_many_tables',
      // 9.
      40,
      () => utf8(`{${listOf(400_000, (i) => `"t${i}":[{"a":1}]`)}}`),
    ],
  ],
  maxRows: [
    [
      'a table of 10 million rows',
      { maxRows: 1_000 },
      'too_many_rows',
      // 5, not 71.
      40,
      () => repeated('1\n', 10 * MB),
    ],
    [
      'a sheet of 240,000 rows',
      { maxRows: 1_000 },
      'too_many_rows',
      // 2, not 89.
      40,
      () => workbook(HEAD, ROWS, 24),
    ],
    [
      'JSON of 2 million rows',
      { maxRows: 1_000 },
      'too_many_rows',
      // 16.
      40,
      () => utf8(`[${listOf(2 * MB, () => '{"a":1}')}]`),
    ],
    [
      '200,000 cards',
      { maxRows: 1_000 },
      'too_many_rows', // 18, not 94.
      50,
      cards,
    ],
  ],
  maxColumns: [
    [
      'a row of 20 million fields',
      {},
      'too_many_columns',
      // 2.
      40,
      () => repeated(',', 20 * MB),
    ],
    [
      'a cell in column 12 million',
      {},
      'too_many_columns',
      // 2.
      30,
      () => workbook('<row r="1"><c r="ZZZZZ1"><v>1</v></c></row>'),
    ],
    [
      'a row of JSON with 190,000 keys',
      {},
      'too_many_columns',
      // 48.
      80,
      () => utf8(`[{${listOf(190_000, (i) => `"k${i}":1`)}}]`),
    ],
    [
      '200,000 cards of 23 columns',
      { maxColumns: 22 },
      'too_many_columns', // 10, not 92.
      50,
      cards,
    ],
  ],
  maxCells: [
    [
      '200,000 short rows below 500 columns',
      { maxCells: 100_000 },
      'too_many_cells',
      // 4, not 65.
      40,
      () => joined(utf8(`${listOf(500, (i) => `h${i}`)}\n`), repeated('1\n', 200_000)),
    ],
    [
      'a row 3,000,000',
      { maxCells: 100_000 },
      'too_many_cells',
      // 2.
      30,
      () => workbook(HEAD + row(3_000_000, num(1))),
    ],
    [
      'a row 3,000,000 of three columns',
      {},
      'too_many_cells',
      // 2.
      30,
      () => workbook(HEAD + row(3_000_000, num(1), num(2), num(3))),
    ],
    [
      'a zip of 40 tables of 100,000 cells',
      { maxCells: 150_000 },
      'too_many_cells',
      // 51, not 814.
      80,
      () => {
        const packed = repeatedly('a\n', '1\n'.repeat(1_000), 100);
        return archive(Array.from({ length: 40 }, (_, i) => ({ name: `${i}.csv`, packed })));
      },
    ],
    [
      'JSON of 200,000 rows of one value in 400 columns',
      { maxCells: 1_000_000 },
      'too_many_cells',
      // 38.
      80,
      () => utf8(`[${listOf(200_000, (i) => `{"k${i % 400}":1}`)}]`),
    ],
    [
      'JSON of 4 million values in one cell',
      { maxCells: 100_000 },
      'too_many_cells',
      // 0, not 382.
      40,
      () => utf8(`[{"a":[${listOf(4 * MB, () => '{}')}]}]`),
    ],
    [
      '200,000 cards of 23 cells',
      { maxCells: 100_000 },
      'too_many_cells', // 19, not 94.
      50,
      cards,
    ],
  ],
  maxCellChars: [
    [
      '400 cells of 100,000 characters in a table',
      { maxCellChars: 100 },
      '400 x 1',
      // 35, not 85.
      65,
      () => joined(utf8('a\n'), repeated(`${'x'.repeat(100_000)}\n`, 400)),
    ],
    [
      '1,000 different shared texts of 100,000 characters',
      { maxCellChars: 100 },
      '0 x 1',
      // 36, not 138.
      80,
      () =>
        workbook(HEAD, '', 0, {
          shared: Array.from({ length: 1_000 }, (_, i) => `<t>${i}${'x'.repeat(100_000)}</t>`),
        }),
    ],
    [
      '3,000 texts of 100,000 characters in their cells',
      { maxCellChars: 100 },
      '3000 x 1',
      // 39, not 453.
      80,
      () => workbook(HEAD, `<row><c t="str"><v>${'x'.repeat(100_000)}</v></c></row>`, 3_000),
    ],
    [
      'a value of 20 MB in JSON',
      { maxCellChars: 100 },
      '1 x 1',
      // 20.
      50,
      () => utf8(`[{"a":"${'x'.repeat(20 * MB)}"}]`),
    ],
    [
      '3,000 notes of 10,000 characters',
      { maxCellChars: 100 },
      '3000 x 23',
      // 32, not 99.
      65,
      () => repeated(lines('BEGIN:VCARD', `NOTE:${'x'.repeat(10_000)}`, 'END:VCARD'), 3_000),
    ],
  ],
};

for (const [member, stops] of Object.entries(STOPS))
  describe(`memory under ${member}`, () => {
    it.each(stops)(
      '%s',
      (_what, limits, end, bound, bytes) => {
        const peak = peakOf(bytes(), limits);
        expect(peak.end).toBe(end);
        expect(peak.raisedMb).toBeLessThan(bound);
      },
      SPAWN_TIMEOUT,
    );
  });
