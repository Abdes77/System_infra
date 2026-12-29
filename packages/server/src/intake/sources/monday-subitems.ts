// The rows of the object `<parent>.<child>` of the source `monday`: the subitems of a classic board.
// The board of subitems may refuse to be paged itself, so the pages are pages of parents, with their
// subitems nested in them. monday.ts hands such an object here and lends its helpers.
//
// A list the vendor cut. Each parent says which ids it has beside the rows it gives. Ids that did not
// come wait in the cursor, with nothing else about them, and the next pages ask for them by id before
// the next parents. No read ends `done` with an id that was neither handed on nor counted.
//
// Counting. What rows_moved says, and when a board is read group by group or refused, is counted over
// the parents as monday-long.ts says. A page of ids counts as a call that was made, and says nothing
// of the calls to come: one parent with many subitems would make any board look too long.
//
// Known limits:
// - At most 1,000 subitems are handed on for a page and 2,000 ids wait, so one item with over 3,000
//   subitems, or with over 2,000 that the vendor left out, stops its object with `too_large`.
// - A subitem that went from a parent not yet read to one already read shows only if the vendor moves
//   `updated_at` of the parent it left.
// - Whether the vendor leaves the ids out for every parent without subitems is not known. If it does,
//   `subitems_not_compared` counts them all, until the live check shows it.
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { isoTime } from './cells.ts';
import {
  type Outcome,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourcePage,
} from './define.ts';
import {
  answered,
  boardIn,
  capBy,
  countIn,
  digestOf,
  endNotices,
  failed,
  good,
  groupsIn,
  isDead,
  limitsBy,
  listIn,
  ownBoardIn,
  pageOf,
  parsed,
  unsaid,
  waitBefore,
  waitByCap,
} from './monday.ts';
import {
  askedColumns,
  childBoardsIn,
  idText,
  isObject,
  type MondayNotice,
  type NoticeCode,
  savedTypes,
  sumNotices,
} from './monday-cells.ts';
import {
  type Answer,
  COURSE,
  COURSE_LIMITS,
  newCourse,
  type Refused,
  type Seen,
  stepAfter,
  stepAfterDeath,
} from './monday-long.ts';

/** The most parents of one call. */
const PARENTS = 100;
/** The first page of a board asks for this part of the size. */
const FIRST_PART = 5;
/** The size at which the limit that the budget allows is asked for. */
const PAGE = 500;
/** The vendor's number is of parents, so the most rows of an object say nothing about it. */
const LIMITS = { ...COURSE_LIMITS, rows: Number.POSITIVE_INFINITY };
/** The ids that may wait in the cursor. */
const WAITING = 2_000;
/** The ids of one call, tried one after the other after `too_large`. */
const ID_LIMITS = [100, 50, 25, 5, 1];

const ID = /^[1-9]\d{0,18}$/;

const PLACE = z
  .strictObject({
    object: z.string(),
    /** The vendor's cursor of the parents, as in monday.ts. */
    at: z.string().min(1).nullable(),
    from: z.int(),
    /** The largest limit a request may have, by the cost of the first page. */
    cap: z.int().min(1).max(PAGE),
    /** A digest of the vendor's types of the saved columns of the child board. */
    types: z.string().min(1),
    course: COURSE,
    /** The pages of ids since the vendor's cursor gave its first parents. */
    beside: z.int().min(0),
    /** The ids of subitems that did not come with their parent. */
    ids: z.array(z.string().regex(ID)).max(WAITING),
    /** How many of them one request asks for. */
    idLimit: z.int().refine((limit) => ID_LIMITS.includes(limit)),
    /** No parents are left: the read ends with the last id. */
    last: z.boolean(),
  })
  .refine(({ at, ids, last, course: { refused, group, died } }) =>
    last
      ? at === null && ids.length > 0 && !refused
      : at === null
        ? refused || group !== null || died > 0
        : !refused,
  );
type Place = z.infer<typeof PLACE>;

/** The parents the next request asks for: `size` is what the runner wants, `cap` what may be paid. */
const parentsFor = (size: number, cap: number | null): number =>
  Math.max(
    1,
    cap === null
      ? Math.min(PARENTS, Math.ceil(size / FIRST_PART))
      : Math.floor((Math.min(PARENTS, cap) * size) / PAGE),
  );

interface Ids {
  board: string;
  child: string;
}

