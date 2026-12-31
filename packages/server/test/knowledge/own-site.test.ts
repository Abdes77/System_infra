// A website this platform made is never read (TWS11S09; Q45.1114): what an automation wrote there would
// come back as a fact that proves itself. Every way that could lead to one is tried here with a server
// behind it that would answer: asking for a reading, a job queued before, the 30 days, a public page, a
// link, a sitemap, a style sheet, a picture and a redirect. What a source gave stays, and the readings a
// tenant may ask for in a day are not used.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { sitesDomainFromEnv } from '@erp/egress';
import { createTestEgress, startTestServer, type TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { runKnowledgePictures } from '../../src/knowledge/brand-pictures.ts';
import { isOwnSite } from '../../src/knowledge/own-site.ts';
import { saveProfile } from '../../src/knowledge/profile.ts';
import {
  addPublicPage,
  confirmPublicPage,
  listPublicPages,
} from '../../src/knowledge/public-pages.ts';
import { runKnowledgeRefresh } from '../../src/knowledge/refresh.ts';
import { addSource, readSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  active,
  auditOf,
  eventCount,
  jobContext,
  PROFILE,
  page,
  read,
  readingTenant,
  setSource,
  siteFacts,
  slice,
  website,
} from './reading-support.ts';
import { asMigrator, KNOWLEDGE_FEATURES, type KnowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DOMAIN = 'sites.example.net';
const OURS = `a.${DOMAIN}`;
const NEAR = `not${DOMAIN}`;
const LONGER = `${DOMAIN}.example.org`;
const THEIRS = 'exempeltak.example.com';
const TEXT =
  'We lay and mend roofs in the whole of Example County, for houses and for associations.';

let replies: Record<string, TestReply> = {};
let server: Awaited<ReturnType<typeof startTestServer>>;
const requests = () =>
  server.requests.map((r) => `${(r.headers.host ?? '').replace(/:\d+$/, '')}${r.path}`);
const askedOurs = () => requests().filter((one) => one.split('/')[0]?.endsWith(DOMAIN) === true);

/** A gate that reaches every host of the test; `knows`: it refuses our own domain, as in production. */
function openGate(knows: boolean): void {
  const hosts = [OURS, DOMAIN, NEAR, LONGER, THEIRS].flatMap((host) => [host, `www.${host}`]);
  const domain = knows ? sitesDomainFromEnv() : null;
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(
        hosts.map((host) => [host, { address: '127.0.0.1', port: server.port }]),
      ),
      ...(domain === null ? {} : { selfDomains: [domain] }),
    }),
  );
}

beforeEach(async () => {
  replies = {};
  server = await startTestServer((r) => {
    const host = (r.headers.host ?? '').replace(/:\d+$/, '');
    return replies[`${host}${r.path}`] ?? (r.path === '/' ? page([TEXT]) : { status: 404 });
  });
  openGate(false);
  vi.stubEnv('SITES_DOMAIN', DOMAIN);
});
afterEach(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await server.close();
});

/** Does `work` as before the domain was ours. */
async function before<T>(work: () => Promise<T>): Promise<T> {
  vi.stubEnv('SITES_DOMAIN', '');
  try {
    return await work();
  } finally {
    vi.stubEnv('SITES_DOMAIN', DOMAIN);
  }
}
const issuesOf = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof ValidationError ? error.issues : error),
  );
const crawlJobs = (t: KnowledgeTenant) => eventCount(t, 'job.knowledge.crawl');

