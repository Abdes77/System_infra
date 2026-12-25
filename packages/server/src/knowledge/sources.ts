// The websites a tenant lets the crawl read (docs/design/part-37.md section 3; autobuild/SPEC.md
// Q37.5): rows of `tenant.knowledge_sources`, read through the tenant read transaction and changed
// only through `commitChange` (audit `knowledge.source.add|crawl|remove`, event
// `knowledge.source.updated { id }`). A tenant has one source. Its address is checked by the gate
// when it is added (`egress().check` with the site policy: the platform's block list and own
// domains, IP literals, private names, ports), so a crawl never starts on an address the gate
// refuses. Adding a source or asking for a crawl queues the job `knowledge.crawl` in the same
// change; a crawl under way (queued or crawling, started less than 30 minutes ago) is not asked
// again. Removing a source deletes its pages and archives the website facts no person edited.
// Adapted from `requestWebsiteCrawl` of packages/knowledge/src/crawl/job.ts of the owner's
// repository (THIRD_PARTY.md): the open-run check reads the source row, not an import run.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { egress } from '../adapters/egress.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';
import { KNOWLEDGE_ITEM_CHANGED } from './items.ts';
import { siteOf, sitePolicy } from './site.ts';

/** The topic of every change of a source; its payload is `{ id }` only. */
export const KNOWLEDGE_SOURCE_UPDATED = 'knowledge.source.updated';
/** The job that reads a source's website, slice by slice. */
export const KNOWLEDGE_CRAWL_JOB = 'knowledge.crawl';
/** A crawl queued or under way for longer than this is taken for dead. */
export const CRAWL_STALE_MINUTES = 30;
/** The longest start address the table keeps. */
export const MAX_SOURCE_URL = 300;

export type KnowledgeSourceStatus = 'idle' | 'queued' | 'crawling' | 'ready' | 'failed';

/** One row of `tenant.knowledge_sources`, its columns in camelCase. */
export interface KnowledgeSource {
  id: string;
  kind: 'website';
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
}

const COLUMNS = `id::text, kind, url, host, status, crawl_started_at, last_crawl_at,
  last_error_code, pages_found, version, created_at, updated_at, created_by::text,
  updated_by::text`;

type SourceSqlRow = {
  id: string;
  kind: 'website';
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

/** Takes the tenant's source lock for the rest of the write transaction (one source per tenant). */
async function lockSources(tx: TenantWriteTx): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_sources'))`, [
    tx.tenantId,
  ]);
}

/** Locks the source row; not found when the tenant has no source of that id. */
async function lockSource(tx: TenantWriteTx, id: string): Promise<SourceSqlRow> {
  const [row] = await tx.query<SourceSqlRow>(
    `select ${COLUMNS} from tenant.knowledge_sources
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
  if (row === undefined) throw new KnowledgeNotFoundError();
  return row;
}

// ---------- read ----------

/** The tenant's sources, oldest first. */
export async function listSources(db: TenantDb): Promise<KnowledgeSource[]> {
  const rows = await db.read((tx) =>
    tx.query<SourceSqlRow>(
      `select ${COLUMNS} from tenant.knowledge_sources where tenant_id = $1::uuid
        order by created_at, id`,
      [tx.tenantId],
    ),
  );
  return rows.map(toSource);
}

/** One source of the tenant, or null. */
export async function readSource(db: TenantDb, id: string): Promise<KnowledgeSource | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<SourceSqlRow>(
      `select ${COLUMNS} from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id.toLowerCase()],
    ),
  );
  return row ? toSource(row) : null;
}

// ---------- add ----------

/**
 * Adds the tenant's website and queues its first crawl in the same change. Refused with
 * `ValidationError`: `knowledge_url_refused` (message: the gate's code) when the address is no
 * website the gate would call, `knowledge_one_source` when the tenant has a source already.
 */
