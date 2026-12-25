// Tables in the lines of a page (design 10.1, "PDF tables"): which lines are the rows of one, what
// stands in each cell, and when it is not certain. A wrong cell is worse than a missed table, so
// every doubt makes the rows lines. What goes on over pages is in table-pages.ts.
import { MAX_COLUMNS } from '../process/protocol.ts';
import { ONLY_MARK, TURNED_MARK, WORD, weightedMiddle } from './columns.ts';
import type { TextRun } from './runs.ts';

/** Every number of design 10.1's rule for tables, and the tolerances around it. "Heights" are those
 * of the letters, "row distances" go from the last line of a row to the first of the next. */
export const TABLE_RULES = Object.freeze({
  /** Rows, the header included, and columns: with fewer it is no table (design 10.1). */
  rows: 3,
  columns: 2,
  /** Part of the cells under the header that hold something (design 10.1). */
  filled: 0.8,
  /** A row holds more than this part of its cells: a text alone in its line can be a heading or the
   * rest of a wrapped cell as well as a row. */
  rowFilled: 0.5,
  /** A column without a name holds something in this part of the rows: else a single value that
   * stands between two columns would become a column. */
  nameless: 0.5,
  /** Rows, from the first, that can begin a column: a text beside the columns further down is no value
   * of one. */
  begins: 3,
  /** Part of the names of a header that stand again over other rows with the same columns: then those
   * are the header of another table. */
  again: 0.5,
  /** Heights between two columns: nearer ones could be one. */
  gutter: 0.3,
  /** Row distances: a line nearer than `wrapped` to the one above is the rest of a wrapped cell; one
   * farther than `same` has the usual distance; one between the two can be either. */
  wrapped: 0.85,
  same: 0.95,
  /** Row distances: farther than `apart` the table has ended. Rows of it that come within `goesOn`
   * after a line that is none make it uncertain. */
  apart: 1.5,
  goesOn: 3,
  /** Heights from line to line: under `lineLeast` two lines run into each other, up to `line` it can
   * be one text over two lines, up to `prose` it can be prose, over `row` it is no table. */
  lineLeast: 0.9,
  line: 1.55,
  prose: 1.9,
  row: 5,
  /** Part of the height by which the letters of rows differ at most: headings are larger, running
   * heads smaller. */
  size: 0.15,
  /** Heights: the texts of a column begin, end or have their middle on one line when this near, in
   * `edgeShare` of them; then one that is farther than `edgeOff` off is not in that column. */
  edge: 0.2,
  edgeShare: 0.66,
  edgeOff: 0.6,
  /** A text wraps when the next word had no room. The width of that word is reckoned from its
   * letters, so it may come short by this part of the room; or be wider by `word`. */
  room: 0.03,
  word: 0.25,
  /** A text of so many words may go on under itself when a word this wide, in heights, had no room. */
  longText: 3,
  longWord: 4,
  /** Heights: the width of a space. */
  space: 0.28,
  /** Columns of prose: half of the lines have this many words, this part of the lines is full, and
   * this part of them differ in more than their numbers. */
  proseWords: 3,
  proseFull: 0.7,
  proseOwn: 0.5,
  /** Lines at the top and the foot of a page that can be running heads and page numbers, their
   * longest length in characters, and the points they move from page to page. */
  edgeLines: 3,
  edgeLength: 120,
  edgeMove: 2,
});

/** The runs of one baseline, from left to right. */
export interface TableLine {
  page: number;
  baseline: number;
  /** The usual height of its letters. */
  height: number;
  runs: TextRun[];
  /** From the line above; null at the top of a page. */
  gap: number | null;
}

/** Where the texts of a column begin, end and have their middle, when they share it. */
type Edges = [start: number | null, end: number | null, middle: number | null];

/** What is known of a column. Columns stand from left to right. */
export interface Column {
  from: number;
  to: number;
  edges: Edges;
  /** The widest text of one line. */
  wide: number;
  /** Every value has a digit. */
  digits: boolean;
  /** The width of its text in the last line; null when it has none there. */
  last: number | null;
}

