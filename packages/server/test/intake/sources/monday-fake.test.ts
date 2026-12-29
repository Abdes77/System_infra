// The made-up monday.com of fakes/monday.ts, held against the vendor's pages: its query texts are
// parsed and validated with `graphql` against a schema written from those pages, its answers have
// exactly the members the texts ask for, and it is no kinder than autobuild/archive/TIMPVD/VENDOR_FACTS.md says
// the vendor is. No request goes to the vendor.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { buildSchema, executeSync, parse, validate } from 'graphql';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { isoTime } from '../../../src/intake/sources/index.ts';
import {
  answerMonday,
  BOARDS,
  DOCUMENTS,
  type DocumentName,
  type Documents,
  EVERY_TYPE_CHILDREN,
  JOB_CHILDREN,
  LIST_NOTICES,
  LONG_TEXT,
  MONDAY_TOKEN,
  type MondayError,
  type MondayWorld,
  mondayFake,
  mondayWorld,
  ORDER_COUNT,
} from './fakes/monday.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// ---------- the schema, from the vendor's pages: only what is asked for ----------

const VALUES: Record<string, string> = {
  StatusValue: 'index: Int label: String',
  BatteryValue: 'battery_value: [BatteryValueItem!]!',
  DropdownValue: 'values: [DropdownValueOption!]!',
  TagsValue: 'tags: [Tag!]!',
  PeopleValue: 'persons_and_teams: [PeopleEntity!]',
  BoardRelationValue: 'linked_item_ids: [ID!]!',
  DependencyValue: 'linked_item_ids: [ID!]!',
  SubtasksValue: 'subitems_ids: [ID!]!',
  DateValue: 'date: String time: String',
  TimelineValue: 'from: Date to: Date',
  WeekValue: 'start_date: Date end_date: Date',
  HourValue: 'hour: Int minute: Int',
  NumbersValue: 'number: Float symbol: String',
  RatingValue: 'rating: Int',
  VoteValue: 'vote_count: Int!',
  TimeTrackingValue: 'duration: Int',
  CheckboxValue: 'checked: Boolean',
  EmailValue: 'email: String label: String',
  PhoneValue: 'phone: String country_short_name: String',
  LinkValue: 'url: String url_text: String',
  LocationValue: 'address: String country: String',
  CountryValue: 'country: Country',
};
const BASE = 'id: ID! type: ColumnType! text: String value: JSON is_leaf: Boolean!';
const PAGED =
  'items_page(limit: Int!, cursor: String, hierarchy_scope_config: String): ItemsResponse!';
const SCHEMA = `scalar JSON scalar Date enum State { active all archived deleted } enum BoardsOrderBy { created_at used_at } enum BoardHierarchy { classic multi_level }
enum BoardObjectType { board custom_object document sub_items_board } enum UserStatus { ACTIVE INACTIVE PENDING } enum ColumnCapability { CALCULATED VISIBILITY }
enum ColumnType { subtasks status name text unsupported } enum Kind { person team agent } enum CalculatedFunction { COUNT_KEYS MAX MIN MIN_MAX NONE SUM UNIQUE_VALUES }
type Query { me: User complexity: Complexity items(ids: [ID!], limit: Int, exclude_nonactive: Boolean): [Item] users(limit: Int, page: Int, status: [UserStatus!]): [User]
  boards(ids: [ID!], limit: Int, page: Int, state: State, order_by: BoardsOrderBy, hierarchy_types: [BoardHierarchy!]): [Board] }
type Complexity { query: Int! } type Account { id: ID! name: String! slug: String! tier: String } type User { id: ID! name: String! email: String! kind: String status: UserStatus! account: Account! }
type Board { id: ID! name: String! state: State! type: BoardObjectType hierarchy_type: BoardHierarchy items_count: Int groups(ids: [String]): [Group] columns(ids: [String], types: [ColumnType!]): [Column] ${PAGED} }
type Group { id: ID! title: String! ${PAGED} } type ItemsResponse { cursor: String items: [Item!]! }
type Column { id: ID! title: String! type: ColumnType! archived: Boolean! settings: JSON capabilities: ColumnCapabilities! } type ColumnCapabilities { calculated: CalculatedCapability } type CalculatedCapability { function: CalculatedFunction! }
type Item { id: ID! name: String! created_at: Date updated_at: Date board: Board group: Group parent_item: Item subitems: [Item]
  column_values(ids: [String!], types: [ColumnType!], capabilities: [ColumnCapability!]): [ColumnValue!]! }
interface ColumnValue { ${BASE} } type BatteryValueItem { key: ID! count: Int! } type DropdownValueOption { id: ID! label: String! }
type PeopleEntity { id: ID! kind: Kind } type Country { code: String! name: String! } type Tag { id: ID! name: String! }
${Object.entries(VALUES)
  .map(([name, own]) => `type ${name} implements ColumnValue { ${BASE} ${own} }`)
  .join('\n')}`;

// ---------- small ways to ask ----------

const TOKENS: ReadonlySet<string> = new Set([MONDAY_TOKEN]);
const NAMES = Object.keys(DOCUMENTS) as DocumentName[];

const requestOf = (body: string, more: Partial<RecordedRequest> = {}): RecordedRequest => ({
  method: 'POST',
  path: '/v2',
  url: '/v2',
  query: {},
  body,
  ...more,
  headers: {
    host: 'api.monday.com',
    authorization: MONDAY_TOKEN,
    'api-version': '2026-10',
    'content-type': 'application/json',
    ...more.headers,
  },
});
const bodyOf = (document: DocumentName, variables: JsonObject): string =>
  JSON.stringify({ query: DOCUMENTS[document], variables });

interface Got {
  status: number;
  headers: Record<string, string>;
  // biome-ignore lint/suspicious/noExplicitAny: an answer is looked into by hand in every test
  body: any;
}
async function send(world: Pick<MondayWorld, 'answer'>, req: RecordedRequest): Promise<Got> {
  const reply = await world.answer(req, TOKENS);
  if ('hang' in reply || typeof reply.body !== 'string') throw new Error('no answer');
  const { status, headers = {}, body } = reply;
  return { status, headers, body: body.startsWith('{') ? JSON.parse(body) : body };
}
const ask = (world: MondayWorld, document: DocumentName, variables: JsonObject): Promise<Got> =>
  send(world, requestOf(bodyOf(document, variables)));
/** The answer of a world that knows another text for one document. */
const askWith = (document: DocumentName, from: string, to: string, variables: JsonObject) => {
  const query = DOCUMENTS[document].replace(from, to);
  if (query === DOCUMENTS[document]) throw new Error('the text was not changed');
  const documents: Documents = { ...DOCUMENTS, [document]: query };
  return send(mondayWorld(documents), requestOf(JSON.stringify({ query, variables })));
};

type Row = JsonObject & { id: string; updated_at: string; column_values: JsonObject[] };
interface PageOf {
  cursor: string | null;
  items: Row[];
}
const pageIn = ({ body }: Got): PageOf => {
  const [board] = body.data.boards;
  return board.one === undefined ? board.items_page : board.one[0].items_page;
};
const codeIn = ({ body }: Got): string => body.errors?.[0]?.extensions?.code;
const idsIn = (rows: readonly JsonObject[]): string[] => rows.map((row) => row.id as string);
const without = (all: readonly string[], gone: readonly string[]) =>
  all.filter((id) => !gone.includes(id));

/** What a complete read of a board's list gives, page by page. */
async function readAll(
  world: MondayWorld,
  document: DocumentName,
  variables: JsonObject,
  between: (pages: number) => void = () => {},
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const got = await ask(world, document, { ...variables, ...(cursor !== null && { cursor }) });
    if (got.body.errors !== undefined) throw new Error(codeIn(got));
    const page = pageIn(got);
    rows.push(...page.items);
    ({ cursor } = page);
    pages += 1;
    between(pages);
  } while (cursor !== null);
  return rows;
}

const columnsOf = async (world: MondayWorld, board: string): Promise<JsonObject[]> =>
  (await ask(world, 'fields', { board })).body.data.boards[0].columns;
const columnIds = async (world: MondayWorld, board: string) =>
  idsIn(await columnsOf(world, board)).filter((id) => id !== 'name');
const valuesOf = (row: Row | undefined) =>
  new Map((row?.column_values ?? []).map((value) => [value.id as string, value]));
