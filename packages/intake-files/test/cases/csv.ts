// CSV: `test/make/csv.ts` writes the files; the letters name lines of TIMPR-DETAILS.md.
import type { ReadNotice, SourceTable } from '../../src/index.ts';
import * as make from '../make/csv.ts';
import {
  type Case,
  committed,
  cut,
  type Expected,
  guessed,
  ragged,
  renamed,
  small,
  table,
} from './case.ts';

const file = committed('csv');
const csv = (only: SourceTable, ...notices: ReadNotice[]): Expected => ({
  bundle: { kind: 'csv', tables: [only] },
  notices,
});
const german = table(
  'kunden',
  ['Name', 'Ort'],
  [
    ['Jürgen Müller', 'Köln'],
    ['Zoë Çelik', 'Zürich'],
  ],
);
const adaAndBob = [
  ['Ada', 'London'],
  ['Bob', 'Paris'],
];

export const fixed: Case[] = [
  {
    // A1: white space is text and is kept. C1: plain ASCII is noticed as utf-8 too.
    id: 'comma',
    fileName: 'clients.csv',
    bytes: file('comma'),
    expect: csv(
      table(
        'clients',
        ['Name', 'Email', 'Code'],
        [
          [' Ada Lovelace ', 'ada@example.com', '007'],
          ['Bob', null, '1.50'],
        ],
      ),
      guessed('clients'),
    ),
  },
  {
    id: 'semicolon',
    fileName: 'items.csv',
    bytes: file('semicolon'),
    expect: csv(
      table(
        'items',
        ['Item', 'Price', 'Qty'],
        [
          ['Pen', '1,50', '10'],
          ['Ink', '12,00', '3'],
          ['Pad', '0,99', '25'],
        ],
      ),
      guessed('items'),
    ),
  },
  {
    id: 'tab',
    fileName: 'export.tsv',
    bytes: file('tab'),
    expect: csv(
      table(
        'export',
        ['Name', 'City'],
        [
          ['Ada', 'London, UK'],
          ['Bob', 'Paris'],
        ],
      ),
      guessed('export'),
    ),
  },
  {
    id: 'pipe',
    fileName: 'export.txt',
    bytes: file('pipe'),
    expect: csv(
      table(
        'export',
        ['Name', 'City', 'Note'],
        [
          ['Ada', 'London', 'a;b'],
          ['Bob', 'Paris', 'c'],
        ],
      ),
      guessed('export'),
    ),
  },
  {
    // C2: a comma splits the rows as evenly; the first line decides and is not data.
    id: 'sep-line',
    fileName: 'excel.csv',
    bytes: file('sep-line'),
    expect: csv(
      table(
        'excel',
        ['A', 'B,C'],
        [
          ['1', '2,3'],
          ['4', '5,6'],
        ],
      ),
      guessed('excel'),
    ),
  },
  {
    // C2: no separator. The last row has no row end.
    id: 'one-column',
    fileName: 'emails.csv',
    bytes: file('one-column'),
    expect: csv(
      table('emails', ['Email'], [['a@example.com'], ['b@example.com']]),
      guessed('emails'),
    ),
  },
  {
    // C1: the euro sign and the curly quotes are in Windows-1252 only, not in ISO-8859-1.
    id: 'windows-1252',
    fileName: 'kunden.csv',
    bytes: file('windows-1252'),
    expect: csv(
      table(
        'kunden',
        ['Name', 'Stadt', 'Betrag'],
        [
          ['Jürgen Müller', 'Köln', '1.234,50 €'],
          ['Zoë Çelik', 'Zürich', '“neu”'],
          ['François Lefèvre', 'Besançon', 'für später geändert'],
        ],
      ),
      guessed('kunden', 'windows-1252'),
    ),
  },
  // C1: a mark decides, without a notice, and is no part of the first header.
  { id: 'utf8-mark', fileName: 'kunden.csv', bytes: file('utf8-mark'), expect: csv(german) },
  {
    id: 'utf8-no-mark',
    fileName: 'kunden.csv',
    bytes: file('utf8-no-mark'),
    expect: csv(german, guessed('kunden')),
  },
  { id: 'utf16le-mark', fileName: 'kunden.csv', bytes: file('utf16le-mark'), expect: csv(german) },
  { id: 'utf16be-mark', fileName: 'kunden.csv', bytes: file('utf16be-mark'), expect: csv(german) },
  {
    id: 'utf16le-no-mark',
    fileName: 'kunden.csv',
    bytes: file('utf16le-no-mark'),
    expect: csv(german, guessed('kunden', 'utf-16le')),
  },
  {
    id: 'cr-rows',
    fileName: 'mac.csv',
    bytes: file('cr-rows'),
    expect: csv(table('mac', ['Name', 'City'], adaAndBob), guessed('mac')),
  },
  {
    id: 'mixed-rows',
    fileName: 'mixed.csv',
    bytes: file('mixed-rows'),
    expect: csv(
      table('mixed', ['Name', 'City'], [...adaAndBob, ['Eve', 'Rome'], ['Dan', 'Oslo']]),
      guessed('mixed'),
    ),
  },
  {
    // C3: separators and row ends inside quotes are text, `""` is a quote. A1: `""` alone is empty.
    id: 'quoted',
    fileName: 'quoted.csv',
    bytes: file('quoted'),
    expect: csv(
      table(
        'quoted',
        ['Name', 'Note, long'],
        [
          ['Lovelace, Ada', 'first\r\nsecond'],
          ['Bob', 'says "hi"'],
          ['Eve', 'a\nb\rc'],
          ['"', null],
        ],
      ),
      guessed('quoted'),
    ),
  },
  {
    // A1: empty rows before the header and after it leave no trace; a row of one space is no empty row.
    id: 'empty-rows',
    fileName: 'gaps.csv',
    bytes: file('empty-rows'),
    expect: csv(
      table(
        'gaps',
        ['Name', 'City', 'Note'],
        [
          ['Ada', 'London', 'x'],
          [' ', null, null],
          ['Bob', null, null],
        ],
      ),
      guessed('gaps'),
    ),
  },
  {
    // A2, the example of the line itself.
    id: 'header-clash',
    fileName: 'clash.csv',
    bytes: file('header-clash'),
    expect: csv(
      table('clash', ['a', 'a_3', 'a_2'], [['1', '2', '3']]),
      guessed('clash'),
      renamed('clash', 1),
    ),
  },
  {
    id: 'header-clash-more',
    fileName: 'clash.csv',
    bytes: file('header-clash-more'),
    expect: csv(
      table('clash', ['a', 'a_3', 'a_2', 'a_4'], [['1', '2', '3', '4']]),
      guessed('clash'),
      renamed('clash', 2),
    ),
  },
  {
    // A2: one empty and two repeated names; ` Email ` is kept untrimmed and is no change.
    id: 'header-empty',
    fileName: 'headers.csv',
    bytes: file('header-empty'),
    expect: csv(
      table(
        'headers',
        ['Name', 'column_2', 'Name_2', 'Name_3', ' Email '],
        [['1', '2', '3', '4', '5']],
      ),
      guessed('headers'),
      renamed('headers', 3),
    ),
  },
  {
    // A2: two trailing columns without a header or a value are dropped, not renamed. The rows have
    // as many fields as the header row, so none is ragged.
    id: 'trailing-headers',
    fileName: 'trailing.csv',
    bytes: file('trailing-headers'),
    expect: csv(table('trailing', ['Name', 'City'], adaAndBob), guessed('trailing')),
  },
  {
    // A2: the third column has a value and stays, the fourth has none and goes.
    id: 'trailing-headers-values',
    fileName: 'trailing.csv',
    bytes: file('trailing-headers-values'),
    expect: csv(
      table(
        'trailing',
        ['Name', 'City', 'column_3'],
        [
          ['Ada', 'London', 'vip'],
          ['Bob', 'Paris', null],
          ['Eve', 'Rome', null],
        ],
      ),
      guessed('trailing'),
      renamed('trailing', 1),
    ),
  },
  {
    // A3, in the column names and the table name.
    id: 'header-names',
    fileName: '__proto__.csv',
    bytes: file('header-names'),
    expect: csv(
      table(
        '__proto__',
        ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'constructor_2'],
        [['1', '2', '3', '4', '5']],
      ),
      guessed('__proto__'),
      renamed('__proto__', 1),
    ),
  },
  {
    // A4: two short rows and one long row.
    id: 'uneven-rows',
    fileName: 'uneven.csv',
    bytes: file('uneven-rows'),
    expect: csv(
      table(
        'uneven',
        ['a', 'b', 'c'],
        [
          ['1', '2', '3'],
          ['4', '5', null],
          ['6', '7', '8'],
          ['10', null, null],
          ['11', '12', '13'],
        ],
      ),
      guessed('uneven'),
      ragged('uneven', 3),
    ),
  },
  {
    // A5.
    id: 'header-only',
    fileName: 'header.csv',
    bytes: file('header-only'),
    expect: csv(table('header', ['Name', 'City'], []), guessed('header')),
  },
  {
    // C4.
    id: 'no-name',
    bytes: file('no-name'),
    expect: csv(table('table', ['Name', 'City'], [['Ada', 'London']]), guessed('table')),
  },
  {
    // C4: without folder and last extension.
    id: 'name-in-folders',
    fileName: 'exports/2026/clients.final.csv',
    bytes: file('name-in-folders'),
    expect: csv(
      table('clients.final', ['Name', 'City'], [['Ada', 'London']]),
      guessed('clients.final'),
    ),
  },
  {
    // A8: three cells, one column name and the table name; five units are not too long, and a cut
    // that would fall inside a surrogate pair falls before it. A6: the notices name `custo`.
    id: 'long-cells',
    fileName: 'customers.csv',
    bytes: file('long-cells'),
    limits: { maxCellChars: 5 },
    expect: csv(
      table(
        'custo',
        ['id', 'abcde'],
        [
          ['1', '12345'],
          ['2', '12345'],
          ['3', 'abcd'],
          ['4', 'abc😀'],
        ],
      ),
      guessed('custo'),
      cut('custo', 5),
    ),
  },
];

