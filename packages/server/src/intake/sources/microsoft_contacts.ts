// The source `microsoft_contacts` (docs/design/part-40-sources.md section 4; autobuild/SPEC.md
// Q40.257 to Q40.261): one person's Outlook address book through the connector of the same name, as
// two tables of text cells, the contacts of all folders and the contact groups. The source holds no
// state: where a read stands is in its cursor (microsoft-contacts-parts.ts), and a page makes at
// most three calls, one after the other, since Microsoft allows 4 at once in a mailbox and other
// programs use it too.
//
// Changes: the mark holds one token of Microsoft for each folder. A read from it walks the folders
// anew (a new one has no other sign), then reads each with its token. It is read from `q.since` on
// every page and never copied into the cursor.
//
// Microsoft says of a person moved to another folder the same as of a deleted one, and the folders'
// tokens are taken at different moments. So no removal is believed before the person was asked for:
// the ids wait in the place's `q`, and while it is not empty a page looks people up and does nothing
// else. The same goes for a row that lacks a member.
//
// A 404 alone is not believed either: Microsoft also gives it for a mailbox that is moving, has lost
// its licence or is not there, and then everybody would be gone. What answers 404 is gone only when
// the mailbox itself answered after that (`alive`) and the thing is then a 404 once more: one
// outage, however short or long, cannot give that. A person or a group is asked again on the same
// page; a folder on the next one (`gone` in the place), as no call is left for it.
//
// An answer without content ends nothing. Microsoft ends a page of changes with a link, so an empty
// 204 or 304 there is `bad_answer`, not "nothing changed". A list of folders or groups may end
// without a link: `value: []` is an empty list. An empty 204 or 304 is no list, but for a mailbox
// that answers nothing else from the first request on, which is read as an empty one; once it says
// anything, that read starts anew (`cursor_expired`), since its default folder was passed over.
//
// So `deleted` may name an id that an earlier page gave as a row, and a later page may give a row for
// an id named as deleted: THE LATER WORD WINS, and the caller must keep it so. "The row wins"
// (Q40.340) would keep a person who was deleted during a read.
//
// A contact that moves during a whole read: from a folder already read into one still to come, it is
// a row twice, the later one right; from one still to come into one already read, it is missing now
// and comes with the next read of changes, whose token is older than the move.
//
// A person who answers from a folder outside the list is in Deleted Items, and so deleted, only when
// the list is whole. When folders were left out (`cut` in the place) the two look the same, and the
// person is neither a row nor deleted. In a whole read the default folder comes before the walk, and
// nobody knows by then whether folders will be left out: the place holds such people (`held`) until
// the walk is over. With the list whole they are then looked up once more (`q`), for they may have
// moved since, also back into the default folder, which would not say so again. Nobody is judged when
// the walk left folders out or when the default folder's id was taken back meanwhile: they may live in
// that one. Only one for whom `held` has no room is named at once (`out`), and either of the two after
// that ends the read, for everything to be read anew.
//
// Whoever is held after the walk is asked for once more at the end of the read, unless a page said
// something of them before: those the walk could not judge, and those a lookup handed on as a row of
// a folder still to be read and in no mark. When one of them is deleted before that folder is read,
// it never says so, for its token is younger. Only a proven 404 counts there, and nothing is said of
// whoever answers: the list is as old as the walk, and where they are now is the next read's to say.
//
// Known limits: people who did not change keep the old name of a renamed folder until the next whole
// read; a person moved during a read into a folder made after its walk is `deleted` until the next
// read of changes; while the default folder is unknown, a person moved to Deleted Items stays.
//
// No `waitMs`: no header of Microsoft is known that says how much of a limit is left. A 429 is left
// to the runner.
import type { Json, JsonObject } from '@erp/config';
import type { Cell } from '@erp/intake';
import { connectorText } from '../../connectors/text.ts';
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
  folderName,
  GROUP_FIELDS,
  type GroupPlace,
  groupCells,
  hasInternalAddress,
  hold,
  homeAfter,
  isId,
  isWhole,
  learnHome,
  type Mark,
  markOf,
  next,
  PEOPLE_FIELDS,
  type Place,
  personCells,
  queue,
  readGroupPlace,
  readMark,
  readPlace,
  release,
  writeGroupPlace,
  writePlace,
} from './microsoft-contacts-parts.ts';

