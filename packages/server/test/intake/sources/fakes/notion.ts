// A made-up Notion for the kit (kit.ts) and the tests of the source: it answers as "Notion facts"
// of autobuild/reports/TIMPVNS01.md says the vendor does. It is stricter than the vendor: a path,
// method, query name or body member it does not know, or a member of a wrong type, is a 400, so that
// nothing the connector sends goes unseen. It can be told to misbehave (`NotionSettings`, and the
// switches of `NotionWorld`). A table is data (`FakeTable`), so that more tables need no change of
// the protocol. No type or file is copied from the vendor's packages; every name is invented.
import { createHash } from 'node:crypto';
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { Cell, SourceNotice, SourceUser } from '../../../../src/intake/sources/index.ts';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';

const HOST = 'api.notion.com';
const VERSION = '2026-12-01';
export const NOTION_TOKEN = 'notion-token-planted-4e8b1c77d2a94f06b3';

/** How many links or people, or mentions in a text, a row holds before the vendor cuts. */
const ROW_CUT = 25;

/** The most entries the vendor's schema allows in one list of a value. */
const LIST_MOST = 100;

/** How many properties one query may name; the vendor says it of the same parameter of a page. */
const MOST_NAMED = 100;

// ---------- the form of the data ----------

export interface FakeColumn {
  name: string;
  /** As the vendor writes it: URL-encoded. */
  id: string;
  type: string;
  /** The member of the schema named after the type. */
  config?: JsonObject;
  /** For a rollup: the id its items carry on the property endpoint, when another than its own. */
  itemId?: string;
}

export interface FakeNotionRow {
  id: string;
  created: string;
  /** Left out: as `created`. */
  edited?: string;
  archived?: boolean;
  trashed?: boolean;
  /**
   * The member named after the type, by column name; a column left out is empty. A relation is the
   * whole list of `{ id }`; a rollup is `{ function, type, array|number|date|unsupported }`.
   */
  values?: Record<string, Json>;
  /** For a rollup: what the property endpoint lists, each `{ type, <type>: value }`. */
  items?: Record<string, readonly JsonObject[]>;
  /** What a right source gives, written by hand. */
  cells?: Record<string, Cell>;
}

export interface FakeTable {
  /** The data source's id. */
  id: string;
  databaseId: string;
  name: string;
  /** The data source's parent; left out: its database. */
  parent?: JsonObject;
  shared?: boolean;
  /**
   * `false`: the database lists the data source, search does not name it, and its own address and
   * query are a 404.
   */
  readable?: boolean;
  /** Search does not name the data source: only the pages in it show that it is there. */
  unsearched?: boolean;
  /** Synced from elsewhere: every page holds `_external_object_url`, which no schema names. */
  external?: boolean;
  columns: readonly FakeColumn[];
  rows: readonly FakeNotionRow[];
  /** A time, and the rows a read since then gives. */
  since: { at: string; ids: readonly string[] };
  /** The columns of a right source; left out: the own ones and the properties in their order. */
  sourceColumns?: readonly string[];
}

export interface FakeDatabase {
  id: string;
  title: string;
  parent?: JsonObject;
  /** `false`: the database is a 404 although its data sources are found. */
  shared?: boolean;
}

export interface FakeUser {
  id: string;
  type: 'person' | 'bot';
  name: string | null;
  email?: string;
}

export interface NotionSettings {
  /** The query ends after this many results (the vendor: 10,000). */
  queryLimit: number;
  /** A longer address is a 414. */
  longestAddress: number;
  incompleteOnLastPage: boolean;
  /** A complete answer carries no `request_status`. */
  noStatusWhenComplete: boolean;
  /** Cursors of 2,048 characters. */
  longCursors: boolean;
  /** Rows with the same time come in an order that depends on the property list. */
  tiesByProperties: boolean;
  /** A query for more rows than this is a 503. */
  unavailableOver: number | null;
  /** An answer to a query takes this long for each row of `page_size`. */
  msPerRow: number;
  /** A deleted property named in a query: a 400, or left out of the rows. */
  deletedNamed: 'refused' | 'left_out';
  /**
   * Every list gives fewer items than asked although more remain, by a fixed seed, and the second
   * page of a chain gives none.
   */
  shortPages: boolean;
  /** A mention of a page or person past 25 in a row: left out, or `Untitled`. */
  mentionsPastCut: 'left_out' | 'untitled';
  /** A row's title and text pieces, options, files and rollup arrays end at 100 without a sign. */
  cutAtHundred: boolean;
  /** A rollup over a hidden relation is left out of the schema with it. */
  hideRollups: boolean;
  /** The property endpoint of a rollup over a hidden relation is a 400. */
  refuseRollups: boolean;
  /** How often an id in `filter_properties` must be encoded. No page of the vendor says. */
  idEncoding: 'once' | 'twice' | 'both';
  /** One page of every table's queries, and one data source, come with few members only. */
  partialResults: boolean;
  /** The requests, counted from 1 over the world's life, that are refused as too many. */
  limited: readonly Limited[];
  /** A search for data sources gives, behind a cursor, the last one of the page before again. */
  repeatedSource: boolean;
  /** This row is answered by its query with `in_trash: true`. */
  trashedRow: string | null;
  /** This row is answered by its query without `properties`. */
  bareRow: string | null;
  /**
   * Every answer to a query for two or more results holds a data source behind its first row, also
   * when only pages are asked for (`result_type`), which the vendor would not do.
   */
  sourceAmongRows: boolean;
  /** Every schema holds one more column, whose id no rule takes. */
  refusedId: boolean;
  /**
   * A cursor of a list keeps how many came before it, not the last one: whoever leaves or joins the
   * places before it moves the rest, so that one is passed over or comes twice. The vendor says of
   * search that its results "can change as you paginate".
   */
  byPosition: boolean;
}

export interface Limited {
  at: number;
  status: 429 | 529;
  /** Seconds. */
  retryAfter: number;
  /** Of a 429: `additional_data.rate_limit_reason`. */
  reason?: string;
}

export interface NotionOptions extends Partial<NotionSettings> {
  tables?: readonly FakeTable[];
  databases?: readonly FakeDatabase[];
  users?: readonly FakeUser[];
  /** Pages that are in no table, as whole page objects; the search for pages shows them. */
  pages?: readonly JsonObject[];
  /** The sums of a complete read of all tables. */
  notices?: readonly SourceNotice[];
}

export interface Logged {
  method: string;
  path: string;
  query: Record<string, string[]>;
  body: Json;
}

/** The switches, all usable between two pages. `table` is a data source's id. */
export interface NotionWorld extends FakeWorld {
  set(settings: Partial<NotionSettings>): void;
  rename(table: string, column: string, to: string): void;
  swapNames(table: string, a: string, b: string): void;
  retype(table: string, column: string, type: string): void;
  deleteColumn(table: string, column: string): void;
  /** Deletes a column and makes a new one of the same name and type, empty. */
  recreateColumn(table: string, column: string): void;
  createRow(table: string, row: FakeNotionRow): void;
  editRow(table: string, row: string, values: Record<string, Json>, at: string): void;
  unshare(table: string): void;
  /** Someone makes a table, in a database that is there or in the new one given. */
  createTable(table: FakeTable, database?: FakeDatabase): void;
  /** Its database and its parent are now this one. */
  moveTable(table: string, database: string): void;
  renameTable(table: string, to: string): void;
  /** Its `last_edited_time`, by which search sorts; before the first edit all have the same. */
  editTable(table: string, at: string): void;
  /**
   * Into the trash: no search and no database names it, a query is a 404, and its own address still
   * answers, with `in_trash: true`.
   */
  trashTable(table: string): void;
  addOption(table: string, column: string, option: string): void;
  renameOption(table: string, column: string, from: string, to: string): void;
}

export type NotionFake = Omit<SourceFake, 'world'> & {
  world(): NotionWorld;
  log: Logged[];
};

// ---------- the made-up data ----------

const hash = (seed: string): string => createHash('sha256').update(seed).digest('hex');