export async function addSource(
  db: TenantDb,
  actor: Actor,
  input: { url: string },
): Promise<KnowledgeSource> {
  const raw = typeof input?.url === 'string' ? input.url : '';
  const site = siteOf(raw);
  if (site === null) {
    refuseUrl(/^\s*[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? 'scheme' : 'host_not_allowed');
  }
  const checked = egress().check(site.url, sitePolicy(site));
  if (!checked.ok) refuseUrl(checked.code);
  if ([...site.url].length > MAX_SOURCE_URL) refuseUrl('too_long');

  const id = newId();
  return commitChange(db, {
    actor,
    action: 'knowledge.source.add',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockSources(tx);
      const [row] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.knowledge_sources where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
      if (Number(row?.n ?? 0) > 0) {
        throw new ValidationError([{ path: 'url', code: 'knowledge_one_source' }]);
      }
    },
    apply: async (tx) => {
      const [row] = await tx.query<SourceSqlRow>(
        `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status,
           crawl_started_at, created_by, updated_by)
         values ($1::uuid, $2::uuid, 'website', $3, $4, 'queued', now(), $5::uuid, $5::uuid)
         returning ${COLUMNS}`,
        [tx.tenantId, id, site.url, site.host, actor.userId],
      );
      return toSource(row as SourceSqlRow);
    },
    audit: (source) => ({ host: source.host, status: source.status }),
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
 * than `CRAWL_STALE_MINUTES` ago; an older one is taken for dead.
 */
export async function requestCrawl(
  db: TenantDb,
  actor: Actor,
  input: { id: string },
): Promise<KnowledgeSource> {
  const id = idOf(input?.id);
  return commitChange(db, {
    actor,
    action: 'knowledge.source.crawl',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockSource(tx, id);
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
    },
    apply: async (tx) => {
      await tx.query(
        `update tenant.knowledge_crawl_pages set state = 'queued'
          where tenant_id = $1::uuid and source_id = $2::uuid and state <> 'queued'`,
        [tx.tenantId, id],
      );
      const [row] = await tx.query<SourceSqlRow>(
        `update tenant.knowledge_sources
            set status = 'queued', crawl_started_at = now(), last_error_code = null,
                updated_by = coalesce($3::uuid, updated_by), version = version + 1,
                updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, id, actor.userId],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return toSource(row);
    },
    audit: (source) => ({ status: source.status }),
    events: () => [
      { topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id } },
      jobEvent(KNOWLEDGE_CRAWL_JOB, { sourceId: id }),
    ],
  });
}

// ---------- remove ----------

/**
 * Removes the source at its expected version: its pages are deleted and its website facts that
 * no person edited (`edited_by is null`) are archived; facts a person edited stay as they are. An
 * unknown id is `KnowledgeNotFoundError`, a stale version `KnowledgeConflictError`. A crawl still
 * under way finds the source gone and ends without a write.
 */
export async function removeSource(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number },
): Promise<{ id: string; archivedItems: number }> {
  const id = idOf(input?.id);
  let archived: string[] = [];
  return commitChange(db, {
    actor,
    action: 'knowledge.source.remove',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      const row = await lockSource(tx, id);
      if (Number(row.version) !== input.expectedVersion) throw new KnowledgeConflictError();
    },
    apply: async (tx) => {
      await tx.query(
        `delete from tenant.knowledge_crawl_pages where tenant_id = $1::uuid and source_id = $2::uuid`,
        [tx.tenantId, id],
      );
      const items = await tx.query<{ id: string }>(
        `update tenant.knowledge_items
            set archived_at = now(), version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and source_id = $2::uuid and origin = 'website'
            and edited_by is null and archived_at is null
          returning id::text`,
        [tx.tenantId, id],
      );
      archived = items.map((r) => r.id);
      await tx.query(
        `delete from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
      return { id, archivedItems: archived.length };
    },
    // `validate` locked the row at this version. A tenant restore that brings the source back
    // reads it here (`REMOVALS` of the restore, docs/DECISIONS.md KR3-18).
    audit: (result) => ({ archivedItems: result.archivedItems, version: input.expectedVersion }),
    events: () => [
      { topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id } },
      ...archived.map((itemId) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id: itemId } })),
    ],
  });
}
