// The lists of the source `notion` (src/intake/sources/notion-lists.ts): every table a person shared
// once, or a notice that the list may be short. Most tests call the functions directly, over a call
// in memory made of the connector's own `build` and `read` and the answers of fakes/notion.ts; a few
// go through `openSource` and the real gate.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConnectorInputError } from '../../../src/connectors/registry.ts';
import { NOTION_HOST, notion } from '../../../src/connectors/types/notion.ts';
import {
  askSource,
  type CallOutcome,
  type IntakeSource,
  joinFields,
  type Outcome,
  type Paged,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourceUser,
} from '../../../src/intake/sources/index.ts';
import { account, fields, objects, users } from '../../../src/intake/sources/notion-lists.ts';
import {
  BERTH_LOG,
  BERTHS,
  CREWS,
  type FakeColumn,
  type FakeDatabase,
  type FakeTable,
  type FakeUser,
  fullNotionFake,
  GEAR,
  JOBS,
  LOOSE,
  listNotices,
  MIRROR,
  makeNotionFake,
  NOTION_TOKEN,
  type NotionOptions,
  type NotionWorld,
  notionId,
  OLD_JOBS,
  SALARIES,
  TALLIES,
  UNNAMED,
} from './fakes/notion.ts';
import { prepareKit, type StartedSource, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// ---------- a call in memory ----------

type Answer = (req: RecordedRequest) => TestReply | Promise<TestReply>;

/** The code of a refused request, as `callConnector` and the runner make it of the status. */
function codeOfStatus(status: number): SourceErrorCode {
  const known: Record<number, SourceErrorCode> = {
    401: 'signed_out',
    403: 'not_allowed',
    404: 'not_found',
    429: 'rate_limited',
  };
  return known[status] ?? (status >= 500 ? 'unavailable' : 'refused');
}

async function callIn(answer: Answer, operation: string, input: JsonObject): Promise<CallOutcome> {
  const op = notion.operations.find((one) => one.key === operation);
  if (op === undefined || !operation.startsWith('import_')) throw new Error(`no ${operation}`);
  let built: ReturnType<typeof op.build>;
  try {
    built = op.build({ host: NOTION_HOST, settings: {} }, input);
  } catch (error) {
    if (error instanceof ConnectorInputError) return { ok: false, code: 'refused' };
    throw error;
  }
  const url = String(built.url).slice(`https://${NOTION_HOST}`.length);
  const headers = Object.entries(built.headers ?? {}).map(([name, value]) => [
    name.toLowerCase(),
    value.replace('{{secret:token}}', NOTION_TOKEN),
  ]);
  const path = url.split('?')[0] ?? '';
  const reply = await answer({
    method: built.method,
    url,
    path,
    query: {},
    headers: Object.fromEntries(headers) as Record<string, string>,
    body: String(built.body ?? ''),
  });
  if ('hang' in reply) return { ok: false, code: 'unavailable' };
  const { status } = reply;
  const body = Buffer.from(reply.body ?? '');
  if (body.length > SOURCE_LIMITS.answerBytes) return { ok: false, code: 'too_large' };
  if (status >= 400) return { ok: false, code: codeOfStatus(status), status };
  const value = op.read({ status, body, call: { path } } as unknown as Parameters<
    typeof op.read
  >[0]);
  if ('error' in value) return { ok: false, code: value.error as SourceErrorCode, status };
  return { ok: true, value };
}

interface Asked {
  operation: string;
  input: JsonObject;
}
interface Question {
  ctx: SourceContext;
  calls: Asked[];
}

/** The context of one question, which may make four calls. */
function question(
  answer: Answer,
  heard: (asked: Asked, outcome: CallOutcome) => void = () => {},
): Question {
  const calls: Asked[] = [];
  const ctx: SourceContext = {
    connector: 'notion',
    now: new Date('2026-05-01T00:00:00.000Z'),
    async call(operation, input) {
      calls.push({ operation, input });
      if (calls.length > 4) throw new Error('a question made a fifth call');
      const outcome = await callIn(answer, operation, input);
      heard({ operation, input }, outcome);
      return outcome;
    },
  };
  return { ctx, calls };
}

type Ask<T> = (ctx: SourceContext, cursor: string | null) => Promise<Outcome<Paged<T>>>;
const askObjects: Ask<SourceObject> = (ctx, cursor) => objects(ctx, { cursor, params: {} });
const askUsers: Ask<SourceUser> = (ctx, cursor) => users(ctx, { cursor, params: {} });
const askFields =
  (object: string): Ask<SourceField> =>
  (ctx, cursor) =>
    fields(ctx, { object, cursor, params: {} });

interface Driven<T> {
  items: T[];
  pages: Paged<T>[];
  /** The notices, summed by code. */
  notices: Record<string, number>;
  questions: number;
  /** The codes on the way; the last one ended the list when it did not come to its end. */
  codes: SourceErrorCode[];
  asked: Asked[];
}
interface DriveOptions<T> {
  /** Before each question but the first, with what was given so far. */
  between?: (questions: number, items: T[]) => void;
  /** Whether an answer is lost, so that the same question is asked again. */
  lost?: () => boolean;
  /** How many questions in a row that end with a code are asked again. */
  patience?: number;
  most?: number;
  heard?: (asked: Asked, outcome: CallOutcome) => void;
}

const sums = (notices: readonly SourceNotice[]): Record<string, number> => {
  const by: Record<string, number> = {};
  for (const { code, count } of notices) by[code] = (by[code] ?? 0) + count;
  return by;
};

/** A whole list, each cursor stored as text and read back. */
async function drive<T>(
  ask: Ask<T>,
  answer: Answer,
  { between, lost, patience = 0, most = 1_500, heard }: DriveOptions<T> = {},
): Promise<Driven<T>> {
  const pages: Paged<T>[] = [];
  const codes: SourceErrorCode[] = [];
  const asked: Asked[] = [];
  let cursor: string | null = null;
  let questions = 0;
  let refused = 0;
  const done = () => ({
    items: pages.flatMap((page) => page.items),
    pages,
    notices: sums(pages.flatMap((page) => page.notices ?? [])),
    questions,
    codes,
    asked,
  });
  do {
    if (questions > 0) between?.(questions, done().items);
    if (questions >= most) throw new Error(`the list does not end in ${most} questions`);
    questions += 1;
    const { ctx, calls } = question(answer, heard);
    const outcome: Outcome<Paged<T>> = await ask(ctx, cursor);
    asked.push(...calls);
    if (!outcome.ok) {
      codes.push(outcome.code);
      refused += 1;
      if (refused > patience) return done();
      continue;
    }
    refused = 0;
    if (lost?.()) continue;
    const page = outcome.value;
    expect(page.items.length).toBeLessThanOrEqual(SOURCE_LIMITS.pageRows);
    expect(page.cursor).not.toBe(cursor ?? '');
    expect((page.cursor ?? '').length).toBeLessThan(SOURCE_LIMITS.cursorChars);
    pages.push(page);
    cursor = JSON.parse(JSON.stringify({ cursor: page.cursor })).cursor;
  } while (cursor !== null || pages.length === 0);
  return done();
}

const answerOf =
  (world: NotionWorld): Answer =>
  (req) =>
    world.answer(req, new Set([NOTION_TOKEN]));
const worldOf = (options: NotionOptions): NotionWorld => makeNotionFake(options).world();
const keysOf = (driven: Driven<SourceObject>): string[] => driven.items.map(({ key }) => key);
const sorted = (texts: Iterable<string>): string[] => [...texts].sort();

// ---------- made-up workspaces ----------

const TITLE: FakeColumn = { name: 'Name', id: 'title', type: 'title' };
const tableId = (n: number | string): string => notionId(`table/${n}`);
const databaseId = (n: number | string): string => notionId(`database/${n}`);
const database = (n: number | string, title = `Database ${n}`): FakeDatabase => ({
  id: databaseId(n),
  title,
});
const table = (
  n: number | string,
  inDatabase: number | string,
  over: Partial<FakeTable> = {},
): FakeTable => ({
  id: tableId(n),
  databaseId: databaseId(inDatabase),
  name: `Table ${n}`,
  columns: [TITLE],
  rows: [],
  since: { at: '2026-04-01T10:05:30.000Z', ids: [] },
  ...over,
});
/** One page in a table, so that the search for pages names it. */
const rowsOf = (n: number | string): FakeTable['rows'] => [
  { id: notionId(`row/${n}`), created: '2026-03-02T08:00:00.000Z' },
];
const times = <T>(n: number, of: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => of(i));

const json = (body: Json, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const emptyAnswer: TestReply = { status: 204, headers: {}, body: '' };
const HUGE = 'x'.repeat(SOURCE_LIMITS.answerBytes + 1);
const tooLarge: TestReply = { status: 200, headers: {}, body: HUGE };
const badAnswer: TestReply = { status: 200, headers: {}, body: '{"object":' };
const refusal = (status: number): TestReply =>
  json({ object: 'error', status, code: 'made_up', message: 'made up' }, status);

const databasePath = (id: string): string => `/v1/databases/${id}`;
const tablePath = (id: string): string => `/v1/data_sources/${id}`;

/** The answers of the world, but for the paths `instead` answers. */
const with_ =
  (world: NotionWorld, instead: (req: RecordedRequest) => TestReply | null): Answer =>
  (req) =>
    instead(req) ?? world.answer(req, new Set([NOTION_TOKEN]));

const bodyOf = (req: RecordedRequest): JsonObject => JSON.parse(req.body) as JsonObject;
/** What a search asks for, or null for another request. */
const searched = (req: RecordedRequest): string | null =>
  req.path === '/v1/search' ? String((bodyOf(req).filter as JsonObject).value) : null;

/** Edits the answers to one path. */
const edited =
  (answer: Answer, path: string, edit: (body: JsonObject, req: RecordedRequest) => Json): Answer =>
  async (req) => {
    const reply = await answer(req);
    if (req.path !== path || 'hang' in reply || reply.status !== 200) return reply;
    return json(edit(JSON.parse(String(reply.body)), req));
  };

const list = (results: Json[], next: string | null = null): JsonObject => ({
  object: 'list',
  results,
  next_cursor: next,
  has_more: next !== null,
});

// ---------- through the gate ----------

const OPERATIONS = [
  'import_account',
  'import_search',
  'import_database',
  'import_data_source',
  'import_users',
];
/** The lists as a source of its own: the real one is registered with TIMPVNS07. */
const lists: IntakeSource = {
  key: 'notion',
  feature: 'intake.notion',
  connectors: ['notion'],
  kind: 'sheet',
  operations: OPERATIONS,
  params: [],
  pace: { minIntervalMs: 0, pageSize: 100, maxCalls: 4, timeoutMs: 3_000 },
  account,
  objects,
  fields,
  users,
  read: async () => ({ ok: false, code: 'refused' }),
};

let s: StartedSource | undefined;
beforeAll(prepareKit, 60_000);
afterEach(async () => {
  await s?.close();
  s = undefined;
});

const FULL = [BERTH_LOG, BERTHS, GEAR, CREWS, TALLIES, JOBS, OLD_JOBS, UNNAMED, MIRROR, LOOSE];
const wanted = (notices: readonly SourceNotice[]) => sums(notices);

describe('objects', () => {
  it('gives every table once, with the notices, through the gate', async () => {
    s = await startSource(lists, fullNotionFake);
    const pages = (await s.all('objects')) as Paged<SourceObject>[];
    const items = pages.flatMap((page) => page.items);
    expect(sorted(items.map(({ key }) => key))).toEqual(sorted(FULL));
    expect(sums(pages.flatMap((page) => page.notices ?? []))).toEqual(wanted(listNotices.objects));
    expect(s.badRequests()).toEqual([]);
    for (const item of items) {
      expect(item).toMatchObject({ idField: 'page:id', count: null, changes: 'since' });
    }
  });

  it('gives a table only its pages show, and counts one that is listed but not readable', async () => {
    const world = fullNotionFake.world();
    const driven = await drive(askObjects, answerOf(world));
    expect(keysOf(driven).filter((key) => key === CREWS)).toEqual([CREWS]);
    expect(keysOf(driven)).not.toContain(SALARIES);
    expect(driven.notices).toEqual(wanted(listNotices.objects));
    // The table search did not name is asked before it is given.
    const looked = driven.asked.filter((one) => one.operation === 'import_data_source');
    expect(sorted(looked.map(({ input }) => String(input.data_source)))).toEqual(
      sorted([CREWS, SALARIES, MIRROR, LOOSE]),
    );
  });

  it('does not give a table of which only a page is shared', async () => {
    const world = worldOf({ tables: [table(1, 1)], databases: [database(1)] });
    const hidden = {
      type: 'data_source_id',
      data_source_id: tableId(9),
      database_id: databaseId(9),
    };
    const answer = edited(answerOf(world), '/v1/search', (body, req) =>
      searched(req) === 'page'
        ? list([
            { object: 'page', id: notionId('p'), parent: hidden },
            { object: 'page', id: 'x' },
          ])
        : body,
    );
    const driven = await drive(askObjects, answer);
    expect(keysOf(driven)).toEqual([tableId(1)]);
    // The table a page names, and a page that does not say where it stands.
    expect(driven.notices).toEqual({ list_may_be_short: 2, table_not_readable: 1 });
  });

  it('asks a second time only when the search took more than one page', async () => {
    const small = await drive(
      askObjects,
      answerOf(
        worldOf({ tables: times(100, (n) => table(n, n)), databases: times(100, database) }),
      ),
    );
    const searches = ({ asked }: Driven<SourceObject>) =>
      asked.filter((one) => one.input.what === 'data_source').length;
    expect(searches(small)).toBe(1);
    const more = await drive(
      askObjects,
      answerOf(
        worldOf({ tables: times(101, (n) => table(n, n)), databases: times(101, database) }),
      ),
    );
    expect(searches(more)).toBe(4);
    expect(new Set(keysOf(more)).size).toBe(101);
    expect(more.notices).toEqual({});
  });

  it('leaves out odd ids and counts them once, also when the search is repeated', async () => {
    const world = worldOf({
      tables: times(101, (n) => table(n, 1)),
      databases: [database(1)],
    });
    const odd = { object: 'data_source', id: 'not-an-id', parent: { database_id: databaseId(1) } };
    let answer = edited(answerOf(world), '/v1/search', (body, req) =>
      searched(req) === 'data_source' && bodyOf(req).start_cursor === undefined
        ? { ...body, results: [odd, ...(body.results as Json[]).slice(1)] }
        : body,
    );
    // The table that lost its place is still named by its database, beside one more odd id.
    answer = edited(answer, databasePath(databaseId(1)), (body) => ({
      ...body,
      data_sources: [...times(101, (n) => ({ id: tableId(n), name: `T${n}` })), { id: '../x' }],
    }));
    const driven = await drive(askObjects, answer);
    expect(sorted(keysOf(driven))).toEqual(sorted(times(101, tableId)));
    // The vendor lists 100 tables of a database at most, so there may be more.
    expect(driven.notices).toEqual({ table_not_readable: 2, list_may_be_short: 1 });
  });

  it('counts a result that is no object, as the connector hands it on', async () => {
    const row = { object: 'data_source', id: tableId(1), parent: {} };
    const results: Json[] = [7, null, row];
    const body = JSON.stringify({ object: 'list', results, has_more: false, next_cursor: null });
    const { ctx } = question(() => ({ status: 200, body }));
    const page = await askObjects(ctx, null);
    expect(page.ok && page.value.notices).toEqual([{ code: 'table_not_readable', count: 2 }]);
    // The search for pages follows, and the table beside them is kept.
    expect(JSON.parse((page.ok && page.value.cursor) || '{}')).toMatchObject({
      phase: 'pages',
      found: Buffer.from(tableId(1).replaceAll('-', ''), 'hex').toString('base64url'),
    });
  });

  it('says so when a database lists as many tables as the vendor lists at most', async () => {
    for (const [count, notices] of [
      [99, {}],
      [100, { list_may_be_short: 1 }],
    ] as const) {
      const world = worldOf({ tables: times(count, (n) => table(n, 1)), databases: [database(1)] });
      const driven = await drive(askObjects, answerOf(world));
      expect(driven.items).toHaveLength(count);
      expect(driven.notices).toEqual(notices);
    }
  });

  it('counts an odd parent as no database, and takes the one of a synced table', async () => {
    const world = worldOf({
      tables: [
        table('odd', 1, { parent: { type: 'database_id', database_id: '%2e%2e' } }),
        table('synced', 2, {
          parent: { type: 'data_source_id', data_source_id: 'x', database_id: databaseId(2) },
        }),
      ],
      databases: [database(1), database(2)],
    });
    const driven = await drive(askObjects, answerOf(world));
    expect(sorted(keysOf(driven))).toEqual(sorted([tableId('odd'), tableId('synced')]));
    expect(driven.notices).toEqual({ table_parent_hidden: 1 });
    const looked = driven.asked.filter((one) => one.operation === 'import_database');
    expect(looked.map(({ input }) => input.database)).toEqual([databaseId(2)]);
  });

  it('leaves out what is in the trash', async () => {
    const world = worldOf({
      tables: [table(1, 1), table(2, 1), table(3, 3)],
      databases: [database(1), database(3)],
    });
    // Found first, and thrown away before its database is asked.
    const driven = await drive(askObjects, answerOf(world), {
      between: (n) => n === 1 && world.trashTable(tableId(3)),
    });
    expect(sorted(keysOf(driven))).toEqual(sorted([tableId(1), tableId(2)]));
    expect(driven.notices).toEqual({ table_not_readable: 1 });

    // A search that lags, and a database that still names it.
    const row = { object: 'data_source', id: tableId(1), in_trash: true };
    const lagging = edited(
      edited(answerOf(world), '/v1/search', (body, req) =>
        searched(req) === 'data_source'
          ? { ...body, results: [row, ...(body.results as Json[])] }
          : body,
      ),
      databasePath(databaseId(1)),
      (body) => ({ ...body, data_sources: [1, 2].map((n) => ({ id: tableId(n), name: `T${n}` })) }),
    );
    world.trashTable(tableId(1));
    const late = await drive(askObjects, lagging);
    expect(keysOf(late)).toEqual([tableId(2)]);
    expect(late.notices).toEqual({ table_not_readable: 1 });
  });
});

// ---------- what moves ----------

/** Numbers from 0 to 1 by a fixed seed (mulberry32). */
function randomBy(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Moving {
  seed: number;
  settings?: Partial<NotionOptions>;
  /** How likely something happens between two questions, or before each call. */
  likely: number;
  duringQuestions?: boolean;
  loseAnswers?: boolean;
  /** How likely the vendor is out for a call. */
  out?: number;
}

/** A made-up workspace in which people work while its list is read; whether the list said a word. */
async function readMoving(run: Moving): Promise<{ short: boolean; happened: number }> {
  const random = randomBy(run.seed);
  const below = (n: number) => Math.floor(random() * n);
  const count = 3 + below(12);
  /** Databases beyond these have no table yet, so nobody can find them. */
  const all = count + 4;
  const tables = times(2 + below(26), (n) =>
    table(n, below(count), {
      ...(random() < 0.15 && { unsearched: true, rows: random() < 0.7 ? rowsOf(n) : [] }),
      ...(random() < 0.2 && { rows: rowsOf(n) }),
      ...(random() < 0.08 && { readable: false }),
      ...(random() < 0.1 && { parent: { type: 'page_id', page_id: notionId('holding') } }),
    }),
  );
  const world = worldOf({
    tables,
    databases: times(all, (n) => ({ ...database(n), shared: random() > 0.1 })),
    ...run.settings,
  });
  const always = new Set(tables.filter((one) => one.readable !== false).map(({ id }) => id));
  const alive = new Set(tables.map(({ id }) => id));
  let happened = 0;
  const happen = () => {
    if (random() >= run.likely) return;
    happened += 1;
    const id = [...alive][below(alive.size)];
    const what = random();
    if (id === undefined || what < 0.2) {
      const made = table(`made/${happened}`, below(all), { rows: rowsOf(`made/${happened}`) });
      world.createTable(made);
      alive.add(made.id);
    } else if (what < 0.45) {
      world.editTable(id, new Date(Date.UTC(2026, 3, 1, 0, happened)).toISOString());
    } else if (what < 0.75) world.moveTable(id, databaseId(below(all)));
    else if (what < 0.85) world.renameTable(id, `Table ${below(5)}`);
    else {
      if (what < 0.93) world.trashTable(id);
      else world.unshare(id);
      alive.delete(id);
      always.delete(id);
    }
  };

  /** What a search or a page named, and what a database named. */
  const named = new Set<string>();
  const listed = new Set<string>();
  const heard = ({ operation, input }: Asked, outcome: CallOutcome) => {
    if (!outcome.ok) return;
    if (operation === 'import_search') {
      for (const row of outcome.value.rows as JsonObject[]) {
        const parent = row.parent as JsonObject;
        named.add(String(input.what === 'page' ? parent.data_source_id : row.id));
      }
    }
    if (operation === 'import_database') {
      for (const one of outcome.value.data_sources as JsonObject[]) listed.add(String(one.id));
    }
  };
  const answer: Answer = (req) => {
    if (run.duringQuestions) happen();
    if (random() < (run.out ?? 0)) return refusal(503);
    return world.answer(req, new Set([NOTION_TOKEN]));
  };
  const driven = await drive(askObjects, answer, {
    ...(!run.duringQuestions && { between: happen }),
    ...(run.loseAnswers && { lost: () => random() < 0.15 }),
    ...(run.out !== undefined && { patience: 50 }),
    heard,
  });
  const keys = keysOf(driven);
  const about = `seed ${run.seed}`;
  expect(new Set(keys).size, `${about}: twice`).toBe(keys.length);
  const given = new Set(keys);
  const missing = [...named].filter((id) => always.has(id) && !given.has(id));
  // A table for which the vendor was out three times is counted.
  const counted = run.out === undefined ? 0 : (driven.notices.table_not_readable ?? 0);
  expect(missing.length, `${about}: named and missing`).toBeLessThanOrEqual(counted);
  const short = (driven.notices.list_may_be_short ?? 0) > 0;
  const unsaid = [...listed].filter((id) => always.has(id) && !given.has(id));
  if (!short) {
    expect(unsaid.length, `${about}: listed, missing and not said`).toBeLessThanOrEqual(counted);
  }
  // Four passes of at most 200 pages, ten of pages, then at most three a table or database.
  const again = run.loseAnswers || run.out !== undefined ? 3 : 1;
  const most = again * (210 + 3 * (tables.length + happened + all));
  expect(driven.questions, about).toBeLessThan(most);
  if (run.out === undefined) expect(driven.codes).toEqual([]);
  return { short, happened };
}

async function readMany(seeds: number, run: Omit<Moving, 'seed'>, from: number): Promise<void> {
  let happened = 0;
  let silent = 0;
  for (let seed = from; seed < from + seeds; seed += 1) {
    const one = await readMoving({ ...run, seed });
    happened += one.happened;
    if (!one.short) silent += 1;
  }
  // The runs are worth something: things moved, and not every list said it may be short.
  expect(happened).toBeGreaterThan(seeds);
  expect(silent).toBeGreaterThan(0);
}

describe('moving tables', () => {
  it('gives each table once while people work between two questions', async () => {
    await readMany(60, { likely: 0.5 }, 1_000);
  });

  it('gives each table once when pages are short', async () => {
    await readMany(40, { likely: 0.3, settings: { shortPages: true } }, 2_000);
  });

  it('gives each table once when a search goes on by position', async () => {
    await readMany(40, { likely: 0.3, settings: { shortPages: true, byPosition: true } }, 3_000);
  });

  it('gives each table once when things change between two calls of a question', async () => {
    await readMany(50, { likely: 0.4, duringQuestions: true }, 4_000);
  });

  it('gives each table once when answers are lost and the question is asked again', async () => {
    await readMany(
      40,
      { likely: 0.3, loseAnswers: true, settings: { shortPages: true, byPosition: true } },
      5_000,
    );
  });

  it('loses none without a word while the vendor is out now and then', async () => {
    await readMany(50, { likely: 0.3, out: 0.25 }, 6_000);
  });

  it('finds in the second pass a table the first one passed over', async () => {
    const world = worldOf({
      tables: times(150, (n) => table(n, n)),
      databases: times(150, database),
      byPosition: true,
    });
    const shown: string[][] = [];
    const heard = ({ input }: Asked, outcome: CallOutcome) => {
      if (input.what !== 'data_source' || !outcome.ok) return;
      shown.push((outcome.value.rows as JsonObject[]).map((row) => String(row.id)));
    };
    // The first of the list goes to its end: the one behind the page is passed over.
    const driven = await drive(askObjects, answerOf(world), {
      heard,
      between: (n) => {
        if (n === 1) world.editTable(shown[0]?.[0] as string, '2026-04-01T00:00:00.000Z');
      },
    });
    expect(new Set(shown.slice(0, 2).flat()).size).toBe(149);
    expect(shown).toHaveLength(6);
    expect(sorted(keysOf(driven))).toEqual(sorted(times(150, tableId)));
    expect(driven.notices).toEqual({});
  });

  it('says so when the fourth pass still found another table', async () => {
    const world = worldOf({
      tables: times(101, (n) => table(n, n)),
      databases: times(101, database),
    });
    let made = 0;
    const driven = await drive(askObjects, answerOf(world), {
      between: () => {
        made += 1;
        if (made < 9) world.createTable(table(`made/${made}`, 1));
      },
    });
    const searches = driven.asked.filter((one) => one.input.what === 'data_source');
    expect(searches).toHaveLength(8);
    expect(driven.notices).toEqual({ list_may_be_short: 1 });
    expect(new Set(keysOf(driven)).size).toBe(109);
  });

  it('does not give a table again that moved to a database asked later', async () => {
    const world = worldOf({
      tables: times(12, (n) => table(n, n)),
      databases: times(12, database),
    });
    const driven = await drive(askObjects, answerOf(world), {
      between: (_, items) => {
        // Every table that was given goes into the next database that is left.
        const given = items.map(({ key }) => key);
        const next = times(12, (n) => n).find((n) => !given.includes(tableId(n)));
        if (next !== undefined) for (const key of given) world.moveTable(key, databaseId(next));
      },
    });
    expect(sorted(keysOf(driven))).toEqual(sorted(times(12, tableId)));
  });

  it('says so when a table still to come left its database, for one that was asked before', async () => {
    // Search names none of them but the first.
    const world = worldOf({
      tables: [
        table('first', 'early'),
        table('zero', 'late'),
        ...times(5, (n) => table(n, 'late', { unsearched: true })),
      ],
      databases: [database('early'), database('late')],
    });
    let left = '';
    // Search gives the oldest first, so the late database is asked last.
    world.editTable(tableId('zero'), '2026-04-01T00:00:00.000Z');
    const answer = answerOf(world);
    const driven = await drive(askObjects, answer, {
      between: (n) => {
        if (n !== 3) return;
        left = tableId(4);
        world.moveTable(left, databaseId('early'));
        // One more in its place, so that the numbers are the same.
        world.createTable(table('new', 'late', { unsearched: true }));
      },
    });
    expect(keysOf(driven)).not.toContain(left);
    expect(keysOf(driven)).toContain(tableId('new'));
    expect(driven.notices).toEqual({ list_may_be_short: 1 });
  });
});

describe('broken tables', () => {
  const FAULTS: [string, TestReply][] = [
    ['a 400', refusal(400)],
    ['a 403', refusal(403)],
    ['a 404', refusal(404)],
    ['a 409', refusal(409)],
    ['a 500', refusal(500)],
    ['an answer that is too large', tooLarge],
    ['a bad answer', badAnswer],
    ['an answer of another shape', json({ object: 'list', results: [] })],
  ];
  /** Three databases of three tables; the third table of each is one search does not name. */
  const nine = () =>
    worldOf({
      tables: times(9, (n) => table(n, Math.floor(n / 3), n % 3 === 2 ? { unsearched: true } : {})),
      databases: times(3, database),
    });
  const usual = (what: string) => what === 'a 403' || what === 'a 404';

  it.each(FAULTS)(
    'lists all others beside a database that always gives %s',
    async (what, reply) => {
      const broken = databasePath(databaseId(1));
      const answer = with_(nine(), (req) => (req.path === broken ? reply : null));
      const driven = await drive(askObjects, answer);
      // The one of the broken database that no search names cannot be known.
      const known = times(9, (n) => n).filter((n) => n !== 5);
      expect(sorted(keysOf(driven))).toEqual(sorted(known.map(tableId)));
      expect(driven.notices).toEqual({
        table_parent_hidden: 2,
        ...(!usual(what) && { list_may_be_short: 1 }),
      });
      expect(driven.codes).toEqual([]);
    },
  );

  it.each(FAULTS)('lists all others beside a table that always gives %s', async (_what, reply) => {
    const broken = tablePath(tableId(5));
    const answer = with_(nine(), (req) => (req.path === broken ? reply : null));
    const driven = await drive(askObjects, answer);
    expect(sorted(keysOf(driven))).toEqual(
      sorted(
        times(9, (n) => n)
          .filter((n) => n !== 5)
          .map(tableId),
      ),
    );
    expect(driven.notices).toEqual({ table_not_readable: 1 });
    expect(driven.codes).toEqual([]);
  });

  it.each(FAULTS)(
    'gives a relation whose target always gives %s, and all others',
    async (_, reply) => {
      const targets = times(5, (n) => table(`target/${n}`, 2));
      const main = table('main', 1, {
        columns: [
          TITLE,
          ...targets.map((target, n) => ({
            name: `Link ${n}`,
            id: `r${n}`,
            type: 'relation',
            config: { data_source_id: target.id },
          })),
        ],
      });
      const world = worldOf({ tables: [main, ...targets], databases: [database(1), database(2)] });
      const broken = tablePath(tableId('target/1'));
      const answer = with_(world, (req) => (req.path === broken ? reply : null));
      const driven = await drive(askFields(main.id), answer);
      const linked = driven.items.filter((field) => field.type === 'reference');
      expect(linked.map((field) => [field.key, field.refersTo])).toEqual(
        targets.map((target, n) => [`r${n}`, n === 1 ? undefined : target.id]),
      );
      expect(driven.notices).toEqual({ relation_not_shared: 1 });
      expect(driven.codes).toEqual([]);
    },
  );

  it('goes on beside a table in the phase of those without a database', async () => {
    const world = worldOf({
      tables: times(6, (n) => table(n, n)),
      databases: times(6, (n) => ({ ...database(n), shared: false })),
    });
    for (const [what, reply] of FAULTS) {
      const answer = with_(world, (req) => (req.path === tablePath(tableId(2)) ? reply : null));
      const driven = await drive(askObjects, answer);
      expect(keysOf(driven), what).toHaveLength(5);
      expect(driven.notices, what).toEqual({ table_parent_hidden: 5, table_not_readable: 1 });
    }
  });

  it('says so when a database answers twice and then fails', async () => {
    for (const [what, reply] of FAULTS) {
      const world = worldOf({
        tables: [table('a', 'other'), ...times(12, (n) => table(n, 1, { unsearched: n > 0 }))],
        databases: [database('other'), database(1)],
      });
      let asked = 0;
      const answer = with_(world, (req) => {
        if (req.path !== databasePath(databaseId(1))) return null;
        asked += 1;
        return asked > 2 ? reply : null;
      });
      const driven = await drive(askObjects, answer);
      const keys = keysOf(driven);
      expect(new Set(keys).size, what).toBe(keys.length);
      expect(keys, what).toContain(tableId('a'));
      expect(keys.length, what).toBeGreaterThan(4);
      expect(driven.notices, what).toEqual({ list_may_be_short: 1 });
    }
  });

  it('loses no table in an outage of 200 calls', async () => {
    for (const from of [4, 9, 14, 20]) {
      const world = worldOf({
        tables: times(30, (n) =>
          table(n, Math.floor(n / 4), n % 3 === 0 ? { unsearched: true, rows: rowsOf(n) } : {}),
        ),
        databases: times(8, database),
      });
      let calls = 0;
      const answer = with_(world, () => {
        calls += 1;
        return calls >= from && calls < from + 200 ? refusal(503) : null;
      });
      const driven = await drive(askObjects, answer, { patience: 200 });
      expect(sorted(keysOf(driven)), `from call ${from}`).toEqual(sorted(times(30, tableId)));
      expect(driven.notices).toEqual({ list_may_be_short: 10 });
      expect(new Set(driven.codes)).toEqual(new Set(['unavailable']));
    }
  });

  it('gives up an entry that always answers 500 beside a database that answers', async () => {
    const world = nine();
    const answer = with_(world, (req) =>
      req.path === tablePath(tableId(2)) || req.path === tablePath(tableId(8))
        ? refusal(500)
        : null,
    );
    const driven = await drive(askObjects, answer);
    expect(keysOf(driven)).toHaveLength(7);
    expect(driven.notices).toEqual({ table_not_readable: 2 });
    expect(driven.questions).toBeLessThan(12);
    expect(driven.asked.filter((one) => one.operation === 'import_account')).toHaveLength(2);
  });

  /** Every database and table is out twice, and answers the third time. */
  const twiceOut = (world: NotionWorld): Answer => {
    const asked = new Map<string, number>();
    return with_(world, ({ path }) => {
      if (!/^\/v1\/data(bases|_sources)\//.test(path)) return null;
      asked.set(path, (asked.get(path) ?? 0) + 1);
      return (asked.get(path) ?? 0) > 2 ? null : refusal(500);
    });
  };

  it('counts the tries of each table by itself', async () => {
    const world = nine();
    const driven = await drive(askObjects, twiceOut(world));
    expect(sorted(keysOf(driven))).toEqual(sorted(times(9, tableId)));
    expect(driven.notices).toEqual({});
    const hidden = worldOf({ tables: times(4, (n) => table(n, n)) });
    expect((await drive(askObjects, twiceOut(hidden))).notices).toEqual({ table_parent_hidden: 4 });
  });

  it('begins to count anew behind a table that was given up', async () => {
    // The first is broken for ever, the others are out twice; in a database, and without one.
    for (const shared of [true, false]) {
      const world = worldOf({
        tables: [
          table('found', 1),
          ...times(3, (n) => table(n, 1, { unsearched: shared, rows: rowsOf(n) })),
        ],
        databases: [{ ...database(1), shared }],
      });
      const others = twiceOut(world);
      const answer: Answer = (req) =>
        req.path === tablePath(tableId(0)) ? refusal(500) : others(req);
      const driven = await drive(askObjects, answer);
      expect(sorted(keysOf(driven))).toEqual(sorted(['found', 1, 2].map(tableId)));
      expect(driven.notices.table_not_readable).toBe(1);
    }
  });

  it('gives a table that could not be read in one database and can in the next', async () => {
    const world = worldOf({
      tables: [table('a', 1), table('b', 2), table('moves', 1, { unsearched: true })],
      databases: [database(1), database(2)],
    });
    world.editTable(tableId('b'), '2026-04-01T00:00:00.000Z');
    let refused = false;
    const answer = with_(world, (req) => {
      if (refused || req.path !== tablePath(tableId('moves'))) return null;
      refused = true;
      world.moveTable(tableId('moves'), databaseId(2));
      return refusal(404);
    });
    const driven = await drive(askObjects, answer);
    expect(sorted(keysOf(driven))).toEqual(sorted(['a', 'b', 'moves'].map(tableId)));
    expect(driven.notices).toEqual({ table_not_readable: 1 });
  });

  it('asks a table a page named by itself when it left the database it was waited for in', async () => {
    const world = worldOf({
      tables: [
        table('a', 1),
        ...times(5, (n) => table(n, 1, { unsearched: true, rows: rowsOf(n) })),
      ],
      databases: [database(1), { ...database(2), shared: false }],
    });
    const driven = await drive(askObjects, answerOf(world), {
      between: (n) => n === 3 && world.moveTable(tableId(4), databaseId(2)),
    });
    expect(driven.items).toHaveLength(6);
    // Five that only their pages showed, and none that is missing.
    expect(driven.notices).toEqual({ list_may_be_short: 5, table_parent_hidden: 1 });
  });

  it('counts the tries of each target of a relation by itself', async () => {
    const main = table('main', 1, {
      columns: [
        TITLE,
        ...times(4, (n) => ({
          name: `Link ${n}`,
          id: `r${n}`,
          type: 'relation',
          config: { data_source_id: tableId(n) },
        })),
      ],
    });
    const world = worldOf({ tables: [main, ...times(4, (n) => table(n, 1))] });
    const targets = twiceOut(world);
    const driven = await drive(askFields(main.id), (req) =>
      req.path === tablePath(main.id) ? answerOf(world)(req) : targets(req),
    );
    expect(driven.items.slice(-4).map(({ refersTo }) => refersTo)).toEqual(times(4, tableId));
    expect(driven.notices).toEqual({});
  });

  it('stops at a code that is about the connection, and goes on from the same place', async () => {
    for (const [status, code] of [
      [401, 'signed_out'],
      [429, 'rate_limited'],
    ] as const) {
      for (const path of [databasePath(databaseId(1)), tablePath(tableId(5))]) {
        let refused = false;
        const answer = with_(nine(), (req) => {
          if (refused || req.path !== path) return null;
          refused = true;
          return refusal(status);
        });
        const driven = await drive(askObjects, answer, { patience: 1 });
        expect(driven.codes).toEqual([code]);
        expect(sorted(keysOf(driven))).toEqual(sorted(times(9, tableId)));
        expect(driven.notices).toEqual({});
      }
    }
  });

  it('counts a table in the trash like a 404', async () => {
    const world = nine();
    const trashed = edited(answerOf(world), databasePath(databaseId(1)), (body) => ({
      ...body,
      in_trash: true,
    }));
    const driven = await drive(askObjects, trashed);
    expect(keysOf(driven)).toHaveLength(8);
    expect(driven.notices).toEqual({ table_parent_hidden: 2 });
    const entry = edited(answerOf(world), tablePath(tableId(5)), (body) => ({
      ...body,
      in_trash: true,
    }));
    expect((await drive(askObjects, entry)).notices).toEqual({ table_not_readable: 1 });
  });

  it('lists 100 schemas of 50 KB whole', async () => {
    const wide: FakeColumn = {
      name: 'Kind',
      id: 'k1',
      type: 'select',
      config: { options: [{ id: 'o', name: 'x'.repeat(50_000), color: 'red' }] },
    };
    const world = worldOf({
      tables: times(100, (n) => table(n, n, { columns: [TITLE, wide] })),
      databases: times(100, database),
    });
    const driven = await drive(askObjects, answerOf(world));
    expect(sorted(keysOf(driven))).toEqual(sorted(times(100, tableId)));
    expect(driven.notices).toEqual({});
    const sizes = driven.asked
      .filter((one) => one.operation === 'import_search')
      .map(({ input }) => [input.what, input.size]);
    expect(sizes[0]).toEqual(['data_source', 100]);
    expect(sizes.slice(1, -1)).toEqual(times(4, () => ['data_source', 50]));
    expect(sizes.at(-1)).toEqual(['page', 100]);
  });

  it('goes on to the pages when one table alone is too large for a search', async () => {
    const world = worldOf({
      tables: times(4, (n) => table(n, n, { rows: rowsOf(n) })),
      databases: times(4, database),
    });
    const answer = with_(world, (req) => (searched(req) === 'data_source' ? tooLarge : null));
    const driven = await drive(askObjects, answer);
    const sizes = driven.asked.map(({ input }) => input.size).filter((size) => size !== undefined);
    expect(sizes).toEqual([100, 50, 25, 12, 6, 3, 1, 100]);
    expect(sorted(keysOf(driven))).toEqual(sorted(times(4, tableId)));
    // One for the search that was cut, four for the tables found by their pages only.
    expect(driven.notices).toEqual({ list_may_be_short: 5 });

    const pages = await drive(
      askObjects,
      with_(world, (req) => (searched(req) === 'page' ? tooLarge : null)),
    );
    expect(sorted(keysOf(pages))).toEqual(sorted(times(4, tableId)));
    expect(pages.notices).toEqual({ list_may_be_short: 1 });
  });
});

describe('labels', () => {
  const tail = (id: string): string => id.slice(-12);
  const labelsIn = async (
    names: string[],
    title = 'Projects',
    over: (n: number) => Partial<FakeTable> = () => ({}),
  ) => {
    const world = worldOf({
      tables: names.map((name, n) => table(n, 1, { name, ...over(n) })),
      databases: [database(1, title)],
    });
    const driven = await drive(askObjects, answerOf(world));
    const by = new Map(driven.items.map(({ key, label }) => [key, label]));
    return names.map((_, n) => by.get(tableId(n)));
  };

  it('is the name, with the database in front when that has several', async () => {
    expect(await labelsIn(['Berths'])).toEqual(['Berths']);
    expect(await labelsIn(['Berths', 'Boats'])).toEqual(['Projects / Berths', 'Projects / Boats']);
    expect(await labelsIn(['Berths', 'Boats'], '')).toEqual(['Berths', 'Boats']);
  });

  it('is the database for a table without a name, and the end of the key for neither', async () => {
    expect(await labelsIn([''])).toEqual(['Projects']);
    expect(await labelsIn([' \u0000 '], ' ')).toEqual([tail(tableId(0))]);
    expect(await labelsIn(['', 'Boats'])).toEqual(['Projects', 'Projects / Boats']);
  });

  it('gets the end of the key when another of the database is the same', async () => {
    expect(await labelsIn(['Jobs', 'Jobs', 'Boats'])).toEqual([
      `Projects / Jobs (${tail(tableId(0))})`,
      `Projects / Jobs (${tail(tableId(1))})`,
      'Projects / Boats',
    ]);
    // A name that is what another one would get.
    const sly = `Jobs (${tail(tableId(0))})`;
    const labels = await labelsIn(['Jobs', 'Jobs', sly]);
    expect(new Set(labels).size).toBe(3);
  });

  it('compares after the cut, and stays within 1,000 characters with the key', async () => {
    const long = '⚓ long '.repeat(300);
    const labels = await labelsIn([`${long}a`, `${long}b`]);
    expect(new Set(labels).size).toBe(2);
    for (const label of labels) {
      expect((label ?? '').length + tableId(0).length).toBeLessThanOrEqual(1_000);
      expect(label).toMatch(/\([0-9a-f]{12}\)$/);
    }
    const halves = await labelsIn(['🚢'.repeat(1_000)]);
    expect(halves[0]?.isWellFormed()).toBe(true);
  });

  it('always has the end of the key where the other labels are not known', async () => {
    // Asked again: the last three of six that no search names.
    const later = await labelsIn(
      times(7, (n) => `T${n}`),
      'P',
      (n) => (n > 0 ? { unsearched: true } : {}),
    );
    expect(later.slice(0, 4)).toEqual(['P / T0', 'P / T1', 'P / T2', 'P / T3']);
    expect(later.slice(4)).toEqual([4, 5, 6].map((n) => `P / T${n} (${tail(tableId(n))})`));
    // Without its database.
    expect(
      await labelsIn(['Loose', ''], 'P', () => ({ parent: { type: 'page_id', page_id: 'x' } })),
    ).toEqual([`Loose (${tail(tableId(0))})`, tail(tableId(1))]);
  });

  it('is never the same for two tables of one database while they are renamed', async () => {
    const world = worldOf({
      tables: times(9, (n) => table(n, 1, { name: `T${n}`, unsearched: n > 0 })),
      databases: [database(1)],
    });
    const driven = await drive(askObjects, answerOf(world), {
      between: () => times(9, (n) => world.renameTable(tableId(n), 'Same')),
    });
    expect(driven.items).toHaveLength(9);
    expect(new Set(driven.items.map(({ label }) => label)).size).toBe(9);
  });
});

describe('limits', () => {
  /** Lists that never end: a page of `rows` and a cursor that is new each time. */
  const endless = (world: NotionWorld, what: string, rows: (n: number) => Json[]): Answer => {
    let n = 0;
    return with_(world, (req) => {
      if (what === 'user' ? req.path !== '/v1/users' : searched(req) !== what) return null;
      n += 1;
      return json(list(rows(n), `cur-${n}`));
    });
  };
  const one = () => worldOf({ tables: [table(1, 1)], databases: [database(1)] });

  it('ends the search for tables after 200 pages', async () => {
    const row = { object: 'data_source', id: tableId(1), parent: { database_id: databaseId(1) } };
    for (const rows of [[], [row]]) {
      const driven = await drive(
        askObjects,
        endless(one(), 'data_source', () => rows),
      );
      const searches = driven.asked.filter((asked) => asked.input.what === 'data_source');
      expect(searches).toHaveLength(200);
      expect(keysOf(driven)).toEqual(rows.length > 0 ? [tableId(1)] : []);
      expect(driven.notices).toEqual({ list_may_be_short: 1 });
    }
  });

  it('counts the pages of all passes together', async () => {
    let n = 0;
    const answer = with_(one(), (req) => {
      if (searched(req) !== 'data_source') return null;
      n += 1;
      const row = { object: 'data_source', id: tableId(n), parent: {} };
      // Every pass has 60 pages, and every page another table.
      return json(list([row], n % 60 === 0 ? null : `cur-${n}`));
    });
    const driven = await drive(askObjects, answer);
    expect(driven.asked.filter((asked) => asked.input.what === 'data_source')).toHaveLength(200);
    expect(driven.notices.list_may_be_short).toBe(1);
  });

  it('ends the search for pages after ten', async () => {
    const outside = { object: 'page', id: notionId('p'), parent: { type: 'workspace' } };
    const driven = await drive(
      askObjects,
      endless(one(), 'page', () => [outside]),
    );
    expect(keysOf(driven)).toEqual([tableId(1)]);
    expect(driven.notices).toEqual({ pages_outside: 10, list_may_be_short: 1 });
    // Tables found by their pages only say it already.
    const more = await drive(
      askObjects,
      endless(one(), 'page', (n) => [
        { object: 'page', id: notionId('p'), parent: { data_source_id: tableId(n) } },
      ]),
    );
    expect(more.notices).toEqual({ list_may_be_short: 9, table_not_readable: 9 });
  });

  it('ends the list of people after 1,000 pages', async () => {
    const driven = await drive(
      askUsers,
      endless(one(), 'user', () => []),
    );
    expect(driven.questions).toBe(1_000);
    expect(driven.codes).toEqual(['bad_answer']);
  });

  /** A vendor with this many tables, each in a database of its own; `twins`: that lists another. */
  const wide = (count: number, twins = 0): Answer => {
    const at = new Map(times(count, (n) => [databasePath(databaseId(n)), n]));
    const rows = times(count, (n) => ({
      object: 'data_source',
      id: tableId(n),
      parent: { type: 'database_id', database_id: databaseId(n) },
    }));
    return (req) => {
      if (searched(req) === 'page') return json(list([]));
      if (searched(req) === 'data_source') {
        const from = Number(String(bodyOf(req).start_cursor ?? 'c0').slice(1));
        return json(
          list(rows.slice(from, from + 100), from + 100 < count ? `c${from + 100}` : null),
        );
      }
      const n = at.get(req.path);
      if (n === undefined) {
        const id = req.path.slice('/v1/data_sources/'.length);
        return json({ object: 'data_source', id, title: [], properties: {} });
      }
      const sources = [{ id: tableId(n), name: `T${n}` }];
      if (n < twins) sources.push({ id: tableId(`twin/${n}`), name: 'Twin' });
      return json({ object: 'database', id: databaseId(n), title: [], data_sources: sources });
    };
  };

  it('lists 1,250 tables, each in a database of its own', async () => {
    const driven = await drive(askObjects, wide(1_250));
    expect(new Set(keysOf(driven)).size).toBe(1_250);
    expect(driven.items).toHaveLength(1_250);
    expect(driven.notices).toEqual({});
  });

  it('says once that there are more, and keeps a table with its database', async () => {
    const driven = await drive(askObjects, wide(1_400));
    expect(new Set(keysOf(driven)).size).toBe(1_250);
    expect(driven.items).toHaveLength(1_250);
    expect(driven.notices).toEqual({ too_many_tables: 1 });
    // None came without its database, which would be a table asked by itself.
    expect(driven.asked.filter((one) => one.operation === 'import_data_source')).toEqual([]);
  });

  it('leaves out without asking a table for which no place is left', async () => {
    const driven = await drive(askObjects, wide(1_250, 3));
    expect(driven.notices).toEqual({ too_many_tables: 1 });
    // A database that was asked leaves its place to the next.
    const looked = driven.asked.filter((one) => one.operation === 'import_data_source');
    expect(looked.length).toBeLessThan(3);
    expect(driven.items).toHaveLength(1_250 + looked.length);
  });

  it('gives a database of 2,000 tables in pages the runner takes', async () => {
    const sources = times(2_000, (n) => ({ id: tableId(n), name: `T${n}` }));
    const rows = sources.map(({ id }) => ({
      object: 'data_source',
      id,
      parent: { database_id: databaseId(1) },
    }));
    const driven = await drive(askObjects, (req) => {
      if (searched(req) === 'data_source') return json(list(rows));
      if (searched(req) === 'page') return json(list([]));
      return json({ object: 'database', id: databaseId(1), title: [], data_sources: sources });
    });
    expect(new Set(keysOf(driven)).size).toBe(2_000);
    expect(driven.items).toHaveLength(2_000);
    expect(driven.notices).toEqual({ list_may_be_short: 1 });
  });
});

describe('fields', () => {
  const relation = (n: number | string, target: string): FakeColumn => ({
    name: `Link ${n}`,
    id: `r${n}`,
    type: 'relation',
    config: { data_source_id: target },
  });
  const MAIN = tableId('main');
  /** A table with ten relations to ten tables, then a text. */
  const linked = (count = 10) =>
    worldOf({
      tables: [
        table('main', 1, {
          columns: [
            TITLE,
            ...times(count, (n) => relation(n, tableId(`to/${n}`))),
            { name: 'Notes', id: 'nt', type: 'rich_text' },
          ],
        }),
        ...times(count, (n) => table(`to/${n}`, 1)),
      ],
      databases: [database(1)],
    });
  const own = [
    'page:id',
    'page:created_time',
    'page:last_edited_time',
    'page:is_archived',
    'page:url',
  ];

  it('gives the columns of every table with the notices, through the gate', async () => {
    s = await startSource(lists, fullNotionFake);
    const notices: SourceNotice[] = [];
    for (const object of fullNotionFake.objects) {
      const pages = (await s.all('fields', object.key)) as Paged<SourceField>[];
      const joined = joinFields(pages);
      expect(sorted(joined.fields.map(({ column }) => column))).toEqual(sorted(object.columns));
      notices.push(...joined.notices);
    }
    const inOrder = (all: readonly SourceNotice[]) => sorted(all.map((one) => JSON.stringify(one)));
    const plain = notices.map(({ code, object, column, count }) => ({
      code,
      ...(object !== undefined && { object }),
      ...(column !== undefined && { column }),
      count,
    }));
    expect(inOrder(plain)).toEqual(inOrder(listNotices.fields));
    expect(s.badRequests()).toEqual([]);
  });

  it('gives the relations last, three targets a question', async () => {
    const driven = await drive(askFields(MAIN), answerOf(linked()));
    expect(driven.pages.map((page) => page.items.map(({ key }) => key))).toEqual([
      [...own, 'title', 'nt'],
      ['r0', 'r1', 'r2'],
      ['r3', 'r4', 'r5'],
      ['r6', 'r7', 'r8'],
      ['r9'],
    ]);
    const links = driven.items.filter((field) => field.type === 'reference');
    expect(links.map(({ refersTo }) => refersTo)).toEqual(times(10, (n) => tableId(`to/${n}`)));
    expect(driven.notices).toEqual({});
  });

  it('asks for a target once a question, and never for the table itself', async () => {
    const world = worldOf({
      tables: [
        table('main', 1, {
          columns: [TITLE, ...times(6, (n) => relation(n, n % 2 === 0 ? MAIN : tableId('to')))],
        }),
        table('to', 1),
      ],
      databases: [database(1)],
    });
    const driven = await drive(askFields(MAIN), answerOf(world));
    expect(driven.questions).toBe(2);
    expect(driven.asked).toHaveLength(3);
    expect(driven.items.slice(-6).map(({ refersTo }) => refersTo)).toEqual(
      times(6, (n) => (n % 2 === 0 ? MAIN : tableId('to'))),
    );
  });

  it('gives each relation once while they are renamed, removed, retyped and added', async () => {
    const world = linked();
    const driven = await drive(askFields(MAIN), answerOf(world), {
      between: (n) => {
        if (n === 1) {
          world.deleteColumn(MAIN, 'Link 0');
          world.deleteColumn(MAIN, 'Link 5');
          world.rename(MAIN, 'Link 1', 'Renamed');
          world.retype(MAIN, 'Link 2', 'date');
          world.retype(MAIN, 'Link 3', 'button');
          world.retype(MAIN, 'Notes', 'relation');
        }
        if (n === 2) {
          world.recreateColumn(MAIN, 'Link 9');
          world.addField(MAIN);
          world.swapNames(MAIN, 'Link 7', 'Link 8');
        }
      },
    });
    expect(driven.items.slice(7).map(({ key, type }) => [key, type])).toEqual([
      ['r1', 'reference'],
      ['r2', 'dateTime'],
      ['r2:end', 'dateTime'],
      ['r4', 'reference'],
      ['r6', 'reference'],
      ['r7', 'reference'],
      ['r8', 'reference'],
    ]);
    expect(driven.items.find(({ key }) => key === 'r1')?.label).toBe('Renamed');
    expect(driven.items.find(({ key }) => key === 'r7')?.label).toBe('Link 8');
    // Two removed, one that was made anew, and one that is a button now and holds nothing.
    expect(driven.notices).toEqual({ column_missing: 4 });
  });

  it('loses none and gives none twice in generated changes', async () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomBy(seed);
      const world = linked(12);
      const names = new Map(times(12, (n) => [`r${n}`, `Link ${n}`]));
      const gone = new Set<string>();
      // What was gone before the first page came was never one of its relations.
      let answers = 0;
      const lost = () => {
        answers += 1;
        return answers > 1 && random() < 0.1;
      };
      const driven = await drive(askFields(MAIN), answerOf(world), {
        lost,
        between: () => {
          const [id, name] = [...names][Math.floor(random() * names.size)] as [string, string];
          const what = random();
          if (what < 0.25) {
            world.deleteColumn(MAIN, name);
            names.delete(id);
            gone.add(id);
          } else if (what < 0.5) world.retype(MAIN, name, 'select');
          else if (what < 0.75) {
            world.rename(MAIN, name, `${name}!`);
            names.set(id, `${name}!`);
          } else world.addField(MAIN);
        },
      });
      const keys = driven.items.map(({ key }) => key);
      expect(new Set(keys).size, `seed ${seed}`).toBe(keys.length);
      const absent = times(12, (n) => `r${n}`).filter((id) => !keys.includes(id));
      expect(
        absent.every((id) => gone.has(id)),
        `seed ${seed}`,
      ).toBe(true);
      expect(driven.notices.column_missing ?? 0, `seed ${seed}`).toBe(absent.length);
    }
  });

  it('counts a relation without a target it can name', async () => {
    const world = worldOf({
      tables: [table('main', 1, { columns: [TITLE, relation(0, '../users'), relation(1, 'x')] })],
      databases: [database(1)],
    });
    const driven = await drive(askFields(MAIN), answerOf(world));
    expect(driven.items.slice(-2).map(({ refersTo }) => refersTo)).toEqual([undefined, undefined]);
    expect(driven.notices).toEqual({ relation_not_shared: 2 });
    expect(driven.asked).toHaveLength(2);
  });

  it('counts a rollup whose relation is not there, however the ids are written', async () => {
    const rollup = (n: number, over: Json): FakeColumn => ({
      name: `Roll ${n}`,
      id: `u${n}`,
      type: 'rollup',
      config: { relation_property_id: over, function: 'sum' },
    });
    const hidden = async (columns: FakeColumn[], answer = (one: Answer): Answer => one) => {
      const world = worldOf({
        tables: [table('main', 1, { columns: [TITLE, ...columns] })],
        databases: [database(1)],
      });
      const driven = await drive(askFields(MAIN), answer(answerOf(world)));
      return driven.notices.relation_hidden ?? 0;
    };
    const slash = { ...relation(0, MAIN), id: 'a%2Fb' };
    expect(await hidden([slash, rollup(1, 'a%2Fb'), rollup(2, 'a/b'), rollup(3, 'gone')])).toBe(1);
    expect(await hidden([{ ...slash, id: 'a!b' }, rollup(1, 'a%21b')])).toBe(0);
    // Not decodable: only as it came.
    expect(await hidden([slash, rollup(1, '%zz'), rollup(2, null)])).toBe(2);
    // A relation that is no field of ours is there all the same.
    const unkept = (answer: Answer) =>
      edited(answer, tablePath(MAIN), (body) => ({
        ...body,
        properties: {
          ...(body.properties as JsonObject),
          Odd: { id: '%2e%2e', name: 'Odd', type: 'relation', relation: {} },
        },
      }));
    expect(await hidden([rollup(1, '%2e%2e'), rollup(2, '..')], unkept)).toBe(0);
  });

  it('answers the code of the call for the table itself', async () => {
    const world = linked();
    const CODES: [TestReply, SourceErrorCode][] = [
      [refusal(400), 'refused'],
      [refusal(401), 'signed_out'],
      [refusal(403), 'not_allowed'],
      [refusal(404), 'not_found'],
      [refusal(409), 'unavailable'],
      [refusal(429), 'rate_limited'],
      [refusal(500), 'unavailable'],
      [tooLarge, 'too_large'],
      [badAnswer, 'bad_answer'],
      [json({ object: 'data_source', id: MAIN }), 'bad_answer'],
    ];
    const first = await fields(question(answerOf(world)).ctx, {
      object: MAIN,
      cursor: null,
      params: {},
    });
    const next = first.ok ? first.value.cursor : null;
    expect(next).not.toBeNull();
    for (const [reply, code] of CODES) {
      for (const cursor of [null, next]) {
        const { ctx, calls } = question(() => reply);
        expect(await askFields(MAIN)(ctx, cursor)).toEqual({ ok: false, code });
        expect(calls).toHaveLength(1);
      }
    }
    world.trashTable(MAIN);
    expect(await askFields(MAIN)(question(answerOf(world)).ctx, null)).toEqual({
      ok: false,
      code: 'not_found',
    });
    for (const object of ['', 'x', '../users', `${MAIN}0`, '%2e%2e']) {
      const { ctx, calls } = question(answerOf(world));
      expect(await askFields(object)(ctx, null)).toEqual({ ok: false, code: 'not_found' });
      expect(calls).toEqual([]);
    }
  });

  it('waits out an outage at a target, and gives up one that is broken alone', async () => {
    const world = linked(3);
    let calls = 0;
    const out = with_(world, () => {
      calls += 1;
      return calls > 2 && calls < 60 ? refusal(503) : null;
    });
    const driven = await drive(askFields(MAIN), out, { patience: 60 });
    expect(driven.items.slice(-3).map(({ refersTo }) => refersTo)).toEqual(
      times(3, (n) => tableId(`to/${n}`)),
    );
    expect(driven.notices).toEqual({});
  });
});

describe('users', () => {
  const people = (count: number): FakeUser[] =>
    times(count, (n) => ({ id: notionId(`person/${n}`), type: 'person', name: `P${n}` }));

  it('gives the people without the bots, through the gate', async () => {
    s = await startSource(lists, fullNotionFake);
    const pages = (await s.all('users')) as Paged<SourceUser>[];
    expect(pages.flatMap((page) => page.items)).toEqual(fullNotionFake.users);
    expect(pages.flatMap((page) => page.notices ?? [])).toEqual(listNotices.users);
  });

  it('reads all pages, short ones too', async () => {
    for (const shortPages of [false, true]) {
      const driven = await drive(askUsers, answerOf(worldOf({ users: people(250), shortPages })));
      expect(driven.items.map(({ id }) => id)).toEqual(people(250).map(({ id }) => id));
      expect(driven.questions).toBeGreaterThan(2);
    }
  });

  it('takes what is odd about one person without losing the others', async () => {
    const id = notionId('person/1');
    const rows: Json[] = [
      { object: 'user', id },
      { object: 'user', id: notionId('person/2'), type: 'person', name: 7, person: { email: 7 } },
      { object: 'user', id: 'me', type: 'person', name: 'Odd' },
      {
        object: 'user',
        id: notionId('person/3'),
        type: 'person',
        name: `${'n'.repeat(2_000)}`,
        person: { email: `${'e'.repeat(2_000)}@example.com` },
      },
      { object: 'user', type: 'bot' },
    ];
    const driven = await drive(askUsers, () => json(list(rows)));
    const plain = { active: true, role: null, email: null };
    expect(driven.items).toEqual([
      { id, name: '', ...plain },
      { id: notionId('person/2'), name: '', ...plain },
      { id: notionId('person/3'), name: 'n'.repeat(1_000), ...plain },
    ]);
    expect(driven.notices).toEqual({ bots_left_out: 1, user_not_readable: 1 });
  });

  it('answers the code of the call', async () => {
    const CODES: [TestReply, SourceErrorCode][] = [
      [refusal(400), 'refused'],
      [refusal(403), 'not_allowed'],
      [refusal(409), 'unavailable'],
      [refusal(429), 'rate_limited'],
      [tooLarge, 'too_large'],
      [badAnswer, 'bad_answer'],
    ];
    for (const [reply, code] of CODES) {
      expect(await askUsers(question(() => reply).ctx, null)).toEqual({ ok: false, code });
    }
  });
});

describe('account', () => {
  it('is the workspace, through the gate', async () => {
    s = await startSource(lists, fullNotionFake);
    const seen = await askSource(await s.open(), 'account', {});
    expect(seen).toEqual({ ok: true, value: fullNotionFake.account });
  });

  it('is null where the vendor names none, and answers the code of the call', async () => {
    const me = (bot: Json) => json({ object: 'user', id: notionId('bot'), type: 'bot', bot });
    expect(await account(question(() => me({ workspace_name: '' })).ctx)).toEqual({
      ok: true,
      value: { id: null, label: null },
    });
    for (const [status, code] of [
      [401, 'signed_out'],
      [403, 'not_allowed'],
      [409, 'unavailable'],
      [429, 'rate_limited'],
    ] as const) {
      expect(await account(question(() => refusal(status)).ctx)).toEqual({ ok: false, code });
    }
  });
});

describe('cursors', () => {
  const MAIN = tableId(1);
  /** One cursor of every phase of the tables, of the columns and of the people. */
  async function cursorsOf(): Promise<{ ask: Ask<unknown>; cursors: string[] }[]> {
    const world = worldOf({
      tables: [
        table(1, 1, {
          rows: rowsOf(1),
          columns: [
            TITLE,
            ...times(9, (n) => ({
              name: `L${n}`,
              id: `r${n}`,
              type: 'relation',
              config: { data_source_id: tableId(n + 2) },
            })),
          ],
        }),
        ...times(110, (n) => table(n + 2, n, { rows: rowsOf(n + 2) })),
      ],
      databases: times(111, database),
      users: times(150, (n) => ({ id: notionId(`person/${n}`), type: 'person', name: null })),
    });
    const lists: Ask<unknown>[] = [askObjects, askFields(MAIN), askUsers];
    const all: { ask: Ask<unknown>; cursors: string[] }[] = [];
    for (const ask of lists) {
      const { pages } = await drive(ask, answerOf(world));
      all.push({ ask, cursors: pages.flatMap((page) => page.cursor ?? []) });
    }
    return all;
  }

  it('is strict JSON; anything else is cursor_expired without a request', async () => {
    const junk = ['', ' ', 'x', '1', 'null', '[]', '{}', '{"phase":"tables"}', '{"at":"abc"}'];
    for (const { ask, cursors } of await cursorsOf()) {
      expect(cursors.length).toBeGreaterThan(0);
      const phases = new Map(cursors.map((text) => [String(JSON.parse(text).phase), text]));
      const bad = [...junk];
      for (const text of phases.values()) {
        const place = JSON.parse(text) as JsonObject;
        bad.push(`${text}x`, text.slice(0, -1), JSON.stringify({ ...place, more: 1 }));
        for (const [name, value] of Object.entries(place)) {
          const { [name]: _left, ...rest } = place;
          if (name !== 'at' || !('phase' in place)) bad.push(JSON.stringify(rest));
          const wrong: Json[] =
            typeof value === 'number'
              ? [-1, 1_001, 1.5, String(value), null]
              : typeof value === 'boolean'
                ? [0, null, 'true']
                : typeof value === 'string'
                  ? ['a b', '://', 7, null, 'x'.repeat(2_049)]
                  : [[], ['..'], ['r1', 'r1'], [7], null];
          for (const one of wrong) bad.push(JSON.stringify({ ...place, [name]: one }));
        }
      }
      for (const cursor of bad) {
        const { ctx, calls } = question(() => {
          throw new Error('a request');
        });
        const answer = await ask(ctx, cursor);
        expect(answer, cursor.slice(0, 200)).toEqual({ ok: false, code: 'cursor_expired' });
        expect(calls).toEqual([]);
      }
    }
  });

  it('refuses ids that are not whole, come twice or are more than 2,500', async () => {
    const [{ cursors }] = (await cursorsOf()) as unknown as [{ cursors: string[] }];
    const place = JSON.parse(cursors.at(-1) as string) as JsonObject;
    const kept = (n: number) =>
      Buffer.from(tableId(n).replaceAll('-', ''), 'hex').toString('base64url');
    const many = (count: number) => times(count, kept).join('');
    const with2500 = JSON.stringify({ ...place, databases: '', found: '', given: many(2_500) });
    expect(await askObjects(question(() => badAnswer).ctx, with2500)).toMatchObject({ ok: true });
    for (const given of [
      kept(1).slice(1),
      kept(1) + kept(1),
      many(2_501),
      // The same bytes, not as we write them; and other letters.
      `${kept(1).slice(0, 21)}B`,
      `${kept(1).slice(0, 21)}=`,
      `${kept(1).slice(0, 20)}+A`,
    ]) {
      const cursor = JSON.stringify({ ...place, databases: '', found: '', given });
      expect(await askObjects(question(() => badAnswer).ctx, cursor)).toEqual({
        ok: false,
        code: 'cursor_expired',
      });
    }
  });

  it('is expired when the vendor refuses its cursor with a 400, and refused without one', async () => {
    for (const { ask, cursors } of await cursorsOf()) {
      const used = cursors.filter((text) => 'at' in JSON.parse(text));
      for (const cursor of used) {
        const { ctx } = question(() => refusal(400));
        expect(await ask(ctx, cursor)).toEqual({ ok: false, code: 'cursor_expired' });
      }
      expect(await ask(question(() => refusal(400)).ctx, null)).toEqual({
        ok: false,
        code: 'refused',
      });
      expect(await ask(question(() => refusal(409)).ctx, used[0] ?? null)).toEqual({
        ok: false,
        code: 'unavailable',
      });
    }
  });

  it('is a bad answer when the vendor gives the cursor just used', async () => {
    for (const { ask, cursors } of await cursorsOf()) {
      for (const cursor of cursors) {
        const { at } = JSON.parse(cursor) as { at?: string };
        if (at === undefined) continue;
        const { ctx } = question(() => json(list([], at)));
        expect(await ask(ctx, cursor)).toEqual({ ok: false, code: 'bad_answer' });
      }
    }
  });

  it('stays under the limit of the runner with everything full', async () => {
    let longest = 0;
    const rows = times(1_260, (n) => ({
      object: 'data_source',
      id: tableId(n),
      parent: { database_id: databaseId(n) },
    }));
    let n = 0;
    let cursor: string | null = null;
    for (let i = 0; i < 20; i += 1) {
      const { ctx } = question(() => {
        n += 1;
        return json(list(rows.slice(i * 100, i * 100 + 100), `${n}`.padEnd(2_048, '~')));
      });
      const page = await askObjects(ctx, cursor);
      if (!page.ok) throw new Error(page.code);
      cursor = page.value.cursor;
      longest = Math.max(longest, cursor?.length ?? 0);
    }
    expect(longest).toBeGreaterThan(55_000);
    expect(longest).toBeLessThan(58_000);
  });

  it('is found expired by the fake after its cursors were forgotten', async () => {
    const world = worldOf({ tables: times(150, (n) => table(n, 1)), databases: [database(1)] });
    const driven = await drive(askObjects, answerOf(world), {
      between: () => world.expireCursors(),
    });
    expect(driven.codes).toEqual(['cursor_expired']);
  });
});

describe('empty answers', () => {
  const world = () =>
    worldOf({
      tables: times(3, (n) => table(n, 1, { rows: rowsOf(n), unsearched: n === 2 })),
      databases: [database(1)],
    });

  it('ends that search only when the first one is empty', async () => {
    const none = await drive(
      askObjects,
      with_(world(), (req) => (searched(req) === 'data_source' ? emptyAnswer : null)),
    );
    expect(sorted(keysOf(none))).toEqual(sorted(times(3, tableId)));
    expect(none.notices).toEqual({ list_may_be_short: 3 });
    const pages = await drive(
      askObjects,
      with_(world(), (req) => (searched(req) === 'page' ? emptyAnswer : null)),
    );
    expect(sorted(keysOf(pages))).toEqual(sorted(times(3, tableId)));
    expect(pages.notices).toEqual({});
    const all = await drive(askObjects, () => emptyAnswer);
    expect([all.items, all.notices, all.codes]).toEqual([[], {}, []]);
  });

  it('is a bad answer behind a cursor', async () => {
    for (const what of ['data_source', 'page']) {
      const many = worldOf({
        tables: times(120, (n) => table(n, 1, { rows: rowsOf(n) })),
        databases: [database(1)],
      });
      const answer = with_(many, (req) =>
        searched(req) === what && bodyOf(req).start_cursor !== undefined ? emptyAnswer : null,
      );
      expect((await drive(askObjects, answer)).codes, what).toEqual(['bad_answer']);
    }
  });

  it('is no people at first, and a bad answer behind a cursor', async () => {
    const none = await drive(askUsers, () => emptyAnswer);
    expect([none.items, none.codes, none.questions]).toEqual([[], [], 1]);
    const { ctx } = question(() => emptyAnswer);
    expect(await askUsers(ctx, JSON.stringify({ at: 'abc', pages: 1 }))).toEqual({
      ok: false,
      code: 'bad_answer',
    });
  });

  it('is a broken table where one was asked for', async () => {
    const answer = with_(world(), (req) =>
      req.path === databasePath(databaseId(1)) ? emptyAnswer : null,
    );
    const driven = await drive(askObjects, answer);
    expect(sorted(keysOf(driven))).toEqual(sorted(times(3, tableId)));
    expect(driven.notices).toEqual({ list_may_be_short: 2, table_parent_hidden: 3 });
    expect(await askFields(tableId(1))(question(() => emptyAnswer).ctx, null)).toEqual({
      ok: false,
      code: 'bad_answer',
    });
  });

  it('gives a workspace without tables as an empty list', async () => {
    const driven = await drive(askObjects, () => json(list([])));
    expect([driven.items, driven.notices, driven.questions]).toEqual([[], {}, 2]);
  });
});
