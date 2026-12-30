// The port through which the server has a document read (track TIMPU; docs/design/part-40.md 15.1,
// 15.2, 15.4; autobuild/CORRECTIONS.md 1, 2 and 5). No document is read and no picture decoded in
// the server: whoever takes a parser over must find none of our keys or files near it.
//
// Nothing fills the port today. TIMPUS10 will, in `document-outside.ts`, with `readDocument` and
// `drawCuts` of `@erp/intake-docs` and the runner of track TIMPUR, which starts a machine outside the
// server for each job. There is no fallback: without a reader, or when there is no machine to be had,
// the answer is `away` and the document waits. It is never read by a process of this server.
//
// Of `@erp/intake-docs` only types are imported: its code loads the parsers.
import type {
  Band,
  Box,
  DocAttachment,
  DocErrorCode,
  DocFormat,
  DocLine,
  DocNotice,
  DocNoticeCode,
  DocPage,
  DocResult,
  DocResume,
  FoundTable,
  Place,
  ReadDocument,
  Turn,
} from '@erp/intake-docs';
import { RESUME_MAX_BYTES } from './document-store.ts';

// ---------- the port ----------

export interface ReadInput {
  bytes: Uint8Array;
  hint?: 'text' | 'html' | 'eml';
  /** Of the answer before, for the same bytes. */
  resume?: DocResume;
  signal?: AbortSignal;
}

// The two shapes of `drawCuts` (TIMPUR, Q40.700), here until the package exports them (TIMPUS10).
export interface DrawInput {
  bytes: Uint8Array;
  /** From 1. */
  page: number;
  /** Of the drawn page, in pixels. */
  width?: number;
  /** Clockwise. */
  turn?: Turn;
  /** Strips are over the whole width, in fractions of the height of the turned page. */
  cut: 'none' | 'bands' | 'whole' | { strips: { from: number; share: number }[] };
  /** Boxes of the upright page. */
  places?: { box: Box; margin?: number }[];
  signal?: AbortSignal;
}
export interface DrawnCuts {
  page: number;
  turn: Turn;
  /** Of the drawn page. */
  width: number;
  height: number;
  pieces: Band[];
  /** One for each place that was asked for, in their order. */
  places: { jpeg: Uint8Array; width: number; height: number }[];
  /** Whether the drawing shows text that a person may not see (TIMPUR, Q40.715). A picture with any
   * other value than `none` is not sent to a model. */
  hiddenText: 'none' | 'some' | 'unknown';
}

/** `readDocument` and `drawCuts` of `@erp/intake-docs` with TIMPUR's runner already given. A rejected call: no machine now. */
export interface OutsideReader {
  read(input: ReadInput): Promise<DocResult>;
  draw(input: DrawInput): Promise<DrawnCuts>;
}

let outside: OutsideReader | null = null;

/** Fills the port, or empties it with null. Answers how to undo it. */
export function setOutsideReader(reader: OutsideReader | null): () => void {
  const before = outside;
  outside = reader;
  return () => {
    outside = before;
  };
}

export function hasOutsideReader(): boolean {
  return outside !== null;
}

// ---------- asking for a reading ----------

export type ReaderAnswer =
  /** No notice has a `detail`. */
  | { ok: true; document: ReadDocument; resume: DocResume | null }
  | { ok: false; code: DocErrorCode }
  /** No reader, or no machine now: later, never "failed". */
  | { away: true };

/**
 * The only way server code asks for a reading. Nothing the reader says is believed (15.4): the
 * answer is built anew from the members we know, and `corrupt` when one of them does not fit. It
 * never rejects, and passes on no words of the reader but the document's own.
 */
export async function readWithReader(input: ReadInput): Promise<ReaderAnswer> {
  if (!outside) return { away: true };
  let answer: unknown;
  try {
    answer = await outside.read(input);
  } catch {
    return { away: true };
  }
  try {
    return checked(answer, input.resume !== undefined);
  } catch {
    return { ok: false, code: 'corrupt' };
  }
}

// ---------- checking the answer ----------

/** Figures of the reader (`DOC_LIMITS` and the protocol of `@erp/intake-docs`), which only its code
 * holds. `document-reader.test.ts` keeps both alike. */
