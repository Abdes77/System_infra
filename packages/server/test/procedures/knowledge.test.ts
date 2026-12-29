// The knowledge base's procedures (step TKNWS09; docs/design/part-37.md section 4; autobuild/SPEC.md
// Q37.8): who may call them (the feature keys `knowledge.core` and `knowledge.crawl`, the grant
// `customize`, `knowledge.search` for every member), each procedure's happy path, the refusals
// `knowledge_url_refused`, `knowledge_one_source`, `knowledge_crawl_running`,
// `knowledge_crawl_limit` (the fourth crawl of a site in a UTC day, also after `remove` and `add`
// again) and `knowledge_item_limit`, a stale version `CONFLICT`, an id of another workspace
// `NOT_FOUND` with nothing changed, no answer holding a person id, a job payload or a page's text,
// and `knowledge.search` returning only the caller's workspace's facts. One world for every case:
// three workspaces seeded once, rows the API never writes seeded with plain SQL.
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestSession } from '../../src/testing.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Issue {
  path: string;
  code: string;
  message?: string;
}
interface Source {
  id: string;
  kind: string;
  url: string;
  host: string;
  status: string;
  lastCrawlAt: string | null;
  lastErrorCode: string | null;
  pagesFound: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}
interface Item {
  id: string;
  sourceId: string | null;
  origin: string;
  category: string;
  title: string;
  content: string;
  quote: string | null;
  pageUrl: string | null;
  audience: string;
  takenAt: string | null;
  pinned: boolean;
  archived: boolean;
  edited: boolean;
  position: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}
interface Fact {
  id: string;
  category: string;
  title: string;
  content: string;
}

const SOURCE_KEYS = [
  'confirmedAt',
  'createdAt',
  'host',
  'id',
  'kind',
  'lastCrawlAt',
  'lastErrorCode',
  'pagesFound',
  'status',
  'updatedAt',
  'url',
  'version',
];
const ITEM_KEYS = [
  'archived',
  'audience',
  'category',
  'content',
  'createdAt',
  'edited',
  'id',
  'origin',
  'pageUrl',
  'pinned',
  'position',
  'quote',
  'sourceId',
  'takenAt',
  'title',
  'updatedAt',
  'version',
];
const ADMIN_PROCEDURES = [
  'knowledge.sources.list',
  'knowledge.sources.add',
  'knowledge.sources.remove',
  'knowledge.sources.crawl',
  'knowledge.profile.get',
  'knowledge.profile.update',
  'knowledge.items.list',
  'knowledge.items.create',
  'knowledge.items.update',
  'knowledge.items.archive',
  'knowledge.items.pin',
];
const PROCEDURES = [...ADMIN_PROCEDURES, 'knowledge.search'];
/**
 * The words of a page the crawl read: they travel in the job's event (planted in the outbox of
 * `ws` below, as the crawl writes it), never in an answer.
 */
const PAGE_TEXT = 'planted page text 5c1e9a: every roof inspected by a licensed crew';

const app = testApp();
/** Both knowledge keys. */
let ws: Workspace;
/** `knowledge.core` only: the source procedures answer like an unknown path. */
let other: Workspace;
/** No knowledge key at all. */
let plain: Workspace;
/** A source and a fact of `other`, seeded with plain SQL. */
let otherSourceId: string;
let otherItemId: string;

const call = <T = unknown>(path: string, input?: unknown, w: Workspace = ws, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));
const issuesOf = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []) as Issue[];

/** Runs SQL in the workspace as the migrator (`$1` is the tenant id). */
async function sql<R = Record<string, unknown>>(
  w: Workspace,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = (await c.query(text, [w.tenantId, ...params])) as R[];
    await c.query('commit');
    return rows;
  });
}

