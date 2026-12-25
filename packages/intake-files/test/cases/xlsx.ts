// Excel: `test/make/xlsx.ts` writes the files; the letters name lines of TIMPR-DETAILS.md.
import type { ReadErrorCode, ReadNotice, SourceTable } from '../../src/index.ts';
import * as make from '../make/xlsx.ts';
import { type Case, committed, cut, type Expected, renamed, small, table } from './case.ts';

const xlsx = (tables: SourceTable[], ...notices: ReadNotice[]): Expected => ({
  bundle: { kind: 'xlsx', tables },
  notices,
});
/** The file name must not matter: the tables are named after the sheets. */
const file = (id: keyof typeof make.fixed, expect: Expected, limits?: Case['limits']): Case => ({
  id,
  fileName: 'book.xlsx',
  bytes: committed('xlsx')(id),
  ...(limits && { limits }),
  expect,
});
const dropped = (name: string): ReadNotice => ({ table: name, code: 'empty_table_dropped' });
const noValue = (name: string, count: number): ReadNotice => ({
  table: name,
  code: 'formula_without_value',
  count,
});

export const fixed: Case[] = [
  file(
    'three-sheets',
    xlsx([
      table(
        'Clients',
        ['Name', 'City'],
        [
          ['Ada', 'London'],
          ['Bob', 'Paris'],
        ],
      ),
      table('Orders 2024', ['No', '2024'], [['1', '12.5']]),
      table('Notes & more', ['Note'], [['x'], ['y']]),
    ]),
  ),
  // D3. Excel's 1900 has a 29 February (60) that never was; 0 is a time, not a day.
  file(
    'dates-1900',
    xlsx([
      table(
        'Dates',
        ['What', 'Value'],
        [
          ['day', '2024-01-01'],
          ['one', '1900-01-01'],
          ['before the gap', '1900-02-28'],
          ['no day', '60'],
          ['after the gap', '1900-03-01'],
          ['negative', '-1'],
          ['last', '9999-12-31'],
          ['zero in days', '00:00:00'],
          ['leap day', '2024-02-29'],
          ['afternoon', '2024-01-01T13:30:00'],
          ['nearly midnight', '2024-01-02T00:00:00'],
          ['rounded', '2024-01-01T13:31:00'],
          ['time', '18:00:00'],
          ['zero', '00:00:00'],
          ['hours', '12:00:00'],
          ['minutes', '00:15:00'],
          ['named month', '2024-01-01'],
        ],
      ),
    ]),
  ),
  // D3: day 1 is 2 January 1904, and 60 is a day like any other.
  file(
    'dates-1904',
    xlsx([
      table(
        'Dates',
        ['What', 'Value'],
        [
          ['day', '2024-01-01'],
          ['one', '1904-01-02'],
          ['leap day', '1904-02-29'],
          ['sixty', '1904-03-01'],
          ['sixty-one', '1904-03-02'],
          ['negative', '-1'],
          ['afternoon', '2024-01-01T13:30:00'],
          ['time', '18:00:00'],
          ['zero', '00:00:00'],
        ],
      ),
    ]),
  ),
  // D3: elapsed time is a total, never a date.
  file(
    'durations',
    xlsx([
      table(
        'Hours',
        ['What', 'Value'],
        [
          ['long', '27:30:00'],
          ['five days', '120:00:00'],
          ['negative', '-36:00:00'],
          ['zero', '00:00:00'],
          ['short', '06:00:00'],
          ['hundred', '100:30:00'],
          ['minutes', '01:30:00'],
          ['seconds', '00:00:45'],
        ],
      ),
    ]),
  ),
  file(
    'number-formats',
    xlsx([
      table(
        'Formats',
        ['What', 'Value'],
        [
          ['quoted', '45292'],
          ['colour', '1.5'],
          ['escaped', '8'],
          ['currency', '1234.5'],
          ['percent', '0.25'],
          ['exponent', '1500000'],
          ['euro', '-3.1'],
          ['text', '7'],
        ],
      ),
    ]),
  ),
  // A7. A number of Excel is a double, so 19 digits come back as the shortest that reads the same.
  file(
    'numbers',
    xlsx([
      table(
        'Clients',
        ['Value'],
        [
          ['0.1'],
          ['1000000000000000000000'],
          ['0.0000001'],
          ['0'],
          ['12.5'],
          ['0.30000000000000004'],
          ['1234567890123456800'],
          ['-42'],
          ['100'],
        ],
      ),
    ]),
  ),
  file(
    'booleans',
    xlsx([
      table(
        'Clients',
        ['Name', 'Active'],
        [
          ['Ada', 'true'],
          ['Bob', 'false'],
          ['Eve', 'TRUE'],
        ],
      ),
    ]),
  ),
  // D2: untrimmed, nothing evaluated. A1: an empty text is an empty cell, a space is not.
  file(
    'texts',
    xlsx([
      table(
        'Texts',
        [' Name ', 'Text'],
        [
          [' Ada ', '=1+1'],
          ['R&D <b> "x"', '007'],
          ['<!DOCTYPE html> 😀', 'first\nsecond'],
          ['+49 30', null],
          [' ', ' Ada '],
          ['@x', '-1'],
        ],
      ),
    ]),
  ),
  file('character-references', xlsx([table('Clients', ['Name', 'Sign'], [['Jürgen 😀', '😀']])])),
  file(
    'rich-text',
    xlsx([
      table(
        'Rich',
        ['Name', 'City'],
        [
          ['Ada Lovelace', '東京'],
          ['Bob', '大阪'],
        ],
      ),
    ]),
  ),
  // D2. The error is no missing value, so it is not counted.
  file(
    'formulas',
    xlsx(
      [
        table(
          'Sums',
          ['Item', 'Price', 'Total'],
          [
            ['number', '2', '4'],
            ['text', '3', 'text!'],
            ['yes', '4', 'true'],
            ['day', '5', '2024-01-02'],
            ['shared', '6', '12'],
            ['error', '7', null],
            ['none', '8', null],
            ['none either', null, null],
          ],
        ),
        table('More', ['Id', 'Sum'], [['1', null]]),
      ],
      noValue('Sums', 3),
      noValue('More', 1),
    ),
  ),
  file(
    'errors',
    xlsx([
      table(
        'Clients',
        ['Name', 'Value'],
        [
          ['Ada', null],
          ['Bob', null],
          ['Eve', '#N/A'],
        ],
      ),
    ]),
  ),
  // D4.
  file(
    'merged-header-middle',
    xlsx(
      [
        table(
          'Clients',
          ['Name', 'Address', 'column_3', 'column_4', 'Phone'],
          [
            ['Ada', '1 High Street', 'London', 'UK', '123'],
            ['Bob', null, 'Paris', null, '456'],
          ],
        ),
      ],
      renamed('Clients', 2),
    ),
  ),
  // D4 and A2: the third column has a value below it; the fourth has none and is dropped.
  file(
    'merged-header-end',
    xlsx(
      [
        table(
          'Clients',
          ['Name', 'Contact', 'column_3'],
          [
            ['Ada', 'ada@example.com', '123'],
            ['Bob', 'bob@example.com', null],
          ],
        ),
      ],
      renamed('Clients', 1),
    ),
  ),
  file(
    'merged-data',
    xlsx([
      table(
        'Clients',
        ['City', 'Name', 'Note'],
        [
          ['London', 'Ada', 'x'],
          [null, 'Bob', 'y'],
          ['Paris', 'both', null],
        ],
      ),
    ]),
  ),
  // A2 and A4: the last value of any row gives the width; short rows give no notice.
  file(
    'beyond-header',
    xlsx(
      [
        table(
          'Clients',
          ['Name', 'City', 'column_3', 'column_4'],
          [
            ['Ada', 'London', null, 'vip'],
            ['Bob', null, null, null],
            ['Eve', 'Rome', null, null],
          ],
        ),
      ],
      renamed('Clients', 2),
    ),
  ),
  // D1: styles and empty texts are no cells.
  file(
    'hidden-and-empty',
    xlsx(
      [
        table('Clients', ['Name'], [['Ada']]),
        table('Hidden', ['Secret'], [['a']]),
        table('Very hidden', ['Id'], [['1']]),
      ],
      dropped('Empty'),
      dropped('Blank'),
    ),
  ),
  file('sheet-order', xlsx(['Zulu', 'Alpha', 'Mike'].map((n) => table(n, ['From'], [[n]])))),
  // A1 and A2: only trailing columns are dropped, so the empty column A keeps its place.
  file(
    'gaps',
    xlsx(
      [
        table(
          'Clients',
          ['column_1', 'Name', 'City'],
          [
            [null, 'Ada', 'London'],
            [null, null, 'Paris'],
          ],
        ),
      ],
      renamed('Clients', 1),
    ),
  ),
  // A2, with the text of a number, a day and a boolean as names; `Name_2` is taken by a later one.
  file(
    'header-values',
    xlsx(
      [
        table(
          'Header',
          ['Name', 'Name_3', 'column_3', '2024', '2024-01-01', 'true', 'Name_2'],
          [['1', '2', '3', '4', '5', '6', '7']],
        ),
      ],
      renamed('Header', 2),
    ),
  ),
  file('no-references', xlsx([table('Clients', ['Name', 'Age'], [['Ada', '36']])])),
  file('prefixed-tags', xlsx([table('Clients', ['Name', 'Age'], [[' Ada ', '36']])])),
  // A8: the sheet's name, one column name and two cells; ten characters are not too long.
  file(
    'long-texts',
    xlsx(
      [
        table(
          'Customers ',
          ['abcdefghij', 'Note'],
          [
            ['0123456789', 'abcdefghij'],
            ['x', 'abcdefghij'],
          ],
        ),
      ],
      cut('Customers ', 4),
    ),
    { maxCellChars: 10 },
  ),
  // A5.
  file('header-only', xlsx([table('Clients', ['Name', 'City'], [])])),
];