/** A UUID made from a seed: the same every run, and in no order. */
export const notionId = (seed: string): string => {
  const h = hash(seed);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** The styling every piece of rich text carries. */
export const ANNOTATIONS: JsonObject = {
  bold: false,
  italic: false,
  strikethrough: false,
  underline: false,
  code: false,
  color: 'default',
};

/** Rich text of the given pieces. */
export const richText = (...pieces: string[]): JsonObject[] =>
  pieces.map((piece) => ({
    type: 'text',
    plain_text: piece,
    text: { content: piece, link: null },
    href: null,
    annotations: ANNOTATIONS,
  }));

const OWN_COLUMNS = ['id', 'created_time', 'last_edited_time', 'is_archived', 'url'];

const urlOf = (id: string): string => `https://app.notion.com/p/${id.replaceAll('-', '')}`;

/**
 * The time of minute `n` after the start of the log. The vendor gives whole minutes; some rows here
 * carry seconds too, which is harder for a reader than the vendor is.
 */
const minute = (n: number): string => new Date(Date.UTC(2026, 2, 2, 8, n)).toISOString();

const SINCE_AT = '2026-04-01T10:05:30.000Z';

export const BERTH_LOG = notionId('source/berth-log');
export const BERTHS = notionId('source/berths');
export const BERTH_LOG_DATABASE = notionId('database/berth-log');
export const BERTHS_DATABASE = notionId('database/berths');
export const berthLogRow = (index: number): string => notionId(`berth-log/${index}`);
export const berthRow = (index: number): string => notionId(`berth/${index}`);

/** The largest table: 460 rows. Rows 0 to 129 share a minute, rows 270 to 329 another. */
const LOG_ROWS = 460;
const logMinute = (i: number): number => {
  if (i < 130) return 0;
  if (i < 270) return i - 129;
  if (i < 330) return 141;
  return i - 188;
};

/** Edited after the others: by row, the time; row 7 just before the minute of `SINCE_AT`. */
const LOG_EDITED: Record<number, string> = {
  7: '2026-04-01T10:04:00.000Z',
  0: '2026-04-01T10:05:00.000Z',
  64: '2026-04-01T10:06:00.000Z',
  148: '2026-04-01T10:07:00.000Z',
  200: '2026-04-01T10:08:12.500Z',
  300: '2026-04-01T11:00:00.000Z',
  440: '2026-04-02T09:00:00.000Z',
};
const LOG_SINCE = [0, 64, 148, 200, 300, 440];

const LONG_NOTE = 'The mooring lines were checked and two of them replaced. '.repeat(36);

interface Named {
  created?: string;
  archived?: boolean;
  values: Record<string, Json>;
  cells: Record<string, Cell>;
}

function logCells(
  i: number,
  created: string,
  edited: string,
  archived: boolean,
  name: string | null,
  notes: string | null,
  amount: string | null,
  done: 'true' | 'false',
  website: string | null,
): Record<string, Cell> {
  const id = berthLogRow(i);
  return {
    id,
    created_time: created,
    last_edited_time: edited,
    is_archived: archived ? 'true' : 'false',
    url: urlOf(id),
    Name: name,
    Notes: notes,
    Amount: amount,
    Done: done,
    Website: website,
  };
}

const values = (
  name: string[],
  notes: string[],
  amount: number | null,
  done: boolean,
  website: string | null,
): Record<string, Json> => ({
  Name: richText(...name),
  Notes: richText(...notes),
  Amount: amount,
  Done: done,
  Website: website,
});

/** The rows with hand-written cells, by index. */
function namedLogRows(): Record<number, Named> {
  const T0 = '2026-03-02T08:00:00.000Z';
  const odd1 = '2026-03-02T09:11:17.250Z';
  const odd2 = '2026-03-02T09:12:45.000Z';
  return {
    0: {
      values: values(['Long ', 'notes'], [LONG_NOTE, LONG_NOTE, 'End.'], 1200, true, null),
      cells: logCells(
        0,
        T0,
        '2026-04-01T10:05:00.000Z',
        false,
        'Long notes',
        `${LONG_NOTE}${LONG_NOTE}End.`,
        '1200',
        'true',
        null,
      ),
    },
    1: {
      values: values(['مرسى ⚓ | נמל'], ['two\nlines'], -0.5, false, 'https://example.com/a?b=1|2'),
      cells: logCells(
        1,
        T0,
        T0,
        false,
        'مرسى ⚓ | נמל',
        'two\nlines',
        '-0.5',
        'false',
        'https://example.com/a?b=1|2',
      ),
    },
    2: {
      archived: true,
      values: values(['Put away'], ['old'], 0, true, 'https://example.org/old'),
      cells: logCells(2, T0, T0, true, 'Put away', 'old', '0', 'true', 'https://example.org/old'),
    },
    3: {
      values: values([], [], null, false, null),
      cells: logCells(3, T0, T0, false, null, null, null, 'false', null),
    },
    64: {
      values: values(['Edited later'], ['"quoted" \\ {braces}'], 3.25, false, null),
      cells: logCells(
        64,
        T0,
        '2026-04-01T10:06:00.000Z',
        false,
        'Edited later',
        '"quoted" \\ {braces}',
        '3.25',
        'false',
        null,
      ),
    },
    148: {
      values: values(['Near the cut'], ['n'], 148, true, null),
      cells: logCells(
        148,
        minute(19),
        '2026-04-01T10:07:00.000Z',
        false,
        'Near the cut',
        'n',
        '148',
        'true',
        null,
      ),
    },
    200: {
      created: odd1,
      values: values(['Between minutes'], [], 200.75, false, null),
      cells: logCells(
        200,
        odd1,
        '2026-04-01T10:08:12.500Z',
        false,
        'Between minutes',
        null,
        '200.75',
        'false',
        null,
      ),
    },
    201: {
      created: odd2,
      values: values(['Between minutes too'], ['s'], 1e9, false, null),
      cells: logCells(
        201,
        odd2,
        odd2,
        false,
        'Between minutes too',
        's',
        '1000000000',
        'false',
        null,
      ),
    },
    300: {
      values: values(['In the crowded minute'], [' spaced '], 7, true, null),
      cells: logCells(
        300,
        minute(141),
        '2026-04-01T11:00:00.000Z',
        false,
        'In the crowded minute',
        ' spaced ',
        '7',
        'true',
        null,
      ),
    },
    459: {
      values: values(['Last'], ['end'], 459, false, 'https://example.com/last'),
      cells: logCells(
        459,
        minute(271),
        minute(271),
        false,
        'Last',
        'end',
        '459',
        'false',
        'https://example.com/last',
      ),
    },
  };
}

function berthLog(): FakeTable {
  const named = namedLogRows();
  const rows: FakeNotionRow[] = [];
  for (let i = 0; i < LOG_ROWS; i += 1) {
    const special = named[i];
    const created = special?.created ?? minute(logMinute(i));
    rows.push({
      id: berthLogRow(i),
      created,
      edited: LOG_EDITED[i] ?? created,
      ...(special?.archived && { archived: true }),
      values:
        special?.values ??
        values([`Entry ${i}`], [`Note ${i}`], i, i % 2 === 0, `https://example.com/e/${i}`),
      ...(special && { cells: special.cells }),
    });
  }
  return {
    id: BERTH_LOG,
    databaseId: BERTH_LOG_DATABASE,
    name: 'Berth log',
    columns: [
      { name: 'Name', id: 'title', type: 'title' },
      { name: 'Notes', id: 'no%3Ats', type: 'rich_text' },
      { name: 'Amount', id: 'a!mt', type: 'number', config: { format: 'number' } },
      { name: 'Done', id: 'd~ne', type: 'checkbox' },
      { name: 'Website', id: 'f%5C%5C%3Ap', type: 'url' },
    ],
    rows,
    since: { at: SINCE_AT, ids: LOG_SINCE.map(berthLogRow) },
  };
}

const KINDS = [
  { id: 'k1', name: 'Guest', color: 'blue' },
  { id: 'k2', name: 'Resident', color: 'green' },
];

function berths(): FakeTable {
  const row = (
    i: number,
    name: string,
    kind: number | null,
    free: boolean,
    edited?: string,
  ): FakeNotionRow => {
    const id = berthRow(i);
    const created = minute(500 + i);
    const option = kind === null ? null : (KINDS[kind] as (typeof KINDS)[number]);
    return {
      id,
      created,
      edited: edited ?? created,
      values: { Name: richText(name), Kind: option, Free: free },
      cells: {
        id,
        created_time: created,
        last_edited_time: edited ?? created,
        is_archived: 'false',
        url: urlOf(id),
        Name: name,
        Kind: option?.name ?? null,
        Free: free ? 'true' : 'false',
      },
    };
  };
  return {
    id: BERTHS,
    databaseId: BERTHS_DATABASE,
    name: 'Berths',
    columns: [
      { name: 'Name', id: 'title', type: 'title' },
      { name: 'Kind', id: '%3AUP%3C', type: 'select', config: { options: KINDS } },
      { name: 'Free', id: 'fr%2Fee', type: 'checkbox' },
    ],
    rows: [
      row(1, 'North 1', 0, true),
      row(2, 'North 2', 1, false, '2026-04-01T10:04:00.000Z'),
      row(3, 'North 3', null, true, '2026-04-01T10:05:00.000Z'),
      row(4, 'South 1', 1, false, '2026-04-01T10:09:00.000Z'),
    ],
    since: { at: SINCE_AT, ids: [berthRow(3), berthRow(4)] },
  };
}

const DATABASES: readonly FakeDatabase[] = [
  { id: BERTH_LOG_DATABASE, title: 'Berth log' },
  { id: BERTHS_DATABASE, title: 'Berths' },
];

const USERS: readonly FakeUser[] = [
  { id: notionId('user/1'), type: 'person', name: 'Alva Aspvik', email: 'alva@example.com' },
  { id: notionId('user/2'), type: 'person', name: 'Bosse Brolund' },
  { id: notionId('user/3'), type: 'person', name: null, email: 'cilla@example.com' },
  { id: notionId('user/bot'), type: 'bot', name: 'Reader' },
];

const WORKSPACE = { id: notionId('workspace'), name: 'Nordic Harbour Works' };

// ---------- the odd tables ----------
//
// One table for each odd thing the vendor does, for `fullNotionFake`. The cells and the notices are
// written by hand from the rules, never taken from what the code gives.

/** A column that only the option `refusedId` puts into a schema. */
const REFUSED_COLUMN: FakeColumn = { name: 'Refused', id: '%2e%2e', type: 'rich_text' };

const externalUrl = (row: string): JsonObject => ({
  id: '%3Aex',
  type: 'url',
  url: `https://tracker.example.com/item/${row}`,
});

export const GEAR = notionId('source/gear');
export const CREWS = notionId('source/crews');
export const TALLIES = notionId('source/tallies');
export const JOBS = notionId('source/jobs');
export const OLD_JOBS = notionId('source/jobs-old');
export const UNNAMED = notionId('source/unnamed');
export const SALARIES = notionId('source/salaries');
export const MIRROR = notionId('source/mirror');
export const LOOSE = notionId('source/loose');
export const PROJECTS_DATABASE = notionId('database/projects');
export const MIRROR_DATABASE = notionId('database/mirror');
export const gearRow = (n: number): string => notionId(`gear/${n}`);
export const crewRow = (n: number): string => notionId(`crews/${n}`);
export const tallyRow = (n: number): string => notionId(`tallies/${n}`);
export const oddRow = (table: string, n: number): string => notionId(`${table}/${n}`);

/** A minute before the one of `SINCE_AT`, that one, and one behind it. */
const BEFORE = '2026-04-01T10:04:00.000Z';
const AT_MINUTE = '2026-04-01T10:05:00.000Z';
const AFTER = '2026-04-01T10:09:00.000Z';

const AUTHOR = notionId('user/1');

/** The cells of our own five columns. */
const ownCells = (
  id: string,
  created: string,
  edited: string = created,
  archived = false,
): Record<string, Cell> => ({
  id,
  created_time: created,
  last_edited_time: edited,
  is_archived: archived ? 'true' : 'false',
  url: urlOf(id),
});

/** `count` ids of one kind, the first being number 1. */
const many = (count: number, of: (n: number) => string): string[] =>
  Array.from({ length: count }, (_, i) => of(i + 1));
const links = (ids: readonly string[]): Json => ids.map((id) => ({ id }));
const personId = (n: number): string => notionId(`person/${n}`);
const person = (id: string): JsonObject => ({
  object: 'user',
  id,
  name: 'Crew member',
  type: 'person',
  person: {},
});
const pageMention = (n: number): JsonObject => ({
  type: 'mention',
  mention: { type: 'page', page: { id: notionId(`mentioned/${n}`) } },
  plain_text: `M${n};`,
  href: null,
  annotations: ANNOTATIONS,
});
const external = (name: string, url: string): JsonObject => ({
  name,
  type: 'external',
  external: { url },
});

const GEAR_OPTIONS = [
  { id: 'o1', name: 'Red', color: 'red' },
  { id: 'o2', name: 'Red', color: 'pink' },
  { id: 'o3', name: 'a|b', color: 'gray' },
];
const GEAR_STATES = [
  { id: 's1', name: 'Open', color: 'blue' },
  { id: 's2', name: 'Done', color: 'green' },
];

const LONG_TEXT = 'Rope, shackle and fender counted on the quay. '.repeat(60);

/** Every type of column that holds a value of its own, and the odd names and ids. */
function gear(): FakeTable {
  const made = (n: number) => minute(700 + n);
  /** The cells of a row with no values but its name. */
  const empty = (n: number, edited = made(n)): Record<string, Cell> => ({
    ...ownCells(gearRow(n), made(n), edited),
    Name: null,
    Text: null,
    Price: null,
    'Price (currency)': null,
    Dollars: null,
    Kronor: null,
    Coins: null,
    Colour: null,
    Tags: null,
    State: null,
    Due: null,
    'Due (end)': null,
    'Due (end)_2': null,
    Crew: null,
    Papers: null,
    Ready: 'false',
    Site: null,
    Mail: null,
    Phone: null,
    Made: made(n),
    Maker: AUTHOR,
    Touched: edited,
    Toucher: AUTHOR,
    Ticket: null,
    Where: null,
    Check: null,
    Gizmo: null,
    id_2: null,
    created_time_2: null,
    ['__proto__']: null,
    own4: null,
    Code: null,
    code: null,
  });
  const odd: FakeNotionRow[] = [
    {
      id: gearRow(1),
      created: made(1),
      values: { Name: richText('Bare') },
      cells: { ...empty(1), Name: 'Bare' },
    },
    {
      id: gearRow(2),
      created: made(2),
      edited: BEFORE,
      values: {
        Name: richText('עוגן | مرساة ', '⚓🚢'),
        Text: richText(LONG_TEXT),
        Price: 12.5,
        Dollars: 3,
        Kronor: -0.5,
        Coins: 1e-8,
        Colour: GEAR_OPTIONS[0] as JsonObject,
        Tags: [GEAR_OPTIONS[1] as JsonObject, GEAR_OPTIONS[2] as JsonObject],
        State: GEAR_STATES[0] as JsonObject,
        Due: { start: '2026-05-01', end: null, time_zone: null },
        'Due (end)': richText('port | starboard'),
        Crew: [person(personId(1)), userOf(personId(2))],
        Papers: [
          external('plan|a.pdf', 'https://files.example.net/p1'),
          {
            name: 'map ⚓.png',
            type: 'file',
            file: {
              url: 'https://s3.example.net/m?X-Amz-Signature=1',
              expiry_time: '2026-04-02T00:00:00.000Z',
            },
          },
        ],
        Ready: true,
        Site: 'https://example.com/?q=a|b',
        Mail: 'quay@example.com',
        Phone: '+46 70 000 00 00',
        Maker: userOf(personId(3)),
        Toucher: userOf(personId(4)),
        Ticket: { prefix: 'GEAR', number: 7 },
        Where: { lat: 59.3, lon: 18.1, name: 'Quay', address: 'Hamngatan 1' },
        Check: { state: 'verified', date: null, verified_by: null },
        Press: {},
        id: richText('their id'),
        created_time: richText('their time'),
        ['__proto__']: richText('proto'),
        '': richText('no name'),
        Code: richText('UPPER'),
        code: richText('lower'),
      },
      cells: {
        ...empty(2, BEFORE),
        Name: 'עוגן | مرساة ⚓🚢',
        Text: LONG_TEXT,
        Price: '12.5',
        'Price (currency)': 'EUR',
        Dollars: '3',
        Kronor: '-0.5',
        Coins: '0.00000001',
        Colour: 'Red',
        Tags: 'Red|a/b',
        State: 'Open',
        Due: '2026-05-01',
        'Due (end)_2': 'port | starboard',
        Crew: `${personId(1)}|${personId(2)}`,
        Papers: 'plan/a.pdf|map ⚓.png',
        Ready: 'true',
        Site: 'https://example.com/?q=a|b',
        Mail: 'quay@example.com',
        Phone: '+46 70 000 00 00',
        Maker: personId(3),
        Toucher: personId(4),
        Ticket: 'GEAR-7',
        Where: 'Hamngatan 1',
        Check: 'verified',
        id_2: 'their id',
        created_time_2: 'their time',
        ['__proto__']: 'proto',
        own4: 'no name',
        Code: 'UPPER',
        code: 'lower',
      },
    },
    {
      id: gearRow(3),
      created: made(3),
      edited: AT_MINUTE,
      values: {
        Name: richText('With a time'),
        Due: { start: '2026-05-02T09:30:00.000+02:00', end: null, time_zone: null },
        Ticket: { prefix: null, number: 8 },
        Where: { lat: 59.3, lon: 18.1, name: 'Old pier', address: null },
      },
      cells: {
        ...empty(3, AT_MINUTE),
        Name: 'With a time',
        Due: '2026-05-02T07:30:00.000Z',
        Ticket: '8',
        Where: 'Old pier',
      },
    },
    {
      // Gizmo: a type nobody knows (value_not_read).
      id: gearRow(4),
      created: made(4),
      edited: AFTER,
      values: {
        Name: richText('With an end'),
        Due: { start: '2026-05-03', end: '2026-05-07', time_zone: null },
        Ticket: { prefix: 'GEAR', number: null },
        Gizmo: { beam: 'on' },
      },
      cells: {
        ...empty(4, AFTER),
        Name: 'With an end',
        Due: '2026-05-03',
        'Due (end)': '2026-05-07',
      },
    },
    {
      // A time with a zone by name, and a place of coordinates only (value_not_read in Where).
      id: gearRow(5),
      created: made(5),
      values: {
        Name: richText('Zoned'),
        Due: { start: '2026-07-01T12:00:00', end: null, time_zone: 'Europe/Stockholm' },
        Where: { lat: 59.3, lon: 18.1, name: null, address: null },
      },
      cells: { ...empty(5), Name: 'Zoned', Due: '2026-07-01T10:00:00.000Z' },
    },
    {
      // A time without offset and zone (date_not_read in Due).
      id: gearRow(6),
      created: made(6),
      values: {
        Name: richText('No zone'),
        Due: { start: '2026-05-04T10:00:00', end: null, time_zone: null },
      },
      cells: { ...empty(6), Name: 'No zone' },
    },
    {
      // A file that is named by its address is left out (value_not_read in Papers).
      id: gearRow(7),
      created: made(7),
      values: {
        Name: richText('Linked paper'),
        Papers: [
          external('https://files.example.net/z.pdf', 'https://files.example.net/z.pdf'),
          external('ok.txt', 'https://files.example.net/ok'),
        ],
      },
      cells: { ...empty(7), Name: 'Linked paper', Papers: 'ok.txt' },
    },
    {
      // Two groups among the people, one without a name (person_is_group, 2), and a bare id.
      id: gearRow(8),
      created: made(8),
      values: {
        Name: richText('Groups'),
        Crew: [
          { object: 'group', id: personId(90), name: null },
          userOf(personId(5)),
          { object: 'group', id: personId(91), name: 'Divers' },
        ],
      },
      cells: {
        ...empty(8),
        Name: 'Groups',
        Crew: `${personId(90)}|${personId(5)}|${personId(91)}`,
      },
    },
  ];
  const filler = [9, 10, 11, 12].map((n) => ({
    id: gearRow(n),
    created: made(n),
    values: { Name: richText(`Item ${n}`), Price: n, Ready: true },
  }));
  return {
    id: GEAR,
    databaseId: notionId('database/gear'),
    name: 'Gear',
    columns: [
      { name: 'Name', id: 'title', type: 'title' },
      { name: 'Text', id: 'tx%3At', type: 'rich_text' },
      { name: 'Price', id: 'pr%40', type: 'number', config: { format: 'euro' } },
      { name: 'Dollars', id: 'do%3Al', type: 'number', config: { format: 'dollar' } },
      { name: 'Kronor', id: 'kr!o', type: 'number', config: { format: 'krona' } },
      { name: 'Coins', id: 'bt~c', type: 'number', config: { format: 'bitcoin' } },
      { name: 'Colour', id: '%3AUP%3C', type: 'select', config: { options: GEAR_OPTIONS } },
      { name: 'Tags', id: 'f%5C%5C%3Ap', type: 'multi_select', config: { options: GEAR_OPTIONS } },
      { name: 'State', id: 'a%2Fb', type: 'status', config: { options: GEAR_STATES, groups: [] } },
      { name: 'Due', id: 'du!e', type: 'date' },
      { name: 'Due (end)', id: 'due%3Ae', type: 'rich_text' },
      { name: 'Crew', id: 'crw1', type: 'people' },
      { name: 'Papers', id: 'fil1', type: 'files' },
      { name: 'Ready', id: 'chk1', type: 'checkbox' },
      { name: 'Site', id: 'url1', type: 'url' },
      { name: 'Mail', id: 'eml1', type: 'email' },
      { name: 'Phone', id: 'tel1', type: 'phone_number' },
      { name: 'Made', id: 'mad1', type: 'created_time' },
      { name: 'Maker', id: 'mkr1', type: 'created_by' },
      { name: 'Touched', id: 'tch1', type: 'last_edited_time' },
      { name: 'Toucher', id: 'tcr1', type: 'last_edited_by' },
      { name: 'Ticket', id: 'tic1', type: 'unique_id', config: { prefix: 'GEAR' } },
      { name: 'Where', id: 'plc1', type: 'place' },
      { name: 'Check', id: 'ver1', type: 'verification' },
      { name: 'Press', id: 'btn1', type: 'button' },
      { name: 'Gizmo', id: 'gzm1', type: 'hologram' },
      { name: 'id', id: 'own1', type: 'rich_text' },
      { name: 'created_time', id: 'own2', type: 'rich_text' },
      { name: '__proto__', id: 'own3', type: 'rich_text' },
      { name: '', id: 'own4', type: 'rich_text' },
      { name: 'Code', id: 'cod1', type: 'rich_text' },
      { name: 'code', id: 'cod2', type: 'rich_text' },
    ],
    rows: [...odd, ...filler],
    since: { at: SINCE_AT, ids: [gearRow(3), gearRow(4)] },
    // The end and the currency stand behind their column; a button has none. Names that were taken
    // get a number, and the empty name is the id.
    sourceColumns: [
      ...OWN_COLUMNS,
      'Name',
      'Text',
      'Price',
      'Price (currency)',
      'Dollars',
      'Kronor',
      'Coins',
      'Colour',
      'Tags',
      'State',
      'Due',
      'Due (end)',
      'Due (end)_2',
      'Crew',
      'Papers',
      'Ready',
      'Site',
      'Mail',
      'Phone',
      'Made',
      'Maker',
      'Touched',
      'Toucher',
      'Ticket',
      'Where',
      'Check',
      'Gizmo',
      'id_2',
      'created_time_2',
      '__proto__',
      'own4',
      'Code',
      'code',
    ],
  };
}

const relationTo = (target: string, database: string): JsonObject => ({
  data_source_id: target,
  database_id: database,
  type: 'single_property',
  single_property: {},
});

/**
 * Lists cut at 25. A page of rows has three calls for them: the two relations the vendor says are cut
 * (rows 1 and 2), then the first unsure one by row (the 27 people of row 3). The text of row 4 and the
 * 25 people of row 5 stay as the row had them.
 */
function crews(): FakeTable {
  const made = (n: number) => minute(800 + n);
  const link = (count: number) => many(count, berthLogRow);
  const people = (count: number) => many(count, personId);
  const mentions = many(40, String).map((_, i) => pageMention(i + 1));
  const shown = (count: number) => many(count, (n) => `M${n};`).join('');
  const row = (
    n: number,
    values: Record<string, Json>,
    cells: Record<string, Cell>,
    edited = made(n),
  ): FakeNotionRow => ({
    id: crewRow(n),
    created: made(n),
    edited,
    values: { Name: richText(`Crew ${n}`), ...values },
    cells: {
      ...ownCells(crewRow(n), made(n), edited),
      Name: `Crew ${n}`,
      Crew: null,
      Story: null,
      Links: null,
      ...cells,
    },
  });
  return {
    id: CREWS,
    databaseId: notionId('database/crews'),
    name: 'Crews',
    // Search does not name it: only its pages show that it is there.
    unsearched: true,
    columns: [
      { name: 'Name', id: 'title', type: 'title' },
      {
        name: 'Links',
        id: 'lnk1',
        type: 'relation',
        config: relationTo(BERTH_LOG, BERTH_LOG_DATABASE),
      },
      { name: 'Crew', id: 'crw1', type: 'people' },
      { name: 'Story', id: 'sto1', type: 'rich_text' },
    ],
    rows: [
      row(1, { Links: links(link(26)) }, { Links: link(26).join('|') }, BEFORE),
      row(2, { Links: links(link(60)) }, { Links: link(60).join('|') }),
      row(3, { Crew: people(27).map(person) }, { Crew: people(27).join('|') }),
      // Stays cut (may_be_cut in Story).
      row(4, { Story: mentions }, { Story: shown(25) }),
      // Exactly 25, which cannot be told from more (may_be_cut in Crew).
      row(5, { Crew: people(25).map(person) }, { Crew: people(25).join('|') }),
      // 25 links with `has_more: false` are all.
      row(6, { Links: links(link(25)) }, { Links: link(25).join('|') }, AT_MINUTE),
      ...[7, 8, 9].map((n) => ({
        id: crewRow(n),
        created: made(n),
        ...(n === 7 && { edited: AFTER }),
        values: { Name: richText(`Crew ${n}`), Crew: [userOf(personId(n))] },
      })),
    ],
    since: { at: SINCE_AT, ids: [crewRow(6), crewRow(7)] },
    sourceColumns: [...OWN_COLUMNS, 'Name', 'Crew', 'Story', 'Links'],
  };
}

const formula = (type: string, value: Json): Json => ({ type, [type]: value });
const rollup = (fn: string, type: string, value: Json): Json => ({
  function: fn,
  type,
  [type]: value,
});
const overColumn = (relation: string, fn: string): JsonObject => ({
  relation_property_id: relation,
  function: fn,
});

/** Formulas, rollups and relations, one of them to a table that is not shared. */
function tallies(): FakeTable {
  const made = (n: number) => minute(900 + n);
  const numbers = (count: number): JsonObject[] =>
    many(count, String).map((_, i) => ({ type: 'number', number: i + 1 }));
  const words = (count: number) => many(count, (n) => `w${n}`);
  const asRow = (word: string) => ({ type: 'rich_text', rich_text: richText(word) });
  const relationItems = (count: number): JsonObject[] =>
    many(count, berthLogRow).map((id) => ({ type: 'relation', relation: { id } }));
  const empty = (n: number, edited = made(n)): Record<string, Cell> => ({
    ...ownCells(tallyRow(n), made(n), edited),
    Name: `Tally ${n}`,
    Word: null,
    Number: null,
    Flag: null,
    Day: null,
    Odd: null,
    'Pay sum': null,
    Depths: null,
    Notes: null,
    Total: null,
    Seen: null,
    Berths: null,
  });
  const name = (n: number) => ({ Name: richText(`Tally ${n}`) });
  return {
    id: TALLIES,
    databaseId: notionId('database/tallies'),
    name: 'Tallies',
    columns: [
      { name: 'Name', id: 'title', type: 'title' },
      { name: 'Berths', id: 'rel1', type: 'relation', config: relationTo(BERTHS, BERTHS_DATABASE) },
      {
        name: 'Pay',
        id: 'rel2',
        type: 'relation',
        config: relationTo(SALARIES, PROJECTS_DATABASE),
      },
      { name: 'Word', id: 'fs1', type: 'formula', config: { expression: '' } },
      { name: 'Number', id: 'fn1', type: 'formula', config: { expression: '' } },
      { name: 'Flag', id: 'fb1', type: 'formula', config: { expression: '' } },
      { name: 'Day', id: 'fd1', type: 'formula', config: { expression: '' } },
      { name: 'Odd', id: 'fu1', type: 'formula', config: { expression: '' } },
      { name: 'Pay sum', id: 'rp1', type: 'rollup', config: overColumn('rel2', 'sum') },
      { name: 'Depths', id: 'rn1', type: 'rollup', config: overColumn('rel1', 'show_original') },
      { name: 'Notes', id: 'rt1', type: 'rollup', config: overColumn('rel1', 'show_original') },
      { name: 'Total', id: 'rc1', type: 'rollup', config: overColumn('rel1', 'count') },
      { name: 'Seen', id: 'ru1', type: 'rollup', config: overColumn('rel1', 'show_unique') },
    ],
    rows: [
      {
        // Odd: a result the vendor does not give (value_not_read).
        id: tallyRow(1),
        created: made(1),
        edited: BEFORE,
        values: {
          ...name(1),
          Word: formula('string', 'aft | fore 🚢'),
          Number: formula('number', 4.5),
          Flag: formula('boolean', true),
          Day: formula('date', { start: '2026-05-01', end: '2026-05-02', time_zone: null }),
          Odd: formula('unsupported', {}),
          Berths: links([berthRow(1), berthRow(2)]),
        },
        cells: {
          ...empty(1, BEFORE),
          Word: 'aft | fore 🚢',
          Number: '4.5',
          Flag: 'true',
          Day: '2026-05-01/2026-05-02',
          Berths: `${berthRow(1)}|${berthRow(2)}`,
        },
      },
      {
        // 25 entries in the row, 30 on the property endpoint: numbers are filled, texts stay cut
        // (may_be_cut in Notes).
        id: tallyRow(2),
        created: made(2),
        values: {
          ...name(2),
          Depths: rollup('show_original', 'array', numbers(25)),
          Notes: rollup('show_original', 'array', words(25).map(asRow)),
        },
        items: {
          Depths: numbers(30),
          Notes: words(30).map((word) => ({
            type: 'rich_text',
            rich_text: richText(word)[0] as Json,
          })),
        },
        cells: {
          ...empty(2),
          Depths: many(30, String).join('|'),
          Notes: words(25).join('|'),
        },
      },
      {
        // Seen: unsupported, with items that are not its values (value_not_read). Pay sum: over the
        // relation that is left out (value_not_read).
        id: tallyRow(3),
        created: made(3),
        values: {
          ...name(3),
          'Pay sum': rollup('sum', 'incomplete', {}),
          Total: rollup('count', 'number', 101),
          Seen: rollup('show_unique', 'unsupported', {}),
        },
        items: { Total: relationItems(101), Seen: relationItems(3) },
        cells: { ...empty(3), Total: '101' },
      },
      {
        id: tallyRow(4),
        created: made(4),
        edited: AT_MINUTE,
        values: name(4),
        cells: empty(4, AT_MINUTE),
      },
      ...[5, 6].map((n) => ({
        id: tallyRow(n),
        created: made(n),
        ...(n === 5 && { edited: AFTER }),
        values: { ...name(n), Number: formula('number', n) },
      })),
    ],
    since: { at: SINCE_AT, ids: [tallyRow(4), tallyRow(5)] },
    // The relation to a table that is not shared is not there; the other stands last.
    sourceColumns: [
      ...OWN_COLUMNS,
      'Name',
      'Word',
      'Number',
      'Flag',
      'Day',
      'Odd',
      'Pay sum',
      'Depths',
      'Notes',
      'Total',
      'Seen',
      'Berths',
    ],
  };
}

/** A small table: a title and one more column; row 1 is named, the others are filler. */
function small(
  table: Pick<FakeTable, 'id' | 'databaseId' | 'name'> & Partial<FakeTable>,
  slug: string,
  column: FakeColumn & { value: (n: number) => Json; cell: Cell },
  titleId = 'title',
  archivedRow = 0,
): FakeTable {
  const made = (n: number) => minute(1000 + n);
  const times: Record<number, string> = { 1: BEFORE, 2: AT_MINUTE, 3: AFTER };
  const rows = [1, 2, 3].map((n) => {
    const id = oddRow(slug, n);
    const edited = times[n] as string;
    const archived = n === archivedRow;
    const named = n === 1 || archived;
    return {
      id,
      created: made(n),
      edited,
      ...(archived && { archived }),
      values: { Name: richText(`${slug} ${n}`), [column.name]: column.value(n) },
      ...(named && {
        cells: {
          ...ownCells(id, made(n), edited, archived),
          Name: `${slug} ${n}`,
          [column.name]: n === 1 ? column.cell : String(column.value(n)),
        },
      }),
    };
  });
  const { value: _value, cell: _cell, ...schema } = column;
  return {
    ...table,
    columns: [{ name: 'Name', id: titleId, type: 'title' }, schema],
    rows,
    since: { at: SINCE_AT, ids: [oddRow(slug, 2), oddRow(slug, 3)] },
  };
}

const flag = {
  name: 'Done',
  id: 'don1',
  type: 'checkbox',
  value: (n: number) => n > 1,
  cell: 'false',
};
const figure = (name: string) => ({
  name,
  id: 'fig1',
  type: 'number',
  config: { format: 'number' },
  value: (n: number) => n * 10,
  cell: '10',
});

const PROJECTS = { databaseId: PROJECTS_DATABASE };

function oddTables(): FakeTable[] {
  return [
    gear(),
    crews(),
    tallies(),
    small({ id: JOBS, ...PROJECTS, name: 'Jobs' }, 'jobs', flag),
    // Its second row is archived.
    small({ id: OLD_JOBS, ...PROJECTS, name: 'Jobs' }, 'old-jobs', figure('Size'), 'title', 2),
    small({ id: UNNAMED, ...PROJECTS, name: '' }, 'unnamed', figure('Size')),
    // Listed in Projects but not readable, and the target of the hidden relation.
    small({ id: SALARIES, ...PROJECTS, name: 'Salaries', readable: false }, 'salaries', flag),
    // Synced: its database is a 404, and its title has another id.
    small(
      {
        id: MIRROR,
        databaseId: MIRROR_DATABASE,
        name: 'Mirror',
        parent: {
          type: 'data_source_id',
          data_source_id: notionId('source/elsewhere'),
          database_id: MIRROR_DATABASE,
        },
        external: true,
      },
      'mirror',
      figure('Stage'),
      'sy%3Ant',
    ),
    small(
      {
        id: LOOSE,
        databaseId: notionId('database/loose'),
        name: 'Loose sheet',
        parent: { type: 'page_id', page_id: notionId('page/holding') },
      },
      'loose',
      flag,
    ),
  ];
}

const ODD_DATABASES: readonly FakeDatabase[] = [
  { id: PROJECTS_DATABASE, title: 'Projects' },
  { id: MIRROR_DATABASE, title: 'Mirror', shared: false },
  { id: notionId('database/gear'), title: 'Gear' },
  { id: notionId('database/crews'), title: 'Crews' },
  { id: notionId('database/tallies'), title: 'Tallies' },
];

/** Three pages that are in no table. */
const LOOSE_PARENTS: readonly JsonObject[] = [
  { type: 'workspace', workspace: true },
  { type: 'page_id', page_id: notionId('page/holding') },
  { type: 'block_id', block_id: notionId('block/holding') },
];
const LOOSE_PAGES: readonly JsonObject[] = LOOSE_PARENTS.map((parent, i) => ({
  object: 'page',
  id: notionId(`loose-page/${i}`),
  created_time: minute(i),
  last_edited_time: minute(i),
  in_trash: false,
  is_archived: false,
  url: urlOf(notionId(`loose-page/${i}`)),
  parent,
  properties: { title: { id: 'title', type: 'title', title: richText(`Handbook ${i}`) } },
}));

/** The sums over the pages of rows of a complete read; each comment says which rows make it. */
const ROW_NOTICES: readonly SourceNotice[] = [
  // Gear row 4: a type nobody knows.
  { code: 'value_not_read', object: GEAR, column: 'Gizmo', count: 1 },
  // Gear row 5: a place of coordinates only.
  { code: 'value_not_read', object: GEAR, column: 'Where', count: 1 },
  // Gear row 6: a time without offset and zone.
  { code: 'date_not_read', object: GEAR, column: 'Due', count: 1 },
  // Gear row 7: a file named by its address.
  { code: 'value_not_read', object: GEAR, column: 'Papers', count: 1 },
  // Gear row 8: two groups.
  { code: 'person_is_group', object: GEAR, column: 'Crew', count: 2 },
  // Crews row 4: 25 mentions, and no call left.
  { code: 'may_be_cut', object: CREWS, column: 'Story', count: 1 },
  // Crews row 5: 25 people, and no call left.
  { code: 'may_be_cut', object: CREWS, column: 'Crew', count: 1 },
  // Tallies row 1: an unsupported formula.
  { code: 'value_not_read', object: TALLIES, column: 'Odd', count: 1 },
  // Tallies row 2: a rollup of texts, whose pieces cannot be put together.
  { code: 'may_be_cut', object: TALLIES, column: 'Notes', count: 1 },
  // Tallies row 3: an incomplete and an unsupported rollup.
  { code: 'value_not_read', object: TALLIES, column: 'Pay sum', count: 1 },
  { code: 'value_not_read', object: TALLIES, column: 'Seen', count: 1 },
];

/** The notices of the lists, for the tests of the lists; the kit counts only those of `read`. */
export const listNotices: Record<'objects' | 'fields' | 'users', readonly SourceNotice[]> = {
  objects: [
    // Mirror (its database is a 404) and Loose sheet (its parent is a page).
    { code: 'table_parent_hidden', count: 2 },
    // Salaries.
    { code: 'table_not_readable', count: 1 },
    { code: 'pages_outside', count: 3 },
    // Crews, which only its pages show.
    { code: 'list_may_be_short', count: 1 },
  ],
  fields: [
    { code: 'currency_not_sure', object: GEAR, column: 'Dollars', count: 1 },
    { code: 'currency_not_sure', object: GEAR, column: 'Kronor', count: 1 },
    { code: 'currency_not_sure', object: GEAR, column: 'Coins', count: 1 },
    // Five formulas and five rollups.
    { code: 'computed_columns', object: TALLIES, count: 10 },
    // Pay sum, whose relation is left out.
    { code: 'relation_hidden', object: TALLIES, count: 1 },
  ],
  users: [{ code: 'bots_left_out', count: 1 }],
};

// ---------- the wide table ----------

export const WIDE = notionId('source/wide');
export const wideRow = (n: number): string => notionId(`wide/${n}`);
export const WIDE_DATABASE: FakeDatabase = { id: notionId('database/wide'), title: 'Wide' };

/**
 * 130 properties, so two groups of columns, and 20 rows, 12 of them in one minute. By option only:
 * `makeNotionFake({ tables: [wideTable()], databases: [WIDE_DATABASE] })`.
 */
export function wideTable(): FakeTable {
  const names = many(129, (n) => `Field ${n}`);
  const made = (n: number) => minute(1100 + (n <= 4 ? n : n <= 16 ? 5 : n - 11));
  const rows = many(20, String).map((_, i) => {
    const n = i + 1;
    const edited = n === 2 ? BEFORE : n === 3 ? AT_MINUTE : made(n);
    return {
      id: wideRow(n),
      created: made(n),
      edited,
      values: {
        Name: richText(`Wide ${n}`),
        ...Object.fromEntries(names.map((name, c) => [name, n * 1000 + c + 1])),
      },
      ...(n === 1 && {
        cells: {
          ...ownCells(wideRow(1), made(1)),
          Name: 'Wide 1',
          'Field 1': '1001',
          'Field 99': '1099',
          'Field 100': '1100',
          'Field 129': '1129',
        },
      }),
    };
  });
  return {
    id: WIDE,
    databaseId: WIDE_DATABASE.id,
    name: 'Wide',
    columns: [
      { name: 'Name', id: 'title', type: 'title' },
      ...names.map((name, c) => ({
        name,
        id: `w${c + 1}`,
        type: 'number',
        config: { format: 'number' },
      })),
    ],
    rows,
    since: { at: SINCE_AT, ids: [wideRow(3)] },
  };
}

// ---------- answers ----------

/** A reply that answers; a `TestReply` can also hang. */
type Answered = Extract<TestReply, { status: number }>;

const json = (status: number, body: JsonObject): Answered => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body),
});

