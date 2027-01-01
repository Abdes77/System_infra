// What a tenant restore may not bring back of the ways into the knowledge base (TWS11S09c;
// docs/design/part-45.md section 6): a restore puts `tenant.knowledge_sources`, their pages, facts and
// pictures back as they were, and must never confirm again what the tenant withdrew
// (docs/HOWTO.md, "Add a tenant table"). Of what was in force before it and what the snapshot holds,
// the stricter stays:
// - a public page the tenant declined ("this is not us") stays declined, its facts archived, and what
//   it gave the business profile and the choices of the open questions is taken out again, by the
//   rules of the removal itself (`givenBy` of ./public-pages-values.ts). Then its page rows go, as in
//   the removal: an extraction that still waits from before the point would find its page there and
//   make the archived facts active again;
// - a website or public page that is not confirmed now, or is not there now, is not confirmed: it is
//   put back with its facts and values, and nothing of it is read before the tenant says again that
//   it is its own;
// - a picture a person hid or removed stays so, also when the snapshot holds the same bytes under
//   another id. One shown again since the point stays hidden, as in the snapshot.
// A source that was queued or being read in the snapshot is `idle`: no job of it exists.
//
// What was in force is read from the live rows, inside the swap's transaction and before a row is
// replaced (docs/DECISIONS.md KR3-11). No time is asked, and nothing of the audit log about a row that
// is there. One that an earlier restore took away has no live row, and a later one to another point
// brings it back: of such a page or picture the audit log, which no restore rewinds, tells whether a
// person ever declined, hid or removed it (as ./restore.ts does for the internal facts). No order is
// read from the entries, so a page that was confirmed again before it went comes back declined, and a
// picture shown again hidden; a person can take both back. Addresses and
// values are compared in memory, for a declined page only, and none is logged. The replay hook
// `knowledge.ways` of `@erp/server-admin` calls the one before and the other after the rows are
// replaced. The command line loads this file without the rest of the server, so it imports no adapter
// and no job; what ./pictures.ts and ./sources.ts share with it stands here.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  OUTBOX_SOURCE,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { givenBy } from './public-pages-values.ts';

// ---------- shared with ./pictures.ts and ./sources.ts ----------

/** What `object_key` says of a picture whose file is gone or about to go. */
export const REMOVED = 'removed';
export const CLEARED = 'cleared';

/** SQL over the row `i` of a picture of which no file is left. */
export const GONE_COLUMNS = `hidden = true, alt = null, page_url = null, version = i.version + 1,
  updated_at = now()`;
/** The hash of a cleared row is that of its id: the picture's own is free again. */
export const CLEARED_COLUMNS = `${GONE_COLUMNS}, object_key = '${CLEARED}',
  sha256 = encode(sha256(convert_to(i.id::text, 'UTF8')), 'hex')`;

/** The condition on a page `p` that names one of the pictures `$2` as stored. */
export const NAMES_PICTURE = `exists (select 1 from jsonb_array_elements(p.pictures) as e
  where e->>'image' = any($2::text[]))`;

/**
 * Clears away pictures whose file is gone though the site may still show them: their pages name them
 * as new again, so the next reading asks for them and stores the bytes anew. Answers the ids of those
 * that were there. The pages are written before the pictures, as every change of the two does.
 */
export async function clearLostPictures(
  tx: TenantWriteTx,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  await tx.query(
    `update tenant.knowledge_crawl_pages p
        set pictures = (
          select jsonb_agg(
                   case when e->>'image' = any($2::text[])
                        then (e - 'image' - 'tries' - 'busy') || '{"state":"new","code":null}'::jsonb
                        else e end order by n)
            from jsonb_array_elements(p.pictures) with ordinality as a(e, n))
      where p.tenant_id = $1::uuid and ${NAMES_PICTURE}`,
    [tx.tenantId, [...ids]],
  );
  const rows = await tx.query<{ id: string }>(
    `update tenant.knowledge_images i set ${CLEARED_COLUMNS}
      where i.tenant_id = $1::uuid and i.id = any($2::uuid[])
        and i.object_key not in ('${REMOVED}', '${CLEARED}')
      returning i.id::text`,
    [tx.tenantId, [...ids]],
  );
  return rows.map(({ id }) => id);
}

/**
 * Takes the hash of their text off the pages of the website, so that its next reading gives every
 * page to the extraction again. Asks for no reading. A fact of the website is not stored beside a
 * public page's of the same text (`storeWebsiteFacts` of ./extract.ts), and nothing says on which
 * page that happened: once the public page's are archived, all are looked at once more. Not those
 * whose extraction still waits: it stores after this change, and without the hash it would find its
 * page changed and be lost, with all it had to say, until the next reading.
 */
