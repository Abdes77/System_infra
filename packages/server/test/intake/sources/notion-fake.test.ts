// The made-up Notion of fakes/notion.ts answers as the vendor does and is at least as strict: these
// tests talk to it over its `answer`, without a server.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ANNOTATIONS,
  BERTH_LOG,
  BERTH_LOG_DATABASE,
  BERTHS,
  BERTHS_DATABASE,
  berthLogRow,
  berthRow,
  type FakeTable,
  makeNotionFake,
  NOTION_TOKEN,
  type NotionFake,
  type NotionOptions,
  type NotionWorld,
  notionFake,
  notionId,
  richText,
} from './fakes/notion.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

interface Sent {
  method?: string;
  url: string;
  body?: Json | undefined;
  raw?: string;
  token?: string | null;
  version?: string | null;
  contentType?: string | null;
}

interface Answer {
  status: number;
  body: JsonObject;
}

function request(sent: Sent): RecordedRequest {
  const { url, method = sent.body === undefined ? 'GET' : 'POST' } = sent;
  const token = sent.token === undefined ? NOTION_TOKEN : sent.token;
  const version = sent.version === undefined ? '2026-12-01' : sent.version;
  const type = sent.contentType === undefined ? 'application/json' : sent.contentType;
  return {
    method,
    url,
    path: url.split('?')[0] ?? '',
    query: {},
    headers: {
      ...(token !== null && { authorization: `Bearer ${token}` }),
      ...(version !== null && { 'notion-version': version }),
      ...(type !== null && method === 'POST' && { 'content-type': type }),
    },
    body: sent.raw ?? (sent.body === undefined ? '' : JSON.stringify(sent.body)),
  };
}

async function ask(world: NotionWorld, sent: Sent): Promise<Answer> {
  const reply: TestReply = await world.answer(request(sent), new Set([NOTION_TOKEN]));
  if ('hang' in reply) throw new Error('the fake hangs');
  return { status: reply.status, body: JSON.parse(String(reply.body)) as JsonObject };
}

const open = (options?: NotionOptions) => {
  const fake = makeNotionFake(options);
  return { fake, world: fake.world() };
};

const BY_CREATED = [{ timestamp: 'created_time', direction: 'ascending' }];
const PLAIN: JsonObject = {
  sorts: BY_CREATED,
  archive_status: 'all',
  result_type: 'page',
  page_size: 100,
};

const queryUrl = (table: string, properties: readonly string[] = []): string => {
  const names = properties.map((id) => `filter_properties=${id}`).join('&');
  return `/v1/data_sources/${table}/query${names === '' ? '' : `?${names}`}`;
};

const query = (
  world: NotionWorld,
  more: JsonObject = {},
  table = BERTH_LOG,
  properties: readonly string[] = [],
) => ask(world, { url: queryUrl(table, properties), body: { ...PLAIN, ...more } });

const results = (answer: Answer): JsonObject[] => (answer.body.results ?? []) as JsonObject[];
const ids = (answer: Answer): string[] => results(answer).map((row) => row.id as string);
const cursorOf = (answer: Answer): string => answer.body.next_cursor as string;
const propertiesOf = (row: JsonObject | undefined) =>
  (row?.properties ?? {}) as Record<string, JsonObject>;
const statusOf = (answer: Answer): string | null =>
  ((answer.body.request_status ?? null) as JsonObject | null)?.type as string | null;
const refusal = (answer: Answer) => [answer.status, answer.body.code];
const INVALID = [400, 'validation_error'];
const since = (time: string): JsonObject => ({
  filter: { timestamp: 'created_time', created_time: { on_or_after: time } },
});

/** Every page of one query, behind its own cursors. */
async function pagesOf(
  world: NotionWorld,
  more: JsonObject = {},
  table = BERTH_LOG,
  properties: readonly string[] = [],
): Promise<Answer[]> {
  const pages: Answer[] = [];
  let cursor: string | null = null;
  do {
    const page = await query(
      world,
      { ...more, ...(cursor !== null && { start_cursor: cursor }) },
      table,
      properties,
    );
    expect(page.status).toBe(200);
    pages.push(page);
    cursor = page.body.next_cursor as string | null;
    expect(page.body.has_more).toBe(cursor !== null);
  } while (cursor !== null && pages.length < 100);
  return pages;
}

const schema = async (world: NotionWorld, table = BERTHS) => {
  const answer = await ask(world, { url: `/v1/data_sources/${table}` });
  return answer.body.properties as Record<string, JsonObject>;
};

const search = (world: NotionWorld, body: JsonObject) =>
  ask(world, { url: '/v1/search', body: body });

describe('sign-in', () => {
  it('takes the token and the version, and nothing else', async () => {
    const { world } = open();
    const url = '/v1/users/me';
    expect((await ask(world, { url })).status).toBe(200);
    for (const token of [null, 'another']) {
      expect(refusal(await ask(world, { url, token }))).toEqual([401, 'unauthorized']);
    }
    for (const version of [null, '2025-09-03']) {
      expect(refusal(await ask(world, { url, version }))).toEqual([400, 'missing_version']);
    }
  });

  it('logs method, path, query and parsed body of every request', async () => {
    const { fake, world } = open();
    await query(world, {}, BERTH_LOG, ['title', 'a!mt']);
    await ask(world, { url: '/v1/users?page_size=100', token: null });
    expect(fake.log).toEqual([
      {
        method: 'POST',
        path: `/v1/data_sources/${BERTH_LOG}/query`,
        query: { filter_properties: ['title', 'a!mt'] },
        body: PLAIN,
      },
      { method: 'GET', path: '/v1/users', query: { page_size: ['100'] }, body: null },
    ]);
  });
});

describe('search', () => {
  it('lists data sources with their schema and pages with their title only', async () => {
    const { world } = open();
    const sources = await search(world, {
      filter: { property: 'object', value: 'data_source' },
      sort: { timestamp: 'last_edited_time', direction: 'ascending' },
      page_size: 100,
    });
    expect(ids(sources).sort()).toEqual([BERTH_LOG, BERTHS].sort());
    const berths = results(sources).find((source) => source.id === BERTHS);
    expect(Object.keys(propertiesOf(berths))).toEqual(['Name', 'Kind', 'Free']);

    const first = await search(world, { filter: { property: 'object', value: 'page' } });
    expect(results(first)).toHaveLength(100);
    expect(Object.keys(propertiesOf(results(first)[0]))).toEqual(['Name']);
    const seen = new Set(ids(first));
    let cursor = first.body.next_cursor as string | null;
    while (cursor !== null) {
      const body = { filter: { property: 'object', value: 'page' }, start_cursor: cursor };
      const page = await search(world, body);
      for (const id of ids(page)) seen.add(id);
      cursor = page.body.next_cursor as string | null;
    }
    expect(seen.size).toBe(464);
  });

  it('matches titles only and refuses what the vendor does not take', async () => {
    const { world } = open();
    expect(ids(await search(world, { query: 'berth log' }))).toEqual([BERTH_LOG]);
    const refused: JsonObject[] = [
      { filter: { property: 'object', value: 'database' } },
      { sort: { timestamp: 'created_time', direction: 'ascending' } },
      { page_size: '10' },
      { archive_status: 'all' },
    ];
    for (const body of refused) {
      expect(refusal(await search(world, body))).toEqual(INVALID);
    }
    const named = await ask(world, { url: '/v1/search?filter_properties=title', body: {} });
    expect(refusal(named)).toEqual(INVALID);
    const cursor = cursorOf(await search(world, {}));
    expect(refusal(await search(world, { query: 'a', start_cursor: cursor }))).toEqual(INVALID);
  });
});

