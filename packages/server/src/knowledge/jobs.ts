// The jobs of the knowledge base (docs/design/part-37.md section 4), listed in
// `registerServerJobs()` of packages/server/src/jobs/index.ts. `knowledge.crawl` is started by
// its own topic `job.knowledge.crawl { sourceId }`, which `addSource` and `requestCrawl` write;
// `knowledge.extract` takes the crawl's `knowledge.page.changed` events, one page each, and
// first makes the facts of a file that is internal now internal too, whatever becomes of the run
// (narrow.ts), then asks the setting `ai.sends` (extract-gate.ts).
import { defineJob, jobByName, onEvent } from '@erp/jobs';
import { KNOWLEDGE_PAGE_CHANGED, runKnowledgeCrawl } from './crawl-job.ts';
import { changedPageOf, KNOWLEDGE_EXTRACT_JOB } from './extract.ts';
import { runKnowledgeExtractIfAllowed } from './extract-gate.ts';
import { narrowForPage } from './narrow.ts';
import { KNOWLEDGE_CRAWL_JOB } from './sources.ts';

/** Defines the knowledge jobs, unless this process knows them already. */
export function registerKnowledgeJobs(): void {
  if (!jobByName(KNOWLEDGE_CRAWL_JOB)) {
    defineJob({
      name: KNOWLEDGE_CRAWL_JOB,
      queue: 'bulk',
      feature: 'knowledge.crawl',
      handler: (ctx) => runKnowledgeCrawl(ctx),
    });
  }
  if (!jobByName(KNOWLEDGE_EXTRACT_JOB)) {
    const job = defineJob({
      name: KNOWLEDGE_EXTRACT_JOB,
      queue: 'bulk',
      feature: 'knowledge.crawl',
      handler: async (ctx) => {
        await narrowForPage(ctx, changedPageOf(ctx.event?.payload));
        return runKnowledgeExtractIfAllowed(ctx);
      },
    });
    onEvent(KNOWLEDGE_PAGE_CHANGED, job);
  }
}
