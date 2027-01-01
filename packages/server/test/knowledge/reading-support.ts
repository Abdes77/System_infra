// Support of the tests that read a website again (TWS11S09): a small site whose pages a test changes
// between two readings, the job `knowledge.crawl` called directly, and facts as the extraction leaves
// them. Every host of the site stands on one local server behind the real gate (./site.ts).
import { commitChange, OUTBOX_SOURCE, recordEventDone } from '@erp/db';
import { newId } from '@erp/db/id';
import type { TestReply } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import { type CrawlJobOptions, runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { extractHooks, runKnowledgeExtract } from '../../src/knowledge/extract.ts';
import { addSource, requestCrawl } from '../../src/knowledge/sources.ts';
import { grantFeatures } from '../inbox/support.ts';
import { type FixtureSite, SITE_HOST, SITE_URL, startSite } from './site.ts';
import { asMigrator, inChange, type KnowledgeTenant, knowledgeTenant, rows } from './support.ts';

export const PROFILE = 'knowledge.profile';
export const at = (path: string) => `https://${SITE_HOST}${path}`;

/** A page of these paragraphs that links to `links`. */
export const page = (paragraphs: readonly string[], links: readonly string[] = [], head = '') => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html lang="en"><head><title>Example Roofing</title>${head}</head><body>${paragraphs
    .map((text) => `<p>${text}</p>`)
    .join('')}${links.map((href) => `<a href="${href}">more</a>`).join(' ')}</body></html>`,
});
export const status = (code: number, location?: string): TestReply => ({
  status: code,
  ...(location === undefined ? {} : { headers: { location } }),
});

export type Pages = Record<string, TestReply | (() => TestReply | Promise<TestReply>)>;
const sites: FixtureSite[] = [];

/** Serves `pages`, which the test may change; a path that is not there answers 404. */
export async function serve(pages: Pages): Promise<FixtureSite> {
  const site = await startSite({
    handler: (_host, path) => {
      const reply = Object.hasOwn(pages, path) ? pages[path] : undefined;
      if (reply === undefined) return { status: 404 };
      return typeof reply === 'function' ? reply() : reply;
    },
  });
  sites.push(site);
  setEgressForTests(site.gate);
  return site;
}
export async function closeSites(): Promise<void> {
  setEgressForTests(null);
  for (const site of sites.splice(0)) await site.close();
}

export async function readingTenant(
  features: readonly string[] = [PROFILE],
): Promise<KnowledgeTenant> {
  const t = await knowledgeTenant('krd');
  if (features.length > 0) await grantFeatures(t.tenantId, features);
  return t;
}

/** The tenant's website, confirmed and queued. */
export async function website(t: KnowledgeTenant, url = SITE_URL): Promise<string> {
  const { id } = await addSource(t.db, t.actor(), { url, own: true, mustConfirm: true });
  return id;
}

export function jobContext(
  t: KnowledgeTenant,
  job: string,
  payload: { sourceId: string } | null,
  lastAttempt = false,
): JobContext {
  const id = newId();
  return {
    job,
    tenantId: t.tenantId,
    attempt: lastAttempt ? 5 : 1,
    lastAttempt,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:reading-${id}` },
    ...(payload === null
      ? {}
      : { event: { id, topic: `job.${job}`, payload, createdAt: new Date() } }),
    idempotencyKey: `${job}:${id}`,
    commit: (change) => commitChange(t.db, change),
  };
}

/** One slice of the reading. */
export const slice = (
  t: KnowledgeTenant,
  sourceId: string,
  options: CrawlJobOptions = {},
  lastAttempt = false,
) => runKnowledgeCrawl(jobContext(t, 'knowledge.crawl', { sourceId }, lastAttempt), options);

/** Reads the source to the end of its run. */
export async function read(
  t: KnowledgeTenant,
  sourceId: string,
  options: CrawlJobOptions = {},
): Promise<void> {
  for (let n = 0; n < 40; n += 1) {
    if ((await slice(t, sourceId, options)) === undefined) return;
  }
  throw new Error('the reading did not end in 40 slices');
}

/** A model that finds nothing on any page. */
const findsNothing = async (_input: AskModelInput): Promise<ModelTurn> => ({
  text: '',
  toolCalls: [{ id: 'call-1', name: 'record_facts', input: { facts: [] } }],
  tokens: 0,
});

/**
 * Runs the extraction of every page that waits for one, as the worker does: the event is recorded done
 * in the change that stores. The model finds nothing unless a test gives it an answer (`ask`); `path`:
 * only that page's.
 */