const CONTACTS = 'contacts';
const GROUPS = 'contact_groups';
/** The characters of all cells of one page. */
const PAGE_CHARS = 64_000_000;
/** The rows of a page in a read of changes, so that the ids to look up fit into the cursor. */
const CHANGE_ROWS = 25;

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
  /** The mailbox has given nothing but empty answers yet: one more is an empty list. */
  silent?: boolean;
}

interface Listed {
  rows: JsonObject[];
  /** Where the list goes on; `null` at its end. */
  on: { p: string } | { p: number; last: string } | null;
  /** The answer was an empty 204 or 304. */
  empty?: true;
}

/**
 * One page of a list. A number is asked for one row early (V9): that row must be the last of the
 * page before, or rows have moved and one would be missed without a word.
 */
async function listPage(
  ctx: SourceContext,
  operation: string,
  input: JsonObject,
  { p, last, silent = false }: ListAt,
): Promise<Result<Listed>> {
  const where: JsonObject = {};
  if (typeof p === 'number') where.skip = p - 1;
  else if (p !== undefined) where.skip_token = p;
  const answer = await call(ctx, operation, { ...input, ...where }, p !== undefined);
  if (!answer.ok) return answer;
  const read = rowsIn(answer.value);
  if (!read.ok) return read;
  if (read.value.empty)
    return silent ? good({ rows: [], on: null, empty: true }) : failed('bad_answer');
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
  deleted?: readonly string[];
  notices: SourceNotice[];
}

/** The page with the columns asked for, in their order. */
function pageOf(
  q: ReadQuery,
  known: readonly SourceField[],
  rows: readonly Made[],
  { cursor, mark, deleted = [], notices }: Rest,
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
    ...(deleted.length > 0 && { deleted: [...deleted] }),
    cursor,
    ...(mark !== undefined && { mark }),
    ...(notices.length > 0 && { notices }),
  });
}

// ---------- contacts ----------

const notice = (code: string, count = 1): SourceNotice => ({ code, object: CONTACTS, count });

/** The mark a read of changes starts from; `null`: a whole read. */
type Since = Extract<Mark, { token: string }> | null;

/** Whether the mark was made with this folder, the default one included. */
const inMark = (since: Since, folder: string): boolean =>
  since !== null && (since.home === folder || since.folders.some(([id]) => id === folder));

/** The folder's token in the mark. */
const tokenIn = (since: Since, folder: string): string | undefined =>
  since?.folders.find(([id]) => id === folder)?.[1];

/** Whether a folder of the mark is neither in the list of the walk nor the default one. */
function lostFolder(since: Since, { folders, home }: Place): boolean {
  const known = new Set([...folders.map(([id]) => id), home]);
  return since?.folders.some(([id]) => !known.has(id)) ?? false;
}

/** The page that ends a step: `to` is where the next one goes on. */
function contactsPage(
  q: ReadQuery,
  since: Since,
  from: Place,
  step: Place,
  rows: readonly Made[],
  notices: SourceNotice[],
  gone: readonly string[] = [],
  ahead: string | null = null,
): Result<SourcePage> {
  let to = release(step, [...rows.map((row) => row.id), ...gone]);
  // Without room it is as if the person had not been noted: a deletion may be missed, no more.
  if (ahead !== null) to = hold(to, ahead) ?? to;
  const walked = from.s === 'top' || from.s === 'sub';
  // The walk of a read of changes ends before the default folder. Nobody says which people were in
  // a folder that is gone, so everything has to be read anew.
  if (walked && to.s === 'first' && lostFolder(since, to)) return failed('cursor_expired');
  // The walk is over: with a list that is whole, whoever was held can be judged now, and is asked for
  // again. Where they were before the walk says nothing any more: one who is back in the default
  // folder, which was read, would be a row nowhere.
  if (walked && (to.s === 'rest' || to.s === 'end')) {
    // Whoever was named before for want of room may live in the default folder, now unknown.
    if (to.home === null && to.out === true) return failed('cursor_expired');
    if (to.held !== undefined && to.cut !== true && to.home !== null) {
      const { held, ...judged } = to;
      to = { ...judged, q: held };
    }
  }
  if ((walked || from.s === 'first') && (to.s === 'rest' || to.s === 'end') && to.home === null) {
    notices.push(notice('default_folder_unknown'));
  }
  if (to.s !== 'end' || to.q !== undefined || to.held !== undefined) {
    return pageOf(q, PEOPLE_FIELDS, rows, { cursor: writePlace(to).text, deleted: gone, notices });
  }
  const mark = markOf(to);
  if ('none' in mark) notices.push(notice('changes_not_kept'));
  const text = JSON.stringify(mark);
  return pageOf(q, PEOPLE_FIELDS, rows, { cursor: null, mark: text, deleted: gone, notices });
}

