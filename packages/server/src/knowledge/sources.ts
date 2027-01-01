// The websites a tenant lets the crawl read (docs/design/part-37.md section 3; autobuild/SPEC.md
// Q37.5): rows of `tenant.knowledge_sources`, read through the tenant read transaction and changed
// only through `commitChange` (audit `knowledge.source.add|crawl|remove`, event
// `knowledge.source.updated { id }`). A tenant has one source. Its address is checked by the gate
// when it is added (`egress().check` with the site policy: the platform's block list and own
// domains, IP literals, private names, ports), so a crawl never starts on an address the gate
// refuses. Adding a source or asking for a crawl queues the job `knowledge.crawl` in the same
// change; a crawl under way (queued or crawling, started less than 30 minutes ago) is not asked
// again. Where the caller says so (`mustConfirm`: the tenant has the feature `knowledge.profile`), a
// website is only added or read once an administrator said that it is the business's own
// (Q45.1107); `confirmed_at` and `confirmed_by` keep that for as long as the source is there.
// A website this platform made is no source (./own-site.ts): it is not added, and a source that has
// become one is not read: asking for it ends it as `failed` (`own_site`), with what it gave left there.
// The table also holds public pages about the business (`public_page`): every function here is for
// one kind, the website unless told otherwise, and a source of the other kind is not there.
// Removing a source deletes its pages, archives the website facts no person edited and clears the
// website's pictures away but the logo a person chose (./pictures.ts).
// Adapted from `requestWebsiteCrawl` of packages/knowledge/src/crawl/job.ts of the owner's
// repository (THIRD_PARTY.md): the open-run check reads the source row, not an import run.
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { egress } from '../adapters/egress.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';
import { KNOWLEDGE_ITEM_CHANGED, lockActiveItems } from './items.ts';
import { isOwnSite, OWN_SITE } from './own-site.ts';
import { clearEvents, dropWebsitePictures } from './pictures.ts';
import { forgetWebsiteText } from './public-pages-restore.ts';
import { givenBy } from './public-pages-values.ts';
import { siteOf, sitePolicy } from './site.ts';

/** The topic of every change of a source; its payload is `{ id }` only. */
export const KNOWLEDGE_SOURCE_UPDATED = 'knowledge.source.updated';
/** The job that reads a source's website, slice by slice. */
export const KNOWLEDGE_CRAWL_JOB = 'knowledge.crawl';
/** A crawl queued or under way for longer than this is taken for dead. */
export const CRAWL_STALE_MINUTES = 30;
/** The refusal of a source nobody confirmed as the business's own, and the error of its reading. */
export const CONFIRM_OWN = 'knowledge_confirm_own';
/** The longest start address the table keeps. */
export const MAX_SOURCE_URL = 300;

export type KnowledgeSourceStatus = 'idle' | 'queued' | 'crawling' | 'ready' | 'failed';

export type KnowledgeSourceKind = 'website' | 'public_page';

/** One row of `tenant.knowledge_sources`, its columns in camelCase. */
export interface KnowledgeSource {
  id: string;
  kind: KnowledgeSourceKind;
  url: string;
  host: string;
  status: KnowledgeSourceStatus;
  crawlStartedAt: Date | null;
  lastCrawlAt: Date | null;
  lastErrorCode: string | null;
  pagesFound: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
  /** When an administrator said that the source is the business's own; null: nobody did. */
  confirmedAt: Date | null;
}

const COLUMNS = `id::text, kind, url, host, status, crawl_started_at, last_crawl_at,
  last_error_code, pages_found, version, created_at, updated_at, created_by::text,
  updated_by::text, confirmed_at`;

type SourceSqlRow = {
  id: string;
  kind: KnowledgeSourceKind;
  url: string;
  host: string;
  status: KnowledgeSourceStatus;
  crawl_started_at: Date | null;
  last_crawl_at: Date | null;
  last_error_code: string | null;
  pages_found: number;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  confirmed_at: Date | null;
};

function toSource(r: SourceSqlRow): KnowledgeSource {
  return {
    id: r.id,
    kind: r.kind,
    url: r.url,
    host: r.host,
    status: r.status,
    crawlStartedAt: r.crawl_started_at,
    lastCrawlAt: r.last_crawl_at,
    lastErrorCode: r.last_error_code,
    pagesFound: Number(r.pages_found),
    version: Number(r.version),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    confirmedAt: r.confirmed_at,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id as stored, or the not-found error for anything that is not a UUID. */
function idOf(id: unknown): string {
  if (typeof id !== 'string' || !UUID.test(id)) throw new KnowledgeNotFoundError();
  return id.toLowerCase();
}

/** The refusal of an address: `knowledge_url_refused` with the gate's code as its message. */
function refuseUrl(code: string): never {
  throw new ValidationError([{ path: 'url', code: 'knowledge_url_refused', message: code }]);
}

/** The refusal of a source nobody confirmed. */
function refuseUnconfirmed(): never {
  throw new ValidationError([{ path: 'own', code: CONFIRM_OWN }]);
}

/**
 * Takes the tenant's source lock for the rest of the write transaction: one website per tenant, and
 * the limit of public pages (./public-pages.ts).
 */
export async function lockSources(tx: TenantWriteTx): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_sources'))`, [
    tx.tenantId,
  ]);
}

