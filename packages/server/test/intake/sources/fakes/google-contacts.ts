// A made-up Google Contacts for the kit (kit.ts): `people.connections.list`, `people.get` of
// `people/me` and `contactGroups.list` as the section "Google Contacts facts" of the report of
// TIMPVGS01 says Google answers them. Stricter than Google: the query is exactly the one of the
// connector, each constant as written, and no other. What a complete read and a read of changes
// must give is written out by hand below. Every person, firm, address and number is invented.
//
// `addField` does nothing: Google's list of fields of a person and of a group is fixed, so there is
// no field somebody could add, and both objects say so in `fixedFields`. What a new custom key does
// to the data is `addCustomKey`.
// `addGroup` and `addCustomKey` are for reads of pages; a read of changes tells only of `change`
// and `deleteRow`.
// `strangeTokens` gives page tokens and sync tokens with signs that mean something in an address.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';
import { GOOGLE_SIGN_IN_HOSTS, googleError, json, readQuery, signedIn } from './google.ts';

const HOST = 'people.googleapis.com';
const CONNECTIONS = '/v1/people/me/connections';
const ME = '/v1/people/me';
const GROUPS = '/v1/contactGroups';

export const PERSON_FIELDS =
  'addresses,biographies,birthdays,emailAddresses,events,memberships,metadata,names,nicknames,organizations,phoneNumbers,relations,urls,userDefined';
export const GROUP_FIELDS = 'groupType,memberCount,metadata,name';
export const SOURCES = 'READ_SOURCE_TYPE_CONTACT';

export const ACCOUNT = { id: 'people/1084203990011', label: 'Tuva Nyberg' } as const;

/** People with a contact source; one more person has a profile source only. */
export const PEOPLE = 1620;

export const MY_CONTACTS = 'contactGroups/myContacts';
export const STARRED = 'contactGroups/starred';
export const KUNDER = 'contactGroups/3a1f09c2b7d4e001';
export const VIP = 'contactGroups/3a1f09c2b7d4e002';
export const EMPTY_GROUP = 'contactGroups/3a1f09c2b7d4e003';
/** A membership in a group the list does not have. */
export const UNLISTED_GROUP = 'contactGroups/3a1f09c2b7d4efff';

/** 30,000 characters, as `length` counts them. */
export const NOTE_HEAD = '<p>Hej <b>du</b> &amp; "ni"</p>\nRad två\r\nRad tre 🎉🚲 a|b\n';
export const NOTE_TAIL = '\n<script>alert(1)</script> =1+1';
const LONG_NOTE = `${NOTE_HEAD}${'ö'.repeat(30_000 - NOTE_HEAD.length - NOTE_TAIL.length)}${NOTE_TAIL}`;

// ---------- the data ----------

const BASE = 0x4f2a9c0000000000n;
const START = Date.UTC(2025, 0, 6, 8, 0, 0);

const two = (n: number): string => String(n).padStart(2, '0');
const hexOf = (n: number): string => (BASE + BigInt(n)).toString(16);
const nameOf = (hex: string): string => `people/c${BigInt(`0x${hex}`)}`;
/** Six decimals; persons 18 and 19 changed at the same moment. */
function updatedAt(n: number): string {
  const at = n === 19 ? 18 : n;
  const second = new Date(START + at * 60_000).toISOString().slice(0, 19);
  return `${second}.${100_000 + at}Z`;
}

interface Entry {
  type: string;
  id: string;
  updateTime: string;
}

interface Person {
  /** The place in the order of change; a change gives a new one. */
  seq: number;
  deleted: boolean;
  /** A deletion that Google tells without the sources. */
  bare: boolean;
  resourceName: string;
  previous: string[];
  sources: Entry[];
  /** The members besides `resourceName`, `etag` and `metadata`. */
  fields: JsonObject;
}

interface Group {
  seq: number;
  resourceName: string;
  name: string;
  type: 'USER_CONTACT_GROUP' | 'SYSTEM_CONTACT_GROUP';
  updateTime: string | null;
}

interface Data {
  people: Person[];
  groups: Group[];
  seq: number;
  /** Tokens given in another epoch are taken no longer. */
  epoch: number;
  /** Tokens are written, and taken, between `STRANGE` only. */
  strange: boolean;
}

type Flag = 'primary' | 'sourcePrimary' | 'both' | 'none';

/** An entry of a field with Google's metadata; a false flag is left out, as Google does. */
function one(id: string, value: JsonObject, flag: Flag = 'none'): JsonObject {
  return {
    metadata: {
      ...((flag === 'primary' || flag === 'both') && { primary: true }),
      ...((flag === 'sourcePrimary' || flag === 'both') && { sourcePrimary: true }),
      source: { type: 'CONTACT', id },
    },
    ...value,
  };
}

function named(id: string, parts: JsonObject, display: string, lastFirst: string): JsonObject {
  return one(
    id,
    {
      displayName: display,
      displayNameLastFirst: lastFirst,
      unstructuredName: display,
      ...parts,
    },
    'both',
  );
}

const simpleName = (id: string, given: string, family: string): JsonObject =>
  named(id, { givenName: given, familyName: family }, `${given} ${family}`, `${family}, ${given}`);

const member = (id: string, group: string): JsonObject =>
  one(id, { contactGroupMembership: { contactGroupResourceName: group } });

const email = (id: string, value: string, type: string, flag: Flag = 'none') =>
  one(id, { value, type, formattedType: type }, flag);

const phone = (id: string, value: string, type: string, canonical?: string, flag: Flag = 'none') =>
  one(id, { value, type, ...(canonical !== undefined && { canonicalForm: canonical }) }, flag);

const born = (id: string, value: JsonObject): JsonObject => ({
  birthdays: [one(id, value, 'primary')],
});

