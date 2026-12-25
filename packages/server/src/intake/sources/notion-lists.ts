// The lists of the source `notion` (autobuild/SPEC.md Q40.277): the tables a person shared, their
// columns, and the people. Every table comes once, or a notice says that the list may be short.
//
// Search is the only way to find tables, and the vendor says that it is no complete inventory and
// that its results change while one pages. So `objects` searches for data sources until a pass adds
// nothing, then for pages, whose parents name tables the first search left out; then it asks every
// database found for its tables, and last each table that no database gave. What was found stands in
// the cursor as ids, those of the tables already given too, so a table that moves is not given again.
//
// One broken table never ends a list: what cannot be read is left out and counted (`look`). Only what
// is wrong with the connection or the vendor as a whole ends a question with a code; such a question
// has given nothing, so asking it again loses nothing.
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { CURSOR } from '../../connectors/types/notion.ts';
import { cellOf, cleanText } from './cells.ts';
import {
  type CallOutcome,
  type Outcome,
  type Paged,
  type PageQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourceUser,
} from './define.ts';
import { fieldsOf, NotionShapeError, propertiesOf } from './notion-cells.ts';
import { isPropertyId, uuidOf } from './notion-ids.ts';

/** The most calls of a question. */
const CALLS = 4;
/** The page size a search starts with; the answer of a hundred wide tables can be too large. */
const SIZE = 100;
/** The most ids a cursor holds, of tables and databases together: 55,000 characters. */
const MOST_IDS = 2_500;
/** The most tables the vendor lists of a database: with so many there can be more. */
const MOST_LISTED = 100;
/** The most tables of one database that are waited for. */
const MOST_WAITING = 300;
/** The most passes, and pages in all of them, of the search for tables. */
const PASSES = 4;
const TABLE_PAGES = 200;
/** The most pages of the search for pages, and of the people. */
const PAGE_PAGES = 10;
const USER_PAGES = 1_000;
/** How often the vendor may be `unavailable` at one place before that place is given up. */
const TRIES = 3;
/** The end of a key that tells two labels apart, and what a label and its key have together. */
const TAIL = 12;
const LABEL_AND_KEY = 1_000;
const NAME_CHARS = LABEL_AND_KEY - 36 - TAIL - ' ()'.length;
/** The most characters kept of a person's name or address. */
const PERSON_CHARS = 1_000;

const failed = (code: SourceErrorCode) => ({ ok: false, code }) as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// ---------- our cursors ----------

/**
 * An id as it is kept: its 16 bytes in base64url. Each stands by itself, so that a cursor of 2,500 is
 * cut into its ids without decoding one. `null` for what is no whole UUID.
 */
function keptOf(id: unknown): string | null {
  const uuid = uuidOf(id);
  return uuid === null ? null : Buffer.from(uuid.replaceAll('-', ''), 'hex').toString('base64url');
}
/** The UUID of an id that is kept: what a request takes, and the key of a table. */
const uuidFrom = (kept: string): string =>
  uuidOf(Buffer.from(kept, 'base64url').toString('hex')) as string;

const KEPT_CHARS = 22;
/** The last character of an id has four bits that say nothing; only zeros are ours. */
const KEPT = /^(?:[A-Za-z0-9_-]{21}[AQgw])*$/;

const idsPlace = z.string().transform((text, ctx): Set<string> => {
  const ids = new Set<string>();
  if (KEPT.test(text)) {
    for (let i = 0; i < text.length; i += KEPT_CHARS) ids.add(text.slice(i, i + KEPT_CHARS));
    if (ids.size * KEPT_CHARS === text.length) return ids;
  }
  ctx.addIssue({ code: 'custom' });
  return z.NEVER;
});

/** What the connector takes for a cursor of the vendor; any other is no cursor of ours. */
export const vendorCursor = z.string().regex(CURSOR);
const upTo = (most: number, least = 0) => z.int().min(least).max(most);

