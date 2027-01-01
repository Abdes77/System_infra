// Archives what a source no longer says (Q45.1109; docs/design/part-45.md section 6), by one set of
// rules for both places that do it: the end of a reading (./crawl-job.ts) and the extraction of a page
// that was still waiting then (./extract.ts). Which facts are gone is told by ./gone.ts.
//
// The end of a reading may come before the extraction of a page it found changed. The old price is
// then gone from the page and the new one is not stored yet. So the end spares a fact whose page waits
// for its extraction, and notes it on that page's row (`found.unsaid.spared`); the extraction archives
// it in the change that stores what the page says now, or in the one that marks the page when nothing
// is stored: what the site no longer shows is not told on.
//
// A fact's page is the one it was taken from, and any that spoke for it before its last change
// (`found.unsaid.before`, which the change that records a page writes). With two of them waiting, the
// last one to end archives it. A fact is spared at one end only: what the end of a reading finds spared
// already it archives, so an event that was lost, or closed without a word, keeps nothing for ever.
//
// Locks: the source's row (the end only), the rows of its pages, the knowledge lock. Whether another
// page still waits is asked under the knowledge lock, which every extraction takes before it stores or
// settles: of two at once the second sees the first one done.
import { OUTBOX_SOURCE, type TenantWriteTx } from '@erp/db';
import { pageKey } from '@erp/knowledge';
import { pageHash } from './crawl.ts';
import { allLookedAt, isGone, isWall, type OtherFact, type SaidPage } from './gone.ts';
import { lockActiveItems } from './items.ts';

export type SourceFact = OtherFact & { quote: string };

export const FACT_COLUMNS = `id::text, source_id::text, origin, category, title, content, audience, quote,
  page_url, archived_at is null as active`;

/** What a page no longer says, in its row under `found.unsaid`. */
type Unsaid = {
  /** The facts it spoke for before its text changed. */
  before?: string[];
  /** Those the end of a reading left to its extraction, and when that reading was asked for. */
  spared?: string[];
  since?: string | null;
};
type Page = SaidPage & { unsaid: Unsaid | null; has_found: boolean };

const readPages = (tx: TenantWriteTx, sourceId: string): Promise<Page[]> =>
  tx.query<Page>(
    `select url_hash, state, says::text[] as says, found ->> 'url' as address, content_hash,
            found -> 'unsaid' as unsaid, found is not null as has_found
       from tenant.knowledge_crawl_pages where tenant_id = $1::uuid and source_id = $2::uuid`,
    [tx.tenantId, sourceId],
  );

/** The most the column `found` takes (its check): a note that does not fit is not written. */
const FITS = `octet_length(n.found::text) <= 65536`;

// ---------- what a page spoke for before ----------

/** What the row of a page names before it is written anew: read, and held, by the change that does. */
export async function unsaidBefore(
  tx: TenantWriteTx,
  sourceId: string,
  urlHash: string,
): Promise<{ says: string[] | null; unsaid: Unsaid | null } | undefined> {
  const [row] = await tx.query<{ says: string[] | null; unsaid: Unsaid | null }>(
    `select says::text[] as says, found -> 'unsaid' as unsaid from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3 for update`,
    [tx.tenantId, sourceId, urlHash],
  );
  return row;
}

/** Whether the last text of the page no longer said a fact it spoke for before. */
export const isUnsaid = (was: Awaited<ReturnType<typeof unsaidBefore>>, id: string): boolean =>
  was?.unsaid?.before?.includes(id) === true || was?.unsaid?.spared?.includes(id) === true;

/**
 * Keeps, on the row of a page, the active facts it spoke for before and not now. One that cannot be read
 * this time has no finds, but keeps the note: the extraction of its last text may still wait.
 */
export async function keepUnsaid(
  tx: TenantWriteTx,
  sourceId: string,
  urlHash: string,
  was: Awaited<ReturnType<typeof unsaidBefore>>,
  says: readonly string[],
): Promise<void> {
  const not = (ids: readonly string[] = []) => ids.filter((id) => !says.includes(id));
  const spared = not(was?.unsaid?.spared);
  const before = [...new Set([...not(was?.says ?? []), ...not(was?.unsaid?.before)])];
  if (before.length === 0 && spared.length === 0) return;
  await tx.query(
    `with n as (
       select jsonb_set(coalesce(found, '{}'), '{unsaid}', jsonb_build_object(
                'before', (select coalesce(jsonb_agg(id), '[]') from tenant.knowledge_items
                  where tenant_id = $1::uuid and id = any($4::uuid[]) and archived_at is null),
                'spared', (select coalesce(jsonb_agg(id), '[]') from tenant.knowledge_items
                  where tenant_id = $1::uuid and id = any($5::uuid[]) and archived_at is null),
                'since', $6::text)) as found
         from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3)
     update tenant.knowledge_crawl_pages p set found = n.found from n
      where p.tenant_id = $1::uuid and p.source_id = $2::uuid and p.url_hash = $3 and ${FITS}`,
    [tx.tenantId, sourceId, urlHash, before, spared, was?.unsaid?.since ?? null],
  );
}

