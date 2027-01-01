// Public pages about the business (TWS11S07; docs/design/part-45.md section 6; Q45.1106, Q45.1111):
// which addresses are never taken, the few places of a tenant, what the website proposes, and what
// is asked for: nothing before a person said "this is us", then robots.txt and one page. Every
// request is counted at a local server that stands behind all hosts of the test.
import { commitChange, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestReply } from '@erp/egress/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { type PublicSearch, setPublicSearchForTests } from '../../src/adapters/public-search.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { saveFinds } from '../../src/knowledge/brand.ts';
import { runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from '../../src/knowledge/errors.ts';
import { extractHooks, KNOWLEDGE_EXTRACT_JOB } from '../../src/knowledge/extract.ts';
import { readProfile, saveProfile } from '../../src/knowledge/profile.ts';
import {
  addPublicPage,
  confirmPublicPage,
  listPublicPages,
  publicPageAllowed,
  removePublicPage,
  suggestPublicPages,
} from '../../src/knowledge/public-pages.ts';
import { isRefusedNetwork } from '../../src/knowledge/public-pages-networks.ts';
import {
  keepWithdrawnAfterRestore,
  type WaysInForce,
  waysInForce,
} from '../../src/knowledge/public-pages-restore.ts';
import { addSource, removeSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { grantFeatures } from '../inbox/support.ts';
import { extractWaiting } from './reading-support.ts';
import {
  asMigrator,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  putBackLater,
  rows,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const OWN = 'exempeltak.example.com';
const PLACES = 'places.example.org';
const PAGE = `https://${PLACES}/exempel-tak`;
const NETWORK = 'sv-se.facebook.com';
const LATER = 'network.example.net';

// ---------- a server behind every host ----------

const html = (body: string, head = ''): TestReply => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html lang="sv"><head>${head}</head><body>${body}</body></html>`,
});
const ld = (value: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const moved = (location: string): TestReply => ({ status: 302, headers: { location } });
const TEXT = 'Exempel Tak lägger och lagar tak i Exempelstad med omnejd, för hus och föreningar. ';
const DIRECTORY = html(
  `<h1>Exempel Tak</h1><p>${TEXT.repeat(4)}</p><p>Telefon: <a href="tel:+4684650041">08-465 00 41</a></p>
   <img src="/logo.png"><a href="/exempel-tak/omdomen">Omdömen</a><a href="https://other.example.net/">x</a>`,
  '<link rel="stylesheet" href="/site.css"><title>Exempel Tak</title>',
);

type Reply = TestReply | (() => TestReply | Promise<TestReply>);
let replies: Record<string, Reply> = {};
let server: Awaited<ReturnType<typeof startTestServer>>;
let gate: Egress;
/** Every request that reached the server, as `<host><path>`. */
const asked = () => server.requests.map((r) => `${hostOf(r.headers)}${r.path}`);
const hostOf = (headers: Record<string, string>) => (headers.host ?? '').replace(/:\d+$/, '');

beforeEach(async () => {
  replies = { [`${PLACES}/exempel-tak`]: DIRECTORY };
  server = await startTestServer((r) => {
    const reply = replies[`${hostOf(r.headers)}${r.path}`];
    if (reply === undefined) return { status: 404 };
    return typeof reply === 'function' ? reply() : reply;
  });
  const hosts = [OWN, PLACES, NETWORK, 'facebook.com', LATER].flatMap((h) => [h, `www.${h}`]);
  gate = createTestEgress({
    resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
    allowAddresses: ['127.0.0.1'],
    connect: Object.fromEntries(
      hosts.map((host) => [host, { address: '127.0.0.1', port: server.port }]),
    ),
    blocked: ['blocked.example.org'],
    selfDomains: ['vanyre.example'],
  });
  setEgressForTests(gate);
});
afterEach(async () => {
  setEgressForTests(null);
  setPublicSearchForTests(null);
  vi.restoreAllMocks();
  await server.close();
});

// ---------- a tenant ----------

async function tenant(features: readonly string[] = ['knowledge.profile']) {
  const t = await knowledgeTenant('kpp');
  if (features.length > 0) await grantFeatures(t.tenantId, features);
  return t;
}
const add = (t: KnowledgeTenant, url: string, max = 5) =>
  addPublicPage(t.db, t.actor(), { url, max });
const confirm = (t: KnowledgeTenant, page: { id: string; version: number }) =>
  confirmPublicPage(t.db, t.actor(), { id: page.id, expectedVersion: page.version });
const remove = (t: KnowledgeTenant, page: { id: string; version: number }) =>
  removePublicPage(t.db, t.actor(), { id: page.id, expectedVersion: page.version });
const now = async (t: KnowledgeTenant, id: string) => {
  const page = (await listPublicPages(t.db)).find((one) => one.id === id);
  if (page === undefined) throw new Error('not listed');
  return page;
};

/** One run of the job for a source; `run` goes on until it ends. */
function once(t: KnowledgeTenant, sourceId: string, lastAttempt = false) {
  const id = newId();
  const ctx: JobContext = {
    job: 'knowledge.crawl',
    tenantId: t.tenantId,
    attempt: lastAttempt ? 5 : 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:public-pages-${id}` },
    event: { id, topic: 'job.knowledge.crawl', payload: { sourceId }, createdAt: new Date() },
    idempotencyKey: `knowledge.crawl:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
  return runKnowledgeCrawl(ctx);
}
async function run(t: KnowledgeTenant, sourceId: string, lastAttempt = false) {
  for (let slice = 0; slice < 10; slice += 1) {
    if ((await once(t, sourceId, lastAttempt)) === undefined) return;
  }
  throw new Error('the reading did not end');
}

/** The tenant's own website, confirmed and queued. */
async function website(t: KnowledgeTenant): Promise<string> {
  const { id } = await addSource(t.db, t.actor(), {
    url: `https://${OWN}/`,
    own: true,
    mustConfirm: true,
  });
  return id;
}
/** Rows as another build or a list that was shorter left them. */
const seed = (t: KnowledgeTenant, url: string, set = '') =>
  inChange(t.db, async (tx) => {
    const id = newId();
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, found_by)
       values ($1::uuid, $2::uuid, 'public_page', $3, $4, 'website')`,
      [tx.tenantId, id, url, new URL(url).host],
    );
    if (set !== '') {
      await tx.query(
        `update tenant.knowledge_sources set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
    }
    return id;
  });
const QUEUED = `status = 'queued', crawl_started_at = now(), confirmed_at = now()`;
/** A fact read at the page; `edited`: a person changed it. */
const fact = (t: KnowledgeTenant, sourceId: string, title: string, edited = false) =>
  inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key, edited_by)
       values ($1::uuid, $3::uuid, $2::uuid, 'public', 'services', $4, $4, $4, $5, $3::text,
         case when $6::boolean then $7::uuid end)`,
      [tx.tenantId, sourceId, newId(), title, PAGE, edited, t.userId],
    ),
  );
const facts = (t: KnowledgeTenant) =>
  rows<{ title: string; archived: boolean }>(
    t,
    `select title, archived_at is not null as archived from tenant.knowledge_items
      where tenant_id = $1::uuid order by title`,
  );
const pageRows = async (t: KnowledgeTenant) =>
  Number(
    (
      await rows<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.knowledge_crawl_pages p
           join tenant.knowledge_sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
          where p.tenant_id = $1::uuid and s.kind = 'public_page'`,
      )
    )[0]?.n,
  );
const topics = (t: KnowledgeTenant, topic: string) =>
  asMigrator<{ payload: Record<string, unknown> }>(
    t,
    `select payload from tenant.outbox where tenant_id = $1::uuid and topic = $2 order by created_at, id`,
    [topic],
  );