const kept = {
  /** Still to be asked; the first is asked next. */
  databases: idsPlace,
  /** Tables the search for tables found. */
  found: idsPlace,
  /** Tables only a page names: asked before they are given. */
  named: idsPlace,
  given: idsPlace,
  /** Entries of the database asked now that cannot be read and were counted. */
  counted: idsPlace,
  /** `too_many_tables` was said. */
  full: z.boolean(),
};
const tablesPlace = z.strictObject({
  phase: z.literal('tables'),
  size: upTo(SIZE, 1),
  at: vendorCursor.optional(),
  pass: upTo(PASSES, 1),
  /** This pass found something new. */
  added: z.boolean(),
  /** Pages read in all passes. */
  pages: upTo(TABLE_PAGES - 1),
  ...kept,
});
const pagesPlace = z.strictObject({
  phase: z.literal('pages'),
  size: upTo(SIZE, 1),
  at: vendorCursor.optional(),
  pages: upTo(PAGE_PAGES - 1),
  /** A page named a table that the first search did not find. */
  added: z.boolean(),
  ...kept,
});
const listPlace = z.strictObject({
  phase: z.literal('list'),
  /** The first database answered before. */
  again: z.boolean(),
  /** The tables it listed then that were still to come; beside the ids counted in `MOST_IDS`. */
  waiting: idsPlace,
  tries: upTo(TRIES - 1),
  ...kept,
});
type TablesPlace = z.infer<typeof tablesPlace>;
type PagesPlace = z.infer<typeof pagesPlace>;
type ListPlace = z.infer<typeof listPlace>;
type ObjectsPlace = TablesPlace | PagesPlace | ListPlace;

const idsIn = ({ databases, found, named, given, counted }: ObjectsPlace): number =>
  databases.size + found.size + named.size + given.size + counted.size;

const objectsPlace = z
  .discriminatedUnion('phase', [tablesPlace, pagesPlace, listPlace])
  .refine((place) => idsIn(place) <= MOST_IDS)
  .refine((place) => place.phase !== 'list' || place.waiting.size <= MOST_WAITING);

const fieldsPlace = z.strictObject({
  /** The ids of the relations still to be given. */
  left: z
    .array(z.string().refine(isPropertyId))
    .min(1)
    .max(SOURCE_LIMITS.fields)
    .refine((ids) => new Set(ids).size === ids.length),
  tries: upTo(TRIES - 1),
});

const usersPlace = z.strictObject({ at: vendorCursor, pages: upTo(USER_PAGES - 1, 1) });

