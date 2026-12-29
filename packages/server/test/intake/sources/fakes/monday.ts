// A made-up monday.com for the kit (kit.ts): it answers as autobuild/archive/TIMPVD/VENDOR_FACTS.md says the vendor
// does. No request to the vendor was made for it, so what no page says is marked "assumed" here; the
// report of TIMPVDS01b names each behaviour with its row of that file.
// The vendor takes any GraphQL text; this one takes only the texts of `DOCUMENTS`, character for
// character, and no variable they do not declare, so nothing a reader sends goes unseen. The test
// parses and validates them against a schema written from the vendor's pages. What a text leaves
// out (a kind of board, the inactive users, the limit) has the effect it has at the vendor.
// The list of items is live, since no page says that a cursor freezes it. Whatever a later test needs
// to go wrong is a switch or a change of the world (`MondayWorld`). Every name, address and number is
// invented.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { Cell, SourceNotice, SourceUser } from '../../../../src/intake/sources/index.ts';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';

const HOST = 'api.monday.com';
const PATH = '/v2';
export const MONDAY_TOKEN = 'mo-token-planted-7d20c94be815f36a';

// ---------- the documents ----------

const LISTED = 'state: active, order_by: created_at, hierarchy_types: [classic, multi_level]';
const PEOPLE = 'status: [ACTIVE, INACTIVE, PENDING]';
const COLUMNS = 'columns { id type archived }';
const LEVEL_COLUMNS = 'columns { id type archived capabilities { calculated { function } } }';
const SUBTASKS = 'subtasks: columns(types: [subtasks]) { id settings }';
const CHILD = `child: boards(ids: [$child]) { id state ${COLUMNS} }`;
const GUARD = 'id state type hierarchy_type items_count groups { id }';
const FIELDS =
  'boards(ids: [$board]) { id name state type hierarchy_type items_count groups { id title } columns { id title type archived settings capabilities { calculated { function } } } }';
const VALUE = `fragment Value on ColumnValue { id type text
  ... on StatusValue { index label } ... on DropdownValue { values { id label } } ... on TagsValue { tags { id name } }
  ... on PeopleValue { persons_and_teams { id kind } } ... on BoardRelationValue { linked_item_ids } ... on DependencyValue { dependency_ids: linked_item_ids }
  ... on DateValue { date time value } ... on TimelineValue { from to } ... on WeekValue { start_date end_date } ... on HourValue { hour minute }
  ... on NumbersValue { symbol } ... on RatingValue { rating } ... on VoteValue { vote_count } ... on TimeTrackingValue { duration } ... on CheckboxValue { checked }
  ... on EmailValue { email label } ... on PhoneValue { phone country_short_name } ... on LinkValue { url url_text }
  ... on LocationValue { address } ... on CountryValue { country_value: country { code name } } }`;
const ITEM = 'id name created_at updated_at board { id } group { id title } parent_item { id }';
const ROW = `fragment Row on Item { ${ITEM} column_values(ids: $columns) { ...Value } }`;
const LEVEL = `fragment Level on Item { ${ITEM} column_values(ids: $columns, capabilities: [CALCULATED]) { ...Value is_leaf ... on BatteryValue { battery_value { key count } } } }`;
const PARENT =
  'fragment Parent on Item { id created_at updated_at board { id } links: column_values(types: [subtasks]) { id ... on SubtasksValue { subitems_ids } } subitems { ...Row } }';
const items = (row: string, more = '') =>
  `items_page(limit: $limit, cursor: $cursor${more}) { cursor items { ...${row} } }`;
const inGroup = (page: string) => `one: groups(ids: [$group]) { id ${page} }`;
const page = (vars: string, body: string, ...parts: string[]) =>
  [
    `query ($board: ID!, ${vars}$limit: Int!, $cursor: String, $columns: [String!]) { me { id } complexity { query } ${body} }`,
    ...parts,
    VALUE,
  ].join('\n');
const boards = (vars: string, more: string) =>
  `query ($limit: Int!, $page: Int!${vars}) { me { id } boards(limit: $limit, page: $page, ${LISTED}) { id name type hierarchy_type items_count columns(types: [subtasks]) { id title settings } }${more} }`;
const users = (vars: string, more: string) =>
  `query ($limit: Int!, $page: Int!${vars}) { me { id } users(limit: $limit, page: $page, ${PEOPLE}) { id name email kind status }${more} }`;
/** The closed set of query texts a request may hold; TIMPVDS02 copies them. */
export const DOCUMENTS = {
  objects: boards('', ''),
  objects_next: boards(
    ', $before: Int!',
    ` before: boards(limit: $limit, page: $before, ${LISTED}) { id }`,
  ),
  fields: `query ($board: ID!) { me { id } ${FIELDS} }`,
  fields_child: `query ($board: ID!, $parent: ID!) { me { id } ${FIELDS} parent: boards(ids: [$parent]) { id state ${SUBTASKS} } }`,
  page: page('', `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${items('Row')} }`, ROW),
  page_levels: page(
    '',
    `boards(ids: [$board]) { ${GUARD} ${LEVEL_COLUMNS} ${items('Level', ', hierarchy_scope_config: "allItems"')} }`,
    LEVEL,
  ),
  page_group: page(
    '$group: String!, ',
    `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${inGroup(items('Row'))} }`,
    ROW,
  ),
  children: page(
    '$child: ID!, ',
    `boards(ids: [$board]) { ${GUARD} ${SUBTASKS} ${items('Parent')} } ${CHILD}`,
    PARENT,
    ROW,
  ),
  children_group: page(
    '$child: ID!, $group: String!, ',
    `boards(ids: [$board]) { ${GUARD} ${SUBTASKS} ${inGroup(items('Parent'))} } ${CHILD}`,
    PARENT,
    ROW,
  ),
  items: [
    `query ($ids: [ID!]!, $child: ID!, $columns: [String!]) { me { id } items(ids: $ids, limit: 100, exclude_nonactive: true) { ...Row } ${CHILD} }`,
    ROW,
    VALUE,
  ].join('\n'),
  users: users('', ''),
  users_next: users(
    ', $before: Int!',
    ` before: users(limit: $limit, page: $before, ${PEOPLE}) { id }`,
  ),
  account: 'query { me { id name account { id name slug tier } } }',
} as const;

export type DocumentName = keyof typeof DOCUMENTS;
/** The texts by name; a test may hand in others, to see what the vendor does with them. */
export type Documents = Readonly<Record<DocumentName, string>>;

/** The documents that give rows, and how the rows stand in the answer. */
const WITH_ROWS: Partial<Record<DocumentName, 'page' | 'parents' | 'items'>> = {
  page: 'page',
  page_levels: 'page',
  page_group: 'page',
  children: 'parents',
  children_group: 'parents',
  items: 'items',
};

/** A request that was understood: which document, and its variables. */
export interface Asked {
  document: DocumentName;
  variables: JsonObject;
}

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: Json | undefined): value is string => typeof value === 'string';
const isId = (value: Json | undefined): boolean => isText(value) && /^[1-9]\d{0,18}$/.test(value);
const isList = (value: Json | undefined, each: (one: Json) => boolean): boolean =>
  Array.isArray(value) && value.every(each);

/** What a variable of a type may be. The vendor takes a number for an ID too; no reader sends one. */
const KINDS: Readonly<Record<string, (value: Json | undefined) => boolean>> = {
  'ID!': isId,
  '[ID!]!': (value) => isList(value, isId),
  'String!': isText,
  String: isText,
  '[String!]': (value) => isList(value, isText),
  'Int!': (value) => Number.isInteger(value) && Math.abs(value as number) < 2 ** 31,
};

/** The variables a text declares, by name, with their types. */
function declaredIn(text: string): Map<string, string> {
  const list = /^query \(([^)]*)\)/.exec(text)?.[1] ?? '';
  return new Map(
    [...list.matchAll(/\$(\w+): ([\w![\]]+)/g)].map(([, name = '', type = '']) => [name, type]),
  );
}

/**
 * The question in a body, or `null`: exactly `{ query, variables }` as `JSON.stringify` writes it (so
 * no name stands in it twice), a text of the set and the variables it declares. Only `cursor` may
 * be left out.
 */
function askedIn(body: string, documents: Documents = DOCUMENTS): Asked | null {
  let sent: Json;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isObject(sent) || !isObject(sent.variables)) return null;
  const { query, variables } = sent;
  if (JSON.stringify({ query, variables }) !== body) return null;
  const names = Object.keys(documents) as DocumentName[];
  const document = names.find((name) => documents[name] === query);
  if (document === undefined) return null;
  const declared = declaredIn(documents[document]);
  if (Object.keys(variables).some((name) => !declared.has(name))) return null;
  for (const [name, type] of declared) {
    if (name === 'cursor' && !Object.hasOwn(variables, name)) continue;
    if (KINDS[type]?.(variables[name]) !== true) return null;
  }
  return { document, variables };
}

/** What a text asks of the vendor beside its fields; what it leaves out has the vendor's default. */
function wantedBy(text: string) {
  const listIn = (pattern: RegExp): string[] | null =>
    pattern
      .exec(text)?.[1]
      ?.split(',')
      .map((one) => one.trim()) ?? null;
  return {
    kinds: listIn(/hierarchy_types: \[([^\]]*)\]/) ?? ['classic'],
    statuses: listIn(/status: \[([^\]]*)\]/) ?? ['ACTIVE', 'PENDING'],
    everyLevel: text.includes('hierarchy_scope_config: "allItems"'),
    calculated: text.includes('capabilities: [CALCULATED]'),
    itemLimit: Number(/\bitems\([^)]*\blimit: (\d+)/.exec(text)?.[1] ?? 25),
    activeOnly: text.includes('exclude_nonactive: true'),
  };
}
type Wanted = ReturnType<typeof wantedBy>;

// ---------- the data ----------

const MINUTE_MS = 60_000;
/** Minutes after a fixed morning; every made-up row is older than 1 December 2026. */
const moment = (minute: number): string =>
  new Date(Date.UTC(2026, 2, 2, 8, minute, 5)).toISOString();
/** The forms of an item's time on the vendor's pages: with `Z`, and with an offset. */
const zTime = (minute: number): string => moment(minute).replace('.000Z', 'Z');
const offsetTime = (minute: number): string => moment(minute).replace('.000Z', '+00:00');

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const BOARDS = {
  orders: '7100000001',
  everyType: '7100000002',
  everyTypeChild: '7100000003',
  projects: '7100000004',
  jobs: '7100000005',
  jobsChild: '7100000006',
  support: '7100000007',
  customers: '7100000008',
  suppliers: '7100000009',
  partners: '7100000010',
  salaries: '7100000011',
  assets: '7100000012',
} as const;
/** The two objects of subitems: the parent's board and the hidden one. */
export const EVERY_TYPE_CHILDREN = `${BOARDS.everyType}.${BOARDS.everyTypeChild}`;
export const JOB_CHILDREN = `${BOARDS.jobs}.${BOARDS.jobsChild}`;

interface Label {
  /** What a value names, `index` there; `order` is the `index` of the settings. */
  id: number;
  label: string;
  order: number;
  off?: boolean;
}

interface Column {
  id: string;
  title: string;
  type: string;
  archived: boolean;
  settings: JsonObject;
  /** Of a status and a dropdown column. */
  labels: Label[];
  /** The function of the rollup; `NONE` is one switched off. */
  rollup: string | null;
}

interface Item {
  id: string;
  name: string;
  created: string;
  updated: string;
  group: string;
  /** Of a subitem: on a classic board the item of the other board. */
  parent: string | null;
  /** What was typed in, by column id; `VALUES` makes the answer of it. */
  cells: Map<string, Json>;
}