describe('databases', () => {
  it('gives a database with its data sources, and a data source with its parent', async () => {
    const { world } = open();
    const database = await ask(world, { url: `/v1/databases/${BERTHS_DATABASE}` });
    expect(database.body).toMatchObject({
      object: 'database',
      id: BERTHS_DATABASE,
      data_sources: [{ id: BERTHS, name: 'Berths' }],
    });
    const source = await ask(world, { url: `/v1/data_sources/${BERTHS}` });
    expect(source.body).toMatchObject({
      object: 'data_source',
      parent: { type: 'database_id', database_id: BERTHS_DATABASE },
      properties: { Kind: { id: '%3AUP%3C', name: 'Kind', type: 'select' } },
    });
  });

  it('is a 404 for what is unknown or not shared', async () => {
    const { world } = open({
      databases: [
        { id: BERTHS_DATABASE, title: 'Berths', shared: false },
        { id: BERTH_LOG_DATABASE, title: 'Berth log' },
      ],
    });
    const gone = [404, 'object_not_found'];
    for (const url of [
      `/v1/databases/${BERTHS_DATABASE}`,
      `/v1/databases/${notionId('none')}`,
      `/v1/data_sources/${notionId('none')}`,
    ]) {
      expect(refusal(await ask(world, { url }))).toEqual(gone);
    }
    expect((await ask(world, { url: `/v1/data_sources/${BERTHS}` })).status).toBe(200);
    world.unshare(BERTH_LOG);
    for (const url of [
      `/v1/databases/${BERTH_LOG_DATABASE}`,
      `/v1/data_sources/${BERTH_LOG}`,
      `/v1/pages/${berthLogRow(0)}/properties/title`,
    ]) {
      expect(refusal(await ask(world, { url }))).toEqual(gone);
    }
    expect(refusal(await query(world))).toEqual(gone);
  });
});

describe('query', () => {
  it('gives rows by created time, ties in an order that is not the order of ids', async () => {
    const { world } = open();
    const page = await query(world);
    expect(results(page)).toHaveLength(100);
    expect(ids(page)).not.toEqual([...ids(page)].sort());
    const again = await query(world, { page_size: 30 });
    expect(ids(again)).toEqual(ids(page).slice(0, 30));
    const unsorted = await ask(world, { url: queryUrl(BERTH_LOG), body: {} });
    const sorted = await query(world, { archive_status: 'active' });
    expect(ids(unsorted)).not.toEqual(ids(sorted));
  });

  it('filters on both times, to the millisecond and without a zone as UTC', async () => {
    const { world } = open();
    const at = (stamp: string, condition: JsonObject) =>
      query(world, { filter: { timestamp: stamp, [stamp]: condition } });
    const edited = await at('last_edited_time', { on_or_after: '2026-04-01T10:05:00.000Z' });
    expect(ids(edited).sort()).toEqual([0, 64, 148, 200, 300, 440].map(berthLogRow).sort());
    const odd = await at('created_time', { equals: '2026-03-02T09:11:17.250' });
    expect(ids(odd)).toEqual([berthLogRow(200)]);
    const after = await at('created_time', { after: '2026-03-02T10:11:00+00:00' });
    const both = await query(world, {
      filter: {
        and: [
          { timestamp: 'created_time', created_time: { on_or_after: '2026-03-02T09:11:00Z' } },
          {
            or: [{ timestamp: 'created_time', created_time: { before: '2026-03-02T09:12:00Z' } }],
          },
        ],
      },
    });
    expect(ids(both)).toEqual([berthLogRow(200)]);
    expect(ids(after)).toContain(berthLogRow(261));
    expect(ids(after)).not.toContain(berthLogRow(260));
  });

  it('keeps archived rows by archive_status, never trashed ones, and knows result_type', async () => {
    const { world } = open();
    const count = async (more: JsonObject) =>
      (await query(world, more, BERTHS)).body.results as Json[];
    expect(await count({})).toHaveLength(4);
    world.deleteRow(BERTHS, berthRow(1));
    expect(await count({})).toHaveLength(3);
    expect(await count({ result_type: 'data_source' })).toHaveLength(0);
    const log = open().world;
    const archived = await query(log, { archive_status: 'archived' });
    expect(ids(archived)).toEqual([berthLogRow(2)]);
    const active = await ask(log, {
      url: queryUrl(BERTH_LOG),
      body: { sorts: BY_CREATED, ...since('2026-03-02T08:00:00Z') },
    });
    expect(ids(active)).not.toContain(berthLogRow(2));
  });

  it('gives only the title unless a property is named, by id as it came or by name', async () => {
    const { world } = open();
    const shown = async (properties: string[]) => {
      const page = await query(world, {}, BERTHS, properties);
      return Object.keys(propertiesOf(results(page)[0]));
    };
    expect(await shown([])).toEqual(['Name']);
    expect(await shown(['%3AUP%3C', 'fr%2Fee'])).toEqual(['Kind', 'Free']);
    expect(await shown(['Kind'])).toEqual(['Kind']);
    for (const unknown of ['none', '%253AUP%253C', 'fr%252Fee', '%zz']) {
      expect(refusal(await query(world, {}, BERTHS, [unknown]))).toEqual(INVALID);
    }
  });

  it('takes an id before a name, when a column is called as the id of another', async () => {
    const { world } = open();
    world.rename(BERTHS, 'Kind', 'fr/ee');
    const page = await query(world, {}, BERTHS, ['fr%2Fee']);
    expect(Object.keys(propertiesOf(results(page)[0]))).toEqual(['Free']);
  });

  it('writes a row in the shape of the vendor', async () => {
    const { world } = open();
    const page = await query(world, {}, BERTHS, ['title', '%3AUP%3C']);
    const row = results(page).find((r) => r.id === berthRow(1));
    expect(row).toMatchObject({
      object: 'page',
      created_time: '2026-03-02T16:21:00.000Z',
      in_trash: false,
      is_archived: false,
      parent: { type: 'data_source_id', data_source_id: BERTHS, database_id: BERTHS_DATABASE },
      properties: {
        Name: { id: 'title', type: 'title', title: [{ plain_text: 'North 1' }] },
        Kind: { id: '%3AUP%3C', type: 'select', select: { id: 'k1', name: 'Guest' } },
      },
    });
    expect(row).not.toHaveProperty('archived');
  });

  it('takes a cursor only with its own filter, sort and property list', async () => {
    const { world } = open();
    const first = await query(world, { page_size: 10 }, BERTH_LOG, ['title']);
    const start_cursor = cursorOf(first);
    const next = await query(world, { start_cursor, page_size: 7 }, BERTH_LOG, ['title']);
    expect(results(next)).toHaveLength(7);
    const others = [
      query(world, { start_cursor }, BERTH_LOG, ['a!mt']),
      query(world, { start_cursor }),
      query(world, { start_cursor, ...since('2026-03-02T08:00:00Z') }, BERTH_LOG, ['title']),
      query(world, { start_cursor, sorts: [] }, BERTH_LOG, ['title']),
      query(world, { start_cursor, archive_status: 'active' }, BERTH_LOG, ['title']),
      query(world, { start_cursor }, BERTHS, ['title']),
      query(world, { start_cursor: 'made-up' }, BERTH_LOG, ['title']),
    ];
    for (const answer of await Promise.all(others)) expect(refusal(answer)).toEqual(INVALID);
  });
});

