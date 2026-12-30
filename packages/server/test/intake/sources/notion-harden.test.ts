// The connector and the source `notion`, attacked (TIMPVNS08): by someone who wants another host or
// path, another customer's data, the token or a worker that never stops, and by a vendor whose
// answers are wrong or move. What the tests of the earlier steps prove is not repeated here; the
// step's report names them beside each group, H1 to H14. What broke is repaired; a test called "a
// known limit" writes down what stays, and fails when it is no longer so.
import type { Json, JsonObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectorInputError,
  createConnection,
  removeConnection,
} from '../../../src/connectors/index.ts';
import { notion as connector, NOTION_HOST } from '../../../src/connectors/types/notion.ts';
import {
  askSource,
  type CallOutcome,
  type Cell,
  joinFields,
  type Outcome,
  openSource,
  type Paged,
  type ReadState,
  readPage,
  readSlice,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { notion } from '../../../src/intake/sources/notion.ts';
import { fieldsOf as describedAs } from '../../../src/intake/sources/notion-cells.ts';
import { minuteOf, type Place, step } from '../../../src/intake/sources/notion-window.ts';
import { seedTenant } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  type FakeColumn,
  type FakeNotionRow,
  type FakeTable,
  makeNotionFake,
  NOTION_TOKEN,
  type NotionOptions,
  type NotionWorld,
  notionId,
  richText,
} from './fakes/notion.ts';
import {
  badRequest,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// ---------- made-up tables ----------

const TABLE = notionId('source/h');
const DATABASE = notionId('database/h');
const OTHER_TABLE = notionId('source/h2');
const rowId = (n: number): string => notionId(`h/${n}`);
const times = <T>(count: number, of: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => of(i + 1));
const minute = (n: number): string => new Date(Date.UTC(2026, 2, 2, 8, n)).toISOString();
const LATER = '2026-05-05T05:05:00.000Z';

const column = (
  name: string,
  id: string,
  type: string,
  config: JsonObject = type === 'number' ? { format: 'number' } : {},
): FakeColumn => ({ name, id, type, config });
const TITLE: FakeColumn = { name: 'Name', id: 'title', type: 'title' };
const NOTE = column('Note', 'nte', 'rich_text');
const COUNT = column('Count', 'cnt', 'number');
const LINKS = column('Links', 'lnk', 'relation', { data_source_id: OTHER_TABLE });
const CREW = column('Crew', 'crw', 'people');
const TEXT = column('Text', 'txt', 'rich_text');
const SUM = column('Sum', 'sum', 'rollup', {
  function: 'show_original',
  relation_property_id: 'lnk',
});

const tableOf = (columns: FakeColumn[], rows: FakeNotionRow[]): FakeTable => ({
  id: TABLE,
  databaseId: DATABASE,
  name: 'H',
  columns: [TITLE, ...columns],
  rows,
  since: { at: LATER, ids: [] },
});
const row = (n: number, at: number, values: Record<string, Json> = {}): FakeNotionRow => ({
  id: rowId(n),
  created: minute(at),
  values: { Name: richText(`Row ${n}`), ...values },
});
const optionsFor = (table: FakeTable, more: NotionOptions = {}): NotionOptions => ({
  queryLimit: 10_000,
  tables: [table, ...(more.tables ?? [])],
  databases: [{ id: DATABASE, title: 'H' }],
  ...Object.fromEntries(Object.entries(more).filter(([name]) => name !== 'tables')),
});
const worldOf = (table: FakeTable, more: NotionOptions = {}): NotionWorld =>
  makeNotionFake(optionsFor(table, more)).world();

/** Two groups of columns: ids of 200 characters, 27 of which and the title fill a call. */
const longId = (n: number): string => `c${n}`.padEnd(200, 'x');
const wideColumns = times(30, (n) => column(`C${n}`, longId(n), 'number'));
const same = (value: number) => Object.fromEntries(times(30, (n) => [`C${n}`, value]));
const SECOND = longId(30);

const links = (count: number, seed = 'l'): JsonObject[] =>
  times(count, (n) => ({ id: notionId(`${seed}/${n}`) }));
const people = (count: number): JsonObject[] =>
  times(count, (n) => ({ object: 'user', id: notionId(`p/${n}`) }));
const mentions = (count: number): JsonObject[] =>
  times(count, (n) => ({
    type: 'mention',
    mention: { type: 'page', page: { id: notionId(`m/${n}`) } },
    plain_text: `@${n} `,
    href: null,
  }));
const numbers = (count: number): JsonObject[] =>
  times(count, (n) => ({ type: 'number', number: n }));
const idsIn = (list: readonly JsonObject[]): string => list.map(({ id }) => id).join('|');

// ---------- a call in memory ----------

type Vendor = (req: RecordedRequest) => TestReply | Promise<TestReply>;
interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}
/** Every request the source made in the test that runs, as it would go to the gate. */
let sent: Sent[] = [];

const vendorOf =
  (world: NotionWorld): Vendor =>
  (req) =>
    world.answer(req, new Set([NOTION_TOKEN]));
const JSON_TYPE = { 'content-type': 'application/json' };
const json = (body: Json, status = 200): TestReply => ({
  status,
  headers: JSON_TYPE,
  body: JSON.stringify(body),
});
const listed = (results: Json[], next: string | null = null, more: JsonObject = {}): TestReply =>
  json({ object: 'list', results, next_cursor: next, has_more: next !== null, ...more });

const CODES: Record<number, SourceErrorCode> = {
  401: 'signed_out',
  403: 'not_allowed',
  404: 'not_found',
  429: 'rate_limited',
};
const operationOf = (key: string) => {
  const found = connector.operations.find((one) => one.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
/** What an operation makes of a body with status 200. */
const readOf = (operation: string, body: string, path = '/x'): Record<string, Json> =>
  operationOf(operation).read({
    status: 200,
    body: Buffer.from(body),
    call: { path },
  } as unknown as Parameters<ReturnType<typeof operationOf>['read']>[0]);

async function callIn(vendor: Vendor, operation: string, input: JsonObject): Promise<CallOutcome> {
  if (!notion.operations.includes(operation)) throw new Error(`${operation} is not of the source`);
  let built: ReturnType<ReturnType<typeof operationOf>['build']>;
  try {
    built = operationOf(operation).build({ host: NOTION_HOST, settings: {} }, input);
  } catch (error) {
    if (error instanceof ConnectorInputError) return { ok: false, code: 'refused' };
    throw error;
  }
  const { method, headers = {} } = built;
  const url = String(built.url);
  const body = String(built.body ?? '');
  sent.push({ method, url, headers: { ...headers }, body });
  const target = url.slice(`https://${NOTION_HOST}`.length);
  const [path = ''] = target.split('?');
  const reply = await vendor({
    method,
    url: target,
    path,
    query: {},
    headers: {
      ...JSON_TYPE,
      authorization: `Bearer ${NOTION_TOKEN}`,
      'notion-version': '2026-12-01',
    },
    body,
  });
  if ('hang' in reply) return { ok: false, code: 'unavailable' };
  const { status } = reply;
  const answer = String(reply.body ?? '');
  if (Buffer.byteLength(answer) > SOURCE_LIMITS.answerBytes) {
    return { ok: false, code: 'too_large' };
  }
  if (status >= 400) {
    return {
      ok: false,
      code: CODES[status] ?? (status >= 500 ? 'unavailable' : 'refused'),
      status,
    };
  }
  const value = operationOf(operation).read({
    status,
    body: Buffer.from(answer),
    call: { path },
  } as unknown as Parameters<ReturnType<typeof operationOf>['read']>[0]);
  if ('error' in value) return { ok: false, code: value.error as SourceErrorCode, status };
  return { ok: true, value };
}

/** One question of at most four calls. */
function contextOf(vendor: Vendor): SourceContext {
  let calls = 0;
  return {
    connector: 'notion',
    now: new Date(),
    call(operation, input) {
      calls += 1;
      if (calls > notion.pace.maxCalls) throw new Error('a question made a fifth call');
      return callIn(vendor, operation, input);
    },
  };
}
/** A context whose every call answers this value, as the connector would have read it. */
const given = (value: object): SourceContext => ({
  connector: 'notion',
  now: new Date(),
  call: async () => ({ ok: true, value: value as Record<string, Json> }),
});

interface Listing<T> {
  items: T[];
  notices: Record<string, number>;
  /** The code that ended the list, or null at its end. */
  end: SourceErrorCode | null;
  questions: number;
  codes: SourceErrorCode[];
}
type Kind = 'objects' | 'fields' | 'users';

/** A whole list, question by question; one that ends with a code is asked again `patience` times. */
async function listAll<T = SourceObject>(
  what: Kind,
  vendor: Vendor,
  options: { patience?: number; most?: number; between?: (questions: number) => void } = {},
): Promise<Listing<T>> {
  const { patience = 0, most = 2_000, between } = options;
  const got: Listing<T> = { items: [], notices: {}, end: null, questions: 0, codes: [] };
  let cursor: string | null = null;
  let refused = 0;
  do {
    if (got.questions >= most) throw new Error(`${what} does not end in ${most} questions`);
    got.questions += 1;
    const q = { cursor, params: {}, object: TABLE };
    const page = (await notion[what]?.(contextOf(vendor), q)) as Outcome<Paged<T>>;
    between?.(got.questions);
    if (!page.ok) {
      got.codes.push(page.code);
      refused += 1;
      if (refused > patience) return { ...got, end: page.code };
      continue;
    }
    refused = 0;
    if (page.value.cursor !== null && page.value.cursor === cursor) throw new Error('same cursor');
    got.items.push(...page.value.items);
    for (const { code, count } of page.value.notices ?? []) {
      got.notices[code] = (got.notices[code] ?? 0) + count;
    }
    cursor = page.value.cursor;
  } while (cursor !== null || refused > 0);
  return got;
}
async function fieldsOf(vendor: Vendor): Promise<SourceField[]> {
  const { items, end } = await listAll<SourceField>('fields', vendor);
  if (end !== null) throw new Error(`fields answer ${end}`);
  return joinFields([{ items, cursor: null }]).fields;
}

interface Got {
  /** The cells by column, of the rows by id. */
  rows: Map<string, Record<string, Cell>>;
  ids: string[];
  deleted: string[];
  notices: SourceNotice[];
  pages: SourcePage[];
  waits: number;
  questions: number;
  /** The code that ended the read, `null` at its end. */
  end: SourceErrorCode | null;
  cursor: string | null;
}
interface ReadOptions {
  fields?: SourceField[];
  size?: number;
  since?: string;
  cursor?: string | null;
  /** At most so many questions, else the read goes on without end. */
  most?: number;
  after?: (question: number, got: Got) => void;
}

/** Reads page after page, each from nothing but the cursor before; too large asks for half. */
async function readAll(vendor: Vendor, options: ReadOptions = {}): Promise<Got> {
  const { most = 300, since } = options;
  let { size = 100 } = options;
  const fields = options.fields ?? (await fieldsOf(vendor));
  const got: Got = {
    rows: new Map(),
    ids: [],
    deleted: [],
    notices: [],
    pages: [],
    waits: 0,
    questions: 0,
    end: null,
    cursor: options.cursor ?? null,
  };
  for (;;) {
    if (got.questions >= most) throw new Error(`the read does not end in ${most} questions`);
    got.questions += 1;
    const page = await notion.read(contextOf(vendor), {
      object: TABLE,
      fields,
      size,
      cursor: got.cursor,
      params: {},
      since: since === undefined ? null : { at: since },
    });
    if (!page.ok && page.code === 'too_large' && size > 1) {
      size = Math.floor(size / 2);
      continue;
    }
    if (!page.ok) return { ...got, end: page.code };
    const { value } = page;
    if (value.cursor !== null && value.cursor === got.cursor) throw new Error('the same cursor');
    got.pages.push(value);
    value.ids.forEach((id, i) => {
      got.ids.push(id);
      const cells = value.table.rows[i] ?? [];
      got.rows.set(
        id,
        Object.fromEntries(value.table.columns.map((name, c) => [name, cells[c] ?? null])),
      );
    });
    got.deleted.push(...(value.deleted ?? []));
    got.notices.push(...(value.notices ?? []));
    got.waits += value.waitMs === undefined ? 0 : 1;
    got.cursor = value.cursor;
    options.after?.(got.questions, got);
    if (got.cursor === null) return got;
  }
}

const sorted = (ids: Iterable<string>): string[] => [...ids].sort();
const once = (got: Got): void => expect(new Set(got.ids).size).toBe(got.ids.length);
/** Every row once, and the read ended. */
function whole(got: Got, count: number): void {
  expect(got.end).toBeNull();
  expect(sorted(got.ids)).toEqual(sorted(times(count, rowId)));
}
const countOf = (got: Pick<Got, 'notices'>, code: string, name?: string): number =>
  got.notices
    .filter((one) => one.code === code && (name === undefined || one.column === name))
    .reduce((sum, { count }) => sum + count, 0);

const isQuery = (req: { url: string }): boolean => /\/query\?/.test(req.url);
const isValues = (req: { url: string }): boolean => req.url.includes('/properties/');
const isLater = (req: RecordedRequest): boolean =>
  req.url.includes('start_cursor') || req.body.includes('start_cursor');
const asksFor = (req: RecordedRequest, id: string): boolean =>
  isQuery(req) && req.url.split(/[?&]/).includes(`filter_properties=${id}`);
const bodyOf = (text: string): JsonObject => JSON.parse(text) as JsonObject;

/** Good answers with their JSON changed. */
const changed =
  (vendor: Vendor, change: (body: JsonObject, req: RecordedRequest) => JsonObject): Vendor =>
  async (req) => {
    const reply = await vendor(req);
    if ('hang' in reply || reply.status !== 200) return reply;
    return json(change(bodyOf(String(reply.body)), req));
  };
/** The rows of a query changed. */
const rowsChanged = (vendor: Vendor, change: (one: JsonObject, at: number) => JsonObject): Vendor =>
  changed(vendor, (body, req) =>
    isQuery(req) ? { ...body, results: (body.results as JsonObject[]).map(change) } : body,
  );
const withProperties = (one: JsonObject, more: JsonObject): JsonObject => ({
  ...one,
  properties: { ...(one.properties as JsonObject), ...more },
});

/** A page as the vendor writes it, for answers made up whole. */
const pageOf = (n: number, at: string, properties: JsonObject = {}): JsonObject => ({
  object: 'page',
  id: rowId(n),
  created_time: at,
  last_edited_time: at,
  in_trash: false,
  is_archived: false,
  url: null,
  properties: {
    Name: { id: 'title', type: 'title', title: [{ type: 'text', plain_text: `Row ${n}` }] },
    ...properties,
  },
});
/** A vendor that serves rows in order from one list, so that many cost no sorting. */
const serving =
  (all: readonly JsonObject[], limit = 10_000): Vendor =>
  (req) => {
    const body = bodyOf(req.body);
    const { and = [] } = (body.filter ?? {}) as { and?: { created_time?: JsonObject }[] };
    const from = String(and.find((one) => one.created_time)?.created_time?.on_or_after ?? '');
    const start = from === '' ? 0 : all.findIndex((one) => String(one.created_time) >= from);
    const end = Math.min(all.length, start + limit);
    const at = Number(String(body.start_cursor ?? `c${start}`).slice(1));
    const next = at + Number(body.page_size);
    const status = { type: all.length > end ? 'incomplete' : 'complete' };
    return listed(all.slice(at, Math.min(next, end)), next < end ? `c${next}` : null, {
      request_status: status,
    });
  };

/** Mulberry32, so that a failure can be made again. */
function randomFrom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// ---------- requests ----------

/** What the kit allows, for the table of these tests. */
const allowed = makeNotionFake(optionsFor(tableOf([], [])));
/** The parts of a hostile text that must stand in no request. */
const TRACES = /secret:|foreign|steal|\.\.|%2e%2e|%2E%2E|attacker|everything|\[secret\]/;

/** No request since `from` does more than read, holds a hostile text or has an unknown member. */
function clean(from = 0): void {
  for (const req of sent.slice(from)) {
    expect([req.url, badRequest(allowed, req)]).toEqual([req.url, null]);
    expect(`${req.url} ${req.body}`).not.toMatch(TRACES);
    expect(req.headers.Authorization).toBe('Bearer {{secret:token}}');
  }
}

const HOSTILE = [
  '../users',
  '%2e%2e',
  '%2E%2E%2Fusers',
  'https://foreign.example.test/steal',
  '//foreign.example.test/steal',
  '@foreign.example.test/',
  '{{secret:token}}',
  '[secret]',
  'x\r\nx-sent-by: attacker',
  'x&everything=true#',
  `${notionId('x')}\n`,
  `${notionId('x')}/query`,
  `${notionId('x')}/../../users/steal`,
];

let started: StartedSource | null = null;
let logged: string[] = [];
beforeAll(prepareKit, 60_000);
beforeEach(() => {
  sent = [];
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
});
afterEach(async () => {
  await started?.close();
  started = null;
  vi.restoreAllMocks();
});
/** The source behind the runner and the real gate. */
async function start(table: FakeTable, more: NotionOptions = {}): Promise<StartedSource> {
  started = await startSource(notion, makeNotionFake(optionsFor(table, more)));
  return started;
}
/** The vendor as a fault of the kit, for the queries only. */
const asFault =
  (vendor: Vendor): Fault =>
  (req, real) =>
    isQuery(req) ? vendor(req) : real();
const stateOf = (more: Partial<ReadState> = {}): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size: 100,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
  ...more,
});

