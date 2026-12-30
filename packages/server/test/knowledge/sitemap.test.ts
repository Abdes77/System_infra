// The sitemap in the crawl (TWS11S05c; docs/design/part-45.md, Q45.1103): the job `knowledge.crawl`
// on small made-up sites served by the local test server through the real gate. Asked for when the
// start page was read, from robots.txt, the default address or an index, three files at most, in
// the time the style sheets leave; its pages join the start page's links under a link's rules;
// whatever goes wrong with it, the start page is recorded. Without the feature nobody asks for it.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { TestReply } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { pageKey } from '@erp/knowledge';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { type CrawlLink, MAX_SITEMAP_PAGES, pageHash } from '../../src/knowledge/crawl.ts';
import { type CrawlJobOptions, runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import {
  type CrawlPageStore,
  type CrawlSliceOptions,
  crawlSlice,
  siteOf,
  sitePolicy,
} from '../../src/knowledge/index.ts';
import { addSource, readSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { grantFeatures } from '../inbox/support.ts';
import {
  type FixtureSite,
  OFF_SITE_HOST,
  SITE_HOST,
  SITE_URL,
  startSite,
  TWIN_HOST,
} from './site.ts';
import { inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const at = (path: string) => `https://${SITE_HOST}${path}`;
const reply = (type: string, body: string | Uint8Array): TestReply => ({
  status: 200,
  headers: { 'content-type': type },
  body,
});
const html = (body: string, head = '') =>
  reply('text/html', `<!doctype html><html><head>${head}</head><body>${body}</body></html>`);
const robots = (...lines: string[]) => reply('text/plain', lines.join('\n'));
const entries = (name: string, addresses: readonly string[]) =>
  addresses.map((address) => `<${name}><loc>${address}</loc></${name}>`).join('');
const pagesXml = (...addresses: string[]) =>
  `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries('url', addresses)}</urlset>`;
const indexXml = (...addresses: string[]) =>
  `<?xml version="1.0"?><sitemapindex>${entries('sitemap', addresses)}</sitemapindex>`;
const xml = (body: string) => reply('application/xml', body);

/** The start page of the sites below: one link, so every other page read is the sitemap's. */
const HOME = html('<p>Vi lägger tak.</p><a href="/linked">Mer</a>');
const PLAIN = html('<p>En sida.</p>');

type Answer = TestReply | (() => TestReply | Promise<TestReply>);
const sites: FixtureSite[] = [];
/** A site of these paths; `//<host>/<path>` answers for one host only. The rest is 404. */
async function serve(pages: Record<string, Answer>): Promise<FixtureSite> {
  const site = await startSite({
    handler: (host, path) => {
      const answer = pages[`//${host}${path}`] ?? pages[path] ?? { status: 404 };
      return typeof answer === 'function' ? answer() : answer;
    },
  });
  sites.push(site);
  setEgressForTests(site.gate);
  return site;
}
afterEach(async () => {
  setEgressForTests(null);
  for (const site of sites.splice(0)) await site.close();
});

/** A tenant with a confirmed website that waits to be read. */
async function website(features: readonly string[] = ['knowledge.profile']) {
  const t = await knowledgeTenant('ksm');
  if (features.length > 0) await grantFeatures(t.tenantId, features);
  const input = { url: SITE_URL, own: true, mustConfirm: true };
  const { id } = await addSource(t.db, t.actor(), input);
  return { t, id };
}
type Website = Awaited<ReturnType<typeof website>>;

/** Reads the source until its run ends; the milliseconds of each slice. */
async function crawl({ t, id: sourceId }: Website, options: CrawlJobOptions = {}) {
  const slices: number[] = [];
  for (let run = 0; run < 20; run += 1) {
    const id = newId();
    const ctx: JobContext = {
      job: 'knowledge.crawl',
      tenantId: t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:sitemap-test-${id}` },
      event: { id, topic: 'job.knowledge.crawl', payload: { sourceId }, createdAt: new Date() },
      idempotencyKey: `knowledge.crawl:${id}`,
      commit: (change) => commitChange(t.db, change),
    };
    const started = performance.now();
    const result = await runKnowledgeCrawl(ctx, options);
    slices.push(performance.now() - started);
    if (result === undefined) return slices;
  }
  throw new Error('the reading did not end in 20 slices');
}

type PageRow = { url: string; state: string; depth: number };
const pagesOf = async (t: KnowledgeTenant) => {
  const all = await rows<PageRow>(
    t,
    `select url, state, depth from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`,
  );
  return Object.fromEntries(all.map((row) => [row.url, `${row.state} ${row.depth}`]));
};
/** What was asked for, robots.txt left out, in order. */
const asked = (site: FixtureSite) => site.pageRequests().map((p) => p.replace(SITE_HOST, ''));
const START = { [at('/')]: 'read 0', [at('/linked')]: 'read 1' };

describe('a reading asks for the sitemap', () => {
  it('robots.txt names: a page only the sitemap knows is read, once and at depth 1', async () => {
    const site = await serve({
      '/robots.txt': robots('User-agent: *', 'Allow: /', `Sitemap: ${at('/maps/all.xml')}`),
      '/': HOME,
      '/linked': PLAIN,
      '/maps/all.xml': xml(pagesXml(at('/hidden'), at('/linked/'), at('/'), at('/hidden#top'))),
      '/hidden': PLAIN,
    });
    const w = await website();
    await crawl(w);
    expect(asked(site).slice(0, 2)).toEqual(['/', '/maps/all.xml']);
    expect(asked(site).sort()).toEqual(['/', '/hidden', '/linked', '/maps/all.xml']);
    expect(site.robotsRequests(SITE_HOST)).toBe(1);
    expect(await pagesOf(w.t)).toEqual({ ...START, [at('/hidden')]: 'read 1' });
    expect(await readSource(w.t.db, w.id)).toMatchObject({ status: 'ready', pagesFound: 3 });
    const [call] = site.calls.filter(({ url }) => url === at('/maps/all.xml'));
    expect(call?.policy).toMatchObject({ hosts: [SITE_HOST, TWIN_HOST], maxRedirects: 0 });
  });

  it.each([
    ['without a robots.txt', { status: 404 } as TestReply],
    ['when robots.txt names none', robots('User-agent: *', 'Disallow: /secret/')],
  ])('at the default address %s', async (_name, answer) => {
    const site = await serve({
      '/robots.txt': answer,
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': xml(pagesXml(at('/hidden'))),
      '/hidden': PLAIN,
    });
    const w = await website();
    await crawl(w);
    expect(asked(site)).toContain('/hidden');
    expect(asked(site).filter((path) => path.endsWith('.xml'))).toEqual(['/sitemap.xml']);
  });

  it("that the other host's robots.txt names when the start host sends there, asked for once", async () => {
    const site = await serve({
      [`//${SITE_HOST}/robots.txt`]: {
        status: 301,
        headers: { location: `https://${TWIN_HOST}/robots.txt` },
      },
      [`//${TWIN_HOST}/robots.txt`]: robots(`Sitemap: https://${TWIN_HOST}/twin.xml`),
      '/': HOME,
      '/linked': PLAIN,
      [`//${TWIN_HOST}/twin.xml`]: xml(pagesXml(`https://${TWIN_HOST}/hidden`)),
      '/hidden': PLAIN,
    });
    await crawl(await website());
    expect(asked(site)).toEqual(expect.arrayContaining(['www./twin.xml', 'www./hidden']));
    expect([site.robotsRequests(SITE_HOST), site.robotsRequests(TWIN_HOST)]).toEqual([1, 1]);
  });

  it('files of an index, two at most, and never what those name in turn', async () => {
    const site = await serve({
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': xml(indexXml(at('/post.xml'), at('/page-1.xml'), at('/page-2.xml'))),
      '/page-1.xml': xml(pagesXml(at('/hidden'))),
      '/page-2.xml': xml(indexXml(at('/deeper.xml'))),
      '/deeper.xml': xml(pagesXml(at('/deeper'))),
      '/post.xml': xml(pagesXml(at('/post'))),
      '/hidden': PLAIN,
    });
    await crawl(await website());
    const files = asked(site).filter((path) => path.endsWith('.xml'));
    expect(files).toEqual(['/sitemap.xml', '/page-1.xml', '/page-2.xml']);
    expect(asked(site)).toContain('/hidden');
  });

  it('an index named by an index: its files are not asked for although a third one may be', async () => {
    const site = await serve({
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': xml(indexXml(at('/inner.xml'))),
      '/inner.xml': xml(indexXml(at('/deeper.xml'))),
      '/deeper.xml': xml(pagesXml(at('/deeper'))),
    });
    await crawl(await website());
    expect(asked(site)).toEqual(['/', '/sitemap.xml', '/inner.xml', '/linked']);
  });

  it('three files in all, also when robots.txt names two and both are an index', async () => {
    const site = await serve({
      '/robots.txt': robots(`Sitemap: ${at('/a.xml')}`, `Sitemap: ${at('/b.xml')}`),
      '/': HOME,
      '/linked': PLAIN,
      // Each names the other one too, which is not asked for twice.
      '/a.xml': xml(indexXml(at('/b.xml'), at('/a-1.xml'))),
      '/b.xml': xml(indexXml(at('/a.xml'), at('/b-1.xml'))),
      '/a-1.xml': xml(indexXml(at('/loop.xml'))),
    });
    await crawl(await website());
    expect(asked(site).filter((path) => path.endsWith('.xml'))).toEqual([
      '/a.xml',
      '/b.xml',
      '/a-1.xml',
    ]);
  });
});