describe('shape', () => {
  it('refuses any other path, method, query name, body member or type', async () => {
    const { world } = open();
    const filter = (value: Json): Sent => ({
      url: queryUrl(BERTH_LOG),
      body: { filter: value },
    });
    const stamp = (condition: JsonObject): JsonObject => ({
      timestamp: 'created_time',
      created_time: condition,
    });
    const body = (member: JsonObject): Sent => ({ url: queryUrl(BERTH_LOG), body: member });
    const deep = { and: [{ or: [{ and: [stamp({ equals: '2026-03-02' })] }] }] };
    const wrong: Sent[] = [
      { url: '/v1/pages' },
      { url: `/v1/pages/${berthLogRow(0)}` },
      { url: '/v1/databases', body: {} },
      { url: '/v1/users/me', method: 'DELETE' },
      { url: '/v1/users/me', raw: '{}' },
      { url: '/v1/search' },
      { url: queryUrl(BERTH_LOG) },
      { url: `/v1/data_sources/${BERTHS}`, method: 'PATCH', body: {} },
      { url: `/v1/data_sources/${BERTHS.replaceAll('-', '')}` },
      { url: '/v1/users/me?page_size=1' },
      { url: `/v1/databases/${BERTHS_DATABASE}?x=1` },
      { url: '/v1/users?page_size=101' },
      { url: '/v1/users?page_size=1&page_size=2' },
      { url: '/v1/users?limit=1' },
      { url: `${queryUrl(BERTH_LOG)}?page_size=1`, body: {} },
      body({ is_archived: false }),
      body({ in_trash: false }),
      body({ page_size: '100' }),
      body({ page_size: 0 }),
      body({ page_size: 101 }),
      body({ page_size: 1.5 }),
      body({ start_cursor: null }),
      body({ archive_status: true }),
      body({ result_type: 'row' }),
      body({ sorts: {} }),
      body({ sorts: null }),
      body({ sorts: [{ timestamp: 'created_time' }] }),
      body({ sorts: [{ property: 'title', direction: 'ascending' }] }),
      body({ sorts: [{ ...BY_CREATED[0], more: 1 }] }),
      filter(stamp({})),
      filter(stamp({ on_or_after: '2026-03-02', before: '2026-03-03' })),
      filter(stamp({ on_or_after: 5 })),
      filter(stamp({ on_or_after: 'yesterday' })),
      filter(stamp({ past_week: {} })),
      filter({ ...stamp({ equals: '2026-03-02' }), more: 1 }),
      filter({ property: 'title', title: { equals: 'a' } }),
      filter(deep),
      filter({ and: {} }),
      filter({ and: [] }),
      { url: queryUrl(BERTH_LOG), body: {}, contentType: null },
      { url: '/v1/search', body: {}, contentType: 'text/plain' },
      { url: queryUrl(BERTHS, Array(101).fill('title')), body: {} },
      { url: queryUrl(BERTH_LOG), method: 'POST', raw: '[1]' },
    ];
    for (const sent of wrong) {
      expect([sent, ...refusal(await ask(world, sent))]).toEqual([sent, ...INVALID]);
    }
    const broken = await ask(world, { url: '/v1/search', method: 'POST', raw: '{' });
    expect(refusal(broken)).toEqual([400, 'invalid_json']);
  });

  it('names its POSTs, and allows only exact members and types', () => {
    const paths = notionFake.posts.map((post) => post.path);
    expect(paths).toEqual(['/v1/search', queryUrl(BERTH_LOG), queryUrl(BERTHS)]);
    const [searching, querying] = notionFake.posts;
    expect(querying?.allows(JSON.stringify({ ...PLAIN, start_cursor: 'abc' }))).toBe(true);
    for (const body of ['{', '[]', '{"is_archived":true}', '{"page_size":"1"}', '{"query":""}']) {
      expect(querying?.allows(body)).toBe(false);
    }
    expect(searching?.allows('{"page_size":100,"query":"a"}')).toBe(true);
    expect(searching?.allows('{"sorts":[]}')).toBe(false);
  });

  it('names the paths of its GETs only, with whole ids', () => {
    const reads = (path: string) => notionFake.paths.some((one) => one.test(path));
    for (const path of [
      `/v1/databases/${BERTHS_DATABASE}`,
      `/v1/data_sources/${BERTHS}`,
      `/v1/pages/${berthRow(1)}/properties/%3AUP%3C`,
      '/v1/users',
      '/v1/users/me',
    ]) {
      expect([path, reads(path)]).toEqual([path, true]);
    }
    for (const path of [
      '/v1/search',
      queryUrl(BERTHS),
      '/v1/databases/x',
      `/v1/pages/${berthRow(1)}`,
      `/v1/pages/${berthRow(1)}/properties/a/b`,
    ]) {
      expect([path, reads(path)]).toEqual([path, false]);
    }
  });

  it('says of every object what the kit needs', async () => {
    expect(notionFake.objects.map((object) => object.key)).toEqual([BERTH_LOG, BERTHS]);
    for (const object of notionFake.objects) {
      expect(object.rows.length).toBeGreaterThanOrEqual(2);
      expect(object.raw).toEqual({ id: 'id', text: 'text', textColumn: 'Name' });
      for (const column of object.columns) {
        expect(object.rows.some((row) => row.cells && column in row.cells)).toBe(true);
      }
      const { at, ids: changed } = object.since ?? { at: '', ids: [] };
      expect(changed.length).toBeGreaterThan(0);
      expect(changed.length).toBeLessThan(object.rows.length);
      // In the middle of a minute, with edits before it, in that minute and after it.
      const minute = `${at.slice(0, 17)}00.000Z`;
      expect(at).not.toBe(minute);
      const edits = object.rows.map((row) => row.changedAt ?? '');
      expect(edits).toContain(minute);
      expect(edits.some((time) => time > at)).toBe(true);
      expect(edits.some((time) => time.startsWith('2026-04-01') && time < minute)).toBe(true);
      // The rows named are those the vendor's filter gives from that minute on.
      const { world } = open();
      const filter = { timestamp: 'last_edited_time', last_edited_time: { on_or_after: minute } };
      const found = await query(world, { filter }, object.key);
      expect(ids(found).sort()).toEqual([...changed].sort());
    }
  });

  it('writes a change of the kit into a page and reads a page size', async () => {
    const { world } = open();
    const sent = request({ url: queryUrl(BERTHS), body: { page_size: 2 } });
    expect(notionFake.asked(sent)).toBe(2);
    expect(notionFake.asked(request({ url: '/v1/users' }))).toBeNull();
    expect(notionFake.asked(request({ url: '/v1/search', body: {} }))).toBeNull();
    const page = await query(world, {}, BERTHS);
    const changed = notionFake.edit(sent, page.body, {
      next: 'x',
      row: ({ id, ...row }) => ({ ...row, text: `${String(id)} more` }),
    });
    expect(changed).toMatchObject({ next_cursor: 'x', has_more: true });
    const [first] = changed.results as JsonObject[];
    expect(first).not.toHaveProperty('id');
    expect(propertiesOf(first).Name?.title).toEqual([...richText(`${ids(page)[0]} more`)]);
    expect(notionFake.edit(sent, page.body, { noRows: true }).results).toEqual([]);
  });
});

describe('windows', () => {
  it('reads every row of the largest table once by the way of the vendor', async () => {
    const { world } = open();
    const largest = notionFake.objects.find((object) => object.key === BERTH_LOG);
    const read = new Set<string>();
    const windows: Answer[][] = [];
    let from: string | null = null;
    for (;;) {
      const pages: Answer[] = await pagesOf(world, from === null ? {} : since(from));
      windows.push(pages);
      const rows = pages.flatMap(results);
      for (const row of rows) read.add(row.id as string);
      const capped = pages.map(statusOf);
      expect(new Set(capped).size).toBe(1);
      if (capped[0] === 'complete') break;
      expect(rows).toHaveLength(150);
      const last = rows.at(-1)?.created_time as string;
      expect(last).not.toBe(from);
      from = last;
    }
    expect(windows.length).toBeGreaterThanOrEqual(3);
    expect(read.size).toBe(460);
    expect([...read].sort()).toEqual(largest?.rows.map((row) => row.id).sort());
    const first = results(windows[0]?.[0] as Answer);
    expect(first).toHaveLength(100);
    expect(new Set(first.map((row) => row.created_time)).size).toBe(1);
    // The crowded minute stands on both sides of a window's end.
    const crowded = (pages: Answer[]) =>
      pages.flatMap(results).filter((row) => row.created_time === '2026-03-02T10:21:00.000Z');
    expect(windows.filter((pages) => crowded(pages).length > 0)).toHaveLength(2);
  });

  it('says on every page of a capped result that it is incomplete', async () => {
    const pages = await pagesOf(open().world);
    expect(pages.map((page) => results(page).length)).toEqual([100, 50]);
    expect(pages.map((page) => page.body.request_status)).toEqual(
      Array(2).fill({ type: 'incomplete', incomplete_reason: 'query_result_limit_reached' }),
    );
    const whole = await pagesOf(open({ queryLimit: 460 }).world);
    expect(whole.map(statusOf)).toEqual(Array(5).fill('complete'));
  });
});

const column = (name: string, type: string, id = name.toLowerCase(), itemId?: string) => ({
  name,
  id,
  type,
  ...(itemId && { itemId }),
});

