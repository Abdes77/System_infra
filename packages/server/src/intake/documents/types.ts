// What the parts of the reading of tables out of documents share (TIMPU2): the pieces a document is
// asked in, the answers, the state kept between turns and the limits. Types of `@erp/intake-docs`
// only: that package loads pdf.js and a canvas, and the server must not.
import type { SourceTable } from '@erp/intake';
import type { DocLine, FoundTable, Place, Turn } from '@erp/intake-docs';

export type { DocLine, FoundTable, Place, SourceTable, Turn };

/** How the rows of a document stand on its pages. */
export type Layout = 'table' | 'list' | 'cards' | 'none';
/** A part of a document asked in one turn. */
export type Piece = { id: string; page: number } & (
  | { kind: 'lines'; from: number; to: number } // line numbers, both included
  | { kind: 'band'; turn: Turn; y0: number; y1: number } // pictures: track TIMPU3
  | { kind: 'whole'; turn: Turn }
);
export type LinePiece = Extract<Piece, { kind: 'lines' }>;
/** `over`: past a limit, never asked. */
export interface PiecePlan {
  pieces: LinePiece[];
  over: { piece: LinePiece; why: 'pages' | 'text' }[];
}
/** A table the opening turn found; ids are `t1`, `t2`, ... */
export interface ExtractTable {
  id: string;
  name: string;
  columns: string[];
}
/** Where each cell of a row stands, by column name. */
export type RowPlaces = Record<string, { place: Place; from: 'text' | 'picture'; unsure?: true }>;
export interface ExtractedRow {
  id: string;
  table: string;
  cells: Record<string, string>;
  places: RowPlaces;
}
export type NoticeCode =
  | 'value_not_in_document'
  | 'row_shape'
  | 'lines_unused'
  | 'column_named_by_ai'
  | 'columns_over_limit'
  | 'pages_over_limit'
  | 'text_over_limit'
  | 'pieces_unread';
/** How often each notice happened. */
export type Notices = Partial<Record<NoticeCode, number>>;
/** Plain JSON, at most `LIMITS.stateBytes`. */
export interface ExtractState {
  v: 1;
  tables: ExtractTable[];
  layout: Layout | null;
  turns: Record<number, Turn>;
  openingTries: number;
  done: string[];
  open: { piece: LinePiece; tries: number }[];
  unread: Piece[];
  budget: number;
  tokens: number;
  turnsUsed: number;
  rows: number;
  pagesCounted: number[];
  notices: Notices;
}
/** A line as the model sees it. `own` false: context. `sent` has the length of `text`. `apart`: the
 * line shown after it is not the next one of the document, so no value runs over from it. */
export interface ShownLine {
  line: number;
  page: number;
  role: DocLine['role'];
  text: string;
  sent: string;
  own: boolean;
  apart?: true;
}
export interface ExtractRequest {
  system: string;
  user: string;
  shown: ShownLine[];
}
export interface OpeningAnswer {
  tables: { name: string; columns: string[] }[];
  layout: Layout;
  turn: Turn;
}
export interface PieceAnswer {
  tables: {
    table: string;
    columns: string[];
    rows: { lines: number[]; cells: (string | null)[] }[];
  }[];
}
/** What of a document may be sent to the model. */
export type SendSetting = 'all' | 'text' | 'none';
/** Equal to SourceBundle of @erp/intake but for its kind; TIMPU2S08B removes it. */
export interface DocumentBundle {
  kind: 'document';
  tables: SourceTable[];
}
export interface Estimate {
  pages: number[];
  picturePages: number[];
  lines: number;
  characters: number;
  turns: number;
  tokensIn: number;
  tokensOut: number;
  tokens: number; // tokens = in + out
  minutes: number;
  over: number;
}

export const LIMITS = {
  pieceChars: 1_500, // characters of the lines of one piece
  pieceLines: 20, // lines of one piece
  smallestLines: 5, // a piece is not split into parts of fewer lines
  openingLines: 60, // lines the opening turn sees
  openingChars: 6_000, // characters the opening turn sees: 60 long lines would not fit a turn
  contextLineChars: 300, // characters of one context line
  contextBefore: 7, // context lines before a piece: a row has at most 8 lines
  contextAfter: 7, // context lines after a piece
  sideBySide: 4, // turns running at once
  turnMs: 15_000, // time one turn may take
  reserveMs: 1_000, // time kept back after the last turn
  minTurnMs: 10_000, // no turn starts with less time left
  outputTokens: 4_000, // the task's maxOutputTokens
  turnsPerDocument: 400, // stops endless halving
  charsPerDocument: 200_000, // characters given to the model, about 130 pieces
  pagesPerDocument: 50, // pages the model reads; the rest is noticed
  rowsPerDocument: 20_000, // beyond that it is an export, not a document
  columnsPerTable: 50, // columns of one table
  tables: 50, // tables of one document
  linesPerRow: 8, // lines one row may stand on
  nameChars: 80, // of the name of a table or column
  namesCharsInAll: 8_000, // all names together: they go with every request and stand in the state
  stateBytes: 256_000, // the state between runs, as JSON
  openingTries: 2, // the second on half of the lines
  triesAtSmallest: 2, // tries of a piece that cannot be split further
  budgetTimes: 2, // the token budget is this many times the estimate
} as const;
export type Limits = { readonly [K in keyof typeof LIMITS]: number };