describe('a sitemap gets nothing read that a link could not', () => {
  it('another host, a private address, another port, a file, a disallowed path: 0 requests', async () => {
    const outside = [
      `https://${OFF_SITE_HOST}/partner`,
      'https://10.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data',
      'https://[::1]/admin',
      'https://localhost/admin',
      `${at('')}:8443/port`,
      `https://user:word@${SITE_HOST}/user`,
      at('/brochure.pdf'),
      at('/login'),
      'file:///etc/passwd',
    ];
    const site = await serve({
      '/robots.txt': robots(
        'User-agent: *',
        'Disallow: /secret/',
        `Sitemap: https://${OFF_SITE_HOST}/sitemap.xml`,
        'Sitemap: https://10.0.0.1/sitemap.xml',
        `Sitemap: ${at('/index.xml')}`,
      ),
      '/': HOME,
      '/linked': PLAIN,
      '/index.xml': xml(
        indexXml(`https://${OFF_SITE_HOST}/more.xml`, 'https://10.0.0.1/more.xml', at('/ok.xml')),
      ),
      '/ok.xml': xml(pagesXml(...outside, at('/secret/plan'), at('/hidden'))),
      '/hidden': PLAIN,
      '/secret/plan': PLAIN,
    });
    const w = await website();
    await crawl(w);
    expect(asked(site).sort()).toEqual(['/', '/hidden', '/index.xml', '/linked', '/ok.xml']);
    expect(site.offSite.connections).toBe(0);
    expect(new Set(site.calls.map((call) => call.host))).toEqual(new Set([SITE_HOST]));
    expect(await pagesOf(w.t)).toEqual({
      ...START,
      [at('/hidden')]: 'read 1',
      [at('/secret/plan')]: 'disallowed 1',
    });
  });

  it('a sitemap robots.txt disallows is not asked for', async () => {
    const site = await serve({
      '/robots.txt': robots('User-agent: *', 'Disallow: /maps/', `Sitemap: ${at('/maps/a.xml')}`),
      '/': HOME,
      '/linked': PLAIN,
      '/maps/a.xml': xml(pagesXml(at('/hidden'))),
    });
    await crawl(await website());
    expect(asked(site)).toEqual(['/', '/linked']);
  });

  it('a page it names that redirects to another host is not followed', async () => {
    const site = await serve({
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': xml(pagesXml(at('/away'))),
      '/away': { status: 302, headers: { location: `https://${OFF_SITE_HOST}/x` } },
    });
    const w = await website();
    await crawl(w);
    expect(await pagesOf(w.t)).toMatchObject({ [at('/away')]: 'off_site 1' });
    expect(site.offSite.connections).toBe(0);
  });
});