/** What our own cursor says; a text that is not one of ours is `cursor_expired`. */
function placeIn<T>(schema: z.ZodType<T>, cursor: string): Outcome<T> {
  try {
    const place = schema.safeParse(JSON.parse(cursor));
    if (place.success) return { ok: true, value: place.data };
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

const cursorOf = (place: object | null): string | null =>
  place === null
    ? null
    : JSON.stringify(place, (_, value: unknown) =>
        value instanceof Set ? [...value].join('') : value,
      );

// ---------- notices and pages ----------

/** What one question left out, by code. */
type Tally = Map<string, number>;

function count(tally: Tally, code: string, n = 1): void {
  if (n > 0) tally.set(code, (tally.get(code) ?? 0) + n);
}

function paged<T>(
  items: T[],
  place: object | null,
  tally: Tally,
  object?: string,
): Outcome<Paged<T>> {
  const notices = [...tally].map(
    ([code, n]): SourceNotice => ({ code, ...(object !== undefined && { object }), count: n }),
  );
  return {
    ok: true,
    value: { items, cursor: cursorOf(place), ...(notices.length > 0 && { notices }) },
  };
}

// ---------- one call ----------

type Refused = Extract<CallOutcome, { ok: false }>;

/** A refusal as the caller must read it; `used`: the request carried a cursor of the vendor. */
export function codeOf({ code, status }: Refused, used = false): SourceErrorCode {
  if (status === 409) return 'unavailable';
  if (status === 400) return used ? 'cursor_expired' : 'refused';
  return code;
}

/**
 * Whether this can be the next place of a list. The connector looked already, but before its answer
 * was cleaned: a token written in escapes is `[secret]` only now, which no request takes.
 */
export const isNext = (next: Json | undefined): next is string | null =>
  next === null || (typeof next === 'string' && CURSOR.test(next));

interface VendorPage {
  rows: Json[];
  next: string | null;
}

/** One page of a list of the vendor. A short page is not the end: only `next: null` is. */
async function listPage(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  at: string | undefined,
): Promise<Outcome<VendorPage>> {
  const answer = await ctx.call(operation, at === undefined ? input : { ...input, cursor: at });
  if (!answer.ok) return failed(codeOf(answer, at !== undefined));
  const { rows, next = null, empty } = answer.value;
  if (!Array.isArray(rows) || !isNext(next)) return failed('bad_answer');
  // An answer without a body behind a cursor, or the place just used, which would never end.
  if (at !== undefined && (empty === true || next === at)) return failed('bad_answer');
  return { ok: true, value: { rows, next } };
}

type Looked =
  | { is: 'there'; value: Record<string, Json> }
  /** `usual`: not shared, or in the trash; anything else is a fault of this one thing. */
  | { is: 'gone'; usual: boolean }
  /** The vendor was out; the same place again, with `tries` one higher. */
  | { is: 'again' }
  | { is: 'stopped'; code: SourceErrorCode };

/**
 * One database or data source of a list. Whatever is wrong with it alone reads as `gone`, so that it
 * cannot hide the others. The third time it is `unavailable`, another call tells whether it is this
 * one or the vendor: that call always fits into the question, for `tries` is 2 only where nothing
 * was given since the question began.
 */
async function look(
  ctx: SourceContext,
  operation: 'import_database' | 'import_data_source',
  input: JsonObject,
  tries: number,
): Promise<Looked> {
  const answer = await ctx.call(operation, input);
  if (answer.ok) {
    const { value } = answer;
    return value.in_trash === true ? { is: 'gone', usual: true } : { is: 'there', value };
  }
  const code = codeOf(answer);
  if (code === 'signed_out' || code === 'connection_off' || code === 'rate_limited') {
    return { is: 'stopped', code };
  }
  if (code !== 'unavailable') {
    return { is: 'gone', usual: code === 'not_found' || code === 'not_allowed' };
  }
  if (tries < TRIES - 1) return { is: 'again' };
  const account = await ctx.call('import_account', {});
  return account.ok ? { is: 'gone', usual: false } : { is: 'stopped', code };
}

/** The context, counting the calls that are left of the question. */
function counted(ctx: SourceContext): { ctx: SourceContext; left: () => number } {
  let left = CALLS;
  const call: SourceContext['call'] = (operation, input) => {
    left -= 1;
    return ctx.call(operation, input);
  };
  return { ctx: { ...ctx, call }, left: () => left };
}

// ---------- the tables: the two searches ----------

function tooMany(place: ObjectsPlace, tally: Tally): void {
  if (!place.full) count(tally, 'too_many_tables');
  place.full = true;
}

/** Keeps a table and its database, both or neither. Whether anything new was kept. */
function keep(
  place: ObjectsPlace,
  into: Set<string>,
  table: string,
  database: string | null,
  tally: Tally,
): boolean {
  const isNew = !place.found.has(table) && !place.named.has(table);
  const newDatabase = database !== null && !place.databases.has(database);
  if (!isNew && !newDatabase) return false;
  if (idsIn(place) + Number(isNew) + Number(newDatabase) > MOST_IDS) {
    tooMany(place, tally);
    return false;
  }
  if (isNew) into.add(table);
  if (newDatabase) place.databases.add(database);
  return true;
}

const idsOf = ({ databases, found, named, given, counted, full }: ObjectsPlace) => ({
  databases,
  found,
  named,
  given,
  counted,
  full,
});
const parentOf = (row: Json): Record<string, unknown> | null =>
  isObject(row) && isObject(row.parent) ? row.parent : null;

/** The place of a search after an answer that was too large; `null` at size 1. */
const smaller = <T extends TablesPlace | PagesPlace>(place: T): T | null =>
  place.size === 1 ? null : { ...place, size: Math.floor(place.size / 2) };

/** Phase 1: the search for tables, in passes until one adds nothing. */
async function searchTables(
  ctx: SourceContext,
  place: TablesPlace,
): Promise<Outcome<Paged<SourceObject>>> {
  const tally: Tally = new Map();
  const { size, at, pass } = place;
  const then = (): PagesPlace => ({
    phase: 'pages',
    size: SIZE,
    pages: 0,
    added: false,
    ...idsOf(place),
  });
  const page = await listPage(ctx, 'import_search', { what: 'data_source', size }, at);
  if (!page.ok) {
    if (page.code !== 'too_large') return page;
    const half = smaller(place);
    if (half === null) count(tally, 'list_may_be_short');
    return paged([], half ?? then(), tally);
  }
  const { rows, next } = page.value;
  for (const row of rows) {
    // One in the trash is asked for only when its database lists it.
    if (isObject(row) && row.in_trash === true) continue;
    const table = isObject(row) ? keptOf(row.id) : null;
    if (table === null) {
      if (pass === 1) count(tally, 'table_not_readable');
      continue;
    }
    // Of both kinds of parent, the database and, of a synced table, another table.
    const database = keptOf(parentOf(row)?.database_id);
    if (keep(place, place.found, table, database, tally)) place.added = true;
  }
  const pages = place.pages + 1;
  const { at: _used, ...rest } = place;
  let on: TablesPlace | null = null;
  if (next !== null) on = { ...rest, pages, at: next };
  else if (pass === 1 ? at !== undefined : place.added) {
    // Results change as one pages: what moved meanwhile may have been passed over.
    if (pass < PASSES) on = { ...rest, pages, pass: pass + 1, added: false };
    else count(tally, 'list_may_be_short');
  }
  if (on !== null && pages >= TABLE_PAGES) {
    count(tally, 'list_may_be_short');
    on = null;
  }
  return paged([], on ?? then(), tally);
}

/** Phase 2: the search for pages, whose parents name tables that the first search did not find. */
async function searchPages(
  ctx: SourceContext,
  place: PagesPlace,
): Promise<Outcome<Paged<SourceObject>>> {
  const tally: Tally = new Map();
  const { size, at } = place;
  const page = await listPage(ctx, 'import_search', { what: 'page', size }, at);
  if (!page.ok && page.code !== 'too_large') return page;
  if (!page.ok) {
    const half = smaller(place);
    if (half !== null) return paged([], half, tally);
  }
  const { rows, next } = page.ok ? page.value : { rows: [], next: null };
  let added = 0;
  for (const row of rows) {
    const parent = parentOf(row);
    if (parent === null) {
      // It may stand in a table that nothing else names.
      count(tally, 'list_may_be_short');
      continue;
    }
    if (parent.type !== 'data_source_id' && parent.data_source_id === undefined) {
      count(tally, 'pages_outside');
      continue;
    }
    const table = keptOf(parent.data_source_id);
    if (table === null) {
      count(tally, 'table_not_readable');
      continue;
    }
    const isNew = !place.found.has(table) && !place.named.has(table);
    keep(place, place.named, table, keptOf(parent.database_id), tally);
    if (isNew && place.named.has(table)) added += 1;
  }
  count(tally, 'list_may_be_short', added);
  place.added ||= added > 0;
  const pages = place.pages + 1;
  if (next !== null && pages < PAGE_PAGES) return paged([], { ...place, pages, at: next }, tally);
  if (!page.ok || (next !== null && !place.added)) count(tally, 'list_may_be_short');
  const list: ListPlace = {
    phase: 'list',
    again: false,
    waiting: new Set(),
    tries: 0,
    ...idsOf(place),
  };
  return paged([], isDone(list) ? null : list, tally);
}

// ---------- the tables: asked one by one ----------

const isDone = ({ databases, found, named }: ListPlace): boolean =>
  databases.size + found.size + named.size === 0;

/** The text of a title: the vendor's list of pieces; what is not text counts as none. */
const titleOf = (title: unknown): string =>
  (Array.isArray(title) ? title : [])
    .map((piece) =>
      isObject(piece) && typeof piece.plain_text === 'string' ? piece.plain_text : '',
    )
    .join('');

const nameIn = (text: string): string =>
  cleanText(cleanText(text).trim().slice(0, NAME_CHARS)).trim();

/** A name with the end of the key, which tells it apart: ids made together can begin alike. */
const withKey = (name: string, key: string): string =>
  name === '' ? key.slice(-TAIL) : `${name} (${key.slice(-TAIL)})`;

interface Entry {
  /** As it is kept. */
  id: string;
  name: string;
}

interface Listed {
  title: string;
  /** Each table once. */
  entries: Entry[];
  /** How many have no id. */
  odd: number;
  /** The list can have been cut. */
  full: boolean;
}

/** The tables a database lists; `null`: there is no such list. */
function entriesOf(database: Record<string, Json>): Listed | null {
  const { title, data_sources: listed } = database;
  if (!Array.isArray(listed)) return null;
  const entries = new Map<string, Entry>();
  let odd = 0;
  for (const one of listed) {
    const entry = isObject(one) ? one : {};
    const id = keptOf(entry.id);
    if (id === null) odd += 1;
    else if (!entries.has(id)) {
      entries.set(id, { id, name: typeof entry.name === 'string' ? entry.name : '' });
    }
  }
  const full = listed.length >= MOST_LISTED;
  return { title: titleOf(title), entries: [...entries.values()], odd, full };
}

/**
 * The labels of the tables of one database. When it is asked again nobody knows which labels it had
 * given, so each gets the end of its key.
 */
function labelsOf({ title, entries }: Listed, again: boolean): Map<string, string> {
  const names = entries.map(({ name }) => {
    const front = entries.length > 1 || nameIn(name) === '' ? [title, name] : [name];
    return nameIn(front.map(nameIn).filter(Boolean).join(' / '));
  });
  const times = new Map<string, number>();
  for (const name of names) times.set(name, (times.get(name) ?? 0) + 1);
  const long = entries.map(({ id }, i) => withKey(names[i] as string, uuidFrom(id)));
  const taken = new Set(long);
  return new Map(
    entries.map(({ id }, i) => {
      const name = names[i] as string;
      const alone = name !== '' && times.get(name) === 1 && !taken.has(name);
      return [id, alone && !again ? name : (long[i] as string)];
    }),
  );
}

const objectOf = (key: string, label: string): SourceObject => ({
  key,
  label,
  idField: 'page:id',
  count: null,
  changes: 'since',
});

/** One question about the tables that were found, and what it has given so far. */
interface Listing {
  ctx: SourceContext;
  left: () => number;
  place: ListPlace;
  tally: Tally;
  items: SourceObject[];
}
/** `on`: there may be more to ask; `end`: the page is handed on as it is. */
type Step = 'on' | 'end' | { code: SourceErrorCode };

const hasRoom = ({ items }: Listing): boolean => items.length < SOURCE_LIMITS.pageRows;

function give({ place, items }: Listing, id: string, label: string): void {
  place.found.delete(id);
  place.named.delete(id);
  place.given.add(id);
  place.tries = 0;
  items.push(objectOf(uuidFrom(id), label));
}

/** Phase 4: a table that no database gave. */
async function askTable(q: Listing, table: string): Promise<Step> {
  const { ctx, place, tally } = q;
  const data_source = uuidFrom(table);
  const looked = await look(ctx, 'import_data_source', { data_source }, place.tries);
  if (looked.is === 'stopped') return looked;
  if (looked.is === 'again') {
    place.tries += 1;
    return 'end';
  }
  if (looked.is === 'there') {
    count(tally, 'table_parent_hidden');
    give(q, table, withKey(nameIn(titleOf(looked.value.title)), data_source));
    return 'on';
  }
  count(tally, 'table_not_readable');
  place.found.delete(table);
  place.named.delete(table);
  place.tries = 0;
  return 'on';
}

/** Phase 3: the tables of a database, each once. It stays the first one until all were asked. */
async function askDatabase(q: Listing, database: string): Promise<Step> {
  const { ctx, left, place, tally } = q;
  const { found, named, given, counted: unread } = place;
  const drop = (): Step => {
    place.databases.delete(database);
    unread.clear();
    place.waiting.clear();
    place.again = false;
    place.tries = 0;
    return 'on';
  };
  const asked = { database: uuidFrom(database) };
  const looked = await look(ctx, 'import_database', asked, place.tries);
  if (looked.is === 'stopped') return looked;
  if (looked.is === 'again') {
    place.tries += 1;
    return 'end';
  }
  const listed = looked.is === 'there' ? entriesOf(looked.value) : null;
  if (listed === null) {
    // Not shared: its tables that were found come by themselves. Else some may be missing.
    const usual = looked.is === 'gone' && looked.usual;
    if (place.again || !usual) count(tally, 'list_may_be_short');
    return drop();
  }

  const { entries } = listed;
  const labels = labelsOf(listed, place.again);
  const giveOne = (id: string) => give(q, id, labels.get(id) as string);
  const isOpen = ({ id }: Entry): boolean => !given.has(id) && !unread.has(id);
  // One that was still to come and stands here no more may be in a database that was asked before.
  const here = new Set(entries.map(({ id }) => id));
  for (const id of place.waiting) {
    if (!here.has(id) && !found.has(id) && !named.has(id)) count(tally, 'list_may_be_short');
  }
  const later = (): Step => {
    const waiting = entries.filter(isOpen).map(({ id }) => id);
    place.waiting = new Set(waiting.slice(0, MOST_WAITING));
    place.again = true;
    return 'end';
  };

  for (const { id } of entries) {
    if (!found.has(id)) continue;
    if (!hasRoom(q)) return later();
    giveOne(id);
  }
  // A database also names tables that cannot be read, so what no search found is asked first.
  for (const { id } of entries.filter(isOpen)) {
    if (!named.has(id) && idsIn(place) >= MOST_IDS) {
      tooMany(place, tally);
      continue;
    }
    if (left() === 0 || !hasRoom(q)) return later();
    const data_source = uuidFrom(id);
    const entry = await look(ctx, 'import_data_source', { data_source }, place.tries);
    if (entry.is === 'stopped') return entry;
    if (entry.is === 'again') {
      place.tries += 1;
      return later();
    }
    if (entry.is === 'there') giveOne(id);
    else {
      count(tally, 'table_not_readable');
      named.delete(id);
      unread.add(id);
      place.tries = 0;
    }
  }
  count(tally, 'table_not_readable', listed.odd);
  if (listed.full) count(tally, 'list_may_be_short');
  return drop();
}

/**
 * Phases 3 and 4: the tables of every database that was found, then those no database gave, as far
 * as four calls go.
 */
async function listTables(
  own: SourceContext,
  place: ListPlace,
): Promise<Outcome<Paged<SourceObject>>> {
  const q: Listing = { ...counted(own), place, tally: new Map(), items: [] };
  while (!isDone(place) && q.left() > 0 && hasRoom(q)) {
    const [database] = place.databases;
    const [table] = place.found.size > 0 ? place.found : place.named;
    const step = await (database === undefined
      ? askTable(q, table as string)
      : askDatabase(q, database));
    if (typeof step === 'object') return failed(step.code);
    if (step === 'end') break;
  }
  return paged(q.items, isDone(place) ? null : place, q.tally);
}

/** Every table that was shared, with those only a database or a page names. */
export async function objects(
  ctx: SourceContext,
  { cursor }: PageQuery,
): Promise<Outcome<Paged<SourceObject>>> {
  if (cursor === null) {
    const none = () => new Set<string>();
    return searchTables(ctx, {
      phase: 'tables',
      size: SIZE,
      pass: 1,
      added: false,
      pages: 0,
      databases: none(),
      found: none(),
      named: none(),
      given: none(),
      counted: none(),
      full: false,
    });
  }
  const place = placeIn<ObjectsPlace>(objectsPlace, cursor);
  if (!place.ok) return place;
  if (place.value.phase === 'tables') return searchTables(ctx, place.value);
  if (place.value.phase === 'pages') return searchPages(ctx, place.value);
  return listTables(ctx, place.value);
}

// ---------- the columns ----------

/** An id as it came and decoded; one that cannot be decoded only as it came. */
function formsOf(id: string): string[] {
  try {
    return [id, decodeURIComponent(id)];
  } catch {
    return [id];
  }
}

/**
 * How many rollups go over a relation that is not among the properties: all that shows a relation
 * the vendor left out, because the table it links to is not shared.
 */
function hiddenRelations(properties: Record<string, unknown>): number {
  const all = Object.values(properties).filter(isObject);
  const ids = new Set(all.flatMap(({ id }) => (typeof id === 'string' ? formsOf(id) : [])));
  return all.filter((property) => {
    if (property.type !== 'rollup') return false;
    const { rollup } = property;
    const over = isObject(rollup) ? rollup.relation_property_id : undefined;
    return typeof over !== 'string' || !formsOf(over).some((form) => ids.has(form));
  }).length;
}

/**
 * The relations a page before left over, each with the table it links to when that one can be read.
 * They are found by their ids in the answer of now, whatever they were renamed or changed to.
 */
async function relationFields(
  { ctx, left: calls }: ReturnType<typeof counted>,
  table: string,
  properties: Record<string, unknown>,
  place: z.infer<typeof fieldsPlace>,
): Promise<Outcome<Paged<SourceField>>> {
  const wanted = new Set<unknown>(place.left);
  const made = fieldsOf(
    Object.fromEntries(
      Object.entries(properties).filter(([, one]) => isObject(one) && wanted.has(one.id)),
    ),
  );
  const fieldsBy = new Map<string, SourceField[]>();
  for (const field of made.fields) {
    const [id] = propertiesOf([field]);
    if (id !== undefined) fieldsBy.set(id, [...(fieldsBy.get(id) ?? []), field]);
  }
  const targets = new Map(made.relations.map(({ key, target }) => [key, target]));
  /** Whether a table can be read; this one just was. */
  const readable = new Map([[table, true]]);
  const tally: Tally = new Map();
  const items: SourceField[] = [];
  const left = [...place.left];
  let { tries } = place;
  for (const id of place.left) {
    const fields = fieldsBy.get(id);
    if (fields === undefined) count(tally, 'column_missing');
    else if (fields[0]?.type !== 'reference') items.push(...fields);
    else {
      const target = targets.get(id);
      if (target !== undefined && !readable.has(target)) {
        if (calls() === 0) break;
        const looked = await look(ctx, 'import_data_source', { data_source: target }, tries);
        if (looked.is === 'stopped') return failed(looked.code);
        if (looked.is === 'again') {
          tries += 1;
          break;
        }
        readable.set(target, looked.is === 'there');
      }
      const shared = target !== undefined && readable.get(target) === true;
      if (!shared) count(tally, 'relation_not_shared');
      items.push(...fields.map((field) => (shared ? { ...field, refersTo: target } : field)));
    }
    left.shift();
    tries = 0;
  }
  return paged(items, left.length > 0 ? { left, tries } : null, tally, table);
}

/**
 * The columns of a table: on the first page all but the relations, then the relations. A relation
 * added after the first page belongs to the next list, as any other column does.
 */
export async function fields(
  own: SourceContext,
  { object, cursor }: PageQuery & { object: string },
): Promise<Outcome<Paged<SourceField>>> {
  const table = uuidOf(object);
  if (table === null) return failed('not_found');
  const place = cursor === null ? null : placeIn(fieldsPlace, cursor);
  if (place !== null && !place.ok) return place;
  const calls = counted(own);
  const answer = await calls.ctx.call('import_data_source', { data_source: table });
  if (!answer.ok) return failed(codeOf(answer));
  const { in_trash: trashed, properties } = answer.value;
  if (trashed === true) return failed('not_found');
  if (!isObject(properties)) return failed('bad_answer');
  try {
    if (place !== null) return await relationFields(calls, table, properties, place.value);
    const made = fieldsOf(properties);
    const isRelation = (field: SourceField): boolean => field.type === 'reference';
    const left = made.fields.filter(isRelation).map((field) => field.key);
    const notices = made.notices.map((notice) => ({ ...notice, object: table }));
    const hidden = hiddenRelations(properties);
    if (hidden > 0) notices.push({ code: 'relation_hidden', object: table, count: hidden });
    return {
      ok: true,
      value: {
        items: made.fields.filter((field) => !isRelation(field)),
        cursor: cursorOf(left.length > 0 ? { left, tries: 0 } : null),
        ...(notices.length > 0 && { notices }),
      },
    };
  } catch (error) {
    if (error instanceof NotionShapeError) return failed('bad_answer');
    throw error;
  }
}

// ---------- the people and the account ----------

const shortText = (value: unknown): string | null => {
  const text = typeof value === 'string' ? cellOf(value) : null;
  return text !== null && text.length <= PERSON_CHARS ? text : null;
};

const nameOf = (name: unknown): string =>
  typeof name === 'string' ? cleanText(cleanText(name).slice(0, PERSON_CHARS)) : '';

/** The people of the workspace, without the bots. A 403 is `not_allowed`: rows are read without. */
export async function users(
  ctx: SourceContext,
  { cursor }: PageQuery,
): Promise<Outcome<Paged<SourceUser>>> {
  const place = cursor === null ? null : placeIn(usersPlace, cursor);
  if (place !== null && !place.ok) return place;
  const { at, pages: before } = place?.value ?? { at: undefined, pages: 0 };
  const page = await listPage(ctx, 'import_users', {}, at);
  if (!page.ok) return page;
  const { rows, next } = page.value;
  const pages = before + 1;
  if (next !== null && pages >= USER_PAGES) return failed('bad_answer');
  const tally: Tally = new Map();
  const items: SourceUser[] = [];
  for (const row of rows) {
    const user = isObject(row) ? row : {};
    const id = uuidOf(user.id);
    if (user.type === 'bot') count(tally, 'bots_left_out');
    else if (id === null) count(tally, 'user_not_readable');
    else {
      const email = isObject(user.person) ? shortText(user.person.email) : null;
      items.push({ id, name: nameOf(user.name), email, active: true, role: null });
    }
  }
  return paged(items, next === null ? null : { at: next, pages }, tally);
}

/** The workspace the token belongs to. */
export async function account(
  ctx: SourceContext,
): Promise<Outcome<{ id: string | null; label: string | null }>> {
  const answer = await ctx.call('import_account', {});
  if (!answer.ok) return failed(codeOf(answer));
  const { id, label } = answer.value;
  return { ok: true, value: { id: cellOf(id), label: cellOf(label) } };
}