const forty = Array.from({ length: 40 }, (_, i) => ({ id: notionId(`link/${i}`) }));
const people = Array.from({ length: 27 }, (_, i) => ({
  object: 'user',
  id: notionId(`person/${i}`),
}));
const numbers = [1, 2, 3].map((number) => ({ type: 'number', number }));
const links = forty.slice(0, 3).map((relation) => ({ type: 'relation', relation }));
const ROW = notionId('values/row');
const LINKED = notionId('values/table');
const VALUES: FakeTable = {
  id: LINKED,
  databaseId: notionId('values/database'),
  name: 'Linked',
  columns: [
    column('Name', 'title', 'title'),
    column('Links', 'relation'),
    column('People', 'people'),
    column('Shown', 'rollup'),
    column('Sum', 'rollup', 'sum', 'other'),
    column('Odd', 'rollup'),
    column('Count', 'number'),
  ],
  rows: [
    {
      id: ROW,
      created: '2026-03-02T08:00:00.000Z',
      values: {
        Name: richText('a', 'b', 'c'),
        Links: forty,
        People: people,
        Shown: { type: 'array', array: numbers, function: 'show_original' },
        Sum: { type: 'number', number: 6, function: 'sum' },
        Odd: { type: 'unsupported', unsupported: {}, function: 'median' },
        Count: 4,
      },
      items: { Sum: links, Odd: links },
    },
  ],
  since: { at: '2026-03-02T08:00:30.000Z', ids: [ROW] },
};

