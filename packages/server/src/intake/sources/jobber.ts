// The source `jobber` (docs/design/part-40-sources.md section 4; autobuild/SPEC.md Q40.236): what a
// Jobber account holds, as tables of text cells. The connector (connectors/types/jobber.ts) makes the
// requests, jobber-fields.ts says what a row means; here is the order lists are read in, where a read
// goes on, what a read of changes leaves out and what is counted when rows may be missing. One call a
// page, always. `clients`, `requests`, `quotes`, `invoices` and `jobs` are `since`; the others are
// `full`: a read with `since` reads all of them.
//
// NOTHING HERE WAS CHECKED AGAINST JOBBER. The numbers F1 to F34 are facts of the report of
// TIMPVJS01, each with its origin. Not confirmed, and what follows when it is wrong:
// - F12, above all: that a list without a filter holds archived rows and leads too. No filter is sent
//   but the state of users. If Jobber leaves such rows out, THEY ARE MISSING HERE, no number says so,
//   and only the live check can show it.
// - F14, F16: that Jobber filters by `updatedAt` and sorts jobs by it as these words say.
// - F13: users are activated or deactivated. One of a third state is in neither list and is missing.
//   Whether Jobber filters by the state is not known either: a user's own `status` decides first.
// - Every name of a field, a type or an argument: Jobber refuses the whole document (`refused`).
// - F27: how Jobber refuses a cursor it no longer takes. `refused` to a request that carried one is
//   `cursor_expired`, so the object is read anew. A list that begins inside the read passes `refused`
//   on: read anew it would be refused again, without end.
// - F24: an answer in which one row, or one object inside a row, is hidden from the app holds errors
//   beside the good rows, and no next place comes out of it. It is `not_allowed`: the read of that
//   object ends there for good, the pages before it stay, and nothing says which row it was.
//
// Rows that may be missing. Whether Jobber's cursor is a place in the list is not known (F10). If it
// is, a row deleted during the read makes the next page pass over another one, and a row added or
// changed before our place gives a row twice or passes over one. What the numbers can show is counted:
// - `rows_fewer`: the sum of the list fell since the page before, by so many; or the list ended with
//   fewer rows than its last sum. The row may also just have been deleted, and nothing is missing.
// - `rows_moved`: the last row of the pages before came once more, so the list moved, and another row
//   may have been passed over.
// No number shows:
// - a row that joins and one that goes between the same two pages: they hide each other;
// - more rows that join before our place, between the same two pages, than the next page holds: our
//   last row then stands behind that page, not on it. After `too_large` a page can be one row;
// - a row already read that moves behind our place (it changed, say, and Jobber sorts by that): the
//   row after our place is passed over although IT DID NOT CHANGE, and the moved one comes twice.
//   The sum stays (163 clients, 163 rows handed on, 162 distinct). Its old `updatedAt` keeps the row
//   passed over out of every read of changes; only a full read brings it;
// - rows of one time, if they come in another order on the next page;
// - a user whose state changes between the two lists of users: it can stand in neither, or in both.
// A row that changes during the read may move and be passed over. That row itself, having changed,
// comes with the next read of changes; a visit, a property or a user, which carry no time of change,
// with the next full read. Its unchanged neighbours are another matter (above).
//
// What changed. A read with `since` leaves out rows older than `since.at` and keeps those of that very
// moment; times are compared as moments, and a row without a readable time is always kept.
// - `clients`, `requests`, `quotes`, `invoices`: Jobber filters, asked from one second before
//   `since.at`, since one source says its filter leaves out the very moment.
// - `jobs` have no such filter (F14): they are asked newest first, and no page follows the first one
//   that holds an older row. Every row of that page is judged by itself. A job without a time that
//   Jobber sorts last is therefore not reached by a read of changes. A job that changes during the
//   read moves to the front and comes with the next one, whose `since` lies before this one's start.
//   The stop is meant, so the rows read are not held against the sum. A sum that falls between two
//   pages still gives `rows_fewer`: a job deleted then may have hidden a changed one, and the next
//   `since` is later. A job made in the same moment hides the difference, and no number shows it.
//   `order_unsure`: so many jobs of a page are newer than one in front of them. Jobber did not sort
//   as it was asked (F14), and changed jobs may stand behind the page the read stopped at.
//
// Quote lines and client notes are lists inside a quote or a client. A page of parents gives the
// first 20 lines (10 notes) of each; a parent with more waits in the cursor (`more`) and is read by
// itself, one call a page, before the next page of parents. `total`, `seen`, `last` and `rows_moved`
// of the cursor hold for the parents; each waiting parent has its own sum and count, so `rows_fewer`
// also counts lines passed over in one list. `last` says nothing of lines: one that comes twice is no
// sign of a move. A quote or client that changes during the read may move, and its lines or notes
// then come only with the next FULL read, which is every read. A line that comes twice in one answer
// is one row (`row_repeated`); one that comes again in a later answer is handed on again, since this
// source holds no memory of ids over pages: the caller stores rows by their id and keeps it once.
// - `parent_gone`: a waiting parent is answered with `null` and no error. THIS IS NO PROOF THAT IT
//   WAS DELETED: it may as well be one the app may not read, and the connector cannot tell them apart.
//   So this source never fills `deleted`, what was handed on before stays, and no caller may delete a
//   record because of `parent_gone`. The next page of parents may give `rows_fewer` for it too.
// - A parent page that is too large even for one parent does not end the object: the place is marked
//   `bare`, the parent is asked by its id alone, and its list is read row by row. `parent_cut`: one
//   row is bigger than an answer may be; the rest of that parent's list is left out.
// - The size does not grow again in a read (the runner's rule). At size 1, more than 6,000 parents in
//   a row without a line or note therefore end the object with `bad_answer` (`EMPTY_PAGES`, run.ts).
//
// A custom value carries the NAME of its definition, not its id (F31). A read therefore cannot see
// that a definition was renamed, or that a second one of its name was added, after `fields` was asked:
// a value would stand in the wrong column, and no notice can say it. What follows for the caller
// (TIMPVW): ask `fields` anew at the start of every run, one of changes too, and never use a list
// saved by an earlier run. Asking the definitions again before each read was weighed and left out:
// five calls more for every object, and a rename during the read would still pass.
//
// Waits. A page of rows hands on how long Jobber's pool needs to fill again (`waitMs`), also a page
// without rows; the runner adds the waits up and ends them. An answer of `fields` or `users` has no
// member for it: there a pool that is spent is `rate_limited` at the next call.
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { cellOf, cleanText } from './cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  type Paged,
  type PageQuery,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourceNotice,
  type SourcePage,
  type SourceUser,
} from './define.ts';
import {
  type CustomKind,
  cellsOf,
  changedAtOf,
  customFieldsOf,
  noticesOf,
  OBJECTS,
  standardFields,
} from './jobber-fields.ts';