export const READER_FIGURES = {
  maxPages: 500,
  /** Of a PDF. */
  pagesPerCall: 25,
  /** Of the lines and cells. */
  maxChars: 5_000_000,
  /** No document holds more of anything, so no number or count is higher. */
  maxUnpackedBytes: 104_857_600,
  maxCells: 500_000,
  /** Lines, attachments and names of columns, together. */
  maxItems: 500_000,
  /** Of a table. */
  maxColumns: 500,
} as const;
const FIGURES = READER_FIGURES;

// As objects, so that the compiler misses none.
const FORMATS: Record<DocFormat, true> = {
  pdf: true,
  docx: true,
  eml: true,
  html: true,
  text: true,
  image: true,
};
const ERRORS: Record<DocErrorCode, true> = {
  too_large: true,
  unknown_format: true,
  heic: true,
  encrypted: true,
  corrupt: true,
  empty: true,
  unpacked_too_large: true,
  too_many_pages: true,
  picture_too_large: true,
  time: true,
};
const NOTICES: Record<DocNoticeCode, true> = {
  hidden_text: true,
  hidden_unsure: true,
  bodies_differ: true,
  pictures_skipped: true,
  attachment_skipped: true,
  table_uncertain: true,
  header_renamed: true,
  merged_cells: true,
  encoding_guessed: true,
  text_cut: true,
  page_unread: true,
};
const ROLES: Record<DocLine['role'], true> = { text: true, heading: true, item: true };
const KINDS: Record<DocPage['kind'], true> = { text: true, picture: true, empty: true };

/** Caught in `readWithReader`; it says nothing of the answer. */
function unfit(): never {
  throw new Error('an answer that does not fit');
}
function members(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : unfit();
}
/** Each of the list through `check`, a hole in it too. */
function each<T>(value: unknown, check: (one: unknown, index: number) => T): T[] {
  return Array.isArray(value) ? Array.from(value, check) : unfit();
}
function text(value: unknown): string {
  return typeof value === 'string' ? value : unfit();
}
function number(value: unknown, least: number, most: number): number {
  return typeof value === 'number' && value >= least && value <= most ? value : unfit();
}
function whole(value: unknown, least: number, most: number = FIGURES.maxUnpackedBytes): number {
  return Number.isInteger(value) ? number(value, least, most) : unfit();
}
const pageOf = (value: unknown): number => whole(value, 1, FIGURES.maxPages);
function oneOf<T extends string>(value: unknown, all: Record<T, true>): T {
  return typeof value === 'string' && Object.hasOwn(all, value) ? (value as T) : unfit();
}
/** Adds up; the sum is at most `most`. */
function sum(most: number): (more: number) => void {
  let all = 0;
  return (more) => {
    all += more;
    if (all > most) unfit();
  };
}

/** Six decimals are a thousandth of a millimetre of a page; `1e-300` takes 302 characters in `jsonb`. */
const rounded = (fraction: number): number => Math.round(fraction * 1e6) / 1e6;

function boxOf(value: unknown): Box {
  const from = members(value);
  const x0 = number(from.x0, 0, 1);
  const y0 = number(from.y0, 0, 1);
  const x1 = number(from.x1, x0, 1);
  const y1 = number(from.y1, y0, 1);
  return { x0: rounded(x0), y0: rounded(y0), x1: rounded(x1), y1: rounded(y1) };
}

function placeOf(value: unknown): Place | null {
  if (value === null) return null;
  const { page, line, from, to, box, cell } = members(value);
  const place: Place = { page: pageOf(page) };
  if (line !== undefined) place.line = whole(line, 1);
  if (from !== undefined) place.from = whole(from, 0);
  if (to !== undefined) place.to = whole(to, 0);
  if (box !== undefined) place.box = boxOf(box);
  if (cell !== undefined) {
    const { table, row, column } = members(cell);
    place.cell = { table: whole(table, 1), row: whole(row, 0), column: whole(column, 0) };
  }
  return place;
}

function noticeOf(value: unknown): DocNotice {
  const { code, page, count } = members(value);
  const notice: DocNotice = { code: oneOf(code, NOTICES) };
  if (page !== undefined) notice.page = pageOf(page);
  if (count !== undefined) notice.count = whole(count, 0);
  return notice;
}