export async function forgetWebsiteText(tx: TenantWriteTx): Promise<void> {
  await tx.query(
    `with held as (
       select p.source_id, p.url_hash from tenant.knowledge_crawl_pages p
         join tenant.knowledge_sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
        where p.tenant_id = $1::uuid and s.kind = 'website' and p.content_hash is not null
          and not exists (
            select 1 from ${OUTBOX_SOURCE} o
             where o.tenant_id = $1::uuid and o.processed_at is null
               and o.topic = 'knowledge.page.changed'
               and o.payload ->> 'sourceId' = p.source_id::text
               and o.payload ->> 'urlHash' = p.url_hash
               and o.payload ->> 'contentHash' = p.content_hash)
        order by p.source_id, p.url_hash for update of p)
     update tenant.knowledge_crawl_pages p set content_hash = null
       from held
      where p.tenant_id = $1::uuid and p.source_id = held.source_id and p.url_hash = held.url_hash`,
    [tx.tenantId],
  );
}

// ---------- around a restore ----------

/**
 * What was in force before a restore replaced the rows: of the live ones, and of those an earlier
 * restore took away the pages once declined and the pictures once hidden or removed.
 */
export interface WaysInForce {
  sources: { id: string; kind: string; confirmed: boolean; declined: boolean }[];
  /**
   * `state`: `removed`, `cleared`, or `kept` while its file is there. `sha256` is empty for a picture
   * that has no row.
   */
  pictures: { id: string; hidden: boolean; state: string; sha256: string }[];
}

type Withdrawn = { id: string; page: boolean; removed: boolean };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What a person ever withdrew, by the audit log: pages declined, pictures hidden or removed. */
async function everWithdrawn(tx: TenantReadTx | TenantWriteTx): Promise<Withdrawn[]> {
  const rows = await tx.query<Withdrawn>(
    `select a.object_id as id, a.object_kind = 'knowledge_source' as page,
            bool_or(a.action = 'knowledge.picture.remove') as removed
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid
        and (a.object_kind = 'knowledge_source' and a.action = 'knowledge.public_page.remove'
          or a.object_kind = 'knowledge_image' and (a.action = 'knowledge.picture.remove'
            or a.action = 'knowledge.picture.hide' and a.detail ->> 'hidden' = 'true'))
      group by a.object_id, a.object_kind`,
    [tx.tenantId],
  );
  // The audit log takes any text as the id of an object, and one that is none must not end a restore.
  return rows.filter(({ id }) => UUID.test(id));
}

