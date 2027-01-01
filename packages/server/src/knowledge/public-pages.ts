// Public pages about the business (docs/design/part-45.md section 6; Q45.1106, Q45.1111): rows of
// `tenant.knowledge_sources` of the kind `public_page`, a few for each tenant. The business's own
// website proposes them (the addresses it names), a search does (none is chosen yet,
// ../adapters/public-search.ts), or the tenant gives one. A proposal is a row and nothing more: no
// page is asked for before a person said "this is us" (`confirmPublicPage`), and the job asks again
// before each request (./crawl-job.ts).
//
// States of a row, by three columns: `declined_at` (the tenant took it off the list: it is kept, so
// that nothing proposes the address again, and is not there for anyone else), `confirmed_at` (it may
// be read) and neither (a proposal). `max` counts the rows that are not declined, inside the change
// and under the tenant's source lock, so two calls at once cannot pass it.
//
// Which addresses are never taken: what the gate for outgoing calls refuses, the networks of
// ./public-pages-networks.ts and the own website (`publicPageAllowed`), and before all these the
// websites this platform made (./own-site.ts).
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isCrawlable, pageKey, sameSite } from '@erp/knowledge';
import { egress } from '../adapters/egress.ts';
import { publicSearch } from '../adapters/public-search.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';
import { KNOWLEDGE_ITEM_CHANGED } from './items.ts';
import { isOwnSite, OWN_SITE } from './own-site.ts';
import { readProfile } from './profile.ts';
import { isRefusedNetwork } from './public-pages-networks.ts';
import { siteOf, sitePolicy } from './site.ts';
import {
  CRAWL_STALE_MINUTES,
  dropPublicReading,
  KNOWLEDGE_SOURCE_UPDATED,
  type KnowledgeSourceStatus,
  lockSources,
  MAX_SOURCE_URL,
  removeSource,
  requestCrawl,
} from './sources.ts';

const KIND = 'public_page';
/** The refusal of an address when every place is taken by a confirmed page. */
export const PUBLIC_PAGE_LIMIT = 'knowledge_public_page_limit';
/** The code of a reading that nothing goes on with, as the job's own (./crawl-job.ts). */
export const READING_FAILED = 'knowledge_crawl_failed';
/** A proposal is a start page or a path of at most this many parts. */
const MAX_PATH_PARTS = 3;
/** Results of a search that are looked at. */
const MAX_SEARCH_RESULTS = 5;

export interface PublicPage {
  id: string;
  url: string;
  host: string;
  foundBy: 'website' | 'tenant' | 'search';
  state: 'suggested' | 'reading' | 'read' | 'failed';
  confirmedAt: Date | null;
  lastReadAt: Date | null;
  lastErrorCode: string | null;
  version: number;
}

type RefusalCode = 'knowledge_url_refused' | 'knowledge_network_refused' | 'knowledge_own_website';

// ---------- which addresses ----------

/**
 * Whether an address may be a public page, and the form it is kept in. `website` is the tenant's own
 * website, whose pages are no public pages about it. `reason` is the gate's code. Asks nothing.
 */
export function publicPageAllowed(
  url: string,
  website: string | null = null,
): { ok: true; url: string; host: string } | { ok: false; code: RefusalCode; reason?: string } {
  const refused = (reason: string) =>
    ({ ok: false, code: 'knowledge_url_refused', reason }) as const;
  const site = siteOf(url);
  if (site === null) return refused('scheme');
  if (isRefusedNetwork(site.host)) return { ok: false, code: 'knowledge_network_refused' };
  const checked = egress().check(site.url, sitePolicy(site));
  if (!checked.ok) return refused(checked.code);
  if ([...site.url].length > MAX_SOURCE_URL) return refused('too_long');
  if (website !== null && sameSite(site.url, website)) {
    return { ok: false, code: 'knowledge_own_website' };
  }
  return { ok: true, url: site.url, host: site.host };
}

