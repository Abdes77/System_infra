// Facts of other origins than the own website (TWS11S05a; Q45.1112), through the registered handler
// of `knowledge.extract` with a scripted model: what an event may say of its source, what a public
// page and a file store, which origin outranks which, the limit per origin, internal text and the
// setting `ai.sends`, an audience that is never widened, and an archived fact that comes back.
import { createHash } from 'node:crypto';
import { commitChange, type Json, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  type ChangedPage,
  changedPageOf,
  EXTRACT_AI_OFF,
  extractHooks,
  KNOWLEDGE_EXTRACT_JOB,
  MAX_PUBLIC_FACTS,
  MAX_WEBSITE_FACTS,
} from '../../src/knowledge/extract.ts';
import { AI_OFF } from '../../src/knowledge/extract-gate.ts';
import { MAX_ACTIVE_ITEMS, updateItem } from '../../src/knowledge/items.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import {
  asMigrator,
  eventsOf,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  rows,
  type SeedFact,
  seedFacts,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FILLER = 'Summit Roofing has served the west side of Denver for decades. '.repeat(4);
const QUOTE = 'All replacements carry a 10-year workmanship warranty.';
const QUOTE_2 = 'Our workmanship is covered for ten years after the last nail.';
const TEXT = `${FILLER}\n${QUOTE}\n${QUOTE_2}\nWe answer the phone from eight to five.`;
const FILE_ID = newId();

interface Proposed {
  category: string;
  title: string;
  content: string;
  quote: string;
}
const warranty = (change: Partial<Proposed> = {}): Proposed => ({
  category: 'warranties',
  title: 'Workmanship warranty',
  content: 'Replacements carry a 10-year workmanship warranty.',
  quote: QUOTE,
  ...change,
});
const hours: Proposed = {
  category: 'hours',
  title: 'Phone hours',
  content: 'The phone is answered from eight to five.',
  quote: 'We answer the phone from eight to five.',
};

const usage: UsageItem[][] = [];
const asked: string[] = [];

/** A model that proposes these facts for every page; it records what it was asked. */
function useModel(...facts: Proposed[]): void {
  extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
    asked.push(JSON.stringify([input.system, input.messages]));
    return {
      text: '',
      toolCalls: [{ id: `call-${asked.length}`, name: 'record_facts', input: { facts } }],
      tokens: 50,
    };
  };
  extractHooks.usage = async (batch) => {
    usage.push(batch);
  };
}

