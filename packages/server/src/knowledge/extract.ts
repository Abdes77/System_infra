// The job `knowledge.extract` (autobuild/SPEC.md Q37.6; docs/design/part-37.md M4): each page the
// crawl reports with new content (`knowledge.page.changed`) becomes short facts with their quotes,
// kept only when code has checked them (`verifyFacts` of `@erp/knowledge`), stored by the source's
// ranking rules (`storeWebsiteFacts`), and paid for from the tenant's AI allowance.
//
// One run, in this order:
//   1. The payload, then the source and the page row in `ctx.db` (the run's tenant only). A
//      missing source or page, or a page whose `content_hash` is no longer the payload's (a newer
//      crawl superseded it), ends the run with no model call and no write.
//   2. The billing stage `restricted` or `shut` (the runtime reader, as `workflows.step` refuses
//      writing steps) marks the page `knowledge_spend_paused`. The tenant's AI allowance
//      (`refuseAiCall`, the one question of every job that asks a model) marks it
//      `knowledge_ai_month_limit` when the tokens of the month (the quota `ai.tokens_month`) are
//      used up and `knowledge_ai_limit` when the requests of the day are (`limits.aiRequests`, the
//      counter of `ai.ask`). A mark clears the page's `content_hash`, so the next crawl reads it
//      again; the source's `last_error_code` is the crawl's and is never set.
//   3. On the last attempt the page is first marked `knowledge_extract_failed`, before the allowance
//      is asked, so a run that fails there or is cut off during the call still leaves the page
//      marked; a limit's mark or a success overwrites it.
//   4. The rest runs in `withVersion` (../automations), so a refused allowance is no run of a
//      version: the version of the automation `knowledge.extract` for this page gives three texts
//      of the request (`automation.ts`).
//      One `askForFacts` turn (`knowledge/model.ts`) on the tenant's route (`routeOf` of the
//      runtime's features: `eu` with `ai.route_eu`), bounded by the run's signal and by
//      `CALL_LIMIT_MS`. One `ai_requests` and the turn's tokens as `ai_tokens` are written in a
//      `finally`, whether the model answered, threw or timed out (then the tokens are not known: one
//      `ai_turns_unmetered`). A thrown error is thrown again: the queue retries.
//   5. The proposed facts are checked (`verifyFacts`), then what concerns a person goes
//      (`withoutPersonal`), whatever the version or its limits say. Every fact that is left is asked
//      about with the version's `mayAct` (`askLimits`); a refused one is left out.
//      `storeWebsiteFacts` in one change through `ctx.commit` (refused once the run is cut off): the
//      facts, the page's hash back, its `error_code` cleared, and the record of what the version did
//      (`noted`): counts, never a text. For a file and a public page those counts are all that is
//      ever recorded (`unitOfRun` of automation-run.ts).
// Every write holds the page row first and is refused (`ExtractionSuperseded`) when a newer crawl
// changed the page meanwhile; a public run of a file also when anything wrote the row since the run
// read it (`holdPage`). A write for an internal file first makes every fact of the file internal
// (narrow.ts), so after it no public fact of the file is left and none can follow from a run of the
// same page that began before it; the handler in jobs.ts does the same before the run. A public run
// at another page of the file is not ended by it: that takes a new hash on every page row, in the
// change that makes the file internal. Audit rows and events carry ids, codes and counts, never the
// text of a page or a fact.
// Adapted from packages/knowledge/src/crawl/store.ts (`websiteKey`, `storeWebsiteFacts`,
// `MAX_WEBSITE_FACTS`) and the page loop of packages/knowledge/src/crawl/job.ts of the owner's
// repository (THIRD_PARTY.md).
import {
  type Change,
  commitChange,
  type Json,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext, JobResult } from '@erp/jobs';
