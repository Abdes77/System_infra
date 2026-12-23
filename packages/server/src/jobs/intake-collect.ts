// The job `intake.collect` (docs/design/part-40-core.md sections 4.5 and 5.1; autobuild/SPEC.md
// Q40.105, Q40.115): runs the collector of the project's kind of source, one slice a run, and
// writes what it answers into the run. Queued by `intake.collect.start` and `intake.runs.cancel`
// with `{ runId }`; everything else is read anew in every slice, the owner's access too.
//
// Room for others: the queue `bulk` runs one job of a workspace at a time and hands out the oldest
// first. `again` queues a new job, so an export that came in during a slice runs before the next
// one. Hence one bounded slice a run, and a wait is `again` with seconds, never a sleep.
//
// Commits: `ctx.commit` records the event done, and an event that is done runs no more. So only an
// end uses it; taking the run up, `progress_at` and a pause go through `commitInSlice`. Every one
// of them locks the run and finds it still active, else it writes nothing (`moveRun`).
import { type Change, platformApi, TenantBusyError } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { tenantMailLimits } from '../email/limits.ts';
import { type CollectAnswer, collectorOf, commitInSlice } from '../intake/collect.ts';
import {
  COLLECT_JOB,
  change,
  IntakeConflictError,
  type IntakeRun,
  moveRun,
  type RunAtWork,
  type RunMove,
  runAtWork,
  runChanged,
} from '../intake/store.ts';
import { recipientAccess } from '../notifications/recipient.ts';

/**
 * How long a collector works in one run, in milliseconds: longer than `SLICE_MS`, since a file is
 * read again in every slice, and well under the runner's 20 seconds.
 */
export const COLLECT_SLICE_MS = 12_000;
/** How long a run waits while its workspace cannot write (billing stage `restricted`, `shut`). */
export const COLLECT_PAUSE_SECONDS = 900;

export interface IntakeCollectOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
  /** The work of one run in milliseconds; default `COLLECT_SLICE_MS` (tests). */
  sliceMs?: number;
}

/** The change that brings the run to `to`. */
const moving = (
  ctx: JobContext,
  { id: runId, projectId }: IntakeRun,
  action: string,
  to: RunMove,
): Change<IntakeRun> => ({
  ...change(ctx.actor, action, 'run', runId),
  authorize: async () => {},
  apply: (tx) => moveRun(tx, { projectId, runId }, to),
  audit: ({ state, errorCode }) => ({
    projectId,
    runId,
    state,
    ...(errorCode === null ? {} : { reason: errorCode }),
  }),
  events: ({ state }) => [runChanged(projectId, runId, state)],
});

const end = async (ctx: JobContext, run: IntakeRun, to: RunMove): Promise<void> => {
  await ctx.commit(moving(ctx, run, 'run.end', to));
};

/** One slice of the run, up to what its collector answered. */
async function slice(
  ctx: JobContext,
  { run, project, progress, cursor }: RunAtWork,
  { clock = Date.now, sliceMs = COLLECT_SLICE_MS }: IntakeCollectOptions,
): Promise<JobResult> {
  const { stage } = await platformApi().billing_stage(ctx.tenantId);
  if (stage === 'restricted' || stage === 'shut') {
    return { again: { afterSeconds: COLLECT_PAUSE_SECONDS } };
  }
  if (run.cancelRequested) return end(ctx, run, { state: 'cancelled' });
  const owner = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    project.ownerUserId,
    ctx.idempotencyKey,
  );
  if (!owner) return end(ctx, run, { state: 'failed', code: 'no_access' });
  const collector = collectorOf(project.sourceKind);
  if (!collector) return end(ctx, run, { state: 'failed', code: 'source_not_available' });

  const running =
    run.state === 'running'
      ? run
      : await commitInSlice(ctx, moving(ctx, run, 'run.take_up', { state: 'running' }));
  const answer: CollectAnswer = await collector({
    ctx,
    run: running,
    project,
    progress,
    cursor,
    limits: (await tenantMailLimits(ctx.tenantId)) ?? {},
    sliceMs,
    clock,
  });
  switch (answer.state) {
    case 'done':
      return end(ctx, run, { state: 'done' });
    case 'stopped':
      return end(ctx, run, { state: 'failed', code: answer.code });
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

/** Whether the run ended while this slice worked for it: then there is nothing left to do. */
const hasEnded = (error: unknown): boolean =>
  error instanceof IntakeConflictError && error.reason === 'run_ended';

/** The handler of `intake.collect { runId }` (see the top of this file). */
export async function runIntakeCollect(
  ctx: JobContext,
  options: IntakeCollectOptions = {},
): Promise<JobResult> {
  const payload = ctx.event?.payload;
  const { runId } = (
    typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? payload : {}
  ) as { runId?: unknown };
  const found = await runAtWork(ctx.db, runId, 'collect');
  if (!found) return;
  try {
    return await slice(ctx, found, options);
  } catch (error) {
    if (hasEnded(error)) return;
    // A workspace whose places for database work are all taken: the runner queues this run again,
    // without using an attempt.
    if (ctx.lastAttempt && !(error instanceof TenantBusyError)) {
      await end(ctx, found.run, { state: 'failed', code: 'internal' }).catch((failure) => {
        if (!hasEnded(failure)) throw failure;
      });
    }
    throw error;
  }
}

/** Defines `intake.collect`, started by `job.intake.collect`, unless this process knows it. */
export function registerIntakeCollectJob(options: IntakeCollectOptions = {}): void {
  if (jobByName(COLLECT_JOB)) return;
  defineJob({
    name: COLLECT_JOB,
    queue: 'bulk',
    feature: 'intake.core',
    handler: (ctx) => runIntakeCollect(ctx, options),
  });
}