/** The setting as `settings.module.set` stores it. */
const setSends = (t: KnowledgeTenant, value: AiSends) =>
  inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.module_settings (tenant_id, module, key, value)
       values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)
       on conflict (tenant_id, module, key) do update set value = excluded.value, cleared_at = null`,
      [tx.tenantId, JSON.stringify(value)],
    ),
  );

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * The event of a page and its row as the crawl leaves it. `over` names the source; a page of the
 * same `sourceId` and path is the same page, read again.
 */
async function pageOf(
  t: KnowledgeTenant,
  over: Partial<ChangedPage>,
  path = '/about',
): Promise<ChangedPage> {
  const sourceId = over.sourceId ?? newId();
  const url = `https://${sourceId}.example.com${path}`;
  const page: ChangedPage = {
    sourceId,
    urlHash: sha256(url),
    contentHash: sha256(TEXT),
    url,
    title: null,
    description: null,
    text: TEXT,
    origin: 'website',
    audience: 'public',
    fileId: null,
    page: null,
    ...over,
  };
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status)
       values ($1::uuid, $2::uuid, $3, $4, $5, 'ready') on conflict do nothing`,
      [
        tx.tenantId,
        sourceId,
        page.origin === 'website' ? 'website' : 'public_page',
        url,
        new URL(url).host,
      ],
    );
    await tx.query(
      `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
         fetched_at, content_hash)
       values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5)
       on conflict (tenant_id, source_id, url_hash) do update
         set content_hash = excluded.content_hash, error_code = null`,
      [tx.tenantId, sourceId, page.urlHash, url, page.contentHash],
    );
  });
  return page;
}

/** Runs the job's registered handler for one page event. */
async function extract(t: KnowledgeTenant, payload: unknown): Promise<JobResult> {
  const job = jobByName(KNOWLEDGE_EXTRACT_JOB);
  if (job === undefined) throw new Error('knowledge.extract is not registered');
  const eventId = newId();
  const ctx: JobContext = {
    job: KNOWLEDGE_EXTRACT_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:extract-origin-test-${eventId}` },
    event: {
      id: eventId,
      topic: 'knowledge.page.changed',
      payload: payload as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${KNOWLEDGE_EXTRACT_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
  return job.handler(ctx);
}

interface Fact extends Record<string, unknown> {
  id: string;
  title: string;
  content: string;
  origin: string;
  audience: string;
  file_id: string | null;
  file_page: number | null;
  key: string;
  archived: boolean;
  edited_by: string | null;
  version: number;
  /** Taken within the last minute. */
  fresh: boolean | null;
}
/** The facts of one source, by title. */
const factsOf = (t: KnowledgeTenant, sourceId: string) =>
  rows<Fact>(
    t,
    `select id::text, title, content, origin, audience, file_id::text, file_page, key,
            archived_at is not null as archived, edited_by::text, version,
            taken_at between now() - interval '1 minute' and now() as fresh
       from tenant.knowledge_items
      where tenant_id = $1::uuid and source_id = $2::uuid order by title`,
    [sourceId],
  );
async function factOf(t: KnowledgeTenant, sourceId: string): Promise<Fact> {
  const facts = await factsOf(t, sourceId);
  expect(facts).toHaveLength(1);
  return facts[0] as Fact;
}

/** Archives a fact as the reading does when its source no longer says it: nobody edited it. */
const goneFromSource = (t: KnowledgeTenant, id: string) =>
  inChange(t.db, (tx) =>
    tx.query(
      `update tenant.knowledge_items
          set archived_at = now(), taken_at = now() - interval '40 days', version = version + 1
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );

/** The counts of the last extraction. */
async function lastCounts(t: KnowledgeTenant) {
  const [audit] = await asMigrator<{ detail: Record<string, number> }>(
    t,
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'knowledge.item.extract'
      order by at desc, id desc limit 1`,
  );
  return audit?.detail;
}

/** `n` active facts of one origin, with texts of their own. */
const seedMany = (t: KnowledgeTenant, origin: string, n: number) =>
  seedFacts(
    t,
    Array.from({ length: n }, (_, i) => ({
      origin: origin as SeedFact['origin'],
      category: 'faq' as const,
      title: `${origin} question ${i}`,
      content: `${origin} answer number ${i}.`,
    })),
  );

beforeAll(() => registerServerJobs());

afterEach(() => {
  extractHooks.ask = null;
  extractHooks.usage = null;
  usage.splice(0);
  asked.splice(0);
});

afterAll(() => closeJobsHarness());

describe('what an event says of its source', () => {
  /** An event as the app before this step wrote it. */
  const old = {
    sourceId: newId(),
    urlHash: sha256('url'),
    contentHash: sha256('text'),
    url: 'https://example.com/',
    title: null,
    description: null,
    text: 'text',
  };
  const website = { origin: 'website', audience: 'public', fileId: null, page: null };

  it('reads an event of an older build as a page of the public website', async () => {
    expect(changedPageOf(old)).toEqual({ ...old, ...website });

    const t = await knowledgeTenant('ko');
    const { origin, audience, fileId, page, ...before } = await pageOf(t, {});
    expect({ origin, audience, fileId, page }).toEqual(website);
    useModel(warranty());
    await extract(t, before);
    expect(await factOf(t, before.sourceId)).toMatchObject({
      origin: 'website',
      audience: 'public',
      file_id: null,
      file_page: null,
      fresh: true,
    });
  });

  it.each([
    ['a public page', { origin: 'public', audience: 'public', fileId: null, page: null }],
    ['a file', { origin: 'file', audience: 'public', fileId: FILE_ID, page: 1 }],
    ['an internal file', { origin: 'file', audience: 'internal', fileId: FILE_ID, page: 7 }],
    ['a file without pages', { origin: 'file', audience: 'internal', fileId: FILE_ID, page: null }],
  ])('takes %s', (_name, source) => {
    expect(changedPageOf({ ...old, ...source })).toEqual({ ...old, ...source });
  });

  it('takes the id of a file in lower case, as the database gives it back', () => {
    const page = changedPageOf({ ...old, origin: 'file', fileId: FILE_ID.toUpperCase() });
    expect(page?.fileId).toBe(FILE_ID);
    // It names no audience: a file that does not say who may know it is internal (TWS11S05d).
    expect(page?.audience).toBe('internal');
  });

  const file = { origin: 'file', audience: 'internal', fileId: FILE_ID, page: 1 };
  const refused: [string, Record<string, Json>][] = [
    ['an unknown origin', { origin: 'manual' }],
    ['an origin that is null', { origin: null }],
    ['an unknown audience', { ...file, audience: 'members' }],
    ['an audience that is null', { ...file, audience: null }],
    ['an internal website', { origin: 'website', audience: 'internal' }],
    ['an internal page without an origin', { audience: 'internal' }],
    ['an internal public page', { origin: 'public', audience: 'internal' }],
    ['a file without its id', { ...file, fileId: null }],
    ['a file whose id is no id', { ...file, fileId: 'price-list.pdf' }],
    ['a file whose id is a number', { ...file, fileId: 7 }],
    ['a website with a file', { origin: 'website', fileId: FILE_ID }],
    ['a public page with a file', { origin: 'public', fileId: FILE_ID }],
    ['a page number without an origin', { page: 1 }],
    ['a public page with a page number', { origin: 'public', page: 1 }],
    ['page 0', { ...file, page: 0 }],
    ['half a page', { ...file, page: 1.5 }],
    ['a page beyond the column', { ...file, page: 2 ** 31 }],
    ['a page that is text', { ...file, page: '1' }],
  ];
  it.each(refused)('refuses %s', (_name, source) => {
    expect(changedPageOf({ ...old, ...source })).toBeNull();
  });

  it('asks no model and writes nothing for a refused event', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, {});
    useModel(warranty());
    await setSends(t, 'all');
    await extract(t, { ...page, audience: 'internal' });
    await extract(t, { ...page, fileId: FILE_ID });
    expect(asked).toEqual([]);
    expect(usage).toEqual([]);
    expect(await factsOf(t, page.sourceId)).toEqual([]);
  });
});

