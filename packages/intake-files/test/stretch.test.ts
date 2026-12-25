// @vitest-environment node
// A read of a large text gives way to the rest of the process: a server answers others meanwhile.
import { describe, expect, it } from 'vitest';
import { readSource } from '../src/index.ts';
import { archive, zipped } from './make/archive.ts';
import { joined, repeated, utf8 } from './make/bytes.ts';
import { parts, rows, texts } from './make/workbook.ts';

/** How often a timer of 1 ms fires while a file is read, and the size of its first table. */
async function firingsWhile(bytes: Uint8Array): Promise<{ count: number; size: string }> {
  let count = 0;
  const timer = setInterval(() => count++, 1);
  const result = await readSource({ bytes });
  clearInterval(timer);
  const [table] = result.ok ? result.bundle.tables : [];
  return { count, size: `${table?.rows.length} x ${table?.columns.length}` };
}
const text = (head: string, block: string, times: number, tail = '') =>
  joined(utf8(head), repeated(block, times), utf8(tail));

/** Its parts are not compressed. The rows have 20 numbers each, the header 20 texts. */
function storedWorkbook(sheets: number, count: number): Uint8Array {
  const cells = Array.from({ length: 20 }, (_, i) => `<c><v>${i}</v></c>`).join('');
  const content = rows(texts(...'abcdefghijklmnopqrst')) + `<row>${cells}</row>`.repeat(count);
  const list = Array.from({ length: sheets }, (_, i) => ({ name: `${i}`, rows: content }));
  return zipped(parts({ sheets: list }), 0);
}

describe('a timer goes on while the reader is at', () => {
  const long = 'x'.repeat(5_000);
  // Each has 19 stretches or more, and none of them alone let the timer fire before.
  it.each<[string, () => Uint8Array, size: string]>([
    ['200,000 rows of CSV', () => text('a,b\n', '"a",1\n', 200_000), '200000 x 2'],
    ['5 million empty lines of CSV', () => text('a\n1\n', '\n', 5_000_000), '1 x 1'],
    [
      '4,000 rows of CSV of 5,000 characters',
      () => text('a,b\n', `"a",${long}\n`, 4_000),
      '4000 x 2',
    ],
    [
      '210,000 lines of vCard',
      () => text('', 'BEGIN:VCARD\nFN:A\nEND:VCARD\n', 70_000),
      '70000 x 23',
    ],
    [
      'a value of vCard folded 400,000 times',
      () => text('BEGIN:VCARD\nNOTE:a\n', ' a\n', 400_000, 'END:VCARD\n'),
      '1 x 23',
    ],
    [
      '4,000 lines of vCard of 5,000 characters',
      () => text('BEGIN:VCARD\nFN:A\n', `TITLE:${long}\n`, 4_000, 'END:VCARD\n'),
      '1 x 23',
    ],
    // Nothing waits for an entry that is only stored.
    [
      'a zip of 40 stored CSV files, each too short for a pause of its own',
      () =>
        archive(
          Array.from({ length: 40 }, (_, i) => ({
            name: `${i}.csv`,
            data: text('a,b\n', '"a",1\n', 5_000),
          })),
        ),
      '5000 x 2',
    ],
    [
      'a workbook of one stored sheet of 100,000 numbers',
      () => storedWorkbook(1, 5_000),
      '5000 x 20',
    ],
    ['a workbook of 200 stored sheets, each a short one', () => storedWorkbook(200, 25), '25 x 20'],
  ])('%s', async (_what, bytes, size) => {
    const read = await firingsWhile(bytes());
    expect(read.size).toBe(size);
    expect(read.count).toBeGreaterThanOrEqual(8);
  });
});