/** What a page has to know of a table of the pages before it. */
export interface TableShape {
  columns: Column[];
  /** The lines of the header: the text of each column, null where there is none. */
  header: (string | null)[][];
  height: number;
  /** The row distance, in points. */
  distance: number;
  /** Cells under the header, and how many of them hold something. */
  cells: number;
  filled: number;
  /** One of its cells goes over several lines. */
  wraps: boolean;
}

/** The runs of a cell, one for each of its lines; none when it is empty. */
export type CellRuns = TextRun[];
export interface TableRow {
  page: number;
  /** How many lines it has. */
  lines: number;
  /** From left to right. */
  cells: CellRuns[];
}

export type Judged =
  /** Lines `from` to before `to` are a table; its header is the first of `rows`, except when it goes on
   * from an earlier page. */
  | { is: 'table'; to: number; rows: TableRow[]; shape: TableShape }
  /** They look like one but it is not certain. */
  | { is: 'uncertain'; to: number; shape: TableShape }
  /** They could become one with the rows of the next page: fewer than `rows`, and nothing wrong. */
  | { is: 'short'; to: number; shape: TableShape }
  /** They are none. Lines before `to` need not be looked at again. */
  | { is: 'none'; to: number };

const DIGIT = /\p{N}/u;
const LETTER = /\p{L}/u;
/** A number with at most one word beside it: `9.40`, `£46`, `1 249,00 €`, `45 minutes`, `HT-101`. */
const VALUE =
  /^(?:\p{L}{1,3}[-. ]?)?[^\p{L}\p{N}]{0,3}\p{N}[\p{N}\p{P}\p{S}\p{Z}]*(?:\p{L}+[.²³]?)?[\p{P}\p{S}]*$/u;
/** Behind such an end the word itself was broken, and a space would stand in the middle of it. */
const BROKEN_WORD = /[^\s\p{Pd}]\p{Pd}$|\/$|(?:@|:\/\/)\S*$/u;

const { rows: MIN_ROWS, columns: MIN_COLUMNS } = TABLE_RULES;
const widthOf = ({ box }: TextRun): number => box.x1 - box.x0;
export const isBig = (line: TableLine, columns: number): boolean =>
  line.runs.length > TABLE_RULES.rowFilled * columns;
const middleOf = (values: number[]): number =>
  values.sort((one, two) => one - two)[values.length >> 1] ?? 0;
/** A name of a column: no number, no address, and no question that its neighbour answers. */
const isName = (text: string): boolean =>
  !DIGIT.test(text) && !text.includes('@') && !/[:：]$/u.test(text);
const isSize = (height: number, of: number): boolean =>
  Math.abs(height - of) <= TABLE_RULES.size * of;

interface Range {
  from: number;
  to: number;
}

/** For each run the range it falls into, -1 for none. `span`: one falls into two; `two`: two of them
 * fall into one. */
function hitsOf(runs: readonly TextRun[], ranges: readonly Range[]): number[] | 'span' | 'two' {
  const hits: number[] = [];
  let at = 0;
  let two = false;
  for (const { box } of runs) {
    while (at < ranges.length && (ranges[at] as Range).to <= box.x0) at++;
    const range = ranges[at];
    if (!range || range.from >= box.x1) hits.push(-1);
    else {
      const next = ranges[at + 1];
      if (next && next.from < box.x1) return 'span';
      two ||= hits.at(-1) === at;
      hits.push(at);
    }
  }
  return two ? 'two' : hits;
}

/** The ranges of the columns, from line `from` on, and the first line that does not go into them.
 * `known`: those of a table that goes on, which gets no other column. */
function rangesOf(
  lines: readonly TableLine[],
  from: number,
  end: number,
  known?: readonly Range[],
): { ranges: Range[]; end: number } {
  const ranges: Range[] = (known ?? []).map(({ from: x0, to: x1 }) => ({ from: x0, to: x1 }));
  let i = from;
  for (; i < end; i++) {
    const { runs } = lines[i] as TableLine;
    const hits = hitsOf(runs, ranges);
    if (typeof hits === 'string') break;
    // A text that stands alone begins no column, nor does one that comes late.
    const isLate = known !== undefined || i - from >= TABLE_RULES.begins;
    if (hits.includes(-1) && (isLate || runs.length < MIN_COLUMNS)) break;
    if (runs.some(({ box }, r) => box.x0 < (runs[r - 1]?.box.x1 ?? box.x0))) break;
    runs.forEach(({ box }, r) => {
      const range = ranges[hits[r] as number];
      if (range) {
        range.from = Math.min(range.from, box.x0);
        range.to = Math.max(range.to, box.x1);
      } else ranges.push({ from: box.x0, to: box.x1 });
    });
    ranges.sort((one, two) => one.from - two.from);
  }
  return { ranges, end: i };
}

