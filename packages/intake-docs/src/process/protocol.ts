// What the parent's side and the reading process say to each other (docs/design/part-40-documents.md
// 10.1, "Its own process").
//
// The process says `ready` once. To each job it answers, in this order:
//   read:  `format`; for a PDF `page` with `page: null` when the document is open; then `part`s and
//          `attachment`s, and `page` when a page is finished; at the end `done` or `failed`.
//   draw:  `picture`, then `done`; or `failed`. With `cut` in the job: `drawn`, the size of the page,
//          then a `cut` for each picture of the plan (pictures/plan.ts), numbered from 1, then
//          `hidden`, whether the page as drawn shows hidden text, and `done`.
// A PDF's `page` says where to go on from. A format without pages may give its one page with
// `next: null`; that starts no clock again. What a page gave counts when its `page` has come.
//
// The parent believes nothing of an answer: `MessageReader` builds every value anew from the
// members it knows and refuses a wrong shape.
import type { DocLimits } from '../limits.ts';
import type { PlaceToCut } from '../pictures/plan.ts';
import type { Cell } from '../table.ts';
import type {
  Box,
  Cut,
  DocAttachment,
  DocErrorCode,
  DocFormat,
  DocLine,
  DocNotice,
  DocNoticeCode,
  DocPage,
  DrawnCuts,
  FoundTable,
  PageImage,
  Place,
  Turn,
} from '../types.ts';
import type { Frame } from './frames.ts';

/** Bytes of all frames of one process's answer to one job. */
export const MAX_ANSWER = 134_217_728;
/** Cells of the found tables of a document, over all its calls. The rest is left out (`text_cut`). */
export const MAX_CELLS = 500_000;
/** Lines, attachments and column names of a call, together. The rest is left out (`text_cut`). */
export const MAX_ITEMS = 500_000;
/** Cells and lines of one `part`. */
export const PART_CELLS = 5_000;
/** Columns of a found table. A reader gives a wider one as lines. */
export const MAX_COLUMNS = 500;
/** Bytes, as JSON, of what a reader keeps for going on (`Next.rest`); a `resume` has 16 kB. */
export const MAX_REST = 16_000;
const MAX_RESUME = 16_384;
/** Characters of a `detail`, which names a case and holds nothing of a document. */
export const MAX_DETAIL = 200;

// ---------- jobs ----------

export interface ReadInput {
  bytes: Uint8Array;
  hint?: 'text' | 'html' | 'eml';
  resume?: unknown;
}
export interface DrawInput {
  bytes: Uint8Array;
  page: number;
  width?: number;
  turn?: Turn;
}
/** Asks for the pictures of a page in the place of the page. */
export interface CutInput extends DrawInput {
  cut: Cut;
  places?: PlaceToCut[];
}
export type ReadJob = { task: 'read'; input: ReadInput };
export type DrawJob = { task: 'draw'; input: DrawInput };
export type CutJob = { task: 'draw'; input: CutInput };

/** What the tasks get. `pagesPerCall` of the limits is what is left of the call. */
export interface ReadTaskInput {
  bytes: Uint8Array;
  hint?: 'text' | 'html' | 'eml';
  resume: ReadState | null;
  limits: DocLimits;
}
export interface DrawTaskInput extends DrawInput, Partial<Pick<CutInput, 'cut' | 'places'>> {
  limits: DocLimits;
  /** When the job was there, by the clock of the process (`performance.now`). */
  since: number;
}

// ---------- going on ----------

/** Where a PDF goes on, as its reader says it. */
export interface Next {
  /** The page to read next; one more than `pages` when none is left. */
  page: number;
  /** Pages of the document. */
  pages: number;
  /** The reader's own: numbers, an open table, rows waiting. When it is there although no page is
   * left, the document is not finished: a process gets it once more and gives what waits in it. */
  rest?: unknown;
}

