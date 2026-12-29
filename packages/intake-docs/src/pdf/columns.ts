// Rows of runs in the order a person reads them: the runs of one baseline are a row, and columns of
// prose beside each other are read one after the other (design 10.1, "PDF lines").
import { isRightToLeft } from './letters.ts';
import type { TextRun } from './runs.ts';

/** The numbers of a page's lines. Heights are those of the letters. */
export const LINE_RULES = Object.freeze({
  /** Baselines this near, in heights of the smaller letters, are one. */
  baseline: 0.3,
  /** A raised or lowered text goes into the line it hangs on: at most this part of the height of
   * that text, off its baseline and away from it by these parts of the same height, and so long. */
  raisedSize: 0.85,
  raisedOff: 0.6,
  raisedAway: 0.3,
  raisedLength: 8,
  /** A gutter: at least this wide, in heights of the usual text, beside so many lines. */
  gutter: 0.8,
  gutterLines: 5,
  /** More gutters than this are the columns of a table. */
  mostGutters: 12,
  /** Prose: half of its lines have so many words or more, and fill this part of the column. */
  proseWords: 3,
  proseFill: 0.6,
  /** In scripts written without spaces up to so many signs are a word: Chinese and Japanese ones,
   * and those of Thai, Lao, Khmer and Burmese. */
  shortWord: 2,
  longWord: 6,
  /** So many rows or fewer at the head or the foot of columns that stand apart from them, by this
   * many heights of the usual text, belong to the page. */
  edgeRows: 3,
  edgeApart: 2.5,
  /** A column begins at most so many rows below the one beside it. */
  lookAhead: 60,
  /** Rows that are no columns are looked at again behind a gap, at most so often. */
  mostTries: 12,
  /** Runs nearer than this, in heights, are words of one text: they keep the order of their own
   * direction in a line of the other. */
  sameText: 1,
  /** Text of a page stands level when its box is at most this many heights tall. */
  level: 1.2,
  /** A heading: letters of this many heights of the page's usual text. */
  heading: 1.2,
});

