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

// The runner of the reading process. The package starts no process itself: whoever calls it
// brings a runner.

/** Starts `entry` in a process of its own. The package ships none (TIMPU1S01B writes here what a runner must do). */
export interface ReaderRunner {
  start(input: { entry: URL; maxMemory: number }): ReaderProcess;
}
export interface ReaderProcess {
  send(bytes: Uint8Array): Promise<void>; // settles when taken over
  onData(listener: (bytes: Uint8Array) => void): void; // the output as it comes, in any pieces
  pause(): void;
  resume(): void; // of the output
  onEnd(listener: (end: { reason: 'ended' | 'memory' }) => void): void; // once, always
  kill(): void; // at once
}
