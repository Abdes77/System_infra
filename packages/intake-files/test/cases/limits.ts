// Each member of `ReadLimits` exactly at the limit and one over it (G1), and what a caller may set
// (G3). `test/make/limits.ts` writes the files and says how much each one holds.
import type { ReadErrorCode, ReadLimits, ReadNotice, SourceTable } from '../../src/index.ts';
import { files } from '../make/limits.ts';
import { type Case, cut, type Expected, guessed, small, table } from './case.ts';

const people = (longest = 6) =>
  table(
    'people',
    ['Name', 'Town'],
    [
      ['Ada', 'London'.slice(0, longest)],
      ['Bob', null],
      ['Eve', 'X'],
    ],
  );
const csv = (t: SourceTable, ...notices: ReadNotice[]): Expected => ({
  bundle: { kind: 'csv', tables: [t] },
  notices: [guessed(t.name), ...notices],
});
const longTable = (name: string, letter: string) =>
  table(
    name,
    ['n', 'text'],
    [
      ['1', 'x'],
      ['2', 'y'],
      ['3', letter.repeat(982)],
    ],
  );
const one = (name: string) => table(name, ['x', 'y'], [['1', '2']]);

/** What each file gives when no limit is passed, and the name it is read by. */
const WHOLE = {
  table: ['people.csv', csv(people())],
  'header-only': ['head.csv', csv(table('head', ['a', 'b'], []))],
  archive: [
    'export.zip',
    {
      bundle: { kind: 'zip', tables: [longTable('in/a', 'a'), longTable('in/b', 'b')] },
      notices: [guessed('in/a'), guessed('in/b')],
    },
  ],
  'archive-with-workbook': [
    'export.zip',
    {
      bundle: { kind: 'zip', tables: [one('a'), one('b/One'), one('b/Two')] },
      notices: [guessed('a')],
    },
  ],
  workbook: [
    'book.xlsx',
    {
      bundle: {
        kind: 'xlsx',
        tables: [
          table(
            'Wide',
            ['a', 'b', 'c', 'd'],
            [
              ['1', null, null, null],
              ['2', '3', null, null],
              ['4', '5', '6', '7'],
            ],
          ),
          table('Thin', ['a'], [['8']]),
        ],
      },
      notices: [],
    },
  ],
  json: [
    'values.json',
    {
      bundle: {
        kind: 'json',
        tables: [
          table(
            'values',
            ['a', 'b.c', 'd', 'e'],
            [
              ['1', '2', null, null],
              ['3', null, '4', '5'],
            ],
          ),
        ],
      },
      notices: [],
    },
  ],
  'json-lists': [
    'lists.json',
    {
      bundle: { kind: 'json', tables: [table('lists', ['a'], [['[1,2,3]'], ['[4,5,6]']])] },
      notices: [],
    },
  ],
} satisfies Partial<Record<keyof typeof files, [fileName: string, expect: Expected]>>;
type Name = keyof typeof WHOLE;

/** The file read whole under these limits. */
const reads = (id: string, name: Name, limits: Partial<ReadLimits>): Case => {
  const [fileName, expect] = WHOLE[name];
  return { id, fileName, bytes: files[name], limits, ...small, expect };
};
const refused = (id: string, name: Name, code: ReadErrorCode, limits: Partial<ReadLimits>) => ({
  ...reads(id, name, limits),
  expect: { code },
});

type Pair = [
  what: string,
  name: Name,
  member: keyof ReadLimits,
  /** The file is read with this limit and refused with one less. */
  least: number,
  code: ReadErrorCode,
];
const PAIRS: Pair[] = [
  ['bytes', 'table', 'maxBytes', 36, 'too_large'],
  ['unpacked-bytes', 'archive', 'maxUnpackedBytes', 2_000, 'unpacked_too_large'],
  // The folder counts too.
  ['entries', 'archive', 'maxEntries', 3, 'too_many_entries'],
  ['workbook-parts', 'workbook', 'maxEntries', 6, 'too_many_entries'],
  // Each archive for itself: 2 entries, and 6 parts of the workbook in it.
  ['workbook-parts-in-archive', 'archive-with-workbook', 'maxEntries', 6, 'too_many_entries'],
  ['workbook-tables', 'workbook', 'maxTables', 2, 'too_many_tables'],
  ['archive-tables', 'archive-with-workbook', 'maxTables', 3, 'too_many_tables'],
  // G2: the header is no data row.
  ['rows', 'table', 'maxRows', 3, 'too_many_rows'],
  ['workbook-rows', 'workbook', 'maxRows', 3, 'too_many_rows'],
  ['json-rows', 'json', 'maxRows', 2, 'too_many_rows'],
  ['columns', 'table', 'maxColumns', 2, 'too_many_columns'],
  ['workbook-columns', 'workbook', 'maxColumns', 4, 'too_many_columns'],
  ['json-columns', 'json', 'maxColumns', 4, 'too_many_columns'],
  // G2: padding counts, the header does not.
  ['cells', 'table', 'maxCells', 6, 'too_many_cells'],
  ['workbook-cells', 'workbook', 'maxCells', 13, 'too_many_cells'],
  ['archive-cells', 'archive-with-workbook', 'maxCells', 6, 'too_many_cells'],
  ['json-cells', 'json', 'maxCells', 8, 'too_many_cells'],
  // G6: 2 cells, but 8 values.
  ['json-values', 'json-lists', 'maxCells', 8, 'too_many_cells'],
];