/** The step on a list that is not at its end. */
function stay(
  { p: _p, last: _last, gone: _gone, ...place }: Place,
  on: NonNullable<Listed['on']>,
): Place {
  return { ...place, ...on };
}

/** The place with folder `n` (from 1) holding this token of changes. */
function withToken(place: Place, n: number, token: string | null | false): Place {
  const folders = place.folders.map((folder, i): Place['folders'][number] =>
    i === n - 1 ? [folder[0], token] : folder,
  );
  return { ...place, folders };
}

/**
 * Whether the mailbox answers now, asked after a 404. `import_home` reads the mailbox, which `/me`
 * does not (it reads the directory), and needs no id: it also holds while the default folder is
 * unknown, and an empty address book answers it with `value: []`. A 404 here too is `unavailable`:
 * the runner asks the same page again for a day and then stops, so nobody is named as deleted and no
 * read ends as whole; `not_found` would give up on a mailbox that is only moving.
 */
async function alive(ctx: SourceContext, home: string | null): Promise<Result<null>> {
  const answer = await call(ctx, 'import_home', {});
  if (!answer.ok) return answer.status === 404 ? failed('unavailable') : answer;
  const read = rowsIn(answer.value);
  if (!read.ok) return read;
  if (read.value.empty) return failed('bad_answer');
  const parent = read.value.rows[0] && own(read.value.rows[0], 'parentFolderId');
  // Another default folder than the one of this read: another mailbox answers, after a new sign-in.
  return home !== null && isId(parent) && parent !== home ? failed('cursor_expired') : good(null);
}

/** After a 404 to this call: good when it is gone, with the mailbox alive in between. */
async function stillGone(
  ctx: SourceContext,
  home: string | null,
  operation: string,
  input: JsonObject,
): Promise<Result<null>> {
  const lives = await alive(ctx, home);
  if (!lives.ok) return lives;
  const again = await call(ctx, operation, input);
  // There after all: the mailbox has just come back, and the page is asked for again later.
  if (again.ok) return failed('unavailable');
  return again.status === 404 ? good(null) : again;
}

/**
 * After a 404 for a folder: `null` when it is gone, which is the second time in a row, else the page
 * that comes back to it.
 */
async function folderDoubt(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  place: Place,
  folder: string,
): Promise<Result<SourcePage> | null> {
  const lives = await alive(ctx, place.home);
  if (!lives.ok) return lives;
  if (place.gone === folder) return null;
  return contactsPage(q, since, place, { ...place, gone: folder }, [], []);
}

/**
 * Microsoft no longer knows folder `n`: the read goes on without the rows of this page. Not for a
 * folder of the mark, whose people would be lost without a word, nor when people of it may have been
 * handed on, by an earlier page or a lookup: no token of it is kept, so nobody would say they went.
 */
async function folderGone(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  place: Place,
  n: number,
): Promise<Result<SourcePage>> {
  const folder = place.folders[n - 1]?.[0] ?? '';
  if (place.p !== undefined || place.ahead === true) return failed('cursor_expired');
  if (inMark(since, folder)) return failed('cursor_expired');
  const doubt = await folderDoubt(ctx, q, since, place, folder);
  if (doubt !== null) return doubt;
  const to = next(withToken(place, n, false), since !== null, false);
  return contactsPage(q, since, place, to, [], [notice('folder_gone')]);
}

interface People {
  rows: JsonObject[];
  /** The skip token of the next page; without it the folder is read to its end. */
  skip?: string;
  /** The folder's token of changes. */
  delta: string | null;
}

/**
 * A page of one folder: from the start, from the token of changes `since`, or going on at `p`.
 * `silent`: the mailbox has given nothing but empty answers yet.
 */