describe('a public page', () => {
  it('stores public facts of origin public, taken now', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty());
    await extract(t, page);
    expect(await factOf(t, page.sourceId)).toMatchObject({
      title: 'Workmanship warranty',
      origin: 'public',
      audience: 'public',
      file_id: null,
      file_page: null,
      key: 'website:warranties:workmanship-warranty',
      fresh: true,
    });
  });

  it('fills up to MAX_PUBLIC_FACTS, whatever the website holds', async () => {
    const t = await knowledgeTenant('ko');
    expect(MAX_PUBLIC_FACTS).toBe(40);
    await seedMany(t, 'public', MAX_PUBLIC_FACTS - 1);
    await seedMany(t, 'website', MAX_WEBSITE_FACTS);
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty(), hours);
    await extract(t, page);
    expect((await factsOf(t, page.sourceId)).map((f) => f.title)).toEqual(['Workmanship warranty']);
    expect(await lastCounts(t)).toMatchObject({ created: 1, overLimit: 1 });

    // The website is full by its own count, not by the public pages'.
    const site = await pageOf(t, { origin: 'website' });
    await extract(t, site);
    expect(await factsOf(t, site.sourceId)).toEqual([]);
  });

  it('leaves the website its own room when the public pages are full', async () => {
    const t = await knowledgeTenant('ko');
    await seedMany(t, 'public', MAX_PUBLIC_FACTS);
    const site = await pageOf(t, { origin: 'website' });
    useModel(warranty());
    await extract(t, site);
    expect((await factOf(t, site.sourceId)).origin).toBe('website');
  });
});