const error = (status: number, code: string, message: string, more?: JsonObject): Answered =>
  json(status, {
    object: 'error',
    status,
    code,
    message,
    request_id: notionId(`request/${code}`),
    ...(more && { additional_data: more }),
  });

/** A refusal thrown from anywhere in the protocol. */
class Refusal {
  readonly reply: TestReply;
  constructor(status: number, code: string, message: string, more?: JsonObject) {
    this.reply = error(status, code, message, more);
  }
}
const invalid = (message: string): never => {
  throw new Refusal(400, 'validation_error', message);
};
const notFound = (message: string): never => {
  throw new Refusal(404, 'object_not_found', message);
};

// ---------- what a body may hold ----------

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** An object with no member but these. */
function only(value: unknown, names: readonly string[], what: string): JsonObject {
  if (!isObject(value)) return invalid(`${what} should be an object`);
  const other = Object.keys(value).find((name) => !names.includes(name));
  return other === undefined ? value : invalid(`${what}.${other} should be not present`);
}

function oneOf(value: unknown, allowed: readonly string[], what: string): string {
  if (typeof value === 'string' && allowed.includes(value)) return value;
  return invalid(`${what} should be one of ${allowed.join(', ')}`);
}

const STAMPS = ['created_time', 'last_edited_time'] as const;
type Stamp = (typeof STAMPS)[number];
const OPERATORS = ['equals', 'before', 'after', 'on_or_before', 'on_or_after'] as const;
const DIRECTIONS = ['ascending', 'descending'] as const;
const ISO = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/;

