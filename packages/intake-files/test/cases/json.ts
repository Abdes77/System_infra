// JSON: `test/make/json.ts` writes the files; the letters name lines of TIMPR-DETAILS.md.
import type { ReadNotice, SourceTable } from '../../src/index.ts';
import * as make from '../make/json.ts';
import {
  type Case,
  committed,
  cut,
  type Expected,
  guessed,
  ragged,
  renamed,
  skipped,
  small,
  table,
} from './case.ts';

const file = committed('json');
const json = (tables: SourceTable[], ...notices: ReadNotice[]): Expected => ({
  bundle: { kind: 'json', tables },
  notices,
});
const cities = table(
  'cities',
  ['name', 'city'],
  [
    ['Jürgen', 'Köln'],
    ['Zoë', 'Zürich'],
  ],
);

export const fixed: Case[] = [
  {
    // E3: named like a CSV (C4). C1: UTF-8 without a mark gives no notice here.
    id: 'array',
    fileName: 'export/clients.json',
    bytes: file('array'),
    expect: json([
      table(
        'clients',
        ['name', 'city'],
        [
          [' Ada ', 'London'],
          ['Bob', 'Paris'],
        ],
      ),
    ]),
  },
  {
    id: 'object-of-arrays',
    fileName: 'export.json',
    bytes: file('object-of-arrays'),
    expect: json([
      table(
        'clients',
        ['id', 'name'],
        [
          ['1', 'Ada'],
          ['2', 'Bob'],
        ],
      ),
      table('orders', ['no'], [['A-1']]),
    ]),
  },
  {
    // E3: a key whose value is no array holding an object is skipped.
    id: 'other-keys',
    fileName: 'export.json',
    bytes: file('other-keys'),
    expect: json(
      [table('clients', ['id'], [['1']])],
      skipped('exported'),
      skipped('meta'),
      skipped('tags'),
      skipped('none'),
      skipped('nothing'),
    ),
  },
  {
    // E4: one level; deeper values and arrays are JSON text; an empty object is an empty cell.
    id: 'flatten',
    fileName: 'nested.json',
    bytes: file('flatten'),
    expect: json([
      table(
        'nested',
        ['id', 'a.b', 'a.c', 'a.t', 'list', 'no', 'empty'],
        [['1', '1', '{"d":2,"e":[true,null]}', '["x"]', '[1,"two",{"k":3}]', '[]', null]],
      ),
    ]),
  },
  {
    // E4: the key `a.b` and `b` inside `a` stay two columns in every row.
    id: 'name-clash',
    fileName: 'clash.json',
    bytes: file('name-clash'),
    expect: json(
      [
        table(
          'clash',
          ['a.b', 'a.b_2'],
          [
            ['1', '2'],
            [null, '3'],
            ['4', null],
          ],
        ),
      ],
      renamed('clash', 1),
    ),
  },
  {
    // Design 14.2: first-seen order. A4: a missing key gives no notice.
    id: 'union',
    fileName: 'union.json',
    bytes: file('union'),
    expect: json([
      table(
        'union',
        ['a.x', 'b', 'c', 'a.y'],
        [
          ['1', '1', null, null],
          [null, '3', '2', null],
          [null, null, null, '4'],
        ],
      ),
    ]),
  },
  { id: 'utf8-mark', fileName: 'cities.json', bytes: file('utf8-mark'), expect: json([cities]) },
  {
    id: 'utf16le-mark',
    fileName: 'cities.json',
    bytes: file('utf16le-mark'),
    expect: json([cities]),
  },
  {
    id: 'utf16le-no-mark',
    fileName: 'cities.json',
    bytes: file('utf16le-no-mark'),
    expect: json([cities], guessed('cities', 'utf-16le')),
  },
  {
    // A7: the shortest decimal, never an exponent.
    id: 'numbers',
    fileName: 'numbers.json',
    bytes: file('numbers'),
    expect: json([
      table(
        'numbers',
        ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'],
        [
          [
            '1',
            '1000',
            '0.0000001',
            '0',
            '0.1',
            '1000000000000000000000',
            '-1.5',
            `17976931348623157${'0'.repeat(292)}`,
            `0.${'0'.repeat(323)}5`,
            '123456789012',
          ],
        ],
      ),
    ]),
  },
  {
    // A7: digits beyond 2^53 are kept, also inside the JSON text of a deeper value.
    id: 'big-ids',
    fileName: 'ids.json',
    bytes: file('big-ids'),
    expect: json([
      table(
        'ids',
        ['id', 'other', 'ref.x'],
        [
          ['1234567890123456788', '9007199254740993', '{"id":1234567890123456789}'],
          ['1234567890123456789', '12345678901234567890', '[-9007199254740993]'],
        ],
      ),
    ]),
  },
  {
    // Design 14.1: `true` and `false`. E4: `null` and `""` are empty cells, a space is not.
    id: 'typed-values',
    fileName: 'typed.json',
    bytes: file('typed-values'),
    expect: json([
      table(
        'typed',
        ['t', 'f', 'n', 'e', 's', 'u', 'z'],
        [['true', 'false', null, null, ' ', 'ü\n"😀', '007']],
      ),
    ]),
  },
  {
    // A1: a row without a value is dropped without a notice.
    id: 'empty-rows',
    fileName: 'gaps.json',
    bytes: file('empty-rows'),
    expect: json([
      table(
        'gaps',
        ['a', 'b'],
        [
          ['1', null],
          [null, '2'],
        ],
      ),
    ]),
  },
  {
    id: 'repeated-key',
    fileName: 'repeated.json',
    bytes: file('repeated-key'),
    expect: json([table('repeated', ['a', 'b'], [['3', '2']])]),
  },
  {
    // E3: a number, a text, `null` and an array are no rows.
    id: 'not-objects',
    fileName: 'mixed.json',
    bytes: file('not-objects'),
    expect: json([table('mixed', ['a'], [['1'], ['2']])], ragged('mixed', 4)),
  },
  {
    id: 'not-objects-in-key',
    fileName: 'export.json',
    bytes: file('not-objects-in-key'),
    expect: json(
      [table('list', ['a'], [['1'], ['2']]), table('other', ['b'], [['1']])],
      ragged('list', 1),
    ),
  },
  {
    // A5: `a` has no key, so no header; `c` has a header and, by A1, no row.
    id: 'empty-table',
    fileName: 'export.json',
    bytes: file('empty-table'),
    expect: json([table('b', ['x'], [['1']]), table('c', ['y'], [])], {
      table: 'a',
      code: 'empty_table_dropped',
    }),
  },
  {
    id: 'empty-key',
    fileName: 'keys.json',
    bytes: file('empty-key'),
    expect: json([table('keys', ['column_1', 'a'], [['1', '2']])], renamed('keys', 1)),
  },
  {
    // The content decides, behind white space and under another name.
    id: 'text-name',
    fileName: 'export.txt',
    bytes: file('text-name'),
    expect: json([table('export', ['a'], [['1']])]),
  },
  { id: 'no-name', bytes: file('no-name'), expect: json([table('table', ['a'], [['1']])]) },
  {
    // A8: one key, one JSON text and one text; ten units are not too long.
    id: 'long-values',
    fileName: 'long.json',
    bytes: file('long-values'),
    limits: { maxCellChars: 10 },
    expect: json(
      [
        table(
          'long',
          ['abcdefghij', 'b'],
          [
            ['0123456789', '[1,2,3,4,5'],
            [null, '0123456789'],
          ],
        ),
      ],
      cut('long', 3),
    ),
  },
];