/** A page of these rows, after which the read goes on at `place`; `null`: it is finished. */
function pageAt(
  q: ReadQuery,
  place: Place | null,
  rows: readonly JsonObject[],
  columns: Json | undefined,
  notices: readonly MondayNotice[],
  waitMs?: number,
): Outcome<SourcePage> {
  const page = pageOf(q, rows, columns);
  if (!page.ok) return page;
  const cursor = place === null ? null : JSON.stringify(place);
  // Only a vendor's cursor full of signs that are written long can reach it.
  if (cursor !== null && cursor.length >= SOURCE_LIMITS.cursorChars) return failed('too_large');
  const all = sumNotices([...((page.value.notices ?? []) as MondayNotice[]), ...notices]);
  return good({
    ...page.value,
    cursor,
    ...(all.length > 0 && { notices: all }),
    ...(waitMs !== undefined && { waitMs }),
  });
}

const counted = (object: string, code: NoticeCode, count: number): MondayNotice[] =>
  count > 0 ? [{ code, object, count }] : [];

/** The answer for a board that is too long: why, and a place where only `too_large` follows. */
const tooLong = (q: ReadQuery, place: Place, step: Refused) =>
  pageAt(
    q,
    { ...place, at: null, course: step.course },
    [],
    [],
    [{ code: 'board_too_long', object: q.object, count: step.calls }],
  );

/** The vendor gives no value for a parent: `null`. A subitem that names none is kept and counted. */
const parentless = (row: JsonObject): boolean => row.parent_item === null;

/**
 * The ids of the next request. A subitem costs no more than a parent with its subitems, so as many are
 * paid for as parents: a dearer request is refused with HTTP 429 for as long as it is asked.
 */
const nextIds = ({ ids, idLimit, cap }: Pick<Place, 'ids' | 'idLimit' | 'cap'>): string[] =>
  ids.slice(0, Math.min(idLimit, cap));

/** The next ids that wait, asked for by id. */
async function readIds(
  ctx: SourceContext,
  q: ReadQuery,
  { child }: Ids,
  place: Place,
): Promise<Outcome<SourcePage>> {
  const asked = nextIds(place);
  const input = { ids: asked, child, columns: askedColumns(q.fields) };
  const given = answered(await ctx.call('import_items', input), asked.length, false);
  if (!given.ok) {
    // The runner halves the pages of parents only, so fewer ids are asked for from here.
    const smaller = ID_LIMITS.find((limit) => limit < asked.length);
    if (given.code !== 'too_large' || smaller === undefined) return given;
    return pageAt(q, { ...place, idLimit: smaller }, [], [], []);
  }
  if (given.value === null) return failed('bad_answer');
  const board = boardIn(given.value.child, child);
  if (!board.ok) return board;
  const saved = savedTypes(q.fields, board.value.columns);
  if (!saved.ok) return saved;
  if (digestOf(saved.value) !== place.types) return failed('cursor_expired');
  const rows = listIn(given.value.rows, asked.length);
  if (rows === null) return failed('bad_answer');
  const wanted = new Set(asked);
  const found = new Map<string, JsonObject>();
  for (const row of rows) {
    const id = idText(row.id);
    if (id === null || !wanted.has(id) || !isObject(row.board)) return failed('bad_answer');
    // One that now stands on another board is no longer a subitem of this one.
    if (row.board.id === child) found.set(id, row);
  }
  const ids = place.ids.slice(asked.length);
  // They take nothing of the time of a cursor that is to come.
  const beside = place.beside + (place.course.calls > 0 ? 1 : 0);
  const done = place.last && ids.length === 0;
  const notices = [
    ...counted(q.object, 'subitems_not_given', asked.length - found.size),
    ...counted(q.object, 'subitems_without_parent', [...found.values()].filter(parentless).length),
  ];
  const later = { ...place, ids, beside };
  const following = done
    ? 0
    : nextIds(later).length || parentsFor(q.size, place.at === null ? null : place.cap);
  const waitMs = waitByCap(given.value, place.cap, following);
  return pageAt(q, done ? null : later, [...found.values()], board.value.columns, notices, waitMs);
}

interface Parent {
  seen: Seen;
  /** All its subitems; `null`: the vendor does not say. */
  ids: readonly string[] | null;
  /** The same as the vendor wrote them. */
  given: readonly Json[];
  rows: JsonObject[];
}

