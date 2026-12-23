// The one way to read the business's facts, its profile, its pictures and its website
// (docs/design/part-45.md section 6; Q45.503, Q45.504). Who asks (`readers.ts`), the feature
// `knowledge.core` and the setting `ai.sends` (`may-leave.ts`) decide what is given.
//
// - The audience is a condition of the SQL: a fact this reader may not have is never selected, so
//   it cannot take a place in a limit, change a rank or an order. Archived facts and hidden
//   pictures are never selected either.
// - One read transaction, at most three queries, the state always first. A change between two of
//   them then gives an old revision with newer facts, so the caller reads again; the other order
//   would hide the change.
// - `withheld` does not depend on the question, and `revision` does not depend on the ask. What a
//   public reader is not given shows in nothing but the number `withheld`.
//
// No user text reaches `to_tsquery` but the words of `searchTerms`, which hold only `a-z` and
// `0-9`, each quoted. The search is adapted from packages/knowledge/src/knowledge/retriever.ts of
// the owner's repository (THIRD_PARTY.md).
import { createHash } from 'node:crypto';
import type { TenantDb } from '@erp/db';
import {
  askedCategories,
  type BusinessProfile,
  byDisplayOrder,
  CORE_CATEGORIES,
  isKnowledgeCategory,
  KNOWLEDGE_CATEGORIES,
  type KnowledgeCategory,
  PER_INTENT,
  type RankRow,
  rankFacts,
  searchTerms,
} from '@erp/knowledge';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { KNOWLEDGE_AUDIENCES, type KnowledgeAudience, MAX_ACTIVE_ITEMS } from './items.ts';
import { AI_SENDS_SQL, aiSendsOf, type MayLeave, mayLeaveAt } from './may-leave.ts';
import { type KnowledgeImage, profileOf, type StoredFields } from './profile.ts';
import { assertKnowledgeReader, type KnowledgeReader } from './readers.ts';

export type { BusinessProfile, KnowledgeImage, KnowledgeReader };

/** What the caller wants. What is not asked for is empty (or null) in the answer. */
export interface KnowledgeAsk {
  /** The pinned facts and those of `CORE_CATEGORIES`, at most `MAX_CORE_FACTS`. */
  core?: boolean;
  /** Every fact of these categories; beside `query` they narrow the search. */
  categories?: readonly string[];
  /** The facts a message may need, best first. */
  query?: string;
  /** Of the search (default 8, 1..20) or of the categories (default and at most 500). */
  limit?: number;
  profile?: boolean;
  images?: boolean;
  /** The business's website and the pages that were read. */
  website?: boolean;
}

export interface KnowledgeAnswer {
  facts: readonly {
    id: string;
    category: string;
    title: string;
    content: string;
    origin: string;
    byPerson: boolean;
    pinned: boolean;
    sourceUrl: string | null;
    takenAt: string | null;
  }[];
  profile: BusinessProfile | null;
  images: readonly KnowledgeImage[];
  website: { url: string; host: string } | null;
  pages: readonly { url: string }[];
  /** Facts left out by audience or by the setting: a number, never which. */
  withheld: number;
  /** Changes when anything this reader could see changes. */
  revision: string;
}

/** The feature key of the knowledge base. */
const KNOWLEDGE_CORE = 'knowledge.core';
/** The most facts of `core`. */
export const MAX_CORE_FACTS = 60;
/** The facts a search returns when the ask names no limit, and the most it returns. */
export const DEFAULT_SEARCH_LIMIT = 8;
export const MAX_SEARCH_LIMIT = 20;
/** The most pictures and pages of an answer. */
export const MAX_IMAGES_READ = 100;
export const MAX_PAGES_READ = 200;
/** The best word matches read for the ranking (a tenant holds at most 500 active facts). */
const MATCH_ROWS = 100;
/** The longest part of a message that is read for words and asked categories. */
const MAX_QUERY_CHARS = 4000;

/**
 * The named test seam of this file, as `extractHooks` of extract.ts: `runtime` reads the tenant's
 * state in place of the shared reader (30 s cache). Null outside tests.
 */
export const readHooks: { runtime: RuntimeReader | null } = { runtime: null };

const sharedRuntime = runtimeReader();

/** The audiences of the facts that may be given; none when nothing may. */
const AUDIENCES: Record<MayLeave, readonly KnowledgeAudience[]> = {
  nothing: [],
  public: ['public'],
  all: KNOWLEDGE_AUDIENCES,
};

