// A made-up Outlook address book behind Microsoft Graph, for the kit (kit.ts) and for the tests of
// the connector `microsoft_contacts` and its source. Its forms are those of the section "Outlook
// facts" of the report of TIMPVMS01; nothing was checked against Microsoft. Stricter than
// Microsoft: a method, path, query name, constant value or preference it does not know is refused,
// so that nothing the connector sends goes unseen. Every person, firm, address and number is
// invented. The expected cells are typed by hand, never made by code of the source.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';

const GRAPH = 'graph.microsoft.com';
const LOGIN = 'login.microsoftonline.com';
const API = `https://${GRAPH}/v1.0`;
const CONTEXT = `${API}/$metadata#contacts`;

/** The `$select` of a person, as the connector is to send it (TIMPVMS03). */
export const PEOPLE_SELECT_SENT =
  'id,parentFolderId,displayName,fileAs,givenName,middleName,surname,nickName,initials,title,generation,yomiGivenName,yomiSurname,yomiCompanyName,emailAddresses,mobilePhone,businessPhones,homePhones,businessAddress,homeAddress,otherAddress,companyName,department,jobTitle,officeLocation,profession,businessHomePage,manager,assistantName,spouseName,children,imAddresses,categories,birthday,personalNotes,createdDateTime,lastModifiedDateTime';
const MEMBERS = PEOPLE_SELECT_SENT.split(',');