async function peoplePage(
  ctx: SourceContext,
  size: number,
  folder: string | null,
  p: Place['p'],
  since: string | undefined,
  silent = false,
): Promise<Result<People>> {
  const token = p === undefined ? since : undefined;
  const input = {
    size,
    ...(folder !== null && { folder }),
    ...(p !== undefined && { skip_token: p }),
    ...(token !== undefined && { delta_token: token }),
  };
  const placed = p !== undefined || token !== undefined;
  const answer = await call(ctx, 'import_page', input, placed);
  if (!answer.ok) return answer;
  const read = rowsIn(answer.value);
  if (!read.ok) return read;
  const { rows, empty } = read.value;
  // No token of changes comes of it, which the end of the read says (`changes_not_kept`).
  if (empty) return silent && !placed ? good({ rows, delta: null }) : failed('bad_answer');
  const { next: skip, delta } = answer.value;
  if (typeof skip === 'string') {
    return skip === p ? failed('bad_answer') : good({ rows, skip, delta: null });
  }
  return typeof delta === 'string' ? good({ rows, delta }) : failed('bad_answer');
}

interface Settled {
  /** The rows to hand on. */
  rows: JsonObject[];
  /** The people to look up. */
  look: string[];
}

/**
 * A row Microsoft reports as removed, or one that lacks a member, says nothing by itself: the person
 * has to be looked up, and no other row of the same id on this page is handed on.
 */
function settle(rows: JsonObject[]): Result<Settled> {
  const look = new Set<string>();
  for (const row of rows) {
    if (!Object.hasOwn(row, '@removed') && isWhole(row)) continue;
    const id = own(row, 'id');
    if (!isId(id)) return failed('bad_answer');
    look.add(id);
  }
  const whole = rows.filter((row) => {
    const id = own(row, 'id');
    return typeof id !== 'string' || !look.has(id);
  });
  return good({ rows: whole, look: [...look] });
}

/** The next place with the people still to be looked up. */
function toLookUp(to: Place, ids: readonly string[]): Result<Place> {
  if (ids.length === 0) return good(to);
  const queued = queue(to, ids);
  return queued === null ? failed('too_large') : good(queued);
}

/** The id of a row. `delta` is the name of a list: nothing can be asked for by it. */
function rowId(row: JsonObject): string | null {
  const id = own(row, 'id');
  return typeof id === 'string' && id.toLowerCase() !== 'delta' ? id : null;
}

interface PeopleMade {
  rows: Made[];
  notices: SourceNotice[];
}

/** The rows of one folder, `name` as Microsoft gives it; an id twice keeps the last. */
function peopleMade(rows: readonly JsonObject[], name: unknown): Result<PeopleMade> {
  // Once for all rows: a name may be as long as an answer.
  const folder = folderName(name);
  const byId = new Map<string, JsonObject>();
  for (const row of rows) {
    const id = rowId(row);
    if (id === null) return failed('bad_answer');
    byId.set(id, row);
  }
  const internal = [...byId.values()].filter(hasInternalAddress).length;
  return good({
    rows: [...byId].map(([id, row]) => made(row, id, personCells(row, folder))),
    notices:
      internal === 0
        ? []
        : [{ code: 'internal_address', object: CONTACTS, column: 'email', count: internal }],
  });
}

/** A page of the default folder. The first one of a whole read finds that folder's id on the way. */
async function defaultPage(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  start: Place,
): Promise<Result<SourcePage>> {
  let place = start;
  let silent = false;
  if (place.p === undefined && place.home === null && place.me !== true) {
    const found = await findHome(ctx, place);
    if (!found.ok) return found;
    ({ place, silent } = found.value);
    // Without its id the folder is read at the address Microsoft's guide does not name.
    if (place.home === null) place = { ...place, me: true };
  }
  const folder = place.me === true ? null : place.home;
  const size = since === null ? q.size : Math.min(q.size, CHANGE_ROWS);
  const page = await peoplePage(ctx, size, folder, place.p, since?.token, silent);
  if (!page.ok) return page;
  const settled = settle(page.value.rows);
  if (!settled.ok) return settled;
  const people = peopleMade(settled.value.rows, null);
  if (!people.ok) return people;
  const before = place.home;
  place = homeAfter(place, page.value.rows, since !== null);
  // Taken back on this page: whoever was named by it may live in the default folder after all.
  if (before !== null && place.home === null && place.out === true) return failed('cursor_expired');
  const { skip, delta } = page.value;
  const step =
    skip === undefined
      ? next({ ...place, token: delta }, since !== null, false)
      : stay(place, { p: skip });
  const to = toLookUp(step, settled.value.look);
  if (!to.ok) return to;
  const { rows, notices } = people.value;
  return contactsPage(q, since, place, to.value, rows, notices);
}

