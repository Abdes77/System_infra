// What the jobs that work on a run of the intake share (docs/design/part-40-core.md section 4.5):
// one slice of the run its event names, with everything else read anew in every slice, the access
// of the project's owner too.
//
// Room for others: the queue `bulk` runs one job of a workspace at a time and hands out the oldest
// first. `again` queues a new job, so an export that came in during a slice runs before the next
// one. Hence one bounded slice a run, and a wait is `again` with seconds, never a sleep.
//
// Commits: `ctx.commit` records the event done, and an event that is done runs no more. So only an
// end uses it; taking the run up, `progress_at` and a pause go through `commitInSlice`. Every one
// of them locks the run and finds it still active, else it writes nothing (`moveRun`).
import { type Change, platformApi, TenantBusyError } from '@erp/db';
import type { JobContext, JobResult } from '@erp/jobs';
import { commitInSlice } from '../intake/collect.ts';
import {
  change,
  IntakeConflictError,
  type IntakeRun,
  moveRun,
  type RunAtWork,
  type RunKind,
  type RunMove,
  runAtWork,
  runChanged,
} from '../intake/store.ts';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';

/** How long a run waits while its workspace cannot write (billing stage `restricted`, `shut`). */
export const RUN_PAUSE_SECONDS = 900;

/** The change that brings the run to `to`. */
export const moving = (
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

/** Ends the run, and with it the event. */
export const endRun = async (ctx: JobContext, run: IntakeRun, to: RunMove): Promise<void> => {
  await ctx.commit(moving(ctx, run, 'run.end', to));
};

/** Says that the run is at work, unless it says so already. */
export const takeUp = async (ctx: JobContext, run: IntakeRun): Promise<IntakeRun> =>
  run.state === 'running'
    ? run
    : commitInSlice(ctx, moving(ctx, run, 'run.take_up', { state: 'running' }));

/** Whether the run ended while this slice worked for it: then there is nothing left to do. */
const hasEnded = (error: unknown): boolean =>
  error instanceof IntakeConflictError && error.reason === 'run_ended';

/** One slice of the run, unless it has to wait or to end first. */
async function slice(
  ctx: JobContext,
  at: RunAtWork,
  work: (at: RunAtWork, owner: Recipient) => Promise<JobResult>,
): Promise<JobResult> {
  const { stage } = await platformApi().billing_stage(ctx.tenantId);
  if (stage === 'restricted' || stage === 'shut') {
    return { again: { afterSeconds: RUN_PAUSE_SECONDS } };
  }
  const { run, project } = at;
  if (run.cancelRequested) return endRun(ctx, run, { state: 'cancelled' });
  const owner = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    project.ownerUserId,
    ctx.idempotencyKey,
  );
  if (!owner) return endRun(ctx, run, { state: 'failed', code: 'no_access' });
  return work(at, owner);
}

/**
 * Runs `work` for the run of `kind` that the event names with `{ runId }`; nothing for any other id
 * and for a run that is over. An error on the last attempt ends the run as `internal`.
 */
export async function workOnRun(
  ctx: JobContext,
  kind: RunKind,
  work: (at: RunAtWork, owner: Recipient) => Promise<JobResult>,
): Promise<JobResult> {
  const payload = ctx.event?.payload;
  const { runId } = (
    typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? payload : {}
  ) as { runId?: unknown };
  const found = await runAtWork(ctx.db, runId, kind);
  if (!found) return;
  try {
    return await slice(ctx, found, work);
  } catch (error) {
    if (hasEnded(error)) return;
    // A workspace whose places for database work are all taken: the runner queues this run again,
    // without using an attempt.
    if (ctx.lastAttempt && !(error instanceof TenantBusyError)) {
      await endRun(ctx, found.run, { state: 'failed', code: 'internal' }).catch((failure) => {
        if (!hasEnded(failure)) throw failure;
      });
    }
    throw error;
  }
}
