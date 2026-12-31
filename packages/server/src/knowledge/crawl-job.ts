// The job `knowledge.crawl` (docs/design/part-37.md section 4; autobuild/SPEC.md Q37.5): reads a
// source's website one slice at a time (`crawlSlice`) through the gate with the site policy, and
// keeps the frontier and each page's state in `tenant.knowledge_crawl_pages`, so the next run of
// `{ again: {} }` goes on where the rows say.
//
// The event `job.knowledge.crawl { sourceId }` names only a source id; the source is read from
// `ctx.db` (the run's tenant) only, and a missing source or one not `queued` or `crawling` ends
// the run without a write. Every write is `commitChange(ctx.db, …)`, refused once the run is cut
// off (`ctx.signal`); never `ctx.commit`, which would record the event done and lose the `again`.
// One change per page: its row, its new link rows, the event `knowledge.page.recorded` and, for a
// page read with new content and at least `MIN_PAGE_CHARS` of text, `knowledge.page.changed`
// with the page's text for the extraction (TKNWS07). A run that fails for good closes the
// source as `failed` (`knowledge_crawl_failed`): here on its last attempt, and by the job's `failed`
// (`crawlFailed`) when it was cut off. A run that only has to wait closes nothing.
import type { Change, Json, OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import { commitChange, OUTBOX_SOURCE } from '@erp/db';
import type { FailedContext, JobContext, JobResult } from '@erp/jobs';
import { egress } from '../adapters/egress.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { OPEN_JOB_EVENT } from '../jobs/open-event.ts';
import {
  type CrawlLimits,
  type CrawlLink,
  type CrawlPage,
  type CrawlPageStore,
  crawlSlice,
  MIN_PAGE_CHARS,
  type PageOutcome,
} from './crawl.ts';
import { KnowledgeNotFoundError } from './errors.ts';
import { AI_OFF } from './extract-gate.ts';
import { mayLeave } from './may-leave.ts';
import { extractReader } from './readers.ts';
import { siteOf, sitePolicy } from './site.ts';
import { KNOWLEDGE_CRAWL_JOB, KNOWLEDGE_SOURCE_UPDATED } from './sources.ts';

/** One event per page the crawl recorded: `{ sourceId, urlHash }`. */
export const KNOWLEDGE_PAGE_RECORDED = 'knowledge.page.recorded';
/**
 * A page read with new content: `{ sourceId, urlHash, contentHash, url, title, description,
 * text }`. Taken by the extraction (TKNWS07).
 */
export const KNOWLEDGE_PAGE_CHANGED = 'knowledge.page.changed';
/** The crawl's user agent; robots.txt groups address it as `VanyreBot`. */
export const CRAWL_USER_AGENT = 'VanyreBot/1.0';
/** The source's code when a run failed for good. */
export const CRAWL_FAILED = 'knowledge_crawl_failed';

export interface CrawlJobOptions {
  /** Test seam: smaller limits than `DEFAULT_CRAWL_LIMITS`. */
  limits?: Partial<CrawlLimits>;
}

/** `VanyreBot/1.0`, with ` (+<KNOWLEDGE_CRAWL_INFO_URL>)` when that is set. */
export function crawlUserAgent(info = process.env.KNOWLEDGE_CRAWL_INFO_URL): string {
  const url = (info ?? '').trim();
  return url === '' ? CRAWL_USER_AGENT : `${CRAWL_USER_AGENT} (+${url})`;
}

type SourceRow = { id: string; url: string; status: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sourceIdOf(payload: Json | undefined): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const id = (payload as { sourceId?: unknown }).sourceId;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;
}

async function readSourceRow(db: TenantDb, id: string): Promise<SourceRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<SourceRow>(
      `select id::text, url, status from tenant.knowledge_sources
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return row ?? null;
}

/** `commitChange(ctx.db, …)`, refused once the run is cut off: the next run goes on. */
function commitOf(ctx: JobContext) {
  return <T>(change: Change<T>): Promise<T> => {
    if (ctx.signal.aborted) return Promise.reject(new Error('knowledge.crawl: run cut off'));
    return commitChange(ctx.db, change);
  };
}

/** Holds the source row for the rest of the change; not found once it was removed. */
async function holdSource(tx: TenantWriteTx, id: string): Promise<void> {
  const [row] = await tx.query<{ id: string }>(
    `select id::text from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = $2::uuid for share`,
    [tx.tenantId, id],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
}

/** One change of the source row; `set` is SQL over the row's own columns, `$3` and on. */
function sourceChange(
  ctx: Pick<JobContext, 'actor'>,
  sourceId: string,
  action: string,
  set: string,
  params: unknown[],
  detail: Json,
): Change<void> {
  return {
    actor: ctx.actor,
    action,
    object: { kind: 'knowledge_source', id: sourceId },
    authorize: async () => {},
    validate: (tx) => holdSource(tx, sourceId),
    apply: async (tx) => {
      await tx.query(
        `update tenant.knowledge_sources set ${set}, version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, sourceId, ...params],
      );
    },
    audit: () => detail,
    events: () => [{ topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id: sourceId } }],
  };
}