export async function extractWaiting(
  t: KnowledgeTenant,
  { ask = findsNothing, path }: { ask?: typeof findsNothing; path?: string } = {},
): Promise<void> {
  const before = { ...extractHooks };
  const open = await asMigrator<{ id: string; payload: { sourceId: string; url: string } }>(
    t,
    `select o.id::text, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = 'knowledge.page.changed'
        and not exists (select 1 from tenant.jobs_done d
          where d.tenant_id = $1::uuid and d.outbox_id = o.id)
      order by o.created_at, o.id`,
  );
  extractHooks.ask = ask;
  extractHooks.usage = async () => {};
  try {
    for (const { id, payload } of open) {
      if (path !== undefined && payload.url !== at(path)) continue;
      const job = 'knowledge.extract';
      const ctx = jobContext(t, job, payload);
      const done = (tx: Parameters<typeof recordEventDone>[0]) =>
        recordEventDone(tx, id, job, [job]);
      await runKnowledgeExtract({
        ...ctx,
        commit: (change) => {
          const wrapped = Object.create(change) as typeof change;
          wrapped.apply = async (tx) => {
            const result = await change.apply(tx);
            await done(tx);
            return result;
          };
          return commitChange(t.db, wrapped);
        },
      });
      // A page that changed again or is gone ends its run without a change.
      await inChange(t.db, done);
    }
  } finally {
    Object.assign(extractHooks, before);
  }
}

/** Another reading to its end, and then the extraction of the pages it found changed. */
export async function readAgain(
  t: KnowledgeTenant,
  sourceId: string,
  options: CrawlJobOptions = {},
): Promise<void> {
  await requestCrawl(t.db, t.actor(), { id: sourceId });
  await read(t, sourceId, options);
  await extractWaiting(t);
}

export interface SiteFact {
  quote: string | null;
  path?: string;
  /** Default: the quote. */
  content?: string;
  title?: string;
  category?: string;
  origin?: string;
  audience?: string;
  editedBy?: string | null;
  archived?: boolean;
  sourceId?: string | null;
}

/** Writes facts of a source as the extraction leaves them; answers their ids in order. */
export async function siteFacts(
  t: KnowledgeTenant,
  sourceId: string,
  facts: readonly SiteFact[],
): Promise<string[]> {
  const ids = facts.map(() => newId());
  await inChange(t.db, async (tx) => {
    for (const [i, fact] of facts.entries()) {
      const id = ids[i] as string;
      await tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
           content, quote, page_url, key, audience, edited_by, archived_at, position)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12::uuid,
           case when $13::boolean then now() end, $14)`,
        [
          tx.tenantId,
          id,
          fact.sourceId === undefined ? sourceId : fact.sourceId,
          fact.origin ?? 'website',
          fact.category ?? 'services',
          fact.title ?? `Fact ${id}`,
          fact.content ?? fact.quote ?? id,
          fact.quote,
          at(fact.path ?? '/'),
          `test:${id}`,
          fact.audience ?? 'public',
          fact.editedBy ?? null,
          fact.archived === true,
          i,
        ],
      );
    }
  });
  return ids;
}

export type FactRow = {
  id: string;
  archived: boolean;
  version: number;
  content: string;
  title: string;
};
/** Facts by id: all of the tenant. */
export async function factsById(t: KnowledgeTenant): Promise<Map<string, FactRow>> {
  const all = await rows<FactRow>(
    t,
    `select id::text, archived_at is not null as archived, version, content, title
       from tenant.knowledge_items where tenant_id = $1::uuid`,
  );
  return new Map(all.map((row) => [row.id, row]));
}
/** Which of these facts are active, in their order. */
export async function active(t: KnowledgeTenant, ids: readonly string[]): Promise<boolean[]> {
  const facts = await factsById(t);
  return ids.map((id) => facts.get(id)?.archived === false);
}

/** `says` of each page by its path. */
export async function saysOf(t: KnowledgeTenant): Promise<Record<string, string[] | null>> {
  const all = await rows<{ url: string; says: string[] | null }>(
    t,
    `select url, says::text[] as says from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`,
  );
  return Object.fromEntries(all.map(({ url, says }) => [new URL(url).pathname, says]));
}

/** The details of the audit rows of an action, oldest first. */
export const auditOf = async (t: KnowledgeTenant, action: string) =>
  (
    await asMigrator<{ detail: Record<string, unknown> }>(
      t,
      `select detail from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 order by at, id`,
      [action],
    )
  ).map(({ detail }) => detail);

/** How many events of a topic the tenant's outbox holds. */
export const eventCount = async (t: KnowledgeTenant, topic: string): Promise<number> =>
  Number(
    (
      await asMigrator<{ n: number }>(
        t,
        'select count(*)::int as n from tenant.outbox where tenant_id = $1::uuid and topic = $2',
        [topic],
      )
    )[0]?.n,
  );

/** Sets columns of a source as the migrator of the test: `set` is SQL, `$3` and on its values. */
export const setSource = (t: KnowledgeTenant, id: string, set: string, params: unknown[] = []) =>
  asMigrator(
    t,
    `update tenant.knowledge_sources set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
    [id, ...params],
  );