export const hostile: Case[] = [
  {
    // E5: `corrupt` whatever the name.
    id: 'deep-arrays',
    fileName: 'export.txt',
    bytes: make.hostile['deep-arrays'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    id: 'deep-objects',
    fileName: 'export',
    bytes: make.hostile['deep-objects'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    // E5 and accepted deviation 2: valid JSON, but too deep.
    id: 'deep-closed',
    fileName: 'deep.json',
    bytes: make.hostile['deep-closed'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    id: 'depth-1000',
    fileName: 'deep.json',
    bytes: make.hostile['depth-1000'],
    ...small,
    expect: json([table('deep', ['a'], [['['.repeat(998) + ']'.repeat(998)]])]),
  },
  {
    id: 'depth-1001',
    fileName: 'deep.json',
    bytes: make.hostile['depth-1001'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    // A3: the names of `Object.prototype` are ordinary keys, also deeper.
    id: 'proto-keys',
    fileName: 'proto.json',
    bytes: make.hostile['proto-keys'],
    ...small,
    expect: json([
      table(
        'proto',
        [
          '__proto__.polluted',
          'constructor',
          'toString',
          'toJSON',
          'hasOwnProperty',
          'constructor.prototype',
          'x.y',
        ],
        [
          ['yes', 'c', 't', 'j', 'h', null, null],
          [null, null, null, null, null, 'p', '{"toJSON":1,"__proto__":2}'],
        ],
      ),
    ]),
  },
  {
    id: 'proto-tables',
    fileName: 'proto.json',
    bytes: make.hostile['proto-tables'],
    ...small,
    expect: json(
      [
        table('__proto__', ['a'], [['1']]),
        table('constructor', ['b'], [['2']]),
        table('toJSON', ['c'], [['3']]),
      ],
      skipped('toString'),
    ),
  },
  {
    id: 'cut-off',
    fileName: 'cut.json',
    bytes: make.hostile['cut-off'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    // G2: the union of the keys.
    id: 'keys-501',
    fileName: 'keys.json',
    bytes: make.hostile['keys-501'],
    ...small,
    expect: { code: 'too_many_columns' },
  },
  {
    // G2: 600 values, but 90,000 cells with the padding.
    id: 'sparse-rows',
    fileName: 'sparse.json',
    bytes: make.hostile['sparse-rows'],
    limits: { maxCells: 10_000 },
    ...small,
    expect: { code: 'too_many_cells' },
  },
  {
    // G6: elements of the top array.
    id: 'empty-objects-rows',
    fileName: 'objects.json',
    bytes: make.hostile['empty-objects-rows'],
    limits: { maxRows: 1_000 },
    ...small,
    expect: { code: 'too_many_rows' },
  },
  {
    id: 'empty-arrays-rows',
    fileName: 'arrays.json',
    bytes: make.hostile['empty-arrays-rows'],
    limits: { maxRows: 1_000 },
    ...small,
    expect: { code: 'too_many_rows' },
  },
  {
    // G6: an empty row object counts as one value.
    id: 'empty-objects-cells',
    fileName: 'objects.json',
    bytes: make.hostile['empty-objects-cells'],
    limits: { maxCells: 1_000 },
    ...small,
    expect: { code: 'too_many_cells' },
  },
  {
    // G6: values at any depth, all of them in one row.
    id: 'empty-arrays-cells',
    fileName: 'arrays.json',
    bytes: make.hostile['empty-arrays-cells'],
    limits: { maxCells: 1_000 },
    ...small,
    expect: { code: 'too_many_cells' },
  },
  {
    // G6: elements of an array under a key.
    id: 'rows-over-in-key',
    fileName: 'rows.json',
    bytes: make.hostile['rows-over-in-key'],
    limits: { maxRows: 1_000 },
    ...small,
    expect: { code: 'too_many_rows' },
  },
  {
    // G6: 101 keys are more than 50 times 2.
    id: 'top-level-keys',
    fileName: 'keys.json',
    bytes: make.hostile['top-level-keys'],
    limits: { maxTables: 2 },
    ...small,
    expect: { code: 'too_many_tables' },
  },
  {
    id: 'tables-over',
    fileName: 'tables.json',
    bytes: make.hostile['tables-over'],
    limits: { maxTables: 2 },
    ...small,
    expect: { code: 'too_many_tables' },
  },
  {
    // A6: the first 100 of a code, and one last notice for the 200 left out.
    id: 'skipped-300',
    fileName: 'export.json',
    bytes: make.hostile['skipped-300'],
    ...small,
    expect: json(
      [table('clients', ['id'], [['1']])],
      ...Array.from({ length: 100 }, (_, i) => skipped(`k${i + 1}`)),
      { code: 'entry_skipped', detail: 'more', count: 200 },
    ),
  },
  {
    // A6: a detail is at most 200 characters.
    id: 'long-key',
    fileName: 'export.json',
    bytes: make.hostile['long-key'],
    ...small,
    expect: json([table('clients', ['id'], [['1']])], skipped('k'.repeat(200))),
  },
  {
    // A7 and A8: 200,000 digits stay digits and are cut like any long cell.
    id: 'long-number',
    fileName: 'digits.json',
    bytes: make.hostile['long-number'],
    ...small,
    expect: json([table('digits', ['a', 'b'], [['7'.repeat(100_000), '1']])], cut('digits', 1)),
  },
  {
    id: 'empty-array',
    fileName: 'empty.json',
    bytes: make.hostile['empty-array'],
    ...small,
    expect: { code: 'empty' },
  },
  {
    id: 'empty-object',
    fileName: 'empty.json',
    bytes: make.hostile['empty-object'],
    ...small,
    expect: { code: 'empty' },
  },
  {
    // E3: no element is an object.
    id: 'no-object',
    fileName: 'list.json',
    bytes: make.hostile['no-object'],
    ...small,
    expect: { code: 'unknown_format' },
  },
  {
    // E3: no key holds an array with an object.
    id: 'no-table',
    fileName: 'config.json',
    bytes: make.hostile['no-table'],
    ...small,
    expect: { code: 'unknown_format' },
  },
];