describe('a sitemap that goes wrong', () => {
  const named = pagesXml(at('/hidden'));
  it.each<[string, TestReply]>([
    ['answers 302', { status: 302, headers: { location: '/moved.xml' }, body: named }],
    ['answers 500', { status: 500, headers: { 'content-type': 'text/xml' }, body: named }],
    // As the bytes of a gzip file begin; the addresses after them are never looked at.
    [
      'is a gzip file',
      reply(
        'application/gzip',
        Buffer.concat([Buffer.from([0x1f, 0x8b, 8, 0]), Buffer.from(named)]),
      ),
    ],
    [
      'has 5 MB',
      xml(named.replace('<urlset', `<!--${Buffer.alloc(5 * 1_048_576, 'x')}--><urlset`)),
    ],
    ['is a page', reply('text/html; charset=utf-8', named)],
    ['is no sitemap', xml('<rss><loc>x</loc></rss>')],
  ])('that %s leaves the reading as it is without one', async (_name, answer) => {
    const site = await serve({
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': answer,
      '/moved.xml': xml(named),
      '/hidden': PLAIN,
    });
    const w = await website();
    await crawl(w);
    expect(asked(site)).toEqual(['/', '/sitemap.xml', '/linked']);
    expect(await pagesOf(w.t)).toEqual(START);
    expect(await readSource(w.t.db, w.id)).toMatchObject({ status: 'ready', lastErrorCode: null });
  });

  it('that never answers is given up after 5 s; the next file and the pages are read', async () => {
    const site = await serve({
      '/robots.txt': robots(`Sitemap: ${at('/never.xml')}`, `Sitemap: ${at('/ok.xml')}`),
      '/': HOME,
      '/linked': PLAIN,
      '/never.xml': { hang: true },
      '/ok.xml': xml(pagesXml(at('/hidden'))),
      '/hidden': PLAIN,
    });
    const w = await website();
    const slices = await crawl(w);
    for (const slice of slices) expect(slice).toBeLessThan(14_000);
    expect(asked(site).filter((path) => path === '/never.xml')).toHaveLength(1);
    expect(await pagesOf(w.t)).toEqual({ ...START, [at('/hidden')]: 'read 1' });
  }, 30_000);

  it('three slow sheets and a slow sitemap together: 6 s at most, the start page is recorded', async () => {
    const sheets = ['/a.css', '/b.css', '/c.css'];
    const site = await serve({
      '/': html(
        '<a href="/linked">Mer</a>',
        sheets.map((href) => `<link rel="stylesheet" href="${href}">`).join(''),
      ),
      '/linked': PLAIN,
      ...Object.fromEntries(
        // The first two answer, late; the third and the sitemap never do.
        sheets.map((path, i) => [
          path,
          i === 2
            ? { hang: true as const }
            : () =>
                new Promise<TestReply>((done) =>
                  setTimeout(() => done(reply('text/css', 'a{color:#c03}')), 1_800),
                ),
        ]),
      ),
      '/sitemap.xml': { hang: true },
    });
    const w = await website();
    const [first = 0, ...others] = await crawl(w);
    expect(first).toBeLessThan(14_000);
    expect(others).toEqual([]);
    expect(await pagesOf(w.t)).toEqual(START);
    const extras = site.calls.filter(({ url }) => /\.(?:css|xml)$/.test(url));
    expect(extras.map(({ url }) => new URL(url).pathname).slice(0, 3)).toEqual(sheets);
    // Each call waits for what is left of the 6 s, not for a time of its own.
    const waits = extras.map((call) => call.policy.timeoutMs ?? 0);
    expect(waits[0]).toBe(5_000);
    expect(waits[1]).toBeLessThanOrEqual(4_200);
    expect(waits[2]).toBeLessThanOrEqual(2_400);
    for (const wait of waits.slice(3)) expect(wait).toBeLessThan(100);
  }, 30_000);

  it('a sitemap after a quick sheet has what is left of the 6 s', async () => {
    const site = await serve({
      '/': html('<a href="/linked">Mer</a>', '<link rel="stylesheet" href="/a.css">'),
      '/linked': PLAIN,
      '/a.css': () =>
        new Promise((done) => setTimeout(() => done(reply('text/css', 'a{color:#c03}')), 2_500)),
      '/sitemap.xml': { hang: true },
    });
    const w = await website();
    await crawl(w);
    const [call] = site.calls.filter(({ url }) => url === at('/sitemap.xml'));
    expect(call?.policy.timeoutMs).toBeGreaterThan(2_000);
    expect(call?.policy.timeoutMs).toBeLessThanOrEqual(3_500);
    expect(await pagesOf(w.t)).toEqual(START);
  }, 30_000);
});