interface Home {
  place: Place;
  /** The answer was an empty 204 or 304. */
  silent: boolean;
}

/** The place with the default folder's id, when one of its people can be asked for it. */
async function findHome(ctx: SourceContext, place: Place): Promise<Result<Home>> {
  const answer = await call(ctx, 'import_home', {});
  if (!answer.ok) return answer;
  const home = rowsIn(answer.value);
  if (!home.ok) return home;
  return good({ place: learnHome(place, home.value.rows), silent: home.value.empty });
}

/** A page of a list of folders: the top one, or the children of one. */
async function folderList(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  place: Place,
): Promise<Result<SourcePage>> {
  const n = place.s === 'sub' ? (place.n ?? 0) : null;
  const changes = since !== null;
  // `readPlace` took the cursor, so the folder of `n` is there.
  const folder =
    n === null
      ? null
      : n === 0
        ? place.home
        : n > 0
          ? place.folders[n - 1]?.[0]
          : place.up?.[-n - 1];
  // In a whole read the default folder has a token by now, unless its answers were all empty.
  const silent =
    !changes && n === null && place.p === undefined && place.token === null && place.lost !== true;
  const { p, last } = place;
  const input: JsonObject = folder ? { folder } : {};
  const page = await listPage(ctx, 'import_folders', input, { p, last, silent });
  if (!page.ok) {
    if (place.p !== undefined || n === null) return page;
    const { status } = page;
    if (status === 404 && inMark(since, folder ?? '')) return failed('cursor_expired');
    // A folder of `up` is our guess: one that cannot be asked is passed over.
    if (n < 0 && (status === 400 || status === 403 || status === 404)) {
      const doubt = status === 404 ? await folderDoubt(ctx, q, since, place, folder ?? '') : null;
      return doubt ?? contactsPage(q, since, place, next(place, changes, false), [], []);
    }
    return n > 0 && status === 404 ? folderGone(ctx, q, since, place, n) : page;
  }
  // The mailbox speaks after all, so its default folder was not empty but unanswered, and no later
  // page comes back to it.
  if (silent && page.value.empty !== true) return failed('cursor_expired');
  const added = addFolders(place, page.value.rows);
  if (added === null) return failed('bad_answer');
  const { on } = page.value;
  if (added.cut > 0) {
    // Whoever was named as deleted before the walk, for want of room, may live in one of these.
    if (place.out === true) return failed('cursor_expired');
    const to = next(added.place, changes, true);
    const cut = notice('too_many_folders', added.cut);
    return contactsPage(q, since, place, to, [], [cut]);
  }
  const to = on === null ? next(added.place, changes, false) : stay(added.place, on);
  return contactsPage(q, since, place, to, [], []);
}

/** The name in the answer for one folder; without the member the answer says nothing. */
function nameIn({ folder }: Record<string, Json>): Result<Json> {
  const name = isObject(folder) ? own(folder as JsonObject, 'displayName') : undefined;
  return name === undefined ? failed('bad_answer') : good(name);
}

/** A page of the people of one folder; its name is asked only when the page has rows. */
async function folderPeople(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  place: Place,
): Promise<Result<SourcePage>> {
  const n = place.n ?? 0;
  const folder = place.folders[n - 1]?.[0];
  if (folder === undefined) return failed('cursor_expired');
  const size = since === null ? q.size : Math.min(q.size, CHANGE_ROWS);
  const page = await peoplePage(ctx, size, folder, place.p, tokenIn(since, folder));
  if (!page.ok) {
    const gone = place.p === undefined && page.status === 404;
    return gone ? folderGone(ctx, q, since, place, n) : page;
  }
  const settled = settle(page.value.rows);
  if (!settled.ok) return settled;
  let name: unknown = null;
  if (settled.value.rows.length > 0) {
    const answer = await call(ctx, 'import_folder', { folder });
    if (!answer.ok) return answer.status === 404 ? folderGone(ctx, q, since, place, n) : answer;
    const named = nameIn(answer.value);
    if (!named.ok) return named;
    name = named.value;
  }
  const people = peopleMade(settled.value.rows, name);
  if (!people.ok) return people;
  const { skip, delta } = page.value;
  const step =
    skip === undefined
      ? next(withToken(place, n, delta), since !== null, false)
      : stay(place, { p: skip });
  const to = toLookUp(step, settled.value.look);
  if (!to.ok) return to;
  const { rows, notices } = people.value;
  return contactsPage(q, since, place, to.value, rows, notices);
}

