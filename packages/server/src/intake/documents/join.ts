// The rows read from pictures of pages, put together (TIMPU3): an entry that two overlapping bands
// both show is one row, and a heading above a band fills the first rows of it. Pure, and the same
// whatever the order the rows come in: they come from several runs. The order of the rows of a
// bundle (bundle.ts) is here too, since a heading is looked for in it.
import { joinSpaces } from './names.ts';
import type { ExtractedRow, RowPlaces } from './types.ts';

// ---------- the order of the bundle ----------

/** A row and what it is ordered by: its page, its smallest line, then the numbers of its id. */
export interface Ordered {
  row: ExtractedRow;
  page: number;
  line: number;
  numbers: number[];
}

/** Whether a row was read from a picture: the id of its piece says so (pictures.ts). */
export const isPictureRow = ({ id }: ExtractedRow): boolean => /^[bw]\d/.test(id);

function ordered(row: ExtractedRow): Ordered {
  const numbers = (row.id.match(/\d+/g) ?? []).map(Number);
  let page = Number.POSITIVE_INFINITY;
  let line = Number.POSITIVE_INFINITY;
  // Not by its places: the value of a heading has its place where the heading is, perhaps in a line.
  if (isPictureRow(row)) return { row, page: numbers[0] as number, line, numbers };
  for (const { place } of Object.values(row.places)) {
    if (place.line === undefined || place.line >= line) continue;
    line = place.line;
    page = place.page;
  }
  return { row, page, line, numbers };
}

function compareRows(a: Ordered, b: Ordered): number {
  // Not a difference: two rows without a line are both at infinity.
  if (a.page !== b.page) return a.page < b.page ? -1 : 1;
  if (a.line !== b.line) return a.line < b.line ? -1 : 1;
  const length = Math.max(a.numbers.length, b.numbers.length);
  for (let i = 0; i < length; i++) {
    const by = (a.numbers[i] ?? -1) - (b.numbers[i] ?? -1);
    if (by !== 0) return by;
  }
  return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0;
}

/** The rows as the bundle has them, each id once. */
export function inOrder(rows: readonly ExtractedRow[]): Ordered[] {
  const seen = new Set<string>();
  return rows
    .map(ordered)
    .sort(compareRows)
    .filter(({ row }) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    });
}

// ---------- boxes that lie on each other ----------

/** In pixels; its sides are in order. */
export type Rect = NonNullable<ExtractedRow['at']>;

/** Two boxes, by their index in the two lists, and how much of the smaller and of the larger one
 * both share. */
export interface Pair {
  a: number;
  b: number;
  ofSmaller: number;
  ofLarger: number;
}

/** With so many boxes of the other list at one place, the last ones, a box is compared. No page has
 * as many entries side by side; an answer of nonsense must not cost each with each. */
const TOGETHER = 50;

const area = ({ x0, y0, x1, y1 }: Rect): number => (x1 - x0) * (y1 - y0);

function shared(a: Rect, b: Rect): number {
  const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const height = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return width > 0 && height > 0 ? width * height : 0;
}

/** How many of the boxes stand at one place of an axis, on average. */
function density(boxes: readonly Rect[], from: 'x0' | 'y0', to: 'x1' | 'y1'): number {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (const box of boxes) {
    first = Math.min(first, box[from]);
    last = Math.max(last, box[to]);
    sum += box[to] - box[from];
  }
  return sum / (last - first);
}

/**
 * The boxes of `a` and `b` that share at least half of the smaller one. Not each with each: both
 * lists are gone through along the axis on which fewer stand at one place, and a box is compared
 * with those of the other list that have not ended where it begins.
 */