// ---------- ids ----------

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Text that looks random and depends on the seed alone. */
function noise(seed: number, length: number, alphabet: string): string {
  let state = (Math.imul(seed + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out += alphabet[state % alphabet.length];
  }
  return out;
}

/** An id of `length` characters; the number in it keeps it apart also when case is ignored. */
function idOf(kind: string, n: number, length: number): string {
  const head = `AAkALgAAAAAA-${kind}${String(n).padStart(6, '0')}_`;
  return `${head}${noise(n * 31 + kind.charCodeAt(0), length - head.length - 1, LETTERS)}=`;
}

const folderId = (n: number): string => idOf('f', n, 120);
/** The id of the root above the top folders, which no list names. */
export const ROOT_ID = folderId(0);
export const HOME_ID = idOf('f', 1, 60);
export const KUNDER_ID = folderId(2);
export const NORR_ID = folderId(3);
export const ALDRE_ID = folderId(4);
export const LEVERANTORER_ID = folderId(5);
export const PRIVAT_ID = folderId(6);
export const NYTT_ID = folderId(7);
/** Deleted Items: no list names it. */
export const BIN_ID = folderId(8);
export const ALDRE_NAME = 'Äldre "2019" | övriga';

/** The id of person `n` of the hand-made ones (1 to 20); those of the default folder are short. */
const handId = (n: number): string => idOf('h', n, n <= 18 ? 60 : 152);
export const HAND_IDS = Object.fromEntries(
  Array.from({ length: 20 }, (_, i) => [i + 1, handId(i + 1)]),
) as Record<number, string>;

const fillId = (folder: 'd' | 'k' | 'n' | 'l' | 'p', n: number): string =>
  idOf(folder, n, folder === 'd' ? 60 : 152);
/** Formula people by their number in a folder (from 1). */
export const DEFAULT_ID = (n: number): string => fillId('d', n);
export const KUNDER_PERSON_ID = (n: number): string => fillId('k', n);
export const NORR_PERSON_ID = (n: number): string => fillId('n', n);
export const LEVERANTOR_PERSON_ID = (n: number): string => fillId('l', n);
export const PRIVAT_PERSON_ID = (n: number): string => fillId('p', n);
/** Those `change` adds: one in the default folder, one in `Norr`, two in `Nytt`. */
export const NEW_IDS = {
  home: idOf('c', 1, 60),
  norr: idOf('c', 2, 152),
  nytt1: idOf('c', 3, 152),
  nytt2: idOf('c', 4, 152),
} as const;
/** Those `change` deletes. */
export const CHANGE_DELETED = [DEFAULT_ID(50), KUNDER_PERSON_ID(10)] as const;

export const GROUP_IDS = {
  styrelsen: idOf('g', 1, 120),
  vip: idOf('g', 2, 120),
  tom: idOf('g', 3, 120),
} as const;

// ---------- the people ----------

/** Minutes after a fixed morning, without milliseconds as Graph writes them. */
const at = (minute: number): string =>
  new Date(Date.UTC(2026, 1, 1, 8, 0, 0) + minute * 60_000).toISOString().replace('.000Z', 'Z');
const atMs = (time: string): string => time.replace('Z', '.000Z');

/** Every member as Graph gives an empty one. */
function blank(): JsonObject {
  const out: JsonObject = {};
  for (const name of MEMBERS) out[name] = null;
  for (const name of [
    'emailAddresses',
    'businessPhones',
    'homePhones',
    'children',
    'imAddresses',
    'categories',
  ]) {
    out[name] = [];
  }
  for (const name of ['businessAddress', 'homeAddress', 'otherAddress']) out[name] = {};
  return out;
}

/** Only 070-174 06 05 to 06 99 are kept for fiction, so never one that ends in 00 to 04. */
const phone = (n: number): string => `+46 70 174 06 ${String(5 + (n % 95)).padStart(2, '0')}`;
const FIRST = ['Alva', 'Bosse', 'Cilla', 'Didrik', 'Elsa', 'Folke', 'Greta', 'Hugo', 'Ines'];
const LAST = ['Aspvik', 'Brolund', 'Castberg', 'Dalstrand', 'Ekmyr', 'Forsby', 'Granlo'];

/** A formula person: all members, a name, one address, sometimes a number or a firm. */
function filled(n: number): JsonObject {
  const first = FIRST[n % FIRST.length] as string;
  const last = LAST[n % LAST.length] as string;
  return {
    ...blank(),
    displayName: `${first} ${last}`,
    givenName: first,
    surname: last,
    emailAddresses: [
      { name: `${first} ${last}`, address: `${first}.${last}.${n}@example.com`.toLowerCase() },
    ],
    mobilePhone: n % 3 === 0 ? phone(n) : null,
    companyName: n % 5 === 0 ? 'Vikens Snickeri AB' : null,
  };
}

/** The notes of person 14: 30,000 characters with line breaks, quotes and emoji. */
const NOTE_LINE = 'Ringde om "bryggan" \u{1F6E5} och \'varvet\'.\r\nNästa rad:\n';
export const LONG_NOTES = `${NOTE_LINE.repeat(Math.floor(30_000 / NOTE_LINE.length))}${'x'.repeat(
  30_000 % NOTE_LINE.length,
)}`;

const SAME_TIME = '2026-02-20T10:00:00Z';

const street = (s: string, city: string, code: string, state: string | null): JsonObject => ({
  street: s,
  city,
  state,
  postalCode: code,
  countryOrRegion: 'Sverige',
});

/** The members that differ from empty ones, by person number. */
const HAND: Record<number, JsonObject> = {
  1: {
    displayName: 'Dr. Vera Ingrid Lindqvist Jr.',
    fileAs: 'Lindqvist, Vera',
    givenName: 'Vera',
    middleName: 'Ingrid',
    surname: 'Lindqvist',
    nickName: 'Vee',
    initials: 'VIL',
    title: 'Dr.',
    generation: 'Jr.',
    yomiGivenName: 'Bera',
    yomiSurname: 'Rindokuvisuto',
    yomiCompanyName: 'Norudokai Varubu',
    emailAddresses: [
      { name: 'Vera Lindqvist', address: 'vera.lindqvist@example.com' },
      { name: 'Vera (privat)', address: 'vera.privat@example.com' },
      { name: 'Vera (gammal)', address: 'vera.gammal@example.com' },
    ],
    mobilePhone: '+46 70 174 06 11',
    businessPhones: ['+46 70 174 06 12', '+46 70 174 06 13'],
    homePhones: ['+46 70 174 06 14', '+46 70 174 06 15'],
    businessAddress: street('Kajvägen 3', 'Uddevalla', '451 34', 'Västra Götaland'),
    homeAddress: street('Tallstigen 8', 'Lysekil', '453 30', 'Bohuslän'),
    otherAddress: street('Bryggan 2', 'Smögen', '456 51', 'Sotenäs'),
    companyName: 'Nordkaj Varv AB',
    department: 'Inköp',
    jobTitle: 'Inköpschef',
    officeLocation: 'Hus B',
    profession: 'Ekonom',
    businessHomePage: 'https://nordkaj.example.com',
    manager: 'Sigge Ekmyr',
    assistantName: 'Lo Brolund',
    spouseName: 'Kim Lindqvist',
    children: ['Bo', 'Tyra'],
    imAddresses: ['sip:vera@example.com'],
    categories: ['Kund', 'Julkort'],
    birthday: '1980-05-17T11:59:00Z',
    personalNotes: 'Vill ha offert före påsk.',
  },
  2: {
    displayName: 'Tove Aspvik',
    emailAddresses: [
      { name: 'Tove (tom)', address: '' },
      { name: 'Tove Aspvik', address: 'tove.aspvik@example.com' },
    ],
  },
  3: { displayName: 'Linus Forsby', businessPhones: ['+46 70 174 06 31', '+46 70 174 06 32'] },
  4: { displayName: 'Maja Granlo', homePhones: ['+46 70 174 06 41'] },
  5: {
    displayName: 'Nils Ekmyr',
    emailAddresses: [
      { name: 'Nils Ekmyr', address: '/o=ExchangeLabs/ou=Exchange/cn=Recipients/cn=nils' },
      { name: 'Nils Ekmyr', address: 'nils.ekmyr@example.com' },
    ],
  },
  6: {
    displayName: 'Olle Castberg',
    emailAddresses: [
      { name: 'Olle Castberg', address: '/O=EXCHANGELABS/ou=Exchange/cn=Recipients/cn=olle' },
    ],
  },
  7: { displayName: 'Pia Dalstrand', birthday: '1604-02-29T00:00:00Z' },
  8: { displayName: 'Rut Brolund', birthday: '0001-01-01T00:00:00Z' },
  9: { displayName: 'Sam Aspvik', birthday: '4501-01-01T00:00:00Z' },
  10: { displayName: 'Tora Forsby', birthday: '1979-12-31T23:00:00Z' },
  11: { companyName: 'Sundets Rör AB' },
  12: { otherAddress: street('Hamngatan 1', 'Marstrand', '440 30', null) },
  13: {
    fileAs: '',
    displayName: '',
    givenName: '',
    personalNotes: '',
    mobilePhone: '',
    emailAddresses: [],
    businessAddress: {},
  },
  14: { displayName: 'Ulla Granlo', personalNotes: LONG_NOTES },
  15: { displayName: 'Vidar Ekmyr', categories: ['VIP|Guld', 'Öst, väst'] },
  16: { displayName: '=1+1', givenName: '=1+1' },
  17: { displayName: 'Wilma Dalstrand', lastModifiedDateTime: SAME_TIME },
  18: { displayName: 'Ylva Castberg', lastModifiedDateTime: SAME_TIME },
  19: {
    displayName: 'Zeb Norrman',
    businessAddress: { street: 'Skeppsgatan 4' },
  },
  20: {
    displayName: 'Åsa Privat',
    children: ['Ulf', 'Siri'],
    imAddresses: ['sip:asa@example.com', 'asa.chat@example.com'],
  },
};

const handTimes = (n: number): { createdDateTime: string; lastModifiedDateTime: string } => ({
  createdDateTime: at(-1_000 + n),
  lastModifiedDateTime: (HAND[n]?.lastModifiedDateTime as string | undefined) ?? at(10_000 + n),
});

interface Person {
  folder: string;
  /** Position in the folder's list. */
  order: number;
  data: JsonObject;
}

/** A person's row, with every member in the order of the `$select`. */
function render(id: string, p: Person): JsonObject {
  const full: JsonObject = { ...p.data, id, parentFolderId: p.folder };
  return Object.fromEntries(MEMBERS.map((name) => [name, full[name] ?? null]));
}

interface Folder {
  id: string;
  name: string;
  parent: string;
}

const startFolders = (): Folder[] => [
  { id: HOME_ID, name: 'Contacts', parent: ROOT_ID },
  { id: KUNDER_ID, name: 'Kunder', parent: ROOT_ID },
  { id: LEVERANTORER_ID, name: 'Leverantörer', parent: ROOT_ID },
  { id: PRIVAT_ID, name: 'Privat', parent: HOME_ID },
  { id: NORR_ID, name: 'Norr', parent: KUNDER_ID },
  { id: ALDRE_ID, name: ALDRE_NAME, parent: NORR_ID },
];

/** The mailbox as it starts: ids and their people, in the order of their folders. */
function startPeople(): [string, Person][] {
  const out: [string, Person][] = [];
  let serial = 0;
  const add = (folder: string, id: string, data: JsonObject) => {
    serial += 1;
    out.push([id, { folder, order: serial, data }]);
  };
  const formula = (folder: string, id: string, n: number) =>
    add(folder, id, {
      ...filled(n),
      createdDateTime: at(n - 1_000),
      lastModifiedDateTime: at(n),
    });
  const hand = (folder: string, n: number) =>
    add(folder, handId(n), { ...blank(), ...HAND[n], ...handTimes(n) });
  // The default folder: 101 formula people, the 18 hand-made ones, then the rest of 302.
  for (let n = 1; n <= 101; n += 1) formula(HOME_ID, DEFAULT_ID(n), n);
  for (let n = 1; n <= 18; n += 1) hand(HOME_ID, n);
  for (let n = 102; n <= 302; n += 1) formula(HOME_ID, DEFAULT_ID(n), n);
  for (let n = 1; n <= 45; n += 1) formula(KUNDER_ID, KUNDER_PERSON_ID(n), 400 + n);
  hand(NORR_ID, 19);
  for (let n = 1; n <= 11; n += 1) formula(NORR_ID, NORR_PERSON_ID(n), 500 + n);
  for (let n = 1; n <= 30; n += 1) formula(LEVERANTORER_ID, LEVERANTOR_PERSON_ID(n), 600 + n);
  hand(PRIVAT_ID, 20);
  for (let n = 1; n <= 17; n += 1) formula(PRIVAT_ID, PRIVAT_PERSON_ID(n), 700 + n);
  return out;
}

const groupData = (): [string, JsonObject][] => [
  [
    GROUP_IDS.styrelsen,
    {
      displayName: 'Styrelsen',
      notes: 'Möte första måndagen.',
      categories: ['Kund', 'Internt'],
      createdDateTime: '2025-11-03T09:00:00Z',
      lastModifiedDateTime: '2026-02-11T09:30:00Z',
      members: [
        { type: 'contact', displayName: 'Vera Lindqvist', memberId: handId(1), id: 'm-1' },
        { type: 'oneOff', displayName: 'Gäst Berg', memberId: null, id: 'm-2' },
        { type: 'mailbox', displayName: 'Kassör', memberId: 'mailbox-3', id: 'm-3' },
        { type: 'privateDL', displayName: 'Revisorer', memberId: 'list-4', id: 'm-4' },
      ],
    },
  ],
  [
    GROUP_IDS.vip,
    {
      displayName: 'VIP|Guld',
      notes: null,
      categories: [],
      createdDateTime: '2025-12-01T12:00:00Z',
      lastModifiedDateTime: '2026-01-15T12:00:00Z',
      members: [{ type: 'contact', displayName: 'Tove Aspvik', memberId: handId(2), id: 'm-5' }],
    },
  ],
  [
    GROUP_IDS.tom,
    {
      displayName: 'Tom',
      notes: null,
      categories: [],
      createdDateTime: '2026-01-02T08:00:00Z',
      lastModifiedDateTime: '2026-01-02T08:00:00Z',
      members: [],
    },
  ],
];

// ---------- the answers ----------

const json = (status: number, body: JsonObject, headers: Record<string, string> = {}) => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const failure = (status: number, code: string, headers: Record<string, string> = {}): TestReply =>
  json(
    status,
    {
      error: {
        code,
        message: 'The request was refused.',
        innerError: { 'request-id': '00000000-0000-4000-8000-000000000001', date: at(0) },
      },
    },
    headers,
  );
const notFound = (): TestReply => failure(404, 'ErrorItemNotFound');
const badRequestReply = (): TestReply => failure(400, 'BadRequest');
const noContent: TestReply = { status: 204, body: '' };

type Kind = 'account' | 'home' | 'person' | 'folder' | 'list' | 'delta' | 'group';

interface Route {
  kind: Kind;
  /** What the path names: a folder, a person or a group. */
  id: string | null;
  list?: 'top' | 'children' | 'groups';
}

/** What a path asks for, or `null` for one Graph has not (here). */
function routeOf(path: string): Route | null {
  let parts: string[];
  try {
    parts = path.split('/').map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
  const [first, version, me, ...rest] = parts;
  if (first !== '' || version !== 'v1.0' || me !== 'me') return null;
  const [area, id, third, fourth, ...more] = rest;
  if (more.length > 0 || id === '') return null;
  if (area === undefined) return { kind: 'account', id: null };
  if (area === 'contacts') {
    if (third !== undefined) return null;
    if (id === undefined) return { kind: 'home', id: null };
    return id === 'delta' ? { kind: 'delta', id: null } : { kind: 'person', id };
  }
  if (area === 'contactFolders') {
    if (id === undefined) return { kind: 'list', id: null, list: 'top' };
    if (third === undefined) return { kind: 'folder', id };
    if (third === 'childFolders' && fourth === undefined) {
      return { kind: 'list', id, list: 'children' };
    }
    return third === 'contacts' && fourth === 'delta' ? { kind: 'delta', id } : null;
  }
  if (area === 'distributionLists' && third === undefined) {
    return id === undefined ? { kind: 'list', id: null, list: 'groups' } : { kind: 'group', id };
  }
  return null;
}

/** The preferences of a request, or `null` for one that does not know them. */
function preferences(req: RecordedRequest, delta: boolean): { size: number | null } | null {
  const given = (req.headers.prefer ?? '').split(',').map((part) => part.trim());
  let immutable = false;
  let size: number | null = null;
  for (const part of given) {
    const page = /^odata\.maxpagesize=([1-9]\d{0,3})$/.exec(part);
    if (part === 'IdType="ImmutableId"' && !immutable) immutable = true;
    else if (page !== null && delta && size === null && Number(page[1]) <= 1_000) {
      size = Number(page[1]);
    } else return null;
  }
  return immutable && (!delta || size !== null) ? { size } : null;
}

/** The query as it is, one value for each name, or `null` for an empty or repeated one. */
function queryOf(url: string): Map<string, string> | null {
  const mark = url.indexOf('?');
  const out = new Map<string, string>();
  if (mark < 0) return out;
  for (const [name, value] of new URLSearchParams(url.slice(mark + 1))) {
    if (name === '' || value === '' || out.has(name)) return null;
    out.set(name, value);
  }
  return out;
}

/** Whether the query holds only these names, and the constants as they are. */
function fits(
  query: Map<string, string>,
  constants: Record<string, string>,
  others: readonly string[] = [],
): boolean {
  const names = Object.keys(constants);
  if (names.some((name) => query.get(name) !== constants[name])) return false;
  return [...query.keys()].every((name) => names.includes(name) || others.includes(name));
}

// ---------- the world ----------

export interface MicrosoftWorldOptions {
  /** Whether `/me/contactFolders` names the default folder. */
  defaultListed?: boolean;
  /** `'gone'`: `childFolders` of the root is 404. */
  root?: 'lists' | 'gone';
  /** How the lists of folders and groups go on. */
  lists?: 'skip' | 'token';
  /** A status every request for groups gets. */
  groups?: number;
}

export interface MicrosoftWorld extends FakeWorld {
  movePerson(id: string, folder: string): void;
  /** Moved to Deleted Items: still answers as one person. */
  binPerson(id: string): void;
  removeFolder(id: string, options?: { listed?: boolean }): void;
  renameFolder(id: string, name: string): void;
  /** Put below another folder, with all that is in it; its id, name and people stay. */
  moveFolder(id: string, parent: string): void;
  emptyDefault(): void;
  /** `n` new folders under `under` (the top), or with `chain` one below the other; their ids. */
  addFolders(n: number, under?: string, options?: { chain?: boolean }): string[];
  loopFolders(): void;
  endlessFolders(): void;
  partRows(): void;
  longTokens(chars: number): void;
  noToken(folder: string): void;
  emptyAfter(kind: 'delta' | 'folders' | 'groups'): void;
  emptyChanges(folder: string): void;
  sameDeltaLink(): void;
  repeatRow(id: string): void;
  rowAndRemoved(id: string): void;
  addGroups(n: number): string[];
  cutMembers(group: string): void;
  removeGroup(id: string): void;
}

interface Entry {
  id: string;
  removed: boolean;
  /** The members that changed; not there for a row that is new. */
  changed?: string[];
}
interface Event extends Entry {
  seq: number;
  folder: string;
}
interface Token {
  kind: 'skip' | 'delta' | 'list';
  /** The address it goes back to. */
  address: string;
  age: number;
  /** skip: the round's rows and where it is; delta: since when; list: the place. */
  entries: Entry[];
  pos: number;
  since: number;
}

export function microsoftWorld(options: MicrosoftWorldOptions = {}): MicrosoftWorld {
  const { defaultListed = true, root = 'lists', lists = 'skip', groups: groupStatus } = options;
  const people = new Map<string, Person>(startPeople());
  const folders: Folder[] = startFolders();
  const groups = new Map<string, JsonObject>(groupData());
  const tokens = new Map<string, Token>();
  const events: Event[] = [];
  const gone = new Set<string>();
  const hidden = new Set<string>();
  const cut = new Set<string>();
  const loops = new Map<string, string[]>();
  const noTokens = new Set<string>();
  const emptyOnce = new Set<string>();
  const emptied = new Set<string>();
  const repeated = new Set<string>();
  const both = new Set<string>();
  let seq = 0;
  let order = 10_000;
  let made = 0;
  let tokenCount = 0;
  let tokenLength = 300;
  let [markAge, cursorAge] = [0, 0];
  let [part, same, endless] = [false, false, false];

  const folderOf = (id: string): Folder | undefined =>
    gone.has(id) ? undefined : folders.find((f) => f.id === id);

  function record(folder: string, entry: Entry): void {
    seq += 1;
    events.push({ ...entry, folder, seq });
  }

  function put(id: string, folder: string, data: JsonObject): void {
    order += 1;
    people.set(id, { folder, order, data });
    record(folder, { id, removed: false });
  }

  function drop(id: string): void {
    const p = people.get(id);
    if (p === undefined) return;
    people.delete(id);
    record(p.folder, { id, removed: true });
  }

  function move(id: string, folder: string): void {
    const p = people.get(id);
    if (p === undefined || p.folder === folder) return;
    record(p.folder, { id, removed: true });
    order += 1;
    people.set(id, { ...p, folder, order });
    record(folder, { id, removed: false });
  }

  function newToken(token: Token): string {
    tokenCount += 1;
    // Opaque: made from a count alone. `+`, `/` and `=` must be encoded in a link.
    const text = `${noise(tokenCount * 7, 12, LETTERS)}-_.~+/=${noise(
      tokenCount * 13,
      Math.max(0, tokenLength - 19),
      `${LETTERS}0123456789-_.~+/=`,
    )}`;
    tokens.set(text, token);
    return text;
  }

  const link = (path: string, name: string, value: string): string =>
    `${API}${path}?${name}=${encodeURIComponent(value)}`;
  const deltaPath = (folder: string) => `/me/contactFolders('${folder}')/contacts/delta`;

  function entriesSince(folder: string, since: number | null): Entry[] {
    if (since === null) {
      return [...people]
        .filter(([, p]) => p.folder === folder)
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([id]) => ({ id, removed: false }));
    }
    const latest = new Map<string, Entry>();
    for (const event of events) {
      if (event.folder !== folder || event.seq <= since) continue;
      const before = latest.get(event.id);
      latest.delete(event.id);
      // A row that was new in this span stays whole.
      const changed =
        before !== undefined && !before.removed && before.changed === undefined
          ? undefined
          : before?.changed && event.changed
            ? [...new Set([...before.changed, ...event.changed])]
            : event.changed;
      latest.set(event.id, {
        id: event.id,
        removed: event.removed,
        ...(changed && { changed }),
      });
    }
    return [...latest.values()];
  }

  const removedRow = (id: string): JsonObject => ({ id, '@removed': { reason: 'deleted' } });

  function deltaRows(folder: string, entries: readonly Entry[]): JsonObject[] {
    const rows: JsonObject[] = [];
    for (const { id, removed, changed } of entries) {
      if (removed) {
        rows.push(removedRow(id));
        continue;
      }
      const p = people.get(id);
      // Gone from the folder meanwhile: the next round says so.
      if (p === undefined || p.folder !== folder) continue;
      const whole = render(id, p);
      const row =
        part && changed
          ? Object.fromEntries(['id', ...changed].map((name) => [name, whole[name] ?? null]))
          : whole;
      rows.push(row);
      if (repeated.has(id)) rows.push(row);
      if (both.has(id)) rows.push(removedRow(id));
    }
    return rows;
  }

  function delta(route: Route, query: Map<string, string>, size: number): TestReply {
    const folder = route.id ?? HOME_ID;
    const address = route.id ?? 'me';
    if (folderOf(folder) === undefined) return notFound();
    const skip = query.get('$skiptoken');
    const token = query.get('$deltatoken');
    if (skip !== undefined && token !== undefined) return badRequestReply();
    const given = skip ?? token;
    let entries: Entry[];
    let pos = 0;
    let since: number;
    if (given === undefined) {
      if (!fits(query, { $select: PEOPLE_SELECT_SENT })) return badRequestReply();
      if (noTokens.has(folder)) return noContent;
      entries = entriesSince(folder, null);
      since = seq;
    } else {
      if (!fits(query, {}, ['$skiptoken', '$deltatoken'])) return badRequestReply();
      const known = tokens.get(given);
      const kind = skip !== undefined ? 'skip' : 'delta';
      if (known === undefined || known.kind !== kind || known.address !== address) {
        return badRequestReply();
      }
      if (known.age !== (kind === 'skip' ? cursorAge : markAge)) {
        if (kind === 'skip') return failure(400, 'syncStateNotFound');
        return failure(410, 'syncStateNotFound', {
          location: `${API}${deltaPath(folder)}?$deltatoken=`,
        });
      }
      if (skip !== undefined) {
        if (emptied.has('delta')) return noContent;
        ({ entries, pos, since } = known);
      } else {
        if (emptyOnce.delete(folder)) return noContent;
        entries = entriesSince(folder, known.since);
        since = seq;
      }
    }
    const next = pos + size;
    const value = deltaRows(folder, entries.slice(pos, next));
    const body: JsonObject = { '@odata.context': CONTEXT, value };
    const state = { address, entries, pos: next, since };
    if (next < entries.length) {
      const text = newToken({ kind: 'skip', age: cursorAge, ...state });
      body['@odata.nextLink'] = link(deltaPath(folder), '$skiptoken', text);
    } else {
      const text =
        same && token !== undefined && entries.length === 0
          ? token
          : newToken({ kind: 'delta', age: markAge, ...state, entries: [] });
      body['@odata.deltaLink'] = link(deltaPath(folder), '$deltatoken', text);
    }
    return json(200, body);
  }

  function childrenOf(id: string): Folder[] {
    if (endless && !folders.some((f) => f.parent === id && f.name.startsWith('Utan slut'))) {
      made += 1;
      folders.push({ id: folderId(1_000 + made), name: `Utan slut ${made}`, parent: id });
    }
    const own = folders.filter((f) => f.parent === id && !hidden.has(f.id));
    const extra = (loops.get(id) ?? []).flatMap((other) => folders.filter((f) => f.id === other));
    return [...own, ...extra.map((f) => ({ ...f, parent: id }))];
  }

  function listPage(
    path: string,
    query: Map<string, string>,
    select: string,
    rows: JsonObject[],
    emptyKind: 'folders' | 'groups',
  ): TestReply {
    const constants = { $select: select, $top: '100' };
    if (!fits(query, constants, ['$skip', '$skiptoken'])) return badRequestReply();
    const skip = query.get('$skip');
    const token = query.get('$skiptoken');
    let start = 0;
    if (skip !== undefined) {
      if (token !== undefined || !/^\d{1,7}$/.test(skip)) return badRequestReply();
      start = Number(skip);
    } else if (token !== undefined) {
      const known = tokens.get(token);
      if (known === undefined || known.kind !== 'list' || known.address !== path) {
        return badRequestReply();
      }
      if (known.age !== cursorAge) return failure(400, 'syncStateNotFound');
      start = known.pos;
    }
    if ((skip !== undefined || token !== undefined) && emptied.has(emptyKind)) return noContent;
    const body: JsonObject = { '@odata.context': CONTEXT, value: rows.slice(start, start + 100) };
    const next = start + 100;
    if (next < rows.length) {
      const text =
        lists === 'skip'
          ? String(next)
          : newToken({
              kind: 'list',
              address: path,
              age: cursorAge,
              entries: [],
              pos: next,
              since: 0,
            });
      const name = lists === 'skip' ? '$skip' : '$skiptoken';
      body['@odata.nextLink'] = link(path.slice('/v1.0'.length), name, text);
    }
    return json(200, body);
  }

  function list(route: Route, path: string, query: Map<string, string>): TestReply {
    if (route.list === 'groups') {
      const rows = [...groups.keys()].map((id) => ({ id }));
      return listPage(path, query, 'id', rows, 'groups');
    }
    let found: Folder[];
    if (route.list === 'top') {
      found = childrenOf(ROOT_ID).filter((f) => defaultListed || f.id !== HOME_ID);
    } else {
      const id = route.id as string;
      if (id === ROOT_ID ? root === 'gone' : folderOf(id) === undefined) return notFound();
      found = childrenOf(id);
    }
    const rows = found.map((f) => ({ id: f.id, parentFolderId: f.parent }));
    return listPage(path, query, 'id,parentFolderId', rows, 'folders');
  }

  function answer(req: RecordedRequest, accepted: ReadonlySet<string>): TestReply {
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (bearer === undefined || !accepted.has(bearer)) {
      return failure(401, 'InvalidAuthenticationToken');
    }
    if (req.method !== 'GET') return failure(405, 'BadRequest');
    const route = routeOf(req.path);
    const query = queryOf(req.url);
    if (route === null || query === null) return badRequestReply();
    const preferred = preferences(req, route.kind === 'delta');
    if (preferred === null) return badRequestReply();
    const groupRequest = route.kind === 'group' || route.list === 'groups';
    if (groupRequest && groupStatus !== undefined) return failure(groupStatus, 'ErrorAccessDenied');
    const id = route.id as string;
    switch (route.kind) {
      case 'account':
        if (!fits(query, { $select: 'id,displayName,mail,userPrincipalName' })) break;
        return json(200, {
          '@odata.context': CONTEXT,
          id: ACCOUNT_ID,
          displayName: 'Tuva Nyberg',
          mail: ACCOUNT_LABEL,
          userPrincipalName: 'tuva.nyberg@example.com',
        });
      case 'home': {
        if (!fits(query, { $select: 'id,parentFolderId', $top: '1' })) break;
        const own = entriesSince(HOME_ID, null);
        const value = own.slice(0, 1).map((e) => ({ id: e.id, parentFolderId: HOME_ID }));
        const body: JsonObject = { '@odata.context': CONTEXT, value };
        if (own.length > 1) {
          body['@odata.nextLink'] = `${API}/me/contacts?$select=id%2CparentFolderId&$top=1&$skip=1`;
        }
        return json(200, body);
      }
      case 'person': {
        if (!fits(query, { $select: PEOPLE_SELECT_SENT })) break;
        const p = people.get(id);
        return p === undefined
          ? notFound()
          : json(200, { '@odata.context': CONTEXT, ...render(id, p) });
      }
      case 'folder': {
        if (!fits(query, { $select: 'id,displayName,parentFolderId' })) break;
        const f = folderOf(id);
        if (f === undefined) return notFound();
        const body = { '@odata.context': CONTEXT, id, displayName: f.name };
        return json(200, { ...body, parentFolderId: f.parent });
      }
      case 'list':
        return list(route, req.path, query);
      case 'delta':
        return delta(route, query, preferred.size as number);
      case 'group': {
        if (!fits(query, { $expand: 'members' })) break;
        const g = groups.get(id);
        if (g === undefined) return notFound();
        const body: JsonObject = { '@odata.context': CONTEXT, id, ...g };
        if (cut.has(id)) {
          body['members@odata.nextLink'] = link(
            `/me/distributionLists/${id}/members`,
            '$skiptoken',
            'more',
          );
        }
        return json(200, body);
      }
    }
    return badRequestReply();
  }

  const lastModified = () => at(30_000);

  return {
    answer,
    addField() {},
    deleteRow(object, id) {
      if (object === 'contact_groups') groups.delete(id);
      else drop(id);
    },
    change(object) {
      if (object !== 'contacts') return;
      const three = people.get(handId(3));
      if (three !== undefined) {
        three.data = {
          ...three.data,
          mobilePhone: '+46 70 174 06 33',
          lastModifiedDateTime: lastModified(),
        };
        record(three.folder, {
          id: handId(3),
          removed: false,
          changed: ['mobilePhone', 'lastModifiedDateTime'],
        });
      }
      const added = (n: number, name: string): JsonObject => ({
        ...blank(),
        displayName: name,
        createdDateTime: at(20_000 + n),
        lastModifiedDateTime: at(20_000 + n),
      });
      put(NEW_IDS.home, HOME_ID, added(1, 'Ebba Nyström'));
      put(NEW_IDS.norr, NORR_ID, added(2, 'Arvid Norling'));
      folders.push({ id: NYTT_ID, name: 'Nytt', parent: LEVERANTORER_ID });
      put(NEW_IDS.nytt1, NYTT_ID, added(3, 'Signe Nyman'));
      put(NEW_IDS.nytt2, NYTT_ID, added(4, 'Ture Nyman'));
      for (const id of CHANGE_DELETED) drop(id);
    },
    expireMarks() {
      markAge += 1;
    },
    expireCursors() {
      cursorAge += 1;
    },
    movePerson: move,
    binPerson(id) {
      move(id, BIN_ID);
    },
    removeFolder(id, { listed = false } = {}) {
      const within = [id];
      for (const parent of within) {
        for (const f of folders) if (f.parent === parent) within.push(f.id);
      }
      for (const folder of within) {
        for (const [person, p] of [...people]) if (p.folder === folder) drop(person);
        gone.add(folder);
        if (!listed) hidden.add(folder);
      }
    },
    renameFolder(id, name) {
      const f = folders.find((folder) => folder.id === id);
      if (f !== undefined) f.name = name;
    },
    moveFolder(id, parent) {
      const f = folders.find((folder) => folder.id === id);
      if (f !== undefined) f.parent = parent;
    },
    emptyDefault() {
      for (const [id, p] of [...people]) if (p.folder === HOME_ID) drop(id);
    },
    addFolders(n, under = ROOT_ID, { chain = false } = {}) {
      const ids: string[] = [];
      let parent = under;
      for (let i = 0; i < n; i += 1) {
        made += 1;
        const id = folderId(100 + made);
        folders.push({ id, name: `Mapp ${made}`, parent });
        ids.push(id);
        if (chain) parent = id;
      }
      return ids;
    },
    loopFolders() {
      loops.set(ALDRE_ID, [KUNDER_ID]);
    },
    endlessFolders() {
      endless = true;
    },
    partRows() {
      part = true;
    },
    longTokens(chars) {
      tokenLength = chars;
    },
    noToken(folder) {
      noTokens.add(folder);
    },
    emptyAfter(kind) {
      emptied.add(kind);
    },
    emptyChanges(folder) {
      emptyOnce.add(folder);
    },
    sameDeltaLink() {
      same = true;
    },
    repeatRow(id) {
      repeated.add(id);
    },
    rowAndRemoved(id) {
      both.add(id);
    },
    addGroups(n) {
      const ids: string[] = [];
      for (let i = 0; i < n; i += 1) {
        made += 1;
        const id = idOf('g', 100 + made, 120);
        groups.set(id, {
          displayName: `Grupp ${made}`,
          notes: null,
          categories: [],
          createdDateTime: at(made),
          lastModifiedDateTime: at(made),
          members: [],
        });
        ids.push(id);
      }
      return ids;
    },
    cutMembers(group) {
      cut.add(group);
    },
    removeGroup(id) {
      groups.delete(id);
    },
  };
}

// ---------- what a read must give, written out by hand ----------

const ACCOUNT_ID = '7c0f5a1e-2b7d-4a53-9d58-0c6f1b2e9a41';
const ACCOUNT_LABEL = 'tuva.nyberg@example.com';

export const CONTACT_COLUMNS = [
  'id',
  'parentFolderId',
  'folder',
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
  'email',
  'emailAddresses',
  'phone',
  'mobilePhone',
  'businessPhones',
  'homePhones',
  'businessStreet',
  'businessCity',
  'businessState',
  'businessPostalCode',
  'businessCountryOrRegion',
  'homeStreet',
  'homeCity',
  'homeState',
  'homePostalCode',
  'homeCountryOrRegion',
  'otherStreet',
  'otherCity',
  'otherState',
  'otherPostalCode',
  'otherCountryOrRegion',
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
  'birthdayText',
  'personalNotes',
  'createdDateTime',
  'lastModifiedDateTime',
] as const;

export const GROUP_COLUMNS = [
  'id',
  'displayName',
  'notes',
  'categories',
  'members',
  'createdDateTime',
  'lastModifiedDateTime',
] as const;

/** Every column empty, then the given ones. */
const emptyCells = (): Record<string, string | null> =>
  Object.fromEntries(CONTACT_COLUMNS.map((column) => [column, null]));

/** A hand-made person's row: every column, what is not named being empty. */
function handRow(n: number, cells: Record<string, string | null>, folder?: string): FakeRow {
  const { createdDateTime, lastModifiedDateTime } = handTimes(n);
  const parent = n === 19 ? NORR_ID : n === 20 ? PRIVAT_ID : HOME_ID;
  return {
    id: handId(n),
    changedAt: atMs(lastModifiedDateTime),
    cells: {
      ...emptyCells(),
      id: handId(n),
      parentFolderId: parent,
      folder: folder ?? null,
      createdDateTime: atMs(createdDateTime),
      lastModifiedDateTime: atMs(lastModifiedDateTime),
      ...cells,
    },
  };
}

const HAND_ROWS: FakeRow[] = [
  handRow(1, {
    displayName: 'Dr. Vera Ingrid Lindqvist Jr.',
    fileAs: 'Lindqvist, Vera',
    givenName: 'Vera',
    middleName: 'Ingrid',
    surname: 'Lindqvist',
    nickName: 'Vee',
    initials: 'VIL',
    title: 'Dr.',
    generation: 'Jr.',
    yomiGivenName: 'Bera',
    yomiSurname: 'Rindokuvisuto',
    yomiCompanyName: 'Norudokai Varubu',
    email: 'vera.lindqvist@example.com',
    emailAddresses:
      '[{"name":"Vera Lindqvist","address":"vera.lindqvist@example.com"},{"name":"Vera (privat)","address":"vera.privat@example.com"},{"name":"Vera (gammal)","address":"vera.gammal@example.com"}]',
    phone: '+46 70 174 06 11',
    mobilePhone: '+46 70 174 06 11',
    businessPhones: '["+46 70 174 06 12","+46 70 174 06 13"]',
    homePhones: '["+46 70 174 06 14","+46 70 174 06 15"]',
    businessStreet: 'Kajvägen 3',
    businessCity: 'Uddevalla',
    businessState: 'Västra Götaland',
    businessPostalCode: '451 34',
    businessCountryOrRegion: 'Sverige',
    homeStreet: 'Tallstigen 8',
    homeCity: 'Lysekil',
    homeState: 'Bohuslän',
    homePostalCode: '453 30',
    homeCountryOrRegion: 'Sverige',
    otherStreet: 'Bryggan 2',
    otherCity: 'Smögen',
    otherState: 'Sotenäs',
    otherPostalCode: '456 51',
    otherCountryOrRegion: 'Sverige',
    companyName: 'Nordkaj Varv AB',
    department: 'Inköp',
    jobTitle: 'Inköpschef',
    officeLocation: 'Hus B',
    profession: 'Ekonom',
    businessHomePage: 'https://nordkaj.example.com',
    manager: 'Sigge Ekmyr',
    assistantName: 'Lo Brolund',
    spouseName: 'Kim Lindqvist',
    children: '["Bo","Tyra"]',
    imAddresses: '["sip:vera@example.com"]',
    categories: 'Kund|Julkort',
    birthday: '1980-05-17',
    personalNotes: 'Vill ha offert före påsk.',
  }),
  handRow(2, {
    displayName: 'Tove Aspvik',
    email: 'tove.aspvik@example.com',
    emailAddresses:
      '[{"name":"Tove (tom)"},{"name":"Tove Aspvik","address":"tove.aspvik@example.com"}]',
  }),
  handRow(3, {
    displayName: 'Linus Forsby',
    phone: '+46 70 174 06 31',
    businessPhones: '["+46 70 174 06 31","+46 70 174 06 32"]',
  }),
  handRow(4, {
    displayName: 'Maja Granlo',
    phone: '+46 70 174 06 41',
    homePhones: '["+46 70 174 06 41"]',
  }),
  handRow(5, {
    displayName: 'Nils Ekmyr',
    email: 'nils.ekmyr@example.com',
    emailAddresses:
      '[{"name":"Nils Ekmyr","address":"/o=ExchangeLabs/ou=Exchange/cn=Recipients/cn=nils"},{"name":"Nils Ekmyr","address":"nils.ekmyr@example.com"}]',
  }),
  handRow(6, {
    displayName: 'Olle Castberg',
    emailAddresses:
      '[{"name":"Olle Castberg","address":"/O=EXCHANGELABS/ou=Exchange/cn=Recipients/cn=olle"}]',
  }),
  handRow(7, { displayName: 'Pia Dalstrand', birthdayText: '--02-29' }),
  handRow(8, { displayName: 'Rut Brolund' }),
  handRow(9, { displayName: 'Sam Aspvik' }),
  handRow(10, { displayName: 'Tora Forsby', birthday: '1979-12-31' }),
  handRow(11, { companyName: 'Sundets Rör AB' }),
  handRow(12, {
    otherStreet: 'Hamngatan 1',
    otherCity: 'Marstrand',
    otherPostalCode: '440 30',
    otherCountryOrRegion: 'Sverige',
  }),
  handRow(13, {}),
  handRow(14, { displayName: 'Ulla Granlo', personalNotes: LONG_NOTES }),
  handRow(15, { displayName: 'Vidar Ekmyr', categories: 'VIP/Guld|Öst, väst' }),
  handRow(16, { displayName: '=1+1', givenName: '=1+1' }),
  handRow(17, {
    displayName: 'Wilma Dalstrand',
    lastModifiedDateTime: '2026-02-20T10:00:00.000Z',
  }),
  handRow(18, {
    displayName: 'Ylva Castberg',
    lastModifiedDateTime: '2026-02-20T10:00:00.000Z',
  }),
  handRow(19, { displayName: 'Zeb Norrman', businessStreet: 'Skeppsgatan 4' }, 'Norr'),
  handRow(
    20,
    {
      displayName: 'Åsa Privat',
      children: '["Ulf","Siri"]',
      imAddresses: '["sip:asa@example.com","asa.chat@example.com"]',
    },
    'Privat',
  ),
];

/** The formula people, of whom the folder's name is compared. */
function formulaRows(): FakeRow[] {
  const rows: FakeRow[] = [];
  const add = (id: string, n: number, folder: string | null) =>
    rows.push({ id, changedAt: atMs(at(n)), cells: { folder } });
  for (let n = 1; n <= 302; n += 1) add(DEFAULT_ID(n), n, null);
  for (let n = 1; n <= 45; n += 1) add(KUNDER_PERSON_ID(n), 400 + n, 'Kunder');
  for (let n = 1; n <= 11; n += 1) add(NORR_PERSON_ID(n), 500 + n, 'Norr');
  for (let n = 1; n <= 30; n += 1) add(LEVERANTOR_PERSON_ID(n), 600 + n, 'Leverantörer');
  for (let n = 1; n <= 17; n += 1) add(PRIVAT_PERSON_ID(n), 700 + n, 'Privat');
  return rows;
}

const added = (
  id: string,
  time: string,
  parent: string,
  folder: string | null,
  displayName: string,
): FakeRow => ({
  id,
  changedAt: time,
  cells: {
    ...emptyCells(),
    id,
    parentFolderId: parent,
    folder,
    displayName,
    createdDateTime: time,
    lastModifiedDateTime: time,
  },
});

/** What a read from the mark gives after `change`. */
const MARK_ROWS: FakeRow[] = [
  {
    id: handId(3),
    changedAt: '2026-02-22T04:00:00.000Z',
    cells: {
      displayName: 'Linus Forsby',
      phone: '+46 70 174 06 33',
      mobilePhone: '+46 70 174 06 33',
      businessPhones: '["+46 70 174 06 31","+46 70 174 06 32"]',
      lastModifiedDateTime: '2026-02-22T04:00:00.000Z',
    },
  },
  added(NEW_IDS.home, '2026-02-15T05:21:00.000Z', HOME_ID, null, 'Ebba Nyström'),
  added(NEW_IDS.norr, '2026-02-15T05:22:00.000Z', NORR_ID, 'Norr', 'Arvid Norling'),
  added(NEW_IDS.nytt1, '2026-02-15T05:23:00.000Z', NYTT_ID, 'Nytt', 'Signe Nyman'),
  added(NEW_IDS.nytt2, '2026-02-15T05:24:00.000Z', NYTT_ID, 'Nytt', 'Ture Nyman'),
];

const group = (id: string, changed: string, cells: Record<string, string | null>): FakeRow => ({
  id,
  changedAt: changed,
  cells: { id, lastModifiedDateTime: changed, ...cells },
});

const GROUP_ROWS: FakeRow[] = [
  group(GROUP_IDS.styrelsen, '2026-02-11T09:30:00.000Z', {
    displayName: 'Styrelsen',
    notes: 'Möte första måndagen.',
    categories: 'Kund|Internt',
    members: `[{"type":"contact","displayName":"Vera Lindqvist","memberId":"${handId(1)}","id":"m-1"},{"type":"oneOff","displayName":"Gäst Berg","id":"m-2"},{"type":"mailbox","displayName":"Kassör","memberId":"mailbox-3","id":"m-3"},{"type":"privateDL","displayName":"Revisorer","memberId":"list-4","id":"m-4"}]`,
    createdDateTime: '2025-11-03T09:00:00.000Z',
  }),
  group(GROUP_IDS.vip, '2026-01-15T12:00:00.000Z', {
    displayName: 'VIP|Guld',
    notes: null,
    categories: null,
    members: `[{"type":"contact","displayName":"Tove Aspvik","memberId":"${handId(2)}","id":"m-5"}]`,
    createdDateTime: '2025-12-01T12:00:00.000Z',
  }),
  group(GROUP_IDS.tom, '2026-01-02T08:00:00.000Z', {
    displayName: 'Tom',
    notes: null,
    categories: null,
    members: null,
    createdDateTime: '2026-01-02T08:00:00.000Z',
  }),
];

const FIXED = "Microsoft's list of members is fixed";

const OBJECTS: FakeObject[] = [
  {
    key: 'contacts',
    idField: 'id',
    changes: 'mark',
    paging: 'cursor',
    columns: CONTACT_COLUMNS,
    rows: [...HAND_ROWS, ...formulaRows()],
    mark: { rows: MARK_ROWS, deleted: CHANGE_DELETED },
    raw: { id: 'id', text: 'displayName', textColumn: 'displayName' },
    fixedFields: FIXED,
  },
  {
    key: 'contact_groups',
    idField: 'id',
    changes: 'full',
    paging: 'cursor',
    columns: GROUP_COLUMNS,
    rows: GROUP_ROWS,
    raw: { id: 'id', text: 'displayName', textColumn: 'displayName' },
    fixedFields: FIXED,
  },
];

// ---------- what the kit asks of a fake ----------

function asked(req: RecordedRequest): number | null {
  if (routeOf(req.path)?.kind !== 'delta') return null;
  return preferences(req, true)?.size ?? null;
}

function edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
  const route = routeOf(req.path);
  if (route === null) return body;
  const { kind } = route;
  if (kind === 'group') return change.row ? change.row(body) : body;
  if (kind !== 'delta' && kind !== 'home' && kind !== 'list') return body;
  const out: JsonObject = { ...body };
  if (Array.isArray(out.value)) {
    let value = out.value as JsonObject[];
    const { row } = change;
    if (row !== undefined && kind !== 'home') {
      value = value.map((item) => (item['@removed'] === undefined ? row(item) : item));
    }
    out.value = (change.noRows ? [] : value) as Json;
  }
  const { next } = change;
  if (next === undefined) return out;
  delete out['@odata.deltaLink'];
  const path =
    kind === 'delta'
      ? `/me/contactFolders('${route.id ?? HOME_ID}')/contacts/delta`
      : req.path.slice('/v1.0'.length);
  out['@odata.nextLink'] = /^[a-z]+:\/\//i.test(next)
    ? next
    : `${API}${path}?$skiptoken=${encodeURIComponent(next)}`;
  return out;
}

