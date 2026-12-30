// The shapes of docs/design/part-40-documents.md 10.1. Later steps add the functions.
import type { SourceTable } from './table.ts';

export type DocFormat = 'pdf' | 'docx' | 'eml' | 'html' | 'text' | 'image';
/** Fractions of the page, 0 to 1, from the top left corner of the upright page. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** `line`: 1 to n through the document. `from`/`to`: characters in it. `cell`: of a real table. */
export interface Place {
  page: number;
  line?: number;
  from?: number;
  to?: number;
  box?: Box;
  cell?: { table: number; row: number; column: number };
}
export interface DocLine {
  line: number;
  page: number;
  text: string;
  box?: Box;
  role: 'text' | 'heading' | 'item'; // only lines outside found tables
  /** Perhaps no person sees it, or a part of it (`hidden_unsure`). Absent otherwise. */
  maybeHidden?: true;
}
/** `number`: 1 to n through the document. `continues`: more rows of the table of that number. */
export interface FoundTable {
  number: number;
  continues?: true;
  table: SourceTable;
  places: (Place | null)[][];
  page: number;
}
export interface DocPage {
  page: number;
  kind: 'text' | 'picture' | 'empty';
  width: number;
  height: number;
}
export interface DocAttachment {
  name: string;
  mediaType: string;
  bytes: Uint8Array;
}
export interface ReadDocument {
  format: DocFormat;
  pages: DocPage[];
  lines: DocLine[];
  tables: FoundTable[];
  attachments: DocAttachment[];
  notices: DocNotice[];
}
/** Opaque to callers, plain JSON, at most 16 kB; null when the document is read to its end. */
export type DocResume = { v: 1; [key: string]: unknown };
export type DocResult =
  | { ok: true; document: ReadDocument; resume: DocResume | null }
  | { ok: false; code: DocErrorCode; detail?: string };
export type DocErrorCode =
  | 'too_large'
  | 'unknown_format'
  | 'heic'
  | 'encrypted'
  | 'corrupt'
  | 'empty'
  | 'unpacked_too_large'
  | 'too_many_pages'
  | 'picture_too_large'
  | 'time';
export type DocNoticeCode =
  | 'hidden_text'
  | 'hidden_unsure'
  | 'bodies_differ'
  | 'pictures_skipped'
  | 'attachment_skipped'
  | 'table_uncertain'
  | 'header_renamed'
  | 'merged_cells'
  | 'encoding_guessed'
  | 'text_cut'
  | 'page_unread';
export interface DocNotice {
  code: DocNoticeCode;
  page?: number;
  count?: number;
  detail?: string;
}

export type Turn = 0 | 90 | 180 | 270;
export interface PageImage {
  width: number;
  height: number;
  page: number;
  turn: Turn;
  jpeg: Uint8Array;
}
export interface Band {
  id: string;
  page: number;
  turn: Turn;
  jpeg: Uint8Array;
  width: number;
  height: number;
  toPage(box: Box): Box; // band fractions to page fractions
}
/** Which pieces of a drawn page are wanted: none, the page from top to bottom in pieces that overlap,
 * all of it in one, or strips. A strip is over the whole width; `from` and `share` are fractions of
 * the height of the page as it was turned. 1 to 20 strips. */
export type Cut = 'none' | 'bands' | 'whole' | { strips: { from: number; share: number }[] };
export interface DrawnCuts {
  page: number;
  turn: Turn;
  /** Of the drawn page, in pixels. */
  width: number;
  height: number;
  /** From top to bottom, or as the strips were asked for. */
  pieces: Band[];
  /** One for each place, in their order. */
  places: { jpeg: Uint8Array; width: number; height: number }[];
  /** Whether the drawing shows text that a person may not see (Q40.715): `some` when the page drawn
   * without all of it looks different in any pixel, `unknown` when that could not be told or not in
   * time. Whoever sends a picture to a model treats all but `none` as "hold back".
   *
   * It is about text objects of a PDF only, and by the limits of D8: text just over them, such as
   * letters 2 points high or a little darker than near-white, counts as seen. Faint writing inside of
   * a scanned picture, or drawn as lines, is not found. And it never makes a document safe: a reading
   * process that was taken over by a file can say `none`. */
  hiddenText: 'none' | 'some' | 'unknown';
}

// The runner of the reading process. Whoever calls the package brings one: `processRunner` of
// `@erp/intake-docs/process` on a server.

/**
 * Starts `entry`, a TypeScript file, with plain Node in a process of its own.
 * The process reads bytes a stranger made, so a runner sees to it that it
 * - reads only the package's own files and the packages it depends on, and writes nothing;
 * - starts no process and no worker, and refuses `eval` and `new Function`;
 * - has an empty environment;
 * - has a heap limit under `maxMemory`, and is ended with the reason `memory` when it reaches that
 *   limit, or a mark a little under `maxMemory` in resident memory (typed arrays are outside the
 *   heap). It passes the mark, and `maxMemory` too, while a busy caller does not look: about 4 MB
 *   for each millisecond;
 * - is gone when the caller ends. When the caller is killed, a busy process ends itself a second
 *   after `maxPageMs`; one inside a call to native code may stay until that comes back.
 * What keeps it from the network and what does not, and what its native code (the canvas) could
 * still do with files, is told in process/host.ts.
 * Its standard input and output are `send` and `onData`; its standard error is read and thrown
 * away. `start` throws when there is no process to be had; that error reaches the caller.
 */
export interface ReaderRunner {
  start(input: { entry: URL; maxMemory: number }): ReaderProcess;
}
export interface ReaderProcess {
  send(bytes: Uint8Array): Promise<void>; // settles when taken over
  onData(listener: (bytes: Uint8Array) => void): void; // the output as it comes, in any pieces
  pause(): void;
  resume(): void; // of the output
  /** Once, always, and after the last `onData`; after `kill` also while the output is paused. */
  onEnd(listener: (end: { reason: 'ended' | 'memory' }) => void): void;
  kill(): void; // at once
}
