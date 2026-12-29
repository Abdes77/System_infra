// The result of a read and its limits (design part 40, 14.2, member for member).
import type { SourceBundle } from './table.ts';

export type ReadResult =
  | { ok: true; bundle: SourceBundle; notices: ReadNotice[] }
  | { ok: false; code: ReadErrorCode; detail?: string };

export interface ReadLimits {
  /** The file as given. */
  maxBytes: number;
  /** Everything a zip or an xlsx unpacks to. */
  maxUnpackedBytes: number;
  /** Entries of a zip. */
  maxEntries: number;
  maxTables: number;
  /** Rows of one table. */
  maxRows: number;
  maxColumns: number;
  /** Cells of a bundle. */
  maxCells: number;
  /** A longer cell is cut and noticed. */
  maxCellChars: number;
}

export type ReadErrorCode =
  | 'too_large'
  | 'unknown_format'
  | 'encrypted'
  | 'corrupt'
  | 'empty'
  | 'too_many_entries'
  | 'unpacked_too_large'
  | 'too_many_tables'
  | 'too_many_rows'
  | 'too_many_columns'
  | 'too_many_cells';

export interface ReadNotice {
  table?: string;
  code: ReadNoticeCode;
  count?: number;
  detail?: string;
}

export type ReadNoticeCode =
  | 'encoding_guessed'
  | 'header_renamed'
  | 'cell_cut'
  | 'formula_without_value'
  | 'entry_skipped'
  | 'nested_archive_skipped'
  | 'empty_table_dropped'
  | 'ragged_rows';

/** The limits of a read that names none; a caller's `limits` may only lower them. */
export const DEFAULT_READ_LIMITS: Readonly<ReadLimits> = Object.freeze({
  maxBytes: 52_428_800,
  maxUnpackedBytes: 524_288_000,
  maxEntries: 2_000,
  maxTables: 200,
  maxRows: 250_000,
  maxColumns: 500,
  maxCells: 5_000_000,
  maxCellChars: 100_000,
});
