// Large inputs, and files only the default limits refuse. `test/make/heavy.ts` writes them. They
// are read by a measuring process only; without ceilings of their own 5,000 ms and 512 MB hold.
import type { ReadErrorCode, ReadLimits } from '../../src/index.ts';
import { heavy } from '../make/heavy.ts';
import { type Case, small, type WrittenCase } from './case.ts';

export const worker = true;
export const fixed: Case[] = [];

const refused = (
  id: keyof typeof heavy,
  fileName: string,
  code: ReadErrorCode,
  limits?: Partial<ReadLimits>,
): WrittenCase => ({
  id,
  fileName,
  write: heavy[id],
  // With a lowered limit the memory must follow the limit, not the file.
  ...(limits && { limits, ...small }),
  expect: { code },
});
/** G3: a limit above the default changes nothing, so the ceilings stay as well. */
const asksForMore = (c: WrittenCase, limits: Partial<ReadLimits>): WrittenCase => ({
  ...c,
  limits,
});

export const hostile: WrittenCase[] = [
  // C3: one row that must not be built before it is refused.
  refused('commas-50mb', 'commas.csv', 'too_many_columns'),
  refused('separators-30mb', 'row.csv', 'too_many_columns'),
  // G2: 100 million cells when padded.
  refused('padding-default', 'padding.csv', 'too_many_cells'),
  // 52,428,801 bytes.
  asksForMore(refused('bytes-over', 'big.csv', 'too_large'), { maxBytes: 100_000_000 }),
  // G6: counted before `JSON.parse`.
  refused('json-objects-50mb', 'objects.json', 'too_many_rows'),
  refused('json-arrays-50mb', 'arrays.json', 'too_many_rows'),
  refused('json-values-50mb', 'values.json', 'too_many_cells'),
  refused('json-keys-50mb', 'keys.json', 'too_many_tables'),
  // G4: honest sizes.
  refused('archive-600mb', 'big.zip', 'unpacked_too_large'),
  asksForMore(refused('archive-600mb-in-three', 'big.zip', 'unpacked_too_large'), {
    maxUnpackedBytes: 1_000_000_000,
  }),
  // G4: 400 MB behind a declared size of 10 bytes.
  { ...refused('archive-declares-10', 'big.zip', 'corrupt'), ...small },
  { ...refused('sheet-400mb-declares-10', 'book.xlsx', 'corrupt'), ...small },
  refused('sheet-400mb-in-archive', 'export.zip', 'unpacked_too_large', {
    maxUnpackedBytes: 10_000_000,
  }),
  // The empty rows up to the last row of Excel are no data rows, but the grid passes `maxCells`.
  refused('row-1048576', 'book.xlsx', 'too_many_cells', { maxCells: 100_000 }),
  refused('rows-250001', 'book.xlsx', 'too_many_rows'),
  // G7.
  refused('characters-40-billion', 'book.xlsx', 'unpacked_too_large'),
];