// ---------- the revision ----------

/** The version of the list the revision is made of: raise it when the list changes. */
const REVISION_FORMAT = 1;
const revisionOf = (parts: readonly unknown[]): string =>
  createHash('sha256')
    .update(JSON.stringify([REVISION_FORMAT, ...parts]))
    .digest('hex');
/** The one revision of a reader that may have nothing. */
const NOTHING_REVISION = revisionOf(['nothing']);

const nothing = (withheld: number): KnowledgeAnswer => ({
  facts: [],
  profile: null,
  images: [],
  website: null,
  pages: [],
  withheld,
  revision: NOTHING_REVISION,
});

// ---------- the state: always, and always first ----------

/** The digest of a list of texts in SQL; the same for no row as for an empty list. */
const digest = (list: string): string =>
  `encode(sha256(convert_to(coalesce(${list}, ''), 'UTF8')), 'hex')`;
/** A row's state as a text. Its time is in it since a restore can bring a version number back. */
const ROW_STATE = `id::text || ':' || version || ':' || extract(epoch from updated_at)`;

/** The oldest website of the tenant (`$1`). */
const SITE_SQL = `select id, url, host from tenant.knowledge_sources
    where tenant_id = $1::uuid and kind = 'website' order by created_at, id limit 1`;
/** The pages of that website which were read: the shortest path first, then by address. */
const PAGES_SQL = `select url, row_number() over (order by
           char_length(substring(url from '^https://[^/?#]*([^?#]*)')), url collate "C") as n
      from tenant.knowledge_crawl_pages
     where tenant_id = $1::uuid and source_id = (select id from (${SITE_SQL}) as first_site)
       and state in ('read', 'unchanged') and url like 'https://%'
     order by n limit ${MAX_PAGES_READ}`;

/**
 * `public_*` are of the facts for everyone, `every_*` of all active ones; which of them is used is
 * decided by what the reader may have. `$2`: whether the profile is asked for.
 */
const STATE_SQL = `
  select ${AI_SENDS_SQL} as sends,
         f.*,
         p.version as profile_version,
         extract(epoch from p.updated_at)::text as profile_at,
         case when $2::boolean then p.fields end as profile_fields,
         exists (select 1 from tenant.knowledge_images as i
                  where i.tenant_id = $1::uuid and not i.hidden
                    and i.id::text = lower(p.fields #>> '{logoId,value}')) as logo_there,
         (select ${digest(`string_agg(${ROW_STATE}, ',' order by id)`)}
            from tenant.knowledge_images
           where tenant_id = $1::uuid and not hidden) as images_digest,
         s.url as site_url, s.host as site_host,
         (select ${digest(`string_agg(url, E'\\n' order by n)`)}
            from (${PAGES_SQL}) as pages) as pages_digest
    from (select count(*) filter (where audience = 'public')::int as public_count,
                 count(*)::int as every_count,
                 ${digest(
                   `string_agg(${ROW_STATE}, ',' order by id) filter (where audience = 'public')`,
                 )} as public_digest,
                 ${digest(`string_agg(${ROW_STATE}, ',' order by id)`)} as every_digest
            from tenant.knowledge_items
           where tenant_id = $1::uuid and archived_at is null) as f
    left join tenant.knowledge_profile as p on p.tenant_id = $1::uuid
    left join (${SITE_SQL}) as s on true`;

type StateRow = {
  sends: { value: unknown } | null;
  public_count: number;
  every_count: number;
  public_digest: string;
  every_digest: string;
  profile_version: number | null;
  profile_at: string | null;
  profile_fields: StoredFields | null;
  logo_there: boolean;
  images_digest: string;
  site_url: string | null;
  site_host: string | null;
  pages_digest: string;
};

// ---------- the facts ----------

const FACT_COLUMNS = `id, category, origin, position, title, content, pinned, page_url, taken_at,
  by_person`;

/**
 * All facts of an answer in one query. Every part reads `given`, the only place that names the
 * table: the active facts of the audiences `$2`. A part that is not asked for has parameters that
 * match nothing. `intent` holds the first `PER_INTENT` facts of each asked category in display
 * order: all that `rankFacts` may take of a category without a word match.
 */