/** Every member with the same value; `maxCellChars` only when it is asked for. */
const every = (value: unknown, cellChars?: number): Partial<ReadLimits> => ({
  ...Object.fromEntries(
    [
      'maxBytes',
      'maxUnpackedBytes',
      'maxEntries',
      'maxTables',
      'maxRows',
      'maxColumns',
      'maxCells',
    ].map((member) => [member, value]),
  ),
  ...(cellChars !== undefined && { maxCellChars: cellChars }),
});
/** A file that only the default limit refuses, though the caller asks for something else. */
const byDefault = (
  id: string,
  name: 'columns-501' | 'entries-2001' | 'tables-201' | 'rows-250001',
  limits: Partial<ReadLimits>,
  code: ReadErrorCode,
): Case => ({ id, bytes: files[name], limits, maxMs: 2_000, expect: { code } });

export const fixed: Case[] = [];

export const hostile: Case[] = [
  ...PAIRS.flatMap(([what, name, member, least, code]) => [
    reads(`${what}-at`, name, { [member]: least }),
    refused(`${what}-over`, name, code, { [member]: least - 1 }),
  ]),
  // A8: a longer cell is cut, never refused.
  reads('cell-chars-at', 'table', { maxCellChars: 6 }),
  {
    ...reads('cell-chars-over', 'table', { maxCellChars: 5 }),
    // The name `people` has 6 characters too.
    expect: csv({ ...people(5), name: 'peopl' }, cut('peopl', 2)),
  },
  // G3: a whole number of at least 0 lowers, 0 included.
  reads('zero-rows-at', 'header-only', { maxRows: 0, maxCells: 0 }),
  refused('zero-rows-over', 'table', 'too_many_rows', { maxRows: 0 }),
  refused('zero-bytes-over', 'table', 'too_large', { maxBytes: 0 }),
  // G3: anything else is the default, which these small files keep. The other values are left out
  // for `maxCellChars`: `fixtures.test.ts` holds an expected cell against the limit as it is given.
  reads('caller-nan', 'archive-with-workbook', every(Number.NaN, Number.NaN)),
  reads('caller-negative', 'archive-with-workbook', every(-1)),
  reads('caller-fraction', 'archive-with-workbook', every(0.5)),
  reads('caller-text', 'archive-with-workbook', every('1')),
  reads('caller-null', 'archive-with-workbook', every(null)),
  reads(
    'caller-larger',
    'archive-with-workbook',
    every(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
  ),
  // G3: and the default still holds.
  byDefault('larger-columns', 'columns-501', { maxColumns: 1_000 }, 'too_many_columns'),
  byDefault('nan-columns', 'columns-501', { maxColumns: Number.NaN }, 'too_many_columns'),
  byDefault('negative-columns', 'columns-501', { maxColumns: -1 }, 'too_many_columns'),
  byDefault('endless-columns', 'columns-501', { maxColumns: Infinity }, 'too_many_columns'),
  byDefault('larger-entries', 'entries-2001', { maxEntries: 5_000 }, 'too_many_entries'),
  byDefault('larger-tables', 'tables-201', { maxTables: 1_000 }, 'too_many_tables'),
  byDefault('larger-rows', 'rows-250001', { maxRows: 1_000_000 }, 'too_many_rows'),
  {
    id: 'larger-cell-chars',
    fileName: 'long.csv',
    bytes: files['cell-100001'],
    limits: { maxCellChars: 200_000 },
    ...small,
    expect: csv(table('long', ['a'], [['x'.repeat(100_000)]]), cut('long', 1)),
  },
];