const codeOf = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues.map((issue) => `${issue.path}:${issue.code}`).join();
};

// ---------- which addresses ----------

describe('the networks that are never asked', () => {
  it.each([
    'facebook.com',
    'sv-se.facebook.com',
    'M.Facebook.com.',
    'fb.me',
    'fb.watch',
    'm.me',
    'instagr.am',
    'pin.it',
    'redd.it',
    'g.co',
    'eniro.dk',
    'www.krak.dk',
    '1881.no',
    'www.gulesider.no',
    'www.proff.se',
    'proff.no',
    'www.proff.dk',
    'proff.fi',
    'wa.me',
    'api.whatsapp.com',
    't.me',
    'www.xing.com',
    'trustpilot.se',
    'dk.trustpilot.com',
    'www.trustpilot.co.uk',
    'se.linkedin.com',
    'mobile.x.com',
    'youtu.be',
    'maps.google.com',
    'google.se',
    'maps.google.co.uk',
    'www.google.com.br',
    'maps.app.goo.gl',
    'g.page',
    'tripadvisor.se',
    'www.tripadvisor.com.au',
    'yelp.co.uk',
    'se.trustpilot.com',
    'www.hitta.se',
    'bit.ly',
  ])('refuses %s', (host) => {
    expect(isRefusedNetwork(host)).toBe(true);
    expect(publicPageAllowed(`https://${host}/exempel-tak`)).toMatchObject({
      code: 'knowledge_network_refused',
    });
  });

  it.each([
    'notfacebook.com',
    'facebook.com.example.net',
    'google.example.org',
    'google.com.example.org',
    'notgoogle.se',
    'google-reviews.example',
    'xx.com',
    'box.com',
    'rabbit.ly',
    'hitta.example',
    'eproff.se',
    'proff-bygg.se',
    'proff.example',
    'krak.example',
    '21881.no',
    'mygulesider.no',
    'trustpilot.example.net',
    'mytrustpilot.se',
    'boxing.com',
    'at.me',
    'howa.me',
    'eniro.example.org',
    'example.com',
  ])('takes %s', (host) => {
    expect(isRefusedNetwork(host)).toBe(false);
  });
});

describe('an address', () => {
  it('is kept as https, without the fragment and with the host in lower case', () => {
    expect(publicPageAllowed('http://Places.Example.org/Exempel-Tak#top')).toEqual({
      ok: true,
      url: `https://${PLACES}/Exempel-Tak`,
      host: PLACES,
    });
    expect(publicPageAllowed(`${PLACES}/a`)).toMatchObject({
      ok: true,
      url: `https://${PLACES}/a`,
    });
  });

  it.each([
    ['ftp://places.example.org/x', 'knowledge_url_refused'],
    ['', 'knowledge_url_refused'],
    ['https://127.0.0.1/x', 'knowledge_url_refused'],
    ['https://server.local/x', 'knowledge_url_refused'],
    ['https://a.vanyre.example/x', 'knowledge_url_refused'],
    ['https://blocked.example.org/x', 'knowledge_url_refused'],
    ['https://places.example.org:8443/x', 'knowledge_url_refused'],
    ['https://me:secret@places.example.org/x', 'knowledge_url_refused'],
    [`https://places.example.org/${'x'.repeat(300)}`, 'knowledge_url_refused'],
    [`https://www.${OWN}/om-oss`, 'knowledge_own_website'],
  ])('%s is refused with %s', (url, code) => {
    expect(publicPageAllowed(url, `https://${OWN}/`)).toMatchObject({ ok: false, code });
  });
});

// ---------- the places ----------

describe('the places of a tenant', () => {
  it('an address the tenant gives waits for the confirmation; the same page again is no second one', async () => {
    const t = await tenant();
    const page = await add(t, 'http://www.places.example.org/exempel-tak/');
    expect(page).toMatchObject({
      url: 'https://www.places.example.org/exempel-tak/',
      host: `www.${PLACES}`,
      foundBy: 'tenant',
      state: 'suggested',
      confirmedAt: null,
      lastReadAt: null,
      version: 1,
    });
    expect(await add(t, `${PAGE}?utm_source=mail`)).toEqual(page);
    expect(await listPublicPages(t.db)).toEqual([page]);
    expect(await topics(t, 'job.knowledge.crawl')).toEqual([]);
    const audit = await asMigrator<{ detail: unknown }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.public_page.add'`,
    );
    expect(audit).toEqual([{ detail: { sourceId: page.id, version: 1, replaced: 0 } }]);
  });

  it('refuses a network, the own website and a refused address, and writes nothing', async () => {
    const t = await tenant();
    await website(t);
    expect(await codeOf(add(t, `https://${NETWORK}/exempeltak`))).toBe(
      'url:knowledge_network_refused',
    );
    expect(await codeOf(add(t, `https://www.${OWN}/om-oss`))).toBe('url:knowledge_own_website');
    expect(await codeOf(add(t, 'https://10.0.0.1/'))).toBe('url:knowledge_url_refused');
    expect(await listPublicPages(t.db)).toEqual([]);
  });

  it('a given address takes the place of the youngest proposal; five confirmed ones leave none', async () => {
    const t = await tenant();
    const own = [await add(t, `https://${PLACES}/t0`), await add(t, `https://${PLACES}/t1`)];
    for (const n of [0, 1, 2]) await seed(t, `https://${PLACES}/w${n}`);
    const paths = async () =>
      (await listPublicPages(t.db)).map(({ url }) => new URL(url).pathname.slice(1)).sort();
    await add(t, `https://${PLACES}/t2`);
    expect(await paths()).toEqual(['t0', 't1', 't2', 'w0', 'w1']);
    // The version of the row that went is kept for a tenant restore.
    const gone = await asMigrator<{ detail: unknown }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.source.remove'`,
    );
    expect(gone).toEqual([{ detail: { archivedItems: 0, version: 1, replaced: true } }]);

    // A page the tenant gave gives way only when no proposal of the website is left.
    for (const page of own) await confirm(t, page);
    await add(t, `https://${PLACES}/t3`);
    await add(t, `https://${PLACES}/t4`);
    expect(await paths()).toEqual(['t0', 't1', 't2', 't3', 't4']);
    await add(t, `https://${PLACES}/t5`);
    expect(await paths()).toEqual(['t0', 't1', 't2', 't3', 't5']);

    for (const page of await listPublicPages(t.db))
      if (page.confirmedAt === null) await confirm(t, page);
    expect(await codeOf(add(t, `https://${PLACES}/t6`))).toBe('url:knowledge_public_page_limit');
    expect(await paths()).toEqual(['t0', 't1', 't2', 't3', 't5']);
    // A higher limit has room, a lower one none; 0 is none at all.
    await add(t, `https://${PLACES}/t6`, 6);
    expect(await codeOf(add(t, `https://${PLACES}/t7`, 4))).toBe('url:knowledge_public_page_limit');
    expect(await codeOf(add(await tenant(), PAGE, 0))).toBe('url:knowledge_public_page_limit');
  });

  it('two calls at once cannot pass the limit', async () => {
    const t = await tenant();
    // From nothing, so that no row is there to wait for.
    await Promise.all(Array.from({ length: 6 }, (_, n) => add(t, `https://${PLACES}/f${n}`, 1)));
    const [only, ...more] = await listPublicPages(t.db);
    expect(more).toEqual([]);
    await remove(t, only as NonNullable<typeof only>);
    for (const n of [0, 1, 2, 3]) await confirm(t, await add(t, `https://${PLACES}/c${n}`));
    const both = await Promise.all([add(t, `${PAGE}-1`), add(t, `${PAGE}-2`)]);
    const listed = await listPublicPages(t.db);
    expect(listed).toHaveLength(5);
    expect(both.filter(({ id }) => listed.some((page) => page.id === id))).toHaveLength(1);
    await confirm(t, listed[4] as (typeof listed)[number]);
    const refused = await Promise.allSettled([add(t, `${PAGE}-3`), add(t, `${PAGE}-4`)]);
    expect(refused.map((one) => one.status)).toEqual(['rejected', 'rejected']);
    expect(await listPublicPages(t.db)).toHaveLength(5);
  });

  it('a given address and a proposal at once cannot pass it either', async () => {
    const t = await tenant();
    replies[`${OWN}/`] = html(`<a href="${PAGE}">x</a><a href="${PAGE}-2">y</a>`);
    await run(t, await website(t));
    for (const page of await listPublicPages(t.db)) await remove(t, page);
    await inChange(t.db, (tx) =>
      tx.query(
        `delete from tenant.knowledge_sources where tenant_id = $1::uuid and kind = 'public_page'`,
        [tx.tenantId],
      ),
    );
    await Promise.all([add(t, `${PAGE}-3`, 2), suggestPublicPages(t.db, t.actor(), 2)]);
    expect(await listPublicPages(t.db)).toHaveLength(2);
  });
});

