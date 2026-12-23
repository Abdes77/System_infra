// `knowledge`: the knowledge base of a workspace (docs/design/part-37.md section 4; autobuild/SPEC.md
// Q37.8). Administrators (grant `customize`) keep its facts (`knowledge.items.*`, feature
// `knowledge.core`) and its website source (`knowledge.sources.*`, feature `knowledge.crawl`); any
// member of a workspace with `knowledge.core` may try what the AI would find (`knowledge.search`).
// A source or fact id of another workspace answers `NOT_FOUND`, a stale `expectedVersion`
// `CONFLICT`. No answer holds a person's id (`edited` is a boolean), a job payload or a page's
// text. The categories come from the dependency-free `@erp/knowledge/categories`, never a copy.
import { KNOWLEDGE_CATEGORIES } from '@erp/knowledge/categories';
import { z } from 'zod';
import { procedure } from '../meta.ts';

/** The website source: feature `knowledge.crawl`, administrators only. */
const sourceAdmin = { feature: 'knowledge.crawl', scope: 'tenant', grant: 'customize' } as const;
/** The facts: feature `knowledge.core`, administrators only. */
const itemAdmin = { feature: 'knowledge.core', scope: 'tenant', grant: 'customize' } as const;
/** The search: feature `knowledge.core`, any member. */
const member = { feature: 'knowledge.core', scope: 'tenant' } as const;

export const knowledgeCategorySchema = z.enum(KNOWLEDGE_CATEGORIES);
export const knowledgeSourceStatusSchema = z.enum([
  'idle',
  'queued',
  'crawling',
  'ready',
  'failed',
]);
export const knowledgeOriginSchema = z.enum([
  'manual',
  'website',
  'import',
  'file',
  'public',
  'answer',
]);

/** The most facts `knowledge.search` answers, and the longest query it reads. */
export const KNOWLEDGE_SEARCH_LIMIT_MAX = 20;
export const KNOWLEDGE_SEARCH_QUERY_MAX = 500;

/** A website source as the administrator sees it: never who added it nor a page's text. */
export const knowledgeSourceSchema = z.object({
  id: z.string(),
  kind: z.enum(['website']),
  /** The start page (`https:`, the host in lower case). */
  url: z.string(),
  host: z.string(),
  status: knowledgeSourceStatusSchema,
  lastCrawlAt: z.string().nullable(),
  /**
   * The code of the last crawl's failure; `ai_off` beside the status `ready` when the website was
   * read but the setting `ai.sends` lets nothing go to the AI; else null.
   */
  lastErrorCode: z.string().nullable(),
  pagesFound: z.number().int(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** A fact: `edited` says a person changed it (the crawl leaves it alone), never who. */
export const knowledgeItemSchema = z.object({
  id: z.string(),
  /** The website source of a fact the crawl read; null for a fact a person wrote. */
  sourceId: z.string().nullable(),
  origin: knowledgeOriginSchema,
  category: knowledgeCategorySchema,
  title: z.string(),
  content: z.string(),
  /** The words of the page a website fact rests on; null for a fact a person wrote. */
  quote: z.string().nullable(),
  pageUrl: z.string().nullable(),
  pinned: z.boolean(),
  archived: z.boolean(),
  edited: z.boolean(),
  position: z.number().int(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** A fact as the AI would be given it. */
export const knowledgeFactSchema = z.object({
  id: z.string(),
  category: knowledgeCategorySchema,
  title: z.string(),
  content: z.string(),
});

const idVersion = z.object({ id: z.string(), expectedVersion: z.number().int() });

export const knowledge = {
  sources: {
    list: procedure({ ...sourceAdmin, effect: 'read' }).output(
      z.object({ sources: z.array(knowledgeSourceSchema) }),
    ),
    /**
     * Adds the workspace's website and queues its first crawl, which counts against the daily
     * cap. `VALIDATION` (path `url`): `knowledge_url_refused` (the gate's code in `message`),
     * `knowledge_one_source`, `knowledge_crawl_limit` (3 crawls of the site this UTC day).
     */
    add: procedure({ ...sourceAdmin, effect: 'spend' })
      .input(z.object({ url: z.string() }))
      .output(knowledgeSourceSchema),
    /**
     * Removes the source at `expectedVersion`: its pages are deleted and its website facts no
     * person edited are archived.
     */
    remove: procedure({ ...sourceAdmin, effect: 'change' })
      .input(idVersion)
      .output(z.object({ removed: z.literal(true) })),
    /**
     * Reads the website again. `VALIDATION` (path `id`): `knowledge_crawl_running` while a crawl
     * is queued or under way, `knowledge_crawl_limit` after 3 crawls of the site this UTC day.
     */
    crawl: procedure({ ...sourceAdmin, effect: 'spend' })
      .input(z.object({ id: z.string() }))
      .output(knowledgeSourceSchema),
  },
  items: {
    /** The facts in display order; the archived ones only with `includeArchived`. */
    list: procedure({ ...itemAdmin, effect: 'read' })
      .input(
        z.object({
          category: knowledgeCategorySchema.optional(),
          includeArchived: z.boolean().optional(),
        }),
      )
      .output(z.object({ items: z.array(knowledgeItemSchema) })),
    /**
     * Adds a fact written by a person. `VALIDATION`: `knowledge_invalid_title`,
     * `knowledge_invalid_content`, `knowledge_invalid_position`, `knowledge_item_limit` (path
     * `items`: 500 facts that are not archived).
     */
    create: procedure({ ...itemAdmin, effect: 'change' })
      .input(
        z.object({
          category: knowledgeCategorySchema,
          title: z.string(),
          content: z.string(),
          pinned: z.boolean().optional(),
          position: z.number().int().optional(),
        }),
      )
      .output(knowledgeItemSchema),
    /** Changes a fact and marks it as edited, so the crawl never changes it again. */
    update: procedure({ ...itemAdmin, effect: 'change' })
      .input(
        idVersion.extend({
          category: knowledgeCategorySchema.optional(),
          title: z.string().optional(),
          content: z.string().optional(),
          position: z.number().int().optional(),
        }),
      )
      .output(knowledgeItemSchema),
    /** Archives (`true`) or restores (`false`) a fact; a restore counts against the 500. */
    archive: procedure({ ...itemAdmin, effect: 'change' })
      .input(idVersion.extend({ archived: z.boolean() }))
      .output(knowledgeItemSchema),
    /** Pins a fact (in every prompt) or unpins it. */
    pin: procedure({ ...itemAdmin, effect: 'change' })
      .input(idVersion.extend({ pinned: z.boolean() }))
      .output(knowledgeItemSchema),
  },
  /** The workspace's facts a message would bring to the AI, best first (no archived fact). */
  search: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        query: z.string().min(1).max(KNOWLEDGE_SEARCH_QUERY_MAX),
        limit: z.number().int().min(1).max(KNOWLEDGE_SEARCH_LIMIT_MAX).optional(),
      }),
    )
    .output(z.object({ facts: z.array(knowledgeFactSchema) })),
};
