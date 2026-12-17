// The jobs of the knowledge base (docs/design/part-37.md section 4), listed in
// `registerServerJobs()` of packages/server/src/jobs/index.ts. `knowledge.crawl` is started by
// its own topic `job.knowledge.crawl { sourceId }`, which `addSource` and `requestCrawl` write.
import { defineJob, jobByName } from '@erp/jobs';
import { runKnowledgeCrawl } from './crawl-job.ts';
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
}