describe('values', () => {
  const { world } = open({ tables: [VALUES] });
  const get = (property: string, more = '') =>
    ask(world, { url: `/v1/pages/${ROW}/properties/${property}${more}` });

  async function list(property: string, size: number): Promise<Answer[]> {
    const pages = [await get(property, `?page_size=${size}`)];
    let next = pages[0]?.body.next_cursor as string | null;
    while (next !== null) {
      const page = await get(property, `?page_size=${size}&start_cursor=${next}`);
      pages.push(page);
      next = page.body.next_cursor as string | null;
    }
    return pages;
  }
  const item = (page: Answer) => page.body.property_item as JsonObject;

  it('cuts a relation and people at 25 in the row, the relation with a sign', async () => {
    const page = await query(world, {}, LINKED, ['links', 'people', 'shown']);
    const row = propertiesOf(results(page)[0]);
    expect(row.Links?.relation).toEqual(forty.slice(0, 25));
    expect(row.Links?.has_more).toBe(true);
    expect(row.People?.people).toEqual(people.slice(0, 25));
    expect(row.People).not.toHaveProperty('has_more');
  });

  const mention = (i: number): JsonObject => ({
    type: 'mention',
    mention: {
      type: 'user',
      user: { object: 'user', id: notionId(`person/${i}`) },
    },
    plain_text: `@${i}`,
    href: null,
    annotations: ANNOTATIONS,
  });

  it('cuts a text at 25 mentions in the row without a sign, never by its length', async () => {
    const pieces: JsonObject[] = Array.from({ length: 27 }, (_, i) => [
      mention(i),
      ...richText(' and '),
    ]).flat();
    const row = { id: ROW, created: '2026-03-02T08:00:00.000Z' };
    const table = { ...VALUES, rows: [{ ...row, values: { Name: pieces } }] };
    const other = open({ tables: [table] }).world;
    const page = await query(other, {}, LINKED);
    const title = propertiesOf(results(page)[0]).Name as JsonObject;
    expect(Object.keys(title)).toEqual(['id', 'type', 'title']);
    const kept = title.title as JsonObject[];
    expect(kept.filter((piece) => piece.type === 'mention')).toHaveLength(25);
    expect(kept.filter((piece) => piece.type === 'text')).toHaveLength(27);
    const whole = await ask(other, { url: `/v1/pages/${ROW}/properties/title` });
    expect(results(whole).map((one) => one.title)).toEqual(pieces);
  });

  it('gives the whole of a list in pages, with property_item beside it', async () => {
    const pages = await list('links', 30);
    expect(pages.flatMap(results).map((one) => one.relation)).toEqual(forty);
    expect(item(pages[0] as Answer)).toMatchObject({
      id: 'links',
      type: 'relation',
      next_url: expect.stringContaining(`/v1/pages/${ROW}/properties/links?page_size=30`),
    });
    expect(item(pages[1] as Answer).next_url).toBeNull();
    expect((await list('people', 100)).flatMap(results)).toHaveLength(27);
    const title = await list('title', 2);
    expect(title.flatMap(results).map((one) => (one.title as JsonObject).plain_text)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('answers a rollup by what it is', async () => {
    const shown = await list('shown', 2);
    for (const page of shown) {
      expect(item(page).rollup).toEqual({ type: 'array', array: [], function: 'show_original' });
    }
    expect(shown.flatMap(results).map((one) => one.number)).toEqual([1, 2, 3]);

    const sum = await list('sum', 2);
    expect(sum.map((page) => (item(page).rollup as JsonObject).type)).toEqual([
      'incomplete',
      'number',
    ]);
    expect(item(sum[1] as Answer).rollup).toEqual({ type: 'number', number: 6, function: 'sum' });
    expect(sum.flatMap(results).map((one) => [one.type, one.id])).toEqual(
      Array(3).fill(['relation', 'other']),
    );

    const odd = await list('odd', 2);
    for (const page of odd) expect((item(page).rollup as JsonObject).type).toBe('unsupported');
    expect(odd.flatMap(results)).toHaveLength(3);
  });

  it('gives one item for a plain property, and 404 or 400 for what is not there', async () => {
    expect((await get('count')).body).toEqual({
      object: 'property_item',
      id: 'count',
      type: 'number',
      number: 4,
    });
    expect(refusal(await get('none'))).toEqual([404, 'object_not_found']);
    expect(refusal(await get('Count'))).toEqual([404, 'object_not_found']);
    const missing = await ask(world, {
      url: `/v1/pages/${notionId('none')}/properties/count`,
    });
    expect(refusal(missing)).toEqual([404, 'object_not_found']);
    expect(refusal(await get('count', '?start_cursor=x'))).toEqual(INVALID);
    expect(refusal(await get('links', '?start_cursor=x'))).toEqual(INVALID);
    expect(refusal(await get('links', '?cursor=x'))).toEqual(INVALID);
  });
});

describe('users', () => {
  it('lists users in pages and says who asks', async () => {
    const { world } = open();
    const first = await ask(world, { url: '/v1/users?page_size=3' });
    expect(results(first).map((user) => [user.type, user.name])).toEqual([
      ['person', 'Alva Aspvik'],
      ['person', 'Bosse Brolund'],
      ['person', null],
    ]);
    const next = await ask(world, {
      url: `/v1/users?page_size=3&start_cursor=${cursorOf(first)}`,
    });
    expect(results(next)).toMatchObject([{ type: 'bot' }]);
    expect(next.body.has_more).toBe(false);
    const me = await ask(world, { url: '/v1/users/me' });
    expect(me.body.bot).toMatchObject({
      workspace_id: notionFake.account.id,
      workspace_name: notionFake.account.label,
    });
    expect(notionFake.users).toHaveLength(3);
  });
});

describe('limits', () => {
  it('refuses an address longer than longestAddress with 414', async () => {
    const url = queryUrl(BERTHS, ['title']);
    const length = `https://api.notion.com${url}`.length;
    const body = {};
    expect((await ask(open({ longestAddress: length }).world, { url, body })).status).toBe(200);
    const over = await ask(open({ longestAddress: length - 1 }).world, { url, body });
    expect(over.status).toBe(414);
    const long = queryUrl(BERTH_LOG, Array(400).fill('title'));
    expect((await ask(open().world, { url: long, body })).status).toBe(414);
  });

  it('ends a query at queryLimit', async () => {
    const pages = await pagesOf(open({ queryLimit: 7 }).world);
    expect(pages.flatMap(results)).toHaveLength(7);
    expect(statusOf(pages[0] as Answer)).toBe('incomplete');
    const exact = await pagesOf(open({ queryLimit: 4 }).world, {}, BERTHS);
    expect(exact.map(statusOf)).toEqual(['complete']);
  });
});

describe('switches', () => {
  const names = async (world: NotionWorld, properties: readonly string[]) => {
    const page = await query(world, {}, BERTHS, properties);
    return propertiesOf(results(page).find((row) => row.id === berthRow(1)));
  };

  it('says incomplete on the last page only', async () => {
    const pages = await pagesOf(open({ incompleteOnLastPage: true }).world);
    expect(pages.map(statusOf)).toEqual(['complete', 'incomplete']);
  });

  it('leaves request_status out when the result is complete', async () => {
    const { world } = open({ noStatusWhenComplete: true });
    expect((await query(world, {}, BERTHS)).body).not.toHaveProperty('request_status');
    expect(statusOf(await query(world))).toBe('incomplete');
  });

  it('gives cursors of 2,048 characters', async () => {
    const { world } = open({ longCursors: true });
    const start_cursor = cursorOf(await query(world));
    expect(start_cursor).toHaveLength(2_048);
    expect((await query(world, { start_cursor })).status).toBe(200);
  });

  it('orders ties by the property list', async () => {
    const { world } = open();
    const read = async (property: string) => ids(await query(world, {}, BERTH_LOG, [property]));
    expect(await read('title')).toEqual(await read('a!mt'));
    world.set({ tiesByProperties: true });
    expect(await read('title')).not.toEqual(await read('a!mt'));
    expect(await read('title')).toEqual(await read('title'));
  });

  it('keeps the order of a chain of cursors when the ties change between two pages', async () => {
    const { world } = open({ queryLimit: 460 });
    const first = await query(world);
    world.set({ tiesByProperties: true });
    const rest: string[] = [];
    let cursor: string | null = cursorOf(first);
    while (cursor !== null) {
      const page: Answer = await query(world, { start_cursor: cursor });
      rest.push(...ids(page));
      cursor = page.body.next_cursor as string | null;
    }
    expect(rest).toHaveLength(360);
    expect(new Set([...ids(first), ...rest]).size).toBe(460);
  });

  it('is unavailable above a page size', async () => {
    const { world } = open({ unavailableOver: 50 });
    const over = await query(world, { page_size: 51 });
    expect(refusal(over)).toEqual([503, 'service_unavailable']);
    expect((await query(world, { page_size: 50 })).status).toBe(200);
  });

  it('takes longer for a larger page', async () => {
    const { world } = open({ msPerRow: 2 });
    const started = performance.now();
    await query(world, { page_size: 50 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(90);
  });

  it('forgets its cursors', async () => {
    const { world } = open();
    const start_cursor = cursorOf(await query(world));
    world.expireCursors();
    expect(refusal(await query(world, { start_cursor }))).toEqual(INVALID);
    const fresh = cursorOf(await query(world));
    expect(fresh).not.toBe(start_cursor);
    expect(refusal(await query(world, { start_cursor }))).toEqual(INVALID);
  });

  it('adds a field with a value in each row', async () => {
    const { world } = open();
    world.addField(BERTHS);
    const added = Object.values(await schema(world)).at(-1) as JsonObject;
    const page = await query(world, {}, BERTHS, [added.id as string]);
    for (const row of results(page)) {
      expect(propertiesOf(row)[added.name as string]?.rich_text).toMatchObject([
        { plain_text: 'new' },
      ]);
    }
  });

  it('renames a property', async () => {
    const { world } = open();
    world.rename(BERTHS, 'Kind', 'Sort');
    expect(Object.keys(await schema(world))).toEqual(['Name', 'Sort', 'Free']);
    expect((await names(world, ['%3AUP%3C'])).Sort?.id).toBe('%3AUP%3C');
  });

  it('swaps two names', async () => {
    const { world } = open();
    world.swapNames(BERTHS, 'Kind', 'Free');
    const row = await names(world, ['%3AUP%3C', 'fr%2Fee']);
    expect(row.Free?.id).toBe('%3AUP%3C');
    expect(row.Kind?.id).toBe('fr%2Fee');
  });

  it('retypes a property', async () => {
    const { world } = open();
    world.retype(BERTHS, 'Kind', 'rich_text');
    expect((await schema(world)).Kind?.type).toBe('rich_text');
    expect((await names(world, ['%3AUP%3C'])).Kind).toEqual({
      id: '%3AUP%3C',
      type: 'rich_text',
      rich_text: [],
    });
    world.retype(BERTHS, 'Kind', 'number');
    expect((await schema(world)).Kind?.number).toEqual({ format: 'number' });
  });

  it('deletes a property, refused or left out when named afterwards', async () => {
    const { world } = open();
    world.deleteColumn(BERTHS, 'Kind');
    expect(Object.keys(await schema(world))).toEqual(['Name', 'Free']);
    expect(refusal(await query(world, {}, BERTHS, ['%3AUP%3C']))).toEqual(INVALID);
    world.set({ deletedNamed: 'left_out' });
    expect(Object.keys(await names(world, ['title', '%3AUP%3C']))).toEqual(['Name']);
    expect(refusal(await query(world, {}, BERTHS, ['never']))).toEqual(INVALID);
  });

  it('deletes a property and makes a new one of the same name', async () => {
    const { world } = open();
    world.recreateColumn(BERTHS, 'Kind');
    const kind = (await schema(world)).Kind as JsonObject;
    expect(kind.id).not.toBe('%3AUP%3C');
    expect((await names(world, [kind.id as string])).Kind?.select).toBeNull();
    expect(refusal(await query(world, {}, BERTHS, ['%3AUP%3C']))).toEqual(INVALID);
  });

  it('trashes a row, also the one a cursor stands behind', async () => {
    const { world } = open();
    const first = await query(world, { page_size: 2 }, BERTHS);
    world.deleteRow(BERTHS, ids(first)[1] as string);
    const next = await query(world, { page_size: 2, start_cursor: cursorOf(first) }, BERTHS);
    expect(ids(next)).toEqual([berthRow(3), berthRow(4)]);
    const found = await search(world, { query: 'North' });
    expect(ids(found)).not.toContain(ids(first)[1]);
  });

  it('creates and edits a row', async () => {
    const { world } = open();
    const id = notionId('berth/new');
    world.createRow(BERTHS, { id, created: '2026-05-01T08:00:00.000Z', values: { Free: true } });
    world.editRow(BERTHS, berthRow(1), { Free: false }, '2026-05-01T09:00:00.000Z');
    const page = await query(world, {}, BERTHS, ['fr%2Fee']);
    expect(ids(page).at(-1)).toBe(id);
    expect(results(page)[0]).toMatchObject({
      id: berthRow(1),
      last_edited_time: '2026-05-01T09:00:00.000Z',
      properties: { Free: { checkbox: false } },
    });
  });

  it('stops sharing a table', async () => {
    const { world } = open();
    const cursor = cursorOf(await query(world));
    world.unshare(BERTH_LOG);
    expect((await query(world, { start_cursor: cursor })).status).toBe(404);
    const found = await search(world, { filter: { property: 'object', value: 'data_source' } });
    expect(ids(found)).toEqual([BERTHS]);
  });

  it('adds an option', async () => {
    const { world } = open();
    world.addOption(BERTHS, 'Kind', 'Visitor');
    const select = (await schema(world)).Kind?.select as JsonObject;
    expect((select.options as JsonObject[]).map((option) => option.name)).toEqual([
      'Guest',
      'Resident',
      'Visitor',
    ]);
  });

  it('renames an option, in the rows too', async () => {
    const { world } = open();
    world.renameOption(BERTHS, 'Kind', 'Guest', 'Caller');
    const select = (await schema(world)).Kind?.select as JsonObject;
    expect((select.options as JsonObject[])[0]).toMatchObject({ id: 'k1', name: 'Caller' });
    expect((await names(world, ['%3AUP%3C'])).Kind?.select).toMatchObject({
      id: 'k1',
      name: 'Caller',
    });
  });

  it('gives every world its own data', async () => {
    const fake: NotionFake = makeNotionFake();
    fake.world().deleteRow(BERTHS, berthRow(1));
    expect(results(await query(fake.world(), {}, BERTHS))).toHaveLength(4);
  });
});

/** Every page of one list, by a GET with a cursor in its address or a POST with one in its body. */
async function every(
  world: NotionWorld,
  path: string,
  body?: JsonObject,
  more = '',
): Promise<Answer[]> {
  const pages: Answer[] = [];
  let cursor: string | null = null;
  do {
    const sent: Sent =
      body === undefined
        ? {
            url: `${path}?page_size=100${cursor === null ? '' : `&start_cursor=${cursor}`}${more}`,
          }
        : {
            url: path,
            body: { ...body, ...(cursor !== null && { start_cursor: cursor }) },
          };
    const page = await ask(world, sent);
    expect(page.status).toBe(200);
    pages.push(page);
    cursor = page.body.next_cursor as string | null;
    expect(page.body.has_more).toBe(cursor !== null);
  } while (cursor !== null && pages.length < 200);
  return pages;
}

describe('short pages', () => {
  const lists: [string, JsonObject | undefined, number][] = [
    ['/v1/search', { filter: { property: 'object', value: 'page' } }, 464],
    [queryUrl(BERTH_LOG), PLAIN, 150],
    ['/v1/users', undefined, 4],
    [`/v1/pages/${berthLogRow(0)}/properties/no%3Ats`, undefined, 3],
  ];

  it.each(lists)('are full without the option: %s', async (path, body, all) => {
    const pages = await every(open().world, path, body);
    expect(pages.map((page) => results(page).length)).toEqual(
      Array.from({ length: Math.ceil(all / 100) }, (_, i) => Math.min(100, all - i * 100)),
    );
  });

  it.each(lists)('hold fewer than asked, one none, by a fixed seed: %s', async (...list) => {
    const [path, body, all] = list;
    const pages = await every(open({ shortPages: true }).world, path, body);
    const sizes = pages.map((page) => results(page).length);
    const seen = pages.flatMap(results);
    expect(seen).toHaveLength(all);
    expect(seen).toEqual((await every(open().world, path, body)).flatMap(results));
    expect(sizes[0]).toBeLessThan(Math.min(100, all));
    // The second page is the only empty one, and its cursor is a new one.
    expect(sizes.flatMap((size, i) => (size === 0 ? [i] : []))).toEqual([1]);
    expect(cursorOf(pages[1] as Answer)).not.toBe(cursorOf(pages[0] as Answer));
    const again = await every(open({ shortPages: true }).world, path, body);
    expect(again.map((page) => results(page).length)).toEqual(sizes);
  });
});

describe('unreadable tables', () => {
  const [name] = [column('Name', 'title', 'title')];
  const linked = (target: string) => ({
    ...column('Links', 'relation'),
    config: { data_source_id: target },
  });
  const tables = (readable: boolean): FakeTable[] => [
    VALUES,
    {
      ...VALUES,
      id: notionId('closed/table'),
      databaseId: notionId('closed/database'),
      columns: [name],
      rows: [{ id: notionId('closed/row'), created: '2026-03-02T08:00:00.000Z' }],
      ...(!readable && { readable: false }),
    },
    {
      ...VALUES,
      id: notionId('open/table'),
      databaseId: notionId('open/database'),
      columns: [name, linked(notionId('closed/table'))],
      rows: [],
    },
  ];
  const databases = [{ id: notionId('closed/database'), title: 'Closed' }];
  const closed = notionId('closed/table');

  it.each([true, false])('readable %s', async (readable) => {
    const { fake, world } = open({ tables: tables(readable), databases });
    const database = await ask(world, {
      url: `/v1/databases/${notionId('closed/database')}`,
    });
    expect(database.body.data_sources).toEqual([{ id: closed, name: 'Linked' }]);
    const found = await every(world, '/v1/search', {});
    const seen = found.flatMap(ids);
    expect(seen.includes(closed)).toBe(readable);
    expect(seen.includes(notionId('closed/row'))).toBe(readable);
    const status = readable ? 200 : 404;
    for (const sent of [
      { url: `/v1/data_sources/${closed}` },
      { url: queryUrl(closed), body: {} },
      { url: `/v1/pages/${notionId('closed/row')}/properties/title` },
    ]) {
      expect((await ask(world, sent)).status).toBe(status);
    }
    const columns = Object.keys(await schema(world, notionId('open/table')));
    expect(columns).toEqual(readable ? ['Name', 'Links'] : ['Name']);
    expect(fake.objects.map((object) => object.key).includes(closed)).toBe(readable);
  });
});

describe('mentions', () => {
  const piece = (i: number, mention: JsonObject): JsonObject => ({
    type: 'mention',
    mention,
    plain_text: `@${i}`,
    href: null,
    annotations: ANNOTATIONS,
  });
  const mentioned: Record<string, JsonObject> = {
    date: { start: '2026-01-01', end: null, time_zone: null },
    page: { id: notionId('page') },
    user: { object: 'user', id: notionId('user') },
  };
  const of = (i: number, type: string): JsonObject =>
    piece(i, { type, [type]: mentioned[type] as JsonObject });
  const many = (n: number, type: string) => Array.from({ length: n }, (_, i) => of(i, type));
  const pieces = [...many(30, 'date'), ...many(20, 'page'), ...many(20, 'user')];
  const table: FakeTable = {
    ...VALUES,
    rows: [
      {
        id: ROW,
        created: '2026-03-02T08:00:00.000Z',
        values: { Name: pieces },
      },
    ],
  };
  const titleOf = async (options: NotionOptions) => {
    const { world } = open({ ...options, tables: [table] });
    const page = await query(world, {}, LINKED);
    return propertiesOf(results(page)[0]).Name?.title as JsonObject[];
  };

  it('counts pages and people only, and leaves out those past 25', async () => {
    expect(await titleOf({})).toEqual(pieces.slice(0, 55));
  });

  it('keeps those past 25 as Untitled, by option', async () => {
    const shown = await titleOf({ mentionsPastCut: 'untitled' });
    expect(shown).toHaveLength(pieces.length);
    expect(shown.slice(0, 55)).toEqual(pieces.slice(0, 55));
    expect(shown.slice(55).map((one) => one.plain_text)).toEqual(Array(15).fill('Untitled'));
    expect(shown.slice(55).map((one) => one.mention)).toEqual(
      pieces.slice(55).map((one) => one.mention),
    );
  });
});

describe('cut at 100', () => {
  const options = Array.from({ length: 120 }, (_, i) => ({
    id: `o${i}`,
    name: `n${i}`,
    color: 'blue',
  }));
  const files = Array.from({ length: 101 }, (_, i) => ({
    name: `f${i}`,
    type: 'external',
    external: { url: `https://files.example.com/${i}` },
  }));
  const texts = richText(...Array.from({ length: 101 }, (_, i) => `${i};`));
  const sums = Array.from({ length: 130 }, (_, i) => ({ type: 'number', number: i }));
  const table: FakeTable = {
    ...VALUES,
    columns: [
      column('Name', 'title', 'title'),
      { ...column('Tags', 'multi_select'), config: { options } },
      column('Files', 'files'),
      column('Shown', 'rollup'),
    ],
    rows: [
      {
        id: ROW,
        created: '2026-03-02T08:00:00.000Z',
        values: {
          Name: texts,
          Tags: options,
          Files: files,
          Shown: { type: 'array', array: sums, function: 'show_original' },
        },
      },
    ],
  };

  it.each([true, false])('by option %s, without a sign', async (cutAtHundred) => {
    const { world } = open({ cutAtHundred, tables: [table] });
    const page = await query(world, {}, LINKED, ['title', 'tags', 'files', 'shown']);
    const row = propertiesOf(results(page)[0]);
    expect(row.Name?.title).toHaveLength(cutAtHundred ? 100 : 101);
    expect(row.Tags?.multi_select).toHaveLength(cutAtHundred ? 100 : 120);
    expect(row.Files?.files).toHaveLength(cutAtHundred ? 100 : 101);
    expect(row.Shown?.rollup).toEqual({
      type: 'array',
      array: cutAtHundred ? sums.slice(0, 100) : sums,
      function: 'show_original',
    });
    expect(Object.keys(row.Name ?? {})).toEqual(['id', 'type', 'title']);
    // The property endpoint pages a title, and gives options and files in one item.
    const title = await every(world, `/v1/pages/${ROW}/properties/title`);
    expect(title.flatMap(results)).toHaveLength(101);
    const shown = await every(world, `/v1/pages/${ROW}/properties/shown`);
    expect(shown.flatMap(results)).toHaveLength(130);
    const tags = await ask(world, {
      url: `/v1/pages/${ROW}/properties/tags`,
    });
    expect(tags.body.multi_select).toHaveLength(cutAtHundred ? 100 : 120);
  });
});

describe('empty forms', () => {
  const types = [
    'formula',
    'button',
    'unique_id',
    'created_by',
    'created_time',
    'last_edited_by',
    'last_edited_time',
  ];
  const table: FakeTable = {
    ...VALUES,
    columns: types.map((type) => column(type, type, type)),
    rows: [
      {
        id: ROW,
        created: '2026-03-02T08:00:00.000Z',
        edited: '2026-03-03T09:00:00.000Z',
      },
    ],
  };
  const someone = { object: 'user', id: notionId('user/1') };
  const empty: Record<string, Json> = {
    formula: { type: 'number', number: null },
    button: {},
    unique_id: { prefix: null, number: null },
    created_by: someone,
    created_time: '2026-03-02T08:00:00.000Z',
    last_edited_by: someone,
    last_edited_time: '2026-03-03T09:00:00.000Z',
  };

  it('stand where a row leaves a value out, in the row and on the property endpoint', async () => {
    const { world } = open({ tables: [table] });
    const row = propertiesOf(results(await query(world, {}, LINKED, types))[0]);
    for (const type of types) {
      expect([type, row[type]?.[type]]).toEqual([type, empty[type]]);
      const item = await ask(world, {
        url: `/v1/pages/${ROW}/properties/${type}`,
      });
      expect([type, item.body[type]]).toEqual([type, empty[type]]);
    }
  });

  it('carry the members the vendor requires', async () => {
    const { world } = open();
    const source = (await ask(world, { url: `/v1/data_sources/${BERTHS}` })).body;
    expect(source).toMatchObject({
      is_inline: false,
      database_type: null,
      public_url: null,
    });
    expect(source).not.toHaveProperty('is_archived');
    const columns = source.properties as Record<string, JsonObject>;
    expect(Object.values(columns).map((one) => one.description)).toEqual([null, null, null]);
    const select = columns.Kind?.select as JsonObject;
    expect((select.options as JsonObject[]).map((one) => one.description)).toEqual([null, null]);
    const database = await ask(world, {
      url: `/v1/databases/${BERTHS_DATABASE}`,
    });
    for (const member of [
      'is_inline',
      'database_type',
      'is_locked',
      'show_data_source_title',
      'created_time',
      'last_edited_time',
      'icon',
      'cover',
      'public_url',
    ]) {
      expect(database.body).toHaveProperty(member);
    }
    const me = (await ask(world, { url: '/v1/users/me' })).body;
    expect(me.bot).toHaveProperty('workspace_limits.max_file_upload_size_in_bytes');
    const [first] = results(await query(world, {}, BERTHS));
    const [text] = (propertiesOf(first).Name?.title ?? []) as JsonObject[];
    expect(text?.annotations).toEqual(ANNOTATIONS);
  });
});

describe('a changed type', () => {
  it.each([
    ['status', { default_option: null, options: [], groups: [] }],
    ['unique_id', { prefix: null }],
    ['formula', { expression: '' }],
  ])('has the members the vendor requires: %s', async (type, config) => {
    const { world } = open();
    world.retype(BERTHS, 'Kind', type);
    expect((await schema(world)).Kind).toMatchObject({ type, [type]: config });
  });
});

describe('rollup items', () => {
  const rollup = (type: string, value: Json) => ({
    type,
    [type]: value,
    function: 'sum',
  });
  const withSum = (value: Json, items?: JsonObject[]): FakeTable => ({
    ...VALUES,
    columns: [column('Name', 'title', 'title'), column('Sum', 'rollup')],
    rows: [
      {
        id: ROW,
        created: '2026-03-02T08:00:00.000Z',
        values: { Sum: value },
        ...(items && { items: { Sum: items } }),
      },
    ],
  });

  it('are asked of a calculated rollup when the fake is made', () => {
    for (const value of [rollup('number', 1), rollup('date', null)]) {
      expect(() => makeNotionFake({ tables: [withSum(value)] })).toThrow(/no items/);
      expect(() => makeNotionFake({ tables: [withSum(value, links)] })).not.toThrow();
      const { world } = open({
        tables: [withSum({ type: 'array', array: [] })],
      });
      const created = '2026-03-02T08:00:00.000Z';
      const bare = { id: notionId('other'), created };
      expect(() => world.createRow(LINKED, { ...bare, values: { Sum: value } })).toThrow();
      expect(() => world.editRow(LINKED, ROW, { Sum: value }, created)).toThrow(/no items/);
    }
  });

  const relation = {
    ...column('Links', 'relation'),
    config: { data_source_id: notionId('hidden/target') },
  };
  const over = (relationName: JsonObject): FakeTable => ({
    ...VALUES,
    columns: [
      column('Name', 'title', 'title'),
      relation,
      { ...column('Shown', 'rollup'), config: relationName },
    ],
    rows: [
      {
        id: ROW,
        created: '2026-03-02T08:00:00.000Z',
        values: {
          Shown: { type: 'array', array: numbers, function: 'show_original' },
        },
      },
    ],
  });
  const target: FakeTable = {
    ...VALUES,
    id: notionId('hidden/target'),
    columns: [column('Name', 'title', 'title')],
    rows: [],
    shared: false,
  };
  const item = `/v1/pages/${ROW}/properties/shown`;

  it.each<JsonObject>([{ relation_property_id: 'links' }, { relation_property_name: 'Links' }])(
    'leaves a rollup over a hidden relation in the schema, or out by option: %j',
    async (config) => {
      for (const hideRollups of [false, true]) {
        const { world } = open({ hideRollups, tables: [over(config), target] });
        const columns = Object.keys(await schema(world, LINKED));
        expect(columns).toEqual(hideRollups ? ['Name'] : ['Name', 'Shown']);
        expect((await ask(world, { url: item })).status).toBe(hideRollups ? 404 : 200);
      }
    },
  );

  it.each([true, false])('refuses a rollup over unreadable pages by option %s', async (on) => {
    const tables = [over({ relation_property_id: 'links' }), target];
    const { world } = open({ refuseRollups: on, tables });
    const answer = await ask(world, { url: item });
    expect(refusal(answer)).toEqual(on ? INVALID : [200, undefined]);
    // A rollup whose pages can be read answers either way.
    const read = [over({ relation_property_id: 'links' }), { ...target, shared: true }];
    const other = open({ refuseRollups: on, tables: read }).world;
    expect((await ask(other, { url: item })).status).toBe(200);
  });
});

describe('encoding', () => {
  const once = 'fr%2Fee';
  const twice = 'fr%252Fee';
  const takes: [NotionOptions['idEncoding'], boolean, boolean][] = [
    [undefined, true, false],
    ['once', true, false],
    ['twice', false, true],
    ['both', true, true],
  ];

  it.each(takes)('takes an id in filter_properties by option %s', async (idEncoding, a, b) => {
    const { world } = open(idEncoding === undefined ? {} : { idEncoding });
    for (const [given, taken] of [
      [once, a],
      [twice, b],
      // Without a `%` there is one writing only, and a name is taken in every case.
      ['title', true],
      ['Free', true],
    ] as const) {
      const answer = await query(world, {}, BERTHS, [given]);
      expect([given, answer.status]).toEqual([given, taken ? 200 : 400]);
    }
  });

  it('leaves a deleted id out in the writing the option takes', async () => {
    const { world } = open({ idEncoding: 'twice', deletedNamed: 'left_out' });
    world.deleteColumn(BERTHS, 'Free');
    expect((await query(world, {}, BERTHS, [twice])).status).toBe(200);
    expect((await query(world, {}, BERTHS, [once])).status).toBe(400);
  });
});

describe('partial results', () => {
  it.each([true, false])('by option %s', async (partialResults) => {
    const { world } = open({ partialResults });
    const rows = (await pagesOf(world, {}, BERTHS)).flatMap(results);
    const short = rows.filter((row) => Object.keys(row).join() === 'object,id');
    expect(short).toEqual(partialResults ? [{ object: 'page', id: berthRow(2) }] : []);
    const found = await every(world, '/v1/search', {
      filter: { property: 'object', value: 'data_source' },
    });
    const sources = found.flatMap(results);
    const few = sources.filter((one) => Object.keys(one).join() === 'object,id,properties');
    expect(few.map((one) => one.id)).toEqual(partialResults ? [BERTH_LOG] : []);
    const source = await ask(world, { url: `/v1/data_sources/${BERTH_LOG}` });
    expect(Object.keys(source.body).length === 3).toBe(partialResults);
  });
});

describe('rate limits', () => {
  const url = '/v1/users/me';
  const reply = (world: NotionWorld) => world.answer(request({ url }), new Set([NOTION_TOKEN]));

  it('are none without the option', async () => {
    const { world } = open();
    for (let i = 0; i < 5; i += 1) expect((await ask(world, { url })).status).toBe(200);
  });

  it('refuses the n-th request with 429 or 529 and Retry-After', async () => {
    const { world } = open({
      limited: [
        { at: 2, status: 429, retryAfter: 7 },
        { at: 3, status: 529, retryAfter: 90 },
        {
          at: 4,
          status: 429,
          retryAfter: 1,
          reason: 'public_api_request_blocked',
        },
      ],
    });
    expect((await ask(world, { url })).status).toBe(200);
    const slow = await reply(world);
    expect(slow).toMatchObject({
      status: 429,
      headers: { 'retry-after': '7' },
    });
    expect(JSON.parse(String((slow as { body: string }).body))).toMatchObject({
      object: 'error',
      status: 429,
      code: 'rate_limited',
      additional_data: {
        retry_after: '7',
        rate_limit_reason: 'public_api_request_rate_limit',
      },
    });
    const busy = await ask(world, { url });
    expect(refusal(busy)).toEqual([529, 'service_overload']);
    expect(busy.body.additional_data).toEqual({ retry_after: '90' });
    const blocked = await ask(world, { url });
    expect(blocked.body.additional_data).toMatchObject({
      rate_limit_reason: 'public_api_request_blocked',
    });
    expect((await ask(world, { url })).status).toBe(200);
  });

  it('gives the advice of a 503 as a list of texts', async () => {
    const { world } = open({ unavailableOver: 50 });
    const over = await query(world);
    expect(over.body.additional_data).toEqual({
      retry_guidance: ['Use exponential backoff with jitter', 'Reduce page_size'],
    });
  });
});

describe('tables that change', () => {
  const made = (n: number, database = 'one'): FakeTable => ({
    id: notionId(`made/${n}`),
    databaseId: notionId(`made/${database}`),
    name: `Made ${n}`,
    columns: [{ name: 'Name', id: 'title', type: 'title' }],
    rows: [{ id: notionId(`made/row/${n}`), created: '2026-03-02T08:00:00.000Z' }],
    since: { at: '2026-04-01T10:05:30.000Z', ids: [] },
  });
  const ONE = { id: notionId('made/one'), title: 'One' };
  const TWO = { id: notionId('made/two'), title: 'Two' };
  const start = (options: NotionOptions = {}) =>
    open({ tables: [made(1), made(2), made(3)], databases: [ONE, TWO], ...options }).world;
  const find = (world: NotionWorld, more: JsonObject = {}, value = 'data_source') =>
    ask(world, {
      url: '/v1/search',
      body: {
        filter: { property: 'object', value },
        sort: { timestamp: 'last_edited_time', direction: 'ascending' },
        ...more,
      },
    });
  const listed = async (world: NotionWorld, database: { id: string }) => {
    const { status, body } = await ask(world, { url: `/v1/databases/${database.id}` });
    return status === 200 ? (body.data_sources as JsonObject[]).map((one) => one.name) : status;
  };
  const parentOf = async (world: NotionWorld, n: number) =>
    (await ask(world, { url: `/v1/data_sources/${notionId(`made/${n}`)}` })).body.parent;

  it('makes one, in a database that is there or in a new one', async () => {
    const world = start();
    world.createTable(made(4));
    world.createTable(made(5, 'new'), { id: notionId('made/new'), title: 'New' });
    expect(await listed(world, ONE)).toEqual(['Made 1', 'Made 2', 'Made 3', 'Made 4']);
    expect(await listed(world, { id: notionId('made/new') })).toEqual(['Made 5']);
    expect(ids(await find(world))).toHaveLength(5);
    expect(ids(await find(world, {}, 'page'))).toContain(notionId('made/row/5'));
  });

  it('moves one with its pages, and a database without tables is a 404', async () => {
    const world = start({ tables: [{ ...made(1), parent: { type: 'page_id', page_id: 'x' } }] });
    expect(await listed(world, TWO)).toBe(404);
    world.moveTable(notionId('made/1'), TWO.id);
    expect(await listed(world, ONE)).toBe(404);
    expect(await listed(world, TWO)).toEqual(['Made 1']);
    expect(await parentOf(world, 1)).toEqual({ type: 'database_id', database_id: TWO.id });
    const [row] = results(await find(world, {}, 'page'));
    expect(row?.parent).toMatchObject({ database_id: TWO.id });
  });

  it('renames one, and sorts by the time of its edit', async () => {
    const world = start();
    const [first = ''] = ids(await find(world));
    world.editTable(first, '2026-04-01T00:00:00.000Z');
    world.renameTable(first, 'Other');
    expect(ids(await find(world)).at(-1)).toBe(first);
    const { body } = await ask(world, { url: `/v1/data_sources/${first}` });
    expect(body).toMatchObject({ last_edited_time: '2026-04-01T00:00:00.000Z' });
    expect(body.title).toEqual(richText('Other'));
    expect(await listed(world, ONE)).toContain('Other');
  });

  it('throws one away: only its own address still answers', async () => {
    const world = start();
    const id = notionId('made/2');
    world.trashTable(id);
    expect(ids(await find(world))).not.toContain(id);
    expect(ids(await find(world, {}, 'page'))).not.toContain(notionId('made/row/2'));
    expect(await listed(world, ONE)).toEqual(['Made 1', 'Made 3']);
    const { status, body } = await ask(world, { url: `/v1/data_sources/${id}` });
    expect([status, body.in_trash]).toEqual([200, true]);
    expect((await ask(world, { url: queryUrl(id), body: PLAIN })).status).toBe(404);
  });

  it('does not change the tables another world starts with', async () => {
    const fake = makeNotionFake({ tables: [made(1)], databases: [ONE, TWO] });
    const world = fake.world();
    world.renameTable(notionId('made/1'), 'Other');
    world.moveTable(notionId('made/1'), TWO.id);
    world.createTable(made(2, 'new'), { id: notionId('made/new'), title: 'New' });
    expect(await listed(fake.world(), ONE)).toEqual(['Made 1']);
    expect(await listed(fake.world(), { id: notionId('made/new') })).toBe(404);
  });

  it('passes one over by position, and never by the last one given', async () => {
    for (const byPosition of [false, true]) {
      const world = start({ byPosition });
      const all = ids(await find(world));
      const first = await find(world, { page_size: 1 });
      expect(ids(first)).toEqual([all[0]]);
      world.editTable(all[0] as string, '2026-04-01T00:00:00.000Z');
      const rest: string[] = [];
      let cursor: string | null = cursorOf(first);
      while (cursor !== null) {
        const page: Answer = await find(world, { page_size: 1, start_cursor: cursor });
        rest.push(...ids(page));
        cursor = page.body.next_cursor as string | null;
      }
      expect(rest).toEqual(byPosition ? [all[2], all[0]] : [all[1], all[2], all[0]]);
    }
  });
});