// ---------- the objects ----------

const ACTIVATED = 'users_activated';

/** The connector's lists of each object, in the order they are read; the objects in reading order. */
const LISTS: ReadonlyMap<string, readonly string[]> = new Map([
  ['clients', ['clients']],
  ['properties', ['properties']],
  ['requests', ['requests']],
  ['quotes', ['quotes']],
  ['quote_lines', ['quote_lines']],
  ['jobs', ['jobs']],
  ['visits', ['visits']],
  ['invoices', ['invoices']],
  ['users', [ACTIVATED, 'users_deactivated']],
  ['client_notes', ['client_notes']],
]);

/** An object whose rows are a list inside each row of another one. */
interface Nested {
  /** The member of a row that names its parent. */
  parent: 'quote' | 'client';
  /** The list in a parent. */
  member: 'lineItems' | 'notes';
  /** Rows of one parent on a page of parents; `import_rest` asks no more either. */
  most: number;
  /** Parents asked at a size; at least 1, so that size 1 still moves on. */
  parents: (size: number) => number;
}
const NESTED: ReadonlyMap<string, Nested> = new Map([
  [
    'quote_lines',
    {
      parent: 'quote',
      member: 'lineItems',
      most: 20,
      // 0.4 of the size; in whole numbers, since 15 * 0.4 is a little more than 6.
      parents: (size) => Math.ceil((size * 2) / 5),
    },
  ],
  ['client_notes', { parent: 'client', member: 'notes', most: 10, parents: (size) => size }],
]);

const PAGE = 50;
/** Jobber cuts a larger number without a word (F9), and the connector refuses it. */
const MOST = 100;
/** The definitions of custom fields the connector asks for on a page. */
const DEFINITIONS = 50;
/** The kinds of custom fields, in the order they are asked. */
const KINDS = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'] as const;
/**
 * How much the cursor of the parent read first can grow while it is read: a cursor of Jobber's of
 * 2,048 characters that JSON writes twice as long, and its two numbers. A queue of parents is taken
 * only with this much room left, so that it can never outgrow a cursor later, at size 1 too.
 */
const HEAD_GROWTH = 2 * 2_048 + 100;
/**
 * The most pages of one question. The runner ends a read that goes on for ever, but not a question,
 * and Jobber could give new cursors without end.
 */
const FIELD_PAGES = 200;
const USER_PAGES = 1_000;

// ---------- the cursor ----------

type Failure = Extract<Outcome<never>, { ok: false }>;
const failed = (code: Failure['code']): Failure => ({ ok: false, code });
const good = <T>(value: T): Outcome<T> => ({ ok: true, value });