/** Locks the source row; not found when the tenant has no source of that id and kind. */
async function lockSource(
  tx: TenantWriteTx,
  id: string,
  kind: KnowledgeSourceKind,
): Promise<SourceSqlRow> {
  const [row] = await tx.query<SourceSqlRow>(
    `select ${COLUMNS} from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = $2::uuid and kind = $3 for update`,
    [tx.tenantId, id, kind],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
  return row;
}

// ---------- read ----------

/** The tenant's sources of one kind, oldest first. */
export async function listSources(
  db: TenantDb,
  { kind = 'website' }: { kind?: KnowledgeSourceKind } = {},
): Promise<KnowledgeSource[]> {
  const rows = await db.read((tx) =>
    tx.query<SourceSqlRow>(
      `select ${COLUMNS} from tenant.knowledge_sources
        where tenant_id = $1::uuid and kind = $2
        order by created_at, id`,
      [tx.tenantId, kind],
    ),
  );
  return rows.map(toSource);
}

/** One source of the tenant, or null; one of the other kind is null too. */
export async function readSource(
  db: TenantDb,
  id: string,
  { kind = 'website' }: { kind?: KnowledgeSourceKind } = {},
): Promise<KnowledgeSource | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<SourceSqlRow>(
      `select ${COLUMNS} from tenant.knowledge_sources
        where tenant_id = $1::uuid and id = $2::uuid and kind = $3`,
      [tx.tenantId, id.toLowerCase(), kind],
    ),
  );
  return row ? toSource(row) : null;
}

// ---------- add ----------

/**
 * Adds the tenant's website and queues its first crawl in the same change. Refused with
 * `ValidationError`: `knowledge_url_refused` (message: the gate's code, or `own_site`) when the
 * address is no website the gate would call or one of our own, `knowledge_one_source` when the tenant has a website already, and
 * with `mustConfirm` `knowledge_confirm_own` without `own`. Without `mustConfirm`, `own` says
 * nothing and is not kept.
 */
