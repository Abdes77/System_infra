// The check of what the model answers about a picture of a page (TIMPU3). No code can compare a
// value with a picture, so nothing here says "right": every cell is marked as read from a picture,
// and the person who confirms sees it. Refused are only a sentence of our own instructions and what
// does not fit the form. A place is approximate: where the row's box and the column cross. Pure:
// nothing is thrown or logged of what was answered.
import type { Band } from '@erp/intake-docs';
import {
  addColumn,
  answeredTables,
  checkOpening,
  columnOf,
  count,
  highestId,
  openingSchema,
  stored,
} from './answer.ts';
import { setKey } from './bundle.ts';
import { onEachOther, type Rect } from './join.ts';
import { comparable, joinSpaces, sameName } from './names.ts';
import { PICTURE_OPENING_SYSTEM, PICTURE_PIECE_SYSTEM, pictureSchema } from './picture-request.ts';
import { OPENING_SYSTEM, PIECE_SYSTEM } from './request.ts';
import {
  type ExtractedRow,
  type ExtractTable,
  type Layout,
  LIMITS,
  type Notices,
  type PicturePiece,
  type Place,
  type Turn,
} from './types.ts';

// ---------- the first look ----------

/** A column without a name in the answer (`columnOf`): not the model's word. */
const NAMELESS = /^column_\d+$/;

/**
 * `tables`: the known ones. An answered one with the same columns, in any order, is that table;
 * every other is a new one, called `Table <n>`, since no code can look its name up. One with the
 * columns of a found table is new here; the bundle joins the two (bundle.ts).
 */
export function checkPictureOpening(
  object: unknown,
  tables: readonly ExtractTable[],
):
  | { ok: false }
  | { ok: true; tables: ExtractTable[]; layout: Layout; turn: Turn; notices: Notices } {
  const checked = checkOpening(object, []);
  const parsed = openingSchema.safeParse(object);
  if (!checked.ok || !parsed.success) return { ok: false };
  const all = tables.map((table) => ({ ...table, columns: [...table.columns] }));
  const sets = new Set(all.map((table) => setKey(table.columns)));
  const { columns_over_limit: over = 0 } = checked.notices;
  const notices: Notices = {};
  count(notices, 'columns_over_limit', over);
  let highest = highestId(all);
  for (const { columns } of checked.tables) {
    const key = setKey(columns);
    if (sets.has(key)) continue;
    sets.add(key);
    const table: ExtractTable = { id: `t${highest + 1}`, name: '', columns: [] };
    for (const column of columns) {
      if (!addColumn(all, table, column, highest + 1)) count(notices, 'columns_over_limit');
      else if (!NAMELESS.test(column)) count(notices, 'column_named_by_ai');
    }
    if (table.columns.length > 0) highest += 1;
  }
  return { ok: true, tables: all, layout: checked.layout, turn: parsed.data.turn, notices };
}

// ---------- the values ----------

/** A sentence of our instructions with fewer characters could stand in a document. */
const SENTENCE_CHARS = 30;

/** Letters of another width and signs that nobody sees do not make a sentence another one. */
const folded = (text: string): string =>
  comparable(text.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, ''));

/** The sentences of the four system texts, as they are compared: without the sign at their end, so
 * that one copied without it is found too. */
const OUR_SENTENCES: readonly string[] = [
  ...new Set(
    [OPENING_SYSTEM, PIECE_SYSTEM, PICTURE_OPENING_SYSTEM, PICTURE_PIECE_SYSTEM]
      .flatMap((text) => text.split('\n'))
      .flatMap((line) => line.split(/(?<=[.!?]) /))
      .filter((sentence) => sentence.length >= SENTENCE_CHARS)
      .map((sentence) => folded(sentence).replace(/^- |[.!?:]$/g, '')),
  ),
];
const SHORTEST = Math.min(...OUR_SENTENCES.map((sentence) => sentence.length));

function isOurs(text: string): boolean {
  const words = folded(text);
  return words.length >= SHORTEST && OUR_SENTENCES.some((sentence) => words.includes(sentence));
}