/** The `resume` of a result, and what a new process of the same call goes on from. */
export type ReadState = {
  v: 1;
  page: number;
  pages: number;
  /** Pages ended for time or memory, or that crashed the process, in all calls so far. */
  ended: number;
  /** Cells given so far. */
  cells: number;
  /** Something was left out for `MAX_CELLS` or `MAX_ITEMS`: so is everything after it. */
  cut?: true;
  /** The page before `page` was not read: a table that was open ends there. */
  broken?: true;
  rest?: unknown;
};

// ---------- what the process says ----------

/** What a reader gives at once, of any size: `partMessages` cuts it. */
export interface ReadPart {
  lines?: DocLine[];
  tables?: FoundTable[];
  notices?: DocNotice[];
}
/** The page that was drawn. */
export type DrawnPage = Omit<PageImage, 'jpeg'>;
/** One picture cut out of it. */
export interface CutPicture {
  /** From 1. */
  number: number;
  width: number;
  height: number;
  jpeg: Uint8Array;
}
/** Whether the drawing shows text that a person may not see. */
export type HiddenText = DrawnCuts['hiddenText'];
export type Message =
  | { type: 'ready' }
  | { type: 'format'; format: DocFormat }
  | { type: 'part'; lines: DocLine[]; tables: FoundTable[]; notices: DocNotice[] }
  | { type: 'attachment'; attachment: DocAttachment }
  | { type: 'page'; page: DocPage | null; next: Next | null }
  | { type: 'picture'; image: PageImage }
  | { type: 'drawn'; drawn: DrawnPage }
  | { type: 'cut'; picture: CutPicture }
  | { type: 'hidden'; hiddenText: HiddenText }
  | { type: 'done' }
  | { type: 'failed'; code: DocErrorCode; detail?: string };

/** The process said something that is no answer. */
export class ProtocolError extends Error {}

// A text too long for its part goes ahead of it, in `text` messages; in the part stands a number,
// its place among the texts sent since the last part.
type WireCell = Cell | number;
type WireTable = Omit<FoundTable, 'table'> & {
  table: { name: WireCell; columns: WireCell[]; rows: WireCell[][] };
};
type WirePart = {
  type: 'part';
  lines: (Omit<DocLine, 'text'> & { text: WireCell })[];
  tables: WireTable[];
  notices: DocNotice[];
};
export type WireMessage = { type: 'text'; text: string; end: boolean } | WirePart;

// The most bytes a value can take as JSON, so that a part never has to be measured: six for a
// character, 400 for a place with every member.
const PART_COST = 1_000_000;
const PLACE_COST = 400;
const LONG = 50_000;
const SHORT = 100;
const TEXT_PIECE = 150_000;

const costOf = (text: Cell, long: number): number =>
  text === null ? 5 : text.length > long ? 10 : 6 * text.length + 3;
const costOfAll = (texts: Cell[], long: number): number =>
  texts.reduce((sum, text) => sum + costOf(text, long), 0);