/** The distance from row to row: the usual one before a line that has most of the columns. Between
 * two that are equally usual it is the greater: the smaller is that of wrapped lines. */
function distanceOf(lines: readonly TableLine[], from: number, end: number, columns: number) {
  const gaps = (first: number): number[] =>
    lines
      .slice(first, end)
      .flatMap((line) => (line.gap !== null && isBig(line, columns) ? [line.gap] : []));
  const under = gaps(from + 2);
  return middleOf(under.length > 0 ? under : gaps(from + 1));
}

/** The text of each column in a line that fits, null where there is none. */
export function textsOf(line: TableLine, ranges: readonly Range[]): (string | null)[] | null {
  const hits = hitsOf(line.runs, ranges);
  if (typeof hits === 'string' || hits.includes(-1)) return null;
  const out: (string | null)[] = ranges.map(() => null);
  for (const [r, hit] of hits.entries()) out[hit] = (line.runs[r] as TextRun).text;
  return out;
}

/** `all`: the lines from `at` on are the header once more; `some`: they are the header of another
 * table with the same columns, as it has names and one of them is the same. */
export function headerAt(
  lines: readonly TableLine[],
  at: number,
  { header, columns }: Pick<TableShape, 'header' | 'columns'>,
): 'all' | 'some' | null {
  const texts = header.map((_, i) => {
    const line = lines[at + i];
    return line ? textsOf(line, columns) : null;
  });
  if (header.length === 0) return null;
  if (header.every((names, i) => names.every((name, c) => name === texts[i]?.[c]))) return 'all';
  const [first, names] = [texts[0], header[0]];
  if (!first?.every((text) => text === null || isName(text))) return null;
  const given = first.filter((text) => text !== null).length;
  const same = first.filter((text, c) => text !== null && text === names?.[c]).length;
  return given >= MIN_COLUMNS && same >= TABLE_RULES.again * given ? 'some' : null;
}

/** Where the runs of a column begin, end and have their middle, when most of them share it. */
function edgesOf(runs: readonly TextRun[], height: number): Edges {
  const near = TABLE_RULES.edge * height;
  return [
    ({ box }: TextRun) => box.x0,
    ({ box }: TextRun) => box.x1,
    ({ box }: TextRun) => (box.x0 + box.x1) / 2,
  ].map((placeOf) => {
    const at = middleOf(runs.map(placeOf));
    const share = runs.filter((run) => Math.abs(placeOf(run) - at) <= near).length / runs.length;
    return share >= TABLE_RULES.edgeShare ? at : null;
  }) as Edges;
}

/** How far a run stands off each edge of its column; null where the column has none. */
const offEdges = ({ box }: TextRun, edges: Edges): (number | null)[] =>
  [box.x0, box.x1, (box.x0 + box.x1) / 2].map((at, i) => {
    const edge = edges[i] ?? null;
    return edge === null ? null : Math.abs(at - edge);
  });

/** Whether a run stands where the others of its column do. */
export function isOnEdge(run: TextRun, edges: Edges, height: number): boolean {
  const off = offEdges(run, edges).filter((one) => one !== null);
  return off.length === 0 || off.some((one) => one <= TABLE_RULES.edgeOff * height);
}

/** The room a text has in each column: up to the next one on the side it grows to. */
function roomOf(columns: readonly Column[]): number[] {
  const between = columns.slice(1).map(({ from }, i) => from - (columns[i] as Column).to);
  const least = Math.min(...between);
  return columns.map(({ edges: [start, end], wide }, c) => {
    const [before, after] = [columns[c - 1], columns[c + 1]];
    return Math.max(
      wide,
      start !== null && after ? after.from - start - least : 0,
      end !== null && before ? end - before.to - least : 0,
    );
  });
}