/** A sum of Jobber's or a count of ours. */
const COUNT = z.int().min(0);
/** Jobber's own cursor, as the connector takes it. */
const NEXT = z.string().regex(/^[!-z|~]{1,2048}$/);
/** Pages asked so far; after the last one allowed there is no place to go on from. */
const pagesOf = (most: number) =>
  z
    .int()
    .min(1)
    .max(most - 1);

/** Where a list stands. */
interface ListPlace {
  /** The connector's name of the list. */
  list: string;
  /** Jobber's cursor; without it the list begins. */
  next?: string | undefined;
  /** The sum in the last answer. */
  total?: number | undefined;
  /** Rows Jobber gave so far, one that came twice counted twice, as its sum may count it too. */
  seen: number;
  /** The cleaned id of the last row Jobber gave; the runner takes no longer one than this either. */
  last?: string | undefined;
}
const placeOfList = {
  list: z.string(),
  next: NEXT.optional(),
  total: COUNT.optional(),
  seen: COUNT,
  last: z.string().min(1).max(500).optional(),
};
/** A list that goes on has a sum; one that begins has given nothing; what gave rows has a last one. */
const holds = ({ next, total, seen, last }: ListPlace): boolean =>
  (next === undefined) === (total === undefined) &&
  (next !== undefined || seen === 0) &&
  (last === undefined) === (seen === 0);

/** `since`: the time the read was begun for. */
const readPlace = z.strictObject({ ...placeOfList, since: z.string().nullable() }).refine(holds);
const userPlace = z.strictObject({ ...placeOfList, pages: pagesOf(USER_PAGES) }).refine(holds);
/** A parent with more lines or notes: its id, the cursor of its list, the list's sum, rows seen. */
const waiting = z
  .tuple([z.string().regex(/^[!-z|~]{1,500}$/), NEXT.nullable(), COUNT.nullable(), COUNT])
  // A list that begins has no sum and has given nothing.
  .refine(([, next, total, seen]) =>
    next === null ? total === null && seen === 0 : total !== null,
  );
type Waiting = z.infer<typeof waiting>;

/**
 * Where an object of lines or notes stands: the place in the list of parents, and those whose own
 * list goes on. `bare`: the page at this place was too large, so its parents are asked by id alone.
 */
const parentPlace = z
  .strictObject({
    ...placeOfList,
    more: z.array(waiting).min(1).max(MOST).optional(),
    bare: z.literal(true).optional(),
    since: z.string().nullable(),
  })
  .refine(({ next, total, seen, last, more, bare }) => {
    if ((last === undefined) !== (seen === 0) || (bare === true && more !== undefined))
      return false;
    // Nothing answered yet: only a first page that was too large leaves such a place.
    if (total === undefined) {
      return next === undefined && seen === 0 && more === undefined && bare === true;
    }
    // Without a next page the parents have ended, and only those waiting are left.
    return next !== undefined || (more !== undefined && bare === undefined);
  });
type ParentPlace = z.infer<typeof parentPlace>;

/** `total` and `seen`: the sum of the kind in its last answer, and its definitions given so far. */
const fieldPlace = z
  .strictObject({
    object: z.string(),
    kind: z.enum(KINDS),
    next: NEXT.optional(),
    total: COUNT.optional(),
    seen: COUNT.optional(),
    pages: pagesOf(FIELD_PAGES),
  })
  // A kind that goes on has both, one that begins has neither.
  .refine(
    ({ next, total, seen }) =>
      (next === undefined) === (total === undefined) &&
      (next === undefined) === (seen === undefined),
  );

