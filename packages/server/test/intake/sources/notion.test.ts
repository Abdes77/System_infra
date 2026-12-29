// The source `notion` against the made-up Notion of fakes/notion.ts: every case of the kit (KIMP20 to
// KIMP22), then what the kit does not reach: windows, groups of columns, cut values, columns that do
// not come, empty answers and refusals. Most tests ask the source directly, over a call in memory made
// of the connector's own `build` and `read`; a few go through the runner and the real gate.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConnectorInputError } from '../../../src/connectors/registry.ts';
import { notion as connector, NOTION_HOST } from '../../../src/connectors/types/notion.ts';
import {
  type CallOutcome,
  type Cell,
  getIntakeSource,
  joinFields,
  type Outcome,
  type Paged,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { sumNotices } from '../../../src/intake/sources/notion-cells.ts';
import { groupsOf } from '../../../src/intake/sources/notion-ids.ts';
import {
  type FakeColumn,
  type FakeNotionRow,
  type FakeTable,
  fullNotionFake,
  makeNotionFake,
  NOTION_TOKEN,
  type NotionOptions,
  type NotionWorld,
  notionId,
  richText,
  WIDE,
  WIDE_DATABASE,
  wideRow,
  wideTable,
} from './fakes/notion.ts';
import { faults, prepareKit, type StartedSource, sourceCases, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const found = getIntakeSource('notion');
if (found === undefined) throw new Error('the source notion is not registered');
const notion = found;

sourceCases(notion, fullNotionFake);

beforeAll(prepareKit, 60_000);

// ---------- made-up tables ----------

const TABLE = notionId('source/t');
const rowId = (n: number): string => notionId(`t/${n}`);
const times = <T>(count: number, of: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => of(i + 1));
/** Minute `n` of a day; the seconds are the vendor's to cut. */
const minute = (n: number): string => new Date(Date.UTC(2026, 2, 2, 8, n)).toISOString();
const LATER = '2026-05-05T05:05:00.000Z';

const TITLE: FakeColumn = { name: 'Name', id: 'title', type: 'title' };
const number = (name: string, id: string): FakeColumn => ({
  name,
  id,
  type: 'number',
  config: { format: 'number' },
});
const tableOf = (columns: FakeColumn[], rows: FakeNotionRow[]): FakeTable => ({
  id: TABLE,
  databaseId: notionId('database/t'),
  name: 'T',
  columns: [TITLE, ...columns],
  rows,
  since: { at: LATER, ids: [] },
});
const row = (n: number, at: number, values: Record<string, Json> = {}): FakeNotionRow => ({
  id: rowId(n),
  created: minute(at),
  values: { Name: richText(`Row ${n}`), ...values },
});
const worldOf = (table: FakeTable, options: NotionOptions = {}): NotionWorld =>
  makeNotionFake({
    queryLimit: 10_000,
    tables: [table],
    databases: [{ id: table.databaseId, title: 'T' }],
    ...options,
  }).world();

/** Columns with ids of 200 characters: 27 of them and the title fill a group. */
const longId = (n: number): string => `c${n}`.padEnd(200, 'x');
const longColumns = (count: number): FakeColumn[] =>
  times(count, (n) => number(`C${n}`, longId(n)));
/** Two groups of columns, and a property of the second. */
const WIDTH = 30;
const SECOND = longId(WIDTH);
/** The same number in every column, so that a row put together of two states of it shows. */
const same = (count: number, value: number) =>
  Object.fromEntries(times(count, (n) => [`C${n}`, value]));

// ---------- a call in memory ----------

type Answer = (req: RecordedRequest) => TestReply | Promise<TestReply>;

const answerOf =
  (world: NotionWorld): Answer =>
  (req) =>
    world.answer(req, new Set([NOTION_TOKEN]));

const json = (body: Json, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const CODES: Record<number, SourceErrorCode> = {
  401: 'signed_out',
  403: 'not_allowed',
  404: 'not_found',
  429: 'rate_limited',
};

async function callIn(answer: Answer, operation: string, input: JsonObject): Promise<CallOutcome> {
  const op = connector.operations.find((one) => one.key === operation);
  if (op === undefined || !notion.operations.includes(operation)) {
    throw new Error(`no ${operation}`);
  }
  let built: ReturnType<typeof op.build>;
  try {
    built = op.build({ host: NOTION_HOST, settings: {} }, input);
  } catch (error) {
    if (error instanceof ConnectorInputError) return { ok: false, code: 'refused' };
    throw error;
  }
  const url = String(built.url).slice(`https://${NOTION_HOST}`.length);
  const [path = ''] = url.split('?');
  const reply = await answer({
    method: built.method,
    url,
    path,
    query: {},
    headers: {
      authorization: `Bearer ${NOTION_TOKEN}`,
      'notion-version': '2026-12-01',
      'content-type': 'application/json',
    },
    body: String(built.body ?? ''),
  });
  if ('hang' in reply) return { ok: false, code: 'unavailable' };
  const { status } = reply;
  const body = Buffer.from(reply.body ?? '');
  if (body.length > SOURCE_LIMITS.answerBytes) return { ok: false, code: 'too_large' };
  if (status >= 400) {
    const code = CODES[status] ?? (status >= 500 ? 'unavailable' : 'refused');
    return { ok: false, code, status };
  }
  const value = op.read({ status, body, call: { path } } as unknown as Parameters<
    typeof op.read
  >[0]);
  if ('error' in value) return { ok: false, code: value.error as SourceErrorCode, status };
  return { ok: true, value };
}

interface Asked {
  /** The number of the question, from 1. */
  question: number;
  operation: string;
  input: JsonObject;
}

/** The saved list of fields, as the caller of `read` makes it. */
async function fieldsOf(answer: Answer, object = TABLE): Promise<SourceField[]> {
  const pages: Paged<SourceField>[] = [];
  let cursor: string | null = null;
  do {
    const call: SourceContext['call'] = (operation, input) => callIn(answer, operation, input);
    const ctx = { connector: 'notion', now: new Date(), call };
    const page: Outcome<Paged<SourceField>> = await notion.fields(ctx, {
      object,
      cursor,
      params: {},
    });
    if (!page.ok) throw new Error(`fields answer ${page.code}`);
    pages.push(page.value);
    cursor = page.value.cursor;
  } while (cursor !== null);
  return joinFields(pages).fields;
}

interface ReadOptions {
  object?: string;
  fields?: SourceField[];
  size?: number;
  since?: string;
  cursor?: string | null;
  /** At most so many questions; default 400. */
  most?: number;
  /** Runs after every page that was handed on. */
  after?: (question: number) => void;
  /** Stands between the source and the vendor. */
  call?: (asked: Asked, real: () => Promise<CallOutcome>) => Promise<CallOutcome>;
}

interface Got {
  /** The cells by column, of the rows by id. */
  rows: Map<string, Record<string, Cell>>;
  /** Every id in the order it came. */
  ids: string[];
  deleted: string[];
  notices: SourceNotice[];
  pages: SourcePage[];
  asked: Asked[];
  waits: number[];
  /** The code that ended the read; `null` at its end, `cut` when it was cut off by `most`. */
  end: SourceErrorCode | 'cut' | null;
  cursor: string | null;
}

/** Asks page after page, as the runner does, each from nothing but the cursor before. */
async function readAll(answer: Answer, options: ReadOptions = {}): Promise<Got> {
  const { object = TABLE, size = 100, most = 400, since } = options;
  const fields = options.fields ?? (await fieldsOf(answer, object));
  const got: Got = {
    rows: new Map(),
    ids: [],
    deleted: [],
    notices: [],
    pages: [],
    asked: [],
    waits: [],
    end: 'cut',
    cursor: options.cursor ?? null,
  };
  for (let question = 1; question <= most; question += 1) {
    let calls = 0;
    const call: SourceContext['call'] = (operation, input) => {
      calls += 1;
      if (calls > notion.pace.maxCalls) throw new Error('a question made a fifth call');
      const asked = { question, operation, input };
      got.asked.push(asked);
      const real = () => callIn(answer, operation, input);
      return options.call ? options.call(asked, real) : real();
    };
    const page = await notion.read(
      { connector: 'notion', now: new Date(), call },
      {
        object,
        fields,
        size,
        cursor: got.cursor,
        params: {},
        since: since === undefined ? null : { at: since },
      },
    );
    if (!page.ok) return { ...got, end: page.code };
    const { value } = page;
    if (value.cursor !== null && value.cursor === got.cursor) throw new Error('the same cursor');
    if ((value.notices?.length ?? 0) > SOURCE_LIMITS.pageRows) throw new Error('too many notices');
    got.pages.push(value);
    value.ids.forEach((id, i) => {
      got.ids.push(id);
      const cells = value.table.rows[i] ?? [];
      got.rows.set(
        id,
        Object.fromEntries(value.table.columns.map((column, c) => [column, cells[c] ?? null])),
      );
    });
    got.deleted.push(...(value.deleted ?? []));
    got.notices = sumNotices([...got.notices, ...(value.notices ?? [])]);
    if (value.waitMs !== undefined) got.waits.push(value.waitMs);
    got.cursor = value.cursor;
    if (got.cursor === null) return { ...got, end: null };
    options.after?.(question);
  }
  return got;
}

const sorted = (ids: Iterable<string>): string[] => [...ids].sort();
/** Every row once, and the read ended. */
function whole(got: Got, count: number): void {
  expect(got.end).toBeNull();
  expect(sorted(got.ids)).toEqual(sorted(times(count, rowId)));
}
const isQuery = (req: RecordedRequest): boolean => req.path.endsWith('/query');
const isValues = (req: RecordedRequest): boolean => req.path.includes('/properties/');
/** Whether a query is that of the group which holds this property. */
const names = (req: RecordedRequest, id: string): boolean =>
  isQuery(req) && req.url.split(/[?&]/).includes(`filter_properties=${id}`);

/** The JSON of a good answer changed. */
async function changed(
  reply: TestReply | Promise<TestReply>,
  change: (body: JsonObject) => JsonObject,
): Promise<TestReply> {
  const given = await reply;
  if ('hang' in given || given.status !== 200) return given;
  return json(change(JSON.parse(given.body as string) as JsonObject));
}
const placeOf = (cursor: string | null | undefined) =>
  JSON.parse(cursor ?? 'null') as Record<string, unknown>;

let started: StartedSource | null = null;
afterEach(async () => {
  await started?.close();
  started = null;
});
/** The source behind the runner and the real gate. */
async function start(table: FakeTable, options: NotionOptions = {}): Promise<StartedSource> {
  const databases = [{ id: table.databaseId, title: 'T' }];
  started = await startSource(notion, makeNotionFake({ tables: [table], databases, ...options }));
  return started;
}

// ---------- windows ----------

/** 60 rows: a crowded minute at the start, in the middle and at the end, and lonely ones between. */
const crowded = (columns: FakeColumn[] = []): FakeTable =>
  tableOf(
    columns,
    times(60, (n) => {
      const at = n <= 12 ? 0 : n <= 25 ? n : n <= 40 ? 26 : n <= 50 ? n : 51;
      return row(n, at, same(columns.length, n));
    }),
  );

describe('windows', () => {
  it('a read stopped after every page, its state through JSON, goes on in the next window', async () => {
    const s = await start(crowded(), { queryLimit: 20 });
    const d = await s.drive(TABLE, { cut: true });
    expect(d.end.state).toBe('done');
    expect(d.log.map(({ id }) => id)).toHaveLength(60);
    expect(sorted(d.rows.keys())).toEqual(sorted(times(60, rowId)));
    expect(d.stops).toBe(d.pages);
    const starts = s.requests
      .filter(isQuery)
      .map((req) => JSON.stringify((JSON.parse(req.body) as JsonObject).filter ?? null));
    expect(new Set(starts).size).toBeGreaterThan(3);
  });

  it.each([1, 2, 5, 12, 100])('every row comes once with pages of %s', async (size) => {
    const got = await readAll(answerOf(worldOf(crowded(), { queryLimit: 30 })), { size });
    whole(got, 60);
    // One query more than pages of rows for each new window, at most.
    expect(got.asked.length).toBeLessThanOrEqual(2 * Math.ceil(60 / size) + 60);
  });

  it('asks a bounded number of times: two for each full page of rows made one by one', async () => {
    const table = tableOf(
      [],
      times(450, (n) => row(n, n)),
    );
    const got = await readAll(answerOf(worldOf(table)));
    whole(got, 450);
    expect(got.asked.length).toBeLessThanOrEqual(6);
  });

  it('refuses a minute with more rows than one query gives, and hands on what came before', async () => {
    const got = await readAll(answerOf(worldOf(crowded(), { queryLimit: 14 })), { size: 10 });
    expect(got.end).toBe('refused');
    expect(sorted(got.ids)).toEqual(sorted(new Set(got.ids)));
    expect(got.ids).toEqual(expect.arrayContaining(times(25, rowId)));
  });

  const REASON = 'query_result_limit_reached';
  const status = (type: string, incomplete_reason?: Json): JsonObject => ({
    request_status: { type, ...(incomplete_reason !== undefined && { incomplete_reason }) },
  });
  const on = (next_cursor: Json): JsonObject => ({ has_more: true, next_cursor });
  /** The ends of TIMPVNS03, and what a first page of two rows of two minutes becomes. */
  it.each<[string, JsonObject, 'end' | 'on' | 'bad_answer']>([
    ['more, and where', on('c2'), 'on'],
    ['the end', { has_more: false, next_cursor: null }, 'end'],
    ['has_more null', { has_more: null }, 'bad_answer'],
    ['has_more a text', { has_more: 'false' }, 'bad_answer'],
    ['more, but null', on(null), 'bad_answer'],
    ['more, but empty', on(''), 'bad_answer'],
    ['more, but a number', on(5), 'bad_answer'],
    ['more, at an address', on('https://foreign.example.com'), 'bad_answer'],
    ['more, too long', on('a'.repeat(2_049)), 'bad_answer'],
    ['more, 2,048 long', on('a'.repeat(2_048)), 'on'],
    ['more, with a line break', on('a\r\nb'), 'bad_answer'],
    ['more, with a placeholder', on('{{secret:token}}'), 'bad_answer'],
    ['the end with a cursor', { next_cursor: 'c2' }, 'end'],
    ['the end with an address', { next_cursor: 'https://foreign.example.com/x' }, 'bad_answer'],
    ['the end with an object', { next_cursor: {} }, 'bad_answer'],
    ['complete', status('complete'), 'end'],
    ['no status', { request_status: null }, 'end'],
    ['incomplete with a reason', status('incomplete', REASON), 'on'],
    ['incomplete without one', status('incomplete'), 'on'],
    ['a new reason', status('incomplete', 'x'), 'on'],
    ['complete with a reason', status('complete', REASON), 'on'],
    ['complete, reason null', status('complete', null), 'end'],
    ['incomplete and more', { ...on('c2'), ...status('incomplete') }, 'on'],
    ['an unknown type', status('paused'), 'bad_answer'],
    ['an unknown type with a reason', status('x', REASON), 'bad_answer'],
    ['a status without a type', { request_status: {} }, 'bad_answer'],
    ['a status that is a text', { request_status: 'complete' }, 'bad_answer'],
    ['results null', { results: null }, 'bad_answer'],
    ['results an object', { results: {} }, 'bad_answer'],
    ['a result that is no object', { results: [1] }, 'bad_answer'],
    ['a result that is null', { results: [null] }, 'bad_answer'],
    ['another object', { object: 'page' }, 'bad_answer'],
    ['no rows', { results: [] }, 'end'],
  ])('a page that says %s', async (what, more, want) => {
    const real = answerOf(worldOf(tableOf([], [row(1, 1), row(2, 2)])));
    const fields = await fieldsOf(real);
    const answer: Answer = (req) => changed(real(req), (body) => ({ ...body, ...more }));
    const got = await readAll(answer, { fields, most: 1 });
    expect(got.end).toBe({ end: null, on: 'cut', bad_answer: 'bad_answer' }[want]);
    // The last minute is read again where more may follow.
    const rows = what === 'no rows' || want === 'bad_answer' ? 0 : want === 'on' ? 1 : 2;
    expect(got.ids).toHaveLength(rows);
    if (want === 'on') expect(placeOf(got.cursor)).toMatchObject({ w: minute(2), held: 1 });
  });

  it.each([1, 7, 30])('short pages, and none with a cursor: every row comes (%s)', async (size) => {
    const answer = answerOf(worldOf(crowded(), { shortPages: true }));
    let more = 0;
    let ends = 0;
    const heard: Answer = (req) =>
      changed(answer(req), (body) => {
        if (isQuery(req)) {
          if (body.has_more === true) more += 1;
          else ends += 1;
        }
        return body;
      });
    const got = await readAll(heard, { size });
    whole(got, 60);
    expect(got.pages.some(({ ids, cursor }) => ids.length === 0 && cursor !== null)).toBe(true);
    expect([more > 0, ends]).toEqual([true, 1]);
  });

  it.each(['trashed', 'made', 'edited'].flatMap((what) => [4, 9].map((size) => ({ what, size }))))(
    'a row $what after any page of $size: every other row comes once, that one not twice',
    async ({ what, size }) => {
      const fields = await fieldsOf(answerOf(worldOf(crowded())));
      for (let at = 1; at < 25; at += 1) {
        for (const victim of [1, 14, 33, 60]) {
          const world = worldOf(crowded(), { queryLimit: 30 });
          const got = await readAll(answerOf(world), {
            fields,
            size,
            after(question) {
              if (question !== at) return;
              if (what === 'trashed') world.deleteRow(TABLE, rowId(victim));
              else if (what === 'edited') world.editRow(TABLE, rowId(victim), {}, LATER);
              // Made in the last minute, where rows were read already.
              else world.createRow(TABLE, row(victim + 100, 51));
            },
          });
          expect(got.end).toBeNull();
          expect(new Set(got.ids).size).toBe(got.ids.length);
          const others = got.ids.filter((id) => id !== rowId(victim) && id !== rowId(victim + 100));
          const missing = 60 - others.length - (got.rows.has(rowId(victim)) ? 1 : 0);
          expect(missing).toBe(what === 'trashed' && !got.rows.has(rowId(victim)) ? 1 : 0);
        }
      }
    },
  );

  it('counts rows that were held back and never came', async () => {
    const world = worldOf(tableOf([], [row(1, 1), row(2, 2), row(3, 3)]));
    const got = await readAll(answerOf(world), {
      size: 2,
      after: (question) => question === 1 && world.deleteRow(TABLE, rowId(2)),
    });
    expect(got.ids).toEqual([rowId(1), rowId(3)]);
    expect(got.notices).toEqual([{ code: 'rows_gone', object: TABLE, count: 1 }]);
  });

  it('takes no cursor but its own, and asks nothing with another', async () => {
    const answer = answerOf(worldOf(crowded()));
    const fields = await fieldsOf(answer);
    const good = { w: minute(1), t: minute(1), c: ['abc'], held: 0 };
    const w = { w: minute(1), t: null, c: null, held: 2 };
    for (const place of [good, w, { ...w, c: ['abc'] }, { ...w, most: 5, good: 9, tries: 2 }]) {
      const got = await readAll(answer, { fields, cursor: JSON.stringify(place), most: 1 });
      expect(got.asked).toHaveLength(1);
    }
    const others: unknown[] = [
      null,
      [],
      {},
      { ...good, more: 1 },
      { ...good, c: null },
      { ...good, c: [] },
      { ...good, c: ['abc', 'def'] },
      { ...good, c: ['a b'] },
      { ...good, c: ['https://foreign.example.com'] },
      { ...good, c: 'abc' },
      { ...good, t: minute(0) },
      { ...good, w: '2026-03-02' },
      { ...good, w: '2026-03-02T08:01:30.000Z' },
      { ...good, w: '2026-02-30T08:01:00.000Z' },
      { ...good, held: -1 },
      { ...w, held: 1.5 },
      { ...w, most: 0 },
      { ...w, most: 101 },
      { ...w, good: 10 },
      { ...w, tries: 3 },
      { ...w, differ: 10 },
    ];
    const texts = ['', 'abc', '{', `${JSON.stringify(w)}${' '.repeat(8_000)}`];
    for (const cursor of [...others.map((one) => JSON.stringify(one)), ...texts]) {
      const got = await readAll(answer, { fields, cursor, most: 1 });
      expect([cursor.slice(0, 99), got.end, got.asked]).toEqual([
        cursor.slice(0, 99),
        'cursor_expired',
        [],
      ]);
    }
  });

  it.each([
    [
      'the cursor just used',
      (body: JsonObject, sent: JsonObject) => {
        return sent.start_cursor === undefined
          ? body
          : { ...body, has_more: true, next_cursor: sent.start_cursor };
      },
    ],
    [
      'one row twice',
      (body: JsonObject) => {
        const [first] = body.results as Json[];
        return { ...body, results: [first as Json, first as Json] };
      },
    ],
  ])('%s is a bad answer', async (_what, change) => {
    const answer = answerOf(worldOf(crowded()));
    const fields = await fieldsOf(answer);
    const got = await readAll(
      (req) => changed(answer(req), (body) => change(body, JSON.parse(req.body) as JsonObject)),
      { fields, size: 5 },
    );
    expect(got.end).toBe('bad_answer');
  });

  it('rows of another kind are counted, trashed ones named, and a row without values refused', async () => {
    const table = tableOf(
      [],
      times(3, (n) => row(n, 1)),
    );
    const among = await readAll(answerOf(worldOf(table, { sourceAmongRows: true })));
    whole(among, 3);
    expect(among.notices).toEqual([{ code: 'not_a_row', object: TABLE, count: 1 }]);
    const trashed = await readAll(answerOf(worldOf(table, { trashedRow: rowId(2) })));
    expect([trashed.deleted, sorted(trashed.ids)]).toEqual([
      [rowId(2)],
      sorted([rowId(1), rowId(3)]),
    ]);
    const bare = await readAll(answerOf(worldOf(table, { bareRow: rowId(2) })));
    expect([bare.end, bare.ids]).toEqual(['bad_answer', []]);
    const partial = worldOf(table);
    const fields = await fieldsOf(answerOf(partial));
    partial.set({ partialResults: true });
    expect((await readAll(answerOf(partial), { fields })).end).toBe('bad_answer');
  });
});

// ---------- changes ----------

describe('changes', () => {
  it('the queries of a read over windows differ in cursor, size and start only', async () => {
    const table = crowded();
    const rows = table.rows.map((one) => ({ ...one, edited: LATER }));
    const world = worldOf({ ...table, rows }, { queryLimit: 25 });
    const bodies: JsonObject[] = [];
    const answer: Answer = (req) => {
      if (isQuery(req)) bodies.push(JSON.parse(req.body) as JsonObject);
      return answerOf(world)(req);
    };
    const got = await readAll(answer, { size: 10, since: '2026-05-05T05:05:44.123Z' });
    whole(got, 60);
    const edited = { timestamp: 'last_edited_time', last_edited_time: { on_or_after: LATER } };
    const starts = new Set<string>();
    for (const { start_cursor: _c, page_size: _s, filter, ...rest } of bodies) {
      expect(rest).toEqual({
        sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        archive_status: 'all',
        result_type: 'page',
      });
      const [first, second, ...others] = (filter as { and: JsonObject[] }).and;
      expect([first, others]).toEqual([edited, []]);
      const { on_or_after: start } = (second?.created_time ?? {}) as JsonObject;
      if (second !== undefined) {
        expect(second).toEqual({
          timestamp: 'created_time',
          created_time: { on_or_after: start as Json },
        });
      }
      starts.add(String(start));
    }
    expect(starts.size).toBeGreaterThan(3);
  });

  it.each(['00.000', '30.500', '59.999'])('a time at :%s asks from its minute', async (seconds) => {
    const table = tableOf(
      [],
      [
        { ...row(1, 1), edited: '2026-05-05T05:04:00.000Z' },
        { ...row(2, 2), edited: LATER },
        { ...row(3, 3), edited: '2026-05-05T05:06:00.000Z' },
      ],
    );
    const since = `2026-05-05T05:05:${seconds}Z`;
    const got = await readAll(answerOf(worldOf(table)), { since });
    expect([got.end, got.ids]).toEqual([null, [rowId(2), rowId(3)]]);
    expect(got.asked.map(({ input }) => input.edited_from)).toEqual([LATER]);
  });

  it('a time that is none is refused without a request', async () => {
    const got = await readAll(answerOf(worldOf(crowded())), { since: 'yesterday' });
    expect([got.end, got.asked]).toEqual(['refused', []]);
  });
});

// ---------- wide tables ----------

const WIDE_OPTIONS = { tables: [wideTable()], databases: [WIDE_DATABASE] };
/** Each row with one number in all its columns: a row of two states would show two. */
function oneState(got: Got): void {
  for (const [id, cells] of got.rows) {
    const values = Object.entries(cells).flatMap(([name, cell]) =>
      /^C\d/.test(name) ? [cell] : [],
    );
    expect([id, new Set(values).size]).toEqual([id, 1]);
  }
}
/** Gives the queries of the last group another size, before the vendor sees them. */
const resized =
  (answer: Answer, id: string, size: (asked: number) => number): Answer =>
  (req) => {
    if (!names(req, id)) return answer(req);
    const body = JSON.parse(req.body) as JsonObject;
    return answer({
      ...req,
      body: JSON.stringify({ ...body, page_size: size(body.page_size as number) }),
    });
  };

describe('wide tables', () => {
  it.each([
    [100, 1, 100],
    [101, 2, 101],
    [200, 2, 200],
    [300, 3, 300],
    // The rest is told by the list of columns (`too_many_columns`).
    [500, 3, 300],
  ])('%s properties are asked in %s queries', async (count, groups, read) => {
    const columns = times(count - 1, (n) => number(`C${n}`, `p${n}`));
    const rows = times(5, (n) => row(n, n, same(count - 1, n)));
    const got = await readAll(answerOf(worldOf(tableOf(columns, rows))), { size: 3 });
    whole(got, 5);
    oneState(got);
    const first = got.asked.filter(({ question }) => question === 1);
    expect(first).toHaveLength(groups);
    const asked = first.flatMap(({ input }) => String(input.properties).split(','));
    expect([asked.length, new Set(asked).size]).toEqual([read, read]);
    expect(Object.keys(got.rows.get(rowId(1)) ?? {})).toHaveLength(5 + read);
    expect(got.rows.get(rowId(4))?.[`C${read - 1}`]).toBe('4');
    expect(got.notices).toEqual([]);
  });

  it('asks the groups in the order of the fields, relations last, so none is left over', async () => {
    // First-fit: with the relation where the vendor lists it, other ids would share its group.
    const relation: FakeColumn = {
      name: 'Link',
      id: 'l'.repeat(190),
      type: 'relation',
      config: { data_source_id: TABLE },
    };
    const table = tableOf([relation, ...longColumns(78)], [row(1, 1, same(78, 1))]);
    const answer = answerOf(worldOf(table));
    const fields = await fieldsOf(answer);
    const got = await readAll(answer, { fields });
    whole(got, 1);
    const asked = got.asked.flatMap(({ input }) => String(input.properties).split(','));
    expect(sorted(asked)).toEqual(sorted(fields.slice(5).map((field) => field.key)));
  });

  it('refuses more ids than three queries take, and fields that are not ours, without a request', async () => {
    const answer = answerOf(worldOf(crowded()));
    const fields = await fieldsOf(answer);
    const [own, , , , , title] = fields as [SourceField, ...SourceField[]];
    const field = (key: string): SourceField => ({ ...(title as SourceField), key, column: key });
    const many = times(100, (n) => field(longId(n)));
    expect(groupsOf(many.map(({ key }) => key)).left.length).toBeGreaterThan(0);
    for (const given of [many, [], [own], [...fields, field('a b')], [...fields, field('x:y')]]) {
      const got = await readAll(answer, { fields: given });
      expect([got.end, got.asked]).toEqual(['refused', []]);
    }
    for (const object of ['', 'x', '../users', `${TABLE}/query`]) {
      const got = await readAll(answer, { fields, object });
      expect([got.end, got.asked]).toEqual(['not_found', []]);
    }
  });

  it('three groups with cursors of 2,048 characters, stopped and resumed through JSON', async () => {
    const table = tableOf(
      longColumns(70),
      times(12, (n) => row(n, 1, same(70, n))),
    );
    const s = await start(table, { longCursors: true, queryLimit: 10_000 });
    const fields = await s.fields(TABLE);
    let state: Awaited<ReturnType<StartedSource['part']>>['state'] = null;
    const ids: string[] = [];
    for (let stop = 0; stop < 9 && state?.done !== true; stop += 1) {
      const first = { cursor: null, done: false, mark: null, notBefore: null, size: 5 };
      const counts = { rows: 0, bytes: 0, cutCells: 0, emptyPages: 0, refusals: null };
      const part = await s.part(TABLE, 1, { fields, state: state ?? { ...first, ...counts } });
      ids.push(...part.log.map(({ id }) => id));
      state = JSON.parse(JSON.stringify(part.state));
      if (state?.cursor) {
        const { c } = placeOf(state.cursor);
        expect((c as string[]).map((one) => one.length)).toEqual([2_048, 2_048, 2_048]);
        expect(state.cursor.length).toBeLessThanOrEqual(8_000);
      }
    }
    expect(state?.done).toBe(true);
    expect(sorted(ids)).toEqual(sorted(times(12, rowId)));
  });

  const MINUTES = {
    'of different minutes': (n: number) => n,
    'of one minute': () => 1,
    'of a few minutes': (n: number) => Math.ceil(n / 45),
  };
  it.each(['of different minutes', 'of one minute', 'of a few minutes'] as const)(
    '300 still rows %s, of which the second group never gives more than 20, are whole',
    async (what) => {
      const at = MINUTES[what];
      const rows = times(300, (n) => row(n, at(n), same(WIDTH, n)));
      const world = worldOf(tableOf(longColumns(WIDTH), rows));
      const few = (size: number) => Math.min(20, Math.max(1, Math.floor(size * 0.6)));
      const got = await readAll(resized(answerOf(world), SECOND, few));
      whole(got, 300);
      oneState(got);
      expect(got.waits).toEqual([]);
    },
  );

  it('a row without an id, a time or a time of change, in either group, is a bad answer at once', async () => {
    const world = worldOf(wideTable(), WIDE_OPTIONS);
    const fields = await fieldsOf(answerOf(world), WIDE);
    for (const [at, id] of ['w1', 'w129'].entries()) {
      for (const change of [
        { id: null },
        { id: '\u0000' },
        { created_time: '2026-03-02' },
        { last_edited_time: null },
      ]) {
        const answer: Answer = (req) =>
          changed(answerOf(world)(req), (body) => {
            const [first, ...others] = body.results as JsonObject[];
            return names(req, id)
              ? { ...body, results: [{ ...first, ...change } as unknown as JsonObject, ...others] }
              : body;
          });
        const got = await readAll(answer, { object: WIDE, fields });
        expect([got.end, got.pages, got.asked.length]).toEqual(['bad_answer', [], at + 1]);
      }
    }
  });

  it.each(
    ['trashed', 'made', 'edited'].flatMap((what) =>
      [2, 20, 30, 58].map((victim) => ({ what, victim })),
    ),
  )(
    'row $victim $what between any two calls never gives half a row, and loses no other',
    async ({ what, victim }) => {
      const table = crowded(longColumns(WIDTH));
      const fields = await fieldsOf(answerOf(worldOf(table)));
      for (let at = 1; at <= 24; at += 1) {
        const world = worldOf(table, { queryLimit: 40 });
        let queries = 0;
        const answer: Answer = (req) => {
          queries += 1;
          if (queries === at) {
            if (what === 'trashed') world.deleteRow(TABLE, rowId(victim));
            else if (what === 'edited')
              world.editRow(TABLE, rowId(victim), same(WIDTH, 999), LATER);
            else world.createRow(TABLE, row(victim + 100, victim === 2 ? 0 : 51, same(WIDTH, 7)));
          }
          return answerOf(world)(req);
        };
        const got = await readAll(answer, { fields, size: 17 });
        expect(got.end).toBeNull();
        expect(new Set(got.ids).size).toBe(got.ids.length);
        oneState(got);
        const lost = times(60, rowId).filter((id) => !got.rows.has(id));
        expect(lost.filter((id) => what !== 'trashed' || id !== rowId(victim))).toEqual([]);
      }
    },
  );

  it('ties in another order for every group end the read as refused within 10 questions', async () => {
    const rows = times(12, (n) => row(n, 1, same(WIDTH, n)));
    const got = await readAll(
      answerOf(worldOf(tableOf(longColumns(WIDTH), rows), { tiesByProperties: true })),
    );
    expect([got.end, got.ids, got.waits]).toEqual(['refused', [], []]);
    expect(got.asked.at(-1)?.question).toBeLessThanOrEqual(10);

    // Behind rows that could be read, ten questions at the place where it can go no further.
    const wide = worldOf(wideTable(), { ...WIDE_OPTIONS, tiesByProperties: true });
    const more = await readAll(answerOf(wide), { object: WIDE });
    expect([more.end, more.ids]).toEqual([
      'refused',
      [1, 2, 3, 4].map(wideRow).slice(0, more.ids.length),
    ]);
    const still = more.pages.filter(({ ids }) => ids.length === 0);
    expect(still.length).toBeLessThan(10);
  });

  it.each<[string, string, JsonObject]>([
    ['the first ends', 'title', { has_more: false, next_cursor: null }],
    ['the second ends', SECOND, { has_more: false, next_cursor: null }],
    ['the first says it is whole', 'title', { request_status: { type: 'complete' } }],
    ['the second says it is whole', SECOND, { request_status: { type: 'complete' } }],
  ])('groups with the same rows of which only %s: no row is lost', async (_what, id, more) => {
    const ends = 'has_more' in more;
    // With all rows in one minute the cursors are followed; else the query is cut at 14 rows.
    const rows = times(20, (n) => row(n, ends ? 1 : Math.ceil(n / 3), same(WIDTH, n)));
    const table = tableOf(longColumns(WIDTH), rows);
    const real = answerOf(worldOf(table, { queryLimit: ends ? 10_000 : 14 }));
    const size = ends ? 8 : 100;
    let said = false;
    const answer: Answer = (req) =>
      changed(real(req), (body) => {
        if (said || !names(req, id)) return body;
        said = true;
        return { ...body, ...more };
      });
    const got = await readAll(answer, { size });
    expect(said).toBe(true);
    whole(got, 20);
    oneState(got);
  });

  it('pages that agree again set the count of those that differed back', async () => {
    const answer = answerOf(worldOf(crowded(longColumns(WIDTH))));
    const fields = await fieldsOf(answer);
    const cursor = JSON.stringify({ w: minute(26), t: null, c: null, held: 0, differ: 9 });
    const got = await readAll(answer, { fields, cursor, size: 10, most: 1 });
    expect(got.ids).toHaveLength(10);
    expect(placeOf(got.cursor)).not.toHaveProperty('differ');
    const edited: Answer = (req) =>
      changed(answer(req), (body) => {
        const [first, ...others] = body.results as JsonObject[];
        const moved = { ...first, last_edited_time: LATER };
        return names(req, SECOND) ? { ...body, results: [moved, ...others] } : body;
      });
    expect((await readAll(edited, { fields, cursor, size: 10, most: 1 })).end).toBe('refused');
  });

  it('reads the wide table of the made-up Notion, its cells and its changes', async () => {
    const world = worldOf(wideTable(), WIDE_OPTIONS);
    const got = await readAll(answerOf(world), { object: WIDE, size: 7 });
    expect(sorted(got.ids)).toEqual(sorted(times(20, wideRow)));
    expect(got.rows.get(wideRow(1))).toMatchObject(wideTable().rows[0]?.cells ?? {});
    const since = await readAll(answerOf(world), { object: WIDE, since: wideTable().since.at });
    expect(since.ids).toEqual(wideTable().since.ids);
  });
});

// ---------- cut values ----------

const links = (count: number): JsonObject[] => times(count, (n) => ({ id: notionId(`l/${n}`) }));
const people = (count: number): JsonObject[] =>
  times(count, (n) => ({ object: 'user', id: notionId(`p/${n}`) }));
const cellOfIds = (list: readonly JsonObject[]): string => list.map(({ id }) => id).join('|');
const CREW: FakeColumn = { name: 'Crew', id: 'crw', type: 'people' };
const LINKS: FakeColumn = {
  name: 'Links',
  id: 'lnk',
  type: 'relation',
  config: { data_source_id: TABLE },
};
const SUM: FakeColumn = {
  name: 'Sum',
  id: 'sum',
  type: 'rollup',
  config: { function: 'show_original', relation_property_id: 'lnk' },
};
const cut = (column: string, count = 1): SourceNotice => ({
  code: column === 'Links' ? 'values_cut' : 'may_be_cut',
  object: TABLE,
  column,
  count,
});
const valuesAsked = (got: Got) =>
  got.asked.filter(({ operation }) => operation === 'import_values');

describe('cut values', () => {
  /** Three unsure cuts, and after them in time two sure ones. */
  const five = tableOf(
    [CREW, LINKS],
    [
      ...times(3, (n) => row(n, n, { Crew: people(27) })),
      ...times(2, (n) => row(n + 3, n + 3, { Links: links(30) })),
    ],
  );

  it('fills the sure cuts first, though their rows come later, then by row', async () => {
    const got = await readAll(answerOf(worldOf(five)));
    whole(got, 5);
    expect(valuesAsked(got).map(({ input }) => [input.page, input.property])).toEqual([
      [rowId(4), 'lnk'],
      [rowId(5), 'lnk'],
      [rowId(1), 'crw'],
    ]);
    expect(got.rows.get(rowId(5))?.Links).toBe(cellOfIds(links(30)));
    expect(got.rows.get(rowId(1))?.Crew).toBe(cellOfIds(people(27)));
    expect(got.rows.get(rowId(2))?.Crew).toBe(cellOfIds(people(25)));
    expect(got.notices).toEqual([cut('Crew', 2)]);
  });

  it('by column within a row, and rows held back cost nothing', async () => {
    const both = { Crew: people(27), Links: links(30) };
    const table = tableOf(
      [CREW, { ...CREW, name: 'Guard', id: 'grd' }],
      [
        row(1, 1, { Crew: people(27), Guard: people(28) }),
        row(2, 2, { Crew: people(29) }),
        row(3, 3),
      ],
    );
    const got = await readAll(answerOf(worldOf(table)), { size: 2, most: 1 });
    expect(got.ids).toEqual([rowId(1)]);
    expect(valuesAsked(got).map(({ input }) => input.property)).toEqual(['crw', 'grd']);
    expect(got.notices).toEqual([]);
    const wide = tableOf(
      [CREW, LINKS, ...longColumns(60)],
      [row(1, 1, { ...both, ...same(60, 1) })],
    );
    const one = await readAll(answerOf(worldOf(wide)));
    expect(valuesAsked(one)).toHaveLength(1);
    expect(one.notices).toEqual([cut('Crew')]);
  });

  it('follows a long list while calls are left, and leaves the gap of one that is longer', async () => {
    const of = (count: number) =>
      readAll(answerOf(worldOf(tableOf([LINKS], [row(1, 1, { Links: links(count) })]))));
    const fits = await of(290);
    expect([fits.asked.length, fits.notices]).toEqual([4, []]);
    expect(fits.rows.get(rowId(1))?.Links).toBe(cellOfIds(links(290)));
    const longer = await of(301);
    expect([longer.asked.length, longer.notices]).toEqual([4, [cut('Links')]]);
    expect(longer.rows.get(rowId(1))?.Links).toBe(cellOfIds(links(25)));
  });

  const one = tableOf([LINKS], [row(1, 1, { Links: links(130) }), row(2, 2)]);
  const failing = (status: number, when: (req: RecordedRequest) => boolean): Answer => {
    const real = answerOf(worldOf(one));
    return (req) => (isValues(req) && when(req) ? json({ object: 'error' }, status) : real(req));
  };

  it('a value that always answers 504 costs one gap and two waits, not the table', async () => {
    const real = answerOf(worldOf(five));
    const answer: Answer = (req) =>
      isValues(req) && req.path.includes(rowId(4)) ? json({}, 504) : real(req);
    const got = await readAll(answer);
    whole(got, 5);
    expect(got.waits).toEqual([30_000, 30_000]);
    expect(got.pages.map(({ ids }) => ids.length)).toEqual([0, 0, 5]);
    expect(got.rows.get(rowId(5))?.Links).toBe(cellOfIds(links(30)));
    expect(got.rows.get(rowId(4))?.Links).toBe(cellOfIds(links(25)));
    expect(got.notices).toEqual([cut('Crew', 2), cut('Links')]);
  });

  it('a 400 on page 2 of a list costs one gap', async () => {
    const got = await readAll(failing(400, (req) => req.url.includes('start_cursor')));
    whole(got, 2);
    expect([got.notices, got.waits, valuesAsked(got).length]).toEqual([[cut('Links')], [], 2]);
  });

  it.each([
    ['an empty list', () => []],
    ['the same 25', (items: Json[]) => items.slice(0, 25)],
    ['fewer', (items: Json[]) => items.slice(0, 3)],
  ])('25 shown and %s back leaves the gap', async (_what, take) => {
    const real = answerOf(worldOf(one));
    const got = await readAll((req) =>
      changed(real(req), (body) =>
        isValues(req)
          ? { ...body, results: take(body.results as Json[]), has_more: false, next_cursor: null }
          : body,
      ),
    );
    whole(got, 2);
    expect(got.rows.get(rowId(1))?.Links).toBe(cellOfIds(links(25)));
    expect(got.notices).toEqual([cut('Links')]);
  });

  it('25 people of which the list gives the same 25 are all', async () => {
    const table = tableOf([CREW], [row(1, 1, { Crew: people(25) })]);
    const got = await readAll(answerOf(worldOf(table)));
    expect([got.notices, got.rows.get(rowId(1))?.Crew]).toEqual([[], cellOfIds(people(25))]);
  });

  /** All 130 links as the list gives them: only what stands beside them says that they are not it. */
  const ITEMS: Json = links(130).map((relation) => ({ type: 'relation', relation }));
  it.each<[string, JsonObject]>([
    ['empty', { rows: ITEMS, next: null, capped: false, empty: true }],
    ['capped', { rows: ITEMS, next: null, capped: true, item: null, rollup: null }],
    [
      'one value',
      { rows: ITEMS, next: null, capped: false, item: { type: 'relation' }, rollup: null },
    ],
    ['of a rollup', { rows: ITEMS, next: null, capped: false, item: null, rollup: 'array' }],
  ])('a good answer that is %s leaves the gap', async (_what, value) => {
    const got = await readAll(answerOf(worldOf(one)), {
      call: async ({ operation }, real) =>
        operation === 'import_values' ? { ok: true, value } : real(),
    });
    whole(got, 2);
    expect([got.notices, got.waits]).toEqual([[cut('Links')], []]);
  });

  it('a column whose every value answers 504 waits once, not on every page', async () => {
    const table = tableOf(
      [CREW, LINKS],
      times(30, (n) => row(n, n, { Links: links(30), ...(n % 5 === 0 && { Crew: people(27) }) })),
    );
    const real = answerOf(worldOf(table));
    const answer: Answer = (req) => (req.path.endsWith('/lnk') ? json({}, 504) : real(req));
    const got = await readAll(answer, { size: 4 });
    whole(got, 30);
    expect(got.waits).toEqual([30_000, 30_000]);
    expect(got.notices).toContainEqual(cut('Links', 30));

    // A value that comes, and none that does not: the next that cannot be had is waited for again.
    let lost = 0;
    const once: Answer = (req) => {
      if (!isValues(req) || !(req.path.includes(rowId(3)) || req.path.includes(rowId(21)))) {
        return real(req);
      }
      lost += 1;
      return json({}, 504);
    };
    const again = await readAll(once, { size: 2 });
    whole(again, 30);
    expect([again.waits.length, lost]).toEqual([4, 6]);
  });

  const rolled = tableOf(
    [LINKS, SUM],
    [
      {
        ...row(1, 1, {
          Sum: { type: 'array', array: times(25, (n) => ({ type: 'number', number: n })) },
        }),
        items: { Sum: times(27, (n) => ({ type: 'number', number: n })) },
      },
    ],
  );
  it.each([
    ['array', 27],
    ['incomplete', 25],
    ['unsupported', 25],
    ['number', 25],
    ['date', 25],
    ['new_one', 25],
  ])('the items of a rollup that says %s: %s values', async (type, count) => {
    const real = answerOf(worldOf(rolled));
    const got = await readAll((req) =>
      changed(real(req), (body) => {
        const item = body.property_item as JsonObject;
        return isValues(req)
          ? { ...body, property_item: { ...item, rollup: { type, [type]: null } } }
          : body;
      }),
    );
    whole(got, 1);
    expect(got.rows.get(rowId(1))?.Sum).toBe(times(count, String).join('|'));
    expect(got.notices).toEqual(count === 27 ? [] : [cut('Sum')]);
  });

  it.each<[SourceErrorCode, number | undefined, 'refuses' | 'waits' | 'leaves the gap']>([
    ['signed_out', 401, 'refuses'],
    ['connection_off', undefined, 'refuses'],
    ['rate_limited', 429, 'refuses'],
    ['unavailable', 504, 'waits'],
    ['unavailable', undefined, 'waits'],
    ['refused', 409, 'waits'],
    ['not_allowed', 403, 'leaves the gap'],
    ['not_found', 404, 'leaves the gap'],
    ['refused', 400, 'leaves the gap'],
    ['bad_answer', 200, 'leaves the gap'],
    ['too_large', undefined, 'leaves the gap'],
    ['cursor_expired', undefined, 'leaves the gap'],
    ['quota_spent', undefined, 'leaves the gap'],
  ])('%s (%s) on the second call %s', async (code, status, what) => {
    const got = await readAll(answerOf(worldOf(one)), {
      most: 1,
      call: async ({ operation }, real) =>
        operation === 'import_values'
          ? { ok: false, code, ...(status !== undefined && { status }) }
          : real(),
    });
    if (what === 'refuses') expect([got.end, got.pages]).toEqual([code, []]);
    else if (what === 'waits') {
      expect([got.end, got.ids, got.waits]).toEqual(['cut', [], [30_000]]);
      expect(placeOf(got.cursor)).toEqual({ w: null, t: null, c: null, held: 0, tries: 1 });
    } else {
      whole(got, 2);
      expect([got.waits, got.notices]).toEqual([[], [cut('Links')]]);
    }
  });

  it('a page asked again for a cut value keeps the size a 503 taught it', async () => {
    const real = answerOf(worldOf(one));
    let queries = 0;
    const answer: Answer = (req) => {
      if (isValues(req)) return json({}, 504);
      queries += Number(isQuery(req));
      return isQuery(req) && queries === 1 ? json({}, 503) : real(req);
    };
    const got = await readAll(answer, { most: 1 });
    expect(got.waits).toEqual([30_000]);
    expect(placeOf(got.cursor)).toMatchObject({ most: 50, tries: 1 });
  });

  it('a page kept for a cut value sets the count of groups that differed back', async () => {
    const table = tableOf(
      [LINKS, ...longColumns(WIDTH)],
      [row(1, 1, { Links: links(30), ...same(WIDTH, 1) })],
    );
    const real = answerOf(worldOf(table));
    const answer: Answer = (req) => (isValues(req) ? json({}, 504) : real(req));
    const cursor = JSON.stringify({ w: null, t: null, c: null, held: 0, differ: 9 });
    const got = await readAll(answer, { fields: await fieldsOf(real), cursor, most: 1 });
    expect([got.ids, got.waits]).toEqual([[], [30_000]]);
    expect(placeOf(got.cursor)).toEqual({ w: null, t: null, c: null, held: 0, tries: 1 });
  });

  it('a list that grows shorter between two of its pages leaves the gap', async () => {
    const world = worldOf(one);
    const got = await readAll((req) => {
      if (isValues(req) && req.url.includes('start_cursor')) {
        world.editRow(TABLE, rowId(1), { Links: links(40) }, LATER);
      }
      return answerOf(world)(req);
    });
    whole(got, 2);
    expect(valuesAsked(got)).toHaveLength(2);
    expect(got.rows.get(rowId(1))?.Links).toBe(cellOfIds(links(25)));
    expect(got.notices).toEqual([cut('Links')]);
  });

  it('a row whose id is no UUID keeps its gap, and nothing is asked for it', async () => {
    const real = answerOf(worldOf(one));
    const got = await readAll((req) =>
      changed(real(req), (body) =>
        isQuery(req)
          ? {
              ...body,
              results: (body.results as JsonObject[]).map((r, i) => ({
                ...r,
                id: `../users/${i}`,
              })),
            }
          : body,
      ),
    );
    expect([got.ids, got.asked.length]).toEqual([['../users/0', '../users/1'], 1]);
    expect(got.notices).toEqual([cut('Links')]);
  });
});

// ---------- missing columns ----------

const lacks = (column: string, count: number): SourceNotice => ({
  code: 'column_missing',
  object: TABLE,
  column,
  count,
});
/** The rows of a query without the values `drop` names. */
const without =
  (answer: Answer, drop: (id: string, at: number) => boolean): Answer =>
  (req) =>
    changed(answer(req), (body) => {
      if (!isQuery(req)) return body;
      const results = (body.results as JsonObject[]).map((one, at) => ({
        ...one,
        properties: Object.fromEntries(
          Object.entries(one.properties as JsonObject).filter(
            ([, value]) => !drop(String((value as JsonObject).id), at),
          ),
        ),
      }));
      return { ...body, results };
    });

describe('missing columns', () => {
  const DUE: FakeColumn = { name: 'Due', id: 'due', type: 'date', config: {} };
  const EURO: FakeColumn = { ...number('Euro', 'eur'), config: { format: 'euro' } };
  const NOTE: FakeColumn = { name: 'Note', id: 'nte', type: 'rich_text' };

  it('a missing date with its end and a missing number of euros give two notices each', async () => {
    const real = answerOf(
      worldOf(
        tableOf(
          [DUE, EURO, NOTE],
          times(3, (n) => row(n, n)),
        ),
      ),
    );
    const got = await readAll(without(real, (id) => id === 'due' || id === 'eur'));
    whole(got, 3);
    expect(got.notices).toEqual([
      lacks('Due', 3),
      lacks('Due (end)', 3),
      lacks('Euro', 3),
      lacks('Euro (currency)', 3),
    ]);
  });

  it('a column that is missing in some rows only is counted for those', async () => {
    const real = answerOf(
      worldOf(
        tableOf(
          [DUE, NOTE],
          times(5, (n) => row(n, n)),
        ),
      ),
    );
    const got = await readAll(without(real, (id, at) => id === 'nte' && at % 2 === 1));
    whole(got, 5);
    expect(got.notices).toEqual([lacks('Note', 2)]);
  });

  it('only the title left of two columns is a notice, of four a bad answer', async () => {
    const rest = [NOTE, DUE, EURO];
    for (const count of [1, 2, 3]) {
      const table = tableOf(rest.slice(0, count), [row(1, 1)]);
      const got = await readAll(without(answerOf(worldOf(table)), (id) => id !== 'title'));
      if (count === 3) expect([got.end, got.pages]).toEqual(['bad_answer', []]);
      else {
        whole(got, 1);
        expect(got.notices[0]).toEqual(lacks('Note', 1));
      }
      // And when not even the title came.
      const none = await readAll(without(answerOf(worldOf(table)), () => true));
      expect(none.end).toBe(count === 3 ? 'bad_answer' : null);
    }
  });

  it('knows the title of a synced table by its type, and counts no column nobody asked for', async () => {
    const title: FakeColumn = { name: 'Key', id: 'k%3Aey', type: 'title' };
    const synced = (columns: FakeColumn[]): FakeTable => ({
      ...tableOf([], [{ id: rowId(1), created: minute(1), values: { Key: richText('One') } }]),
      columns: [title, ...columns],
      external: true,
    });
    const good = await readAll(answerOf(worldOf(synced([NOTE, DUE, EURO]))));
    whole(good, 1);
    expect([good.rows.get(rowId(1))?.Key, good.notices]).toEqual(['One', []]);
    // Its address elsewhere is on every page, and is no sign that the question was heard.
    const only = (table: FakeTable) =>
      readAll(
        without(answerOf(worldOf(table)), (id) => ['nte', 'due', 'eur', 'title'].includes(id)),
      );
    expect((await only(synced([NOTE, DUE, EURO]))).end).toBe('bad_answer');
    expect((await only(synced([NOTE, DUE]))).notices).toHaveLength(3);
    // A property with the id `title` that is no title is a column like any other.
    const named = synced([NOTE, DUE, { ...number('Rank', 'title'), config: {} }]);
    expect((await only(named)).end).toBe('bad_answer');
  });

  it('a column deleted during the read: a notice, or refused as the vendor refuses it', async () => {
    const table = tableOf(
      [NOTE, DUE],
      times(6, (n) => row(n, n)),
    );
    for (const deletedNamed of ['left_out', 'refused'] as const) {
      const world = worldOf(table, { deletedNamed });
      const after = (question: number) => question === 1 && world.deleteColumn(TABLE, 'Note');
      const got = await readAll(answerOf(world), { size: 3, after });
      if (deletedNamed === 'refused') expect([got.end, got.ids.length]).toEqual(['refused', 2]);
      else {
        whole(got, 6);
        expect(got.notices).toEqual([lacks('Note', 4)]);
      }
    }
  });

  it('290 columns with four kinds of notice each: the page is taken and the sums are right', async () => {
    const columns = times(290, (n): FakeColumn => ({ name: `P${n}`, id: `p${n}`, type: 'people' }));
    const group = { object: 'group', id: notionId('group') };
    const answer: Answer = (req) => {
      if (isValues(req)) return json({}, 404);
      if (!isQuery(req)) return answerOf(worldOf(tableOf(columns, [])))(req);
      const ids = [...req.url.matchAll(/filter_properties=([^&]+)/g)].map(([, id]) => String(id));
      const valueIn = (id: string, n: number): JsonObject => {
        if (id === 'title') return { id, type: 'title', title: richText('x') as Json };
        if (n === 1) return { id, type: 'gizmo', gizmo: 5 };
        return { id, type: 'people', people: [...people(24), group] };
      };
      return json({
        object: 'list',
        has_more: false,
        next_cursor: null,
        results: times(3, (n) => ({
          object: 'page',
          id: rowId(n),
          created_time: minute(n),
          last_edited_time: minute(n),
          in_trash: false,
          is_archived: false,
          url: null,
          properties: Object.fromEntries(
            ids.filter((id) => n !== 3 || id === 'title').map((id) => [id, valueIn(id, n)]),
          ),
        })) as Json,
      });
    };
    const got = await readAll(answer);
    whole(got, 3);
    expect(got.notices.length).toBeLessThanOrEqual(1_000);
    const sums = new Map<string, number>();
    for (const { code, count, object } of got.notices) {
      expect(object).toBe(TABLE);
      sums.set(code, (sums.get(code) ?? 0) + count);
    }
    expect(Object.fromEntries(sums)).toEqual({
      column_missing: 290,
      value_not_read: 290,
      may_be_cut: 290,
      person_is_group: 290,
    });
    // One kind lost its columns, the others kept them.
    expect(got.notices.filter(({ column }) => column === undefined)).toHaveLength(1);
  });
});

// ---------- empty answers ----------

describe('empty answers', () => {
  const EMPTY: TestReply = { status: 204, body: '' };

  it('an empty 204 is no rows at the first question, and a bad answer behind a cursor', async () => {
    const real = answerOf(worldOf(crowded()));
    const fields = await fieldsOf(real);
    const first = await readAll(() => EMPTY, { fields });
    expect([first.end, first.ids, first.asked.length]).toEqual([null, [], 1]);
    for (const n of [2, 3]) {
      let queries = 0;
      const answer: Answer = (req) => {
        queries += 1;
        return queries === n ? EMPTY : real(req);
      };
      expect((await readAll(answer, { fields, size: 5 })).end).toBe('bad_answer');
    }
  });

  it('in every group it is no rows, in one group only a bad answer', async () => {
    const real = answerOf(worldOf(crowded(longColumns(WIDTH))));
    const fields = await fieldsOf(real);
    expect((await readAll(() => EMPTY, { fields })).end).toBeNull();
    for (const id of ['title', SECOND]) {
      const got = await readAll((req) => (names(req, id) ? EMPTY : real(req)), { fields });
      expect([got.end, got.pages]).toEqual(['bad_answer', []]);
    }
  });

  it('a table without rows, and a read of changes without any, end at once', async () => {
    const none = await readAll(answerOf(worldOf(tableOf([], []))));
    const still = await readAll(answerOf(worldOf(crowded())), { since: LATER });
    for (const got of [none, still]) {
      expect([got.end, got.ids, got.asked.length, got.notices]).toEqual([null, [], 1, []]);
    }
  });
});

// ---------- refusals ----------

describe('refusals', () => {
  const plain = (count: number) =>
    tableOf(
      [],
      times(count, (n) => row(n, Math.ceil(n / 3))),
    );
  const sizes = (got: Got) => got.asked.map(({ input }) => input.size);

  it('a 503 at 100 rows and not at 50: read whole, the size kept for ten pages, then doubled', async () => {
    const got = await readAll(answerOf(worldOf(plain(700), { unavailableOver: 50 })));
    whole(got, 700);
    expect(got.waits).toEqual([]);
    expect(sizes(got).slice(0, 14)).toEqual([100, ...Array(11).fill(50), 100, 50]);
  });

  it('a table that gives it above 30 rows waits, halves again, and is read whole', async () => {
    const got = await readAll(answerOf(worldOf(plain(200), { unavailableOver: 30 })));
    whole(got, 200);
    expect(got.waits).toEqual([30_000]);
    expect(sizes(got).slice(0, 4)).toEqual([100, 50, 25, 25]);
  });

  it('only in the second group: nothing is handed on, and the same place asked with half', async () => {
    const table = tableOf(
      longColumns(WIDTH),
      times(90, (n) => row(n, Math.ceil(n / 4), same(WIDTH, n))),
    );
    const real = answerOf(worldOf(table));
    const answer: Answer = (req) => {
      const { page_size: size } = JSON.parse(req.body || '{}') as { page_size?: number };
      return names(req, SECOND) && (size ?? 0) > 30 ? json({}, 503) : real(req);
    };
    const got = await readAll(answer);
    whole(got, 90);
    expect(got.waits).toEqual([30_000, 30_000]);
    expect(sizes(got).slice(0, 6)).toEqual([100, 100, 50, 50, 25, 25]);
  });

  it('at size 1 it is unavailable: the runner waits and goes on', async () => {
    const table = tableOf(
      [],
      times(3, (n) => row(n, n)),
    );
    const place = JSON.stringify({ w: null, t: null, c: null, held: 0, most: 1, good: 0 });
    const alone = await readAll(() => json({}, 503), {
      fields: await fieldsOf(answerOf(worldOf(table))),
      cursor: place,
    });
    expect([alone.end, alone.asked.length]).toEqual(['unavailable', 1]);

    const s = await start(table);
    const fields = await s.fields(TABLE);
    const first = { cursor: place, done: false, mark: null, notBefore: null, size: 100 };
    const counts = { rows: 0, bytes: 0, cutCells: 0, emptyPages: 0, refusals: null };
    s.once = { fault: faults.status(503) };
    const d = await s.drive(TABLE, { fields, state: { ...first, ...counts } });
    expect(d.end.state).toBe('done');
    expect(d.refusals.map(({ code }) => code)).toEqual(['unavailable']);
    expect(sorted(d.log.map(({ id }) => id))).toEqual(sorted(times(3, rowId)));
  });

  it('the runner waits as told after a 503 that half the size did not cure', async () => {
    const s = await start(plain(60), { unavailableOver: 30, queryLimit: 10_000 });
    const d = await s.drive(TABLE);
    expect([d.end.state, d.refusals, d.rows.size, d.log.length]).toEqual(['done', [], 60, 60]);
    expect(d.raw.filter(({ waitMs }) => waitMs === 30_000)).toHaveLength(1);
  });

  it.each([
    [2, 0.02],
    [5, 0.05],
  ])('a 503 for %s in a hundred of the queries of 4,000 rows', async (_percent, part) => {
    // Answered from a list made once: the made-up Notion sorts all rows for every query.
    const all = times(4_000, (n): JsonObject => {
      const at = minute(Math.ceil(n / 7));
      const title = { id: 'title', type: 'title', title: [{ type: 'text', plain_text: `${n}` }] };
      return {
        object: 'page',
        id: rowId(n),
        created_time: at,
        last_edited_time: at,
        properties: { Name: title },
      };
    });
    const real = answerOf(worldOf(tableOf([], [])));
    let seed = 7;
    let refused = 0;
    const answer: Answer = (req) => {
      if (!isQuery(req)) return real(req);
      seed = (seed * 48_271) % 2_147_483_647;
      if (seed / 2_147_483_647 < part) {
        refused += 1;
        return json({}, 503);
      }
      const body = JSON.parse(req.body) as JsonObject;
      const { and = [] } = (body.filter ?? {}) as { and?: { created_time: JsonObject }[] };
      const from = String(and[0]?.created_time.on_or_after ?? '');
      const start = all.findIndex((one) => String(one.created_time) >= from);
      const skip = start + Number(String(body.start_cursor ?? 'c0').slice(1));
      const end = skip + Number(body.page_size);
      const more = end < all.length;
      const results = all.slice(skip, end);
      const next_cursor = more ? `c${end - start}` : null;
      return json({ object: 'list', results, has_more: more, next_cursor });
    };
    const got = await readAll(answer);
    whole(got, 4_000);
    expect(refused).toBeGreaterThan(0);
    // The size grew again after it was lowered.
    const lowered = sizes(got).findIndex((size) => Number(size) < 100);
    expect(lowered).toBeGreaterThan(0);
    expect(sizes(got).slice(lowered)).toContain(100);
    expect(got.asked.length).toBeLessThan(110);
  });

  it('a size the runner lowered is never passed', async () => {
    const world = worldOf(plain(80), { unavailableOver: 10 });
    const got = await readAll(answerOf(world), { size: 12 });
    whole(got, 80);
    expect(Math.max(...sizes(got).map(Number))).toBe(12);
    expect(got.waits).toEqual([]);
  });

  it.each<[number, SourceErrorCode, SourceErrorCode]>([
    [400, 'refused', 'cursor_expired'],
    [401, 'signed_out', 'signed_out'],
    [403, 'not_allowed', 'not_allowed'],
    [404, 'not_found', 'not_found'],
    [409, 'unavailable', 'unavailable'],
    [414, 'refused', 'refused'],
    [429, 'rate_limited', 'rate_limited'],
    [500, 'unavailable', 'unavailable'],
    [529, 'unavailable', 'unavailable'],
  ])('%s is %s, and %s behind a cursor of the vendor', async (status, first, behind) => {
    const real = answerOf(worldOf(crowded()));
    const fields = await fieldsOf(real);
    const got = await readAll(() => json({}, status), { fields });
    expect([got.end, got.asked.length]).toEqual([first, 1]);
    const later = await readAll(
      (req) => (req.body.includes('start_cursor') ? json({}, status) : real(req)),
      { fields, size: 5 },
    );
    expect([later.end, later.waits]).toEqual([behind, []]);
    expect(later.ids.length).toBeGreaterThan(0);
  });

  it('the same in a later group, which hands on nothing of the page', async () => {
    const real = answerOf(worldOf(crowded(longColumns(WIDTH))));
    const fields = await fieldsOf(real);
    for (const [status, code] of [
      [400, 'refused'],
      [401, 'signed_out'],
      [429, 'rate_limited'],
      [500, 'unavailable'],
    ] as const) {
      const answer: Answer = (req) => (names(req, SECOND) ? json({}, status) : real(req));
      const got = await readAll(answer, { fields });
      expect([got.end, got.pages]).toEqual([code, []]);
    }
  });
});