describe('which origin outranks which', () => {
  const people = ['answer', 'import', 'manual'];
  it.each([
    ['website', people],
    ['public', [...people, 'website']],
    ['file', people],
  ] as const)('a fact of a %s page gives way to %j', async (origin, winners) => {
    const t = await knowledgeTenant('ko');
    const kept: string[] = [];
    // One category each, so that every origin meets the page's fact of the same title once.
    const meets = {
      manual: 'services',
      import: 'financing',
      answer: 'team',
      website: 'brands',
      public: 'policies',
      file: 'other',
    } as const;
    for (const [other, category] of Object.entries(meets)) {
      await seedFacts(t, [
        {
          origin: other as SeedFact['origin'],
          category: category as SeedFact['category'],
          title: 'Workmanship warranty',
          content: `What the ${other} says.`,
        },
      ]);
      const page = await pageOf(t, {
        origin,
        fileId: origin === 'file' ? FILE_ID : null,
      });
      useModel(warranty({ category, content: `A 10-year warranty, beside the ${other}.` }));
      await extract(t, page);
      if ((await factsOf(t, page.sourceId)).length === 0) kept.push(other);
    }
    expect(kept.sort()).toEqual([...winners].sort());
  });

  it('stores what the website says beside an older public fact of the same title', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty());
    await extract(t, page);
    const site = await pageOf(t, { origin: 'website' });
    useModel(warranty({ content: 'Ten years on workmanship.' }));
    await extract(t, site);
    expect((await factOf(t, site.sourceId)).origin).toBe('website');
    expect((await factOf(t, page.sourceId)).content).toBe(warranty().content);
    // Read again, the public page now gives way and its fact stays as it is.
    useModel(warranty({ content: 'A warranty of ten years.' }));
    await extract(t, page);
    expect((await factOf(t, page.sourceId)).content).toBe(warranty().content);
  });
});

describe('a file', () => {
  it('stores its facts with file, page and audience', async () => {
    const t = await knowledgeTenant('ko');
    await setSends(t, 'all');
    const page = await pageOf(t, {
      origin: 'file',
      audience: 'internal',
      fileId: FILE_ID,
      page: 3,
    });
    useModel(warranty(), hours);
    await extract(t, page);
    const facts = await factsOf(t, page.sourceId);
    expect(facts.map((f) => f.title)).toEqual(['Phone hours', 'Workmanship warranty']);
    for (const fact of facts) {
      expect(fact).toMatchObject({
        origin: 'file',
        audience: 'internal',
        file_id: FILE_ID,
        file_page: 3,
        fresh: true,
      });
    }

    // The same words on another page of the file: the fact follows.
    await extract(t, { ...page, page: 4 });
    expect((await factsOf(t, page.sourceId)).map((f) => f.file_page)).toEqual([4, 4]);
    // And nothing changes when it is read once more: its quotes are its own, not a person's.
    await extract(t, { ...page, page: 4 });
    expect(await lastCounts(t)).toMatchObject({ unchanged: 2, updated: 0, kept: 0 });
  });

  it('has no limit of its own but MAX_ACTIVE_ITEMS', async () => {
    const t = await knowledgeTenant('ko');
    await seedMany(t, 'file', MAX_ACTIVE_ITEMS - 1);
    const page = await pageOf(t, { origin: 'file', fileId: FILE_ID });
    useModel(warranty(), hours);
    await extract(t, page);
    expect(await lastCounts(t)).toMatchObject({ created: 1, overLimit: 1 });
  });
});