describe('isOwnSite', () => {
  it.each([
    [DOMAIN, true],
    [OURS, true],
    [`x.y.${DOMAIN}`, true],
    ['A.Sites.EXAMPLE.net', true],
    [`${OURS}.`, true],
    [`${OURS}:8443`, true],
    [`${OURS}.:443`, true],
    [NEAR, false],
    [LONGER, false],
    ['example.net', false],
    ['net', false],
    ['', false],
  ])('%s: %s', async (host, ours) => {
    expect(await isOwnSite(host)).toBe(ours);
  });

  it.each([
    ['with a port', `${DOMAIN}:3003`, true],
    ['with a final dot', `${DOMAIN}.`, true],
    ['in capitals, with blanks', ' Sites.Example.NET ', true],
    ['empty', '', false],
    ['blank', '  ', false],
    ['of one label', 'net', false],
    ['a dot', '.', false],
    ['an address with its scheme', `https://${DOMAIN}`, false],
    ['a list', `${DOMAIN},example.org`, false],
    ['in capitals with a dot and a port', `SITES.example.net.:443`, true],
  ])('the variable %s', async (_name, value, ours) => {
    vi.stubEnv('SITES_DOMAIN', value);
    expect(await isOwnSite(OURS)).toBe(ours);
    expect(await isOwnSite('other.example.org')).toBe(false);
    expect(await isOwnSite(NEAR)).toBe(false);
  });

  it('knows a name with letters of its own in both forms', async () => {
    for (const value of ['sidor.exämpel.example', 'sidor.xn--exmpel-cua.example']) {
      vi.stubEnv('SITES_DOMAIN', value);
      for (const host of ['A.SIDOR.EXÄMPEL.example', 'a.sidor.xn--exmpel-cua.example.']) {
        expect(await isOwnSite(host)).toBe(true);
      }
      expect(await isOwnSite('a.sidor.exampel.example')).toBe(false);
    }
  });

  it('without the variable nothing is ours', async () => {
    vi.stubEnv('SITES_DOMAIN', undefined);
    expect(await isOwnSite(OURS)).toBe(false);
  });
});

/** A tenant whose website, read before, is on a host that became ours; with a fact and a value of it. */
async function becameOurs() {
  const t = await readingTenant();
  const source = await before(async () => {
    const id = await website(t, `https://${OURS}/`);
    await read(t, id);
    return id;
  });
  const facts = await siteFacts(t, source, [{ quote: 'a sentence that is not there' }]);
  await saveProfile(t.db, t.actor(), {
    names: { value: ['Exempel Tak'], from: 'website', url: `https://${OURS}/` },
  });
  // robots.txt, the page and the sitemap.
  expect(askedOurs()).toHaveLength(3);
  server.requests.length = 0;
  /** All that a reading gave. */
  const given = async () => [
    await active(t, facts),
    await rows(t, 'select fields from tenant.knowledge_profile where tenant_id = $1::uuid'),
    await rows(t, 'select * from tenant.knowledge_crawl_pages where tenant_id = $1::uuid'),
  ];
  return { t, source, given };
}