import {
  comparable,
  type ExtractedFact,
  type KnowledgeCategory,
  MIN_QUOTE_WORDS,
  shortHash,
  slug,
  type VerifiedFacts,
  verifyFacts,
  withoutPersonal,
} from '@erp/knowledge';
import type { AskModelInput, ModelTurn } from '../adapters/model.ts';
import { askModel, usageBefore } from '../adapters/model.ts';
import { refuseAiCall, writeAiUsage } from '../ai/allowance.ts';
import { routeOf } from '../ai/route.ts';
import { AI_TURNS_UNMETERED, cutOff } from '../ai/usage.ts';
import { noted, withVersion } from '../automations/index.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { defaultUsageWriter, UsageCounters, type UsageWriter } from '../usage.ts';
import { KNOWLEDGE_EXTRACT } from './automation.ts';
import { askLimits, placeOfFacts, registerKnowledgeExtract, unitOfRun } from './automation-run.ts';
import { KnowledgeNotFoundError } from './errors.ts';
import {
  activeItemCount,
  KNOWLEDGE_ITEM_CHANGED,
  lockActiveItems,
  MAX_ACTIVE_ITEMS,
} from './items.ts';
import { readAiSends } from './may-leave.ts';
import {
  askForFacts,
  EXTRACTION_TIMEOUT_MS,
  extractionInput,
  type FactsAnswer,
  MAX_KNOWN_SENT,
} from './model.ts';
import { auditNarrowed, narrowFileFacts } from './narrow.ts';
import { siteOf } from './site.ts';

/** The job's name; it takes the events `knowledge.page.changed` of the crawl. */
export const KNOWLEDGE_EXTRACT_JOB = 'knowledge.extract';
/** One event per extraction change of a page: `{ sourceId, urlHash }`. No job subscribes. */
export const KNOWLEDGE_PAGE_EXTRACTED = 'knowledge.page.extracted';
/** The most active facts a tenant keeps from websites. */
export const MAX_WEBSITE_FACTS = 80;
/** The most active facts a tenant keeps from public pages. */
export const MAX_PUBLIC_FACTS = 40;
/** The prefix of every website fact's key. */
export const WEBSITE_KEY_PREFIX = 'website:';
/** The page codes of the extraction (`knowledge_crawl_pages.error_code`). */
export const EXTRACT_FAILED = 'knowledge_extract_failed';
export const EXTRACT_AI_LIMIT = 'knowledge_ai_limit';
export const EXTRACT_AI_MONTH_LIMIT = 'knowledge_ai_month_limit';
export const EXTRACT_SPEND_PAUSED = 'knowledge_spend_paused';
/** An internal page while `ai.sends` is not `all`: `AI_OFF` of extract-gate.ts, which imports this file. */
export const EXTRACT_AI_OFF = 'ai_off';
/**
 * The longest one model call may take before the run stops waiting: the adapter's own timeout
 * plus a margin. With the reads before it and the store after it, a run fits the runner's 20 s.
 */
export const CALL_LIMIT_MS = EXTRACTION_TIMEOUT_MS + 2_000;

/**
 * The named test seams of this job, as `stepJobHooks` of ../jobs/workflows-step.ts: `runtime`
 * reads the tenant's state in place of the shared reader (30 s cache), `ask` is the model in
 * place of `askModel`, `usage` writes the usage in place of `platform_api.usage_add`. Null
 * outside tests.
 */
export const extractHooks: {
  runtime: RuntimeReader | null;
  ask: ((input: AskModelInput) => Promise<ModelTurn>) | null;
  usage: UsageWriter | null;
} = { runtime: null, ask: null, usage: null };

const sharedRuntime = runtimeReader();

/** Where the facts of a page come from and who may know them; `page` is the page in the file. */
export interface FactSource {
  origin: 'website' | 'public' | 'file';
  audience: 'public' | 'internal';
  fileId: string | null;
  page: number | null;
}