// ---------- confirming and removing ----------

describe('confirming', () => {
  it('keeps when and who, queues one reading, and refuses a stale version, a second reading and an unknown id', async () => {
    const t = await tenant();
    const page = await add(t, PAGE);
    const confirmed = await confirm(t, page);
    expect(confirmed).toMatchObject({
      id: page.id,
      state: 'reading',
      foundBy: 'tenant',
      version: 2,
    });
    expect(confirmed.confirmedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(confirmed)).not.toContain(t.userId);
    expect(await topics(t, 'job.knowledge.crawl')).toEqual([{ payload: { sourceId: page.id } }]);
    await expect(confirm(t, page)).rejects.toThrow(KnowledgeConflictError);
    expect(await codeOf(confirm(t, confirmed))).toBe('id:knowledge_crawl_running');
    await expect(confirm(t, { id: newId(), version: 1 })).rejects.toThrow(KnowledgeNotFoundError);
    // Another tenant does not find it.
    const other = await tenant();
    await expect(confirm(other, confirmed)).rejects.toThrow(KnowledgeNotFoundError);
    await expect(remove(other, confirmed)).rejects.toThrow(KnowledgeNotFoundError);

    // Read, it may be read again; the confirmation stays the first one.
    await run(t, page.id);
    const again = await confirm(t, await now(t, page.id));
    expect(again).toMatchObject({ state: 'reading', confirmedAt: confirmed.confirmedAt });
  });

  it('of two at once one queues; beside a removal nothing stays confirmed', async () => {
    const t = await tenant();
    const page = await add(t, PAGE);
    const both = await Promise.allSettled([confirm(t, page), confirm(t, page)]);
    expect(both.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await topics(t, 'job.knowledge.crawl')).toHaveLength(1);

    const second = await add(t, `${PAGE}-2`);
    const race = await Promise.allSettled([confirm(t, second), remove(t, second)]);
    expect(race.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected']);
    const listed = (await listPublicPages(t.db)).some(({ id }) => id === second.id);
    expect(listed).toBe(race[0].status === 'fulfilled');
  });

  it('two at once cannot pass a limit that was lowered', async () => {
    const t = await tenant();
    const pages = [];
    for (const n of [0, 1, 2]) pages.push(await add(t, `https://${PLACES}/l${n}`));
    const both = await Promise.allSettled(
      pages.map(({ id, version }) =>
        confirmPublicPage(t.db, t.actor(), { id, expectedVersion: version, max: 1 }),
      ),
    );
    expect(both.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected', 'rejected']);
    for (const one of both) {
      if (one.status === 'rejected') {
        expect(await codeOf(Promise.reject(one.reason))).toBe('id:knowledge_public_page_limit');
      }
    }
    const listed = await listPublicPages(t.db);
    expect(listed.filter((page) => page.confirmedAt !== null)).toHaveLength(1);
    expect(await topics(t, 'job.knowledge.crawl')).toHaveLength(1);
  });

  it('looks at the address again: a network of a longer list and the own website are refused', async () => {
    const t = await tenant();
    const stored = await seed(t, `https://${NETWORK}/exempeltak`);
    expect(await codeOf(confirm(t, { id: stored, version: 1 }))).toBe(
      'id:knowledge_network_refused',
    );
    const own = await add(t, `https://${OWN}/om-oss`);
    await website(t);
    expect(await codeOf(confirm(t, own))).toBe('id:knowledge_own_website');
    expect((await listPublicPages(t.db)).every((page) => page.confirmedAt === null)).toBe(true);
  });
});

describe('removing', () => {
  it('takes back what was read, keeps a person’s fact and the row, and the tenant may add it again', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    await fact(t, id, 'Edited', true);
    await fact(t, id, 'Read');
    expect(await pageRows(t)).toBe(1);

    expect(await remove(t, await now(t, id))).toEqual({ id, archivedItems: 1 });
    expect(await listPublicPages(t.db)).toEqual([]);
    expect(await pageRows(t)).toBe(0);
    expect(await facts(t)).toEqual([
      { title: 'Edited', archived: false },
      { title: 'Read', archived: true },
    ]);
    const [row] = await rows<Record<string, unknown>>(
      t,
      `select declined_at is not null as declined, confirmed_at, confirmed_by, version
         from tenant.knowledge_sources where tenant_id = $1::uuid`,
    );
    const version = Number(row?.version);
    expect(row).toMatchObject({ declined: true, confirmed_at: null, confirmed_by: null });
    // Declined, it is not there: neither its old nor its new version confirms or removes it.
    for (const at of [version, version - 1]) {
      await expect(confirm(t, { id, version: at })).rejects.toThrow(KnowledgeNotFoundError);
      await expect(remove(t, { id, version: at })).rejects.toThrow(KnowledgeNotFoundError);
    }

    const again = await add(t, `https://www.${PLACES}/exempel-tak/`);
    expect(again).toMatchObject({ id, state: 'suggested', lastReadAt: null, version: version + 1 });
    await run(t, id);
    expect(asked()).toHaveLength(2);
  });
});

// ---------- what the website proposes ----------

describe('the proposals of a website', () => {
  const link = (url: string) => `<a href="${url}">x</a>`;

  it('are the addresses it gives as its own first, then those most pages name; none is asked for', async () => {
    const t = await tenant();
    replies[`${OWN}/`] = html(
      [
        '/om-oss',
        'https://one.example.org/a/b/c',
        'https://two.example.org/',
        `https://${NETWORK}/exempeltak`,
        'https://two.example.org/katalog.pdf',
        'https://two.example.org/a/b/c/d',
        'http://plain.example.org/',
        'https://two.example.org/login',
        'https://three.example.org/',
      ]
        .map(link)
        .join(''),
      ld({ '@type': 'Organization', name: 'Exempel Tak', sameAs: [PAGE] }),
    );
    replies[`${OWN}/om-oss`] = html(link('https://www.two.example.org'));
    const id = await website(t);
    await run(t, id);

    const pages = await listPublicPages(t.db);
    expect(pages.map(({ url }) => url)).toEqual([
      PAGE,
      'https://two.example.org/',
      'https://one.example.org/a/b/c',
      'https://three.example.org/',
    ]);
    for (const page of pages) {
      expect(page).toMatchObject({ foundBy: 'website', state: 'suggested', confirmedAt: null });
    }
    expect(asked().every((one) => one.startsWith(OWN))).toBe(true);
    expect(await topics(t, 'job.knowledge.crawl')).toEqual([{ payload: { sourceId: id } }]);
    // No address stands in the audit row.
    const [audit] = await asMigrator<{ detail: unknown }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.public_page.suggest'`,
    );
    expect(audit?.detail).toEqual({ sourceIds: pages.map((page) => page.id) });

    // Each run of the job for a proposal ends without a request.
    const before = asked().length;
    for (const page of pages) await run(t, page.id);
    expect(asked()).toHaveLength(before);
  });

  it('take free places only, and never an address the tenant declined', async () => {
    const t = await tenant();
    replies[`${OWN}/`] = html(
      Array.from({ length: 9 }, (_, n) => link(`https://p${n}.example.org/`)).join(''),
    );
    await add(t, PAGE);
    const id = await website(t);
    await run(t, id);
    const first = await listPublicPages(t.db);
    expect(first).toHaveLength(5);
    const declined = first.filter(({ foundBy }) => foundBy === 'website').slice(0, 2);
    for (const page of declined) await remove(t, page);

    await requestCrawl(t.db, t.actor(), { id });
    await run(t, id);
    const second = await listPublicPages(t.db);
    expect(second).toHaveLength(5);
    for (const { url } of declined) expect(second.map((page) => page.url)).not.toContain(url);
    // With all places taken, and with a limit of 0, nothing is written.
    expect(await suggestPublicPages(t.db, t.actor(), 5)).toBe(0);
    expect(await suggestPublicPages(t.db, t.actor(), 0)).toBe(0);
  });

  it('follow the tenant’s own limit', async () => {
    const t = await tenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
        [t.tenantId, { 'knowledge.public_pages': 1 }],
      ),
    );
    replies[`${OWN}/`] = html(`${link(PAGE)}${link(`${PAGE}-2`)}`);
    await run(t, await website(t));
    expect(await listPublicPages(t.db)).toHaveLength(1);
  });

  it('are not made without the feature, and an error of them does not fail the reading', async () => {
    const plain = await tenant([]);
    replies[`${OWN}/`] = html(link(PAGE));
    const { id } = await addSource(plain.db, plain.actor(), { url: `https://${OWN}/` });
    await run(plain, id);
    expect(await listPublicPages(plain.db)).toEqual([]);

    const t = await tenant();
    await saveProfile(t.db, t.actor(), { names: { value: ['Exempel Tak'], from: 'person' } });
    setPublicSearchForTests({ find: () => Promise.reject(new Error('Exempel Tak is down')) });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const own = await website(t);
    await run(t, own);
    const [source] = await rows<{ status: string }>(
      t,
      `select status from tenant.knowledge_sources where tenant_id = $1::uuid and kind = 'website'`,
    );
    expect(source?.status).toBe('ready');
    expect(log).toHaveBeenCalledWith('knowledge.public_pages.failed', {
      tenantId: t.tenantId,
      sourceId: own,
      code: 'Error',
    });
  });

  it('leave out an address the tenant takes off its list while they are put together', async () => {
    const t = await tenant();
    replies[`${OWN}/`] = html(link(PAGE));
    setPublicSearchForTests({
      async find() {
        // The website's address is picked already; the tenant says "this is not us" just now.
        await remove(t, await add(t, `${PAGE}/`));
        return [];
      },
    });
    await saveProfile(t.db, t.actor(), { names: { value: ['Exempel Tak'], from: 'person' } });
    await run(t, await website(t));
    expect(await listPublicPages(t.db)).toEqual([]);
  });

  it('a search, where there is one, fills what is left with at most five results', async () => {
    const t = await tenant();
    const query: unknown[] = [];
    const search: PublicSearch = {
      find(q) {
        query.push(q);
        return Promise.resolve([
          `https://${NETWORK}/exempeltak`,
          `https://${OWN}/om-oss`,
          'https://found.example.org/exempel',
          'http://plain.example.org/',
          PAGE,
          'https://sixth.example.org/',
        ]);
      },
    };
    setPublicSearchForTests(search);
    await saveProfile(t.db, t.actor(), {
      names: { value: ['Exempel Tak', 'ET'], from: 'person' },
      address: {
        value: {
          lines: ['Storgatan 12'],
          postalCode: '123 45',
          city: 'Exempelstad',
          region: null,
          country: 'SE',
        },
        from: 'person',
      },
    });
    replies[`${OWN}/`] = html(link(PAGE));
    await run(t, await website(t));
    expect(query).toEqual([{ name: 'Exempel Tak', city: 'Exempelstad', country: 'SE' }]);
    expect((await listPublicPages(t.db)).map(({ url, foundBy }) => [url, foundBy])).toEqual([
      [PAGE, 'website'],
      ['https://found.example.org/exempel', 'search'],
    ]);
    expect(asked().every((one) => one.startsWith(OWN))).toBe(true);
  });
});

