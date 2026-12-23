// The one way of the planner to the knowledge base (Q41.1404). No other file of this folder reads
// it (test/advertising/planner/imports.test.ts holds that), so that part 45 can swap the body of
// `readBusiness` and nothing else. It reads only and logs nothing.
import type { TenantDb } from '@erp/db';
import { listItems } from '../../knowledge/items.ts';
import { listSources } from '../../knowledge/sources.ts';
import { runtimeReader } from '../../middleware/tenant-state.ts';

export interface BusinessFact {
  /** Any text: nothing of ours parses it, another source may bring ids of its own form. */
  id: string;
  category: string;
  title: string;
  content: string;
  /** True: written or changed by a person of the tenant. */
  byPerson: boolean;
}
export interface BusinessKnowledge {
  facts: BusinessFact[];
  website: { url: string; host: string } | null;
  /** Pages the crawler read, https, at most 200, shortest path first. */
  pages: { url: string }[];
}
export type ReadBusiness = (
  db: TenantDb,
  input: { categories: readonly string[] },
) => Promise<BusinessKnowledge>;

const MAX_PAGES = 200;

const sharedRuntime = runtimeReader();

/** The pages of one source; the path is what stands between the host and a query or fragment. */
function pagesOf(db: TenantDb, sourceId: string): Promise<{ url: string }[]> {
  return db.read((tx) =>
    tx.query<{ url: string }>(
      `select url from tenant.knowledge_crawl_pages
        where tenant_id = $1::uuid and source_id = $2::uuid
          and state in ('read', 'unchanged') and url like 'https://%'
        order by char_length(substring(url from '^https://[^/?#]*([^?#]*)')), url collate "C"
        limit $3::int`,
      [tx.tenantId, sourceId, MAX_PAGES],
    ),
  );
}

/**
 * The active facts of the wanted categories in display order, the tenant's website and the pages
 * read of it. Nothing when `knowledge.core` is off or the tenant's state is unknown.
 */
export const readBusiness: ReadBusiness = async (db, input) => {
  const runtime = await sharedRuntime.get(db.tenantId);
  if (!runtime?.features.includes('knowledge.core')) return { facts: [], website: null, pages: [] };

  const wanted = new Set(input.categories);
  const facts = (await listItems(db))
    .filter((item) => wanted.has(item.category))
    .map((item) => ({
      id: item.id,
      category: item.category,
      title: item.title,
      content: item.content,
      // A fact of an import was brought by a person.
      byPerson: item.origin !== 'website' || item.editedBy !== null,
    }));

  const [source] = await listSources(db);
  if (!source) return { facts, website: null, pages: [] };
  return {
    facts,
    website: { url: source.url, host: source.host },
    pages: await pagesOf(db, source.id),
  };
};