// ---------- H1 ----------

describe('H1 windows at real size', () => {
  it('a minute of 3,000 rows between others is read whole by the runner, and nothing twice', async () => {
    const s = await start(tableOf([], []));
    const fields = await s.fields(TABLE);
    // As little of each row as is read: what the gate does with it takes most of the time.
    const all = times(3_082, (n) => {
      const at = minute(n <= 37 ? n : n <= 3_037 ? 100 : 63 + n);
      return { object: 'page', id: rowId(n), created_time: at, last_edited_time: at };
    }).map((one) => ({ ...one, properties: {} }));
    s.fault = asFault(serving(all));
    const from = s.handed.length;
    const d = await s.drive(TABLE, { fields, maxPages: 100 });
    expect([d.end.state, d.refusals, d.log.length, d.rows.size]).toEqual([
      'done',
      [],
      3_082,
      3_082,
    ]);
    // One question for each full page and a few for the windows.
    expect(s.handed.length - from).toBeLessThan(40);
  });

  it('rows held back for the next window do not use up the rows of an object', async () => {
    const s = await start(tableOf([], []));
    const fields = await s.fields(TABLE);
    // The last rows of every page share a minute with the next page, so they come twice.
    const all = times(600, (n) => pageOf(n, minute(Math.ceil(n / 7))));
    let came = 0;
    s.fault = asFault(async (req) => {
      const reply = (await serving(all)(req)) as { body: string; status: number };
      came += (bodyOf(reply.body).results as Json[]).length;
      return reply;
    });
    const read = async (rows: number) => {
      const q = { object: TABLE, fields, params: {}, since: null, state: stateOf() };
      const options = { clock: s.clock, limits: { rows }, onPage: async () => {}, budgetMs: 1e6 };
      return readSlice(await s.open(), q, options);
    };
    expect(await read(600)).toMatchObject({ state: 'done', read: { rows: 600 } });
    expect(came).toBeGreaterThan(600);
    expect(await read(599)).toMatchObject({ state: 'stopped', code: 'too_many_rows' });
  });

  /** Rows of these minutes through the window rule, a hundred a page, 10,000 a query. */
  function stepped(minutes: readonly number[]): { end: string; handed: number[] } {
    const at = minutes.map(minute);
    const handed: number[] = [];
    let place: Place<number> = { w: null, t: null, c: null, held: 0 };
    for (let questions = 0; questions < 2_000; questions += 1) {
      const { w, c } = place;
      const begin = w === null ? 0 : at.findIndex((one) => one >= w);
      const end = Math.min(at.length, begin + 10_000);
      const from = c ?? begin;
      const to = Math.min(from + 100, end);
      const taken = step(place, {
        created: at.slice(from, to),
        next: to < end ? to : null,
        capped: at.length - begin > 10_000,
      });
      if ('stop' in taken) return { end: taken.stop, handed };
      for (let i = 0; i < taken.hand; i += 1) handed.push(from + i);
      if (taken.next === null) return { end: 'whole', handed };
      place = taken.next;
    }
    return { end: 'endless', handed };
  }
  it('full minutes one after the other, each just under what a query gives', () => {
    const three = [1, 2, 3].flatMap((at) => Array<number>(9_999).fill(at));
    const got = stepped([0, ...three, 4, 5]);
    expect(got.end).toBe('whole');
    expect(got.handed).toEqual(Array.from({ length: 30_000 }, (_, i) => i));
    // The minute that is too full ends the read behind all that came before it.
    const full = stepped([...Array<number>(9_999).fill(1), ...Array<number>(10_001).fill(2), 3]);
    expect(full.end).toBe('refused');
    expect(full.handed.slice(0, 9_999)).toEqual(Array.from({ length: 9_999 }, (_, i) => i));
  });

  it('the longest cursor of ours is taken, and one character more is not looked at', async () => {
    const columns = times(70, (n) => column(`C${n}`, longId(n), 'number'));
    const fields = await fieldsOf(vendorOf(worldOf(tableOf(columns, []))));
    const place = {
      w: minute(1),
      t: minute(2),
      c: ['a', 'b', 'c'].map((one) => one.repeat(2_048)),
      held: Number.MAX_SAFE_INTEGER,
      most: 100,
      good: 9,
      tries: 2,
      differ: 9,
    };
    const cursor = JSON.stringify(place);
    expect(cursor.length).toBeLessThan(8_000);
    const seen: Json[] = [];
    const vendor: Vendor = (req) => {
      seen.push(bodyOf(req.body).start_cursor ?? null);
      return listed([]);
    };
    expect((await readAll(vendor, { fields, cursor })).end).toBeNull();
    expect(seen).toEqual(place.c);
    const longer = `${cursor}${' '.repeat(8_001 - cursor.length)}`;
    expect((await readAll(vendor, { fields, cursor: longer })).end).toBe('cursor_expired');
    expect(seen).toHaveLength(3);
  });
});

// ---------- H2 ----------

describe('H2 the end', () => {
  /** 31 rows: a crowded minute, lonely ones, and one more crowded at the end. */
  const minutes = times(31, (n) => (n <= 8 ? 1 : n <= 20 ? n : 30));
  const table = tableOf(
    [],
    minutes.map((at, i) => row(i + 1, at)),
  );
  const status = (type: Json, more: JsonObject = {}) => ({ request_status: { type, ...more } });
  const END = { has_more: false, next_cursor: null };
  const REASON = { incomplete_reason: 'query_result_limit_reached' };

  it.each<[string, JsonObject, 'ends' | 'on' | 'bad_answer']>([
    ['no more, complete', { ...END, ...status('complete') }, 'ends'],
    ['no more, and no status', { ...END, request_status: null }, 'ends'],
    [
      'no more, complete, and a cursor',
      { has_more: false, next_cursor: 'c9', ...status('complete') },
      'ends',
    ],
    ['no more, incomplete', { ...END, ...status('incomplete', REASON) }, 'on'],
    ['no more, complete for a reason', { ...END, ...status('complete', REASON) }, 'on'],
    [
      'no more, incomplete, and a cursor',
      { has_more: false, next_cursor: 'c9', ...status('incomplete') },
      'on',
    ],
    ['more, and no cursor', { has_more: true, next_cursor: null }, 'bad_answer'],
    ['neither more nor not', { has_more: null, next_cursor: null }, 'bad_answer'],
    ['no more as a text', { has_more: 'false', next_cursor: null }, 'bad_answer'],
    ['no more as a number', { has_more: 0, next_cursor: null }, 'bad_answer'],
    ['a status nobody knows', { ...END, ...status('partial') }, 'bad_answer'],
    ['a status that is a text', { ...END, request_status: 'complete' }, 'bad_answer'],
    ['a status that is a list', { ...END, request_status: [] }, 'bad_answer'],
    ['the results not there', { ...END, results: null }, 'bad_answer'],
  ])('%s, at every page of a read: %s, %s', async (_what, more, want) => {
    const real = vendorOf(worldOf(table));
    const fields = await fieldsOf(real);
    const { questions } = await readAll(real, { fields, size: 5 });
    expect(questions).toBeGreaterThanOrEqual(8);
    for (let at = 1; at <= questions; at += 1) {
      let n = 0;
      const vendor = changed(real, (body) => {
        n += 1;
        return n === at ? { ...body, ...more } : body;
      });
      const got = await readAll(vendor, { fields, size: 5 });
      once(got);
      if (want === 'ends') expect([at, got.end, got.questions]).toEqual([at, null, at]);
      else if (want === 'bad_answer') {
        expect([at, got.end, got.questions]).toEqual([at, 'bad_answer', at]);
      } else if (got.end === null) whole(got, 31);
      // A followed minute that cannot be finished is refused, never taken for the end.
      else expect([at, got.end]).toEqual([at, 'refused']);
    }
  });

  it.each([true, false])('a capped query that says so on its last page only (%s)', async (last) => {
    for (const queryLimit of [12, 15, 30]) {
      const world = worldOf(table, { queryLimit, incompleteOnLastPage: last });
      whole(await readAll(vendorOf(world), { size: 5 }), 31);
    }
  });
});

// ---------- H3 ----------