const rowOf = (rows: readonly Row[], id: string): Row => {
  const row = rows.find((one) => one.id === id);
  if (row === undefined) throw new Error(`no row ${id}`);
  return row;
};
const ORDERS = { board: BOARDS.orders, limit: 500, columns: ['ref'] };
const JOBS = { board: BOARDS.jobs, child: BOARDS.jobsChild, limit: 100, columns: ['status'] };
const JOBS_PAGE = { board: BOARDS.jobs, limit: 100, columns: ['status'] };
const SUPPORT = { board: BOARDS.support, limit: 5, columns: ['text'] };
const PROJECTS = {
  board: BOARDS.projects,
  limit: 100,
  columns: ['status', 'numbers', 'date', 'timeline', 'status_1', 'text'],
};
const MINUTE = 60_000;

// ---------- the documents ----------

/** One good question for each document. */
const GOOD: Record<DocumentName, JsonObject> = {
  objects: { limit: 100, page: 1 },
  objects_next: { limit: 100, page: 2, before: 1 },
  fields: { board: BOARDS.everyType },
  fields_child: { board: BOARDS.jobsChild, parent: BOARDS.jobs },
  page: { board: BOARDS.everyType, limit: 100, columns: [] },
  page_levels: PROJECTS,
  page_group: { ...SUPPORT, group: 'closed' },
  children: JOBS,
  children_group: { ...JOBS, group: 'topics' },
  items: {
    ids: ['8610000001', '8610000004'],
    child: BOARDS.jobsChild,
    columns: ['status', 'date0'],
  },
  users: { limit: 500, page: 1 },
  users_next: { limit: 500, page: 2, before: 1 },
  account: {},
};
const errorsOf = (text: string): number => validate(buildSchema(SCHEMA), parse(text)).length;

/** The schema with the names of all column types, so that the answers themselves can be checked. */
const ANY_TYPE = SCHEMA.replace(
  'subtasks status name text unsupported',
  `subtasks status name text unsupported long_text numbers dropdown tags date timeline week hour
   checkbox people person team item_assignees email phone link location country rating vote
   color_picker world_clock file doc direct_doc board_relation dependency mirror formula progress
   auto_number item_id creation_log last_updated time_tracking button integration group`,
).concat(`\ntype PlainValue implements ColumnValue { ${BASE} }`);
const TYPE_NAMES: Record<string, string> = {
  board_relation: 'BoardRelationValue',
  time_tracking: 'TimeTrackingValue',
};
function typeNameOf(value: JsonObject): string {
  if ('battery_value' in value) return 'BatteryValue';
  // `links` asks for no type: only the subitems column is there.
  if (value.type === undefined) return 'SubtasksValue';
  const type = String(value.type);
  const name = TYPE_NAMES[type] ?? `${type[0]?.toUpperCase()}${type.slice(1)}Value`;
  return Object.hasOwn(VALUES, name) ? name : 'PlainValue';
}
/** What `graphql` makes of an answer when it is asked the same document: every member, no other. */
function asAsked(document: DocumentName, variables: JsonObject, data: JsonObject) {
  const result = executeSync({
    schema: buildSchema(ANY_TYPE),
    document: parse(DOCUMENTS[document]),
    rootValue: data,
    variableValues: variables,
    fieldResolver: (source, _args, _context, info) => {
      const { key } = info.path;
      if (!Object.hasOwn(source, key)) throw new Error(`the answer has no ${key}`);
      return source[key];
    },
    typeResolver: (value) => typeNameOf(value as JsonObject),
  });
  return JSON.parse(JSON.stringify(result));
}

describe('documents', () => {
  const [{ allows }] = mondayFake.posts as [(typeof mondayFake.posts)[number]];

  it('takes each text with the variables it declares, and `cursor` may be left out', () => {
    for (const name of NAMES)
      expect([name, allows(bodyOf(name, GOOD[name]))]).toEqual([name, true]);
    expect(allows(bodyOf('page', { ...GOOD.page, cursor: 'any "text" \\ at all' }))).toBe(true);
    expect(mondayFake.paths).toEqual([]);
  });

  it('refuses a changed document, a third member and a mutation', () => {
    const variables = GOOD.page;
    const text = DOCUMENTS.page;
    expect(allows(JSON.stringify({ query: `${text} `, variables }))).toBe(false);
    expect(allows(JSON.stringify({ query: text.replace('me { id }', ''), variables }))).toBe(false);
    expect(allows(JSON.stringify({ query: text, variables, operationName: 'x' }))).toBe(false);
    const mutation = 'mutation { delete_board(board_id: 7100000001) { id } }';
    expect(allows(JSON.stringify({ query: mutation, variables: {} }))).toBe(false);
    expect(allows(JSON.stringify({ query: `${text}\n${mutation}`, variables }))).toBe(false);
    // A name given twice, of which a parser keeps only the last.
    const twice = `{"query":${JSON.stringify(mutation)},${bodyOf('page', variables).slice(1)}`;
    expect(JSON.parse(twice).query).toBe(text);
    expect(allows(twice)).toBe(false);
    for (const body of ['', '{', 'null', '[]', '{}', '{"query":"","variables":null}']) {
      expect(allows(body)).toBe(false);
    }
  });

  it('refuses a variable that is missing, not declared or of another kind', () => {
    const wrong: JsonObject[] = [
      { limit: 100, columns: [] },
      { ...GOOD.page, group: 'topics' },
      { ...GOOD.page, board: 7_100_000_001 },
      { ...GOOD.page, board: '1]) { id } } mutation { delete_board(board_id: 1) { id } } #' },
      { ...GOOD.page, board: '007' },
      { ...GOOD.page, limit: '100' },
      { ...GOOD.page, limit: 1.5 },
      { ...GOOD.page, limit: 2 ** 31 },
      { ...GOOD.page, columns: null },
      { ...GOOD.page, columns: [1] },
      { ...GOOD.page, cursor: null },
      { ...GOOD.page, cursor: 3 },
    ];
    for (const variables of wrong) {
      expect([variables, allows(bodyOf('page', variables))]).toEqual([variables, false]);
    }
    expect(allows(bodyOf('items', { ...GOOD.items, ids: '8610000001' }))).toBe(false);
  });

  it('answers a body outside the set with an error, and nothing else', async () => {
    const query = 'query { boards { id name } }';
    const got = await send(mondayWorld(), requestOf(JSON.stringify({ query, variables: {} })));
    expect([got.status, codeIn(got), got.body.data]).toEqual([400, 'Bad request', undefined]);
  });

  it.each(NAMES)('%s is valid by every rule of `graphql`', (name) => {
    expect(validate(buildSchema(SCHEMA), parse(DOCUMENTS[name]))).toEqual([]);
    expect(DOCUMENTS[name]).not.toMatch(/mutation|subscription/);
  });

  const PLANTED: [what: string, document: DocumentName, changes: [from: string, to: string][]][] = [
    ['one field with other arguments', 'page_group', [['one: groups(', 'groups(']]],
    [
      'one name with two types',
      'page',
      [
        ['{ address }', '{ address country }'],
        ['country_value: country', 'country'],
      ],
    ],
    ['a variable not used', 'page', [['$limit: Int!', '$extra: Int, $limit: Int!']]],
    ['a variable not declared', 'page', [['$limit: Int!, ', '']]],
    ['hierarchy_type: for hierarchy_types:', 'objects', [['hierarchy_types:', 'hierarchy_type:']]],
    ['$limit: Int', 'page', [['$limit: Int!', '$limit: Int']]],
  ];
  it.each(PLANTED)('%s is refused', (_what, document, changes) => {
    let text: string = DOCUMENTS[document];
    for (const [from, to] of changes) {
      expect(text).toContain(from);
      text = text.replace(from, to);
    }
    expect(errorsOf(text)).toBeGreaterThan(0);
  });
  it('a missing bracket is refused', () => {
    expect(() => parse(DOCUMENTS.account.slice(0, -1))).toThrow(/Syntax Error/);
  });

  it('every answer has the members its text asks for, of their types, and no other', async () => {
    const world = mondayWorld();
    const all = { board: BOARDS.everyType, limit: 100 };
    const without6 = (await columnIds(world, BOARDS.everyType)).filter((id) => id !== 'formula_6');
    const asked: [DocumentName, JsonObject][] = [
      ...NAMES.map((name): [DocumentName, JsonObject] => [name, GOOD[name]]),
      ['page', { ...all, columns: without6 }],
      ['children', { ...all, child: BOARDS.everyTypeChild, columns: ['text'] }],
      ['fields', { board: BOARDS.projects }],
      ['page', { ...all, board: '7999999999', columns: [] }],
      ['page_group', { ...GOOD.page_group, group: 'gone' }],
    ];
    for (const [name, variables] of asked) {
      const { body } = await ask(world, name, variables);
      expect(body.errors).toBeUndefined();
      expect([name, asAsked(name, variables, body.data)]).toEqual([name, { data: body.data }]);
    }
  });
});

