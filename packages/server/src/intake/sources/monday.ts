// The source `monday` (docs/design/part-40-sources.md section 4; Q40.287 to Q40.290): what a
// monday.com account holds, as tables of text cells. The connector (connectors/types/monday.ts) makes
// the requests; monday-cells.ts says what columns and values mean. Here: which objects there are, how
// a list is read to its end, and what only the question shows to be wrong. One call a page, always. A
// row nobody reads is noticed by nobody, so what cannot be read whole ends with a code.
//
// Objects. Every active board, by its id. The subitems of a classic board stand on a hidden board of
// their own: `<parent>.<child>`, read in monday-subitems.ts. A multi-level board holds its lower
// levels itself.
//
// Lists by page number (boards, users) move when an entry comes or goes. So each question also asks
// for the ids of the page before, whose last one must be the last one handed on.
//
// A board is read by the vendor's cursor, which stands in this file's own (`Place`) beside the object,
// the time of its first request, the largest limit the budget allows and a digest of the types of the
// columns. The first page asks for a fifth of the size: it shows what a row costs before a large page
// is asked for. A cursor is refused without a request under another object, and 60 minutes after its
// first request. What a read over many cursors counts, and when a board is read group by group or
// refused, is in monday-long.ts with its own known limits; its state (`course`) stands in the cursor.
//
// Known limits:
// - What changed is `full`: each read of changes costs a whole read.
// - Deleted and archived items, and archived boards, are neither named nor counted.
// - Whether `updated_at` moves with a link, a comment or a subitem, no page says. If it does not, a
//   caller that compares `changedAt` misses that change.
// - The runner never raises a size it halved, so one dense stretch makes the rest of a board dearer.
// - The calls a day depend on the plan, and no header shows what is left. A spent day ends the read
//   with `quota_spent`, or with HTTP 429 as `rate_limited` until the runner gives up.
// - A first page that costs more than the budget of a minute. Refused with HTTP 429 the runner sees the
//   status only and waits for what never fits; inside a 200 with `r=0` the connector reads it as
//   `rate_limited`, with the same end.
// - The API version is pinned (`MONDAY_VERSION`), and from 2027-04 the vendor takes OAuth 2.1 tokens
//   only: no page says whether a pasted token still works then.
import { createHash } from 'node:crypto';
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { cellOf, cleanText, isoTime } from './cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  type PageQuery,
  type ReadQuery,
  type SourceContext,
  type SourceObject,
  type SourcePage,
  type SourceUser,
} from './define.ts';
import {
  askedColumns,
  boardFields,
  childBoardsIn,
  ID_FIELD,
  idText,
  isObject,
  isSameId,
  type MondayNotice,
  PARENT_FIELD,
  rowReader,
  savedTypes,
  sumNotices,
} from './monday-cells.ts';
import {
  COURSE,
  COURSE_LIMITS,
  type CourseLimits,
  limitsAt,
  newCourse,
  type Refused,
  type Seen,
  type Step,
  stepAfter,
  stepAfterDeath,
} from './monday-long.ts';
import { readSubitems } from './monday-subitems.ts';
import type { Cell } from './table.ts';

/** Rows of a page, and the largest page the vendor gives. */
const PAGE = 500;
/** The first page of a board asks for this part of the size. */
const FIRST_PART = 5;
/** Parents of one call for subitems. */
const PARENTS = 100;
/** The vendor's cursor dies 60 minutes after the first request of its list. */
const CURSOR_LIFE_MS = 3_600_000;
/** The most points one query may cost at the vendor. */
const QUERY_POINTS = 5_000_000;
/** The smallest budget of a minute the vendor's page names, for an answer that names none. */
const SMALLEST_BUDGET = 1_000_000;
/** The part of the budget a page may cost: the rest is for a denser page and the customer's tools. */
const BUDGET_PART = 0.8;
/** The window of the vendor's limits. */
const MINUTE_MS = 60_000;

