// What the parts of the reading of tables out of documents share (TIMPU2): the pieces a document is
// asked in, the answers, the state kept between turns and the limits. Types of `@erp/intake-docs`
// only: that package loads pdf.js and a canvas, and the server must not.
import type { SourceBundle, SourceTable } from '@erp/intake';
import type { DocLine, FoundTable, Place, Turn } from '@erp/intake-docs';

export type { DocLine, FoundTable, Place, SourceBundle, SourceTable, Turn };

/** How the rows of a document stand on its pages. */
export type Layout = 'table' | 'list' | 'cards' | 'none';
/** A part of a page. */
export type Part = { page: number } & (
  | { kind: 'lines'; from: number; to: number } // line numbers, both included
  | { kind: 'band'; turn: Turn; y0: number; y1: number } // pictures: track TIMPU3
  | { kind: 'whole'; turn: Turn }
);
/** A part of a document asked in one turn. Its line numbers, also in its id, are the request's
 * (visible.ts), not the document's own. */
export type Piece = { id: string } & Part;
export type LinePiece = Extract<Piece, { kind: 'lines' }>;
/** A band of a drawn page: `y0` and `y1` are fractions of its height, drawn and turned. */
export type BandPiece = Extract<Piece, { kind: 'band' }>;
export type WholePiece = Extract<Piece, { kind: 'whole' }>;
export type PicturePiece = BandPiece | WholePiece;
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
  /** Of a row read from a band: its box in pixels of the page as drawn and turned. */
  at?: { x0: number; y0: number; x1: number; y1: number };
  /** Of a leading row of a band: the column that may be filled from headings, the first one of its
   * table, when its heading is not in the band. */
  above?: string[];
}
export type NoticeCode =
  | 'value_not_in_document'
  | 'row_shape'
  | 'lines_unused'
  | 'column_named_by_ai'
  | 'columns_over_limit'
  | 'pages_over_limit'
  | 'text_over_limit'
  | 'pieces_unread'
  | 'box_impossible'
  | 'cards_too_many'
  | 'pictures_not_sent'
  | 'pictures_held_back';
/** How often each notice happened. */
export type Notices = Partial<Record<NoticeCode, number>>;
/** What was left out of a page because perhaps no person sees it (visible.ts): amounts, no text. */
export interface HiddenPage {
  page: number;
  /** The lines left out, whole, and their characters without white space. */
  lines: number;
  characters: number;
  /** The characters that the notice `hidden_unsure` counts: less, where only a part of a line is
   * perhaps hidden. 0 without the notice. */
  unsure: number;
  /** The reader's own words in that notice. */
  detail?: string;
  /** A picture page that was not sent: its drawing shows text that a person may not see (`some`), or
   * nobody could say that it does not (`unknown`). */
  held?: 'some' | 'unknown';
}
/** The same in every run, but for the picture pages held back so far. */
export interface HiddenText {
  /** Only asked pages with an omitted line, the notice or a picture held back, ascending. */
  pages: HiddenPage[];
  /** The plain and the HTML body of the e-mail do not say the same (`bodies_differ`). */
  bodiesDiffer?: true;
}
/** What is known of a picture page between runs (picture-loop.ts). Its turn stands in `turns`. */
export interface PicturePage {
  /** Rows read from it. */
  rows: number;
  /** Drawings asked for since the last turn that had a picture of it. */
  draws: number;
  /** Looks that failed. */
  lookTries: number;
  /** From its own look; not there when that saw only a part of a tall page and no entry in it. */
  layout?: Layout;
  looked?: true;
  /** How wide it is drawn at its turn, and how high it then was: strips are parts of that height. */
  width?: number;
  height?: number;
  /** Its pieces were made. */
  planned?: true;
  /** Not sent, and never drawn again in this reading. */
  held?: 'some' | 'unknown';
  /** Nothing more is asked of it: it stands in `unread`. */
  out?: true;
}
/** Plain JSON, at most `LIMITS.stateBytes`. Every line number in it (`done`, `open`, `unread`) is a
 * request's number (visible.ts): only this folder reads them. What is still to ask of text and of
 * pictures stands in two lists, `open` and `openPictures`, and both count alike. */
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
  /** By page; only there once a picture page was begun. */
  pictures?: Record<number, PicturePage>;
  /** The pieces of pictures still to ask; only there once a picture page was planned. */
  openPictures?: { piece: PicturePiece; tries: number }[];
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
  /** Lines of the asked pages that perhaps no person sees: not sent, and in no other figure. */
  hiddenLines: number;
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
  bandRows: 896, // pixel rows of a band of a drawn page (pictures.ts)
  bandOverlapRows: 84, // rows of the band before that are in a band again
  smallestBandRows: 280, // a band is not split into halves of fewer rows
  drawnWidth: 1_344, // pixels a page is drawn wide
  narrowestWidth: 800, // a page that only fits narrower than this cannot be read
  drawnPixels: 12_000_000, // the most pixels of a drawn page, as the reader's
  tallPage: 2.5, // a page higher than this times its width is too small as one whole picture
  cardsPerPicture: 12, // business cards on one picture
  stripsPerDraw: 20, // strips asked of one drawing
  drawTries: 3, // tries of a page that did not get drawn
  drawMs: 5_000, // time one drawing may take
} as const;
export type Limits = { readonly [K in keyof typeof LIMITS]: number };