// ---------- lookups ----------

interface Found {
  row: JsonObject;
  /** The folder whose name the row takes; `null`: the default folder. */
  folder: string | null;
}

/**
 * Where one person is now; `null`: there, but in no folder of the list (`lookUp` says what that
 * means). That needs no proof: the mailbox answered for this very person. A 404 is handed back as it
 * is.
 */
async function lookedUp(
  ctx: SourceContext,
  { home, folders }: Place,
  id: string,
): Promise<Result<Found | null>> {
  const answer = await ctx.call('import_person', { person: id });
  if (!answer.ok) return answer;
  const { person } = answer.value;
  if (!isObject(person) || own(person, 'id') !== id || !isWhole(person)) {
    return failed('bad_answer');
  }
  const parent = own(person, 'parentFolderId');
  if (home !== null && parent === home) return good({ row: person, folder: null });
  const listed = folders.find(([known]) => known === parent);
  if (listed !== undefined) return good({ row: person, folder: listed[0] });
  // Whoever answers without a folder is there, and nobody knows where: that is no deletion.
  if (home !== null && !isId(parent)) return failed('bad_answer');
  // One in Deleted Items may still answer. While the default folder is unknown it may be that one.
  return good(home === null ? { row: person, folder: null } : null);
}

/** One page of lookups, at most three calls: the first ids of `q`. */
async function lookUp(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  place: Place,
  [first = '', ...rest]: readonly string[],
): Promise<Result<SourcePage>> {
  const rows: JsonObject[] = [];
  const deleted: string[] = [];
  const notices: SourceNotice[] = [];
  // In a whole read the default folder is read before the walk, and the list is still empty.
  const early = since === null && (place.s === 'first' || place.s === 'top');
  let kept = place;
  /** Somebody who answers from a folder outside the list. */
  const outside = (id: string): void => {
    if (place.cut === true) return;
    const held = early ? hold(kept, id) : null;
    if (held !== null) {
      kept = held;
      return;
    }
    deleted.push(id);
    // Named by a list that is not walked yet, or by a default folder that a later page may take back.
    if (early || (place.s === 'first' && place.me === true)) kept = { ...kept, out: true };
  };
  let name: unknown = null;
  let left = rest;
  let folder: string | null = null;
  const found = await lookedUp(ctx, place, first);
  if (!found.ok) {
    if (found.status !== 404) return found;
    const gone = await stillGone(ctx, place.home, 'import_person', { person: first });
    if (!gone.ok) return gone;
    deleted.push(first);
  } else if (found.value !== null && found.value.folder !== null) {
    const at = found.value.folder;
    folder = at;
    const answer = await call(ctx, 'import_folder', { folder: at });
    if (answer.ok) {
      const named = nameIn(answer.value);
      if (!named.ok) return named;
      name = named.value;
      rows.push(found.value.row);
    } else {
      if (answer.status !== 404) return answer;
      if (inMark(since, at)) return failed('cursor_expired');
      const doubt = await folderDoubt(ctx, q, since, place, at);
      if (doubt !== null) return doubt;
      // The person answers, but from a folder that is gone: at most in Deleted Items.
      notices.push(notice('folder_gone'));
      deleted.push(first);
    }
  } else {
    if (found.value === null) outside(first);
    else rows.push(found.value.row);
    // Two calls are left. Whoever needs more than one of them waits as the first of the next page.
    for (const id of rest.slice(0, 2)) {
      const other = await lookedUp(ctx, place, id);
      if (!other.ok && other.status !== 404) return other;
      if (!other.ok || (other.value !== null && other.value.folder !== null)) break;
      if (other.value === null) outside(id);
      else rows.push(other.value.row);
      left = left.slice(1);
    }
  }
  const people = peopleMade(rows, name);
  if (!people.ok) return people;
  const { q: _q, gone: _gone, ...without } = kept;
  const to: Place = { ...without, ...(left.length > 0 && { q: left }) };
  const token = place.folders.find(([id]) => id === folder)?.[1];
  const ahead = rows.length > 0 && token === null && !inMark(since, folder ?? '');
  if (ahead) to.ahead = true;
  notices.push(...people.value.notices);
  const { rows: given } = people.value;
  return contactsPage(q, since, place, to, given, notices, deleted, ahead ? first : null);
}