/** A cursor as it was written here; anything else is `cursor_expired`, and is read anew. */
function placeIn<T>(schema: z.ZodType<T>, cursor: string): Outcome<T> {
  try {
    const place = schema.safeParse(JSON.parse(cursor));
    if (place.success) return good(place.data);
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

/**
 * The cursor of a place, held to the same schema it is read with: a number or an id of Jobber's that
 * would not be taken back is `bad_answer` now, not a read that starts anew for ever.
 */
function cursorOf<T>(schema: z.ZodType<T>, place: T | null): Outcome<string | null> {
  if (place === null) return good(null);
  return schema.safeParse(place).success ? good(JSON.stringify(place)) : failed('bad_answer');
}

/** The place in the lists of an object; `begin` is that of a read or a question without a cursor. */
function listIn<T extends ListPlace>(
  schema: z.ZodType<T>,
  lists: readonly string[],
  cursor: string | null,
  begin: NoInfer<T>,
): Outcome<T> {
  if (cursor === null) return good(begin);
  const place = placeIn(schema, cursor);
  if (!place.ok) return place;
  const at = lists.indexOf(place.value.list);
  // The first list begins without a cursor of ours, never with one.
  const written = at > 0 || (at === 0 && place.value.next !== undefined);
  return written ? place : failed('cursor_expired');
}

// ---------- one call ----------

type Row = JsonObject;

interface Answer {
  rows: Row[];
  /** `null`: the list ends here, whatever number of rows came. */
  next: string | null;
  total?: number;
  waitMs?: number;
  /** Another version of Jobber's interface answered than the one asked for. */
  old?: boolean;
  /** An empty 204 or 304. */
  empty?: boolean;
  /** The parent of a list is `null` without an error. */
  gone?: boolean;
}

interface Question {
  /** Jobber's cursor that this very request carries. */
  used: string | undefined;
  /** Our own cursor was `null`: nothing of the read or the question was asked before. */
  veryFirst: boolean;
  /** Rows asked for. */
  most: number;
}

function failureOf(
  { code, status = 0 }: Extract<CallOutcome, { ok: false }>,
  used: string | undefined,
): Failure {
  // Said by Jobber, in a good answer or with 400, and not by our own gate.
  const byJobber = status === 400 || (status >= 200 && status < 300);
  return failed(used !== undefined && code === 'refused' && byJobber ? 'cursor_expired' : code);
}

async function ask(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  { used, veryFirst, most }: Question,
): Promise<Outcome<Answer>> {
  const outcome = await ctx.call(
    operation,
    used === undefined ? input : { ...input, cursor: used },
  );
  if (!outcome.ok) return failureOf(outcome, used);
  const { next = null, ...answer } = outcome.value as unknown as Partial<Answer>;
  const { rows, empty } = answer;
  // Nothing at all is the end only where nothing was read yet; later it would hide the rest.
  if (rows === undefined || (empty === true && !veryFirst)) return failed('bad_answer');
  // Looked at before cells are made: an answer of 4 MB can hold a million rows.
  if (rows.length > most) return failed('bad_answer');
  // The place just used would be read without end.
  if (next !== null && next === used) return failed('bad_answer');
  return good({ ...answer, rows, next });
}

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (of: Json | undefined, name: string): Json | undefined =>
  isObject(of) && Object.hasOwn(of, name) ? of[name] : undefined;

/**
 * The id of a row or a definition, cleaned as the runner cleans it after us: two that differ by
 * U+0000 only are one to the caller. Empty when there is none.
 */
function idOf(row: Json): string {
  const id = own(row, 'id');
  if (typeof id === 'string') return cleanText(id);
  // A number JSON cannot hold exactly is no id: two rows would have the same one.
  return Number.isSafeInteger(id) ? String(id) : '';
}

// ---------- a read of changes ----------

/** The one list Jobber gives by the time of change instead of filtering it. */
const NEWEST_FIRST = 'jobs';
/** How much earlier than `since.at` the filter is asked from. */
const EARLIER_MS = 1_000;

/** What the request of a list carries to ask for the changes since `from`. */
function changesInput(object: string, from: number): JsonObject {
  if (object === NEWEST_FIRST) return { newest_first: true };
  // As Jobber writes a time: no parts of a second unless there are some.
  const earlier = new Date(from - EARLIER_MS).toISOString().replace('.000Z', 'Z');
  return { updated_since: earlier };
}

/** The rows of a page that are not older than `from`; one without a readable time may have changed. */
function changedSince(
  object: string,
  rows: ReadonlyMap<string, Row>,
  from: number,
): Map<string, Row> {
  const older = (row: Row) => Date.parse(changedAtOf(object, row) ?? '') < from;
  return new Map([...rows].filter(([, row]) => !older(row)));
}

// ---------- a page of a list ----------

/** Adds a notice without a column; nothing to say is no notice. */
function countIn(notices: SourceNotice[], code: string, object: string, count: number): void {
  if (count > 0) notices.push({ code, object, count });
}

/** What the sum and the ids of a page of a list tell, of rows or of parents. */
function tallyOf(
  object: string,
  at: Pick<ListPlace, 'total' | 'seen' | 'last'>,
  rows: readonly Row[],
  total: number,
  ended: boolean,
): Outcome<{
  here: Map<string, Row>;
  seen: number;
  last: string | undefined;
  notices: SourceNotice[];
}> {
  const here = new Map(rows.map((row) => [idOf(row), row]));
  if (here.has('')) return failed('bad_answer');
  const seen = at.seen + rows.length;
  const end = rows.at(-1);
  const last = end === undefined ? at.last : idOf(end);

  const notices: SourceNotice[] = [];
  // At once: a row that joins later would hide the one that is gone from the end's count.
  countIn(notices, 'rows_fewer', object, (at.total ?? total) - total);
  if (ended) countIn(notices, 'rows_fewer', object, total - seen);
  if (at.last !== undefined && here.has(at.last)) countIn(notices, 'rows_moved', object, 1);
  return good({ here, seen, last, notices });
}

interface ListPage {
  /** The rows by their ids, in Jobber's order; of two with one id the later. */
  rows: Map<string, Row>;
  /** Where the lists go on; `null` at the end of the last one. */
  place: ListPlace | null;
  notices: SourceNotice[];
  waitMs?: number;
  old: boolean;
}

/** One page of an object's lists: its rows, the place after it, and what its numbers tell. */
async function listPage(
  ctx: SourceContext,
  object: string,
  lists: readonly string[],
  at: ListPlace,
  { veryFirst, size, extra }: { veryFirst: boolean; size: number; extra?: JsonObject },
): Promise<Outcome<ListPage>> {
  const { list, next: used } = at;
  const first = Math.min(size, MOST);
  const question = { used, veryFirst, most: first };
  const answer = await ask(ctx, 'import_page', { list, first, ...extra }, question);
  if (!answer.ok) return answer;
  const { rows, next, waitMs, old = false, empty = false } = answer.value;
  // Of an object in two lists it would pass over the second one without a word.
  if (empty && lists.length > 1) return failed('bad_answer');
  if (empty) return good({ rows: new Map(), place: null, notices: [], old });
  // Without the sum of the list a lost row could not be noticed.
  const total = COUNT.safeParse(answer.value.total).data;
  if (total === undefined) return failed('bad_answer');

  const tally = tallyOf(object, at, rows, total, next === null);
  if (!tally.ok) return tally;
  const { here, seen, last, notices } = tally.value;
  countIn(notices, 'row_repeated', object, rows.length - here.size);

  let place: ListPlace | null = null;
  const after = lists[lists.indexOf(list) + 1];
  if (next !== null) place = { list, next, total, seen, ...(last !== undefined && { last }) };
  else if (after !== undefined) place = { list: after, seen: 0 };
  return good({ rows: here, place, notices, old, ...(waitMs !== undefined && { waitMs }) });
}

/**
 * Rows of a page asked newest first that are newer than a row in front of them. A list sorted as it
 * was asked has none; one that is not may hold changed rows behind the page the read stops at.
 */
function unsorted(object: string, rows: Iterable<Row>): number {
  let oldest = Number.POSITIVE_INFINITY;
  let count = 0;
  for (const row of rows) {
    const at = Date.parse(changedAtOf(object, row) ?? '');
    if (at > oldest) count += 1;
    else if (at < oldest) oldest = at;
  }
  return count;
}

/** The page a source answers, of rows by their ids. */
function sourcePage(
  { object, fields }: ReadQuery,
  here: ReadonlyMap<string, Row>,
  cursor: string | null,
  waitMs: number | undefined,
  notices: SourceNotice[],
  old: boolean,
): SourcePage {
  const rows = [...here.values()];
  return {
    table: {
      name: object,
      // Those saved, whatever Jobber has added since.
      columns: fields.map((field) => field.column),
      rows: rows.map(cellsOf(object, fields)),
    },
    ids: [...here.keys()],
    changedAt: rows.map((row) => changedAtOf(object, row)),
    cursor,
    ...(waitMs !== undefined && { waitMs }),
    notices: [
      ...noticesOf(object, fields, rows),
      ...notices,
      ...(old ? [{ code: 'version_old', count: 1 }] : []),
    ],
  };
}

async function read(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const { object, cursor, size } = q;
  const lists = LISTS.get(object);
  if (lists === undefined) return failed('not_found');
  const nested = NESTED.get(object);
  if (nested !== undefined) return readNested(ctx, q, nested);
  const since = q.since?.at ?? null;
  const at = listIn(readPlace, lists, cursor, { list: lists[0] as string, seen: 0, since });
  if (!at.ok) return at;
  if (at.value.since !== since) return failed('cursor_expired');

  const veryFirst = cursor === null;
  /** The moment the changes are asked since; none in a full read and for a `full` object. */
  let from: number | undefined;
  if (since !== null && OBJECTS.get(object)?.changes === 'since') {
    from = Date.parse(since);
    if (Number.isNaN(from)) return failed('refused');
  }
  const extra = from === undefined ? {} : changesInput(object, from);
  const page = await listPage(ctx, object, lists, at.value, { veryFirst, size, extra });
  if (!page.ok) return page;
  const { notices, old, waitMs } = page.value;
  let { rows, place } = page.value;
  if (from !== undefined) {
    const kept = changedSince(object, rows, from);
    if (object === NEWEST_FIRST) {
      countIn(notices, 'order_unsure', object, unsorted(object, rows.values()));
      // Newest first: behind an older row only older ones follow.
      if (kept.size < rows.size) place = null;
    }
    rows = kept;
  }
  const next = cursorOf(readPlace, place && { ...place, since });
  if (!next.ok) return next;
  return good(sourcePage(q, rows, next.value, waitMs, notices, veryFirst && old));
}

// ---------- lines and notes ----------

/** The cursor of a place of parents; `null` when no parent is left to ask. */
function cursorOfParents(place: ParentPlace): Outcome<string | null> {
  const { next, total, more, bare } = place;
  const goesOn = next !== undefined || more !== undefined || (bare && total === undefined);
  return cursorOf(parentPlace, goesOn ? place : null);
}

/**
 * The rows of one answer by their ids, each with its parent beside it; of two with one id the
 * later, and the others are counted. `null` when a row has no id.
 */
function childrenOf(
  { parent }: Nested,
  found: readonly (readonly [string, Json])[],
  notices: SourceNotice[],
  object: string,
): Map<string, Row> | null {
  const here = new Map<string, Row>();
  for (const [id, row] of found) {
    const own = idOf(row);
    if (own === '' || !isObject(row)) return null;
    here.set(own, { ...row, [parent]: { id } });
  }
  countIn(notices, 'row_repeated', object, found.length - here.size);
  return here;
}

/** The list inside a parent of a page, as the connector asks it. */
const NESTED_LIST = z.object({
  nodes: z.array(z.custom<Json>()),
  totalCount: COUNT,
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullish() }),
});

