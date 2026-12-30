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
import { type Change, commitChange, type Json, platformApi, TenantBusyError } from '@erp/db';
import { accountOpen, type FailedContext, type JobContext, type JobResult } from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { commitInSlice } from '../intake/collect.ts';
import {
  change,
  endingOf,
  IntakeConflictError,
  type IntakeRun,
  loadOfImport,
  moveRun,
  noteEventDropped,
  type RunAtWork,
  type RunEnd,
  type RunKind,
  type RunMove,
  runAtWork,
  runChanged,
} from '../intake/store.ts';
import { allowanceIn } from '../middleware/allowance.ts';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';

/** How long a run waits when its account closed after the runner had asked (`accountNow`). */
export const RUN_PAUSE_SECONDS = 900;

/**
 * Whether the account is open now (`accountOpen`: status and stage) and the workspace's limits with
 * its trial's laid over. The context of a job holds neither; the two are asked at once.
 */
export async function accountNow(
  tenantId: string,
): Promise<{ open: boolean; limits: Record<string, number> }> {
  const platform = platformApi();
  const [runtime, billing] = await Promise.all([
    platform.tenant_runtime(tenantId),
    platform.billing_state(tenantId),
  ]);
  if (!runtime) return { open: false, limits: {} };
  return {
    open: accountOpen({ status: runtime.status, stage: billing.stage }),
    limits: allowanceIn(runtime, billing).limits,
  };
}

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

/** What a job does for its run in one slice; `limits` are the workspace's, read for this slice. */
type Work = (
  at: RunAtWork,
  owner: Recipient,
  limits: Readonly<Record<string, number>>,
) => Promise<JobResult>;

export type Again = { again: { afterSeconds: number } };
/** What a job may have to do before its run ends. */
export interface RunHooks {
  /**
   * Called before `workOnRun` ends the run (a cancel, `no_access`, `internal`) with the end it is to
   * have: `end`, or how long to wait and then come back.
   *
   * A wait on the last attempt loses nothing: `again` is no failure, so the runner queues a new job
   * for the same event, with all its attempts, and the event stays open. What was decided stands in
   * the cursor (`ENDING`), where the hook has written it, and the next slice goes on with that end
   * instead of the work.
   */
  beforeEnd?: (at: RunAtWork, to: RunEnd) => Promise<'end' | Again>;
}

/** Ends the run as `to` once nothing has to be waited for. */
async function endOrWait(
  ctx: JobContext,
  at: RunAtWork,
  to: RunEnd,
  { beforeEnd }: RunHooks,
): Promise<JobResult> {
  const answer = beforeEnd ? await beforeEnd(at, to) : 'end';
  return answer === 'end' ? endRun(ctx, at.run, to) : answer;
}

/** One slice of the run, unless it has to wait or to end first. */
async function slice(
  ctx: JobContext,
  at: RunAtWork,
  work: Work,
  hooks: RunHooks,
): Promise<JobResult> {
  const { open, limits } = await accountNow(ctx.tenantId);
  if (!open) return { again: { afterSeconds: RUN_PAUSE_SECONDS } };
  const { run, project } = at;
  if (run.cancelRequested) return endOrWait(ctx, at, { state: 'cancelled' }, hooks);
  const decided = hooks.beforeEnd ? endingOf(at.cursor) : null;
  if (decided) return endOrWait(ctx, at, decided, hooks);
  const owner = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    project.ownerUserId,
    ctx.idempotencyKey,
  );
  if (!owner) return endOrWait(ctx, at, { state: 'failed', code: 'no_access' }, hooks);
  return work(at, owner, limits);
}

/**
 * The run of `kind` an event names, whatever its payload is: by `runId`, and a load also by
 * `importId`, the import of its batch, as the events of `records.import` name it. Null for the
 * import of anybody else.
 */
async function runNamedBy(
  { db, event }: Pick<JobContext, 'db' | 'event'>,
  kind: RunKind,
): Promise<RunAtWork | null> {
  const payload: Json | undefined = event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  if (kind === 'load' && payload.runId === undefined) return loadOfImport(db, payload.importId);
  return runAtWork(db, payload.runId, kind);
}

/**
 * The `dropped` of a job of a run: the runner drops the event because the account is not open. The
 * run stays as it is and notes that it has no event any more, so that the first sweep after the
 * opening sends a new one, whenever the run last moved or was asked.
 */
export const noteDropped =
  (kind: RunKind) =>
  async (ctx: FailedContext): Promise<void> => {
    const found = await runNamedBy(ctx, kind);
    if (!found) return;
    const at = { projectId: found.run.projectId, runId: found.run.id };
    try {
      await commitChange(ctx.db, {
        ...change(ctx.actor, 'run.drop', 'run', at.runId),
        authorize: async () => {},
        apply: (tx) => noteEventDropped(tx, at),
        audit: () => ({ ...at, reason: ctx.code }),
        events: (state) => [runChanged(at.projectId, at.runId, state)],
      });
    } catch (error) {
      if (!hasEnded(error)) throw error;
    }
  };

/** Ends the run whose last attempt failed with `error`, or answers how long its end has to wait. */
async function endInternal(
  ctx: JobContext,
  found: RunAtWork,
  hooks: RunHooks,
  error: unknown,
): Promise<JobResult> {
  const { id, kind } = found.run;
  try {
    // Read anew: the slice that failed may have decided on another end, or moved the batch.
    const at = hooks.beforeEnd ? await runAtWork(ctx.db, id, kind) : found;
    if (!at) return;
    const decided = hooks.beforeEnd ? endingOf(at.cursor) : null;
    const to = decided ?? { state: 'failed', code: 'internal' };
    const answer = await endOrWait(ctx, at, to, hooks);
    // This attempt does not fail then, so the runner reports nothing of the error.
    if (answer) console.error(`${ctx.job}: run ${id} failed and waits to end`, scrubError(error));
    return answer;
  } catch (failure) {
    if (!hasEnded(failure)) throw failure;
  }
}

/**
 * Runs `work` for the run of `kind` that the event names (`runNamedBy`); nothing for any other id
 * and for a run that is over. An error on the last attempt ends the run as `internal`.
 */
export async function workOnRun(
  ctx: JobContext,
  kind: RunKind,
  work: Work,
  hooks: RunHooks = {},
): Promise<JobResult> {
  const found = await runNamedBy(ctx, kind);
  if (!found) return;
  try {
    return await slice(ctx, found, work, hooks);
  } catch (error) {
    if (hasEnded(error)) return;
    // A workspace whose places for database work are all taken: the runner queues this run again,
    // without using an attempt.
    if (ctx.lastAttempt && !(error instanceof TenantBusyError)) {
      const waits = await endInternal(ctx, found, hooks, error);
      if (waits) return waits;
    }
    throw error;
  }
}
