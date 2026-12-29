// The extraction obeys the setting `ai.sends` (TWS5S07; Q45.505), through the registered handler of
// `knowledge.extract` with a scripted model. At `off` the website is read, no page goes to a
// model, nothing is counted, and the pages and the source say `ai_off`; back at `public` the next
// reading turns the pages into facts and clears the code. At `public` and `all` the request names
// no internal fact. The text of a website fact a person marked internal does not come back as a
// new public fact, and an internal note does not hide what the business says publicly.
import { createHash } from 'node:crypto';
import { commitChange, type Json, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  type ChangedPage,
  extractHooks,
  KNOWLEDGE_EXTRACT_JOB,
} from '../../src/knowledge/extract.ts';
import { AI_OFF } from '../../src/knowledge/extract-gate.ts';
import { archiveItem, createItem, updateItem } from '../../src/knowledge/items.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import { addSource, readSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { type FixtureSite, SITE_HOST, SITE_URL, startSite } from './site.ts';
import {
  asMigrator,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
  rows,
  seedFacts,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FILLER =
  'Summit Roofing has served the west side of the Denver metro area for decades. '.repeat(4);
const WARRANTY = 'All replacements carry a 10-year workmanship warranty.';
const INSPECTION = 'A roof inspection costs $149, credited against any repair.';
const TEXT: Record<string, string> = {
  '/': `${FILLER}\n${INSPECTION}`,
  '/services': `${FILLER}\n${WARRANTY}`,
};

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
  quote: WARRANTY,
  ...change,
});
const inspection: Proposed = {
  category: 'pricing',
  title: 'Inspection',
  content: 'A roof inspection costs $149.',
  quote: INSPECTION,
};
const ANSWERS: Record<string, Proposed[]> = { '/': [inspection], '/services': [warranty()] };

const usage: UsageItem[][] = [];
const asked: { path: string; request: string }[] = [];
const sites: FixtureSite[] = [];