/** Signs that turn the direction of what follows. None can be seen in a picture, and with one a person
 * would confirm another value than the one that is written. */
const DIRECTION = /[\u202A-\u202E\u2066-\u2069]/g;

// ---------- the places ----------

/** So many pixels a side may lie outside the picture: a box drawn around the outermost entry. */
const OUTSIDE = 10;

/** The box inside of the picture, in its pixels; null for one that is not there. */
function boxIn({ width, height }: Band, box: readonly number[]): Rect | null {
  if (box.length !== 4 || !box.every(Number.isFinite)) return null;
  const [left, top, right, bottom] = box as [number, number, number, number];
  const near = (value: number, size: number): boolean =>
    value >= -OUTSIDE && value <= size + OUTSIDE;
  if (!near(left, width) || !near(right, width)) return null;
  if (!near(top, height) || !near(bottom, height)) return null;
  const into = (value: number, size: number): number => Math.min(size, Math.max(0, value));
  const rect = {
    x0: into(left, width),
    y0: into(top, height),
    x1: into(right, width),
    y1: into(bottom, height),
  };
  return rect.x0 < rect.x1 && rect.y0 < rect.y1 ? rect : null;
}

interface Sides {
  left: number | null;
  right: number | null;
}

const isIn = ({ left, right }: Sides, width: number): boolean =>
  left !== null && right !== null && left >= 0 && left < right && right <= width;

/** Where the values of a row stand: its box and the column's sides, on the page as the file shows
 * it (`toPage`). */
function placesIn(picture: Band, page: number, rect: Rect | null): (column: Sides) => Place {
  const { width, height } = picture;
  const between = (x0: number, x1: number, y0: number, y1: number): Place => ({
    page,
    box: picture.toPage({ x0: x0 / width, y0: y0 / height, x1: x1 / width, y1: y1 / height }),
  });
  const whole = rect ? between(rect.x0, rect.x1, rect.y0, rect.y1) : between(0, width, 0, height);
  return (column) =>
    rect && isIn(column, width)
      ? between(column.left as number, column.right as number, rect.y0, rect.y1)
      : whole;
}

// ---------- the rows of a piece ----------

interface CellRead {
  text: string;
  place: Place;
  unsure: boolean;
}
interface RowRead {
  row: ExtractedRow;
  /** In pixels of the picture; null for an impossible box. */
  rect: Rect | null;
}

/** The rows without a second one that lies on another and says the same, in whichever table. */
function withoutRepeated(read: readonly RowRead[], tables: readonly ExtractTable[]): RowRead[] {
  // Two tables may have the same columns in another order.
  const orders = new Map(tables.map(({ id, columns }) => [id, [...columns].sort()]));
  const same = new Map<string, number[]>();
  for (const [at, { row, rect }] of read.entries()) {
    if (!rect) continue;
    const key = JSON.stringify(row.cells, orders.get(row.table));
    const list = same.get(key);
    if (list) list.push(at);
    else same.set(key, [at]);
  }
  const repeated = new Set<number>();
  for (const list of same.values()) {
    if (list.length === 1) continue;
    const rects = list.map((at) => read[at]?.rect as Rect);
    for (const { a, b } of onEachOther(rects, rects)) {
      if (a !== b) repeated.add(list[Math.max(a, b)] as number);
    }
  }
  return read.filter((_, at) => !repeated.has(at));
}

/**
 * `picture`: the one that was sent; `height`: of the whole page as drawn. A table, a new one and
 * the limits as in `checkPiece`, with no line to look a name up in.
 */
