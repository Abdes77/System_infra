// The source `microsoft_contacts` (docs/design/part-40-sources.md section 4; autobuild/SPEC.md
// Q40.257 to Q40.261): one person's Outlook address book through the connector of the same name, as
// two tables of text cells, the contacts of all folders and the contact groups. The source holds no
// state: where a read stands is in its cursor (microsoft-contacts-parts.ts), and a page makes at
// most two calls, one after the other, since Microsoft allows 4 at once in a mailbox and other
// programs use it too.
//
// A contact that moves during a whole read: from a folder already read into one still to come, it is
// a row twice, the later one right; from one still to come into one already read, it is missing now
// and comes with the next read of changes, whose token is older than the move.
//
// No `waitMs`: no header of Microsoft is known that says how much of a limit is left. A 429 is left
// to the runner.
import type { Json, JsonObject } from '@erp/config';
import { isoTime } from './cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from './define.ts';
import {
  addFolders,
  GROUP_FIELDS,
  type GroupPlace,
  groupCells,
  hasInternalAddress,
  isId,
  isWhole,
  learnHome,
  markOf,
  next,
  PEOPLE_FIELDS,
  type Place,
  personCells,
  readGroupPlace,
  readPlace,
  writeGroupPlace,
  writePlace,
} from './microsoft-contacts-parts.ts';
import type { Cell } from './table.ts';

const CONTACTS = 'contacts';
const GROUPS = 'contact_groups';
/** The characters of all cells of one page. */
const PAGE_CHARS = 64_000_000;

// ---------- answers and calls ----------

type Failed = Extract<CallOutcome, { ok: false }>;
type Result<T> = { ok: true; value: T } | Failed;

const good = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
const failed = (code: SourceErrorCode): Failed => ({ ok: false, code });

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (of: JsonObject, name: string): Json | undefined =>
  Object.hasOwn(of, name) ? of[name] : undefined;

/** 4xx that say nothing about the place that was asked for. */
const NOT_THE_PLACE: ReadonlySet<number> = new Set([401, 403, 408, 429]);

/** One call; `placed`: it goes on with a token or a number of ours, which may be what is refused. */
async function call(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  placed = false,
): Promise<CallOutcome> {
  const answer = await ctx.call(operation, input);
  if (answer.ok || !placed) return answer;
  const { status } = answer;
  const gone = status !== undefined && status >= 400 && status < 500 && !NOT_THE_PLACE.has(status);
  return gone ? failed('cursor_expired') : answer;
}

interface Rows {
  rows: JsonObject[];
  /** The vendor sent an empty 204 or 304. */
  empty: boolean;
}

/** The rows of an answer, counted before any is looked at. */
function rowsIn(value: Record<string, Json>): Result<Rows> {
  const { rows, empty } = value;
  if (!Array.isArray(rows) || rows.length > SOURCE_LIMITS.pageRows) return failed('bad_answer');
  return good({ rows: rows as JsonObject[], empty: empty === true });
}

// ---------- lists of folders and groups ----------

interface ListAt {
  p?: string | number | undefined;
  last?: string | undefined;
}

interface Listed {
  rows: JsonObject[];
  /** Where the list goes on; `null` at its end. */
  on: { p: string } | { p: number; last: string } | null;
}

/**
 * One page of a list. A number is asked for one row early (V9): that row must be the last of the
 * page before, or rows have moved and one would be missed without a word.
 */
async function listPage(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  { p, last }: ListAt,
): Promise<Result<Listed>> {
  const where: JsonObject = {};
  if (typeof p === 'number') where.skip = p - 1;
  else if (p !== undefined) where.skip_token = p;
  const answer = await call(ctx, operation, { ...input, ...where }, p !== undefined);
  if (!answer.ok) return answer;
  const read = rowsIn(answer.value);
  if (!read.ok) return read;
  // Only a list not yet begun may be empty without a body: else its rest would be lost.
  if (read.value.empty)
    return p === undefined ? good({ rows: [], on: null }) : failed('bad_answer');
  let { rows } = read.value;
  if (typeof p === 'number') {
    if (rows[0]?.id !== last) return failed('cursor_expired');
    rows = rows.slice(1);
  }
  const to = answer.value.next;
  if (to === undefined) return good({ rows, on: null });
  if (typeof to === 'string') {
    return to === p ? failed('bad_answer') : good({ rows, on: { p: to } });
  }
  const end = rows.at(-1)?.id;
  if (typeof to !== 'number' || to <= (typeof p === 'number' ? p : 0) || !isId(end)) {
    return failed('bad_answer');
  }
  return good({ rows, on: { p: to, last: end } });
}