export const hostile: Case[] = [
  {
    // A8 at the default limit.
    id: 'cell-10mb',
    fileName: 'big.csv',
    bytes: make.hostile['cell-10mb'],
    maxMs: 2_000,
    expect: csv(
      table(
        'big',
        ['id', 'note'],
        [
          ['1', 'x'.repeat(100_000)],
          ['2', 'short'],
        ],
      ),
      guessed('big'),
      cut('big', 1),
    ),
  },
  {
    // C4: nothing is evaluated.
    id: 'formulas',
    fileName: 'formulas.csv',
    bytes: make.hostile.formulas,
    ...small,
    expect: csv(
      table(
        'formulas',
        ['Name', 'Value'],
        [
          ['sum', '=1+1'],
          ['plus', '+1'],
          ['minus', '-1'],
          ['at', '@SUM(A1)'],
          ['link', '=HYPERLINK("http://example.com","open")'],
          ['=2+2', "=cmd|' /C calc'!A0"],
        ],
      ),
      guessed('formulas'),
    ),
  },
  {
    // C3: the open quote ends with the file.
    id: 'cut-in-quote',
    fileName: 'cut.csv',
    bytes: make.hostile['cut-in-quote'],
    ...small,
    expect: csv(
      table(
        'cut',
        ['Name', 'Note'],
        [
          ['Ada', 'first'],
          ['Bob', 'cut off, in the\r\nmid'],
        ],
      ),
      guessed('cut'),
    ),
  },
  {
    // C3: the first quote opens, 999,998 are 499,999 quotes of text, the last one closes. A8 cuts.
    id: 'million-quotes',
    fileName: 'quotes.csv',
    bytes: make.hostile['million-quotes'],
    maxMs: 2_000,
    expect: csv(
      table(
        'quotes',
        ['a', 'b'],
        [
          ['1', '"'.repeat(100_000)],
          ['2', 'x'],
        ],
      ),
      guessed('quotes'),
      cut('quotes', 1),
    ),
  },
  {
    id: 'columns-501',
    fileName: 'wide.csv',
    bytes: make.hostile['columns-501'],
    ...small,
    expect: { code: 'too_many_columns' },
  },
  {
    // C3 and accepted deviation 3: a data row beyond the limit refuses the file.
    id: 'row-of-separators',
    fileName: 'row.csv',
    bytes: make.hostile['row-of-separators'],
    ...small,
    expect: { code: 'too_many_columns' },
  },
  {
    // G2: padding counts.
    id: 'padding-bomb',
    fileName: 'padding.csv',
    bytes: make.hostile['padding-bomb'],
    limits: { maxCells: 100_000 },
    ...small,
    expect: { code: 'too_many_cells' },
  },
  {
    id: 'rows-over',
    fileName: 'rows.csv',
    bytes: make.hostile['rows-over'],
    limits: { maxRows: 1_000 },
    ...small,
    expect: { code: 'too_many_rows' },
  },
  {
    // A5.
    id: 'no-bytes',
    fileName: 'nothing.csv',
    bytes: make.hostile['no-bytes'],
    ...small,
    expect: { code: 'empty' },
  },
  {
    // A5: no row has a value, so there is no header and no table.
    id: 'only-empty-rows',
    fileName: 'blank.csv',
    bytes: make.hostile['only-empty-rows'],
    ...small,
    expect: { code: 'empty' },
  },
];