export function onEachOther(a: readonly Rect[], b: readonly Rect[]): Pair[] {
  const pairs: Pair[] = [];
  if (a.length === 0 || b.length === 0) return pairs;
  const all = [
    ...a.map((box, index) => ({ box, index, ofA: true })),
    ...b.map((box, index) => ({ box, index, ofA: false })),
  ];
  const boxes = all.map(({ box }) => box);
  const down = density(boxes, 'y0', 'y1') <= density(boxes, 'x0', 'x1');
  const [from, to, beside] = down ? (['y0', 'y1', 'x0'] as const) : (['x0', 'x1', 'y0'] as const);
  // Of boxes at the same place the first of both lists come first, so that they meet.
  all.sort(
    (p, q) => p.box[from] - q.box[from] || p.box[beside] - q.box[beside] || p.index - q.index,
  );
  const openA: typeof all = [];
  const openB: typeof all = [];
  for (const one of all) {
    const others = one.ofA ? openB : openA;
    const still: typeof all = [];
    while (still.length < TOGETHER) {
      const other = others.pop();
      if (!other) break;
      // One that has ended has ended for all that follow, too.
      if (other.box[to] <= one.box[from]) continue;
      still.push(other);
      const both = shared(one.box, other.box);
      const ownArea = area(one.box);
      const otherArea = area(other.box);
      const ofSmaller = both / Math.min(ownArea, otherArea);
      if (ofSmaller < 0.5) continue;
      const [first, second] = one.ofA ? [one, other] : [other, one];
      pairs.push({
        a: first.index,
        b: second.index,
        ofSmaller,
        ofLarger: both / Math.max(ownArea, otherArea),
      });
    }
    while (still.length > 0) others.push(still.pop() as (typeof all)[number]);
    (one.ofA ? openA : openB).push(one);
  }
  return pairs;
}

// ---------- the overlap of two pieces ----------

interface InBand {
  row: ExtractedRow;
  at: Rect;
}
/** A band and its rows; `top` and `bottom` in pixel rows of the page as drawn and turned. */
interface Shown {
  top: number;
  bottom: number;
  rows: InBand[];
}

/** The bands of each page and turn, from top to bottom. */
function bandsOf(rows: readonly ExtractedRow[]): Shown[][] {
  const pages = new Map<string, Map<string, Shown>>();
  for (const row of rows) {
    const [, page, top, bottom] = /^b(\d+-\d+)-(\d+)-(\d+)\.\d+$/.exec(row.id) ?? [];
    if (!row.at || page === undefined) continue;
    const bands = pages.get(page) ?? new Map<string, Shown>();
    pages.set(page, bands);
    const key = `${top}-${bottom}`;
    const band = bands.get(key) ?? { top: Number(top), bottom: Number(bottom), rows: [] };
    bands.set(key, band);
    band.rows.push({ row, at: row.at });
  }
  return [...pages.values()].map((bands) =>
    [...bands.values()].sort((a, b) => a.top - b.top || a.bottom - b.bottom),
  );
}

/** Two rows that are perhaps one entry; `upper` is of the band that begins higher. */
interface Twins {
  upper: ExtractedRow;
  lower: ExtractedRow;
  /** Which of them is seen farther from the edge that cuts its band. */
  keep: 'upper' | 'lower';
  /** The edge went through the entry, as the boxes show, and the other row lacks lines of it. */
  isCut: boolean;
  pair: Pair;
}

/** The row that is dropped, and the lines its band could not show of the entry, if any: the last
 * ones of the upper band, the first ones of the lower. */
interface Dropped {
  row: ExtractedRow;
  lacks: 'end' | 'beginning' | null;
}

/** So many pixels a side of a box may lie off: as far as one may lie outside its picture. */
const NEAR = 10;

/** Whether an edge cut the entry: the box of the dropped row ends at the edge, and that of the row
 * that stays goes on beyond it. `toEdge` and `beyond`: how far. */
const isCutAt = (toEdge: number, beyond: number): boolean => toEdge <= NEAR && beyond > NEAR;