/** An ISO time in milliseconds; without a zone it is UTC. */
function millis(value: unknown): number {
  if (typeof value !== 'string' || !ISO.test(value)) return invalid('a time should be ISO 8601');
  const zoned = !value.includes('T') || /(Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}Z`;
  const at = Date.parse(zoned);
  return Number.isNaN(at) ? invalid('a time should be ISO 8601') : at;
}

type Times = Record<Stamp, number>;
type Filter = (row: Times) => boolean;

/** A filter on the two times, compound to two levels. */
function filterOf(value: unknown, depth = 0): Filter {
  if (isObject(value) && ('and' in value || 'or' in value)) {
    const word = 'and' in value ? 'and' : 'or';
    const list = only(value, [word], 'filter')[word];
    if (!Array.isArray(list)) return invalid(`filter.${word} should be an array`);
    if (list.length === 0) return invalid(`filter.${word} should not be empty`);
    if (depth >= 2) return invalid('filters nest two levels deep at most');
    const parts = list.map((part) => filterOf(part, depth + 1));
    return word === 'and'
      ? (row) => parts.every((part) => part(row))
      : (row) => parts.some((part) => part(row));
  }
  if (!isObject(value)) return invalid('filter should be an object');
  const stamp = oneOf(value.timestamp, STAMPS, 'filter.timestamp') as Stamp;
  const condition = only(only(value, ['timestamp', stamp], 'filter')[stamp], OPERATORS, stamp);
  const [first, ...more] = Object.entries(condition);
  if (first === undefined || more.length > 0) return invalid(`${stamp} takes one operator`);
  const [operator, given] = first;
  const at = millis(given);
  const test: Record<string, (time: number) => boolean> = {
    equals: (time) => time === at,
    before: (time) => time < at,
    after: (time) => time > at,
    on_or_before: (time) => time <= at,
    on_or_after: (time) => time >= at,
  };
  return (row) => (test[operator] as (time: number) => boolean)(row[stamp]);
}

function pageSize(value: unknown): number {
  if (value === undefined) return 100;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100) {
    return value;
  }
  return invalid('page_size should be an integer from 1 to 100');
}

function cursorOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && value !== '') return value;
  return invalid('start_cursor should be a string');
}

interface Query {
  sorts: { stamp: Stamp; down: boolean }[];
  filter: Filter;
  cursor: string | undefined;
  size: number;
  archive: string;
  result: string | undefined;
}

function queryBody(body: unknown): Query {
  const names = ['sorts', 'filter', 'start_cursor', 'page_size', 'archive_status', 'result_type'];
  const given = only(body, names, 'body');
  const sorts = given.sorts === undefined ? [] : given.sorts;
  if (!Array.isArray(sorts)) return invalid('sorts should be an array');
  return {
    sorts: sorts.map((sort) => {
      const one = only(sort, ['timestamp', 'direction'], 'sorts');
      const stamp = oneOf(one.timestamp, STAMPS, 'sorts.timestamp') as Stamp;
      return { stamp, down: oneOf(one.direction, DIRECTIONS, 'direction') === 'descending' };
    }),
    filter: given.filter === undefined ? () => true : filterOf(given.filter),
    cursor: cursorOf(given.start_cursor),
    size: pageSize(given.page_size),
    archive:
      given.archive_status === undefined
        ? 'active'
        : oneOf(given.archive_status, ['active', 'archived', 'all'], 'archive_status'),
    result:
      given.result_type === undefined
        ? undefined
        : oneOf(given.result_type, ['page', 'data_source'], 'result_type'),
  };
}

interface Search {
  query: string;
  byTime: { down: boolean } | null;
  object: string | null;
  trashed: boolean;
  cursor: string | undefined;
  size: number;
}

function searchBody(body: unknown): Search {
  const given = only(body, ['query', 'sort', 'filter', 'start_cursor', 'page_size'], 'body');
  if (given.query !== undefined && typeof given.query !== 'string') {
    return invalid('query should be a string');
  }
  let byTime: Search['byTime'] = null;
  if (given.sort !== undefined) {
    const sort = only(given.sort, ['timestamp', 'direction', 'property'], 'sort');
    if ('property' in sort) {
      only(sort, ['property'], 'sort');
      oneOf(sort.property, ['relevance'], 'sort.property');
    } else {
      oneOf(sort.timestamp, ['last_edited_time'], 'sort.timestamp');
      byTime = { down: oneOf(sort.direction, DIRECTIONS, 'sort.direction') === 'descending' };
    }
  }
  let object: string | null = null;
  let trashed = false;
  if (given.filter !== undefined) {
    const filter = only(given.filter, ['property', 'value', 'in_trash'], 'filter');
    if (filter.in_trash !== undefined && typeof filter.in_trash !== 'boolean') {
      return invalid('filter.in_trash should be a boolean');
    }
    trashed = filter.in_trash === true;
    if (filter.property !== undefined || filter.value !== undefined) {
      oneOf(filter.property, ['object'], 'filter.property');
      object = oneOf(filter.value, ['page', 'data_source'], 'filter.value');
    } else if (filter.in_trash === undefined) return invalid('filter is empty');
  }
  const cursor = cursorOf(given.start_cursor);
  return {
    query: typeof given.query === 'string' ? given.query : '',
    byTime,
    object,
    trashed,
    cursor,
    size: pageSize(given.page_size),
  };
}

const parsed = (text: string): { ok: true; value: Json } | { ok: false } => {
  try {
    return { ok: true, value: JSON.parse(text) as Json };
  } catch {
    return { ok: false };
  }
};

const allows =
  (read: (body: unknown) => unknown) =>
  (text: string): boolean => {
    const body = parsed(text);
    if (!body.ok) return false;
    try {
      read(body.value);
      return true;
    } catch (thrown) {
      if (thrown instanceof Refusal) return false;
      throw thrown;
    }
  };

// ---------- pages of a list ----------

/** A place in an order: compared part by part. */
type Key = readonly (number | string)[];
const compareKeys = (a: Key, b: Key): number => {
  for (let i = 0; i < a.length; i += 1) {
    const [left, right] = [a[i] as number | string, b[i] as number | string];
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
};

interface Entry<T> {
  key: Key;
  value: T;
}

// ---------- the vendor ----------

const EMPTY_LISTS = ['title', 'rich_text', 'multi_select', 'people', 'relation', 'files'];
const userOf = (id: string): JsonObject => ({ object: 'user', id });
const author = userOf(notionId('user/1'));

/** The value of a column that a row leaves out, in the vendor's empty form of its type. */
const emptyOf = (type: string, row: { created: string; edited: string }): Json => {
  if (EMPTY_LISTS.includes(type)) return [];
  if (type === 'checkbox') return false;
  if (type === 'rollup') return { type: 'array', array: [], function: 'show_original' };
  if (type === 'formula') return { type: 'number', number: null };
  if (type === 'button') return {};
  if (type === 'unique_id') return { prefix: null, number: null };
  if (type === 'created_by' || type === 'last_edited_by') return author;
  if (type === 'created_time') return row.created;
  if (type === 'last_edited_time') return row.edited;
  return null;
};

/**
 * A calculated rollup lists relation items on the property endpoint, which only the row's `items`
 * can give.
 */
function needsItems(column: FakeColumn, value: Json | undefined, given: boolean): void {
  if (column.type !== 'rollup' || given || !isObject(value)) return;
  if (value.type !== 'number' && value.type !== 'date') return;
  throw new Error(`fake notion: the calculated rollup ${column.name} has no items`);
}

function checkRow(columns: readonly FakeColumn[], row: FakeNotionRow): void {
  for (const column of columns) {
    needsItems(column, row.values?.[column.name], row.items?.[column.name] !== undefined);
  }
}

/** The member of the schema of a column that was just given this type; left out: `{}`. */
const NEW_CONFIG: Record<string, JsonObject> = {
  select: { options: [] },
  multi_select: { options: [] },
  status: { default_option: null, options: [], groups: [] },
  number: { format: 'number' },
  unique_id: { prefix: null },
  formula: { expression: '' },
};

const LISTED = ['title', 'rich_text', 'people', 'relation', 'rollup'];

interface Row {
  id: string;
  created: string;
  edited: string;
  archived: boolean;
  trashed: boolean;
  /** By column id. */
  values: Map<string, Json>;
  items: Map<string, readonly JsonObject[]>;
}
interface Table {
  def: FakeTable;
  shared: boolean;
  trashed: boolean;
  edited: string;
  columns: FakeColumn[];
  deleted: FakeColumn[];
  rows: Row[];
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return invalid('a property id is not readable');
  }
}

function notionWorld(
  data: Required<Pick<NotionOptions, 'tables' | 'databases' | 'users' | 'pages'>>,
  initial: NotionSettings,
  log: Logged[],
): NotionWorld {
  const settings = { ...initial };
  const users = data.users.map((user, at) => ({ ...user, at }));
  const databases = [...data.databases];
  const tableFrom = (def: FakeTable): Table => ({
    def: { ...def },
    shared: def.shared !== false,
    trashed: false,
    edited: minute(0),
    columns: structuredClone([...def.columns]),
    deleted: [],
    rows: [],
  });
  const tables: Table[] = data.tables.map(tableFrom);
  const cursors = new Map<string, { scope: string; key: Key; nth: number; from: number }>();
  /** By cursor of a query: whether its ties go by the property list, whatever is set later. */
  const tied = new Map<string, boolean>();
  let generation = 0;
  let made = 0;
  let requests = 0;

  const tableOf = (key: string): Table => {
    const table = tables.find((t) => t.def.id === key);
    if (table === undefined) throw new Error(`fake notion: no table ${key}`);
    return table;
  };
  const columnOf = (table: Table, name: string): FakeColumn => {
    const column = table.columns.find((c) => c.name === name);
    if (column === undefined) throw new Error(`fake notion: no column ${name}`);
    return column;
  };
  const rowFrom = (table: Table, row: FakeNotionRow): Row => ({
    id: row.id,
    created: row.created,
    edited: row.edited ?? row.created,
    archived: row.archived === true,
    trashed: row.trashed === true,
    values: new Map(
      Object.entries(row.values ?? {}).map(([name, value]) => [columnOf(table, name).id, value]),
    ),
    items: new Map(
      Object.entries(row.items ?? {}).map(([name, list]) => [columnOf(table, name).id, list]),
    ),
  });
  for (const table of tables) table.rows = table.def.rows.map((row) => rowFrom(table, row));

  // ----- cursors -----

  /** A page of `entries` behind the cursor; the cursor belongs to `scope`. */
  function paginate<T>(
    entries: Entry<T>[],
    scope: string,
    cursor: string | undefined,
    size: number,
  ): { results: T[]; next: string | null } {
    const order = [...entries].sort((a, b) => compareKeys(a.key, b.key));
    let from = 0;
    /** Which page of its chain this is, from 0, and the place the chain has reached. */
    let nth = 0;
    let reached: Key | undefined;
    if (cursor !== undefined) {
      const place = cursors.get(cursor);
      if (place === undefined || place.scope !== scope) {
        return invalid('The start_cursor provided is invalid');
      }
      const behind = order.findIndex((entry) => compareKeys(entry.key, place.key) > 0);
      from = behind < 0 ? order.length : behind;
      if (settings.byPosition) from = Math.min(place.from, order.length);
      nth = place.nth;
      reached = place.key;
    }
    let take = size;
    if (settings.shortPages) {
      // Fewer than asked whenever two or more could be given, and none on the second page.
      const most = Math.max(1, Math.min(size, order.length - from) - 1);
      const seed = Number.parseInt(hash(`short/${scope}/${nth}`).slice(0, 8), 16);
      take = nth === 1 ? 0 : 1 + (seed % most);
    }
    const page = order.slice(from, from + take);
    let next: string | null = null;
    const last = page.at(-1)?.key ?? reached;
    if (last !== undefined && from + take < order.length) {
      // A page without items moves on in the chain only, and its cursor is a new one all the same.
      const step = `${settings.shortPages ? `/${nth}` : ''}${settings.byPosition ? `@${from + take}` : ''}`;
      const seed = `${generation}/${scope}/${JSON.stringify(last)}${step}`;
      const short = `cur-${hash(seed).slice(0, 32)}`;
      next = settings.longCursors ? short.padEnd(2_048, 'x') : short;
      cursors.set(next, { scope, key: last, nth: nth + 1, from: from + take });
    }
    return { results: page.map((entry) => entry.value), next };
  }

  const list = (results: Json[], next: string | null, more: JsonObject): TestReply =>
    json(200, {
      object: 'list',
      results,
      next_cursor: next,
      has_more: next !== null,
      request_id: notionId('request/list'),
      ...more,
    });

  // ----- shapes -----

  const readable = (table: Table): boolean =>
    table.shared && !table.trashed && table.def.readable !== false;

  /** A relation to a table that cannot be read. */
  const hiddenRelation = (column: FakeColumn): boolean => {
    if (column.type !== 'relation') return false;
    const target = column.config?.data_source_id;
    return tables.some((t) => t.def.id === target && !readable(t));
  };
  /** A rollup over such a relation; the schema names the relation by id or by name. */
  const blindRollup = (table: Table, column: FakeColumn): boolean => {
    if (column.type !== 'rollup') return false;
    const { relation_property_id: id, relation_property_name: name } = column.config ?? {};
    const relation =
      table.columns.find((c) => c.id === id) ?? table.columns.find((c) => c.name === name);
    return relation !== undefined && hiddenRelation(relation);
  };
  /** The columns that are in the schema. */
  const visible = (table: Table) =>
    table.columns.filter(
      (column) => !hiddenRelation(column) && !(settings.hideRollups && blindRollup(table, column)),
    );

  /**
   * A text without its mentions of pages and people past the cut, or with them as `Untitled`; in
   * either case nothing in the row says so.
   */
  function withFewMentions(pieces: readonly JsonObject[]): JsonObject[] {
    let mentions = 0;
    return pieces.flatMap((piece) => {
      const kind = isObject(piece.mention) ? piece.mention.type : undefined;
      if (piece.type !== 'mention' || (kind !== 'page' && kind !== 'user')) return [piece];
      mentions += 1;
      if (mentions <= ROW_CUT) return [piece];
      if (settings.mentionsPastCut === 'left_out') return [];
      return [{ ...piece, plain_text: 'Untitled', annotations: ANNOTATIONS }];
    });
  }

  const capped = <T>(all: T[]): T[] => (settings.cutAtHundred ? all.slice(0, LIST_MOST) : all);

  const stored = (row: Row, column: FakeColumn): Json =>
    row.values.has(column.id) ? (row.values.get(column.id) as Json) : emptyOf(column.type, row);

  function valueIn(row: Row, column: FakeColumn): JsonObject {
    const value = stored(row, column);
    const head = { id: column.id, type: column.type };
    if (column.type === 'relation') {
      const all = value as Json[];
      return { ...head, relation: all.slice(0, ROW_CUT), has_more: all.length > ROW_CUT };
    }
    if (column.type === 'title' || column.type === 'rich_text') {
      return {
        ...head,
        [column.type]: capped(withFewMentions(value as JsonObject[])),
      };
    }
    if (column.type === 'people') return { ...head, people: (value as Json[]).slice(0, ROW_CUT) };
    if (Array.isArray(value)) return { ...head, [column.type]: capped(value) };
    if (column.type === 'rollup' && isObject(value) && Array.isArray(value.array)) {
      return { ...head, rollup: { ...value, array: capped(value.array) } };
    }
    return { ...head, [column.type]: value };
  }

  function pageObject(table: Table, row: Row, columns: readonly FakeColumn[]): JsonObject {
    return {
      object: 'page',
      id: row.id,
      created_time: row.created,
      last_edited_time: row.edited,
      in_trash: row.trashed,
      is_archived: row.archived,
      is_locked: false,
      url: urlOf(row.id),
      public_url: null,
      parent: {
        type: 'data_source_id',
        data_source_id: table.def.id,
        database_id: table.def.databaseId,
      },
      properties: {
        ...Object.fromEntries(columns.map((c) => [c.name, valueIn(row, c)])),
        ...(table.def.external && { _external_object_url: externalUrl(row.id) }),
      },
      icon: null,
      cover: null,
      created_by: author,
      last_edited_by: author,
    };
  }

  const databaseOf = (id: string): FakeDatabase | undefined =>
    databases.find((database) => database.id === id);

  /** A column's member of the schema, each option with the description the vendor gives it. */
  function configOf({ config = {} }: FakeColumn): JsonObject {
    const { options } = config;
    if (!Array.isArray(options)) return config;
    return {
      ...config,
      options: (options as JsonObject[]).map((option) => ({
        description: null,
        ...option,
      })),
    };
  }

  /** The data source, or for one of them, by option, the few members of a partial answer. */
  function dataSourceAnswer(table: Table): JsonObject {
    const whole = dataSource(table);
    if (!settings.partialResults || table !== tables.find(readable)) return whole;
    const { object, id, properties } = whole;
    return { object, id, properties } as JsonObject;
  }

  function dataSource(table: Table): JsonObject {
    const { def } = table;
    return {
      object: 'data_source',
      id: def.id,
      created_time: minute(0),
      last_edited_time: table.edited,
      title: richText(def.name),
      description: [],
      is_inline: false,
      database_type: null,
      properties: Object.fromEntries(
        [...visible(table), ...(settings.refusedId ? [REFUSED_COLUMN] : [])].map((c) => [
          c.name,
          {
            id: c.id,
            name: c.name,
            description: null,
            type: c.type,
            [c.type]: configOf(c),
          },
        ]),
      ),
      parent: def.parent ?? { type: 'database_id', database_id: def.databaseId },
      database_parent: databaseOf(def.databaseId)?.parent ?? { type: 'workspace', workspace: true },
      in_trash: table.trashed,
      url: urlOf(def.id),
      public_url: null,
      icon: null,
      cover: null,
      created_by: author,
      last_edited_by: author,
    };
  }

  const shared = (id: string): Table => {
    const table = tables.find((t) => t.def.id === id && readable(t));
    return table ?? notFound('Could not find data_source. Is it shared with your integration?');
  };

  // ----- the endpoints -----

  function search(body: unknown): TestReply {
    const q = searchBody(body);
    const entries: Entry<() => JsonObject>[] = [];
    const add = (id: string, title: string, edited: string, make: () => JsonObject) => {
      if (!title.toLowerCase().includes(q.query.toLowerCase())) return;
      const at = Date.parse(edited);
      const key: Key = q.byTime
        ? [q.byTime.down ? -at : at, hash(`search/${id}`)]
        : [0, hash(`relevance/${id}`)];
      entries.push({ key, value: make });
    };
    for (const table of tables.filter(readable)) {
      if (q.object !== 'page' && !q.trashed && !table.def.unsearched) {
        add(table.def.id, table.def.name, table.edited, () => dataSourceAnswer(table));
      }
      if (q.object === 'data_source') continue;
      const title = table.columns.filter((c) => c.type === 'title');
      for (const row of table.rows.filter((r) => r.trashed === q.trashed)) {
        const pieces = title.flatMap((c) => (row.values.get(c.id) ?? []) as JsonObject[]);
        const text = pieces.map((piece) => piece.plain_text).join('');
        add(row.id, text, row.edited, () => pageObject(table, row, title));
      }
    }
    if (q.object !== 'data_source' && !q.trashed) {
      for (const page of data.pages) {
        add(String(page.id), '', String(page.last_edited_time), () => page);
      }
    }
    const scope = JSON.stringify(['search', q.query, q.byTime, q.object, q.trashed]);
    // Room for the repeated one, so that the page is not over the size asked.
    const before =
      settings.repeatedSource && q.object === 'data_source' && q.size > 1
        ? cursors.get(q.cursor ?? '')
        : undefined;
    const again =
      before &&
      [...entries]
        .sort((a, b) => compareKeys(a.key, b.key))
        .findLast((entry) => compareKeys(entry.key, before.key) <= 0);
    const size = again ? q.size - 1 : q.size;
    const { results, next } = paginate(entries, scope, q.cursor, size);
    if (again) results.unshift(again.value);
    return list(
      results.map((make) => make()),
      next,
      { type: 'page_or_data_source', page_or_data_source: {} },
    );
  }

  async function query(table: Table, named: string[], body: unknown): Promise<TestReply> {
    const q = queryBody(body);
    if (named.length > MOST_NAMED) return invalid('filter_properties names too many properties');
    const chosen = new Set<FakeColumn>();
    const known = visible(table);
    for (const raw of named) {
      const name = decoded(raw);
      const byId = ({ id }: FakeColumn) =>
        (settings.idEncoding !== 'twice' && decoded(id) === name) ||
        (settings.idEncoding !== 'once' && id === name);
      const byName = (c: FakeColumn) => c.name === name;
      // An id goes before a name: a column may be called as another one's id.
      const column = known.find(byId) ?? known.find(byName);
      if (column !== undefined) chosen.add(column);
      else if (
        !(settings.deletedNamed === 'left_out' && table.deleted.some((c) => byId(c) || byName(c)))
      ) {
        return invalid(`Could not find property with name or id: ${name}`);
      }
    }
    const columns =
      named.length === 0
        ? table.columns.filter((c) => c.type === 'title')
        : known.filter((c) => chosen.has(c));
    if (settings.unavailableOver !== null && q.size > settings.unavailableOver) {
      throw new Refusal(503, 'service_unavailable', 'The query took too long', {
        retry_guidance: ['Use exponential backoff with jitter', 'Reduce page_size'],
      });
    }
    if (settings.msPerRow > 0) {
      await new Promise((resolve) => setTimeout(resolve, settings.msPerRow * q.size));
    }
    const byProperties = tied.get(q.cursor ?? '') ?? settings.tiesByProperties;
    const tie = byProperties ? `${named.join('&')}/` : '';
    const entries: Entry<Row>[] = [];
    for (const row of table.rows) {
      if (row.trashed || q.result === 'data_source') continue;
      if (q.archive !== 'all' && row.archived !== (q.archive === 'archived')) continue;
      const times: Times = {
        created_time: Date.parse(row.created),
        last_edited_time: Date.parse(row.edited),
      };
      if (!q.filter(times)) continue;
      const order = q.sorts.map(({ stamp, down }) => (down ? -times[stamp] : times[stamp]));
      // Without a sort no order is promised.
      const own = q.sorts.length === 0 ? 'unsorted' : 'tie';
      entries.push({ key: [...order, hash(`${own}/${tie}${row.id}`)], value: row });
    }
    entries.sort((a, b) => compareKeys(a.key, b.key));
    const capped = entries.length > settings.queryLimit;
    const sent = body as JsonObject;
    const scope = JSON.stringify([
      table.def.id,
      sent.sorts ?? null,
      sent.filter ?? null,
      q.archive,
      q.result ?? null,
      named,
    ]);
    const kept = entries.slice(0, settings.queryLimit);
    // Room for the data source among them, so that the page is not over the size asked.
    const withSource = settings.sourceAmongRows && q.size > 1;
    const { results, next } = paginate(kept, scope, q.cursor, withSource ? q.size - 1 : q.size);
    if (next !== null) tied.set(next, byProperties);
    const incomplete = capped && !(settings.incompleteOnLastPage && next !== null);
    const status: JsonObject | null = incomplete
      ? { type: 'incomplete', incomplete_reason: 'query_result_limit_reached' }
      : settings.noStatusWhenComplete
        ? null
        : { type: 'complete' };
    const partial = settings.partialResults ? (table.rows[1] ?? table.rows[0]) : undefined;
    const answered = results.map((row): JsonObject => {
      if (row === partial) return { object: 'page', id: row.id };
      const { properties, ...page } = pageObject(table, row, columns);
      return {
        ...page,
        ...(row.id === settings.trashedRow && { in_trash: true }),
        ...(row.id !== settings.bareRow && { properties: properties as Json }),
      };
    });
    const first = results[0];
    if (withSource && first !== undefined) {
      // Of the time of the row before it, so that the order stays.
      const among = { ...dataSource(table), id: notionId('source/among') };
      answered.splice(1, 0, { ...among, created_time: first.created });
    }
    return list(answered, next, {
      type: 'page_or_data_source',
      page_or_data_source: {},
      ...(status && { request_status: status }),
    });
  }

  function property(
    pageId: string,
    segment: string,
    cursor: string | undefined,
    size: number,
  ): TestReply {
    const table = tables.find((t) => readable(t) && t.rows.some((r) => r.id === pageId));
    const row = table?.rows.find((r) => r.id === pageId);
    if (table === undefined || row === undefined) return notFound('Could not find page');
    const wanted = decoded(segment);
    const column = visible(table).find((c) => decoded(c.id) === wanted);
    if (column === undefined) return notFound('Could not find property');
    const { id, type } = column;
    if (settings.refuseRollups && blindRollup(table, column)) {
      return invalid('The rollup is over pages that cannot be read');
    }
    const value = stored(row, column);
    if (!LISTED.includes(type)) {
      if (cursor !== undefined) return invalid('this property is not paginated');
      const held = Array.isArray(value) ? capped(value) : value;
      return json(200, { object: 'property_item', id, type, [type]: held });
    }
    let items: JsonObject[];
    if (type === 'rollup') {
      const rollup = value as JsonObject;
      const own = row.items.get(id) ?? ((rollup.array ?? []) as JsonObject[]);
      items = own.map((item) => ({ object: 'property_item', id: column.itemId ?? id, ...item }));
    } else {
      items = (value as Json[]).map((one) => ({
        object: 'property_item',
        id,
        type,
        [type]: one,
      }));
    }
    const path = `/v1/pages/${pageId}/properties/${segment}`;
    const entries = items.map((item, at) => ({ key: [at], value: item }));
    const { results, next } = paginate(entries, path, cursor, size);
    let summary: Json = {};
    if (type === 'rollup') {
      const rollup = value as JsonObject;
      const kind = String(rollup.type);
      const fn = rollup.function ?? null;
      if (kind === 'array') summary = { type: 'array', array: [], function: fn };
      else if (kind !== 'unsupported' && next !== null) {
        summary = { type: 'incomplete', incomplete: {}, function: fn };
      } else summary = { ...rollup, function: fn };
    }
    const nextUrl =
      next === null ? null : `https://${HOST}${path}?page_size=${size}&start_cursor=${next}`;
    return list(results, next, {
      type: 'property_item',
      property_item: { id, type, next_url: nextUrl, [type]: summary },
    });
  }

  function userObject(user: FakeUser): JsonObject {
    const head = { object: 'user', id: user.id, name: user.name, avatar_url: null };
    if (user.type === 'bot') return { ...head, type: 'bot', bot: {} };
    return { ...head, type: 'person', person: user.email ? { email: user.email } : {} };
  }

  const me = (): TestReply =>
    json(200, {
      object: 'user',
      id: notionId('user/bot'),
      name: 'Reader',
      avatar_url: null,
      type: 'bot',
      bot: {
        owner: { type: 'workspace', workspace: true },
        workspace_id: WORKSPACE.id,
        workspace_name: WORKSPACE.name,
        workspace_limits: { max_file_upload_size_in_bytes: 5_242_880 },
      },
    });

  // ----- the request -----

  async function route(
    req: RecordedRequest,
    path: string,
    parameters: Record<string, string[]>,
  ): Promise<TestReply> {
    const names = (allowed: readonly string[]) => {
      for (const [name, given] of Object.entries(parameters)) {
        if (!allowed.includes(name)) invalid(`${name} is not a query parameter of this endpoint`);
        if (name !== 'filter_properties' && given.length > 1) invalid(`${name} is given twice`);
      }
    };
    const uuid = (text: string): string =>
      /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)
        ? text
        : invalid('the path holds no id');
    const post = (): Json => {
      if (req.method !== 'POST') return invalid(`${req.method} is not a method of this path`);
      if (!/^application\/json(;|$)/.test(req.headers['content-type'] ?? '')) {
        return invalid('the Content-Type of a body should be application/json');
      }
      const body = parsed(req.body);
      if (!body.ok) throw new Refusal(400, 'invalid_json', 'The body is not JSON');
      return body.value;
    };
    const get = () => {
      if (req.method !== 'GET') invalid(`${req.method} is not a method of this path`);
      if (req.body !== '') invalid('a GET has no body');
    };
    const paging = () => {
      names(['start_cursor', 'page_size']);
      const size = parameters.page_size?.[0];
      const cursor = parameters.start_cursor?.[0];
      return {
        size: pageSize(size === undefined || !/^\d+$/.test(size) ? size : Number(size)),
        cursor: cursorOf(cursor === undefined ? undefined : decoded(cursor)),
      };
    };

    if (path === '/v1/search') {
      const body = post();
      names([]);
      return search(body);
    }
    let found = /^\/v1\/data_sources\/([^/]+)\/query$/.exec(path);
    if (found) {
      const body = post();
      names(['filter_properties']);
      return query(shared(uuid(found[1] as string)), parameters.filter_properties ?? [], body);
    }
    found = /^\/v1\/databases\/([^/]+)$/.exec(path);
    if (found) {
      get();
      names([]);
      const id = uuid(found[1] as string);
      const database = databaseOf(id);
      // A source that cannot be read is listed all the same.
      const sources = tables.filter((t) => t.def.databaseId === id && t.shared && !t.trashed);
      if (database === undefined || database.shared === false || sources.length === 0) {
        return notFound('Could not find database');
      }
      return json(200, {
        object: 'database',
        id,
        title: richText(database.title),
        description: [],
        parent: database.parent ?? { type: 'workspace', workspace: true },
        is_inline: false,
        database_type: null,
        in_trash: false,
        is_locked: false,
        show_data_source_title: false,
        created_time: minute(0),
        last_edited_time: minute(0),
        data_sources: sources.slice(0, 100).map((t) => ({ id: t.def.id, name: t.def.name })),
        icon: null,
        cover: null,
        url: urlOf(id),
        public_url: null,
      });
    }
    found = /^\/v1\/data_sources\/([^/]+)$/.exec(path);
    if (found) {
      get();
      names([]);
      const id = uuid(found[1] as string);
      const trashed = tables.find((t) => t.def.id === id && t.shared && t.trashed);
      return json(200, trashed ? dataSource(trashed) : dataSourceAnswer(shared(id)));
    }
    found = /^\/v1\/pages\/([^/]+)\/properties\/([^/]+)$/.exec(path);
    if (found) {
      get();
      const { size, cursor } = paging();
      return property(uuid(found[1] as string), found[2] as string, cursor, size);
    }
    if (path === '/v1/users') {
      get();
      const { size, cursor } = paging();
      const entries = users.map((user) => ({ key: [user.at], value: userObject(user) }));
      const { results, next } = paginate(entries, path, cursor, size);
      return list(results, next, { type: 'user', user: {} });
    }
    if (path === '/v1/users/me') {
      get();
      names([]);
      return me();
    }
    return invalid(`Invalid request URL: ${path}`);
  }

  function tooMany({ status, retryAfter, reason }: Limited): TestReply {
    const slow = status === 429;
    const reply = error(
      status,
      slow ? 'rate_limited' : 'service_overload',
      slow ? 'You have been rate limited.' : 'Notion is overloaded.',
      {
        retry_after: String(retryAfter),
        ...(slow && {
          rate_limit_reason: reason ?? 'public_api_request_rate_limit',
        }),
      },
    );
    return {
      ...reply,
      headers: { ...reply.headers, 'retry-after': String(retryAfter) },
    };
  }

  async function answer(req: RecordedRequest, tokens: ReadonlySet<string>): Promise<TestReply> {
    const [path = '', ...rest] = req.url.split('?');
    const given: Record<string, string[]> = Object.create(null);
    for (const part of rest.join('?').split('&')) {
      if (part === '') continue;
      const [name = '', ...value] = part.split('=');
      given[name] ??= [];
      given[name]?.push(value.join('='));
    }
    const body = parsed(req.body);
    requests += 1;
    log.push({
      method: req.method,
      path,
      query: { ...given },
      body: req.body === '' ? null : body.ok ? body.value : req.body,
    });
    if (`https://${HOST}${req.url}`.length > settings.longestAddress) {
      return error(414, 'validation_error', 'The address is too long');
    }
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
    if (!tokens.has(bearer?.[1] ?? '')) {
      return error(401, 'unauthorized', 'API token is invalid.');
    }
    if (req.headers['notion-version'] !== VERSION) {
      return error(400, 'missing_version', `Notion-Version should be ${VERSION}`);
    }
    const limit = settings.limited.find((one) => one.at === requests);
    if (limit !== undefined) return tooMany(limit);
    try {
      return await route(req, path, given);
    } catch (thrown) {
      if (thrown instanceof Refusal) return thrown.reply;
      throw thrown;
    }
  }

  // ----- the switches -----

  const eachOption = (
    table: string,
    column: string,
    change: (options: JsonObject[], c: FakeColumn) => JsonObject[],
  ) => {
    const found = columnOf(tableOf(table), column);
    const options = (found.config?.options ?? []) as JsonObject[];
    found.config = { ...found.config, options: change(options, found) };
  };
  const drop = (table: Table, column: FakeColumn) => {
    table.columns = table.columns.filter((c) => c !== column);
    table.deleted.push(column);
    for (const row of table.rows) row.values.delete(column.id);
  };
  const add = (table: Table, name: string, type: string, config?: JsonObject): FakeColumn => {
    made += 1;
    const column = { name, id: `new%3A${made}`, type, ...(config && { config }) };
    table.columns.push(column);
    return column;
  };

  return {
    answer,
    set(change) {
      Object.assign(settings, change);
    },
    addField(object) {
      const table = tableOf(object);
      const column = add(table, `Added ${made + 1}`, 'rich_text');
      for (const row of table.rows) row.values.set(column.id, richText('new'));
    },
    deleteRow(name, id) {
      if (name === 'users') {
        const at = users.findIndex((user) => user.id === id);
        if (at >= 0) users.splice(at, 1);
        return;
      }
      const row = tableOf(name).rows.find((r) => r.id === id);
      if (row === undefined) throw new Error(`fake notion: no row ${id}`);
      row.trashed = true;
    },
    // The vendor gives no marks.
    change() {},
    expireMarks() {},
    expireCursors() {
      cursors.clear();
      generation += 1;
    },
    rename(table, column, to) {
      columnOf(tableOf(table), column).name = to;
    },
    swapNames(table, a, b) {
      const [first, second] = [columnOf(tableOf(table), a), columnOf(tableOf(table), b)];
      [first.name, second.name] = [b, a];
    },
    retype(table, column, type) {
      const found = columnOf(tableOf(table), column);
      found.type = type;
      found.config = structuredClone(NEW_CONFIG[type] ?? {});
      for (const row of tableOf(table).rows) row.values.delete(found.id);
    },
    deleteColumn(table, column) {
      drop(tableOf(table), columnOf(tableOf(table), column));
    },
    recreateColumn(table, column) {
      const found = columnOf(tableOf(table), column);
      drop(tableOf(table), found);
      add(tableOf(table), found.name, found.type, found.config);
    },
    createRow(table, row) {
      checkRow(tableOf(table).columns, row);
      tableOf(table).rows.push(rowFrom(tableOf(table), row));
    },
    editRow(table, id, changed, at) {
      const row = tableOf(table).rows.find((r) => r.id === id);
      if (row === undefined) throw new Error(`fake notion: no row ${id}`);
      row.edited = at;
      for (const [name, value] of Object.entries(changed)) {
        const column = columnOf(tableOf(table), name);
        needsItems(column, value, row.items.has(column.id));
        row.values.set(column.id, value);
      }
    },
    unshare(table) {
      tableOf(table).shared = false;
    },
    createTable(def, database) {
      if (database !== undefined) databases.push(database);
      for (const row of def.rows) checkRow(def.columns, row);
      const table = tableFrom(def);
      tables.push(table);
      table.rows = def.rows.map((row) => rowFrom(table, row));
    },
    moveTable(table, database) {
      const { parent: _left, ...def } = tableOf(table).def;
      tableOf(table).def = { ...def, databaseId: database };
    },
    renameTable(table, to) {
      tableOf(table).def.name = to;
    },
    editTable(table, at) {
      tableOf(table).edited = at;
    },
    trashTable(table) {
      tableOf(table).trashed = true;
    },
    addOption(table, column, option) {
      eachOption(table, column, (options) => {
        made += 1;
        return [...options, { id: `o${made}`, name: option, color: 'default' }];
      });
    },
    renameOption(table, column, from, to) {
      eachOption(table, column, (options, found) => {
        const renamed = (option: JsonObject) =>
          option.name === from ? { ...option, name: to } : option;
        for (const row of tableOf(table).rows) {
          const value = row.values.get(found.id);
          if (Array.isArray(value)) row.values.set(found.id, (value as JsonObject[]).map(renamed));
          else if (isObject(value)) row.values.set(found.id, renamed(value));
        }
        return options.map(renamed);
      });
    },
  };
}