describe('a source that is one of our own websites', () => {
  it('is not read when somebody asks: it is failed, own_site, no job, and what it gave stays', async () => {
    const { t, source, given } = await becameOurs();
    const [there, jobs] = [await given(), await crawlJobs(t)];
    const answered = await requestCrawl(t.db, t.actor(), { id: source });
    expect(answered).toMatchObject({ id: source, status: 'failed', lastErrorCode: 'own_site' });
    expect(await readSource(t.db, source)).toEqual(answered);
    expect(await crawlJobs(t)).toBe(jobs);
    expect(await auditOf(t, 'knowledge.source.crawl')).toEqual([
      { status: 'failed', code: 'own_site' },
    ]);
    await read(t, source);
    expect(requests()).toEqual([]);
    expect(await given()).toEqual(there);
  });

  it('is not read by a job queued before, nor by the next slice of a reading under way', async () => {
    const { t, source, given } = await becameOurs();
    replies[`${OURS}/`] = page([TEXT], ['/about']);
    await before(() => requestCrawl(t.db, t.actor(), { id: source }));
    expect(await before(() => slice(t, source, { limits: { slicePages: 1 } }))).toEqual({
      again: {},
    });
    const seen = requests().length;
    const there = await given();
    await read(t, source);
    expect(requests()).toHaveLength(seen);
    expect(await readSource(t.db, source)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'own_site',
    });
    expect(await given()).toEqual(there);

    await before(() => requestCrawl(t.db, t.actor(), { id: source }));
    // The last attempt too says why, and reads nothing.
    await slice(t, source, {}, true);
    expect(requests()).toHaveLength(seen);
    expect(await readSource(t.db, source)).toMatchObject({ lastErrorCode: 'own_site' });
  });

  it('is asked for by the 30 days once, reads nothing, and never again', async () => {
    const { t, source, given } = await becameOurs();
    const jobs = await crawlJobs(t);
    await setSource(t, source, `last_crawl_at = now() - interval '40 days'`);
    const there = await given();
    const refresh = () => runKnowledgeRefresh(jobContext(t, 'knowledge.refresh', null));
    await refresh();
    const closed = await readSource(t.db, source);
    expect(closed).toMatchObject({ status: 'failed', lastErrorCode: 'own_site' });
    await refresh();
    expect(await readSource(t.db, source)).toEqual(closed);
    expect(await crawlJobs(t)).toBe(jobs);
    expect(requests()).toEqual([]);
    expect(await given()).toEqual(there);
  });

  it('may be a public page: neither confirmed into a reading nor read by a job queued before', async () => {
    const t = await readingTenant();
    const url = `https://${OURS}/exempel-tak`;
    const listed = await before(() => addPublicPage(t.db, t.actor(), { url, max: 5 }));
    const closed = await confirmPublicPage(t.db, t.actor(), {
      id: listed.id,
      expectedVersion: listed.version,
    });
    expect(closed).toMatchObject({ state: 'failed', lastErrorCode: 'own_site' });
    expect(await crawlJobs(t)).toBe(0);

    await setSource(t, listed.id, `status = 'queued', crawl_started_at = now()`);
    await read(t, listed.id);
    expect(await listPublicPages(t.db)).toEqual([
      expect.objectContaining({ state: 'failed', lastErrorCode: 'own_site' }),
    ]);
    expect(requests()).toEqual([]);
  });

  it('is not added: knowledge_url_refused with own_site, however its host is written', async () => {
    const t = await readingTenant();
    const refused = [{ path: 'url', code: 'knowledge_url_refused', message: 'own_site' }];
    // With the gate that refuses it as `self_host` too: the first answer is ours.
    for (const knows of [false, true]) {
      openGate(knows);
      for (const url of [DOMAIN, `https://${OURS}/`, `HTTP://A.SITES.example.net./x`]) {
        const own = { own: true, mustConfirm: true };
        expect(await issuesOf(addSource(t.db, t.actor(), { url, ...own }))).toEqual(refused);
        expect(await issuesOf(addPublicPage(t.db, t.actor(), { url, max: 5 }))).toEqual(refused);
      }
    }
    expect(await rows(t, 'select id from tenant.knowledge_sources where tenant_id = $1')).toEqual(
      [],
    );
  });
});