// ---------- the rules ----------

// Never one a person edited, answered or made internal, nor one made or changed since the reading was
// asked for (`$3`). The times are those at which the extraction's change began. One that began before
// the reading was asked for and came through only after its page was recorded wrote that page's row with
// its facts, which the page was never asked about: the two rows then have the same last writer.
const MAY_GO = `source_id = $2::uuid and origin in ('website', 'public') and audience = 'public'
  and edited_by is null and archived_at is null and quote is not null
  and created_at < $3::timestamptz and updated_at < $3::timestamptz
  and not exists (select 1 from tenant.knowledge_crawl_pages page
    where page.tenant_id = $1::uuid and page.source_id = $2::uuid
      and page.state in ('read', 'unchanged') and page.xmin = knowledge_items.xmin)`;

/**
 * The facts of the source no page speaks for, of `among` or of all; null when the pages prove nothing:
 * not all were looked at, or all give the same text (`isWall`).
 */
async function goneFacts(
  tx: TenantWriteTx,
  sourceId: string,
  since: string | null,
  pages: readonly Page[],
  among: readonly string[] | null,
): Promise<SourceFact[] | null> {
  if (!allLookedAt(pages) || isWall(pages)) return null;
  const facts = await tx.query<SourceFact>(
    `select ${FACT_COLUMNS} from tenant.knowledge_items
      where tenant_id = $1::uuid and ${MAY_GO} and ($4::uuid[] is null or id = any($4::uuid[]))`,
    [tx.tenantId, sourceId, since, among],
  );
  return facts.filter((fact) => isGone(fact, pages));
}

/** Archives these facts, as far as the rules still hold; answers the ids. Under the knowledge lock. */
export async function archiveFacts(
  tx: TenantWriteTx,
  sourceId: string,
  { ids, since }: GoneFacts,
): Promise<string[]> {
  if (ids.length === 0) return [];
  const archived = await tx.query<{ id: string }>(
    `update tenant.knowledge_items
        set archived_at = now(), version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and ${MAY_GO} and id = any($4::uuid[])
      returning id::text`,
    [tx.tenantId, sourceId, since, ids],
  );
  return archived.map(({ id }) => id);
}

// ---------- pages that wait ----------

/**
 * The pages of the source whose extraction waits or runs: an event of their present text that is open,
 * not given up, and not done by the job. A run on its last attempt took the hash off the row
 * (`markPage` of ./extract.ts) and may still store. A page a new reading is yet to come to waits too;
 * one that is gone since does not.
 */
async function waitingPages(tx: TenantWriteTx, sourceId: string): Promise<Set<string>> {
  const rows = await tx.query<{ url_hash: string }>(
    `with open as materialized (
       select o.payload ->> 'urlHash' as url_hash, o.payload ->> 'contentHash' as content_hash
         from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.processed_at is null and o.attempts < 10
          and o.topic = 'knowledge.page.changed' and o.payload ->> 'sourceId' = $2::uuid::text
          and not exists (select 1 from tenant.jobs_done d
            where d.tenant_id = $1::uuid and d.outbox_id = o.id and d.job = 'knowledge.extract'))
     select distinct p.url_hash from tenant.knowledge_crawl_pages p
       join open on open.url_hash = p.url_hash
      where p.tenant_id = $1::uuid and p.source_id = $2::uuid
        and p.state in ('read', 'unchanged', 'queued')
        and (p.content_hash = open.content_hash
          or (p.content_hash is null and p.error_code = 'knowledge_extract_failed'))`,
    [tx.tenantId, sourceId],
  );
  return new Set(rows.map((row) => row.url_hash));
}

/** Tells the pages of a fact among `pages`. Its address is hashed once, not for each page. */
function pagesOf(pages: readonly Page[]): (fact: SourceFact) => Page[] {
  const byHash = new Map(pages.map((page) => [page.url_hash, page]));
  const byAddress = new Map(pages.map((page) => [page.address, page]));
  const byFact = new Map<string, Page[]>();
  for (const page of pages) {
    for (const id of page.unsaid?.before ?? []) byFact.set(id, [...(byFact.get(id) ?? []), page]);
  }
  return ({ id, page_url }) => {
    const key = page_url === null ? null : pageKey(page_url);
    const from = [
      page_url === null ? undefined : byAddress.get(page_url),
      key === null ? undefined : byHash.get(pageHash(key)),
    ];
    return [...new Set([...from, ...(byFact.get(id) ?? [])])].filter((page) => page !== undefined);
  };
}