const bad = (
  id: keyof typeof make.hostile,
  expect: ReadErrorCode | Expected,
  limits?: Case['limits'],
): Case => ({
  id,
  fileName: 'book.xlsx',
  bytes: make.hostile[id],
  ...(limits && { limits }),
  ...small,
  expect: typeof expect === 'string' ? { code: expect } : expect,
});
const ada = table('Clients', ['Name', 'City'], [['Ada', 'London']]);
const lowBytes = { maxUnpackedBytes: 2_000_000 };

export const hostile: Case[] = [
  bad('encrypted', 'encrypted'),
  bad('xls', 'unknown_format'),
  bad('cut-off', 'corrupt'),
  // G2.
  bad('rows-over', 'too_many_rows', { maxRows: 1_000 }),
  bad('padding-over', 'too_many_cells', { maxCells: 10_000 }),
  bad('tables-over', 'too_many_tables', { maxTables: 2 }),
  // The rows between are no data rows, but the grid of 9,000,000 cells passes `maxCells`.
  bad('row-3000000', 'too_many_cells'),
  bad('row-3000000-disguised', 'too_many_cells'),
  // Column 12,356,630, in the header row alone: no data cell passes `maxCells`.
  bad('cell-zzzzz1', 'too_many_columns'),
  bad('cell-xfd2', 'too_many_columns'),
  // A1 and A2: no value, so neither a row nor a column.
  bad('styled-to-the-end', xlsx([ada])),
  // D5.
  bad('doctype-laughs', 'corrupt'),
  bad('doctype-outside', 'corrupt'),
  bad('doctype-styles', 'corrupt'),
  bad('doctype-utf16', 'corrupt'),
  // G4: a part the workbook needs.
  bad('sheet-declares-10', 'corrupt'),
  bad('shared-crc', 'corrupt'),
  bad('unpacked-over', 'unpacked_too_large', lowBytes),
  // G7: the file unpacks to about 100 kB and gives out 3,000,000 characters.
  bad('long-shared-text', 'unpacked_too_large', lowBytes),
  // A3.
  bad(
    'proto-sheets',
    xlsx(
      ['__proto__', 'constructor', 'toString'].map((n) =>
        table(n, ['__proto__', 'hasOwnProperty'], [['1', '2']]),
      ),
    ),
  ),
  // A6, though Excel allows no such names.
  bad(
    'sheet-names-twice',
    xlsx([
      table('Clients', ['No'], [['1']]),
      table('Clients_3', ['No'], [['2']]),
      table('Clients_2', ['No'], [['3']]),
      table('clients', ['No'], [['4']]),
    ]),
  ),
  bad('no-workbook-part', 'corrupt'),
  bad('no-sheet-part', 'corrupt'),
  bad('sheet-cut-off', 'corrupt'),
  // A value that cannot be read costs its cell only.
  bad(
    'bad-values',
    xlsx([
      table(
        'Clients',
        ['Name', 'Age'],
        [
          ['Ada', null],
          [null, '41'],
          ['Bob', '42'],
        ],
      ),
    ]),
  ),
  // A5.
  bad('no-values', 'empty'),
];
