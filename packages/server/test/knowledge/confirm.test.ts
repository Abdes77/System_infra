// Whose website it is (TWS11S05c; docs/design/part-45.md, Q45.1107): in a workspace with
// `knowledge.profile` a website is added or read only after an administrator confirmed that it is
// the business's own. The procedures refuse without it before the day's count, the store refuses
// inside the change, and a run of a source nobody confirmed ends without a request. Without the
// feature nothing changes. The website procedures and their store never touch a public page.
import { readFileSync } from 'node:fs';
import { commitChange, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { KnowledgeNotFoundError } from '../../src/knowledge/errors.ts';
import {
  addSource,
  listSources,
  readSource,
  removeSource,
  requestCrawl,
} from '../../src/knowledge/sources.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { type FixtureSite, SITE_HOST, SITE_URL, startSite } from './site.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const NOT_CONFIRMED = [{ path: 'own', code: 'knowledge_confirm_own' }];
const PROFILE = 'knowledge.profile';

type Tenant = Pick<KnowledgeTenant, 'tenantId' | 'db'>;
type SourceRow = {
  id: string;
  kind: string;
  status: string;
  version: number;
  last_error_code: string | null;
  confirmed_at: Date | null;
  confirmed_by: string | null;
};
const sourcesOf = (t: Tenant) =>
  t.db.read((tx) =>
    tx.query<SourceRow>(
      `select id::text, kind, status, version, last_error_code, confirmed_at, confirmed_by::text
         from tenant.knowledge_sources where tenant_id = $1::uuid order by created_at, id`,
      [tx.tenantId],
    ),
  );
const migrator = <R>(t: Tenant, sql: string, params: unknown[] = []) =>
  asMigrator<R>(t as KnowledgeTenant, sql, params);
const auditOf = (t: Tenant, id: string) =>
  migrator<{ action: string; detail: Record<string, unknown> }>(
    t,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_source' and object_id = $2
      order by at, id`,
    [id],
  );
const jobsOf = async (t: Tenant) =>
  (
    await migrator<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.knowledge.crawl'`,
    )
  )[0]?.n;
/** The reading of a source ended, so another may be asked for. */
const readingDone = (t: Tenant, id: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.knowledge_sources set status = 'ready' where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );

/** A source with one page read and one fact, as an earlier reading left it. */
async function seedSource(
  t: Tenant,
  source: { kind?: 'website' | 'public_page'; status?: string; url?: string } = {},
): Promise<string> {
  const { kind = 'website', status = 'ready', url = SITE_URL } = source;
  const id = newId();
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, crawl_started_at)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6, now())`,
      [tx.tenantId, id, kind, url, new URL(url).host, status],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth)
       values ($1::uuid, $2::uuid, repeat('a', 64), $3, 'read', 0)`,
      [tx.tenantId, id, url],
    );
    const origin = kind === 'website' ? 'website' : 'public';
    await tx.query(
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key)
       values ($1::uuid, $3::uuid, $2::uuid, $4, 'services', 'Tak', 'Vi lägger tak.',
         'Vi lägger tak.', $5, $3::text)`,
      [tx.tenantId, id, newId(), origin, url],
    );
  });
  return id;
}
/** What the source's earlier reading left: its page rows and its facts that are not archived. */
async function leftOf(t: Tenant, id: string) {
  const [left] = await t.db.read((tx) =>
    tx.query<{ pages: number; facts: number }>(
      `select (select count(*)::int from tenant.knowledge_crawl_pages
                where tenant_id = $1::uuid and source_id = $2::uuid) as pages,
              (select count(*)::int from tenant.knowledge_items
                where tenant_id = $1::uuid and source_id = $2::uuid and archived_at is null) as facts`,
      [tx.tenantId, id],
    ),
  );
  return left;
}

async function issuesOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues;
}

// ---------- the procedures ----------

describe('the procedures', () => {
  const app = testApp();
  /** With `knowledge.profile`; `next` too, for the cases that need a workspace without a website. */
  let ws: Workspace;
  let next: Workspace;
  /** Without it. */
  let plain: Workspace;

  interface Source {
    id: string;
    version: number;
    confirmedAt: string | null;
  }
  const call = <T = Source>(path: string, input: unknown, w = ws, as?: TestSession) =>
    answer<T>(
      app.as(as ?? w.members.admin.session, w.host).call(`knowledge.sources.${path}`, input),
    );
  const refusal = (res: { status: number; data: unknown }) => {
    const { issues = [] } = (res.data as { data?: { issues?: { path: string; code: string }[] } })
      .data ?? { issues: [] };
    return [res.status, issues.map(({ path, code }) => ({ path, code }))];
  };
  const website = () => `https://${unique('own')}.example.com/`;

  beforeAll(async () => {
    [ws, next, plain] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
    const keys = ['knowledge.core', 'knowledge.crawl'];
    await Promise.all([
      grantFeatures(ws.tenantId, [...keys, PROFILE]),
      grantFeatures(next.tenantId, [...keys, PROFILE]),
      grantFeatures(plain.tenantId, keys),
    ]);
  }, 120_000);

  it('add: refused without the confirmation, which writes nothing and costs no reading of the day', async () => {
    const url = website();
    for (let i = 0; i < 4; i += 1) {
      expect(refusal(await call('add', { url }))).toEqual([422, NOT_CONFIRMED]);
    }
    expect((await call('add', { url, own: false })).status).toBe(400);
    // Who may not change the workspace cannot confirm either.
    expect((await call('add', { url, own: true }, ws, ws.members.sales.session)).status).toBe(403);
    expect(await sourcesOf(ws)).toEqual([]);
    expect(await jobsOf(ws)).toBe(0);

    const added = await call('add', { url, own: true });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    const { id, confirmedAt } = added.data;
    expect(Date.parse(String(confirmedAt))).toBeGreaterThan(Date.now() - 60_000);
    // Who confirmed is kept and never answered.
    const admin = ws.members.admin.userId;
    expect(await sourcesOf(ws)).toMatchObject([{ id, confirmed_by: admin, status: 'queued' }]);
    expect(JSON.stringify(added.data)).not.toContain(admin);
    expect(await auditOf(ws, id)).toEqual([
      {
        action: 'knowledge.source.add',
        detail: { host: new URL(url).host, status: 'queued', confirmed: true },
      },
    ]);
    expect((await call<{ sources: Source[] }>('list', undefined)).data.sources).toEqual([
      added.data,
    ]);

    // Confirmed once it is not asked again, and the refusals above were not counted: two more
    // readings of the day are left, not a third.
    for (const version of [2, 3]) {
      await readingDone(ws, id);
      const again = await call('crawl', { id });
      expect(again.data).toMatchObject({ id, version, confirmedAt });
    }
    await readingDone(ws, id);
    expect(refusal(await call('crawl', { id }))).toEqual([
      422,
      [{ path: 'id', code: 'knowledge_crawl_limit' }],
    ]);
    expect((await auditOf(ws, id)).slice(1).map((row) => row.detail)).toEqual([
      { status: 'queued' },
      { status: 'queued' },
    ]);

    // Removed, the confirmation is gone with it: a new website is confirmed anew.
    const removed = await call('remove', { id, expectedVersion: 3 });
    expect(removed.status).toBe(200);
    const other = website();
    expect(refusal(await call('add', { url: other }))).toEqual([422, NOT_CONFIRMED]);
    const renewed = await call('add', { url: other, own: true });
    expect(renewed.data.confirmedAt).not.toBeNull();
    // The one website there is comes first: nobody confirms a second one for nothing.
    expect(refusal(await call('add', { url: website() }))).toEqual([
      422,
      [{ path: 'url', code: 'knowledge_one_source' }],
    ]);
  });

  it('crawl: a source from before the feature needs the confirmation once', async () => {
    const url = website();
    const id = await seedSource(next, { url });
    const before = await sourcesOf(next);
    for (let i = 0; i < 4; i += 1) {
      expect(refusal(await call('crawl', { id }, next))).toEqual([422, NOT_CONFIRMED]);
    }
    const member = next.members.sales.session;
    expect((await call('crawl', { id, own: true }, next, member)).status).toBe(403);
    // Another workspace's administrator does not find it, with the confirmation or without.
    for (const own of [{}, { own: true }]) {
      expect((await call('crawl', { id, ...own })).status).toBe(404);
    }
    expect(await sourcesOf(next)).toEqual(before);
    expect(await jobsOf(next)).toBe(0);

    const asked = await call('crawl', { id, own: true }, next);
    expect(asked.status, JSON.stringify(asked.data)).toBe(200);
    expect(asked.data.confirmedAt).not.toBeNull();
    expect(await sourcesOf(next)).toMatchObject([
      { status: 'queued', confirmed_by: next.members.admin.userId },
    ]);
    await readingDone(next, id);
    const again = await call('crawl', { id }, next);
    expect(again.data.confirmedAt).toBe(asked.data.confirmedAt);
    expect((await auditOf(next, id)).map((row) => row.detail)).toEqual([
      { status: 'queued', confirmed: true },
      { status: 'queued' },
    ]);
  });

  it('without the feature the confirmation is not asked for, and not kept when it is given', async () => {
    const added = await call('add', { url: website() }, plain);
    expect(added.data).toMatchObject({ status: 'queued', version: 1, confirmedAt: null });
    const { id } = added.data;
    await readingDone(plain, id);
    const again = await call('crawl', { id, own: true }, plain);
    expect(again.data).toMatchObject({ id, version: 2, confirmedAt: null });
    expect((await call('remove', { id, expectedVersion: 2 }, plain)).status).toBe(200);
    const second = await call('add', { url: website(), own: true }, plain);
    expect(second.data.confirmedAt).toBeNull();
    expect(await sourcesOf(plain)).toMatchObject([{ confirmed_at: null, confirmed_by: null }]);
    const details = [...(await auditOf(plain, id)), ...(await auditOf(plain, second.data.id))];
    for (const { detail } of details) expect(detail).not.toHaveProperty('confirmed');
  });

  it('a public page is no website: not listed, not found, not counted', async () => {
    const page = await seedSource(plain, {
      kind: 'public_page',
      url: 'https://places.example.org/exempel-tak',
    });
    const listed = await call<{ sources: Source[] }>('list', undefined, plain);
    expect(listed.data.sources.map((source) => source.id)).not.toContain(page);
    expect((await call('crawl', { id: page }, plain)).status).toBe(404);
    expect((await call('remove', { id: page, expectedVersion: 1 }, plain)).status).toBe(404);
    const [own] = listed.data.sources;
    await call('remove', { id: own?.id, expectedVersion: own?.version }, plain);
    // Only the public page is left: a website may be added beside it.
    const added = await call('add', { url: website() }, plain);
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    expect((await sourcesOf(plain)).map((row) => row.kind).sort()).toEqual([
      'public_page',
      'website',
    ]);
  });
});