describe('internal text and the model', () => {
  it('has the code of the gate', () => {
    expect(EXTRACT_AI_OFF).toBe(AI_OFF);
  });

  it.each(['off', 'public', 'default'] as const)('never leaves at %s', async (sends) => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'file', audience: 'internal', fileId: FILE_ID });
    if (sends !== 'default') await setSends(t, sends);
    useModel(warranty());
    await extract(t, page);
    expect(asked).toEqual([]);
    expect(usage).toEqual([]);
    expect(await factsOf(t, page.sourceId)).toEqual([]);
    expect(
      await rows(
        t,
        `select content_hash, error_code from tenant.knowledge_crawl_pages
          where tenant_id = $1::uuid`,
      ),
    ).toEqual([{ content_hash: null, error_code: 'ai_off' }]);
  });

  it('leaves at all, while a public file leaves at public too', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'file', audience: 'internal', fileId: FILE_ID });
    await setSends(t, 'all');
    useModel(warranty());
    await extract(t, page);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(QUOTE);

    const other = await knowledgeTenant('ko');
    await setSends(other, 'public');
    await extract(other, await pageOf(other, { origin: 'file', fileId: FILE_ID }));
    expect(asked).toHaveLength(2);
  });

  it('ends quietly when the page or its source is gone', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'file', audience: 'internal', fileId: FILE_ID });
    useModel(warranty());
    await expect(extract(t, { ...page, urlHash: sha256('gone') })).resolves.toBeUndefined();
    await expect(extract(t, { ...page, sourceId: newId() })).resolves.toBeUndefined();
    await expect(
      extract(t, { ...page, contentHash: sha256('older text') }),
    ).resolves.toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe('the audience of a fact that exists', () => {
  const changed = warranty({ content: 'Ten years on workmanship.', quote: QUOTE_2 });

  it('stays internal after an update from a public page of the source', async () => {
    const t = await knowledgeTenant('ko');
    await setSends(t, 'all');
    const page = await pageOf(t, { origin: 'file', audience: 'internal', fileId: FILE_ID });
    useModel(warranty());
    await extract(t, page);
    useModel(changed);
    await extract(t, { ...page, audience: 'public' });
    expect(await factOf(t, page.sourceId)).toMatchObject({
      content: changed.content,
      audience: 'internal',
      version: 2,
    });
  });

  // As a tenant restore leaves it: internal, and no `edited_by` that would protect it.
  it.each(['website', 'public'] as const)(
    'is left as it is by a page of the %s that says the same in other words',
    async (origin) => {
      const t = await knowledgeTenant('ko');
      const page = await pageOf(t, { origin });
      useModel(warranty());
      await extract(t, page);
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.knowledge_items set audience = 'internal' where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
      const before = await factOf(t, page.sourceId);
      useModel(changed);
      await extract(t, page);
      expect(await factOf(t, page.sourceId)).toEqual(before);
      expect(await lastCounts(t)).toMatchObject({ created: 0, updated: 0, kept: 1 });
    },
  );

  it.each([
    // Narrowed only; narrowed before the model is asked, then stored in other words (TWS11S05d).
    ['the same words', warranty(), 2],
    ['other words', changed, 3],
  ])('becomes internal when its source is internal now (%s)', async (_name, second, version) => {
    const t = await knowledgeTenant('ko');
    await setSends(t, 'all');
    const page = await pageOf(t, { origin: 'file', fileId: FILE_ID });
    useModel(warranty());
    await extract(t, page);
    expect((await factOf(t, page.sourceId)).audience).toBe('public');
    useModel(second);
    await extract(t, { ...page, audience: 'internal' });
    expect(await factOf(t, page.sourceId)).toMatchObject({
      content: second.content,
      audience: 'internal',
      version,
    });
  });

  it('does not come back as public under another key from a public page of the source', async () => {
    const t = await knowledgeTenant('ko');
    await setSends(t, 'all');
    const page = await pageOf(t, { origin: 'file', audience: 'internal', fileId: FILE_ID });
    useModel(warranty());
    await extract(t, page);
    useModel(warranty({ category: 'policies', title: 'Cover', content: 'Ten years of cover.' }));
    await extract(t, { ...page, audience: 'public' });
    expect(await factOf(t, page.sourceId)).toMatchObject({ audience: 'internal', version: 1 });
    expect(await lastCounts(t)).toMatchObject({ created: 0, kept: 1 });
  });

  it('stays what a person made it, in whichever order the events come', async () => {
    const t = await knowledgeTenant('ko');
    await setSends(t, 'all');
    const page = await pageOf(t, { origin: 'file', audience: 'internal', fileId: FILE_ID });
    useModel(warranty());
    await extract(t, page);
    const fact = await factOf(t, page.sourceId);
    await updateItem(t.db, t.actor(), {
      id: fact.id,
      expectedVersion: fact.version,
      content: 'What the owner wrote.',
    });
    useModel(changed);
    await extract(t, { ...page, audience: 'public' });
    await extract(t, page);
    expect(await factOf(t, page.sourceId)).toMatchObject({
      content: 'What the owner wrote.',
      audience: 'internal',
      edited_by: t.userId,
      version: 2,
    });
  });
});

