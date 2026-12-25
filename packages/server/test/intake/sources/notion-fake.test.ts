// The made-up Notion of fakes/notion.ts answers as the vendor does and is at least as strict: these
// tests talk to it over its `answer`, without a server.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { describe, expect, it } from 'vitest';
import {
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
    expect(propertiesOf(first).Name?.title).toEqual([
      { type: 'text', plain_text: `${ids(page)[0]} more`, href: null },
    ]);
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

  it('cuts a text at 25 mentions in the row without a sign, never by its length', async () => {
    const pieces: JsonObject[] = Array.from({ length: 27 }, (_, i) => [
      { type: 'mention', plain_text: `@${i}`, href: null },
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
