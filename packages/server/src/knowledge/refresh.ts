// The job `knowledge.refresh` (Q45.1109; docs/design/part-45.md section 6): every website and public
// page a tenant confirmed is read again every 30 days, by itself. The job reads nothing: it asks for
// the readings that are due (`requestCrawl`), as the person's button does, and `knowledge.crawl` does
// them. It does not use the readings a tenant may ask for in a day.
//
// A schedule is queued for all tenants at once. It runs every hour, and each tenant waits a number of
// hours of its own (`waitHours`) beyond the 30 days, so the readings spread over three days.
//
// A source whose last reading failed is asked for again after 7 days, and never when the failure
// stands until a person does something (`NEVER_AGAIN`). One that was never read counts from when its
// first reading was asked for, after 7 days too: nothing goes on with a reading that died.
//
// Two runs at once, or a person who asks, confirms or removes meanwhile, change the source's version:
// `requestCrawl` then refuses here and the next hour looks again.
import { createHash } from 'node:crypto';
import { fairUseOf } from '@erp/config';
import { type TenantDb, ValidationError } from '@erp/db';
import { type JobContext, jobFeatures } from '@erp/jobs';
import { runtimeReader } from '../middleware/tenant-state.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';
import { OWN_SITE } from './own-site.ts';
import {
  CONFIRM_OWN,
  CRAWL_STALE_MINUTES,
  type KnowledgeSourceKind,
  requestCrawl,
} from './sources.ts';

export const KNOWLEDGE_REFRESH_JOB = 'knowledge.refresh';
export const REFRESH_EVERY_SECONDS = 3_600;
/** The feature of the job that does the readings: without it a source would stay `queued`. */
export const READING_FEATURE = 'knowledge.crawl';

/** A source is read again after this many days and the tenant's own wait. */
export const REFRESH_DAYS = 30;
/** The waits of the tenants: 0 to 71 hours. */
export const REFRESH_WAIT_HOURS = 72;
/** A source whose reading failed is tried again after this many days. */
export const RETRY_DAYS = 7;
/** Sources asked for in one run: the website and five pages. */
export const MAX_REFRESHED = 6;

/** The codes of a source that no other reading can mend. */
const NEVER_AGAIN: readonly string[] = [
  OWN_SITE,
  CONFIRM_OWN,
  'knowledge_network_refused',
  'knowledge_own_website',
  'knowledge_url_refused',
];

const sharedRuntime = runtimeReader();

/** The hours a tenant waits beyond the 30 days: the same each time, spread over the tenants. */
export function waitHours(tenantId: string): number {
  return (
    createHash('sha256').update(tenantId, 'utf8').digest().readUInt32BE(0) % REFRESH_WAIT_HOURS
  );
}

type DueSource = { id: string; kind: KnowledgeSourceKind; version: number };

/** The confirmed sources whose reading is due, the website first, then the longest unread. */
async function dueSources(db: TenantDb, publicPages: boolean): Promise<DueSource[]> {
  return db.read((tx) =>
    tx.query<DueSource>(
      `select id::text, kind, version from tenant.knowledge_sources
        where tenant_id = $1::uuid
          and (kind = 'website' or (kind = 'public_page' and $2::boolean))
          and confirmed_at is not null and declined_at is null
          and not (status in ('queued', 'crawling')
            and coalesce(crawl_started_at, '-infinity'::timestamptz)
                > now() - make_interval(mins => $3::int))
          and (last_error_code is null or last_error_code <> all($4::text[]))
          and coalesce(last_crawl_at, crawl_started_at, created_at) < now() - make_interval(hours =>
            case when status = 'failed' or last_crawl_at is null then $5::int else $6::int end)
        order by kind = 'website' desc, last_crawl_at nulls first, id
        limit $7`,
      [
        tx.tenantId,
        publicPages,
        CRAWL_STALE_MINUTES,
        NEVER_AGAIN,
        RETRY_DAYS * 24,
        REFRESH_DAYS * 24 + waitHours(tx.tenantId),
        MAX_REFRESHED,
      ],
    ),
  );
}

/** Whether the source changed since it was read here: somebody else has seen to it. */
function seenTo(error: unknown): boolean {
  if (error instanceof KnowledgeConflictError || error instanceof KnowledgeNotFoundError)
    return true;
  return (
    error instanceof ValidationError &&
    error.issues.every(({ code }) => code === 'knowledge_crawl_running')
  );
}

/** The handler of `knowledge.refresh`: one look at the sources of the run's tenant. */
export async function runKnowledgeRefresh(ctx: JobContext): Promise<void> {
  const state = await sharedRuntime.get(ctx.tenantId);
  if (state === null || !jobFeatures(state.features, state.billing).includes(READING_FEATURE)) {
    return;
  }
  // At a limit of 0 no public page is read, a confirmed one neither (./public-pages.ts).
  const publicPages = fairUseOf(state.limits).knowledgePublicPages > 0;
  for (const { id, kind, version } of await dueSources(ctx.db, publicPages)) {
    if (ctx.signal.aborted) throw new Error('knowledge.refresh: run cut off');
    try {
      await requestCrawl(ctx.db, ctx.actor, { id, kind, expectedVersion: Number(version) });
    } catch (error) {
      if (!seenTo(error)) throw error;
    }
  }
}