/** The store of one source's run: rows of `tenant.knowledge_crawl_pages`. */
function pageStore(ctx: JobContext, sourceId: string): CrawlPageStore {
  const commit = commitOf(ctx);
  const count = async (where: string) => {
    const [row] = await ctx.db.read((tx) =>
      tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.knowledge_crawl_pages
          where tenant_id = $1::uuid and source_id = $2::uuid ${where}`,
        [tx.tenantId, sourceId],
      ),
    );
    return Number(row?.n ?? 0);
  };
  return {
    async queued() {
      const rows = await ctx.db.read((tx) =>
        tx.query<{ url: string; url_hash: string; depth: number; content_hash: string | null }>(
          `select url, url_hash, depth, content_hash from tenant.knowledge_crawl_pages
            where tenant_id = $1::uuid and source_id = $2::uuid and state = 'queued'`,
          [tx.tenantId, sourceId],
        ),
      );
      return rows.map(
        (r): CrawlPage => ({
          url: r.url,
          urlHash: r.url_hash,
          depth: Number(r.depth),
          contentHash: r.content_hash,
        }),
      );
    },
    fetched: () => count(`and state <> 'queued'`),
    known: () => count(''),
    record: (page, outcome, links) => commit(pageChange(ctx, sourceId, page, outcome, links)),
  };
}

/** The change that records one page: its row, its new links and its events. */
function pageChange(
  ctx: JobContext,
  sourceId: string,
  page: CrawlPage,
  outcome: PageOutcome,
  links: CrawlLink[],
): Change<number> {
  const read = outcome.state === 'read' || outcome.state === 'unchanged';
  const contentHash = read ? outcome.contentHash : null;
  const code = outcome.state === 'failed' ? outcome.code.slice(0, 64) : null;
  return {
    actor: ctx.actor,
    action: 'knowledge.crawl.page',
    object: { kind: 'knowledge_source', id: sourceId },
    authorize: async () => {},
    validate: (tx) => holdSource(tx, sourceId),
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
           depth, fetched_at, content_hash, error_code)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, now(), $7, $8)
         on conflict (tenant_id, source_id, url_hash) do update
           set state = excluded.state, fetched_at = excluded.fetched_at,
               content_hash = coalesce(excluded.content_hash,
                 tenant.knowledge_crawl_pages.content_hash),
               error_code = excluded.error_code`,
        [
          tx.tenantId,
          sourceId,
          page.urlHash,
          page.url,
          outcome.state,
          page.depth,
          contentHash,
          code,
        ],
      );
      if (links.length === 0) return 0;
      const added = await tx.query<{ url_hash: string }>(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state, depth)
         select $1::uuid, $2::uuid, l.url_hash, l.url, 'queued', l.depth
           from unnest($3::text[], $4::text[], $5::int[]) as l(url_hash, url, depth)
         on conflict (tenant_id, source_id, url_hash) do nothing
         returning url_hash`,
        [
          tx.tenantId,
          sourceId,
          links.map((l) => l.urlHash),
          links.map((l) => l.url),
          links.map((l) => l.depth),
        ],
      );
      return added.length;
    },
    audit: (added) => ({
      urlHash: page.urlHash,
      state: outcome.state,
      ...(code === null ? {} : { code }),
      links: added,
    }),
    events: () => {
      const events: OutboxEvent[] = [
        { topic: KNOWLEDGE_PAGE_RECORDED, payload: { sourceId, urlHash: page.urlHash } },
      ];
      if (outcome.state === 'read' && outcome.content.text.length >= MIN_PAGE_CHARS) {
        events.push({
          topic: KNOWLEDGE_PAGE_CHANGED,
          payload: {
            sourceId,
            urlHash: page.urlHash,
            contentHash: outcome.contentHash,
            url: outcome.finalUrl,
            title: outcome.content.title,
            description: outcome.content.description,
            text: outcome.content.text,
          },
        });
      }
      return events;
    },
  };
}

/** The pages of the run that were read (with new or the same content). */
async function pagesFound(db: TenantDb, sourceId: string): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid and state in ('read', 'unchanged')`,
      [tx.tenantId, sourceId],
    ),
  );
  return Number(row?.n ?? 0);
}

