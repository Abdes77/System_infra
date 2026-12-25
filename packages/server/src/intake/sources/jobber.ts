// The source `jobber` (docs/design/part-40-sources.md section 4; autobuild/SPEC.md Q40.236): what a
// Jobber account holds, as tables of text cells. The connector (connectors/types/jobber.ts) makes the
// requests, jobber-fields.ts says what a row means; here is the order lists are read in, where a read
// goes on and what is counted when rows may be missing. One call a page, always. Quote lines and
// client notes are not read yet, and every object is `full`: a read with `since` reads everything.
//
// NOTHING HERE WAS CHECKED AGAINST JOBBER. The numbers F1 to F34 are facts of the report of
// TIMPVJS01, each with its origin. Not confirmed, and what follows when it is wrong:
// - F12, above all: that a list without a filter holds archived rows and leads too. No filter is sent
//   but the state of users. If Jobber leaves such rows out, THEY ARE MISSING HERE, no number says so,
//   and only the live check can show it.
// - F13: users are activated or deactivated. One of a third state is in neither list and is missing.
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
// - rows of one time, if they come in another order on the next page;
// - a user whose state changes between the two lists of users: it can stand in neither, or in both.
// A row that changes during the read may move and be passed over. It comes with the next read of
// changes; a visit, a property or a user, which carry no time of change, with the next full read.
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
  ['jobs', ['jobs']],
  ['visits', ['visits']],
  ['invoices', ['invoices']],
  ['users', [ACTIVATED, 'users_deactivated']],
]);

const PAGE = 50;
/** Jobber cuts a larger number without a word (F9), and the connector refuses it. */
const MOST = 100;
/** The definitions of custom fields the connector asks for on a page. */
const DEFINITIONS = 50;
/** The kinds of custom fields, in the order they are asked. */
const KINDS = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'] as const;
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
const fieldPlace = z.strictObject({
  object: z.string(),
  kind: z.enum(KINDS),
  next: NEXT.optional(),
  pages: pagesOf(FIELD_PAGES),
});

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

// ---------- a page of a list ----------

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
  { veryFirst, size }: { veryFirst: boolean; size: number },
): Promise<Outcome<ListPage>> {
  const { list, next: used } = at;
  const first = Math.min(size, MOST);
  const question = { used, veryFirst, most: first };
  const answer = await ask(ctx, 'import_page', { list, first }, question);
  if (!answer.ok) return answer;
  const { rows, next, waitMs, old = false, empty = false } = answer.value;
  if (empty) return good({ rows: new Map(), place: null, notices: [], old });
  // Without the sum of the list a lost row could not be noticed.
  const total = COUNT.safeParse(answer.value.total).data;
  if (total === undefined) return failed('bad_answer');

  const here = new Map(rows.map((row) => [idOf(row), row]));
  if (here.has('')) return failed('bad_answer');
  const seen = at.seen + rows.length;
  const end = rows.at(-1);
  const last = end === undefined ? at.last : idOf(end);

  const notices: SourceNotice[] = [];
  const count = (code: string, by: number) => {
    if (by > 0) notices.push({ code, object, count: by });
  };
  count('row_repeated', rows.length - here.size);
  // At once: a row that joins later would hide the one that is gone from the end's count.
  count('rows_fewer', (at.total ?? total) - total);
  if (next === null) count('rows_fewer', total - seen);
  if (at.last !== undefined && here.has(at.last)) count('rows_moved', 1);

  let place: ListPlace | null = null;
  const after = lists[lists.indexOf(list) + 1];
  if (next !== null) place = { list, next, total, seen, ...(last !== undefined && { last }) };
  else if (after !== undefined) place = { list: after, seen: 0 };
  return good({ rows: here, place, notices, old, ...(waitMs !== undefined && { waitMs }) });
}

async function read(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const { object, fields, cursor, size } = q;
  const lists = LISTS.get(object);
  if (lists === undefined) return failed('not_found');
  const since = q.since?.at ?? null;
  const at = listIn(readPlace, lists, cursor, { list: lists[0] as string, seen: 0, since });
  if (!at.ok) return at;
  if (at.value.since !== since) return failed('cursor_expired');

  const veryFirst = cursor === null;
  const page = await listPage(ctx, object, lists, at.value, { veryFirst, size });
  if (!page.ok) return page;
  const { place, notices, old, waitMs } = page.value;
  const next = cursorOf(readPlace, place && { ...place, since });
  if (!next.ok) return next;
  const rows = [...page.value.rows.values()];
  return good({
    table: {
      name: object,
      // Those saved, whatever Jobber has added since.
      columns: fields.map((field) => field.column),
      rows: rows.map(cellsOf(object, fields)),
    },
    ids: [...page.value.rows.keys()],
    changedAt: rows.map((row) => changedAtOf(object, row)),
    cursor: next.value,
    ...(waitMs !== undefined && { waitMs }),
    notices: [
      ...noticesOf(object, fields, rows),
      ...notices,
      ...(veryFirst && old ? [{ code: 'version_old', count: 1 }] : []),
    ],
  });
}

// ---------- fields ----------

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
  const { kind, next: used, pages = 0 } = place?.value ?? { kind: KINDS[0] };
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
  if (team) {
    if (rows.length > 0) {
      notices.push({ code: 'custom_fields_not_read', object, count: rows.length });
    }
  } else {
    // Its values name it by the label only and would fall to another definition of that name.
    if (rows.some((row) => idOf(row) === '')) return failed('bad_answer');
    items.push(...customFieldsOf(object, kind, rows));
  }
  const after: CustomKind | undefined = KINDS[KINDS.indexOf(kind) + 1];
  const goesOn = { object, pages: pages + 1 };
  let onwards: z.infer<typeof fieldPlace> | null = null;
  if (next !== null) onwards = { ...goesOn, kind, next };
  else if (after !== undefined && !empty) onwards = { ...goesOn, kind: after };
  const at = cursorOf(fieldPlace, onwards);
  return at.ok ? good({ items, cursor: at.value, notices }) : at;
}

// ---------- users ----------

const textIn = (value: Json | undefined): string | null =>
  typeof value === 'string' ? cellOf(value) : null;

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
    active: list === ACTIVATED,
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
      changes: 'full' as const,
    }));
    return good({ items, cursor: null });
  },

  fields,
  read,
  users,
});