/** The crawl of a source ended (what the job does at the end), so another may be asked for. */
const crawlDone = (w: Workspace, id: string) =>
  sql(
    w,
    `update tenant.knowledge_sources set status = 'ready', last_crawl_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );

/** The answer holds no person id, no job payload, no page text and no stored-only column. */
function expectNothingPrivate(value: unknown): void {
  const text = JSON.stringify(value);
  for (const w of [ws, other]) {
    for (const m of Object.values(w.members)) expect(text, 'a person id').not.toContain(m.userId);
  }
  for (const key of [
    'editedBy',
    'edited_by',
    'createdBy',
    'updatedBy',
    'crawlStartedAt',
    'payload',
    'urlHash',
    'contentHash',
    '"key"',
    '"text"',
  ]) {
    expect(text, key).not.toContain(key);
  }
  expect(text, 'page text').not.toContain(PAGE_TEXT);
}

const expectSourceShape = (s: Source) => {
  expect(Object.keys(s).sort()).toEqual(SOURCE_KEYS);
  expectNothingPrivate(s);
};
const expectItemShape = (i: Item) => {
  expect(Object.keys(i).sort()).toEqual(ITEM_KEYS);
  expectNothingPrivate(i);
};

beforeAll(async () => {
  [ws, other, plain] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  // The runtime of a tenant is cached by the request path: the keys are set before any call.
  await Promise.all([
    grantFeatures(ws.tenantId, ['knowledge.core', 'knowledge.crawl']),
    grantFeatures(other.tenantId, ['knowledge.core']),
  ]);
  const [source] = await sql<{ id: string }>(
    other,
    `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
     values ($1::uuid, gen_random_uuid(), 'https://other-roofing.example.com/',
             'other-roofing.example.com', 'ready')
     returning id::text`,
  );
  otherSourceId = String(source?.id);
  const [item] = await sql<{ id: string }>(
    other,
    `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content)
     values ($1::uuid, gen_random_uuid(), 'manual', 'services', 'Otherco slate roofs',
             'Otherco lays slate roofs and copper gutters.')
     returning id::text`,
  );
  otherItemId = String(item?.id);
}, 120_000);

describe('who may call the procedures', () => {
  it('answers NOT_FOUND for every procedure to a workspace without the knowledge keys, like an unknown path', async () => {
    for (const path of PROCEDURES) {
      const res = await call(path, undefined, plain);
      expect(res.status, path).toBe(404);
    }
  });

  it('answers NOT_FOUND for the source procedures to a workspace with knowledge.core only', async () => {
    for (const path of PROCEDURES.filter((p) => p.startsWith('knowledge.sources.'))) {
      const res = await call(path, undefined, other);
      expect(res.status, path).toBe(404);
    }
    const items = await call<{ items: Item[] }>('knowledge.items.list', {}, other);
    expect(items.status).toBe(200);
    expect(items.data.items.map((i) => i.id)).toEqual([otherItemId]);
  });

  it('answers FORBIDDEN to a member without the grant customize on every admin procedure, and writes nothing', async () => {
    const sales = ws.members.sales.session;
    const inputs: Record<string, unknown> = {
      'knowledge.sources.list': undefined,
      'knowledge.sources.add': { url: 'https://forbidden.example.com/' },
      'knowledge.sources.remove': { id: otherSourceId, expectedVersion: 1 },
      'knowledge.sources.crawl': { id: otherSourceId },
      'knowledge.profile.get': undefined,
      'knowledge.profile.update': { expectedVersion: null, fields: { phone: '+1 555 010 0100' } },
      'knowledge.items.list': {},
      'knowledge.items.create': { category: 'faq', title: 'Forbidden', content: 'Forbidden.' },
      'knowledge.items.update': { id: otherItemId, expectedVersion: 1, title: 'Forbidden' },
      'knowledge.items.archive': { id: otherItemId, expectedVersion: 1, archived: true },
      'knowledge.items.pin': { id: otherItemId, expectedVersion: 1, pinned: true },
    };
    for (const path of ADMIN_PROCEDURES) {
      const res = await call(path, inputs[path], ws, sales);
      expect(res.status, path).toBe(403);
    }
    const sources = await sql(
      ws,
      'select id from tenant.knowledge_sources where tenant_id = $1::uuid',
    );
    const items = await sql(ws, 'select id from tenant.knowledge_items where tenant_id = $1::uuid');
    const profile = await sql(
      ws,
      'select version from tenant.knowledge_profile where tenant_id = $1::uuid',
    );
    expect(sources).toEqual([]);
    expect(items).toEqual([]);
    expect(profile).toEqual([]);
  });

  it('lets a member without customize call knowledge.search', async () => {
    const res = await call<{ facts: Fact[] }>(
      'knowledge.search',
      { query: 'roofs' },
      ws,
      ws.members.sales.session,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ facts: [] });
  });
});

describe('knowledge.sources', () => {
  const host = `${unique('site')}.example.com`;
  let sourceId = '';

  it('refuses an address the gate would not call (knowledge_url_refused) and writes nothing', async () => {
    for (const url of ['https://10.0.0.1/', 'http://localhost/', 'ftp://files.example.com/']) {
      const res = await call('knowledge.sources.add', { url });
      expect(res.status, url).toBe(422);
      expect(issuesOf(res.data).map((i) => [i.path, i.code])).toEqual([
        ['url', 'knowledge_url_refused'],
      ]);
    }
    expect(
      await sql(ws, 'select id from tenant.knowledge_sources where tenant_id = $1::uuid'),
    ).toEqual([]);
  });

  it('adds the website with its first crawl queued, lists it, and refuses a second source (knowledge_one_source)', async () => {
    const added = await call<Source>('knowledge.sources.add', { url: `http://${host}/about` });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    expectSourceShape(added.data);
    expect(added.data).toMatchObject({
      kind: 'website',
      url: `https://${host}/about`,
      host,
      status: 'queued',
      lastCrawlAt: null,
      lastErrorCode: null,
      pagesFound: 0,
      version: 1,
      confirmedAt: null,
    });
    sourceId = added.data.id;
    const queued = await sql<{ n: number }>(
      ws,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.knowledge.crawl' and payload->>'sourceId' = $2`,
      [sourceId],
    );
    expect(queued[0]?.n).toBe(1);

    const list = await call<{ sources: Source[] }>('knowledge.sources.list');
    expect(list.status).toBe(200);
    expect(list.data.sources).toEqual([added.data]);

    const second = await call('knowledge.sources.add', { url: 'https://second.example.com/' });
    expect(second.status).toBe(422);
    expect(issuesOf(second.data).map((i) => [i.path, i.code])).toEqual([
      ['url', 'knowledge_one_source'],
    ]);
  });

  it('refuses a crawl while one is queued (knowledge_crawl_running)', async () => {
    const res = await call('knowledge.sources.crawl', { id: sourceId });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data).map((i) => [i.path, i.code])).toEqual([
      ['id', 'knowledge_crawl_running'],
    ]);
  });

  it('answers NOT_FOUND for a source of another workspace and changes nothing of it', async () => {
    const before = await sql(
      other,
      'select * from tenant.knowledge_sources where tenant_id = $1::uuid',
    );
    const crawl = await call('knowledge.sources.crawl', { id: otherSourceId });
    const remove = await call('knowledge.sources.remove', {
      id: otherSourceId,
      expectedVersion: 1,
    });
    expect([crawl.status, remove.status]).toEqual([404, 404]);
    expect(JSON.stringify([crawl.data, remove.data])).not.toContain('other-roofing');
    expect(
      await sql(other, 'select * from tenant.knowledge_sources where tenant_id = $1::uuid'),
    ).toEqual(before);
  });

  it('crawls again when the last crawl ended, at most 3 times a day with the first crawl of add (knowledge_crawl_limit)', async () => {
    await crawlDone(ws, sourceId);
    const second = await call<Source>('knowledge.sources.crawl', { id: sourceId });
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    expectSourceShape(second.data);
    expect(second.data).toMatchObject({ id: sourceId, status: 'queued', version: 2 });

    await crawlDone(ws, sourceId);
    const third = await call<Source>('knowledge.sources.crawl', { id: sourceId });
    expect(third.status, JSON.stringify(third.data)).toBe(200);

    await crawlDone(ws, sourceId);
    const fourth = await call('knowledge.sources.crawl', { id: sourceId });
    expect(fourth.status).toBe(422);
    expect(issuesOf(fourth.data).map((i) => [i.path, i.code])).toEqual([
      ['id', 'knowledge_crawl_limit'],
    ]);
    const [row] = await sql<{ status: string; version: number }>(
      ws,
      'select status, version from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid',
      [sourceId],
    );
    expect(row).toEqual({ status: 'ready', version: 3 });
  });

  it('refuses a stale version (CONFLICT), removes the source, and keeps the day count when it is added again', async () => {
    const stale = await call('knowledge.sources.remove', { id: sourceId, expectedVersion: 1 });
    expect(stale.status).toBe(409);

    const removed = await call('knowledge.sources.remove', { id: sourceId, expectedVersion: 3 });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(removed.data).toEqual({ removed: true });
    expect(
      await sql(ws, 'select id from tenant.knowledge_sources where tenant_id = $1::uuid'),
    ).toEqual([]);

    // The same site again, as typed or as its `www.` twin: the day's 3 crawls are used up.
    for (const url of [`https://${host}/`, `https://www.${host}/`]) {
      const again = await call('knowledge.sources.add', { url });
      expect(again.status, url).toBe(422);
      expect(issuesOf(again.data).map((i) => [i.path, i.code])).toEqual([
        ['url', 'knowledge_crawl_limit'],
      ]);
    }
    expect(
      await sql(ws, 'select id from tenant.knowledge_sources where tenant_id = $1::uuid'),
    ).toEqual([]);

    // Another site has its own count.
    const fresh = await call<Source>('knowledge.sources.add', {
      url: `https://${unique('next')}.example.com/`,
    });
    expect(fresh.status, JSON.stringify(fresh.data)).toBe(200);
    expectSourceShape(fresh.data);
  });
});