/** Whether `text` had no room behind a text of `width`. `more` widens its first word. */
function hadNoRoom(width: number, run: TextRun, room: number, more = 0): boolean {
  const [word = ''] = run.text.split(/\s/, 1);
  const wide = (widthOf(run) * word.length) / Math.max(1, run.text.length);
  const needs = width + TABLE_RULES.space * run.height + wide * (1 + more);
  return needs > room * (1 - TABLE_RULES.room);
}

/** Whether the texts under each other in a column are the lines of a longer one. `hasNames`: the first
 * can be the name of a column, over texts that differ in their numbers alone. */
export function isProse(
  runs: readonly TextRun[],
  gaps: readonly (number | null)[],
  height: number,
  hasNames = false,
): boolean {
  if (runs.length < MIN_ROWS) return false;
  const words = weightedMiddle(runs.map(({ text }) => [text.match(WORD)?.length ?? 0, 1]));
  if (words < TABLE_RULES.proseWords) return false;
  const own = new Set(runs.map(({ text }) => text.replace(/\p{N}+/gu, '#'))).size;
  if (hasNames && own <= TABLE_RULES.proseOwn * runs.length) return false;
  const wide = Math.max(...runs.map(widthOf));
  // The last line of a paragraph is not full: the next stands farther off.
  const near = gaps.map((gap) => gap !== null && gap <= TABLE_RULES.prose * height);
  const pairs = runs
    .slice(1)
    .flatMap((run, i) => (near[i + 1] ? [hadNoRoom(widthOf(runs[i] as TextRun), run, wide)] : []));
  const full = pairs.filter(Boolean).length;
  return pairs.length > 0 && full >= TABLE_RULES.proseFull * pairs.length;
}

/** The numbers of a table as they are at its end, after the lines given. */
function columnsOf(
  lines: readonly TableLine[],
  ranges: readonly Range[],
  height: number,
  known?: readonly Column[],
): Column[] {
  const runs: TextRun[][] = ranges.map(() => []);
  const last: (number | null)[] = ranges.map(() => null);
  lines.forEach((line, i) => {
    const hits = hitsOf(line.runs, ranges) as number[];
    hits.forEach((c, r) => {
      const run = line.runs[r] as TextRun;
      runs[c]?.push(run);
      if (i === lines.length - 1) last[c] = widthOf(run);
    });
  });
  return ranges.map(({ from, to }, c): Column => {
    const own = runs[c] as TextRun[];
    const before = known?.[c];
    const edges: Edges = before
      ? (before.edges.map((at, i) => {
          const isKept = own.every(
            (run) => (offEdges(run, before.edges)[i] ?? 0) <= TABLE_RULES.edgeOff * height,
          );
          return isKept ? at : null;
        }) as Edges)
      : own.length > 0
        ? edgesOf(own, height)
        : [null, null, null];
    return {
      from,
      to,
      edges,
      wide: own.reduce((most, run) => Math.max(most, widthOf(run)), before?.wide ?? 0),
      digits: (before?.digits ?? own.length > 0) && own.every(({ text }) => DIGIT.test(text)),
      last: last[c] ?? null,
    };
  });
}

/** The text of a line in each column; the line fits. */
function cellsOf(line: TableLine, columns: readonly Range[]): CellRuns[] {
  const cells: CellRuns[] = columns.map(() => []);
  const hits = hitsOf(line.runs, columns) as number[];
  for (const [r, c] of hits.entries()) cells[c]?.push(line.runs[r] as TextRun);
  return cells;
}

/** The row that `lines` are together. */
export function rowOf(lines: readonly TableLine[], { columns }: TableShape): TableRow {
  const parts = lines.map((line) => cellsOf(line, columns));
  return {
    page: (lines[0] as TableLine).page,
    lines: lines.length,
    cells: columns.map((_, c) => parts.flatMap((cells) => cells[c] ?? [])),
  };
}

/** Whether the rest of the last row of a table can stand on the next page. */
export const canGoOn = ({ cells }: TableRow, { columns, wraps }: TableShape): boolean =>
  wraps ||
  cells.some(([run], c) => {
    if (!run || run.text.split(/\s/).length < TABLE_RULES.longText) return false;
    const next = (TABLE_RULES.space + TABLE_RULES.longWord) * run.height;
    return widthOf(run) + next > (columns[c] as Column).wide;
  });