// ---------- the reading ----------

describe('the reading', () => {
  it('asks for robots.txt and the page, nothing else, and hands its text on as public', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    expect(asked()).toEqual([`${PLACES}/robots.txt`, `${PLACES}/exempel-tak`]);
    expect(await now(t, id)).toMatchObject({ state: 'read', lastErrorCode: null });
    expect((await now(t, id)).lastReadAt).toBeInstanceOf(Date);
    const [changed, ...more] = await topics(t, 'knowledge.page.changed');
    expect(more).toEqual([]);
    expect(changed?.payload).toMatchObject({ sourceId: id, origin: 'public', audience: 'public' });
    expect(await pageRows(t)).toBe(1);
    expect(await topics(t, 'job.knowledge.pictures')).toEqual([]);

    // The same event again asks for nothing; another reading asks for the same two.
    await run(t, id);
    expect(asked()).toHaveLength(2);
    await confirm(t, await now(t, id));
    await run(t, id);
    expect(asked()).toHaveLength(4);
  });

  it.each([
    [
      'a proposal',
      `${PAGE}`,
      `status = 'queued', crawl_started_at = now()`,
      'knowledge_confirm_own',
    ],
    ['a network of the list', 'https://facebook.com/x', QUEUED, 'knowledge_network_refused'],
    ['a host under it', `https://${NETWORK}/x`, QUEUED, 'knowledge_network_refused'],
    [
      'an address the gate refuses',
      'https://blocked.example.org/x',
      QUEUED,
      'knowledge_url_refused',
    ],
  ])('of %s that is queued asks for nothing', async (_name, url, set, code) => {
    const t = await tenant();
    for (const lastAttempt of [false, true]) {
      const id = await seed(t, lastAttempt ? `${url}-last` : url, set);
      await run(t, id, lastAttempt);
      const [row] = await rows<Record<string, unknown>>(
        t,
        `select status, last_error_code from tenant.knowledge_sources
          where tenant_id = $1::uuid and id = $2::uuid`,
        [id],
      );
      expect(row).toEqual({ status: 'failed', last_error_code: code });
    }
    expect(server.connections).toBe(0);
  });

  it('of a removed page asks for nothing, also when it is listed again', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    await remove(t, await now(t, id));
    await run(t, id);
    await add(t, PAGE);
    await run(t, id);
    expect(server.connections).toBe(0);
    expect(await now(t, id)).toMatchObject({ state: 'suggested', confirmedAt: null });
  });

  it('of a page whose site became the own website after it was confirmed asks for nothing', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, `https://www.${OWN}/om-oss`));
    await website(t);
    await run(t, id);
    expect(server.connections).toBe(0);
    expect(await now(t, id)).toMatchObject({
      state: 'failed',
      lastErrorCode: 'knowledge_own_website',
    });
  });

  it('stops before the page when it is removed after robots.txt, and leaves no trace', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    replies[`${PLACES}/robots.txt`] = async () => {
      await remove(t, await now(t, id));
      return { status: 404 };
    };
    await run(t, id);
    expect(asked()).toEqual([`${PLACES}/robots.txt`]);
    expect(await pageRows(t)).toBe(0);
    expect(await topics(t, 'knowledge.page.changed')).toEqual([]);
  });

  it('writes nothing of a page that was removed, or removed and listed again, while it was read', async () => {
    for (const again of [false, true]) {
      const t = await tenant();
      const { id } = await confirm(t, await add(t, PAGE));
      replies[`${PLACES}/exempel-tak`] = async () => {
        await remove(t, await now(t, id));
        if (again) await add(t, PAGE);
        return DIRECTORY;
      };
      await run(t, id);
      expect(await pageRows(t)).toBe(0);
      expect(await topics(t, 'knowledge.page.changed')).toEqual([]);
      expect((await readProfile(t.db)).profile).toEqual({});
      expect(await listPublicPages(t.db)).toMatchObject(again ? [{ state: 'suggested' }] : []);
    }
  });

  it('of a page removed and confirmed again leaves the new reading to its own run', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    const again = async () => {
      await remove(t, await now(t, id));
      await confirm(t, await add(t, PAGE));
    };
    // After robots.txt the old run asks for nothing more.
    replies[`${PLACES}/robots.txt`] = async () => {
      delete replies[`${PLACES}/robots.txt`];
      await again();
      return { status: 404 };
    };
    await run(t, id);
    expect(asked()).toEqual([`${PLACES}/robots.txt`]);
    expect(await now(t, id)).toMatchObject({ state: 'reading' });
    // While it reads the page, it writes nothing of it.
    replies[`${PLACES}/exempel-tak`] = async () => {
      replies[`${PLACES}/exempel-tak`] = DIRECTORY;
      await again();
      return DIRECTORY;
    };
    await run(t, id);
    expect(await pageRows(t)).toBe(0);
    expect(await now(t, id)).toMatchObject({ state: 'reading' });
    await run(t, id);
    expect(await now(t, id)).toMatchObject({ state: 'read' });
    expect(await pageRows(t)).toBe(1);
  });

  it('follows a redirect inside the site, and none to a network or another host', async () => {
    const t = await tenant();
    replies[`${PLACES}/old`] = moved(`https://www.${PLACES}/exempel-tak`);
    replies[`www.${PLACES}/exempel-tak`] = DIRECTORY;
    replies[`${PLACES}/to-network`] = moved(`https://${NETWORK}/exempeltak`);
    replies[`${PLACES}/to-other`] = moved(`https://${LATER}/exempeltak`);
    const old = await confirm(t, await add(t, `https://${PLACES}/old`));
    await run(t, old.id);
    expect(await now(t, old.id)).toMatchObject({ state: 'read' });
    for (const path of ['to-network', 'to-other']) {
      const { id } = await confirm(t, await add(t, `https://${PLACES}/${path}`));
      await run(t, id);
      expect(await now(t, id)).toMatchObject({ state: 'failed', lastErrorCode: 'off_site' });
    }
    expect(asked().filter((one) => one.startsWith(NETWORK) || one.startsWith(LATER))).toEqual([]);
  });

  it('keeps robots.txt, and says why a page was not read', async () => {
    const t = await tenant();
    replies[`${PLACES}/robots.txt`] = {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'User-agent: *\nDisallow: /exempel-tak\n',
    };
    const page = await confirm(t, await add(t, PAGE));
    await run(t, page.id);
    expect(await now(t, page.id)).toMatchObject({ state: 'failed', lastErrorCode: 'disallowed' });
    expect(asked()).toEqual([`${PLACES}/robots.txt`]);
    const gone = await confirm(t, await add(t, `https://${PLACES}/gone`));
    await run(t, gone.id);
    expect(await now(t, gone.id)).toMatchObject({ state: 'failed', lastErrorCode: 'http_error' });
    replies[`${PLACES}/robots.txt`] = { status: 503 };
    const down = await confirm(t, await add(t, `https://${PLACES}/down`));
    await run(t, down.id);
    expect(await now(t, down.id)).toMatchObject({ lastErrorCode: 'robots_unavailable' });
  });

  it('is not made without the feature', async () => {
    const t = await tenant([]);
    for (const lastAttempt of [false, true]) {
      const id = await seed(t, `${PAGE}-${lastAttempt}`, QUEUED);
      await run(t, id, lastAttempt);
      expect(await now(t, id)).toMatchObject({
        state: 'failed',
        lastErrorCode: 'knowledge_crawl_failed',
      });
    }
    expect(server.connections).toBe(0);
  });
});