// ---------- the vendor ----------

describe('sign-in', () => {
  const body = bodyOf('account', {});

  it('gives the account for the bare token', async () => {
    const got = await send({ answer: answerMonday }, requestOf(body));
    expect([got.status, got.body.data]).toEqual([
      200,
      {
        me: {
          id: '5001',
          name: 'Ada Lindqvist',
          account: { id: '1200345', name: 'Harbour Tools', slug: 'harbour-tools', tier: 'pro' },
        },
      },
    ]);
    const { account } = got.body.data.me;
    expect(mondayFake.account).toEqual({ id: account.id, label: account.name });
  });

  it('is 401 without the token, with another one and with `Bearer`', async () => {
    for (const authorization of ['', 'other', `Bearer ${MONDAY_TOKEN}`, `${MONDAY_TOKEN} `]) {
      const got = await send(mondayWorld(), requestOf(body, { headers: { authorization } }));
      expect([got.status, codeIn(got)]).toEqual([401, 'Unauthorized']);
    }
  });

  it('is 400 without a version there is', async () => {
    for (const version of ['', '2026', '2026-11', '2024-02', 'default', '2027-04']) {
      const headers = { 'api-version': version };
      const got = await send(mondayWorld(), requestOf(body, { headers }));
      expect([version, got.status, codeIn(got)]).toEqual([version, 400, 'API_VERSION_REQUIRED']);
    }
    const plain = { headers: { 'content-type': 'text/plain' } };
    expect((await send(mondayWorld(), requestOf(body, plain))).status).toBe(400);
  });

  it('is 404 for every other host, path and method', async () => {
    const elsewhere: Partial<RecordedRequest>[] = [
      { headers: { host: 'api.example.com' } },
      { url: '/v2/get_schema', path: '/v2/get_schema' },
      { url: '/v2?page=2' },
      { method: 'GET' },
    ];
    for (const more of elsewhere) {
      expect((await send(mondayWorld(), requestOf(body, more))).status).toBe(404);
    }
  });
});

describe('boards', () => {
  const list = async (world: MondayWorld, limit = 100) => {
    const all: JsonObject[] = [];
    for (let page = 1; ; page += 1) {
      const { body } = await ask(world, 'objects', { limit, page });
      if (body.data.boards.length === 0) return all;
      all.push(...body.data.boards);
    }
  };
  const REAL = Object.values(BOARDS);

  it('lists over two pages, active ones only, the hidden board of subitems among them', async () => {
    const all = await list(mondayWorld());
    expect(all.length).toBe(112);
    expect(new Set(idsIn(all)).size).toBe(112);
    const ofType = (type: string) => all.filter((board) => board.type === type);
    expect(idsIn(ofType('sub_items_board')).sort()).toEqual([
      BOARDS.everyTypeChild,
      BOARDS.jobsChild,
    ]);
    expect(idsIn([...ofType('board'), ...ofType('sub_items_board')]).sort()).toEqual(REAL.sort());
    expect(ofType('document').length + ofType('custom_object').length).toBe(
      LIST_NOTICES.objects[0]?.count,
    );
  });

  it('hides multi-level boards unless `hierarchy_types` names them', async () => {
    const given = await askWith(
      'objects',
      ', hierarchy_types: [classic, multi_level]',
      '',
      GOOD.objects,
    );
    expect(idsIn(given.body.data.boards)).toContain(BOARDS.orders);
    expect(idsIn(given.body.data.boards)).not.toContain(BOARDS.projects);
  });

  it('hands on the page before, by which a list that moved is seen', async () => {
    const world = mondayWorld();
    const first = idsIn((await ask(world, 'objects', { limit: 20, page: 1 })).body.data.boards);
    const before = async () =>
      idsIn((await ask(world, 'objects_next', { limit: 20, page: 2, before: 1 })).body.data.before);
    expect(await before()).toEqual(first);
    world.addBoard();
    expect((await before()).at(-1)).toBe(first.at(-2));
  });

  it('may give shorter pages than asked for', async () => {
    const world = mondayWorld();
    world.switches.boardsAPage = 25;
    expect((await ask(world, 'objects', GOOD.objects)).body.data.boards.length).toBe(25);
    expect((await list(world)).length).toBe(112);
  });

  it('describes a board, and says nothing of one that is gone, archived or hidden', async () => {
    const world = mondayWorld();
    const { body } = await ask(world, 'fields_child', GOOD.fields_child);
    expect(body.data.boards[0]).toMatchObject({ type: 'sub_items_board', items_count: 38 });
    expect(body.data.parent[0].subtasks).toEqual([
      { id: 'subitems', settings: { boardIds: [Number(BOARDS.jobsChild)] } },
    ]);
    world.changeBoard(BOARDS.jobs, { state: 'archived' });
    world.changeBoard(BOARDS.salaries, { visible: false });
    world.removeBoard(BOARDS.support);
    for (const board of [BOARDS.jobs, BOARDS.salaries, BOARDS.support, '7999999999']) {
      const { status, body: gone } = await ask(world, 'page', { ...GOOD.page, board });
      expect([status, gone.data.boards, gone.data.me]).toEqual([200, [], { id: '5001' }]);
    }
    expect((await list(world)).length).toBe(109);
  });

  it('gives both numbers of a label, and the older form of settings on request', async () => {
    const world = mondayWorld();
    const settingsOf = async (id: string) =>
      (await columnsOf(world, BOARDS.everyType)).find((one) => one.id === id)?.settings;
    expect(await settingsOf('status')).toMatchObject({
      labels: [
        { id: 7, index: 1, label: 'Won' },
        { id: 1, index: 0, label: 'Lost|gone' },
        { id: 0, index: 2, label: 'Asked' },
        { id: 5, index: 3, label: '' },
      ],
    });
    world.switches.oldSettings = true;
    expect(JSON.parse((await settingsOf('status')) as string)).toEqual({
      labels: { 7: 'Won', 1: 'Lost|gone', 0: 'Asked', 5: '' },
    });
  });
});