/** Whether each text of a line had no room in the text over it, whose widths are `above`. */
const canBeRest = (
  cells: readonly CellRuns[],
  above: readonly (number | null)[],
  rooms: readonly number[],
  more = 0,
): boolean =>
  cells.every(([run], c) => {
    const width = above[c] ?? null;
    return !run || (width !== null && hadNoRoom(width, run, rooms[c] as number, more));
  });

/** Whether a line that does not stand near can still be the rest of the last row of a table. */
export function isRestOf(line: TableLine, { columns }: Pick<TableShape, 'columns'>): boolean {
  if (textsOf(line, columns) === null) return false;
  const [above, wide] = [columns.map(({ last }) => last), columns.map((column) => column.wide)];
  return canBeRest(cellsOf(line, columns), above, wide, TABLE_RULES.word);
}

/** Puts lines that are rows or the rest of one together; null when it is not certain which.
 * `after`: the line that follows them and is none of them; `before`: a table they go on from. */
function rowsOf(
  lines: readonly TableLine[],
  columns: readonly Column[],
  shape: { height: number; distance: number },
  after?: TableLine,
  before?: readonly Column[],
): TableRow[] | null {
  const { height, distance } = shape;
  const room = roomOf(columns);
  const wide = columns.map((column) => column.wide);
  const out: TableRow[] = [];
  /** The last line: the width of its text in each column, and the texts where they are known. */
  let above = before?.map(({ last }) => last) ?? [];
  let over: CellRuns[] = [];
  /** Whether a line at the distance of a row can still be the rest of the one over it. */
  const isDoubtful = (line: TableLine): boolean => {
    const { gap } = line;
    const isUsual =
      gap !== null && gap >= TABLE_RULES.same * distance && gap > TABLE_RULES.line * height;
    // A row with a text in every column is seldom the rest of one, unless it stands too near.
    const isRow =
      line.runs.length === columns.length && !(gap && gap < TABLE_RULES.same * distance);
    return (
      !isUsual &&
      !isRow &&
      isRestOf(line, { columns: columns.map((one, c) => ({ ...one, last: above[c] ?? null })) })
    );
  };
  for (const line of lines) {
    const cells = cellsOf(line, columns);
    const { gap, runs } = line;
    const row = out.at(-1);
    if (gap !== null && gap < TABLE_RULES.lineLeast * height) return null;
    if (gap !== null && gap < TABLE_RULES.wrapped * distance) {
      if (!row || runs.length === columns.length || gap > TABLE_RULES.line * height) return null;
      // One text alone under another is in its cell; several could be a row without its first cell,
      // so there the room up to the next column counts.
      if (!canBeRest(cells, above, runs.length === 1 ? wide : room)) return null;
      for (const [c, [run]] of cells.entries()) {
        if (!run) continue;
        const [begun] = over[c] ?? [];
        if (!begun || (!LETTER.test(begun.text) && !LETTER.test(run.text))) return null;
        if (BROKEN_WORD.test(begun.text) || !isSize(run.height, begun.height)) return null;
        row.cells[c]?.push(run);
      }
      row.lines++;
    } else {
      if (isDoubtful(line)) return null;
      out.push({ cells, page: line.page, lines: 1 });
    }
    above = cells.map(([run]) => (run ? widthOf(run) : null));
    over = cells;
  }
  if (after && after.gap !== null && isDoubtful(after)) return null;
  return out;
}

/** What `judge` knows from outside of the lines. */
export interface Around {
  /** A table that goes on with these lines. */
  open?: TableShape | undefined;
  /** The first line is known to be the header of a table, so what stands over it is no part of it. */
  isHeader?: boolean;
  /** Boxes of small text that is turned on the page. */
  turned?: readonly TextRun['box'][];
}

/** Lines `from` to before `end` that could be a table: each fits the columns. */
interface Extent {
  from: number;
  end: number;
  ranges: Range[];
  distance: number;
  height: number;
  /** The columns as the lines under the first show them. */
  measured: Column[];
  /** Why it ends: the next line is none of its rows, stands too far off, or is its header again. */
  why: 'end' | 'apart' | 'again';
}

/** The run of a line that stands in column `c`; the line fits. */
const runIn = (line: TableLine, ranges: readonly Range[], c: number): TextRun | undefined =>
  line.runs[(hitsOf(line.runs, ranges) as number[]).indexOf(c)];

