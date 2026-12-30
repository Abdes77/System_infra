// The knowledge sources store (TKNWS05; autobuild/SPEC.md Q37.5): an address the gate refuses is
// `knowledge_url_refused` with the gate's code (an IP literal, a private name, a name under
// APP_DOMAIN, another port), one source per tenant, a crawl under way is not asked again while a
// stale one is, every accepted request queues exactly one job event in its own change, and a
// removed source takes its pages and its unedited website facts with it.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { KnowledgeConflictError, KnowledgeNotFoundError } from '../../src/knowledge/errors.ts';
import { siteOf, sitePolicy } from '../../src/knowledge/index.ts';
import {
  addSource,
  listSources,
  readSource,
  removeSource,
  requestCrawl,
} from '../../src/knowledge/sources.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The issues of a `ValidationError`, or a failure. */
async function issuesOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues;
}

function crawlJobs(t: KnowledgeTenant) {
  return asMigrator<{ payload: { sourceId: string } }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'job.knowledge.crawl' order by created_at, id`,
  );
}

function auditOf(t: KnowledgeTenant, id: string) {
  return asMigrator<{ action: string }>(
    t,
    `select action from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_source' and object_id = $2
      order by at, id`,
    [id],
  );
}

function sourceEvents(t: KnowledgeTenant, id: string) {
  return asMigrator<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.source.updated' and payload->>'id' = $2`,
    [id],
  );
}

async function setCrawl(t: KnowledgeTenant, id: string, status: string, minutesAgo: number) {
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.knowledge_sources
          set status = $3, crawl_started_at = now() - make_interval(mins => $4::int)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id, status, minutesAgo],
    ),
  );
}

const hex = (c: string) => c.repeat(64);

describe('site', () => {
  it('reads an address as the crawl does and names only its two hosts in the policy', () => {
    expect(siteOf('  http://Shop.Example.com/start#top ')).toEqual({
      url: 'https://shop.example.com/start',
      host: 'shop.example.com',
      hosts: ['shop.example.com', 'www.shop.example.com'],
    });
    expect(siteOf('www.example.com')?.hosts).toEqual(['example.com', 'www.example.com']);
    expect(siteOf('ftp://example.com/')).toBeNull();
    expect(siteOf('')).toBeNull();
    const site = siteOf('https://example.com/');
    if (site === null) throw new Error('no site');
    expect(sitePolicy(site)).toEqual({
      hosts: ['example.com', 'www.example.com'],
      maxRedirects: 0,
      timeoutMs: 5000,
      maxResponseBytes: 2_097_152,
    });
  });
});