/** A page of parents, at the place in their list. None is waiting. */
async function parentPage(
  ctx: SourceContext,
  q: ReadQuery,
  nested: Nested,
  at: ParentPlace,
): Promise<Outcome<SourcePage>> {
  const { object, size } = q;
  const { next: used, bare = false, since } = at;
  const first = Math.min(nested.parents(size), MOST);
  const input = { list: object, first, ...(bare && { ids_only: true }) };
  const question = { used, veryFirst: q.cursor === null, most: first };
  const answer = await ask(ctx, 'import_page', input, question);
  if (!answer.ok) {
    // One parent with its first rows is more than an answer may be: the same place without them.
    if (answer.code !== 'too_large' || size > 1 || bare) return answer;
    const marked = cursorOfParents({ ...at, bare: true });
    if (!marked.ok) return marked;
    return good(sourcePage(q, new Map(), marked.value, undefined, [], false));
  }
  const { rows, next, waitMs, old = false, empty = false } = answer.value;
  if (empty) return good(sourcePage(q, new Map(), null, undefined, [], old));
  const total = COUNT.safeParse(answer.value.total).data;
  if (total === undefined) return failed('bad_answer');
  const tally = tallyOf(object, at, rows, total, next === null);
  if (!tally.ok) return tally;
  const { here: parents, seen, last, notices } = tally.value;

  const found: [string, Json][] = [];
  if (!bare) {
    // Of every row Jobber gave, so that a line that comes twice is counted.
    for (const row of rows) {
      const list = NESTED_LIST.safeParse(own(row, nested.member));
      if (!list.success || list.data.nodes.length > nested.most) return failed('bad_answer');
      for (const node of list.data.nodes) found.push([idOf(row), node]);
    }
  }
  const more: Waiting[] = [];
  for (const row of parents.values()) {
    const raw = own(row, 'id');
    if (bare) {
      // The id goes back to Jobber as it came; the cursor's schema holds it to the pattern.
      if (typeof raw !== 'string') return failed('bad_answer');
      more.push([raw, null, null, 0]);
      continue;
    }
    // Looked at above, row by row.
    const list = NESTED_LIST.parse(own(row, nested.member));
    const { nodes, totalCount, pageInfo } = list;
    if (!pageInfo.hasNextPage) {
      countIn(notices, 'rows_fewer', object, totalCount - nodes.length);
      continue;
    }
    if (typeof raw !== 'string') return failed('bad_answer');
    more.push([raw, pageInfo.endCursor ?? '', totalCount, nodes.length]);
  }

  const here = childrenOf(nested, found, notices, object);
  if (here === null) return failed('bad_answer');
  const place: ParentPlace = {
    list: object,
    ...(next !== null && { next }),
    total,
    seen,
    ...(last !== undefined && { last }),
    ...(more.length > 0 && { more }),
    since,
  };
  const cursor = cursorOfParents(place);
  if (!cursor.ok) return cursor;
  // Fewer parents are asked then. One parent always fits.
  const room = SOURCE_LIMITS.cursorChars - HEAD_GROWTH;
  if (more.length > 0 && (cursor.value?.length ?? 0) > room) return failed('too_large');
  // The first answer of the read says which version answered.
  const tell = at.total === undefined && old;
  return good(sourcePage(q, here, cursor.value, waitMs, notices, tell));
}

