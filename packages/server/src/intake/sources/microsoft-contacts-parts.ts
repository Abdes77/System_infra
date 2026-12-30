// Everything of the source for the Outlook address book that needs no call: the columns and their
// cells, the order in which folders are read, and how the place in a read and the mark are written,
// checked and kept within their size. Pure: no call, no clock, no state, and nothing throws
// whatever it is given, for every value comes from outside. A place and a mark hold ids, numbers,
// codes and Microsoft's tokens only, never a text a person wrote.
import type { JsonObject } from '@erp/config';
import type { Cell } from '@erp/intake';
import { z } from 'zod';
import { cellOf, choiceCell, cleanText, isoTime } from './cells.ts';
import type { SourceField } from './define.ts';

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const member = (value: unknown, name: string): unknown =>
  isObject(value) && Object.hasOwn(value, name) ? value[name] : undefined;

const itemsOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// ---------- cells ----------

/** A text member; a member of another kind is `null`, never `[object Object]`. */
const textOf = (value: unknown): Cell => (typeof value === 'string' ? cellOf(value) : null);

const listCell = (entries: unknown[]): Cell => (entries.length === 0 ? null : cellOf(entries));

/** The texts of a list that are not empty, in the vendor's order. */
const textsOf = (value: unknown): string[] =>
  itemsOf(value).flatMap((entry) => textOf(entry) ?? []);

/** The named texts of each entry; an entry with none of them is left out. */
const recordsOf = (value: unknown, names: readonly string[]): Record<string, string>[] =>
  itemsOf(value).flatMap((entry) => {
    const pairs = names.flatMap((name): [string, string][] => {
      const text = textOf(member(entry, name));
      return text === null ? [] : [[name, text]];
    });
    return pairs.length === 0 ? [] : [Object.fromEntries(pairs)];
  });

const categoriesCell = (value: unknown): Cell => choiceCell(textsOf(value), undefined);

const timeCell = (value: unknown): Cell => isoTime(value);

/** A path inside Exchange, not an address. */
const INTERNAL = /^\/o=/i;

const addressesOf = (row: unknown): string[] =>
  itemsOf(member(row, 'emailAddresses')).flatMap((entry) => textOf(member(entry, 'address')) ?? []);

const mainAddress = (row: unknown): Cell =>
  addressesOf(row).find((address) => !INTERNAL.test(address)) ?? null;

const mainNumber = (row: unknown): Cell =>
  textOf(member(row, 'mobilePhone')) ??
  textsOf(member(row, 'businessPhones'))[0] ??
  textsOf(member(row, 'homePhones'))[0] ??
  null;

/**
 * A birthday comes as a moment in UTC whose hour means nothing: the date is its first ten
 * characters. Years 2 to 1604 mean "without a year", years below 2 and from 4500 on "none".
 */
function birthdayOf(value: unknown): { birthday: Cell; birthdayText: Cell } {
  const iso = isoTime(value);
  if (iso === null) return { birthday: null, birthdayText: textOf(value) };
  const date = iso.slice(0, 10);
  const year = Number(date.slice(0, 4));
  if (year < 2 || year >= 4500) return { birthday: null, birthdayText: null };
  if (year <= 1604) return { birthday: null, birthdayText: `--${date.slice(5)}` };
  return { birthday: date, birthdayText: null };
}

type Column = [key: string, type: SourceField['type'], cell: (row: unknown, folder: Cell) => Cell];

const plain = (key: string, type: SourceField['type'] = 'text'): Column => [
  key,
  type,
  (row) => textOf(member(row, key)),
];

const list = (key: string): Column => [key, 'other', (row) => listCell(textsOf(member(row, key)))];

const addressColumns = ['business', 'home', 'other'].flatMap((kind) =>
  ['Street', 'City', 'State', 'PostalCode', 'CountryOrRegion'].map((part): Column => {
    const name = `${part.charAt(0).toLowerCase()}${part.slice(1)}`;
    return [`${kind}${part}`, 'text', (row) => textOf(member(member(row, `${kind}Address`), name))];
  }),
);