describe('items', () => {
  it('reads the large board as 100, three times 500 and a rest', async () => {
    const world = mondayWorld();
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const limit = sizes.length === 0 ? 100 : 500;
      const more: JsonObject = cursor === null ? {} : { cursor };
      const page: PageOf = pageIn(await ask(world, 'page', { ...ORDERS, limit, ...more }));
      sizes.push(page.items.length);
      ({ cursor } = page);
    } while (cursor !== null);
    expect(sizes).toEqual([100, 500, 500, 500, 40]);
    expect(ORDER_COUNT).toBeGreaterThanOrEqual(1_601);
  });

  it('keeps its rows lean enough to be repeated 3,001 times', async () => {
    const { body } = await ask(mondayWorld(), 'page', { ...ORDERS, limit: 100 });
    const [board] = body.data.boards;
    expect(JSON.stringify(board.items_page.items).length / 100).toBeLessThan(300);
    expect(JSON.stringify(board).length * 3_001).toBeLessThan(2 ** 27);
  });

  it('refuses a limit over 500 or under 1', async () => {
    for (const limit of [0, 501]) {
      const got = await ask(mondayWorld(), 'page', { ...ORDERS, limit });
      expect([got.status, codeIn(got)]).toEqual([200, 'InvalidArgumentException']);
      expect(got.body.data.boards).toEqual([null]);
    }
  });

  it('gives a cursor 60 minutes from the first page of its list, not from its own', async () => {
    const world = mondayWorld();
    const first = pageIn(await ask(world, 'page', { ...ORDERS, limit: 10 }));
    world.clock.advance(59 * MINUTE);
    const second = pageIn(await ask(world, 'page', { ...ORDERS, limit: 10, cursor: first.cursor }));
    expect(idsIn(second.items)[0]).toBe('8100000011');
    world.clock.advance(MINUTE);
    const third = await ask(world, 'page', { ...ORDERS, cursor: second.cursor });
    expect([third.status, codeIn(third)]).toEqual([200, 'CursorExpiredError']);
  });

  it('takes a cursor only for the board, the group and the levels it was made for', async () => {
    const world = mondayWorld();
    const { cursor } = pageIn(await ask(world, 'page', SUPPORT));
    const others: [DocumentName, JsonObject][] = [
      ['page', { ...ORDERS, cursor }],
      ['page_group', { ...SUPPORT, group: 'topics', cursor }],
      ['page_levels', { ...SUPPORT, cursor }],
      ['page', { ...SUPPORT, cursor: 'made up' }],
    ];
    for (const [document, variables] of others) {
      expect(codeIn(await ask(world, document, variables))).toBe('CursorException');
    }
    // As in any GraphQL answer the null stops at the group: the board looks whole beside the error.
    const refused = (await ask(world, 'page_group', { ...SUPPORT, group: 'topics', cursor })).body;
    expect(refused.data.boards[0]).toMatchObject({ id: BOARDS.support, one: [null] });
    expect(refused.errors[0].path).toEqual(['boards', 0, 'one', 0, 'items_page']);
    world.switches.cursorsCross = true;
    const crossed = pageIn(await ask(world, 'page', { ...ORDERS, cursor }));
    expect(crossed.items[0]?.board).toEqual({ id: BOARDS.support });
  });

  it('is a live list: a row moved to the front shifts all others by one', async () => {
    const world = mondayWorld();
    const rows = await readAll(world, 'page', SUPPORT, (pages) => {
      if (pages === 1) world.moveRow('8700000020', { to: 0 });
    });
    const ids = idsIn(rows);
    // The last row of page 1 comes again, and the moved one never.
    expect(ids.filter((id) => id === '8700000005').length).toBe(2);
    expect(ids).not.toContain('8700000020');
  });

  it('or a cursor stands for the row it stopped at', async () => {
    const world = mondayWorld();
    world.switches.cursorsFollowRows = true;
    const ids = idsIn(
      await readAll(world, 'page', SUPPORT, (pages) => {
        if (pages === 1) world.moveRow('8700000020', { to: 0 });
        if (pages === 2) world.deleteRow(BOARDS.support, '8700000010');
      }),
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(without(ids, ['8700000020']));
    expect(ids.length).toBe(23);
  });

  it('gives items by id: 25 unless `limit` is asked, and never 101', async () => {
    const world = mondayWorld();
    const ids = Array.from({ length: 101 }, (_, i) => String(8_100_000_001 + i));
    const variables = { ids: ids.slice(0, 100), child: BOARDS.jobsChild, columns: [] };
    expect((await ask(world, 'items', variables)).body.data.items.length).toBe(100);
    const bare = await askWith('items', ' limit: 100,', '', variables);
    expect(bare.body.data.items.length).toBe(25);
    const over = await ask(world, 'items', { ...variables, ids });
    expect([over.status, codeIn(over), over.body.data.items]).toEqual([
      200,
      'InvalidArgumentException',
      null,
    ]);
  });

  it('leaves out items that are gone or stand on an archived board', async () => {
    const world = mondayWorld();
    const variables = { ids: ['8610000001', '8610000002', '1'], child: '7999999999', columns: [] };
    world.deleteRow(JOB_CHILDREN, '8610000002');
    const { data } = (await ask(world, 'items', variables)).body;
    expect([idsIn(data.items), data.child]).toEqual([['8610000001'], []]);
    world.changeBoard(BOARDS.jobsChild, { state: 'archived' });
    expect((await ask(world, 'items', variables)).body.data.items).toEqual([]);
  });

  it('gives every column type its members, and an empty cell the empty form of its page', async () => {
    const world = mondayWorld();
    const ids = (await columnIds(world, BOARDS.everyType)).filter(
      (id) => !id.startsWith('formula'),
    );
    const rows = await readAll(world, 'page', { ...GOOD.page, columns: ids });
    const full = valuesOf(rows[0]);
    expect(full.get('status')).toMatchObject({ index: 7, label: 'Won', text: 'Won' });
    expect(full.get('dropdown')?.values).toEqual([
      { id: '2', label: 'Build|fit' },
      { id: '1', label: 'Design' },
    ]);
    // `value` is in UTC, the others are where the person of the token lives.
    expect(full.get('date')).toMatchObject({ date: '2026-06-15', time: '11:00' });
    expect(JSON.parse(full.get('date')?.value as string)).toMatchObject({ time: '09:00:00' });
    const late = valuesOf(rows[2]).get('date');
    expect(late).toMatchObject({ date: '2026-06-16', time: '00:30', text: '2026-06-16 00:30' });
    expect(JSON.parse(late?.value as string)).toMatchObject({ date: '2026-06-15' });
    expect(full.get('timeline')?.from).toBe('2026-03-01T00:00:00+00:00');
    expect(full.get('hour')).toMatchObject({ hour: 14, minute: 30, text: '02:30 PM' });
    expect(full.get('constructor')?.text).toBe('Bo');
    // The number of a row is made on the screen.
    expect(full.has('auto')).toBe(false);

    const empty = valuesOf(rows[1]);
    expect(empty.get('status')).toMatchObject({ index: null, label: null, text: null });
    expect(empty.get('dropdown')).toMatchObject({ values: [], text: null });
    expect(empty.get('numbers')).toMatchObject({ text: '', symbol: '$' });
    expect(empty.get('date')).toMatchObject({ date: '', time: '', text: '', value: null });
    expect(empty.get('vote')).toMatchObject({ vote_count: 0, text: '0' });
    expect(empty.get('checkbox')).toMatchObject({ checked: false, text: '' });
    expect(empty.get('email')).toMatchObject({ email: null, text: '' });
    expect(empty.get('link')).toMatchObject({ url: null, url_text: null, text: '' });
    // An address without a text: `""`, not null.
    expect(valuesOf(rows[2]).get('link')).toMatchObject({
      url: 'https://example.com/ase',
      url_text: '',
      text: ' - https://example.com/ase',
    });
    expect(valuesOf(rows[2]).get('long_text')?.text).toBe(LONG_TEXT);
    expect(valuesOf(rows[2]).get('people')?.persons_and_teams).toEqual([
      { id: '5002', kind: 'person' },
      { id: '5002', kind: 'team' },
      { id: '61', kind: 'agent' },
    ]);
    expect(new Set(rows.map((row) => row.updated_at)).size).toBe(1);
  });

  it('refuses more than five formula columns in one request', async () => {
    const world = mondayWorld();
    const columns = (await columnIds(world, BOARDS.everyType)).filter((id) =>
      id.startsWith('formula'),
    );
    expect(columns.length).toBe(6);
    const got = await ask(world, 'page', { ...GOOD.page, columns });
    expect(codeIn(got)).toBe('InvalidArgumentException');
    expect(codeIn(await ask(world, 'page', { ...GOOD.page, columns: columns.slice(1) }))).toBe(
      undefined,
    );
  });
});

describe('groups', () => {
  it('pages one group by itself', async () => {
    const world = mondayWorld();
    const rows = await readAll(world, 'page_group', { ...SUPPORT, group: 'group_mk1' });
    expect(idsIn(rows)).toEqual(Array.from({ length: 8 }, (_, i) => String(8_700_000_009 + i)));
    expect(rows[0]?.group).toEqual({ id: 'group_mk1', title: 'North|South' });
  });

  it('answers a group that is gone with an empty list and no error', async () => {
    const world = mondayWorld();
    world.removeGroup(BOARDS.support, 'closed');
    const { status, body } = await ask(world, 'page_group', { ...SUPPORT, group: 'closed' });
    expect([status, body.errors, body.data.boards[0].one]).toEqual([200, undefined, []]);
    expect(idsIn(body.data.boards[0].groups)).toEqual(['topics', 'group_mk1']);
    expect(body.data.boards[0].items_count).toBe(16);
  });

  it('a row moved to another group stands at its end', async () => {
    const world = mondayWorld();
    world.moveRow('8700000001', { group: 'closed' });
    const closed = await readAll(world, 'page_group', { ...SUPPORT, group: 'closed' });
    expect(idsIn(closed).at(-1)).toBe('8700000001');
    const first = await readAll(world, 'page_group', { ...SUPPORT, group: 'topics' });
    expect(first.length).toBe(7);
  });
});