describe('H3 rows that move', () => {
  const crowd = tableOf(
    [COUNT],
    times(40, (n) => row(n, n <= 5 ? n : 9, { Count: n })),
  );

  it('the row behind a cursor trashed: a 400 ends the read as expired, and the next one is whole', async () => {
    const fields = await fieldsOf(vendorOf(worldOf(crowd)));
    for (let at = 2; at <= 5; at += 1) {
      const world = worldOf(crowd);
      let gone = '';
      const after = (question: number, { ids }: Got) => {
        if (question !== at) return;
        gone = ids.at(-1) ?? '';
        world.deleteRow(TABLE, gone);
        // This vendor knows its cursors by their row.
        world.expireCursors();
      };
      const got = await readAll(vendorOf(world), { fields, size: 7, after });
      expect([at, got.end]).toEqual([at, 'cursor_expired']);
      const again = await readAll(vendorOf(world), { fields, size: 7 });
      expect(again.end).toBeNull();
      expect(sorted([...again.ids, gone])).toEqual(sorted(times(40, rowId)));
    }
  });

  it('trashed, made and edited all at once in the minute being read: no still row is lost', async () => {
    const fields = await fieldsOf(vendorOf(worldOf(crowd)));
    for (let seed = 1; seed <= 25; seed += 1) {
      const random = randomFrom(seed);
      const world = worldOf(crowd, { queryLimit: 60 });
      const touched = new Set<string>();
      let made = 100;
      const vendor: Vendor = (req) => {
        const n = 1 + Math.floor(random() * 40);
        const id = rowId(n);
        const what = random();
        if (what < 0.25) {
          touched.add(id);
          world.deleteRow(TABLE, id);
        } else if (what < 0.5) {
          made += 1;
          world.createRow(TABLE, row(made, 9, { Count: made }));
        } else if (what < 0.75) world.editRow(TABLE, id, { Count: n }, LATER);
        return vendorOf(world)(req);
      };
      const got = await readAll(vendor, { fields, size: 4 + (seed % 5) });
      expect([seed, got.end]).toEqual([seed, null]);
      once(got);
      const lost = times(40, rowId).filter((id) => !got.rows.has(id) && !touched.has(id));
      expect([seed, lost]).toEqual([seed, []]);
      for (const [id, { Count: value }] of got.rows) {
        expect(id).toBe(rowId(Number(value)));
      }
    }
  });

  it('two reads of changes with edits between and during the first: together nothing is missing', async () => {
    const fields = await fieldsOf(vendorOf(worldOf(crowd)));
    for (let seed = 1; seed <= 20; seed += 1) {
      const random = randomFrom(1_000 + seed);
      const world = worldOf(crowd);
      const now = new Map<string, string>();
      let clock = 0;
      const edit = () => {
        const id = rowId(1 + Math.floor(random() * 40));
        clock += 1;
        const at = new Date(Date.parse(LATER) + clock * 25_000).toISOString();
        world.editRow(TABLE, id, { Count: clock + 1_000 }, at);
        now.set(id, String(clock + 1_000));
      };
      for (let i = 0; i < 12; i += 1) edit();
      const begun = new Date(Date.parse(LATER) + clock * 25_000).toISOString();
      const first = await readAll(vendorOf(world), { fields, size: 3, since: LATER, after: edit });
      edit();
      const second = await readAll(vendorOf(world), { fields, size: 3, since: begun });
      expect([first.end, second.end]).toEqual([null, null]);
      const have = new Map([...first.rows, ...second.rows].map(([id, cells]) => [id, cells.Count]));
      for (const [id, value] of now) expect([seed, id, have.get(id)]).toEqual([seed, id, value]);
      expect(have.size).toBe(now.size);
    }
  });
});

// ---------- H4 ----------

describe('H4 columns that change', () => {
  const FIRST = column('Alpha', 'aaa1', 'rich_text');
  const NEXT = column('Beta', 'bbb1', 'rich_text');
  const PLAIN = [FIRST, NEXT, COUNT, LINKS];
  const table = tableOf(
    PLAIN,
    times(20, (n) =>
      row(n, Math.ceil(n / 3), {
        Alpha: richText(`A${n}`),
        Beta: richText(`B${n}`),
        Count: n,
        Links: links(2),
      }),
    ),
  );
  const linked: FakeTable = {
    ...tableOf([], []),
    id: OTHER_TABLE,
    databaseId: notionId('database/h2'),
    name: 'Linked',
  };
  const LOOKS: Record<string, RegExp> = {
    Alpha: /^A\d+$/,
    Beta: /^B\d+$/,
    Count: /^\d+$/,
    Links: /^[0-9a-f-]{36}\|[0-9a-f-]{36}$/,
  };
  const CHANGES: Record<string, (world: NotionWorld) => void> = {
    renamed: (world) => world.rename(TABLE, 'Alpha', 'Gamma'),
    'two names swapped': (world) => world.swapNames(TABLE, 'Alpha', 'Beta'),
    retyped: (world) => {
      world.retype(TABLE, 'Count', 'rich_text');
      for (const n of times(20, (i) => i)) {
        world.editRow(TABLE, rowId(n), { Count: richText('many') }, LATER);
      }
    },
    deleted: (world) => world.deleteColumn(TABLE, 'Alpha'),
    'deleted and made again': (world) => {
      world.recreateColumn(TABLE, 'Alpha');
      for (const n of times(20, (i) => i)) {
        world.editRow(TABLE, rowId(n), { Alpha: richText('new') }, LATER);
      }
    },
    'deleted, and another called by its id': (world) => {
      world.deleteColumn(TABLE, 'Alpha');
      world.rename(TABLE, 'Beta', 'aaa1');
    },
    'the related table no longer shared': (world) => world.unshare(OTHER_TABLE),
  };

  it.each(
    Object.keys(CHANGES).flatMap((what) =>
      (['refused', 'left_out'] as const).map((deletedNamed) => ({ what, deletedNamed })),
    ),
  )('$what, a deleted one $deletedNamed: no value elsewhere', async ({ what, deletedNamed }) => {
    const more = { deletedNamed, tables: [linked] };
    const fields = await fieldsOf(vendorOf(worldOf(table, more)));
    // Only a column the vendor refuses to be asked for ends a read. It takes a name for an id too.
    const gone = /^deleted(?!.*its id)/.test(what) && deletedNamed === 'refused';
    const want = gone || what.includes('shared') ? 'refused' : null;
    for (const at of [1, 2, 4]) {
      const world = worldOf(table, more);
      const after = (question: number) => {
        if (question === at) CHANGES[what]?.(world);
      };
      const first = await readAll(vendorOf(world), { fields, size: 4, after, most: 30 });
      const second = await readAll(vendorOf(world), { fields, size: 4, most: 30 });
      const anew = await readAll(vendorOf(world), { size: 4, most: 30 });
      whole(anew, 20);
      for (const got of [first, second]) {
        once(got);
        expect([at, got.end]).toEqual([at, want]);
        const empty = new Map<string, number>();
        for (const cells of got.rows.values()) {
          for (const [name, looks] of Object.entries(LOOKS)) {
            const cell = cells[name] ?? null;
            if (cell === null) empty.set(name, (empty.get(name) ?? 0) + 1);
            else expect([name, cell]).toEqual([name, expect.stringMatching(looks)]);
          }
        }
        // Every value that is not there was said.
        for (const [name, count] of empty) {
          const said = countOf(got, 'column_missing', name) + countOf(got, 'value_not_read', name);
          expect([name, said]).toEqual([name, count]);
        }
        if (got.end === null) whole(got, 20);
      }
      if (/renamed|swapped/.test(what)) expect([first.notices, first.end]).toEqual([[], null]);
    }
  });

  it('the one column beside the name deleted: absent is counted, never an empty table', async () => {
    const small = tableOf(
      [COUNT],
      times(6, (n) => row(n, n, { Count: n })),
    );
    for (const deletedNamed of ['left_out', 'refused'] as const) {
      const world = worldOf(small, { deletedNamed });
      const fields = await fieldsOf(vendorOf(world));
      world.deleteColumn(TABLE, 'Count');
      const got = await readAll(vendorOf(world), { fields });
      if (deletedNamed === 'refused') expect([got.end, got.ids]).toEqual(['refused', []]);
      else {
        whole(got, 6);
        expect(countOf(got, 'column_missing', 'Count')).toBe(6);
      }
    }
  });
});

// ---------- H5 ----------

describe('H5 hostile ids', () => {
  it('as columns and as targets of relations, each costs one column', async () => {
    const schema: JsonObject = {
      Name: { id: 'title', name: 'Name', type: 'title', title: {} },
      ...Object.fromEntries(
        HOSTILE.map((id, i) => [`P${i}`, { id, name: `P${i}`, type: 'number', number: {} }]),
      ),
      ...Object.fromEntries(
        HOSTILE.map((data_source_id, i) => [
          `R${i}`,
          { id: `r${i}`, name: `R${i}`, type: 'relation', relation: { data_source_id } },
        ]),
      ),
    };
    const got = await listAll<SourceField>('fields', () =>
      json({ object: 'data_source', id: TABLE, properties: schema }),
    );
    expect(got.end).toBeNull();
    expect(got.items.slice(5).map(({ key }) => key)).toEqual([
      'title',
      ...HOSTILE.map((_, i) => `r${i}`),
    ]);
    expect(got.items.filter(({ refersTo }) => refersTo !== undefined)).toEqual([]);
    expect(got.notices).toEqual({
      column_not_readable: HOSTILE.length,
      relation_not_shared: HOSTILE.length,
    });
    clean();
  });

  it('as tables, databases, parents and people, each is left out and counted', async () => {
    const good = { type: 'database_id', database_id: DATABASE };
    const found = [
      { object: 'data_source', id: TABLE, parent: good },
      ...HOSTILE.map((id) => ({ object: 'data_source', id, parent: good })),
      ...HOSTILE.map((database_id) => ({
        object: 'data_source',
        id: OTHER_TABLE,
        parent: { type: 'database_id', database_id },
      })),
    ];
    const pages = HOSTILE.map((data_source_id, i) => ({
      object: 'page',
      id: rowId(i),
      parent: { type: 'data_source_id', data_source_id, database_id: data_source_id },
    }));
    const sources = [TABLE, ...HOSTILE].map((id) => ({ id, name: 'T' }));
    const vendor: Vendor = (req) => {
      if (req.path === '/v1/search') {
        return listed((bodyOf(req.body).filter as JsonObject).value === 'page' ? pages : found);
      }
      if (req.path === '/v1/users') {
        return listed(HOSTILE.map((id) => ({ object: 'user', id, type: 'person', name: 'P' })));
      }
      if (req.path.startsWith('/v1/databases/')) {
        return json({ object: 'database', id: DATABASE, title: [], data_sources: sources });
      }
      return json({ object: 'data_source', id: OTHER_TABLE, title: [], properties: {} });
    };
    const got = await listAll('objects', vendor);
    expect(got.items.map(({ key }) => key)).toEqual([TABLE, OTHER_TABLE]);
    expect(got.notices).toEqual({
      table_not_readable: 3 * HOSTILE.length,
      table_parent_hidden: 1,
    });
    const people = await listAll<{ id: string }>('users', vendor);
    expect([people.items, people.notices]).toEqual([[], { user_not_readable: HOSTILE.length }]);
    expect(sent).toHaveLength(5);
    clean();
  });

  it('as pages, links and properties of a row: the row is kept, and no request holds one', async () => {
    const table = tableOf(
      [LINKS, NOTE],
      times(HOSTILE.length, (n) => row(n, 1, { Links: links(30), Note: richText(`N${n}`) })),
    );
    const vendor = rowsChanged(vendorOf(worldOf(table)), (one, at) =>
      withProperties(
        { ...one, id: HOSTILE[at] ?? '' },
        {
          Links: {
            id: 'lnk',
            type: 'relation',
            relation: HOSTILE.map((id) => ({ id })),
            has_more: true,
          },
          Odd: { id: HOSTILE[at] ?? '', type: 'number', number: 666 },
        },
      ),
    );
    const got = await readAll(vendor);
    expect([got.end, got.ids]).toEqual([null, HOSTILE]);
    expect(countOf(got, 'values_cut', 'Links')).toBe(HOSTILE.length);
    expect(JSON.stringify([...got.rows.values()])).not.toContain('666');
    expect(sent.filter(isValues)).toEqual([]);
    clean();
  });

  it('a whole id beside odd ones: only the good page is asked for the rest of its links', async () => {
    const table = tableOf([LINKS], [row(1, 1, { Links: links(30) }), row(2, 2)]);
    const vendor = rowsChanged(vendorOf(worldOf(table)), (one, at) =>
      at === 0 ? one : { ...one, id: `${rowId(1)}/query` },
    );
    const got = await readAll(vendor);
    expect(got.rows.get(rowId(1))?.Links).toBe(idsIn(links(30)));
    expect(sent.filter(isValues).map(({ url }) => new URL(url).pathname)).toEqual([
      `/v1/pages/${rowId(1)}/properties/lnk`,
    ]);
    clean();
  });

  it('the id of a row has one form, the one a link to it has, however the vendor writes it', async () => {
    const forms = [
      (id: string) => id,
      (id: string) => id.replaceAll('-', ''),
      (id: string) => id.toUpperCase(),
    ];
    const table = tableOf([LINKS], [row(1, 1, { Links: [{ id: rowId(1) }] })]);
    for (const [i, form] of forms.entries()) {
      const written = rowsChanged(vendorOf(worldOf(table)), (one) =>
        withProperties(
          { ...one, id: form(rowId(1)) },
          {
            Links: {
              id: 'lnk',
              type: 'relation',
              relation: [{ id: form(rowId(1)) }],
              has_more: false,
            },
          },
        ),
      );
      const got = await readAll(written);
      expect([i, got.ids]).toEqual([i, [rowId(1)]]);
      expect(got.rows.get(rowId(1))).toMatchObject({ id: rowId(1), Links: rowId(1) });
      const trashed = rowsChanged(written, (one) => ({ ...one, in_trash: true }));
      expect((await readAll(trashed)).deleted).toEqual([rowId(1)]);
    }
  });
});