function twinsOf(upper: Shown, lower: Shown): Twins[] {
  const above = upper.rows.filter(({ at }) => at.y1 > lower.top);
  const below = lower.rows.filter(({ at }) => at.y0 < upper.bottom);
  const boxes = (rows: readonly InBand[]): Rect[] => rows.map(({ at }) => at);
  return onEachOther(boxes(above), boxes(below)).map((pair) => {
    const [a, b] = [above[pair.a] as InBand, below[pair.b] as InBand];
    const [toTop, toBottom] = [b.at.y0 - lower.top, upper.bottom - a.at.y1];
    const rows = { upper: a.row, lower: b.row, pair };
    return toTop > toBottom
      ? { ...rows, keep: 'lower', isCut: isCutAt(toBottom, b.at.y1 - upper.bottom) }
      : { ...rows, keep: 'upper', isCut: isCutAt(toTop, lower.top - a.at.y0) };
  });
}

/** For each row that stays of two the other one. `rows` in the order of the bundle. */
function joined(rows: readonly ExtractedRow[]): Map<ExtractedRow, Dropped> {
  const twins: Twins[] = [];
  for (const bands of bandsOf(rows)) {
    for (const [at, upper] of bands.entries()) {
      for (let next = at + 1; next < bands.length; next++) {
        const lower = bands[next] as Shown;
        if (lower.top >= upper.bottom) break;
        for (const one of twinsOf(upper, lower)) twins.push(one);
      }
    }
  }
  const place = new Map(rows.map((row, at) => [row, at]));
  const placeOf = (row: ExtractedRow): number => place.get(row) as number;
  twins.sort(
    (a, b) =>
      b.pair.ofSmaller - a.pair.ofSmaller ||
      b.pair.ofLarger - a.pair.ofLarger ||
      placeOf(a.upper) - placeOf(b.upper) ||
      placeOf(a.lower) - placeOf(b.lower),
  );
  const taken = new Set<ExtractedRow>();
  const kept = new Map<ExtractedRow, Dropped>();
  for (const { upper, lower, keep, isCut } of twins) {
    if (taken.has(upper) || taken.has(lower)) continue;
    taken.add(upper).add(lower);
    if (keep === 'upper') kept.set(upper, { row: lower, lacks: isCut ? 'beginning' : null });
    else kept.set(lower, { row: upper, lacks: isCut ? 'end' : null });
  }
  return kept;
}

/** A value as two readings of it are compared. Capitals make no other word (`SOUP` and `Soup`), but
 * they make another unit or sign (`mg` and `MG`), and those are short. */
const asRead = (text: string): string =>
  joinSpaces(text)
    .normalize('NFC')
    .replace(/\p{L}{4,}/gu, (word) => word.toLowerCase());

/**
 * Whether the value that stays says all that the dropped one says: both are the same, or the edge
 * cut lines off the dropped one. An edge is horizontal, so what is left is whole lines: the
 * beginning of the value or its end, up to a space. What it lacks has to have a letter: without one
 * it is a sign or a part of a number (`1/2` of `1 1/2`), which stands on the same line.
 */
function covers(own: string, other: string, lacks: Dropped['lacks']): boolean {
  const [whole, part] = [asRead(own), asRead(other)];
  if (whole === part) return true;
  if (lacks === 'end') {
    return whole.startsWith(`${part} `) && /\p{L}/u.test(whole.slice(part.length));
  }
  if (lacks === 'beginning') {
    return whole.endsWith(` ${part}`) && /\p{L}/u.test(whole.slice(0, -part.length));
  }
  return false;
}

/** The row that stays, unsure where the other reading said something else: one of the two is wrong,
 * or they were two entries. No code can tell which, so the person has to look. The whole row, when
 * the other has a column that this one has not, since an empty cell cannot be marked, and when the
 * other is of another table: its columns say something else of the same values. */
function withDoubt(row: ExtractedRow, twin: Dropped | undefined): ExtractedRow {
  if (!twin) return row;
  const { row: dropped, lacks } = twin;
  const names = Object.keys(row.cells);
  const doubted = new Set<string>(dropped.table === row.table ? [] : names);
  for (const [name, other] of Object.entries(dropped.cells)) {
    const own = cellOf(row, name);
    if (!own) for (const one of names) doubted.add(one);
    else if (!covers(own.text, other, lacks)) doubted.add(name);
  }
  if (doubted.size === 0) return row;
  const places = [...doubted].map((name) => [name, { ...row.places[name], unsure: true as const }]);
  return { ...row, places: { ...row.places, ...Object.fromEntries(places) } };
}