interface Group {
  id: string;
  title: string;
}

interface Board {
  id: string;
  name: string;
  type: 'board' | 'document' | 'custom_object' | 'sub_items_board';
  hierarchy: 'classic' | 'multi_level';
  state: 'active' | 'archived';
  /** False: the person of the token may not see it. */
  visible: boolean;
  /** Said instead of the number of items. */
  count?: number | null;
  groups: Group[];
  columns: Column[];
  /** In the order of the board; on a multi-level board each item is followed by those below it. */
  items: Item[];
}

type ColumnMore = Partial<Pick<Column, 'settings' | 'labels' | 'rollup' | 'archived'>>;
const column = (id: string, title: string, type: string, more: ColumnMore = {}): Column => ({
  id,
  title,
  type,
  archived: false,
  settings: {},
  rollup: null,
  ...more,
  // Of its own: a label renamed in one column stays as it is in the others.
  labels: (more.labels ?? []).map((label) => ({ ...label })),
});
/** The board ids stand in settings as numbers. */
const pointsTo = (...ids: string[]): ColumnMore => ({ settings: { boardIds: ids.map(Number) } });
const subtasks = (title: string, board: string): Column =>
  column('subitems', title, 'subtasks', pointsTo(board));

type ItemMore = Partial<Pick<Item, 'group' | 'parent' | 'created' | 'updated'>>;
const item = (
  id: string,
  name: string,
  minute: number,
  cells: Record<string, Json> = {},
  more: ItemMore = {},
): Item => ({
  id,
  name,
  created: zTime(minute),
  updated: zTime(minute + 30),
  group: 'topics',
  parent: null,
  cells: new Map(Object.entries(cells)),
  ...more,
});

const board = (
  id: string,
  name: string,
  columns: Column[],
  items: Item[],
  more: Partial<Board> = {},
): Board => ({
  id,
  name,
  type: 'board',
  hierarchy: 'classic',
  state: 'active',
  visible: true,
  groups: [{ id: 'topics', title: 'Open' }],
  columns: [column('name', 'Name', 'name'), ...columns],
  items,
  ...more,
});

// The large board: a first page of 100, three full ones of 500 and a rest. Its rows are lean, since the
// kit repeats a page 3,001 times.
export const ORDER_COUNT = 1_640;
const orderId = (n: number): string => String(8_100_000_000 + n);
const orderGroup = (n: number): string => (n <= 1_000 ? 'topics' : 'done');
const ORDER_BOARD = board(
  BOARDS.orders,
  'Orders',
  [column('ref', 'Ref', 'text')],
  range(1, ORDER_COUNT).map((n) =>
    item(orderId(n), `Order ${n}`, n, n % 7 === 0 ? {} : { ref: `R-${n}` }, {
      group: orderGroup(n),
    }),
  ),
  {
    groups: [
      { id: 'topics', title: 'Open' },
      { id: 'done', title: 'Done' },
    ],
  },
);

/** Its label ids and their places differ, so that a reader who mixes them says "Lost" for "Won". */
const STAGE_LABELS: Label[] = [
  { id: 7, label: 'Won', order: 1 },
  { id: 1, label: 'Lost|gone', order: 0 },
  // The pages show a label with the id 0: a reader must not take it for an empty cell.
  { id: 0, label: 'Asked', order: 2 },
  // The grey one nobody gave a name.
  { id: 5, label: '', order: 3 },
];
const SERVICE_LABELS: Label[] = [
  { id: 1, label: 'Design', order: 0 },
  { id: 2, label: 'Build|fit', order: 1 },
  { id: 4, label: 'Old service', order: 2, off: true },
];
const TAG_NAMES: ReadonlyMap<number, string> = new Map([
  [295026, 'urgent'],
  [295064, 'north|south'],
]);

export const LONG_TEXT = `${'Å tidy line – with 李, عربي and 👩‍🔧.\n'.repeat(140)}end`;
/** Every row of the small board has the same times. */
const same = { created: zTime(10), updated: zTime(40) };
/** A customer whose id no double holds. */
const LONG_ID = '9007199254740993117';
/** Linked, but on a board the person cannot see: in the ids, and nowhere else. */
const UNSEEN = '8999999901';

const EVERY_TYPE_BOARD = board(
  BOARDS.everyType,
  'Every type',
  [
    subtasks('Subitems', BOARDS.everyTypeChild),
    column('text', 'Reference', 'text'),
    column('long_text', 'Notes', 'long_text'),
    column('numbers', 'Price', 'numbers', {
      settings: { unit: { symbol: '$', custom_unit: '', direction: 'left' } },
    }),
    column('numbers_1', 'Quantity', 'numbers'),
    column('status', 'Stage', 'status', { labels: STAGE_LABELS }),
    column('dropdown', 'Services', 'dropdown', { labels: SERVICE_LABELS }),
    column('tags', 'Tags', 'tags'),
    column('date', 'Due', 'date'),
    column('timeline', 'Period', 'timeline'),
    column('week', 'Week', 'week'),
    column('hour', 'Opens', 'hour'),
    column('checkbox', 'Approved', 'checkbox'),
    column('people', 'Owners', 'people'),
    column('person', 'Old owner', 'person'),
    column('team', 'Team', 'team'),
    column('assignees', 'Assigned', 'item_assignees'),
    column('email', 'Email', 'email'),
    column('phone', 'Phone', 'phone'),
    column('link', 'Website', 'link'),
    column('location', 'Place', 'location'),
    column('country', 'Country', 'country'),
    column('rating', 'Rating', 'rating'),
    column('vote', 'Votes', 'vote'),
    column('color', 'Colour', 'color_picker'),
    column('clock', 'Zone', 'world_clock'),
    column('files', 'Files', 'file'),
    column('doc', 'Brief', 'doc'),
    column('direct_doc', 'Description', 'direct_doc'),
    column('connect', 'Customer', 'board_relation', pointsTo(BOARDS.customers)),
    column(
      'connect_2',
      'Companies',
      'board_relation',
      pointsTo(BOARDS.customers, BOARDS.suppliers),
    ),
    column('connect_3', 'Task', 'board_relation', pointsTo(BOARDS.jobsChild)),
    column('dependent_on', 'After', 'dependency', pointsTo(BOARDS.everyType)),
    column('mirror', 'Customer mail', 'mirror'),
    column('mirror_1', 'Company mail', 'mirror'),
    ...range(1, 6).map((n) => column(`formula_${n}`, `Sum ${n}`, 'formula')),
    column('progress', 'Progress', 'progress'),
    column('auto', 'Number', 'auto_number'),
    column('pulse_id', 'Item id', 'item_id'),
    column('log', 'Created', 'creation_log'),
    column('last_updated', 'Changed', 'last_updated'),
    column('time_tracking', 'Time', 'time_tracking'),
    column('button', 'Send', 'button', { settings: { label: 'Send it' } }),
    column('integration', 'Ticket', 'integration'),
    column('group_1', 'Section', 'group'),
    column('sparkline', 'New kind', 'unsupported'),
    // One named like a field of ours, and one whose id every object has.
    column('text_1', 'name', 'text'),
    column('constructor', 'Builder', 'text'),
  ],
  [
    item(
      '8200000001',
      'Garden shed',
      10,
      {
        text: 'A-1',
        long_text: 'First line\nSecond line',
        numbers: '98.50',
        numbers_1: '0',
        status: 7,
        dropdown: [2, 1],
        tags: [295026, 295064],
        date: { date: '2026-06-15', time: '09:00:00' },
        timeline: ['2026-03-01', '2026-03-15'],
        week: ['2026-03-16', '2026-03-22'],
        hour: [14, 30],
        checkbox: true,
        people: [{ id: '5001', kind: 'person' }],
        person: 'Ada Lindqvist',
        team: 'Night shift',
        assignees: 'Ada Lindqvist',
        email: { email: 'shed@example.com', text: 'The shed' },
        phone: { phone: '+46701740605', country: 'SE' },
        link: { url: 'https://example.com/shed', text: 'The shed' },
        location: 'Main Street 1, Lund',
        country: { code: 'SE', name: 'Sweden' },
        rating: 4,
        vote: 3,
        color: '#FF5733',
        clock: 'Europe/Stockholm',
        files: 'shed.png',
        connect: ['8300000001', LONG_ID],
        connect_2: ['8300000002', '8400000001'],
        connect_3: ['8610000001'],
        dependent_on: ['8200000002'],
        time_tracking: 5_400,
        group_1: 'Open',
        sparkline: 'three up',
        text_1: 'Own name',
        constructor: 'Bo',
      },
      same,
    ),
    // Nothing filled in.
    item('8200000002', 'Empty row', 10, {}, same),
    item(
      '8200000003',
      'Åse Østgård – 李 👩‍🔧',
      10,
      {
        text: '"quoted" \\ and |bar|',
        long_text: LONG_TEXT,
        numbers_1: '12345678901234567890',
        status: 1,
        // Switched off, and still set here.
        dropdown: [4],
        // Of the day before, where the person of the token lives.
        date: { date: '2026-06-15', time: '22:30:00' },
        hour: [7, 5],
        checkbox: false,
        people: [
          { id: '5002', kind: 'person' },
          { id: '5002', kind: 'team' },
          { id: '61', kind: 'agent' },
        ],
        email: { email: 'ase@example.com', text: 'ase@example.com' },
        link: { url: 'https://example.com/ase', text: null },
        connect: [UNSEEN],
      },
      { ...same, group: 'later' },
    ),
    item(
      '8200000004',
      'Several people',
      10,
      {
        numbers_1: '0.1',
        status: 5,
        // A day without a time.
        date: { date: '2026-06-15', time: null },
        // The last one has left the company.
        people: [
          { id: '5003', kind: 'person' },
          { id: '5001', kind: 'person' },
          { id: '5004', kind: 'person' },
        ],
      },
      { ...same, group: 'later' },
    ),
  ],
  {
    groups: [
      { id: 'topics', title: 'Open' },
      { id: 'later', title: 'Later' },
    ],
  },
);

const EVERY_TYPE_CHILD_BOARD = board(
  BOARDS.everyTypeChild,
  'Subitems of Every type',
  [column('text', 'Part', 'text')],
  range(1, 3).map((n) =>
    item(`820100000${n}`, `Part ${n}`, 50 + n, { text: `P-${n}` }, { parent: '8200000001' }),
  ),
  { type: 'sub_items_board' },
);

