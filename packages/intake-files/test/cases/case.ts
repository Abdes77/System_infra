// What a case is, and the short forms its expected results are written with. An expected result is
// written by hand from design part 40 and autobuild/steps/TIMPR-DETAILS.md, never by running a
// reader or a package.
import { readFileSync } from 'node:fs';
import type {
  Cell,
  ReadErrorCode,
  ReadLimits,
  ReadNotice,
  readSource,
  SourceBundle,
  SourceTable,
} from '../../src/index.ts';

export type Reader = typeof readSource;
export type Expected = { bundle: SourceBundle; notices: ReadNotice[] } | { code: ReadErrorCode };

interface CaseBase {
  /** Unique in its group; for a fixed case also the name of its file in `test/fixtures`. */
  id: string;
  /** The name the reader is given, not the name of the committed file. */
  fileName?: string;
  limits?: Partial<ReadLimits>;
  expect: Expected;
  /** Ceilings TIMPRS07 measures in a process of its own: 5,000 ms and 512 MB when missing. */
  maxMs?: number;
  maxPeakMb?: number;
}

export interface Case extends CaseBase {
  bytes: () => Uint8Array;
}

/** An input too large to be held beside its reader: written to a file by a process of its own. */
export interface WrittenCase extends CaseBase {
  write: (path: string) => void;
}

export interface Group {
  fixed: Case[];
  hostile: (Case | WrittenCase)[];
  /** What the cases are put to, when it is not `readSource`. */
  reader?: Reader;
  /** Run only by a measuring process, never as an `it`. */
  worker?: boolean;
}

/** The committed file of a fixed case. */
export const committed = (group: string) => (id: string) => () =>
  new Uint8Array(readFileSync(new URL(`../fixtures/${group}/${id}.bin`, import.meta.url)));

/** The ceilings of a small input, or of a lowered limit: more would be a fault. */
export const small = { maxMs: 2_000, maxPeakMb: 200 };

export const table = (name: string, columns: string[], rows: Cell[][]): SourceTable => ({
  name,
  columns,
  rows,
});

export const guessed = (name: string, detail = 'utf-8'): ReadNotice => ({
  table: name,
  code: 'encoding_guessed',
  detail,
});
export const renamed = (name: string, count: number): ReadNotice => ({
  table: name,
  code: 'header_renamed',
  count,
});
export const ragged = (name: string, count: number, detail?: string): ReadNotice => ({
  table: name,
  code: 'ragged_rows',
  count,
  ...(detail && { detail }),
});
export const cut = (name: string, count: number): ReadNotice => ({
  table: name,
  code: 'cell_cut',
  count,
});
export const skipped = (detail: string): ReadNotice => ({ code: 'entry_skipped', detail });