// ---------- a heading above the piece ----------

interface CellRead {
  text: string;
  place: RowPlaces[string];
}

function cellOf({ cells, places }: ExtractedRow, name: string): CellRead | undefined {
  if (!Object.hasOwn(cells, name) || !Object.hasOwn(places, name)) return undefined;
  return { text: cells[name] as string, place: places[name] as RowPlaces[string] };
}

/** A column that a row names in `above`. */
interface Column {
  /** Two entries next to each other have the same value: it divides them, as a heading does. */
  divides: boolean;
  last?: CellRead;
}

const pieceOf = ({ id }: ExtractedRow): string => id.slice(0, id.lastIndexOf('.'));

/** By table and name. Neighbours of one piece only: an entry that two bands gave with boxes too
 * different to be joined is no second one. */
function columnsAbove(rows: readonly ExtractedRow[]): Map<string, Map<string, Column>> {
  const tables = new Map<string, Map<string, Column>>();
  for (const { table, above = [] } of rows) {
    const columns = tables.get(table) ?? new Map<string, Column>();
    for (const name of above) columns.set(name, { divides: false });
    tables.set(table, columns);
  }
  const before = new Map<string, ExtractedRow>();
  for (const row of rows) {
    const earlier = before.get(row.table);
    before.set(row.table, row);
    if (!earlier) continue;
    for (const [name, column] of tables.get(row.table) as Map<string, Column>) {
      const text = column.divides ? undefined : cellOf(row, name)?.text;
      if (text === undefined || text !== cellOf(earlier, name)?.text) continue;
      column.divides = pieceOf(earlier) === pieceOf(row);
    }
  }
  return tables;
}

/**
 * Each cell named in `above` with the value of the nearest earlier row of its table, unsure, where
 * the column divides the entries. Any other stays empty: the name of the entry before is a wrong
 * value, and worse than none. The other reading of the same entry (`twins`) is the nearest of all: a
 * heading may stand between it and the row before. `rows` in the order of the bundle.
 */
function underHeadings(
  rows: readonly ExtractedRow[],
  twins: ReadonlyMap<ExtractedRow, Dropped>,
): ExtractedRow[] {
  const tables = columnsAbove(rows);
  return rows.map((row) => {
    const columns = tables.get(row.table) as Map<string, Column>;
    const twin = twins.get(row)?.row;
    const found = (row.above ?? []).flatMap((name) => {
      if (Object.hasOwn(row.cells, name)) return [];
      const other = twin?.table === row.table ? cellOf(twin, name) : undefined;
      const column = columns.get(name);
      const cell = other ?? (column?.divides ? column.last : undefined);
      return cell ? [{ name, cell }] : [];
    });
    const whole: ExtractedRow =
      found.length === 0
        ? row
        : {
            ...row,
            cells: {
              ...row.cells,
              ...Object.fromEntries(found.map(({ name, cell }) => [name, cell.text])),
            },
            places: {
              ...row.places,
              ...Object.fromEntries(
                found.map(({ name, cell }) => [name, { ...cell.place, unsure: true as const }]),
              ),
            },
          };
    for (const [name, column] of columns) column.last = cellOf(whole, name) ?? column.last;
    return whole;
  });
}

/**
 * The rows with those that two overlapping bands both gave once, and with the headings that stand
 * above a band. In the order of the bundle; without a row from a picture they are given back as they
 * came.
 */
export function joinPictures(rows: readonly ExtractedRow[]): ExtractedRow[] {
  if (!rows.some(isPictureRow)) return [...rows];
  const all = inOrder(rows).map(({ row }) => row);
  const twins = joined(all);
  const dropped = new Set([...twins.values()].map(({ row }) => row));
  const kept = all.filter((row) => !dropped.has(row));
  return underHeadings(kept, twins).map((row, at) =>
    withDoubt(row, twins.get(kept[at] as ExtractedRow)),
  );
}