/** Three levels. `Cost` and the others with a rollup hold a sum on each item that has some below. */
const PROJECT_BOARD = board(
  BOARDS.projects,
  'Projects',
  [
    subtasks('Subitems', BOARDS.projects),
    column('status', 'Status', 'status', { labels: STAGE_LABELS, rollup: 'COUNT_KEYS' }),
    column('numbers', 'Cost', 'numbers', { rollup: 'SUM' }),
    column('date', 'Due', 'date', { rollup: 'MAX' }),
    column('timeline', 'Plan', 'timeline', { rollup: 'MIN_MAX' }),
    column('status_1', 'Priority', 'status', { labels: STAGE_LABELS, rollup: 'NONE' }),
    column('text', 'Note', 'text'),
  ],
  [
    item('8500000001', 'House', 100, { status_1: 7, text: 'top' }),
    item('8500000002', 'Walls', 101, { status_1: 0 }, { parent: '8500000001' }),
    ...(
      [
        [3, 'North wall', 7, '100', '2026-05-01', ['2026-04-01', '2026-04-20']],
        [4, 'South wall', 1, '25.5', '2026-05-09', ['2026-04-10', '2026-05-09']],
      ] as const
    ).map(([n, name, status, cost, date, plan]) =>
      item(
        `850000000${n}`,
        name,
        99 + n,
        { status, numbers: cost, date: { date, time: null }, timeline: [...plan] },
        { parent: '8500000002' },
      ),
    ),
    item(
      '8500000005',
      'Roof',
      104,
      {
        status: 7,
        numbers: '40',
        date: { date: '2026-06-01', time: '10:00:00' },
        timeline: ['2026-05-10', '2026-06-01'],
        status_1: 1,
      },
      { parent: '8500000001' },
    ),
    item(
      '8500000006',
      'Fence',
      105,
      {
        status: 0,
        numbers: '12',
        date: { date: '2026-07-01', time: null },
        timeline: ['2026-06-20', '2026-07-01'],
        text: 'no levels below',
      },
      { group: 'next' },
    ),
  ],
  {
    hierarchy: 'multi_level',
    groups: [
      { id: 'topics', title: 'Now' },
      { id: 'next', title: 'Next' },
    ],
  },
);

/** How many subitems each job has, from job 1 on. */
const JOB_SIZES = [3, 0, 27, 1, 0, 2, 0, 0, 4, 0, 0, 1];
const jobId = (n: number): string => String(8_600_000_000 + n);
const taskId = (n: number): string => String(8_610_000_000 + n);
/** The job of each task, from task 1 on. */
const TASK_JOBS = JOB_SIZES.flatMap((size, i) => Array<number>(size).fill(i + 1));
const JOB_BOARD = board(
  BOARDS.jobs,
  'Jobs',
  [
    column('status', 'Stage', 'status', { labels: STAGE_LABELS }),
    column('numbers', 'Hours', 'numbers'),
    subtasks('Tasks', BOARDS.jobsChild),
  ],
  JOB_SIZES.map((_, i) =>
    item(jobId(i + 1), `Job ${i + 1}`, 200 + i, { status: i % 2 === 0 ? 7 : 0, numbers: `${i}` }),
  ),
);
const JOB_CHILD_BOARD = board(
  BOARDS.jobsChild,
  'Subitems of Jobs',
  [column('status', 'Status', 'status', { labels: STAGE_LABELS }), column('date0', 'Day', 'date')],
  TASK_JOBS.map((job, i) =>
    item(
      taskId(i + 1),
      `Task ${i + 1}`,
      300 + i,
      { status: i % 2 === 0 ? 1 : 7, date0: { date: '2026-04-02', time: null } },
      { parent: jobId(job) },
    ),
  ),
  { type: 'sub_items_board' },
);

const SUPPORT_GROUPS: Group[] = [
  { id: 'topics', title: 'New' },
  { id: 'group_mk1', title: 'North|South' },
  { id: 'closed', title: 'Closed' },
];
const ticketId = (n: number): string => String(8_700_000_000 + n);
const ticketGroup = (n: number): Group => SUPPORT_GROUPS[Math.ceil(n / 8) - 1] as Group;
const SUPPORT_BOARD = board(
  BOARDS.support,
  'Support desk',
  [column('text', 'Question', 'text')],
  range(1, 24).map((n) =>
    item(
      ticketId(n),
      `Ticket ${n}`,
      400 + n,
      { text: `Q ${n}?` },
      {
        group: ticketGroup(n).id,
        created: offsetTime(400 + n),
        updated: offsetTime(430 + n),
      },
    ),
  ),
  { groups: SUPPORT_GROUPS },
);

const mail = (address: string): Record<string, Json> => ({
  email: { email: address, text: address },
});
const EMAIL = column('email', 'Email', 'email');
const CUSTOMER_BOARD = board(
  BOARDS.customers,
  'Customers',
  [EMAIL],
  [
    item('8300000001', 'Almby Gård', 500, mail('almby@example.com')),
    item('8300000002', 'Bro & Co', 501, mail('bro@example.com')),
    item(LONG_ID, 'Dal AB', 502, mail('dal@example.com')),
  ],
);
const SUPPLIER_BOARD = board(
  BOARDS.suppliers,
  'Suppliers',
  [EMAIL],
  [
    item('8400000001', 'Ek Timber', 510, mail('ek@example.com')),
    item('8400000002', 'Fors Steel', 511, mail('fors@example.com')),
  ],
);
const PARTNER_BOARD = board(
  BOARDS.partners,
  'Partners (shared)',
  [EMAIL],
  [item('8800000001', 'Gran Studio', 520, mail('gran@example.com'))],
);
const SALARY_BOARD = board(
  BOARDS.salaries,
  'Salaries (private)',
  [column('numbers', 'Month', 'numbers')],
  [
    item('8810000001', 'Ada Lindqvist', 530, { numbers: '41000' }),
    item('8810000002', 'Bo Ekman', 531, { numbers: '39500' }),
  ],
);
const ASSET_BOARD = board(
  BOARDS.assets,
  'Assets',
  [column('checkbox', 'In use', 'checkbox'), column('text', 'Code', 'text', { archived: true })],
  [
    item('8820000001', 'Van', 540, { checkbox: true, text: 'old' }),
    item('8820000002', 'Crane', 541, { checkbox: false }),
  ],
);

/** What fills the list of boards: no object of ours, and the archived ones are not even listed. */
const DOCUMENT_COUNT = 62;
const OBJECT_COUNT = 38;
const filler = (n: number, type: Board['type'], state: Board['state'] = 'active'): Board =>
  board(String(7_200_000_000 + n), `${type} ${n}`, [], [], { type, state });

/** The newest first, as `order_by: created_at` gives them. */
const boardsNow = (): Board[] =>
  [
    ORDER_BOARD,
    EVERY_TYPE_BOARD,
    EVERY_TYPE_CHILD_BOARD,
    ...range(1, DOCUMENT_COUNT).map((n) => filler(n, 'document')),
    PROJECT_BOARD,
    JOB_CHILD_BOARD,
    JOB_BOARD,
    ...range(101, 100 + OBJECT_COUNT).map((n) => filler(n, 'custom_object')),
    SUPPORT_BOARD,
    ...range(201, 210).map((n) => filler(n, 'board', 'archived')),
    // On the second page of a hundred.
    CUSTOMER_BOARD,
    SUPPLIER_BOARD,
    PARTNER_BOARD,
    SALARY_BOARD,
    ASSET_BOARD,
  ].map((one) => structuredClone(one));

type User = Record<'id' | 'name' | 'email' | 'kind' | 'status', string>;
const user = (id: number, name: string, kind: string, status = 'ACTIVE'): User => ({
  id: String(id),
  name,
  email: `user${id}@example.com`,
  kind,
  status,
});
const ME = '5001';
const USER_COUNT = 512;
const USERS: readonly User[] = [
  user(5001, 'Ada Lindqvist', 'admin'),
  user(5002, 'Bo Ekman', 'member'),
  user(5003, 'Cilla Fors', 'guest'),
  user(5004, 'Dag Holm', 'member', 'INACTIVE'),
  user(5005, 'Elsa Lund', 'view_only', 'PENDING'),
  ...range(5006, 5000 + USER_COUNT).map((id) => user(id, `Person ${id}`, 'member')),
];
const ACCOUNT = { id: '1200345', name: 'Harbour Tools', slug: 'harbour-tools', tier: 'pro' };
const TEAMS: ReadonlyMap<string, string> = new Map([['5002', 'Night shift']]);

// ---------- the values ----------

interface Place {
  column: Column;
  item: Item;
  users: readonly User[];
  /** The zone of the person of the token, as minutes to add to UTC. */
  zoneMinutes: number;
}

const DAY_START = 'T00:00:00+00:00';
const joined = (texts: readonly string[]): string => texts.join(', ');
const logText = (time: string): string => `${time.slice(0, 19).replace('T', ' ')} UTC`;
const plain = (empty: string | null) => (raw: Json) => ({ text: raw === null ? empty : `${raw}` });

function labelsIn({ labels }: Column, ids: Json) {
  return ((ids ?? []) as number[]).flatMap((id) => {
    const known = labels.find((one) => one.id === id);
    return known === undefined ? [] : [{ id: String(id), label: known.label }];
  });
}

/** A date with a time: the pair in `value` is UTC, everything else is where the person lives. */
function dateValue(raw: Json, { item: { updated }, zoneMinutes }: Place): JsonObject {
  if (raw === null) return { text: '', date: '', time: '', value: null };
  const { date, time } = raw as { date: string; time: string | null };
  const changed_at = new Date(updated).toISOString();
  if (time === null) {
    return { text: date, date, time: '', value: JSON.stringify({ date, time, changed_at }) };
  }
  const there = new Date(Date.parse(`${date}T${time}Z`) + zoneMinutes * MINUTE_MS).toISOString();
  const [day, clock] = [there.slice(0, 10), there.slice(11, 16)];
  const value = JSON.stringify({ date, time, changed_at });
  return { text: `${day} ${clock}`, date: day, time: clock, value };
}

const peopleText = (all: { id: string; kind: string }[], users: readonly User[]): string =>
  joined(
    all.map(({ id, kind }) => {
      if (kind === 'team') return TEAMS.get(id) ?? '';
      return users.find((one) => one.id === id)?.name ?? 'Helper';
    }),
  );

/**
 * What the documents ask of a value beside `id` and `type`, from what was typed in; `null` is an empty
 * cell. The empty forms (`null`, `""`, `"0"`) are those of the vendor's page of each type.
 */
