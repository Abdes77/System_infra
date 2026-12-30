// The job `intake.collect` (docs/design/part-40-core.md sections 4.5 and 5.1; autobuild/SPEC.md
// Q40.105, Q40.115): runs the collector of the project's kind of source, one slice a run, and
// writes what it answers into the run. Queued by `intake.collect.start` and `intake.runs.cancel`
// with `{ runId }`. What it shares with the other jobs of a run is `intake-run.ts`.
import { defineJob, type JobContext, type JobResult, jobByName, RUN_LIMIT_MS } from '@erp/jobs';
import {
  type CollectAnswer,
  type CollectSlice,
  collectorOf,
  commitInSlice,
} from '../intake/collect.ts';
import { COLLECT_JOB, type RunAtWork } from '../intake/store.ts';
import { endRun, moving, noteDropped, RUN_PAUSE_SECONDS, takeUp, workOnRun } from './intake-run.ts';

/**
 * How long a collector works in one run, in milliseconds: longer than `SLICE_MS`, since a file is
 * read again in every slice, and well under the runner's 20 seconds.
 */
export const COLLECT_SLICE_MS = 12_000;
/** How long a run waits when its account closed after the runner had asked. */
export const COLLECT_PAUSE_SECONDS = RUN_PAUSE_SECONDS;

export interface IntakeCollectOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
  /** The work of one run in milliseconds; default `COLLECT_SLICE_MS` (tests). */
  sliceMs?: number;
}

/** One slice of the run, up to what its collector answered. */
async function slice(
  ctx: JobContext,
  { run, project, progress, cursor }: RunAtWork,
  given: Pick<CollectSlice, 'limits' | 'features' | 'left' | 'clock' | 'sliceMs'>,
): Promise<JobResult> {
  const collector = collectorOf(project.sourceKind);
  if (!collector) return endRun(ctx, run, { state: 'failed', code: 'source_not_available' });

  const answer: CollectAnswer = await collector({
    ctx,
    run: await takeUp(ctx, run),
    project,
    progress,
    cursor,
    ...given,
  });
  switch (answer.state) {
    case 'done':
      return endRun(ctx, run, { state: 'done' });
    case 'stopped':
      return endRun(ctx, run, { state: 'failed', code: answer.code });
    case 'paused':
      await commitInSlice(
        ctx,
        moving(ctx, run, 'run.pause', { state: 'paused', code: answer.code }),
      );
      return;
    case 'again':
      await commitInSlice(ctx, moving(ctx, run, 'run.progress', { state: 'running' }));
      return { again: { afterSeconds: answer.afterSeconds } };
  }
}

/** The handler of `intake.collect { runId }` (see the top of this file). */
export const runIntakeCollect = (
  ctx: JobContext,
  { clock = Date.now, sliceMs = COLLECT_SLICE_MS }: IntakeCollectOptions = {},
): Promise<JobResult> => {
  // By `clock` too, which may be a test's own.
  const end = clock() + (ctx.deadline ? ctx.deadline.getTime() - Date.now() : RUN_LIMIT_MS);
  const left = () => end - clock();
  return workOnRun(ctx, 'collect', (at, _owner, account) =>
    slice(ctx, at, { ...account, left, clock, sliceMs }),
  );
};

/** Defines `intake.collect`, started by `job.intake.collect`, unless this process knows it. */
export function registerIntakeCollectJob(options: IntakeCollectOptions = {}): void {
  if (jobByName(COLLECT_JOB)) return;
  defineJob({
    name: COLLECT_JOB,
    queue: 'bulk',
    // For an account that is not open the event is recorded done and the run stays as it is: the
    // first `intake.sweep` after the opening sends it again. A slice under way asks for itself.
    account: 'drops',
    dropped: noteDropped('collect'),
    feature: 'intake.core',
    handler: (ctx) => runIntakeCollect(ctx, options),
  });
}