// ---------- pages ----------

/** A row of a page: its id, its time and one cell for each of the columns of its object. */
interface Made {
  id: string;
  changedAt: string | null;
  cells: Cell[];
}

const made = (row: JsonObject, id: string, cells: Cell[]): Made => ({
  id,
  changedAt: isoTime(own(row, 'lastModifiedDateTime')),
  cells,
});

interface Rest {
  cursor: string | null;
  mark?: string;
  notices: SourceNotice[];
}

/** The page with the columns asked for, in their order. */
function pageOf(
  q: ReadQuery,
  known: readonly SourceField[],
  rows: readonly Made[],
  { cursor, mark, notices }: Rest,
): Result<SourcePage> {
  const at = new Map(known.map((field, i) => [field.key, i]));
  const picks = q.fields.map((field) => at.get(field.key));
  let chars = 0;
  const cells = rows.map((row) =>
    picks.map((i) => {
      const cell = i === undefined ? null : (row.cells[i] ?? null);
      chars += cell?.length ?? 0;
      return cell;
    }),
  );
  if (chars > PAGE_CHARS) return failed('too_large');
  return good({
    table: { name: q.object, columns: q.fields.map((field) => field.column), rows: cells },
    ids: rows.map((row) => row.id),
    changedAt: rows.map((row) => row.changedAt),
    cursor,
    ...(mark !== undefined && { mark }),
    ...(notices.length > 0 && { notices }),
  });
}

// ---------- contacts ----------

const notice = (code: string, count = 1): SourceNotice => ({ code, object: CONTACTS, count });

/** The page that ends a step: `to` is where the next one goes on. */
function contactsPage(
  q: ReadQuery,
  from: Place,
  to: Place,
  rows: readonly Made[],
  notices: SourceNotice[],
): Result<SourcePage> {
  const walking = (s: Place['s']) => s === 'top' || s === 'sub';
  if (walking(from.s) && (to.s === 'rest' || to.s === 'end') && to.home === null) {
    notices.push(notice('default_folder_unknown'));
  }
  if (to.s !== 'end') {
    return pageOf(q, PEOPLE_FIELDS, rows, { cursor: writePlace(to).text, notices });
  }
  const mark = markOf(to);
  if ('none' in mark) notices.push(notice('changes_not_kept'));
  return pageOf(q, PEOPLE_FIELDS, rows, { cursor: null, mark: JSON.stringify(mark), notices });
}

/** The step on a list that is not at its end. */
function stay({ p: _p, last: _last, ...place }: Place, on: NonNullable<Listed['on']>): Place {
  return { ...place, ...on };
}

/** The place with folder `n` (from 1) holding this token of changes. */
function withToken(place: Place, n: number, token: string | null | false): Place {
  const folders = place.folders.map((folder, i): Place['folders'][number] =>
    i === n - 1 ? [folder[0], token] : folder,
  );
  return { ...place, folders };
}

/** Microsoft no longer knows folder `n`: the read goes on without the rows of this page. */
const folderGone = (q: ReadQuery, place: Place, n: number): Result<SourcePage> =>
  contactsPage(
    q,
    place,
    next(withToken(place, n, false), false, false),
    [],
    [notice('folder_gone')],
  );

interface People {
  rows: JsonObject[];
  /** The skip token of the next page; without it the folder is read to its end. */
  skip?: string;
  /** The folder's token of changes. */
  delta: string | null;
}