const VALUES: Readonly<Record<string, (raw: Json, place: Place) => JsonObject>> = {
  text: plain(''),
  long_text: plain(''),
  status: (raw, { column: { labels } }) => {
    const label = labels.find((one) => one.id === raw)?.label ?? null;
    return { text: label, index: raw, label };
  },
  dropdown: (raw, place) => {
    const values = labelsIn(place.column, raw);
    return { text: raw === null ? null : joined(values.map((one) => one.label)), values };
  },
  tags: (raw) => {
    const tags = ((raw ?? []) as number[]).map((id) => ({
      id: String(id),
      name: TAG_NAMES.get(id) ?? '',
    }));
    return { text: joined(tags.map((tag) => tag.name)), tags };
  },
  people: (raw, { users }) => {
    const all = (raw ?? []) as { id: string; kind: string }[];
    return { text: peopleText(all, users), persons_and_teams: all };
  },
  person: plain(null),
  team: plain(null),
  item_assignees: plain(null),
  // The four whose plain members are always null: the links stand in a member of their own.
  board_relation: (raw) => ({ text: null, linked_item_ids: raw ?? [] }),
  dependency: (raw) => ({ text: null, dependency_ids: raw ?? [] }),
  subtasks: () => ({ text: null }),
  mirror: () => ({ text: null }),
  date: dateValue,
  timeline: (raw) => {
    if (raw === null) return { text: '', from: null, to: null };
    const [from, to] = raw as [string, string];
    return { text: `${from} - ${to}`, from: from + DAY_START, to: to + DAY_START };
  },
  week: (raw) => {
    if (raw === null) return { text: '', start_date: null, end_date: null };
    const [from, to] = raw as [string, string];
    return { text: `${from} - ${to}`, start_date: from, end_date: to };
  },
  hour: (raw) => {
    if (raw === null) return { text: '', hour: null, minute: null };
    const [hour, minute] = raw as [number, number];
    const shown = [hour % 12 || 12, minute].map((n) => String(n).padStart(2, '0')).join(':');
    return { text: `${shown} ${hour < 12 ? 'AM' : 'PM'}`, hour, minute };
  },
  numbers: (raw, { column: { settings } }) => {
    const unit = settings.unit as JsonObject | undefined;
    return { ...plain('')(raw), symbol: unit?.symbol ?? null };
  },
  rating: (raw) => ({ ...plain('')(raw), rating: raw }),
  vote: (raw) => ({ text: `${raw ?? 0}`, vote_count: raw ?? 0 }),
  time_tracking: (raw) => {
    const seconds = (raw ?? 0) as number;
    const text = seconds === 0 ? '' : new Date(seconds * 1_000).toISOString().slice(11, 19);
    return { text, duration: seconds };
  },
  checkbox: (raw) => ({ text: raw === true ? 'v' : '', checked: raw === true }),
  email: (raw) => {
    if (raw === null) return { text: '', email: null, label: null };
    const { email, text } = raw as { email: string; text: string };
    return { text: `${text} - ${email}`, email, label: text };
  },
  phone: (raw) => {
    if (raw === null) return { text: '', phone: null, country_short_name: null };
    const { phone = null, country = null } = raw as JsonObject;
    return { text: phone, phone, country_short_name: country };
  },
  link: (raw) => {
    if (raw === null) return { text: '', url: null, url_text: null };
    const { url = null, text = null } = raw as JsonObject;
    // With an address and no text the page gives `""`, not null.
    return { text: `${text ?? ''} - ${url}`, url, url_text: text ?? '' };
  },
  location: (raw) => ({ text: raw ?? '', address: raw }),
  country: (raw) => ({
    text: raw === null ? '' : ((raw as JsonObject).name ?? ''),
    country_value: raw,
  }),
  color_picker: plain(null),
  world_clock: plain(''),
  file: plain(''),
  doc: () => ({ text: '' }),
  direct_doc: () => ({ text: '' }),
  formula: () => ({ text: '' }),
  progress: () => ({ text: '' }),
  integration: () => ({ text: '' }),
  button: (_raw, { column: { settings } }) => ({ text: settings.label ?? '' }),
  item_id: (_raw, { item: { id } }) => ({ text: id }),
  creation_log: (_raw, { item: { created } }) => ({ text: logText(created) }),
  last_updated: (_raw, { item: { updated } }) => ({ text: logText(updated) }),
  group: plain(''),
  unsupported: plain(''),
};
/** They have no place in `column_values`: the name is the item's, a number is made on the screen. */
const NEVER_GIVEN: ReadonlySet<string> = new Set(['name', 'auto_number']);
/** More formulas in one request than this and the vendor refuses it. */
const FORMULAS_AT_ONCE = 5;

const calculates = ({ rollup }: Column): boolean => rollup !== null && rollup !== 'NONE';

/** What a rollup makes of the leaves below an item, in the form that is typed in. */
function rolledUp({ type, rollup, id }: Column, leaves: readonly Item[]): Json {
  const all = leaves.map((leaf) => leaf.cells.get(id) ?? null).filter((raw) => raw !== null);
  if (all.length === 0) return null;
  if (type === 'numbers') {
    const numbers = all.map(Number);
    if (rollup === 'MIN') return String(Math.min(...numbers));
    if (rollup === 'MAX') return String(Math.max(...numbers));
    return String(numbers.reduce((sum, n) => sum + n, 0));
  }
  if (type === 'date') {
    const stamp = (raw: Json) => `${(raw as JsonObject).date} ${(raw as JsonObject).time ?? ''}`;
    const inOrder = [...all].sort((a, b) => (stamp(a) < stamp(b) ? -1 : 1));
    return (rollup === 'MIN' ? inOrder[0] : inOrder.at(-1)) ?? null;
  }
  const spans = all as [string, string][];
  return [
    spans.map(([from]) => from).sort()[0] ?? '',
    spans
      .map(([, to]) => to)
      .sort()
      .at(-1) ?? '',
  ];
}