/** The next rows of the first parent that is waiting. */
async function restPage(
  ctx: SourceContext,
  q: ReadQuery,
  nested: Nested,
  at: ParentPlace,
  [head, ...others]: [Waiting, ...Waiting[]],
): Promise<Outcome<SourcePage>> {
  const { object, size } = q;
  const [id, used, before, had] = head;
  // Fewer after `too_large`: with a constant number the runner's smaller size would change nothing.
  const first = Math.min(size, nested.most);
  const question = { used: used ?? undefined, veryFirst: false, most: first };
  const answer = await ask(ctx, 'import_rest', { list: object, id, first }, question);
  const notices: SourceNotice[] = [];
  /** The page after this answer: these rows, and the parent still first when its list goes on. */
  const onwards = (
    here: Map<string, Row>,
    goesOn: Waiting | null,
    waitMs?: number,
  ): Outcome<SourcePage> => {
    const more = goesOn === null ? others : [goesOn, ...others];
    const { more: _, ...place } = at;
    const cursor = cursorOfParents({ ...place, ...(more.length > 0 && { more }) });
    return cursor.ok ? good(sourcePage(q, here, cursor.value, waitMs, notices, false)) : cursor;
  };

  if (!answer.ok) {
    if (answer.code !== 'too_large' || size > 1) return answer;
    // One row by itself is more than an answer may be: it and what follows it cannot come.
    countIn(notices, 'parent_cut', object, 1);
    return onwards(new Map(), null);
  }
  const { rows, next, waitMs, gone = false } = answer.value;
  if (gone) {
    countIn(notices, 'parent_gone', object, 1);
    return onwards(new Map(), null, waitMs);
  }
  const total = COUNT.safeParse(answer.value.total).data;
  if (total === undefined) return failed('bad_answer');
  const seen = had + rows.length;
  countIn(notices, 'rows_fewer', object, (before ?? total) - total);
  if (next === null) countIn(notices, 'rows_fewer', object, total - seen);
  const found = rows.map((row) => [id, row] as const);
  const here = childrenOf(nested, found, notices, object);
  if (here === null) return failed('bad_answer');
  return onwards(here, next === null ? null : [id, next, total, seen], waitMs);
}

