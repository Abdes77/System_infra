// The one way of the planner to the knowledge base (Q41.1404). No other file of this folder reads
// it (test/advertising/planner/imports.test.ts holds that). What may be read, and for whom, is
// decided by `readKnowledge` with the reader of advertising (docs/HOWTO.md, "Read the knowledge
// base"). It reads only.
import type { TenantDb } from '@erp/db';
import { advertisingReader, readKnowledge } from '../../knowledge/index.ts';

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

/** Facts of these origins were brought by a person of the tenant, though nobody typed them. */
const BROUGHT: ReadonlySet<string> = new Set(['import', 'file']);

/**
 * The active facts of the wanted categories in display order, the tenant's website and the pages
 * read of it: what advertising may know, so only facts for everyone. Nothing when `knowledge.core`
 * is off, the tenant's state is unknown or its setting `ai.sends` is `off`.
 */
export const readBusiness: ReadBusiness = async (db, input) => {
  const { facts, website, pages } = await readKnowledge(db, advertisingReader, {
    categories: input.categories,
    website: true,
  });
  return {
    facts: facts.map(({ id, category, title, content, byPerson, origin }) => ({
      id,
      category,
      title,
      content,
      byPerson: byPerson || BROUGHT.has(origin),
    })),
    website,
    pages: [...pages],
  };
};

/**
 * May facts leave for an AI now? No when `readBusiness` would give nothing whatever the tenant holds:
 * `ai.sends` is `off`, `knowledge.core` is off or the tenant's state is unknown. For a request made
 * of words that were stored earlier. No fact is read: the profile is an object, if an empty one,
 * whenever this reader may have anything, and null when it may not; it is not handed on.
 */
export const factsMayLeave = async (db: TenantDb): Promise<boolean> =>
  (await readKnowledge(db, advertisingReader, { profile: true })).profile !== null;