/** How often each label stands on the leaves; of a leaf, its own label once. */
function battery({ id }: Column, leaves: readonly Item[]): JsonObject[] {
  const counts = new Map<string, number>();
  for (const { cells } of leaves) {
    const label = cells.get(id) ?? null;
    if (label !== null) counts.set(`${label}`, (counts.get(`${label}`) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => ({ key, count }));
}

/** The settings as the pages show them, or as one text in the older form with labels by number. */
function settingsOf({ type, labels, settings }: Column, old: boolean): Json {
  if (type === 'status') {
    if (old) {
      return JSON.stringify({ labels: Object.fromEntries(labels.map((l) => [l.id, l.label])) });
    }
    const list = labels.map(({ id, label, order }) => ({
      id,
      label,
      color: 'done_green',
      index: order,
      is_done: order === 1,
    }));
    return { type, labels: list };
  }
  if (type === 'dropdown') {
    if (old)
      return JSON.stringify({ labels: labels.map(({ id, label }) => ({ id, name: label })) });
    return {
      labels: labels.map(({ id, label, off = false }) => ({ id, label, is_deactivated: off })),
    };
  }
  return old ? JSON.stringify(settings) : settings;
}

// ---------- the errors ----------

/**
 * The errors by the code in `extensions.code`, with the HTTP status the vendor's error page gives. Where
 * no page gives one, "assumed" stands beside it; `Switches.forms` sends each in another form.
 */
const ERRORS = {
  Unauthorized: { status: 401, message: 'Unauthorized' },
  UserUnauthorizedException: { status: 403, message: 'User unauthorized to perform action' },
  USER_ACCESS_DENIED: { status: 403, message: 'User is not allowed to use the API' },
  missingRequiredPermissions: { status: 200, message: 'Unauthorized field or type' },
  API_VERSION_REQUIRED: { status: 400, message: 'Send the API-Version header on every request.' },
  'Bad request': { status: 400, message: 'The structure of your query string is not correct' },
  API_TEMPORARILY_BLOCKED: { status: 200, message: 'API temporarily blocked' },
  ResourceNotFoundException: { status: 200, message: 'Resource not found' },
  InvalidArgumentException: { status: 200, message: 'Invalid argument' },
  // The code and the words of both are assumed: reports of users name them, no page of the vendor.
  CursorExpiredError: {
    status: 200,
    message: 'The cursor provided for pagination has expired. Please refresh your query',
  },
  CursorException: { status: 200, message: 'The cursor is not valid' },
  maxConcurrencyExceeded: { status: 429, message: 'Concurrency limit exceeded', wait: 5 },
  // The page has the words of this one and no code.
  'Rate Limit Exceeded': { status: 429, message: 'Minute limit rate exceeded', wait: 38 },
  COMPLEXITY_BUDGET_EXHAUSTED: { status: 429, message: 'Complexity budget exhausted', wait: 45 },
  IP_RATE_LIMIT_EXCEEDED: { status: 429, message: 'IP rate limit exceeded', wait: 10 },
  // The status of these three is assumed.
  REQUEST_MAX_COMPLEXITY_EXCEEDED: { status: 200, message: 'Query has complexity over the limit' },
  DAILY_LIMIT_EXCEEDED: { status: 200, message: 'Daily limit exceeded', wait: 3_600 },
  FIELD_LIMIT_EXCEEDED: {
    status: 200,
    message: 'Concurrency limit exceeded for the field',
    wait: 15,
  },
} as const satisfies Record<string, { status: number; message: string; wait?: number }>;
export type MondayError = keyof typeof ERRORS;

/** One query may cost no more than this. */
const QUERY_COST = 5_000_000;

/** An error of one part of a question: the rest is answered, beside it. */
class Refusal extends Error {
  constructor(
    readonly code: MondayError,
    readonly path: (string | number)[] = [],
  ) {
    super(ERRORS[code].message);
  }
}

const waitOf = (code: MondayError): number | null => {
  const error: { status: number; wait?: number } = ERRORS[code];
  return error.wait ?? null;
};

function errorOf(code: MondayError, status: number, path: (string | number)[] = []): JsonObject {
  const wait = waitOf(code);
  return {
    message: ERRORS[code].message,
    locations: [{ line: 1, column: 25 }],
    path,
    extensions: {
      code,
      // The page gives the field limit 429 in here, whatever the answer itself has.
      status_code: code === 'FIELD_LIMIT_EXCEEDED' ? 429 : status,
      error_data: code === 'FIELD_LIMIT_EXCEEDED' ? { entity: 'subitems' } : {},
      ...(wait !== null && { retry_in_seconds: wait }),
    },
  };
}

// ---------- the world ----------

const HOUR_MS = 60 * MINUTE_MS;

/** What a test may set at any time; each starts as the vendor's pages say, or as assumed. */
export interface Switches {
  /** Nested `subitems` end after this many, without a word; `subitems_ids` stays whole. */
  cutSubitems: number | null;
  /** From this parent of a page on `subitems` is null, beside `FIELD_LIMIT_EXCEEDED`. */
  parentsAtOnce: number | null;
  /** A cursor stands for the row it stopped at, not for a place in the list. */
  cursorsFollowRows: boolean;
  /** A cursor sent under another board or group gives the rows of its own, instead of an error. */
  cursorsCross: boolean;
  /** A move sets `updated_at`. */
  movesTouch: boolean;
  /** `items_count` of a multi-level board counts every level, not only the top. */
  countsEveryLevel: boolean;
  /** A page of boards holds no more than this, whatever is asked. */
  boardsAPage: number | null;
  /** Settings come as one text, in the older form. */
  oldSettings: boolean;
  /** Where the person of the token lives, as minutes to add to UTC. */
  zoneMinutes: number;
  /** Calls a minute, points a minute, and the points of one row asked for. */
  calls: number;
  budget: number;
  rowCost: number;
  /** `t` stands on `complexityMinute`. */
  resetGiven: boolean;
  /** `r` of a budget that was exceeded stays what is left of it, instead of 0 as the page says. */
  budgetLeftShown: boolean;
  /** The HTTP status of an error, where it is not the one of `ERRORS`. */
  forms: Partial<Record<MondayError, number>>;
  /** The last word on an answer: its JSON, and its headers (`null` in place of a header drops it). */
  rewrite: ((body: JsonObject, asked: Asked) => JsonObject) | null;
  headers: Record<string, string | null>;
}

export interface Failure {
  code: MondayError;
  /** The HTTP status; else that of `Switches.forms` or of the error itself. */
  status?: number;
  /** The good answer stands beside the error. */
  withData?: boolean;
  /** The older form: `error_code` and `error_message`, no `errors`. */
  old?: boolean;
  /** How many requests fail so; one by default. */
  times?: number;
  /** Only these documents. */
  on?: readonly DocumentName[];
}

export interface RowMore {
  name?: string;
  group?: string;
  /** The item this one stands under. */
  parent?: string;
  cells?: Record<string, Json>;
  /** Its place in the list of the board; the end of its group by default. */
  to?: number;
  /** It was there long before the read; else it is made now. */
  old?: boolean;
}

export interface MondayWorld extends FakeWorld {
  switches: Switches;
  /** Every question that was understood, in order. */
  readonly asked: readonly Asked[];
  /** The fake's own clock: it runs with the real one, and further by `advance`, or follows another. */
  readonly clock: { now(): number; advance(ms: number): void; follow(now: () => Date): void };
  /** The next request, or the next `times`, is refused. */
  fail(failure: Failure): void;

  /** In front of the list of boards; answers its id. */
  addBoard(more?: Partial<Omit<Board, 'id'>>, to?: number): string;
  changeBoard(id: string, change: Partial<Omit<Board, 'id' | 'columns' | 'items'>>): void;
  removeBoard(id: string): void;
  /** In front of the list of users. */
  addUser(name: string, to?: number): string;
  /** To another place in the list. */
  moveInList(list: 'boards' | 'users', id: string, to: number): void;

  // A board is named by its id or by the key of an object, so also a board of subitems.
  /** Another type: rows get a value of a text or number type, and are empty in any other. */
  changeColumn(object: string, id: string, change: { type?: string; archived?: boolean }): void;
  removeColumn(object: string, id: string): void;
  /** Adds the label, or writes over the one with its id. */
  setLabel(object: string, columnId: string, label: Label): void;
  removeLabel(object: string, columnId: string, id: number): void;
  /** Adds a group at the end, or writes over its title. */
  setGroup(object: string, id: string, title: string): void;
  /** A group goes with its rows. */
  removeGroup(object: string, id: string): void;

  /** Answers the ids. */
  addRows(object: string, count: number, more?: RowMore): string[];
  editRow(id: string, change: { name?: string; cells?: Record<string, Json> }): void;
  /** To a place in its board, to a group (its end), under another parent, or to another board. */
  moveRow(
    id: string,
    where: { to?: number; group?: string; parent?: string; board?: string },
  ): void;
}

/** A place in one list: of a board, or of a group of it. */
interface CursorOf {
  list: string;
  /** Rows before it, and the last of them. */
  at: number;
  after: string;
  /** When the first page of the list was asked for. */
  born: number;
  age: number;
}

/** The API versions there are at the time of the pages; an older one is answered by the oldest. */
const NEWEST_VERSION = '2027-01';
const knownVersion = (value: string | undefined): boolean =>
  value !== undefined &&
  (/^(current|release_candidate|maintenance)$/.test(value) ||
    (/^20\d\d-(01|04|07|10)$/.test(value) && value <= NEWEST_VERSION));

/** A made-up monday.com. `documents`: other texts than those of the set, for a test of the fake. */
export function mondayWorld(documents: Documents = DOCUMENTS): MondayWorld {
  const boards = boardsNow();
  const users = USERS.map((one) => ({ ...one }));
  const asked: Asked[] = [];
  const failures: (Failure & { left: number })[] = [];
  const cursors = new Map<string, CursorOf>();
  let age = 0;
  let made = 0;
  let source: () => number = () => Date.now();
  let ahead = 0;
  const now = (): number => source() + ahead;
  /** The minute that is counted now. */
  let minute = { from: Number.NEGATIVE_INFINITY, calls: 0, points: 0 };

  const switches: Switches = {
    cutSubitems: null,
    parentsAtOnce: null,
    cursorsFollowRows: false,
    cursorsCross: false,
    movesTouch: true,
    countsEveryLevel: true,
    boardsAPage: null,
    oldSettings: false,
    zoneMinutes: 120,
    calls: 2_500,
    budget: 10_000_000,
    rowCost: 10,
    resetGiven: true,
    budgetLeftShown: false,
    forms: {},
    rewrite: null,
    headers: {},
  };

  const stampNow = (): string => new Date(now()).toISOString().replace(/\.\d+Z$/, 'Z');
  const newId = (): string => {
    made += 1;
    return String(8_900_000_000 + made);
  };

  // ----- finding things

  /** By id, or by the key of an object: the board of `<parent>.<child>` is the child. */
  function boardOf(object: string): Board {
    const id = object.split('.').at(-1);
    const one = boards.find((known) => known.id === id);
    if (one === undefined) throw new Error(`monday fake: no board ${object}`);
    return one;
  }
  function columnOf(object: string, id: string): Column {
    const one = boardOf(object).columns.find((known) => known.id === id);
    if (one === undefined) throw new Error(`monday fake: no column ${id} in ${object}`);
    return one;
  }
  function placeOf(id: string): { board: Board; item: Item } {
    for (const one of boards) {
      const known = one.items.find((row) => row.id === id);
      if (known !== undefined) return { board: one, item: known };
    }
    throw new Error(`monday fake: no item ${id}`);
  }

  /** The board the subitems of a board stand on, by its subtasks column. */
  function childBoardOf(of: Board): Board | undefined {
    const [id] = (of.columns.find((one) => one.type === 'subtasks')?.settings.boardIds ??
      []) as number[];
    return id === undefined ? undefined : boards.find((one) => one.id === String(id));
  }

  /** All items below each item of a board, flat: of a multi-level board, every level. */
  function belowIn(of: Board): (id: string) => Item[] {
    const direct = new Map<string, Item[]>();
    for (const row of childBoardOf(of)?.items ?? []) {
      if (row.parent === null) continue;
      const list = direct.get(row.parent);
      if (list === undefined) direct.set(row.parent, [row]);
      else list.push(row);
    }
    const below = (id: string): Item[] =>
      (direct.get(id) ?? []).flatMap((row) => [row, ...below(row.id)]);
    return below;
  }

  // ----- answering

  /**
   * Rows as `column_values(ids:)` and the rest ask for them, the values in the order of the board. That
   * no id gives no value, and that an archived column gives none, is assumed.
   */
  function rowsOf(of: Board, rows: readonly Item[], ids: Json, wanted: Wanted, level: boolean) {
    const names = new Set(ids as string[]);
    const columns = of.columns.filter(
      (one) =>
        names.has(one.id) &&
        !one.archived &&
        !NEVER_GIVEN.has(one.type) &&
        // A column with a rollup is not there at all, for a leaf neither, unless it is asked for.
        (wanted.calculated || !calculates(one)),
    );
    if (columns.filter((one) => one.type === 'formula').length > FORMULAS_AT_ONCE) {
      throw new Refusal('InvalidArgumentException');
    }
    const titles = new Map(of.groups.map((group) => [group.id, group.title]));
    const below = belowIn(of);
    return rows.map((row): JsonObject => {
      const under = below(row.id);
      const leaf = under.length === 0;
      const leaves = leaf ? [row] : under.filter((one) => below(one.id).length === 0);
      const values = columns.map((one): JsonObject => {
        const { id, type } = one;
        const base = { id, type, ...(level && { is_leaf: leaf }) };
        if (calculates(one) && type === 'status') {
          // That it has no text is assumed: a reader must not lean on one.
          return { ...base, text: null, battery_value: battery(one, leaves) };
        }
        const raw = !leaf && calculates(one) ? rolledUp(one, leaves) : row.cells.get(id);
        const place = { column: one, item: row, users, zoneMinutes: switches.zoneMinutes };
        return { ...base, ...(VALUES[type] ?? plain(''))(raw ?? null, place) };
      });
      return {
        id: row.id,
        name: row.name,
        created_at: row.created,
        updated_at: row.updated,
        board: { id: of.id },
        group: { id: row.group, title: titles.get(row.group) ?? '' },
        parent_item: row.parent === null ? null : { id: row.parent },
        column_values: values,
      };
    });
  }

  /** One page of parents with what stands under them. */
  function parentsOf(of: Board, rows: readonly Item[], ids: Json, wanted: Wanted, path: Path) {
    const child = childBoardOf(of);
    const below = belowIn(of);
    const tasks = of.columns.find((one) => one.type === 'subtasks');
    const { cutSubitems, parentsAtOnce } = switches;
    return rows.map((row, i): JsonObject => {
      const under = child === undefined ? [] : below(row.id);
      const refused = parentsAtOnce !== null && i >= parentsAtOnce;
      if (refused) path.errors.push([...path.at, 'items', i, 'subitems']);
      const given = under.slice(0, cutSubitems ?? under.length);
      const subitems = child === undefined ? [] : rowsOf(child, given, ids, wanted, false);
      return {
        id: row.id,
        created_at: row.created,
        updated_at: row.updated,
        board: { id: of.id },
        links:
          tasks === undefined ? [] : [{ id: tasks.id, subitems_ids: under.map((one) => one.id) }],
        subitems: refused ? null : subitems,
      };
    });
  }

  /** Where a list stands in the answer, and the places whose field limit was met. */
  interface Path {
    at: (string | number)[];
    errors: (string | number)[][];
  }

  /** The live list a cursor belongs to; `null` when its board or group is gone. */
  function listOf(key: string): { of: Board; rows: Item[] } | null {
    const [id, group, scope] = JSON.parse(key) as [string, string | null, string];
    const of = boards.find((one) => one.id === id);
    if (of === undefined) return null;
    const rows = of.items.filter(
      (row) => (scope === 'all' || row.parent === null) && (group === null || row.group === group),
    );
    return { of, rows };
  }

  /** `items_page` of a board, or of one group of it. */
  function itemsPage(
    of: Board,
    group: string | null,
    { variables, document }: Asked,
    wanted: Wanted,
    path: Path,
  ): JsonObject {
    const { limit, cursor, columns } = variables as { limit: number; cursor?: string } & JsonObject;
    const bad = (code: MondayError) => new Refusal(code, path.at);
    if (of.type === 'sub_items_board') throw bad('InvalidArgumentException');
    if (limit < 1 || limit > 500) throw bad('InvalidArgumentException');
    let key = JSON.stringify([of.id, group, wanted.everyLevel ? 'all' : 'top']);
    let at = 0;
    let born = now();
    if (cursor !== undefined) {
      const known = cursors.get(cursor);
      if (known === undefined) throw bad('CursorException');
      if (known.age !== age || now() - known.born >= HOUR_MS) throw bad('CursorExpiredError');
      if (known.list !== key && !switches.cursorsCross) throw bad('CursorException');
      ({ list: key, at, born } = known);
      if (switches.cursorsFollowRows) {
        const last = listOf(key)?.rows.findIndex((row) => row.id === known.after) ?? -1;
        // The row is gone: the next one has taken its place.
        at = last === -1 ? at - 1 : last + 1;
      }
    }
    const list = listOf(key);
    if (list === null) throw bad('CursorException');
    const rows = list.rows.slice(at, at + limit);
    const end = at + rows.length;
    let next: string | null = null;
    const last = rows.at(-1);
    if (last !== undefined && end < list.rows.length) {
      next = Buffer.from(`MSw${cursors.size + 1},${of.id},${end}`).toString('base64');
      cursors.set(next, { list: key, at: end, after: last.id, born, age });
    }
    const items =
      WITH_ROWS[document] === 'parents'
        ? parentsOf(list.of, rows, columns ?? [], wanted, path)
        : rowsOf(list.of, rows, columns ?? [], wanted, document === 'page_levels');
    return { cursor: next, items };
  }

  /** `boards(ids:)`: `state` is `active` unless asked; the kind of hierarchy hides nothing here. */
  const active = (id: Json | undefined): Board[] =>
    boards.filter((one) => one.id === id && one.visible && one.state === 'active');

  const typesOf = (of: Board): JsonObject[] =>
    of.columns.map(({ id, type, archived }) => ({ id, type, archived }));
  const rollupOf = ({ rollup }: Column): JsonObject => ({
    calculated: rollup === null ? null : { function: rollup },
  });
  /** The columns beside a page of every level: only there the text asks for the rollup. */
  const levelTypesOf = (of: Board): JsonObject[] =>
    of.columns.map((one) => ({
      id: one.id,
      type: one.type,
      archived: one.archived,
      capabilities: rollupOf(one),
    }));
  const subtasksOf = (of: Board, titled: boolean): JsonObject[] =>
    of.columns
      .filter((one) => one.type === 'subtasks' && !one.archived)
      .map((one) => ({
        id: one.id,
        ...(titled && { title: one.title }),
        settings: settingsOf(one, switches.oldSettings),
      }));
  const guardOf = (of: Board, titled: boolean): JsonObject => ({
    id: of.id,
    state: of.state,
    type: of.type,
    hierarchy_type: of.hierarchy,
    items_count: countOf(of),
    groups: of.groups.map(({ id, title }) => ({ id, ...(titled && { title }) })),
  });
  function countOf(of: Board): number | null {
    if (of.count !== undefined) return of.count;
    // On a board of subitems every row is under one of another board.
    if (switches.countsEveryLevel || of.type === 'sub_items_board') return of.items.length;
    return of.items.filter((row) => row.parent === null).length;
  }
  const childOf = (id: Json | undefined): JsonObject[] =>
    active(id).map((one) => ({ id: one.id, state: one.state, columns: typesOf(one) }));

  /** A page of a list by number, the first being 1. */
  function byNumber<T>(
    all: readonly T[],
    page: Json | undefined,
    limit: number,
    most: number,
  ): T[] {
    if ((page as number) < 1 || limit < 1 || limit > most) {
      throw new Refusal('InvalidArgumentException');
    }
    return all.slice(((page as number) - 1) * limit, (page as number) * limit);
  }

  /** What each document gives, beside `me`. The errors go to `errors`: the rest of the answer stays. */
  function dataFor(question: Asked, cost: number, errors: JsonObject[]): JsonObject {
    const { document, variables } = question;
    const { board: id, parent, child, group, limit, page, before } = variables;
    const wanted = wantedBy(documents[document]);
    const complexity = { query: cost };
    const statusOf = (code: MondayError) => switches.forms[code] ?? ERRORS[code].status;

    /** Runs one part; an error in it makes the part null, as in any GraphQL answer. */
    const part = <T extends Json>(work: () => T): T | null => {
      try {
        return work();
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        errors.push(errorOf(error.code, statusOf(error.code), error.path));
        return null;
      }
    };

    switch (document) {
      case 'objects':
      case 'objects_next': {
        const listed = boards.filter(
          (one) => one.visible && one.state === 'active' && wanted.kinds.includes(one.hierarchy),
        );
        // No page names a largest page of boards: 100 is assumed.
        const size = Math.min(limit as number, switches.boardsAPage ?? 100);
        const pageOf = (n: Json | undefined) => byNumber(listed, n, size, 100);
        return {
          boards: part(() =>
            pageOf(page).map((one) => ({
              id: one.id,
              name: one.name,
              type: one.type,
              hierarchy_type: one.hierarchy,
              items_count: countOf(one),
              columns: subtasksOf(one, true),
            })),
          ),
          ...(document === 'objects_next' && {
            before: part(() => pageOf(before).map((one) => ({ id: one.id }))),
          }),
        };
      }
      case 'users':
      case 'users_next': {
        const listed = users.filter((one) => wanted.statuses.includes(one.status));
        const pageOf = (n: Json | undefined) => byNumber(listed, n, limit as number, 1_000);
        return {
          users: part(() => pageOf(page).map((one) => ({ ...one }))),
          ...(document === 'users_next' && {
            before: part(() => pageOf(before).map((one) => ({ id: one.id }))),
          }),
        };
      }
      case 'fields':
      case 'fields_child':
        return {
          boards: active(id).map((one) => ({
            ...guardOf(one, true),
            name: one.name,
            columns: one.columns.map((known) => ({
              id: known.id,
              title: known.title,
              type: known.type,
              archived: known.archived,
              settings: settingsOf(known, switches.oldSettings),
              capabilities: rollupOf(known),
            })),
          })),
          ...(document === 'fields_child' && {
            parent: active(parent).map((one) => ({
              id: one.id,
              state: one.state,
              subtasks: subtasksOf(one, false),
            })),
          }),
        };
      case 'account':
        return {};
      case 'items': {
        const ids = variables.ids as string[];
        const rows = part(() => {
          if (ids.length > 100) throw new Refusal('InvalidArgumentException', ['items']);
          const names = new Set(ids);
          const from = boards.filter(
            (one) => one.visible && (one.state === 'active' || !wanted.activeOnly),
          );
          return from
            .flatMap((one) => {
              const some = one.items.filter((row) => names.has(row.id));
              const { columns = [] } = variables;
              return some.length === 0 ? [] : rowsOf(one, some, columns, wanted, false);
            })
            .slice(0, wanted.itemLimit);
        });
        return { items: rows, child: childOf(child) };
      }
      default: {
        const grouped = document === 'page_group' || document === 'children_group';
        const children = WITH_ROWS[document] === 'parents';
        const found = active(id).map((one, i) =>
          part((): JsonObject => {
            const columns = document === 'page_levels' ? levelTypesOf(one) : typesOf(one);
            const path: Path = { at: ['boards', i, 'items_page'], errors: [] };
            const start = {
              ...guardOf(one, false),
              ...(children ? { subtasks: subtasksOf(one, false) } : { columns }),
            };
            const pageIn = (of: string | null, at: Path['at']) => {
              path.at = at;
              return itemsPage(one, of, question, wanted, path);
            };
            const whole = grouped
              ? {
                  ...start,
                  // A group that is gone is no error: the list is empty.
                  one: one.groups
                    .filter((known) => known.id === group)
                    // An error in it makes the group null, and the board stays.
                    .map((known) =>
                      part(() => ({
                        id: known.id,
                        items_page: pageIn(known.id, ['boards', i, 'one', 0, 'items_page']),
                      })),
                    ),
                }
              : { ...start, items_page: pageIn(null, ['boards', i, 'items_page']) };
            const code = 'FIELD_LIMIT_EXCEEDED';
            errors.push(...path.errors.map((at) => errorOf(code, statusOf(code), at)));
            return whole;
          }),
        );
        return { complexity, boards: found, ...(children && { child: childOf(child) }) };
      }
    }
  }

  // ----- limits

  /** The points of a question, by the rows it asks for: worked out before it is answered. */
  function costOf({ document, variables }: Asked): number {
    if (WITH_ROWS[document] === undefined) return 10;
    const rows = document === 'items' ? (variables.ids as string[]).length : variables.limit;
    return 10 + (rows as number) * switches.rowCost;
  }

  /** The two headers every answer of the API has. `over`: the limit that was exceeded. */
  function limitHeaders(over: MondayError | null): Record<string, string> {
    const { calls, budget, resetGiven } = switches;
    const reset = Math.max(1, Math.ceil((minute.from + MINUTE_MS - now()) / 1_000));
    const state = (name: string, left: number, code: MondayError, always: boolean) => {
      const met = over === code;
      const t = met || always ? `;t=${met && name === 'concurrency' ? waitOf(code) : reset}` : '';
      return `"${name}";r=${met ? 0 : Math.max(0, left)}${t}`;
    };
    // "When a limit is exceeded, the remaining value drops to `0`": said of every limit.
    const empty = over === 'COMPLEXITY_BUDGET_EXHAUSTED' && !switches.budgetLeftShown;
    const points = empty ? 0 : budget - minute.points;
    return {
      'ratelimit-policy': `"minuteRate";q=${calls};w=60, "concurrency";q=100;qu="concurrent-requests", "complexityMinute";q=${budget};w=60;qu="content-bytes"`,
      ratelimit: [
        state('minuteRate', calls - minute.calls, 'Rate Limit Exceeded', false),
        state('concurrency', 99, 'maxConcurrencyExceeded', false),
        `"complexityMinute";r=${Math.max(0, points)}${resetGiven ? `;t=${reset}` : ''}`,
      ].join(', '),
    };
  }

  function reply(status: number, body: JsonObject, over: MondayError | null = null): TestReply {
    const wait = over === null ? null : waitOf(over);
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...limitHeaders(over),
      ...(wait !== null && { 'retry-after': String(wait) }),
    };
    for (const [name, value] of Object.entries(switches.headers)) {
      if (value === null) delete headers[name.toLowerCase()];
      else headers[name.toLowerCase()] = value;
    }
    return { status, headers, body: JSON.stringify(body) };
  }

  const END = { account_id: Number(ACCOUNT.id), extensions: { request_id: 'r-0001' } };

  function refused(code: MondayError, failure?: Failure, data?: JsonObject): TestReply {
    const status = failure?.status ?? switches.forms[code] ?? ERRORS[code].status;
    const beside: JsonObject = data === undefined ? {} : { data };
    if (failure?.old === true) {
      const { message } = ERRORS[code];
      const old = { error_code: code, error_message: message, error_data: {}, status_code: status };
      return reply(status, { ...beside, ...old, account_id: END.account_id }, code);
    }
    return reply(status, { ...beside, errors: [errorOf(code, status)], ...END }, code);
  }

  function answer(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply {
    const { headers, method, url, body } = req;
    if (headers.host !== HOST || method !== 'POST' || url !== PATH) {
      return { status: 404, headers: { 'content-type': 'text/plain' }, body: 'Not found' };
    }
    if (now() - minute.from >= MINUTE_MS) minute = { from: now(), calls: 0, points: 0 };
    // Bare: with `Bearer` in front it is another kind of token.
    if (!tokens.has(headers.authorization ?? '')) return refused('Unauthorized');
    if (!knownVersion(headers['api-version'])) return refused('API_VERSION_REQUIRED');
    if (!/^application\/json\b/.test(headers['content-type'] ?? '')) return refused('Bad request');
    const question = askedIn(body, documents);
    if (question === null) return refused('Bad request');
    asked.push(question);
    if (minute.calls >= switches.calls) return refused('Rate Limit Exceeded');
    minute.calls += 1;

    const { document } = question;
    const failure = failures.find((one) => one.left > 0 && (one.on?.includes(document) ?? true));
    if (failure !== undefined) {
      failure.left -= 1;
      if (failure.withData !== true) return refused(failure.code, failure);
      return refused(failure.code, failure, wholeData(question, 10, []));
    }

    const cost = costOf(question);
    if (cost > QUERY_COST) return refused('REQUEST_MAX_COMPLEXITY_EXCEEDED');
    if (cost > switches.budget - minute.points) return refused('COMPLEXITY_BUDGET_EXHAUSTED');
    minute.points += cost;

    const errors: JsonObject[] = [];
    const data = wholeData(question, cost, errors);
    const [first] = errors;
    if (first === undefined) return reply(200, rewritten({ data, ...END }, question));
    const code = (first.extensions as JsonObject).code as MondayError;
    const status = switches.forms[code] ?? ERRORS[code].status;
    return reply(status, rewritten({ data, errors, ...END }, question), code);
  }

  const wholeData = (question: Asked, cost: number, errors: JsonObject[]): JsonObject => ({
    me:
      question.document === 'account'
        ? { id: ME, name: 'Ada Lindqvist', account: { ...ACCOUNT } }
        : { id: ME },
    ...dataFor(question, cost, errors),
  });
  const rewritten = (body: JsonObject, question: Asked): JsonObject =>
    switches.rewrite === null ? body : switches.rewrite(body, question);

  // ----- changing

  /** The item and all below it on its own board: they move and go together. */
  function blockOf(of: Board, one: Item): Item[] {
    const ids = new Set([one.id]);
    return of.items.filter((row) => {
      if (row.parent !== null && ids.has(row.parent)) ids.add(row.id);
      return ids.has(row.id);
    });
  }
  const without = (list: readonly Item[], some: readonly Item[]): Item[] => {
    const gone = new Set(some);
    return list.filter((row) => !gone.has(row));
  };
  /** After the last row that `test` holds for; at the end when there is none. */
  function placeAfter(of: Board, test: (row: Item) => boolean): number {
    const last = of.items.findLastIndex(test);
    return last === -1 ? of.items.length : last + 1;
  }
  function removeItem(of: Board, one: Item): void {
    const gone = blockOf(of, one);
    of.items = without(of.items, gone);
    const child = childBoardOf(of);
    if (child === undefined || child === of) return;
    const ids = new Set(gone.map((row) => row.id));
    child.items = child.items.filter((row) => row.parent === null || !ids.has(row.parent));
  }
  const move = <T extends { id: string }>(list: T[], id: string, to: number): void => {
    const from = list.findIndex((one) => one.id === id);
    if (from === -1) throw new Error(`monday fake: no ${id} in the list`);
    list.splice(to, 0, ...list.splice(from, 1));
  };

  const world: MondayWorld = {
    switches,
    asked,
    clock: {
      now,
      advance(ms) {
        ahead += ms;
      },
      follow(clock) {
        source = () => clock().getTime();
        ahead = 0;
      },
    },
    answer,
    fail(failure) {
      failures.push({ ...failure, left: failure.times ?? 1 });
    },

    addBoard(more = {}, to = 0) {
      const id = newId();
      const columns = [column('text', 'Text', 'text')];
      boards.splice(to, 0, { ...board(id, `Board ${id}`, columns, []), ...more });
      return id;
    },
    changeBoard(id, change) {
      Object.assign(boardOf(id), change);
    },
    removeBoard(id) {
      const gone = boardOf(id);
      const child = childBoardOf(gone);
      for (const one of new Set([gone, ...(child === undefined ? [] : [child])])) {
        boards.splice(boards.indexOf(one), 1);
      }
    },
    addUser(name, to = 0) {
      const id = newId();
      users.splice(to, 0, { ...user(5000, name, 'member'), id });
      return id;
    },
    moveInList(list, id, to) {
      if (list === 'boards') move(boards, id, to);
      else move(users, id, to);
    },

    addField(object) {
      const of = boardOf(object);
      // In front of the others, so that everything else moves.
      of.columns.splice(1, 0, column('added', 'Added', 'text'));
      for (const row of of.items) row.cells.set('added', 'new');
    },
    changeColumn(object, id, change) {
      const one = columnOf(object, id);
      if (change.archived !== undefined) one.archived = change.archived;
      if (change.type === undefined || change.type === one.type) return;
      Object.assign(one, { type: change.type, settings: {}, labels: [], rollup: null });
      const samples: Record<string, Json> = { text: 'new', long_text: 'new', numbers: '1' };
      for (const row of boardOf(object).items) row.cells.set(id, samples[change.type] ?? null);
    },
    removeColumn(object, id) {
      const of = boardOf(object);
      of.columns.splice(of.columns.indexOf(columnOf(object, id)), 1);
    },
    setLabel(object, columnId, label) {
      const { labels } = columnOf(object, columnId);
      const at = labels.findIndex((one) => one.id === label.id);
      labels.splice(at === -1 ? labels.length : at, at === -1 ? 0 : 1, label);
    },
    removeLabel(object, columnId, id) {
      const one = columnOf(object, columnId);
      one.labels = one.labels.filter((label) => label.id !== id);
    },
    setGroup(object, id, title) {
      const { groups } = boardOf(object);
      const known = groups.find((group) => group.id === id);
      if (known === undefined) groups.push({ id, title });
      else known.title = title;
    },
    removeGroup(object, id) {
      const of = boardOf(object);
      of.groups = of.groups.filter((group) => group.id !== id);
      for (const row of of.items.filter((one) => one.group === id)) removeItem(of, row);
    },

    addRows(object, count, more = {}) {
      const of = boardOf(object);
      const { parent = null } = more;
      const over = parent === null ? undefined : of.items.find((row) => row.id === parent);
      const group = more.group ?? over?.group ?? of.groups[0]?.id ?? 'topics';
      const at = more.old === true ? zTime(0) : stampNow();
      const rows = range(1, count).map(() => {
        const id = newId();
        const times = { created: at, updated: at };
        return item(id, more.name ?? `Row ${id}`, 0, more.cells, { ...times, group, parent });
      });
      const below = new Set(over === undefined ? [] : blockOf(of, over));
      const end = placeAfter(of, (row) =>
        over === undefined ? row.group === group : below.has(row),
      );
      of.items = [...of.items.slice(0, more.to ?? end), ...rows, ...of.items.slice(more.to ?? end)];
      return rows.map((row) => row.id);
    },
    editRow(id, change) {
      const { item: one } = placeOf(id);
      const { name, cells } = change;
      if (name !== undefined) one.name = name;
      for (const [key, raw] of Object.entries(cells ?? {})) one.cells.set(key, raw);
      one.updated = stampNow();
    },
    moveRow(id, where) {
      const { board: from, item: one } = placeOf(id);
      const block = blockOf(from, one);
      const to = where.board === undefined ? from : boardOf(where.board);
      from.items = without(from.items, block);
      if (where.board !== undefined) {
        one.parent = null;
        for (const row of block) row.group = where.group ?? to.groups[0]?.id ?? 'topics';
      } else if (where.group !== undefined) {
        for (const row of block) row.group = where.group;
      }
      let end = placeAfter(to, (row) => row.group === one.group);
      if (where.parent !== undefined) {
        const over = to.items.find((row) => row.id === where.parent);
        const below = new Set(over === undefined ? [] : blockOf(to, over));
        one.parent = where.parent;
        end = placeAfter(to, (row) => below.has(row) || row.parent === where.parent);
      }
      to.items.splice(where.to ?? end, 0, ...block);
      if (switches.movesTouch) one.updated = stampNow();
    },
    deleteRow(objectOrList, id) {
      if (objectOrList === 'users') {
        const at = users.findIndex((one) => one.id === id);
        if (at === -1) throw new Error(`monday fake: no user ${id}`);
        users.splice(at, 1);
        return;
      }
      const of = boardOf(objectOrList);
      const one = of.items.find((row) => row.id === id);
      if (one === undefined) throw new Error(`monday fake: no item ${id} in ${objectOrList}`);
      removeItem(of, one);
    },
    // No list here has a mark, so nothing can change by one.
    change() {},
    expireMarks() {},
    expireCursors() {
      age += 1;
    },
  };
  return world;
}

/** One answer of a fresh vendor. */
export const answerMonday = (req: RecordedRequest, tokens: ReadonlySet<string>) =>
  mondayWorld().answer(req, tokens);

// ---------- what the kit expects, written out by hand ----------

const iso = moment;
/** The key of the field that holds the item's id: no column id has a point in it. */
export const ID_FIELD = 'item.id';
const RAW = { id: 'id', text: 'name', textColumn: 'name' };
const OWN = ['id', 'name', 'created_at', 'updated_at'] as const;

type Cells = Record<string, Cell>;
/** A row made at a minute and changed half an hour later, with our own columns and `cells`. */
const madeAt = (id: string, name: string, minute: number, cells: Cells): FakeRow => ({
  id,
  changedAt: iso(minute + 30),
  cells: { id, name, created_at: iso(minute), updated_at: iso(minute + 30), ...cells },
});
const object = (key: string, columns: readonly string[], rows: FakeRow[]): FakeObject => ({
  key,
  idField: ID_FIELD,
  changes: 'full',
  paging: 'cursor',
  columns,
  rows,
  raw: RAW,
});

const orders = object(
  BOARDS.orders,
  [...OWN, 'group', 'Ref'],
  range(1, ORDER_COUNT).map((n) =>
    madeAt(orderId(n), `Order ${n}`, n, {
      group: n <= 1_000 ? 'Open' : 'Done',
      Ref: n % 7 === 0 ? null : `R-${n}`,
    }),
  ),
);

/** The columns of the small board that hold something other than nothing in an empty row. */
const EMPTY_ROW: Cells = {
  Reference: null,
  Notes: null,
  Price: null,
  Quantity: null,
  Stage: null,
  Services: null,
  Tags: null,
  Due: null,
  Period: null,
  Period_until: null,
  Week: null,
  Week_until: null,
  Opens: null,
  Approved: 'false',
  Owners: null,
  'Old owner': null,
  Team: null,
  Assigned: null,
  Email: null,
  Email_text: null,
  Phone: null,
  Website: null,
  Website_text: null,
  Place: null,
  Country: null,
  Rating: null,
  Votes: '0',
  Colour: null,
  Zone: null,
  Customer: null,
  Companies: null,
  Task: null,
  After: null,
  Time: '0',
  Ticket: null,
  Section: null,
  'New kind': null,
  name_2: null,
  Builder: null,
};
const everyType = object(
  BOARDS.everyType,
  [...OWN, 'group', ...Object.keys(EMPTY_ROW)],
  [
    madeAt('8200000001', 'Garden shed', 10, {
      group: 'Open',
      Reference: 'A-1',
      Notes: 'First line\nSecond line',
      Price: '98.50',
      Quantity: '0',
      Stage: 'Won',
      Services: 'Build/fit|Design',
      Tags: 'urgent|north/south',
      Due: '2026-06-15T09:00:00.000Z',
      Period: '2026-03-01',
      Period_until: '2026-03-15',
      Week: '2026-03-16',
      Week_until: '2026-03-22',
      Opens: '14:30',
      Approved: 'true',
      Owners: '5001',
      'Old owner': 'Ada Lindqvist',
      Team: 'Night shift',
      Assigned: 'Ada Lindqvist',
      Email: 'shed@example.com',
      Email_text: 'The shed',
      Phone: '+46701740605',
      Website: 'https://example.com/shed',
      Website_text: 'The shed',
      Place: 'Main Street 1, Lund',
      Country: 'SE',
      Rating: '4',
      Votes: '3',
      Colour: '#FF5733',
      Zone: 'Europe/Stockholm',
      Customer: '8300000001|9007199254740993117',
      Companies: '8300000002|8400000001',
      Task: '8610000001',
      After: '8200000002',
      // Minutes; the vendor counts seconds.
      Time: '90',
      Ticket: null,
      Section: 'Open',
      'New kind': 'three up',
      name_2: 'Own name',
      Builder: 'Bo',
    }),
    madeAt('8200000002', 'Empty row', 10, { ...EMPTY_ROW, group: 'Open' }),
    madeAt('8200000003', 'Åse Østgård – 李 👩‍🔧', 10, {
      ...EMPTY_ROW,
      group: 'Later',
      Reference: '"quoted" \\ and |bar|',
      Notes: LONG_TEXT,
      Quantity: '12345678901234567890',
      Stage: 'Lost/gone',
      Services: 'Old service',
      Due: '2026-06-15T22:30:00.000Z',
      Opens: '07:05',
      Owners: '5002',
      Email: 'ase@example.com',
      Website: 'https://example.com/ase',
      Customer: '8999999901',
    }),
    madeAt('8200000004', 'Several people', 10, {
      ...EMPTY_ROW,
      group: 'Later',
      Quantity: '0.1',
      Due: '2026-06-15',
      Owners: '5003|5001|5004',
    }),
  ],
);
const everyTypeChildren = object(
  EVERY_TYPE_CHILDREN,
  [...OWN, 'parent_item', 'Part'],
  range(1, 3).map((n) =>
    madeAt(`820100000${n}`, `Part ${n}`, 50 + n, { parent_item: '8200000001', Part: `P-${n}` }),
  ),
);

/** Of an item with levels below, the columns with a rollup are empty: their parts are rows too. */
const SUMS_LEFT_OUT: Cells = { Status: null, Cost: null, Due: null, Plan: null, Plan_until: null };
const projects = object(
  BOARDS.projects,
  [...OWN, 'group', 'parent_item', ...Object.keys(SUMS_LEFT_OUT), 'Priority', 'Note'],
  [
    madeAt('8500000001', 'House', 100, {
      ...SUMS_LEFT_OUT,
      group: 'Now',
      parent_item: null,
      Priority: 'Won',
      Note: 'top',
    }),
    madeAt('8500000002', 'Walls', 101, {
      ...SUMS_LEFT_OUT,
      group: 'Now',
      parent_item: '8500000001',
      Priority: 'Asked',
      Note: null,
    }),
    madeAt('8500000003', 'North wall', 102, {
      group: 'Now',
      parent_item: '8500000002',
      Status: 'Won',
      Cost: '100',
      Due: '2026-05-01',
      Plan: '2026-04-01',
      Plan_until: '2026-04-20',
      Priority: null,
      Note: null,
    }),
    madeAt('8500000004', 'South wall', 103, {
      group: 'Now',
      parent_item: '8500000002',
      Status: 'Lost/gone',
      Cost: '25.5',
      Due: '2026-05-09',
      Plan: '2026-04-10',
      Plan_until: '2026-05-09',
      Priority: null,
      Note: null,
    }),
    madeAt('8500000005', 'Roof', 104, {
      group: 'Now',
      parent_item: '8500000001',
      Status: 'Won',
      Cost: '40',
      Due: '2026-06-01T10:00:00.000Z',
      Plan: '2026-05-10',
      Plan_until: '2026-06-01',
      Priority: 'Lost/gone',
      Note: null,
    }),
    madeAt('8500000006', 'Fence', 105, {
      group: 'Next',
      parent_item: null,
      Status: 'Asked',
      Cost: '12',
      Due: '2026-07-01',
      Plan: '2026-06-20',
      Plan_until: '2026-07-01',
      Priority: null,
      Note: 'no levels below',
    }),
  ],
);

// A job with tasks keeps its own stage and hours: nothing is calculated on a classic board.
const jobs = object(
  BOARDS.jobs,
  [...OWN, 'group', 'Stage', 'Hours'],
  range(1, 12).map((n) =>
    madeAt(jobId(n), `Job ${n}`, 199 + n, {
      group: 'Open',
      Stage: n % 2 === 1 ? 'Won' : 'Asked',
      Hours: String(n - 1),
    }),
  ),
);
/** The first and the last task of each job that has some. */
const JOB_TASKS: readonly [job: number, from: number, to: number][] = [
  [1, 1, 3],
  [3, 4, 30],
  [4, 31, 31],
  [6, 32, 33],
  [9, 34, 37],
  [12, 38, 38],
];
const jobChildren = object(
  JOB_CHILDREN,
  [...OWN, 'parent_item', 'Status', 'Day'],
  JOB_TASKS.flatMap(([job, from, to]) =>
    range(from, to).map((n) =>
      madeAt(taskId(n), `Task ${n}`, 299 + n, {
        parent_item: jobId(job),
        Status: n % 2 === 1 ? 'Lost/gone' : 'Won',
        Day: '2026-04-02',
      }),
    ),
  ),
);

const support = object(
  BOARDS.support,
  [...OWN, 'group', 'Question'],
  range(1, 24).map((n) =>
    madeAt(ticketId(n), `Ticket ${n}`, 400 + n, {
      group: n <= 8 ? 'New' : n <= 16 ? 'North/South' : 'Closed',
      Question: `Q ${n}?`,
    }),
  ),
);

const withEmail = (
  key: string,
  rows: [id: string, name: string, minute: number, Email: string][],
) =>
  object(
    key,
    [...OWN, 'group', 'Email', 'Email_text'],
    rows.map(([id, name, minute, Email]) =>
      madeAt(id, name, minute, { group: 'Open', Email, Email_text: null }),
    ),
  );
const customers = withEmail(BOARDS.customers, [
  ['8300000001', 'Almby Gård', 500, 'almby@example.com'],
  ['8300000002', 'Bro & Co', 501, 'bro@example.com'],
  ['9007199254740993117', 'Dal AB', 502, 'dal@example.com'],
]);
const suppliers = withEmail(BOARDS.suppliers, [
  ['8400000001', 'Ek Timber', 510, 'ek@example.com'],
  ['8400000002', 'Fors Steel', 511, 'fors@example.com'],
]);
const partners = withEmail(BOARDS.partners, [
  ['8800000001', 'Gran Studio', 520, 'gran@example.com'],
]);
const salaries = object(
  BOARDS.salaries,
  [...OWN, 'group', 'Month'],
  [
    madeAt('8810000001', 'Ada Lindqvist', 530, { group: 'Open', Month: '41000' }),
    madeAt('8810000002', 'Bo Ekman', 531, { group: 'Open', Month: '39500' }),
  ],
);
// An archived column is no field.
const assets = object(
  BOARDS.assets,
  [...OWN, 'group', 'In use'],
  [
    madeAt('8820000001', 'Van', 540, { group: 'Open', 'In use': 'true' }),
    madeAt('8820000002', 'Crane', 541, { group: 'Open', 'In use': 'false' }),
  ],
);

const expectedUser = (id: number, name: string, role: string, active = true): SourceUser => ({
  id: String(id),
  name,
  email: `user${id}@example.com`,
  active,
  role,
});

/**
 * What `objects` and `fields` must say, each summed over a complete list (the table in TIMPVDS03a).
 * The kit compares only what `read` says, which is `mondayFake.notices`.
 */
export const LIST_NOTICES: Record<'objects' | 'fields', readonly SourceNotice[]> = {
  objects: [{ code: 'boards_left_out', count: 100 }],
  fields: [
    // Two mirrors, six formulas, a progress, a number and a button.
    { code: 'columns_calculated', object: BOARDS.everyType, count: 11 },
    // The last update, the log, the item's id and the subitems.
    { code: 'columns_held_elsewhere', object: BOARDS.everyType, count: 4 },
    { code: 'columns_held_elsewhere', object: BOARDS.projects, count: 1 },
    { code: 'columns_held_elsewhere', object: BOARDS.jobs, count: 1 },
    { code: 'columns_with_files', object: BOARDS.everyType, count: 3 },
    ...['Old owner', 'Assigned', 'Ticket', 'Section', 'New kind'].map((name) => ({
      code: 'column_type_unknown',
      object: BOARDS.everyType,
      column: name,
      count: 1,
    })),
    {
      code: 'links_to_several_boards',
      object: BOARDS.everyType,
      column: 'Companies',
      count: 2,
    },
    { code: 'number_unit', object: BOARDS.everyType, column: 'Price', count: 1 },
  ],
};

const questionOf = (req: RecordedRequest): Asked | null => askedIn(req.body);
const child = (id: string) => ({ board: BOARDS.jobs, child: id });

/** The rows of an answer, changed one by one, and where it says to go on. */
function editPage(page: Json | undefined, change: AnswerChange, parents: boolean): Json {
  if (!isObject(page)) return page ?? null;
  const row = change.row ?? ((given: JsonObject) => given);
  const items = (change.noRows ? [] : (page.items as JsonObject[])).map((one) => {
    if (!parents) return row(one);
    if (!Array.isArray(one.subitems)) return one;
    // A changed id stands in the list of ids too, as it would at the vendor.
    const ids = new Map<Json | undefined, Json | undefined>();
    const subitems = (one.subitems as JsonObject[]).map((given) => {
      const made = row(given);
      ids.set(given.id, made.id ?? given.id);
      return made;
    });
    const links = (one.links as JsonObject[]).map((link) => ({
      ...link,
      subitems_ids: (link.subitems_ids as Json[]).map((id) => ids.get(id) ?? id),
    }));
    return { ...one, links, subitems };
  });
  return { ...page, items, ...(change.next !== undefined && { cursor: change.next }) };
}

export const mondayFake: SourceFake = {
  hosts: [HOST],
  entries: [{ connector: 'monday', settings: {}, secrets: { token: MONDAY_TOKEN } }],
  world: () => mondayWorld(),
  account: { id: '1200345', label: 'Harbour Tools' },
  objects: [
    orders,
    everyType,
    everyTypeChildren,
    projects,
    jobs,
    jobChildren,
    support,
    customers,
    suppliers,
    partners,
    salaries,
    assets,
  ],
  users: [
    expectedUser(5001, 'Ada Lindqvist', 'admin'),
    expectedUser(5002, 'Bo Ekman', 'member'),
    expectedUser(5003, 'Cilla Fors', 'guest'),
    expectedUser(5004, 'Dag Holm', 'member', false),
    // Asked in, and not yet there.
    expectedUser(5005, 'Elsa Lund', 'view_only', false),
    ...range(5006, 5512).map((id) => expectedUser(id, `Person ${id}`, 'member')),
  ],
  offsetLists: ['users'],
  notices: [
    // The items with levels below: House and Walls.
    ...['Status', 'Cost', 'Due', 'Plan'].map((name) => ({
      code: 'cells_calculated',
      object: BOARDS.projects,
      column: name,
      count: 2,
    })),
    { code: 'teams_left_out', object: BOARDS.everyType, column: 'Owners', count: 2 },
  ],
  params: {},
  inputs: {
    import_objects: [
      { limit: 100, page: 1 },
      { limit: 50, page: 3 },
    ],
    import_fields: [{ board: BOARDS.jobs }, { board: BOARDS.jobsChild, parent: BOARDS.jobs }],
    import_page: [
      { board: BOARDS.orders, limit: 100, columns: ['ref'] },
      { board: BOARDS.orders, limit: 500, columns: ['ref'], cursor: 'TVN3MSw3' },
      { board: BOARDS.projects, limit: 100, columns: ['status'], all_levels: true },
      { board: BOARDS.support, limit: 100, columns: ['text'], group: 'closed' },
    ],
    import_children: [
      { ...child(BOARDS.jobsChild), limit: 100, columns: ['status'] },
      { ...child(BOARDS.jobsChild), limit: 1, columns: [], group: 'topics', cursor: 'TVN3MSw3' },
    ],
    import_items: [{ ids: ['8610000001'], child: BOARDS.jobsChild, columns: ['status'] }],
    import_users: [
      { limit: 500, page: 1 },
      { limit: 500, page: 2 },
    ],
    import_account: [{}],
  },
  paths: [],
  posts: [{ path: PATH, allows: (body) => askedIn(body) !== null }],
  freeText: ['name', 'title', 'label', 'text', 'url_text', 'address'],
  ids: ['id'],
  asked(req) {
    const question = questionOf(req);
    if (question === null || WITH_ROWS[question.document] === undefined) return null;
    const { limit, ids } = question.variables;
    return question.document === 'items' ? (ids as Json[]).length : (limit as number);
  },
  edit(req, body, change) {
    const question = questionOf(req);
    const { data } = body;
    if (question === null || !isObject(data)) return body;
    const form = WITH_ROWS[question.document];
    if (form === undefined) return body;
    if (form === 'items') {
      const row = change.row ?? ((given: JsonObject) => given);
      // Null beside an error: there is nothing to write into.
      if (!Array.isArray(data.items)) return body;
      const items = change.noRows ? [] : (data.items as JsonObject[]).map(row);
      return { ...body, data: { ...data, items } };
    }
    // A board or a group is null beside an error; there is nothing to write into.
    const pageIn = (holder: Json): Json =>
      isObject(holder)
        ? { ...holder, items_page: editPage(holder.items_page, change, form === 'parents') }
        : holder;
    const boards = (data.boards as Json[]).map((one) =>
      isObject(one) && Array.isArray(one.one) ? { ...one, one: one.one.map(pageIn) } : pageIn(one),
    );
    return { ...body, data: { ...data, boards } };
  },
};