async function readNested(
  ctx: SourceContext,
  q: ReadQuery,
  nested: Nested,
): Promise<Outcome<SourcePage>> {
  const { object, cursor } = q;
  const since = q.since?.at ?? null;
  let at: ParentPlace = { list: object, seen: 0, since };
  if (cursor !== null) {
    const place = placeIn(parentPlace, cursor);
    if (!place.ok) return place;
    if (place.value.list !== object || place.value.since !== since) return failed('cursor_expired');
    at = place.value;
  }
  const [head, ...others] = at.more ?? [];
  if (head === undefined) return parentPage(ctx, q, nested, at);
  return restPage(ctx, q, nested, at, [head, ...others]);
}

// ---------- fields ----------

/** Where the question begins. */
const FIRST_KIND: Partial<z.infer<typeof fieldPlace>> & { kind: CustomKind } = { kind: KINDS[0] };

/** The standard fields, and that no currency stands beside their money (no field of Jobber's does). */
function standardOf(object: string): { items: SourceField[]; notices: SourceNotice[] } {
  const items = standardFields(object);
  const count = items.filter(({ type }) => type === 'money').length;
  return { items, notices: count > 0 ? [{ code: 'currency_unknown', object, count }] : [] };
}

/**
 * The standard fields with the first page, then one kind of custom field after the other, one call a
 * page. A user's are only counted (F32: nobody shows custom values on a user), and a count must not
 * stop an object: `TEAM` is known from an old schema only, so its refusal is a notice.
 *
 * A definition that goes or joins between two pages of its kind can hide another one or give it
 * twice, and a value would then stand in the column of another definition of its name. A sum that is
 * not that of the page before is therefore `cursor_expired`: the list is asked anew. A kind that ends
 * short of its own sum is a notice, `rows_fewer`, since asked anew it may end short for ever.
 * One that goes and one that joins between the same two pages keep the sum: no number shows it.
 */