/** Of facts that are gone, those left to the extraction of a page that waits; notes them on its row. */
async function spare(
  tx: TenantWriteTx,
  sourceId: string,
  since: string | null,
  gone: readonly SourceFact[],
): Promise<Set<string>> {
  const open = gone.length === 0 ? new Set<string>() : await waitingPages(tx, sourceId);
  if (open.size === 0) return open;
  // An extraction holds its page's row while it stores: it is done by then, or finds what is noted.
  await tx.query(
    `select 1 as held from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = any($3::text[])
      order by url_hash for update`,
    [tx.tenantId, sourceId, [...open]],
  );
  const waiting = await waitingPages(tx, sourceId);
  const pages = await readPages(tx, sourceId);
  const sparedBefore = new Set(pages.flatMap(({ unsaid }) => unsaid?.spared ?? []));
  const find = pagesOf(pages.filter((page) => waiting.has(page.url_hash) && page.has_found));
  const notes = new Map<string, string[]>();
  for (const fact of gone) {
    if (sparedBefore.has(fact.id)) continue;
    for (const { url_hash } of find(fact)) {
      notes.set(url_hash, [...(notes.get(url_hash) ?? []), fact.id]);
    }
  }
  if (notes.size === 0) return new Set();
  const noted = await tx.query<{ url_hash: string }>(
    `with n as (
       select p.url_hash, jsonb_set(p.found, '{unsaid}', coalesce(p.found -> 'unsaid', '{}')
                || jsonb_build_object('spared', l.ids::jsonb, 'since', $5::text)) as found
         from tenant.knowledge_crawl_pages p
         join unnest($3::text[], $4::text[]) as l(url_hash, ids) on l.url_hash = p.url_hash
        where p.tenant_id = $1::uuid and p.source_id = $2::uuid)
     update tenant.knowledge_crawl_pages p set found = n.found from n
      where p.tenant_id = $1::uuid and p.source_id = $2::uuid and p.url_hash = n.url_hash and ${FITS}
      returning p.url_hash`,
    [
      tx.tenantId,
      sourceId,
      [...notes.keys()],
      [...notes.values()].map((ids) => JSON.stringify(ids)),
      since,
    ],
  );
  return new Set(noted.flatMap(({ url_hash }) => notes.get(url_hash) ?? []));
}

// ---------- the two places ----------

/** Facts to archive, and when the reading that missed them was asked for. */
export interface GoneFacts {
  ids: string[];
  since: string | null;
}

/** A reading as its end knows it. `foundBefore`: the readable pages of the one before. */
export interface EndedReading {
  sourceId: string;
  since: string | null;
  pagesFound: number;
  foundBefore: number;
}

/**
 * Archives, in the change that ends a reading, the facts of the source that no page speaks for, but
 * for those whose page waits for its extraction (`spared`). `doubt`: the pages prove nothing, because
 * fewer than half of those the reading before had found were readable, or as `goneFacts` tells it.
 */
export async function archiveAtEnd(
  tx: TenantWriteTx,
  { sourceId, since, pagesFound, foundBefore }: EndedReading,
): Promise<{ archived: string[]; spared: number; doubt: boolean }> {
  const gone =
    pagesFound * 2 < foundBefore
      ? null
      : await goneFacts(tx, sourceId, since, await readPages(tx, sourceId), null);
  if (gone === null) return { archived: [], spared: 0, doubt: true };
  const spared = await spare(tx, sourceId, since, gone);
  const ids = gone.map(({ id }) => id).filter((id) => !spared.has(id));
  if (ids.length > 0) await lockActiveItems(tx);
  const archived = await archiveFacts(tx, sourceId, { ids, since });
  return { archived, spared: spared.size, doubt: false };
}

/** Whether the end of a reading left facts to the extraction of this page, whose row is held. */
export async function hasSpared(
  tx: TenantWriteTx,
  { sourceId, urlHash }: { sourceId: string; urlHash: string },
): Promise<boolean> {
  const rows = await tx.query(
    `select 1 as there from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = $2::uuid and url_hash = $3
        and found #> '{unsaid,spared}' <> '[]'::jsonb`,
    [tx.tenantId, sourceId, urlHash],
  );
  return rows.length > 0;
}

/**
 * The facts left to the extraction of this page that are still gone and that no other page which waits
 * was left too. Asked under the knowledge lock; `archiveFacts` archives them in the same change, and
 * the note on the row goes with what the extraction writes there (`FORGET_UNSAID`).
 */
export async function sparedFor(
  tx: TenantWriteTx,
  { sourceId, urlHash }: { sourceId: string; urlHash: string },
): Promise<GoneFacts> {
  // A reading asked for since then has put the pages in its queue: what each said last still counts, as
  // it did at the end that left the facts here.
  const pages = (await readPages(tx, sourceId)).map((page) =>
    page.state === 'queued' && page.says !== null ? { ...page, state: 'read' } : page,
  );
  const own = pages.find((page) => page.url_hash === urlHash)?.unsaid;
  const since = own?.since ?? null;
  const gone = await goneFacts(tx, sourceId, since, pages, own?.spared ?? []);
  if (gone === null || gone.length === 0) return { ids: [], since };
  const waiting = await waitingPages(tx, sourceId);
  waiting.delete(urlHash);
  const others = new Set(
    pages.filter((p) => waiting.has(p.url_hash)).flatMap(({ unsaid }) => unsaid?.spared ?? []),
  );
  return { ids: gone.map(({ id }) => id).filter((id) => !others.has(id)), since };
}

/** SQL for the row of a page whose extraction has ended. */
export const FORGET_UNSAID = `found = nullif(found - 'unsaid', '{}'::jsonb)`;
