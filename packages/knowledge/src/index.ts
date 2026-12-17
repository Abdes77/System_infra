// @erp/knowledge stands alone: pure functions for the knowledge base, no `@erp/*` package, no `node:`
// module, no network, no database. Relative imports name their file with the `.ts` extension. Add
// each new name here by name, never as a star export.

export type { KnowledgeCategory } from './categories.ts';
export { CORE_CATEGORIES, isKnowledgeCategory, KNOWLEDGE_CATEGORIES } from './categories.ts';
export {
  isCrawlable,
  MAX_DEPTH,
  MAX_LINKS_PER_PAGE,
  MAX_PAGES,
  orderFrontier,
  pageKey,
  pagePriority,
  sameSite,
  siteHosts,
  toHttps,
} from './frontier.ts';
export type { PageContent } from './html.ts';
export { extractPage } from './html.ts';
export type { RankRow } from './rank.ts';
export {
  askedCategories,
  byDisplayOrder,
  INTENT_BONUS,
  PER_INTENT,
  rankFacts,
  searchTerms,
} from './rank.ts';
export type { RobotsRules } from './robots.ts';
export {
  ALLOW_ALL,
  DISALLOW_ALL,
  ROBOTS_AGENT,
  robotsForStatus,
  robotsRules,
} from './robots.ts';
export { cleanLine, cleanText } from './text.ts';