/** Reads what is in force; called before the restore replaces the rows, in its transaction. */
export async function waysInForce(tx: TenantReadTx | TenantWriteTx): Promise<WaysInForce> {
  const sources = await tx.query<WaysInForce['sources'][number]>(
    `select id::text, kind, confirmed_at is not null as confirmed, declined_at is not null as declined
       from tenant.knowledge_sources where tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  const pictures = await tx.query<WaysInForce['pictures'][number]>(
    `select id::text, hidden, sha256,
            case when object_key in ('${REMOVED}', '${CLEARED}') then object_key else 'kept' end as state
       from tenant.knowledge_images where tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  const there = new Set([...sources, ...pictures].map(({ id }) => id));
  for (const { id, page, removed } of await everWithdrawn(tx)) {
    if (there.has(id)) continue;
    if (page) sources.push({ id, kind: 'public_page', confirmed: false, declined: true });
    else pictures.push({ id, hidden: true, state: removed ? REMOVED : 'kept', sha256: '' });
  }
  return { sources, pictures };
}

/** The restored sources: none is confirmed or listed that was not, and none waits for a job. */
async function keepSources(tx: TenantWriteTx, before: WaysInForce['sources']): Promise<number> {
  const rows = await tx.query(
    `with live as (
       select s.id, coalesce(l.confirmed, false) as confirmed, coalesce(l.declined, false) as declined
         from tenant.knowledge_sources s
         left join unnest($2::uuid[], $3::text[], $4::boolean[], $5::boolean[])
                as l(id, kind, confirmed, declined) on l.id = s.id and l.kind = s.kind
        where s.tenant_id = $1::uuid)
     update tenant.knowledge_sources s
        set declined_at = case when live.declined then coalesce(s.declined_at, now())
                               else s.declined_at end,
            confirmed_at = case when live.confirmed then s.confirmed_at end,
            confirmed_by = case when live.confirmed then s.confirmed_by end,
            status = case when live.declined or s.status in ('queued', 'crawling') then 'idle'
                          else s.status end,
            version = s.version + 1, updated_at = now()
       from live
      where s.tenant_id = $1::uuid and s.id = live.id
        and ((live.declined and (s.declined_at is null or s.status <> 'idle'))
          or (not live.confirmed and (s.confirmed_at is not null or s.confirmed_by is not null))
          or s.status in ('queued', 'crawling'))
      returning s.id`,
    [
      tx.tenantId,
      before.map(({ id }) => id),
      before.map(({ kind }) => kind),
      before.map(({ confirmed }) => confirmed),
      before.map(({ declined }) => declined),
    ],
  );
  return rows.length;
}

/**
 * The public pages that were declined and come back as ones that were read. One that was declined in
 * the snapshot too gave back what it had when it was. An older snapshot does not say who confirmed.
 */
function declinedAgain(
  tx: TenantWriteTx,
  before: WaysInForce['sources'],
): Promise<{ id: string; url: string }[]> {
  return tx.query<{ id: string; url: string }>(
    `select s.id::text, s.url from tenant.knowledge_sources s
      where s.tenant_id = $1::uuid and s.id = any($2::uuid[]) and s.kind = 'public_page'
        and s.declined_at is null
        and (s.confirmed_at is not null
          or exists (select 1 from tenant.knowledge_crawl_pages p
                      where p.tenant_id = s.tenant_id and p.source_id = s.id))
      order by s.created_at, s.id`,
    [tx.tenantId, before.filter(({ declined }) => declined).map(({ id }) => id)],
  );
}

/** The facts read at the declined public pages go, as when the page was declined (./sources.ts). */
async function archiveDeclined(tx: TenantWriteTx, before: WaysInForce['sources']): Promise<number> {
  const declined = before.filter((source) => source.declined).map(({ id }) => id);
  if (declined.length === 0) return 0;
  const facts = await tx.query(
    `update tenant.knowledge_items
        set archived_at = now(), version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and source_id = any($2::uuid[]) and origin = 'public'
        and edited_by is null and archived_at is null
      returning id`,
    [tx.tenantId, declined],
  );
  if (facts.length > 0) await forgetWebsiteText(tx);
  return facts.length;
}

/** The page rows of the declined public pages go, once nothing is to be told from them any more. */
async function dropDeclined(tx: TenantWriteTx, before: WaysInForce['sources']): Promise<number> {
  const pages = await tx.query(
    `delete from tenant.knowledge_crawl_pages
      where tenant_id = $1::uuid and source_id = any($2::uuid[])
      returning url_hash`,
    [tx.tenantId, before.filter(({ declined }) => declined).map(({ id }) => id)],
  );
  return pages.length;
}

/**
 * The restored pictures. The same bytes have another id when the picture was cleared away and stored
 * anew since: what a person did to those then holds for the restored row too, and it is removed,
 * because only a removed one keeps its hash whatever became of its file.
 */
async function keepPictures(tx: TenantWriteTx, before: WaysInForce['pictures']): Promise<number> {
  const idsOf = (rows: WaysInForce['pictures']) => rows.map(({ id }) => id);
  const withdrawn = before.filter(({ hidden, state }) => hidden && state !== CLEARED);
  const removed = await tx.query(
    `update tenant.knowledge_images i set ${GONE_COLUMNS}, object_key = '${REMOVED}'
      where i.tenant_id = $1::uuid and i.object_key not in ('${REMOVED}', '${CLEARED}')
        and (i.id = any($2::uuid[])
          or exists (select 1 from unnest($3::uuid[], $4::text[]) as l(id, sha256)
                      where l.sha256 = i.sha256 and l.id <> i.id))
      returning i.id`,
    [
      tx.tenantId,
      idsOf(withdrawn.filter(({ state }) => state === REMOVED)),
      idsOf(withdrawn),
      withdrawn.map(({ sha256 }) => sha256),
    ],
  );
  const cleared = await clearLostPictures(
    tx,
    idsOf(before.filter(({ state }) => state === CLEARED)),
  );
  const hidden = await tx.query(
    `update tenant.knowledge_images i
        set hidden = true, version = i.version + 1, updated_at = now()
      where i.tenant_id = $1::uuid and i.id = any($2::uuid[]) and not i.hidden
      returning i.id`,
    [tx.tenantId, idsOf(withdrawn)],
  );
  return removed.length + cleared.length + hidden.length;
}

/**
 * Repairs the tenant's restored sources, facts, pictures, profile and open questions in the
 * transaction that replaced them; `before` is what `waysInForce` answered in it before that, `actor`
 * whom the audit rows of the profile and the questions name. Answers how many rows it changed; run
 * again in the same transaction it changes none. It gives out no event of a single row: after a
 * restore every open page reads all anew (`tenant.restore.applied`).
 */
export async function keepWithdrawnAfterRestore(
  tx: TenantWriteTx,
  before: WaysInForce,
  actor: Actor,
): Promise<number> {
  const declined = await declinedAgain(tx, before.sources);
  let changed = await keepSources(tx, before.sources);
  changed += await archiveDeclined(tx, before.sources);
  changed += await keepPictures(tx, before.pictures);
  // After the sources: a value stays only while a page that is still confirmed gives it.
  for (const page of declined) {
    const takeBack = await givenBy(tx, actor, { ...page, confirmed: true });
    changed += (await takeBack()).length;
  }
  return changed + (await dropDeclined(tx, before.sources));
}