const categories: Column = [
  'categories',
  'multiChoice',
  (row) => categoriesCell(member(row, 'categories')),
];

const time = (key: string): Column => [key, 'dateTime', (row) => timeCell(member(row, key))];

const PERSON: readonly Column[] = [
  plain('id'),
  plain('parentFolderId'),
  ['folder', 'text', (_row, folder) => folder],
  ...[
    'displayName',
    'fileAs',
    'givenName',
    'middleName',
    'surname',
    'nickName',
    'initials',
    'title',
    'generation',
    'yomiGivenName',
    'yomiSurname',
    'yomiCompanyName',
  ].map((key) => plain(key)),
  ['email', 'email', mainAddress],
  [
    'emailAddresses',
    'other',
    (row) => listCell(recordsOf(member(row, 'emailAddresses'), ['name', 'address'])),
  ],
  ['phone', 'phone', mainNumber],
  plain('mobilePhone', 'phone'),
  list('businessPhones'),
  list('homePhones'),
  ...addressColumns,
  ...['companyName', 'department', 'jobTitle', 'officeLocation', 'profession'].map((key) =>
    plain(key),
  ),
  plain('businessHomePage', 'url'),
  plain('manager'),
  plain('assistantName'),
  plain('spouseName'),
  list('children'),
  list('imAddresses'),
  categories,
  ['birthday', 'date', (row) => birthdayOf(member(row, 'birthday')).birthday],
  ['birthdayText', 'text', (row) => birthdayOf(member(row, 'birthday')).birthdayText],
  plain('personalNotes', 'longText'),
  time('createdDateTime'),
  time('lastModifiedDateTime'),
];

const GROUP: readonly Column[] = [
  plain('id'),
  plain('displayName'),
  plain('notes', 'longText'),
  categories,
  [
    'members',
    'other',
    (row) => listCell(recordsOf(member(row, 'members'), ['type', 'displayName', 'memberId', 'id'])),
  ],
  time('createdDateTime'),
  time('lastModifiedDateTime'),
];

const fieldsOf = (columns: readonly Column[]): readonly SourceField[] =>
  columns.map(([key, type]) => ({ key, column: key, label: key, custom: false, type }));

export const PEOPLE_FIELDS = fieldsOf(PERSON);
export const GROUP_FIELDS = fieldsOf(GROUP);

/** The members of a person the cells read, in the order in which they are asked for. */
export const PEOPLE_MEMBERS: readonly string[] = [
  'id',
  'parentFolderId',
  'displayName',
  'fileAs',
  'givenName',
  'middleName',
  'surname',
  'nickName',
  'initials',
  'title',
  'generation',
  'yomiGivenName',
  'yomiSurname',
  'yomiCompanyName',
  'emailAddresses',
  'mobilePhone',
  'businessPhones',
  'homePhones',
  'businessAddress',
  'homeAddress',
  'otherAddress',
  'companyName',
  'department',
  'jobTitle',
  'officeLocation',
  'profession',
  'businessHomePage',
  'manager',
  'assistantName',
  'spouseName',
  'children',
  'imAddresses',
  'categories',
  'birthday',
  'personalNotes',
  'createdDateTime',
  'lastModifiedDateTime',
];

const NAME_CHARS = 255;

/** A folder's name as a cell, cut at 255 characters and never inside a surrogate pair. */
export function folderName(value: unknown): Cell {
  if (typeof value !== 'string') return null;
  const text = cleanText(value);
  // Cleaned text has no lone halves, so a high one at the end of the cut starts a pair.
  const high = /[\uD800-\uDBFF]/.test(text.charAt(NAME_CHARS - 1));
  return text.slice(0, high ? NAME_CHARS - 1 : NAME_CHARS) || null;
}

/** One cell for each of `PEOPLE_FIELDS`; `name` is the name of the folder the row was read from. */
export function personCells(row: unknown, name: unknown): Cell[] {
  const folder = folderName(name);
  return PERSON.map(([, , cell]) => cell(row, folder));
}

