// The source `google_contacts` (autobuild/SPEC.md Q40.247 to Q40.251): a person's address book at
// Google and its labels, as two tables of text cells. The connector (connectors/types/google.ts) makes
// the calls through `ctx.call`; here is what a person of an answer is, and where a read goes on.
//
// Google demands that every other parameter is the same as in the first call, with a page token and
// with a sync token. So the cursor holds the page token and the size of the first call, and the mark
// that size and the sync token: `1.<size>.<token>`, the 1 being the version of the constant
// parameters of `import_page`. Both hold Google's token and numbers only, never a text of the
// customer's.
//
// For the caller of a read of changes: between a row and a `deleted` of one id the later one counts
// (TIMPVM-F2); and a page with deletions only is no empty page for the runner (TIMPVM-F1), though it
// counts among the 500,000 pages without rows of a whole read.
//
// Known limit: a page in the middle of a read that is `too_large` is asked again with a smaller size,
// which Google may refuse (400, so `cursor_expired`); the caller then starts the object again. It must
// start with the `size` of the stopped read: with `pace.pageSize` the same page would be too large
// again, and the read would never end.
//
// After a page token an answer needs a row, a next page or a sync token: one with none of them (`{}`)
// is `bad_answer`, for as the end of the read it would leave the rest out without a word.
//
// The lists of objects and fields are one call each and hold no pace. Google sends no header about
// what is left, so no `waitMs`: the runner waits by itself after a 429.
import type { Json } from '@erp/config';
import type { Cell } from '@erp/intake';
import { z } from 'zod';
import { connectorText } from '../../connectors/text.ts';
import { cellOf, choiceCell, cleanText, isoTime } from './cells.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  type Outcome,
  type Paged,
  type PageQuery,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from './define.ts';

const PEOPLE = 'contacts';
const GROUPS = 'contact_groups';
/** The system group every person of the address book is in: it says nothing. */
const ALL_GROUP = 'contactGroups/myContacts';
/** The most groups Google gives in one answer; more are not offered as options. */
const MAX_OPTIONS = 1_000;

/** Sources of a person that are not the person's own entry in the address book. */
const NOT_THE_BOOK = new Set([
  'ACCOUNT',
  'PROFILE',
  'DOMAIN_PROFILE',
  'OTHER_CONTACT',
  'DOMAIN_CONTACT',
  'SOURCE_TYPE_UNSPECIFIED',
]);

// ---------- answers and failures ----------

type Failure = Extract<Outcome<never>, { ok: false }>;
const failed = (code: SourceErrorCode): Failure => ({ ok: false, code });
const good = <T>(value: T): Outcome<T> => ({ ok: true, value });

type Obj = Record<string, Json>;

/** An answer of another shape; the readers make it `bad_answer`. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

const isObj = (value: Json | undefined): value is Obj =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** A member that is an object, or none. */
function objOf(value: Json | undefined): Obj {
  if (value === undefined || value === null) return {};
  return isObj(value) ? value : odd();
}

/** A member that is a list of objects, or none. */
function listOf(value: Json | undefined): Obj[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) && value.every(isObj) ? (value as Obj[]) : odd();
}

/** A text member, cleaned; empty for none. A number would else be left out without a word. */
function textOf(value: Json | undefined): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? cleanText(value) : odd();
}

/** The rows of an answer; more than a page may hold are refused before one is looked at. */
function rowsIn(value: Obj): Obj[] {
  const rows = value.rows;
  if (Array.isArray(rows) && rows.length > SOURCE_LIMITS.pageRows) return odd();
  return listOf(rows);
}

function answerOrBad<T>(make: () => Outcome<T>): Outcome<T> {
  try {
    return make();
  } catch {
    // The vendor's text is neither kept nor logged.
    return failed('bad_answer');
  }
}

// ---------- cursors and marks ----------

const TOKEN = /^[!-z|~]{1,16384}$/;
const MAX_SIZE = 1_000;

const cursorPlace = z.strictObject({
  v: z.literal(1),
  p: z.string().regex(TOKEN),
  s: z.int().min(1).max(MAX_SIZE),
});
type Place = z.infer<typeof cursorPlace>;

/** A cursor as it was written here; anything else is `cursor_expired`, without a request. */
function placeIn(cursor: string): Outcome<Place> {
  try {
    const place = cursorPlace.safeParse(JSON.parse(cursor));
    if (place.success) return good(place.data);
  } catch {
    // Not JSON, so not ours.
  }
  return failed('cursor_expired');
}