// ---------- what it gives ----------

describe('a value of a public page', () => {
  it('fills what nobody told, and replaces no value of the website, an answer or a person', async () => {
    const t = await tenant();
    replies[`${OWN}/`] = html(
      '<h1>Kontakta oss</h1><a href="tel:+4684650042">08-465 00 42</a>',
      '<meta property="og:site_name" content="Exempel Tak">',
    );
    await run(t, await website(t));
    await saveProfile(t.db, t.actor(), {
      email: { value: 'svar@exempeltak.example.com', from: 'answer' },
      legalName: { value: 'Exempel Tak AB', from: 'person' },
    });
    const before = (await readProfile(t.db)).profile;
    expect(before.phone).toMatchObject({ value: '+46 8 465 00 42', from: 'website' });

    replies[`${PLACES}/exempel-tak`] = html(
      `<p>${TEXT}</p>`,
      ld({
        '@type': 'LocalBusiness',
        name: 'Exempel Tak',
        legalName: 'Annat Namn AB',
        telephone: '+46 8 465 00 43',
        email: 'katalog@places.example.org',
        url: PAGE,
        address: {
          '@type': 'PostalAddress',
          streetAddress: 'Storgatan 12',
          postalCode: '123 45',
          addressLocality: 'Exempelstad',
          addressCountry: 'SE',
        },
      }),
    );
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    expect(await now(t, id)).toMatchObject({ state: 'read' });
    const { profile } = await readProfile(t.db);
    expect(profile.address).toMatchObject({ from: 'public', url: PAGE });
    expect(profile.phone).toEqual(before.phone);
    expect(profile.email).toEqual(before.email);
    expect(profile.legalName).toEqual(before.legalName);
  });
});

describe('the mail address on a public page', () => {
  it.each([
    ['anna.andersson@mail.example.com', null],
    ['Anna_Andersson@places.example.org', null],
    ['a.andersson@mail.example.com', null],
    ['andersson.a@mail.example.com', null],
    ['anna.m.andersson@mail.example.com', null],
    ['anna-lisa.berg@mail.example.com', null],
    ['anna.berg-lund@mail.example.com', null],
    ['anna.andersson2@mail.example.com', null],
    ['anna.andersson+tak@mail.example.com', null],
    ['e-post@exempeltak.example.com', 'e-post@exempeltak.example.com'],
    ['tak24@mail.example.com', 'tak24@mail.example.com'],
    ['info.lund@exempeltak.example.com', 'info.lund@exempeltak.example.com'],
    ['exempeltak@mail.example.com', 'exempeltak@mail.example.com'],
  ])('%s: a person’s is neither kept with the page nor told', async (email, kept) => {
    const t = await tenant();
    replies[`${PLACES}/exempel-tak`] = html(
      `<p>${TEXT}</p>`,
      ld({ '@type': 'LocalBusiness', name: 'Exempel Tak', email, url: PAGE }),
    );
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    const [page] = await rows<{ found: { fields: Record<string, unknown> } }>(
      t,
      'select found from tenant.knowledge_crawl_pages where tenant_id = $1::uuid',
    );
    expect(page?.found.fields.names).toBeDefined();
    expect(JSON.stringify(page?.found.fields.email ?? null).includes('@')).toBe(kept !== null);
    expect((await readProfile(t.db)).profile.email?.value ?? null).toBe(kept);
  });
});

// ---------- what goes with it ----------