describe('how many pages it adds', () => {
  const many = Array.from({ length: 150 }, (_, i) => at(`/p${String(i).padStart(3, '0')}`));
  const site = siteOf(SITE_URL);
  if (site === null) throw new Error('no site');
  const hashOf = (url: string) => pageHash(String(pageKey(url)));

  /** The links the start page is recorded with, in a store that knows `known` pages. */
  async function linksWith(
    known: readonly string[],
    count = known.length,
    options: Partial<CrawlSliceOptions> = {},
    over: Partial<CrawlPageStore> = {},
  ) {
    const served = await serve({
      '/': HOME,
      '/sitemap.xml': xml(pagesXml(at('/linked'), ...many)),
    });
    const hashes = new Set(known.map(hashOf));
    let recorded: CrawlLink[] | undefined;
    const store: CrawlPageStore = {
      queued: async () => [],
      fetched: async () => (recorded === undefined ? 0 : 1),
      known: async () => count,
      knownOf: async (urlHashes) => new Set(urlHashes.filter((hash) => hashes.has(hash))),
      record: async (_page, _outcome, links) => {
        recorded = links;
        return links.length;
      },
      ...over,
    };
    await crawlSlice(site as NonNullable<typeof site>, store, {
      gate: served.gate,
      policy: sitePolicy(site as NonNullable<typeof site>),
      userAgent: 'VanyreBot/1.0',
      sitemap: true,
      ...options,
    });
    return { links: recorded?.map((link) => link.url), files: asked(served).length - 1 };
  }

  it('100 at most, after the links of the page', async () => {
    expect(MAX_SITEMAP_PAGES).toBe(100);
    const { links } = await linksWith([]);
    expect(links).toEqual([at('/linked'), ...many.slice(0, 100)]);
  });

  it('only pages not known yet count', async () => {
    const { links } = await linksWith(many.slice(0, 30));
    expect(links).toEqual([at('/linked'), ...many.slice(30, 130)]);
  });

  it('the page keeps its own links when the store cannot say which pages it knows', async () => {
    const knownOf = async () => Promise.reject(new Error('no database'));
    expect(await linksWith([], 0, {}, { knownOf })).toEqual({ links: [at('/linked')], files: 1 });
  });

  it('never more than the 300 pages a source remembers', async () => {
    // 290 known and the start page itself: room for 9, one of them the link.
    const { links } = await linksWith([], 290);
    expect(links).toEqual([at('/linked'), ...many.slice(0, 8)]);
  });

  it('is not asked for where nothing of it could be read', async () => {
    expect(await linksWith([], 299)).toEqual({ links: [], files: 0 });
    const alone = await linksWith([], 0, { limits: { maxDepth: 0, maxPages: 1 } });
    expect(alone).toEqual({ links: [], files: 0 });
    expect((await linksWith([], 0, { sitemap: false })).files).toBe(0);
  });

  it('a website read again gets the pages it did not know', async () => {
    const first = many.slice(0, 3);
    let named = first;
    await serve({
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': () => xml(pagesXml(...named)),
      ...Object.fromEntries(many.map((url) => [new URL(url).pathname, PLAIN])),
    });
    const w = await website();
    await crawl(w);
    named = many.slice(1, 5);
    await requestCrawl(w.t.db, w.t.actor(), { id: w.id, mustConfirm: true });
    await crawl(w);
    const pages = await pagesOf(w.t);
    expect(Object.keys(pages).sort()).toEqual([at('/'), at('/linked'), ...many.slice(0, 5)].sort());
    expect(pages[at('/p000')]).toBe('unchanged 1');
    expect(pages[at('/p004')]).toBe('read 1');
  });
});