/** `publicPageAllowed`, its refusal as the `ValidationError` at `path`. */
function allowedOrRefuse(url: string, website: string | null, path: 'url' | 'id') {
  const allowed = publicPageAllowed(url, website);
  if (allowed.ok) return allowed;
  const { code, reason } = allowed;
  throw new ValidationError([{ path, code, ...(reason === undefined ? {} : { message: reason }) }]);
}

/** What two writings of one page share: no `www.`, closing slash or campaign mark. */
const keyOf = (url: string): string => pageKey(url) ?? url;

// ---------- the rows ----------

type Row = {
  id: string;
  url: string;
  host: string;
  status: KnowledgeSourceStatus;
  found_by: PublicPage['foundBy'] | null;
  confirmed_at: Date | null;
  declined_at: Date | null;
  last_crawl_at: Date | null;
  last_error_code: string | null;
  version: number;
  /** Queued or under way, and not for so long that it is taken for dead. */
  running: boolean;
};

const COLUMNS = `id::text, url, host, status, found_by, confirmed_at, declined_at, last_crawl_at,
  last_error_code, version,
  status in ('queued', 'crawling') and coalesce(crawl_started_at, '-infinity'::timestamptz)
    > now() - make_interval(mins => ${CRAWL_STALE_MINUTES}) as running`;

const isQueued = (row: Pick<Row, 'status'>) => row.status === 'queued' || row.status === 'crawling';

/** A reading that is taken for dead has failed: nothing goes on with it. */
function stateOf(row: Pick<Row, 'confirmed_at' | 'status' | 'running'>): PublicPage['state'] {
  if (row.confirmed_at === null) return 'suggested';
  if (isQueued(row)) return row.running ? 'reading' : 'failed';
  return row.status === 'ready' ? 'read' : 'failed';
}

const toPage = (row: Omit<Row, 'declined_at'>): PublicPage => ({
  id: row.id,
  url: row.url,
  host: row.host,
  foundBy: row.found_by ?? 'tenant',
  state: stateOf(row),
  confirmedAt: row.confirmed_at,
  lastReadAt: row.last_crawl_at,
  lastErrorCode:
    row.last_error_code ?? (isQueued(row) && stateOf(row) === 'failed' ? READING_FAILED : null),
  version: Number(row.version),
});

/** Every row of the tenant, the declined ones too, oldest first; `lock` holds them for the change. */
function readRows(tx: TenantReadTx | TenantWriteTx, lock: '' | 'for update' = ''): Promise<Row[]> {
  return tx.query<Row>(
    `select ${COLUMNS} from tenant.knowledge_sources
      where tenant_id = $1::uuid and kind = '${KIND}'
      order by created_at, id ${lock}`,
    [tx.tenantId],
  );
}

const isListed = (row: Row): boolean => row.declined_at === null;

/** The tenant's own website; null: it has none. */
async function readWebsite(
  tx: TenantReadTx | TenantWriteTx,
): Promise<{ url: string; confirmed: boolean } | null> {
  const [row] = await tx.query<{ url: string; confirmed: boolean }>(
    `select url, confirmed_at is not null as confirmed from tenant.knowledge_sources
      where tenant_id = $1::uuid and kind = 'website' order by created_at, id limit 1`,
    [tx.tenantId],
  );
  return row ?? null;
}

/** The page a person asks to change, at the version it was read. */
function listedAt(
  rows: readonly Row[],
  { id, expectedVersion }: { id: string; expectedVersion: number },
): Row {
  const row = rows.find((one) => one.id === String(id).toLowerCase() && isListed(one));
  if (row === undefined) throw new KnowledgeNotFoundError();
  if (Number(row.version) !== expectedVersion) throw new KnowledgeConflictError();
  return row;
}

/**
 * Lists an address: a row the tenant declined before is taken up again as a proposal, else a new
 * row is made. Whoever calls holds the source lock and has looked for a listed row of that page.
 */