// ---------- what the kit is told ----------

const titleName = (table: FakeTable): string =>
  table.columns.find((column) => column.type === 'title')?.name ?? '';

function objectOf(table: FakeTable): FakeObject {
  const rows: FakeRow[] = table.rows
    .filter((row) => row.trashed !== true)
    .map((row) => ({
      id: row.id,
      changedAt: row.edited ?? row.created,
      ...(row.cells && { cells: row.cells }),
    }));
  return {
    key: table.id,
    idField: 'page:id',
    changes: 'since',
    paging: 'cursor',
    columns: table.sourceColumns ?? [...OWN_COLUMNS, ...table.columns.map((c) => c.name)],
    rows,
    since: table.since,
    raw: { id: 'id', text: 'text', textColumn: titleName(table) },
  };
}

const QUERY_PATH = /^\/v1\/data_sources\/[^/]+\/query$/;

/** The paths of the GETs; the POSTs are in `posts`, and a GET there reads nothing. */
const UUID = '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const GETS = [
  `databases/${UUID}`,
  `data_sources/${UUID}`,
  `pages/${UUID}/properties/[^/]+`,
  'users',
  'users/me',
].map((path) => new RegExp(`^/v1/${path}$`));

/** A page as the kit changes it: `id` and the title's `text` at the top. */
function edited(page: JsonObject, change: (row: JsonObject) => JsonObject): JsonObject {
  const properties = (page.properties ?? {}) as Record<string, JsonObject>;
  const title = Object.entries(properties).find(([, value]) => value.type === 'title');
  const pieces = (title?.[1].title ?? []) as JsonObject[];
  const text = pieces.map((piece) => piece.plain_text).join('');
  const flat = change({ id: page.id as Json, text });
  const out: JsonObject = { ...page, id: flat.id as Json };
  if (!('id' in flat)) delete out.id;
  if (title !== undefined && flat.text !== text) {
    const [name, value] = title;
    out.properties = {
      ...properties,
      [name]: { ...value, title: richText(flat.text as string) },
    };
  }
  return out;
}

