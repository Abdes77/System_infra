// The source `google_sheets` (autobuild/SPEC.md Q40.247 to Q40.251): the tabs of the sheets a person
// links, each as a table of text cells. The connector (connectors/types/google.ts) makes the two reads
// of a sheet and google-sheets-cells.ts says what a header and a cell mean; here is the order they are
// read in, and what counts as the same table as before. A tab that changed meanwhile is said, never
// guessed: every later page asks the header and the last row handed on once more and compares them.
// No cursor holds the customer's own text, only ids, numbers, codes and hashes.
//
// The number of rows of a tab does not say where its content ends, so every row is asked for. After a
// page without a filled row the next one asks for twice as many: Google leaves blank rows out of an
// answer (from the notes, not checked against Google), so a long blank stretch costs little. More rows
// found than a page may have are not handed on: the next page begins after the last one that was. A
// stretch that fails is halved for the rest of the blank part, so it fails at most six times there.
//
// Known limits:
// - `objects` and `fields` are paged by the caller without a pace, and `Paged` has no `waitMs`; a 429
//   there is `rate_limited` and the same cursor can be asked again later.
// - A later page compares the header, the last row handed on and the number of rows. A row moved from
//   below that row to above it, while another above it goes and the number of rows stays (its cells
//   deleted and shifted up), is missing without a word. Only reading every row above again would show
//   it: Sheets gives no version of a tab.
import { createHash } from 'node:crypto';
import type { Json, JsonObject } from '@erp/config';
import type { Cell } from '@erp/intake';
import { z } from 'zod';
import { columnLetters, isTab, type SheetCell } from '../../connectors/types/google.ts';
import { cellOf } from './cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  type Paged,
  type PageQuery,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from './define.ts';
import {
  fullerRows,
  headerOf,
  headerText,
  knownZone,
  readLink,
  type SheetRow,
  sheetCell,
  sheetFields,
} from './google-sheets-cells.ts';

const MAX_LINKS = 20;
/** Tabs of one page of the objects, and the characters their ranges may have in an address. */
const MAX_TABS = 20;
const MAX_RANGE_CHARS = 6_000;
/** A header is in the first 20 rows. */
const HEADER_ROWS = 20;
const MAX_COLUMNS = SOURCE_LIMITS.columns;
/** Cells of one page of a tab: a cell takes up to about 180 bytes, an answer may have 4 MiB. */
const PAGE_CELLS = 20_000;
/**
 * The longest blank stretch asked for at once, in pages: 64,000 rows of a narrow tab, which is what
 * the connector lets through (`MAX_BLOCK_ROWS`). A power of 2, since it doubles from page to page.
 */
const MAX_STRETCH = 64;
/** The most rows `fields` asks at once, and the smaller sizes it tries after `too_large`. */
const FIELD_ROWS = [220, 50, 20, 5, 1] as const;
const MAX_ROW = 10_000_000;

// ---------- answers and failures ----------

type Failure = Extract<Outcome<never>, { ok: false }>;
const failed = (code: SourceErrorCode): Failure => ({ ok: false, code });
const good = <T>(value: T): Outcome<T> => ({ ok: true, value });

/**
 * A failure as the caller must read it: with a cursor, a 400 or 404 means that what the cursor
 * points at is gone.
 */
const failureOf = (answer: Extract<CallOutcome, { ok: false }>, used: boolean): Failure =>
  failed(used && (answer.status === 400 || answer.status === 404) ? 'cursor_expired' : answer.code);

interface Tab {
  id: number;
  title: string;
  type: string;
  rows: number;
  columns: number;
}

interface Spreadsheet {
  title: string;
  timeZone: string;
  tabs: Tab[];
}

interface Block {
  from: number;
  rows: SheetRow[];
}

interface CellsPage {
  id: number;
  rows: number;
  columns: number;
  blocks: Block[];
}

/** An answer of the connector, or `null` for an empty 204 or 304. */
type Answer<T> = Outcome<T | null>;

async function ask<T>(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  used: boolean,
): Promise<Answer<T>> {
  const answer = await ctx.call(operation, input);
  if (!answer.ok) return failureOf(answer, used);
  return good(answer.value.empty === true ? null : (answer.value as unknown as T));
}

