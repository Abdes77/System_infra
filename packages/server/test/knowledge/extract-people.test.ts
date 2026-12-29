// A fact about a person that nobody needs for the business is not stored (TWS11S07b, Q45.1110):
// through the registered handler of `knowledge.extract` with a scripted model, each reason once,
// what the audit row and the log hold of it (counts, never a text), the good fact of the same answer,
// and an existing fact that stays. The rules themselves are tested in
// packages/knowledge/test/profile/people.test.ts. People and numbers are made up: the personal
// number has the serial 238 of the test numbers Skatteverket publishes, the telephone number is of
// the Swedish range kept for fiction.
import { createHash } from 'node:crypto';
import { commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  type ChangedPage,
  extractHooks,
  KNOWLEDGE_EXTRACT_JOB,
} from '../../src/knowledge/extract.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FILE_ID = newId();
const GOOD = 'Anna Berg founded the workshop in 1998.';
const REFUSED = {
  personal_number: ['other', 'The owner has the number 850317-2382.'],
  private_details: ['team', 'Call Anna Berg at home, 070-174 06 05.'],
  sensitive: ['team', 'Erik Lund was on sick leave last spring.'],
} as const;
const TEXT = [GOOD, ...Object.values(REFUSED).map(([, text]) => text)].join('\n');

const factOf = (category: string, title: string, text: string) => ({
  category,
  title,
  content: text,
  quote: text,
});
const good = factOf('team', 'Founder', GOOD);
const refused = Object.entries(REFUSED).map(([reason, [category, text]], i) =>
  factOf(category, `Fact ${i} ${reason}`, text),
);

function useModel(facts: readonly unknown[]): void {
  extractHooks.ask = async () => ({
    text: '',
    toolCalls: [{ id: 'call-1', name: 'record_facts', input: { facts } }],
    tokens: 50,
  });
  extractHooks.usage = async () => {};
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** The event of a page and its rows as the crawl leaves them. */
async function pageOf(t: KnowledgeTenant, over: Partial<ChangedPage> = {}): Promise<ChangedPage> {
  const sourceId = over.sourceId ?? newId();
  const url = `https://${sourceId}.example.com/about`;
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
       values ($1::uuid, $2::uuid, $3, $4, 'read', now(), $5) on conflict do nothing`,
      [tx.tenantId, sourceId, page.urlHash, url, page.contentHash],
    );
  });
  return page;
}

async function extract(t: KnowledgeTenant, page: ChangedPage): Promise<void> {
  const eventId = newId();
  const ctx: JobContext = {
    job: KNOWLEDGE_EXTRACT_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:extract-people-test-${eventId}` },
    event: {
      id: eventId,
      topic: 'knowledge.page.changed',
      payload: page as unknown as Json,
      createdAt: new Date(),
    },
    idempotencyKey: `${KNOWLEDGE_EXTRACT_JOB}:${eventId}`,
    commit: (change) => commitChange(t.db, change),
  };
  await jobByName(KNOWLEDGE_EXTRACT_JOB)?.handler(ctx);
}

const factsOf = (t: KnowledgeTenant) =>
  rows<Record<string, unknown>>(
    t,
    `select id::text, title, content, quote, version, archived_at, updated_at
       from tenant.knowledge_items where tenant_id = $1::uuid order by title`,
  );
const audits = (t: KnowledgeTenant) =>
  asMigrator<{ detail: Record<string, unknown> }>(
    t,
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'knowledge.item.extract' order by at, id`,
  );

/** What the run said on the console; the job writes one line for a page with refused facts. */
const lines: unknown[][] = [];

beforeAll(() => registerServerJobs());
afterEach(() => {
  extractHooks.ask = null;
  extractHooks.usage = null;
  lines.splice(0);
  vi.restoreAllMocks();
});
afterAll(() => closeJobsHarness());

const listen = () =>
  vi.spyOn(console, 'info').mockImplementation((...line: unknown[]) => {
    lines.push(line);
  });

describe('a fact about a person', () => {
  const website = refused.map((fact, i) => [Object.keys(REFUSED)[i] as string, fact, 'website']);
  it.each([
    ...website,
    ['team_elsewhere', good, 'public'],
    ['personal_number', refused[0], 'file'],
  ] as [string, typeof good, ChangedPage['origin']][])(
    'is refused as %s: no fact, one count, no text',
    async (reason, fact, origin) => {
      listen();
      const t = await knowledgeTenant('kp');
      useModel([fact]);
      const page = await pageOf(t, { origin, fileId: origin === 'file' ? FILE_ID : null });
      await extract(t, page);

      expect(await factsOf(t)).toEqual([]);
      const written = await audits(t);
      expect(written).toHaveLength(1);
      expect(written[0]?.detail).toMatchObject({ created: 0, dropped: 1, people: { [reason]: 1 } });
      expect(Object.keys(written[0]?.detail.people as object)).toEqual([reason]);
      expect(lines).toEqual([['knowledge.extract.people', { tenantId: t.tenantId, [reason]: 1 }]]);
      // Neither the audit row nor an event nor the log holds a word of the fact.
      const events = await asMigrator(
        t,
        `select payload from tenant.outbox where tenant_id = $1::uuid and topic like 'knowledge.%'`,
      );
      expect(JSON.stringify([written, events, lines])).not.toMatch(
        /Anna|Erik|Berg|Lund|850317|070-174|sick|Fact|Founder/,
      );
    },
  );

  it('leaves the good fact of the same answer, and counts beside what was dropped before', async () => {
    listen();
    const t = await knowledgeTenant('kp');
    const notOnPage = factOf('hours', 'Hours', 'Open from nine to five.');
    useModel([refused[0], good, notOnPage, refused[1], { ...refused[1], title: 'Again' }]);
    await extract(t, await pageOf(t));
    expect((await factsOf(t)).map((f) => f.content)).toEqual([GOOD]);
    const [audit] = await audits(t);
    expect(audit?.detail).toMatchObject({
      created: 1,
      dropped: 4,
      people: { personal_number: 1, private_details: 2 },
    });
  });

  it('writes no line and no reason when nothing was refused', async () => {
    listen();
    const t = await knowledgeTenant('kp');
    useModel([good]);
    await extract(t, await pageOf(t));
    expect((await audits(t))[0]?.detail).toMatchObject({ created: 1, dropped: 0, people: {} });
    expect(lines).toEqual([]);
  });

  it('does not touch a fact that is there, also of the same title and source', async () => {
    listen();
    const t = await knowledgeTenant('kp');
    const page = await pageOf(t);
    useModel([good]);
    await extract(t, page);
    // As an earlier reading stored it, before the rule.
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.knowledge_items set content = $2, quote = $2 where tenant_id = $1::uuid`,
        [tx.tenantId, REFUSED.sensitive[1]],
      ),
    );
    const old = await factsOf(t);
    expect(old).toMatchObject([{ content: REFUSED.sensitive[1], archived_at: null }]);
    useModel([{ ...refused[1], title: good.title }]);
    await extract(t, page);
    expect(await factsOf(t)).toEqual(old);
    expect((await audits(t))[1]?.detail).toMatchObject({ updated: 0, dropped: 1 });
  });
});