export function makeNotionFake(options: NotionOptions = {}): NotionFake {
  const {
    tables = [berthLog(), berths()],
    databases = DATABASES,
    users = USERS,
    pages = [],
    notices = [],
    ...given
  } = options;
  const settings: NotionSettings = {
    queryLimit: 150,
    longestAddress: 8_000,
    incompleteOnLastPage: false,
    noStatusWhenComplete: false,
    longCursors: false,
    tiesByProperties: false,
    unavailableOver: null,
    msPerRow: 0,
    deletedNamed: 'refused',
    shortPages: false,
    mentionsPastCut: 'left_out',
    cutAtHundred: false,
    hideRollups: false,
    refuseRollups: false,
    idEncoding: 'once',
    partialResults: false,
    limited: [],
    repeatedSource: false,
    trashedRow: null,
    bareRow: null,
    sourceAmongRows: false,
    refusedId: false,
    byPosition: false,
    ...given,
  };
  for (const table of tables) for (const row of table.rows) checkRow(table.columns, row);
  const log: Logged[] = [];
  const [first] = tables;
  if (first === undefined) throw new Error('fake notion: no table');
  const page = first.rows[0]?.id ?? notionId('no-row');
  const properties = first.columns.map((column) => column.id).join(',');
  const people: SourceUser[] = users
    .filter((user) => user.type === 'person')
    .map((user) => ({
      id: user.id,
      name: user.name ?? '',
      email: user.email ?? null,
      active: true,
      role: null,
    }));

  return {
    log,
    hosts: [HOST],
    entries: [{ connector: 'notion', settings: {}, secrets: { token: NOTION_TOKEN } }],
    world: () => notionWorld({ tables, databases, users, pages }, settings, log),
    account: { id: WORKSPACE.id, label: WORKSPACE.name },
    objects: tables
      .filter((table) => table.shared !== false && table.readable !== false)
      .map(objectOf),
    users: people,
    notices,
    params: {},
    inputs: {
      import_account: [{}],
      current_user: [{}],
      import_search: [
        { what: 'data_source', size: 100, cursor: 'abc' },
        { what: 'page', size: 100 },
      ],
      import_database: [{ database: first.databaseId }],
      import_data_source: [{ data_source: first.id }],
      import_page: [
        {
          data_source: first.id,
          properties,
          size: 100,
          cursor: 'abc',
          created_from: '2026-03-02T08:00:00.000Z',
          edited_from: '2026-03-02T08:00:00.000Z',
        },
      ],
      import_values: [{ page, property: first.columns[0]?.id ?? 'title', cursor: 'abc' }],
      import_users: [{ cursor: 'abc' }],
    },
    paths: GETS,
    posts: [
      { path: '/v1/search', allows: allows(searchBody) },
      ...tables.map((table) => ({
        path: `/v1/data_sources/${table.id}/query`,
        allows: allows(queryBody),
      })),
    ],
    freeText: ['plain_text', 'name', 'title', 'message', 'workspace_name', 'email'],
    ids: ['id', 'database_id', 'data_source_id'],
    asked(req: RecordedRequest) {
      if (req.method !== 'POST' || !QUERY_PATH.test(req.path)) return null;
      const body = parsed(req.body);
      const size = body.ok && isObject(body.value) ? body.value.page_size : undefined;
      return typeof size === 'number' ? size : 100;
    },
    edit(_req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
      // One object, not a list.
      if (!Array.isArray(body.results)) return body;
      const { row, next } = change;
      let results = body.results as JsonObject[];
      if (change.noRows) results = [];
      else if (row) results = results.map((r) => (r.object === 'page' ? edited(r, row) : r));
      if (next === undefined) return { ...body, results };
      return { ...body, results, next_cursor: next, has_more: true };
    },
  };
}

export const notionFake: NotionFake = makeNotionFake();

/** The two tables of above and the odd ones: what the kit runs the source against. */
export const fullNotionFake: NotionFake = makeNotionFake({
  tables: [berthLog(), berths(), ...oddTables()],
  databases: [...DATABASES, ...ODD_DATABASES],
  pages: LOOSE_PAGES,
  notices: ROW_NOTICES,
});
