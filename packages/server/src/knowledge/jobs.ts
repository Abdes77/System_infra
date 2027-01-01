// The jobs of the knowledge base (docs/design/part-37.md section 4), listed in
// `registerServerJobs()` of packages/server/src/jobs/index.ts. `knowledge.crawl` is started by
// its own topic `job.knowledge.crawl { sourceId }`, which `addSource` and `requestCrawl` write;
// `knowledge.extract` takes the crawl's `knowledge.page.changed` events, one page each, and
// asks the setting `ai.sends` first (extract-gate.ts).
import { defineJob, jobByName, onEvent } from '@erp/jobs';
import { registerKnowledgeExtract } from './automation-run.ts';
import { crawlFailed, KNOWLEDGE_PAGE_CHANGED, runKnowledgeCrawl } from './crawl-job.ts';
import { extractFailed, KNOWLEDGE_EXTRACT_JOB } from './extract.ts';
import { runKnowledgeExtractIfAllowed } from './extract-gate.ts';
import { KNOWLEDGE_CRAWL_JOB } from './sources.ts';

/**
 * Defines the knowledge jobs, unless this process knows them already, and the automation that
 * `knowledge.extract` runs through.
 */
export function registerKnowledgeJobs(): void {
  registerKnowledgeExtract();
  if (!jobByName(KNOWLEDGE_CRAWL_JOB)) {
    defineJob({
      name: KNOWLEDGE_CRAWL_JOB,
      queue: 'bulk',
      feature: 'knowledge.crawl',
      handler: (ctx) => runKnowledgeCrawl(ctx),
      failed: crawlFailed,
    });
  }
  if (!jobByName(KNOWLEDGE_EXTRACT_JOB)) {
    const job = defineJob({
      name: KNOWLEDGE_EXTRACT_JOB,
      queue: 'bulk',
      feature: 'knowledge.crawl',
      handler: (ctx) => runKnowledgeExtractIfAllowed(ctx),
      failed: extractFailed,
    });
    onEvent(KNOWLEDGE_PAGE_CHANGED, job);
  }
}