async function writeProposal(
  tx: TenantWriteTx,
  actor: Actor,
  page: { url: string; host: string; foundBy: PublicPage['foundBy'] },
  declined: Row | undefined,
): Promise<Row> {
  const params = [tx.tenantId, declined?.id ?? newId(), page.url, page.host, page.foundBy];
  const [row] =
    declined === undefined
      ? await tx.query<Row>(
          `insert into tenant.knowledge_sources
             (tenant_id, id, kind, url, host, found_by, status, created_by, updated_by)
           values ($1::uuid, $2::uuid, '${KIND}', $3, $4, $5, 'idle', $6::uuid, $6::uuid)
           returning ${COLUMNS}`,
          [...params, actor.userId],
        )
      : await tx.query<Row>(
          `update tenant.knowledge_sources
              set url = $3, host = $4, found_by = $5, status = 'idle', declined_at = null,
                  confirmed_at = null, confirmed_by = null, crawl_started_at = null,
                  last_crawl_at = null, last_error_code = null, pages_found = 0,
                  updated_by = $6::uuid, version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
            returning ${COLUMNS}`,
          [...params, actor.userId],
        );
  if (row === undefined) throw new KnowledgeNotFoundError();
  return row;
}

const updated = (id: string) => ({ topic: KNOWLEDGE_SOURCE_UPDATED, payload: { id } });

// ---------- what a person does ----------

/** The tenant's public pages, oldest first, without those it declined. */
export async function listPublicPages(db: TenantDb): Promise<PublicPage[]> {
  return (await db.read((tx) => readRows(tx))).filter(isListed).map(toPage);
}

/** Thrown inside a change that has nothing to write: it rolls back, so there is no audit row. */
class NothingToWrite extends Error {
  constructor(readonly row: Row | null) {
    super('nothing to write');
  }
}

/**
 * Lists an address the tenant gives, still to be confirmed. An address that is listed already is
 * answered as it is. With every place taken it gets that of the youngest page nobody confirmed (a
 * proposal of the website or a search first), and what was read there goes as in `removePublicPage`;
 * when all are confirmed it is refused with `knowledge_public_page_limit`, as every address is at a
 * `max` of 0. A page of a website of ours is `knowledge_url_refused` (message `own_site`).
 */