/** The token may hold dots, so only the first two split the mark. */
const MARK = /^1\.([1-9]\d{0,3})\.(.*)$/s;

function markIn(mark: string): Outcome<{ size: number; token: string }> {
  const [, size = '', token = ''] = MARK.exec(mark) ?? [];
  if (!TOKEN.test(token) || Number(size) > MAX_SIZE) return failed('cursor_expired');
  return good({ size: Number(size), token });
}

/** A 400 or 410 to a call with a page or sync token says that the token is taken no longer. */
const failureOf = (answer: Extract<CallOutcome, { ok: false }>, used: boolean): Failure =>
  failed(used && (answer.status === 400 || answer.status === 410) ? 'cursor_expired' : answer.code);

// ---------- entries of a person ----------

const flag = (entry: Obj, name: string): boolean => objOf(entry.metadata)[name] === true;

/** The main entry of a list: `primary`, else `sourcePrimary`, else the first with a value. */
function mainOf(entries: readonly Obj[], hasValue: (entry: Obj) => boolean): Obj {
  return (
    entries.find((entry) => flag(entry, 'primary')) ??
    entries.find((entry) => flag(entry, 'sourcePrimary')) ??
    entries.find(hasValue) ??
    {}
  );
}

const has =
  (...members: string[]) =>
  (entry: Obj): boolean =>
    members.some((member) => cellOf(entry[member]) !== null);

/** All entries as JSON text, each with the members named that are there, in that order. */
function listCell(entries: readonly Obj[], members: readonly string[], of = memberOf): Cell {
  if (entries.length === 0) return null;
  return cellOf(
    entries.map((entry) => {
      const kept: Obj = {};
      for (const member of members) {
        const value = of(entry, member);
        if (value !== undefined && value !== null) kept[member] = value;
      }
      return kept;
    }),
  );
}

const memberOf = (entry: Obj, member: string): Json | undefined => entry[member];

/**
 * A date of Google as text: `YYYY-MM-DD` when it is whole and real, else `--MM-DD`, `YYYY-MM` or
 * `YYYY`. A part left out, or 0, is not given; `partial` is `null` for any other date.
 */
function dateOf(value: Json | undefined): { whole: string | null; partial: string | null } {
  const none = { whole: null, partial: null };
  const date = objOf(value);
  const part = (name: string, most: number): number | null => {
    const n = date[name];
    if (n === undefined || n === null || n === 0) return 0;
    return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= most ? n : null;
  };
  const year = part('year', 9999);
  const month = part('month', 12);
  const day = part('day', 31);
  if (year === null || month === null || day === null) return none;
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  if (month > 0 && day > 0) {
    // 2000 is a leap year: 29 February is a day of the year without one.
    const real = isoTime(`${year > 0 ? yyyy : '2000'}-${mm}-${dd}`);
    if (real === null) return none;
    return year > 0 ? { whole: real, partial: null } : { whole: null, partial: `--${mm}-${dd}` };
  }
  if (year === 0 || day > 0) return none;
  return { whole: null, partial: month > 0 ? `${yyyy}-${mm}` : yyyy };
}

const eventMember = (entry: Obj, member: string): Json | undefined => {
  if (member !== 'date') return entry[member];
  const { whole, partial } = dateOf(entry.date);
  return whole ?? partial;
};

const NAME_PARTS = [
  'displayName',
  'honorificPrefix',
  'givenName',
  'middleName',
  'familyName',
  'honorificSuffix',
] as const;

const ADDRESS_PARTS = [
  'streetAddress',
  'extendedAddress',
  'poBox',
  'postalCode',
  'city',
  'region',
  'country',
] as const;

// ---------- the columns ----------