describe('a website of somebody else', () => {
  it.each([NEAR, LONGER])('%s is read, however like ours its name is', async (host) => {
    openGate(true);
    const t = await readingTenant();
    const source = await website(t, `https://${host}/`);
    await read(t, source);
    expect(requests()).toContain(`${host}/`);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready', pagesFound: 1 });
  });

  it('is read although it stands under our domain when the variable is empty', async () => {
    vi.stubEnv('SITES_DOMAIN', '');
    openGate(true);
    const t = await readingTenant();
    const source = await website(t, `https://${OURS}/`);
    await read(t, source);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready', pagesFound: 1 });
  });

  it('leads to none of ours: not by a link, a sitemap, a style sheet, a picture or a redirect', async () => {
    openGate(true);
    const ours = `https://${OURS}`;
    replies[`${THEIRS}/robots.txt`] = {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: `User-agent: *\nAllow: /\nSitemap: ${ours}/sitemap.xml\nSitemap: https://${THEIRS}/sitemap.xml`,
    };
    replies[`${THEIRS}/sitemap.xml`] = {
      status: 200,
      headers: { 'content-type': 'application/xml' },
      body: `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${ours}/from-map</loc></url><url><loc>https://${THEIRS}/moved-map</loc></url></urlset>`,
    };
    replies[`${THEIRS}/`] = page(
      [TEXT, `<img src="${ours}/roof.jpg" alt="A roof"><img src="/moved.png" alt="Logo">`],
      [`${ours}/linked`, '/moved'],
      `<link rel="stylesheet" href="${ours}/site.css"><link rel="stylesheet" href="/moved.css">`,
    );
    for (const path of ['/moved', '/moved-map', '/moved.css', '/moved.png']) {
      replies[THEIRS + path] = { status: 302, headers: { location: `${ours}${path}` } };
    }
    const t = await readingTenant();
    const source = await website(t, `https://${THEIRS}/`);
    await read(t, source);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready' });
    for (let run = 0; run < 5; run += 1) {
      const pictures = jobContext(t, 'knowledge.pictures', { sourceId: source });
      if ((await runKnowledgePictures(pictures)) === undefined) break;
    }
    expect(requests()).toEqual(
      expect.arrayContaining(['/', '/moved', '/moved-map', '/sitemap.xml'].map((p) => THEIRS + p)),
    );
    expect(askedOurs()).toEqual([]);
    // Nor is it proposed as a page about the business.
    expect(await listPublicPages(t.db)).toEqual([]);
  }, 30_000);
});

describe('the readings of a day', () => {
  let ws: Workspace;
  const call = (path: string, input: unknown) =>
    answer<Record<string, unknown>>(
      testApp().as(ws.members.admin.session, ws.host).call(`knowledge.${path}`, input),
    );
  const sourceRow = async (id: string, url: string, kind: string) =>
    asMigrator(
      ws as unknown as KnowledgeTenant,
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, found_by)
       values ($1::uuid, $2::uuid, $3, $4, $5, 'idle', 'tenant')`,
      [id, kind, url, new URL(url).host],
    );

  it('are not used by a website or a page of ours', async () => {
    ws = await crmWorkspace();
    await grantFeatures(ws.tenantId, [...KNOWLEDGE_FEATURES, PROFILE]);
    const [site, listed] = [newId(), newId()];
    await sourceRow(site, `https://${OURS}/`, 'website');
    await sourceRow(listed, `https://${OURS}/page`, 'public_page');
    // More often than the three of a day, and without the question whose website it is.
    for (let n = 0; n < 4; n += 1) {
      const res = await call('sources.crawl', { id: site });
      expect(res).toMatchObject({
        status: 200,
        data: { status: 'failed', lastErrorCode: 'own_site' },
      });
    }
    let version = 1;
    for (let n = 0; n < 4; n += 1) {
      const res = await call('publicPages.confirm', { id: listed, expectedVersion: version });
      expect(res).toMatchObject({
        status: 200,
        data: { state: 'failed', lastErrorCode: 'own_site' },
      });
      version = Number(res.data.version);
    }
    const added = await call('sources.add', { url: `https://${OURS}/`, own: true });
    expect(added).toMatchObject({
      status: 422,
      data: {
        data: { issues: [{ path: 'url', code: 'knowledge_url_refused', message: 'own_site' }] },
      },
    });
    // All three are still there once the host is not ours.
    vi.stubEnv('SITES_DOMAIN', '');
    const again = async () => {
      await asMigrator(
        ws as unknown as KnowledgeTenant,
        `update tenant.knowledge_sources set status = 'ready' where tenant_id = $1::uuid`,
      );
      return (await call('sources.crawl', { id: site, own: true })).status;
    };
    expect([await again(), await again(), await again(), await again()]).toEqual([
      200, 200, 200, 422,
    ]);
    expect(requests()).toEqual([]);
  }, 30_000);
});