/** One parent of an answer, held against the two boards; `null`: it cannot be believed. */
function parentIn(one: JsonObject, { board, child }: Ids): Parent | null {
  const { id: given, board: of, createdAt, updatedAt, ids } = one;
  const id = idText(given);
  const rows = listIn(one.rows);
  // A cursor of another board, taken by the vendor, would give its subitems under this name.
  if (id === null || of !== board || rows === null) return null;
  if (ids !== null && !Array.isArray(ids)) return null;
  const all = ids === null ? null : ids.map((each) => idText(each));
  if (all?.includes(null)) return null;
  const listed = all === null ? null : new Set(all as string[]);
  for (const row of rows) {
    const own = idText(row.id);
    if (own === null || (listed !== null && !listed.has(own))) return null;
    if (!isObject(row.board) || row.board.id !== child) return null;
    const over = row.parent_item;
    if (over !== null && !(isObject(over) && idText(over.id) === id)) return null;
  }
  return {
    seen: { id, created: isoTime(createdAt), updated: isoTime(updatedAt), top: true },
    ids: listed === null ? null : [...listed],
    given: ids ?? [],
    rows,
  };
}

/** What a page of parents hands on, and the ids that wait after it. */
function handedOn(
  q: ReadQuery,
  parents: readonly Parent[],
): Outcome<{ rows: JsonObject[]; waiting: string[]; notices: MondayNotice[] }> {
  const rows = new Map<string, JsonObject>();
  const listed = new Set<string>();
  /** As the vendor wrote them: two that read as one, of two parents too, would be one subitem. */
  const written = new Set<string>();
  for (const parent of parents) {
    for (const given of [...parent.given, ...parent.rows.map((row) => row.id)]) {
      written.add(String(given));
      listed.add(idText(given) as string);
    }
    for (const row of parent.rows) rows.set(idText(row.id) as string, row);
  }
  if (written.size !== listed.size) return failed('bad_answer');
  // Fewer parents give fewer; of one alone the rest waits.
  if (listed.size > SOURCE_LIMITS.pageRows && parents.length > 1) return failed('too_large');
  const here = [...rows].slice(0, SOURCE_LIMITS.pageRows);
  const handed = new Set(here.map(([id]) => id));
  const waiting = [...listed].filter((id) => !handed.has(id));
  if (waiting.length > WAITING) return failed('too_large');
  // They are asked for by id, which the connector does for ids of this form only.
  if (!waiting.every((id) => ID.test(id))) return failed('bad_answer');
  const handedRows = here.map(([, row]) => row);
  const unsaid = parents.filter(({ ids }) => ids === null).length;
  return good({
    rows: handedRows,
    waiting,
    notices: [
      ...counted(q.object, 'subitems_not_compared', unsaid),
      ...counted(q.object, 'subitems_without_parent', handedRows.filter(parentless).length),
    ],
  });
}