/** The people written by hand; `id` is the person's contact source. */
const BY_HAND: Record<number, (id: string) => JsonObject> = {
  1: (id) => ({
    names: [
      named(
        id,
        {
          honorificPrefix: 'Dr.',
          givenName: 'Anna',
          middleName: 'Maria',
          familyName: 'Lindqvist',
          honorificSuffix: 'PhD',
        },
        'Dr. Anna Maria Lindqvist, PhD',
        'Lindqvist, Dr. Anna Maria, PhD',
      ),
    ],
    nicknames: [one(id, { value: 'Ankan' }, 'primary')],
    emailAddresses: [
      email(id, 'anna.lindqvist@example.com', 'work', 'both'),
      email(id, 'anna@example.com', 'home'),
    ],
    phoneNumbers: [
      phone(id, '070-174 06 01', 'mobile', '+46701740601', 'both'),
      phone(id, '070-174 06 02', 'work', '+46701740602'),
    ],
    organizations: [
      one(
        id,
        {
          type: 'work',
          name: 'Påhittade Bygg AB',
          title: 'Inköpschef',
          department: 'Inköp',
          current: true,
        },
        'primary',
      ),
      one(id, { type: 'work', name: 'Exempelverken HB', title: 'Säljare' }),
    ],
    addresses: [
      one(
        id,
        {
          type: 'home',
          formattedValue: 'Exempelgatan 1\nLgh 1101\nBox 12\n123 45 Lund\nSkåne\nSverige',
          streetAddress: 'Exempelgatan 1',
          extendedAddress: 'Lgh 1101',
          poBox: 'Box 12',
          postalCode: '123 45',
          city: 'Lund',
          region: 'Skåne',
          country: 'Sverige',
          countryCode: 'SE',
        },
        'primary',
      ),
      one(id, {
        type: 'work',
        formattedValue: 'Påhittvägen 2\n903 26 Umeå',
        streetAddress: 'Påhittvägen 2',
        postalCode: '903 26',
        city: 'Umeå',
      }),
    ],
    ...born(id, { date: { year: 1980, month: 5, day: 17 } }),
    biographies: [
      one(id, { value: 'Träffades på mässan.\nRing efter lunch.', contentType: 'TEXT_PLAIN' }),
    ],
    urls: [
      one(id, { value: 'https://example.com/anna', type: 'homePage' }, 'primary'),
      one(id, { value: 'https://example.com/bygg', type: 'work' }),
    ],
    events: [
      one(id, { type: 'anniversary', date: { year: 2010, month: 6, day: 12 } }),
      one(id, { type: 'other', date: { year: 2020, month: 1, day: 31 } }),
    ],
    relations: [
      one(id, { person: 'Erik Lindqvist', type: 'spouse' }),
      one(id, { person: 'Lisa Lindqvist', type: 'child' }),
    ],
    userDefined: [
      one(id, { key: 'Kundnummer', value: 'K-1001' }),
      one(id, { key: 'Skostorlek', value: '38' }),
    ],
    memberships: [member(id, MY_CONTACTS), member(id, KUNDER)],
  }),
  2: (id) => ({
    names: [simpleName(id, 'Bertil', 'Exempelsson')],
    emailAddresses: [
      email(id, 'bertil.gammal@example.com', 'home'),
      email(id, 'bertil@example.com', 'work', 'primary'),
      email(id, 'bertil.extra@example.com', 'other'),
    ],
    phoneNumbers: [
      phone(id, '070-174 06 03', 'home', '+46701740603'),
      phone(id, '070-174 06 04', 'mobile', '+46701740604', 'sourcePrimary'),
    ],
    addresses: [
      one(id, { type: 'home', formattedValue: 'Låtsasgränd 3, Örebro', city: 'Örebro' }),
      one(id, { type: 'work', formattedValue: 'Påhittvägen 4, Lund', city: 'Lund' }),
    ],
  }),
  3: (id) => ({
    names: [simpleName(id, 'Cecilia', 'Påhittsson')],
    phoneNumbers: [
      phone(id, '0701-74 06 05', 'mobile', undefined, 'primary'),
      phone(id, '070-174 06 06', 'work', '+46701740606'),
    ],
  }),
  4: (id) => ({
    names: [simpleName(id, 'David', 'Låtsasson')],
    ...born(id, { date: { month: 3, day: 4 } }),
  }),
  5: (id) => ({
    names: [simpleName(id, 'Ebba', 'Fantasiberg')],
    ...born(id, { text: 'midsommarafton' }),
  }),
  6: (id) => ({
    names: [simpleName(id, 'Folke', 'Sagolund')],
    ...born(id, { date: { year: 1985, month: 3 } }),
  }),
  7: (id) => ({
    names: [simpleName(id, 'Greta', 'Dikteby')],
    ...born(id, { date: { year: 1990, month: 2, day: 30 }, text: '30/2 1990' }),
  }),
  8: (id) => ({
    organizations: [one(id, { type: 'work', name: 'Luftslottet AB' }, 'primary')],
  }),
  9: (id) => ({ emailAddresses: [email(id, 'bara.epost@example.com', 'other', 'primary')] }),
  10: (id) => ({
    names: [named(id, { givenName: 'Ylva' }, 'Ylva', 'Ylva')],
  }),
  11: () => ({}),
  12: (id) => ({
    names: [simpleName(id, 'Harald', 'Romansson')],
    biographies: [one(id, { value: LONG_NOTE, contentType: 'TEXT_HTML' }, 'primary')],
  }),
  13: (id) => ({
    names: [simpleName(id, 'Ines', 'Novellgren')],
    userDefined: [one(id, { key: 'Storlek', value: 'M' }), one(id, { key: 'Storlek', value: 'L' })],
  }),
  14: (id) => ({
    names: [simpleName(id, 'Jonas', 'Versfeldt')],
    memberships: [member(id, MY_CONTACTS)],
  }),
  15: (id) => ({
    names: [simpleName(id, 'Karin', 'Mytander')],
    memberships: [member(id, MY_CONTACTS), member(id, KUNDER), member(id, VIP)],
  }),
  16: (id) => ({
    names: [simpleName(id, 'Ludvig', 'Fabelius')],
    memberships: [member(id, MY_CONTACTS), member(id, UNLISTED_GROUP)],
  }),
  17: (id) => ({ names: [simpleName(id, 'Maja', 'Legendqvist')] }),
  18: (id) => ({ names: [simpleName(id, 'Nils', 'Tvilling')] }),
  19: (id) => ({ names: [simpleName(id, 'Olga', 'Tvilling')] }),
};

