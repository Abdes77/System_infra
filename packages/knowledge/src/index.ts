// @erp/knowledge stands alone: pure functions for the knowledge base, no `@erp/*` package (only
// the subpath `./playbooks` reads currency codes from `@erp/money`), no `node:` module, no network,
// no database. Relative imports name their file with the `.ts` extension. Add each new name here by
// name, never as a star export.

export type { KnowledgeCategory } from './categories.ts';
export { CORE_CATEGORIES, isKnowledgeCategory, KNOWLEDGE_CATEGORIES } from './categories.ts';
export type { DropReason, ExtractedFact, PageForFacts, VerifiedFacts } from './extract.ts';
export {
  MAX_FACT_TITLE,
  MAX_FACTS_PER_PAGE,
  MAX_QUOTE,
  MAX_WEBSITE_FACT_CONTENT,
  MIN_QUOTE_WORDS,
  moneyAmounts,
  quoteIsOnPage,
  verifyFacts,
} from './extract.ts';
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
export type { Brand, LogoCandidate, PictureFound } from './profile/brand.ts';
export {
  brandFrom,
  MAX_BRAND_CSS,
  MAX_STYLE_SHEETS,
  picturesOf,
  styleSheetsOf,
} from './profile/brand.ts';
export { contactFrom } from './profile/details.ts';
export type {
  BusinessProfile,
  ProfileField,
  ProfileFieldName,
  ProfileFrom,
  ProfileValues,
} from './profile/fields.ts';
export {
  PROFILE_FIELDS,
  PROFILE_INVALID,
  PROFILE_ORIGINS,
  parseProfileValue,
} from './profile/fields.ts';
export type {
  Found,
  FoundAddress,
  FoundDay,
  FoundFieldName,
  FoundFields,
  FoundHours,
  PageContact,
  PageFound,
  ProfilePage,
  Sure,
} from './profile/found.ts';
export { hoursFrom } from './profile/hours.ts';
export type {
  KnownField,
  KnownProfile,
  MergedField,
  MergedProfile,
  MergedValues,
  MergeQuestion,
  PublicValue,
  TakenBack,
} from './profile/merge.ts';
export { givenByPages, mergeProfile, sameAnswer, saysAll, withoutPage } from './profile/merge.ts';
export type { PersonalReason } from './profile/people.ts';
export { personalFact, withoutPersonal } from './profile/people.ts';
export { MAX_SITEMAP_FILES, readSitemap, sitemapsToAsk } from './profile/sitemap.ts';
export { socialFrom } from './profile/social.ts';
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
export {
  cleanLine,
  cleanText,
  comparable,
  looksLikeInstruction,
  shortHash,
  slug,
} from './text.ts';
