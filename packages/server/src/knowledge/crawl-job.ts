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
// with the page's text for the extraction (TKNWS07). On its last attempt a run first closes the
// source as `failed` (`knowledge_crawl_failed`), so a run cut off then still leaves it closed.
//
// With the feature `knowledge.profile` only a source the tenant confirmed as its own is read
// (Q45.1107): a run of any other, queued before the feature was on or by an older build, ends as
// `failed` (`knowledge_confirm_own`) without a request, whatever its attempt. A website's sitemap
// is asked for too, and its pages give the business profile (./brand.ts): each page's row gets what
// the page says of the business (`found`) and its candidate pictures (`pictures`), and before the
// change that ends the run `saveFinds` joins them into the profile. Neither may fail a reading: an
// error leaves the page without finds, or the audit row of the finish with `finds: "failed"`, and
// one line in the log. That last change also queues `knowledge.pictures` when a page of a website
// names a picture nobody tried yet. Before it, the pages about the business that the website names
// are listed as proposals (./public-pages.ts), which asks for none of them. In it, the questions the
// pages leave are asked (./questions.ts), from what the rows say then: a public page that was taken
// back since the finds were joined gives no choice.
//
// With the feature each page's row also gets `says`, the facts of the source it speaks for (./gone.ts):
// the change that records a page takes up again what was archived and stands there now, and the change
// that ends a run archives what no page speaks for. The extraction may come before or after both: it
// writes later than the run began, and takes an archived fact of the same key up again. Nothing is
// archived when fewer than half as many pages were readable as the time before, or when all give one
// text without a fact. The same change ends a public page that could not be read: gone the second time
// in a row, its facts are archived too.
//
// A run ends and closes only what it saw: the change that fails a source wants the row as the run read
// it (`version`), the one that ends a reading wants the same reading, still open (`crawl_started_at`).
// A person who confirmed or asked anew in between has a job of their own (`ReadingSuperseded`).
//
// A website this platform made is never read (./own-site.ts): each slice asks before anything else.
//
// A public page is one page: no link of it is followed, no sitemap, style sheet or picture asked
// for. It is read only with the feature on, while a person's confirmation stands and while its
// address is allowed: all three are looked at before the first request, the confirmation again
// before every request, and a page that was removed takes no write. When it cannot be read, its
// source is `failed` with the page's code.
import { fairUseOf } from '@erp/config';
import type { Change, Json, OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import { commitChange } from '@erp/db';
import type { Egress } from '@erp/egress';
import { type JobContext, type JobResult, jobEvent } from '@erp/jobs';
import { styleSheetsOf } from '@erp/knowledge';
import { egress } from '../adapters/egress.ts';
import { runtimeReader } from '../middleware/tenant-state.ts';
import {
  longPage,
  onPageRead,
  type PageFinds,
  type PictureCandidate,
  saveFinds,
  standingFinds,
  storedFound,
} from './brand.ts';
import {
  type CrawlLimits,
  type CrawlLink,
  type CrawlPage,
  type CrawlPageStore,
  crawlSlice,
  MAX_PAGE_URL,
  MIN_PAGE_CHARS,
  type PageOutcome,
} from './crawl.ts';
import { KnowledgeNotFoundError } from './errors.ts';
import { MAX_PUBLIC_FACTS, MAX_WEBSITE_FACTS } from './extract.ts';
import { AI_OFF } from './extract-gate.ts';
import {
  allLookedAt,
  factsOnPage,
  isGone,
  isWall,
  mayComeBack,
  maySay,
  type OtherFact,
  type SaidPage,
} from './gone.ts';
import { KNOWLEDGE_ITEM_CHANGED, lockActiveItems, MAX_ACTIVE_ITEMS } from './items.ts';
import { mayLeave } from './may-leave.ts';
import { isOwnSite, OWN_SITE } from './own-site.ts';
import { publicPageAllowed, suggestPublicPages } from './public-pages.ts';
import { askAfterReading } from './questions.ts';
import { extractReader } from './readers.ts';
import { siteOf, sitePolicy } from './site.ts';
import { CONFIRM_OWN, KNOWLEDGE_SOURCE_UPDATED, listSources, lockSources } from './sources.ts';

/** One event per page the crawl recorded: `{ sourceId, urlHash }`. */
export const KNOWLEDGE_PAGE_RECORDED = 'knowledge.page.recorded';
/**
 * A page read with new content: `{ sourceId, urlHash, contentHash, url, title, description,
 * text, origin, audience, fileId, page }`. Taken by the extraction (TKNWS07).
 */
export const KNOWLEDGE_PAGE_CHANGED = 'knowledge.page.changed';
/**
 * The job that stores the pictures the pages name (./brand-pictures.ts), started by its own topic
 * `job.knowledge.pictures { sourceId }`, which the finish of a website's reading writes.
 */
export const KNOWLEDGE_PICTURES_JOB = 'knowledge.pictures';
/** The crawl's user agent; robots.txt groups address it as `VanyreBot`. */
export const CRAWL_USER_AGENT = 'VanyreBot/1.0';
/** The source's code when a run failed for good. */
export const CRAWL_FAILED = 'knowledge_crawl_failed';

/** The feature that reads the business profile off the website, and wants it confirmed. */
export const PROFILE_FEATURE = 'knowledge.profile';

/** A public page is read alone. */
const ONE_PAGE = { maxPages: 1, maxDepth: 0 } as const;

const sharedRuntime = runtimeReader();

export interface CrawlJobOptions {
  /** Test seam: smaller limits than `DEFAULT_CRAWL_LIMITS`. */
  limits?: Partial<CrawlLimits>;
}

/** `VanyreBot/1.0`, with ` (+<KNOWLEDGE_CRAWL_INFO_URL>)` when that is set. */
export function crawlUserAgent(info = process.env.KNOWLEDGE_CRAWL_INFO_URL): string {
  const url = (info ?? '').trim();
  return url === '' ? CRAWL_USER_AGENT : `${CRAWL_USER_AGENT} (+${url})`;
}

export type SourceRow = {
  id: string;
  kind: 'website' | 'public_page';
  url: string;
  status: string;
  confirmed: boolean;
  /** When it was confirmed, as the database writes it: which confirmation a run is for. */
  confirmed_at: string | null;
  /** Changes with every write of the row. */
  version: number;
  /** When the reading was asked for, as the database writes it: which reading a run is part of. */
  crawl_started_at: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sourceIdOf(payload: Json | undefined): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const id = (payload as { sourceId?: unknown }).sourceId;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;
}

export async function readSourceRow(db: TenantDb, id: string): Promise<SourceRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<SourceRow>(
      `select id::text, kind, url, status, confirmed_at is not null as confirmed,
              confirmed_at::text, version, crawl_started_at::text
         from tenant.knowledge_sources
        where tenant_id = $1::uuid and id = $2::uuid and declined_at is null`,
      [tx.tenantId, id],
    ),
  );
  return row ?? null;
}