describe('links', () => {
  it('have no text in any of the four types; the ids stand in a member of their own', async () => {
    const columns = ['connect', 'connect_2', 'connect_3', 'dependent_on', 'mirror', 'subitems'];
    const variables = { ...GOOD.page, columns };
    const { items } = pageIn(await ask(mondayWorld(), 'page', variables));
    const values = items.flatMap((row) => row.column_values);
    expect(new Set(values.map((value) => value.type))).toEqual(
      new Set(['board_relation', 'dependency', 'mirror', 'subtasks']),
    );
    for (const value of values) {
      expect(value.text).toBeNull();
      expect(value.value ?? null).toBeNull();
    }
    const full = valuesOf(items[0]);
    expect(full.get('connect')?.linked_item_ids).toEqual(['8300000001', '9007199254740993117']);
    expect(full.get('dependent_on')?.dependency_ids).toEqual(['8200000002']);
    expect(full.get('mirror')).toEqual({ id: 'mirror', type: 'mirror', text: null });
    expect(valuesOf(items[1]).get('connect')?.linked_item_ids).toEqual([]);
    // An item the person cannot see is still named.
    expect(valuesOf(items[2]).get('connect')?.linked_item_ids).toEqual(['8999999901']);
  });

  it('point to one board, to two, and to a board of subitems', async () => {
    const targets = new Map(
      (await columnsOf(mondayWorld(), BOARDS.everyType)).map((one) => [
        one.id,
        (one.settings as JsonObject).boardIds,
      ]),
    );
    expect(targets.get('connect')).toEqual([Number(BOARDS.customers)]);
    expect(targets.get('connect_2')).toEqual([Number(BOARDS.customers), Number(BOARDS.suppliers)]);
    expect(targets.get('connect_3')).toEqual([Number(BOARDS.jobsChild)]);
  });
});

describe('subitems', () => {
  type Parent = Row & { links: { subitems_ids: string[] }[]; subitems: Row[] | null };
  const parentsIn = (got: Got) => pageIn(got).items as unknown as Parent[];

  it('the board they stand on may not be paged, by the board or by a group', async () => {
    const world = mondayWorld();
    const variables = { board: BOARDS.jobsChild, limit: 10, columns: [] };
    for (const [document, more] of [
      ['page', {}],
      ['page_group', { group: 'topics' }],
    ] as const) {
      const got = await ask(world, document, { ...variables, ...more });
      expect([got.status, codeIn(got)]).toEqual([200, 'InvalidArgumentException']);
      const [board] = got.body.data.boards;
      expect(document === 'page' ? board : board.one[0]).toBeNull();
    }
  });

  it('come whole under their parents, with the ids beside them and no error', async () => {
    const got = await ask(mondayWorld(), 'children', JOBS);
    expect(got.body.errors).toBeUndefined();
    const parents = parentsIn(got);
    expect(parents.map((one) => one.subitems?.length)).toEqual([
      3, 0, 27, 1, 0, 2, 0, 0, 4, 0, 0, 1,
    ]);
    for (const { id, links, subitems } of parents) {
      expect(links[0]?.subitems_ids).toEqual(idsIn(subitems ?? []));
      for (const row of subitems ?? []) {
        expect([row.parent_item, row.board]).toEqual([{ id }, { id: BOARDS.jobsChild }]);
      }
    }
    expect(got.body.data.child[0].columns).toContainEqual({
      id: 'date0',
      type: 'date',
      archived: false,
    });
  });

  it('are cut without a word where a test says so, while the ids stay whole', async () => {
    const world = mondayWorld();
    world.switches.cutSubitems = 25;
    const got = await ask(world, 'children', JOBS);
    expect([got.status, got.body.errors]).toEqual([200, undefined]);
    const long = parentsIn(got)[2];
    expect([long?.subitems?.length, long?.links[0]?.subitems_ids.length]).toEqual([25, 27]);
    expect(parentsIn(got)[0]?.subitems?.length).toBe(3);
  });

  it('are null for some parents, each with its error, when too many are asked for', async () => {
    const world = mondayWorld();
    world.switches.parentsAtOnce = 10;
    const got = await ask(world, 'children', JOBS);
    expect(got.status).toBe(200);
    const parents = parentsIn(got);
    expect(parents.flatMap((one, i) => (one.subitems === null ? [i] : []))).toEqual([10, 11]);
    // The ids are there: a null list is not an empty one.
    expect(parents[11]?.links[0]?.subitems_ids).toEqual(['8610000038']);
    expect(got.body.errors.map((one: JsonObject) => one.path)).toEqual(
      [10, 11].map((i) => ['boards', 0, 'items_page', 'items', i, 'subitems']),
    );
    expect(got.body.errors[0].extensions).toMatchObject({
      code: 'FIELD_LIMIT_EXCEEDED',
      status_code: 429,
      retry_in_seconds: 15,
      error_data: { entity: 'subitems' },
    });
    const fewer = await ask(world, 'children', { ...JOBS, limit: 10 });
    expect(fewer.body.errors).toBeUndefined();
    world.switches.forms.FIELD_LIMIT_EXCEEDED = 429;
    expect((await ask(world, 'children', JOBS)).status).toBe(429);
    world.switches.parentsAtOnce = 0;
    expect(parentsIn(await ask(world, 'children', { ...JOBS, limit: 1 }))[0]?.subitems).toBeNull();
  });

  it('are none where their board is gone', async () => {
    const world = mondayWorld();
    world.removeBoard(BOARDS.jobsChild);
    const got = await ask(world, 'children', JOBS);
    expect([got.body.errors, got.body.data.child]).toEqual([undefined, []]);
    expect(parentsIn(got).every((one) => one.subitems?.length === 0)).toBe(true);
  });

  it('by group: the parents of that group only', async () => {
    const world = mondayWorld();
    world.setGroup(BOARDS.jobs, 'later', 'Later');
    world.moveRow('8600000003', { group: 'later' });
    const got = await ask(world, 'children_group', { ...JOBS, group: 'later' });
    expect(parentsIn(got).map((one) => [one.id, one.subitems?.length])).toEqual([
      ['8600000003', 27],
    ]);
  });
});

describe('levels', () => {
  const all = async (world: MondayWorld, document: DocumentName = 'page_levels') =>
    readAll(world, document, PROJECTS);

  it('are left out unless every level is asked for', async () => {
    const world = mondayWorld();
    expect(idsIn(await all(world, 'page'))).toEqual(['8500000001', '8500000006']);
    const rows = await all(world);
    expect(rows.map((row) => [row.id, (row.parent_item as JsonObject | null)?.id ?? null])).toEqual(
      [
        ['8500000001', null],
        ['8500000002', '8500000001'],
        ['8500000003', '8500000002'],
        ['8500000004', '8500000002'],
        ['8500000005', '8500000001'],
        ['8500000006', null],
      ],
    );
  });

  it('a column with a rollup is not there without CALCULATED, for a leaf neither', async () => {
    const rows = await all(mondayWorld(), 'page');
    for (const row of rows) expect([...valuesOf(row).keys()]).toEqual(['status_1', 'text']);
  });

  it('a status with a rollup counts labels by their id, for a leaf its own one', async () => {
    const rows = await all(mondayWorld());
    const statusOf = (id: string) => valuesOf(rowOf(rows, id)).get('status');
    expect(statusOf('8500000001')).toEqual({
      id: 'status',
      type: 'status',
      text: null,
      is_leaf: false,
      battery_value: [
        { key: '7', count: 2 },
        { key: '1', count: 1 },
      ],
    });
    expect(statusOf('8500000006')).toMatchObject({
      is_leaf: true,
      battery_value: [{ key: '0', count: 1 }],
    });
  });

  it('numbers, dates and timelines keep their type, and `is_leaf` tells a sum', async () => {
    const rows = await all(mondayWorld());
    const top = valuesOf(rowOf(rows, '8500000001'));
    const leaf = valuesOf(rowOf(rows, '8500000004'));
    expect(top.get('numbers')).toMatchObject({ text: '165.5', is_leaf: false });
    expect(leaf.get('numbers')).toMatchObject({ text: '25.5', is_leaf: true });
    expect(top.get('date')).toMatchObject({ date: '2026-06-01', is_leaf: false });
    expect(leaf.get('date')).toMatchObject({ date: '2026-05-09', is_leaf: true });
    expect(top.get('timeline')).toMatchObject({ text: '2026-04-01 - 2026-06-01', is_leaf: false });
    expect(leaf.get('timeline')).toMatchObject({ text: '2026-04-10 - 2026-05-09', is_leaf: true });
  });

  it('the function NONE and a plain column hold the own value of a parent', async () => {
    const rows = await all(mondayWorld());
    const top = valuesOf(rowOf(rows, '8500000001'));
    expect(top.get('status_1')).toMatchObject({ label: 'Won', index: 7, is_leaf: false });
    expect(top.get('text')).toMatchObject({ text: 'top', is_leaf: false });
    const functions = (await columnsOf(mondayWorld(), BOARDS.projects)).map((one) => [
      one.title,
      ((one.capabilities as JsonObject).calculated as JsonObject | null)?.function ?? null,
    ]);
    expect(Object.fromEntries(functions)).toMatchObject({
      Status: 'COUNT_KEYS',
      Cost: 'SUM',
      Due: 'MAX',
      Plan: 'MIN_MAX',
      Priority: 'NONE',
      Note: null,
    });
  });

  it('on a classic board `is_leaf` is false too for a parent, and its value is its own', async () => {
    const rows = await readAll(mondayWorld(), 'page_levels', JOBS_PAGE);
    const [first, second] = rows;
    expect(valuesOf(first).get('status')).toMatchObject({ label: 'Won', is_leaf: false });
    expect(valuesOf(second).get('status')).toMatchObject({ label: 'Asked', is_leaf: true });
  });
});