// ---------- H6 ----------

describe('H6 values that go into the next request', () => {
  const table = tableOf(
    [NOTE],
    times(9, (n) => row(n, Math.ceil(n / 4))),
  );
  const ODD: Json[] = [
    {},
    { cursor: 'c' },
    ['c2'],
    [],
    0,
    true,
    '',
    ' ',
    'a b',
    'a"b',
    'a\\b',
    'é',
    'a'.repeat(100_000),
    `${'a'.repeat(2_040)}://foreign`,
    ...HOSTILE.filter((text) => !/^[%@]|^\.\.|^x&|^\/\//.test(text) && !text.includes('/')),
    'https://foreign.example.test/steal',
  ];

  it('a next cursor of another kind ends the read, and is asked for by nobody', async () => {
    const real = vendorOf(worldOf(table));
    const fields = await fieldsOf(real);
    for (const next_cursor of ODD) {
      const from = sent.length;
      const got = await readAll(
        changed(real, (body) => ({ ...body, has_more: true, next_cursor })),
        { fields },
      );
      expect([next_cursor, got.end, got.ids]).toEqual([next_cursor, 'bad_answer', []]);
      expect(sent.length - from).toBe(1);
      for (const what of ['objects', 'users'] as const) {
        const vendor: Vendor = () =>
          json({ object: 'list', results: [], has_more: true, next_cursor });
        expect([next_cursor, (await listAll(what, vendor)).end]).toEqual([
          next_cursor,
          'bad_answer',
        ]);
      }
    }
    clean();
  });

  it('a cursor with the letters of an address or a query stays one value', async () => {
    const fields = await fieldsOf(vendorOf(worldOf(table)));
    for (const next of ['../users', '%2e%2e', 'x&page_size=1#', '//x.example.test/', '@x/']) {
      const bodies: JsonObject[] = [];
      await readAll(
        (req) => {
          bodies.push(bodyOf(req.body));
          const some = times(3, (n) => pageOf(n, minute(1)));
          return bodies.length === 1 ? listed(some, next) : listed([]);
        },
        { fields },
      );
      expect(bodies[1]).toEqual({ ...bodies[0], start_cursor: next });
      const users: string[] = [];
      await listAll('users', (req) => {
        users.push(req.url);
        return listed([], users.length === 1 ? next : null);
      });
      const url = new URL(`https://x.test${users[1]}`);
      expect([url.pathname, [...url.searchParams]]).toEqual([
        '/v1/users',
        [
          ['page_size', '100'],
          ['start_cursor', next],
        ],
      ]);
    }
  });

  it('a time of creation that is none ends the read; one years ahead goes into the exact shape', async () => {
    const real = vendorOf(worldOf(table));
    const fields = await fieldsOf(real);
    const wrong: Json[] = [
      ...ODD.filter((one) => one !== 'a b'),
      ...HOSTILE,
      '2026-03-02T08:00:00.000Z/../users',
      '2026-03-02T08:00:00.000Z\n',
      '2026-03-02T08:00:00.000Z","or":[]',
      '2026-13-02T08:00:00.000Z',
      '+012026-03-02T08:00:00.000Z',
      1_772_438_400_000,
    ];
    for (const created_time of wrong) {
      const from = sent.length;
      const vendor = rowsChanged(real, (one, at) => (at === 8 ? { ...one, created_time } : one));
      const got = await readAll(vendor, { fields });
      expect([created_time, got.end, sent.length - from]).toEqual([created_time, 'bad_answer', 1]);
    }
    for (const at of ['9999-12-31T23:59:59.999Z', '2999-01-01T00:00:30+00:00']) {
      const some = [...times(3, (n) => pageOf(n, minute(n))), pageOf(4, at)];
      const bodies: JsonObject[] = [];
      const vendor: Vendor = (req) => {
        bodies.push(bodyOf(req.body));
        return bodies.length === 1 ? listed(some, 'c2') : listed(some.slice(3));
      };
      whole(await readAll(vendor, { fields }), 4);
      expect(bodies[1]).toEqual({
        sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        archive_status: 'all',
        result_type: 'page',
        page_size: 100,
        filter: {
          and: [{ timestamp: 'created_time', created_time: { on_or_after: minuteOf(at) } }],
        },
      });
    }
    clean();
  });

  it('our own cursor with any member replaced asks nobody, or asks in the exact shape', async () => {
    const fields = await fieldsOf(vendorOf(worldOf(table)));
    const good: JsonObject = {
      w: minute(1),
      t: minute(2),
      c: ['c1'],
      held: 1,
      most: 7,
      good: 1,
      tries: 1,
      differ: 1,
    };
    const values: Json[] = [
      ...ODD,
      ...ODD.slice(6).map((one) => [one]),
      ...HOSTILE,
      ...HOSTILE.map((one) => [one]),
      null,
      -1,
      1.5,
      101,
      1e300,
      '2026-03-02T08:00:30.000Z',
      '2026-03-02',
      [],
      ['c1', 'c2'],
      [['c1']],
      { __proto__: null },
    ];
    let asked = 0;
    for (const name of Object.keys(good)) {
      for (const value of values) {
        const cursor = JSON.stringify({ ...good, [name]: value });
        const from = sent.length;
        const got = await readAll(() => listed([]), { fields, cursor });
        if (sent.length === from) {
          expect([name, value, got.end]).toEqual([name, value, 'cursor_expired']);
          continue;
        }
        asked += 1;
        const { filter, start_cursor, page_size, ...rest } = bodyOf(sent.at(-1)?.body ?? '');
        expect(Object.keys(rest)).toEqual(['sorts', 'archive_status', 'result_type']);
        expect(page_size === 7 || page_size === 100).toBe(true);
        if (start_cursor !== undefined) expect(typeof start_cursor).toBe('string');
        const stamp = { timestamp: 'created_time', created_time: { on_or_after: minute(1) } };
        if (filter !== undefined) expect(filter).toEqual({ and: [stamp] });
      }
    }
    expect(asked).toBeGreaterThan(0);
    for (const req of sent) expect(badRequest(allowed, req)).toBeNull();
  });

  it('a cursor of one question given to another is expired, and nobody is asked', async () => {
    const world = worldOf(
      tableOf(
        [NOTE, LINKS],
        times(9, (n) => row(n, 1)),
      ),
      {
        users: times(150, (n) => ({
          id: notionId(`person/${n}`),
          type: 'person' as const,
          name: null,
        })),
      },
    );
    const vendor = vendorOf(world);
    const fields = await fieldsOf(vendor);
    const first = async (what: Kind | 'read'): Promise<string> => {
      const q = { cursor: null, params: {}, object: TABLE };
      const page =
        what === 'read'
          ? await notion.read(contextOf(vendor), { ...q, fields, size: 4, since: null })
          : await notion[what]?.(contextOf(vendor), q);
      return (page?.ok ? page.value.cursor : null) ?? '';
    };
    const kinds = ['objects', 'fields', 'users', 'read'] as const;
    const cursors = await Promise.all(kinds.map(first));
    expect(cursors.every((one) => one !== '')).toBe(true);
    sent = [];
    for (const [i, what] of kinds.entries()) {
      for (const [j, cursor] of cursors.entries()) {
        if (i === j) continue;
        const q = { cursor, params: {}, object: TABLE };
        const page =
          what === 'read'
            ? await notion.read(contextOf(vendor), { ...q, fields, size: 4, since: null })
            : await notion[what]?.(contextOf(vendor), q);
        expect([what, kinds[j], page]).toEqual([
          what,
          kinds[j],
          { ok: false, code: 'cursor_expired' },
        ]);
      }
    }
    expect(sent).toEqual([]);
  });

  it('a cursor of another table: refused with a place of the vendor; without one, a known limit', async () => {
    const world = worldOf(table);
    const fields = await fieldsOf(vendorOf(world));
    const behind = JSON.stringify({ w: null, t: minute(1), c: ['cur-of-another'], held: 0 });
    const got = await readAll(vendorOf(world), { fields, cursor: behind });
    expect([got.end, got.ids]).toEqual(['cursor_expired', []]);
    // The cursor names no table: the runner keeps the state of each object by itself. A start of a
    // window of another table reads on from that minute, and says only that rows are gone.
    const window = JSON.stringify({
      w: minute(2),
      t: null,
      c: null,
      held: 3,
    });
    const short = await readAll(vendorOf(world), { fields, cursor: window });
    expect([short.end, short.ids.length]).toEqual([null, 5]);
  });

  it('whatever goes into an operation, a request in one of eight shapes comes out, or none', () => {
    const random = randomFrom(8);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const samples = allowed.inputs;
    const names = [...new Set(Object.values(samples).flatMap((all) => all.flatMap(Object.keys)))];
    const values: Json[] = [
      ...ODD,
      ...HOSTILE,
      ...Object.values(samples).flatMap((all) => all.flatMap((one) => Object.values(one))),
      null,
      101,
      1,
    ];
    let [built, refused] = [0, 0];
    for (let n = 0; n < 6_000; n += 1) {
      const { key, build } = pick(connector.operations);
      const input: JsonObject = { ...pick(samples[key] ?? [{}]) };
      const changes = Math.floor(random() * 3);
      for (let i = 0; i < changes; i += 1) {
        input[pick([...names, 'url', 'host', 'filter', 'constructor'])] = pick(values);
      }
      try {
        const { method, url, body, headers } = build({ host: 'foreign.test', settings: {} }, input);
        built += 1;
        const req = { method, url, body: String(body ?? ''), headers: { ...headers } };
        const { pathname } = new URL(url);
        const path = pathname.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/, 'ID');
        const why = badRequest(
          { ...allowed, posts: allowed.posts.map((one) => ({ ...one, path: pathname })) },
          req,
        );
        if (why !== null) throw new Error(`${key} ${JSON.stringify(input)}: ${why}`);
        if (
          !/^\/v1\/(search|users|users\/me|databases\/ID|data_sources\/ID(\/query)?|pages\/ID\/properties\/[^/]+)$/.test(
            path,
          )
        ) {
          throw new Error(`${key}: ${path}`);
        }
        expect(headers?.Authorization).toBe('Bearer {{secret:token}}');
      } catch (error) {
        refused += 1;
        if (!(error instanceof ConnectorInputError)) throw error;
      }
    }
    expect(built).toBeGreaterThan(1_000);
    expect(refused).toBeGreaterThan(1_000);
  });
});

// ---------- H7 ----------

