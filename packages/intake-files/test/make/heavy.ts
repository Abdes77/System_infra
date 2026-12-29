// Inputs of up to 52 MB, and files that are only bad at the default limits. `test/cases/heavy.ts`
// says what each must give. Each writes a file, in a process of its own.
import { closeSync, openSync, writeFileSync, writeSync } from 'node:fs';
import { archive, type Entry, type Packed, repeatedly } from './archive.ts';
import { lines, utf8 } from './bytes.ts';
import { type Book, num, parts, row, type Sheet, text } from './workbook.ts';

type Writer = (path: string) => void;

const MB = 1_000_000;

/** Writes texts, each repeated `times`, in pieces of about 1 MB. */
const pieces =
  (...list: [text: string, times: number][]): Writer =>
  (path) => {
    const file = openSync(path, 'w');
    for (const [piece, times] of list) {
      const per = Math.min(times, Math.ceil(MB / piece.length));
      const block = Buffer.from(piece.repeat(per));
      for (let i = 0; i < Math.floor(times / per); i++) writeSync(file, block);
      writeSync(file, block, 0, (times % per) * (block.length / per));
    }
    closeSync(file);
  };
const packed =
  (make: () => Uint8Array): Writer =>
  (path) =>
    writeFileSync(path, make());

const header = (count: number) =>
  lines(Array.from({ length: count }, (_, i) => `h${i + 1}`).join(','));

/** 1 MB: 10,000 lines of 100 bytes. */
const LINES = `${'x'.repeat(98)}\r\n`.repeat(10_000);
const csvBomb = (name: string, megabytes: number, declared?: number): Entry => ({
  name,
  packed: repeatedly('Name\r\n', LINES, megabytes),
  ...(declared !== undefined && { declared }),
});

/** A workbook whose one sheet is `head` and then `block` `times` times. */
function largeWorkbook(
  head: string,
  block: string,
  times: number,
  book: Partial<Book> = {},
  declared?: number,
): Uint8Array {
  const marker = '<row r="0"/>';
  const sheet: Sheet = { name: 'Large', rows: marker };
  return archive(
    parts({ sheets: [sheet], ...book }).map(([name, content]): Entry => {
      const xml = String(content);
      if (!name.startsWith('xl/worksheets/')) return { name, data: utf8(xml), method: 8 };
      const [before = '', after = ''] = xml.split(marker);
      const sheetPacked: Packed = repeatedly(before + head, block, times, after);
      return { name, packed: sheetPacked, ...(declared !== undefined && { declared }) };
    }),
  );
}
const HEAD = row(1, text('Name'));
/** 1 MB: 10,000 rows, each 100 characters of XML. */
const ROWS = `<row><c><v>${'1'.padStart(75, '0')}</v></c></row>`.repeat(10_000);

export const heavy = {
  'commas-50mb': pieces([',', 50 * MB]),
  'separators-30mb': pieces(['a,b,c\r\n1,2,3\r\n', 1], [',', 30 * MB], ['\r\n4,5,6\r\n', 1]),
  // 500 columns and 200,000 rows of one cell: 100 million cells when padded.
  'padding-default': pieces([header(500), 1], ['1\r\n', 200_000]),
  'bytes-over': pieces(['Name\r\n', 1], [`${'x'.repeat(98)}\r\n`, 524_287], ['x'.repeat(95), 1]),
  'json-objects-50mb': pieces(['[{}', 1], [',{}', 16_600_000], [']', 1]),
  'json-arrays-50mb': pieces(['[[]', 1], [',[]', 16_600_000], [']', 1]),
  'json-values-50mb': pieces(['[{"a":[{}', 1], [',{}', 16_600_000], [']}]', 1]),
  // 4,000,000 different keys.
  'json-keys-50mb': (path) => {
    const file = openSync(path, 'w');
    writeSync(file, '{"rows":[{"a":1}]');
    for (let block = 0; block < 400; block++) {
      let out = '';
      for (let i = 0; i < 10_000; i++) out += `,"${1_000_000 + block * 10_000 + i}":1`;
      writeSync(file, out);
    }
    writeSync(file, '}');
    closeSync(file);
  },
  'archive-600mb': packed(() => archive([csvBomb('big.csv', 600)])),
  // None of the three passes the limit alone.
  'archive-600mb-in-three': packed(() =>
    archive(['a.csv', 'b.csv', 'c.csv'].map((name) => csvBomb(name, 200))),
  ),
  'archive-declares-10': packed(() => archive([csvBomb('big.csv', 400, 10)])),
  'sheet-400mb-in-archive': packed(() =>
    archive([
      { name: 'good.csv', data: utf8(lines('a', '1')) },
      { name: 'book.xlsx', data: largeWorkbook(HEAD, ROWS, 400) },
    ]),
  ),
  'sheet-400mb-declares-10': packed(() => largeWorkbook(HEAD, ROWS, 400, {}, 10)),
  'row-1048576': packed(() => largeWorkbook(HEAD, row(1_048_576, text('far')), 1)),
  'rows-250001': packed(() => largeWorkbook(HEAD, '<row><c><v>1</v></c></row>'.repeat(250_001), 1)),
  // 400,000 cells of one text of 100,000 characters.
  'characters-40-billion': packed(() =>
    largeWorkbook(
      row(1, num(1), num(2), num(3), num(4)),
      `<row>${'<c t="s"><v>0</v></c>'.repeat(4)}</row>`.repeat(1_000),
      100,
      { shared: [`<t>${'x'.repeat(100_000)}</t>`] },
    ),
  ),
} satisfies Record<string, Writer>;