/** Whether each text of a line stands where the others of its column do. */
function isInPlace({ runs }: TableLine, { ranges, measured, height }: Extent): boolean {
  const hits = hitsOf(runs, ranges);
  if (typeof hits === 'string') return false;
  return runs.every((run, r) => {
    const column = measured[hits[r] as number];
    return column !== undefined && isOnEdge(run, column.edges, height);
  });
}
/** Whether a line would be a row. */
const isRow = (line: TableLine, extent: Extent): boolean =>
  isInPlace(line, extent) &&
  isBig(line, extent.ranges.length) &&
  isSize(line.height, extent.height);

/** How far the columns of the first lines go. A line that ends them changes the columns, which are
 * then grown again without it. */
function extentOf(lines: readonly TableLine[], from: number, open?: TableShape): Extent | null {
  const first = lines[from] as TableLine;
  let end = lines.length;
  let why: Extent['why'] = 'end';
  for (;;) {
    const grown = rangesOf(lines, from, end, open?.columns);
    if (grown.end < end) why = 'end';
    end = grown.end;
    const { ranges } = grown;
    const count = ranges.length;
    if (count < MIN_COLUMNS || end === from) return null;
    const distance = open?.distance ?? distanceOf(lines, from, end, count);
    const body = lines.slice(from + 1, end).filter((line) => isBig(line, count));
    const height = open?.height || middleOf(body.map((line) => line.height)) || first.height;
    const far = Math.min(TABLE_RULES.apart * distance, TABLE_RULES.row * height);
    const isNear = ({ gap }: TableLine): boolean =>
      gap !== null && gap < TABLE_RULES.wrapped * distance;
    const names = open ?? { header: [textsOf(first, ranges) ?? []], columns: ranges as Column[] };
    let cut = end;
    for (let i = open ? from : from + 1; i < end && cut === end; i++) {
      const line = lines[i] as TableLine;
      if (i > from && line.gap !== null && line.gap > far) [cut, why] = [i, 'apart'];
      else if (!isNear(line) && (!isBig(line, count) || !isSize(line.height, height)))
        [cut, why] = [i, 'end'];
      else if (headerAt(lines, i, names) === 'all') [cut, why] = [i, 'again'];
    }
    if (cut === end) {
      const under = lines.slice(from + (open ? 0 : 1), end);
      const measured = open?.columns ?? columnsOf(under, ranges, height);
      const extent: Extent = { from, end, ranges, distance, height, measured, why };
      const off = under.findIndex((line) => !isNear(line) && !isInPlace(line, extent));
      if (off < 0) return extent;
      [cut, why] = [end - under.length + off, 'end'];
    }
    end = cut;
    if (end === from) return null;
  }
}

/** The line after the last row that comes soon after the end of a table. */
function goesOnTo(
  lines: readonly TableLine[],
  extent: Extent,
  header: TableShape['header'],
): number {
  const { end, distance, why, ranges } = extent;
  let to = end;
  // Alone at the foot of the page it is a running foot.
  if (why === 'again' || (why === 'apart' && end === lines.length - 1)) return to;
  for (let i = end; i < lines.length; i++) {
    const line = lines[i] as TableLine;
    if (distance > 0 && (line.gap ?? 0) > TABLE_RULES.goesOn * distance) break;
    if (headerAt(lines, i, { header, columns: ranges as Column[] })) break;
    if (isRow(line, extent)) to = i + 1;
  }
  return to;
}

/** Whether a name of the first line can have begun in `line`, over it by `gap`. */
function isBegun(line: TableLine, gap: number, first: TableLine, extent: Extent): boolean {
  const { ranges, distance, height, measured } = extent;
  if (line.runs.length >= first.runs.length) return false;
  const isOver = (run: TextRun, { from, to }: Range): boolean =>
    from < run.box.x1 && to > run.box.x0;
  const isNear = gap < TABLE_RULES.same * distance || gap <= TABLE_RULES.line * height;
  return line.runs.some((run) => {
    if (gap < TABLE_RULES.wrapped * distance && ranges.some((range) => isOver(run, range)))
      return true;
    const name = first.runs.find(({ box }) => isOver(run, { from: box.x0, to: box.x1 }));
    if (!isNear || !name || !isSize(run.height, name.height)) return false;
    const wide = measured[(hitsOf([name], ranges) as number[])[0] as number]?.wide ?? 0;
    return hadNoRoom(widthOf(run), name, wide, TABLE_RULES.word);
  });
}