/** `part` as messages, each inside the size of a frame and of `PART_CELLS`. */
export function* partMessages(part: ReadPart): Generator<WireMessage, void> {
  let open: WirePart = { type: 'part', lines: [], tables: [], notices: [] };
  let cells = 0;
  let cost = 0;
  let ahead = 0;
  const fits = (moreCells: number, moreCost: number): boolean =>
    cells + moreCells <= PART_CELLS && cost + moreCost <= PART_COST;
  function* flush(): Generator<WireMessage, void> {
    if (cells + cost === 0) return;
    yield open;
    open = { type: 'part', lines: [], tables: [], notices: [] };
    cells = cost = ahead = 0;
  }
  function* text(value: Cell, long: number): Generator<WireMessage, WireCell> {
    if (value === null || value.length <= long) return value;
    for (let at = 0; at < value.length; at += TEXT_PIECE) {
      const end = at + TEXT_PIECE >= value.length;
      yield { type: 'text', text: value.slice(at, at + TEXT_PIECE), end };
    }
    return ahead++;
  }
  function* texts(values: Cell[], long: number): Generator<WireMessage, WireCell[]> {
    const out: WireCell[] = [];
    for (const value of values) out.push(yield* text(value, long));
    return out;
  }

  for (const line of part.lines ?? []) {
    const needs = costOf(line.text, LONG) + PLACE_COST;
    if (!fits(1, needs)) yield* flush();
    cells++;
    cost += needs;
    open.lines.push({ ...line, text: yield* text(line.text, LONG) });
  }

  for (const found of part.tables ?? []) {
    const { name, columns, rows } = found.table;
    if (columns.length === 0 || columns.length > MAX_COLUMNS) {
      throw new RangeError(`a table has 1 to ${MAX_COLUMNS} columns`);
    }
    const headCost = costOf(name, SHORT) + costOfAll(columns, SHORT) + PLACE_COST;
    let into: WireTable | null = null;
    let first = true;
    for (let i = 0; i < Math.max(1, rows.length); i++) {
      const row = rows[i];
      const places = found.places[i] ?? [];
      let long = LONG;
      let needs = 0;
      if (row) {
        const placeCost = places.length * PLACE_COST;
        needs = costOfAll(row, LONG) + placeCost;
        if (headCost + needs > PART_COST) {
          long = SHORT;
          needs = costOfAll(row, SHORT) + placeCost;
        }
      }
      if (into === null || !fits(columns.length, needs)) {
        if (!fits(columns.length, headCost + needs)) yield* flush();
        cost += headCost;
        into = {
          number: found.number,
          ...((!first || found.continues) && { continues: true as const }),
          table: {
            name: yield* text(name, SHORT),
            columns: yield* texts(columns, SHORT),
            rows: [],
          },
          places: [],
          page: found.page,
        };
        open.tables.push(into);
        first = false;
      }
      if (!row) continue;
      cells += columns.length;
      cost += needs;
      into.table.rows.push(yield* texts(row, long));
      into.places.push(places);
    }
  }

  for (const notice of part.notices ?? []) {
    const needs = costOf(notice.detail ?? null, Infinity) + PLACE_COST;
    if (!fits(1, needs)) yield* flush();
    cells++;
    cost += needs;
    open.notices.push(notice);
  }
  yield* flush();
}

// ---------- the shape of what came ----------

const FORMATS: readonly DocFormat[] = ['pdf', 'docx', 'eml', 'html', 'text', 'image'];
const ERRORS: readonly DocErrorCode[] = [
  'too_large',
  'unknown_format',
  'heic',
  'encrypted',
  'corrupt',
  'empty',
  'unpacked_too_large',
  'too_many_pages',
  'picture_too_large',
  'time',
];
const NOTICES: readonly DocNoticeCode[] = [
  'hidden_text',
  'hidden_unsure',
  'bodies_differ',
  'pictures_skipped',
  'attachment_skipped',
  'table_uncertain',
  'header_renamed',
  'merged_cells',
  'encoding_guessed',
  'text_cut',
  'page_unread',
];
const ROLES: readonly DocLine['role'][] = ['text', 'heading', 'item'];
const KINDS: readonly DocPage['kind'][] = ['text', 'picture', 'empty'];
const TURNS: readonly Turn[] = [0, 90, 180, 270];
const HIDDEN_TEXT: readonly HiddenText[] = ['none', 'some', 'unknown'];

type Members = Record<string, unknown>;

function wrong(what: string): never {
  throw new ProtocolError(`the reading process gave a wrong ${what}`);
}
function members(value: unknown, what: string): Members {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) wrong(what);
  return value as Members;
}
function list(value: unknown, what: string): unknown[] {
  return Array.isArray(value) ? value : wrong(what);
}
function text(value: unknown, what: string): string {
  return typeof value === 'string' ? value : wrong(what);
}
/** A whole number of at least `least`. */
function whole(value: unknown, least: number, what: string): number {
  return Number.isSafeInteger(value) && (value as number) >= least
    ? (value as number)
    : wrong(what);
}
function size(value: unknown, what: string): number {
  return Number.isFinite(value) && (value as number) >= 0 ? (value as number) : wrong(what);
}
function oneOf<T>(value: unknown, all: readonly T[], what: string): T {
  return all.includes(value as T) ? (value as T) : wrong(what);
}

