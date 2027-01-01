// The end of a reading and the extraction of a page that still waits then (TWS11S09d; finding
// TWS11-S09d-1): the old price stands until the change that stores the new one, or until the one that
// marks the page when nothing is stored. What the tenant would be told is looked at before every change
// that is committed, so no moment in between is missed. Then: a person's fact, public pages, two pages
// of one fact, a reading that begins meanwhile, and that nothing is spared for ever.
import { registerPreCommitCheck } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { extractHooks, settleFailed } from '../../src/knowledge/extract.ts';
import {
  archiveItem,
  lockActiveItems,
  MAX_ACTIVE_ITEMS,
  updateItem,
} from '../../src/knowledge/items.ts';
import {
  addPublicPage,
  confirmPublicPage,
  removePublicPage,
} from '../../src/knowledge/public-pages.ts';
import { requestCrawl } from '../../src/knowledge/sources.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  active,
  at,
  auditOf,
  closeSites,
  extractWaiting,
  factsById,
  jobContext,
  type Pages,
  page,
  read,
  readAgain,
  readingTenant,
  serve,
  setSource,
  siteFacts,
  slice,
  status,
  website,
} from './reading-support.ts';
import { asMigrator, eventsOf, inChange, type KnowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
const undo: (() => void)[] = [];
beforeEach(() => {
  registerServerJobs();
  extractHooks.usage = async () => {};
});
afterEach(async () => {
  for (const stop of undo.splice(0)) stop();
  Object.assign(extractHooks, { ask: null, usage: null, runtime: null });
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

const FILLER =
  'Example Roofing repairs, replaces and inspects roofs of every kind, from tiles and slate to metal ' +
  'and flat roofs, for farms and housing associations, and gives a written offer before any ' +
  'work starts, whatever the size may be.';
const price = (n: number) => `An inspection costs ${n} dollars for a house.`;
const PRICE = /An inspection costs \d+ dollars for a house\./;
const AREA = 'We work in the whole of Example County.';
const HOURS = 'The office is open Monday to Friday from eight.';

type Ask = (input: AskModelInput) => Promise<ModelTurn>;
const textOf = (input: AskModelInput) => {
  const user = input.messages.find((m) => m.role === 'user');
  return user?.role === 'user' ? String(user.content) : '';
};
/** A model that tells the price of a page under this title. */
const tells =
  (title = 'Inspection'): Ask =>
  async (input) => {
    const quote = PRICE.exec(textOf(input))?.[0];
    const fact = { category: 'pricing', title, content: quote, quote };
    return {
      text: '',
      toolCalls: [
        { id: 'call-1', name: 'record_facts', input: { facts: quote === undefined ? [] : [fact] } },
      ],
      tokens: 5,
    };
  };
const fails: Ask = async () => {
  throw new Error('the model is away');
};

const jobs = (t: KnowledgeTenant) => runJobsUntilIdle({ tenantIds: [t.tenantId] });
/** The prices the tenant would be told. */
const prices = async (t: KnowledgeTenant) =>
  (
    await rows<{ content: string }>(
      t,
      `select content from tenant.knowledge_items
        where tenant_id = $1::uuid and category = 'pricing' and archived_at is null
        order by created_at, id`,
    )
  ).map(({ content }) => Number(/\d+/.exec(content)?.[0]));

/** The prices before every change that is committed from now on and at the end, each state once. */
function watch(t: KnowledgeTenant): () => Promise<number[][]> {
  const seen: number[][] = [];
  const look = async () => {
    const now = await prices(t);
    if (JSON.stringify(seen.at(-1)) !== JSON.stringify(now)) seen.push(now);
  };
  undo.push(registerPreCommitCheck(look));
  return async () => {
    await look();
    return seen;
  };
}

/** What the rows of pages still note of facts they no longer say, by path. */
const notes = async (t: KnowledgeTenant) =>
  Object.fromEntries(
    (
      await rows<{ url: string; spared: string[] | null }>(
        t,
        `select url, found #> '{unsaid,spared}' as spared from tenant.knowledge_crawl_pages
          where tenant_id = $1::uuid and found #> '{unsaid,spared}' <> '[]'::jsonb`,
      )
    ).map(({ url, spared }) => [new URL(url).pathname, spared]),
  );

/** A website whose start page gives the price 90, with the fact of it, read and extracted. */
async function priced(others: Pages = {}) {
  const t = await readingTenant();
  const links = Object.keys(others);
  const pages: Pages = { '/': page([FILLER, price(90)], links), ...others };
  await serve(pages);
  const source = await website(t);
  await read(t, source);
  await extractWaiting(t, { ask: tells() });
  expect(await prices(t)).toEqual([90]);
  const [id] = [...(await factsById(t)).values()]
    .filter(({ content }) => content === price(90))
    .map((fact) => fact.id) as [string];
  const show = (...paragraphs: string[]) => {
    pages['/'] = page([FILLER, ...paragraphs], links);
  };
  /** Another reading to its end; the extraction of what it found waits. */
  const ends = async () => {
    await requestCrawl(t.db, t.actor(), { id: source });
    await read(t, source);
  };
  return { t, source, pages, id, show, ends };
}

/** The open events of changed pages, as the migrator: what becomes of them outside the job. */
const events = (t: KnowledgeTenant, set: string) =>
  asMigrator(
    t,
    `${set} where tenant_id = $1::uuid and topic = 'knowledge.page.changed' and processed_at is null`,
  );

describe('the end of the reading first, then the extraction', () => {
  it.each(['Inspection', 'What a visit costs'])(
    'the old price stands until the new one is stored, told as %s',
    async (title) => {
      const { t, id, show, ends } = await priced();
      const seen = watch(t);
      show(price(120));
      await ends();
      expect(await prices(t)).toEqual([90]);
      expect(await notes(t)).toEqual({ '/': [id] });
      expect((await auditOf(t, 'knowledge.crawl.finish')).at(-1)).toMatchObject({ spared: 1 });
      await extractWaiting(t, { ask: tells(title) });
      expect(await seen()).toEqual([[90], [120]]);
      expect(await notes(t)).toEqual({});
      const same = title === 'Inspection';
      expect((await auditOf(t, 'knowledge.item.extract')).at(-1)).toMatchObject({
        updated: same ? 1 : 0,
        created: same ? 0 : 1,
        ...(same ? {} : { archived: 1 }),
      });
      expect((await factsById(t)).get(id)).toMatchObject({ archived: !same, version: 2 });
      // Its creation, and its update or its end.
      expect(await eventsOf(t, id)).toHaveLength(2);
    },
  );

  it('through the worker, whatever comes first there', async () => {
    const { t, source, show } = await priced();
    extractHooks.ask = tells();
    await jobs(t);
    const seen = watch(t);
    show(price(120));
    await requestCrawl(t.db, t.actor(), { id: source });
    await jobs(t);
    expect(await seen()).toEqual([[90], [120]]);
  });

  it('a page that says nothing of the fact any more: it goes with the extraction', async () => {
    const { t, id, show, ends } = await priced();
    const seen = watch(t);
    show(AREA);
    await ends();
    expect(await prices(t)).toEqual([90]);
    await extractWaiting(t, { ask: tells() });
    expect(await seen()).toEqual([[90], []]);
    expect(await active(t, [id])).toEqual([false]);
  });

  it.each([
    ['of the website', 80, 'website'],
    ['of the workspace', MAX_ACTIVE_ITEMS, 'manual'],
  ])(
    'the new price has the place of the old one when every place %s is taken',
    async (_name, most, origin) => {
      const { t, source, show, ends } = await priced();
      await siteFacts(
        t,
        source,
        Array.from({ length: most - 1 }, (_, i) => ({
          quote: HOURS,
          content: `Fact ${i}.`,
          origin,
        })),
      );
      show(HOURS, price(120));
      await ends();
      await extractWaiting(t, { ask: tells('What a visit costs') });
      expect(await prices(t)).toEqual([120]);
      expect([...(await factsById(t)).values()].filter(({ archived }) => !archived)).toHaveLength(
        most,
      );
    },
  );

  it('the same content from another passage, under another title, is the same fact', async () => {
    const { t, id, show, ends } = await priced();
    await asMigrator(
      t,
      `update tenant.knowledge_items set content = 'Inspection: 90.' where tenant_id = $1::uuid`,
    );
    const quote = 'For a house we ask 90 dollars.';
    const fact = { category: 'pricing', title: 'Cost', content: 'Inspection: 90.', quote };
    const ask: Ask = async () => ({
      text: '',
      toolCalls: [{ id: 'call-1', name: 'record_facts', input: { facts: [fact] } }],
      tokens: 5,
    });
    const seen = watch(t);
    show(quote);
    await ends();
    await extractWaiting(t, { ask });
    expect(await seen()).toEqual([[90]]);
    expect(await active(t, [id])).toEqual([true]);
  });

  it('a job that runs twice changes nothing the second time', async () => {
    const { t, show, ends } = await priced();
    show(price(120));
    await ends();
    const [event] = await asMigrator<{ payload: never }>(
      t,
      `select payload from tenant.outbox where tenant_id = $1::uuid
         and topic = 'knowledge.page.changed' order by created_at desc, id desc limit 1`,
    );
    await extractWaiting(t, { ask: tells('What a visit costs') });
    const facts = await factsById(t);
    await asMigrator(t, `delete from tenant.jobs_done where tenant_id = $1::uuid`);
    await extractWaiting(t, { ask: tells('What a visit costs') });
    await settleFailed({
      ...jobContext(t, 'knowledge.extract', null),
      event: event as { payload: never },
    });
    expect(await factsById(t)).toEqual(facts);
    expect(await prices(t)).toEqual([120]);
    expect(await auditOf(t, 'knowledge.extract.settle')).toEqual([]);
  });
});

describe('an extraction that ends without storing', () => {
  const runtimeWith = (change: (state: Record<string, never>) => object) => {
    const real = runtimeReader();
    extractHooks.runtime = {
      get: async (tenantId: string) => {
        const state = await real.get(tenantId);
        return state === null ? null : { ...state, ...change(state as never) };
      },
    } as typeof extractHooks.runtime;
  };
  it.each<[string, string, (t: KnowledgeTenant) => unknown]>([
    [
      'the AI is off',
      'ai_off',
      (t) =>
        asMigrator(
          t,
          `insert into tenant.module_settings (tenant_id, module, key, value)
           values ($1::uuid, 'knowledge', 'ai.sends', '"off"'::jsonb)`,
        ),
    ],
    [
      'the allowance of the day is used up',
      'knowledge_ai_limit',
      () =>
        runtimeWith((state) => ({
          limits: { ...(state.limits as object | undefined), aiRequests: 0 },
        })),
    ],
    [
      'the account is restricted',
      'knowledge_spend_paused',
      () =>
        runtimeWith((state) => ({
          billing: { ...(state.billing as object | undefined), stage: 'restricted' },
        })),
    ],
  ])('%s: the old price goes when the page is marked', async (_name, code, refuse) => {
    const { t, show, ends } = await priced();
    extractHooks.ask = vi.fn(tells());
    await refuse(t);
    show(price(120));
    await ends();
    const seen = watch(t);
    expect(await prices(t)).toEqual([90]);
    await jobs(t);
    expect(await seen()).toEqual([[90], []]);
    expect(extractHooks.ask).not.toHaveBeenCalled();
    expect((await auditOf(t, 'knowledge.extract.mark')).at(-1)).toMatchObject({
      code,
      archived: 1,
    });
    expect(await notes(t)).toEqual({});
  });

  it('the model fails for good: the old price goes with the last attempt, not before', async () => {
    const { t, show, ends } = await priced();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let asked = 0;
    extractHooks.ask = async (input) => {
      asked += 1;
      expect(await prices(t)).toEqual([90]);
      return fails(input);
    };
    show(price(120));
    await ends();
    const seen = watch(t);
    await jobs(t);
    expect(asked).toBeGreaterThan(1);
    expect(await seen()).toEqual([[90], []]);
    expect(await auditOf(t, 'knowledge.extract.settle')).toMatchObject([{ archived: 1 }]);
  });

  it('a last attempt that stores after all: the old price stands while it asks', async () => {
    const { t, show, ends } = await priced();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let marked = false;
    extractHooks.ask = async (input) => {
      const [row] = await rows<{ code: string | null }>(
        t,
        `select error_code as code from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`,
      );
      marked = row?.code === 'knowledge_extract_failed';
      return marked ? tells('What a visit costs')(input) : fails(input);
    };
    show(price(120));
    await ends();
    const seen = watch(t);
    await jobs(t);
    expect(marked).toBe(true);
    expect(await seen()).toEqual([[90], [120]]);
  });

  it('and a reading that ends while a last attempt asks leaves the price to it', async () => {
    const { t, source, show } = await priced({ '/about': page([FILLER, AREA]) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    show(price(120));
    await requestCrawl(t.db, t.actor(), { id: source });
    expect(await slice(t, source, { limits: { slicePages: 1 } })).toEqual({ again: {} });
    await setSource(t, source, `status = 'idle'`);
    const seen = watch(t);
    let ended = false;
    extractHooks.ask = async (input) => {
      const [row] = await rows<{ code: string | null }>(
        t,
        `select error_code as code from tenant.knowledge_crawl_pages
          where tenant_id = $1::uuid and url = '${at('/')}'`,
      );
      if (row?.code !== 'knowledge_extract_failed' || ended) return fails(input);
      await setSource(t, source, `status = 'crawling'`);
      await read(t, source);
      ended = true;
      return tells('What a visit costs')(input);
    };
    await jobs(t);
    expect(ended).toBe(true);
    expect(await seen()).toEqual([[90], [120]]);
  });
});

describe('what a person saw to while the page waited', () => {
  it.each(['edited', 'internal', 'archived'] as const)('%s: it stays so', async (what) => {
    const { t, source, id, show, ends } = await priced();
    show(AREA);
    await ends();
    const at = { id, expectedVersion: 1 };
    if (what === 'edited') await updateItem(t.db, t.actor(), { ...at, content: 'Members pay 80.' });
    if (what === 'internal') await updateItem(t.db, t.actor(), { ...at, audience: 'internal' });
    if (what === 'archived') await archiveItem(t.db, t.actor(), { ...at, archived: true });
    const before = (await factsById(t)).get(id);
    await extractWaiting(t, { ask: tells() });
    await readAgain(t, source);
    expect((await factsById(t)).get(id)).toEqual(before);
  });
});

describe('the rules of the end hold for the extraction too', () => {
  it('the same words on another page keep the fact', async () => {
    const { t, id, show, ends, pages } = await priced({ '/about': page([FILLER, AREA]) });
    pages['/about'] = page([FILLER, price(90)]);
    show(AREA);
    await ends();
    expect(await notes(t)).toEqual({});
    await extractWaiting(t, { ask: tells() });
    expect(await active(t, [id])).toEqual([true]);
  });

  it('too few pages readable: nothing is left to the extraction, and nothing goes with it', async () => {
    const paths = ['/a', '/b', '/c', '/d'];
    const { t, id, show, ends, pages } = await priced(
      Object.fromEntries(paths.map((path) => [path, page([`${FILLER} ${path}`])])),
    );
    for (const path of paths) pages[path] = status(404);
    show(AREA);
    await ends();
    expect((await auditOf(t, 'knowledge.crawl.finish')).at(-1)).toMatchObject({ doubt: true });
    await extractWaiting(t);
    expect(await active(t, [id])).toEqual([true]);
  });

  it('a page that is gone waits for nothing: its fact goes with the end', async () => {
    const { t, id, source, pages } = await priced({
      '/about': page([FILLER, AREA]),
      '/more': page([FILLER, HOURS]),
    });
    const [area] = await siteFacts(t, source, [{ quote: AREA, path: '/about' }]);
    pages['/about'] = page([FILLER, 'Something else stands here now.']);
    await requestCrawl(t.db, t.actor(), { id: source });
    await read(t, source);
    expect(await active(t, [id, area as string])).toEqual([true, true]);
    // Its extraction still waits while the page goes away.
    pages['/about'] = status(404);
    await requestCrawl(t.db, t.actor(), { id: source });
    await read(t, source);
    expect(await active(t, [id, area as string])).toEqual([true, false]);
  });
});

describe('two pages of one fact', () => {
  const both = async () => {
    const all = await priced({ '/about': page([FILLER, AREA, price(90)]) });
    await extractWaiting(all.t);
    await all.ends();
    return all;
  };

  it.each([
    ['/', '/about'],
    ['/about', '/'],
  ])('both wait: %s first, and the fact goes with the last one, %s', async (first, second) => {
    const { t, id, show, ends, pages } = await both();
    show(HOURS);
    pages['/about'] = page([FILLER, AREA, price(120)]);
    await ends();
    expect(Object.keys(await notes(t)).sort()).toEqual(['/', '/about']);
    const seen = watch(t);
    await extractWaiting(t, { path: first, ask: tells('What a visit costs') });
    expect(await active(t, [id])).toEqual([true]);
    await extractWaiting(t, { path: second, ask: tells('What a visit costs') });
    expect(await active(t, [id])).toEqual([false]);
    expect((await seen()).at(-1)).toEqual([120]);
    expect((await seen()).every((now) => now.length > 0)).toBe(true);
  });

  it('both extractions at once archive it once', async () => {
    const { t, id, show, ends, pages } = await both();
    show(HOURS);
    pages['/about'] = page([FILLER, AREA, 'Ask for the price of an inspection.']);
    await ends();
    const { version } = (await factsById(t)).get(id) as { version: number };
    await Promise.all([extractWaiting(t, { path: '/' }), extractWaiting(t, { path: '/about' })]);
    expect((await factsById(t)).get(id)).toMatchObject({ archived: true, version: version + 1 });
  });

  it('the one it was taken from is gone, the other one changed the price: that one is waited for', async () => {
    const all = await priced({ '/about': page([FILLER, AREA, price(90)]), '/c': page([HOURS]) });
    const { t, source, pages } = all;
    await asMigrator(
      t,
      `update tenant.knowledge_items set page_url = '${at('/c')}' where tenant_id = $1::uuid`,
    );
    await all.ends();
    await extractWaiting(t);
    pages['/c'] = status(404);
    all.show(AREA);
    pages['/about'] = page([FILLER, AREA, price(120)]);
    await extractWaiting(t, { path: '/' });
    await requestCrawl(t.db, t.actor(), { id: source });
    await read(t, source);
    await extractWaiting(t, { path: '/' });
    const seen = watch(t);
    await extractWaiting(t, { path: '/about', ask: tells('What a visit costs') });
    expect(await seen()).toEqual([[90], [120]]);
  });
});

/** The sessions that wait for a lock one of these holds, as soon as there is one (at most 4 s). */
async function blockedBy(pids: number[]): Promise<number[]> {
  for (const until = Date.now() + 4_000; Date.now() < until; ) {
    const found = (await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select distinct pid from pg_locks where not granted and pg_blocking_pids(pid) && $1::int[]`,
        [pids],
      ),
    )) as { pid: number }[];
    if (found.length > 0) return found.map(({ pid }) => Number(pid));
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('no session waited');
}

it('one that fails for good asks whether the other page waits only when no other ends beside it', async () => {
  const { t, id, show, ends, pages } = await priced({ '/about': page([FILLER, AREA, price(90)]) });
  await extractWaiting(t);
  await ends();
  show(HOURS);
  pages['/about'] = page([FILLER, AREA]);
  await ends();
  const waiting = await asMigrator<{ payload: { url: string } }>(
    t,
    `select payload from tenant.outbox where tenant_id = $1::uuid
       and topic = 'knowledge.page.changed' order by created_at desc, id desc limit 2`,
  );
  const settle = (path: string) => {
    const event = waiting.find(({ payload }) => payload.url === at(path)) as { payload: never };
    return settleFailed({ ...jobContext(t, 'knowledge.extract', null), event });
  };
  let run: Promise<void> | undefined;
  await inChange(t.db, async (tx) => {
    await lockActiveItems(tx);
    const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    run = settle('/');
    expect(await blockedBy([Number(me?.pid)])).toHaveLength(1);
  });
  await run;
  expect(await active(t, [id])).toEqual([true]);
  expect(await notes(t)).toEqual({ '/about': [id] });
  await settle('/about');
  expect(await active(t, [id])).toEqual([false]);
});

describe('nothing is spared for ever', () => {
  it.each([
    ['lost', 'delete from tenant.outbox'],
    ['given up', 'update tenant.outbox set attempts = 10'],
    ['closed without a word', 'update tenant.outbox set processed_at = now()'],
    ['still open', 'update tenant.outbox set available_at = available_at'],
  ])('an event that is %s: the next reading archives', async (_name, sql) => {
    const { t, id, show, ends } = await priced();
    show(AREA);
    await ends();
    await events(t, sql);
    expect(await active(t, [id])).toEqual([true]);
    await ends();
    expect(await active(t, [id])).toEqual([false]);
  });

  it('and so does the end of a reading that comes after such an event', async () => {
    const { t, id, source, show } = await priced({ '/about': page([FILLER, AREA]) });
    show(AREA);
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    await events(t, 'update tenant.outbox set attempts = 10');
    await read(t, source);
    expect(await active(t, [id])).toEqual([false]);
  });

  it.each([
    ['has no finds', 'null'],
    [
      'has no room for the note',
      `jsonb_set(found, '{pad}', to_jsonb(repeat('x', 65500 - octet_length(found::text))))`,
    ],
  ])(
    'a page that %s: the end archives at once, and the reading ends well',
    async (_name, found) => {
      const { t, id, source, show } = await priced({ '/about': page([FILLER, AREA]) });
      show(AREA);
      await requestCrawl(t.db, t.actor(), { id: source });
      await slice(t, source, { limits: { slicePages: 1 } });
      await asMigrator(
        t,
        `update tenant.knowledge_crawl_pages set found = ${found}
        where tenant_id = $1::uuid and url = '${at('/')}'`,
      );
      await read(t, source);
      expect(await active(t, [id])).toEqual([false]);
      expect((await auditOf(t, 'knowledge.crawl.finish')).at(-1)).toMatchObject({ archived: 1 });
    },
  );

  it('an extraction that is done counts as done while its event is still open', async () => {
    const { t, id, source, show } = await priced({ '/about': page([FILLER, AREA]) });
    show(AREA);
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    await extractWaiting(t, { path: '/' });
    // As while two builds are alive: the job is recorded done and the event is not closed.
    await asMigrator(t, 'update tenant.outbox set processed_at = null where tenant_id = $1::uuid');
    await read(t, source);
    expect(await active(t, [id])).toEqual([false]);
  });

  it('the end waits for an extraction that stores at that moment, and spares nothing for it', async () => {
    const { t, source, show } = await priced({ '/about': page([FILLER, AREA]) });
    show(price(120));
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    let both: Promise<unknown> = Promise.resolve();
    await inChange(t.db, async (tx) => {
      await lockActiveItems(tx);
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      // It holds its page's row and waits for the knowledge lock; the end then waits for the row.
      const store = extractWaiting(t, { path: '/', ask: tells('What a visit costs') });
      const [pid] = await blockedBy([Number(me?.pid)]);
      const end = read(t, source);
      both = Promise.all([store, end]);
      await blockedBy([pid as number]);
    });
    await both;
    expect(await prices(t)).toEqual([120]);
    expect(await notes(t)).toEqual({});
  });

  it('an extraction that ends before the reading leaves the old one to its end', async () => {
    const { t, source, show } = await priced({ '/about': page([FILLER, AREA]) });
    const seen = watch(t);
    show(price(120));
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    await extractWaiting(t, { path: '/', ask: tells('What a visit costs') });
    await read(t, source);
    // Another page not yet read might still say the old price, so both are there until the end.
    expect(await seen()).toEqual([[90], [90, 120], [120]]);
  });
});

describe('a reading that begins while the page waits', () => {
  it.each(['before', 'after'] as const)(
    'the extraction comes %s the page is read again: no moment without a price',
    async (when) => {
      const { t, source, show, ends } = await priced({ '/about': page([FILLER, AREA]) });
      const seen = watch(t);
      show(price(120));
      await ends();
      await requestCrawl(t.db, t.actor(), { id: source });
      if (when === 'after') await slice(t, source, { limits: { slicePages: 1 } });
      await extractWaiting(t, { ask: tells('What a visit costs') });
      expect(await prices(t)).toEqual([120]);
      await read(t, source);
      expect(await seen()).toEqual([[90], [120]]);
    },
  );

  it('that finds a third price: the first event ends without a word, the second settles', async () => {
    const { t, source, show, ends } = await priced({ '/about': page([FILLER, AREA]) });
    const seen = watch(t);
    show(price(120));
    await ends();
    show(price(130));
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    await extractWaiting(t, { ask: tells('What a visit costs') });
    expect(await seen()).toEqual([[90], [130]]);
    await read(t, source);
    expect(await prices(t)).toEqual([130]);
  });

  it.each([
    ['cannot be read for a moment', 500],
    ['asks for a password now', 403],
  ])('and the page %s: the extraction still takes the old price away', async (_name, code) => {
    const { t, id, source, show, ends, pages } = await priced({ '/about': page([FILLER, AREA]) });
    const seen = watch(t);
    show(price(120));
    await ends();
    pages['/'] = status(code);
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    expect(await notes(t)).toEqual({ '/': [id] });
    await extractWaiting(t, { ask: tells('What a visit costs') });
    await read(t, source);
    expect(await seen()).toEqual([[90], [120]]);
    expect(await notes(t)).toEqual({});
    // The note is gone with it, and the page that could not be read has no finds.
    const found = await rows<{ found: unknown }>(
      t,
      `select found from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and url = '${at('/')}'`,
    );
    expect(found).toEqual([{ found: null }]);
  });

  it('asked for before the first one ended: its end spares the fact too', async () => {
    const { t, source, show } = await priced({ '/about': page([FILLER, AREA]) });
    const seen = watch(t);
    show(price(120));
    await requestCrawl(t.db, t.actor(), { id: source });
    await slice(t, source, { limits: { slicePages: 1 } });
    await setSource(t, source, `status = 'idle'`);
    await requestCrawl(t.db, t.actor(), { id: source });
    await read(t, source);
    await extractWaiting(t, { ask: tells('What a visit costs') });
    expect(await seen()).toEqual([[90], [120]]);
  });
});

describe('a public page', () => {
  async function publicPage() {
    const t = await readingTenant();
    const pages: Pages = { '/': page([FILLER, price(90)]) };
    await serve(pages);
    const { id, version } = await addPublicPage(t.db, t.actor(), { url: at('/'), max: 5 });
    await confirmPublicPage(t.db, t.actor(), { id, expectedVersion: version });
    await read(t, id);
    await extractWaiting(t, { ask: tells() });
    const again = async (...paragraphs: string[]) => {
      pages['/'] = page([FILLER, ...paragraphs]);
      await requestCrawl(t.db, t.actor(), { id, kind: 'public_page' });
      await read(t, id);
    };
    return { t, id, again, pages };
  }

  it('has its old price until the new one is stored', async () => {
    const { t, again } = await publicPage();
    const seen = watch(t);
    await again(price(120));
    await extractWaiting(t, { ask: tells('What a visit costs') });
    expect(await seen()).toEqual([[90], [120]]);
  });

  it('that cannot be read the next time: its extraction still takes the old price away', async () => {
    const { t, id, again, pages } = await publicPage();
    const seen = watch(t);
    await again(price(120));
    pages['/'] = status(500);
    await requestCrawl(t.db, t.actor(), { id, kind: 'public_page' });
    await read(t, id);
    await extractWaiting(t, { ask: tells('What a visit costs') });
    expect(await seen()).toEqual([[90], [120]]);
  });

  it('that is declined while it waits takes its facts with it, and the extraction stores none', async () => {
    const { t, id, again } = await publicPage();
    await again(price(120));
    const [row] = await rows<{ version: number }>(
      t,
      `select version from tenant.knowledge_sources where tenant_id = $1::uuid`,
    );
    await removePublicPage(t.db, t.actor(), { id, expectedVersion: Number(row?.version) });
    expect(await prices(t)).toEqual([]);
    await extractWaiting(t, { ask: tells() });
    expect(await prices(t)).toEqual([]);
  });
});

it('a page that did not lose a fact has no note, and one tenant’s end leaves the other’s alone', async () => {
  const [one, other] = [await priced(), await priced()];
  one.show(price(90), AREA);
  await one.ends();
  const found = await rows<{ unsaid: unknown }>(
    one.t,
    `select found -> 'unsaid' as unsaid from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`,
  );
  expect(found).toEqual([{ unsaid: null }]);
  expect(await prices(other.t)).toEqual([90]);
});