type Failure = Extract<Outcome<never>, { ok: false }>;
export const failed = (code: Failure['code']): Failure => ({ ok: false, code });
export const good = <T>(value: T): Outcome<T> => ({ ok: true, value });

// ---------- the objects ----------

const ID = /^[1-9]\d{0,18}$/;

/** A board, or the board of the subitems of one. */
interface Key {
  board: string;
  child: string | null;
}

/** What an object's key names; `null` for one this source cannot have given. */
function keyIn(object: string): Key | null {
  const [board = '', child, ...more] = object.split('.');
  if (!ID.test(board) || more.length > 0) return null;
  if (child === undefined) return { board, child: null };
  return ID.test(child) && child !== board ? { board, child } : null;
}

// ---------- the cursors ----------

const PLACE = z
  .strictObject({
    object: z.string(),
    /**
     * The vendor's own cursor; the connector checks it once more before it is sent. `null`: a first
     * page is asked for, of the next group or of what begins anew, or nothing more at all.
     */
    at: z.string().min(1).nullable(),
    /** When the first request of the vendor's cursor was made, in milliseconds. */
    from: z.int(),
    /** The largest limit a request may have, by the cost of the first page. */
    cap: z.int().min(1).max(PAGE),
    /** A digest of the vendor's types of the saved columns. */
    types: z.string().min(1),
    /** What was counted, and which part of the board is read. */
    course: COURSE,
  })
  .refine(({ at, course: { refused, group, died } }) =>
    at === null ? refused || group !== null || died > 0 : !refused,
  );
/** Where the read of a board stands. It holds no text of the customer's. */
export type Place = z.infer<typeof PLACE>;