describe('knowledge.items', () => {
  let item: Item;

  it('creates a fact, lists it and refuses an invalid one', async () => {
    const created = await call<Item>('knowledge.items.create', {
      category: 'services',
      title: 'Slate roofs',
      content: 'We repair slate roofs and replace broken tiles.',
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    expectItemShape(created.data);
    expect(created.data).toMatchObject({
      sourceId: null,
      origin: 'manual',
      category: 'services',
      title: 'Slate roofs',
      quote: null,
      pageUrl: null,
      audience: 'public',
      takenAt: null,
      pinned: false,
      archived: false,
      edited: false,
      version: 1,
    });
    item = created.data;

    const blank = await call('knowledge.items.create', {
      category: 'faq',
      title: '   ',
      content: 'Something.',
    });
    expect(blank.status).toBe(422);
    expect(issuesOf(blank.data).map((i) => i.code)).toEqual(['knowledge_invalid_title']);
    const category = await call('knowledge.items.create', {
      category: 'gossip',
      title: 'Gossip',
      content: 'Something.',
    });
    expect(category.status).toBeGreaterThanOrEqual(400);
    expect(category.status).toBeLessThan(500);

    const list = await call<{ items: Item[] }>('knowledge.items.list', {});
    expect(list.status).toBe(200);
    expect(list.data.items).toEqual([item]);
    const byCategory = await call<{ items: Item[] }>('knowledge.items.list', { category: 'faq' });
    expect(byCategory.data.items).toEqual([]);
  });

  it('updates a fact and marks it edited, never naming who; a stale version is CONFLICT', async () => {
    const updated = await call<Item>('knowledge.items.update', {
      id: item.id,
      expectedVersion: 1,
      title: 'Slate and tile roofs',
      position: 4,
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    expectItemShape(updated.data);
    expect(updated.data).toMatchObject({
      title: 'Slate and tile roofs',
      position: 4,
      edited: true,
      version: 2,
    });
    const stale = await call('knowledge.items.update', {
      id: item.id,
      expectedVersion: 1,
      title: 'Stale',
    });
    expect(stale.status).toBe(409);
    item = updated.data;
  });

  it('pins and archives a fact; an archived fact is listed only with includeArchived', async () => {
    const pinned = await call<Item>('knowledge.items.pin', {
      id: item.id,
      expectedVersion: 2,
      pinned: true,
    });
    expect(pinned.status, JSON.stringify(pinned.data)).toBe(200);
    expectItemShape(pinned.data);
    expect(pinned.data).toMatchObject({ pinned: true, version: 3 });

    const stalePin = await call('knowledge.items.pin', {
      id: item.id,
      expectedVersion: 2,
      pinned: false,
    });
    expect(stalePin.status).toBe(409);

    const archived = await call<Item>('knowledge.items.archive', {
      id: item.id,
      expectedVersion: 3,
      archived: true,
    });
    expect(archived.status, JSON.stringify(archived.data)).toBe(200);
    expectItemShape(archived.data);
    expect(archived.data).toMatchObject({ archived: true, version: 4 });

    const active = await call<{ items: Item[] }>('knowledge.items.list', {});
    expect(active.data.items).toEqual([]);
    const all = await call<{ items: Item[] }>('knowledge.items.list', { includeArchived: true });
    expect(all.data.items).toEqual([archived.data]);

    const restored = await call<Item>('knowledge.items.archive', {
      id: item.id,
      expectedVersion: 4,
      archived: false,
    });
    expect(restored.status).toBe(200);
    expect(restored.data).toMatchObject({ archived: false, version: 5 });
    item = restored.data;
  });

  it('marks a fact as internal and as public again, and every answer says which it is', async () => {
    const fact = { category: 'policies', title: 'Discounts', content: 'Ten percent at most.' };
    const created = await call<Item>('knowledge.items.create', { ...fact, audience: 'internal' });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    expectItemShape(created.data);
    expect(created.data).toMatchObject({ audience: 'internal', takenAt: null, version: 1 });
    const { id } = created.data;
    const change = (path: string, expectedVersion: number, input: object) =>
      call<Item>(`knowledge.items.${path}`, { id, expectedVersion, ...input });

    // A change that names no audience leaves it as it is.
    const answers = [
      await change('update', 1, { title: 'Discounts we give' }),
      await change('pin', 2, { pinned: true }),
      await change('archive', 3, { archived: true }),
      await change('archive', 4, { archived: false }),
    ];
    expect(answers.map((a) => [a.status, a.data.audience])).toEqual(
      answers.map(() => [200, 'internal']),
    );
    const list = await call<{ items: Item[] }>('knowledge.items.list', { category: 'policies' });
    expect(list.data.items).toEqual([answers[3]?.data]);

    // The search answers a member the fact with its four fields, as before.
    const found = await call<{ facts: Fact[] }>('knowledge.search', { query: 'discounts' });
    expect(found.data.facts).toContainEqual({ ...fact, id, title: 'Discounts we give' });

    for (const audience of ['everyone', null]) {
      expect((await change('update', 5, { audience })).status, String(audience)).toBe(400);
      expect((await call('knowledge.items.create', { ...fact, audience })).status).toBe(400);
    }
    const opened = await change('update', 5, { audience: 'public' });
    expect(opened.data).toMatchObject({ audience: 'public', version: 6 });
    await sql(
      ws,
      `update tenant.knowledge_items set taken_at = '2026-12-01T08:00:00Z'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    );
    const closed = await change('update', 6, { audience: 'internal' });
    expect(closed.data).toMatchObject({
      audience: 'internal',
      takenAt: '2026-12-01T08:00:00.000Z',
      version: 7,
    });
  });

  it('answers NOT_FOUND for a fact of another workspace and changes nothing of it', async () => {
    const before = await sql(
      other,
      'select * from tenant.knowledge_items where tenant_id = $1::uuid',
    );
    const answers = await Promise.all([
      call('knowledge.items.update', { id: otherItemId, expectedVersion: 1, title: 'Taken' }),
      call('knowledge.items.pin', { id: otherItemId, expectedVersion: 1, pinned: true }),
      call('knowledge.items.archive', { id: otherItemId, expectedVersion: 1, archived: true }),
    ]);
    expect(answers.map((a) => a.status)).toEqual([404, 404, 404]);
    expect(JSON.stringify(answers.map((a) => a.data))).not.toContain('Otherco');
    expect(
      await sql(other, 'select * from tenant.knowledge_items where tenant_id = $1::uuid'),
    ).toEqual(before);
  });

  it('answers a website fact with its quote and page, but no page text, key or person', async () => {
    const [source] = await sql<{ id: string }>(
      ws,
      'select id::text from tenant.knowledge_sources where tenant_id = $1::uuid',
    );
    await sql(
      ws,
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
       values ($1::uuid, $2::uuid, repeat('a', 64), 'https://page.example.com/roofs', 'read')`,
      [source?.id],
    );
    await sql(
      ws,
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key)
       values ($1::uuid, gen_random_uuid(), $2::uuid, 'website', 'warranties', 'Roof warranty',
         'Every roof carries a 10-year warranty.', 'a 10-year warranty on every roof',
         'https://page.example.com/roofs', 'warranties:roof-warranty')`,
      [source?.id],
    );
    // The page's text as the crawl hands it to the extraction: in a job's event payload, the only
    // place it is ever written. Marked processed, so no worker takes it.
    await sql(
      ws,
      `insert into tenant.outbox (tenant_id, id, topic, payload, processed_at)
       values ($1::uuid, gen_random_uuid(), 'knowledge.page.changed',
         jsonb_build_object('sourceId', $2::text, 'urlHash', repeat('a', 64),
           'url', 'https://page.example.com/roofs', 'text', $3::text), now())`,
      [source?.id, PAGE_TEXT],
    );
    const sources = await call<{ sources: Source[] }>('knowledge.sources.list');
    expect(sources.status).toBe(200);
    expectNothingPrivate(sources.data);
    const list = await call<{ items: Item[] }>('knowledge.items.list', { category: 'warranties' });
    expect(list.status).toBe(200);
    expectNothingPrivate(list.data);
    expect(list.data.items).toHaveLength(1);
    expectItemShape(list.data.items[0] as Item);
    expect(list.data.items[0]).toMatchObject({
      origin: 'website',
      sourceId: source?.id,
      quote: 'a 10-year warranty on every roof',
      pageUrl: 'https://page.example.com/roofs',
      edited: false,
    });
    expect(JSON.stringify(list.data)).not.toContain('warranties:roof-warranty');
  });
});

describe('knowledge.search', () => {
  it("returns only the caller's workspace's facts, with four fields each", async () => {
    const res = await call<{ facts: Fact[] }>('knowledge.search', {
      query: 'Do you do slate roofs?',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.facts.length).toBeGreaterThan(0);
    for (const fact of res.data.facts) {
      expect(Object.keys(fact).sort()).toEqual(['category', 'content', 'id', 'title']);
    }
    const ids = res.data.facts.map((f) => f.id);
    expect(ids).not.toContain(otherItemId);
    expect(JSON.stringify(res.data)).not.toContain('Otherco');
    expectNothingPrivate(res.data);
    const own = await sql<{ id: string }>(
      ws,
      'select id::text from tenant.knowledge_items where tenant_id = $1::uuid',
    );
    for (const id of ids) expect(own.map((r) => r.id)).toContain(id);

    // The other workspace finds its own fact for the same words, and none of the caller's.
    const theirs = await call<{ facts: Fact[] }>(
      'knowledge.search',
      { query: 'Do you do slate roofs?' },
      other,
    );
    expect(theirs.status).toBe(200);
    expect(theirs.data.facts.map((f) => f.id)).toEqual([otherItemId]);
  });

  it('keeps to the limit and the query length', async () => {
    const one = await call<{ facts: Fact[] }>('knowledge.search', { query: 'roof', limit: 1 });
    expect(one.status).toBe(200);
    expect(one.data.facts).toHaveLength(1);
    for (const input of [
      { query: '' },
      { query: 'x'.repeat(501) },
      { query: 'roof', limit: 0 },
      { query: 'roof', limit: 21 },
    ]) {
      const res = await call('knowledge.search', input);
      expect(res.status, JSON.stringify(input)).toBeGreaterThanOrEqual(400);
      expect(res.status, JSON.stringify(input)).toBeLessThan(500);
    }
  });
});

describe('the cap of active facts', () => {
  it('refuses a new fact when the workspace holds 500 that are not archived (knowledge_item_limit)', async () => {
    await sql(
      other,
      `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content)
       select $1::uuid, gen_random_uuid(), 'manual', 'other', 'Filler ' || n, 'Filler fact ' || n
         from generate_series(1, 499) as n`,
    );
    const res = await call(
      'knowledge.items.create',
      { category: 'faq', title: 'One too many', content: 'One too many.' },
      other,
    );
    expect(res.status).toBe(422);
    expect(issuesOf(res.data).map((i) => [i.path, i.code])).toEqual([
      ['items', 'knowledge_item_limit'],
    ]);
    const [row] = await sql<{ n: number }>(
      other,
      'select count(*)::int as n from tenant.knowledge_items where tenant_id = $1::uuid',
    );
    expect(row?.n).toBe(500);
  });
});