describe('the values of a page that is removed', () => {
  const says = (name: string, more: Record<string, unknown> = {}) =>
    html(
      `<p>${name} ${TEXT}</p>`,
      ld({ '@type': 'LocalBusiness', name, telephone: '+46 8 465 00 43', ...more }),
    );
  /** Confirms and reads a page. */
  async function read(t: KnowledgeTenant, path: string, reply: Reply) {
    replies[`${PLACES}${path}`] = reply;
    const { id } = await confirm(t, await add(t, `https://${PLACES}${path}`));
    await run(t, id);
    expect(await now(t, id)).toMatchObject({ state: 'read' });
    return id;
  }
  const profile = async (t: KnowledgeTenant) => (await readProfile(t.db)).profile;
  const take = async (t: KnowledgeTenant, id: string) => remove(t, await now(t, id));

  it('go in the same change, with an audit row that names the fields and one event', async () => {
    const [t, other] = [await tenant(), await tenant()];
    const id = await read(t, '/a', says('Exempel Tak'));
    await read(other, '/a', says('Exempel Tak'));
    const { version, profile: before } = await readProfile(t.db);
    expect(before.phone).toMatchObject({ from: 'public', url: `https://${PLACES}/a` });
    const theirs = await readProfile(other.db);
    const events = (await topics(t, 'knowledge.profile.changed')).length;

    await take(t, id);
    expect(await readProfile(t.db)).toEqual({ version: (version as number) + 1, profile: {} });
    expect((await topics(t, 'knowledge.profile.changed')).slice(events)).toEqual([
      { payload: { version: (version as number) + 1 } },
    ]);
    const audit = await asMigrator<{ detail: { cleared: string[] } }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.profile.update' order by at desc, id desc
        limit 1`,
    );
    expect(audit[0]?.detail).toEqual({
      changed: Object.keys(before),
      kept: [],
      from: {},
      cleared: Object.keys(before),
    });
    // A second removal finds no page, and another workspace keeps what it has.
    await expect(remove(t, { id, version: 1 })).rejects.toThrow(KnowledgeNotFoundError);
    expect((await readProfile(t.db)).version).toBe((version as number) + 1);
    expect(await readProfile(other.db)).toEqual(theirs);
  });

  it('stay as far as another confirmed page says them, and go with the last one', async () => {
    const t = await tenant();
    const a = await read(t, '/a', says('Exempel Tak', { email: 'tak@places.example.org' }));
    const b = await read(t, '/a-longer-address', says('Exempel Tak'));
    // A proposal says nothing, and taking one off the list changes nothing.
    const proposal = await add(t, `https://${PLACES}/proposal`);
    const { version, profile: both } = await readProfile(t.db);
    await remove(t, proposal);
    expect(await readProfile(t.db)).toEqual({ version, profile: both });

    await take(t, a);
    const left = await profile(t);
    expect(left.phone).toMatchObject({
      value: both.phone?.value,
      from: 'public',
      url: `https://${PLACES}/a-longer-address`,
    });
    expect(left.names?.value).toEqual(['Exempel Tak']);
    expect(both.email).toBeDefined();
    expect(left.email).toBeUndefined();
    await take(t, b);
    expect(await profile(t)).toEqual({});
  });

  it('go when the page was read under another address and can no longer be read', async () => {
    const t = await tenant();
    replies[`www.${PLACES}/moved-to`] = says('Exempel Tak');
    const id = await read(t, '/a', moved(`https://www.${PLACES}/moved-to`));
    expect((await profile(t)).phone?.url).toBe(`https://www.${PLACES}/moved-to`);
    replies[`${PLACES}/a`] = { status: 404 };
    await confirm(t, await now(t, id));
    await run(t, id);
    expect(await now(t, id)).toMatchObject({ state: 'failed' });
    // A proposal of the same site was never read: it takes nothing with it.
    await remove(t, await add(t, `https://${PLACES}/proposal`));
    expect((await profile(t)).phone).toBeDefined();
    await take(t, id);
    expect(await profile(t)).toEqual({});
  });

  it('of another page of the site stay, also when that one can no longer be read', async () => {
    const t = await tenant();
    const kept = await read(t, '/a', says('Exempel Tak'));
    const id = await read(t, '/b', html(`<p>${TEXT.repeat(3)}</p>`));
    replies[`${PLACES}/a`] = { status: 404 };
    await confirm(t, await now(t, kept));
    await run(t, kept);
    const before = await profile(t);
    expect(before.phone?.url).toBe(`https://${PLACES}/a`);
    await take(t, id);
    expect((await profile(t)).phone).toEqual(before.phone);
  });

  it('leave those of the website, an answer and a person, a cleared one too', async () => {
    const t = await tenant();
    const id = await read(t, '/a', says('Exempel Tak', { email: 'tak@places.example.org' }));
    await saveProfile(t.db, t.actor(), {
      names: { value: ['Exempel Tak'], from: 'website', url: `https://${PLACES}/a` },
      email: { value: 'tak@places.example.org', from: 'answer', url: `https://${PLACES}/a` },
      phone: { value: null, from: 'person' },
      legalName: { value: 'Exempel Tak AB', from: 'person', url: `https://${PLACES}/a` },
    });
    const [before] = await rows<{ fields: Record<string, unknown>; version: number }>(
      t,
      'select fields, version from tenant.knowledge_profile where tenant_id = $1::uuid',
    );
    // The language of the page is the one value left that only the page gave.
    const { languages, ...others } = before?.fields ?? {};
    expect(languages).toMatchObject({ from: 'public' });
    await take(t, id);
    expect(
      await rows(
        t,
        'select fields, version from tenant.knowledge_profile where tenant_id = $1::uuid',
      ),
    ).toEqual([{ fields: others, version: Number(before?.version) + 1 }]);
  });

  it('do not come back by a run that stood before the joining, also when the page is confirmed again', async () => {
    for (const again of [false, true]) {
      const t = await tenant();
      replies[`${PLACES}/a`] = says('Exempel Tak');
      const { id } = await confirm(t, await add(t, `https://${PLACES}/a`));
      // The first read of the profile comes after the finds were read, just before the writing.
      const readFirst = t.db.read.bind(t.db);
      let removed = false;
      const read = vi.spyOn(t.db, 'read').mockImplementation(async (fn) => {
        const [page] = await readFirst((tx) =>
          tx.query<{ found: unknown }>(
            `select found from tenant.knowledge_crawl_pages
              where tenant_id = $1::uuid and source_id = $2::uuid and state = 'read'`,
            [tx.tenantId, id],
          ),
        );
        const out = await readFirst(fn);
        const isProfile = Array.isArray(out) && page !== undefined && out[0]?.found !== undefined;
        if (isProfile && !removed) {
          removed = true;
          read.mockImplementation(readFirst);
          await remove(t, await now(t, id));
          if (again) await confirm(t, await add(t, `https://${PLACES}/a`));
        }
        return out;
      });
      await once(t, id);
      expect(removed).toBe(true);
      expect(await readProfile(t.db)).toEqual({ version: null, profile: {} });
      expect(await now(t, id).catch(() => null)).toEqual(
        again ? expect.objectContaining({ state: 'reading' }) : null,
      );
      if (!again) continue;
      // The old run did not end the new reading: its own run makes it.
      const before = asked().length;
      await run(t, id);
      expect(asked().slice(before)).toEqual([`${PLACES}/robots.txt`, `${PLACES}/a`]);
      expect(await now(t, id)).toMatchObject({ state: 'read' });
      expect((await profile(t)).phone).toMatchObject({ from: 'public' });
    }
  });

  it('do not come back by the website’s own reading that ends meanwhile', async () => {
    const t = await tenant();
    const id = await read(t, '/a', says('Exempel Tak'));
    const { version } = await readProfile(t.db);
    // Joined anew, the finds of both are read before either is written.
    await Promise.all([saveFinds(t.db, t.actor()), take(t, id), saveFinds(t.db, t.actor())]);
    expect(await readProfile(t.db)).toEqual({ version: (version as number) + 1, profile: {} });
  });
});