describe('knowledge sources', () => {
  it('adds the website and queues its crawl in the same change', async () => {
    const t = await knowledgeTenant();
    const source = await addSource(t.db, t.actor(), { url: 'http://Summit.Example.com/' });
    expect(source).toMatchObject({
      kind: 'website',
      url: 'https://summit.example.com/',
      host: 'summit.example.com',
      status: 'queued',
      pagesFound: 0,
      version: 1,
      createdBy: t.userId,
    });
    expect(source.crawlStartedAt).toBeInstanceOf(Date);
    expect(await listSources(t.db)).toEqual([source]);
    expect(await crawlJobs(t)).toEqual([{ payload: { sourceId: source.id } }]);
    expect(await auditOf(t, source.id)).toEqual([{ action: 'knowledge.source.add' }]);
    expect(await sourceEvents(t, source.id)).toEqual([{ payload: { id: source.id } }]);
  });

  it.each([
    ['https://10.0.0.1/', 'ip_literal'],
    ['https://intranet.local/', 'host_blocked'],
    [`https://shop.${process.env.APP_DOMAIN}/`, 'self_host'],
    ['https://x.example.com:8443/', 'port'],
    ['https://user:secret@example.com/', 'credentials_in_url'],
    ['ftp://example.com/', 'scheme'],
    ['not a web address', 'host_not_allowed'],
  ])('refuses %s with the gate code %s and writes nothing', async (url, code) => {
    const t = await knowledgeTenant();
    expect(await issuesOf(addSource(t.db, t.actor(), { url }))).toEqual([
      { path: 'url', code: 'knowledge_url_refused', message: code },
    ]);
    expect(await listSources(t.db)).toEqual([]);
    expect(await crawlJobs(t)).toEqual([]);
  });

  it('keeps one source per tenant', async () => {
    const t = await knowledgeTenant();
    await addSource(t.db, t.actor(), { url: 'https://summit.example.com/' });
    expect(
      await issuesOf(addSource(t.db, t.actor(), { url: 'https://other.example.org/' })),
    ).toEqual([{ path: 'url', code: 'knowledge_one_source' }]);
    // Two at once: one of them wins.
    const u = await knowledgeTenant();
    const both = await Promise.allSettled([
      addSource(u.db, u.actor(), { url: 'https://one.example.com/' }),
      addSource(u.db, u.actor(), { url: 'https://two.example.com/' }),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await listSources(u.db)).toHaveLength(1);
    expect(await crawlJobs(u)).toHaveLength(1);
  });

  it('refuses a crawl under way, takes a stale one for dead, one job event per request', async () => {
    const t = await knowledgeTenant();
    const source = await addSource(t.db, t.actor(), { url: 'https://summit.example.com/' });
    // Queued just now: running.
    expect(await issuesOf(requestCrawl(t.db, t.actor(), { id: source.id }))).toEqual([
      { path: 'id', code: 'knowledge_crawl_running' },
    ]);
    await setCrawl(t, source.id, 'crawling', 29);
    expect(await issuesOf(requestCrawl(t.db, t.actor(), { id: source.id }))).toEqual([
      { path: 'id', code: 'knowledge_crawl_running' },
    ]);
    expect(await crawlJobs(t)).toHaveLength(1);

    // Pages of an earlier run: every one back to queued, its content hash kept.
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
           depth, content_hash, error_code)
         values ($1::uuid, $2::uuid, $3, 'https://summit.example.com/', 'read', 0, $4, null),
                ($1::uuid, $2::uuid, $5, 'https://summit.example.com/gone', 'failed', 1, null,
                 'http_error')`,
        [tx.tenantId, source.id, hex('a'), hex('c'), hex('b')],
      ),
    );
    await setCrawl(t, source.id, 'crawling', 31);
    const again = await requestCrawl(t.db, t.actor(), { id: source.id });
    expect(again).toMatchObject({ status: 'queued', version: source.version + 1 });
    expect((again.crawlStartedAt as Date).getTime()).toBeGreaterThan(Date.now() - 60_000);
    const pages = await rows<{ url_hash: string; state: string; content_hash: string | null }>(
      t,
      `select url_hash, state, content_hash from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid order by url_hash`,
    );
    expect(pages).toEqual([
      { url_hash: hex('a'), state: 'queued', content_hash: hex('c') },
      { url_hash: hex('b'), state: 'queued', content_hash: null },
    ]);
    expect(await crawlJobs(t)).toHaveLength(2);

    // A finished crawl may be asked again at once; a failed one too.
    await setCrawl(t, source.id, 'ready', 1);
    await requestCrawl(t.db, t.actor(), { id: source.id });
    await setCrawl(t, source.id, 'failed', 1);
    await requestCrawl(t.db, t.actor(), { id: source.id });
    expect(await crawlJobs(t)).toEqual([
      { payload: { sourceId: source.id } },
      { payload: { sourceId: source.id } },
      { payload: { sourceId: source.id } },
      { payload: { sourceId: source.id } },
    ]);
    expect((await auditOf(t, source.id)).map((a) => a.action)).toEqual([
      'knowledge.source.add',
      'knowledge.source.crawl',
      'knowledge.source.crawl',
      'knowledge.source.crawl',
    ]);
    await expect(requestCrawl(t.db, t.actor(), { id: newId() })).rejects.toBeInstanceOf(
      KnowledgeNotFoundError,
    );
  });

  it('removes the source, its pages and its unedited website facts', async () => {
    const t = await knowledgeTenant();
    const source = await addSource(t.db, t.actor(), { url: 'https://summit.example.com/' });
    const [plain, edited, manual] = [newId(), newId(), newId()];
    await inChange(t.db, async (tx) => {
      await tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth)
         values ($1::uuid, $2::uuid, $3, 'https://summit.example.com/', 'read', 0)`,
        [tx.tenantId, source.id, hex('d')],
      );
      for (const [id, editedBy, origin] of [
        [plain, null, 'website'],
        [edited, t.userId, 'website'],
        [manual, null, 'manual'],
      ] as const) {
        await tx.query(
          `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
             content, quote, page_url, key, edited_by)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'services', 'Roof repair', 'We repair roofs.',
             'We repair roofs of every kind', 'https://summit.example.com/', $5, $6::uuid)`,
          [
            tx.tenantId,
            id,
            origin === 'website' ? source.id : null,
            origin,
            origin === 'website' ? `key-${id}` : null,
            editedBy,
          ],
        );
      }
    });

    await expect(
      removeSource(t.db, t.actor(), { id: source.id, expectedVersion: source.version + 1 }),
    ).rejects.toBeInstanceOf(KnowledgeConflictError);
    expect(
      await removeSource(t.db, t.actor(), { id: source.id, expectedVersion: source.version }),
    ).toEqual({ id: source.id, archivedItems: 1 });

    expect(await readSource(t.db, source.id)).toBeNull();
    expect(await listSources(t.db)).toEqual([]);
    expect(
      await rows(t, `select 1 from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`),
    ).toEqual([]);
    const items = await rows<{ id: string; archived: boolean }>(
      t,
      `select id::text, archived_at is not null as archived from tenant.knowledge_items
        where tenant_id = $1::uuid`,
    );
    expect(Object.fromEntries(items.map((i) => [i.id, i.archived]))).toEqual({
      [plain]: true,
      [edited]: false,
      [manual]: false,
    });
    expect((await auditOf(t, source.id)).map((a) => a.action)).toEqual([
      'knowledge.source.add',
      'knowledge.source.remove',
    ]);
    await expect(
      removeSource(t.db, t.actor(), { id: source.id, expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(KnowledgeNotFoundError);
    // The tenant may add a website again.
    await addSource(t.db, t.actor(), { url: 'https://summit.example.com/' });
  });
});