function box(value: unknown): Box {
  const { x0, y0, x1, y1 } = members(value, 'box') as unknown as Box;
  for (const n of [x0, y0, x1, y1]) if (!Number.isFinite(n) || n < 0 || n > 1) wrong('box');
  return x0 <= x1 && y0 <= y1 ? { x0, y0, x1, y1 } : wrong('box');
}

function place(value: unknown): Place | null {
  if (value === null) return null;
  const from = members(value, 'place');
  const out: Place = { page: whole(from.page, 1, 'place') };
  if (from.line !== undefined) out.line = whole(from.line, 1, 'place');
  if (from.from !== undefined) out.from = whole(from.from, 0, 'place');
  if (from.to !== undefined) out.to = whole(from.to, 0, 'place');
  if (from.box !== undefined) out.box = box(from.box);
  if (from.cell !== undefined) {
    const cell = members(from.cell, 'place');
    out.cell = {
      table: whole(cell.table, 1, 'place'),
      row: whole(cell.row, 0, 'place'),
      column: whole(cell.column, 0, 'place'),
    };
  }
  return out;
}

function notice(value: unknown): DocNotice {
  const from = members(value, 'notice');
  const out: DocNotice = { code: oneOf(from.code, NOTICES, 'notice') };
  if (from.page !== undefined) out.page = whole(from.page, 1, 'notice');
  if (from.count !== undefined) out.count = whole(from.count, 0, 'notice');
  if (from.detail !== undefined) out.detail = text(from.detail, 'notice').slice(0, MAX_DETAIL);
  return out;
}

const bytesOf = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value) ?? '').length;

/** `Next`, also inside a state: `page` is at most one past the last. */
function next(value: unknown): Next {
  const from = members(value, 'state');
  const pages = whole(from.pages, 1, 'state');
  const page = whole(from.page, 1, 'state');
  if (page > pages + 1) wrong('state');
  if (from.rest === undefined) return { page, pages };
  if (bytesOf(from.rest) > MAX_REST) wrong('state');
  return { page, pages, rest: from.rest };
}

/** A `resume` a caller gave back, as a state; null when it is none of this package's. */
export function readState(value: unknown): ReadState | null {
  try {
    const from = members(value, 'state');
    if (from.v !== 1 || bytesOf(value) > MAX_RESUME) return null;
    for (const mark of [from.cut, from.broken])
      if (mark !== undefined && mark !== true) return null;
    return {
      v: 1,
      ...next(from),
      ended: whole(from.ended, 0, 'state'),
      cells: whole(from.cells, 0, 'state'),
      ...(from.cut === true && { cut: true as const }),
      ...(from.broken === true && { broken: true as const }),
    };
  } catch {
    return null; // also a value that is no JSON (a circle, a bigint)
  }
}

/** The messages that may have bytes behind their head. */
const WITH_BYTES: readonly unknown[] = ['attachment', 'picture', 'cut'];

function drawnPage(head: Members): DrawnPage {
  return {
    width: whole(head.width, 1, 'picture'),
    height: whole(head.height, 1, 'picture'),
    page: whole(head.page, 1, 'picture'),
    turn: oneOf(head.turn, TURNS, 'picture'),
  };
}

/** Turns frames into messages. It keeps the long texts between them. */
export class MessageReader {
  /** Undefined for one that was taken. */
  #texts: (string | undefined)[] = [];
  #open: string | null = null;