/** Everyone else: a name, a mail, a phone and the groups. */
function generated(n: number, id: string): JsonObject {
  const groups = [MY_CONTACTS];
  if (n % 10 === 0) groups.push(KUNDER);
  if (n % 100 === 0) groups.push(VIP);
  if (n % 500 === 0) groups.push(STARRED);
  return {
    names: [simpleName(id, 'Alva', `Nummer${n}`)],
    emailAddresses: [email(id, `alva${n}@example.com`, 'home', 'both')],
    phoneNumbers: [
      phone(id, `070-174 06 ${two(n % 100)}`, 'mobile', `+467017406${two(n % 100)}`, 'both'),
    ],
    memberships: groups.map((group) => member(id, group)),
  };
}

function personOf(n: number): Person {
  const id = hexOf(n);
  const contact: Entry = { type: 'CONTACT', id, updateTime: updatedAt(n) };
  const profile: Entry = {
    type: 'PROFILE',
    id: '117200000000000000017',
    updateTime: '2024-01-01T00:00:00.000001Z',
  };
  return {
    seq: n,
    deleted: false,
    bare: false,
    resourceName: nameOf(id),
    previous: [],
    sources: n === 17 ? [profile, contact] : [contact],
    fields: (BY_HAND[n] ?? ((source: string) => generated(n, source)))(id),
  };
}

/** The person who only has a public profile, so no id of a contact. */
export const PROFILE_ONLY = 'people/117200000000000009999';

function data(): Data {
  const people: Person[] = [];
  for (let n = 1; n <= PEOPLE; n += 1) people.push(personOf(n));
  people.push({
    seq: PEOPLE + 1,
    deleted: false,
    bare: false,
    resourceName: PROFILE_ONLY,
    previous: [],
    sources: [
      { type: 'PROFILE', id: '117200000000000009999', updateTime: '2025-02-01T00:00:00.000001Z' },
    ],
    fields: { names: [{ metadata: { primary: true }, displayName: 'Petra Profil' }] },
  });
  const group = (
    seq: number,
    resourceName: string,
    name: string,
    type: Group['type'],
    updateTime: string | null,
  ): Group => ({ seq, resourceName, name, type, updateTime });
  return {
    people,
    groups: [
      group(1, MY_CONTACTS, 'myContacts', 'SYSTEM_CONTACT_GROUP', '2024-01-02T03:04:05.000001Z'),
      group(2, STARRED, 'starred', 'SYSTEM_CONTACT_GROUP', '2024-01-02T03:04:06.000002Z'),
      group(3, KUNDER, 'Kunder', 'USER_CONTACT_GROUP', '2024-11-05T09:30:00.123456Z'),
      group(4, VIP, 'VIP|Guld', 'USER_CONTACT_GROUP', '2024-12-24T23:59:59.999999Z'),
      group(5, EMPTY_GROUP, 'Leverantörer', 'USER_CONTACT_GROUP', null),
    ],
    seq: PEOPLE + 1,
    epoch: 0,
    strange: false,
  };
}

// ---------- tokens ----------

/** What a page token holds: the place (the last `seq` given) and the query it was given for. */
interface PageToken {
  after: number;
  /** The `seq` of the data when the read began. */
  from: number;
  query: string;
  epoch: number;
}

/** What a sync token holds: the data it has seen and the page size of its read. */
interface SyncToken {
  seen: number;
  size: string;
  epoch: number;
}

/** What a strange token starts and ends with: signs an address gives a meaning, and `%41`. */
export const STRANGE = ['&pageSize=1#?%41/', '+^"<>\\|=%'] as const;

function written(token: PageToken | SyncToken, strange = false): string {
  const text = Buffer.from(JSON.stringify(token)).toString('base64url');
  return strange ? `${STRANGE[0]}${text}${STRANGE[1]}` : text;
}