describe('H7 the second call of a page', () => {
  /** One list of 130 links, asked in two pages; the other rows are plain. */
  const linked = tableOf([LINKS], [row(1, 1, { Links: links(130) }), row(2, 2), row(3, 3)]);
  const rolled = tableOf(
    [LINKS, SUM],
    [
      {
        ...row(1, 1, { Sum: { type: 'array', array: numbers(25), function: 'show_original' } }),
        items: { Sum: numbers(130) },
      },
      row(2, 2),
    ],
  );
  /** Another answer to the second page of the values, or to every one from there on. */
  const second = (table: FakeTable, instead: Vendor): Vendor => {
    const real = vendorOf(worldOf(table));
    return (req) => (isValues(req) && isLater(req) ? instead(req) : real(req));
  };
  const edit = (table: FakeTable, change: (body: JsonObject) => JsonObject): Vendor => {
    const real = vendorOf(worldOf(table));
    return changed(real, (body, req) => (isValues(req) && isLater(req) ? change(body) : body));
  };
  const ITEMS = numbers(130).map(({ number }) => String(number));

  it('a foreign next_url is read by nobody, there and on the first page', async () => {
    const next_url = 'https://foreign.example.test/steal?start_cursor=x';
    for (const [table, name, want] of [
      [linked, 'Links', idsIn(links(130))],
      [rolled, 'Sum', ITEMS.join('|')],
    ] as const) {
      const vendor = changed(vendorOf(worldOf(table)), (body, req) =>
        isValues(req)
          ? {
              ...body,
              next_url,
              property_item: { ...(body.property_item as JsonObject), next_url },
            }
          : body,
      );
      const got = await readAll(vendor);
      expect([got.rows.get(rowId(1))?.[name], got.notices]).toEqual([want, []]);
    }
    clean();
  });

  const REPEATED = (body: JsonObject): JsonObject => ({ ...body, has_more: true });
  it.each<[string, (body: JsonObject, turn: number) => JsonObject]>([
    [
      'items of another property',
      (body) => ({
        ...body,
        results: (body.results as JsonObject[]).map((one) => ({ ...one, id: 'oth' })),
      }),
    ],
    [
      'another property',
      (body) => ({ ...body, property_item: { id: 'oth', type: 'relation', relation: {} } }),
    ],
    ['a cursor always new', (body, turn) => ({ ...REPEATED(body), next_cursor: `n${turn}` })],
    [
      'a rollup now',
      (body) => ({
        ...body,
        property_item: { id: 'lnk', type: 'rollup', rollup: { type: 'array' } },
      }),
    ],
    ['items that are no objects', (body) => ({ ...body, results: ['x'] })],
  ])('%s on it: the page comes with the first 25 and the cut counted', async (_what, change) => {
    let turn = 0;
    const got = await readAll(
      edit(linked, (body) => {
        turn += 1;
        return change(body, turn);
      }),
    );
    whole(got, 3);
    expect(got.rows.get(rowId(1))?.Links).toBe(idsIn(links(25)));
    expect([got.notices, got.waits]).toEqual([
      [{ code: 'values_cut', object: TABLE, column: 'Links', count: 1 }],
      0,
    ]);
    expect(sent.filter(isValues).length).toBeLessThanOrEqual(3);
  });

  it('the cursor just used, given again: the gap stays, and it is not asked for ever', async () => {
    const real = vendorOf(worldOf(linked));
    let used = '';
    const vendor: Vendor = async (req) => {
      if (isValues(req) && isLater(req)) {
        used = new URL(`https://x.test${req.url}`).searchParams.get('start_cursor') ?? '';
      }
      return changed(real, (body, now) =>
        isValues(now) && isLater(now) ? { ...body, has_more: true, next_cursor: used } : body,
      )(req);
    };
    const got = await readAll(vendor);
    whole(got, 3);
    expect([countOf(got, 'values_cut'), sent.filter(isValues).length]).toEqual([1, 2]);
  });

  it('a rollup: items of another id are its values, a type that changes leaves the gap', async () => {
    const others = await readAll(
      edit(rolled, (body) => ({
        ...body,
        results: (body.results as JsonObject[]).map((one) => ({ ...one, id: 'elsewhere' })),
      })),
    );
    expect(others.rows.get(rowId(1))?.Sum).toBe(ITEMS.join('|'));
    for (const type of ['number', 'date', 'incomplete', 'unsupported']) {
      const got = await readAll(
        edit(rolled, (body) => ({
          ...body,
          property_item: { id: 'sum', type: 'rollup', rollup: { type, [type]: 130 } },
        })),
      );
      whole(got, 2);
      expect(got.rows.get(rowId(1))?.Sum).toBe(ITEMS.slice(0, 25).join('|'));
      expect(got.notices).toEqual([{ code: 'may_be_cut', object: TABLE, column: 'Sum', count: 1 }]);
    }
  });

  it.each<[string, TestReply, SourceErrorCode | null, number]>([
    ['401', json({}, 401), 'signed_out', 0],
    ['403', json({}, 403), null, 0],
    ['404', json({}, 404), null, 0],
    ['429', json({}, 429), 'rate_limited', 0],
    ['500', json({}, 500), null, 2],
    ['a hang', { hang: true }, null, 2],
    ['an empty 204', { status: 204, body: '' }, null, 0],
    ['half a text', { status: 200, body: '{"object":"list","res' }, null, 0],
  ])('%s on it: %o ends it with %s after %i waits', async (_what, reply, code, waits) => {
    const got = await readAll(second(linked, () => reply));
    if (code !== null) {
      // Nothing of the page is handed on: it is asked again whole.
      expect([got.end, got.pages]).toEqual([code, []]);
      return;
    }
    whole(got, 3);
    expect([got.waits, countOf(got, 'values_cut', 'Links')]).toEqual([waits, 1]);
    expect(got.rows.get(rowId(1))?.Links).toBe(idsIn(links(25)));
  });

  const wide = tableOf(
    wideColumns,
    times(12, (n) => row(n, 1, same(n))),
  );
  it.each<[string, Vendor, SourceErrorCode]>([
    ['401', () => json({}, 401), 'signed_out'],
    ['403', () => json({}, 403), 'not_allowed'],
    ['404', () => json({}, 404), 'not_found'],
    ['429', () => json({}, 429), 'rate_limited'],
    ['500', () => json({}, 500), 'unavailable'],
    ['a hang', () => ({ hang: true }), 'unavailable'],
    ['an empty 204', () => ({ status: 204, body: '' }), 'bad_answer'],
    ['a next address elsewhere', () => listed([], 'https://foreign.example.test/'), 'bad_answer'],
    ['rows of nobody', () => listed(['x']), 'bad_answer'],
  ])('%s on the second group of a wide table: nothing of the page', async (_what, reply, code) => {
    const real = vendorOf(worldOf(wide));
    const fields = await fieldsOf(real);
    for (const from of [1, 2]) {
      let n = 0;
      const vendor: Vendor = (req) => {
        if (asksFor(req, SECOND)) n += 1;
        return asksFor(req, SECOND) && n >= from ? reply(req) : real(req);
      };
      const got = await readAll(vendor, { fields, size: 5 });
      expect([from, got.end, got.pages.length]).toEqual([from, code, from - 1]);
    }
    clean();
  });

  it('the second group with the cursor it was asked with, or the rows of another place', async () => {
    const real = vendorOf(worldOf(wide));
    const fields = await fieldsOf(real);
    const turned = changed(real, (body, req) =>
      asksFor(req, SECOND) && isLater(req)
        ? { ...body, has_more: true, next_cursor: bodyOf(req.body).start_cursor as string }
        : body,
    );
    const got = await readAll(turned, { fields, size: 5 });
    expect([got.end, got.ids.length]).toEqual(['bad_answer', 5]);
    const reversed = changed(real, (body, req) =>
      asksFor(req, SECOND) ? { ...body, results: (body.results as Json[]).toReversed() } : body,
    );
    // The same rows in another order are no page: refused, and no row of two halves.
    const mixed = await readAll(reversed, { fields, size: 5 });
    expect(mixed.end).toBe('refused');
    for (const [id, cells] of mixed.rows) expect(id).toBe(rowId(Number(cells.C1)));
  });
});

// ---------- H8 ----------

describe('H8 cuts at 25', () => {
  const COLUMNS = [LINKS, CREW, TEXT, SUM];
  /** The values of one row with so many entries in each column. */
  const cutRow = (n: number, at: number, counts: readonly number[]): FakeNotionRow => {
    const [l = 0, p = 0, m = 0, r = 0] = counts;
    return {
      ...row(n, at, {
        Links: links(l),
        Crew: people(p),
        Text: mentions(m),
        Sum: { type: 'array', array: numbers(Math.min(r, 25)), function: 'show_original' },
      }),
      items: { Sum: numbers(r) },
    };
  };
  const truthOf = (counts: readonly number[]): Record<string, string | null> => {
    const [l = 0, p = 0, m = 0, r = 0] = counts;
    const text = mentions(m)
      .map((one) => String(one.plain_text))
      .join('');
    return {
      Links: idsIn(links(l)) || null,
      Crew: idsIn(people(p)) || null,
      Text: text || null,
      Sum: times(r, String).join('|') || null,
    };
  };
  /**
   * For each column as many notices as cells that lack something; besides, at most one for a cell of
   * exactly 25, which cannot be told from a cut one.
   */
  function agrees(got: Got, counts: ReadonlyMap<string, readonly number[]>): void {
    for (const [i, { name }] of COLUMNS.entries()) {
      let [short, edge] = [0, 0];
      for (const [id, cells] of got.rows) {
        const of = counts.get(id) ?? [];
        const want = truthOf(of)[name] ?? null;
        const cell = cells[name] ?? null;
        if (cell === want) edge += Number(of[i] === 25);
        else {
          short += 1;
          // What is there is the beginning of the truth.
          expect(want?.startsWith(String(cell))).toBe(true);
        }
      }
      const said = countOf(got, 'values_cut', name) + countOf(got, 'may_be_cut', name);
      expect([name, said >= short, said <= short + edge]).toEqual([name, true, true]);
      if (name === 'Links') expect([name, said]).toEqual([name, short]);
    }
  }

  it.each([25, 26, 27])(
    '%i of each kind in one row: cells and notices are the truth',
    async (n) => {
      for (const { name } of COLUMNS) {
        const counts = COLUMNS.map((one) => (one.name === name ? n : 3));
        const got = await readAll(vendorOf(worldOf(tableOf(COLUMNS, [cutRow(1, 1, counts)]))));
        expect(got.rows.get(rowId(1))).toMatchObject(truthOf(counts));
        expect([n, name, got.notices]).toEqual([n, name, []]);
      }
    },
  );

  it('four cut columns in each of 100 rows: three are filled, every other one is counted', async () => {
    const counts = [26, 27, 26, 26];
    const vendor = vendorOf(
      worldOf(
        tableOf(
          COLUMNS,
          times(100, (n) => cutRow(n, 1, counts)),
        ),
      ),
    );
    const got = await readAll(vendor);
    whole(got, 100);
    agrees(got, new Map(times(100, (n) => [rowId(n), counts])));
    expect(got.notices.reduce((sum, { count }) => sum + count, 0)).toBe(397);
    expect(countOf(got, 'values_cut', 'Links')).toBe(97);
  });

  it('counts around the cut at random, and the same page read twice is equal', async () => {
    for (let seed = 1; seed <= 6; seed += 1) {
      const random = randomFrom(seed);
      const sizes = times(24, () => times(4, () => 22 + Math.floor(random() * 7)));
      const rows = sizes.map((counts, i) => cutRow(i + 1, Math.ceil((i + 1) / 5), counts));
      const vendor = vendorOf(worldOf(tableOf(COLUMNS, rows)));
      const fields = await fieldsOf(vendor);
      const got = await readAll(vendor, { fields, size: 9 });
      whole(got, 24);
      agrees(got, new Map(sizes.map((counts, i) => [rowId(i + 1), counts])));
      const again = await readAll(vendor, { fields, size: 9 });
      expect(again.pages).toEqual(got.pages);
    }
  });

  it('one list of 5,000: three calls, its first 25, and the cut said', async () => {
    const got = await readAll(
      vendorOf(worldOf(tableOf([LINKS], [row(1, 1, { Links: links(5_000) }), row(2, 2)]))),
    );
    whole(got, 2);
    expect(got.rows.get(rowId(1))?.Links).toBe(idsIn(links(25)));
    expect([countOf(got, 'values_cut'), sent.filter(isValues).length]).toEqual([1, 3]);
  });
});

// ---------- H9 ----------