// ---------- what stood behind its facts ----------

describe('a fact of the website that a removed page said too (TWS11-S07-4)', () => {
  const SAID = 'Exempel Tak lägger och lagar tak i Exempelstad med omnejd';
  const real = { ...extractHooks };
  afterEach(() => {
    Object.assign(extractHooks, real);
  });

  /** Extracts the pages the last readings gave out, with a model that finds one fact on each. */
  let given = 0;
  async function extract(t: KnowledgeTenant): Promise<number> {
    registerServerJobs();
    extractHooks.ask = async () => ({
      text: '',
      toolCalls: [
        {
          id: 'call',
          name: 'record_facts',
          input: {
            facts: [{ category: 'services', title: 'Roofs', content: `${SAID}.`, quote: SAID }],
          },
        },
      ],
      tokens: 10,
    });
    extractHooks.usage = async () => {};
    const events = (await topics(t, 'knowledge.page.changed')).slice(given);
    given += events.length;
    for (const { payload } of events) {
      const id = newId();
      await jobByName(KNOWLEDGE_EXTRACT_JOB)?.handler({
        job: KNOWLEDGE_EXTRACT_JOB,
        tenantId: t.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db: t.db,
        actor: { userId: null, staffId: null, requestId: `job:public-pages-${id}` },
        event: {
          id,
          topic: 'knowledge.page.changed',
          payload: payload as never,
          createdAt: new Date(),
        },
        idempotencyKey: `${KNOWLEDGE_EXTRACT_JOB}:${id}`,
        commit: (change) => commitChange(t.db, change),
      });
    }
    // As the runner leaves them: nothing waits any more.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.outbox set processed_at = now()
          where tenant_id = $1::uuid and topic = 'knowledge.page.changed' and processed_at is null`,
        [tx.tenantId],
      ),
    );
    return events.length;
  }
  const byOrigin = async (t: KnowledgeTenant) =>
    (
      await rows<{ told: string }>(
        t,
        `select origin || case when archived_at is null then '' else ' archived' end as told
           from tenant.knowledge_items where tenant_id = $1::uuid order by 1`,
      )
    ).map(({ told }) => told);
  const hashes = (t: KnowledgeTenant, sourceId: string) =>
    rows<{ hash: string | null }>(
      t,
      `select content_hash as hash from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid order by url`,
      [sourceId],
    );
  async function both(t: KnowledgeTenant) {
    given = 0;
    replies[`${OWN}/`] = html(`<h1>Exempel Tak</h1><p>${TEXT.repeat(4)}</p>`);
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    expect(await extract(t)).toBe(1);
    const own = await website(t);
    await run(t, own);
    expect(await extract(t)).toBe(1);
    // The model found it on the website too; it is not stored twice.
    expect(await byOrigin(t)).toEqual(['public']);
    return { id, own };
  }

  it('comes back with the next reading, which the removal does not start', async () => {
    const [t, other] = [await tenant(), await tenant()];
    const theirs = await both(other);
    const { id, own } = await both(t);
    const readings = (await topics(t, 'job.knowledge.crawl')).length;

    await remove(t, await now(t, id));
    expect(await byOrigin(t)).toEqual(['public archived']);
    expect(await hashes(t, own)).toEqual([{ hash: null }]);
    expect(await topics(t, 'job.knowledge.crawl')).toHaveLength(readings);

    await requestCrawl(t.db, t.actor(), { id: own });
    await run(t, own);
    expect(await extract(t)).toBe(1);
    expect(await byOrigin(t)).toEqual(['public archived', 'website']);
    // Once more: the page is known again, and nothing is asked of a model.
    await requestCrawl(t.db, t.actor(), { id: own });
    await run(t, own);
    expect(await extract(t)).toBe(0);
    expect(await hashes(other, theirs.own)).toEqual([{ hash: expect.any(String) }]);
    expect(await byOrigin(other)).toEqual(['public']);
  });

  it('is not lost when its page still waits for the model: the hash of that page stays', async () => {
    const t = await tenant();
    given = 0;
    replies[`${OWN}/`] = html(`<h1>Exempel Tak</h1><p>${TEXT.repeat(4)}</p>`);
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    expect(await extract(t)).toBe(1);
    const own = await website(t);
    await run(t, own);
    await remove(t, await now(t, id));
    expect(await hashes(t, own)).toEqual([{ hash: expect.any(String) }]);
    // The extraction comes after the removal, and no other reading is needed.
    expect(await extract(t)).toBe(1);
    expect(await byOrigin(t)).toEqual(['public archived', 'website']);
  });

  it('an extraction left from before a tenant restore gives a declined page nothing back', async () => {
    const t = await tenant();
    given = 0;
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    expect(await extract(t)).toBe(1);
    // Read anew with another text, and the model has not looked yet.
    replies[`${PLACES}/exempel-tak`] = html(`<h1>Exempel</h1><p>${TEXT.repeat(6)}</p>`);
    await confirm(t, await now(t, id));
    await run(t, id);
    const putBack = await putBackLater(t, [
      'knowledge_sources',
      'knowledge_crawl_pages',
      'knowledge_items',
      'knowledge_profile',
      'knowledge_questions',
    ]);
    await remove(t, await now(t, id));
    const before = await t.db.read((tx) => waysInForce(tx));
    await putBack((tx) => keepWithdrawnAfterRestore(tx, before, t.actor()));
    expect(await byOrigin(t)).toEqual(['public archived']);
    expect(await extract(t)).toBe(1);
    expect(await byOrigin(t)).toEqual(['public archived']);
    expect(await pageRows(t)).toBe(0);
  });

  it('is not looked for when the page’s only facts are a person’s: none is archived', async () => {
    const t = await tenant();
    const { id, own } = await both(t);
    await inChange(t.db, (tx) =>
      tx.query(
        'update tenant.knowledge_items set edited_by = $2::uuid where tenant_id = $1::uuid',
        [tx.tenantId, t.userId],
      ),
    );
    const before = await hashes(t, own);
    await remove(t, await now(t, id));
    expect([await byOrigin(t), await hashes(t, own)]).toEqual([['public'], before]);
  });
});

// ---------- after a tenant restore ----------

// The hook itself is tested in packages/server-admin/test/restore/knowledge-ways-replay.test.ts.
describe('what a reading does with the rows a tenant restore put back', () => {
  const SAID = 'Exempel Tak lägger och lagar tak';
  const KNOWLEDGE = ['sources', 'crawl_pages', 'items', 'profile', 'questions'].map(
    (name) => `knowledge_${name}`,
  );
  const phone = async (t: KnowledgeTenant) => (await readProfile(t.db)).profile.phone?.value;
  /** A page that was read, with a fact of it, and what puts all of it back as it is now. */
  async function atPoint(t: KnowledgeTenant) {
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    await fact(t, id, SAID);
    const putBack = await putBackLater(t, KNOWLEDGE);
    return {
      id,
      restore: async () => {
        const before: WaysInForce = await t.db.read((tx) => waysInForce(tx));
        await putBack((tx) => keepWithdrawnAfterRestore(tx, before, t.actor()));
      },
    };
  }
  const reading = async (t: KnowledgeTenant, id: string, reply: Reply) => {
    replies[`${PLACES}/exempel-tak`] = reply;
    await confirm(t, await now(t, id));
    await run(t, id);
    await extractWaiting(t);
  };

  it('a page declined since gives nothing, until a person lists and confirms it again', async () => {
    const t = await tenant();
    const { id, restore } = await atPoint(t);
    expect(await phone(t)).toBe('+46 8 465 00 41');
    await remove(t, await now(t, id));
    await restore();
    // TWS11-S09c-1: its number is gone from the profile too, and no reading of the website brings it.
    expect(await phone(t)).toBeUndefined();
    await saveFinds(t.db, t.actor());
    expect(await phone(t)).toBeUndefined();
    expect(await listPublicPages(t.db)).toEqual([]);
    expect(await facts(t)).toEqual([{ title: SAID, archived: true }]);
    const requests = asked().length;
    await run(t, id);
    expect(asked()).toHaveLength(requests);

    const again = await add(t, PAGE);
    expect(again).toMatchObject({ id, state: 'suggested', confirmedAt: null });
    await reading(t, id, DIRECTORY);
    // The page says what it said: its fact is back without a model, and so is its number.
    expect(await facts(t)).toEqual([{ title: SAID, archived: false }]);
    expect(await phone(t)).toBe('+46 8 465 00 41');
  });

  it('a page that waits for its confirmation again gives back what it gave when it is declined then', async () => {
    const t = await tenant();
    const { id, restore } = await atPoint(t);
    await remove(t, await now(t, id));
    await add(t, PAGE);
    await restore();
    // Not confirmed, but with its fact and its number, as at the point.
    expect(await now(t, id)).toMatchObject({ state: 'suggested', confirmedAt: null });
    expect(await phone(t)).toBe('+46 8 465 00 41');
    await remove(t, await now(t, id));
    expect(await phone(t)).toBeUndefined();
    expect(await facts(t)).toEqual([{ title: SAID, archived: true }]);
  });

  it('a page that waits again and gives its place away takes what it gave with it (TWS11-S09c-4)', async () => {
    const t = await tenant();
    const { id } = await atPoint(t);
    await fact(t, id, 'En kund skrev om taket', true);
    // Another page that was read, with a number of its own, and mere proposals.
    const other = `https://${PLACES}/annan`;
    replies[`${PLACES}/annan`] = html(
      `<h1>Exempel Tak</h1><p>${TEXT.repeat(4)}</p>`,
      ld({ '@type': 'LocalBusiness', name: 'Exempel Tak', email: 'tak@places.example.org' }),
    );
    const { id: otherId } = await confirm(t, await add(t, other));
    await run(t, otherId);
    await fact(t, otherId, 'Ett annat ord om firman');
    const putBack = await putBackLater(t, KNOWLEDGE);
    await remove(t, await now(t, id));
    await add(t, PAGE);
    const before: WaysInForce = await t.db.read((tx) => waysInForce(tx));
    await putBack((tx) => keepWithdrawnAfterRestore(tx, before, t.actor()));
    expect(await now(t, id)).toMatchObject({ state: 'suggested', confirmedAt: null });
    const given = (await readProfile(t.db)).profile;
    expect(given.phone?.value).toBe('+46 8 465 00 41');
    expect(given.email?.value).toBe('tak@places.example.org');
    expect(await pageRows(t)).toBe(2);

    // A proposal gives its place first: nothing that was read changes.
    await seed(t, `https://${PLACES}/w0`);
    await add(t, `https://${PLACES}/t0`, 3);
    expect((await readProfile(t.db)).profile).toEqual(given);
    expect(await pageRows(t)).toBe(2);
    expect((await facts(t)).every(({ archived }) => !archived)).toBe(true);

    const changed = (await topics(t, 'knowledge.item.changed')).length;
    await confirm(t, (await listPublicPages(t.db)).find(({ url }) => url.endsWith('/t0')) as never);
    await add(t, `https://${PLACES}/t1`, 3);
    expect((await listPublicPages(t.db)).map(({ url }) => new URL(url).pathname)).toEqual([
      '/annan',
      '/t0',
      '/t1',
    ]);
    const { phone: gone, email } = (await readProfile(t.db)).profile;
    expect(gone).toBeUndefined();
    expect(email).toEqual(given.email);
    expect(await pageRows(t)).toBe(1);
    expect(await facts(t)).toEqual(
      [
        { title: SAID, archived: true },
        { title: 'En kund skrev om taket', archived: false },
        { title: 'Ett annat ord om firman', archived: false },
      ].sort((a, b) => (a.title < b.title ? -1 : 1)),
    );
    expect(await topics(t, 'knowledge.item.changed')).toHaveLength(changed + 1);
    const removals = await asMigrator<{ detail: Record<string, unknown> }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.source.remove' order by at, id`,
    );
    expect(removals.map(({ detail }) => detail)).toEqual([
      { archivedItems: 0, version: 1, replaced: true },
      { archivedItems: 1, version: expect.any(Number), replaced: true },
    ]);
  });

  it('a fact the page had dropped by then is archived again, and comes back when the page says it', async () => {
    const t = await tenant();
    const { id, restore } = await atPoint(t);
    const other = html(`<h1>Exempel</h1><p>${'Vi har flyttat till nya lokaler. '.repeat(12)}</p>`);
    await reading(t, id, other);
    expect(await facts(t)).toEqual([{ title: SAID, archived: true }]);
    // The restored fact and page have the same last writer, the swap.
    await restore();
    expect(await facts(t)).toEqual([{ title: SAID, archived: false }]);
    await reading(t, id, other);
    expect(await facts(t)).toEqual([{ title: SAID, archived: true }]);
    await reading(t, id, DIRECTORY);
    expect(await facts(t)).toEqual([{ title: SAID, archived: false }]);
  });

  it('a page that names facts which are not there is read as any other', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    await run(t, id);
    await fact(t, id, 'Exempel Tak lägger och lagar tak');
    const name = (says: string[]) =>
      inChange(t.db, (tx) =>
        tx.query(
          'update tenant.knowledge_crawl_pages set says = $2::uuid[] where tenant_id = $1::uuid',
          [tx.tenantId, says],
        ),
      );
    const said = () =>
      rows<{ says: string[] }>(
        t,
        'select says::text[] as says from tenant.knowledge_crawl_pages where tenant_id = $1::uuid',
      );
    // Read well, and then a page that cannot be read and goes on naming what it may still say.
    for (const reply of [DIRECTORY, { status: 503 }]) {
      await name([newId(), newId()]);
      replies[`${PLACES}/exempel-tak`] = reply;
      await confirm(t, await now(t, id));
      await run(t, id);
      expect(await facts(t)).toEqual([
        { title: 'Exempel Tak lägger och lagar tak', archived: false },
      ]);
      expect((await said())[0]?.says).toHaveLength(1);
    }
  });
});

describe('a reading that nothing goes on with', () => {
  it('is failed after half an hour, and may be asked for again', async () => {
    const t = await tenant();
    const { id } = await confirm(t, await add(t, PAGE));
    expect(await now(t, id)).toMatchObject({ state: 'reading', lastErrorCode: null });
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_sources set crawl_started_at = now() - interval '31 minutes'
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    const dead = await now(t, id);
    expect(dead).toMatchObject({ state: 'failed', lastErrorCode: 'knowledge_crawl_failed' });
    expect(await confirm(t, dead)).toMatchObject({ state: 'reading', lastErrorCode: null });
  });
});

it('the website’s own procedures do not reach a public page, and removing the website leaves it', async () => {
  const t = await tenant();
  const page = await add(t, PAGE);
  const own = await website(t);
  await expect(removeSource(t.db, t.actor(), { id: page.id, expectedVersion: 1 })).rejects.toThrow(
    KnowledgeNotFoundError,
  );
  await removeSource(t.db, t.actor(), { id: own, expectedVersion: 1 });
  expect(await listPublicPages(t.db)).toEqual([page]);
});
