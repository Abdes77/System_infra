// Retrieval of a tenant's facts (docs/design/part-37.md section 10; autobuild/SPEC.md Q37.7): the
// interface any module uses to put the business's knowledge into a prompt or an answer.
//
// - `coreFacts`: the pinned facts and the facts of `CORE_CATEGORIES`, not archived, at most
//   `MAX_CORE_FACTS`, in `byDisplayOrder`. The same rows always give the same list (callers cache
//   prompts built from it).
// - `retrieveKnowledge`: the facts relevant to a message. Two signals, as the source's retriever:
//   full text over the stored `search` column (`simple` configuration, GIN index of migration
//   3701) with the words of `searchTerms` as prefixes (the prefix stands in for the stemming of
//   the source's `english` configuration), and the facts of the categories `askedCategories`
//   names. `rankFacts` of `@erp/knowledge` merges them; nothing of its scoring is repeated here.
//
// Both read only through `getTenantDb(tenantId)`, in one read transaction, and never return an
// archived fact. No user text reaches `to_tsquery` but the words of `searchTerms`, which hold only
// `a-z` and `0-9`, each quoted.
// Adapted from packages/knowledge/src/knowledge/retriever.ts of the owner's repository
// (THIRD_PARTY.md).
import { getTenantDb } from '@erp/db';
import {
  askedCategories,
  byDisplayOrder,
  CORE_CATEGORIES,
  KNOWLEDGE_CATEGORIES,
  type KnowledgeCategory,
  PER_INTENT,
  type RankRow,
  rankFacts,
  searchTerms,
} from '@erp/knowledge';
import type { KnowledgeOrigin } from './items.ts';

/** A fact as a prompt sees it: no quote, page or person. */
export interface KnowledgeFact {
  id: string;
  category: KnowledgeCategory;
  title: string;
  content: string;
  origin: KnowledgeOrigin;
  pinned: boolean;
}

/** The most facts `coreFacts` returns. */
export const MAX_CORE_FACTS = 60;
/** The facts `retrieveKnowledge` returns when the caller names no limit. */
export const DEFAULT_RETRIEVE_LIMIT = 8;
/** The most facts `retrieveKnowledge` returns. */
export const MAX_RETRIEVE_LIMIT = 20;
/** The best word matches read for the ranking (a tenant holds at most 500 active facts). */
const MATCH_ROWS = 100;
/** The longest part of a message that is read for words and asked categories. */
const MAX_QUERY_CHARS = 4000;

type FactSqlRow = {
  id: string;
  category: KnowledgeCategory;
  origin: KnowledgeOrigin;
  position: number;
  title: string;
  content: string;
  pinned: boolean;
  rank?: number;
};

const toRankRow = (row: FactSqlRow): RankRow => ({
  id: row.id,
  category: row.category,
  origin: row.origin,
  position: Number(row.position),
  ...(row.rank === undefined ? {} : { rank: Number(row.rank) }),
});

const FACT_COLUMNS = 'id::text, category, origin, position, title, content, pinned';

/**
 * The pinned facts and the facts of the core categories, not archived, at most `MAX_CORE_FACTS`,
 * in display order (category, manual and import before website, position, id). When more than
 * `MAX_CORE_FACTS` qualify, the pinned facts are kept first, then the core facts in display order.
 */
export async function coreFacts(tenantId: string): Promise<KnowledgeFact[]> {
  const rows = await getTenantDb(tenantId).read((tx) =>
    tx.query<FactSqlRow>(
      `select ${FACT_COLUMNS} from tenant.knowledge_items
        where tenant_id = $1::uuid and archived_at is null
          and (pinned or category = any($2::text[]))
        order by pinned desc, array_position($3::text[], category), origin = 'website', position, id
        limit $4`,
      [tx.tenantId, [...CORE_CATEGORIES], [...KNOWLEDGE_CATEGORIES], MAX_CORE_FACTS],
    ),
  );
  return rows
    .map((row) => ({ row, order: toRankRow(row) }))
    .sort((a, b) => byDisplayOrder(a.order, b.order))
    .map(({ row }) => ({
      id: row.id,
      category: row.category,
      title: row.title,
      content: row.content,
      origin: row.origin,
      pinned: row.pinned,
    }));
}

/** `limit` as an integer in 1..`MAX_RETRIEVE_LIMIT`; anything not a number is the default. */
function clampLimit(limit: unknown): number {
  const n = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : NaN;
  if (Number.isNaN(n)) return DEFAULT_RETRIEVE_LIMIT;
  return Math.min(Math.max(n, 1), MAX_RETRIEVE_LIMIT);
}

/**
 * The `to_tsquery('simple', …)` text of the search words: each a quoted prefix, any may match.
 * `searchTerms` keeps only runs of `a-z0-9`, so no word can leave its quotes or carry an operator.
 */
function prefixQuery(terms: readonly string[]): string {
  return terms
    .filter((word) => /^[a-z0-9]+$/.test(word))
    .map((word) => `'${word}':*`)
    .join(' | ');
}

/**
 * The facts of the tenant that a message may need, best first, at most `limit` (1..20, default 8).
 * A message with no word worth searching for and no asked category returns `[]`.
 */
export async function retrieveKnowledge(
  tenantId: string,
  query: string,
  { limit = DEFAULT_RETRIEVE_LIMIT }: { limit?: number } = {},
): Promise<{ id: string; category: KnowledgeCategory; title: string; content: string }[]> {
  const wanted = clampLimit(limit);
  const text = (typeof query === 'string' ? query : '').slice(0, MAX_QUERY_CHARS);
  const tsQuery = prefixQuery(searchTerms(text));
  const asked = askedCategories(text);
  const db = getTenantDb(tenantId);
  if (tsQuery === '' && asked.length === 0) return [];

  const { matches, intent } = await db.read(async (tx) => ({
    matches:
      tsQuery === ''
        ? []
        : await tx.query<FactSqlRow & { rank: number }>(
            `select ${FACT_COLUMNS}, ts_rank(search, q) as rank
               from tenant.knowledge_items, to_tsquery('simple', $2::text) as q
              where tenant_id = $1::uuid and archived_at is null and search @@ q
              order by rank desc, id
              limit $3`,
            [tx.tenantId, tsQuery, MATCH_ROWS],
          ),
    intent:
      asked.length === 0
        ? []
        : await tx.query<FactSqlRow>(
            // The first `PER_INTENT` facts of each asked category in display order: all that
            // `rankFacts` may take of a category without a word match.
            `select ${FACT_COLUMNS} from (
               select ${FACT_COLUMNS}, row_number() over (
                        partition by category order by origin = 'website', position, id) as n
                 from tenant.knowledge_items
                where tenant_id = $1::uuid and archived_at is null and category = any($2::text[])
             ) as f
             where n <= $3`,
            [tx.tenantId, asked, PER_INTENT],
          ),
  }));

  const byId = new Map<string, FactSqlRow>();
  for (const row of [...matches, ...intent]) byId.set(row.id, row);
  return rankFacts(matches.map(toRankRow), intent.map(toRankRow), asked, wanted).flatMap((id) => {
    const row = byId.get(id);
    return row
      ? [{ id: row.id, category: row.category, title: row.title, content: row.content }]
      : [];
  });
}