describe('users', () => {
  it('fill more than one page of 500, inactive and pending ones among them', async () => {
    const world = mondayWorld();
    const first = (await ask(world, 'users', GOOD.users)).body.data.users;
    const next = (await ask(world, 'users_next', GOOD.users_next)).body.data;
    expect([first.length, next.users.length]).toEqual([500, 12]);
    expect(next.before).toEqual(first.map(({ id }: JsonObject) => ({ id })));
    const all: JsonObject[] = [...first, ...next.users];
    expect(new Set(all.map((one) => one.status))).toEqual(
      new Set(['ACTIVE', 'INACTIVE', 'PENDING']),
    );
    expect(
      all.map(({ id, name, email, kind, status }) => ({
        id,
        name,
        email,
        active: status === 'ACTIVE',
        role: kind,
      })),
    ).toEqual(mondayFake.users);
  });

  it('hides the inactive ones unless they are asked for', async () => {
    const asked = ', status: [ACTIVE, INACTIVE, PENDING]';
    const { body } = await askWith('users', asked, '', GOOD.users);
    const ids = idsIn(body.data.users);
    expect(ids).not.toContain('5004');
    expect(ids).toContain('5005');
  });

  it('move up when one goes, and down when one comes', async () => {
    const world = mondayWorld();
    const last = async () =>
      (await ask(world, 'users_next', GOOD.users_next)).body.data.before.at(-1).id;
    const was = await last();
    expect(() => world.deleteRow('users', '1')).toThrow('no user 1');
    expect(await last()).toBe(was);
    world.deleteRow('users', '5003');
    expect(await last()).not.toBe(was);
    world.addUser('Nils Ny');
    expect(await last()).toBe(was);
    world.moveInList('users', '5512', 0);
    expect(await last()).not.toBe(was);
  });
});

describe('changes', () => {
  it('every item of every object has the time of its last change', async () => {
    const world = mondayWorld();
    for (const object of mondayFake.objects) {
      expect(object.changes).toBe('full');
      const rows = await rowsOfObject(world, object.key);
      expect(rows.length).toBe(object.rows.length);
      const times = new Map(object.rows.map((row) => [row.id, row.changedAt]));
      for (const row of rows) expect(isoTime(row.updated_at)).toBe(times.get(row.id));
      const newest = Math.max(...rows.map((row) => Date.parse(row.updated_at)));
      expect(newest).toBeLessThan(Date.UTC(2026, 11, 1));
    }
  });

  it('create, edit and move set it to the clock; a switch leaves it alone on a move', async () => {
    const world = mondayWorld();
    world.clock.follow(() => new Date('2026-12-24T10:00:00Z'));
    const timeOf = async (id: string) =>
      rowOf(await readAll(world, 'page', SUPPORT), id).updated_at;
    const [made = ''] = world.addRows(BOARDS.support, 1);
    world.editRow('8700000001', { name: 'Edited' });
    world.moveRow('8700000002', { to: 5 });
    for (const id of [made, '8700000001', '8700000002']) {
      expect(await timeOf(id)).toBe('2026-12-24T10:00:00Z');
    }
    world.switches.movesTouch = false;
    const before = await timeOf('8700000003');
    world.moveRow('8700000003', { group: 'closed' });
    expect(await timeOf('8700000003')).toBe(before);
  });
});

/** Every row of an object as the source must read it: a board, all its levels, or its subitems. */
async function rowsOfObject(world: MondayWorld, key: string): Promise<Row[]> {
  const [board = '', child] = key.split('.');
  const variables = { board, limit: 100, columns: [] };
  if (child === undefined) return readAll(world, 'page_levels', variables);
  const parents = await readAll(world, 'children', { ...variables, child });
  return parents.flatMap((one) => one.subitems as unknown as Row[]);
}

describe('limits', () => {
  const parts = (header: string | undefined) =>
    new Map(
      (header ?? '').split(', ').map((one) => {
        const [name = '', ...rest] = one.split(';');
        return [name.slice(1, -1), Object.fromEntries(rest.map((pair) => pair.split('=')))];
      }),
    );

  it('gives the cost and both headers; `t` only where the page says so', async () => {
    const world = mondayWorld();
    const { body, headers } = await ask(world, 'page', { ...ORDERS, limit: 100 });
    expect(body.data.complexity).toEqual({ query: 1_010 });
    const policy = parts(headers['ratelimit-policy']);
    expect(policy.get('minuteRate')).toEqual({ q: '2500', w: '60' });
    expect(policy.get('concurrency')).toMatchObject({ q: '100' });
    expect(policy.get('concurrency')).not.toHaveProperty('w');
    expect(policy.get('complexityMinute')).toMatchObject({ q: '10000000', w: '60' });
    const state = parts(headers.ratelimit);
    expect(state.get('minuteRate')).toEqual({ r: '2499' });
    expect(state.get('concurrency')).toEqual({ r: '99' });
    expect(state.get('complexityMinute')).toMatchObject({ r: '9998990', t: expect.any(String) });
    world.switches.resetGiven = false;
    const without = parts((await ask(world, 'account', {})).headers.ratelimit);
    expect(without.get('complexityMinute')).not.toHaveProperty('t');
  });

  it('refuses the call over the minute with 429 and `t`, and takes it when the minute is over', async () => {
    const world = mondayWorld();
    world.clock.follow(() => new Date('2026-12-24T10:00:00Z'));
    world.switches.calls = 2;
    await ask(world, 'account', {});
    await ask(world, 'account', {});
    const got = await ask(world, 'account', {});
    expect([got.status, codeIn(got)]).toEqual([429, 'Rate Limit Exceeded']);
    expect(parts(got.headers.ratelimit).get('minuteRate')).toEqual({ r: '0', t: '60' });
    expect(got.headers['retry-after']).toBe('38');
    world.clock.advance(MINUTE);
    expect((await ask(world, 'account', {})).status).toBe(200);
  });

  it('refuses a query over the budget with 429, and one no account may send in a 200', async () => {
    const world = mondayWorld();
    world.switches.rowCost = 2_000;
    world.switches.budget = 900_000;
    expect((await ask(world, 'page', { ...ORDERS, limit: 100 })).status).toBe(200);
    const small = await ask(world, 'page', ORDERS);
    expect([small.status, codeIn(small)]).toEqual([429, 'COMPLEXITY_BUDGET_EXHAUSTED']);
    expect(small.body.data).toBeUndefined();
    // "The remaining value drops to 0", with `t`; by a switch what is left stays to be seen.
    const left = (got: Got) => parts(got.headers.ratelimit).get('complexityMinute');
    expect(left(small)).toEqual({ r: '0', t: expect.any(String) });
    expect(left(await ask(world, 'account', {}))?.r).toBe('699980');
    world.switches.budgetLeftShown = true;
    expect(left(await ask(world, 'page', ORDERS))?.r).toBe('699980');
    world.switches.forms.COMPLEXITY_BUDGET_EXHAUSTED = 200;
    const other = await ask(world, 'page', ORDERS);
    expect([other.status, codeIn(other)]).toEqual([200, 'COMPLEXITY_BUDGET_EXHAUSTED']);
    world.switches.rowCost = 20_000;
    const never = await ask(world, 'page', ORDERS);
    expect([never.status, codeIn(never)]).toEqual([200, 'REQUEST_MAX_COMPLEXITY_EXCEEDED']);
  });

  const FORMS: [MondayError, number][] = [
    ['maxConcurrencyExceeded', 429],
    ['Rate Limit Exceeded', 429],
    ['COMPLEXITY_BUDGET_EXHAUSTED', 429],
    ['IP_RATE_LIMIT_EXCEEDED', 429],
    ['REQUEST_MAX_COMPLEXITY_EXCEEDED', 200],
    ['DAILY_LIMIT_EXCEEDED', 200],
    ['FIELD_LIMIT_EXCEEDED', 200],
    ['API_TEMPORARILY_BLOCKED', 200],
    ['ResourceNotFoundException', 200],
    ['InvalidArgumentException', 200],
    ['missingRequiredPermissions', 200],
    ['UserUnauthorizedException', 403],
    ['USER_ACCESS_DENIED', 403],
  ];
  it.each(FORMS)(
    '%s comes with HTTP %i, once, and in the other form on request',
    async (code, status) => {
      const world = mondayWorld();
      world.fail({ code });
      const got = await ask(world, 'account', {});
      expect([got.status, codeIn(got), got.body.data]).toEqual([status, code, undefined]);
      expect((await ask(world, 'account', {})).body.errors).toBeUndefined();
      const other = status === 200 ? 429 : 200;
      world.fail({ code, status: other });
      expect((await ask(world, 'account', {})).status).toBe(other);
    },
  );

  it('an error may stand beside a good answer, or come in the older form', async () => {
    const world = mondayWorld();
    world.fail({ code: 'DAILY_LIMIT_EXCEEDED', withData: true, on: ['page'], times: 2 });
    expect((await ask(world, 'account', {})).body.errors).toBeUndefined();
    const beside = await ask(world, 'page', SUPPORT);
    expect([codeIn(beside), pageIn(beside).items.length]).toEqual(['DAILY_LIMIT_EXCEEDED', 5]);
    expect(codeIn(await ask(world, 'page', SUPPORT))).toBe('DAILY_LIMIT_EXCEEDED');
    expect(codeIn(await ask(world, 'page', SUPPORT))).toBeUndefined();
    world.fail({ code: 'DAILY_LIMIT_EXCEEDED', old: true });
    const { body } = await ask(world, 'page', SUPPORT);
    expect([body.error_code, body.errors, body.data]).toEqual([
      'DAILY_LIMIT_EXCEEDED',
      undefined,
      undefined,
    ]);
  });

  it('a test has the last word on the answer and its headers', async () => {
    const world = mondayWorld();
    world.switches.rewrite = (body, { document }) => ({ ...body, data: { me: null, document } });
    world.switches.headers = { RateLimit: null, 'RateLimit-Policy': 'odd' };
    const { body, headers } = await ask(world, 'account', {});
    expect(body.data).toEqual({ me: null, document: 'account' });
    expect([headers.ratelimit, headers['ratelimit-policy']]).toEqual([undefined, 'odd']);
  });
});