/** `•`, `-`, `1.`, `a)` before a text. The two of a font of signs are its bullets. */
const BULLET = '[•‣◦●○▪■\\uf0b7\\uf0a7]';
const OTHER_MARK = '(?:[*–-]|\\p{Nd}{1,3}[.)]|\\p{L}\\))';
export const LIST_MARK = new RegExp(`^(?:${BULLET}|${OTHER_MARK}(?=\\s))`, 'u');
export const ONLY_MARK = new RegExp(`^(?:${BULLET}|${OTHER_MARK})$`, 'u');
/** The number of a list as it stands on the page before a text from right to left: `.1`, `(1`. */
export const TURNED_MARK = /^([.(])(\p{Nd}{1,3})$/u;

/** A word with letters. */
export const WORD = new RegExp(
  `[\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}]{1,${LINE_RULES.shortWord}}|` +
    `[\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmer}\\p{sc=Myanmar}]{1,${LINE_RULES.longWord}}|` +
    '\\p{L}[\\p{L}\\p{M}]*',
  'gu',
);

/** The value in the middle when each counts as often as its weight. */
export function weightedMiddle(values: readonly (readonly [value: number, weight: number])[]) {
  const sorted = values.toSorted(([one], [two]) => one - two);
  let half = sorted.reduce((sum, [, weight]) => sum + weight, 0) / 2;
  for (const [value, weight] of sorted) {
    half -= weight;
    if (half <= 0) return value;
  }
  return 0;
}

/** The height most of the text has. */
export const usualHeight = (runs: readonly TextRun[]): number =>
  weightedMiddle(runs.map(({ height, text }) => [height, text.length]));

export interface Row {
  /** Of its first run. */
  baseline: number;
  /** The least height of its letters. */
  height: number;
  /** From left to right. */
  runs: TextRun[];
}

/** Where `run` hangs as a raised or lowered text, among `rows`, which are in order. */
function hostOf(run: TextRun, rows: readonly Row[], at: number, tallest: number): Row | undefined {
  if (run.text.length > LINE_RULES.raisedLength) return;
  let host: Row | undefined;
  let nearest = Number.POSITIVE_INFINITY;
  const look = (row: Row): void => {
    // The two runs it stands between.
    let [low, high] = [0, row.runs.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((row.runs[middle] as TextRun).box.x0 <= run.box.x0) low = middle + 1;
      else high = middle;
    }
    for (const other of row.runs.slice(Math.max(0, low - 1), low + 1)) {
      const away = Math.max(other.box.x0 - run.box.x1, run.box.x0 - other.box.x1, 0);
      if (
        run.height <= LINE_RULES.raisedSize * other.height &&
        Math.abs(run.baseline - other.baseline) <= LINE_RULES.raisedOff * other.height &&
        away <= LINE_RULES.raisedAway * other.height &&
        away < nearest
      ) {
        nearest = away;
        host = row;
      }
    }
  };
  const reach = LINE_RULES.raisedOff * tallest;
  for (const step of [-1, 1]) {
    for (let i = at + step; ; i += step) {
      const row = rows[i];
      if (!row || Math.abs(row.baseline - run.baseline) > reach) break;
      look(row);
    }
  }
  return host;
}

/** The runs of each baseline, from top to bottom. */
export function rowsOf(runs: readonly TextRun[]): Row[] {
  const rows: Row[] = [];
  for (const run of runs.toSorted((one, two) => one.baseline - two.baseline)) {
    let row: Row | undefined;
    for (let i = rows.length - 1; i >= 0; i--) {
      const other = rows[i] as Row;
      const off = run.baseline - other.baseline;
      if (off <= LINE_RULES.baseline * Math.min(run.height, other.height)) row = other;
      // Rows come in order: those before are farther away.
      if (row || off > run.height) break;
    }
    if (row) {
      row.runs.push(run);
      row.height = Math.min(row.height, run.height);
    } else rows.push({ baseline: run.baseline, height: run.height, runs: [run] });
  }
  for (const row of rows) row.runs.sort((one, two) => one.box.x0 - two.box.x0);

  const tallest = runs.reduce((most, { height }) => Math.max(most, height), 0);
  const moved = rows.flatMap((row, i) =>
    row.runs.flatMap((run) => {
      const host = hostOf(run, rows, i, tallest);
      return host ? [{ run, row, host }] : [];
    }),
  );
  if (moved.length === 0) return rows;
  const gone = new Set(moved.map(({ run }) => run));
  for (const row of new Set(moved.map((one) => one.row))) {
    row.runs = row.runs.filter((run) => !gone.has(run));
  }
  for (const { run, host } of moved) host.runs.push(run);
  for (const host of new Set(moved.map((one) => one.host))) {
    host.runs.sort((one, two) => one.box.x0 - two.box.x0);
  }
  return rows.filter((row) => row.runs.length > 0);
}

/** A stretch of the page's width. */
type Span = [from: number, to: number];

/** Adds the widths of `runs` to `taken`, which is in order and has no two that touch. */
function take(taken: Span[], runs: readonly TextRun[]): void {
  for (const { box } of runs) {
    let [from, to] = [box.x0, box.x1];
    let first = 0;
    while (first < taken.length && (taken[first] as Span)[1] < from) first++;
    let last = first;
    for (; last < taken.length && (taken[last] as Span)[0] <= to; last++) {
      const [start, end] = taken[last] as Span;
      [from, to] = [Math.min(from, start), Math.max(to, end)];
    }
    taken.splice(first, last - first, [from, to]);
  }
}

/** The middles of the free strips between what is taken. */
function gutters(taken: readonly Span[], least: number): number[] {
  return taken.slice(1).flatMap(([from], i) => {
    const [, before] = taken[i] as Span;
    return from - before >= least ? [(from + before) / 2] : [];
  });
}

/** The last row to which a free strip between texts runs from row `from`, going down (`step` 1) or
 * up (-1) and not past `end`; -1 when there is none. */
function reachOf(
  rows: readonly Row[],
  from: number,
  edges: Span,
  least: number,
  step: 1 | -1 = 1,
  end = rows.length,
): number {
  const taken: Span[] = [];
  let last = -1;
  for (let i = from; i !== end; i += step) {
    take(taken, (rows[i] as Row).runs);
    if (gutters(taken, least).length > 0) last = i;
    else {
      const [start] = taken[0] as Span;
      const [, right] = taken.at(-1) as Span;
      // Nor can there be one beside the text so far.
      if (start - edges[0] < least && edges[1] - right < least) break;
      if (last < 0 && Math.abs(i - from) >= LINE_RULES.lookAhead) break;
    }
  }
  return last;
}

/** Rows of a column, without those of large letters: a heading can reach out of its column. */
function isProse(all: Column['rows'], height: number): boolean {
  const usual = all.filter(({ runs }) => usualHeight(runs) < LINE_RULES.heading * height);
  const rows = (usual.length > 0 ? usual : all).map(({ runs }) => runs);
  const edges = rows.map(
    (runs): Span => [
      runs[0]?.box.x0 ?? 0,
      runs.reduce((most, { box }) => Math.max(most, box.x1), 0),
    ],
  );
  const start = edges.reduce((least, [x0]) => Math.min(least, x0), Number.POSITIVE_INFINITY);
  const end = edges.reduce((most, [, x1]) => Math.max(most, x1), 0);
  const words = rows.map((runs) =>
    runs.reduce((sum, { text }) => sum + (text.match(WORD)?.length ?? 0), 0),
  );
  const middle = (values: number[]) => weightedMiddle(values.map((value) => [value, 1]));
  return (
    middle(words) >= LINE_RULES.proseWords &&
    middle(edges.map(([x0, x1]) => x1 - x0)) >= LINE_RULES.proseFill * (end - start)
  );
}

interface Column {
  /** The rows it has text in, with its runs there. */
  rows: { baseline: number; runs: TextRun[] }[];
}

/** How many lines two columns have beside each other, of the one that has fewer. */
function beside(one: Column, two: Column, height: number): number {
  const top = Math.max(...[one, two].map(({ rows }) => rows[0]?.baseline ?? 0)) - height;
  const foot = Math.min(...[one, two].map(({ rows }) => rows.at(-1)?.baseline ?? 0)) + height;
  const [a, b] = [one, two].map(
    ({ rows }) => rows.filter(({ baseline }) => baseline >= top && baseline <= foot).length,
  ) as [number, number];
  return Math.min(a, b);
}

/** The columns of prose that `rows` are, from left to right; null when they are none, as the rows
 * of a table. */
function columnsOf(rows: readonly Row[], rtl: boolean, height: number): TextRun[][] | null {
  const taken: Span[] = [];
  for (const { runs } of rows) take(taken, runs);
  const strips = gutters(taken, LINE_RULES.gutter * height);
  if (rows.length < LINE_RULES.gutterLines || strips.length > LINE_RULES.mostGutters) return null;
  const between = (): Column[] =>
    [...strips, Number.POSITIVE_INFINITY].map((end, i) => {
      const start = strips[i - 1] ?? Number.NEGATIVE_INFINITY;
      const inside = ({ box }: TextRun) => box.x0 >= start && box.x0 < end;
      const own = rows.map(({ baseline, runs }) => ({ baseline, runs: runs.filter(inside) }));
      return { rows: own.filter(({ runs }) => runs.length > 0) };
    });

  // The marks of a list are no column: they belong to the text behind them.
  const isMarks = ({ rows: own }: Column) =>
    own.every(({ runs }) =>
      runs.every(({ text }) => ONLY_MARK.test(text) || (rtl && TURNED_MARK.test(text))),
    );
  const marks = between().map(isMarks);
  for (let i = strips.length - 1; i >= 0; i--) if (marks[rtl ? i + 1 : i]) strips.splice(i, 1);

  const parts = between();
  const bounds = [Number.NEGATIVE_INFINITY, ...strips];
  const isLong = ({ rows: own }: Column) => own.length >= LINE_RULES.gutterLines;
  // Rows that stand apart from those above them begin a new stretch.
  const breaks = rows.flatMap(({ baseline }, i) => {
    const above = rows[i - 1]?.baseline ?? baseline;
    return baseline - above > LINE_RULES.edgeApart * height ? [baseline] : [];
  });
  /** Every long stretch is prose as well: a table does not become columns by the prose under it. */
  const isProseThroughout = (own: Column['rows']): boolean => {
    const stretches: Column[] = [{ rows: [] }];
    let next = 0;
    for (const row of own) {
      const before = next;
      while (next < breaks.length && row.baseline >= (breaks[next] as number)) next++;
      if (next > before) stretches.push({ rows: [] });
      stretches.at(-1)?.rows.push(row);
    }
    return [{ rows: own }, ...stretches.filter(isLong)].every((one) => isProse(one.rows, height));
  };
  /** A column that others were joined to is judged by those that are long enough to tell. */
  const isAllProse = (columns: readonly Column[]): boolean =>
    columns.every((column, i) => {
      const [from, to] = [strips[i - 1] ?? Number.NEGATIVE_INFINITY, strips[i]];
      const inside = parts.filter((part, p) => {
        const at = bounds[p] as number;
        return at >= from && (to === undefined || at < to) && isLong(part);
      });
      return (inside.length > 0 ? inside : [column]).every(({ rows: own }) =>
        isProseThroughout(own),
      );
    });

  // The strip with the fewest lines beside it goes first: what it parted can be enough together.
  for (;;) {
    if (strips.length === 0) return null;
    const columns = between();
    const counts = strips.map((_, i) =>
      beside(columns[i] as Column, columns[i + 1] as Column, height),
    );
    const least = Math.min(...counts);
    if (least >= LINE_RULES.gutterLines) {
      if (!isAllProse(columns)) return null;
      return columns.map((column) => column.rows.flatMap(({ runs }) => runs));
    }
    // Of equal ones the first that is read, so that a word in the gutter over two columns comes first.
    strips.splice(rtl ? counts.lastIndexOf(least) : counts.indexOf(least), 1);
  }
}

/** Puts rows of large letters right above row `first` into `columns`, whose headings they are: they
 * have a part over two of them or more, and each part begins where its column does or stands in the
 * middle of it. Answers the first row that belongs to the columns then. */
function takeHeadings(
  rows: readonly Row[],
  from: number,
  first: number,
  columns: TextRun[][],
  rtl: boolean,
  height: number,
): number {
  const spanOf = (runs: readonly TextRun[]): Span => [
    runs.reduce((least, { box }) => Math.min(least, box.x0), Number.POSITIVE_INFINITY),
    runs.reduce((most, { box }) => Math.max(most, box.x1), Number.NEGATIVE_INFINITY),
  ];
  const spans = columns.map(spanOf);
  let top = first;
  for (; top > from; top--) {
    const { runs } = rows[top - 1] as Row;
    if (usualHeight(runs) < LINE_RULES.heading * height - 0.01) break;
    const parts = columns.map((_, i) =>
      runs.filter(({ box }) => {
        // A heading can be wider than its column, but not reach the one beside it.
        const least = rtl ? (spans[i - 1]?.[1] ?? Number.NEGATIVE_INFINITY) : spans[i]?.[0];
        const most = rtl ? spans[i]?.[1] : (spans[i + 1]?.[0] ?? Number.POSITIVE_INFINITY);
        return box.x0 >= (least as number) - height && box.x1 <= (most as number) + height;
      }),
    );
    const isOver = parts.map((part, i) => {
      if (part.length === 0) return true;
      const [[x0, x1], [start, end]] = [spanOf(part), spans[i] as Span];
      const off = rtl ? x1 - end : x0 - start;
      return Math.min(Math.abs(off), Math.abs(x0 + x1 - start - end) / 2) <= height;
    });
    const placed = parts.reduce((sum, part) => sum + part.length, 0);
    const isHeadings = parts.filter((part) => part.length > 0).length > 1;
    if (!isHeadings || placed !== runs.length || !isOver.every(Boolean)) break;
    parts.forEach((part, i) => {
      columns[i]?.unshift(...part);
    });
  }
  return top;
}

/** The runs of level text as rows in reading order, each from left to right. `rtl`: the page is
 * read from right to left, so its right column comes first. */
export function readingOrder(runs: readonly TextRun[], rtl: boolean): TextRun[][] {
  const rows = rowsOf(runs);
  const height = usualHeight(runs);
  const least = LINE_RULES.gutter * height;
  const edges = runs.reduce<Span>(
    ([from, to], { box }) => [Math.min(from, box.x0), Math.max(to, box.x1)],
    [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
  );
  const isApart = (i: number): boolean =>
    (rows[i]?.baseline ?? 0) - (rows[i - 1]?.baseline ?? 0) > LINE_RULES.edgeApart * height;

  const out: TextRun[][] = [];
  /** The end of rows that were found to be no columns, and from which row on another can be reached:
   * the rows before it are lines. */
  let [tried, wakes, tries] = [-1, 0, 0];
  for (let from = 0; from < rows.length; ) {
    // Such rows are looked at again only behind a gap, which can part a table from columns.
    const again = isApart(from) && tries < LINE_RULES.mostTries;
    const reach = from >= wakes ? reachOf(rows, from, edges, least) : tried;
    if (reach > tried) tries = 0;
    if (reach >= 0 && (again || reach > tried)) {
      tries++;
      let [first, last] = [from, reach];
      for (let i = 1; i <= LINE_RULES.edgeRows; i++) {
        if (from + i < reach && isApart(from + i)) first = from + i;
        if (reach - i >= from && isApart(reach - i + 1)) last = reach - i;
      }
      const columns = last > first ? columnsOf(rows.slice(first, last + 1), rtl, height) : null;
      if (columns) {
        first = takeHeadings(rows, from, first, columns, rtl, height);
        for (const row of rows.slice(from, first)) out.push(row.runs);
        for (const column of rtl ? columns.reverse() : columns) {
          for (const row of readingOrder(column, rtl)) out.push(row);
        }
        from = last + 1;
        [tried, wakes, tries] = [-1, 0, 0];
        continue;
      }
      if (reach > tried) {
        const next = reach + 1;
        const up = next < rows.length ? reachOf(rows, next, edges, least, -1, from) : rows.length;
        [tried, wakes] = [reach, up < 0 ? next : up];
      }
    }
    out.push((rows[from] as Row).runs);
    from++;
  }
  return out;
}

/** An address of e-mail or of a page: it has Latin letters in a text of any script. */
const ADDRESS = /@|\w\.[a-z]/i;

/** Whether most letters of the runs are written from right to left; false when there are none. */
export function runsRightToLeft(runs: readonly TextRun[]): boolean {
  let more = 0;
  for (const { text } of runs) {
    for (const word of text.split(/\s+/)) {
      if (ADDRESS.test(word)) continue;
      for (const letter of word.match(/\p{L}/gu) ?? []) more += isRightToLeft(letter) ? 1 : -1;
    }
  }
  return more > 0;
}