const ID_PART = '[^/]+';

export const microsoftFake: SourceFake = {
  hosts: [GRAPH, LOGIN],
  entries: [{ connector: 'microsoft_contacts', settings: {}, secrets: {} }],
  world: () => microsoftWorld(),
  account: { id: ACCOUNT_ID, label: ACCOUNT_LABEL },
  objects: OBJECTS,
  notices: [{ code: 'internal_address', object: 'contacts', column: 'email', count: 2 }],
  params: {},
  inputs: {
    import_home: [{}],
    import_page: [
      { size: 100 },
      { folder: KUNDER_ID, size: 100 },
      { folder: KUNDER_ID, size: 100, skip_token: 'abc+=' },
      { folder: HOME_ID, size: 1, delta_token: 'abc+=' },
    ],
    import_person: [{ person: handId(1) }],
    import_folders: [{}, { folder: KUNDER_ID, skip: 100 }, { skip_token: 'abc+=' }],
    import_folder: [{ folder: KUNDER_ID }],
    import_groups: [{}, { skip: 100 }, { skip_token: 'abc+=' }],
    import_group: [{ group: GROUP_IDS.styrelsen }],
    import_account: [{}],
    current_user: [{}],
  },
  paths: [
    '/v1\\.0/me',
    '/v1\\.0/me/contacts',
    '/v1\\.0/me/contacts/delta',
    `/v1\\.0/me/contacts/${ID_PART}`,
    '/v1\\.0/me/contactFolders',
    `/v1\\.0/me/contactFolders/${ID_PART}`,
    `/v1\\.0/me/contactFolders/${ID_PART}/childFolders`,
    `/v1\\.0/me/contactFolders/${ID_PART}/contacts/delta`,
    '/v1\\.0/me/distributionLists',
    `/v1\\.0/me/distributionLists/${ID_PART}`,
  ].map((path) => new RegExp(`^${path}$`)),
  posts: [],
  freeText: [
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
    'name',
    'address',
    'mobilePhone',
    'street',
    'city',
    'state',
    'postalCode',
    'countryOrRegion',
    'companyName',
    'department',
    'jobTitle',
    'officeLocation',
    'profession',
    'businessHomePage',
    'manager',
    'assistantName',
    'spouseName',
    'personalNotes',
    'notes',
  ],
  ids: ['id', 'parentFolderId', 'memberId'],
  asked,
  edit,
};