export async function addPublicPage(
  db: TenantDb,
  actor: Actor,
  input: { url: string; max: number },
): Promise<PublicPage> {
  if (await isOwnSite(siteOf(input.url)?.host ?? '')) {
    throw new ValidationError([{ path: 'url', code: 'knowledge_url_refused', message: OWN_SITE }]);
  }
  const page = allowedOrRefuse(input.url, null, 'url');
  let rows: Row[] = [];
  let replaced: Row[] = [];
  let archived: string[] = [];
  let profile: OutboxEvent[] = [];
  try {
    return await commitChange(db, {
      actor,
      action: 'knowledge.public_page.add',
      object: { kind: 'knowledge_public_pages', id: db.tenantId },
      authorize: async () => {},
      validate: async (tx) => {
        await lockSources(tx);
        allowedOrRefuse(page.url, (await readWebsite(tx))?.url ?? null, 'url');
        rows = await readRows(tx, 'for update');
        const listed = rows.filter(isListed);
        const same = listed.find((row) => keyOf(row.url) === keyOf(page.url));
        if (same !== undefined) throw new NothingToWrite(same);
        const over = Math.max(0, listed.length + 1 - input.max);
        const youngest = listed.filter((row) => row.confirmed_at === null).reverse();
        const givesWay = [
          ...youngest.filter((row) => row.found_by !== 'tenant'),
          ...youngest.filter((row) => row.found_by === 'tenant'),
        ];
        if (givesWay.length < over) {
          throw new ValidationError([{ path: 'url', code: PUBLIC_PAGE_LIMIT }]);
        }
        replaced = givesWay.slice(0, over);
      },
      apply: async (tx) => {
        archived = [];
        profile = [];
        for (const { id, url, version } of replaced) {
          // One that waits for its confirmation again after a tenant restore was read: what it gave
          // goes with it. A mere proposal gave nothing.
          const given = await dropPublicReading(tx, actor, { id, url, confirmed: false });
          archived.push(...given.archived);
          profile.push(...given.events);
          await tx.query(
            `delete from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, id],
          );
          // The version of a row that is gone: a tenant restore that brings it back reads it here
          // (`REMOVALS` of the restore, docs/DECISIONS.md KR3-18).
          await writeAuditEntry(tx, {
            actor,
            action: 'knowledge.source.remove',
            object: { kind: 'knowledge_source', id },
            detail: {
              archivedItems: given.archived.length,
              version: Number(version),
              replaced: true,
            },
          });
        }
        const declined = rows.find((row) => !isListed(row) && keyOf(row.url) === keyOf(page.url));
        return toPage(await writeProposal(tx, actor, { ...page, foundBy: 'tenant' }, declined));
      },
      audit: ({ id, version }) => ({ sourceId: id, version, replaced: replaced.length }),
      events: ({ id }) => [
        updated(id),
        ...replaced.map((row) => updated(row.id)),
        ...archived.map((itemId) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id: itemId } })),
        ...profile,
      ],
    });
  } catch (error) {
    if (error instanceof NothingToWrite && error.row !== null) return toPage(error.row);
    throw error;
  }
}

/**
 * Every refusal of `confirmPublicPage` that stands before its change, for a caller that counts
 * readings: answers the page as it is. With `max`, the limit of today, which can be lower than when
 * the page was listed: a proposal is refused with `knowledge_public_page_limit` when as many others
 * are confirmed, and at 0 no page is read, a confirmed one neither. A page that is on a website of
 * ours is not refused here: `requestCrawl` closes it, with the code that says why.
 */
export async function confirmablePage(
  db: TenantDb,
  input: { id: string; expectedVersion: number; max?: number },
): Promise<PublicPage> {
  const [rows, website] = await db.read(
    async (tx) => [await readRows(tx), await readWebsite(tx)] as const,
  );
  const row = listedAt(rows, input);
  if (row.running) {
    throw new ValidationError([{ path: 'id', code: 'knowledge_crawl_running' }]);
  }
  if (!(await isOwnSite(row.host))) allowedOrRefuse(row.url, website?.url ?? null, 'id');
  placeOrRefuse(rows, row, input.max);
  return toPage(row);
}

/** Refuses the reading of a page the limit of today has no place for. */
function placeOrRefuse(rows: readonly Row[], row: Row, max = Number.POSITIVE_INFINITY): void {
  const confirmed = rows.filter((one) => isListed(one) && one.confirmed_at !== null).length;
  if (max <= 0 || (row.confirmed_at === null && confirmed >= max)) {
    throw new ValidationError([{ path: 'id', code: PUBLIC_PAGE_LIMIT }]);
  }
}

/**
 * "This is us": keeps who said so and when, and queues the reading in the same change. Said again of
 * a page that is confirmed, it asks for another reading and the first confirmation stands. An
 * unknown, declined or other tenant's id is `KnowledgeNotFoundError`, a stale version
 * `KnowledgeConflictError`, a reading under way `knowledge_crawl_running`, an address that is not
 * allowed (any more) the code of `publicPageAllowed`. With `max` the places are counted again inside
 * the change, under the tenant's source lock, so two confirmations at once cannot pass it.
 */
export async function confirmPublicPage(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; max?: number },
): Promise<PublicPage> {
  // Whatever changes the row after this, a removal too, gives it another version.
  const { id, foundBy } = await confirmablePage(db, input);
  const source = await requestCrawl(db, actor, {
    id,
    kind: KIND,
    own: true,
    mustConfirm: true,
    expectedVersion: input.expectedVersion,
    first: async (tx) => {
      await lockSources(tx);
      const rows = await readRows(tx);
      placeOrRefuse(rows, listedAt(rows, input), input.max);
    },
  });
  return toPage({
    id: source.id,
    url: source.url,
    host: source.host,
    status: source.status,
    found_by: foundBy,
    confirmed_at: source.confirmedAt,
    last_crawl_at: source.lastCrawlAt,
    last_error_code: source.lastErrorCode,
    version: source.version,
    running: true,
  });
}

/**
 * "This is not us": the page is no longer confirmed nor listed, and nothing proposes it again. What
 * was read there goes: what it gave the business profile (./public-pages-values.ts), its page rows,
 * and its facts that no person edited (archived). A run under way finds no source and ends.
 */
export async function removePublicPage(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number },
): Promise<{ id: string; archivedItems: number }> {
  const id = String(input.id).toLowerCase();
  let page: Row;
  let archived: string[] = [];
  let profile: OutboxEvent[] = [];
  return commitChange(db, {
    actor,
    action: 'knowledge.public_page.remove',
    object: { kind: 'knowledge_source', id },
    authorize: async () => {},
    validate: async (tx) => {
      await lockSources(tx);
      page = listedAt(await readRows(tx, 'for update'), input);
    },
    apply: async (tx) => {
      const { url, confirmed_at } = page;
      const read = { id, url, confirmed: confirmed_at !== null };
      ({ archived, events: profile } = await dropPublicReading(tx, actor, read));
      await tx.query(
        `update tenant.knowledge_sources
            set declined_at = now(), confirmed_at = null, confirmed_by = null, status = 'idle',
                crawl_started_at = null, last_error_code = null, pages_found = 0,
                updated_by = $3::uuid, version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, actor.userId],
      );
      return { id, archivedItems: archived.length };
    },
    audit: ({ archivedItems }) => ({ archivedItems }),
    events: () => [
      updated(id),
      ...archived.map((itemId) => ({ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id: itemId } })),
      ...profile,
    ],
  });
}