describe('H9 secrets', () => {
  const needles = formsOf('token', NOTION_TOKEN);
  const SIGNED =
    'https://files.example.test/f/plan.pdf?X-Amz-Algorithm=AWS4&X-Amz-Signature=5ca1ab1e';
  const FILE = { type: 'file', file: { url: SIGNED, expiry_time: '2026-12-25T09:00:00.000Z' } };
  const table = tableOf(
    [
      NOTE,
      column('Kind', 'knd', 'select', { options: [{ id: 'o1', name: 'Good' }] }),
      column('Files', 'fls', 'files'),
      column('Papers', 'pap', 'rollup', { function: 'show_original' }),
    ],
    [row(1, 1), row(2, 2)],
  );
  const reply = (body: string, status = 200): TestReply => ({
    status,
    headers: { ...JSON_TYPE, 'x-request-id': NOTION_TOKEN },
    body,
  });
  /** As it is, and with a letter written as a JSON escape. */
  const WRITTEN: [string, string][] = [
    ['as it is', NOTION_TOKEN],
    ['with an escape', NOTION_TOKEN.replace('n', '\\u006e')],
  ];

  it.each(WRITTEN)(
    'the token %s: in no page, list, code, log, call record or audit row',
    async (_how, written) => {
      const s = await start(table);
      const saved = await s.fields(TABLE);
      const open = await s.open();
      const text = [{ type: 'text', plain_text: '@@ in a title' }];
      const properties = {
        '@@': {
          id: 'a1',
          name: '@@',
          type: 'select',
          select: { options: [{ id: '@@', name: '@@' }] },
        },
        Odd: { id: '@@', name: 'of @@', type: 'number', number: { format: '@@' } },
        Title: { id: 'title', name: 'Title', type: 'title', title: {} },
      };
      const cells = {
        '@@': { id: 'nte', type: 'rich_text', rich_text: text },
        Kind: { id: 'knd', type: 'select', select: { id: '@@', name: '@@' } },
        Files: { id: 'fls', type: 'files', files: [{ name: '@@.pdf', ...FILE }] },
        Odd: { id: '@@', type: '@@', '@@': '@@' },
        Name: { id: 'title', type: 'title', title: text },
      };
      s.fault = (req) => {
        const say = (body: Json) => reply(JSON.stringify(body).replaceAll('@@', written));
        const some = { object: 'list', has_more: false, next_cursor: null, request_id: '@@' };
        if (isQuery(req)) {
          return say({ ...some, results: [{ ...pageOf(1, minute(1), cells), url: '@@' }] });
        }
        if (req.path === '/v1/users') {
          const person = { object: 'user', type: 'person', person: { email: '@@' } };
          return say({ ...some, results: [{ ...person, id: rowId(1), name: '@@' }] });
        }
        if (req.path === '/v1/users/me') {
          return say({ object: 'user', bot: { workspace_id: '@@', workspace_name: '@@' } });
        }
        if (req.path === '/v1/search') {
          const found = { object: 'data_source', id: TABLE, parent: { database_id: DATABASE } };
          const pages = req.body.includes('"page"}');
          return say({ ...some, results: pages ? [] : [found] });
        }
        if (req.path.startsWith('/v1/databases/')) {
          const sources = [
            { id: TABLE, name: '@@' },
            { id: '@@', name: '@@' },
          ];
          return say({ object: 'database', id: DATABASE, title: text, data_sources: sources });
        }
        return say({ object: 'data_source', id: TABLE, title: text, properties });
      };
      const seen: unknown[] = [await askSource(open, 'account', {})];
      for (const what of ['objects', 'users'] as const) seen.push(await s.tryAll(what));
      seen.push(await s.tryAll('fields', TABLE));
      const d = await s.drive(TABLE, { fields: saved });
      expect([d.end.state, d.log.length]).toEqual(['done', 1]);
      seen.push(d.raw, d.state, d.end);
      expect(textOf(seen)).toContain('[secret]');
      // As the next place, and in a refusal.
      for (const next_cursor of ['@@', 'c.@@']) {
        const body = JSON.stringify({ object: 'list', results: [], has_more: true, next_cursor });
        s.fault = () => reply(body.replaceAll('@@', written));
        const page = await s.page(open, { object: TABLE, fields: saved });
        expect(page).toEqual({ ok: false, code: 'bad_answer' });
        for (const what of ['objects', 'users'] as const) {
          expect([what, await s.tryAll(what)]).toEqual([what, { ok: false, code: 'bad_answer' }]);
        }
      }
      for (const status of [400, 401, 429, 503]) {
        s.fault = () => reply(`{"code":"${written}","message":"${written}"}`, status);
        seen.push(await s.page(open, { object: TABLE, fields: saved }));
      }
      const all = `${textOf(seen)}\n${textOf(await recordsOf(s))}\n${logged.join('\n')}`;
      expect(foundIn(all, needles)).toEqual([]);
    },
  );

  it('the token with an escape as the next place of a cut list: the cut is counted, nobody is asked for it', async () => {
    const s = await start(tableOf([LINKS], [row(1, 1, { Links: links(130) }), row(2, 2)]));
    const fields = await s.fields(TABLE);
    const from = s.handed.length;
    s.fault = async (req, real) => {
      const reply = await real();
      if (!isValues(req) || 'hang' in reply) return reply;
      const body = { ...bodyOf(String(reply.body)), has_more: true, next_cursor: '@@' };
      return { ...reply, body: JSON.stringify(body).replace('@@', WRITTEN[1]?.[1] ?? '') };
    };
    const d = await s.drive(TABLE, { fields });
    expect([d.end.state, d.log.length, countOf(d, 'values_cut', 'Links')]).toEqual(['done', 2, 1]);
    expect(d.rows.get(rowId(1))?.cells.get('Links')).toBe(idsIn(links(25)));
    const asked = s.handed.slice(from).filter(isValues);
    expect(asked.map(({ url }) => url.includes('start_cursor'))).toEqual([false]);
    const all = `${textOf([d.raw, d.state])}\n${textOf(await recordsOf(s))}\n${logged.join('\n')}`;
    expect(foundIn(all, needles)).toEqual([]);
  });

  it('signed addresses of files, icons and covers are in no page', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const files = [
      { name: 'plan.pdf', ...FILE },
      { name: SIGNED, ...FILE },
      { name: encodeURIComponent(SIGNED), ...FILE },
      { name: 'files.example.test/f/plan.pdf', ...FILE },
    ];
    const property = { type: 'files', files };
    s.fault = asFault(() =>
      listed([
        {
          ...pageOf(1, minute(1), {
            Files: { id: 'fls', ...property },
            Papers: { id: 'pap', type: 'rollup', rollup: { type: 'array', array: [property] } },
          }),
          icon: FILE,
          cover: FILE,
        },
      ]),
    );
    const d = await s.drive(TABLE, { fields });
    const cells = d.rows.get(rowId(1))?.cells;
    expect([cells?.get('Files'), cells?.get('Papers')]).toEqual(['plan.pdf', 'plan.pdf']);
    expect(countOf(d, 'value_not_read')).toBe(6);
    const all = `${textOf([d.raw, d.state])}\n${textOf(await recordsOf(s))}`;
    expect(all).not.toMatch(/x-amz|expiry_time|files\.example|5ca1ab1e/i);
  });

  it('a known limit: of two columns both named [secret] after the cleaning one is lost, in no other column', async () => {
    const s = await start(tableOf([NOTE, TEXT], [row(1, 1)]));
    const fields = await s.fields(TABLE);
    const value = (id: string) => ({
      id,
      type: 'rich_text',
      rich_text: [{ type: 'text', plain_text: `of ${id}` }],
    });
    const named = { [NOTION_TOKEN]: value('nte'), '[secret]': value('txt') };
    s.fault = (req) => {
      if (isQuery(req)) return listed([pageOf(1, minute(1), named)]);
      const described = Object.fromEntries(
        Object.entries(named).map(([name, { id }]) => [name, { id, name, type: 'rich_text' }]),
      );
      return json({ object: 'data_source', id: TABLE, properties: described });
    };
    const d = await s.drive(TABLE, { fields });
    const cells = d.rows.get(rowId(1))?.cells;
    expect([cells?.get('Note'), cells?.get('Text')]).toEqual([null, 'of txt']);
    // In a read it is counted; in the list of columns nothing shows it.
    expect(d.notices).toEqual([
      { code: 'column_missing', object: TABLE, column: 'Note', count: 1 },
    ]);
    expect((await s.fields(TABLE)).slice(5).map(({ key }) => key)).toEqual(['txt']);
  });

  it.each([
    ['in two pieces of one text', [NOTION_TOKEN.slice(0, 9), NOTION_TOKEN.slice(9)]],
    ['with U+0000 inside', [NOTION_TOKEN.replace('-', '-\u0000')]],
  ])('a known limit: the token %s reaches a cell', async (_how, pieces) => {
    const s = await start(tableOf([NOTE], [row(1, 1, { Note: richText(...pieces) })]));
    const d = await s.drive(TABLE);
    expect(d.rows.get(rowId(1))?.cells.get('Note')).toBe(NOTION_TOKEN);
  });
});

// ---------- H10 ----------

describe('H10 lists', () => {
  const tableId = (n: number | string): string => notionId(`list/${n}`);
  const databaseId = (n: number | string): string => notionId(`list-database/${n}`);
  const found = (id: string, database: Json): JsonObject => ({
    object: 'data_source',
    id,
    parent: { type: 'database_id', database_id: database },
  });
  const source = (id: string, name: string): JsonObject => ({ id, name });
  const lastOf = (req: RecordedRequest): string => req.path.slice(req.path.lastIndexOf('/') + 1);
  const searchFor = (req: RecordedRequest): string | null =>
    req.path === '/v1/search' ? String((bodyOf(req.body).filter as JsonObject).value) : null;
  const described = (req: RecordedRequest): TestReply =>
    json({ object: 'data_source', id: lastOf(req), title: [], properties: {} });
  const databaseAnswer = (id: string, sources: JsonObject[], title = 'D'): TestReply =>
    json({ object: 'database', id, title: richText(title), data_sources: sources });
  const keys = (got: Listing<SourceObject>) => got.items.map(({ key }) => key);

  it('one table from two pages of the search and from its database, written in three ways, comes once', async () => {
    const id = tableId(1);
    const bare = id.replaceAll('-', '');
    const vendor: Vendor = (req) => {
      const what = searchFor(req);
      const page = { object: 'page', id: rowId(1) };
      if (what === 'page') {
        return listed([{ ...page, parent: { data_source_id: id.toUpperCase() } }]);
      }
      if (what !== null) {
        return isLater(req)
          ? listed([found(bare, databaseId(1).toUpperCase())])
          : listed([found(id, databaseId(1).replaceAll('-', ''))], 'c2');
      }
      return databaseAnswer(databaseId(1), [source(bare, 'One'), source(id, 'Again')]);
    };
    const got = await listAll('objects', vendor);
    expect(got.items.map(({ key, label }) => [key, label])).toEqual([[id, 'One']]);
    expect(got.notices).toEqual({});
  });

  it('three tables with equal, empty or odd names have three labels', async () => {
    for (const names of [
      ['Jobs', 'Jobs', 'Jobs'],
      ['', '', ''],
      ['\u0000', ' ', ''],
      ['Jobs', ' Jobs ', 'Jobs\u0000'],
      ['x'.repeat(5_000), 'x'.repeat(5_001), 'x'.repeat(5_002)],
    ]) {
      const sources = names.map((name, i) => source(tableId(i), name));
      const got = await listAll('objects', (req) => {
        const what = searchFor(req);
        if (what === 'page') return listed([]);
        if (what !== null) return listed(sources.map(({ id }) => found(String(id), databaseId(1))));
        return databaseAnswer(databaseId(1), sources);
      });
      const labels = got.items.map(({ label }) => label);
      expect([names[0]?.slice(0, 5), labels.length, new Set(labels).size]).toEqual([
        names[0]?.slice(0, 5),
        3,
        3,
      ]);
      expect(labels.every((label) => label !== '' && label.length <= 1_000)).toBe(true);
    }
  });

  it('parents of every odd kind: each table comes, asked by itself', async () => {
    const parents: Json[] = [null, 5, 'x', [], {}, { database_id: {} }, { database_id: [] }];
    parents.push({ type: 'page_id', page_id: rowId(1) }, { type: 'database_id' }, [
      [databaseId(1)],
    ]);
    const rows = parents.map((parent, i) => ({ object: 'data_source', id: tableId(i), parent }));
    const got = await listAll('objects', (req) => {
      const what = searchFor(req);
      if (what === 'page') return listed(parents.map((parent) => ({ object: 'page', parent })));
      if (what !== null) return listed(rows);
      return described(req);
    });
    expect(sorted(keys(got))).toEqual(sorted(parents.map((_, i) => tableId(i))));
    expect(got.notices.table_parent_hidden).toBe(parents.length);
    // The pages that do not say where they stand, and those outside of tables.
    expect([got.notices.list_may_be_short, got.notices.pages_outside]).toEqual([5, 5]);
  });

  it('3,000 tables, each in its own database: 1,250 once, the rest said, in bounded calls', async () => {
    const at = new Map(times(3_000, (n) => [`/v1/databases/${databaseId(n)}`, n]));
    const rows = times(3_000, (n) => found(tableId(n), databaseId(n)));
    const got = await listAll('objects', (req) => {
      const what = searchFor(req);
      if (what === 'page') return listed([]);
      if (what !== null) {
        const from = Number(String(bodyOf(req.body).start_cursor ?? 'c0').slice(1));
        return listed(rows.slice(from, from + 100), from + 100 < 3_000 ? `c${from + 100}` : null);
      }
      const n = at.get(req.path) ?? 0;
      return databaseAnswer(databaseId(n), [source(tableId(n), `T${n}`)]);
    });
    expect([got.items.length, new Set(keys(got)).size]).toEqual([1_250, 1_250]);
    expect(got.notices).toEqual({ too_many_tables: 1 });
    expect(sent.length).toBeLessThan(1_250 + 4 * 31);
  });

  it('5,000 pages of rows cost ten questions, and say that the list may be short', async () => {
    const got = await listAll('objects', (req) => {
      const what = searchFor(req);
      if (what === 'page') {
        const from = Number(String(bodyOf(req.body).start_cursor ?? 'c0').slice(1));
        const page = (n: number) => ({
          object: 'page',
          id: rowId(from + n),
          parent: {
            type: 'data_source_id',
            data_source_id: tableId(1),
            database_id: databaseId(1),
          },
        });
        return listed(times(100, page), from + 100 < 5_000 ? `c${from + 100}` : null);
      }
      if (what !== null) return listed([found(tableId(1), databaseId(1))]);
      return databaseAnswer(databaseId(1), [source(tableId(1), 'One')]);
    });
    expect(keys(got)).toEqual([tableId(1)]);
    expect([got.notices, sent.length]).toEqual([{ list_may_be_short: 1 }, 12]);
  });

  it('a search whose results change places on every page ends, with each table once', async () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const random = randomFrom(seed);
      const ids = times(40, tableId);
      sent = [];
      const got = await listAll('objects', (req) => {
        const what = searchFor(req);
        if (what === 'page') return listed([]);
        if (what !== null) {
          const some = ids.toSorted(() => random() - 0.5).slice(0, 10);
          const next = random() < 0.8 ? `n${sent.length}` : null;
          return listed(
            some.map((id) => found(id, databaseId(1))),
            next,
          );
        }
        if (req.path.includes('data_sources')) return described(req);
        return databaseAnswer(
          databaseId(1),
          ids.map((id) => source(id, id)),
        );
      });
      expect([seed, got.end, sorted(keys(got))]).toEqual([seed, null, sorted(ids)]);
      expect(sent.length).toBeLessThan(400);
    }
  });

  it('a broken table beside good ones, in an outage that comes and goes: only the broken one is lost', async () => {
    const ids = times(12, tableId);
    const broken = ids[5] as string;
    let calls = 0;
    const got = await listAll(
      'objects',
      (req) => {
        calls += 1;
        // Out for 60 calls in the middle, the account with it.
        if (calls > 6 && calls <= 66) return json({}, 503);
        const what = searchFor(req);
        if (what === 'page') return listed([]);
        if (what !== null) return listed(ids.map((id) => found(id, null)));
        if (req.path === '/v1/users/me') return json({ object: 'user', bot: {} });
        if (lastOf(req) === broken) return json({}, 500);
        return described(req);
      },
      { patience: 100 },
    );
    expect(sorted(keys(got))).toEqual(sorted(ids.filter((id) => id !== broken)));
    expect(got.notices).toEqual({ table_parent_hidden: 11, table_not_readable: 1 });
    expect(new Set(got.codes)).toEqual(new Set(['unavailable']));
  });

  it('a table that moves to another database before every question: once, and the list ends', async () => {
    const ids = times(9, tableId);
    let home = 1;
    const got = await listAll(
      'objects',
      (req) => {
        const what = searchFor(req);
        if (what === 'page') return listed([]);
        if (what !== null) {
          return listed(ids.map((id, i) => found(id, databaseId(i === 0 ? home : 1 + (i % 4)))));
        }
        const here = ids.filter((_, i) => lastOf(req) === databaseId(i === 0 ? home : 1 + (i % 4)));
        if (req.path.includes('data_sources')) {
          return described(req);
        }
        return databaseAnswer(
          lastOf(req),
          here.map((id) => source(id, 'T')),
        );
      },
      {
        between: () => {
          home = 1 + (home % 4);
        },
      },
    );
    expect(sorted(keys(got))).toEqual(sorted(ids));
  });

  it('a database that lists other tables each time it is asked ends too', async () => {
    let n = 0;
    const got = await listAll('objects', (req) => {
      const what = searchFor(req);
      if (what === 'page') return listed([]);
      if (what !== null) return listed([found(tableId('first'), databaseId(1))]);
      if (req.path.includes('data_sources')) {
        return lastOf(req) === tableId('first') ? described(req) : json({}, 404);
      }
      return databaseAnswer(
        databaseId(1),
        times(50, () => {
          n += 1;
          return source(tableId(`new/${n}`), 'T');
        }),
      );
    });
    expect([keys(got), got.end]).toEqual([[tableId('first')], null]);
    expect(got.notices.too_many_tables).toBe(1);
    expect(sent.length).toBeLessThan(2 * 2_500);
  });

  it('a search hands on where a table stands, and not the schemas of a hundred tables', () => {
    const wide = Object.fromEntries(
      times(60, (n) => [`P${n}`, { id: `p${n}`, name: `P${n}`, type: 'number', number: {} }]),
    );
    const rows = times(100, (n) => ({
      ...found(tableId(n), databaseId(n)),
      in_trash: false,
      properties: wide,
      icon: { file: { url: 'https://files.example.test/?X-Amz-Signature=1' } },
    }));
    const body = JSON.stringify({ object: 'list', results: rows, has_more: false });
    const value = readOf('import_search', body);
    expect(value).toEqual({
      rows: times(100, (n) => ({ ...found(tableId(n), databaseId(n)), in_trash: false })),
      next: null,
      capped: false,
    });
  });
});