/** Whether what stands over the first line belongs to the lines of `extent`: a part of a header, or
 * rows that are not among them. */
function isUnderRow(lines: readonly TableLine[], extent: Extent, isHeader: boolean): boolean {
  const { from, ranges, height } = extent;
  const first = lines[from] as TableLine;
  // A line alone has no distance of its own.
  const usual = extent.distance || TABLE_RULES.prose * height;
  let below = first;
  /** Between the first line and this one there are only rests of cells, at the distance of rows. */
  let isClose = true;
  for (let i = from - 1; i >= 0; i--) {
    const line = lines[i] as TableLine;
    const gap = below.gap ?? Number.POSITIVE_INFINITY;
    if (below === first && isBegun(line, gap, first, extent)) return true;
    if (isHeader || gap > TABLE_RULES.goesOn * usual) return false;
    isClose &&= gap <= TABLE_RULES.apart * usual;
    if (line.runs.length >= MIN_COLUMNS) {
      if (isClose || (isBig(line, ranges.length) && isInPlace(line, extent))) return true;
    }
    const hits = hitsOf(line.runs, ranges);
    isClose &&= typeof hits !== 'string' && !hits.includes(-1);
    below = line;
  }
  return false;
}

/** The table that `lines` are. `rows`: null when it is not certain which lines are one. */
function shapeOf(
  lines: readonly TableLine[],
  { ranges, height, distance }: Extent,
  rows: readonly TableRow[] | null,
  open?: TableShape,
): TableShape {
  const headLines = open ? 0 : (rows?.[0]?.lines ?? 1);
  const data = rows?.slice(open ? 0 : 1) ?? [];
  const filled = data.flatMap(({ cells }) => cells).filter((cell) => cell.length > 0).length;
  return {
    columns: columnsOf(lines.slice(headLines), ranges, height, open?.columns),
    header: open?.header ?? lines.slice(0, headLines).map((line) => textsOf(line, ranges) ?? []),
    height,
    distance,
    wraps: open?.wraps === true || data.some((row) => row.lines > 1),
    cells: (open?.cells ?? 0) + data.length * ranges.length,
    filled: (open?.filled ?? 0) + filled,
  };
}

/** Looks at the lines from `from` on, the first of which has two runs or more. */
export function judge(lines: readonly TableLine[], from: number, around: Around = {}): Judged {
  const { open } = around;
  const first = lines[from] as TableLine;
  const none = (to = from + 1): Judged => ({ is: 'none', to });
  const extent = extentOf(lines, from, open);
  if (!extent) return none();
  const { end, ranges, distance, height } = extent;
  if (!open && !isBig(first, ranges.length)) return none();
  const own = lines.slice(from, end);
  const to = goesOnTo(lines, extent, open?.header ?? [textsOf(first, ranges) ?? []]);
  const goesOn = to > end;
  const all = goesOn ? lines.slice(from, to).filter((line) => isRow(line, extent)) : own;

  // ---------- what it is instead ----------
  const hasNames = first.runs.every(({ text }) => isName(text));
  if (!open) {
    if (first.runs.some(({ text }) => ONLY_MARK.test(text) || TURNED_MARK.test(text)))
      return none(to);
    const isColumnProse = ranges.map((_, c) => {
      const texts = all.filter((line) => runIn(line, ranges, c));
      const runs = texts.map((line) => runIn(line, ranges, c) as TextRun);
      return isProse(
        runs,
        texts.map(({ gap }) => gap),
        height,
        hasNames,
      );
    });
    if (distance <= TABLE_RULES.prose * height && isColumnProse.every(Boolean)) return none(to);
    if (isColumnProse.some(Boolean) && distance <= TABLE_RULES.line * height) {
      return { is: 'uncertain', to, shape: shapeOf(own, extent, null) };
    }
  }

  // ---------- its rows ----------
  // The header stands anywhere over its column, so its width alone counts for the column.
  const measured = columnsOf(open ? own : own.slice(1), ranges, height, open?.columns);
  for (const run of open ? [] : first.runs) {
    const column = measured[(hitsOf([run], ranges) as number[])[0] ?? -1];
    if (column) column.wide = Math.max(column.wide, widthOf(run));
  }
  const rows = rowsOf(own, measured, { height, distance }, lines[end], open?.columns);
  const shape = shapeOf(own, extent, rows, open);
  const isJoined = !open && isUnderRow(lines, { ...extent, measured }, around.isHeader === true);
  const rowCount = goesOn ? all.length : (rows?.length ?? all.length);
  if (!open && rowCount < MIN_ROWS) {
    return rows && hasNames && !isJoined && !goesOn ? { is: 'short', to: end, shape } : none();
  }
  const uncertain: Judged = { is: 'uncertain', to, shape };
  if (goesOn || rows === null || isJoined || ranges.length > MAX_COLUMNS) return uncertain;

  // ---------- whether it is certain ----------
  const { columns } = shape;
  const data = open ? rows : rows.slice(1);
  const isApart = columns.every(
    ({ from: x0 }, c) =>
      c === 0 || x0 - (columns[c - 1] as Column).to >= TABLE_RULES.gutter * height,
  );
  const edges = (open ?? shape).columns.map((column) => column.edges);
  const isOnEdges = data.every(({ cells }) =>
    cells.every((cell, c) => cell.every((run) => isOnEdge(run, edges[c] as Edges, height))),
  );
  if (!isApart || !isOnEdges || shape.filled < TABLE_RULES.filled * shape.cells) return uncertain;
  if (!open && !isCertain(rows, shape, around.turned ?? [])) return uncertain;
  return { is: 'table', to: end, rows, shape };
}