function checkedDocument(value: unknown, goesOn: boolean): ReadDocument {
  const from = members(value);
  const chars = sum(FIGURES.maxChars);
  const nameChars = sum(FIGURES.maxChars);
  const cells = sum(FIGURES.maxCells);
  const items = sum(FIGURES.maxItems);
  const attached = sum(FIGURES.maxUnpackedBytes);
  const counted = (one: unknown, count: (more: number) => void): string => {
    const kept = text(one);
    count(kept.length);
    return kept;
  };

  const format = oneOf(from.format, FORMATS);
  // Only a PDF is read in several calls.
  if (goesOn && format !== 'pdf') unfit();

  let lastPage = 0;
  const pages = each(from.pages, (one, index): DocPage => {
    const { page: given, kind, width, height } = members(one);
    const page = pageOf(given);
    if (index === 0 ? !goesOn && page !== 1 : page !== lastPage + 1) unfit();
    lastPage = page;
    return {
      page,
      kind: oneOf(kind, KINDS),
      width: number(width, 0, FIGURES.maxUnpackedBytes),
      height: number(height, 0, FIGURES.maxUnpackedBytes),
    };
  });
  if (format === 'pdf' && pages.length > FIGURES.pagesPerCall) unfit();

  let lastLine = 0;
  const lines = each(from.lines, (one): DocLine => {
    items(1);
    const { line: given, page, text: said, box, role, maybeHidden } = members(one);
    // In their order, and none twice.
    lastLine = whole(given, lastLine + 1);
    const line: DocLine = {
      line: lastLine,
      page: pageOf(page),
      text: counted(said, chars),
      role: oneOf(role, ROLES),
    };
    if (box !== undefined) line.box = boxOf(box);
    if (maybeHidden !== undefined) line.maybeHidden = maybeHidden === true || unfit();
    return line;
  });

  const numbers = new Set<number>();
  const tables = each(from.tables, (one): FoundTable => {
    const { number: given, continues, table, places, page } = members(one);
    const { name, columns: names, rows } = members(table);
    const found = whole(given, 1);
    if (numbers.has(found) || (continues !== undefined && continues !== true)) unfit();
    numbers.add(found);
    const columns = each(names, (column) => counted(column, nameChars));
    const width = whole(columns.length, 1, FIGURES.maxColumns);
    items(width);
    const row = <T>(of: unknown, check: (cell: unknown) => T): T[] => {
      const kept = each(of, check);
      return kept.length === width ? kept : unfit();
    };
    const out: FoundTable = {
      number: found,
      ...(continues === true && { continues }),
      table: {
        name: counted(name, nameChars),
        columns,
        rows: each(rows, (cellsOf) => {
          cells(width);
          return row(cellsOf, (cell) => (cell === null ? null : counted(cell, chars)));
        }),
      },
      places: each(places, (placesIn) => row(placesIn, placeOf)),
      page: pageOf(page),
    };
    return out.places.length === out.table.rows.length ? out : unfit();
  });

  const attachments = each(from.attachments, (one): DocAttachment => {
    items(1);
    const { name, mediaType, bytes } = members(one);
    if (!(bytes instanceof Uint8Array)) return unfit();
    attached(bytes.length);
    return { name: text(name), mediaType: text(mediaType), bytes };
  });

  const notices = each(from.notices, noticeOf);
  if (notices.length > FIGURES.maxItems) unfit();
  return { format, pages, lines, tables, attachments, notices };
}

/** Kept by the server and given back for the same file only: plain JSON within its limit. */
function checkedResume(value: unknown): DocResume | null {
  if (value === null) return null;
  const json = JSON.stringify(members(value));
  if (Buffer.byteLength(json) > RESUME_MAX_BYTES) unfit();
  const resume = members(JSON.parse(json));
  return resume.v === 1 ? { ...resume, v: 1 } : unfit();
}

/** `goesOn`: the call gave a `resume`. Throws when the answer does not fit. */
function checked(answer: unknown, goesOn: boolean): ReaderAnswer {
  const { ok, code, document: read, resume: next } = members(answer);
  if (ok === false) return { ok, code: oneOf(code, ERRORS) };
  if (ok !== true) return unfit();
  const document = checkedDocument(read, goesOn);
  const resume = checkedResume(next);
  // Nothing read and more to read: the caller would come again for ever.
  if (resume && (document.format !== 'pdf' || document.pages.length === 0)) unfit();
  return { ok, document, resume };
}