/** A cursor as it was written here; anything else is `cursor_expired`, and is read anew. */
export function parsed<T>(schema: z.ZodType<T>, cursor: string): Outcome<T> {
  try {
    const place = schema.safeParse(JSON.parse(cursor));
    if (place.success) return good(place.data);
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

/** The one reader of the cursor of `read`: a place in another object is none. */
export function placeIn(object: string, cursor: string): Outcome<Place> {
  const place = parsed(PLACE, cursor);
  return place.ok && place.value.object !== object ? failed('cursor_expired') : place;
}
/** The one writer of it. */
export const cursorOf = (place: Place): string => JSON.stringify(place);

/** A clock that ran backwards by as much says no more about the cursor than one that ran on. */
export const isDead = ({ at, from }: Place, now: Date): boolean =>
  at !== null && Math.abs(now.getTime() - from) >= CURSOR_LIFE_MS;

// ---------- one answer ----------

/**
 * What an operation gave, or the code for it; `null` for an empty body on the first page, which is "no
 * rows, finished". `asked`: how many rows were asked for. A field limit goes with fewer of them; at one
 * only time helps.
 */
export function answered(
  answer: CallOutcome,
  asked: number,
  first: boolean,
): Outcome<JsonObject | null> {
  if (!answer.ok) return failed(answer.code);
  const { value } = answer;
  if (value.empty === true) return first ? good(null) : failed('bad_answer');
  if (value.field_limit === true) return failed(asked > 1 ? 'too_large' : 'rate_limited');
  return good(value);
}

/** A list of objects; `null` when it is none, or has more of them than were asked for. */
export function listIn(
  value: Json | undefined,
  most = Number.POSITIVE_INFINITY,
): JsonObject[] | null {
  if (!Array.isArray(value) || value.length > most) return null;
  return value.every(isObject) ? (value as JsonObject[]) : null;
}

/** The board of an answer, held against the one that was asked for. */
export function boardIn(value: Json | undefined, id: string): Outcome<JsonObject> {
  if (!isObject(value) || value.id !== id) return failed('bad_answer');
  return value.state === 'active' ? good(value) : failed('not_found');
}
/** The same for an object of its own: the id of a document or of a board of subitems is none. */
export function ownBoardIn(value: Json | undefined, id: string): Outcome<JsonObject> {
  const board = boardIn(value, id);
  return board.ok && board.value.type !== 'board' ? failed('not_found') : board;
}

// ---------- lists by page number ----------

/** The limits of a list, tried one after the other; each divides the one before. */
const LIMITS = [500, 100, 50, 25, 5, 1];

const LIST_PLACE = z
  .strictObject({
    list: z.enum(['boards', 'users']),
    page: z.int().min(1).max(1_000_000),
    limit: z.int().refine((limit) => LIMITS.includes(limit)),
    /** The last id that was handed on, from the second page on. */
    last: z.string().regex(ID).optional(),
  })
  .refine(({ page, last }) => (page === 1) === (last === undefined));
type ListPlace = z.infer<typeof LIST_PLACE>;

/** The largest page of each list: the vendor names none for boards. */
const LARGEST = { boards: 100, users: 500 } as const;
const OPERATION = { boards: 'import_objects', users: 'import_users' } as const;

/**
 * One page of a list by number. It ends at an empty page: a short one may be the vendor's own limit.
 * An answer that is too large gives a page without rows, after which fewer are asked for from the same
 * place on: nobody else would ask for less, since the runner halves the pages of rows only.
 */
async function listPage(
  ctx: SourceContext,
  list: ListPlace['list'],
  { cursor }: PageQuery,
): Promise<Outcome<{ rows: JsonObject[]; cursor: string | null }>> {
  const first: ListPlace = { list, page: 1, limit: LARGEST[list] };
  const read = cursor === null ? good(first) : parsed(LIST_PLACE, cursor);
  if (!read.ok) return read;
  const { page, limit, last } = read.value;
  if (read.value.list !== list || limit > LARGEST[list]) return failed('cursor_expired');
  const onwards = (place: Omit<ListPlace, 'list'>) => JSON.stringify({ list, ...place });

  const answer = await ctx.call(OPERATION[list], { limit, page });
  // An empty body is no list, on the first page either: no boards, or no users, without a word.
  const given = answered(answer, limit, false);
  if (!given.ok) {
    const smaller = LIMITS.find((one) => one < limit);
    if (given.code !== 'too_large' || smaller === undefined) return given;
    const place = { page: ((page - 1) * limit) / smaller + 1, limit: smaller, last };
    return good({ rows: [], cursor: onwards(place) });
  }
  const rows = listIn(given.value?.rows, limit);
  if (rows === null) return failed('bad_answer');
  if (last !== undefined) {
    const before = given.value?.before;
    // The connector cannot see that it was asked for.
    if (!Array.isArray(before)) return failed('bad_answer');
    if (before.at(-1) !== last) return failed('cursor_expired');
  }
  if (!rows.every(({ id }) => typeof id === 'string' && ID.test(id))) return failed('bad_answer');
  const end = rows.at(-1);
  if (end === undefined) return good({ rows, cursor: null });
  const once = [...new Map(rows.map((row) => [row.id, row])).values()];
  return good({ rows: once, cursor: onwards({ page: page + 1, limit, last: end.id as string }) });
}

/** The calls a board of `rows` rows takes when no page asks for more than `cap`. */
export function callsFor(rows: number, cap: number): number {
  const first = Math.ceil(PAGE / FIRST_PART);
  return rows <= first ? 1 : 1 + Math.ceil((rows - first) / cap);
}

/** The objects of one board of the list: the board, and its subitems where they stand on another. */
function objectsOf(board: JsonObject): Outcome<{ items: SourceObject[]; notices: MondayNotice[] }> {
  const id = board.id as string;
  const label = textIn(board.name) || id;
  const count = countIn(board.items_count);
  const items: SourceObject[] = [];
  const notices: MondayNotice[] = [];
  const add = (key: string, name: string, rows: number | null, cap: number) => {
    items.push({ key, label: name, idField: ID_FIELD, count: rows, changes: 'full' });
    const calls = callsFor(count ?? 0, cap);
    // The one more asks for its fields.
    if (calls > COURSE_LIMITS.long)
      notices.push({ code: 'calls_needed', object: key, count: calls + 1 });
  };
  add(id, label, count, PAGE);

  const columns = listIn(board.columns);
  if (columns === null) return failed('bad_answer');
  // Every level of a multi-level board is a row of the board itself.
  if (board.hierarchy_type === 'multi_level') return good({ items, notices });
  const seen = new Set<string>();
  for (const column of columns) {
    const title = textIn(column.title) || textIn(column.id);
    if (title === '') return failed('bad_answer');
    const boards = childBoardsIn(column.settings);
    if (boards === null || !boards.every((one) => ID.test(one))) {
      // Subitems nobody can list: said, since a table would be missing without a word.
      notices.push({ code: 'settings_unreadable', object: id, column: title, count: 1 });
      continue;
    }
    for (const child of boards.filter((one) => one !== id)) {
      const key = `${id}.${child}`;
      // Two columns that name one board make one table, or its rows would come twice.
      if (seen.has(key)) continue;
      seen.add(key);
      add(key, `${label} / ${title}`, null, PARENTS);
    }
  }
  return good({ items, notices });
}

const textIn = (value: Json | undefined): string =>
  typeof value === 'string' ? cleanText(value) : '';
export const countIn = (value: Json | undefined): number | null =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;

// ---------- the rows of a board ----------

/** The rows the next request asks for: `size` is what the runner wants, `cap` what may be paid. */
const limitOf = (size: number, cap: number | null): number =>
  Math.max(1, cap === null ? Math.ceil(size / FIRST_PART) : Math.floor((cap * size) / PAGE));

const numberIn = (value: Json | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** The points one page may cost, by the budget of a minute. */
const spendable = (budget: Json | undefined): number =>
  BUDGET_PART * Math.min(numberIn(budget) ?? SMALLEST_BUDGET, QUERY_POINTS);

/**
 * The largest limit whose cost, at the price of a row of the first page, stays under eight tenths of
 * what may be spent. A dearer query is refused, and nobody would ask for less after an HTTP 429.
 */
export function capBy({ cost, budget }: JsonObject, asked: number): number {
  const price = (numberIn(cost) ?? 0) / asked;
  if (!(price > 0)) return PAGE;
  return Math.min(PAGE, Math.max(1, Math.ceil(spendable(budget) / price) - 1));
}

/**
 * How long to wait before the next request, which asks for `next` rows after a page of `asked`. The
 * connector's `waitMs` looks at a page like the last one; a larger one may cost more than what is
 * left of the minute, and then the wait lasts until it turns.
 */
export function waitBefore(answer: JsonObject, asked: number, next: number): number | undefined {
  const waitMs = numberIn(answer.waitMs) ?? undefined;
  const [cost, left] = [numberIn(answer.cost), numberIn(answer.left)];
  if (cost === null || left === null || (cost / asked) * next <= left) return waitMs;
  return Math.max(waitMs ?? 0, numberIn(answer.resetMs) ?? MINUTE_MS);
}

/** The limits of a read whose next pages, of `next` rows, cost what this one of `asked` shows. */
export function limitsBy(
  { cost, budget }: JsonObject,
  asked: number,
  next: number,
  most: CourseLimits = COURSE_LIMITS,
): CourseLimits {
  const page = ((numberIn(cost) ?? 0) / asked) * next;
  return page > 0 ? limitsAt((numberIn(budget) ?? SMALLEST_BUDGET) / page, most) : most;
}

/**
 * `waitBefore` after an answer that names no cost of its own: `next` rows, each at the highest price
 * at which `cap` is still the largest page.
 */
export const waitByCap = (answer: JsonObject, cap: number, next: number): number | undefined =>
  waitBefore({ ...answer, cost: spendable(answer.budget) }, cap, next);

/** One digest for the types of the columns: as text they could fill the cursor. */
export const digestOf = (types: readonly string[]): string =>
  createHash('sha256').update(JSON.stringify(types)).digest('base64url').slice(0, 22);

/** The groups of a board, each once; `null` when one has an id that cannot be asked for. */
export function groupsIn(value: Json | undefined): string[] | null {
  const ids = new Set<string>();
  for (const { id } of listIn(value) ?? []) {
    // The connector takes no other: a longer one, or one that looks like a placeholder.
    if (typeof id !== 'string' || id === '' || id.length > 200 || id.includes('{{')) return null;
    ids.add(id);
  }
  return [...ids];
}

/** The rows of a page as they are counted. */
const seenIn = (rows: readonly JsonObject[]): Seen[] => {
  const byId = new Map<string, Seen>();
  for (const { id: given, created_at: created, updated_at: updated, parent_item: over } of rows) {
    const id = idText(given);
    if (id === null) continue;
    byId.set(id, {
      id,
      created: isoTime(created),
      updated: isoTime(updated),
      top: !isObject(over),
    });
  }
  return [...byId.values()];
};

/** The rows of a page as cells; one that came twice counts once, as it came last. */
export function pageOf(
  q: ReadQuery,
  rows: readonly JsonObject[],
  columns: Json | undefined,
): Outcome<Omit<SourcePage, 'cursor'>> {
  const byId = new Map<string, JsonObject>();
  for (const row of rows) {
    const id = idText(row.id);
    if (id === null) return failed('bad_answer');
    const before = byId.get(id);
    if (before !== undefined && !isSameId(before.id, row.id)) return failed('bad_answer');
    byId.set(id, row);
  }
  const cellsOf = rowReader(q.object, q.fields, columns);
  const table: Cell[][] = [];
  const notices: MondayNotice[] = [];
  for (const row of byId.values()) {
    const read = cellsOf(row);
    if (!read.ok) return read;
    table.push(read.value.cells);
    notices.push(...read.value.notices);
  }
  return good({
    table: { name: q.object, columns: q.fields.map((field) => field.column), rows: table },
    ids: [...byId.keys()],
    changedAt: [...byId.values()].map((row) => isoTime(row.updated_at)),
    ...(notices.length > 0 && { notices: sumNotices(notices) }),
  });
}

/** A page without rows, after which the read goes on at `place`; `null`: it is finished. */
function emptyPage(
  q: ReadQuery,
  place: Place | null,
  notices: MondayNotice[] = [],
): Outcome<SourcePage> {
  const page = pageOf(q, [], []);
  if (!page.ok) return page;
  const cursor = place === null ? null : cursorOf(place);
  return good({ ...page.value, cursor, ...(notices.length > 0 && { notices }) });
}

/** For an answer without a body: it is taken for no rows, and nothing says that there are none. */
export const unsaid = (object: string): MondayNotice[] => [
  { code: 'rows_not_compared', object, count: 1 },
];

/** The answer for a board that is too long: why, and a place where only `too_large` follows. */
const tooLong = (q: ReadQuery, place: Place, step: Refused) =>
  emptyPage(q, { ...place, at: null, course: step.course }, [
    { code: 'board_too_long', object: q.object, count: step.calls },
  ]);

/** What the end of a read has to say of its rows. */
export const endNotices = (object: string, step: Step): MondayNotice[] => {
  if (step.to !== 'end') return [];
  const { moved, notCompared } = step;
  return [
    ...(moved > 0 ? [{ code: 'rows_moved' as const, object, count: moved }] : []),
    ...(notCompared > 0
      ? [{ code: 'rows_not_compared' as const, object, count: notCompared }]
      : []),
  ];
};

/**
 * One page of a board, whole or with every level, or of one of its groups. `since` changes nothing:
 * the caller compares.
 */
async function readBoard(
  ctx: SourceContext,
  q: ReadQuery,
  id: string,
  place: Place | null,
): Promise<Outcome<SourcePage>> {
  const at = place?.at ?? null;
  const group = place?.course.group ?? null;
  const limit = limitOf(q.size, at === null ? null : (place?.cap ?? null));
  const allLevels = q.fields.some((field) => field.key === PARENT_FIELD);
  // Only a classic board is read by groups, so the fields are of another time.
  if (group !== null && allLevels) return failed('cursor_expired');
  const answer = await ctx.call('import_page', {
    board: id,
    limit,
    columns: askedColumns(q.fields),
    ...(allLevels && { all_levels: true }),
    ...(group !== null && { group }),
    ...(at !== null && { cursor: at }),
  });
  const given = answered(answer, limit, place === null);
  if (!given.ok) {
    if (given.code !== 'cursor_expired' || place === null || at === null) return given;
    const step = stepAfterDeath(place.course, limit);
    if (step === null) return given;
    if (step.to === 'refused') return tooLong(q, place, step);
    // One call a page: the next question asks for the first page.
    return emptyPage(q, { ...place, at: null, course: step.course });
  }
  if (given.value === null) return emptyPage(q, null, unsaid(q.object));

  const board = ownBoardIn(given.value.board, id);
  if (!board.ok) return board;
  // A group that is gone has no page: it is passed over.
  const gone = group !== null && given.value.group_gone === true;
  const rows = gone ? [] : listIn(given.value.rows, limit);
  const next = gone ? null : given.value.next;
  if (rows === null || (next !== null && typeof next !== 'string')) return failed('bad_answer');
  // Another group's page, an empty one too, would pass for the end of this one.
  if (!gone && given.value.group !== (group ?? undefined)) return failed('bad_answer');
  // The place just used would be read without end.
  if (next !== null && next === at) return failed('bad_answer');
  // A cursor of another board, taken by the vendor, would give its rows under this name.
  if (!rows.every((row) => isObject(row.board) && row.board.id === id)) return failed('bad_answer');
  if ((board.value.hierarchy_type === 'multi_level') !== allLevels) return failed('cursor_expired');
  const saved = savedTypes(q.fields, board.value.columns);
  if (!saved.ok) return saved;
  const types = digestOf(saved.value);
  if (place !== null && place.types !== types) return failed('cursor_expired');
  const groups = groupsIn(board.value.groups);
  if (groups === null && group !== null) return failed('bad_answer');

  const page = pageOf(q, rows, board.value.columns);
  if (!page.ok) return page;
  const now: Omit<Place, 'at' | 'course'> = {
    object: q.object,
    from: at === null || place === null ? ctx.now.getTime() : place.from,
    // The first page of a later group may name no cost: that does not lift what is known.
    cap: Math.min(place?.cap ?? PAGE, at === null && !gone ? capBy(given.value, limit) : PAGE),
    types,
  };
  const following = limitOf(q.size, now.cap);
  const course = place?.course ?? newCourse(countIn(board.value.items_count), ctx.now);
  const step = stepAfter(
    course,
    {
      rows: seenIn(rows),
      more: next !== null,
      first: at === null,
      groups: allLevels ? [] : (groups ?? []),
      levels: allLevels,
      limit: following,
    },
    limitsBy(given.value, limit, following),
  );
  if (step.to === 'refused') return tooLong(q, { ...now, at: null, course: step.course }, step);

  const asked = { next: following, start: limitOf(q.size, null), end: 0 }[step.to];
  const waitMs = waitBefore(given.value, limit, asked);
  const kept = step.to === 'start' && !step.rowsKept ? pageOf(q, [], []) : page;
  if (!kept.ok) return kept;
  const notices = [
    ...((kept.value.notices ?? []) as MondayNotice[]),
    ...endNotices(q.object, step),
  ];
  const cursor =
    step.to === 'end'
      ? null
      : cursorOf({ ...now, at: step.to === 'next' ? next : null, course: step.course });
  return good({
    ...kept.value,
    cursor,
    ...(notices.length > 0 && { notices }),
    ...(waitMs !== undefined && { waitMs }),
  });
}

// ---------- the source ----------

export const monday = defineIntakeSource({
  key: 'monday',
  feature: 'intake.monday',
  connectors: ['monday'],
  kind: 'sheet',
  operations: [
    'import_objects',
    'import_fields',
    'import_page',
    'import_children',
    'import_items',
    'import_users',
    'import_account',
  ],
  params: [],
  // The smallest plan allows 1,000 calls a minute for everything that uses the API. A quarter of a
  // second between ours takes at most a quarter of them.
  pace: { minIntervalMs: 250, pageSize: PAGE, maxCalls: 1, timeoutMs: 10_000 },

  async account(ctx) {
    const given = answered(await ctx.call('import_account', {}), 1, false);
    if (!given.ok) return given;
    const account = given.value?.account;
    const id = isObject(account) ? idText(account.id) : null;
    if (!isObject(account) || id === null) return failed('bad_answer');
    return good({ id, label: cellOf(account.name) });
  },

  async objects(ctx, q) {
    const page = await listPage(ctx, 'boards', q);
    if (!page.ok) return page;
    const { rows, cursor } = page.value;
    // A board of subitems comes with its parent, so it is not left out.
    const others = rows.filter(({ type }) => type !== 'board' && type !== 'sub_items_board');
    const items: SourceObject[] = [];
    const notices: MondayNotice[] = [];
    if (others.length > 0) notices.push({ code: 'boards_left_out', count: others.length });
    for (const board of rows.filter(({ type }) => type === 'board')) {
      const made = objectsOf(board);
      if (!made.ok) return made;
      items.push(...made.value.items);
      notices.push(...made.value.notices);
    }
    return good({ items, cursor, ...(notices.length > 0 && { notices }) });
  },

  async fields(ctx, { object, cursor }) {
    const key = keyIn(object);
    if (key === null) return failed('not_found');
    // They come in one answer.
    if (cursor !== null) return failed('cursor_expired');
    const { child } = key;
    const input: JsonObject =
      child === null ? { board: key.board } : { board: child, parent: key.board };
    const given = answered(await ctx.call('import_fields', input), 1, false);
    if (!given.ok) return given;
    const found = given.value?.board;
    const board = child === null ? ownBoardIn(found, key.board) : boardIn(found, child);
    if (!board.ok) return board;
    if (child !== null) {
      const parent = boardIn(given.value?.parent, key.board);
      if (!parent.ok) return parent;
      const columns = listIn(parent.value.subtasks);
      if (columns === null) return failed('bad_answer');
      // Any two boards make a key; only the parent says which one holds its subitems.
      const names = columns.some(({ settings }) => childBoardsIn(settings)?.includes(child));
      if (!names) return failed('not_found');
    }
    return boardFields(object, board.value);
  },

  async read(ctx, q) {
    const key = keyIn(q.object);
    if (key === null) return failed('not_found');
    // Never rows of the parent under the name of its subitems.
    if (key.child !== null) return readSubitems(ctx, q, { board: key.board, child: key.child });
    const read = q.cursor === null ? null : placeIn(q.object, q.cursor);
    if (read !== null && !read.ok) return read;
    const place = read?.value ?? null;
    if (place === null) return readBoard(ctx, q, key.board, null);
    if (place.course.refused) return failed('too_large');
    if (!isDead(place, ctx.now)) return readBoard(ctx, q, key.board, place);
    const step = stepAfterDeath(place.course, limitOf(q.size, place.cap));
    if (step === null) return failed('cursor_expired');
    if (step.to === 'refused') return tooLong(q, place, step);
    // Nobody was asked yet, so this question asks for the new first page.
    return readBoard(ctx, q, key.board, { ...place, at: null, course: step.course });
  },

  /** Also those who left. One who was asked in and has not come yet is not active. */
  async users(ctx, q) {
    const page = await listPage(ctx, 'users', q);
    if (!page.ok) return page;
    const { rows, cursor } = page.value;
    // Without it nobody knows whether the person has left.
    if (!rows.every(({ status }) => typeof status === 'string')) return failed('bad_answer');
    const items = rows.map(
      ({ id, name, email, kind, status }): SourceUser => ({
        id: id as string,
        name: textIn(name),
        email: cellOf(email),
        active: status === 'ACTIVE',
        role: textIn(kind) || null,
      }),
    );
    return good({ items, cursor });
  },
});