it('the refusal has its text in the catalog', () => {
  const file = new URL('../../../i18n/locales/en.json', import.meta.url);
  const { knowledge } = JSON.parse(readFileSync(file, 'utf8')) as {
    knowledge: { error: Record<string, string> };
  };
  expect(knowledge.error.knowledge_confirm_own).toBe(
    'Confirm that this website and its pictures belong to your company.',
  );
});

// ---------- the store ----------

describe('the store', () => {
  it('refuses inside the change, whoever calls', async () => {
    const t = await knowledgeTenant('kco');
    const mustConfirm = true;
    const add = (input: { own?: boolean }) =>
      addSource(t.db, t.actor(), { url: SITE_URL, mustConfirm, ...input });
    expect(await issuesOf(add({}))).toEqual(NOT_CONFIRMED);
    expect(await issuesOf(add({ own: false }))).toEqual(NOT_CONFIRMED);
    expect(await sourcesOf(t)).toEqual([]);

    const id = await seedSource(t);
    const ask = (own?: boolean) => requestCrawl(t.db, t.actor(), { id, own, mustConfirm });
    expect(await issuesOf(ask())).toEqual(NOT_CONFIRMED);
    expect(await sourcesOf(t)).toMatchObject([{ status: 'ready', version: 1, confirmed_at: null }]);
    expect((await leftOf(t, id))?.pages).toBe(1);

    // Two at once, one with the confirmation: nothing is queued but by a confirmed request.
    const both = await Promise.allSettled([ask(), ask(true)]);
    expect(both.map((one) => one.status)).toEqual(['rejected', 'fulfilled']);
    expect(await sourcesOf(t)).toMatchObject([{ version: 2, confirmed_by: t.userId }]);
    expect(await jobsOf(t)).toBe(1);

    // Said once more by another person, the first confirmation stands.
    const first = await sourcesOf(t);
    await readingDone(t, id);
    await requestCrawl(t.db, { ...t.actor(), userId: newId() }, { id, own: true, mustConfirm });
    const kept = { confirmed_at: first[0]?.confirmed_at, confirmed_by: t.userId };
    expect(await sourcesOf(t)).toMatchObject([{ version: 3, ...kept }]);
    expect((await auditOf(t, id)).at(-1)?.detail).toEqual({ status: 'queued' });
  });

  it('keeps to one kind: a source of the other one is not there', async () => {
    const t = await knowledgeTenant('kco');
    const kind = 'public_page';
    const site = await seedSource(t);
    const page = await seedSource(t, { kind, url: 'https://places.example.org/exempel-tak' });
    expect((await listSources(t.db)).map((s) => s.id)).toEqual([site]);
    expect((await listSources(t.db, { kind })).map((s) => s.id)).toEqual([page]);
    expect(await readSource(t.db, page)).toBeNull();
    expect(await readSource(t.db, site, { kind })).toBeNull();
    expect(await readSource(t.db, page, { kind })).toMatchObject({ id: page, kind });

    const before = await sourcesOf(t);
    for (const other of [{ id: page }, { id: site, kind } as const]) {
      const removal = { ...other, expectedVersion: 1 };
      await expect(requestCrawl(t.db, t.actor(), other)).rejects.toThrow(KnowledgeNotFoundError);
      await expect(removeSource(t.db, t.actor(), removal)).rejects.toThrow(KnowledgeNotFoundError);
    }
    expect(await sourcesOf(t)).toEqual(before);

    expect(await requestCrawl(t.db, t.actor(), { id: page, kind })).toMatchObject({ kind });
    const removed = await removeSource(t.db, t.actor(), { id: page, kind, expectedVersion: 2 });
    expect(removed).toEqual({ id: page, archivedItems: 1 });
    expect(await leftOf(t, page)).toEqual({ pages: 0, facts: 0 });
    expect(await leftOf(t, site)).toEqual({ pages: 1, facts: 1 });
  });
});