type Type = SourceField['type'];
/** Key, column and label of each, in this order. */
const PEOPLE_COLUMNS: readonly (readonly [string, Type])[] = [
  ['contact_source_id', 'text'],
  ['resourceName', 'text'],
  ...NAME_PARTS.map((part) => [part, 'text'] as const),
  ['nickname', 'text'],
  ['email', 'email'],
  ['emailAddresses', 'other'],
  ['phone', 'phone'],
  ['phoneNumbers', 'other'],
  ['organization', 'text'],
  ['jobTitle', 'text'],
  ['department', 'text'],
  ['organizations', 'other'],
  ['address', 'longText'],
  ...ADDRESS_PARTS.map((part) => [part, 'text'] as const),
  ['addresses', 'other'],
  ['birthday', 'date'],
  ['birthdayText', 'text'],
  ['note', 'longText'],
  ['url', 'url'],
  ['urls', 'other'],
  ['events', 'other'],
  ['relations', 'other'],
  ['userDefined', 'other'],
  ['memberships', 'multiChoice'],
  ['updateTime', 'dateTime'],
];

const GROUP_COLUMNS: readonly (readonly [string, Type])[] = [
  ['resourceName', 'text'],
  ['name', 'text'],
  ['groupType', 'text'],
  ['memberCount', 'number'],
  ['updateTime', 'dateTime'],
];

const fieldsOf = (columns: readonly (readonly [string, Type])[]): SourceField[] =>
  columns.map(([key, type]) => ({ key, column: key, label: key, custom: false, type }));

/** The cells of a person by key, but for the memberships, which need the saved options. */
function cellsOf(person: Obj): Map<string, Cell> {
  const names = listOf(person.names);
  const name = mainOf(names, has(...NAME_PARTS));
  const emails = listOf(person.emailAddresses);
  const phones = listOf(person.phoneNumbers);
  const phone = mainOf(phones, has('canonicalForm', 'value'));
  const organizations = listOf(person.organizations);
  const organization = mainOf(organizations, has('name', 'title', 'department'));
  const addresses = listOf(person.addresses);
  const address = mainOf(addresses, has('formattedValue', ...ADDRESS_PARTS));
  const birthdays = listOf(person.birthdays);
  const birthday = mainOf(birthdays, (entry) => {
    const { whole, partial } = dateOf(entry.date);
    return (whole ?? partial ?? cellOf(entry.text)) !== null;
  });
  const { whole, partial } = dateOf(birthday.date);
  const urls = listOf(person.urls);
  const value = (entries: Obj[]): Cell => cellOf(mainOf(entries, has('value')).value);

  return new Map<string, Cell>([
    ['resourceName', cellOf(person.resourceName)],
    ...NAME_PARTS.map((part): [string, Cell] => [part, cellOf(name[part])]),
    ['nickname', value(listOf(person.nicknames))],
    ['email', value(emails)],
    ['emailAddresses', listCell(emails, ['type', 'value'])],
    ['phone', cellOf(phone.canonicalForm) ?? cellOf(phone.value)],
    ['phoneNumbers', listCell(phones, ['type', 'value', 'canonicalForm'])],
    ['organization', cellOf(organization.name)],
    ['jobTitle', cellOf(organization.title)],
    ['department', cellOf(organization.department)],
    ['organizations', listCell(organizations, ['type', 'name', 'title', 'department', 'current'])],
    ['address', cellOf(address.formattedValue)],
    ...ADDRESS_PARTS.map((part): [string, Cell] => [part, cellOf(address[part])]),
    ['addresses', listCell(addresses, ['type', 'formattedValue', ...ADDRESS_PARTS])],
    ['birthday', whole],
    ['birthdayText', whole === null ? (partial ?? cellOf(birthday.text)) : null],
    ['note', value(listOf(person.biographies))],
    ['url', value(urls)],
    ['urls', listCell(urls, ['type', 'value'])],
    ['events', listCell(listOf(person.events), ['type', 'date'], eventMember)],
    ['relations', listCell(listOf(person.relations), ['type', 'person'])],
    ['userDefined', listCell(listOf(person.userDefined), ['key', 'value'])],
  ]);
}

/** The groups a person is in, but the one of everybody. */
function groupsIn(person: Obj): string[] {
  return listOf(person.memberships).flatMap((entry) => {
    const group = textOf(objOf(entry.contactGroupMembership).contactGroupResourceName);
    return group === '' || group === ALL_GROUP ? [] : [group];
  });
}

// ---------- the groups ----------

/** A group without its resource name cannot be told apart, so the answer is bad. */
function groupNameOf(group: Obj): string {
  return textOf(group.resourceName) || odd();
}

// ---------- the questions ----------

