// The jobs of the knowledge base (docs/design/part-37.md section 4), listed in
// `registerServerJobs()` of packages/server/src/jobs/index.ts. `knowledge.crawl` is started by
// its own topic `job.knowledge.crawl { sourceId }`, which `addSource` and `requestCrawl` write;
// `knowledge.extract` takes the crawl's `knowledge.page.changed` events, one page each, and
// first makes the facts of a file that is internal now internal too, whatever becomes of the run
// (narrow.ts), then asks the setting `ai.sends` (extract-gate.ts). `knowledge.pictures` is started
// by its own topic `job.knowledge.pictures { sourceId }`, which the end of a website's reading writes.
// `knowledge.pictures.clear { fileIds }` removes the files of pictures that are gone; it also runs
// once a day for those whose event was lost. It keeps stored bytes in order whatever the plan says,
// so it names the feature `core`, as `files.sweep` does.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { runKnowledgePictures } from './brand-pictures.ts';
import {
  KNOWLEDGE_PAGE_CHANGED,
  KNOWLEDGE_PICTURES_JOB,
  PROFILE_FEATURE,
  runKnowledgeCrawl,
} from './crawl-job.ts';
import { changedPageOf, KNOWLEDGE_EXTRACT_JOB } from './extract.ts';
import { runKnowledgeExtractIfAllowed } from './extract-gate.ts';
import { narrowForPage } from './narrow.ts';
import {
  clearPictures,
  KNOWLEDGE_PICTURES_CLEAR_JOB,
  PICTURES_CLEAR_EVERY_SECONDS,
} from './pictures.ts';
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
  if (!jobByName(KNOWLEDGE_PICTURES_JOB)) {
    defineJob({
      name: KNOWLEDGE_PICTURES_JOB,
      queue: 'bulk',
      feature: PROFILE_FEATURE,
      handler: (ctx) => runKnowledgePictures(ctx),
    });
  }
  if (!jobByName(KNOWLEDGE_PICTURES_CLEAR_JOB)) {
    const job = defineJob({
      name: KNOWLEDGE_PICTURES_CLEAR_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => clearPictures(ctx),
    });
    defineSchedule({
      name: KNOWLEDGE_PICTURES_CLEAR_JOB,
      job,
      everySeconds: PICTURES_CLEAR_EVERY_SECONDS,
    });
  }
}