describe('a website read again whose pages outnumber one reading', () => {
  it('starts with the start page: its sitemap is asked for again, a page new in it is read', async () => {
    // Every one of these goes before the start page in the visiting order (`orderFrontier`).
    const services = Array.from({ length: 150 }, (_, i) => at(`/service-${i + 100}`));
    let named = services;
    const site = await serve({
      '/': HOME,
      '/linked': PLAIN,
      '/sitemap.xml': () => xml(pagesXml(...named)),
      ...Object.fromEntries(services.map((url) => [new URL(url).pathname, PLAIN])),
      '/service-001': PLAIN,
    });
    const w = await website();
    await crawl(w);
    expect(asked(site).slice(0, 2)).toEqual(['/', '/sitemap.xml']);
    const from = asked(site).length;
    named = [at('/service-001'), ...services];
    await requestCrawl(w.t.db, w.t.actor(), { id: w.id, mustConfirm: true });
    await crawl(w);
    const again = asked(site).slice(from);
    expect(again.slice(0, 3)).toEqual(['/', '/sitemap.xml', '/service-001']);
    // 60 pages and the sitemap.
    expect(again).toHaveLength(61);
    const pages = await pagesOf(w.t);
    expect(pages[at('/')]).toBe('unchanged 0');
    // The first reading took 100 of the 150: those are known, so the second one takes the rest.
    expect(Object.keys(pages).sort()).toEqual([at('/'), at('/linked'), ...named].sort());
  }, 60_000);
});

describe('no sitemap is asked for', () => {
  const pages = { '/': HOME, '/linked': PLAIN, '/sitemap.xml': xml(pagesXml(at('/hidden'))) };

  it('without the feature', async () => {
    const site = await serve(pages);
    await crawl(await website([]));
    expect(asked(site)).toEqual(['/', '/linked']);
  });

  it('for a public page', async () => {
    const site = await serve(pages);
    const w = await website();
    await inChange(w.t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_sources set kind = 'public_page' where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    await crawl(w);
    expect(asked(site)).not.toContain('/sitemap.xml');
  });
});
