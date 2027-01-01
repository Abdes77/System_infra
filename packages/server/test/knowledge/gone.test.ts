// What a website no longer says (TWS11S09; docs/design/part-45.md section 6, Q45.1109): the facts of a
// source are looked for by their quotes on every page that is read, one that no page says any more is
// archived when the reading ends, and one that stands there again is active again. No fact is archived
// that the site may still say, whichever of the reading's end and the extraction comes first. Then
// what a value the website changed or dropped does to the profile, and readings that overlap.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  type ChangedPage,
  changedPageOf,
  extractHooks,
  storeWebsiteFacts,
} from '../../src/knowledge/extract.ts';
import { isGone, isWall, maySay, type SaidPage } from '../../src/knowledge/gone.ts';
import { archiveItem, lockActiveItems } from '../../src/knowledge/items.ts';
import { readProfile, saveProfile } from '../../src/knowledge/profile.ts';
import { addPublicPage, confirmPublicPage } from '../../src/knowledge/public-pages.ts';
import { readSource, requestCrawl } from '../../src/knowledge/sources.ts';
import {
  active,
  at,
  auditOf,
  closeSites,
  eventCount,
  extractWaiting,
  factsById,
  jobContext,
  type Pages,
  page,
  read,
  readAgain,
  readingTenant,
  saysOf,
  serve,
  setSource,
  siteFacts,
  slice,
  status,
  website,
} from './reading-support.ts';
import { ALLOWED_PAGES, startSite } from './site.ts';
import { asMigrator, eventsOf, inChange, type KnowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterEach(async () => {
  extractHooks.ask = null;
  extractHooks.usage = null;
  vi.restoreAllMocks();
  await closeSites();
});
afterAll(async () => {
  resetJobs();
  configureJobs({});
  await closeJobsHarness();
  await closeConnections();
  vi.resetModules();
});

const WARRANTY = 'All new roofs carry a ten year warranty.';
const HOURS = 'The office is open Monday to Friday from eight.';
const AREA = 'We work in the whole of Example County.';
const FILLER =
  'Example Roofing repairs, replaces and inspects roofs of every kind, from tiles and slate to metal ' +
  'and flat roofs, for houses, farms and housing associations, and gives a written price before any ' +
  'work starts, whatever the size of the roof may be.';

const finishes = (t: KnowledgeTenant) => auditOf(t, 'knowledge.crawl.finish');
/** What the last end and the extractions after it say about the facts they archived. */
const last = async (t: KnowledgeTenant) => {
  const trail = await asMigrator<{ action: string; detail: Record<string, unknown> }>(
    t,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and action in ('knowledge.crawl.finish', 'knowledge.item.extract')
      order by at, id`,
  );
  const end = trail.findLastIndex(({ action }) => action === 'knowledge.crawl.finish');
  const counts = trail.slice(end).flatMap(({ detail }) => detail.archived ?? []) as number[];
  return {
    archived: counts.length === 0 ? undefined : counts.reduce((sum, n) => sum + n, 0),
    doubt: trail[end]?.detail.doubt,
  };
};
const NOTHING = { archived: undefined, doubt: undefined };

describe('a fact the website no longer says', () => {
  it('is archived when the reading ends; the same words on another page keep it', async () => {
    const t = await readingTenant();
    const pages: Pages = {
      '/': page([WARRANTY, AREA], ['/about']),
      '/about': page([HOURS, AREA]),
    };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [
      { quote: WARRANTY },
      { quote: HOURS, path: '/about' },
      { quote: AREA },
    ]);
    const [warranty, hours, area] = ids as [string, string, string];
    await readAgain(t, source);
    expect(await saysOf(t)).toEqual({
      '/': [warranty, area],
      '/about': [hours, area],
    });
    expect(await active(t, ids)).toEqual([true, true, true]);
    expect(await last(t)).toEqual(NOTHING);

    // The warranty goes everywhere, the area from its own page only.
    pages['/'] = page([FILLER], ['/about']);
    await readAgain(t, source);
    expect(await saysOf(t)).toEqual({ '/': [], '/about': [hours, area] });
    expect(await active(t, ids)).toEqual([false, true, true]);
    expect((await factsById(t)).get(warranty)?.version).toBe(2);
    expect(await eventsOf(t, warranty)).toHaveLength(1);
    expect(await eventsOf(t, hours)).toHaveLength(0);
    expect(await last(t)).toEqual({ archived: 1, doubt: undefined });
    // The trails name no text of a fact.
    const trail = await asMigrator(
      t,
      `select detail::text as text from tenant.audit_log where tenant_id = $1::uuid`,
    );
    expect(JSON.stringify(trail)).not.toContain('warranty');
  }, 30_000);

  it.each([
    ['is gone (404)', status(404), false],
    ['is gone (410)', status(410), false],
    ['fails (500)', status(500), true],
    ['asks to wait (503)', status(503), true],
    ['wants a password (401)', status(401), true],
    ['leads off the site', status(302, 'https://partner.example.net/'), false],
    ['leads to a page that is gone', status(301, '/nowhere'), false],
    ['is no page any more', { status: 200, headers: { 'content-type': 'image/png' } }, true],
  ])('of a page that %s: active %s', async (_name, reply, stays) => {
    const t = await readingTenant();
    const pages: Pages = {
      '/': page([FILLER], ['/about', '/more']),
      '/about': page([HOURS]),
      '/more': page([AREA]),
    };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    // A fact made after its page was read stands in no `says`: its address tells the page.
    const ids = await siteFacts(t, source, [{ quote: HOURS, path: '/about' }]);
    pages['/about'] = reply;
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([stays]);
    // And as long as the page stays so.
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([stays]);
  });

  it('stays while robots.txt forbids its page, and while a reading does not reach it', async () => {
    const t = await readingTenant();
    const pages: Pages = {
      '/': page([FILLER], ['/about', '/more']),
      '/about': page([HOURS]),
      '/more': page([AREA]),
    };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [
      { quote: HOURS, path: '/about' },
      { quote: AREA, path: '/more' },
      { quote: WARRANTY },
    ]);
    pages['/robots.txt'] = {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'User-agent: *\nDisallow: /about',
    };
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true, true, false]);
    // One page a run: the other two wait. A new fact of one of them is told by its address.
    delete pages['/robots.txt'];
    pages['/about'] = page([FILLER]);
    pages['/more'] = page([FILLER]);
    const [fresh] = await siteFacts(t, source, [{ quote: WARRANTY, path: '/more' }]);
    await readAgain(t, source, { limits: { maxPages: 1 } });
    expect(await active(t, [...ids, fresh as string])).toEqual([true, true, false, true]);
    await readAgain(t, source);
    expect(await active(t, [...ids, fresh as string])).toEqual([false, false, false, false]);
  }, 30_000);

  it('of a redirected page is told by where the page was read, or stays while any page is hidden', async () => {
    const t = await readingTenant();
    const pages: Pages = {
      '/': page([FILLER], ['/old', '/more', '/other']),
      '/old': status(301, '/new'),
      '/new': page([HOURS]),
      '/more': page([AREA]),
      '/other': page([FILLER]),
    };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [
      { quote: HOURS, path: '/new' },
      { quote: WARRANTY, path: '/never-a-row' },
    ]);
    pages['/old'] = status(500);
    await readAgain(t, source);
    expect((await saysOf(t))['/old']).toEqual(ids);
    expect(await active(t, ids)).toEqual([true, true]);
    // Another page fails: neither is taken for that one's, once the old page answers.
    pages['/old'] = page([FILLER]);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false, false]);
  }, 30_000);

  it('stays when less than half of the pages can be read', async () => {
    const t = await readingTenant();
    const paths = Array.from({ length: 9 }, (_, i) => `/p${i}`);
    const pages: Pages = { '/': page([FILLER], paths) };
    for (const path of paths) pages[path] = page([`${FILLER} This is ${path}.`]);
    pages['/p0'] = page([WARRANTY]);
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY, path: '/p0' }]);
    pages['/p0'] = page([FILLER]);
    for (const path of paths.slice(3)) pages[path] = status(404);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true]);
    expect(await last(t)).toEqual({ archived: 0, doubt: true });
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready', pagesFound: 4 });

    // Just half is enough.
    await setSource(t, source, 'pages_found = 8');
    await readAgain(t, source);
    expect(await last(t)).toEqual({ archived: 1, doubt: undefined });
    expect(await active(t, ids)).toEqual([false]);
  }, 30_000);

  it('stays when it only moved down a long page, and goes when it is no more on it', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([WARRANTY, FILLER], ['/about']), '/about': page([AREA]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY }]);
    // The extraction gets the first 12,000 characters.
    const news = Array.from({ length: 60 }, (_, i) => `News ${i}: ${FILLER}`);
    pages['/'] = page([...news, WARRANTY], ['/about']);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true]);
    pages['/'] = page(news, ['/about']);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false]);
    pages['/'] = page([...news, WARRANTY], ['/about']);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true]);
  }, 30_000);

  it('stays while every address answers with one page to log in, and is there afterwards', async () => {
    const t = await readingTenant();
    const pages: Pages = {
      '/': page([FILLER, WARRANTY], ['/about', '/more']),
      '/about': page([HOURS]),
      '/more': page([AREA]),
    };
    const own = { ...pages };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [
      { quote: WARRANTY },
      { quote: HOURS, path: '/about' },
      { quote: AREA, path: '/more' },
    ]);
    for (const path of Object.keys(pages)) pages[path] = page(['Please log in to go on.']);
    // Asked for again on the same day too.
    for (let n = 0; n < 2; n += 1) {
      await readAgain(t, source);
      expect(await active(t, ids)).toEqual([true, true, true]);
      expect(await last(t)).toEqual({ archived: 0, doubt: true });
    }
    Object.assign(pages, own, { '/about': page([FILLER]) });
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true, false, true]);
    // Two addresses of one text that says something of the business are no such page.
    pages['/'] = page([AREA], ['/about', '/more']);
    pages['/about'] = page([AREA], ['/about', '/more']);
    pages['/more'] = page([AREA], ['/about', '/more']);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false, false, true]);
  }, 30_000);

  it('of a public page goes when the page is gone twice in a row, and comes back with it', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/roofs': page([HOURS]) };
    await serve(pages);
    const { id, version } = await addPublicPage(t.db, t.actor(), { url: at('/roofs'), max: 5 });
    let now = await confirmPublicPage(t.db, t.actor(), { id, expectedVersion: version });
    await read(t, id);
    const ids = await siteFacts(t, id, [
      { quote: HOURS, path: '/roofs', origin: 'public' },
      {
        quote: HOURS,
        path: '/roofs',
        origin: 'public',
        editedBy: t.userId,
        content: 'Ring first.',
      },
    ]);
    const again = async (reply: Pages[string]) => {
      pages['/roofs'] = reply;
      const source = await readSource(t.db, id, { kind: 'public_page' });
      now = await confirmPublicPage(t.db, t.actor(), {
        id,
        expectedVersion: source?.version as number,
      });
      expect(now.state).toBe('reading');
      await read(t, id);
      return active(t, ids);
    };
    // A page that fails says nothing, however often.
    for (let n = 0; n < 3; n += 1) expect(await again(status(500))).toEqual([true, true]);
    expect(await again(page([HOURS]))).toEqual([true, true]);
    expect(await again(status(404))).toEqual([true, true]);
    expect(await last(t)).toEqual({ archived: 0, doubt: true });
    expect(await again(status(404))).toEqual([false, true]);
    expect(await last(t)).toEqual({ archived: 1, doubt: undefined });
    expect(await eventsOf(t, ids[0] as string)).toHaveLength(1);
    expect(await readSource(t.db, id, { kind: 'public_page' })).toMatchObject({
      status: 'failed',
      lastErrorCode: 'http_error',
    });
    expect(await again(page([HOURS]))).toEqual([true, true]);
  }, 30_000);

  it('stays when its extraction began before the reading and came through after its page was read', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([HOURS, FILLER], ['/about']), '/about': page([AREA]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const events = await asMigrator<{ payload: ChangedPage }>(
      t,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'knowledge.page.changed'
          and payload->>'url' = $2`,
      [at('/')],
    );
    const changed = changedPageOf(events[0]?.payload as never) as ChangedPage;
    const fact = { category: 'hours', title: 'Opening hours', content: HOURS, quote: HOURS };
    const store = storeWebsiteFacts(
      jobContext(t, 'knowledge.extract', null),
      changed,
      at('/'),
      { facts: [fact as never], dropped: {} },
      { seen: '', automation: 'test' },
    );
    const [begun, goOn] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const stored = commitChange(t.db, {
      ...store,
      validate: async (tx) => {
        await tx.query('select now()');
        begun.resolve();
        await goOn.promise;
        await store.validate(tx);
      },
    });
    await begun.promise;
    await requestCrawl(t.db, t.actor(), { id: source });
    expect(await slice(t, source, { limits: { slicePages: 1 } })).toEqual({ again: {} });
    goOn.resolve();
    const { changed: ids } = await stored;
    expect(ids).toHaveLength(1);
    await read(t, source);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready' });
    expect(await active(t, ids)).toEqual([true]);
    // The next reading asks the page about it, and archives it once it is not there.
    await readAgain(t, source);
    expect((await saysOf(t))['/']).toEqual(ids);
    pages['/'] = page([FILLER], ['/about']);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false]);
  }, 30_000);

  it('is looked for without working out its address again for each page of a large site', () => {
    const facts = Array.from({ length: 80 }, (_, i) => ({
      id: `fact-${i}`,
      quote: `Roof number ${i} was laid by us.`,
      page_url: at(`/p${i}`),
    }));
    // 60 pages were read, the other 240 wait; each fact names a page that was read.
    const pages: SaidPage[] = Array.from({ length: 300 }, (_, i) => ({
      url_hash: String(i),
      state: i < 240 ? 'queued' : 'read',
      says: [],
      address: i < 240 ? null : at(`/p${i - 240}`),
      content_hash: String(i),
    }));
    let made = 0;
    vi.stubGlobal(
      'URL',
      class extends URL {
        constructor(...args: ConstructorParameters<typeof URL>) {
          super(...args);
          made += 1;
        }
      },
    );
    try {
      expect(facts.filter((fact) => isGone(fact, pages))).toHaveLength(60);
      expect(facts.filter((fact) => maySay(fact, pages[0] as SaidPage, pages))).toHaveLength(20);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(made).toBeGreaterThan(0);
    expect(made).toBeLessThanOrEqual(2 * facts.length);
  });

  it.each([
    [
      'two pages of one text without a fact',
      [
        ['a', []],
        ['a', []],
      ],
      true,
    ],
    ['one page', [['a', []]], false],
    [
      'two texts',
      [
        ['a', []],
        ['b', []],
      ],
      false,
    ],
    [
      'a fact on one of them',
      [
        ['a', []],
        ['a', ['fact']],
      ],
      false,
    ],
    [
      'texts the model is to read again',
      [
        [null, []],
        [null, []],
      ],
      false,
    ],
    ['no page', [], false],
  ] as [string, [string | null, string[]][], boolean][])('a wall: %s: %s', (_name, read, wall) => {
    const waiting = { url_hash: 'w', state: 'queued', says: ['fact'], address: null };
    const failed = { url_hash: 'f', state: 'failed', says: ['fact'], address: null };
    const pages = read.map(([content_hash, says], i) => ({
      url_hash: String(i),
      state: i === 0 ? 'read' : 'unchanged',
      says,
      address: null,
      content_hash,
    }));
    expect(
      isWall([{ ...waiting, content_hash: 'z' }, { ...failed, content_hash: 'z' }, ...pages]),
    ).toBe(wall);
  });

  it('stays when a person edited or answered it, marked it internal, or when it proves nothing', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [
      { quote: WARRANTY, editedBy: t.userId },
      { quote: WARRANTY, audience: 'internal' },
      { quote: WARRANTY, origin: 'answer', sourceId: null },
      { quote: null, origin: 'manual', sourceId: null },
      // Two words can be looked for on no page.
      { quote: 'ten years' },
      { quote: WARRANTY, origin: 'file' },
    ]);
    const [gone, changed] = await siteFacts(t, source, [{ quote: HOURS }, { quote: AREA }]);
    await requestCrawl(t.db, t.actor(), { id: source });
    // Changed since the reading was asked for.
    await asMigrator(
      t,
      `update tenant.knowledge_items set updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [changed],
    );
    // Made since the reading was asked for.
    const [fresh] = await siteFacts(t, source, [{ quote: AREA }]);
    await read(t, source);
    await extractWaiting(t);
    expect(await active(t, ids)).toEqual(ids.map(() => true));
    expect(await active(t, [gone, changed, fresh] as string[])).toEqual([false, true, true]);
  });

  it('names no fact that is not there: `says` of a restored page row does nothing', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER], ['/about']), '/about': page([HOURS]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: HOURS, path: '/about' }]);
    await asMigrator(
      t,
      `update tenant.knowledge_crawl_pages set says = $2::uuid[] where tenant_id = $1::uuid`,
      [[newId(), newId()]],
    );
    pages['/about'] = status(500);
    await readAgain(t, source);
    expect(await saysOf(t)).toEqual({ '/': [], '/about': ids });
    expect(await active(t, ids)).toEqual([true]);
    expect((await factsById(t)).size).toBe(1);
    // Not reached, the row keeps the ids: they are nobody's.
    await asMigrator(
      t,
      `update tenant.knowledge_crawl_pages set says = $2::uuid[] where tenant_id = $1::uuid`,
      [[newId()]],
    );
    await readAgain(t, source, { limits: { maxPages: 1 } });
    expect(await active(t, ids)).toEqual([true]);
    expect((await factsById(t)).size).toBe(1);
  });
});

describe('without the feature knowledge.profile', () => {
  it('no page says anything and nothing is archived or taken up', async () => {
    const t = await readingTenant([]);
    const pages: Pages = { '/': page([HOURS]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY }, { quote: HOURS, archived: true }]);
    await readAgain(t, source);
    expect(await saysOf(t)).toEqual({ '/': null });
    expect(await active(t, ids)).toEqual([true, false]);
    expect(await last(t)).toEqual(NOTHING);
  });

  it('switched on while a reading runs, that reading archives nothing', async () => {
    const t = await readingTenant();
    const pages: Pages = {
      '/': page([FILLER], ['/about']),
      '/about': page([AREA]),
    };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY }]);
    await requestCrawl(t.db, t.actor(), { id: source });
    expect(await slice(t, source, { limits: { slicePages: 1 } })).toEqual({ again: {} });
    // The first page as a slice without the feature leaves it.
    await asMigrator(
      t,
      `update tenant.knowledge_crawl_pages set says = null
        where tenant_id = $1::uuid and state <> 'queued'`,
    );
    await read(t, source);
    expect(await active(t, ids)).toEqual([true]);
    expect(await last(t)).toEqual({ archived: 0, doubt: true });
  });
});

// ---------- coming back ----------

/** A model that states the price of a page, as far as the page has one. */
function priceModel(asked: string[] = []) {
  extractHooks.usage = async () => {};
  extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
    const user = input.messages.find((m) => m.role === 'user');
    const text = user?.role === 'user' ? String(user.content) : '';
    asked.push(text);
    const quote = /An inspection costs \d+ dollars for a house\./.exec(text)?.[0];
    const facts =
      quote === undefined
        ? []
        : [{ category: 'pricing', title: 'Inspection', content: quote, quote }];
    return {
      text: '',
      toolCalls: [{ id: `call-${asked.length}`, name: 'record_facts', input: { facts } }],
      tokens: 5,
    };
  };
}
const price = (n: number) => `An inspection costs ${n} dollars for a house.`;
const pricesOf = (t: KnowledgeTenant) =>
  rows<{ content: string; archived: boolean }>(
    t,
    `select content, archived_at is not null as archived from tenant.knowledge_items
      where tenant_id = $1::uuid and category = 'pricing' order by created_at, id`,
  );
const jobs = (t: KnowledgeTenant) => runJobsUntilIdle({ tenantIds: [t.tenantId] });

describe('a fact the website says again', () => {
  it('comes back when a page answered 404 once and is unchanged afterwards', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER], ['/about']), '/about': page([HOURS]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: HOURS, path: '/about' }]);
    const about = pages['/about'] as Pages[string];
    pages['/about'] = status(404);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false]);
    const changed = await eventCount(t, 'knowledge.page.changed');
    pages['/about'] = about;
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true]);
    expect((await factsById(t)).get(ids[0] as string)?.version).toBe(3);
    expect(await eventsOf(t, ids[0] as string)).toHaveLength(2);
    expect(await eventCount(t, 'knowledge.page.changed')).toBe(changed);
    const recorded = await auditOf(t, 'knowledge.crawl.page');
    expect(recorded.filter(({ back }) => back !== undefined).map(({ back }) => back)).toEqual([1]);
    // It stays, and nothing more is written.
    await readAgain(t, source);
    expect((await factsById(t)).get(ids[0] as string)).toMatchObject({
      archived: false,
      version: 3,
    });
  }, 30_000);

  it('comes back with a paragraph that was removed and put back word for word, without a model', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER, WARRANTY]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY }]);
    pages['/'] = page([FILLER]);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false]);
    pages['/'] = page([FILLER, WARRANTY]);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([true]);
  });

  it('comes back so with a model too, as the same fact; a new price is one fact with the new text', async () => {
    registerServerJobs();
    priceModel();
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER, price(90)]) };
    await serve(pages);
    const source = await website(t);
    await jobs(t);
    expect(await pricesOf(t)).toEqual([{ content: price(90), archived: false }]);

    const again = async (...paragraphs: string[]) => {
      pages['/'] = page([FILLER, ...paragraphs]);
      await requestCrawl(t.db, t.actor(), { id: source });
      await jobs(t);
      return pricesOf(t);
    };
    expect(await again()).toEqual([{ content: price(90), archived: true }]);
    expect(await again(price(90))).toEqual([{ content: price(90), archived: false }]);
    expect(await again(price(120))).toEqual([{ content: price(120), archived: false }]);
  }, 60_000);

  it('a new price is one active fact whether the extraction comes before the end of the reading or after', async () => {
    registerServerJobs();
    priceModel();
    for (const first of ['extraction', 'end'] as const) {
      const t = await readingTenant();
      const pages: Pages = { '/': page([FILLER, price(90)], ['/about']), '/about': page([AREA]) };
      await serve(pages);
      const source = await website(t);
      await jobs(t);
      pages['/'] = page([FILLER, price(120)], ['/about']);
      await requestCrawl(t.db, t.actor(), { id: source });
      expect(await slice(t, source, { limits: { slicePages: 1 } })).toEqual({ again: {} });
      // `jobs` runs the extraction and the rest of the reading; the end first is the reading alone.
      if (first === 'end') {
        // The page waits for its extraction: the old price stands until the new one is stored.
        await read(t, source);
        expect(await pricesOf(t)).toEqual([{ content: price(90), archived: false }]);
      } else {
        // Hold the reading back while the extraction runs.
        await setSource(t, source, `status = 'idle'`);
        await jobs(t);
        expect(await pricesOf(t)).toEqual([{ content: price(120), archived: false }]);
        await setSource(t, source, `status = 'crawling'`);
        await read(t, source);
      }
      await jobs(t);
      expect(await pricesOf(t), first).toEqual([{ content: price(120), archived: false }]);
      expect(await readSource(t.db, source)).toMatchObject({ status: 'ready' });
      await closeSites();
    }
  }, 60_000);

  it('stays archived when a person archived it', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER, WARRANTY]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const [id] = (await siteFacts(t, source, [{ quote: WARRANTY }])) as [string];
    await archiveItem(t.db, t.actor(), { id, expectedVersion: 1, archived: true });
    await readAgain(t, source);
    pages['/'] = page([FILLER]);
    await readAgain(t, source);
    pages['/'] = page([FILLER, WARRANTY]);
    await readAgain(t, source);
    expect((await factsById(t)).get(id)).toMatchObject({ archived: true, version: 2 });
  });

  it('stays archived beside a better fact, the same text, or words a person marked internal', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER, WARRANTY, HOURS, AREA]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [
      { quote: WARRANTY, title: 'Warranty', category: 'warranties', archived: true },
      { quote: HOURS, content: 'Open from eight.', archived: true },
      { quote: AREA, archived: true },
      { quote: 'roofs of every kind, from tiles and slate', archived: true },
    ]);
    await siteFacts(t, source, [
      {
        quote: null,
        title: 'warranty',
        category: 'warranties',
        content: 'Five years on everything.',
        origin: 'manual',
        sourceId: null,
      },
      { quote: null, content: 'Open, from eight!', origin: 'import', sourceId: null },
      // Cut elsewhere, archived: what a person called internal does not come back as public.
      {
        quote: 'work in the whole of Example County and beyond',
        audience: 'internal',
        editedBy: t.userId,
        archived: true,
      },
    ]);
    await readAgain(t, source);
    expect(await active(t, ids)).toEqual([false, false, false, true]);
  });

  it('comes back only while there is room: 80 facts of the website', async () => {
    const t = await readingTenant();
    const quotes = Array.from({ length: 82 }, (_, i) => `Roof number ${i} was laid by us.`);
    const pages: Pages = { '/': page(quotes) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(
      t,
      source,
      quotes.map((quote, i) => ({ quote, archived: i >= 79 })),
    );
    await readAgain(t, source);
    const now = await active(t, ids);
    expect(now.filter(Boolean)).toHaveLength(80);
    expect((await saysOf(t))['/']).toHaveLength(80);
    expect(now.slice(0, 79).every(Boolean)).toBe(true);
  });

  it('waits for whoever writes facts at that moment, and then counts the room', async () => {
    const t = await readingTenant();
    const quotes = Array.from({ length: 80 }, (_, i) => `Roof number ${i} was laid by us.`);
    await serve({ '/': page(quotes) });
    const source = await website(t);
    await read(t, source);
    await requestCrawl(t.db, t.actor(), { id: source });
    const ids = await siteFacts(
      t,
      source,
      quotes.map((quote, i) => ({ quote, archived: i >= 79 })),
    );
    const [locked, goOn] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const writing = inChange(t.db, async (tx) => {
      await lockActiveItems(tx);
      await tx.query(
        `insert into tenant.knowledge_items
           (tenant_id, id, source_id, origin, category, title, content, quote, key, position)
         values ($1::uuid, $2::uuid, $3::uuid, 'website', 'services', 'New', 'New', 'a new roof', 'test:new', 99)`,
        [tx.tenantId, newId(), source],
      );
      locked.resolve();
      await goOn.promise;
    });
    await locked.promise;
    const reading = read(t, source);
    const waits = async () =>
      (
        await withConn('migrator', 'tenant', (c) =>
          c.query(
            `select 1 as waits from pg_locks
              where locktype = 'advisory' and not granted
                and database = (select oid from pg_database where datname = current_database())`,
          ),
        )
      ).length > 0;
    // Until it waits, or was done without waiting.
    let done = false;
    void reading.finally(() => {
      done = true;
    });
    while (!done && !(await waits())) await new Promise((resolve) => setTimeout(resolve, 20));
    goOn.resolve();
    await Promise.all([writing, reading]);
    expect((await active(t, ids)).filter(Boolean)).toHaveLength(79);
  }, 30_000);
});

describe('a website that did not change', () => {
  it('of 40 pages costs no model call and changes no fact', async () => {
    registerServerJobs();
    const asked: string[] = [];
    priceModel(asked);
    const t = await readingTenant();
    const site = await startSite({ hang: false });
    try {
      setEgressForTests(site.gate);
      const source = await website(t);
      await jobs(t);
      expect(asked).toHaveLength(30);
      await siteFacts(t, source, [
        { quote: 'All replacements carry a 10-year workmanship warranty.', path: '/services' },
        { quote: 'Family-owned since 1998.', path: '/about' },
        { quote: 'Financing through a lending partner.', path: '/financing' },
      ]);
      const before = await rows(
        t,
        'select * from tenant.knowledge_items where tenant_id = $1::uuid order by id',
      );
      const pageCount = site.pageRequests().length;
      await requestCrawl(t.db, t.actor(), { id: source });
      await jobs(t);
      expect(site.pageRequests().length - pageCount).toBeGreaterThanOrEqual(ALLOWED_PAGES.length);
      expect(asked).toHaveLength(30);
      expect(
        await rows(
          t,
          'select * from tenant.knowledge_items where tenant_id = $1::uuid order by id',
        ),
      ).toEqual(before);
      expect(await eventCount(t, 'knowledge.item.changed')).toBe(0);
      expect(await last(t)).toEqual(NOTHING);
    } finally {
      await site.close();
    }
  }, 60_000);
});

// ---------- the profile ----------

describe('the profile after another reading', () => {
  const PHONES = { old: '020 7946 0011', new: '020 7946 0022' };
  const phone = (number: string) =>
    page([
      FILLER,
      `Telephone: <a href="tel:+44${number.replaceAll(' ', '').slice(1)}">${number}</a>`,
    ]);
  const stored = async (t: KnowledgeTenant) => (await readProfile(t.db)).profile.phone;
  const questions = (t: KnowledgeTenant) =>
    rows<{ key: string }>(
      t,
      `select key from tenant.knowledge_questions
        where tenant_id = $1::uuid and key = 'profile.phone'`,
    );

  it('has the new value of the website in place of its old one, asks nothing, and keeps one that is gone', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': phone(PHONES.old) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    expect(await stored(t)).toMatchObject({ value: '+44 20 7946 0011', from: 'website' });
    pages['/'] = phone(PHONES.new);
    await readAgain(t, source);
    expect(await stored(t)).toMatchObject({ value: '+44 20 7946 0022', from: 'website' });
    pages['/'] = page([FILLER]);
    await readAgain(t, source);
    expect(await stored(t)).toMatchObject({ value: '+44 20 7946 0022', from: 'website' });
    expect(await questions(t)).toEqual([]);
  });

  it.each(['person', 'answer'] as const)(
    'keeps what the tenant said (%s) and does not ask again',
    async (from) => {
      const t = await readingTenant();
      const pages: Pages = { '/': phone(PHONES.old) };
      await serve(pages);
      const source = await website(t);
      await read(t, source);
      const own = '+44 20 7946 0033';
      await saveProfile(t.db, t.actor(), { phone: { value: own, from } });
      pages['/'] = phone(PHONES.new);
      await readAgain(t, source);
      expect(await stored(t)).toMatchObject({ value: own, from });
      expect(await questions(t)).toEqual([]);
    },
  );
});

// ---------- readings that overlap ----------

describe('a reading somebody asked for meanwhile', () => {
  it('is not closed by the last attempt of the one before', async () => {
    const t = await readingTenant();
    const site = await serve({ '/': page([FILLER]) });
    const source = await website(t);
    await setSource(t, source, `crawl_started_at = now() - interval '31 minutes'`);
    // The last attempt reads the source, then a person asks, then it would close what it saw.
    const real = t.db.read.bind(t.db);
    vi.spyOn(t.db, 'read').mockImplementationOnce(async (work) => {
      const seen = await real(work);
      await requestCrawl(t.db, t.actor(), { id: source });
      return seen;
    });
    expect(await slice(t, source, {}, true)).toBeUndefined();
    expect(await readSource(t.db, source)).toMatchObject({ status: 'queued', lastErrorCode: null });
    expect(await auditOf(t, 'knowledge.crawl.fail')).toEqual([]);
    expect(site.pageRequests()).toEqual([]);
    await read(t, source);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready', pagesFound: 1 });
  });

  it('is not ended by the one before, which closed its own and read on', async () => {
    const t = await readingTenant();
    const pages: Pages = {};
    await serve(pages);
    const source = await website(t);
    let asked = false;
    pages['/'] = async () => {
      if (!asked) {
        asked = true;
        await requestCrawl(t.db, t.actor(), { id: source });
      }
      return page([FILLER]);
    };
    expect(await slice(t, source, {}, true)).toBeUndefined();
    expect(asked).toBe(true);
    expect(await finishes(t)).toEqual([]);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'queued' });
    await read(t, source);
    expect(await readSource(t.db, source)).toMatchObject({ status: 'ready', pagesFound: 1 });
  });

  it('that nobody asked for: a last attempt that reads to the end is ready, not failed', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([WARRANTY]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY }]);
    pages['/'] = page([FILLER]);
    await requestCrawl(t.db, t.actor(), { id: source });
    expect(await slice(t, source, {}, true)).toBeUndefined();
    expect(await readSource(t.db, source)).toMatchObject({
      status: 'ready',
      pagesFound: 1,
      lastErrorCode: null,
    });
    await extractWaiting(t);
    expect(await active(t, ids)).toEqual([false]);
  });

  it('that another run ended already is not ended twice', async () => {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER]) };
    await serve(pages);
    const source = await website(t);
    await read(t, source);
    const ids = await siteFacts(t, source, [{ quote: WARRANTY }]);
    await requestCrawl(t.db, t.actor(), { id: source });
    pages['/'] = async () => {
      await setSource(t, source, `status = 'ready'`);
      return page([FILLER]);
    };
    await read(t, source);
    expect(await finishes(t)).toHaveLength(1);
    expect(await active(t, ids)).toEqual([true]);
  });

  it('a reading that fails leaves the time from which the next try is counted', async () => {
    const t = await readingTenant();
    await serve({});
    const source = await website(t);
    await setSource(t, source, 'confirmed_at = null');
    await slice(t, source);
    expect(await readSource(t.db, source)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'knowledge_confirm_own',
      lastCrawlAt: expect.any(Date),
    });
  });
});
