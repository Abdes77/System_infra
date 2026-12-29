// The hourly job for a tenant's own tests (design part 43, 7.6): one query says whether anything is
// to do, then the steps run in order. A step is one file in steps/ and one line in
// `TENANT_TICK_STEPS`. The runner skips a tenant without the feature; its open tests are closed, and
// its old units deleted, by the platform's tick (packages/server-admin/src/experiments/tick.ts).
import { commitChange } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { tenantFiguresStep } from './figures.ts';
import { purgeUnitsStep } from './steps/purge-units.ts';
import { recheckStep } from './steps/recheck.ts';
import { resendIndexStep } from './steps/resend-index.ts';
import { returnsStep } from './steps/returns.ts';
import { watchStep } from './steps/watch.ts';
import { tenantWork } from './work.ts';

export const EXPERIMENTS_TENANT_TICK_JOB = 'experiments.tenant-tick';

export interface TenantTickStep {
  name: string;
  /**
   * `again`: work is left that the next run can go on with, a second from now; every step runs again
   * then. A step watches `ctx.signal` and leaves the others their share of the 20 seconds.
   */
  run(ctx: JobContext, now: Date): Promise<{ again: boolean }>;
}

/**
 * Every step of the job, in the order they run. A wanted return comes first of all, because it needs
 * nothing of the platform and of no kind's `measure`. The figures come before the watch, which decides on
 * them; they begin nothing after 10 seconds, so that `recheck` (5) and `watch` (3) have their share of the
 * 20. What takes a version out, and the watch that confirms what was checked, come before the index rows,
 * which take 8 seconds and fail while the platform is away.
 *
 * The job runs in every billing stage (it `records`, `jobs/accounts.ts`): its steps delete by date, write
 * index rows again, measure what happened and take versions back. The one that applies a result, `watch`,
 * asks the account itself (`tenantPolicyNow`) and applies and confirms nothing while it is not open.
 */
export const TENANT_TICK_STEPS: readonly TenantTickStep[] = [
  returnsStep(),
  tenantFiguresStep,
  recheckStep(),
  watchStep(),
  resendIndexStep(),
  purgeUnitsStep,
];

/** One run at `now`. A step that fails does not keep the next from running; the run then fails. */
export async function tenantTick(
  ctx: JobContext,
  {
    now = new Date(),
    steps = TENANT_TICK_STEPS,
  }: { now?: Date; steps?: typeof TENANT_TICK_STEPS } = {},
): Promise<JobResult> {
  const { open, moved, oldUnits } = await tenantWork(ctx.db, now);
  if (open.length === 0 && !moved && !oldUnits) return;
  let again = false;
  const failures: unknown[] = [];
  for (const step of steps) {
    if (ctx.signal.aborted) break;
    try {
      again = (await step.run(ctx, now)).again || again;
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
  return again ? { again: { afterSeconds: 1 } } : undefined;
}

/**
 * The context with a commit of its own for each change. A run makes many changes, and `ctx.commit` records the event
 * of the run done with the first one: the retry of a step that failed, and the run `again` asks for, would then be
 * skipped, and nobody would hear of the failure. The runner records the event done when a run ends without `again`.
 * Every change here can be made again without harm; one that is cut off begins none.
 */
const withOwnCommits = (ctx: JobContext): JobContext => ({
  ...ctx,
  commit: async (change) => {
    ctx.signal.throwIfAborted();
    return commitChange(ctx.db, change);
  },
});

/** Defines the job and its hourly schedule, unless this process knows them already. */
export function registerExperimentsTenantTickJob(): void {
  if (jobByName(EXPERIMENTS_TENANT_TICK_JOB)) return;
  const job = defineJob({
    name: EXPERIMENTS_TENANT_TICK_JOB,
    queue: 'automation',
    feature: 'experiments.core',
    handler: (ctx) => tenantTick(withOwnCommits(ctx)),
  });
  defineSchedule({ name: EXPERIMENTS_TENANT_TICK_JOB, job, everySeconds: 3_600 });
}
