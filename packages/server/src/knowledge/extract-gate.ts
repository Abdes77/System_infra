// The gate before the extraction (Q45.505): the handler of `knowledge.extract`. When the setting
// `ai.sends` of the run's tenant lets nothing leave, no page goes to a model: the page is marked
// `ai_off` and the run ends, with no model call, no request counted and no usage written. In
// every other case the run is `runKnowledgeExtract` of `extract.ts`, unchanged.
//
// The setting is read once, at the start of each run, and a run is one page: a setting changed
// while a run is under way counts from the next page on. The page under way ends as it began.
//
// A mark clears the page's `content_hash`, so once the setting is changed the next reading of the
// website reports the page again and it becomes facts.
import type { JobContext, JobResult } from '@erp/jobs';
import { KnowledgeNotFoundError } from './errors.ts';
import { changedPageOf, ExtractionSuperseded, markPage, runKnowledgeExtract } from './extract.ts';
import { mayLeave } from './may-leave.ts';
import { extractReader } from './readers.ts';

/** The code of a page, and of a source that is `ready`, whose text was not sent to the AI. */
export const AI_OFF = 'ai_off';

/** The handler of `knowledge.extract` for the event `knowledge.page.changed`. */
export async function runKnowledgeExtractIfAllowed(ctx: JobContext): Promise<JobResult> {
  const page = changedPageOf(ctx.event?.payload);
  if (page === null || (await mayLeave(ctx.db, extractReader)) !== 'nothing') {
    return runKnowledgeExtract(ctx);
  }
  if (ctx.signal.aborted) throw new Error('knowledge.extract: run cut off');
  try {
    await ctx.commit(markPage(ctx, page, AI_OFF));
  } catch (error) {
    // The page or its source is gone, or a newer crawl read the page again: nothing to mark.
    if (error instanceof KnowledgeNotFoundError || error instanceof ExtractionSuperseded) return;
    throw error;
  }
}
