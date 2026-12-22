// The kinds of fact a business's knowledge holds. This file imports nothing at all, so that the
// API contract can use it through `@erp/knowledge/categories` without `htmlparser2`.
// Adapted from packages/core/src/contracts/knowledge.ts of the owner's repository (THIRD_PARTY.md).

export const KNOWLEDGE_CATEGORIES = [
  'services',
  'service_area',
  'hours',
  'licenses',
  'warranties',
  'financing',
  'team',
  'brands',
  'reviews',
  'differentiators',
  'pricing',
  'policies',
  'faq',
  'other',
] as const;

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export function isKnowledgeCategory(x: unknown): x is KnowledgeCategory {
  return typeof x === 'string' && (KNOWLEDGE_CATEGORIES as readonly string[]).includes(x);
}

/**
 * The categories that go into every prompt (the default of the source's
 * `knowledge.core_categories` setting; no settings registry holds it yet).
 */
export const CORE_CATEGORIES: readonly KnowledgeCategory[] = [
  'services',
  'service_area',
  'hours',
  'licenses',
  'warranties',
  'financing',
];
