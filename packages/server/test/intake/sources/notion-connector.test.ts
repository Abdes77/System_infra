// The connector `notion` through the real gate: what each operation sends, to the letter, and what it
// makes of an answer; every input it refuses; that no secret comes out of it and that it can do
// nothing but read. The answers are written here, by hand, from "Notion facts" of
// autobuild/reports/TIMPVNS01.md, and not taken from fakes/notion.ts: that one is the source's.
import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { callConnector } from '../../../src/connectors/index.ts';
import {
  type ConnectorDef,
  ConnectorInputError,
  getConnector,
} from '../../../src/connectors/registry.ts';
import { NOTION_HOST, notion, notionOperations } from '../../../src/connectors/types/notion.ts';
import type { IntakeSource, SourceErrorCode } from '../../../src/intake/sources/index.ts';
import {
  groupsOf,
  isPropertyId,
  PROPERTIES_PER_CALL,
  QUERY_CHARS,
  uuidOf,
} from '../../../src/intake/sources/notion-ids.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  badRequest,
  type FakeWorld,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type SourceFake,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const API = 'https://api.notion.com';
const TOKEN = 'ntn_planted-9d1c4e7a2b8f4036a5e1';

const DATABASE = '1f0a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const TABLE = '2a1b3c4d-5e6f-4071-9b8c-0d1e2f3a4b5c';
const PAGE = '3b2c4d5e-6f70-4182-ac9d-1e2f3a4b5c6d';
const OTHER = '4c3d5e6f-7081-4293-bdae-2f3a4b5c6d7e';
const PROPERTY = '%3AUP%3C';
const PROPERTIES = `title,${PROPERTY},f%5C%5C%3Ap`;
const TIME = '2026-03-02T08:05:00.000Z';
const BAD = { error: 'bad_answer' };
const EMPTY = { rows: [], next: null, capped: false, empty: true };

// ---------- what the vendor answers ----------

const json = (body: Json, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const says =
  (body: Json, status = 200): Fault =>
  () =>
    json(body, status);

const list = (results: Json, more: JsonObject = {}): JsonObject => ({
  object: 'list',
  results,
  next_cursor: null,
  has_more: false,
  ...more,
});
const ITEM = { object: 'property_item', id: PROPERTY, type: 'relation', relation: { id: OTHER } };
const HEAD = { id: PROPERTY, type: 'relation', next_url: null, relation: {} };
const values = (results: Json, more: JsonObject = {}): JsonObject =>
  list(results, { type: 'property_item', property_item: HEAD, ...more });

const ROW = { object: 'page', id: PAGE, created_time: TIME, properties: {} };
/** What is handed on of a result of a search, and the result as the vendor sends it. */
const STANDS = {
  object: 'data_source',
  id: TABLE,
  parent: { type: 'database_id', database_id: DATABASE },
};
const FOUND = { ...STANDS, title: [], properties: { Kind: { id: PROPERTY, type: 'select' } } };
const PERSON = { object: 'user', id: OTHER, type: 'person', name: null, person: {} };
const DATABASE_BODY = {
  object: 'database',
  id: DATABASE,
  title: [{ plain_text: 'Harbour' }],
  data_sources: [{ id: TABLE, name: 'Berths' }],
};
const TABLE_BODY = {
  object: 'data_source',
  id: TABLE,
  title: [],
  properties: { Kind: { id: PROPERTY, name: 'Kind', type: 'select', select: { options: [] } } },
};
const ME = {
  object: 'user',
  id: OTHER,
  type: 'bot',
  name: 'Reader',
  bot: { workspace_id: 'w-17', workspace_name: 'Nordic Harbour Works' },
};

/** Every operation with an input, the good answer of the vendor and what is made of it. */
const ALL: readonly [string, JsonObject, JsonObject, JsonObject][] = [
  [
    'import_search',
    { what: 'data_source', size: 100 },
    list([FOUND], { type: 'page_or_data_source' }),
    { rows: [STANDS], next: null, capped: false },
  ],
  ['import_database', { database: DATABASE }, DATABASE_BODY, DATABASE_BODY],
  ['import_data_source', { data_source: TABLE }, TABLE_BODY, TABLE_BODY],
  [
    'import_page',
    { data_source: TABLE, properties: PROPERTIES, size: 50 },
    list([ROW], { request_status: { type: 'complete' } }),
    { rows: [ROW], next: null, capped: false },
  ],
  [
    'import_values',
    { page: PAGE, property: PROPERTY },
    values([ITEM]),
    { rows: [ITEM], next: null, capped: false, item: null, rollup: null },
  ],
  ['import_users', {}, list([PERSON]), { rows: [PERSON], next: null, capped: false }],
  ['import_account', {}, ME, { id: 'w-17', label: 'Nordic Harbour Works' }],
  ['current_user', {}, ME, { id: 'w-17', label: 'Nordic Harbour Works' }],
];
const LISTS = ['import_search', 'import_page', 'import_values', 'import_users'];
const caseOf = (operation: string) => {
  const found = ALL.find(([key]) => key === operation);
  if (found === undefined) throw new Error(`no case for ${operation}`);
  return found;
};
const inputOf = (operation: string): JsonObject => caseOf(operation)[1];
const bodyOf = (operation: string): JsonObject => caseOf(operation)[2];
const madeOf = (operation: string): JsonObject => caseOf(operation)[3];

// ---------- the connection ----------

const none = async () => ({ ok: false as const, code: 'not_found' as const });
/** Asked for its account it calls the operation of `probed`, so the runner's code is seen. */
let probed: [string, JsonObject] = ['import_account', {}];
const probe: IntakeSource = {
  key: 'notion',
  feature: 'intake.notion',
  connectors: ['notion'],
  kind: 'sheet',
  operations: ALL.map(([key]) => key).filter((key) => key.startsWith('import_')),
  params: [],
  pace: { minIntervalMs: 0, pageSize: 100, maxCalls: 1, timeoutMs: 3_000 },
  account: async (ctx) => {
    const got = await ctx.call(...probed);
    return got.ok ? { ok: true, value: { id: null, label: null } } : { ok: false, code: got.code };
  },
  objects: none,
  fields: none,
  read: none,
};

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const fake: SourceFake = {
  hosts: ['api.notion.com'],
  entries: [{ connector: 'notion', settings: {}, secrets: { token: TOKEN } }],
  world: () => ({ answer: () => json({ object: 'error' }, 500) }) as unknown as FakeWorld,
  account: { id: null, label: null },
  objects: [],
  notices: [],
  params: {},
  inputs: {},
  paths: [
    /^\/v1\/users(\/me)?$/,
    new RegExp(`^/v1/(databases|data_sources)/${UUID}$`),
    new RegExp(`^/v1/pages/${UUID}/properties/[^/]+$`),
  ],
  posts: [
    { path: '/v1/search', allows: () => true },
    { path: `/v1/data_sources/${TABLE}/query`, allows: () => true },
  ],
  freeText: [],
  ids: [],
  asked: () => null,
  edit: (_req, body) => body,
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(probe, fake);
});
afterEach(() => s.close());