/** Whether every tab has an id of its own; else the rows of one would be given as another's. */
const idsDiffer = (tabs: readonly Tab[]): boolean =>
  new Set(tabs.map((tab) => tab.id)).size === tabs.length;

async function askSpreadsheet(
  ctx: SourceContext,
  spreadsheet: string,
  used: boolean,
): Promise<Answer<Spreadsheet>> {
  const listed = await ask<Spreadsheet>(ctx, 'import_spreadsheet', { spreadsheet }, used);
  const alike = listed.ok && listed.value !== null && !idsDiffer(listed.value.tabs);
  return alike ? failed('bad_answer') : listed;
}

const askCells = (
  ctx: SourceContext,
  spreadsheet: string,
  tab: string,
  columns: number,
  rows: { from: number; to: number }[],
  used: boolean,
) => ask<CellsPage>(ctx, 'import_page', { spreadsheet, tab, columns, rows }, used);

/** The blocks of an answer are the ranges asked, each with no more rows than asked. */
function blocksAre(page: CellsPage, asked: readonly { from: number; to: number }[]): boolean {
  return (
    page.blocks.length === asked.length &&
    asked.every(({ from, to }, i) => {
      const block = page.blocks[i] as Block;
      // The number of rows is looked at before the rows are.
      return block.from === from && block.rows.length <= to - from + 1;
    })
  );
}

// ---------- links ----------

interface Link {
  /** Place in the list the person gave, from 0. */
  place: number;
  /** `null` for text that is not a link. */
  id: string | null;
}

/** The links in order, the same id counted once. */
function linksOf(params: PageQuery['params']): Link[] {
  const given: unknown = params.spreadsheets;
  const seen = new Set<string>();
  const links: Link[] = [];
  (Array.isArray(given) ? given : []).forEach((text, place) => {
    const id = readLink(text as string);
    if (id !== null && seen.has(id)) return;
    if (id !== null) seen.add(id);
    links.push({ place, id });
  });
  return links;
}

const KEY = /^([A-Za-z0-9_-]{20,128}):(\d{1,10})$/;

/** The spreadsheet and tab of an object key, only among the links given. */
function tabKey(params: PageQuery['params'], object: string): { id: string; sheet: string } | null {
  const match = typeof object === 'string' ? KEY.exec(object) : null;
  if (match === null) return null;
  const [, id = '', sheet = ''] = match;
  const links = linksOf(params);
  return links.length <= MAX_LINKS && links.some((link) => link.id === id) ? { id, sheet } : null;
}

// ---------- cursors ----------

const HASH = z.string().regex(/^[0-9a-f]{32}$/);
const ROW = z.int().min(1).max(MAX_ROW);

const CODES = ['not_found', 'not_allowed', 'refused'] as const satisfies readonly SourceErrorCode[];
const objectsPlace = z.strictObject({
  /** Place of the link. */
  i: z.int().min(0).max(1_000_000),
  /** Place of the first tab. */
  t: z.int().min(0).max(1_000_000),
  /** Links that worked. */
  good: z.int().min(0).max(MAX_LINKS),
  /** The last failure. */
  last: z.enum(CODES).nullable(),
  /**
   * Hash of the tabs' ids, there only with a `t` above 0: tabs moved, added or removed between two
   * pages of one spreadsheet would else be left out, or given twice, without a word.
   */
  h: HASH.optional(),
});

/**
 * A search for the header: ask `k` rows from row `a`; `o` is the row kept, the first one with one
 * filled cell, and `a === o` says that row `a` is the header. `s` counts the filled rows passed since
 * `o`, for the notice about the rows above the header; it is left out while it is 0. `r` is the
 * number of rows the tab had: with fewer, the header may have moved up among the rows passed.
 */
const searchPlace = z
  .strictObject({
    v: z.literal(1),
    a: z.int().min(1).max(HEADER_ROWS),
    k: z.int().min(1).max(FIELD_ROWS[0]),
    o: z.int().min(1).max(HEADER_ROWS).nullable(),
    s: z.int().min(1).max(HEADER_ROWS).optional(),
    r: ROW.optional(),
  })
  .refine(({ a, o }) => o === null || o <= a);

