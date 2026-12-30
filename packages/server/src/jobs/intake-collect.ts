// The job `intake.collect` (docs/design/part-40-core.md sections 4.5 and 5.1; autobuild/SPEC.md
// Q40.105, Q40.115): runs the collector of the project's kind of source, one slice a run, and
// writes what it answers into the run. Queued by `intake.collect.start` and `intake.runs.cancel`
// with `{ runId }`. What it shares with the other jobs of a run is `intake-run.ts`. Loading it makes
// the collector of connected projects known (`../intake/connected/index.ts`).
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { type CollectAnswer, collectorOf, commitInSlice } from '../intake/collect.ts';
import '../intake/connected/index.ts';
import { COLLECT_JOB, type IntakeRun, type RunAtWork } from '../intake/store.ts';
import type { Recipient } from '../notifications/recipient.ts';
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

/** The collector took its `done` back: nothing of the last commit is written. */
class NotDone extends Error {}

/**
 * Ends the run as `done` once `confirm` says that it may, in the one commit that also records the
 * event done. Else nothing is written, the event stays open, and the next slice comes at once.
 */
async function endConfirmed(
  ctx: JobContext,
  run: IntakeRun,
  confirm: NonNullable<Extract<CollectAnswer, { state: 'done' }>['confirm']>,
): Promise<JobResult> {
  const end = moving(ctx, run, 'run.end', { state: 'done' });
  try {
    await ctx.commit({
      ...end,
      apply: async (tx) => {
        // As `markStagingStale` locks it: a table is out of date before this question or after the end.
        await tx.query(
          `select 1 from tenant.intake_projects
            where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tx.tenantId, run.projectId],
        );
        if (!(await confirm(tx))) throw new NotDone();
        return end.apply(tx);
      },
    });
  } catch (error) {
    if (error instanceof NotDone) return { again: { afterSeconds: 0 } };
    throw error;
  }
}

/** One slice of the run, up to what its collector answered. */
async function slice(
  ctx: JobContext,
  { run, project, progress, cursor }: RunAtWork,
  owner: Recipient,
  limits: Readonly<Record<string, number>>,
  { clock = Date.now, sliceMs = COLLECT_SLICE_MS }: IntakeCollectOptions,
): Promise<JobResult> {
  const collector = collectorOf(project.sourceKind);
  if (!collector) return endRun(ctx, run, { state: 'failed', code: 'source_not_available' });

  const answer: CollectAnswer = await collector({
    ctx,
    run: await takeUp(ctx, run),
    project,
    owner,
    progress,
    cursor,
    limits,
    sliceMs,
    clock,
  });
  switch (answer.state) {
    case 'done':
      if (answer.confirm) return endConfirmed(ctx, run, answer.confirm);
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
  options: IntakeCollectOptions = {},
): Promise<JobResult> =>
  workOnRun(ctx, 'collect', (at, owner, limits) => slice(ctx, at, owner, limits, options));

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
