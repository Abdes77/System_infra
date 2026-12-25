// The two old names through which a reply reads the business's facts (docs/design/part-37.md
// section 10; autobuild/SPEC.md Q37.7, Q45.506). Both are thin callers of `readKnowledge`
// (`read.ts`), which holds the one query and ranking: what is said there about order, limits and
// search words holds here.
//
// - `coreFacts`: the pinned facts and the facts of `CORE_CATEGORIES`, at most `MAX_CORE_FACTS`,
//   in display order. The same rows and settings always give the same list (callers cache prompts
//   built from it).
// - `retrieveKnowledge`: the facts relevant to a message, best first, at most `limit` (1..20,
//   default 8). A message with no word worth searching for and no asked category gives `[]`.
//
// Both read as `replyReader`, the strictest reader there is, since their callers write to leads
// through a model: only facts for the public, never an internal or archived one; nothing when an
// administrator set `ai.sends` to `off`, or when the workspace has no `knowledge.core`. A caller
// that is not a reply calls `readKnowledge` with its own reader.
//
// The procedure `knowledge.search` is not one of them: it reads with `searchReader`
// (`../procedures/knowledge.ts`), so members find all facts and `ai.sends` does not change them.
import { getTenantDb } from '@erp/db';
import type { KnowledgeCategory } from '@erp/knowledge';
import type { KnowledgeOrigin } from './items.ts';
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT, readKnowledge } from './read.ts';
import { replyReader } from './readers.ts';

export { MAX_CORE_FACTS } from './read.ts';

/** The facts `retrieveKnowledge` returns when the caller names no limit. */
export const DEFAULT_RETRIEVE_LIMIT = DEFAULT_SEARCH_LIMIT;
/** The most facts `retrieveKnowledge` returns. */
export const MAX_RETRIEVE_LIMIT = MAX_SEARCH_LIMIT;

/** A fact as a prompt sees it: no quote, page or person. */
export interface KnowledgeFact {
  id: string;
  category: KnowledgeCategory;
  title: string;
  content: string;
  origin: KnowledgeOrigin;
  pinned: boolean;
}

/** The pinned facts and the facts of the core categories that a reply may use. */
export async function coreFacts(tenantId: string): Promise<KnowledgeFact[]> {
  const { facts } = await readKnowledge(getTenantDb(tenantId), replyReader, { core: true });
  return facts.map((f) => ({
    id: f.id,
    category: f.category as KnowledgeCategory,
    title: f.title,
    content: f.content,
    origin: f.origin as KnowledgeOrigin,
    pinned: f.pinned,
  }));
}

/** The facts a reply may use for a message, best first. */
export async function retrieveKnowledge(
  tenantId: string,
  query: string,
  { limit }: { limit?: number } = {},
): Promise<{ id: string; category: KnowledgeCategory; title: string; content: string }[]> {
  const { facts } = await readKnowledge(getTenantDb(tenantId), replyReader, { query, limit });
  return facts.map((f) => ({
    id: f.id,
    category: f.category as KnowledgeCategory,
    title: f.title,
    content: f.content,
  }));
}