const call = (operation: string, input = inputOf(operation), features = s.features) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    source: 'import',
    features,
  });

/** The output of an operation when the vendor answers this. */
async function made(
  operation: string,
  body: Json = bodyOf(operation),
  input = inputOf(operation),
): Promise<Record<string, Json>> {
  s.fault = says(body);
  const answer = await call(operation, input);
  if (!answer.ok) throw new Error(`${operation} answers ${answer.code}`);
  return answer.output;
}

/** The last request as the vendor got it: its headers but for those of the transport, nothing decoded. */
function sent(): { method: string; url: string; headers: Record<string, string>; body: string } {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was sent');
  const { host, connection, 'content-length': length, ...headers } = got.headers;
  expect(host).toBe('api.notion.com');
  expect([undefined, String(Buffer.byteLength(got.body))]).toContain(length);
  expect([undefined, 'close', 'keep-alive']).toContain(connection);
  return { method: got.method, url: got.url, headers, body: got.body };
}
const READS = {
  authorization: `Bearer ${TOKEN}`,
  'notion-version': '2026-12-01',
  // The gate's own.
  'user-agent': 'ERP-Connector/1',
};
const POSTS = { ...READS, 'content-type': 'application/json' };
const get = (url: string) => ({ method: 'GET', url, headers: READS, body: '' });

/** An empty 204 and an empty 304. */
async function whenEmpty(operation: string, want: Json): Promise<void> {
  for (const status of [204, 304]) {
    s.fault = faults.empty(status);
    const answer = await call(operation);
    expect(answer.ok && answer.output, String(status)).toStrictEqual(want);
  }
}