async function fields(
  ctx: SourceContext,
  { object, cursor }: PageQuery & { object: string },
): Promise<Outcome<Paged<SourceField>>> {
  if (!LISTS.has(object)) return failed('not_found');
  const { items, notices } = cursor === null ? standardOf(object) : { items: [], notices: [] };
  const team = object === 'users';
  if (!team && OBJECTS.get(object)?.customFields !== true) {
    return cursor === null ? good({ items, cursor: null, notices }) : failed('cursor_expired');
  }

  const place = cursor === null ? null : placeIn(fieldPlace, cursor);
  if (place !== null && !place.ok) return place;
  const { kind, next: used, total: before, seen: had = 0, pages = 0 } = place?.value ?? FIRST_KIND;
  // The first kind begins without a cursor of ours, never with one.
  if (place !== null && (place.value.object !== object || (kind === KINDS[0] && !used))) {
    return failed('cursor_expired');
  }

  const input = { object: team ? 'team' : object, kind };
  const question = { used, veryFirst: cursor === null, most: DEFINITIONS };
  const answer = await ask(ctx, 'import_fields', input, question);
  if (!answer.ok) {
    // `cursor_expired` is here a refusal of a request with a cursor (`failureOf`).
    const hidden = ['refused', 'not_allowed', 'cursor_expired'].includes(answer.code);
    if (!team || !hidden) return answer;
    notices.push({ code: 'custom_fields_hidden', object, count: 1 });
    return good({ items, cursor: null, notices });
  }
  const { rows, next, empty = false } = answer.value;
  const total = empty ? 0 : COUNT.safeParse(answer.value.total).data;
  if (total === undefined) return failed('bad_answer');
  const seen = had + rows.length;
  if (team) {
    if (rows.length > 0) {
      notices.push({ code: 'custom_fields_not_read', object, count: rows.length });
    }
  } else {
    // Its values name it by the label only and would fall to another definition of that name.
    if (rows.some((row) => idOf(row) === '')) return failed('bad_answer');
    if (before !== undefined && before !== total) return failed('cursor_expired');
    if (next === null) countIn(notices, 'rows_fewer', object, total - seen);
    items.push(...customFieldsOf(object, kind, rows));
  }
  const after: CustomKind | undefined = KINDS[KINDS.indexOf(kind) + 1];
  const goesOn = { object, pages: pages + 1 };
  let onwards: z.infer<typeof fieldPlace> | null = null;
  if (next !== null) onwards = { ...goesOn, kind, next, total, seen };
  else if (after !== undefined && !empty) onwards = { ...goesOn, kind: after };
  const at = cursorOf(fieldPlace, onwards);
  return at.ok ? good({ items, cursor: at.value, notices }) : at;
}

// ---------- users ----------

const textIn = (value: Json | undefined): string | null =>
  typeof value === 'string' ? cellOf(value) : null;

/** The states of a user (F13), and whether one in it works here. */
const STATES: ReadonlyMap<Json | undefined, boolean> = new Map([
  ['ACTIVATED', true],
  ['DEACTIVATED', false],
]);

function userOf(id: string, row: Row, list: string): SourceUser {
  const name = own(row, 'name');
  const parts = [own(name, 'first'), own(name, 'last')].map(textIn);
  const owner = own(row, 'isAccountOwner') === true;
  const admin = own(row, 'isAccountAdmin') === true;
  return {
    id,
    // Never `null`: the runner would refuse the whole list for one user without a name.
    name: textIn(own(name, 'full')) ?? parts.filter((part) => part !== null).join(' '),
    email: textIn(own(own(row, 'email'), 'raw')),
    // What the row says of itself, should Jobber not have filtered; else the list it came in.
    active: STATES.get(own(row, 'status')) ?? list === ACTIVATED,
    role: owner ? 'owner' : admin ? 'admin' : null,
  };
}

async function users(
  ctx: SourceContext,
  { cursor }: PageQuery,
): Promise<Outcome<Paged<SourceUser>>> {
  const object = 'users';
  const lists = LISTS.get(object) ?? [];
  const at = listIn(userPlace, lists, cursor, { list: ACTIVATED, seen: 0, pages: 0 });
  if (!at.ok) return at;
  const { list, pages } = at.value;
  const veryFirst = cursor === null;
  const page = await listPage(ctx, object, lists, at.value, { veryFirst, size: PAGE });
  if (!page.ok) return page;
  const { rows, place, notices } = page.value;
  const next = cursorOf(userPlace, place && { ...place, pages: pages + 1 });
  if (!next.ok) return next;
  const items = [...rows].map(([id, row]) => userOf(id, row, list));
  return good({ items, cursor: next.value, notices });
}

// ---------- the source ----------

export const jobber = defineIntakeSource({
  key: 'jobber',
  feature: 'intake.jobber',
  connectors: ['jobber'],
  kind: 'field_service',
  operations: ['import_account', 'import_fields', 'import_page', 'import_rest'],
  params: [],
  // Jobber takes 2,500 requests in 5 minutes (F22), one in 120 ms; what a page costs is waited for
  // by its own number (`waitMs`).
  pace: { pageSize: PAGE, maxCalls: 1, minIntervalMs: 150, timeoutMs: 10_000 },

  async account(ctx) {
    const answer = await ctx.call('import_account', {});
    if (!answer.ok) return failed(answer.code);
    const { id, label } = answer.value;
    return good({ id: cellOf(id), label: cellOf(label) });
  },

  /** Jobber lists no objects, so there is no call, and the key is the label too. */
  async objects(_ctx, { cursor }) {
    if (cursor !== null) return failed('cursor_expired');
    const items = [...LISTS.keys()].map((key) => ({
      key,
      label: key,
      idField: 'id',
      count: null,
      changes: OBJECTS.get(key)?.changes ?? 'full',
    }));
    return good({ items, cursor: null });
  },

  fields,
  read,
  users,
});
