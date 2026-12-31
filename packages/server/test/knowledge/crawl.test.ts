// The crawl of a tenant's website through the gate (TKNWS05; autobuild/SPEC.md Q37.5, KPI KK1): the
// job `knowledge.crawl` on the 40-page fixture site (./site.ts) served through the real gate.
// Every allowed page within depth 3 is requested exactly once, no disallowed path is ever
// requested, no host but the site and its twin is called (0 connections to the off-site host),
// every call carries the site policy, a slice reads at most 8 pages and the slice with the page
// that never answers returns within 16 s; the 60-page limit and the 300-row cap; the states of
// the pages and `pages_found`; robots.txt that fails with an `EgressError`, a 5xx or a 4xx; a
// stale crawl crawled again through the job runner; a last attempt that leaves the source
// `failed`; a re-crawl of the unchanged site writes 0 `knowledge.page.changed` events, of a site
// with one changed page 1; the crawl and the extraction (`knowledge.extract`) end to end through
// the job runner with a scripted model, and a re-crawl of the unchanged site makes 0 model calls.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { type Egress, EgressError, type EgressPolicy } from '@erp/egress';
import type { FailedContext, JobContext, JobResult } from '@erp/jobs';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { moneyAmounts, quoteIsOnPage } from '@erp/knowledge';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import type { CrawlJobOptions } from '../../src/knowledge/crawl-job.ts';
import { crawlFailed, runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { extractHooks } from '../../src/knowledge/extract.ts';
import {
  type CrawlPage,
  type CrawlPageStore,
  crawlSlice,
  type PageOutcome,
  siteOf,
  sitePolicy,
} from '../../src/knowledge/index.ts';
import { addSource, readSource, requestCrawl } from '../../src/knowledge/sources.ts';
import {
  ALLOWED_PAGES,
  type FixtureSite,
  NEVER_REQUESTED,
  SITE_HOST,
  SITE_URL,
  startSite,
  TWIN_HOST,
} from './site.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const sites: FixtureSite[] = [];

async function siteFor(options: Parameters<typeof startSite>[0] = {}): Promise<FixtureSite> {
  const s = await startSite(options);
  sites.push(s);
  setEgressForTests(s.gate);
  return s;
}

afterEach(async () => {
  setEgressForTests(null);
  extractHooks.ask = null;
  extractHooks.usage = null;
  for (const s of sites.splice(0)) await s.close();
});

afterAll(async () => {
  setEgressForTests(null);
  await closeJobsHarness();
});

/** A run's context as the runner builds it, for the job's handler called directly. */
function jobContext(
  t: KnowledgeTenant,
  sourceId: string,
  opts: { lastAttempt?: boolean } = {},
): JobContext {
  const eventId = newId();
  return {
    job: 'knowledge.crawl',
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: opts.lastAttempt === true,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:crawl-test-${eventId}` },
    event: {
      id: eventId,
      topic: 'job.knowledge.crawl',
      payload: { sourceId },
      createdAt: new Date(),
    },
    idempotencyKey: `knowledge.crawl:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
}

interface Slice {
  ms: number;
  /** The page requests the site received during the slice. */
  pages: string[];
  result: JobResult;
}

/** Runs the job's handler slice by slice until it ends (no `again`). */
async function crawl(
  t: KnowledgeTenant,
  s: FixtureSite,
  sourceId: string,
  options: CrawlJobOptions = {},
): Promise<Slice[]> {
  const slices: Slice[] = [];
  for (let i = 0; i < 40; i++) {
    const before = s.pageRequests().length;
    const started = performance.now();
    const result = await runKnowledgeCrawl(jobContext(t, sourceId), options);
    slices.push({
      ms: performance.now() - started,
      pages: s.pageRequests().slice(before),
      result,
    });
    if (result === undefined) return slices;
  }
  throw new Error('the crawl did not end in 40 slices');
}

type PageRow = { url: string; state: string; depth: number; error_code: string | null };

function pagesOf(t: KnowledgeTenant, sourceId: string) {
  return rows<PageRow>(
    t,
    `select url, state, depth, error_code from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid`,
    [sourceId],
  );
}

function stateOf(pages: PageRow[], url: string) {
  const row = pages.find((p) => p.url === url);
  return row ? { state: row.state, code: row.error_code } : null;
}

function changedEvents(t: KnowledgeTenant) {
  return asMigrator<{ payload: { url: string; text: string; urlHash: string } }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.page.changed' order by created_at, id`,
  );
}

const sorted = (list: readonly string[]) => [...list].sort();

describe('knowledge.crawl on the fixture site (KK1)', () => {
  it('reads every allowed page once, within the site, its robots rules and the slice limits', async () => {
    const t = await knowledgeTenant('kc');
    const s = await siteFor();
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    const slices = await crawl(t, s, source.id);

    // Every allowed page within depth 3 exactly once; nothing else.
    expect(sorted(s.pageRequests())).toEqual(sorted(ALLOWED_PAGES));
    for (const path of NEVER_REQUESTED) {
      expect(s.pageRequests().filter((r) => r.endsWith(path))).toEqual([]);
    }
    expect(s.server.requests.every((r) => r.headers['user-agent'] === 'VanyreBot/1.0')).toBe(true);

    // No host but the site and its twin; nothing reached the off-site host.
    expect(new Set(s.calls.map((c) => c.host))).toEqual(new Set([SITE_HOST, TWIN_HOST]));
    expect(s.offSite.connections).toBe(0);
    expect(s.offSite.requests).toEqual([]);
    const site = siteOf(SITE_URL);
    if (site === null) throw new Error('no site');
    for (const call of s.calls) expect(call.policy).toEqual(sitePolicy(site));

    // robots.txt per host, at most once a slice.
    expect(s.robotsRequests(SITE_HOST)).toBeGreaterThanOrEqual(1);
    expect(s.robotsRequests(SITE_HOST)).toBeLessThanOrEqual(slices.length);
    expect(s.robotsRequests(TWIN_HOST)).toBeGreaterThanOrEqual(1);
    expect(s.robotsRequests(TWIN_HOST)).toBeLessThanOrEqual(slices.length);

    // At most 8 pages a slice; the slice with the page that never answers within 16 s.
    for (const slice of slices) {
      expect(slice.pages.length).toBeLessThanOrEqual(8);
      expect(slice.ms).toBeLessThan(16_000);
    }
    const hanging = slices.find((x) => x.pages.includes(`${SITE_HOST}/slow`));
    expect(hanging).toBeDefined();
    expect(hanging?.ms).toBeGreaterThanOrEqual(4_500);
    expect(slices.slice(0, -1).every((x) => x.result !== undefined)).toBe(true);

    // The states of the pages and the source.
    const pages = await pagesOf(t, source.id);
    const at = (path: string, host = SITE_HOST) => stateOf(pages, `https://${host}${path}`);
    expect(at('/')).toEqual({ state: 'read', code: null });
    expect(at('/tiny')).toEqual({ state: 'read', code: null });
    expect(at('/financing', TWIN_HOST)).toEqual({ state: 'read', code: null });
    expect(at('/gone')).toEqual({ state: 'failed', code: 'http_error' });
    expect(at('/slow')).toEqual({ state: 'failed', code: 'timeout' });
    expect(at('/elsewhere')).toEqual({ state: 'off_site', code: null });
    expect(at('/old-prices')).toEqual({ state: 'disallowed', code: null });
    expect(at('/private/prices')).toEqual({ state: 'disallowed', code: null });
    expect(at('/no-vanyre/plan')).toEqual({ state: 'disallowed', code: null });
    expect(at('/twin-only/notes', TWIN_HOST)).toEqual({ state: 'disallowed', code: null });
    expect(at('/deep/3')?.state).toBe('read');
    expect(at('/deep/4')).toBeNull();
    expect(pages.every((p) => p.depth <= 3)).toBe(true);
    expect(pages.filter((p) => p.state === 'queued')).toEqual([]);
    expect(pages).toHaveLength(38);
    const read = pages.filter((p) => p.state === 'read').length;
    expect(read).toBe(31);

    const after = await readSource(t.db, source.id);
    expect(after).toMatchObject({ status: 'ready', pagesFound: 31, lastErrorCode: null });
    expect(after?.lastCrawlAt).toBeInstanceOf(Date);

    // One changed event per page read with enough text (the short page has none).
    const changed = await changedEvents(t);
    expect(changed).toHaveLength(30);
    expect(changed.some((e) => e.payload.url.endsWith('/tiny'))).toBe(false);
    const recorded = await asMigrator<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = 'knowledge.page.recorded'`,
    );
    expect(Number(recorded[0]?.n)).toBe(38);
  }, 60_000);

  it('stops at 60 pages a run and remembers at most 300 pages of a source', async () => {
    const t = await knowledgeTenant('kc');
    const leaf = (title: string, hrefs: string[]) => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: `<html><head><title>${title}</title></head><body><p>${title}</p>${hrefs
        .map((h) => `<a href="${h}">${h}</a>`)
        .join('')}</body></html>`,
    });
    const s = await siteFor({
      handler: (_host, path) => {
        if (path === '/robots.txt') return { status: 404 };
        const n = Array.from({ length: 60 }, (_, i) => i + 1);
        if (path === '/')
          return leaf(
            'Home',
            n.map((i) => `/a/${i}`),
          );
        const a = /^\/a\/(\d+)$/.exec(path);
        if (a)
          return leaf(
            `A ${a[1]}`,
            n.map((i) => `/b/${a[1]}/${i}`),
          );
        return leaf(`Leaf ${path}`, []);
      },
    });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    const slices = await crawl(t, s, source.id);
    expect(s.pageRequests()).toHaveLength(60);
    expect(new Set(s.pageRequests()).size).toBe(60);
    expect(slices.every((x) => x.pages.length <= 8)).toBe(true);
    const pages = await pagesOf(t, source.id);
    expect(pages).toHaveLength(300);
    expect(pages.filter((p) => p.state === 'read')).toHaveLength(60);
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready', pagesFound: 60 });
  }, 30_000);

  it('blocks the run when the start host robots.txt is refused by the gate', async () => {
    const t = await knowledgeTenant('kc');
    const s = await siteFor({ unresolved: true, hang: false });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    const slices = await crawl(t, s, source.id);
    expect(slices).toHaveLength(1);
    expect(s.server.requests).toEqual([]);
    expect(await readSource(t.db, source.id)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'dns_failed',
    });
    expect(await pagesOf(t, source.id)).toEqual([]);
  });

  it('blocks the run when the start host robots.txt answers 5xx', async () => {
    const t = await knowledgeTenant('kc');
    const s = await siteFor({ robotsStatus: 503, hang: false });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    await crawl(t, s, source.id);
    expect(s.pageRequests()).toEqual([]);
    expect(s.robotsRequests(SITE_HOST)).toBe(1);
    expect(await readSource(t.db, source.id)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'robots_unavailable',
    });
  });

  it('reads everything when the start host robots.txt answers 4xx', async () => {
    const t = await knowledgeTenant('kc');
    const s = await siteFor({ robotsStatus: 404, hang: false });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    await crawl(t, s, source.id);
    expect(s.pageRequests()).toContain(`${SITE_HOST}/private/prices`);
    expect(s.pageRequests()).toContain(`${SITE_HOST}/no-vanyre/plan`);
    // The twin's own robots.txt still applies to its pages.
    expect(s.pageRequests()).not.toContain(`${TWIN_HOST}/twin-only/notes`);
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready' });
  }, 20_000);

  it('crawls a stale crawling source again through the job runner', async () => {
    registerServerJobs();
    const t = await knowledgeTenant('kc');
    const s = await siteFor({
      handler: (_host, path) => {
        if (path === '/robots.txt') return { status: 404 };
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: `<html><body><p>Page ${path}</p><a href="/next">next</a></body></html>`,
        };
      },
    });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready', pagesFound: 2 });
    expect(s.pageRequests()).toHaveLength(2);

    // A run that died 31 minutes ago left the source `crawling`.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_sources set status = 'crawling',
           crawl_started_at = now() - interval '31 minutes'
         where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, source.id],
      ),
    );
    await requestCrawl(t.db, t.actor(), { id: source.id });
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === 'knowledge.crawl').map((r) => r.outcome)).toEqual(['done']);
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready', pagesFound: 2 });
    expect(s.pageRequests()).toHaveLength(4);
  }, 30_000);

  it('leaves the source failed after a last attempt, and a failed source is not read', async () => {
    const t = await knowledgeTenant('kc');
    const s = await siteFor({ hang: false });
    setEgressForTests({
      check: (url, policy) => s.gate.check(url, policy),
      request: async () => {
        throw new Error('socket closed');
      },
    });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    await expect(
      runKnowledgeCrawl(jobContext(t, source.id, { lastAttempt: true })),
    ).rejects.toThrow('socket closed');
    expect(await readSource(t.db, source.id)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'knowledge_crawl_failed',
    });
    // The next run of the same event finds the source closed and writes nothing.
    setEgressForTests(s.gate);
    const before = await readSource(t.db, source.id);
    expect(await runKnowledgeCrawl(jobContext(t, source.id))).toBeUndefined();
    expect(await readSource(t.db, source.id)).toEqual(before);
    expect(s.server.requests).toEqual([]);
  });

  it('closes the source of a run that was cut off for good, unless another event will read it', async () => {
    const t = await knowledgeTenant('kc');
    const { id } = await addSource(t.db, t.actor(), { url: SITE_URL });
    const status = async () => (await readSource(t.db, id)).status;
    const { lastAttempt: _last, attempt: _attempt, ...ctx } = jobContext(t, id);
    const cutOff = { ...ctx, code: 'timeout' };
    // The event of `addSource` is still to come: its run reads the site.
    await crawlFailed(cutOff);
    expect(await status()).toBe('queued');
    // It is the one that was cut off itself.
    const [event] = await asMigrator<{ id: string }>(
      t,
      `select id::text as id from (
         select tenant_id, id, topic from tenant.outbox
         union all select tenant_id, id, topic from tenant.outbox_v2) o
        where tenant_id = $1::uuid and topic = 'job.knowledge.crawl'`,
    );
    const own = { ...cutOff, event: { ...cutOff.event, id: event?.id as string } } as FailedContext;
    await crawlFailed(own);
    expect(await readSource(t.db, id)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'knowledge_crawl_failed',
    });
    // Twice, as the runner may call it, and for a source that was read meanwhile: nothing more.
    await crawlFailed(own);
    const closed = await asMigrator(
      t,
      `select id from (
         select tenant_id, id, action, object_id from tenant.audit_log
         union all select tenant_id, id, action, object_id from tenant.audit_log_v2) a
        where tenant_id = $1::uuid and action = 'knowledge.crawl.fail' and object_id = $2`,
      [id],
    );
    expect(closed).toHaveLength(1);
  });

  it('writes no changed event for an unchanged site and one for one changed page', async () => {
    const t = await knowledgeTenant('kc');
    const s = await siteFor({ hang: false });
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    await crawl(t, s, source.id);
    const first = (await changedEvents(t)).length;
    expect(first).toBe(30);

    await requestCrawl(t.db, t.actor(), { id: source.id });
    const before = s.pageRequests().length;
    await crawl(t, s, source.id);
    expect(sorted(s.pageRequests().slice(before))).toEqual(sorted(ALLOWED_PAGES));
    expect(await changedEvents(t)).toHaveLength(first);
    const pages = await pagesOf(t, source.id);
    expect(pages.filter((p) => p.state === 'read')).toEqual([]);
    expect(pages.filter((p) => p.state === 'unchanged')).toHaveLength(31);
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready', pagesFound: 31 });

    s.setText('/faq', 'We now also answer questions about gutters, skylights and solar panels.');
    await requestCrawl(t.db, t.actor(), { id: source.id });
    await crawl(t, s, source.id);
    const changed = await changedEvents(t);
    expect(changed).toHaveLength(first + 1);
    expect(changed.at(-1)?.payload.url).toBe(`https://${SITE_HOST}/faq`);
    expect(changed.at(-1)?.payload.text).toContain('gutters');
  }, 30_000);
});

describe('knowledge.crawl and knowledge.extract end to end (KK1)', () => {
  /** The scripted model's answers by path: each quote is a sentence of the fixture page. */
  const ANSWERS: Record<
    string,
    { category: string; title: string; content: string; quote: string }[]
  > = {
    '/': [
      {
        category: 'service_area',
        title: 'Service area',
        content: 'Roofs repaired and replaced in Lakewood.',
        quote: 'We repair and replace roofs in Lakewood.',
      },
    ],
    '/services': [
      {
        category: 'warranties',
        title: 'Workmanship warranty',
        content: 'Replacements carry a 10-year workmanship warranty.',
        quote: 'All replacements carry a 10-year workmanship warranty.',
      },
      {
        category: 'licenses',
        title: 'Certification',
        content: 'GAF Master Elite certified.',
        quote: 'GAF Master Elite certified contractor',
      },
    ],
    '/about': [
      {
        category: 'team',
        title: 'History',
        content: 'Family-owned since 1998.',
        quote: 'Family-owned since 1998.',
      },
    ],
    '/hours': [
      {
        category: 'hours',
        title: 'Opening hours',
        content: 'Monday to Friday, 7 to 5.',
        quote: 'Monday to Friday, 7 to 5.',
      },
    ],
  };

  it('stores the checked facts of the read pages; a re-crawl of the unchanged site makes 0 model calls', async () => {
    registerServerJobs();
    const t = await knowledgeTenant('kc');
    await siteFor({ hang: false });
    const asked: string[] = [];
    const texts = new Map<string, string>();
    extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
      const user = input.messages.find((m) => m.role === 'user');
      const content = user?.role === 'user' ? user.content : '';
      const url = /<page url="([^"]*)"/.exec(content)?.[1] ?? '';
      asked.push(url);
      return {
        text: '',
        toolCalls: [
          {
            id: `call-${asked.length}`,
            name: 'record_facts',
            input: { facts: ANSWERS[new URL(url).pathname] ?? [] },
          },
        ],
        tokens: 50,
      };
    };
    extractHooks.usage = async () => {};
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    const extracts = ran.filter((r) => r.job === 'knowledge.extract');
    expect(extracts).toHaveLength(30);
    expect(extracts.every((r) => r.outcome === 'done')).toBe(true);
    expect(asked).toHaveLength(30);
    expect(new Set(asked).size).toBe(30);
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready', pagesFound: 31 });

    for (const e of await changedEvents(t)) texts.set(e.payload.url, e.payload.text);
    const facts = await rows<{
      category: string;
      quote: string;
      page_url: string;
      content: string;
      title: string;
    }>(
      t,
      `select category, quote, page_url, content, title from tenant.knowledge_items
        where tenant_id = $1::uuid and origin = 'website' order by category`,
    );
    expect(facts.map((f) => [f.category, f.page_url])).toEqual([
      ['hours', `https://${SITE_HOST}/hours`],
      ['service_area', SITE_URL],
      ['team', `https://${SITE_HOST}/about`],
      ['warranties', `https://${SITE_HOST}/services`],
    ]);
    for (const fact of facts) {
      const text = texts.get(fact.page_url) ?? '';
      expect(quoteIsOnPage(fact.quote, text)).toBe(true);
      const figures = new Set(moneyAmounts(text));
      expect(
        moneyAmounts(`${fact.title}\n${fact.content}\n${fact.quote}`).every((a) => figures.has(a)),
      ).toBe(true);
    }
    const marked = await rows<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and state = 'read' and (content_hash is null or error_code is not null)`,
    );
    expect(Number(marked[0]?.n)).toBe(0);

    // The site has not changed: the next crawl reads every page and asks the model nothing.
    await requestCrawl(t.db, t.actor(), { id: source.id });
    const again = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(again.filter((r) => r.job === 'knowledge.crawl').length).toBeGreaterThan(0);
    expect(again.filter((r) => r.job === 'knowledge.extract')).toEqual([]);
    expect(asked).toHaveLength(30);
    expect(await readSource(t.db, source.id)).toMatchObject({ status: 'ready', pagesFound: 31 });
  }, 60_000);
});

describe('crawlSlice', () => {
  it('moves on when the first page of a slice cannot be read within the slice', async () => {
    const site = siteOf(SITE_URL);
    if (site === null) throw new Error('no site');
    // A short call time, so the slice's time rule bites after 400 ms: a call starts only while
    // elapsed + 100 ms + 1 s fits the 1500 ms slice.
    const policy: EgressPolicy = { ...sitePolicy(site), timeoutMs: 100 };
    const requested: string[] = [];
    const gate: Egress = {
      check: (url, p) => {
        const host = new URL(url).hostname;
        return p.hosts.includes(host)
          ? { ok: true, host }
          : { ok: false, code: 'host_not_allowed' };
      },
      async request(req) {
        const url = new URL(req.url);
        requested.push(url.pathname);
        const call = { method: req.method, host: url.hostname, path: url.pathname };
        if (url.pathname === '/robots.txt') {
          return {
            status: 404,
            headers: {},
            body: new Uint8Array(),
            address: '127.0.0.1',
            ms: 0,
            call,
          };
        }
        // Every page answers slowly with a redirect to the next one.
        await new Promise((r) => setTimeout(r, 500));
        return {
          status: 301,
          headers: { location: `${url.pathname}x` },
          body: new Uint8Array(),
          address: '127.0.0.1',
          ms: 500,
          call,
        };
      },
    };
    const recorded: { page: CrawlPage; outcome: PageOutcome }[] = [];
    const store: CrawlPageStore = {
      queued: async () => [],
      fetched: async () => recorded.length,
      known: async () => recorded.length,
      record: async (page, outcome) => {
        recorded.push({ page, outcome });
        return 0;
      },
    };
    const result = await crawlSlice(site, store, {
      gate,
      policy,
      userAgent: 'VanyreBot/1.0',
      limits: { sliceMs: 1500 },
    });
    // The second hop would start too late: the start page is failed, not left queued for ever.
    expect(requested).toEqual(['/robots.txt', '/']);
    expect(result).toEqual({ finished: false, fetched: 1 });
    expect(recorded.map((r) => [r.page.url, r.outcome])).toEqual([
      [SITE_URL, { state: 'failed', code: 'timeout' }],
    ]);
    // The next slice finds nothing left and ends the run.
    expect(await crawlSlice(site, store, { gate, policy, userAgent: 'VanyreBot/1.0' })).toEqual({
      finished: true,
      fetched: 0,
    });
  });

  // F-35 (TKNWS11): a call the gate ended after reading part of the answer (timeout, connection
  // lost mid-body) counted no bytes, so a slice of such calls could read past its `maxBytes`.
  it('F-35: counts the whole answer limit for a call cut off mid-answer, so a slice keeps its bytes', async () => {
    const site = siteOf(SITE_URL);
    if (site === null) throw new Error('no site');
    const policy = sitePolicy(site);
    const limit = policy.maxResponseBytes as number;
    const requested: string[] = [];
    const codes = ['timeout', 'connect_failed', 'timeout', 'connect_failed'] as const;
    const gate: Egress = {
      check: (url, p) => {
        const host = new URL(url).hostname;
        return p.hosts.includes(host)
          ? { ok: true, host }
          : { ok: false, code: 'host_not_allowed' };
      },
      async request(req) {
        const url = new URL(req.url);
        const call = { method: req.method, host: url.hostname, path: url.pathname };
        if (url.pathname === '/robots.txt') {
          return {
            status: 404,
            headers: {},
            body: new Uint8Array(),
            address: '127.0.0.1',
            ms: 0,
            call,
          };
        }
        // Each page is cut off after the gate read part of its answer.
        const code = codes[requested.length % codes.length] ?? 'timeout';
        requested.push(url.pathname);
        throw new EgressError(code);
      },
    };
    const pages: CrawlPage[] = Array.from({ length: 8 }, (_, i) => ({
      url: `${SITE_URL}page-${i}`,
      urlHash: `${i}`.padStart(64, '0'),
      depth: 1,
      contentHash: null,
    }));
    const recorded: { page: CrawlPage; outcome: PageOutcome }[] = [];
    const store: CrawlPageStore = {
      queued: async () => pages.filter((p) => !recorded.some((r) => r.page.urlHash === p.urlHash)),
      fetched: async () => recorded.length,
      known: async () => pages.length,
      record: async (page, outcome) => {
        recorded.push({ page, outcome });
        return 0;
      },
    };
    // Room for three answers at the limit: the fourth call would pass it and is never started.
    const result = await crawlSlice(site, store, {
      gate,
      policy,
      userAgent: 'VanyreBot/1.0',
      limits: { maxBytes: 3 * limit },
    });
    expect(requested).toHaveLength(3);
    expect(result).toEqual({ finished: false, fetched: 3 });
    expect(recorded.map((r) => r.outcome)).toEqual([
      { state: 'failed', code: 'timeout' },
      { state: 'failed', code: 'connect_failed' },
      { state: 'failed', code: 'timeout' },
    ]);
  });
});