const rowsPlace = z
  .strictObject({
    v: z.literal(1),
    /** Hash of the spreadsheet, the tab, its title and the time zone. */
    t: HASH,
    /** Header row, next row, last filled row handed on. */
    h: z.int().min(1).max(HEADER_ROWS),
    n: ROW,
    l: ROW,
    /** Hashes of that row and of the header. */
    w: HASH,
    k: HASH,
    /** Rows of the tab, and columns asked. */
    r: ROW,
    c: z.int().min(1).max(MAX_COLUMNS),
    /** Pages asked for at once, there only after a page without a filled row. */
    x: z.int().min(2).max(MAX_STRETCH).optional(),
    /** The most pages at once in this blank part, there only after a longer stretch failed in it. */
    m: z.int().min(1).max(MAX_STRETCH).optional(),
  })
  .refine(({ h, l, n, r }) => h <= l && l < n && n <= r)
  .refine(({ x = 1, m = MAX_STRETCH }) => x <= m);

type SearchPlace = z.infer<typeof searchPlace>;
type RowsPlace = z.infer<typeof rowsPlace>;

/** A cursor as it was written here; anything else is `cursor_expired`, without a request. */
function placeIn<T>(schema: z.ZodType<T>, cursor: string): Outcome<T> {
  try {
    const place = schema.safeParse(JSON.parse(cursor));
    if (place.success) return good(place.data);
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

const hashOf = (value: Json): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

// ---------- cells ----------

const isFilled = (cell: SheetCell | null | undefined): boolean =>
  cell !== null && cell !== undefined && ('e' in cell || cellOf(cell.v) !== null);

const filledRows = (rows: readonly SheetRow[]): number =>
  rows.filter((row) => row.some(isFilled)).length;

// ---------- the objects ----------

interface ObjectsPage extends Paged<SourceObject> {
  notices: SourceNotice[];
}

const tabsHash = (id: string, tabs: readonly Tab[]): string =>
  hashOf([id, ...tabs.map((tab) => tab.id)]);

/** How many characters the range of the first rows of a tab takes in an address. */
const rangeChars = (tab: Tab): number =>
  new URLSearchParams([
    [
      'ranges',
      `'${tab.title.replaceAll("'", "''")}'!A1:${columnLetters(Math.min(MAX_COLUMNS, tab.columns))}${HEADER_ROWS}`,
    ],
  ]).toString().length;

const isTable = (tab: Tab): boolean => tab.type === 'GRID' && tab.rows > 0 && tab.columns > 0;
/** A table whose name can stand in a range; one with a control character would refuse them all. */
const canAsk = (tab: Tab): boolean => isTable(tab) && isTab(tab.title);

/** The tabs of the page from place `from`: at least one, at most 20, no more than the address holds. */
function batchOf(tabs: readonly Tab[], from: number): Tab[] {
  const batch: Tab[] = [];
  let chars = 0;
  for (const tab of tabs.slice(from, from + MAX_TABS)) {
    // One more for the `&` between two of them.
    chars += canAsk(tab) ? rangeChars(tab) + 1 : 0;
    if (batch.length > 0 && chars > MAX_RANGE_CHARS) break;
    batch.push(tab);
  }
  return batch;
}

async function objects(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceObject>>> {
  const links = linksOf(q.params);
  if (links.length > MAX_LINKS) return failed('refused');
  let place: z.infer<typeof objectsPlace> = { i: 0, t: 0, good: 0, last: null };
  if (q.cursor !== null) {
    const read = placeIn(objectsPlace, q.cursor);
    if (!read.ok) return read;
    place = read.value;
  }
  const notices: SourceNotice[] = [];
  let { t, last } = place;
  let worked = place.good;
  let at = links.findIndex((link) => link.place >= place.i);
  if (at < 0) at = links.length;
  // Text that is no link says so and costs no request.
  for (; at < links.length && links[at]?.id === null; at += 1) {
    const { place: of } = links[at] as Link;
    notices.push({ code: 'link_not_valid', object: `link_${of + 1}`, count: 1 });
    last = 'refused';
    t = 0;
  }
  const link = links[at];
  const nextLink = links[at + 1];
  const onward = (i: number, rest: { t: number; h?: string } = { t: 0 }): string =>
    JSON.stringify({ i, ...rest, good: worked, last } satisfies typeof place);
  const page = (items: SourceObject[], cursor: string | null): Outcome<ObjectsPage> =>
    good({ items, cursor, notices });
  /** The end of the list without an item here: the last failure when no link worked. */
  const ended = () => (worked === 0 ? failed(last ?? 'refused') : page([], null));
  if (link === undefined || link.id === null) return ended();
  const id = link.id;

  /** A link that cannot be read is said, and the list goes on. */
  const skip = (code: string, failure: (typeof CODES)[number]) => {
    notices.push({ code, object: id, count: 1 });
    last = failure;
    t = 0;
    return nextLink === undefined ? ended() : page([], onward(nextLink.place));
  };
  const skipFor = (code: SourceErrorCode) => {
    if (code === 'not_found') return skip('sheet_not_found', code);
    if (code === 'not_allowed') return skip('sheet_not_allowed', code);
    return null;
  };

  const answer = await ctx.call('import_spreadsheet', { spreadsheet: id });
  if (!answer.ok) {
    // Only here does a 400 say what the file is.
    if (answer.status === 400) return skip('not_a_google_sheet', 'refused');
    return skipFor(answer.code) ?? failed(answer.code);
  }
  if (answer.value.empty === true) return failed('bad_answer');
  const sheet = answer.value as unknown as Spreadsheet;
  // Every spreadsheet has a tab: without one, the link would give nothing and say nothing.
  if (sheet.tabs.length === 0 || !idsDiffer(sheet.tabs)) return failed('bad_answer');
  const h = tabsHash(id, sheet.tabs);
  // Other tabs, or another order of them, than on the page before.
  if (t > 0 && (t >= sheet.tabs.length || place.h !== h)) return failed('cursor_expired');

  const batch = batchOf(sheet.tabs, t);
  const asked = batch.filter(canAsk);
  const filled = new Map<number, boolean>();
  let unchecked = false;
  if (asked.length > 0) {
    const tabs = asked.map((tab) => ({
      tab: tab.title,
      columns: Math.min(MAX_COLUMNS, tab.columns),
      to: Math.min(HEADER_ROWS, tab.rows),
    }));
    const heads = await ctx.call('import_heads', { spreadsheet: id, tabs });
    if (!heads.ok) {
      if (heads.code !== 'too_large') return skipFor(heads.code) ?? failed(heads.code);
      unchecked = true;
      notices.push({ code: 'tabs_not_checked', object: id, count: asked.length });
    } else {
      if (heads.value.empty === true) return failed('bad_answer');
      for (const head of heads.value.heads as unknown as { id: number; filled: boolean }[]) {
        filled.set(head.id, head.filled);
      }
      if (asked.some((tab) => !filled.has(tab.id))) return failed('bad_answer');
    }
  }
  if (t === 0) worked += 1;

  const items: SourceObject[] = [];
  for (const tab of batch) {
    const key = `${id}:${tab.id}`;
    if (!isTable(tab)) notices.push({ code: 'tab_not_a_table', object: key, count: 1 });
    else if (!canAsk(tab)) notices.push({ code: 'tab_name_not_read', object: key, count: 1 });
    else if (!unchecked && filled.get(tab.id) !== true) {
      notices.push({ code: 'tab_without_header', object: key, count: 1 });
    } else {
      items.push({
        key,
        label: `${sheet.title} – ${tab.title}`,
        idField: 'row_number',
        count: null,
        changes: 'full',
      });
    }
  }
  if (t + batch.length < sheet.tabs.length)
    return page(items, onward(link.place, { t: t + batch.length, h }));
  return page(items, nextLink === undefined ? null : onward(nextLink.place));
}

// ---------- the header ----------

interface Found {
  /** The header row, and the rows of the answer below it. */
  h: number;
  header: SheetRow;
  below: SheetRow[];
  /** Filled rows above the header. */
  above: number;
  /** Rows of the tab as the answer says, and the row after the last one asked. */
  r: number;
  next: number;
}

/** One chunk of the search: the header was found, or where to look next. */
type Step = { found: Found } | { search: SearchPlace };

/**
 * What one chunk of rows says, `answer.blocks[0]` starting at row `from.a`. `none`: no row of the
 * first 20 is filled, whatever the page; read as `cursor_expired` it would be read anew without end.
 */
function stepOf(
  answer: CellsPage,
  from: SearchPlace,
  k: number,
  to: number,
  last: number,
): Step | 'none' | 'expired' {
  const { a, o } = from;
  const rows = (answer.blocks[0] as Block).rows;
  const found = (h: number, above: number): Step => ({
    found: {
      h,
      header: rows[h - a] ?? [],
      below: rows.slice(h - a + 1),
      above,
      r: answer.rows,
      next: to + 1,
    },
  });
  const passed = from.s ?? 0;
  // A row kept and asked for again: emptied meanwhile, it is no header any more.
  if (o === a) return headerOf(rows.slice(0, 1)) === null ? 'expired' : found(a, 0);
  const seen = headerOf(rows.slice(0, HEADER_ROWS - a + 1));
  if (seen?.sure === true)
    return found(a + seen.index, passed + filledRows(rows.slice(0, seen.index)));
  const kept = o ?? (seen === null ? null : a + seen.index);
  if (a + k <= last) {
    const filled = passed + (kept === null ? 0 : filledRows(rows));
    const s = filled > 0 && { s: filled };
    return { search: { v: 1, a: a + k, k, o: kept, ...s, r: answer.rows } };
  }
  if (kept === null) return 'none';
  // The search is over: the row kept is the header, asked for again when it is not in this answer.
  return kept >= a
    ? found(kept, 0)
    : { search: { v: 1, a: kept, k, o: kept, r: answer.rows } satisfies SearchPlace };
}

/**
 * Looks for the header in one answer: the tab, then `k` rows from the place of the search. `gone`
 * is the code of a tab, or a row of it, that is no longer there.
 */
async function search(
  ctx: SourceContext,
  key: { id: string; sheet: string },
  from: SearchPlace,
  rowsFor: (columns: number) => number,
  used: boolean,
): Promise<
  Outcome<{ step: Step; sheet: Spreadsheet; tab: Tab; columns: number } | { empty: true }>
> {
  const gone = failed(used ? 'cursor_expired' : 'not_found');
  const listed = await askSpreadsheet(ctx, key.id, used);
  if (!listed.ok) return listed;
  const empty = used ? failed('bad_answer') : good({ empty: true as const });
  if (listed.value === null) return empty;
  const sheet = listed.value;
  const tab = sheet.tabs.find((one) => String(one.id) === key.sheet);
  if (tab === undefined || !isTable(tab)) return gone;
  const last = Math.min(HEADER_ROWS, tab.rows);
  if (from.a > last) return gone;
  const columns = Math.min(MAX_COLUMNS, tab.columns);
  const k = rowsFor(columns);
  const rows = [{ from: from.a, to: Math.min(from.a + k - 1, tab.rows) }];
  const answer = await askCells(ctx, key.id, tab.title, columns, rows, used);
  if (!answer.ok) return answer;
  if (answer.value === null) return empty;
  const page = answer.value;
  if (page.id !== tab.id) return failed(used ? 'cursor_expired' : 'bad_answer');
  if (!blocksAre(page, rows)) return failed('bad_answer');
  // No sheet is so long, and no cursor could say where to go on.
  if (page.rows > MAX_ROW) return failed('bad_answer');
  const { to } = rows[0] as { to: number };
  // Fewer rows than were asked for (a number left out is 0) would end the read here without a word.
  if (page.rows < Math.max(to, from.r ?? 0)) return failed(used ? 'cursor_expired' : 'bad_answer');
  const step = stepOf(page, from, k, to, last);
  if (step === 'none') return failed('not_found');
  return step === 'expired' ? gone : good({ step, sheet, tab, columns });
}

/** Where a search begins; its `k` is the one of the page that asks. */
const START: SearchPlace = { v: 1, a: 1, k: 1, o: null };

// ---------- the fields ----------

async function fields(
  ctx: SourceContext,
  q: PageQuery & { object: string },
): Promise<Outcome<Paged<SourceField>>> {
  const key = tabKey(q.params, q.object);
  if (key === null) return failed('not_found');
  const used = q.cursor !== null;
  let from = START;
  if (q.cursor !== null) {
    const read = placeIn(searchPlace, q.cursor);
    if (!read.ok) return read;
    from = read.value;
  }
  /** The rows asked at once; 0 until the call for them is made. */
  let k = 0;
  const rowsFor = (columns: number): number => {
    const most = Math.max(FIELD_ROWS[2], Math.floor(PAGE_CELLS / columns));
    k = used ? from.k : Math.min(FIELD_ROWS[0], most);
    return k;
  };
  const result = await search(ctx, key, from, rowsFor, used);
  if (!result.ok) {
    const smaller = FIELD_ROWS.find((rows) => rows < k);
    if (result.code !== 'too_large' || smaller === undefined) return result;
    return good({ items: [], cursor: JSON.stringify({ ...from, k: smaller }) });
  }
  // A list of fields without an answer would be a tab without columns.
  if ('empty' in result.value) return failed('bad_answer');
  const { step, tab } = result.value;
  if ('search' in step) return good({ items: [], cursor: JSON.stringify(step.search) });
  const { header, below } = step.found;
  const { fields: items, notices } = sheetFields(header, below);
  const fuller = fullerRows(header, below);
  if (fuller > 0) notices.push({ code: 'header_not_sure', count: fuller });
  if (tab.columns > MAX_COLUMNS) {
    notices.push({ code: 'columns_not_looked_at', count: tab.columns - MAX_COLUMNS });
  }
  return good({ items, cursor: null, notices });
}

// ---------- the rows ----------

const LETTERS = /^([A-Z]{1,3})(:currency)?$/;

/** The place in a row, from 0, of the column a field's key names; `null` for another field. */
function columnOf(key: string): { at: number; currency: boolean } | null {
  const match = LETTERS.exec(key);
  if (match === null) return null;
  const [, letters = '', currency] = match;
  const number = [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
  return { at: number - 1, currency: currency !== undefined };
}

/** The saved columns of the sheet, each once. */
const savedColumns = (saved: readonly SourceField[]): number[] =>
  saved.flatMap((field) => {
    const column = columnOf(field.key);
    return column === null || column.currency ? [] : [column.at];
  });

/** A row as it was, over the saved columns only: the value, the error and the format's type. */
const rowHash = (row: SheetRow | undefined, columns: readonly number[]): string =>
  hashOf(
    columns.map((at): Json => {
      const cell = row?.[at];
      if (cell === null || cell === undefined) return null;
      return 'e' in cell ? { e: cell.e } : { v: cell.v, t: cell.t ?? null };
    }),
  );

/** With both ids: a copy of a spreadsheet has the same titles, headers and rows. */
const titleHash = (id: string, tab: Tab, timeZone: string): string =>
  hashOf([id, tab.id, tab.title, timeZone]);

/**
 * Notices of a page: one for each code and column, counted. More than the runner takes (hundreds of
 * columns with several each) are one for each code, so that the page is not lost for them.
 */
function counter() {
  const found = new Map<string, SourceNotice>();
  const add = (code: string, count: number, column?: string): void => {
    if (count <= 0) return;
    const name = `${code}\n${column ?? ''}`;
    const known = found.get(name);
    if (known === undefined) {
      found.set(name, { code, ...(column !== undefined && { column }), count });
    } else known.count += count;
  };
  const all = (): SourceNotice[] => {
    if (found.size <= SOURCE_LIMITS.pageRows) return [...found.values()];
    const codes = new Map<string, SourceNotice>();
    for (const { code, count } of found.values()) {
      codes.set(code, { code, count: count + (codes.get(code)?.count ?? 0) });
    }
    return [...codes.values()];
  };
  return { add, all };
}

/** The rows of a block as cells of the saved columns; blank rows are left out. */
function rowsOf(q: ReadQuery, block: Block, given: string, add: ReturnType<typeof counter>['add']) {
  const zone = knownZone(given);
  const columns = savedColumns(q.fields);
  const width = columns.reduce((most, at) => Math.max(most, at + 1), 0);
  const rows: Cell[][] = [];
  const ids: string[] = [];
  let last: { n: number; row: SheetRow } | null = null;
  block.rows.forEach((row, i) => {
    const n = block.from + i;
    add('cells_without_column', row.slice(width).filter(isFilled).length);
    if (!columns.some((at) => isFilled(row[at]))) return;
    const cells = q.fields.map((field): Cell => {
      if (field.key === 'row_number') return String(n);
      const column = columnOf(field.key);
      if (column === null) return null;
      const made = sheetCell(row[column.at], zone);
      if (column.currency) return made.currency ?? null;
      // A currency that has no column of its own here would be lost without a word.
      const lost = made.currency !== undefined && field.type !== 'money';
      const notice = lost ? 'currency_not_read' : made.notice;
      if (notice !== undefined) add(notice, 1, field.column);
      return made.text;
    });
    rows.push(cells);
    ids.push(String(n));
    last = { n, row };
  });
  return { rows, ids, last: last as { n: number; row: SheetRow } | null };
}

function pageOf(
  q: ReadQuery,
  rows: Cell[][],
  ids: string[],
  cursor: string | null,
  notices: SourceNotice[] = [],
): Outcome<SourcePage> {
  return good({
    table: { name: q.object, columns: q.fields.map((field) => field.column), rows },
    ids,
    changedAt: ids.map(() => null),
    cursor,
    ...(notices.length > 0 && { notices }),
  });
}

/** The place in a block after its first `most` rows that `rowsOf` hands on; its end for fewer. */
function endOf(block: Block, columns: readonly number[], most: number): number {
  let left = most;
  let end = block.rows.length;
  for (const [i, row] of block.rows.entries()) {
    if (!columns.some((at) => isFilled(row[at]))) continue;
    if (left === 0) return end;
    left -= 1;
    end = i + 1;
  }
  return block.rows.length;
}

/** The first page, and each page before it that only looks for the header. */
async function firstRows(
  ctx: SourceContext,
  q: ReadQuery,
  key: { id: string; sheet: string },
  from: SearchPlace,
): Promise<Outcome<SourcePage>> {
  const used = q.cursor !== null;
  const k = Math.max(1, Math.floor((HEADER_ROWS * q.size) / SOURCE_LIMITS.pageRows));
  const result = await search(ctx, key, from, () => k, used);
  if (!result.ok) return result;
  // An empty answer to the first page: a table without rows.
  if ('empty' in result.value) return pageOf(q, [], [], null);
  const { step, sheet, tab, columns } = result.value;
  if ('search' in step) return pageOf(q, [], [], JSON.stringify(step.search));
  const { h, header, below, above, r, next } = step.found;

  const saved = savedColumns(q.fields);
  const renamed = q.fields.some((field) => {
    const column = columnOf(field.key);
    if (column === null || column.currency) return false;
    const text = headerText(header[column.at]);
    return text !== field.label && !(text === '' && field.label === `column_${column.at + 1}`);
  });
  if (renamed) return failed('cursor_expired');

  const notices = counter();
  notices.add('rows_above_header', above);
  notices.add('header_not_sure', fullerRows(header, below));
  const width = saved.reduce((most, at) => Math.max(most, at + 1), 0);
  notices.add('columns_added', header.slice(width).filter(isFilled).length);
  const { rows, ids, last } = rowsOf(q, { from: h + 1, rows: below }, sheet.timeZone, notices.add);
  let cursor: string | null = null;
  if (next <= r) {
    const headerHash = rowHash(header, saved);
    const place: RowsPlace = {
      v: 1,
      t: titleHash(key.id, tab, sheet.timeZone),
      h,
      n: next,
      l: last?.n ?? h,
      w: last === null ? headerHash : rowHash(last.row, saved),
      k: headerHash,
      r,
      c: columns,
    };
    cursor = JSON.stringify(place);
  }
  return pageOf(q, rows, ids, cursor, notices.all());
}

/** A later page: the header, the last row handed on and the next rows, the two first compared. */
async function laterRows(
  ctx: SourceContext,
  q: ReadQuery,
  key: { id: string; sheet: string },
  place: RowsPlace,
): Promise<Outcome<SourcePage>> {
  const gone = failed('cursor_expired');
  const listed = await askSpreadsheet(ctx, key.id, true);
  if (!listed.ok) return listed;
  if (listed.value === null) return failed('bad_answer');
  const sheet = listed.value;
  const tab = sheet.tabs.find((one) => String(one.id) === key.sheet);
  const { x = 1, m = MAX_STRETCH, ...at } = place;
  const { h, n, l, r, c } = at;
  // A renamed tab, or another one that took the name; a tab that shrank cannot be asked so far.
  if (tab === undefined || titleHash(key.id, tab, sheet.timeZone) !== place.t) return gone;
  if (tab.rows < r || tab.columns < c) return gone;
  const atOnce = Math.min(SOURCE_LIMITS.pageRows, PAGE_CELLS / c);
  const size = Math.max(1, Math.floor((atOnce * q.size) / SOURCE_LIMITS.pageRows));
  const asked = [
    { from: h, to: h },
    { from: l, to: l },
    { from: n, to: Math.min(n + size * x - 1, r) },
  ] as const;
  const answer = await askCells(ctx, key.id, tab.title, c, [...asked], true);
  if (!answer.ok) {
    // The stretch was not blank after all, or took too long: the same place again with the rows of
    // one page, and no stretch so long until a filled row is found. Left to the runner, one that is
    // always too slow would be asked again for a day, or make every later page small.
    if (x > 1 && (answer.code === 'too_large' || answer.code === 'unavailable')) {
      const shorter = { ...at, m: Math.floor(x / 2) } satisfies RowsPlace;
      return pageOf(q, [], [], JSON.stringify(shorter));
    }
    return answer;
  }
  if (answer.value === null) return failed('bad_answer');
  const page = answer.value;
  if (page.id !== tab.id) return gone;
  if (!blocksAre(page, asked)) return failed('bad_answer');
  if (page.rows < r) return gone;
  const [header, before, block] = page.blocks as [Block, Block, Block];
  const saved = savedColumns(q.fields);
  if (rowHash(header.rows[0], saved) !== place.k) return gone;
  if (rowHash(before.rows[0], saved) !== place.w) return gone;

  const notices = counter();
  const end = endOf(block, saved, size);
  const part = { from: n, rows: block.rows.slice(0, end) };
  const { rows, ids, last } = rowsOf(q, part, sheet.timeZone, notices.add);
  const next = end < block.rows.length ? n + end : asked[2].to + 1;
  let cursor: string | null = null;
  if (next <= r) {
    const longer = Math.min(x * 2, m);
    cursor = JSON.stringify({
      ...at,
      n: next,
      ...(last === null
        ? { ...(longer > 1 && { x: longer }), ...(m < MAX_STRETCH && { m }) }
        : { l: last.n, w: rowHash(last.row, saved) }),
    } satisfies RowsPlace);
  } else notices.add('rows_added', page.rows - r);
  return pageOf(q, rows, ids, cursor, notices.all());
}

async function read(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const key = tabKey(q.params, q.object);
  if (key === null) return failed('not_found');
  if (q.cursor === null) return firstRows(ctx, q, key, START);
  const looking = placeIn(searchPlace, q.cursor);
  if (looking.ok) return firstRows(ctx, q, key, looking.value);
  const place = placeIn(rowsPlace, q.cursor);
  return place.ok ? laterRows(ctx, q, key, place.value) : place;
}

export const googleSheets = defineIntakeSource({
  key: 'google_sheets',
  feature: 'intake.google_sheets',
  connectors: ['google_sheets'],
  kind: 'sheet',
  operations: ['import_spreadsheet', 'import_heads', 'import_page'],
  params: [
    {
      name: 'spreadsheets',
      labelKey: 'connectors:google_sheets.params.spreadsheets',
      type: 'text_list',
      required: true,
      max: MAX_LINKS,
    },
  ],
  pace: { minIntervalMs: 1_000, pageSize: 1_000, maxCalls: 2, timeoutMs: 6_000 },
  account: async () => good({ id: null, label: null }),
  objects,
  fields,
  read,
});
