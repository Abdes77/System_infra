// Small files that lie exactly at a limit or just over it, by the limits of `test/cases/limits.ts`.
import { zipped } from './archive.ts';
import { joined, lines, type Maker, repeated, utf8 } from './bytes.ts';
import { type Book, num, parts, rows, texts } from './workbook.ts';

const book = (b: Book) => zipped(parts(b));

export const files = {
  /** 36 bytes; 2 columns, 3 data rows, 6 cells; the longest cell and column name have 6 characters. */
  table: () => utf8(lines('Name,Town', 'Ada,London', 'Bob,', 'Eve,X')),
  'header-only': () => utf8('a,b\r\n'),
  /** Two tables of 2 columns and 3 rows, each 1,000 bytes long, in a folder: 3 entries. */
  archive: () => {
    const table = (fill: string) => `n,text\n1,x\n2,y\n3,${fill.repeat(982)}\n`;
    return zipped([
      ['in/', ''],
      ['in/a.csv', table('a')],
      ['in/b.csv', table('b')],
    ]);
  },
  /** An archive of 2 entries: a table of 2 cells and a workbook of 6 parts with 2 sheets of 2 cells. */
  'archive-with-workbook': () =>
    zipped([
      ['a.csv', lines('x,y', '1,2')],
      [
        'b.xlsx',
        book({
          sheets: ['One', 'Two'].map((name) => ({
            name,
            rows: rows(texts('x', 'y'), texts('1', '2')),
          })),
        }),
      ],
    ]),
  /** 6 parts; 2 sheets, one of 3 rows and 4 columns, one of 1 row and 1 column: 13 cells. */
  workbook: () =>
    book({
      sheets: [
        {
          name: 'Wide',
          rows: rows(
            texts('a', 'b', 'c', 'd'),
            [num(1)],
            [num(2), num(3)],
            texts('4', '5', '6', '7'),
          ),
        },
        { name: 'Thin', rows: rows(texts('a'), texts('8')) },
      ],
    }),
  /** 2 rows with 5 values, one of them inside an object: 6 values for G6, 4 columns, 8 cells. */
  json: () => utf8('[{"a":1,"b":{"c":2}},{"a":3,"d":4,"e":5}]'),
  /** 2 rows of one list with three numbers: 8 values and 2 cells. */
  'json-lists': () => utf8('[{"a":[1,2,3]},{"a":[4,5,6]}]'),
  /** 501 columns and one row. */
  'columns-501': () => {
    const list = Array.from({ length: 501 }, (_, i) => i + 1);
    return utf8(lines(list.map((n) => `h${n}`).join(','), list.join(',')));
  },
  /** 2,001 entries of 4 bytes. */
  'entries-2001': () =>
    zipped(
      Array.from({ length: 2_001 }, (_, i) => [`${i}.csv`, 'a\n1\n']),
      0,
    ),
  /** 201 lists of one row. */
  'tables-201': () =>
    utf8(`{${Array.from({ length: 201 }, (_, i) => `"t${i}":[{"a":1}]`).join(',')}}`),
  /** 250,001 rows. */
  'rows-250001': () => joined(utf8('a\n'), repeated('1\n', 250_001)),
  /** One cell of 100,001 characters. */
  'cell-100001': () => utf8(`a\r\n${'x'.repeat(100_001)}\r\n`),
} satisfies Record<string, Maker>;