async function peoplePage(
  ctx: SourceContext,
  size: number,
  folder: string | null,
  p: Place['p'],
): Promise<Result<People>> {
  const input = {
    size,
    ...(folder !== null && { folder }),
    ...(p !== undefined && { skip_token: p }),
  };
  const answer = await call(ctx, 'import_page', input, p !== undefined);
  if (!answer.ok) return answer;
  const read = rowsIn(answer.value);
  if (!read.ok) return read;
  const { rows, empty } = read.value;
  if (empty) return p === undefined ? good({ rows, delta: null }) : failed('bad_answer');
  const { next: skip, delta } = answer.value;
  if (typeof skip === 'string') {
    return skip === p ? failed('bad_answer') : good({ rows, skip, delta: null });
  }
  return typeof delta === 'string' ? good({ rows, delta }) : failed('bad_answer');
}

/**
 * The rows to hand on. A row Microsoft reports as removed, or one that lacks a member, says nothing
 * by itself: the person has to be looked up. Looking up comes with the read of changes; until then
 * such a row is an answer that cannot be read.
 */
function settle(rows: JsonObject[]): Result<JsonObject[]> {
  const unsettled = rows.some((row) => isObject(own(row, '@removed')) || !isWhole(row));
  return unsettled ? failed('bad_answer') : good(rows);
}

interface PeopleMade {
  rows: Made[];
  notices: SourceNotice[];
}

/** The rows of one folder, `name` as Microsoft gives it; an id twice keeps the last. */
function peopleMade(rows: readonly JsonObject[], name: unknown): Result<PeopleMade> {
  const byId = new Map<string, JsonObject>();
  for (const row of rows) {
    const id = own(row, 'id');
    if (typeof id !== 'string') return failed('bad_answer');
    byId.set(id, row);
  }
  const internal = [...byId.values()].filter(hasInternalAddress).length;
  return good({
    rows: [...byId].map(([id, row]) => made(row, id, personCells(row, name))),
    notices:
      internal === 0
        ? []
        : [{ code: 'internal_address', object: CONTACTS, column: 'email', count: internal }],
  });
}

/** A page of the default folder. The first one finds that folder's id on the way. */
async function defaultPage(
  ctx: SourceContext,
  q: ReadQuery,
  start: Place,
): Promise<Result<SourcePage>> {
  let place = start;
  if (place.p === undefined && place.home === null && place.me !== true) {
    const answer = await call(ctx, 'import_home', {});
    if (!answer.ok) return answer;
    const home = rowsIn(answer.value);
    if (!home.ok) return home;
    place = learnHome(place, home.value.rows);
    // Without its id the folder is read at the address Microsoft's guide does not name.
    if (place.home === null) place = { ...place, me: true };
  }
  const folder = place.me === true ? null : place.home;
  const page = await peoplePage(ctx, q.size, folder, place.p);
  if (!page.ok) return page;
  const settled = settle(page.value.rows);
  if (!settled.ok) return settled;
  const people = peopleMade(settled.value, null);
  if (!people.ok) return people;
  place = learnHome(place, settled.value);
  const { skip, delta } = page.value;
  const to =
    skip === undefined ? next({ ...place, token: delta }, false, false) : stay(place, { p: skip });
  return contactsPage(q, place, to, people.value.rows, people.value.notices);
}

/** A page of a list of folders: the top one, or the children of one. */
async function folderList(
  ctx: SourceContext,
  q: ReadQuery,
  place: Place,
): Promise<Result<SourcePage>> {
  const n = place.s === 'sub' ? (place.n ?? 0) : null;
  // `readPlace` took the cursor, so the folder of `n` is there.
  const folder =
    n === null
      ? null
      : n === 0
        ? place.home
        : n > 0
          ? place.folders[n - 1]?.[0]
          : place.up?.[-n - 1];
  const page = await listPage(ctx, 'import_folders', folder ? { folder } : {}, place);
  if (!page.ok) {
    if (place.p !== undefined || n === null) return page;
    const { status } = page;
    // A folder of `up` is our guess: one that cannot be asked is passed over.
    if (n < 0 && (status === 400 || status === 403 || status === 404)) {
      return contactsPage(q, place, next(place, false, false), [], []);
    }
    return n > 0 && status === 404 ? folderGone(q, place, n) : page;
  }
  const added = addFolders(place, page.value.rows);
  if (added === null) return failed('bad_answer');
  const { on } = page.value;
  if (added.cut > 0) {
    const to = next(added.place, false, true);
    return contactsPage(q, place, to, [], [notice('too_many_folders', added.cut)]);
  }
  const to = on === null ? next(added.place, false, false) : stay(added.place, on);
  return contactsPage(q, place, to, [], []);
}