describe('world', () => {
  const guard = async (world: MondayWorld, board: string) =>
    (await ask(world, 'page', { board, limit: 1, columns: [] })).body.data.boards[0];

  it('what the kit expects agrees with what the fake answers', async () => {
    const world = mondayWorld();
    const plain = (text: Json | undefined) => String(text).replaceAll('|', '/');
    for (const { key, rows, columns, idField } of mondayFake.objects) {
      const [board = '', child] = key.split('.');
      const titles = (await columnsOf(world, child ?? board)).map((one) => one.title);
      const own = (name: string) => !titles.includes(name);
      expect(columns.slice(0, 4)).toEqual(['id', 'name', 'created_at', 'updated_at']);
      // No column is made up: ours, a title, or a part or a repeat of one.
      const odd = columns
        .slice(4)
        .filter((name) => own(name) && own(name.replace(/_(until|text|2)$/, '')));
      expect(without(odd, ['group', 'parent_item'])).toEqual([]);
      expect(idField).not.toMatch(/^\w+$/);
      const given = new Map((await rowsOfObject(world, key)).map((row) => [row.id, row]));
      expect([...given.keys()].sort()).toEqual(idsIn(rows as unknown as JsonObject[]).sort());
      for (const { id, cells = {} } of rows) {
        const row = given.get(id);
        expect(Object.keys(cells).sort()).toEqual([...columns].sort());
        expect(cells.id).toBe(id);
        expect(cells.name).toBe(row?.name);
        expect(cells.created_at).toBe(isoTime(row?.created_at));
        expect(cells.updated_at).toBe(isoTime(row?.updated_at));
        if ('group' in cells) {
          expect(cells.group).toBe(plain((row?.group as JsonObject | undefined)?.title));
        }
        if ('parent_item' in cells) {
          expect(cells.parent_item).toBe((row?.parent_item as JsonObject | null)?.id ?? null);
        }
      }
    }
  });

  it('the notices agree with the columns and rows they count', async () => {
    const world = mondayWorld();
    const types = (await columnsOf(world, BOARDS.everyType)).map((one) => String(one.type));
    const counted = (code: string, board: string = BOARDS.everyType) =>
      LIST_NOTICES.fields.find((one) => one.code === code && one.object === board)?.count;
    const among = (...some: string[]) => types.filter((type) => some.includes(type)).length;
    expect(counted('columns_calculated')).toBe(
      among('mirror', 'formula', 'progress', 'auto_number', 'button'),
    );
    expect(counted('columns_held_elsewhere')).toBe(
      among('last_updated', 'creation_log', 'item_id', 'subtasks'),
    );
    expect(counted('columns_with_files')).toBe(among('file', 'doc', 'direct_doc'));
    const parents = (await readAll(world, 'page_levels', PROJECTS)).filter(
      (row) => valuesOf(row).get('status')?.is_leaf === false,
    );
    const sums = mondayFake.notices.filter((one) => one.code === 'cells_calculated');
    expect(sums.map((one) => one.count)).toEqual(sums.map(() => parents.length));
    expect(sums.length).toBe(4);
  });

  it('a field added, a cursor that dies and a row that goes, as the kit asks', async () => {
    const world = mondayWorld();
    for (const { key } of mondayFake.objects) world.addField(key);
    const { items, cursor } = pageIn(await ask(world, 'page', { ...SUPPORT, columns: ['added'] }));
    expect(items[0]?.column_values).toEqual([{ id: 'added', type: 'text', text: 'new' }]);
    expect(idsIn(await columnsOf(world, BOARDS.jobsChild))).toContain('added');
    world.expireCursors();
    expect(codeIn(await ask(world, 'page', { ...SUPPORT, cursor }))).toBe('CursorExpiredError');
    world.deleteRow(BOARDS.jobs, '8600000001');
    // Its three tasks go with it.
    expect((await rowsOfObject(world, JOB_CHILDREN)).length).toBe(35);
    world.deleteRow(EVERY_TYPE_CHILDREN, '8201000001');
    expect((await rowsOfObject(world, EVERY_TYPE_CHILDREN)).length).toBe(2);
  });

  it('a column removed, archived or of another type, also of a board of subitems', async () => {
    const world = mondayWorld();
    for (const object of [BOARDS.jobs, JOB_CHILDREN])
      world.changeColumn(object, 'status', { type: 'text' });
    world.changeColumn(BOARDS.support, 'text', { archived: true });
    world.removeColumn(JOB_CHILDREN, 'date0');
    const got = await ask(world, 'children', JOBS);
    expect(got.body.data.child[0].columns).toEqual([
      { id: 'name', type: 'name', archived: false },
      { id: 'status', type: 'text', archived: false },
    ]);
    const [job] = (await ask(world, 'page', JOBS_PAGE)).body.data.boards[0].items_page.items;
    expect(job.column_values).toEqual([{ id: 'status', type: 'text', text: 'new' }]);
    const desk = await ask(world, 'page', SUPPORT);
    expect(desk.body.data.boards[0].columns).toContainEqual({
      id: 'text',
      type: 'text',
      archived: true,
    });
    expect(pageIn(desk).items[0]?.column_values).toEqual([]);
  });

  it('a label renamed, added and removed; a group added and renamed', async () => {
    const world = mondayWorld();
    const labelOf = async () => {
      const [first] = await readAll(world, 'page', JOBS_PAGE);
      return valuesOf(first).get('status')?.label;
    };
    world.setLabel(BOARDS.jobs, 'status', { id: 7, label: 'Paid', order: 1 });
    expect(await labelOf()).toBe('Paid');
    world.setLabel(BOARDS.jobs, 'status', { id: 9, label: 'Later', order: 4 });
    world.editRow('8600000001', { cells: { status: 9 } });
    expect(await labelOf()).toBe('Later');
    world.removeLabel(BOARDS.jobs, 'status', 9);
    expect(await labelOf()).toBeNull();
    // Another board has labels of its own.
    const { body } = await ask(world, 'fields', { board: BOARDS.everyType });
    expect(JSON.stringify(body)).toContain('Won');
    world.setGroup(BOARDS.jobs, 'topics', 'Now');
    world.setGroup(BOARDS.jobs, 'later', 'Later');
    const { groups } = (await ask(world, 'fields', { board: BOARDS.jobs })).body.data.boards[0];
    expect(groups).toEqual([
      { id: 'topics', title: 'Now' },
      { id: 'later', title: 'Later' },
    ]);
  });

  it('a subitem moved to another board or under another parent', async () => {
    const world = mondayWorld();
    world.moveRow('8610000001', { board: BOARDS.customers });
    world.moveRow('8610000002', { parent: '8600000002' });
    const parents = await readAll(world, 'children', JOBS);
    const under = (id: string) => idsIn(rowOf(parents, id).subitems as JsonObject[]);
    expect(under('8600000001')).toEqual(['8610000003']);
    expect(under('8600000002')).toEqual(['8610000002']);
    const moved = { ids: ['8610000001'], child: BOARDS.jobsChild, columns: [] };
    expect((await ask(world, 'items', moved)).body.data.items[0]).toMatchObject({
      board: { id: BOARDS.customers },
      parent_item: null,
    });
  });

  it('an item with levels moves and goes with all that stand below it', async () => {
    const world = mondayWorld();
    world.moveRow('8500000002', { parent: '8500000006' });
    const ids = async () => idsIn(await rowsOfObject(world, BOARDS.projects));
    expect((await ids()).slice(-4)).toEqual([
      '8500000006',
      '8500000002',
      '8500000003',
      '8500000004',
    ]);
    world.deleteRow(BOARDS.projects, '8500000006');
    expect(await ids()).toEqual(['8500000001', '8500000005']);
  });

  it('counts every level, the top only, a number of the test, or nothing', async () => {
    const world = mondayWorld();
    const count = async (board: string) => (await guard(world, board)).items_count;
    expect(await count(BOARDS.projects)).toBe(6);
    world.switches.countsEveryLevel = false;
    expect(await count(BOARDS.projects)).toBe(2);
    expect(await count(BOARDS.jobs)).toBe(12);
    const { boards } = (await ask(world, 'fields', { board: BOARDS.jobsChild })).body.data;
    expect(boards[0].items_count).toBe(38);
    world.changeBoard(BOARDS.projects, { count: 250_001 });
    expect(await count(BOARDS.projects)).toBe(250_001);
    world.changeBoard(BOARDS.projects, { count: null });
    expect(await count(BOARDS.projects)).toBeNull();
  });

  it('boards and rows added; every question is written down', async () => {
    const world = mondayWorld();
    const id = world.addBoard({ name: 'Long one' });
    world.addRows(id, 1_200, { old: true, cells: { text: 'x' } });
    const rows = await readAll(world, 'page', { board: id, limit: 500, columns: ['text'] });
    expect(new Set(idsIn(rows)).size).toBe(1_200);
    expect(world.asked.map((one) => [one.document, one.variables.limit])).toEqual(
      [1, 2, 3].map(() => ['page', 500]),
    );
    expect((await ask(world, 'objects', GOOD.objects)).body.data.boards[0].id).toBe(id);
    world.addRows(JOB_CHILDREN, 501, { parent: '8600000002', old: true });
    const parents = await readAll(world, 'children', JOBS);
    expect((rowOf(parents, '8600000002').subitems as Json[]).length).toBe(501);
  });

  it('two worlds share nothing', async () => {
    const [one, other] = [mondayWorld(), mondayWorld()];
    one.editRow('8700000001', { name: 'Edited', cells: { text: 'changed' } });
    one.setGroup(BOARDS.support, 'topics', 'Changed');
    one.deleteRow('users', '5001');
    const [row] = await readAll(other, 'page', SUPPORT);
    expect([row?.name, row?.group]).toEqual(['Ticket 1', { id: 'topics', title: 'New' }]);
    expect((await ask(other, 'users', GOOD.users)).body.data.users[0].id).toBe('5001');
  });
});