// ---------- H11 ----------

describe('H11 size', () => {
  /** Texts and names of members in a value: what `callConnector` cleans one by one. */
  const textsIn = (value: unknown): number => {
    if (typeof value === 'string') return 1;
    if (value === null || typeof value !== 'object') return 0;
    const own = Array.isArray(value) ? 0 : Object.keys(value).length;
    return Object.values(value).reduce<number>((sum, one) => sum + textsIn(one), own);
  };
  const path = `/v1/data_sources/${TABLE}`;
  const names = (count: number, of: (n: number) => Json): JsonObject =>
    Object.fromEntries(times(count, (n) => [`n${n}`, of(n)]));
  const schema = (properties: JsonObject): string =>
    JSON.stringify({ object: 'data_source', id: TABLE, properties });
  const page = (properties: JsonObject): string =>
    JSON.stringify({
      object: 'list',
      results: [pageOf(1, minute(1), properties)],
      has_more: false,
    });
  const TOO_LARGE = { error: 'too_large' };

  it('a flood of short texts is too large, before each is searched for the token', () => {
    const text = { type: 'rich_text', rich_text: Array(100_000).fill({ plain_text: '' }) };
    const floods: [string, string, string][] = [
      ['100,000 columns', 'import_data_source', schema(names(100_000, (n) => ({ id: `i${n}` })))],
      ['100,000 names in a row', 'import_page', page(names(100_000, (n) => ({ id: `i${n}` })))],
      ['100,000 pieces of a text', 'import_page', page({ Note: { id: 'nte', ...text } })],
      [
        '100,000 options',
        'import_data_source',
        schema({
          K: {
            id: 'k',
            type: 'select',
            select: { options: times(100_000, (n) => ({ id: `${n}`, name: 'x' })) },
          },
        }),
      ],
    ];
    for (const [what, operation, body] of floods) {
      expect(body.length).toBeLessThan(SOURCE_LIMITS.answerBytes);
      expect([what, readOf(operation, body, path)]).toEqual([what, TOO_LARGE]);
    }
  });

  it('of short texts at most 100,000 go through', () => {
    const most = readOf('import_page', page(names(33_000, (n) => ({ id: `i${n}` }))));
    expect(textsIn(most)).toBeGreaterThan(90_000);
    expect(textsIn(most)).toBeLessThanOrEqual(100_000);
  });

  it('rows with many texts are read whole in smaller pages', async () => {
    const heavy = tableOf(
      [NOTE],
      times(100, (n) => row(n, n, { Note: richText(...Array<string>(600).fill('a')) })),
    );
    const got = await readAll(vendorOf(worldOf(heavy)));
    whole(got, 100);
    expect(got.rows.get(rowId(7))?.Note).toBe('a'.repeat(600));
    expect(Math.max(...got.pages.map(({ ids }) => ids.length))).toBeLessThan(50);
  });

  it('a row that is too large by itself ends the read behind the rows before it', async () => {
    const flood = names(100_000, (n) => ({ id: `i${n}` }));
    const vendor = serving([pageOf(1, minute(1)), pageOf(2, minute(2), flood)]);
    const fields = await fieldsOf(vendorOf(worldOf(tableOf([], []))));
    const got = await readAll(vendor, { fields, size: 2 });
    expect([got.end, got.ids]).toEqual(['too_large', [rowId(1)]]);
  });

  it('100,000 columns are refused before one is looked at, whoever hands them on', async () => {
    const trap = new Proxy(
      {},
      {
        get: () => {
          throw new Error('a column was looked at');
        },
      },
    );
    const properties = Object.fromEntries(times(100_000, (n) => [`n${n}`, trap]));
    const q = { object: TABLE, cursor: null, params: {} };
    expect(await notion.fields(given({ properties }), q)).toEqual({
      ok: false,
      code: 'bad_answer',
    });
  });

  it('of 20,000 columns nobody asked for in a row only the id and the type are looked at', async () => {
    const seen = new Map<PropertyKey, number>();
    const property = new Proxy(
      { id: 'none', type: 'number', number: 1 },
      {
        get(target, name, receiver) {
          seen.set(name, (seen.get(name) ?? 0) + 1);
          return Reflect.get(target, name, receiver);
        },
      },
    );
    const rows = [
      pageOf(
        1,
        minute(1),
        names(20_000, () => property as unknown as Json),
      ),
    ];
    const fields = await fieldsOf(vendorOf(worldOf(tableOf([NOTE], []))));
    const answer = await notion.read(given({ rows, next: null, capped: false }), {
      object: TABLE,
      fields,
      size: 100,
      cursor: null,
      params: {},
      since: null,
    });
    expect(answer).toMatchObject({ ok: true });
    expect(sorted([...seen.keys()].map(String))).toEqual(['id', 'type']);
    expect(Math.max(...seen.values())).toBeLessThanOrEqual(4 * 20_000);
  });

  it('an answer deeper than 64 levels is a bad answer, one just as deep is read', () => {
    const deep = (levels: number): string => {
      const rollup = `${'{"array":['.repeat(levels / 2)}${']}'.repeat(levels / 2)}`;
      return page({ Sum: { id: 'sum', type: 'rollup', rollup: '@@' } }).replace('"@@"', rollup);
    };
    // The list, the row, its properties and the property are five levels above.
    expect(readOf('import_page', deep(66))).toEqual({ error: 'bad_answer' });
    expect(readOf('import_page', deep(10_000))).toEqual({ error: 'bad_answer' });
    expect(readOf('import_page', deep(56))).toHaveProperty('rows');
  });

  it('labels of saved options in every row ask for fewer rows, before they fill the memory', async () => {
    const label = 'x'.repeat(49_000);
    const { fields } = describedAs(
      names(80, (n) => ({
        id: `m${n}`,
        type: 'multi_select',
        multi_select: { options: [{ id: 'o', name: label }] },
      })),
    );
    // 700 KB from the vendor, 1.2 GB as cells.
    const chosen = names(80, (n) => ({
      id: `m${n}`,
      type: 'multi_select',
      multi_select: [{ id: 'o' }, { id: 'o' }],
    }));
    const rows = times(100, (n) => pageOf(n, minute(1), chosen));
    const ask = (some: JsonObject[]) =>
      notion.read(given({ rows: some, next: null, capped: false }), {
        object: TABLE,
        fields,
        size: 100,
        cursor: null,
        params: {},
        since: null,
      });
    expect(await ask(rows)).toEqual({ ok: false, code: 'too_large' });
    expect(await ask(rows.slice(0, 5))).toMatchObject({ ok: true });
  });

  it('numbers: past any number is counted; a known limit: past 2^53 the last digits go', async () => {
    const number = (written: string): Vendor => {
      const real = vendorOf(worldOf(tableOf([COUNT], [row(1, 1, { Count: 4_242 })])));
      return async (req) => {
        const reply = (await real(req)) as { status: number; body: string };
        return { ...reply, body: reply.body.replace('4242', written) };
      };
    };
    const over = await readAll(number('1e400'));
    expect([over.rows.get(rowId(1))?.Count, countOf(over, 'value_not_read', 'Count')]).toEqual([
      null,
      1,
    ]);
    const big = await readAll(number('9007199254740993'));
    expect([big.rows.get(rowId(1))?.Count, big.notices]).toEqual(['9007199254740992', []]);
  });

  it('an answer of just 4 MB is read, and one byte more is too large', async () => {
    const s = await start(tableOf([], []));
    const fields = await s.fields(TABLE);
    const open = await s.open();
    const body = page({});
    const filled = (bytes: number) => body + ' '.repeat(bytes - body.length);
    for (const [bytes, want] of [
      [SOURCE_LIMITS.answerBytes, { ok: true }],
      [SOURCE_LIMITS.answerBytes + 1, { ok: false, code: 'too_large' }],
    ] as const) {
      s.fault = () => ({ status: 200, headers: JSON_TYPE, body: filled(bytes) });
      expect(await s.page(open, { object: TABLE, fields })).toMatchObject(want);
    }
  });
});

// ---------- H12 ----------

