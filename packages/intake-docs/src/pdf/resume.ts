// What the reader of a PDF keeps from page to page, so that a new process or a new call goes on as
// if there had been none. It travels as `Next.rest`. The next page, the number of pages, the cells
// so far and the pages that ended a process stand beside it in the parent's `ReadState`, which has
// 16 kB for all of it (process/protocol.ts).
import type { Numbers } from '../collect.ts';
import { MAX_COLUMNS } from '../process/protocol.ts';
import type { TextRun } from './runs.ts';
import type { EdgeLine, Kept, OpenTable, WaitingRows } from './table-pages.ts';
import { type Column, TABLE_RULES, type TableLine, textsOf } from './tables.ts';

export interface PdfRest {
  /** Of the next line and table, and the characters so far. */
  numbers: Numbers;
  /** The page where the document was cut: what is left out in a later call counts there too. */
  cutPage?: number;
  /** A table that can go on, or rows that can become one. */
  tables?: Kept;
}

const isWhole = (value: unknown, least: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= least;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === 'string';

/** Every part of a list made anew by `of`; null when it is no list, too long or one is wrong. */
function listOf<T>(value: unknown, most: number, of: (one: unknown) => T | undefined): T[] | null {
  if (!Array.isArray(value) || value.length > most) return null;
  const out: T[] = [];
  for (const one of value) {
    const own = of(one);
    if (own === undefined) return null;
    out.push(own);
  }
  return out;
}
const numberOrNull = (value: unknown): number | null | undefined =>
  value === null || isNumber(value) ? value : undefined;
const textOrNull = (value: unknown): string | null | undefined =>
  value === null || isText(value) ? value : undefined;

function columnOf(value: unknown): Column | undefined {
  if (!isObject(value)) return;
  const { from, to, wide, digits } = value;
  const edges = listOf(value.edges, 3, numberOrNull);
  const last = numberOrNull(value.last);
  if (!isNumber(from) || !isNumber(to) || from >= to || !isNumber(wide)) return;
  if (typeof digits !== 'boolean' || edges?.length !== 3 || last === undefined) return;
  return { from, to, edges: edges as Column['edges'], wide, digits, last };
}

/** Whether each text of a line stands in one column. */
const fits = (line: Omit<TableLine, 'page'>, columns: Column[]): boolean =>
  textsOf({ ...line, page: 1 }, columns) !== null;

function openOf(value: unknown): OpenTable | null {
  if (!isObject(value)) return null;
  const { height, distance, cells, filled, wraps, rtl, isSure, number, page } = value;
  const columns = listOf(value.columns, MAX_COLUMNS, columnOf);
  if (!columns || columns.length < TABLE_RULES.columns) return null;
  if (columns.some(({ from }, i) => from < (columns[i - 1]?.to ?? from))) return null;
  const header = listOf(value.header, Number.POSITIVE_INFINITY, (line) => {
    const names = listOf(line, columns.length, textOrNull);
    return names?.length === columns.length ? names : undefined;
  });
  if (!header || !isNumber(height) || !isNumber(distance) || typeof rtl !== 'boolean') return null;
  if (typeof isSure !== 'boolean' || typeof wraps !== 'boolean') return null;
  if (!isWhole(cells, 0) || !isWhole(filled, 0) || filled > cells) return null;
  const shape = { columns, header, height, distance, cells, filled, wraps, rtl, isSure };
  const held = value.held === undefined ? undefined : waitingOf(value.held);
  if (held === null || (held && !held.lines.every((line) => fits(line, columns)))) return null;
  const under = value.under === undefined ? undefined : waitingOf(value.under);
  if (under === null) return null;
  if (number === undefined && page === undefined) return held || under ? null : shape;
  if (!isWhole(number, 1) || !isWhole(page, 1) || header.length === 0) return null;
  return { ...shape, number, page, ...(held && { held }), ...(under && { under }) };
}

function runOf(value: unknown): TextRun | undefined {
  if (!isObject(value) || !isObject(value.box)) return;
  const { text, height, baseline, dir, maybeHidden } = value;
  const { x0, y0, x1, y1 } = value.box;
  if (!isText(text) || !isNumber(height) || !isNumber(baseline)) return;
  if (!isNumber(x0) || !isNumber(y0) || !isNumber(x1) || !isNumber(y1)) return;
  if (dir !== 'ltr' && dir !== 'rtl') return;
  if (maybeHidden !== undefined && maybeHidden !== true) return;
  const mark = maybeHidden && { maybeHidden: true as const };
  return { text, box: { x0, y0, x1, y1 }, height, baseline, dir, ...mark };
}

function waitingOf(value: unknown): WaitingRows | null {
  if (!isObject(value) || !isObject(value.text)) return null;
  const { width, height, usual, rtl } = value.text;
  if (!isNumber(width) || !isNumber(height) || !isNumber(usual) || typeof rtl !== 'boolean') {
    return null;
  }
  const lines = listOf(
    value.lines,
    Number.POSITIVE_INFINITY,
    (line): Omit<TableLine, 'page'> | undefined => {
      if (!isObject(line) || !isNumber(line.baseline) || !isNumber(line.height)) return;
      const runs = listOf(line.runs, Number.POSITIVE_INFINITY, runOf);
      const gap = numberOrNull(line.gap);
      if (!runs || runs.length === 0 || gap === undefined) return;
      return { baseline: line.baseline, height: line.height, runs, gap };
    },
  );
  if (!lines || lines.length === 0 || !isWhole(value.page, 1)) return null;
  return { page: value.page, text: { width, height, usual, rtl }, lines };
}

const edgeOf = (value: unknown): EdgeLine | undefined => {
  if (!isObject(value)) return;
  const { text, baseline, foot } = value;
  if (!isText(text) || !isNumber(baseline) || typeof foot !== 'boolean') return;
  return { text, baseline, foot };
};

function keptOf(value: unknown): Kept | null {
  if (!isObject(value)) return null;
  const open = value.open === undefined ? undefined : openOf(value.open);
  const waiting = value.waiting === undefined ? undefined : waitingOf(value.waiting);
  const most = 2 * TABLE_RULES.edgeLines;
  const edge = value.edge === undefined ? undefined : listOf(value.edge, most, edgeOf);
  if (open === null || waiting === null || edge === null) return null;
  // One of them at the end of a page, never both.
  if ((open === undefined) === (waiting === undefined)) return null;
  return { ...(open && { open }), ...(waiting && { waiting }), ...(edge && { edge }) };
}

/** What came back, made anew from the members this reader knows; null when one of them is wrong. */
export function restOf(value: unknown): PdfRest | null {
  if (!isObject(value) || !isObject(value.numbers)) return null;
  const { cutPage } = value;
  const { line, table, chars, cut } = value.numbers;
  if (!isWhole(line, 1) || !isWhole(table, 1) || !isWhole(chars, 0)) return null;
  if (cut !== undefined && cut !== true) return null;
  if (cutPage !== undefined && (!isWhole(cutPage, 1) || !cut)) return null;
  const tables = value.tables === undefined ? undefined : keptOf(value.tables);
  if (tables === null || (tables?.open?.number ?? 0) >= table) return null;
  return {
    numbers: { line, table, chars, ...(cut && { cut }) },
    ...(cutPage !== undefined && { cutPage }),
    ...(tables && { tables }),
  };
}