/** `commitChange(ctx.db, …)`, refused once the run is cut off: the next run goes on. */
export function commitOf(ctx: JobContext) {
  return <T>(change: Change<T>): Promise<T> => {
    if (ctx.signal.aborted) return Promise.reject(new Error(`${ctx.job}: run cut off`));
    return commitChange(ctx.db, change);
  };
}

/**
 * Holds the source row for the rest of the change; not found once it was removed. The row of a
 * removed public page stays, without its confirmation: also when it was listed again since.
 */
export async function holdSource(tx: TenantWriteTx, id: string): Promise<void> {
  const [row] = await tx.query<{ id: string }>(
    `select id::text from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = $2::uuid
        and (kind = 'website' or confirmed_at is not null) for share`,
    [tx.tenantId, id],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
}

/**
 * `commitOf` for the run of one source. A public page is read for the confirmation the run found: a
 * page that was removed and confirmed again meanwhile has a run of its own, and this one ends
 * without a write (`KnowledgeNotFoundError`), as when the page is gone.
 */
function commitFor(ctx: JobContext, source: SourceRow) {
  const commit = commitOf(ctx);
  if (source.kind !== 'public_page') return commit;
  return <T>(change: Change<T>): Promise<T> =>
    commit({
      ...change,
      validate: async (tx) => {
        await change.validate(tx);
        const same = await tx.query(
          `select 1 as same from tenant.knowledge_sources
            where tenant_id = $1::uuid and id = $2::uuid
              and confirmed_at is not distinct from $3::timestamptz`,
          [tx.tenantId, source.id, source.confirmed_at],
        );
        if (same.length === 0) throw new KnowledgeNotFoundError();
      },
    });
}

/** What a run that fails writes; the time too, from which the next try is counted (./refresh.ts). */
const FAILED = `status = 'failed', last_error_code = $3, last_crawl_at = now()`;

/** One change of the source row; `set` is SQL over the row's own columns, `$3` and on. */
function sourceChange(
  ctx: JobContext,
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

/** The source is no longer as the run read it: whoever changed it has a run of their own. */
class ReadingSuperseded extends Error {
  constructor() {
    super('knowledge.crawl: the source changed since the run read it');
    this.name = 'ReadingSuperseded';
  }
}

/**
 * The change that ends a reading: only the reading the run is part of, and only while it is open. A
 * last attempt has closed it itself. Hands over the pages the reading before had found.
 */
function finishChange(
  ctx: JobContext,
  source: SourceRow,
  set: string,
  params: unknown[],
  detail: Json,
  seen: (pagesFound: number) => void = () => {},
): Change<void> {
  const change = sourceChange(ctx, source.id, 'knowledge.crawl.finish', set, params, detail);
  return {
    ...change,
    validate: async (tx) => {
      const [row] = await tx.query<{ status: string; same: boolean; pages_found: number }>(
        `select status, pages_found, crawl_started_at is not distinct from $3::timestamptz as same
           from tenant.knowledge_sources
          where tenant_id = $1::uuid and id = $2::uuid for no key update`,
        [tx.tenantId, source.id, source.crawl_started_at],
      );
      await change.validate(tx);
      const open = ['queued', 'crawling', ...(ctx.lastAttempt ? ['failed'] : [])];
      if (row?.same !== true || !open.includes(row.status)) throw new ReadingSuperseded();
      seen(Number(row.pages_found));
    },
  };
}

/**
 * Ends the run of a source nobody confirmed. A source confirmed since the run read it (by a new
 * request, this run being taken for dead) is left alone: the next attempt reads it.
 */
function refuseUnconfirmed(ctx: JobContext, sourceId: string): Change<void> {
  const change = sourceChange(ctx, sourceId, 'knowledge.crawl.fail', FAILED, [CONFIRM_OWN], {
    status: 'failed',
    code: CONFIRM_OWN,
  });
  return {
    ...change,
    validate: async (tx) => {
      const [row] = await tx.query<{ confirmed: boolean }>(
        `select confirmed_at is not null as confirmed from tenant.knowledge_sources
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, sourceId],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      if (row.confirmed) throw new Error('knowledge.crawl: confirmed meanwhile');
    },
  };
}

/** Ends a run as failed with a code, while the source is as the run read it. */
function failWith(ctx: JobContext, source: SourceRow, code: string): Change<void> {
  const change = sourceChange(ctx, source.id, 'knowledge.crawl.fail', FAILED, [code], {
    status: 'failed',
    code,
  });
  return {
    ...change,
    validate: async (tx) => {
      const [row] = await tx.query<{ version: number }>(
        `select version from tenant.knowledge_sources
          where tenant_id = $1::uuid and id = $2::uuid for no key update`,
        [tx.tenantId, source.id],
      );
      await change.validate(tx);
      if (Number(row?.version) !== Number(source.version)) throw new ReadingSuperseded();
    },
  };
}

/** The gate for a public page: before every request the run's confirmation has to stand still. */
function whileConfirmed(ctx: JobContext, source: SourceRow, gate: Egress): Egress {
  return {
    check: (url, policy) => gate.check(url, policy),
    async request(req, policy) {
      const now = await readSourceRow(ctx.db, source.id);
      if (now?.confirmed !== true || now.confirmed_at !== source.confirmed_at) {
        throw new KnowledgeNotFoundError();
      }
      return gate.request(req, policy);
    },
  };
}

/** Why the one page of a public page was not read; null: it was. */
async function missedCode(db: TenantDb, sourceId: string): Promise<string | null> {
  const [page] = await db.read((tx) =>
    tx.query<{ state: string; error_code: string | null }>(
      `select state, error_code from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid order by fetched_at desc nulls last limit 1`,
      [tx.tenantId, sourceId],
    ),
  );
  if (page?.state === 'read' || page?.state === 'unchanged') return null;
  if (page?.state === 'disallowed' || page?.state === 'off_site') return page.state;
  return page?.error_code ?? CRAWL_FAILED;
}

/** One line for an error the reading goes on after: its name, never its text. */
function logFailed(what: string, ctx: JobContext, sourceId: string, error: unknown): void {
  const code = error instanceof Error ? error.name : 'unknown';
  console.error(`knowledge.${what}.failed`, { tenantId: ctx.tenantId, sourceId, code });
}

/** What a page gives for the profile; null when it was not read or its finds failed. */
function findsOf(
  ctx: JobContext,
  source: SourceRow,
  page: CrawlPage,
  outcome: PageOutcome,
): PageFinds | null {
  if (outcome.state !== 'read' && outcome.state !== 'unchanged') return null;
  const { finalUrl, html, styles, content } = outcome;
  try {
    return onPageRead(
      {
        url: finalUrl,
        address: finalUrl.length <= MAX_PAGE_URL ? finalUrl : page.url,
        html,
        styles,
        structured: content.structured,
        contacts: content.contacts,
        depth: page.depth,
      },
      source.kind === 'public_page' ? 'public' : 'website',
    );
  } catch (error) {
    logFailed('page_finds', ctx, source.id, error);
    return null;
  }
}

/**
 * The pictures of a page read again, with what became of those that were there before. A refused
 * one is new again once the page has another content (`changed`); how often one was tried counts for
 * one reading only.
 */
function withStates(
  pictures: PictureCandidate[],
  before: PictureCandidate[] | null,
  changed: boolean,
): PictureCandidate[] {
  const known = new Map(before?.map((picture) => [picture.src, picture]));
  return pictures.map((picture) => {
    const old = known.get(picture.src);
    if (old === undefined || (changed && old.state === 'refused')) return picture;
    const { state, code, image } = old;
    return { ...picture, state, code, ...(image === undefined ? {} : { image }) };
  });
}

/** Writes a page's finds into its row, which this change wrote just before. */
async function writeFinds(
  tx: TenantWriteTx,
  sourceId: string,
  urlHash: string,
  finds: PageFinds | null,
  changed: boolean,
): Promise<void> {
  const [row] = await tx.query<{ pictures: PictureCandidate[] | null }>(
    `select pictures from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
    [tx.tenantId, sourceId, urlHash],
  );
  await tx.query(
    `update tenant.knowledge_crawl_pages set found = $4::jsonb, pictures = $5::jsonb
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
    [
      tx.tenantId,
      sourceId,
      urlHash,
      finds === null ? null : JSON.stringify(storedFound(finds)),
      finds === null
        ? null
        : JSON.stringify(withStates(finds.pictures, row?.pictures ?? null, changed)),
    ],
  );
}

// ---------- what a source still says (./gone.ts) ----------

type SourceFact = OtherFact & { quote: string };

const FACT_COLUMNS = `id::text, source_id::text, origin, category, title, content, audience, quote,
  page_url, archived_at is null as active`;

/** The facts of a source that keep a quote: the active ones, and those a reading may take up again. */
const factsOfSource = (tx: TenantWriteTx, sourceId: string): Promise<SourceFact[]> =>
  tx.query<SourceFact>(
    `select ${FACT_COLUMNS} from tenant.knowledge_items
      where tenant_id = $1::uuid and source_id = $2::uuid and quote is not null
        and (archived_at is null or (edited_by is null and audience = 'public'
          and origin in ('website', 'public')))
      order by archived_at desc nulls first, position, id`,
    [tx.tenantId, sourceId],
  );

const saidPages = (tx: TenantWriteTx, sourceId: string): Promise<SaidPage[]> =>
  tx.query<SaidPage>(
    `select url_hash, state, says::text[] as says, found ->> 'url' as address, content_hash
       from tenant.knowledge_crawl_pages where tenant_id = $1::uuid and source_id = $2::uuid`,
    [tx.tenantId, sourceId],
  );

/** Makes archived facts active again, those that may be and for which there is room; answers their ids. */
async function takeUpAgain(tx: TenantWriteTx, facts: readonly SourceFact[]): Promise<string[]> {
  if (facts.length === 0) return [];
  await lockActiveItems(tx);
  const others = await tx.query<OtherFact>(
    `select ${FACT_COLUMNS} from tenant.knowledge_items
      where tenant_id = $1::uuid
        and (archived_at is null or (audience <> 'public' and quote is not null))`,
    [tx.tenantId],
  );
  const back: string[] = [];
  let room = MAX_ACTIVE_ITEMS - others.filter(({ active }) => active).length;
  for (const fact of facts) {
    const most = fact.origin === 'public' ? MAX_PUBLIC_FACTS : MAX_WEBSITE_FACTS;
    const used = others.filter(({ active, origin }) => active && origin === fact.origin).length;
    if (room <= 0 || used >= most || !mayComeBack(fact, others)) continue;
    // The conditions again on the row's newest version: a person may have archived it meanwhile.
    const [row] = await tx.query<{ id: string }>(
      `update tenant.knowledge_items
          set archived_at = null, version = version + 1, updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid and archived_at is not null
          and edited_by is null and audience = 'public'
        returning id::text`,
      [tx.tenantId, fact.id],
    );
    if (row === undefined) continue;
    others.push({ ...fact, active: true });
    back.push(row.id);
    room -= 1;
  }
  return back;
}

/** Whether the page could not be read now but may still be there: it goes on speaking for its facts. */
const isHidden = (outcome: PageOutcome): boolean =>
  outcome.state === 'disallowed' || (outcome.state === 'failed' && outcome.gone !== true);

/**
 * The text of a read page its facts are looked for in: what the extraction checks a quote against
 * (`verifyFacts` of `@erp/knowledge`), and of a page longer than that the rest too, because a passage
 * that only moved down is still said. Null: the page was not read.
 */
function textToSearch(outcome: PageOutcome): string | null {
  if (outcome.state !== 'read' && outcome.state !== 'unchanged') return null;
  const { content, html, finalUrl } = outcome;
  const { title, description, text } = content;
  const long = content.truncated ? [longPage(html, finalUrl).text] : [];
  return whole([title ?? '', description ?? '', text, ...long].join('\n'));
}

/**
 * Which facts the page speaks for, given what became of it, and those it takes up again. `text` is
 * that of `textToSearch`; `pages` are the source's rows as they were before a page that is hidden now
 * was recorded.
 */
async function saysOf(
  tx: TenantWriteTx,
  sourceId: string,
  page: CrawlPage,
  outcome: PageOutcome,
  text: string | null,
  pages: readonly SaidPage[],
): Promise<{ says: string[]; back: string[] }> {
  if (isHidden(outcome)) {
    const facts = await factsOfSource(tx, sourceId);
    const row = pages.find(({ url_hash }) => url_hash === page.urlHash);
    const own: SaidPage = row ?? {
      url_hash: page.urlHash,
      state: outcome.state,
      says: null,
      address: null,
      content_hash: null,
    };
    const all = row === undefined ? [...pages, own] : pages;
    const may = facts.filter((fact) => fact.active && maySay(fact, own, all));
    return { says: may.map(({ id }) => id), back: [] };
  }
  if (text === null) return { says: [], back: [] };
  const on = factsOnPage(await factsOfSource(tx, sourceId), text);
  const back = await takeUpAgain(
    tx,
    on.filter(({ active }) => !active),
  );
  return {
    says: [...on.filter(({ active }) => active).map(({ id }) => id), ...back],
    back,
  };
}

/**
 * Archives, in the change that ends a reading, the facts of the source that no page speaks for: none
 * that a person edited or marked internal, none made or changed since the reading was asked for.
 * `doubt`: the pages prove nothing, because fewer than half of those the reading before had found
 * were readable, not all were looked at, or all give the same text (`isWall`).
 */
async function archiveGone(
  tx: TenantWriteTx,
  source: SourceRow,
  pagesFound: number,
  foundBefore: number,
): Promise<{ archived: string[]; doubt: boolean }> {
  const pages = await saidPages(tx, source.id);
  if (pagesFound * 2 < foundBefore || !allLookedAt(pages) || isWall(pages)) {
    return { archived: [], doubt: true };
  }
  // The times are those at which the extraction's change began. One that began before the reading was
  // asked for and came through only after its page was recorded wrote that page's row with its facts,
  // which the page was never asked about: the two rows then have the same last writer.
  const mayGo = `source_id = $2::uuid and origin in ('website', 'public') and audience = 'public'
    and edited_by is null and archived_at is null and quote is not null
    and created_at < $3::timestamptz and updated_at < $3::timestamptz
    and not exists (select 1 from tenant.knowledge_crawl_pages page
      where page.tenant_id = $1::uuid and page.source_id = $2::uuid
        and page.state in ('read', 'unchanged') and page.xmin = knowledge_items.xmin)`;
  const facts = await tx.query<SourceFact>(
    `select ${FACT_COLUMNS} from tenant.knowledge_items where tenant_id = $1::uuid and ${mayGo}`,
    [tx.tenantId, source.id, source.crawl_started_at],
  );
  const gone = facts.filter((fact) => isGone(fact, pages)).map(({ id }) => id);
  if (gone.length === 0) return { archived: [], doubt: false };
  await lockActiveItems(tx);
  const archived = await tx.query<{ id: string }>(
    `update tenant.knowledge_items
        set archived_at = now(), version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and ${mayGo} and id = any($4::uuid[])
      returning id::text`,
    [tx.tenantId, source.id, source.crawl_started_at, gone],
  );
  return { archived: archived.map(({ id }) => id), doubt: false };
}

const itemsChanged = (ids: readonly string[]): OutboxEvent[] =>
  ids.map((id) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } }));

/**
 * The change that ends a reading and archives what the source no longer says; `pagesFound` pages of it
 * were readable. `end` makes the change without that, and is given what hears how many the reading
 * before had found.
 */
function endAndArchive(
  source: SourceRow,
  pagesFound: number,
  end: (seen: (pagesFound: number) => void) => Change<void>,
): Change<void> {
  let foundBefore = 0;
  let gone: Awaited<ReturnType<typeof archiveGone>> = { archived: [], doubt: false };
  const change = end((pages) => {
    foundBefore = pages;
  });
  return {
    ...change,
    apply: async (tx) => {
      await change.apply(tx);
      gone = await archiveGone(tx, source, pagesFound, foundBefore);
    },
    audit: (result) => ({
      ...Object(change.audit(result)),
      ...(gone.archived.length > 0 || gone.doubt ? { archived: gone.archived.length } : {}),
      ...(gone.doubt ? { doubt: true } : {}),
    }),
    events: (result) => [...change.events(result), ...itemsChanged(gone.archived)],
  };
}

/** The store of one source's run: rows of `tenant.knowledge_crawl_pages`. */
function pageStore(ctx: JobContext, source: SourceRow, profile: boolean): CrawlPageStore {
  const sourceId = source.id;
  const commit = commitFor(ctx, source);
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
    async knownOf(urlHashes) {
      const rows = await ctx.db.read((tx) =>
        tx.query<{ url_hash: string }>(
          `select url_hash from tenant.knowledge_crawl_pages
            where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = any($3::text[])`,
          [tx.tenantId, sourceId, urlHashes],
        ),
      );
      return new Set(rows.map((r) => r.url_hash));
    },
    record: (page, outcome, links) => {
      const finds = profile ? findsOf(ctx, source, page, outcome) : undefined;
      const text = profile ? textToSearch(outcome) : null;
      return commit(pageChange(ctx, source, page, outcome, links, finds, text));
    },
  };
}

/** Half of a character pair, which the database refuses in JSON: a text cut inside one ends on it. */
const HALF_PAIR = /\p{Surrogate}/gu;
const whole = (text: string) => text.replaceAll(HALF_PAIR, '\ufffd');

/** Writes the links the source does not know yet as pages to read; answers how many were new. */
async function addLinks(tx: TenantWriteTx, sourceId: string, links: CrawlLink[]): Promise<number> {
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
}

/**
 * The change that records one page: its row, its new links and its events; with `finds` (null: the
 * page gives none) also what it says for the profile and, from its `text`, which facts it speaks for.
 */
function pageChange(
  ctx: JobContext,
  source: SourceRow,
  page: CrawlPage,
  outcome: PageOutcome,
  links: CrawlLink[],
  finds: PageFinds | null | undefined,
  text: string | null,
): Change<number> {
  const sourceId = source.id;
  const read = outcome.state === 'read' || outcome.state === 'unchanged';
  const contentHash = read ? outcome.contentHash : null;
  const code = outcome.state === 'failed' ? outcome.code.slice(0, 64) : null;
  let back: string[] = [];
  return {
    actor: ctx.actor,
    action: 'knowledge.crawl.page',
    object: { kind: 'knowledge_source', id: sourceId },
    authorize: async () => {},
    validate: (tx) => holdSource(tx, sourceId),
    apply: async (tx) => {
      const hidden = finds !== undefined && isHidden(outcome);
      const pages = hidden ? await saidPages(tx, sourceId) : [];
      await tx.query(
        `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state,
           depth, fetched_at, content_hash, error_code)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, now(), $7, $8)
         on conflict (tenant_id, source_id, url_hash) do update
           set state = excluded.state, fetched_at = excluded.fetched_at,
               content_hash = coalesce(excluded.content_hash,
                 tenant.knowledge_crawl_pages.content_hash),
               error_code = excluded.error_code, says = null`,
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
      if (finds !== undefined) {
        await writeFinds(tx, sourceId, page.urlHash, finds, outcome.state === 'read');
      }
      const added = links.length === 0 ? 0 : await addLinks(tx, sourceId, links);
      // Last: every page row is written before the knowledge lock (the head of ./profile.ts).
      if (finds !== undefined) {
        const said = await saysOf(tx, sourceId, page, outcome, text, pages);
        back = said.back;
        await tx.query(
          `update tenant.knowledge_crawl_pages set says = $4::uuid[]
            where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3`,
          [tx.tenantId, sourceId, page.urlHash, said.says],
        );
      }
      return added;
    },
    audit: (added) => ({
      urlHash: page.urlHash,
      state: outcome.state,
      ...(code === null ? {} : { code }),
      links: added,
      ...(back.length === 0 ? {} : { back: back.length }),
    }),
    events: () => {
      const events: OutboxEvent[] = [
        { topic: KNOWLEDGE_PAGE_RECORDED, payload: { sourceId, urlHash: page.urlHash } },
        ...itemsChanged(back),
      ];
      if (outcome.state === 'read' && outcome.content.text.length >= MIN_PAGE_CHARS) {
        events.push({
          topic: KNOWLEDGE_PAGE_CHANGED,
          payload: {
            sourceId,
            urlHash: page.urlHash,
            contentHash: outcome.contentHash,
            url: outcome.finalUrl,
            title: outcome.content.title === null ? null : whole(outcome.content.title),
            description:
              outcome.content.description === null ? null : whole(outcome.content.description),
            text: whole(outcome.content.text),
            origin: source.kind === 'public_page' ? 'public' : 'website',
            audience: 'public',
            fileId: null,
            page: null,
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

/** Whether a page of the reading holds a picture nobody tried yet. */
async function hasNewPictures(db: TenantDb, sourceId: string): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 as there from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid and state in ('read', 'unchanged')
          and pictures @> '[{"state":"new"}]'::jsonb limit 1`,
      [tx.tenantId, sourceId],
    ),
  );
  return rows.length > 0;
}

/**
 * Joins the finds of all pages into the profile, for the audit row of the finish: the names of the
 * fields written and of those pages differ about, or `failed`. Only a run that is cut off throws:
 * the next one does it again.
 */
async function profileOfRun(ctx: JobContext, sourceId: string): Promise<Json> {
  if (ctx.signal.aborted) throw new Error('knowledge.crawl: run cut off');
  try {
    const { changed, questions } = await saveFinds(ctx.db, ctx.actor);
    return { changed, questions: questions.map(({ field }) => field) };
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    logFailed('finds', ctx, sourceId, error);
    return 'failed';
  }
}

/** Lists the pages elsewhere that the website names; an error of it is one line in the log. */
async function suggestAfter(ctx: JobContext, sourceId: string, max: number): Promise<void> {
  if (ctx.signal.aborted) throw new Error('knowledge.crawl: run cut off');
  try {
    await suggestPublicPages(ctx.db, ctx.actor, max);
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    logFailed('public_pages', ctx, sourceId, error);
  }
}

/**
 * The handler of `knowledge.crawl` for the event `job.knowledge.crawl { sourceId }`: one slice,
 * then `{ again: {} }` while pages remain. The end sets the source `ready` (with `pages_found`,
 * `last_crawl_at`, and no error, or `ai_off` while the setting `ai.sends` lets no page go to the
 * extraction); a blocked run sets it `failed` with the code of its robots.txt, a run of a source
 * nobody confirmed, with the feature `knowledge.profile`, with `knowledge_confirm_own`. A public page
 * nobody confirmed ends so whatever the features say, one whose address is refused with that code. A
 * source on a host of our own ends as `own_site`, at whichever slice it is found to be one.
 */
export async function runKnowledgeCrawl(
  ctx: JobContext,
  options: CrawlJobOptions = {},
): Promise<JobResult> {
  const sourceId = sourceIdOf(ctx.event?.payload);
  if (sourceId === null) return;
  const source = await readSourceRow(ctx.db, sourceId);
  if (source === null || (source.status !== 'queued' && source.status !== 'crawling')) return;
  const commit = commitFor(ctx, source);
  const isPublic = source.kind === 'public_page';

  try {
    if (await isOwnSite(siteOf(source.url)?.host ?? '')) {
      await commit(failWith(ctx, source, OWN_SITE));
      return;
    }
    if (isPublic) {
      if (!source.confirmed) {
        await commit(refuseUnconfirmed(ctx, sourceId));
        return;
      }
      // The website may have been added after the page was confirmed.
      const [website] = await listSources(ctx.db);
      const allowed = publicPageAllowed(source.url, website?.url ?? null);
      if (!allowed.ok) {
        await commit(failWith(ctx, source, allowed.code));
        return;
      }
    }
    if (ctx.lastAttempt) await commit(failWith(ctx, source, CRAWL_FAILED));
    const state = await sharedRuntime.get(ctx.tenantId);
    // With the feature a source needs a confirmation and gives the profile.
    const profile = state?.features.includes(PROFILE_FEATURE) === true;
    if (isPublic && !profile) {
      if (!ctx.lastAttempt) await commit(failWith(ctx, source, CRAWL_FAILED));
      return;
    }
    if (profile && !source.confirmed) {
      await commit(refuseUnconfirmed(ctx, sourceId));
      return;
    }
    if (!ctx.lastAttempt && source.status === 'queued') {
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
        : await crawlSlice(site, pageStore(ctx, source, profile), {
            gate: isPublic ? whileConfirmed(ctx, source, egress()) : egress(),
            policy: sitePolicy(site),
            userAgent: crawlUserAgent(),
            signal: ctx.signal,
            limits: { ...options.limits, ...(isPublic ? ONE_PAGE : {}) },
            ...(profile && !isPublic ? { styles: styleSheetsOf, sitemap: true } : {}),
          });

    if (result.blocked !== undefined) {
      await commit(
        finishChange(
          ctx,
          source,
          `status = 'failed', last_error_code = $3, last_crawl_at = now()`,
          [result.blocked.slice(0, 64)],
          { status: 'failed', code: result.blocked },
        ),
      );
      return;
    }
    const missed = result.finished && isPublic ? await missedCode(ctx.db, sourceId) : null;
    if (missed !== null) {
      // No page was readable, so the first time proves nothing: only the next one, when the reading
      // before had found none either, archives the facts of a page that is still gone.
      await commit(
        endAndArchive(source, 0, (seen) =>
          finishChange(
            ctx,
            source,
            `status = 'failed', last_error_code = $3, last_crawl_at = now(), pages_found = 0`,
            [missed.slice(0, 64)],
            { status: 'failed', code: missed },
            seen,
          ),
        ),
      );
      return;
    }
    if (result.finished) {
      // Before the change that ends the run, so a run cut off between the two does it again.
      const finds = profile ? await profileOfRun(ctx, sourceId) : undefined;
      if (profile && !isPublic) {
        const { knowledgePublicPages } = fairUseOf(state.limits);
        await suggestAfter(ctx, sourceId, knowledgePublicPages);
      }
      const found = await pagesFound(ctx.db, sourceId);
      const code = (await mayLeave(ctx.db, extractReader)) === 'nothing' ? AI_OFF : null;
      const pictures = profile && !isPublic && (await hasNewPictures(ctx.db, sourceId));
      const ready = (seen?: (pagesFound: number) => void) =>
        finishChange(
          ctx,
          source,
          `status = 'ready', pages_found = $3, last_crawl_at = now(), last_error_code = $4`,
          [found, code],
          {
            status: 'ready',
            pagesFound: found,
            ...(code === null ? {} : { code }),
            ...(finds === undefined ? {} : { finds }),
          },
          seen,
        );
      const finish = profile ? endAndArchive(source, found, ready) : ready();
      // Without the finds in the profile there is nothing to tell what is still to be asked.
      const asks = finds !== undefined && finds !== 'failed';
      let asked: OutboxEvent[] = [];
      await commit({
        ...finish,
        validate: async (tx) => {
          // Before the source's row (the order stands at the head of ./profile.ts).
          if (asks) await lockSources(tx);
          await finish.validate(tx);
        },
        apply: async (tx) => {
          // The knowledge lock before the question lock, as the head of ./questions.ts wants it.
          await finish.apply(tx);
          if (asks) asked = await askAfterReading(tx, ctx.actor, await standingFinds(tx));
        },
        events: (result) => [
          ...finish.events(result),
          ...asked,
          ...(pictures ? [jobEvent(KNOWLEDGE_PICTURES_JOB, { sourceId })] : []),
        ],
      });
      return;
    }
    // A last attempt has closed the source already: what it read stays, the rest waits for a
    // new request.
    if (ctx.lastAttempt) return;
    return { again: {} };
  } catch (error) {
    // The source was removed while the run read its pages: nothing is left to write.
    if (error instanceof KnowledgeNotFoundError || error instanceof ReadingSuperseded) return;
    throw error;
  }
}