async function account(
  ctx: SourceContext,
): Promise<Outcome<{ id: string | null; label: string | null }>> {
  const answer = await ctx.call('import_account', {});
  if (!answer.ok) {
    // `people/me` may need another scope than the address book does.
    return answer.status === 403 ? good({ id: null, label: null }) : failureOf(answer, false);
  }
  return good({ id: cellOf(answer.value.id), label: cellOf(answer.value.label) });
}

async function objects(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceObject>>> {
  // The list is one page, so no cursor of it was ever given.
  if (q.cursor !== null) return failed('cursor_expired');
  const answer = await ctx.call('import_count', {});
  if (!answer.ok) return failureOf(answer, false);
  const items: SourceObject[] = [
    {
      key: PEOPLE,
      label: connectorText('google_contacts.objects.contacts'),
      idField: 'contact_source_id',
      count: answer.value.count as number,
      changes: 'mark',
    },
    {
      key: GROUPS,
      label: connectorText('google_contacts.objects.contact_groups'),
      idField: 'resourceName',
      count: null,
      changes: 'full',
    },
  ];
  return good({ items, cursor: null });
}

async function fields(
  ctx: SourceContext,
  q: PageQuery & { object: string },
): Promise<Outcome<Paged<SourceField>>> {
  if (q.object !== PEOPLE && q.object !== GROUPS) return failed('not_found');
  if (q.cursor !== null) return failed('cursor_expired');
  if (q.object === GROUPS) return good({ items: fieldsOf(GROUP_COLUMNS), cursor: null });
  const answer = await ctx.call('import_groups', { size: MAX_OPTIONS });
  if (!answer.ok) return failureOf(answer, false);
  return answerOrBad(() => {
    const options = rowsIn(answer.value).flatMap((group) => {
      const value = groupNameOf(group);
      const label = textOf(group.name).replaceAll('|', '/');
      return value === ALL_GROUP || label === '' ? [] : [{ value, label }];
    });
    const items = fieldsOf(PEOPLE_COLUMNS).map((field) =>
      field.key === 'memberships' ? { ...field, options, refersTo: GROUPS } : field,
    );
    const notices: SourceNotice[] =
      answer.value.next === undefined
        ? []
        : [{ code: 'too_many_options', column: 'memberships', count: 1 }];
    return good({ items, cursor: null, notices });
  });
}

// ---------- the rows ----------

interface Made {
  /** The rows as cells by key, their ids and times. */
  rows: Map<string, Cell>[];
  ids: string[];
  changedAt: (string | null)[];
  deleted: string[];
  notices: SourceNotice[];
}

/**
 * The rows with each id once: who saves a page by id cannot save two rows of one. The later one
 * stays, as it does for two pages, and the others are counted.
 */
function onceEach(made: Made): Made {
  const last = new Map(made.ids.map((id, i) => [id, i]));
  const count = made.ids.length - last.size;
  if (count === 0) return made;
  const kept = <T>(list: T[]): T[] => list.filter((_, i) => last.get(made.ids[i] as string) === i);
  return {
    ...made,
    rows: kept(made.rows),
    ids: kept(made.ids),
    changedAt: kept(made.changedAt),
    notices: [...made.notices, { code: 'row_repeated', count }],
  };
}

/**
 * The digits of `people/c<digits>` in hexadecimal are the id of the person's entry (from memory, not
 * confirmed by Google's documentation).
 */
const NUMBERED = /^people\/c(\d{1,40})$/;

function peopleIn(rows: readonly Obj[], saved: readonly SourceField[]): Made {
  const made: Made = { rows: [], ids: [], changedAt: [], deleted: [], notices: [] };
  const options = saved.find((field) => field.key === 'memberships')?.options;
  let withoutId = 0;
  let deletedWithoutId = 0;
  const gone = new Set<string>();
  for (const person of rows) {
    const metadata = objOf(person.metadata);
    const source = listOf(metadata.sources).find(
      (entry) => typeof entry.type === 'string' && !NOT_THE_BOOK.has(entry.type),
    );
    const id = source === undefined ? null : textOf(source.id) || odd();
    // Read as a person who is there, one that is gone would empty the row that was read before.
    if (![undefined, null, true, false].includes(metadata.deleted as boolean)) odd();
    if (metadata.deleted === true) {
      const digits = NUMBERED.exec(cellOf(person.resourceName) ?? '')?.[1];
      const known = id ?? (digits === undefined ? null : BigInt(digits).toString(16));
      if (known === null) deletedWithoutId += 1;
      else gone.add(known);
      continue;
    }
    if (source === undefined || id === null) {
      withoutId += 1;
      continue;
    }
    const at = isoTime(source.updateTime);
    const cells = cellsOf(person);
    cells.set('contact_source_id', id);
    cells.set('memberships', choiceCell(groupsIn(person), options));
    cells.set('updateTime', at);
    made.rows.push(cells);
    made.ids.push(id);
    made.changedAt.push(at);
  }
  // A person that is both on one page is there.
  for (const id of made.ids) gone.delete(id);
  made.deleted = [...gone];
  if (withoutId > 0) made.notices.push({ code: 'row_without_id', count: withoutId });
  if (deletedWithoutId > 0) {
    made.notices.push({ code: 'deleted_without_id', count: deletedWithoutId });
  }
  return made;
}

function groupRowsIn(rows: readonly Obj[]): Made {
  const made: Made = { rows: [], ids: [], changedAt: [], deleted: [], notices: [] };
  for (const group of rows) {
    const id = groupNameOf(group);
    const at = isoTime(objOf(group.metadata).updateTime);
    made.rows.push(
      new Map<string, Cell>([
        ['resourceName', id],
        ['name', cellOf(group.name)],
        ['groupType', cellOf(group.groupType)],
        ['memberCount', cellOf(group.memberCount)],
        ['updateTime', at],
      ]),
    );
    made.ids.push(id);
    made.changedAt.push(at);
  }
  return made;
}

async function read(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>> {
  const people = q.object === PEOPLE;
  if (!people && q.object !== GROUPS) return failed('not_found');
  let syncToken: string | null = null;
  let size = q.size;
  if (people && q.since?.mark !== undefined) {
    const mark = markIn(q.since.mark);
    if (!mark.ok) return mark;
    syncToken = mark.value.token;
    if (q.cursor === null) size = Math.min(mark.value.size, q.size);
  }
  // The size of the first call, which the next cursor and the mark keep.
  let first = size;
  let pageToken: string | null = null;
  if (q.cursor !== null) {
    const place = placeIn(q.cursor);
    if (!place.ok) return place;
    pageToken = place.value.p;
    first = place.value.s;
    size = Math.min(first, q.size);
  }

  const answer = await ctx.call(people ? 'import_page' : 'import_groups', {
    size,
    ...(pageToken !== null && { page_token: pageToken }),
    ...(syncToken !== null && { sync_token: syncToken }),
  });
  if (!answer.ok) return failureOf(answer, pageToken !== null || syncToken !== null);
  const { value } = answer;

  return answerOrBad(() => {
    const rows = rowsIn(value);
    const next = typeof value.next === 'string' ? value.next : null;
    const sync = typeof value.sync === 'string' ? value.sync : null;
    // As the end of a read, an answer with nothing in the middle would leave the rest out without a
    // word. An empty 204 or 304 is one too. Of the labels `last` stands for the sync token.
    const nothing = rows.length === 0 && next === null && sync === null && value.last !== true;
    if (nothing && pageToken !== null) return failed('bad_answer');
    const made = onceEach(people ? peopleIn(rows, q.fields) : groupRowsIn(rows));
    return good<SourcePage>({
      table: {
        name: q.object,
        columns: q.fields.map((field) => field.column),
        rows: made.rows.map((cells) => q.fields.map((field) => cells.get(field.key) ?? null)),
      },
      ids: made.ids,
      changedAt: made.changedAt,
      ...(made.deleted.length > 0 && { deleted: made.deleted }),
      cursor: next === null ? null : JSON.stringify({ v: 1, p: next, s: first } satisfies Place),
      ...(people && next === null && sync !== null && { mark: `1.${first}.${sync}` }),
      ...(made.notices.length > 0 && { notices: made.notices }),
    });
  });
}

export const googleContacts = defineIntakeSource({
  key: 'google_contacts',
  feature: 'intake.google_contacts',
  connectors: ['google_contacts'],
  kind: 'address_book',
  operations: ['import_page', 'import_groups', 'import_account', 'import_count'],
  params: [],
  // A page of many full people could pass 4 MiB, hence 200 and not more.
  pace: { minIntervalMs: 700, pageSize: 200, maxCalls: 1, timeoutMs: 10_000 },
  account,
  objects,
  fields,
  read,
});