/** A model that answers each page by its path; `during` runs while it is asked. */
function useModel(answers = ANSWERS, during: () => Promise<unknown> = async () => {}): void {
  extractHooks.ask = async (input: AskModelInput): Promise<ModelTurn> => {
    const request = JSON.stringify([input.system, input.messages]);
    const user = input.messages.find((m) => m.role === 'user');
    const url = /<page url="([^"]*)"/.exec(user?.role === 'user' ? user.content : '')?.[1] ?? '';
    const path = new URL(url).pathname;
    asked.push({ path, request });
    await during();
    return {
      text: '',
      toolCalls: [
        { id: `call-${asked.length}`, name: 'record_facts', input: { facts: answers[path] ?? [] } },
      ],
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

interface Site {
  sourceId: string;
  home: ChangedPage;
  services: ChangedPage;
}

/** A source and its two pages as the crawl leaves them, with the event payload of each page. */
async function seedSite(
  t: KnowledgeTenant,
  { sourceId = newId(), host = SITE_HOST }: { sourceId?: string; host?: string } = {},
): Promise<Site> {
  const page = (path: string): ChangedPage => {
    const url = `https://${host}${path}`;
    const text = TEXT[path] as string;
    return {
      sourceId,
      urlHash: sha256(url),
      contentHash: sha256(text),
      url,
      title: null,
      description: null,
      text,
    };
  };
  const site: Site = { sourceId, home: page('/'), services: page('/services') };
  await inChange(t.db, async (tx) => {
    await tx.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
       values ($1::uuid, $2::uuid, $3, $4, 'ready') on conflict do nothing`,
      [tx.tenantId, sourceId, `https://${host}/`, host],
    );
    for (const p of [site.home, site.services]) {
      await tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
           fetched_at, content_hash)
         values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5)
         on conflict (tenant_id, source_id, url_hash) do update
           set content_hash = excluded.content_hash, error_code = null`,
        [tx.tenantId, sourceId, p.urlHash, p.url, p.contentHash],
      );
    }
  });
  return site;
}

/** Runs the job's registered handler for one page event. */
async function extract(
  t: KnowledgeTenant,
  payload: ChangedPage | Json,
  signal: AbortSignal = new AbortController().signal,
): Promise<JobResult> {
  const job = jobByName(KNOWLEDGE_EXTRACT_JOB);
  if (job === undefined) throw new Error('knowledge.extract is not registered');
  const eventId = newId();
  const ctx: JobContext = {
    job: KNOWLEDGE_EXTRACT_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:extract-gate-test-${eventId}` },
    event: {
      id: eventId,
      topic: 'knowledge.page.changed',
      payload: payload as unknown as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${KNOWLEDGE_EXTRACT_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
  return job.handler(ctx);
}

async function pageRow(t: KnowledgeTenant, page: ChangedPage) {
  const [row] = await rows<{ content_hash: string | null; error_code: string | null }>(
    t,
    `select content_hash, error_code from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
    [page.sourceId, page.urlHash],
  );
  return row;
}

interface Fact extends Record<string, unknown> {
  id: string;
  version: number;
  category: string;
  title: string;
  source_id: string;
  audience: string;
}
const websiteFacts = (t: KnowledgeTenant) =>
  rows<Fact>(
    t,
    `select id::text, version, category, title, source_id::text, audience
       from tenant.knowledge_items
      where tenant_id = $1::uuid and origin = 'website' order by category, title`,
  );
const titlesOf = async (t: KnowledgeTenant) => (await websiteFacts(t)).map((f) => f.title);

/** The audit rows of the extraction, oldest first. */
const audits = (t: KnowledgeTenant) =>
  asMigrator<{ action: string; detail: Record<string, unknown> }>(
    t,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and action in ('knowledge.extract.mark', 'knowledge.item.extract')
      order by at, id`,
  );

beforeAll(() => registerServerJobs());

afterEach(async () => {
  setEgressForTests(null);
  extractHooks.ask = null;
  extractHooks.usage = null;
  extractHooks.runtime = null;
  usage.splice(0);
  asked.splice(0);
  for (const s of sites.splice(0)) await s.close();
});

afterAll(() => closeJobsHarness());

describe('knowledge.extract at the setting off', () => {
  it('asks no model, counts nothing and marks each page ai_off without its hash', async () => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    // One request a day: a counted run would use it up.
    const real = runtimeReader();
    extractHooks.runtime = {
      async get(tenantId: string) {
        const state = await real.get(tenantId);
        return state && { ...state, limits: { ...state.limits, aiRequests: 1 } };
      },
    };
    useModel();
    await setSends(t, 'off');
    await extract(t, site.home);
    await extract(t, site.services);
    expect(asked).toEqual([]);
    expect(usage).toEqual([]);
    expect(await websiteFacts(t)).toEqual([]);
    for (const page of [site.home, site.services]) {
      expect(await pageRow(t, page)).toEqual({ content_hash: null, error_code: 'ai_off' });
    }
    // Ids and codes only, never the text of the page.
    expect((await audits(t)).map((a) => [a.action, a.detail])).toEqual(
      [site.home, site.services].map((p) => [
        'knowledge.extract.mark',
        { urlHash: p.urlHash, code: 'ai_off' },
      ]),
    );

    // The day's one request is still there once the setting is back.
    await setSends(t, 'public');
    await seedSite(t, { sourceId: site.sourceId });
    await extract(t, site.services);
    expect(asked.map((a) => a.path)).toEqual(['/services']);
    expect(await pageRow(t, site.services)).toEqual({
      content_hash: site.services.contentHash,
      error_code: null,
    });
    expect(await titlesOf(t)).toEqual(['Workmanship warranty']);
  });

  it('ends quietly for a page read again, a page or source that is gone and a bad payload', async () => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    useModel();
    await setSends(t, 'off');
    await expect(
      extract(t, { ...site.home, contentHash: sha256('older text') }),
    ).resolves.toBeUndefined();
    await expect(extract(t, { ...site.home, urlHash: sha256('nowhere') })).resolves.toBeUndefined();
    await expect(extract(t, { ...site.home, sourceId: newId() })).resolves.toBeUndefined();
    await expect(extract(t, null)).resolves.toBeUndefined();
    expect(asked).toEqual([]);
    expect(await audits(t)).toEqual([]);
    expect(await pageRow(t, site.home)).toEqual({
      content_hash: site.home.contentHash,
      error_code: null,
    });
  });

  it('writes nothing in a run that was cut off', async () => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    useModel();
    await setSends(t, 'off');
    await expect(extract(t, site.home, AbortSignal.abort())).rejects.toThrow('cut off');
    expect(asked).toEqual([]);
    expect(await audits(t)).toEqual([]);
    expect(await pageRow(t, site.home)).toEqual({
      content_hash: site.home.contentHash,
      error_code: null,
    });
  });

  it("changes nothing for another tenant's pages", async () => {
    const off = await knowledgeTenant('kg');
    const on = await knowledgeTenant('kg');
    const offSite = await seedSite(off);
    const onSite = await seedSite(on);
    useModel();
    await setSends(off, 'off');
    await extract(off, offSite.services);
    await extract(on, onSite.services);
    expect(asked).toHaveLength(1);
    expect(usage.flat().every((u) => u.tenantId === on.tenantId)).toBe(true);
    expect(await titlesOf(off)).toEqual([]);
    expect(await titlesOf(on)).toEqual(['Workmanship warranty']);
    expect(await pageRow(on, onSite.services)).toEqual({
      content_hash: onSite.services.contentHash,
      error_code: null,
    });
  });

  it('counts from the next page on when it is set while a run is under way', async () => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    useModel(ANSWERS, () => setSends(t, 'off'));
    await extract(t, site.home);
    await extract(t, site.services);
    expect(asked.map((a) => a.path)).toEqual(['/']);
    expect(await titlesOf(t)).toEqual(['Inspection']);
    expect(await pageRow(t, site.home)).toEqual({
      content_hash: site.home.contentHash,
      error_code: null,
    });
    expect(await pageRow(t, site.services)).toEqual({ content_hash: null, error_code: AI_OFF });
  });
});