describe('H12 refusals and time', () => {
  const table = tableOf(
    [],
    times(30, (n) => row(n, Math.ceil(n / 2))),
  );
  const small = { state: stateOf({ size: 10 }), maxPages: 60 };

  it.each<[number, SourceErrorCode]>([
    [400, 'refused'],
    [406, 'refused'],
    [414, 'refused'],
  ])('%i ends the read as %s, whatever code and wait it names', async (status, code) => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const from = s.handed.length;
    s.fault = () => ({
      status,
      headers: { ...JSON_TYPE, 'retry-after': '1' },
      body: '{"object":"error","code":"rate_limited","message":"Slow down"}',
    });
    const d = await s.drive(TABLE, { fields });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code }, 0]);
    expect(s.handed.length - from).toBe(1);
  });

  it('409, 502, 503, 504 and 529, one after the other: each waits, and the read is whole', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const statuses = [409, 502, 503, 504, 529];
    const d = await s.drive(TABLE, {
      maxPages: 60,
      state: stateOf({ size: 4 }),
      fields,
      afterPage: () => {
        const status = statuses.shift();
        if (status !== undefined) s.once = { fault: faults.status(status) };
      },
    });
    expect([d.end.state, d.log.length, d.rows.size, statuses]).toEqual(['done', 30, 30, []]);
    // A single 503 is met with fewer rows at once, and is no refusal for the runner.
    expect(d.refusals.map(({ code }) => code)).toEqual(Array(4).fill('unavailable'));
  });

  it.each([
    ['-5', 'rate_limited', 30, 33],
    ['1e9', 'rate_limited', 30, 33],
    ['7', 'rate_limited', 30, 33],
    // The vendor's own wait counts when it is the longer one, and never for more than a day.
    ['600', 'rate_limited', 600, 600],
    ['Fri, 31 Dec 2099 23:59:59 GMT', 'rate_limited', 86_400, 86_400],
    ['', 'rate_limited', 30, 33],
    // Headers of this length break the connection before anyone reads them.
    ['9'.repeat(100_000), 'unavailable', 30, 33],
  ])('a 429 that says to wait %.20s: %s, %i to %i seconds', async (wait, code, least, most) => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    s.once = {
      fault: () => ({ status: 429, headers: { ...JSON_TYPE, 'retry-after': wait }, body: '{}' }),
    };
    const d = await s.drive(TABLE, { fields });
    expect([d.end.state, d.log.length, d.refusals.map((one) => one.code)]).toEqual([
      'done',
      30,
      [code],
    ]);
    const [refusal] = d.refusals;
    expect(refusal?.afterSeconds).toBeGreaterThanOrEqual(least);
    expect(refusal?.afterSeconds).toBeLessThanOrEqual(most);
  });

  it.each<[number, SourceErrorCode]>([
    [403, 'not_allowed'],
    [404, 'not_found'],
  ])('%i after the first page stops with %s and keeps what came', async (status, code) => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const afterPage = () => {
      s.fault = faults.status(status);
    };
    const d = await s.drive(TABLE, { ...small, fields, afterPage });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code }, 1]);
    expect(d.log.length).toBeGreaterThan(0);
  });

  it('a query that is slow by its size is asked for fewer rows and read whole', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    s.timeoutMs = 120;
    s.fault = (req, real) => (Number(bodyOf(req.body).page_size) > 25 ? { hang: true } : real());
    const d = await s.drive(TABLE, { fields });
    expect([d.end.state, d.log.length, d.end.read.size]).toEqual(['done', 30, 25]);
    // Two timeouts for each half.
    expect(d.refusals).toHaveLength(4);
  });

  it('one that is slow for a single row ends after a day', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const from = s.clock.now().getTime();
    s.timeoutMs = 10;
    s.fault = faults.hang();
    const d = await s.drive(TABLE, { fields });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'unavailable', read: { size: 1 } });
    const hours = (s.clock.now().getTime() - from) / 3_600_000;
    expect(hours).toBeGreaterThan(24);
    expect(hours).toBeLessThan(26);
  });

  it('a 429 for ever keeps the size, and is a spent quota after a day', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const sizes: number[] = [];
    s.fault = (req) => {
      sizes.push(Number(bodyOf(req.body).page_size));
      return { status: 429, headers: { ...JSON_TYPE, 'retry-after': '1' }, body: '{}' };
    };
    const d = await s.drive(TABLE, { fields });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'quota_spent', read: { rows: 0 } });
    expect(new Set(sizes)).toEqual(new Set([100]));
    expect(sizes.length).toBeLessThan(60);
  });

  it('a 503 at every size goes down to one row and ends after a day', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const sizes: number[] = [];
    s.fault = (req) => {
      sizes.push(Number(bodyOf(req.body).page_size));
      return { status: 503, headers: JSON_TYPE, body: '{}' };
    };
    const d = await s.drive(TABLE, { fields });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'unavailable', read: { rows: 0 } });
    expect(sizes.slice(0, 8)).toEqual([100, 50, 25, 12, 6, 3, 1, 1]);
    expect(new Set(sizes.slice(6))).toEqual(new Set([1]));
    expect(sizes.length).toBeLessThan(60);
  });

  it('a read asks at most 180 times in any minute, with four calls a page', async () => {
    const rows = times(14, (n) => row(n, n, { Links: links(230) }));
    const s = await start(tableOf([LINKS], rows));
    const fields = await s.fields(TABLE);
    const at: number[] = [];
    s.fault = (_req, real) => {
      at.push(s.clock.now().getTime());
      return real();
    };
    const d = await s.drive(TABLE, { fields, state: stateOf({ size: 2 }), maxPages: 60 });
    expect([d.end.state, d.log.length]).toEqual(['done', 14]);
    expect(at.length).toBeGreaterThan(40);
    // Between any two calls there is the pace of all but the eight of the pages they stand in. So 181
    // calls take more than a minute: 173 times 350 ms.
    for (const [i, from] of at.entries()) {
      for (const [j, to] of at.entries()) {
        if (j > i + 7) expect(to - from).toBeGreaterThanOrEqual((j - i - 7) * 350);
      }
    }
  });
});

// ---------- H13 ----------

describe('H13 people, dates, formulas', () => {
  const person = (n: number, more: JsonObject = {}): JsonObject => ({
    object: 'user',
    id: notionId(`person/${n}`),
    ...more,
  });

  it('people without a name, a person, or an e-mail that is one, and guests, are all listed', async () => {
    const all = [
      person(1, { type: 'person', name: null }),
      person(2, { type: 'person', name: 'No person' }),
      person(3, { type: 'person', name: ['x'], person: { email: ['a@x.test'] } }),
      person(4, { type: 'person', name: 'Guest', person: { email: null }, role: 'guest' }),
      person(5),
      { object: 'group', id: notionId('group'), type: 'group', name: 'Yard' },
      person(6, { type: 'bot', name: 'Bot', bot: {} }),
    ];
    const got = await listAll<{ name: string; email: string | null }>('users', () => listed(all));
    expect(got.items.map(({ name, email }) => [name, email])).toEqual([
      ['', null],
      ['No person', null],
      ['', null],
      ['Guest', null],
      ['', null],
      ['Yard', null],
    ]);
    expect(got.notices).toEqual({ bots_left_out: 1 });
  });

  it('a 403 on the list of people leaves the rows with the ids of theirs', async () => {
    const s = await start(tableOf([CREW], [row(1, 1, { Crew: people(2) })]));
    s.fault = (req, real) => (req.path === '/v1/users' ? faults.status(403)(req, real) : real());
    expect(await s.tryAll('users')).toEqual({ ok: false, code: 'not_allowed' });
    const d = await s.drive(TABLE);
    expect(d.end.state).toBe('done');
    expect(d.rows.get(rowId(1))?.cells.get('Crew')).toBe(idsIn(people(2)));
  });

  /** One row for each value of one property; its cells and notices. */
  async function cellsOf(described: FakeColumn, values: readonly JsonObject[]) {
    const table = tableOf(
      [described],
      values.map((_, i) => row(i + 1, i + 1)),
    );
    const vendor = rowsChanged(vendorOf(worldOf(table)), (one, at) =>
      withProperties(one, { [described.name]: { id: described.id, ...values[at] } }),
    );
    const got = await readAll(vendor);
    whole(got, values.length);
    const cells = values.map((_, i) => got.rows.get(rowId(i + 1)) ?? {});
    return { cells, got };
  }

  it('dates: a zone without an offset, an end without a start, days no calendar has', async () => {
    const date = (start: Json, end: Json = null, time_zone: Json = null): JsonObject => ({
      type: 'date',
      date: { start, end, time_zone },
    });
    const { cells, got } = await cellsOf(column('Due', 'due', 'date'), [
      date('2026-07-01T12:00:00', null, 'Asia/Kathmandu'),
      date('2026-07-01T12:00:00', '2026-07-01T13:30:00', 'America/St_Johns'),
      date('2026-02-28', '2026-02-30'),
      date('2026-02-30'),
      date('2026-02-29T10:00:00.000+01:00'),
      date(null, '2026-05-01'),
      date('2026-07-01T12:00:00', null, 'Mars/Olympus'),
      date('2026-07-01T12:00:00', null, 'x'.repeat(100_000)),
      date('2026-12-31T23:30:00.000-01:00'),
    ]);
    expect(cells.map((one) => [one.Due, one['Due (end)']])).toEqual([
      ['2026-07-01T06:15:00.000Z', null],
      ['2026-07-01T14:30:00.000Z', '2026-07-01T16:00:00.000Z'],
      ['2026-02-28', null],
      [null, null],
      [null, null],
      [null, null],
      [null, null],
      [null, null],
      ['2027-01-01T00:30:00.000Z', null],
    ]);
    expect(countOf(got, 'date_not_read', 'Due')).toBe(5);
    expect(countOf(got, 'date_not_read', 'Due (end)')).toBe(2);
  });

  it('a formula of another type in every row: each its own value, and what is none is counted', async () => {
    const formula = (type: string, value: Json): JsonObject => ({
      type: 'formula',
      formula: { type, [type]: value },
    });
    const { cells, got } = await cellsOf(column('Calc', 'clc', 'formula', { expression: '' }), [
      formula('string', 'a|b'),
      formula('number', 0),
      formula('boolean', false),
      formula('date', { start: '2026-05-01', end: null }),
      formula('string', ''),
      formula('number', null),
      formula('number', '5'),
      formula('boolean', 'false'),
      formula('date', 'soon'),
      formula('list', []),
      { type: 'formula', formula: { type: 'string', number: 5 } },
      { type: 'formula', formula: null },
      { type: 'formula' },
      { type: 'number', number: 7 },
    ]);
    expect(cells.map(({ Calc }) => Calc)).toEqual([
      'a|b',
      '0',
      'false',
      '2026-05-01',
      ...Array(9).fill(null),
      '7',
    ]);
    expect([countOf(got, 'value_not_read', 'Calc'), countOf(got, 'date_not_read', 'Calc')]).toEqual(
      [5, 1],
    );
  });
});

// ---------- H14 ----------

describe('H14 tenant and switch', () => {
  const table = tableOf(
    [LINKS],
    times(8, (n) => row(n, n, n === 1 ? { Links: links(30) } : {})),
  );

  it('a connection removed between two calls of one page: nothing of the page, nobody asked', async () => {
    const s = await start(table);
    const fields = await s.fields(TABLE);
    const from = s.handed.length;
    s.fault = async (req, real) => {
      const reply = await real();
      if (isQuery(req)) await removeConnection(s.db, s.actor, s.connectionId);
      return reply;
    };
    const d = await s.drive(TABLE, { fields });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'connection_off' }, 0]);
    expect(s.handed.slice(from).map(({ url }) => isQuery({ url }))).toEqual([true]);
  });

  it('with its own feature, or that of all connectors, off nothing is opened or asked', async () => {
    const s = await start(table);
    for (const off of ['intake.notion', 'connectors.core']) {
      const features = s.features.filter((key) => key !== off);
      const input = { connectionId: s.connectionId, source: notion, features };
      expect(await openSource(s.db, s.actor, input)).toEqual({ ok: false, code: 'connection_off' });
    }
    expect(s.handed).toEqual([]);
  });

  it('a connection of another tenant is no connection', async () => {
    const s = await start(table);
    const tag = crypto.randomUUID().slice(0, 8);
    const users = [`n${tag}@example.test`];
    const other = await seedTenant({ subdomain: `n${tag}`, plan: `n${tag}`, users });
    const { connectionId, features } = s;
    const input = { connectionId, source: notion, features };
    const db = getTenantDb(other.tenantId);
    expect(await openSource(db, s.actor, input)).toEqual({ ok: false, code: 'connection_off' });
    // It is there for its own tenant.
    const mine = await openSource(s.db, s.actor, input);
    expect(mine.ok).toBe(true);
    expect(s.handed).toEqual([]);
  });

  it('two connections read in turn give each its own rows, tables, options and token', async () => {
    const TOKENS = [NOTION_TOKEN, 'notion-token-of-the-second-one-77c1'];
    /** One column and one option by the same ids at both, called and filled differently. */
    const kind = (name: string) =>
      column(name, 'knd', 'select', { options: [{ id: 'o1', name: `${name} option` }] });
    const tables = ['One', 'Two'].map((name) =>
      tableOf(
        [kind(name)],
        times(6, (n) => ({
          ...row(n, n, { [name]: { id: 'o1', name: 'as in the row' } }),
          created: minute(name === 'One' ? n : 1),
        })),
      ),
    );
    const worlds = tables.map((one) => worldOf(one));
    const s = await start(tables[0] as FakeTable);
    const second = newId();
    const { db, actor, features } = s;
    await createConnection(
      db,
      actor,
      {
        id: second,
        key: `k_${crypto.randomUUID().slice(0, 8).replaceAll('-', '')}`,
        name: 'Second',
        connector: 'notion',
        settings: {},
        secrets: { token: TOKENS[1] as string },
      },
      { features },
    );
    const heard: string[] = [];
    s.fault = (req) => {
      const at = TOKENS.findIndex((token) => req.headers.authorization === `Bearer ${token}`);
      heard.push(String(at));
      return (worlds[at] as NotionWorld).answer(req, new Set([TOKENS[at] as string]));
    };
    const opened = await Promise.all(
      [s.connectionId, second].map((connectionId) =>
        openSource(db, actor, { connectionId, source: notion, features }),
      ),
    );
    const reads = await Promise.all(
      opened.map(async (open) => {
        if (!open.ok) throw new Error(open.code);
        const q = { object: TABLE, cursor: null, params: {} };
        const list = await askSource(open.value, 'fields', q);
        if (!list.ok) throw new Error(list.code);
        const { fields } = joinFields([list.value]);
        return { open: open.value, fields, cursor: null as string | null, cells: [] as Cell[] };
      }),
    );
    for (let turn = 0; turn < 20; turn += 1) {
      const read = reads[turn % 2] as (typeof reads)[number];
      if (turn > 1 && read.cursor === null) continue;
      const { open, fields, cursor } = read;
      const q = { object: TABLE, fields, params: {}, since: null, cursor, size: 2 };
      const got = await readPage(open, q);
      if (!got.ok) throw new Error(got.code);
      read.cursor = got.value.page.cursor;
      read.cells.push(...got.value.page.table.rows.map((cells) => cells.at(-1) ?? null));
    }
    expect(reads.map(({ cursor, cells }) => [cursor, cells])).toEqual([
      [null, Array(6).fill('One option')],
      [null, Array(6).fill('Two option')],
    ]);
    expect(new Set(heard)).toEqual(new Set(['0', '1']));
  });
});