/**
 * The handler of `knowledge.crawl` for the event `job.knowledge.crawl { sourceId }`: one slice,
 * then `{ again: {} }` while pages remain. The end sets the source `ready` (with `pages_found`,
 * `last_crawl_at`, and no error, or `ai_off` while the setting `ai.sends` lets no page go to the
 * extraction); a blocked run sets it `failed` with the code of its robots.txt.
 */
export async function runKnowledgeCrawl(
  ctx: JobContext,
  options: CrawlJobOptions = {},
): Promise<JobResult> {
  const sourceId = sourceIdOf(ctx.event?.payload);
  if (sourceId === null) return;
  const source = await readSourceRow(ctx.db, sourceId);
  if (source === null || (source.status !== 'queued' && source.status !== 'crawling')) return;
  const commit = commitOf(ctx);

  try {
    if (source.status === 'queued') {
      await commit(
        sourceChange(ctx, sourceId, 'knowledge.crawl.start', `status = 'crawling'`, [], {
          status: 'crawling',
        }),
      );
    }

    const site = siteOf(source.url);
    const result =
      site === null
        ? { finished: true, fetched: 0, blocked: 'knowledge_url_refused' }
        : await crawlSlice(site, pageStore(ctx, sourceId), {
            gate: egress(),
            policy: sitePolicy(site),
            userAgent: crawlUserAgent(),
            signal: ctx.signal,
            ...(options.limits === undefined ? {} : { limits: options.limits }),
          });

    if (result.blocked !== undefined) {
      await commit(
        sourceChange(
          ctx,
          sourceId,
          'knowledge.crawl.finish',
          `status = 'failed', last_error_code = $3, last_crawl_at = now()`,
          [result.blocked.slice(0, 64)],
          { status: 'failed', code: result.blocked },
        ),
      );
      return;
    }
    if (result.finished) {
      const found = await pagesFound(ctx.db, sourceId);
      const code = (await mayLeave(ctx.db, extractReader)) === 'nothing' ? AI_OFF : null;
      await commit(
        sourceChange(
          ctx,
          sourceId,
          'knowledge.crawl.finish',
          `status = 'ready', pages_found = $3, last_crawl_at = now(), last_error_code = $4`,
          [found, code],
          { status: 'ready', pagesFound: found, ...(code === null ? {} : { code }) },
        ),
      );
      return;
    }
    return { again: {} };
  } catch (error) {
    // The source was removed while the run read its pages: nothing is left to write.
    if (error instanceof KnowledgeNotFoundError) return;
    if (ctx.lastAttempt && !waitsForDatabase(error)) await failCrawl(ctx, sourceId);
    throw error;
  }
}

/** Closes the source as failed; also for a run whose time is up, for nothing comes after it. */
async function failCrawl(ctx: Pick<JobContext, 'db' | 'actor'>, sourceId: string): Promise<void> {
  try {
    await commitChange(
      ctx.db,
      sourceChange(
        ctx,
        sourceId,
        'knowledge.crawl.fail',
        `status = 'failed', last_error_code = $3`,
        [CRAWL_FAILED],
        { status: 'failed', code: CRAWL_FAILED },
      ),
    );
  } catch (error) {
    if (!(error instanceof KnowledgeNotFoundError)) throw error;
  }
}

/**
 * The job's own "failed for good" (`failed` of `@erp/jobs`): closes a source that a run cut off left
 * open, unless another event will still read it.
 */
export async function crawlFailed(ctx: FailedContext): Promise<void> {
  const sourceId = sourceIdOf(ctx.event?.payload);
  if (sourceId === null) return;
  const source = await readSourceRow(ctx.db, sourceId);
  if (source === null || (source.status !== 'queued' && source.status !== 'crawling')) return;
  const others = await ctx.db.read((tx) =>
    tx.query(
      `select 1 from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and ${OPEN_JOB_EVENT} and o.payload ->> 'sourceId' = $3
          and o.id <> $4::uuid
        limit 1`,
      [tx.tenantId, `job.${KNOWLEDGE_CRAWL_JOB}`, sourceId, ctx.event?.id],
    ),
  );
  if (others.length === 0) await failCrawl(ctx, sourceId);
}
