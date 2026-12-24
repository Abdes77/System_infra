// The knowledge base of the server (docs/design/part-37.md): what other parts may use. The crawl
// (`crawlSlice`, `readPage`) is reusable apart from the knowledge source and its job: the caller
// gives the gate, the site policy and a `CrawlPageStore`.
export type {
  CrawlLimits,
  CrawlLink,
  CrawlPage,
  CrawlPageStore,
  CrawlSliceOptions,
  CrawlSliceResult,
  PageOutcome,
  ReadPageOptions,
  RobotsVerdict,
} from './crawl.ts';
export { crawlSlice, DEFAULT_CRAWL_LIMITS, readPage } from './crawl.ts';
export type { FactRetriever, LookUpFactsOptions, PromptFact } from './look-up.ts';
export {
  factsBlock,
  LOOK_UP_FACTS,
  LOOK_UP_FACTS_LIMIT,
  LookUpFactsInput,
  lookUpFactsResult,
  lookUpFactsTool,
  MAX_FACT_LOOKUPS,
} from './look-up.ts';
export { playbookFor } from './playbooks.ts';
export type { KnowledgeFact } from './retrieve.ts';
export { coreFacts, retrieveKnowledge } from './retrieve.ts';
export type { Site } from './site.ts';
export { siteOf, sitePolicy } from './site.ts';