describe('a fact its source says again', () => {
  it.each([
    ['word for word', warranty()],
    ['in other words', warranty({ content: 'Ten years on workmanship.', quote: QUOTE_2 })],
  ])('is active again, %s', async (_name, second) => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty());
    await extract(t, page);
    const { id } = await factOf(t, page.sourceId);
    await goneFromSource(t, id);
    useModel(second);
    await extract(t, page);
    expect(await factOf(t, page.sourceId)).toMatchObject({
      id,
      content: second.content,
      archived: false,
      fresh: true,
      version: 3,
    });
    expect(await lastCounts(t)).toMatchObject({ updated: 1, unchanged: 0, created: 0 });
    expect(await eventsOf(t, id)).toHaveLength(2);
  });

  it('counts against the limit of its origin like a new one', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty());
    await extract(t, page);
    await goneFromSource(t, (await factOf(t, page.sourceId)).id);
    const [first] = await seedMany(t, 'public', MAX_PUBLIC_FACTS);
    await extract(t, page);
    expect((await factOf(t, page.sourceId)).archived).toBe(true);
    expect(await lastCounts(t)).toMatchObject({ updated: 0, overLimit: 1 });

    // One place free: the fact that comes back takes it, and the next new one finds none.
    await goneFromSource(t, first as string);
    useModel(warranty(), hours);
    await extract(t, page);
    expect((await factOf(t, page.sourceId)).archived).toBe(false);
    expect(await lastCounts(t)).toMatchObject({ updated: 1, created: 0, overLimit: 1 });
  });

  it('counts against MAX_ACTIVE_ITEMS too, and its text is not stored twice', async () => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty());
    await extract(t, page);
    await goneFromSource(t, (await factOf(t, page.sourceId)).id);
    const [first] = await seedMany(t, 'manual', MAX_ACTIVE_ITEMS);
    await extract(t, page);
    expect((await factOf(t, page.sourceId)).archived).toBe(true);
    expect(await lastCounts(t)).toMatchObject({ overLimit: 1 });

    await goneFromSource(t, first as string);
    // The same content under another title, after the fact that came back.
    useModel(warranty(), warranty({ title: 'Cover', quote: QUOTE_2 }));
    await extract(t, page);
    expect((await factOf(t, page.sourceId)).archived).toBe(false);
    expect(await lastCounts(t)).toMatchObject({ updated: 1, kept: 1, overLimit: 0 });
  });
});

describe('F-34 on a public page', () => {
  it.each([
    ['edit', `content = 'What the owner wrote.'`],
    ['archive', 'archived_at = now()'],
  ])('keeps a person’s %s that lands while the store runs', async (name, set) => {
    const t = await knowledgeTenant('ko');
    const page = await pageOf(t, { origin: 'public' });
    useModel(warranty());
    await extract(t, page);
    const fact = await factOf(t, page.sourceId);
    useModel(warranty({ content: 'Ten years on workmanship.', quote: QUOTE_2 }));

    // The person's change is held open until the store's update of the same row waits for it.
    let run: Promise<JobResult> | undefined;
    await inChange(t.db, async (tx) => {
      await tx.query(
        `update tenant.knowledge_items set ${set}, edited_by = $3::uuid, version = version + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, fact.id, t.userId],
      );
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      run = extract(t, page);
      await waitUntilBlocking(Number(me?.pid));
    });
    await run;

    expect(await factOf(t, page.sourceId)).toMatchObject({
      content: name === 'edit' ? 'What the owner wrote.' : fact.content,
      archived: name === 'archive',
      edited_by: t.userId,
      version: fact.version + 1,
    });
    expect(await lastCounts(t)).toMatchObject({ updated: 0, kept: 1 });
  });
});

/** Waits until another session waits for a lock the session `pid` holds (at most 10 s). */
async function waitUntilBlocking(pid: number): Promise<void> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const [row] = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select count(*)::int as n from pg_locks
          where not granted and $1::int = any(pg_blocking_pids(pid))`,
        [pid],
      ),
    );
    if (Number((row as { n?: number } | undefined)?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('no session waited for the held transaction');
}