const view = { host: NOTION_HOST, settings: {} };
const operationOf = (key: string, def: Pick<ConnectorDef, 'operations'> = notion) => {
  const found = def.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const buildOf = (operation: string, input: JsonObject) => operationOf(operation).build(view, input);

describe('registered', () => {
  it('with the fixed host, the token as its only secret and the eight operations', () => {
    expect(getConnector('notion')).toBe(notion);
    expect(notion.hosts).toEqual({ fixed: ['api.notion.com'] });
    expect(notion.settings).toEqual([]);
    expect(notion.secrets).toEqual([
      { name: 'token', labelKey: 'connectors:notion.secrets.token' },
    ]);
    expect(notion.oauth).toBeUndefined();
    expect(notion.operations.map((o) => o.key)).toEqual(ALL.map(([key]) => key));
    for (const operation of notion.operations) {
      expect(operation.output).toEqual([]);
      expect(operation.readError).toBeUndefined();
      expect(operation.raw).toBeUndefined();
      expect(operation.rows).toBeUndefined();
    }
    expect(notion.test).toMatchObject({ operation: 'current_user', input: {} });
    expect([199, 200, 204, 301, 401].map((status) => notion.test?.ok?.(status))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('its feature is off: known, granted to nobody, and without it nothing is called', async () => {
    const [feature, ...more] = FEATURES.filter((f) => f.key === 'intake.notion');
    expect(more).toEqual([]);
    expect(feature?.description).toMatch(/off unless granted$/);
    expect(notion.feature).toBe('intake.notion');
    const without = s.features.filter((key) => key !== 'intake.notion');
    for (const [operation, input] of ALL) {
      expect(await call(operation, input, without)).toMatchObject({
        ok: false,
        code: 'connector_off',
      });
    }
    expect(s.handed).toEqual([]);
  });
});

describe('import_search', () => {
  const start = (value: string) =>
    `{"filter":{"property":"object","value":"${value}"},"sort":{"timestamp":"last_edited_time","direction":"ascending"}`;

  it('posts its constant body to the constant path', async () => {
    expect(await made('import_search')).toStrictEqual(madeOf('import_search'));
    expect(sent()).toEqual({
      method: 'POST',
      url: '/v1/search',
      headers: POSTS,
      body: `${start('data_source')},"page_size":100}`,
    });
  });

  it('goes on by its cursor, in the body', async () => {
    const first = await made(
      'import_search',
      list([ROW], { has_more: true, next_cursor: 'c&2=/%' }),
    );
    const page = { object: 'page', id: PAGE };
    expect(first).toStrictEqual({ rows: [page], next: 'c&2=/%', capped: false });
    await made('import_search', undefined, {
      what: 'page',
      size: 1,
      cursor: first.next as string,
    });
    expect(sent()).toEqual({
      method: 'POST',
      url: '/v1/search',
      headers: POSTS,
      body: `${start('page')},"page_size":1,"start_cursor":"c&2=/%"}`,
    });
  });

  it('an empty 204 is no rows, and says that it was empty', () =>
    whenEmpty('import_search', EMPTY));
});

describe('import_database', () => {
  it('gets the database and gives it whole', async () => {
    expect(await made('import_database')).toStrictEqual(DATABASE_BODY);
    expect(sent()).toEqual(get(`/v1/databases/${DATABASE}`));
  });

  it('an empty 204 is no answer', () => whenEmpty('import_database', BAD));
});

describe('import_data_source', () => {
  it('gets the table with its properties and gives it whole', async () => {
    expect(await made('import_data_source')).toStrictEqual(TABLE_BODY);
    expect(sent()).toEqual(get(`/v1/data_sources/${TABLE}`));
  });

  it('an empty 204 is no answer', () => whenEmpty('import_data_source', BAD));
});

describe('import_database and import_data_source', () => {
  it.each([
    ['import_database', DATABASE_BODY],
    ['import_data_source', TABLE_BODY],
  ])('%s takes only the object it asked for', async (operation, body) => {
    const bare = { ...body, id: body.id.replaceAll('-', '') };
    expect(await made(operation, bare)).toStrictEqual(bare);
    const wrong: JsonObject[] = [
      { ...body, id: OTHER },
      { ...body, id: null },
      { ...body, id: `${body.id}/x` },
      { ...body, object: 'page' },
      { ...body, object: operation === 'import_database' ? 'data_source' : 'database' },
      { object: body.object },
      { id: body.id },
      list([body]),
    ];
    for (const one of wrong) expect(await made(operation, one), JSON.stringify(one)).toEqual(BAD);
    // A member of this name would read as a refusal of ours.
    expect(await made(operation, { ...body, error: 'signed_out' })).toStrictEqual(body);
  });
});

describe('import_page', () => {
  const HEADER =
    '{"sorts":[{"timestamp":"created_time","direction":"ascending"}],"archive_status":"all","result_type":"page"';
  const address = `/v1/data_sources/${TABLE}/query?filter_properties=title&filter_properties=%3AUP%3C&filter_properties=f%5C%5C%3Ap`;

  it('posts the query, each property named once and as it arrived', async () => {
    expect(await made('import_page')).toStrictEqual(madeOf('import_page'));
    expect(sent()).toEqual({
      method: 'POST',
      url: address,
      headers: POSTS,
      body: `${HEADER},"page_size":50}`,
    });
    expect(sent().url).toContain('%3AUP%3C');
    expect(sent().url).not.toContain('%25');
  });

  const edited = `{"timestamp":"last_edited_time","last_edited_time":{"on_or_after":"${TIME}"}}`;
  const created = `{"timestamp":"created_time","created_time":{"on_or_after":"2026-03-01T00:00:00.000Z"}}`;
  it.each([
    [{ edited_from: TIME }, `"filter":{"and":[${edited}]}`],
    [{ created_from: '2026-03-01T00:00:00.000Z' }, `"filter":{"and":[${created}]}`],
    [
      { created_from: '2026-03-01T00:00:00.000Z', edited_from: TIME },
      `"filter":{"and":[${edited},${created}]}`,
    ],
  ])('with the bounds %j', async (bounds, filter) => {
    await made('import_page', undefined, { ...inputOf('import_page'), cursor: 'c2', ...bounds });
    expect(sent()).toMatchObject({
      url: address,
      body: `${HEADER},"page_size":50,"start_cursor":"c2",${filter}}`,
    });
  });

  it('every character an id can hold leaves as it is, but for the quote the address parser writes', async () => {
    const properties = "AZaz09_~.!()*-,%2F%5c%C3%A9,it's";
    await made('import_page', undefined, { ...inputOf('import_page'), properties });
    expect(sent().url.split('?')[1]).toBe(
      'filter_properties=AZaz09_~.!()*-&filter_properties=%2F%5c%C3%A9&filter_properties=it%27s',
    );
  });

  it('names up to 100 properties, and up to 6,000 characters of them', async () => {
    const hundred = Array.from({ length: 100 }, (_, i) => `p${i}`);
    await made('import_page', undefined, {
      ...inputOf('import_page'),
      properties: hundred.join(','),
    });
    expect(sent().url.match(/filter_properties=/g)).toHaveLength(100);
    // 219 characters each: 27 are 5,913.
    const long = Array.from({ length: 27 }, (_, i) => `${i}`.padStart(200, 'x'));
    await made('import_page', undefined, { ...inputOf('import_page'), properties: long.join(',') });
    expect(sent().url.split('?')[1]).toHaveLength(5_912);
  });

  it('a capped page gives its rows, and says so', async () => {
    const request_status = {
      type: 'incomplete',
      incomplete_reason: 'query_result_limit_reached',
    };
    expect(await made('import_page', list([ROW], { request_status }))).toStrictEqual({
      rows: [ROW],
      next: null,
      capped: true,
    });
  });

  it('gives of a row what a table needs: no styles, icons, authors or names of people', async () => {
    const annotations = { bold: false, color: 'default' };
    const user = { object: 'user', id: OTHER, name: 'Ada', person: { email: 'ada@example.com' } };
    const piece = { type: 'text', plain_text: 'Quay', text: { content: 'Quay' }, href: null };
    const mention = { type: 'mention', plain_text: '@Ada', mention: { type: 'user', user } };
    const file = { name: 'a.pdf', type: 'external', external: { url: 'https://example.com/a' } };
    const own = { ...ROW, last_edited_time: TIME, in_trash: false, is_archived: true, url: null };
    // The names of columns are the customer's: one that is called as a style stays.
    const values = (text: Json, person: Json): JsonObject => ({
      annotations: { id: 'a', type: 'rich_text', rich_text: text },
      icon: { id: 'b', type: 'people', people: [person] },
      name: { id: 'c', type: 'files', files: [file] },
      rolled: {
        id: 'd',
        type: 'rollup',
        rollup: {
          type: 'array',
          array: [{ type: 'title', title: text }],
          function: 'show_original',
        },
      },
    });
    const styled = [
      { ...piece, annotations },
      { ...mention, annotations, href: null },
    ];
    const row = {
      ...own,
      icon: { type: 'emoji', emoji: 'x' },
      cover: null,
      created_by: user,
      parent: { type: 'data_source_id', data_source_id: TABLE },
      properties: values(styled, user),
    };
    const person = { object: 'user', id: OTHER };
    const text = [
      { type: 'text', plain_text: 'Quay' },
      { type: 'mention', plain_text: '@Ada', mention: { type: 'user', user: person } },
    ];
    expect((await made('import_page', list([row]))).rows).toStrictEqual([
      { ...own, properties: values(text, person) },
    ]);
  });

  it('takes 100 rows, the most a page of the vendor holds, and no answer with more', async () => {
    const of = (count: number) => made('import_page', list(Array(count).fill(ROW)));
    expect((await of(100)).rows).toHaveLength(100);
    expect(await of(101)).toEqual(BAD);
  });

  it('an empty 204 is no rows, and says that it was empty', () => whenEmpty('import_page', EMPTY));
});

describe('import_values', () => {
  const address = `/v1/pages/${PAGE}/properties/%3AUP%3C?page_size=100`;

  it('gets the values of one property, its id as it arrived', async () => {
    expect(await made('import_values')).toStrictEqual(madeOf('import_values'));
    expect(sent()).toEqual(get(address));
  });

  it('goes on by its cursor, encoded in the query, and never reads next_url', async () => {
    const next_url = 'https://foreign.example.com/v1/x?start_cursor=no';
    const property_item = { ...HEAD, next_url };
    const first = await made(
      'import_values',
      values([ITEM], { property_item, has_more: true, next_cursor: 'c&page_size=1#+/=%' }),
    );
    expect(first).toStrictEqual({
      ...madeOf('import_values'),
      next: 'c&page_size=1#+/=%',
    });
    await made('import_values', undefined, {
      ...inputOf('import_values'),
      cursor: first.next as string,
    });
    expect(sent()).toEqual(get(`${address}&start_cursor=c%26page_size%3D1%23%2B%2F%3D%25`));
    expect(s.requests.at(-1)?.query).toEqual({
      page_size: '100',
      start_cursor: 'c&page_size=1#+/=%',
    });
  });

  it('gives the one value of a property that is no list as `item`', async () => {
    const item = { object: 'property_item', id: PROPERTY, type: 'number', number: 5 };
    const one = { rows: [], next: null, capped: false, item, rollup: null };
    expect(await made('import_values', item)).toStrictEqual(one);
    expect(await made('import_values', { ...item, id: 'title' })).toEqual(BAD);
    expect(await made('import_values', { ...item, type: null })).toEqual(BAD);
    const rollup = { ...item, type: 'rollup', rollup: { type: 'number', number: 8 } };
    expect(await made('import_values', rollup)).toStrictEqual({
      ...one,
      item: rollup,
      rollup: 'number',
    });
  });

  it('takes only values of the property it asked for', async () => {
    const wrong: JsonObject[] = [
      values([ITEM], { property_item: { ...HEAD, id: 'title' } }),
      values([ITEM], { property_item: { ...HEAD, id: ':UP<' } }),
      values([ITEM], { property_item: null }),
      values([ITEM], { property_item: { id: PROPERTY } }),
      list([ITEM]),
      values([ITEM, { ...ITEM, id: 'title' }]),
      values([{ object: 'property_item', type: 'relation' }]),
    ];
    for (const one of wrong) {
      expect(await made('import_values', one), JSON.stringify(one)).toEqual(BAD);
    }
  });

  it.each(['array', 'number', 'date', 'incomplete', 'unsupported', 'something_new'])(
    'a rollup says that it is %s, and its items may carry another id',
    async (type) => {
      const property_item = {
        id: PROPERTY,
        type: 'rollup',
        next_url: null,
        rollup: { type, [type]: {}, function: 'sum' },
      };
      const items = [ITEM, { ...ITEM, id: 'other' }, { object: 'property_item', type: 'number' }];
      expect(await made('import_values', values(items, { property_item }))).toStrictEqual({
        rows: items,
        next: null,
        capped: false,
        item: null,
        rollup: type,
      });
      const foreign = { ...property_item, id: 'other' };
      expect(await made('import_values', values(items, { property_item: foreign }))).toEqual(BAD);
    },
  );

  it.each<[Json]>([[null], [[]], ['array'], [{}], [{ type: null }], [{ type: '' }], [{ type: 5 }]])(
    'a rollup that says %j of itself is no answer',
    async (rollup) => {
      const property_item = { id: PROPERTY, type: 'rollup', rollup };
      expect(await made('import_values', values([ITEM], { property_item }))).toEqual(BAD);
      expect(await made('import_values', { object: 'property_item', ...property_item })).toEqual(
        BAD,
      );
    },
  );

  it('an empty 204 is no rows, and says that it was empty', () =>
    whenEmpty('import_values', EMPTY));
});

describe('import_users', () => {
  it('gets a page of users, a name that is null with them', async () => {
    expect(await made('import_users')).toStrictEqual(madeOf('import_users'));
    expect(sent()).toEqual(get('/v1/users?page_size=100'));
    await made('import_users', undefined, { cursor: 'a/b+c=' });
    expect(sent()).toEqual(get('/v1/users?page_size=100&start_cursor=a%2Fb%2Bc%3D'));
  });

  it('an empty 204 is no rows, and says that it was empty', () => whenEmpty('import_users', EMPTY));
});

/** Both operations that ask whose token it is. */
function account(operation: 'import_account' | 'current_user') {
  it('says which workspace the token is of, and nothing of the bot', async () => {
    expect(await made(operation)).toStrictEqual({ id: 'w-17', label: 'Nordic Harbour Works' });
    expect(sent()).toEqual(get('/v1/users/me'));
  });

  it('null where something is missing, and no answer where it is no text', async () => {
    const without = { id: null, label: null };
    expect(await made(operation, { object: 'user', type: 'person' })).toStrictEqual(without);
    expect(await made(operation, { ...ME, bot: null })).toStrictEqual(without);
    expect(await made(operation, { ...ME, bot: {} })).toStrictEqual(without);
    const unnamed = { workspace_id: 'w-17', workspace_name: null };
    expect(await made(operation, { ...ME, bot: unnamed })).toStrictEqual({
      id: 'w-17',
      label: null,
    });
    const wrong: JsonObject[] = [
      { ...ME, bot: [] },
      { ...ME, bot: 'x' },
      { ...ME, bot: { workspace_id: 5 } },
      { ...ME, bot: { workspace_name: ['x'] } },
      { ...ME, object: 'bot' },
      { bot: ME.bot },
    ];
    for (const one of wrong) expect(await made(operation, one), JSON.stringify(one)).toEqual(BAD);
  });

  it('an empty 204 is no answer', () => whenEmpty(operation, BAD));
}
describe('import_account', () => account('import_account'));
describe('current_user', () => account('current_user'));

describe('refuses', () => {
  /** What no operation takes in place of an id, a cursor, a time or a choice. */
  const HOSTILE: Json[] = [
    '',
    ' ',
    '../users/me',
    '..',
    '.',
    '%2e%2e',
    '..%2F..%2Fusers',
    'a%5C..%5Cb',
    'a%2F.',
    `${TABLE}/query`,
    `${TABLE}?x=1`,
    `${TABLE}#x`,
    `${TABLE}\n`,
    ` ${TABLE}`,
    'https://foreign.example.com/x',
    '//foreign.example.com',
    '@foreign.example.com',
    '{{secret:token}}',
    'x\r\nx-sent-by: y',
    'a\u0000b',
    'a%00b',
    'å',
    '"',
    '\\',
    7,
    true,
    ['x'],
    { type: 'x' },
  ];
  const page = inputOf('import_page');
  const value = inputOf('import_values');
  const search = inputOf('import_search');
  type Refused = [operation: string, input: JsonObject, path: string, code: string];

  const IDS: Json[] = [
    ...HOSTILE,
    TABLE.toUpperCase(),
    TABLE.replaceAll('-', ''),
    `${TABLE}0`,
    TABLE.slice(1),
    TABLE.replace('2', 'g'),
    PROPERTY,
  ];
  const PROPERTY_IDS: Json[] = [
    ...HOSTILE,
    ':UP<',
    'a%',
    'a%2',
    'a%zz',
    '%FF',
    '%C3',
    'a%0Ab',
    'a%7F',
    '%C2%85',
    '%2E.',
    'a%2f%2e%2E%2Fb',
    '%5C.',
    'a&page_size=1',
    'a=b',
    'a+b',
    'a;b',
    'x'.repeat(201),
    '%41'.repeat(201),
  ];
  const CURSORS: Json[] = [
    '',
    ' ',
    'a b',
    'a\tb',
    'a\r\nb',
    'a\u0000',
    'a\u007f',
    'å',
    'a"b',
    "a'b",
    'a\\b',
    'a{b',
    'a}b',
    'a[b',
    'a]b',
    '{{secret:token}}',
    'https://foreign.example.com/x',
    'a://b',
    'a'.repeat(2_049),
    5,
    true,
    ['a'],
    { a: 1 },
  ];
  const TIMES: Json[] = [
    ...HOSTILE,
    '2026-03-02',
    '2026-03-02T08:05:00Z',
    '2026-03-02T08:05:01.000Z',
    '2026-03-02T08:05:00.001Z',
    '2026-03-02T08:05:00.000',
    '2026-03-02T08:05:00.000+01:00',
    '2026-03-02T24:00:00.000Z',
    '2026-02-30T08:05:00.000Z',
    '2026-13-01T08:05:00.000Z',
    `${TIME}\n`,
    `${TIME}"}`,
    1_772_438_700,
  ];
  const SIZES = [undefined, null, 0, -1, 101, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '50', [5]];
  const many = (n: number, chars = 0) =>
    Array.from({ length: n }, (_, i) => `p${i}`.padEnd(chars, 'x')).join(',');

  const REFUSED: Refused[] = [
    ...[undefined, null, 'database', 'Page', '__proto__', 'constructor', ...HOSTILE].map(
      (bad): Refused => [
        'import_search',
        { ...search, what: bad as Json },
        'what',
        'invalid_choice',
      ],
    ),
    ...[undefined, null, ...IDS].flatMap((bad): Refused[] => [
      ['import_database', { database: bad as Json }, 'database', 'invalid_id'],
      ['import_data_source', { data_source: bad as Json }, 'data_source', 'invalid_id'],
      ['import_page', { ...page, data_source: bad as Json }, 'data_source', 'invalid_id'],
      ['import_values', { ...value, page: bad as Json }, 'page', 'invalid_id'],
    ]),
    ...[undefined, null, ...PROPERTY_IDS].map(
      (bad): Refused => [
        'import_values',
        { ...value, property: bad as Json },
        'property',
        'invalid_id',
      ],
    ),
    ...[undefined, null, 'a,', ',a', 'a,,b', 'a, b', 'a,b,a', ...PROPERTY_IDS].map(
      (bad): Refused => [
        'import_page',
        { ...page, properties: bad as Json },
        'properties',
        'invalid_ids',
      ],
    ),
    // One bad id among good ones.
    ...PROPERTY_IDS.filter((bad) => typeof bad === 'string').map(
      (bad): Refused => [
        'import_page',
        { ...page, properties: `title,${bad},b` },
        'properties',
        'invalid_ids',
      ],
    ),
    ...[many(101), many(300), many(28, 200)].map(
      (properties): Refused => [
        'import_page',
        { ...page, properties },
        'properties',
        'too_many_properties',
      ],
    ),
    ...SIZES.flatMap((bad): Refused[] => [
      ['import_search', { ...search, size: bad as Json }, 'size', 'invalid_number'],
      ['import_page', { ...page, size: bad as Json }, 'size', 'invalid_number'],
    ]),
    ...CURSORS.flatMap((cursor): Refused[] =>
      LISTS.map((operation) => [
        operation,
        { ...inputOf(operation), cursor },
        'cursor',
        'invalid_cursor',
      ]),
    ),
    ...TIMES.flatMap((bad): Refused[] => [
      ['import_page', { ...page, created_from: bad }, 'created_from', 'invalid_time'],
      ['import_page', { ...page, edited_from: bad }, 'edited_from', 'invalid_time'],
    ]),
    // No operation takes a place to go to, a method, a header, a body, or an input of another one.
    ...ALL.flatMap(([operation, input]) =>
      [
        'path',
        'url',
        'next_url',
        'host',
        'method',
        'headers',
        'body',
        'query',
        'filter',
        'sorts',
        'id',
        'start_cursor',
        'page_size',
        'archive_status',
        'constructor',
      ].map((name): Refused => [operation, { ...input, [name]: 'x' }, name, 'unknown_input']),
    ),
    ['import_search', { ...search, properties: 'title' }, 'properties', 'unknown_input'],
    ['import_users', { size: 5 }, 'size', 'unknown_input'],
    ['import_values', { ...value, size: 5 }, 'size', 'unknown_input'],
    ['import_account', { cursor: 'a' }, 'cursor', 'unknown_input'],
    ['current_user', { cursor: 'a' }, 'cursor', 'unknown_input'],
  ];

  it('every bad input, naming the input and not its value', () => {
    expect(REFUSED.length).toBeGreaterThan(500);
    for (const [operation, input, path, code] of REFUSED) {
      const what = `${operation} ${JSON.stringify(input)}`;
      let error: unknown;
      try {
        buildOf(operation, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      expect(error, what).toMatchObject({ path, code });
      expect((error as Error).message, what).toBe(`connector input refused: ${code} at ${path}`);
    }
  });

  it('every one of them before anything is sent: no request and no call record', async () => {
    for (const [operation, input] of REFUSED) {
      expect(await call(operation, input), JSON.stringify(input)).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(s.handed).toEqual([]);
    expect(s.requests).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  }, 60_000);

  it('not what is good: null as left out, and every edge of a limit', () => {
    const printable = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
    const cursor = printable.filter((c) => !'"\'\\{}[]'.includes(c)).join('');
    expect(cursor).toHaveLength(87);
    const good: [string, JsonObject][] = [
      ['import_search', { ...search, size: 1, cursor }],
      ['import_users', { cursor: 'a'.repeat(2_048) }],
      ['import_users', { cursor: 'a:/b//c' }],
      ['import_users', { cursor: null, anything: null }],
      ['import_page', { ...page, size: 100, cursor: null, created_from: null, edited_from: null }],
      ['import_page', { ...page, created_from: '2024-02-29T23:59:00.000Z' }],
      ['import_values', { ...value, property: '%41'.repeat(200) }],
      ...ALL.map(([operation, input]): [string, JsonObject] => [operation, input]),
    ];
    for (const [operation, input] of good) {
      expect(() => buildOf(operation, input), JSON.stringify(input)).not.toThrow();
    }
  });

  describe('ids', () => {
    it('isPropertyId takes what the vendor’s encoder can make, and nothing that could steer an address', () => {
      const good = [
        'title',
        'a',
        PROPERTY,
        'f%5C%5C%3Ap',
        '%2F',
        '%5C',
        '%5c',
        'a%2Fb',
        "it's!(x)*~.-_",
        '...',
        'a..b',
        '%C3%A9',
        '%252E%252E',
        TABLE,
        'x'.repeat(200),
      ];
      expect(good.filter((id) => !isPropertyId(id))).toEqual([]);
      const bad = [...PROPERTY_IDS, undefined, null, 'a,b', 'a/b', '%', '%ED%A0%80', '%C0%AE'];
      expect(bad.filter((id) => isPropertyId(id))).toEqual([]);
      // What is taken stays the one part of the path that it is.
      for (const id of good) {
        const { pathname } = new URL(`${API}/v1/pages/${PAGE}/properties/${id}?x`);
        expect(pathname).toBe(`/v1/pages/${PAGE}/properties/${id}`);
      }
    });

    it('uuidOf gives the one form of a UUID, or null', () => {
      for (const text of [TABLE, TABLE.toUpperCase(), TABLE.replaceAll('-', '')]) {
        expect(uuidOf(text)).toBe(TABLE);
      }
      const bad = [
        ...HOSTILE,
        undefined,
        null,
        `${TABLE}0`,
        `{${TABLE}}`,
        TABLE.replace('-', ''),
        `${TABLE.replaceAll('-', '').slice(0, 31)}-`,
        TABLE.replace('2', 'g'),
      ];
      expect(bad.map((text) => uuidOf(text))).toEqual(bad.map(() => null));
    });

    const ids = (n: number, chars: number) =>
      Array.from({ length: n }, (_, i) => `${i}`.padStart(chars, 'x'));
    it.each([
      // Short ids: a hundred a group.
      [100, 5, [100], 0],
      [101, 5, [100, 1], 0],
      [300, 5, [100, 100, 100], 0],
      [301, 5, [100, 100, 100], 1],
      // 79 characters each: 75 are 5,925.
      [100, 60, [75, 25], 0],
      [101, 60, [75, 26], 0],
      [300, 60, [75, 75, 75], 75],
      [301, 60, [75, 75, 75], 76],
      // 219 characters each: 27 are 5,913.
      [100, 200, [27, 27, 27], 19],
      [101, 200, [27, 27, 27], 20],
      [300, 200, [27, 27, 27], 219],
      [301, 200, [27, 27, 27], 220],
    ])('groupsOf shares out %i ids of %i characters: %j and %i left', (n, chars, sizes, rest) => {
      const all = ids(n, chars);
      const { groups, left } = groupsOf(all);
      expect(groups.map((group) => group.length)).toEqual(sizes);
      expect(left).toHaveLength(rest);
      expect([...groups.flat(), ...left]).toEqual(all);
      for (const group of groups) {
        expect(group.length).toBeLessThanOrEqual(PROPERTIES_PER_CALL);
        const query = group.map((id) => `filter_properties=${id}&`).join('');
        expect(query.length).toBeLessThanOrEqual(QUERY_CHARS);
        // Each group is one call the connector takes.
        const input = { ...page, properties: group.join(',') };
        expect(() => buildOf('import_page', input)).not.toThrow();
      }
    });

    it('groupsOf leaves over only what fits into none, takes an id once, and counts what is sent', () => {
      expect(groupsOf([])).toEqual({ groups: [], left: [] });
      expect(groupsOf(['a', 'b', 'a'])).toEqual({ groups: [['a', 'b']], left: [] });
      const huge = 'x'.repeat(QUERY_CHARS);
      expect(groupsOf([huge, 'a'])).toEqual({ groups: [['a']], left: [huge] });
      // Three groups of 27 long ids have 87 characters each to spare: short ones still fit.
      const long = ids(82, 200);
      const { groups, left } = groupsOf([...long, 'a', 'b']);
      expect(groups[0]?.slice(-2)).toEqual(['a', 'b']);
      expect(left).toEqual([long[81]]);
      // The address parser writes a quote as three characters.
      const quoted = ids(100, 60).map((id) => `${id}''''`);
      for (const group of groupsOf(quoted).groups) {
        const { url } = buildOf('import_page', { ...page, properties: group.join(',') });
        expect(new URL(url).search.length).toBeLessThanOrEqual(QUERY_CHARS);
      }
    });
  });
});

describe('errors', () => {
  /** "Limits and refusals" of the facts: every status, with the code the runner makes of it. */
  const STATUSES: [number, SourceErrorCode, string][] = [
    [400, 'refused', 'validation_error'],
    [400, 'refused', 'missing_version'],
    [401, 'signed_out', 'unauthorized'],
    [403, 'not_allowed', 'restricted_resource'],
    [404, 'not_found', 'object_not_found'],
    [406, 'refused', 'row_limit_exceeded'],
    [409, 'refused', 'conflict_error'],
    [414, 'refused', 'validation_error'],
    [429, 'rate_limited', 'rate_limited'],
    [500, 'unavailable', 'internal_server_error'],
    [502, 'unavailable', 'bad_gateway'],
    [503, 'unavailable', 'service_unavailable'],
    [504, 'unavailable', 'gateway_timeout'],
    [529, 'unavailable', 'service_overload'],
    // The status decides, not what the body says.
    [429, 'rate_limited', 'unauthorized'],
    [403, 'not_allowed', 'rate_limited'],
  ];
  it.each(STATUSES)('%i is %s (%s)', async (status, code, name) => {
    const refusal = {
      object: 'error',
      status,
      code: name,
      message: 'words of the vendor',
      additional_data: { retry_after: '7', rate_limit_reason: 'public_api_request_rate_limit' },
    };
    s.fault = () => ({
      ...(json(refusal, status) as { status: number }),
      headers: { 'content-type': 'application/json', 'retry-after': '7' },
    });
    for (const [operation, input] of ALL) {
      expect(await call(operation, input)).toStrictEqual({
        ok: false,
        code: `http_${status}`,
        status,
        ms: expect.any(Number),
        transient: status === 429 || status >= 500,
        // The wait the vendor asks for goes with a refusal that is worth another try.
        ...(status === 429 || status >= 500 ? { retryAfterSeconds: 7 } : {}),
      });
      if (operation === 'current_user') continue;
      probed = [operation, input];
      await askSource(await s.open(), 'account', {});
      expect(s.outcomes.at(-1)).toStrictEqual({ ok: false, code, status });
    }
  });

  it('no answer in time is unavailable, and nothing is asked twice', async () => {
    s.fault = faults.hang();
    s.timeoutMs = 200;
    probed = ['import_page', inputOf('import_page')];
    expect(await call('import_page')).toMatchObject({ ok: false, code: 'timeout' });
    await askSource(await s.open(), 'account', {});
    expect(s.outcomes).toStrictEqual([{ ok: false, code: 'unavailable' }]);
    expect(s.requests).toHaveLength(2);
  });

  it.each(ALL)('%s never throws at an answer it cannot read', async (operation, input, body) => {
    const reply =
      (text: string | Uint8Array, status = 200): Fault =>
      () => ({ status, body: text });
    const whole = JSON.stringify(body);
    const broken: Record<string, Fault> = {
      'no JSON': faults.notJson(),
      'half a text': reply(whole.slice(0, whole.length / 2)),
      'nothing in a 200': faults.empty(200),
      '10,000 levels': reply(`${whole.slice(0, -1)},"x":${'['.repeat(1e4)}${']'.repeat(1e4)}}`),
      'broken UTF-8': reply(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])),
      // Not the empty answer: an empty body and this one both are `null` to a reader.
      null: says(null),
      'a list': says([body]),
      'a text': says('x'),
      'an empty object': says({}),
      'an error in a 200': says({ object: 'error', status: 400, code: 'validation_error' }),
      'a part of an answer': reply(whole, 206),
      'a way to somewhere else': () => ({
        status: 302,
        headers: { location: 'https://foreign.example.com/' },
        body: whole,
      }),
    };
    for (const [what, fault] of Object.entries(broken)) {
      s.fault = fault;
      const answer = await call(operation, input);
      expect(answer.ok && answer.output, what).toEqual(BAD);
    }
    expect(s.requests).toHaveLength(Object.keys(broken).length);
  });

  it.each(ALL)('%s ignores members nobody asked about', async (operation, input, body, want) => {
    const extra = { something_new: { deep: [1] }, warnings: ['x'], next_url: 'https://x.example' };
    const gives = await made(operation, { ...body, ...extra }, input);
    // An object is given whole, with what the vendor added.
    const object = ['import_database', 'import_data_source'].includes(operation);
    expect(gives).toStrictEqual(object ? { ...want, ...extra } : want);
  });

  /** The ends of a list: what the vendor says, and `next` and `capped`, or no answer. */
  const REASON = 'query_result_limit_reached';
  const status = (request_status: Json) => ({ request_status });
  const ENDS: [
    what: string,
    more: JsonObject,
    end: { next: string | null; capped: boolean } | null,
  ][] = [
    ['more, and where', { has_more: true, next_cursor: 'c2' }, { next: 'c2', capped: false }],
    ['the end', { has_more: false, next_cursor: null }, { next: null, capped: false }],
    ['has_more null', { has_more: null }, null],
    ['has_more a text', { has_more: 'false' }, null],
    ['more, but null', { has_more: true, next_cursor: null }, null],
    ['more, but empty', { has_more: true, next_cursor: '' }, null],
    ['more, but a number', { has_more: true, next_cursor: 5 }, null],
    ['more, at an address', { has_more: true, next_cursor: 'https://foreign.example.com' }, null],
    ['more, too long', { has_more: true, next_cursor: 'a'.repeat(2_049) }, null],
    [
      'more, 2,048 long',
      { has_more: true, next_cursor: 'a'.repeat(2_048) },
      {
        next: 'a'.repeat(2_048),
        capped: false,
      },
    ],
    ['more, with a line break', { has_more: true, next_cursor: 'a\r\nb' }, null],
    ['more, with a placeholder', { has_more: true, next_cursor: '{{secret:token}}' }, null],
    ['the end with a cursor', { next_cursor: 'c2' }, { next: null, capped: false }],
    ['the end with an address', { next_cursor: 'https://foreign.example.com/x' }, null],
    ['the end with an object', { next_cursor: {} }, null],
    ['complete', status({ type: 'complete' }), { next: null, capped: false }],
    ['no status', status(null), { next: null, capped: false }],
    [
      'incomplete with a reason',
      status({ type: 'incomplete', incomplete_reason: REASON }),
      {
        next: null,
        capped: true,
      },
    ],
    ['incomplete without one', status({ type: 'incomplete' }), { next: null, capped: true }],
    [
      'a new reason',
      status({ type: 'incomplete', incomplete_reason: 'x' }),
      {
        next: null,
        capped: true,
      },
    ],
    [
      'complete with a reason',
      status({ type: 'complete', incomplete_reason: REASON }),
      {
        next: null,
        capped: true,
      },
    ],
    [
      'complete, reason null',
      status({ type: 'complete', incomplete_reason: null }),
      {
        next: null,
        capped: false,
      },
    ],
    [
      'incomplete and more',
      {
        has_more: true,
        next_cursor: 'c2',
        ...status({ type: 'incomplete' }),
      },
      { next: 'c2', capped: true },
    ],
    ['an unknown type', status({ type: 'paused' }), null],
    ['an unknown type with a reason', status({ type: 'x', incomplete_reason: REASON }), null],
    ['a status without a type', status({}), null],
    ['a status that is a text', status('complete'), null],
    ['results null', { results: null }, null],
    ['results an object', { results: {} }, null],
    ['a result that is no object', { results: [1] }, null],
    ['a result that is null', { results: [null] }, null],
    ['another object', { object: 'page' }, null],
    ['no rows', { results: [] }, { next: null, capped: false }],
  ];
  it.each(LISTS)('%s: every way a list can end', async (operation) => {
    const body = bodyOf(operation);
    const want = madeOf(operation);
    // No way on when they are cut: a search and the list of users have no windows.
    const windows = ['import_page', 'import_values'].includes(operation);
    for (const [what, more, end] of ENDS) {
      const rows = what === 'no rows' ? [] : (want.rows as Json);
      const good = end !== null && (windows || !end.capped);
      if (operation === 'import_search' && what.startsWith('a result that is')) {
        // One odd result must not end a search: the source leaves it out and counts it.
        const came = { ...want, rows: [null] };
        expect(await made(operation, { ...body, ...more }), what).toStrictEqual(came);
        continue;
      }
      expect(await made(operation, { ...body, ...more }), what).toStrictEqual(
        good ? { ...want, rows, ...end } : BAD,
      );
    }
    for (const name of ['has_more', 'results', 'object']) {
      const without = Object.fromEntries(Object.entries(body).filter(([key]) => key !== name));
      expect(await made(operation, without), `${name} missing`).toEqual(BAD);
    }
    const { next_cursor: _, ...rest } = body;
    expect(await made(operation, rest)).toStrictEqual(want);
    expect(await made(operation, { ...rest, has_more: true })).toEqual(BAD);
  });
});

describe('secrets', () => {
  it('the token is in no output, code, call record or audit row, wherever the vendor writes it', async () => {
    const seen: unknown[] = [];
    const run = async (fault: (body: JsonObject) => Fault) => {
      for (const [operation, input, body] of ALL) {
        s.fault = fault(body);
        seen.push(await call(operation, input));
      }
    };
    const echoed = (body: JsonObject) => JSON.stringify(body).replaceAll('Harbour', TOKEN);
    const named = (body: JsonObject): JsonObject => ({
      ...body,
      name: TOKEN,
      [TOKEN]: `Bearer ${TOKEN}`,
      title: [{ plain_text: TOKEN }],
      results: Array.isArray(body.results)
        ? body.results.map((row) => ({ ...(row as JsonObject), name: TOKEN, [TOKEN]: TOKEN }))
        : null,
      bot: { workspace_id: TOKEN, workspace_name: `of ${encodeURIComponent(TOKEN)}` },
    });
    // In names, ids and members of a good answer; there it is seen that it was cleaned.
    await run((body) => says(named(body)));
    expect(seen.every((answer) => (answer as { ok: boolean }).ok)).toBe(true);
    expect(textOf(seen)).toContain('[secret]');
    await run((body) => () => ({ status: 200, body: echoed(body) }));
    // As the cursor: what is left of it is no cursor.
    for (const operation of LISTS) {
      for (const next_cursor of [TOKEN, `c.${TOKEN}`]) {
        for (const has_more of [true, false]) {
          expect(await made(operation, { ...bodyOf(operation), has_more, next_cursor })).toEqual(
            BAD,
          );
        }
      }
    }
    // As what a rollup says it is.
    const property_item = { id: PROPERTY, type: 'rollup', rollup: { type: TOKEN } };
    seen.push(await made('import_values', values([ITEM], { property_item })));
    // In a refusal: body and headers.
    for (const status of [400, 401, 403, 429, 503]) {
      await run(() => () => ({
        status,
        headers: { 'content-type': 'application/json', 'x-echo': TOKEN, 'retry-after': TOKEN },
        body: JSON.stringify({ code: TOKEN, message: `bad token ${TOKEN}`, request_id: TOKEN }),
      }));
    }
    await run(() => says(TOKEN));
    seen.push(await call('import_search', { what: TOKEN, size: 1 }));
    const records = await recordsOf(s);
    expect(records.calls).toHaveLength(s.requests.length);
    expect(records.audit?.length).toBeGreaterThan(0);
    expect(foundIn(textOf(seen), formsOf('token', TOKEN))).toEqual([]);
    expect(foundIn(textOf(records), formsOf('token', TOKEN))).toEqual([]);
  });

  it('the token is in no row and no cursor when the vendor gives it back with a JSON escape', async () => {
    const escaped = TOKEN.replace('_', '\\u005f');
    const written = (body: JsonObject): Fault => {
      const raw = JSON.stringify(body).replaceAll('@@', escaped);
      expect(raw).toContain('ntn\\u005f');
      return () => ({ ...json(null), body: raw });
    };
    const row = { ...ROW, url: '@@', properties: { '@@': { id: 'x', url: 'of @@' } } };
    s.fault = written(list([row]));
    const cleaned = {
      ...ROW,
      url: '[secret]',
      properties: { '[secret]': { id: 'x', url: 'of [secret]' } },
    };
    expect(await call('import_page')).toMatchObject({
      ok: true,
      output: { rows: [cleaned], next: null },
    });
    s.fault = written(list([ROW], { has_more: true, next_cursor: 'c.@@' }));
    const next = await call('import_page');
    expect(foundIn(textOf(next), formsOf('token', TOKEN))).toEqual([]);
    expect(foundIn(textOf(await recordsOf(s)), formsOf('token', TOKEN))).toEqual([]);
  });

  it('what is handed to the gate holds the placeholder, in one header and nowhere else', async () => {
    for (const [operation] of ALL) await made(operation);
    expect(s.handed).toHaveLength(ALL.length);
    for (const request of s.handed) {
      const { Authorization, ...others } = request.headers;
      expect(Authorization).toBe('Bearer {{secret:token}}');
      expect(others).toEqual({
        'Notion-Version': '2026-12-01',
        ...(request.method === 'POST' && { 'Content-Type': 'application/json' }),
      });
      expect(`${request.url}${request.body}`).not.toMatch(/secret/);
    }
    for (const request of s.requests) expect(`${request.url}${request.body}`).not.toContain(TOKEN);
  });
});

describe('only reading', () => {
  it('every operation builds a GET, or a POST to the search or a query, within the limits', () => {
    const more: [string, JsonObject][] = [
      ['import_search', { what: 'page', size: 1, cursor: 'c2' }],
      ['import_page', { ...inputOf('import_page'), cursor: 'c2', edited_from: TIME }],
      ['import_page', { ...inputOf('import_page'), created_from: TIME }],
      ['import_values', { ...inputOf('import_values'), cursor: 'c2' }],
      ['import_users', { cursor: 'c2' }],
    ];
    const search = ['filter', 'sort', 'page_size', 'start_cursor'];
    const query = ['sorts', 'archive_status', 'result_type', 'page_size', 'start_cursor', 'filter'];
    for (const [operation, input] of [...ALL.map(([key, i]) => [key, i] as const), ...more]) {
      const request = buildOf(operation, input);
      expect(request.policy).toEqual({ timeoutMs: 3_000, maxResponseBytes: 4_194_304 });
      const url = new URL(request.url);
      expect(url.origin).toBe(API);
      const members = ['headers', 'method', 'policy', 'url'];
      if (operation === 'import_search' || operation === 'import_page') {
        expect(Object.keys(request).sort()).toEqual(['body', ...members]);
        expect(request.method).toBe('POST');
        expect(url.pathname).toBe(
          operation === 'import_search' ? '/v1/search' : `/v1/data_sources/${TABLE}/query`,
        );
        const allowed = operation === 'import_search' ? search : query;
        const names = Object.keys(JSON.parse(String(request.body)));
        expect(names.filter((name) => !allowed.includes(name))).toEqual([]);
      } else {
        expect(Object.keys(request).sort()).toEqual(members);
        expect(request.method).toBe('GET');
      }
      const body = String(request.body ?? '');
      expect(badRequest(fake, { ...request, body, headers: { ...request.headers } })).toBeNull();
    }
  });

  it('the vendor receives nothing else', async () => {
    for (const [operation] of ALL) await made(operation);
    expect(s.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /v1/search',
      `GET /v1/databases/${DATABASE}`,
      `GET /v1/data_sources/${TABLE}`,
      `POST /v1/data_sources/${TABLE}/query`,
      `GET /v1/pages/${PAGE}/properties/${PROPERTY}`,
      'GET /v1/users',
      'GET /v1/users/me',
      'GET /v1/users/me',
    ]);
    expect(s.badRequests()).toEqual([]);
  });

  it('the same operations serve another header, and only that changes', () => {
    const header = { Authorization: 'Bearer {{secret:oauthAccessToken}}' };
    const others = notionOperations({ host: NOTION_HOST, header });
    expect(others.map((o) => o.key)).toEqual(notion.operations.map((o) => o.key));
    for (const [operation, input] of ALL) {
      const mine = buildOf(operation, input);
      const other = operationOf(operation, { operations: others }).build(view, input);
      expect(other).toEqual({ ...mine, headers: { ...mine.headers, ...header } });
    }
  });
});