const FACTS_SQL = `
  with given as not materialized (
    select id, category, origin, position, title, content, pinned, page_url, taken_at, search,
           (edited_by is not null or origin in ('manual', 'answer')) as by_person
      from tenant.knowledge_items
     where tenant_id = $1::uuid and archived_at is null and audience = any($2::text[])
  )
  (select 'core' as part, ${FACT_COLUMNS}, null::real as rank from given
    where $3::boolean and (pinned or category = any($4::text[]))
    order by pinned desc, array_position($5::text[], category), origin = 'website', position, id
    limit ${MAX_CORE_FACTS})
  union all
  (select 'match', ${FACT_COLUMNS}, ts_rank(search, q) as rank
     from given, to_tsquery('simple', $6::text) as q
    where search @@ q and ($7::text[] is null or category = any($7::text[]))
    order by rank desc, id
    limit ${MATCH_ROWS})
  union all
  (select 'intent', ${FACT_COLUMNS}, null::real from (
     select ${FACT_COLUMNS}, row_number() over (
              partition by category order by origin = 'website', position, id) as n
       from given where category = any($8::text[])
     ) as asked
    where n <= ${PER_INTENT})
  union all
  (select 'category', ${FACT_COLUMNS}, null::real from given
    where category = any($9::text[])
    order by array_position($5::text[], category), origin = 'website', position, id
    limit $10::int)`;

type FactRow = {
  part: 'core' | 'match' | 'intent' | 'category';
  id: string;
  category: string;
  origin: string;
  position: number;
  title: string;
  content: string;
  pinned: boolean;
  page_url: string | null;
  taken_at: Date | null;
  by_person: boolean;
  rank: number | null;
};

const toRankRow = (row: FactRow): RankRow => ({
  id: row.id,
  category: row.category,
  origin: row.origin,
  position: Number(row.position),
  ...(row.rank === null ? {} : { rank: Number(row.rank) }),
});

const toFact = (row: FactRow): KnowledgeAnswer['facts'][number] => ({
  id: row.id,
  category: row.category,
  title: row.title,
  content: row.content,
  origin: row.origin,
  byPerson: row.by_person,
  pinned: row.pinned,
  sourceUrl: row.page_url,
  takenAt: row.taken_at === null ? null : row.taken_at.toISOString(),
});

/** `limit` as an integer in 1..`max`; anything not a number is `fallback`. */
function clampLimit(limit: unknown, fallback: number, max: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return fallback;
  return Math.min(Math.max(Math.floor(limit), 1), max);
}

/**
 * The `to_tsquery('simple', …)` text of the search words: each a quoted prefix, any may match.
 * Null when there is none.
 */
function prefixQuery(text: string): string | null {
  const words = searchTerms(text).filter((word) => /^[a-z0-9]+$/.test(word));
  return words.length === 0 ? null : words.map((word) => `'${word}':*`).join(' | ');
}

/** What the ask wants of the facts, or null when it wants none. */
interface FactsWanted {
  core: boolean;
  tsQuery: string | null;
  /** The categories a search is narrowed to; null for all. */
  within: KnowledgeCategory[] | null;
  asked: KnowledgeCategory[];
  listed: KnowledgeCategory[];
  limit: number;
}

function factsWanted(ask: KnowledgeAsk): FactsWanted | null {
  const { categories, query, limit } = ask;
  const core = ask.core === true;
  const within = categories === undefined ? null : categories.filter(isKnowledgeCategory);
  let wanted: FactsWanted;
  if (query === undefined) {
    const most = clampLimit(limit, MAX_ACTIVE_ITEMS, MAX_ACTIVE_ITEMS);
    wanted = { core, tsQuery: null, within: null, asked: [], listed: within ?? [], limit: most };
  } else {
    const text = (typeof query === 'string' ? query : '').slice(0, MAX_QUERY_CHARS);
    wanted = {
      core,
      tsQuery: within?.length === 0 ? null : prefixQuery(text),
      within,
      asked: askedCategories(text).filter((name) => within === null || within.includes(name)),
      listed: [],
      limit: clampLimit(limit, DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT),
    };
  }
  const any = core || wanted.tsQuery !== null || wanted.asked.length + wanted.listed.length > 0;
  return any ? wanted : null;
}