/** One page of parents, of the whole board or of one of its groups. */
async function readParents(
  ctx: SourceContext,
  q: ReadQuery,
  of: Ids,
  place: Place | null,
): Promise<Outcome<SourcePage>> {
  const at = place?.at ?? null;
  const group = place?.course.group ?? null;
  const limit = parentsFor(q.size, at === null ? null : (place?.cap ?? null));
  const answer = await ctx.call('import_children', {
    board: of.board,
    child: of.child,
    limit,
    columns: askedColumns(q.fields),
    ...(group !== null && { group }),
    ...(at !== null && { cursor: at }),
  });
  const given = answered(answer, limit, place === null);
  if (!given.ok) {
    if (given.code !== 'cursor_expired' || place === null || at === null) return given;
    const step = stepAfterDeath(place.course, limit, place.beside);
    if (step === null) return given;
    if (step.to === 'refused') return tooLong(q, place, step);
    // One call a page: the next question asks for the first page.
    return pageAt(q, { ...place, at: null, course: step.course, beside: 0 }, [], [], []);
  }
  if (given.value === null) return pageAt(q, null, [], [], unsaid(q.object));

  const board = ownBoardIn(given.value.board, of.board);
  if (!board.ok) return board;
  // Such a board holds its lower levels itself: it has no table of subitems any more.
  if (board.value.hierarchy_type === 'multi_level') return failed('not_found');
  // A group that is gone has no page: it is passed over.
  const gone = group !== null && given.value.group_gone === true;
  const listed = gone ? [] : listIn(given.value.parents, limit);
  const next = gone ? null : given.value.next;
  if (listed === null || (next !== null && typeof next !== 'string')) return failed('bad_answer');
  if (!gone && given.value.group !== (group ?? undefined)) return failed('bad_answer');
  if (next !== null && next === at) return failed('bad_answer');
  const columns = listIn(board.value.subtasks);
  if (columns === null) return failed('bad_answer');
  // Only the parent says which board holds its subitems.
  if (!columns.some(({ settings }) => childBoardsIn(settings)?.includes(of.child))) {
    return failed('not_found');
  }
  const parents = listed.map((one) => parentIn(one, of));
  if (!parents.every((one) => one !== null)) return failed('bad_answer');

  let types = place?.types ?? '';
  let childColumns: Json | undefined = [];
  if (!gone) {
    const child = boardIn(given.value.child, of.child);
    if (!child.ok) return child;
    const saved = savedTypes(q.fields, child.value.columns);
    if (!saved.ok) return saved;
    types = digestOf(saved.value);
    if (place !== null && place.types !== types) return failed('cursor_expired');
    childColumns = child.value.columns;
  }
  const groups = groupsIn(board.value.groups);
  if (groups === null && group !== null) return failed('bad_answer');

  const now = {
    object: q.object,
    from: at === null || place === null ? ctx.now.getTime() : place.from,
    cap: Math.min(place?.cap ?? PAGE, at === null && !gone ? capBy(given.value, limit) : PAGE),
    types,
    beside: place?.beside ?? 0,
    ids: [],
    idLimit: place?.idLimit ?? 100,
    last: false,
  };
  const following = parentsFor(q.size, now.cap);
  const course = place?.course ?? newCourse(countIn(board.value.items_count), ctx.now);
  const answers: Answer = {
    rows: [...new Map(parents.map(({ seen }) => [seen.id, seen])).values()],
    more: next !== null,
    first: at === null,
    groups: groups ?? [],
    levels: false,
    limit: following,
    beside: now.beside,
  };
  const step = stepAfter(course, answers, limitsBy(given.value, limit, following, LIMITS));
  if (step.to === 'refused') return tooLong(q, { ...now, at: null, course: step.course }, step);

  const asked = { next: following, start: parentsFor(q.size, null), end: 0 }[step.to];
  // A first page that only showed the board to be long hands nothing on: its parents come again.
  const kept = step.to === 'start' && !step.rowsKept ? [] : parents;
  const handed = handedOn(q, kept);
  if (!handed.ok) return handed;
  const { rows, waiting, notices } = handed.value;
  const byId = nextIds({ ...now, ids: waiting }).length;
  const waitMs = waitBefore(given.value, limit, byId || asked);
  let onward: Place | null;
  if (step.to === 'end') {
    onward = waiting.length === 0 ? null : { ...now, at: null, course, ids: waiting, last: true };
  } else {
    const onwards = step.to === 'next' ? (next as string) : null;
    const beside = step.to === 'next' ? now.beside : 0;
    onward = { ...now, at: onwards, course: step.course, beside, ids: waiting };
  }
  return pageAt(q, onward, rows, childColumns, [...notices, ...endNotices(q.object, step)], waitMs);
}

/** One page of the subitems of a board: ids that wait first, then the next parents. */
export async function readSubitems(
  ctx: SourceContext,
  q: ReadQuery,
  of: Ids,
): Promise<Outcome<SourcePage>> {
  if (q.cursor === null) return readParents(ctx, q, of, null);
  const read = parsed(PLACE, q.cursor);
  if (!read.ok) return read;
  const place = read.value;
  if (place.object !== q.object) return failed('cursor_expired');
  if (place.course.refused) return failed('too_large');
  // They need no cursor of the vendor's, so it may have died meanwhile.
  if (place.ids.length > 0) return readIds(ctx, q, of, place);
  if (!isDead(place, ctx.now)) return readParents(ctx, q, of, place);
  const step = stepAfterDeath(place.course, parentsFor(q.size, place.cap), place.beside);
  if (step === null) return failed('cursor_expired');
  if (step.to === 'refused') return tooLong(q, place, step);
  return readParents(ctx, q, of, { ...place, at: null, course: step.course, beside: 0 });
}