/** The rules for the beginning of a table: its header, its columns and what stands around it. */
function isCertain(
  rows: readonly TableRow[],
  { height, distance, columns }: TableShape,
  turned: readonly TextRun['box'][],
): boolean {
  const [head, ...data] = rows as [TableRow, ...TableRow[]];
  const textOf = (cell: CellRuns | undefined): string =>
    (cell ?? []).map(({ text }) => text).join(' ');
  const names = head.cells.map(textOf);
  if (!names.every((name) => isName(name))) return false;
  if (names.filter((name) => LETTER.test(name)).length < MIN_COLUMNS) return false;
  // The same names again beside them: two tables, or one that goes on beside itself. A row across
  // them would hold two.
  for (let own = MIN_COLUMNS; own <= names.length / 2; own++) {
    if (names.length % own === 0 && names.every((name, c) => name === names[c % own])) return false;
  }

  const filled = columns.map((_, c) => data.filter(({ cells }) => cells[c]?.length).length);
  const isNameless = names.map((name) => name === '');
  // A name beside its values instead of over them.
  if (isNameless.includes(true) && filled.includes(0)) return false;
  if (isNameless.some((is, c) => is && (filled[c] as number) < TABLE_RULES.nameless * data.length))
    return false;

  // A first row without a number over numbers can be the second line of the header.
  const [second, ...others] = data as [TableRow, ...TableRow[]];
  const hasDigit = (cell: CellRuns | undefined): boolean => DIGIT.test(textOf(cell));
  const isPlain = !second.cells.some(hasDigit);
  const isOverNumbers = columns.some(
    (_, c) =>
      second.cells[c]?.length &&
      others.some(({ cells }) => cells[c]?.length) &&
      others.every(({ cells }) => !cells[c]?.length || hasDigit(cells[c])),
  );
  if (isPlain && isOverNumbers) return false;

  // Lines as near as those of a text can be any texts beside each other; a column of numbers under a
  // name is a table's.
  if (distance <= TABLE_RULES.line * height) {
    const isNumbers = columns.some(
      (_, c) => names[c] && data.every(({ cells }) => VALUE.test(textOf(cells[c]))),
    );
    if (!isNumbers) return false;
  }

  // A header that is turned on the page.
  const runs = head.cells.flat();
  const top = Math.min(...runs.map(({ box }) => box.y0)) - TABLE_RULES.apart * distance;
  const foot = Math.max(...runs.map(({ box }) => box.y1));
  const [left, right] = [columns[0]?.from ?? 0, columns.at(-1)?.to ?? 0];
  return !turned.some((box) => box.y1 > top && box.y0 < foot && box.x1 > left && box.x0 < right);
}