export async function addSource(
  db: TenantDb,
  actor: Actor,
  input: { url: string; own?: boolean | undefined; mustConfirm?: boolean },
): Promise<KnowledgeSource> {
  const raw = typeof input?.url === 'string' ? input.url : '';
  const site = siteOf(raw);
  if (site === null) {
    refuseUrl(/^\s*[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? 'scheme' : 'host_not_allowed');
  }
  if (await isOwnSite(site.host)) refuseUrl(OWN_SITE);
  const checked = egress().check(site.url, sitePolicy(site));
  if (!checked.ok) refuseUrl(checked.code);
  if ([...site.url].length > MAX_SOURCE_URL) refuseUrl('too_long');

  const id = newId();
  const confirms = input.mustConfirm === true && input.own === true;
  return commitChange(db, {
    actor,
    action: 'knowledge.source.add',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockSources(tx);
      const [row] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.knowledge_sources
          where tenant_id = $1::uuid and kind = 'website'`,
        [tx.tenantId],
      );
      if (Number(row?.n ?? 0) > 0) {
        throw new ValidationError([{ path: 'url', code: 'knowledge_one_source' }]);
      }
      if (input.mustConfirm === true && !confirms) refuseUnconfirmed();
    },
    apply: async (tx) => {
      const [row] = await tx.query<SourceSqlRow>(
        `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status,
           crawl_started_at, created_by, updated_by, confirmed_at, confirmed_by)
         values ($1::uuid, $2::uuid, 'website', $3, $4, 'queued', now(), $5::uuid, $5::uuid,
           case when $6::boolean then now() end, case when $6::boolean then $5::uuid end)
         returning ${COLUMNS}`,
        [tx.tenantId, id, site.url, site.host, actor.userId, confirms],
      );
      return toSource(row as SourceSqlRow);
    },
    audit: (source) => ({
      host: source.host,
      status: source.status,
      ...(confirms ? { confirmed: true } : {}),
    }),
    events: () => [
      { topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id } },
      jobEvent(KNOWLEDGE_CRAWL_JOB, { sourceId: id }),
    ],
  });
}

// ---------- crawl ----------

/**
 * Asks for the source's website to be read again: every page back to `queued` (its content hash
 * kept, so an unchanged page is not extracted again) and the job queued in the same change.
 * Refused with `knowledge_crawl_running` while a crawl is queued or under way and started less
 * than `CRAWL_STALE_MINUTES` ago; an older one is taken for dead. With `mustConfirm` a source nobody
 * confirmed yet is refused with `knowledge_confirm_own` without `own`, and with it confirmed in the
 * same change; one that is confirmed is not asked again. With `expectedVersion` a source that changed
 * since it was read is `KnowledgeConflictError`.
 * A source on a host of our own is asked for nothing, and needs no confirmation: the change makes it
 * `failed` with `own_site`, queues no job, and the source is answered as it then is.
 */
export async function requestCrawl(
  db: TenantDb,
  actor: Actor,
  input: {
    id: string;
    own?: boolean | undefined;
    mustConfirm?: boolean;
    kind?: KnowledgeSourceKind;
    expectedVersion?: number;
    /** Runs first in the change, before the source is locked; what it throws refuses the request. */
    first?: (tx: TenantWriteTx) => Promise<void>;
  },
): Promise<KnowledgeSource> {
  const id = idOf(input?.id);
  const kind = input.kind ?? 'website';
  // Before the change: whose host it is may be asked elsewhere, and no transaction waits for that.
  const host = (await readSource(db, id, { kind }))?.host;
  const ours = host !== undefined && (await isOwnSite(host));
  let confirms = false;
  return commitChange(db, {
    actor,
    action: 'knowledge.source.crawl',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      await input.first?.(tx);
      const source = await lockSource(tx, id, kind);
      // Another address than the one asked about: a public page taken off the list and listed anew.
      if (source.host !== host) throw new KnowledgeConflictError();
      if (input.expectedVersion !== undefined && Number(source.version) !== input.expectedVersion) {
        throw new KnowledgeConflictError();
      }
      const [row] = await tx.query<{ running: boolean }>(
        `select status in ('queued', 'crawling')
            and coalesce(crawl_started_at, '-infinity'::timestamptz)
                > now() - make_interval(mins => $3::int) as running
           from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, CRAWL_STALE_MINUTES],
      );
      if (row?.running === true) {
        throw new ValidationError([{ path: 'id', code: 'knowledge_crawl_running' }]);
      }
      confirms = input.mustConfirm === true && source.confirmed_at === null;
      if (ours) confirms &&= input.own === true;
      else if (confirms && input.own !== true) refuseUnconfirmed();
    },
    apply: async (tx) => {
      if (ours) return closeOwnSite(tx, actor, id, confirms);
      await tx.query(
        `update tenant.knowledge_crawl_pages set state = 'queued'
          where tenant_id = $1::uuid and source_id = $2::uuid and state <> 'queued'`,
        [tx.tenantId, id],
      );
      const [row] = await tx.query<SourceSqlRow>(
        `update tenant.knowledge_sources
            set status = 'queued', crawl_started_at = now(), last_error_code = null,
                updated_by = coalesce($3::uuid, updated_by),
                confirmed_at = case when $4::boolean then now() else confirmed_at end,
                confirmed_by = case when $4::boolean then $3::uuid else confirmed_by end,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, id, actor.userId, confirms],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return toSource(row);
    },
    audit: (source) => ({
      status: source.status,
      ...(ours ? { code: OWN_SITE } : {}),
      ...(confirms ? { confirmed: true } : {}),
    }),
    events: () => [
      { topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id } },
      ...(ours ? [] : [jobEvent(KNOWLEDGE_CRAWL_JOB, { sourceId: id })]),
    ],
  });
}

/** Closes a source that is a website of this platform; its pages and what they gave stay. */
async function closeOwnSite(
  tx: TenantWriteTx,
  actor: Actor,
  id: string,
  confirms: boolean,
): Promise<KnowledgeSource> {
  const [row] = await tx.query<SourceSqlRow>(
    `update tenant.knowledge_sources
        set status = 'failed', last_error_code = $5,
            updated_by = coalesce($3::uuid, updated_by),
            confirmed_at = case when $4::boolean then now() else confirmed_at end,
            confirmed_by = case when $4::boolean then $3::uuid else confirmed_by end,
            version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid
      returning ${COLUMNS}`,
    [tx.tenantId, id, actor.userId, confirms, OWN_SITE],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
  return toSource(row);
}

// ---------- remove ----------

/** Deletes the pages of a source; before the knowledge lock, as every extraction takes the two. */
async function deletePages(tx: TenantWriteTx, id: string): Promise<void> {
  await tx.query(
    `delete from tenant.knowledge_crawl_pages where tenant_id = $1::uuid and source_id = $2::uuid`,
    [tx.tenantId, id],
  );
}

/**
 * Before the facts of a public page go: the website is to say again what was not stored beside them
 * (`forgetWebsiteText`). It costs at most one extraction a page of the website, in its next reading and
 * within the tenant's AI allowance of that day: a page it leaves out has no hash and is read again.
 * Pages are written before the knowledge lock is taken, so this comes before `archiveFacts`.
 */
async function uncoverWebsite(tx: TenantWriteTx, id: string): Promise<void> {
  const facts = await tx.query(
    `select 1 as there from tenant.knowledge_items
      where tenant_id = $1::uuid and source_id = $2::uuid and origin = 'public'
        and edited_by is null and archived_at is null limit 1`,
    [tx.tenantId, id],
  );
  if (facts.length === 0) return;
  // Held against a new reading, which writes all these pages too.
  await tx.query(
    `select id from tenant.knowledge_sources
      where tenant_id = $1::uuid and kind = 'website' order by created_at, id for share`,
    [tx.tenantId],
  );
  await forgetWebsiteText(tx);
}

/** Archives the facts read at a source that no person edited; answers their ids. */
async function archiveFacts(
  tx: TenantWriteTx,
  id: string,
  kind: KnowledgeSourceKind,
): Promise<string[]> {
  const items = await tx.query<{ id: string }>(
    `update tenant.knowledge_items
        set archived_at = now(), version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and source_id = $2::uuid and origin = $3
        and edited_by is null and archived_at is null
      returning id::text`,
    [tx.tenantId, id, kind === 'public_page' ? 'public' : 'website'],
  );
  return items.map((r) => r.id);
}

/**
 * Takes back what was read at a public page, inside the change that removes it (./public-pages.ts)
 * and holds the source lock: what it gave the profile, its page rows, and its facts.
 */
export async function dropPublicReading(
  tx: TenantWriteTx,
  actor: Actor,
  page: { id: string; url: string; confirmed: boolean },
): Promise<{ archived: string[]; events: OutboxEvent[] }> {
  const takeBack = await givenBy(tx, actor, page);
  await deletePages(tx, page.id);
  await uncoverWebsite(tx, page.id);
  await lockActiveItems(tx);
  const archived = await archiveFacts(tx, page.id, 'public_page');
  // Last: the profile's row is locked after all others (./profile.ts).
  return { archived, events: await takeBack() };
}

/**
 * Removes the source at its expected version: its pages are deleted and the facts read there that
 * no person edited (`edited_by is null`) are archived; facts a person edited stay as they are. The
 * pictures of a website are hidden, but for the one a person chose as the logo; what a public page
 * gave the business profile goes. An
 * unknown id is `KnowledgeNotFoundError`, a stale version `KnowledgeConflictError`. A crawl still
 * under way finds the source gone and ends without a write.
 */
export async function removeSource(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; kind?: KnowledgeSourceKind },
): Promise<{ id: string; archivedItems: number }> {
  const id = idOf(input?.id);
  const kind = input.kind ?? 'website';
  let archived: string[] = [];
  let pictures: { cleared: string[]; removed: string[] } = { cleared: [], removed: [] };
  let source: SourceSqlRow;
  let profile: OutboxEvent[] = [];
  return commitChange(db, {
    actor,
    action: 'knowledge.source.remove',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      if (kind === 'public_page') await lockSources(tx);
      source = await lockSource(tx, id, kind);
      if (Number(source.version) !== input.expectedVersion) throw new KnowledgeConflictError();
    },
    apply: async (tx) => {
      if (kind === 'public_page') {
        const page = { id, url: source.url, confirmed: source.confirmed_at !== null };
        ({ archived, events: profile } = await dropPublicReading(tx, actor, page));
      } else {
        await deletePages(tx, id);
        // Under the knowledge lock, which is taken before a fact's row (./items.ts).
        await lockActiveItems(tx);
        pictures = await dropWebsitePictures(tx);
        archived = await archiveFacts(tx, id, kind);
      }
      await tx.query(
        `delete from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
      return { id, archivedItems: archived.length };
    },
    // `validate` locked the row at this version. A tenant restore that brings the source back
    // reads it here (`REMOVALS` of the restore, docs/DECISIONS.md KR3-18).
    audit: (result) => ({
      archivedItems: result.archivedItems,
      version: input.expectedVersion,
      ...(pictures.cleared.length > 0 ? { clearedPictures: pictures.cleared.length } : {}),
      ...(pictures.removed.length > 0 ? { removedPictures: pictures.removed.length } : {}),
    }),
    events: () => [
      { topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id } },
      ...archived.map((itemId) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id: itemId } })),
      ...clearEvents([...pictures.cleared, ...pictures.removed]),
      ...profile,
    ],
  });
}
