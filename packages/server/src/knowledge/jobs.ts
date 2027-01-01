// The jobs of the knowledge base (docs/design/part-37.md section 4), listed in
// `registerServerJobs()` of packages/server/src/jobs/index.ts. `knowledge.crawl` is started by
// its own topic `job.knowledge.crawl { sourceId }`, which `addSource` and `requestCrawl` write;
// `knowledge.extract` takes the crawl's `knowledge.page.changed` events, one page each, and
// first makes the facts of a file that is internal now internal too, whatever becomes of the run
// (narrow.ts), then asks the setting `ai.sends` (extract-gate.ts); when it fails for good, the facts a
// reading had left to it are archived (`settleFailed`). `knowledge.pictures` is started
// by its own topic `job.knowledge.pictures { sourceId }`, which the end of a website's reading writes.
// `knowledge.pictures.clear { fileIds }` removes the files of pictures that are gone; it also runs
// once a day for those whose event was lost. It keeps stored bytes in order whatever the plan says,
// so it names the feature `core`, as `files.sweep` does. It also runs after each tenant restore, for the
// pictures that came back without their files.
//
// For an account that does not pay (`@erp/jobs` `account.ts`): the pictures are dropped, not kept
// waiting, because they stay `new` on their pages and the end of the next reading asks for them
// again; so are the readings of `knowledge.refresh`, whose schedule comes again every hour (refresh.ts);
// clearing goes on in every stage, because it only deletes. It does not `settle`: the
// deletion of a closed workspace removes every object it has, and one that is opened again is
// swept the next day. The other two are named in `../jobs/accounts.ts`.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { registerKnowledgeExtract } from './automation-run.ts';
import { runKnowledgePictures } from './brand-pictures.ts';
import {
  KNOWLEDGE_PAGE_CHANGED,
  KNOWLEDGE_PICTURES_JOB,
  PROFILE_FEATURE,
  runKnowledgeCrawl,
} from './crawl-job.ts';
import { changedPageOf, KNOWLEDGE_EXTRACT_JOB, settleFailed } from './extract.ts';
import { runKnowledgeExtractIfAllowed } from './extract-gate.ts';
import { narrowForPage } from './narrow.ts';
import {
  clearPictures,
  KNOWLEDGE_PICTURES_CLEAR_JOB,
  PICTURES_CLEAR_EVERY_SECONDS,
  RESTORE_APPLIED,
} from './pictures.ts';
import {
  KNOWLEDGE_REFRESH_JOB,
  READING_FEATURE,
  REFRESH_EVERY_SECONDS,
  runKnowledgeRefresh,
} from './refresh.ts';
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
      feature: READING_FEATURE,
      handler: (ctx) => runKnowledgeCrawl(ctx),
    });
  }
  if (!jobByName(KNOWLEDGE_EXTRACT_JOB)) {
    const job = defineJob({
      name: KNOWLEDGE_EXTRACT_JOB,
      queue: 'bulk',
      feature: READING_FEATURE,
      handler: async (ctx) => {
        await narrowForPage(ctx, changedPageOf(ctx.event?.payload));
        return runKnowledgeExtractIfAllowed(ctx);
      },
      failed: (ctx) => settleFailed(ctx),
    });
    onEvent(KNOWLEDGE_PAGE_CHANGED, job);
  }
  if (!jobByName(KNOWLEDGE_PICTURES_JOB)) {
    defineJob({
      name: KNOWLEDGE_PICTURES_JOB,
      queue: 'bulk',
      feature: PROFILE_FEATURE,
      account: 'drops',
      handler: (ctx) => runKnowledgePictures(ctx),
    });
  }
  if (!jobByName(KNOWLEDGE_PICTURES_CLEAR_JOB)) {
    const job = defineJob({
      name: KNOWLEDGE_PICTURES_CLEAR_JOB,
      queue: 'bulk',
      feature: 'core',
      account: 'records',
      handler: (ctx) => clearPictures(ctx),
    });
    onEvent(RESTORE_APPLIED, job);
    defineSchedule({
      name: KNOWLEDGE_PICTURES_CLEAR_JOB,
      job,
      everySeconds: PICTURES_CLEAR_EVERY_SECONDS,
    });
  }
  if (!jobByName(KNOWLEDGE_REFRESH_JOB)) {
    const job = defineJob({
      name: KNOWLEDGE_REFRESH_JOB,
      queue: 'bulk',
      feature: PROFILE_FEATURE,
      account: 'drops',
      handler: (ctx) => runKnowledgeRefresh(ctx),
    });
    defineSchedule({ name: KNOWLEDGE_REFRESH_JOB, job, everySeconds: REFRESH_EVERY_SECONDS });
  }
}