/** Per origin: the origins whose public facts win by category and title, and the most active facts. */
const RULES: Record<FactSource['origin'], { outrankedBy: readonly string[]; most: number }> = {
  website: { outrankedBy: ['manual', 'import', 'answer'], most: MAX_WEBSITE_FACTS },
  public: { outrankedBy: ['manual', 'import', 'answer', 'website'], most: MAX_PUBLIC_FACTS },
  file: { outrankedBy: ['manual', 'import', 'answer'], most: MAX_ACTIVE_ITEMS },
};

/** The payload of `knowledge.page.changed` as the crawl writes it. */
export interface ChangedPage extends FactSource {
  sourceId: string;
  urlHash: string;
  contentHash: string;
  url: string;
  title: string | null;
  description: string | null;
  text: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
/** The longest `page_url` of `tenant.knowledge_items`. */
const MAX_PAGE_URL = 300;

const textOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

/**
 * The source a payload names; an event of an older build names none: the public website. A file
 * whose audience is not said is internal.
 */
function factSourceOf(p: Record<string, unknown>): FactSource | null {
  const { origin = 'website', fileId = null, page = null } = p;
  const { audience = origin === 'file' ? 'internal' : 'public' } = p;
  if (origin !== 'website' && origin !== 'public' && origin !== 'file') return null;
  if (audience !== 'public' && audience !== 'internal') return null;
  if (!textOrNull(fileId) || (page !== null && typeof page !== 'number')) return null;
  // Only a file has an id and pages, and only a file can be internal.
  if (origin === 'file' ? !UUID.test(fileId ?? '') : fileId !== null || page !== null) return null;
  if (origin !== 'file' && audience === 'internal') return null;
  if (page !== null && !(Number.isInteger(page) && page >= 1 && page < 2 ** 31)) return null;
  return { origin, audience, fileId: fileId?.toLowerCase() ?? null, page };
}

/** The page the event names, or null for a payload that is not the crawl's. */
export function changedPageOf(payload: Json | undefined): ChangedPage | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  const { sourceId, urlHash, contentHash, url, title, description, text } = p;
  if (typeof sourceId !== 'string' || !UUID.test(sourceId)) return null;
  if (typeof urlHash !== 'string' || !HASH.test(urlHash)) return null;
  if (typeof contentHash !== 'string' || !HASH.test(contentHash)) return null;
  if (typeof url !== 'string' || typeof text !== 'string') return null;
  if (!textOrNull(title) || !textOrNull(description)) return null;
  const source = factSourceOf(p);
  if (source === null) return null;
  return {
    sourceId: sourceId.toLowerCase(),
    urlHash,
    contentHash,
    url,
    title: title ?? null,
    description: description ?? null,
    text,
    ...source,
  };
}

/** `website:<category>:<slug of the title>`, or `…:text-<shortHash of the content>` without one. */
export function websiteKey(fact: Pick<ExtractedFact, 'category' | 'title' | 'content'>): string {
  const named = slug(fact.title);
  return `${WEBSITE_KEY_PREFIX}${fact.category}:${named.length > 0 ? named : `text-${shortHash(fact.content)}`}`;
}

/** Thrown inside a change when a newer crawl changed the page: nothing is written. */
export class ExtractionSuperseded extends Error {
  constructor() {
    super('knowledge.extract: the page changed since the event');
    this.name = 'ExtractionSuperseded';
  }
}

/** The page row as a run read it; `seen` changes with every write of the row (its `xmin`). */
interface SeenPage {
  url: string;
  seen: string;
}

/**
 * The page row as read, when the source and the page exist and match the event. An internal file
 * also takes the page a last attempt marked: that run may still be at the model, for a public file.
 */
async function readPage(db: TenantDb, page: ChangedPage): Promise<SeenPage | null> {
  return db.read(async (tx) => {
    const [source] = await tx.query<{ id: string }>(
      `select id::text from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, page.sourceId],
    );
    if (source === undefined) return null;
    const [row] = await tx.query<{
      url: string;
      content_hash: string | null;
      error_code: string | null;
      seen: string;
    }>(
      `select url, content_hash, error_code, xmin::text as seen from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
      [tx.tenantId, page.sourceId, page.urlHash],
    );
    if (row === undefined) return null;
    const marked =
      page.audience === 'internal' &&
      row.content_hash === null &&
      row.error_code === EXTRACT_FAILED;
    if (row.content_hash !== page.contentHash && !marked) return null;
    return { url: row.url, seen: row.seen };
  });
}