describe('the source says it', () => {
  it('reads the website at off with ai_off on the source; back at public the next reading makes facts and clears it', async () => {
    const t = await knowledgeTenant('kg');
    const site = await startSite({
      handler: (_host, path) => {
        const text = TEXT[path];
        if (text === undefined) return { status: 404 };
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: `<html><body><p>${text}</p><a href="/services">Services</a></body></html>`,
        };
      },
    });
    sites.push(site);
    setEgressForTests(site.gate);
    useModel();
    const pages = () =>
      rows<{ content_hash: string | null; error_code: string | null }>(
        t,
        `select content_hash, error_code from tenant.knowledge_crawl_pages
          where tenant_id = $1::uuid`,
      );

    await setSends(t, 'off');
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === KNOWLEDGE_EXTRACT_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    expect(site.pageRequests()).toHaveLength(2);
    expect(asked).toEqual([]);
    expect(usage).toEqual([]);
    expect(await readSource(t.db, source.id)).toMatchObject({
      status: 'ready',
      lastErrorCode: 'ai_off',
      pagesFound: 2,
    });
    expect(await pages()).toEqual([
      { content_hash: null, error_code: 'ai_off' },
      { content_hash: null, error_code: 'ai_off' },
    ]);

    await setSends(t, 'public');
    await requestCrawl(t.db, t.actor(), { id: source.id });
    await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(asked.map((a) => a.path).sort()).toEqual(['/', '/services']);
    expect(await titlesOf(t)).toEqual(['Inspection', 'Workmanship warranty']);
    expect(await readSource(t.db, source.id)).toMatchObject({
      status: 'ready',
      lastErrorCode: null,
    });
    expect((await pages()).every((p) => p.content_hash !== null && p.error_code === null)).toBe(
      true,
    );
  }, 60_000);

  it('keeps the own code of a failed reading', async () => {
    const t = await knowledgeTenant('kg');
    const site = await startSite({ robotsStatus: 503 });
    sites.push(site);
    setEgressForTests(site.gate);
    await setSends(t, 'off');
    const source = await addSource(t.db, t.actor(), { url: SITE_URL });
    await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(await readSource(t.db, source.id)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'robots_unavailable',
    });
  }, 60_000);
});