/** A page of the people of one folder; its name is asked only when the page has rows. */
async function folderPeople(
  ctx: SourceContext,
  q: ReadQuery,
  place: Place,
): Promise<Result<SourcePage>> {
  const n = place.n ?? 0;
  const folder = place.folders[n - 1]?.[0];
  if (folder === undefined) return failed('cursor_expired');
  const page = await peoplePage(ctx, q.size, folder, place.p);
  if (!page.ok) {
    return place.p === undefined && page.status === 404 ? folderGone(q, place, n) : page;
  }
  const settled = settle(page.value.rows);
  if (!settled.ok) return settled;
  let name: unknown = null;
  if (settled.value.length > 0) {
    const answer = await call(ctx, 'import_folder', { folder });
    if (!answer.ok) return answer.status === 404 ? folderGone(q, place, n) : answer;
    const { folder: found } = answer.value;
    if (!isObject(found)) return failed('bad_answer');
    name = own(found, 'displayName');
  }
  const people = peopleMade(settled.value, name);
  if (!people.ok) return people;
  const { skip, delta } = page.value;
  const to =
    skip === undefined ? next(withToken(place, n, delta), false, false) : stay(place, { p: skip });
  return contactsPage(q, place, to, people.value.rows, people.value.notices);
}

const START: Place = { v: 1, s: 'first', home: null, token: null, folders: [] };

async function readContacts(ctx: SourceContext, q: ReadQuery): Promise<Result<SourcePage>> {
  // Reading from a mark is not built yet: whoever holds one reads everything again.
  if (q.since?.mark !== undefined) return failed('cursor_expired');
  const place = q.cursor === null ? START : readPlace(q.cursor);
  if (place === null || place.s === 'end') return failed('cursor_expired');
  if (place.s === 'first') return defaultPage(ctx, q, place);
  return place.s === 'rest' ? folderPeople(ctx, q, place) : folderList(ctx, q, place);
}

// ---------- contact groups ----------

const groupNotice = (code: string): SourceNotice => ({ code, object: GROUPS, count: 1 });

function groupsPage(
  q: ReadQuery,
  to: GroupPlace | null,
  rows: readonly Made[],
  notices: SourceNotice[],
): Result<SourcePage> {
  const cursor = to === null ? null : writeGroupPlace(to);
  if (to !== null && cursor === null) return failed('bad_answer');
  return pageOf(q, GROUP_FIELDS, rows, { cursor, notices });
}

/** A page of the list of groups: ids only. */
async function groupList(
  ctx: SourceContext,
  q: ReadQuery,
  at: ListAt,
): Promise<Result<SourcePage>> {
  const page = await listPage(ctx, 'import_groups', {}, at);
  if (!page.ok) return page;
  const found = page.value.rows.map((row) => row.id);
  if (!found.every(isId)) return failed('bad_answer');
  const ids = [...new Set(found)];
  const { on } = page.value;
  const to: GroupPlace | null =
    ids.length > 0 ? { v: 1, ...on, ids, n: 0 } : on === null ? null : { v: 1, ...on };
  return groupsPage(q, to, [], []);
}