describe('edit', () => {
  const edit = async (
    document: DocumentName,
    variables: JsonObject,
    change: Parameters<typeof mondayFake.edit>[2],
  ) => {
    const { body } = await ask(mondayWorld(), document, variables);
    const req = requestOf(bodyOf(document, variables));
    return { body: mondayFake.edit(req, body, change), was: body } as {
      body: Got['body'];
      was: Got['body'];
    };
  };
  const got = (body: Json) => ({ status: 200, headers: {}, body });

  it('writes rows and the next place of a page, of a board and of a group', async () => {
    for (const [document, variables] of [
      ['page', SUPPORT],
      ['page_group', { ...SUPPORT, group: 'closed' }],
      ['page_levels', PROJECTS],
    ] as const) {
      const { body, was } = await edit(document, variables, {
        next: '1001',
        row: (row) => ({ ...row, name: 'other' }),
      });
      const page = pageIn(got(body));
      expect(page.cursor).toBe('1001');
      expect(new Set(page.items.map((row) => row.name))).toEqual(new Set(['other']));
      expect(idsIn(page.items)).toEqual(idsIn(pageIn(got(was)).items));
      const none = await edit(document, variables, { noRows: true });
      expect(pageIn(got(none.body))).toEqual({ cursor: pageIn(got(was)).cursor, items: [] });
    }
  });

  it('writes the subitems of a page of parents, and their ids beside them', async () => {
    const { body } = await edit('children', JOBS, {
      row: (row) => ({ ...row, id: `9${row.id}`, name: 'other' }),
    });
    const [first] = pageIn(got(body)).items as unknown as JsonObject[];
    expect(first?.id).toBe('8600000001');
    expect(idsIn(first?.subitems as JsonObject[])).toEqual([
      '98610000001',
      '98610000002',
      '98610000003',
    ]);
    expect(first?.links).toEqual([
      { id: 'subitems', subitems_ids: ['98610000001', '98610000002', '98610000003'] },
    ]);
    const none = await edit('children_group', GOOD.children_group, { noRows: true, next: 'n' });
    expect(pageIn(got(none.body))).toEqual({ cursor: 'n', items: [] });
  });

  it('writes items asked for by id, and leaves every other answer alone', async () => {
    const { body } = await edit('items', GOOD.items, { row: ({ id: _id, ...row }) => row });
    expect(body.data.items.length).toBe(2);
    expect(body.data.items[0]).not.toHaveProperty('id');
    for (const document of ['objects', 'users', 'fields', 'account'] as const) {
      const other = await edit(document, GOOD[document], { noRows: true, next: 'n' });
      expect(other.body).toEqual(other.was);
    }
  });

  it('leaves a refused page as it is: nothing stands where the rows would be', async () => {
    const change = { noRows: true, next: 'n', row: (row: JsonObject) => row };
    const many = Array.from({ length: 101 }, (_, i) => String(8_100_000_001 + i));
    for (const [document, variables] of [
      ['page', { ...SUPPORT, cursor: 'made up' }],
      ['page_group', { ...SUPPORT, group: 'closed', cursor: 'made up' }],
      ['children', { ...JOBS, cursor: 'made up' }],
      ['items', { ...GOOD.items, ids: many }],
    ] as const) {
      const { body, was } = await edit(document, variables, change);
      expect(was.errors.length).toBe(1);
      expect(body).toEqual(was);
    }
  });

  it('`asked` is the number of rows a document asks for, and null for the others', () => {
    const rows = NAMES.map((name) => [name, mondayFake.asked(requestOf(bodyOf(name, GOOD[name])))]);
    expect(Object.fromEntries(rows)).toEqual({
      objects: null,
      objects_next: null,
      fields: null,
      fields_child: null,
      page: 100,
      page_levels: 100,
      page_group: 5,
      children: 100,
      children_group: 100,
      items: 2,
      users: null,
      users_next: null,
      account: null,
    });
  });
});