describe('what the request holds', () => {
  it.each(['public', 'all'] as const)('names no internal fact at %s', async (sends) => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    await seedFacts(t, [
      { origin: 'manual', category: 'hours', title: 'Open on weekdays', content: 'Seven to five.' },
      {
        origin: 'manual',
        category: 'pricing',
        title: 'MARKED-INTERNAL-TITLE',
        content: 'MARKED-INTERNAL-CONTENT',
        audience: 'internal',
      },
    ]);
    useModel();
    await setSends(t, sends);
    await extract(t, site.services);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.request).toContain('hours: Open on weekdays');
    expect(asked[0]?.request).not.toContain('MARKED-INTERNAL');
    expect(await titlesOf(t)).toEqual(['Workmanship warranty']);
  });
});

describe('what is stored beside internal facts', () => {
  const again = warranty({
    category: 'policies',
    title: 'Ten years of cover',
    content: 'We stand behind our replacements for ten years.',
    // The same words, written another way.
    quote: 'all replacements carry a 10-year WORKMANSHIP warranty',
  });

  it.each([
    ['active', false],
    ['archived', true],
  ])('does not store the quote of an internal fact again (%s)', async (_name, archived) => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    useModel();
    await extract(t, site.services);
    const [fact] = (await websiteFacts(t)) as [Fact];
    const internal = await updateItem(t.db, t.actor(), {
      id: fact.id,
      expectedVersion: fact.version,
      audience: 'internal',
    });
    if (archived) {
      await archiveItem(t.db, t.actor(), {
        id: fact.id,
        expectedVersion: internal.version,
        archived: true,
      });
    }

    useModel({ '/services': [again] });
    await extract(t, site.services);
    expect(asked).toHaveLength(2);
    expect((await websiteFacts(t)).map((f) => [f.id, f.audience])).toEqual([[fact.id, 'internal']]);
    expect((await audits(t)).at(-1)?.detail).toMatchObject({ created: 0, kept: 1 });

    // The same quote on the page of another source is that source's own statement.
    const other = await seedSite(t, { host: 'other.example.com' });
    await extract(t, other.services);
    const stored = (await websiteFacts(t)).filter((f) => f.source_id === other.sourceId);
    expect(stored.map((f) => [f.title, f.audience])).toEqual([['Ten years of cover', 'public']]);
  });

  it('still stores the other fact of the page', async () => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    useModel();
    await extract(t, site.services);
    const [fact] = (await websiteFacts(t)) as [Fact];
    await updateItem(t.db, t.actor(), {
      id: fact.id,
      expectedVersion: fact.version,
      audience: 'internal',
    });
    const served = warranty({
      category: 'service_area',
      title: 'West side of Denver',
      content: 'Serving the west side of Denver for decades.',
      quote: 'Summit Roofing has served the west side of the Denver metro area for decades.',
    });
    useModel({ '/services': [again, served] });
    await extract(t, site.services);
    expect(
      (await websiteFacts(t)).filter((f) => f.audience === 'public').map((f) => f.title),
    ).toEqual([served.title]);
    expect((await audits(t)).at(-1)?.detail).toMatchObject({ created: 1, kept: 1 });
  });

  it.each([
    ['internal', ['Workmanship warranty']],
    ['public', []],
  ] as const)('a manual %s fact with the title of a proposed one', async (audience, stored) => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    await createItem(t.db, t.actor(), {
      category: 'warranties',
      title: 'Workmanship warranty',
      content: 'We say yes to claims up to twelve years.',
      audience,
    });
    useModel();
    await extract(t, site.services);
    expect(await titlesOf(t)).toEqual(stored);
  });

  it('does not store the content of an internal fact a second time', async () => {
    const t = await knowledgeTenant('kg');
    const site = await seedSite(t);
    await createItem(t.db, t.actor(), {
      category: 'other',
      title: 'A note',
      content: warranty().content,
      audience: 'internal',
    });
    useModel();
    await extract(t, site.services);
    expect(await titlesOf(t)).toEqual([]);
  });
});