/** One group, one page. */
async function oneGroup(
  ctx: SourceContext,
  q: ReadQuery,
  place: GroupPlace & { ids: string[] },
): Promise<Result<SourcePage>> {
  const { ids, n = 0, p, last } = place;
  const to: GroupPlace | null =
    n + 1 < ids.length
      ? { ...place, n: n + 1 }
      : p === undefined
        ? null
        : { v: 1, p, ...(last !== undefined && { last }) };
  const answer = await call(ctx, 'import_group', { group: ids[n] ?? '' });
  if (!answer.ok) {
    return answer.status === 404 ? groupsPage(q, to, [], [groupNotice('group_gone')]) : answer;
  }
  const { group } = answer.value;
  if (!isObject(group)) return failed('bad_answer');
  const id = own(group, 'id');
  if (typeof id !== 'string') return failed('bad_answer');
  const cut = Object.hasOwn(group, 'members@odata.nextLink');
  return groupsPage(
    q,
    to,
    [made(group, id, groupCells(group))],
    cut ? [groupNotice('members_cut')] : [],
  );
}

async function readGroups(ctx: SourceContext, q: ReadQuery): Promise<Result<SourcePage>> {
  if (q.cursor === null) return groupList(ctx, q, {});
  const place = readGroupPlace(q.cursor);
  if (place === null) return failed('cursor_expired');
  const { ids } = place;
  return ids === undefined ? groupList(ctx, q, place) : oneGroup(ctx, q, { ...place, ids });
}

// ---------- the source ----------

const object = (key: string, label: string, changes: SourceObject['changes']): SourceObject => ({
  key,
  label,
  idField: 'id',
  count: null,
  changes,
});

/** How the groups may be refused and the contacts still be read. */
const NO_GROUPS: ReadonlySet<SourceErrorCode> = new Set(['refused', 'not_allowed', 'not_found']);

export const microsoftContacts = defineIntakeSource({
  key: 'microsoft_contacts',
  feature: 'intake.microsoft_contacts',
  connectors: ['microsoft_contacts'],
  kind: 'address_book',
  operations: [
    'import_home',
    'import_page',
    'import_person',
    'import_folders',
    'import_folder',
    'import_groups',
    'import_group',
    'import_account',
  ],
  params: [],
  // 10,000 requests in 10 minutes are allowed; one in 100 ms makes at most 6,000.
  pace: { minIntervalMs: 100, pageSize: 100, maxCalls: 2, timeoutMs: 6_000 },

  async account(ctx) {
    const answer = await ctx.call('import_account', {});
    if (!answer.ok) return answer;
    const { id, mail, userPrincipalName, displayName } = answer.value;
    // Never `null`: without an id two mailboxes could be mixed unnoticed.
    if (typeof id !== 'string' || id === '') return failed('bad_answer');
    const label = [mail, userPrincipalName, displayName].find(
      (text): text is string => typeof text === 'string' && text !== '',
    );
    return good({ id, label: label ?? null });
  },

  async objects(ctx, q) {
    if (q.cursor !== null) return failed('cursor_expired');
    // A personal account may not have groups at all.
    const groups = await ctx.call('import_groups', {});
    if (!groups.ok && !NO_GROUPS.has(groups.code)) return groups;
    const contacts = object(CONTACTS, 'Contacts', 'mark');
    // The lists other than rows have no way to hand on a wait (`Paged` has no `waitMs`).
    return good(
      groups.ok
        ? { items: [contacts, object(GROUPS, 'Distribution lists', 'full')], cursor: null }
        : { items: [contacts], cursor: null, notices: [groupNotice('groups_not_given')] },
    );
  },

  async fields(_ctx, q): Promise<Outcome<{ items: SourceField[]; cursor: null }>> {
    if (q.cursor !== null) return failed('cursor_expired');
    if (q.object !== CONTACTS && q.object !== GROUPS) return failed('not_found');
    const fields = q.object === CONTACTS ? PEOPLE_FIELDS : GROUP_FIELDS;
    return good({ items: fields.map((field) => ({ ...field })), cursor: null });
  },

  async read(ctx, q) {
    if (q.object === CONTACTS) return readContacts(ctx, q);
    return q.object === GROUPS ? readGroups(ctx, q) : failed('not_found');
  },
});