  /** Null for a frame that only carries a piece of a text. Throws a `ProtocolError`. */
  read(frame: Frame): Message | null {
    const head = members(frame.head, 'message');
    if (frame.bytes.length > 0 && !WITH_BYTES.includes(head.type)) wrong('message');
    if (head.type === 'text') {
      if (typeof head.end !== 'boolean') wrong('text');
      this.#open = (this.#open ?? '') + text(head.text, 'text');
      if (head.end) {
        this.#texts.push(this.#open);
        this.#open = null;
      }
      return null;
    }
    if (this.#open !== null) wrong('text');
    if (head.type === 'part') {
      const part = this.#part(head);
      this.#texts = [];
      return part;
    }
    if (this.#texts.length > 0) wrong('text');
    switch (head.type) {
      case 'ready':
      case 'done':
        return { type: head.type };
      case 'format':
        return { type: 'format', format: oneOf(head.format, FORMATS, 'format') };
      case 'attachment':
        return {
          type: 'attachment',
          attachment: {
            name: text(head.name, 'attachment'),
            mediaType: text(head.mediaType, 'attachment'),
            bytes: frame.bytes,
          },
        };
      case 'page':
        return {
          type: 'page',
          page: head.page === null ? null : this.#page(head.page),
          next: head.next === null ? null : next(head.next),
        };
      case 'picture':
        if (frame.bytes.length === 0) wrong('picture');
        return { type: 'picture', image: { ...drawnPage(head), jpeg: frame.bytes } };
      case 'drawn':
        return { type: 'drawn', drawn: drawnPage(head) };
      case 'cut':
        return {
          type: 'cut',
          picture: {
            number: whole(head.number, 1, 'picture'),
            width: whole(head.width, 1, 'picture'),
            height: whole(head.height, 1, 'picture'),
            jpeg: frame.bytes,
          },
        };
      case 'hidden':
        return { type: 'hidden', hiddenText: oneOf(head.hiddenText, HIDDEN_TEXT, 'hidden text') };
      case 'failed': {
        const code = oneOf(head.code, ERRORS, 'error');
        if (head.detail === undefined) return { type: 'failed', code };
        return { type: 'failed', code, detail: text(head.detail, 'error') };
      }
      default:
        return wrong('message');
    }
  }

  #page(value: unknown): DocPage {
    const from = members(value, 'page');
    return {
      page: whole(from.page, 1, 'page'),
      kind: oneOf(from.kind, KINDS, 'page'),
      width: size(from.width, 'page'),
      height: size(from.height, 'page'),
    };
  }

  #part(head: Members): Message {
    const lines = list(head.lines, 'part').map((value): DocLine => {
      const from = members(value, 'line');
      const line: DocLine = {
        line: whole(from.line, 1, 'line'),
        page: whole(from.page, 1, 'line'),
        text: this.#text(from.text, 'line'),
        role: oneOf(from.role, ROLES, 'line'),
      };
      if (from.box !== undefined) line.box = box(from.box);
      if (from.maybeHidden !== undefined) {
        line.maybeHidden = from.maybeHidden === true ? true : wrong('line');
      }
      return line;
    });
    let cells = lines.length;
    const tables = list(head.tables, 'part').map((value): FoundTable => {
      const from = members(value, 'table');
      const table = members(from.table, 'table');
      const columns = list(table.columns, 'table').map((name) => this.#text(name, 'table'));
      if (columns.length === 0 || columns.length > MAX_COLUMNS) wrong('table');
      const rowsIn = list(table.rows, 'table');
      const placesIn = list(from.places, 'table');
      if (rowsIn.length !== placesIn.length) wrong('table');
      cells += rowsIn.length * columns.length;
      if (cells > PART_CELLS) wrong('part');
      const row = (of: unknown): unknown[] => {
        const values = list(of, 'table');
        return values.length === columns.length ? values : wrong('table');
      };
      if (from.continues !== undefined && from.continues !== true) wrong('table');
      return {
        number: whole(from.number, 1, 'table'),
        ...(from.continues && { continues: true as const }),
        table: {
          name: this.#text(table.name, 'table'),
          columns,
          rows: rowsIn.map((r) => row(r).map((c) => (c === null ? null : this.#text(c, 'cell')))),
        },
        places: placesIn.map((r) => row(r).map(place)),
        page: whole(from.page, 1, 'table'),
      };
    });
    if (cells > PART_CELLS) wrong('part');
    return { type: 'part', lines, tables, notices: list(head.notices, 'part').map(notice) };
  }

  #text(value: unknown, what: string): string {
    if (typeof value !== 'number') return text(value, what);
    // Once each: a million cells of one long text would be far more than the answer has bytes.
    const long = this.#texts[value] ?? wrong(what);
    this.#texts[value] = undefined;
    return long;
  }
}