/** The core facts first, then the others that are not there yet. */
function factsOf(rows: readonly FactRow[], wanted: FactsWanted): KnowledgeAnswer['facts'] {
  const part = (name: FactRow['part']) => rows.filter((row) => row.part === name);
  const inOrder = (name: FactRow['part']) => part(name).map(toRankRow).sort(byDisplayOrder);
  const ids = [
    ...inOrder('core').map((row) => row.id),
    ...rankFacts(
      part('match').map(toRankRow),
      part('intent').map(toRankRow),
      wanted.asked,
      wanted.limit,
    ),
    ...inOrder('category').map((row) => row.id),
  ];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return [...new Set(ids)].map((id) => toFact(byId.get(id) as FactRow));
}

// ---------- the pictures and the pages ----------

/** `$2`: whether the pictures are asked for, `$3`: the pages. */
const LISTS_SQL = `
  select case when $2::boolean then (
           select jsonb_agg(jsonb_build_object('id', id, 'source', source, 'pageUrl', page_url,
                    'objectKey', object_key, 'sha256', sha256, 'width', width, 'height', height,
                    'role', role, 'alt', alt) order by n)
             from (select *, row_number() over (
                            order by role = 'logo' desc, width * height desc, id) as n
                     from tenant.knowledge_images
                    where tenant_id = $1::uuid and not hidden
                    order by n limit ${MAX_IMAGES_READ}) as pictures) end as images,
         case when $3::boolean then (
           select jsonb_agg(jsonb_build_object('url', url) order by n)
             from (${PAGES_SQL}) as pages) end as pages`;

type ListsRow = { images: KnowledgeImage[] | null; pages: { url: string }[] | null };

// ---------- the one way ----------

/** The profile as it is given out: a logo whose picture is hidden or gone is left out. */
function givenProfile(state: StateRow): BusinessProfile {
  const { logoId, ...rest } = profileOf(state.profile_fields ?? {});
  return logoId !== undefined && state.logo_there ? { ...rest, logoId } : rest;
}

/**
 * What `reader` may have of the tenant's knowledge, as far as `ask` wants it. Throws
 * `UnknownKnowledgeReaderError`, before anything is read, for a reader that is not an object of
 * `readers.ts`. With an empty ask it is a cheap "has anything changed" (`revision`).
 */
export async function readKnowledge(
  db: TenantDb,
  reader: KnowledgeReader,
  ask: KnowledgeAsk,
): Promise<KnowledgeAnswer> {
  assertKnowledgeReader(reader);
  const runtime = await (readHooks.runtime ?? sharedRuntime).get(db.tenantId);
  if (!runtime?.features.includes(KNOWLEDGE_CORE)) return nothing(0);

  const wanted = factsWanted(ask);
  const profile = ask.profile === true;
  const images = ask.images === true;
  const website = ask.website === true;

  return db.read(async (tx) => {
    const [state] = await tx.query<StateRow>(STATE_SQL, [tx.tenantId, profile]);
    if (state === undefined) throw new Error('knowledge: the state query returned no row');
    const may = mayLeaveAt(aiSendsOf(tx.tenantId, state.sends), reader);
    if (may === 'nothing') return nothing(Number(state.every_count));
    const all = may === 'all';

    const rows =
      wanted === null
        ? []
        : await tx.query<FactRow>(FACTS_SQL, [
            tx.tenantId,
            [...AUDIENCES[may]],
            wanted.core,
            [...CORE_CATEGORIES],
            [...KNOWLEDGE_CATEGORIES],
            wanted.tsQuery,
            wanted.within,
            wanted.asked,
            wanted.listed,
            wanted.limit,
          ]);
    const [lists] =
      images || website ? await tx.query<ListsRow>(LISTS_SQL, [tx.tenantId, images, website]) : [];

    return {
      facts: wanted === null ? [] : factsOf(rows, wanted),
      profile: profile ? givenProfile(state) : null,
      images: lists?.images ?? [],
      website:
        website && state.site_url !== null && state.site_host !== null
          ? { url: state.site_url, host: state.site_host }
          : null,
      pages: lists?.pages ?? [],
      withheld: all ? 0 : Number(state.every_count) - Number(state.public_count),
      // Nothing of what is withheld may be in this list, for a public reader not even a sign.
      revision: revisionOf([
        may,
        all ? state.every_digest : state.public_digest,
        state.profile_version === null ? null : [Number(state.profile_version), state.profile_at],
        state.images_digest,
        state.site_url,
        state.pages_digest,
      ]),
    };
  });
}