/** The tenant's active public facts as the prompt lists them: "category: title". */
async function knownFacts(db: TenantDb): Promise<{ category: string; title: string }[]> {
  return db.read((tx) =>
    tx.query<{ category: string; title: string }>(
      `select category, title from tenant.knowledge_items
        where tenant_id = $1::uuid and archived_at is null and audience = 'public'
        order by category, position, id limit $2`,
      [tx.tenantId, MAX_KNOWN_SENT],
    ),
  );
}

/**
 * Holds the page row for the rest of the change. Refused when it is gone (the source was
 * removed) or a newer crawl gave it another hash; a hash this job cleared is still the page's.
 * For a public file the row must also be as this run last saw it (read it, or marked it itself):
 * an empty hash, or the same one, may be the work of a run that made the file internal meanwhile.
 */
async function holdPage(tx: TenantWriteTx, page: ChangedPage, seen?: string): Promise<void> {
  const [row] = await tx.query<{ content_hash: string | null; seen: string }>(
    `select content_hash, xmin::text as seen from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3 for update`,
    [tx.tenantId, page.sourceId, page.urlHash],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
  if (row.content_hash !== null && row.content_hash !== page.contentHash) {
    throw new ExtractionSuperseded();
  }
  const publicFile = page.origin === 'file' && page.audience === 'public';
  if (publicFile && seen !== undefined && row.seen !== seen) throw new ExtractionSuperseded();
}

/** Before a write for an internal file: none of the file's facts stays public. */
async function narrowFirst(tx: TenantWriteTx, ctx: JobContext, page: ChangedPage): Promise<void> {
  if (page.audience === 'internal' && page.fileId !== null) {
    await narrowFileFacts(tx, ctx.actor, page.fileId);
  }
}

const pageEvent = (page: ChangedPage): OutboxEvent => ({
  topic: KNOWLEDGE_PAGE_EXTRACTED,
  payload: { sourceId: page.sourceId, urlHash: page.urlHash },
});

/**
 * The change that marks the page with an extraction code and clears its hash; `seen` is the row as
 * the run knows it. Resolves to the row's `seen` after the mark.
 */
export function markPage(
  ctx: JobContext,
  page: ChangedPage,
  code: string,
  seen?: string,
): Change<string> {
  return {
    actor: ctx.actor,
    action: 'knowledge.extract.mark',
    object: { kind: 'knowledge_source', id: page.sourceId },
    authorize: async () => {},
    validate: (tx) => holdPage(tx, page, seen),
    apply: async (tx) => {
      await narrowFirst(tx, ctx, page);
      const [row] = await tx.query<{ seen: string }>(
        `update tenant.knowledge_crawl_pages set content_hash = null, error_code = $4
          where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3
          returning xmin::text as seen`,
        [tx.tenantId, page.sourceId, page.urlHash, code],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return row.seen;
    },
    audit: () => ({ urlHash: page.urlHash, code }),
    events: () => [pageEvent(page)],
  };
}

export interface WebsiteFactCounts {
  created: number;
  updated: number;
  unchanged: number;
  /** Left alone: a person's version, a better-ranked fact, or the quote of an internal fact. */
  kept: number;
  /** Not stored because the tenant is at a limit. */
  overLimit: number;
  /** Proposed facts that `verifyFacts` and `withoutPersonal` removed. */
  dropped: number;
}

type ActiveRow = {
  id: string;
  origin: string;
  category: string;
  title: string;
  content: string;
  audience: string;
};

type KeyedRow = {
  id: string;
  key: string;
  title: string;
  content: string;
  quote: string | null;
  page_url: string | null;
  archived_at: Date | null;
  edited_by: string | null;
  audience: string;
  file_id: string | null;
  file_page: number | null;
};

/** The site of an address, the same for a host and its `www.` twin; null when it has none. */
const siteKey = (url: string | null): string | null =>
  url === null ? null : (siteOf(url)?.hosts[0] ?? null);

/**
 * Whether two quotes can be cut from the same statement, compared as whole words: one holds the
 * other, or one ends with the words the other begins with, at least `MIN_QUOTE_WORDS` of them (as
 * many as a quote needs to say something).
 */
function overlaps(one: string, other: string): boolean {
  const [a, b] = [comparable(one), comparable(other)];
  if (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `)) return true;
  const [left, right] = [a.split(' '), b.split(' ')];
  for (let n = MIN_QUOTE_WORDS; n < Math.min(left.length, right.length); n += 1) {
    const meets = (x: string[], y: string[]) => x.slice(-n).join(' ') === y.slice(0, n).join(' ');
    if (meets(left, right) || meets(right, left)) return true;
  }
  return false;
}

/**
 * The change that stores the checked facts of one page by the source's ranking rules, and gives
 * the page its hash back with no error code:
 * - a fact is not stored when a public fact of an origin that outranks the page's (`RULES`) has the
 *   same category and title (compared loosely), or any other active fact the same content;
 * - nor, from a public page, when its quote is the quote of an internal fact of the same source or
 *   the same site, archived or not, or the two share a run of words as `overlaps` tells it: what a
 *   person marked internal does not come back as a public fact under another key, cut elsewhere
 *   (F-4540), or from the site added again, which is another source (F-4541);
 * - a fact of the same source and key that a person edited or archived is left alone, and so is an
 *   internal one when the page is public (after a tenant restore it can lack `edited_by`);
 * - otherwise the source's fact of that key is updated in place (an internal one, which only a page
 *   of an internal file reaches, stays internal; an archived one is active again) or a new one is
 *   made; new and revived ones within the limits.
 * A page of an internal file first makes the file's facts internal; a new fact that begins internal
 * and an update that makes another one internal write the audit row a tenant restore reads
 * (restore.ts), as narrow.ts does.
 * The event `knowledge.item.changed { id }` names each fact created or updated.
 * Of the run it takes two texts by name: `seen`, the page row as the run last knew it (`holdPage`),
 * and `automation`, the label of the version that proposed the facts, for the audit entry.
 */
export function storeWebsiteFacts(
  ctx: JobContext,
  page: ChangedPage,
  pageUrl: string,
  verified: VerifiedFacts,
  run: { seen: string; automation: string },
): Change<{ counts: WebsiteFactCounts; changed: string[] }> {
  const dropped = Object.values(verified.dropped).reduce((sum, n) => sum + (n ?? 0), 0);
  return {
    actor: ctx.actor,
    action: 'knowledge.item.extract',
    object: { kind: 'knowledge_source', id: page.sourceId },
    authorize: async () => {},
    validate: async (tx) => {
      // The page lock first, then the tenant's knowledge lock (the order of every extraction).
      await holdPage(tx, page, run.seen);
      await lockActiveItems(tx);
    },
    apply: async (tx) => {
      await narrowFirst(tx, ctx, page);
      const counts: WebsiteFactCounts = {
        created: 0,
        updated: 0,
        unchanged: 0,
        kept: 0,
        overLimit: 0,
        dropped,
      };
      const changed: string[] = [];
      const facts = verified.facts;
      if (facts.length > 0) {
        const active = (
          await tx.query<ActiveRow>(
            `select id::text, origin, category, title, content, audience from tenant.knowledge_items
              where tenant_id = $1::uuid and archived_at is null`,
            [tx.tenantId],
          )
        ).map((r) => ({ ...r, text: comparable(r.content) }));
        const texts = new Map(active.map((r) => [r.id, r.text]));
        // What outranks the page: a public fact of a better origin, by category and title.
        const { outrankedBy, most } = RULES[page.origin];
        const better = new Set(
          active
            .filter((r) => outrankedBy.includes(r.origin) && r.audience === 'public')
            .map((r) => `${r.category}:${comparable(r.title)}`),
        );
        let activeCount = await activeItemCount(tx);
        const [web] = await tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.knowledge_items
            where tenant_id = $1::uuid and origin = $2 and archived_at is null`,
          [tx.tenantId, page.origin],
        );
        let websiteCount = Number(web?.n ?? 0);
        const keys = [...new Set(facts.map(websiteKey))];
        const existing = await tx.query<KeyedRow>(
          `select id::text, key, title, content, quote, page_url, archived_at, edited_by::text,
                  audience, file_id::text, file_page
             from tenant.knowledge_items
            where tenant_id = $1::uuid and source_id = $2::uuid and key = any($3::text[])`,
          [tx.tenantId, page.sourceId, keys],
        );
        const byKey = new Map(existing.map((r) => [r.key, r]));
        const site = siteKey(pageUrl);
        const internal = (
          await tx.query<{ source_id: string | null; page_url: string | null; quote: string }>(
            `select source_id::text, page_url, quote from tenant.knowledge_items
              where tenant_id = $1::uuid and audience <> 'public' and quote is not null`,
            [tx.tenantId],
          )
        ).filter(
          (r) => r.source_id === page.sourceId || (site !== null && siteKey(r.page_url) === site),
        );
        const handled = new Set<string>();

        for (const fact of facts) {
          if (page.audience === 'public' && internal.some((r) => overlaps(r.quote, fact.quote))) {
            counts.kept += 1;
            continue;
          }
          const key = websiteKey(fact);
          if (handled.has(key)) continue;
          handled.add(key);
          const current = byKey.get(key);
          // A person's version stays as the person left it, and an internal fact of a website as it
          // is. A file writes to its own internal facts, which stay internal whatever the page says.
          if (
            current !== undefined &&
            (current.edited_by !== null ||
              (page.origin !== 'file' && current.audience !== 'public'))
          ) {
            counts.kept += 1;
            continue;
          }
          const text = comparable(fact.content);
          if (
            better.has(`${fact.category}:${comparable(fact.title)}`) ||
            [...texts].some(([id, other]) => id !== current?.id && other === text)
          ) {
            counts.kept += 1;
            continue;
          }
          const full = activeCount >= MAX_ACTIVE_ITEMS || websiteCount >= most;
          // An archived fact that comes back needs room like a new one.
          const revived = current !== undefined && current.archived_at !== null;
          if (current !== undefined && !(revived && full)) {
            if (
              !revived &&
              // A page that is internal now takes the fact back, word for word the same or not.
              (page.audience === 'public' || current.audience === 'internal') &&
              current.file_id === page.fileId &&
              current.file_page === page.page &&
              current.title === fact.title &&
              current.content === fact.content &&
              current.quote === fact.quote &&
              current.page_url === pageUrl
            ) {
              counts.unchanged += 1;
              continue;
            }
            // Both conditions again in the update: a person's edit or archive that committed after
            // the read above is re-checked on the row's newest version and kept (F-34).
            const updated = await tx.query<{ id: string }>(
              `update tenant.knowledge_items
                  set title = $3, content = $4, quote = $5, page_url = $6, updated_by = $7::uuid,
                      origin = $8, file_id = $10::uuid, file_page = $11::int, taken_at = now(),
                      audience = case when audience = 'internal' then audience else $9 end,
                      archived_at = null, version = version + 1, updated_at = now()
                where tenant_id = $1::uuid and id = $2::uuid and edited_by is null
                  and (audience = 'public' or $8 = 'file')
                returning id::text`,
              [
                tx.tenantId,
                current.id,
                fact.title,
                fact.content,
                fact.quote,
                pageUrl,
                ctx.actor.userId,
                ...sourceValues(page),
              ],
            );
            if (updated.length === 0) {
              counts.kept += 1;
              continue;
            }
            if (page.audience === 'internal' && current.audience === 'public') {
              await auditNarrowed(tx, ctx.actor, current.id, page.fileId);
            }
            texts.set(current.id, text);
            activeCount += revived ? 1 : 0;
            websiteCount += revived ? 1 : 0;
            changed.push(current.id);
            counts.updated += 1;
            continue;
          }
          if (full) {
            counts.overLimit += 1;
            continue;
          }
          const id = newId();
          await insertFact(tx, id, page, key, fact, pageUrl, ctx.actor.userId);
          if (page.audience === 'internal') await auditNarrowed(tx, ctx.actor, id, page.fileId);
          texts.set(id, text);
          activeCount += 1;
          websiteCount += 1;
          changed.push(id);
          counts.created += 1;
        }
      }
      await tx.query(
        `update tenant.knowledge_crawl_pages set content_hash = $4, error_code = null
          where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
        [tx.tenantId, page.sourceId, page.urlHash, page.contentHash],
      );
      return { counts, changed };
    },
    audit: ({ counts }) => ({
      urlHash: page.urlHash,
      ...counts,
      automation: run.automation,
    }),
    events: ({ changed }) => [
      ...changed.map((id) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } })),
      pageEvent(page),
    ],
  };
}

const sourceValues = (page: FactSource) => [page.origin, page.audience, page.fileId, page.page];

async function insertFact(
  tx: TenantWriteTx,
  id: string,
  page: ChangedPage,
  key: string,
  fact: ExtractedFact,
  pageUrl: string,
  userId: string | null,
): Promise<void> {
  const category: KnowledgeCategory = fact.category;
  await tx.query(
    `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
       content, quote, page_url, key, position, created_by, updated_by,
       audience, file_id, file_page, taken_at)
     values ($1::uuid, $2::uuid, $3::uuid, $11, $4, $5, $6, $7, $8, $9,
       (select coalesce(max(position) + 1, 0) from tenant.knowledge_items
         where tenant_id = $1::uuid and category = $4), $10::uuid, $10::uuid,
       $12, $13::uuid, $14::int, now())`,
    [
      tx.tenantId,
      id,
      page.sourceId,
      category,
      fact.title,
      fact.content,
      fact.quote,
      pageUrl,
      key,
      userId,
      ...sourceValues(page),
    ],
  );
}

/** `commitChange(ctx.db, …)`, refused once the run is cut off. */
function commitOf(ctx: JobContext) {
  return <T>(change: Change<T>): Promise<T> => {
    if (ctx.signal.aborted) return Promise.reject(new Error('knowledge.extract: run cut off'));
    return commitChange(ctx.db, change);
  };
}

/** The run stopped waiting for the model call. */
class CallCutOff extends Error {
  /** The name `cutOff` of ../ai/usage.ts reads, as of the adapter's own aborts. */
  override readonly name = 'AbortError';
}

/** `work`, given up when the run's signal aborts or after `ms`; the call may go on unread. */
function bounded<T>(work: Promise<T>, signal: AbortSignal, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      cleanup();
      reject(new CallCutOff('knowledge.extract: run cut off during the model call'));
    };
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
    if (signal.aborted) {
      onAbort();
      work.catch(() => {});
      return;
    }
    timer = setTimeout(() => {
      cleanup();
      reject(new CallCutOff('knowledge.extract: the model call took too long'));
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      },
    );
  });
}

/** Ends the run quietly when the page or its source went away or a newer crawl changed it. */
function gone(error: unknown): boolean {
  return error instanceof KnowledgeNotFoundError || error instanceof ExtractionSuperseded;
}

/** The handler of `knowledge.extract` for the event `knowledge.page.changed`. */
export async function runKnowledgeExtract(ctx: JobContext): Promise<JobResult> {
  const page = changedPageOf(ctx.event?.payload);
  if (page === null) return;
  const row = await readPage(ctx.db, page);
  if (row === null) return;
  const pageUrl = page.url.length > 0 && page.url.length <= MAX_PAGE_URL ? page.url : row.url;
  const place = placeOfFacts(ctx.tenantId, page.sourceId, pageUrl);
  const commit = commitOf(ctx);
  // Again here for a caller that did not register the jobs: without it no page could be read.
  registerKnowledgeExtract();

  try {
    // The gate lets a page through at `public` too; internal text leaves only at `all`.
    if (page.audience === 'internal' && (await ctx.db.read(readAiSends)) !== 'all') {
      await ctx.commit(markPage(ctx, page, EXTRACT_AI_OFF));
      return;
    }
    const state = await (extractHooks.runtime ?? sharedRuntime).get(ctx.tenantId);
    if (state === null) return;
    const stage = state.billing.stage;
    if (stage === 'restricted' || stage === 'shut') {
      await commit(markPage(ctx, page, EXTRACT_SPEND_PAUSED, row.seen));
      return;
    }
    const known = await knownFacts(ctx.db);
    // `markPage` answers the page row as it left it: the next change holds that one.
    const seen = ctx.lastAttempt
      ? await commit(markPage(ctx, page, EXTRACT_FAILED, row.seen))
      : row.seen;
    const at = new Date();
    const counters = new UsageCounters();
    const { tenantId } = ctx;
    const spent = await refuseAiCall({
      tenantId,
      limits: state.limits,
      billing: state.billing,
      at,
      counters,
    });
    if (spent) {
      const code = spent.period === 'month' ? EXTRACT_AI_MONTH_LIMIT : EXTRACT_AI_LIMIT;
      await commit(markPage(ctx, page, code, seen));
      return;
    }

    const unit = unitOfRun(page, pageUrl);
    const run = { tenantId, key: KNOWLEDGE_EXTRACT.key, unit, signal: ctx.signal };
    await withVersion(run, async (v) => {
      counters.add('ai_requests', 1);
      let answer: FactsAnswer;
      try {
        answer = await bounded(
          askForFacts(
            extractionInput(
              {
                page: { title: page.title, description: page.description, text: page.text },
                url: pageUrl,
                known,
                signal: ctx.signal,
                // The tenant's route: a tenant with `ai.route_eu` is read only on the eu route.
                route: routeOf(state.features),
              },
              v.content,
            ),
            extractHooks.ask ?? askModel,
          ),
          ctx.signal,
          CALL_LIMIT_MS,
        );
        if (answer.tokens > 0) counters.add('ai_tokens', answer.tokens);
      } catch (error) {
        // A declined first ask whose fallback failed was still paid.
        const known = usageBefore(error);
        if (known) counters.add('ai_tokens', known.input + known.output);
        if (cutOff(error)) counters.add(AI_TURNS_UNMETERED, 1);
        throw error;
      } finally {
        await writeAiUsage(extractHooks.usage ?? defaultUsageWriter, tenantId, counters, at);
      }

      const verified = verifyFacts(answer.proposed, page);
      // What concerns a person and not the business goes, whatever the model was told (Q45.1110):
      // before the version's limits, so no version is asked about it and none can keep it.
      const { kept, refused } = withoutPersonal(verified, page.origin);
      if (ctx.signal.aborted) throw new Error('knowledge.extract: run cut off');
      const samePage = placeOfFacts(ctx.db.tenantId, page.sourceId, pageUrl) === place;
      const { facts, outcome } = await askLimits(v, answer, kept, samePage);
      const change = storeWebsiteFacts(ctx, page, pageUrl, facts, { seen, automation: v.label });
      const audit: typeof change.audit = (r) => ({ ...Object(change.audit(r)), people: refused });
      await ctx.commit(noted({ ...change, audit }, v, outcome));
      if (Object.keys(refused).length > 0) {
        console.info('knowledge.extract.people', { tenantId: ctx.tenantId, ...refused });
      }
    });
  } catch (error) {
    if (gone(error)) return;
    throw error;
  }
}
