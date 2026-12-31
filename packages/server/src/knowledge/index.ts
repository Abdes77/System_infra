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
// What the platform still has to ask about the business, for every module that asks (TWS4).
export type { AskFor, KnowledgeQuestion, QuestionKey } from './questions.ts';
export { askTenant, listQuestions, QUESTION_KEYS } from './questions.ts';
export type { KnowledgeFact } from './retrieve.ts';
export { coreFacts, retrieveKnowledge } from './retrieve.ts';
export type { Site } from './site.ts';
export { siteOf, sitePolicy } from './site.ts';

// The one way to read the facts, the profile, the pictures and the website (docs/design/part-45.md).

export type { KnowledgeAudience } from './items.ts';
export type { MayLeave } from './may-leave.ts';
export { mayLeave } from './may-leave.ts';
export type {
  BusinessProfile,
  KnowledgeAnswer,
  KnowledgeAsk,
  KnowledgeImage,
  KnowledgeReader,
} from './read.ts';
export { readKnowledge } from './read.ts';
export {
  advertisingReader,
  assistantReader,
  extractReader,
  finderReader,
  replyReader,
  websiteReader,
} from './readers.ts';