/** At the end of the read, one page of asking for those still held, at most three calls. */
async function lastLook(
  ctx: SourceContext,
  q: ReadQuery,
  since: Since,
  place: Place,
  held: readonly string[],
): Promise<Result<SourcePage>> {
  const there: string[] = [];
  const gone: string[] = [];
  for (const id of held.slice(0, 3)) {
    const input = { person: id };
    const answer = await call(ctx, 'import_person', input);
    if (!answer.ok) {
      if (answer.status !== 404) return answer;
      // The proof takes two calls more, so this one is the first of the next page.
      if (there.length > 0) break;
      const proof = await stillGone(ctx, place.home, 'import_person', input);
      if (!proof.ok) return proof;
      gone.push(id);
      break;
    }
    there.push(id);
  }
  return contactsPage(q, since, place, release(place, there), [], [], gone);
}

const START: Place = { v: 1, s: 'first', home: null, token: null, folders: [] };

/** The first page of a read of changes: the walk of folders, before any of them is read. */
async function changesStart(
  ctx: SourceContext,
  q: ReadQuery,
  since: NonNullable<Since>,
): Promise<Result<SourcePage>> {
  const { home, me } = since;
  let place: Place = { ...START, s: 'top', home, ...(me && { me }) };
  if (home === null) {
    const found = await findHome(ctx, place);
    if (!found.ok) return found;
    ({ place } = found.value);
  }
  return folderList(ctx, q, since, place);
}

async function readContacts(ctx: SourceContext, q: ReadQuery): Promise<Result<SourcePage>> {
  let since: Since = null;
  if (q.since?.mark !== undefined) {
    const mark = readMark(q.since.mark);
    if (mark === null || 'none' in mark) return failed('cursor_expired');
    since = mark;
  }
  if (q.cursor === null) {
    return since === null ? defaultPage(ctx, q, since, START) : changesStart(ctx, q, since);
  }
  const place = readPlace(q.cursor);
  if (place === null) return failed('cursor_expired');
  if (place.q !== undefined && place.q.length > 0) return lookUp(ctx, q, since, place, place.q);
  if (place.s === 'end') {
    const { held } = place;
    return held ? lastLook(ctx, q, since, place, held) : failed('cursor_expired');
  }
  if (place.s === 'first') return defaultPage(ctx, q, since, place);
  return place.s === 'rest' ? folderPeople(ctx, q, since, place) : folderList(ctx, q, since, place);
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
  const input = { group: ids[n] ?? '' };
  const answer = await call(ctx, 'import_group', input);
  if (!answer.ok) {
    if (answer.status !== 404) return answer;
    // Whoever compares two reads of the groups would take one that is missing for deleted.
    const gone = await stillGone(ctx, null, 'import_group', input);
    return gone.ok ? groupsPage(q, to, [], [groupNotice('group_gone')]) : gone;
  }
  const { group } = answer.value;
  if (!isObject(group)) return failed('bad_answer');
  const id = rowId(group);
  if (id === null) return failed('bad_answer');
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

/** A screen has the same label in its own language: `connectors.microsoft_contacts.objects.<key>`. */
const object = (key: string, changes: SourceObject['changes']): SourceObject => ({
  key,
  label: connectorText(`microsoft_contacts.objects.${key}`),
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
  // Three calls: a 404, the mailbox, and the 404 again. Together 12 s, the most a page may take.
  pace: { minIntervalMs: 100, pageSize: 100, maxCalls: 3, timeoutMs: 4_000 },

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
    const contacts = object(CONTACTS, 'mark');
    // The lists other than rows have no way to hand on a wait (`Paged` has no `waitMs`).
    return good(
      groups.ok
        ? { items: [contacts, object(GROUPS, 'full')], cursor: null }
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