// ---------- proposals ----------

type Candidate = { url: string; host: string; foundBy: 'website' | 'search' };

/** A proposal: `https:`, a start page or a short path, no file, and allowed; else null. */
function candidateOf(
  raw: string,
  website: string,
  foundBy: Candidate['foundBy'],
): Candidate | null {
  // Compared with itself only the rules about files, forms and log-in pages are left.
  if (!/^https:\/\//i.test(raw) || !isCrawlable(raw, raw)) return null;
  if (new URL(raw).pathname.split('/').filter(Boolean).length > MAX_PATH_PARTS) return null;
  const allowed = publicPageAllowed(raw, website);
  return allowed.ok ? { url: allowed.url, host: allowed.host, foundBy } : null;
}

/** The first `max` proposals of these addresses that are not known; adds them to `known`. */
function pick(
  raws: readonly string[],
  max: number,
  known: Set<string>,
  website: string,
  foundBy: Candidate['foundBy'],
): Candidate[] {
  const out: Candidate[] = [];
  for (const raw of raws) {
    if (out.length >= max) break;
    const candidate = candidateOf(raw, website, foundBy);
    if (candidate === null || known.has(keyOf(candidate.url))) continue;
    known.add(keyOf(candidate.url));
    out.push(candidate);
  }
  return out;
}

/**
 * The addresses elsewhere the pages of the website and the profile name, best first: those a page
 * gives as the business itself (`sameAs`), then by how many pages name them.
 */
async function namedByWebsite(db: TenantDb, social: readonly string[]): Promise<string[]> {
  const pages = await db.read((tx) =>
    tx.query<{ outside: unknown; same_as: unknown }>(
      `select p.found -> 'outside' as outside, p.found -> 'sameAs' as same_as
         from tenant.knowledge_crawl_pages p
         join tenant.knowledge_sources s on s.tenant_id = p.tenant_id and s.id = p.source_id
        where p.tenant_id = $1::uuid and s.kind = 'website' and s.confirmed_at is not null
          and p.state in ('read', 'unchanged') and p.found is not null
        order by p.depth, p.url`,
      [tx.tenantId],
    ),
  );
  const named = new Map<string, { url: string; sameAs: boolean; pages: number }>();
  for (const { outside, same_as } of pages) {
    if (!Array.isArray(outside)) continue;
    const onPage = new Set<string>();
    for (const [at, url] of outside.entries()) {
      if (typeof url !== 'string') continue;
      const key = keyOf(url);
      const entry = named.get(key) ?? { url, sameAs: false, pages: 0 };
      entry.sameAs ||= at < Number(same_as ?? 0);
      if (!onPage.has(key)) entry.pages += 1;
      onPage.add(key);
      named.set(key, entry);
    }
  }
  for (const url of social) {
    if (!named.has(keyOf(url))) named.set(keyOf(url), { url, sameAs: false, pages: 0 });
  }
  return [...named.values()]
    .sort((a, b) => Number(b.sameAs) - Number(a.sameAs) || b.pages - a.pages)
    .map(({ url }) => url);
}

/** What the search finds for the name in the profile; nothing without a search or a name. */
async function namedBySearch(profile: Awaited<ReturnType<typeof readProfile>>['profile']) {
  const search = publicSearch();
  const name = profile.names?.value[0] ?? profile.legalName?.value;
  if (search === null || name === undefined) return [];
  const { city = null, country = null } = profile.address?.value ?? {};
  return (await search.find({ name, city, country })).slice(0, MAX_SEARCH_RESULTS);
}

/**
 * Lists what the website and a search name as proposals, in the places that are free; answers how
 * many. Asks for none of them, and passes over every page the tenant lists or declined already.
 */
export async function suggestPublicPages(db: TenantDb, actor: Actor, max: number): Promise<number> {
  const [website, rows] = await db.read(
    async (tx) => [await readWebsite(tx), await readRows(tx)] as const,
  );
  const room = max - rows.filter(isListed).length;
  if (website === null || !website.confirmed || room <= 0) return 0;
  const { profile } = await readProfile(db);
  const known = new Set(rows.map((row) => keyOf(row.url)));
  const named = await namedByWebsite(db, profile.social?.value ?? []);
  const found = pick(named, room, known, website.url, 'website');
  if (found.length < room) {
    const results = await namedBySearch(profile);
    found.push(...pick(results, room - found.length, known, website.url, 'search'));
  }
  if (found.length === 0) return 0;

  let added: Candidate[] = [];
  try {
    const ids = await commitChange(db, {
      actor,
      action: 'knowledge.public_page.suggest',
      object: { kind: 'knowledge_public_pages', id: db.tenantId },
      authorize: async () => {},
      validate: async (tx) => {
        await lockSources(tx);
        const now = await readRows(tx);
        const taken = new Set(now.map((row) => keyOf(row.url)));
        added = found
          .filter(({ url }) => !taken.has(keyOf(url)))
          .slice(0, Math.max(0, max - now.filter(isListed).length));
        if (added.length === 0) throw new NothingToWrite(null);
      },
      apply: async (tx) => {
        const out: string[] = [];
        for (const page of added) out.push((await writeProposal(tx, actor, page, undefined)).id);
        return out;
      },
      audit: (sourceIds) => ({ sourceIds }),
      events: (sourceIds) => sourceIds.map(updated),
    });
    return ids.length;
  } catch (error) {
    if (error instanceof NothingToWrite) return 0;
    throw error;
  }
}

// ---------- the way back ----------

/** Rounds of `dropPublicPages`: a row that changes while it is dropped is read again. */
const MAX_ROUNDS = 20;

/** How many public pages the tenant has rows of, the declined ones too. */
export async function countPublicPages(db: TenantDb): Promise<number> {
  return (await db.read((tx) => readRows(tx))).length;
}

/**
 * Deletes every public page of the tenant, the declined ones too, and takes back what
 * was read there as `removePublicPage` does: before a build runs that knows websites only. Each row goes
 * in a change of its own, so a run that was cut off is finished by another one.
 */
export async function dropPublicPages(
  db: TenantDb,
  actor: Actor,
): Promise<{ pages: number; archivedItems: number }> {
  const dropped = { pages: 0, archivedItems: 0 };
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const rows = await db.read((tx) => readRows(tx));
    if (rows.length === 0) return dropped;
    for (const { id, version } of rows) {
      try {
        const removal = { id, kind: KIND, expectedVersion: Number(version) } as const;
        dropped.archivedItems += (await removeSource(db, actor, removal)).archivedItems;
        dropped.pages += 1;
      } catch (error) {
        const moved =
          error instanceof KnowledgeConflictError || error instanceof KnowledgeNotFoundError;
        if (!moved) throw error;
      }
    }
  }
  throw new KnowledgeConflictError();
}