export function checkPicturePiece(input: {
  piece: PicturePiece;
  object: unknown;
  picture: Band;
  height: number;
  tables: readonly ExtractTable[];
}): { ok: false } | { ok: true; tables: ExtractTable[]; rows: ExtractedRow[]; notices: Notices } {
  const parsed = pictureSchema.safeParse(input.object);
  if (!parsed.success) return { ok: false };
  const { piece, picture, height } = input;
  const notices: Notices = {};
  const { tables, tableOf, namesOf, cellsOf, settle } = answeredTables(input.tables, [], notices);
  const top = piece.kind === 'band' ? Math.round(piece.y0 * height) : 0;
  const read: RowRead[] = [];
  /** By table the columns a row has filled, also with what was refused: a heading was seen. */
  const filledBefore = new Map<ExtractTable, Set<string>>();

  for (const answered of parsed.data.tables) {
    const table = tableOf(answered.table);
    const columns = answered.columns.map(({ name }, at) =>
      columnOf(name, at + 1, table.columns, []),
    );
    const seen = filledBefore.get(table) ?? new Set<string>();
    filledBefore.set(table, seen);

    const kept: {
      rect: Rect | null;
      refused: number[];
      values: { column: number; found: CellRead }[];
    }[] = [];
    for (const { box, cells, unsure } of answered.rows) {
      if (cells.length !== columns.length) {
        count(notices, 'row_shape');
        continue;
      }
      const rect = boxIn(picture, box);
      const placeOf = placesIn(picture, piece.page, rect);
      const doubted = new Set(unsure);
      const refused: number[] = [];
      const values = cells.flatMap((cell, column) => {
        const text = cell === null ? '' : joinSpaces(stored(cell).replace(DIRECTION, ''));
        if (text === '') return [];
        if (isOurs(text)) {
          refused.push(column);
          return [];
        }
        const place = placeOf(answered.columns[column] as Sides);
        return [{ column, found: { text, place, unsure: doubted.has(column) } }];
      });
      count(notices, 'value_not_in_document', refused.length);
      if (values.length > 0) kept.push({ rect, refused, values });
      else count(notices, 'row_shape');
    }

    const filled = new Set(kept.flatMap(({ values }) => values.map(({ column }) => column)));
    const names = namesOf(table, columns, filled);
    // The column that may be filled from headings. Without sides is also a phone number in a list,
    // whose values do not stand one below the other; but a heading's column is the first one of its
    // table, as both first looks ask for it. A whole picture has nothing above it, and it is asked
    // for cards: what one of them lacks is not that of the card before.
    const [first] = table.columns;
    const heading =
      piece.kind === 'band' &&
      first !== undefined &&
      columns.some(({ name }, at) => {
        const { left, right } = answered.columns[at] as Sides;
        return left === null && right === null && sameName(name, first);
      })
        ? first
        : null;
    for (const { rect, refused, values } of kept) {
      const entries = cellsOf(table, names, values);
      if (entries.length === 0) continue;
      for (const { name } of entries) seen.add(name);
      for (const column of refused) seen.add((columns[column] as { name: string }).name);
      const above = heading !== null && !seen.has(heading) ? [heading] : [];
      read.push({
        rect,
        row: {
          id: '',
          table: table.id,
          cells: Object.fromEntries(entries.map(({ name, found }) => [name, found.text])),
          places: Object.fromEntries(
            entries.map(({ name, found: { place, unsure } }) => [
              name,
              { place, from: 'picture' as const, ...(unsure ? { unsure: true as const } : {}) },
            ]),
          ),
          ...(rect && piece.kind === 'band'
            ? { at: { ...rect, y0: top + rect.y0, y1: top + rect.y1 } }
            : {}),
          ...(above.length > 0 ? { above } : {}),
        },
      });
    }
  }

  const once = withoutRepeated(read, tables);
  count(notices, 'row_shape', read.length - once.length);
  count(notices, 'box_impossible', once.filter(({ rect }) => rect === null).length);
  const rows = once.map(({ row }, at) => ({ ...row, id: `${piece.id}.${at + 1}` }));
  settle(rows);
  if (piece.kind === 'whole' && rows.length > LIMITS.cardsPerPicture) {
    count(notices, 'cards_too_many');
  }
  return {
    ok: true,
    // A new table that only a repeated row filled is none.
    tables: tables.filter((table) => table.columns.length > 0),
    rows,
    notices,
  };
}