/** One cell for each of `GROUP_FIELDS`. */
export const groupCells = (row: unknown): Cell[] => GROUP.map(([, , cell]) => cell(row, null));

/** Whether an address of the row is a path inside Exchange. */
export const hasInternalAddress = (row: unknown): boolean =>
  addressesOf(row).some((address) => INTERNAL.test(address));

/** Whether the row has every member that is read; `null` counts. */
export const isWhole = (row: unknown): boolean =>
  isObject(row) && PEOPLE_MEMBERS.every((name) => Object.hasOwn(row, name));

// ---------- the walk of folders ----------

const VERSION = 1;
const MAX_FOLDERS = 200;
const MAX_LIST_CHARS = 40_000;
const MAX_UP = 5;
const MAX_QUEUE_CHARS = 10_000;
/** All of them are named on one page, and a page names at most 1,000. */
const MAX_HELD = 1_000;
const MAX_HELD_CHARS = 10_000;
/** Of a place and of a mark; the runner allows 65,536. */
const MAX_TEXT_CHARS = 60_000;
const MAX_READ_CHARS = 65_536;

/**
 * As the connector takes it, but never `delta`, in any case: `/me/contacts/delta` is no person but a
 * list, and so it is for a folder and a group.
 */
const ID_PATTERN = /^(?!delta$)[a-z0-9_=-]{1,500}$/i;
/** As the connector takes it: `!` to `~` without `"`, `<`, `>`, `\`, `^`, backquote and braces. */
const TOKEN_PATTERN = /^[!#-;=?-[\]_a-z|~]{1,8192}$/;

/** Whether the value can be asked for as an id, and a place can hold it. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && ID_PATTERN.test(value);

const ID = z.string().regex(ID_PATTERN);
const TOKEN = z.string().regex(TOKEN_PATTERN);
/** A number is never 0: it stands with the id before it, and a list is not gone on with at its start. */
const POSITION = z.union([TOKEN, z.int().min(1).max(1_000_000)]);

const contactsPlace = z
  .strictObject({
    v: z.literal(VERSION),
    s: z.enum(['first', 'top', 'sub', 'rest', 'end']),
    /** `sub`: whose children (0 the default folder, -1, -2, ... of `up`); `rest`: whose people. */
    n: z.int().optional(),
    /** Where the list goes on, and for a number the id before it. */
    p: POSITION.optional(),
    last: ID.optional(),
    /** The default folder; `null` while unknown. */
    home: ID.nullable(),
    /** `token` came from `/me/contacts/delta` and goes back there only. */
    me: z.literal(true).optional(),
    /** The default folder's token of changes. */
    token: TOKEN.nullable(),
    /** `false`: Microsoft no longer knows the folder. */
    folders: z.array(z.tuple([ID, z.union([TOKEN, z.null(), z.literal(false)])])).max(MAX_FOLDERS),
    /** Folders above those listed, while the default one is unknown. */
    up: z.array(ID).min(1).max(MAX_UP).optional(),
    /** How many folders were walked when the walk turned to `up`. */
    w: z.int().min(0).max(MAX_FOLDERS).optional(),
    /** People still to be looked up. */
    q: z
      .array(ID)
      .refine((q) => JSON.stringify(q).length <= MAX_QUEUE_CHARS)
      .optional(),
    lost: z.literal(true).optional(),
    /** The walk left folders out: the list is not every folder of the address book. */
    cut: z.literal(true).optional(),
    /**
     * Who answered before the walk from another folder than the default one: looked up again at its
     * end. After the walk: who is asked for once more at the end of the read, unless a page names
     * them before.
     */
    held: z
      .array(ID)
      .min(1)
      .max(MAX_HELD)
      .refine((held) => JSON.stringify(held).length <= MAX_HELD_CHARS)
      .optional(),
    /**
     * Somebody was named as deleted on ground that may not hold: before the walk, since `held` was
     * full, or by a default folder's id that a later page may take back.
     */
    out: z.literal(true).optional(),
    /** A lookup handed on a person of a folder that is still to be read and that no mark holds. */
    ahead: z.literal(true).optional(),
    /** The folder that answered 404 on the page before, while the mailbox answered. */
    gone: ID.optional(),
  })
  .refine(({ s, n, home, folders, up, w }) => {
    if (w !== undefined && (s !== 'sub' || up === undefined || w > folders.length)) return false;
    if (s === 'rest') return n !== undefined && n >= 1 && n <= folders.length;
    if (s !== 'sub') return n === undefined;
    if (n === undefined || n > folders.length || n < -(up?.length ?? 0)) return false;
    if (n < 0) return w !== undefined;
    return n > 0 || home !== null;
  })
  .refine(({ s, p, last }) => {
    if ((typeof p === 'number') !== (last !== undefined)) return false;
    if (p === undefined) return true;
    // The people of a folder go on by a token only.
    return s !== 'end' && (typeof p === 'string' || s === 'top' || s === 'sub');
  })
  // Only a folder that is asked for from its start, or for a person's sake, may be found gone.
  .refine(
    ({ s, p, q, gone }) =>
      gone === undefined ||
      (q !== undefined && q.length > 0) ||
      (p === undefined && (s === 'sub' || s === 'rest')),
  );

const groupPlace = z
  .strictObject({
    v: z.literal(VERSION),
    p: POSITION.optional(),
    last: ID.optional(),
    /** The groups of one page of the list, and which comes next. */
    ids: z.array(ID).min(1).max(1_000).optional(),
    n: z.int().min(0).optional(),
  })
  .refine(({ p, last }) => (typeof p === 'number') === (last !== undefined))
  .refine(({ ids, n }) => (ids === undefined ? n === undefined : n !== undefined && n < ids.length))
  .refine(({ p, ids }) => p !== undefined || ids !== undefined);

const noMark = z.strictObject({ v: z.literal(VERSION), none: z.literal(true) });
const tokenMark = z
  .strictObject({
    v: z.literal(VERSION),
    home: ID.nullable(),
    me: z.literal(true).optional(),
    token: TOKEN,
    folders: z.array(z.tuple([ID, TOKEN])).max(MAX_FOLDERS),
  })
  .refine(({ home, me }) => home !== null || me === true);
const markShape = z.union([noMark, tokenMark]);

export type Place = z.infer<typeof contactsPlace>;
export type GroupPlace = z.infer<typeof groupPlace>;
export type Mark = z.infer<typeof markShape>;
export type Folder = Place['folders'][number];

/** The list as JSON text with `null` for every token. */
const listChars = (folders: readonly Folder[]): number =>
  JSON.stringify(folders.map(([id]) => [id, null])).length;

/**
 * Puts new folders at the end of the list; `cut` is how many did not fit, and the place remembers
 * that some did not. `null`: a row without a usable id. While the default folder is unknown, folders
 * above the rows are noted in `up`.
 */
export function addFolders(place: Place, rows: unknown): { place: Place; cut: number } | null {
  const folders = [...place.folders];
  const known = new Set(folders.map(([id]) => id));
  const left = new Set<string>();
  let chars = listChars(folders);
  for (const row of itemsOf(rows)) {
    const id = member(row, 'id');
    if (!isId(id)) return null;
    if (id === place.home || known.has(id) || left.has(id)) continue;
    // `,["id",null]`, the comma only after another entry.
    const added = id.length + 9 + (folders.length > 0 ? 1 : 0);
    if (folders.length >= MAX_FOLDERS || chars + added > MAX_LIST_CHARS) {
      left.add(id);
      continue;
    }
    chars += added;
    known.add(id);
    folders.push([id, null]);
  }
  const up = [...(place.up ?? [])];
  if (place.home === null) {
    for (const row of itemsOf(rows)) {
      const parent = member(row, 'parentFolderId');
      if (up.length < MAX_UP && isId(parent) && !known.has(parent) && !up.includes(parent)) {
        up.push(parent);
      }
    }
  }
  return {
    place: {
      ...place,
      folders,
      ...(up.length > 0 && { up }),
      ...(left.size > 0 && { cut: true as const }),
    },
    cut: left.size,
  };
}

/** The folders the rows name as theirs. */
const parentsIn = (rows: unknown): Set<string> =>
  new Set(
    itemsOf(rows)
      .map((row) => member(row, 'parentFolderId'))
      .filter(isId),
  );

/**
 * While the default folder is unknown: the folder the usable rows of it name. Rows that name more
 * than one tell nothing: the wrong one would be passed over as read, and its people lost unsaid.
 */
export function learnHome(place: Place, rows: unknown): Place {
  if (place.home !== null) return place;
  const [home, ...others] = parentsIn(rows);
  return home === undefined || others.length > 0 ? place : { ...place, home };
}

/**
 * The default folder after a page of its people. Only the first page names it; a later one that
 * names another takes it back, for the same reason. `walked`: the folders were walked before. Then a
 * default folder that is not among them was known to the walk, which left it out: it stays.
 */
export function homeAfter(place: Place, rows: unknown, walked: boolean): Place {
  const { p, me, home, folders } = place;
  if (p === undefined) return learnHome(place, rows);
  if (me !== true || home === null) return place;
  if (walked && !folders.some(([id]) => id === home)) return place;
  return [...parentsIn(rows)].some((id) => id !== home) ? { ...place, home: null } : place;
}

/** Whether the folder is still to be read: known to Microsoft, and not the default one. */
const isRead = ([id, token]: Folder, home: string | null): boolean =>
  token !== false && id !== home;

/** The number (from 1) of the first folder to read after the first `after`. */
function folderAfter({ folders, home }: Place, after: number): number | undefined {
  const i = folders.findIndex((folder, at) => at >= after && isRead(folder, home));
  return i < 0 ? undefined : i + 1;
}

/** The next entry of `up` after the first `after` whose children are still to be asked. */
function upAfter({ up, folders, home }: Place, after: number): number | undefined {
  if (home !== null || up === undefined) return undefined;
  const i = up.findIndex((id, at) => at >= after && !folders.some(([known]) => known === id));
  return i < 0 ? undefined : i + 1;
}

/** The place without what belongs to the step that is finished. */
function at(place: Place, s: Place['s'], n?: number): Place {
  const { n: _n, p: _p, last: _last, gone: _gone, ...kept } = place;
  return { ...kept, s, ...(n !== undefined && { n }) };
}

function people(place: Place): Place {
  const n = folderAfter(place, 0);
  return n === undefined ? at(place, 'end') : at(place, 'rest', n);
}

function afterWalk(place: Place, changes: boolean): Place {
  const { up: _up, w: _w, ...walked } = place;
  return changes ? at(walked, 'first') : people(walked);
}

/** The step of the walk after the children of folder `done` (`null`: after the top list). */
function walk(place: Place, done: number | null, changes: boolean): Place {
  if (done === null && place.home !== null) return at(place, 'sub', 0);
  if (done === null || done >= 0) {
    const n = folderAfter(place, done ?? 0);
    if (n !== undefined) return at(place, 'sub', n);
    // The folders that `up` brought are walked once, and `up` not again.
    if (place.w !== undefined) return afterWalk(place, changes);
  }
  const turned = { ...place, w: place.w ?? place.folders.length };
  const i = upAfter(place, done !== null && done < 0 ? -done : 0);
  if (i !== undefined) return at(turned, 'sub', -i);
  const n = folderAfter(place, turned.w);
  return n === undefined ? afterWalk(place, changes) : at(turned, 'sub', n);
}

/**
 * The step after a finished one. A whole read goes `first`, the walk, the folders; a read of
 * changes goes the walk, `first`, the folders. `stop` ends the walk.
 */
export function next(place: Place, changes: boolean, stop: boolean): Place {
  switch (place.s) {
    case 'first':
      return changes ? people(place) : at(place, 'top');
    case 'top':
      return stop ? afterWalk(place, changes) : walk(place, null, changes);
    case 'sub':
      return stop ? afterWalk(place, changes) : walk(place, place.n ?? 0, changes);
    case 'rest': {
      const n = folderAfter(place, place.n ?? place.folders.length);
      return n === undefined ? at(place, 'end') : at(place, 'rest', n);
    }
    default:
      return at(place, 'end');
  }
}

/** Puts ids into `q`, each once; `null` when `q` would be over its limit. */
export function queue(place: Place, ids: unknown): Place | null {
  const q = [...new Set([...(place.q ?? []), ...itemsOf(ids).filter(isId)])];
  if (JSON.stringify(q).length > MAX_QUEUE_CHARS) return null;
  return { ...place, q };
}

/** Puts one id into `held`, once; `null` when `held` would be over a limit. */
export function hold(place: Place, id: string): Place | null {
  const held = [...new Set([...(place.held ?? []), id])];
  if (held.length > MAX_HELD || JSON.stringify(held).length > MAX_HELD_CHARS) return null;
  return { ...place, held };
}

/** The place without those of `held` of whom a page has said something since. */
export function release({ held = [], ...place }: Place, said: readonly string[]): Place {
  const left = held.filter((id) => !said.includes(id));
  return left.length === 0 ? place : { ...place, held: left };
}

// ---------- cursor and mark ----------

/** The value of a text that was written here; `null` for everything else. */
function readText<T>(schema: z.ZodType<T>, text: unknown): T | null {
  if (typeof text !== 'string' || text.length > MAX_READ_CHARS) return null;
  try {
    // zod passes over a member of this name, so it is refused here.
    const value: unknown = JSON.parse(text, (key, entry: unknown) => {
      if (key === '__proto__') throw new SyntaxError('not ours');
      return entry;
    });
    const read = schema.safeParse(value);
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

export const readPlace = (text: unknown): Place | null => readText(contactsPlace, text);
export const readGroupPlace = (text: unknown): GroupPlace | null => readText(groupPlace, text);
export const readMark = (text: unknown): Mark | null => readText(markShape, text);

/** The place without any token of changes. */
const withoutTokens = (place: Place): Place => ({
  ...place,
  token: null,
  folders: place.folders.map(([id, token]): Folder => [id, token === false ? false : null]),
  lost: true,
});

/**
 * The cursor of a place. One over the limit loses all tokens of changes, and `lost` keeps them out
 * for the rest of the read. After the walk `held` goes first when that is enough, and when nothing
 * else is: it may stand beside a full `q` then, and without it a deletion is missed, no more.
 */
export function writePlace(place: Place): { text: string; lost: boolean } {
  const { held: _held, ...bare } = place;
  const less = place.s === 'rest' || place.s === 'end' ? bare : place;
  for (const at of [...(place.lost ? [] : [place, less]), withoutTokens(place)]) {
    const text = JSON.stringify(at);
    if (text.length <= MAX_TEXT_CHARS) return { text, lost: at.lost === true };
  }
  return { text: JSON.stringify(withoutTokens(less)), lost: true };
}

/** `null`: over the limit. */
export function writeGroupPlace(place: GroupPlace): string | null {
  const text = JSON.stringify(place);
  return text.length > MAX_TEXT_CHARS ? null : text;
}

/** The mark at the end of a read; `none` when no start for changes can be kept. */
export function markOf(place: Place): Mark {
  const none: Mark = { v: VERSION, none: true };
  const { home, me, token, lost } = place;
  if (lost === true || token === null || (home === null && me !== true)) return none;
  const folders: [string, string][] = [];
  for (const folder of place.folders) {
    if (!isRead(folder, home)) continue;
    const [id, changes] = folder;
    if (typeof changes !== 'string') return none;
    folders.push([id, changes]);
  }
  const mark: Mark = { v: VERSION, home, ...(me && { me }), token, folders };
  return JSON.stringify(mark).length > MAX_TEXT_CHARS ? none : mark;
}