// ---------- the reading ----------

describe('a run of a source nobody confirmed', () => {
  const sites: FixtureSite[] = [];
  async function serve(): Promise<FixtureSite> {
    const site = await startSite({
      handler: (_host, path) =>
        path === '/'
          ? { status: 200, headers: { 'content-type': 'text/html' }, body: '<p>Vi lägger tak.</p>' }
          : { status: 404 },
    });
    sites.push(site);
    setEgressForTests(site.gate);
    return site;
  }
  afterEach(async () => {
    vi.restoreAllMocks();
    setEgressForTests(null);
    for (const site of sites.splice(0)) await site.close();
  });

  async function tenant(features: string[] = [PROFILE]) {
    const t = await knowledgeTenant('kco');
    if (features.length > 0) await grantFeatures(t.tenantId, features);
    return t;
  }
  function run(t: KnowledgeTenant, sourceId: string, lastAttempt = false) {
    const id = newId();
    const ctx: JobContext = {
      job: 'knowledge.crawl',
      tenantId: t.tenantId,
      attempt: lastAttempt ? 5 : 1,
      lastAttempt,
      signal: new AbortController().signal,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:confirm-test-${id}` },
      event: { id, topic: 'job.knowledge.crawl', payload: { sourceId }, createdAt: new Date() },
      idempotencyKey: `knowledge.crawl:${id}`,
      commit: (change) => commitChange(t.db, change),
    };
    return runKnowledgeCrawl(ctx);
  }

  it.each([
    ['queued before the feature was on', 'website', 'queued', false],
    ['under way when it was switched on', 'website', 'crawling', false],
    ['on its last attempt', 'website', 'crawling', true],
    ['of a public page', 'public_page', 'queued', false],
  ] as const)('ends without a request: %s', async (_name, kind, status, lastAttempt) => {
    const t = await tenant();
    const site = await serve();
    const id = await seedSource(t, { kind, status });
    expect(await run(t, id, lastAttempt)).toBeUndefined();
    const refused = await sourcesOf(t);
    expect(refused).toMatchObject([{ status: 'failed', last_error_code: 'knowledge_confirm_own' }]);
    expect((await auditOf(t, id)).at(-1)).toEqual({
      action: 'knowledge.crawl.fail',
      detail: { status: 'failed', code: 'knowledge_confirm_own' },
    });
    // The same event once more changes nothing.
    expect(await run(t, id, lastAttempt)).toBeUndefined();
    expect(await sourcesOf(t)).toEqual(refused);
    expect(await leftOf(t, id)).toEqual({ pages: 1, facts: 1 });
    expect(site.calls).toEqual([]);
    expect(site.server.connections).toBe(0);
  });

  it('goes on once it is asked for with the confirmation', async () => {
    const t = await tenant();
    const site = await serve();
    // Added by a build that knows nothing of the confirmation.
    const { id } = await addSource(t.db, t.actor(), { url: SITE_URL });
    await run(t, id);
    expect(site.calls).toEqual([]);
    await requestCrawl(t.db, t.actor(), { id, own: true, mustConfirm: true });
    await run(t, id);
    expect(site.pageRequests()).toContain(`${SITE_HOST}/`);
    expect(await sourcesOf(t)).toMatchObject([{ status: 'ready', last_error_code: null }]);
  });

  it('does not close a source confirmed while it ran: the next attempt reads it', async () => {
    const t = await tenant();
    const site = await serve();
    const { id } = await addSource(t.db, t.actor(), { url: SITE_URL });
    const read = t.db.read.bind(t.db);
    // Confirmed right after the run read the source.
    vi.spyOn(t.db, 'read').mockImplementationOnce(async (fn) => {
      const seen = await read(fn);
      await inChange(t.db, (tx) =>
        tx.query(
          'update tenant.knowledge_sources set confirmed_at = now() where tenant_id = $1::uuid',
          [tx.tenantId],
        ),
      );
      return seen;
    });
    await expect(run(t, id)).rejects.toThrow('confirmed meanwhile');
    expect(await sourcesOf(t)).toMatchObject([{ status: 'queued', last_error_code: null }]);
    expect(site.calls).toEqual([]);
    await run(t, id);
    expect(site.pageRequests()).toContain(`${SITE_HOST}/`);
  });

  it('without the feature it is read as before', async () => {
    const t = await tenant([]);
    const site = await serve();
    const { id } = await addSource(t.db, t.actor(), { url: SITE_URL });
    await run(t, id);
    expect(site.pageRequests()).toEqual([`${SITE_HOST}/`]);
    expect(await sourcesOf(t)).toMatchObject([
      { status: 'ready', last_error_code: null, confirmed_at: null },
    ]);
  });
});