/** `null` for text the fake did not write, or wrote in its other form. */
function opened(given: string, strange: boolean): Partial<PageToken & SyncToken> | null {
  const [head, tail] = strange ? STRANGE : ['', ''];
  if (!given.startsWith(head) || !given.endsWith(tail)) return null;
  const text = given.slice(head.length, given.length - tail.length);
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const bytes = Buffer.from(text, 'base64url');
  if (bytes.toString('base64url') !== text) return null;
  try {
    const value: unknown = JSON.parse(bytes.toString('utf8'));
    return value !== null && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** Every parameter but the page token, in one order. */
const queryOf = (params: ReadonlyMap<string, string>): string =>
  JSON.stringify(
    [...params].filter(([name]) => name !== 'pageToken').sort(([a], [b]) => (a < b ? -1 : 1)),
  );

// ---------- the requests ----------

type Asked =
  | { kind: 'people' | 'count' | 'groups'; size: number; params: Map<string, string> }
  | { kind: 'me' };

const invalid = (why: string): TestReply => googleError(400, 'INVALID_ARGUMENT', why);

/** What a request asks for, or the answer that refuses it. */
function askedOf(req: RecordedRequest): Asked | TestReply {
  if (req.method !== 'GET' || ![CONNECTIONS, ME, GROUPS].includes(req.path)) {
    return googleError(404, 'NOT_FOUND', 'Requested entity was not found.');
  }
  const once = 'once' as const;
  const paged = { pageSize: once, pageToken: once, prettyPrint: once };
  const query = readQuery(
    req.url,
    req.path === ME
      ? { personFields: once, prettyPrint: once }
      : req.path === GROUPS
        ? { ...paged, groupFields: once }
        : { ...paged, syncToken: once, personFields: once, sources: once, requestSyncToken: once },
  );
  if (query.refused !== undefined) return query.refused;
  const params = new Map([...query.values].map(([name, values]) => [name, values[0] as string]));
  const must = (constants: Record<string, string>): string | undefined =>
    Object.entries(constants).find(([name, value]) => params.get(name) !== value)?.[0];
  const count = req.path === CONNECTIONS && params.get('personFields') === 'metadata';
  const wrong = must({
    prettyPrint: 'false',
    ...(req.path === ME && { personFields: 'metadata,names' }),
    ...(req.path === GROUPS && { groupFields: GROUP_FIELDS }),
    ...(req.path === CONNECTIONS && { sources: SOURCES }),
    ...(req.path === CONNECTIONS &&
      (count ? { pageSize: '1' } : { personFields: PERSON_FIELDS, requestSyncToken: 'true' })),
  });
  if (wrong !== undefined) return invalid(`Invalid value of "${wrong}".`);
  if (req.path === ME) return { kind: 'me' };
  if (count && ['pageToken', 'syncToken', 'requestSyncToken'].some((name) => params.has(name))) {
    return invalid('A count takes no token.');
  }
  const size = params.get('pageSize') ?? '';
  if (!/^[1-9]\d{0,3}$/.test(size) || Number(size) > 1000) {
    return invalid('pageSize must be between 1 and 1000.');
  }
  const kind = req.path === GROUPS ? 'groups' : count ? 'count' : 'people';
  return { kind, size: Number(size), params };
}

// ---------- the answers ----------

function personJson(person: Person, sync: boolean, only?: 'metadata'): JsonObject {
  if (person.deleted && person.bare) {
    return { resourceName: person.resourceName, metadata: { deleted: true } };
  }
  return structuredClone({
    resourceName: person.resourceName,
    etag: `%EgUBAj0uNxo.${person.seq}`,
    metadata: {
      sources: person.sources.map(({ type, id, updateTime }) => ({
        type,
        id,
        etag: `#${person.seq}`,
        updateTime,
      })),
      objectType: 'PERSON',
      ...(sync && person.previous.length > 0 && { previousResourceNames: person.previous }),
      ...(person.deleted && { deleted: true }),
    },
    ...(only === undefined && !person.deleted && person.fields),
  }) as JsonObject;
}

const membersOf = (world: Data, group: string): number =>
  world.people.filter(
    (person) =>
      !person.deleted &&
      ((person.fields.memberships ?? []) as JsonObject[]).some(
        (entry) =>
          (entry.contactGroupMembership as JsonObject | undefined)?.contactGroupResourceName ===
          group,
      ),
  ).length;

function groupJson(world: Data, group: Group): JsonObject {
  const members = membersOf(world, group.resourceName);
  return {
    resourceName: group.resourceName,
    etag: `etag-${group.seq}`,
    ...(group.updateTime !== null && { metadata: { updateTime: group.updateTime } }),
    groupType: group.type,
    name: group.name,
    formattedName: group.name,
    ...(members > 0 && { memberCount: members }),
  };
}

function meJson(): JsonObject {
  return {
    resourceName: ACCOUNT.id,
    etag: '%EgUBAj0uNxo.me',
    metadata: {
      sources: [{ type: 'PROFILE', id: '1084203990011' }],
      objectType: 'PERSON',
    },
    names: [
      {
        metadata: { primary: true, source: { type: 'PROFILE', id: '1084203990011' } },
        displayName: ACCOUNT.label,
        displayNameLastFirst: 'Nyberg, Tuva',
        unstructuredName: ACCOUNT.label,
        givenName: 'Tuva',
        familyName: 'Nyberg',
      },
    ],
  };
}

/** One page of `all`, which is in the order of `seq`. */
function pageOf<T extends { seq: number }>(
  world: Data,
  asked: Extract<Asked, { size: number }>,
  all: readonly T[],
): { items: T[]; next?: string; from: number } | TestReply {
  const query = queryOf(asked.params);
  const given = asked.params.get('pageToken');
  let after = 0;
  let from = world.seq;
  if (given !== undefined) {
    const token = opened(given, world.strange);
    if (
      token === null ||
      typeof token.after !== 'number' ||
      typeof token.from !== 'number' ||
      token.query !== query ||
      token.epoch !== world.epoch
    ) {
      return invalid('Request contains an invalid page token.');
    }
    after = token.after;
    from = token.from;
  }
  const rest = all.filter((item) => item.seq > after);
  const items = rest.slice(0, asked.size);
  const next =
    rest.length > items.length
      ? written({ after: (items.at(-1) as T).seq, from, query, epoch: world.epoch }, world.strange)
      : undefined;
  return { items, from, ...(next !== undefined && { next }) };
}

const unlessNone = (name: string, list: JsonObject[]): JsonObject =>
  list.length === 0 ? {} : { [name]: list };

function answerOf(world: Data, asked: Asked): TestReply {
  if (asked.kind === 'me') return json(meJson());
  if (asked.kind === 'groups') {
    const page = pageOf(world, asked, world.groups);
    if (!('items' in page)) return page;
    return json({
      ...unlessNone(
        'contactGroups',
        page.items.map((group) => groupJson(world, group)),
      ),
      ...(page.next !== undefined && { nextPageToken: page.next }),
      ...(world.groups.length > 0 && { totalItems: world.groups.length }),
    });
  }
  const size = String(asked.size);
  const given = asked.params.get('syncToken');
  let seen: number | undefined;
  if (given !== undefined) {
    const token = opened(given, world.strange);
    if (token === null || typeof token.seen !== 'number' || typeof token.size !== 'string') {
      return invalid('Request contains an invalid sync token.');
    }
    if (token.epoch !== world.epoch) {
      return googleError(
        400,
        'FAILED_PRECONDITION',
        'Sync token is expired. Clear local cache and retry call without the sync token.',
        'EXPIRED_SYNC_TOKEN',
      );
    }
    if (token.size !== size) return invalid('pageSize must be that of the first request.');
    seen = token.seen;
  }
  const alive = world.people.filter((person) => !person.deleted);
  const list = (
    seen === undefined ? alive : world.people.filter((person) => person.seq > (seen as number))
  ).toSorted((a, b) => a.seq - b.seq);
  const page = pageOf(world, asked, list);
  if (!('items' in page)) return page;
  const only = asked.kind === 'count' ? 'metadata' : undefined;
  return json({
    ...unlessNone(
      'connections',
      page.items.map((person) => personJson(person, seen !== undefined, only)),
    ),
    ...(page.next !== undefined && { nextPageToken: page.next }),
    ...(page.next === undefined &&
      asked.kind === 'people' && {
        nextSyncToken: written({ seen: page.from, size, epoch: world.epoch }, world.strange),
      }),
    ...(alive.length > 0 && { totalItems: alive.length }),
  });
}

// ---------- the world ----------

const NEW_PERSON = PEOPLE + 1;

export type GoogleContactsWorld = FakeWorld & {
  /** A new group that everyone from place 201 on joins. */
  addGroup(): void;
  /** The same people get a `userDefined` entry with a new key. */
  addCustomKey(): void;
  /** From now on tokens hold the signs of `STRANGE`, and only such a token is taken. */
  strangeTokens(): void;
};

export function googleContactsWorld(): GoogleContactsWorld {
  const held = data();
  let changed = false;
  const bump = (): number => {
    held.seq += 1;
    return held.seq;
  };
  const personBy = (hex: string): Person | undefined =>
    held.people.find(
      (person) => !person.deleted && person.sources.some((entry) => entry.id === hex),
    );
  const touched = (person: Person, updateTime: string): void => {
    person.seq = bump();
    for (const entry of person.sources) {
      if (entry.type === 'CONTACT') entry.updateTime = updateTime;
    }
  };
  const fromPlace201 = (): Person[] =>
    held.people
      .filter((person) => !person.deleted)
      .toSorted((a, b) => a.seq - b.seq)
      .slice(200);
  const append = (person: Person, field: string, value: JsonObject): void => {
    const id = person.sources.at(-1)?.id as string;
    person.fields[field] = [...((person.fields[field] ?? []) as JsonObject[]), one(id, value)];
  };
  return {
    answer(req, tokens) {
      const refused = signedIn(req, tokens);
      if (refused !== null) return refused;
      const asked = askedOf(req);
      return 'kind' in asked ? answerOf(held, asked) : asked;
    },
    addField() {},
    deleteRow(object, id) {
      if (object === 'contact_groups') {
        const at = held.groups.findIndex((group) => group.resourceName === id);
        if (at < 0) throw new Error(`the fake has no group ${id}`);
        held.groups.splice(at, 1);
        for (const person of held.people) {
          if (person.fields.memberships === undefined) continue;
          const left = (person.fields.memberships as JsonObject[]).filter(
            (entry) => (entry.contactGroupMembership as JsonObject).contactGroupResourceName !== id,
          );
          if (left.length > 0) person.fields.memberships = left;
          else delete person.fields.memberships;
        }
        return;
      }
      const person = object === 'contacts' ? personBy(id) : undefined;
      if (person === undefined) throw new Error(`the fake has no row ${id} in ${object}`);
      person.deleted = true;
      person.seq = bump();
    },
    change(object) {
      // Once: the changes `FakeObject.mark` tells of.
      if (object !== 'contacts' || changed) return;
      changed = true;
      const third = personBy(hexOf(3));
      if (third !== undefined) {
        third.fields.phoneNumbers = [
          phone(hexOf(3), '070-174 06 33', 'mobile', '+46701740633', 'primary'),
        ];
        touched(third, '2025-03-01T09:00:00.300003Z');
      }
      const fourth = personBy(hexOf(4));
      if (fourth !== undefined) {
        fourth.previous = [fourth.resourceName];
        fourth.resourceName = 'people/117200000000000000004';
        touched(fourth, '2025-03-01T09:00:00.400004Z');
      }
      const added = personOf(NEW_PERSON);
      added.fields = { names: [simpleName(hexOf(NEW_PERSON), 'Rut', 'Nykomling')] };
      added.sources = [
        { type: 'CONTACT', id: hexOf(NEW_PERSON), updateTime: '2025-03-01T09:00:00.500005Z' },
      ];
      added.seq = bump();
      held.people.push(added);
      for (const n of [20, 21]) {
        const gone = personBy(hexOf(n));
        if (gone === undefined) continue;
        gone.deleted = true;
        gone.bare = n === 21;
        gone.seq = bump();
      }
    },
    expireMarks() {
      held.epoch += 1;
    },
    expireCursors() {
      held.epoch += 1;
    },
    addGroup() {
      const resourceName = 'contactGroups/3a1f09c2b7d4e004';
      held.groups.push({
        // Not the number of groups: after a deletion that place can be another group's.
        seq: Math.max(0, ...held.groups.map((group) => group.seq)) + 1,
        resourceName,
        name: 'Nya 2026',
        type: 'USER_CONTACT_GROUP',
        updateTime: '2025-03-02T10:00:00.000001Z',
      });
      for (const person of fromPlace201()) {
        append(person, 'memberships', {
          contactGroupMembership: { contactGroupResourceName: resourceName },
        });
      }
    },
    addCustomKey() {
      for (const person of fromPlace201()) {
        append(person, 'userDefined', { key: 'Kundklubb', value: 'Ja' });
      }
    },
    strangeTokens() {
      held.strange = true;
    },
  };
}

// ---------- what the kit writes into an answer ----------

/** The source a person's id comes from. */
const contactOf = (person: JsonObject): JsonObject | undefined =>
  ((person.metadata as JsonObject | undefined)?.sources as JsonObject[] | undefined)?.find(
    (entry) => entry.type === 'CONTACT',
  );

/** A person as `{ id, displayName }`; what is not there is left out and not made. */
function editPerson(person: JsonObject, change: (row: JsonObject) => JsonObject): void {
  const source = contactOf(person);
  const name = (person.names as JsonObject[] | undefined)?.[0];
  const before: JsonObject = {
    ...(source?.id !== undefined && { id: source.id }),
    ...(name?.displayName !== undefined && { displayName: name.displayName }),
  };
  const after = change({ ...before });
  if (source !== undefined) writeBack(source, 'id', before.id, after.id);
  if (name !== undefined) writeBack(name, 'displayName', before.displayName, after.displayName);
}

/** What changed: one that is gone is taken out, null stays null. */
function writeBack(into: JsonObject, name: string, before?: Json, after?: Json): void {
  if (after === before) return;
  if (after === undefined) delete into[name];
  else into[name] = after;
}

function edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
  const out = structuredClone(body);
  if (req.path !== CONNECTIONS && req.path !== GROUPS) return out;
  const list = req.path === GROUPS ? 'contactGroups' : 'connections';
  if (change.noRows === true) delete out[list];
  const row = change.row;
  const rows = out[list] as JsonObject[] | undefined;
  if (row !== undefined && rows !== undefined) {
    if (req.path === GROUPS) out[list] = rows.map((group) => row(group));
    else for (const person of rows) editPerson(person, row);
  }
  if (change.next !== undefined) {
    out.nextPageToken = change.next;
    delete out.nextSyncToken;
  }
  return out;
}

// ---------- what a complete read gives, written by hand ----------

const CONTACT_COLUMNS = [
  'contact_source_id',
  'resourceName',
  'displayName',
  'honorificPrefix',
  'givenName',
  'middleName',
  'familyName',
  'honorificSuffix',
  'nickname',
  'email',
  'emailAddresses',
  'phone',
  'phoneNumbers',
  'organization',
  'jobTitle',
  'department',
  'organizations',
  'address',
  'streetAddress',
  'extendedAddress',
  'poBox',
  'postalCode',
  'city',
  'region',
  'country',
  'addresses',
  'birthday',
  'birthdayText',
  'note',
  'url',
  'urls',
  'events',
  'relations',
  'userDefined',
  'memberships',
  'updateTime',
] as const;

const GROUP_COLUMNS = ['resourceName', 'name', 'groupType', 'memberCount', 'updateTime'] as const;

const list = (entries: JsonObject[]): string => JSON.stringify(entries);

interface Expected {
  id: string;
  changedAt: string;
  cells: NonNullable<FakeRow['cells']>;
}

/** A row written by hand; the id, the resource name and the time are cells too. */
function byHand(
  id: string,
  resourceName: string,
  changedAt: string,
  cells: FakeRow['cells'],
): Expected {
  return {
    id,
    changedAt,
    cells: { contact_source_id: id, resourceName, ...cells, updateTime: changedAt },
  };
}

const person = (
  displayName: string,
  givenName: string,
  familyName: string,
): NonNullable<FakeRow['cells']> => ({ displayName, givenName, familyName });

const HAND_ROWS: readonly Expected[] = [
  byHand('4f2a9c0000000001', 'people/c5704543401832087553', '2025-01-06T08:01:00.100Z', {
    displayName: 'Dr. Anna Maria Lindqvist, PhD',
    honorificPrefix: 'Dr.',
    givenName: 'Anna',
    middleName: 'Maria',
    familyName: 'Lindqvist',
    honorificSuffix: 'PhD',
    nickname: 'Ankan',
    email: 'anna.lindqvist@example.com',
    emailAddresses: list([
      { type: 'work', value: 'anna.lindqvist@example.com' },
      { type: 'home', value: 'anna@example.com' },
    ]),
    phone: '+46701740601',
    phoneNumbers: list([
      { type: 'mobile', value: '070-174 06 01', canonicalForm: '+46701740601' },
      { type: 'work', value: '070-174 06 02', canonicalForm: '+46701740602' },
    ]),
    organization: 'Påhittade Bygg AB',
    jobTitle: 'Inköpschef',
    department: 'Inköp',
    organizations: list([
      {
        type: 'work',
        name: 'Påhittade Bygg AB',
        title: 'Inköpschef',
        department: 'Inköp',
        current: true,
      },
      { type: 'work', name: 'Exempelverken HB', title: 'Säljare' },
    ]),
    address: 'Exempelgatan 1\nLgh 1101\nBox 12\n123 45 Lund\nSkåne\nSverige',
    streetAddress: 'Exempelgatan 1',
    extendedAddress: 'Lgh 1101',
    poBox: 'Box 12',
    postalCode: '123 45',
    city: 'Lund',
    region: 'Skåne',
    country: 'Sverige',
    addresses: list([
      {
        type: 'home',
        formattedValue: 'Exempelgatan 1\nLgh 1101\nBox 12\n123 45 Lund\nSkåne\nSverige',
        streetAddress: 'Exempelgatan 1',
        extendedAddress: 'Lgh 1101',
        poBox: 'Box 12',
        postalCode: '123 45',
        city: 'Lund',
        region: 'Skåne',
        country: 'Sverige',
      },
      {
        type: 'work',
        formattedValue: 'Påhittvägen 2\n903 26 Umeå',
        streetAddress: 'Påhittvägen 2',
        postalCode: '903 26',
        city: 'Umeå',
      },
    ]),
    birthday: '1980-05-17',
    birthdayText: null,
    note: 'Träffades på mässan.\nRing efter lunch.',
    url: 'https://example.com/anna',
    urls: list([
      { type: 'homePage', value: 'https://example.com/anna' },
      { type: 'work', value: 'https://example.com/bygg' },
    ]),
    events: list([
      { type: 'anniversary', date: '2010-06-12' },
      { type: 'other', date: '2020-01-31' },
    ]),
    relations: list([
      { type: 'spouse', person: 'Erik Lindqvist' },
      { type: 'child', person: 'Lisa Lindqvist' },
    ]),
    userDefined: list([
      { key: 'Kundnummer', value: 'K-1001' },
      { key: 'Skostorlek', value: '38' },
    ]),
    memberships: 'Kunder',
  }),
  byHand('4f2a9c0000000002', 'people/c5704543401832087554', '2025-01-06T08:02:00.100Z', {
    ...person('Bertil Exempelsson', 'Bertil', 'Exempelsson'),
    email: 'bertil@example.com',
    emailAddresses: list([
      { type: 'home', value: 'bertil.gammal@example.com' },
      { type: 'work', value: 'bertil@example.com' },
      { type: 'other', value: 'bertil.extra@example.com' },
    ]),
    phone: '+46701740604',
    phoneNumbers: list([
      { type: 'home', value: '070-174 06 03', canonicalForm: '+46701740603' },
      { type: 'mobile', value: '070-174 06 04', canonicalForm: '+46701740604' },
    ]),
    address: 'Låtsasgränd 3, Örebro',
    city: 'Örebro',
    streetAddress: null,
    addresses: list([
      { type: 'home', formattedValue: 'Låtsasgränd 3, Örebro', city: 'Örebro' },
      { type: 'work', formattedValue: 'Påhittvägen 4, Lund', city: 'Lund' },
    ]),
  }),
  byHand('4f2a9c0000000003', 'people/c5704543401832087555', '2025-01-06T08:03:00.100Z', {
    ...person('Cecilia Påhittsson', 'Cecilia', 'Påhittsson'),
    phone: '0701-74 06 05',
    phoneNumbers: list([
      { type: 'mobile', value: '0701-74 06 05' },
      { type: 'work', value: '070-174 06 06', canonicalForm: '+46701740606' },
    ]),
    email: null,
    emailAddresses: null,
  }),
  byHand('4f2a9c0000000004', 'people/c5704543401832087556', '2025-01-06T08:04:00.100Z', {
    ...person('David Låtsasson', 'David', 'Låtsasson'),
    birthday: null,
    birthdayText: '--03-04',
  }),
  byHand('4f2a9c0000000005', 'people/c5704543401832087557', '2025-01-06T08:05:00.100Z', {
    ...person('Ebba Fantasiberg', 'Ebba', 'Fantasiberg'),
    birthday: null,
    birthdayText: 'midsommarafton',
  }),
  byHand('4f2a9c0000000006', 'people/c5704543401832087558', '2025-01-06T08:06:00.100Z', {
    ...person('Folke Sagolund', 'Folke', 'Sagolund'),
    birthday: null,
    birthdayText: '1985-03',
  }),
  byHand('4f2a9c0000000007', 'people/c5704543401832087559', '2025-01-06T08:07:00.100Z', {
    ...person('Greta Dikteby', 'Greta', 'Dikteby'),
    birthday: null,
    birthdayText: '30/2 1990',
  }),
  byHand('4f2a9c0000000008', 'people/c5704543401832087560', '2025-01-06T08:08:00.100Z', {
    displayName: null,
    givenName: null,
    familyName: null,
    organization: 'Luftslottet AB',
    jobTitle: null,
    organizations: list([{ type: 'work', name: 'Luftslottet AB' }]),
  }),
  byHand('4f2a9c0000000009', 'people/c5704543401832087561', '2025-01-06T08:09:00.100Z', {
    displayName: null,
    email: 'bara.epost@example.com',
    emailAddresses: list([{ type: 'other', value: 'bara.epost@example.com' }]),
    phone: null,
    memberships: null,
  }),
  byHand('4f2a9c000000000a', 'people/c5704543401832087562', '2025-01-06T08:10:00.100Z', {
    displayName: 'Ylva',
    givenName: 'Ylva',
    familyName: null,
  }),
  byHand(
    '4f2a9c000000000b',
    'people/c5704543401832087563',
    '2025-01-06T08:11:00.100Z',
    Object.fromEntries(
      CONTACT_COLUMNS.filter(
        (column) => !['contact_source_id', 'resourceName', 'updateTime'].includes(column),
      ).map((column) => [column, null]),
    ),
  ),
  byHand('4f2a9c000000000c', 'people/c5704543401832087564', '2025-01-06T08:12:00.100Z', {
    ...person('Harald Romansson', 'Harald', 'Romansson'),
    note: LONG_NOTE,
  }),
  byHand('4f2a9c000000000d', 'people/c5704543401832087565', '2025-01-06T08:13:00.100Z', {
    ...person('Ines Novellgren', 'Ines', 'Novellgren'),
    userDefined: list([
      { key: 'Storlek', value: 'M' },
      { key: 'Storlek', value: 'L' },
    ]),
  }),
  byHand('4f2a9c000000000e', 'people/c5704543401832087566', '2025-01-06T08:14:00.100Z', {
    ...person('Jonas Versfeldt', 'Jonas', 'Versfeldt'),
    memberships: null,
  }),
  byHand('4f2a9c000000000f', 'people/c5704543401832087567', '2025-01-06T08:15:00.100Z', {
    ...person('Karin Mytander', 'Karin', 'Mytander'),
    memberships: 'Kunder|VIP/Guld',
  }),
  byHand('4f2a9c0000000010', 'people/c5704543401832087568', '2025-01-06T08:16:00.100Z', {
    ...person('Ludvig Fabelius', 'Ludvig', 'Fabelius'),
    memberships: 'contactGroups/3a1f09c2b7d4efff',
  }),
  byHand('4f2a9c0000000011', 'people/c5704543401832087569', '2025-01-06T08:17:00.100Z', {
    ...person('Maja Legendqvist', 'Maja', 'Legendqvist'),
  }),
  byHand('4f2a9c0000000012', 'people/c5704543401832087570', '2025-01-06T08:18:00.100Z', {
    ...person('Nils Tvilling', 'Nils', 'Tvilling'),
  }),
  byHand('4f2a9c0000000013', 'people/c5704543401832087571', '2025-01-06T08:18:00.100Z', {
    ...person('Olga Tvilling', 'Olga', 'Tvilling'),
  }),
];

/** Persons 20 to 1620: ids and times by their number, some of the cells written out. */
function contactRows(): FakeRow[] {
  const rows: FakeRow[] = [...HAND_ROWS];
  for (let n = 20; n <= PEOPLE; n += 1) {
    const at = new Date(Date.UTC(2025, 0, 6, 8, n)).toISOString().slice(0, 19);
    rows.push({
      id: (0x4f2a9c0000000000n + BigInt(n)).toString(16),
      changedAt: `${at}.${String(100_000 + n).slice(0, 3)}Z`,
      ...(n === 200 && {
        cells: {
          displayName: 'Alva Nummer200',
          email: 'alva200@example.com',
          phone: '+46701740600',
          memberships: 'Kunder|VIP/Guld',
        },
      }),
      ...(n === PEOPLE && { cells: { displayName: 'Alva Nummer1620', memberships: 'Kunder' } }),
    });
  }
  return rows;
}

const groupRow = (
  resourceName: string,
  name: string,
  groupType: string,
  memberCount: string | null,
  updateTime: string | null,
): FakeRow => ({
  id: resourceName,
  changedAt: updateTime,
  cells: { resourceName, name, groupType, memberCount, updateTime },
});

const GROUP_ROWS: readonly FakeRow[] = [
  groupRow(
    'contactGroups/myContacts',
    'myContacts',
    'SYSTEM_CONTACT_GROUP',
    '1605',
    '2024-01-02T03:04:05.000Z',
  ),
  groupRow(
    'contactGroups/starred',
    'starred',
    'SYSTEM_CONTACT_GROUP',
    '3',
    '2024-01-02T03:04:06.000Z',
  ),
  groupRow(
    'contactGroups/3a1f09c2b7d4e001',
    'Kunder',
    'USER_CONTACT_GROUP',
    '163',
    '2024-11-05T09:30:00.123Z',
  ),
  groupRow(
    'contactGroups/3a1f09c2b7d4e002',
    'VIP|Guld',
    'USER_CONTACT_GROUP',
    '17',
    '2024-12-24T23:59:59.999Z',
  ),
  groupRow('contactGroups/3a1f09c2b7d4e003', 'Leverantörer', 'USER_CONTACT_GROUP', null, null),
];

/** What a read from the mark gives after `change`. */
const CHANGED_ROWS: readonly FakeRow[] = [
  byHand('4f2a9c0000000003', 'people/c5704543401832087555', '2025-03-01T09:00:00.300Z', {
    ...person('Cecilia Påhittsson', 'Cecilia', 'Påhittsson'),
    phone: '+46701740633',
    phoneNumbers: list([{ type: 'mobile', value: '070-174 06 33', canonicalForm: '+46701740633' }]),
  }),
  byHand('4f2a9c0000000004', 'people/117200000000000000004', '2025-03-01T09:00:00.400Z', {
    ...person('David Låtsasson', 'David', 'Låtsasson'),
    birthdayText: '--03-04',
  }),
  byHand('4f2a9c0000000655', 'people/c5704543401832089173', '2025-03-01T09:00:00.500Z', {
    ...person('Rut Nykomling', 'Rut', 'Nykomling'),
  }),
];

const FIXED_FIELDS = "Google's list of fields is fixed";

const objects: readonly FakeObject[] = [
  {
    key: 'contacts',
    idField: 'contact_source_id',
    changes: 'mark',
    paging: 'cursor',
    fixedFields: FIXED_FIELDS,
    columns: CONTACT_COLUMNS,
    rows: contactRows(),
    mark: { rows: CHANGED_ROWS, deleted: ['4f2a9c0000000014', '4f2a9c0000000015'] },
    raw: { id: 'id', text: 'displayName', textColumn: 'displayName' },
  },
  {
    key: 'contact_groups',
    idField: 'resourceName',
    changes: 'full',
    paging: 'cursor',
    fixedFields: FIXED_FIELDS,
    columns: GROUP_COLUMNS,
    rows: GROUP_ROWS,
    raw: { id: 'resourceName', text: 'name', textColumn: 'name' },
  },
];

/** Tokens the fake of a new world takes, for the sample inputs. */
const SAMPLE_SYNC = written({ seen: PEOPLE + 1, size: '200', epoch: 0 });
const SAMPLE_PAGE = written({
  after: 200,
  from: PEOPLE + 1,
  query: queryOf(
    new Map([
      ['pageSize', '200'],
      ['syncToken', SAMPLE_SYNC],
      ['personFields', PERSON_FIELDS],
      ['sources', SOURCES],
      ['requestSyncToken', 'true'],
      ['prettyPrint', 'false'],
    ]),
  ),
  epoch: 0,
});
const SAMPLE_GROUP_PAGE = written({
  after: 2,
  from: PEOPLE + 1,
  query: queryOf(
    new Map([
      ['pageSize', '2'],
      ['groupFields', GROUP_FIELDS],
      ['prettyPrint', 'false'],
    ]),
  ),
  epoch: 0,
});

export const googleContactsFake: SourceFake = {
  hosts: [HOST, ...GOOGLE_SIGN_IN_HOSTS],
  entries: [{ connector: 'google_contacts', settings: {}, secrets: {} }],
  world: googleContactsWorld,
  account: ACCOUNT,
  objects,
  notices: [{ code: 'row_without_id', count: 1 }],
  params: {},
  inputs: {
    import_page: [{ size: 200 }, { size: 200, page_token: SAMPLE_PAGE, sync_token: SAMPLE_SYNC }],
    import_groups: [{ size: 1000 }, { size: 2, page_token: SAMPLE_GROUP_PAGE }],
    import_account: [{}],
    import_count: [{}],
    check_access: [{}],
  },
  paths: [/^\/v1\/people\/me\/connections$/, /^\/v1\/people\/me$/, /^\/v1\/contactGroups$/],
  posts: [],
  freeText: [
    'displayName',
    'displayNameLastFirst',
    'unstructuredName',
    'honorificPrefix',
    'givenName',
    'middleName',
    'familyName',
    'honorificSuffix',
    'value',
    'canonicalForm',
    'name',
    'formattedName',
    'title',
    'formattedType',
    'department',
    'formattedValue',
    'streetAddress',
    'extendedAddress',
    'poBox',
    'postalCode',
    'city',
    'region',
    'country',
    'countryCode',
    'text',
    'person',
    'key',
  ],
  ids: ['id', 'resourceName', 'contactGroupResourceName'],
  asked(req) {
    const asked = askedOf(req);
    return 'kind' in asked && (asked.kind === 'people' || asked.kind === 'groups')
      ? asked.size
      : null;
  },
  edit,
};
