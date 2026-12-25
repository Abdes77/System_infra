// The hourly job for a tenant's own tests (design part 43, 7.6): one query says whether anything is
// to do, then the steps run in order. A step is one file in steps/ and one line in
// `TENANT_TICK_STEPS`. The runner skips a tenant without the feature; its open tests are closed, and
// its old units deleted, by the platform's tick (packages/server-admin/src/experiments/tick.ts).
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { purgeUnitsStep } from './steps/purge-units.ts';
import { resendIndexStep } from './steps/resend-index.ts';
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
 * Every step of the job, in the order they run. The job runs in every billing stage (it `records`,
 * `jobs/accounts.ts`): its steps of today only delete by date and write index rows again. A step
 * that applies a result (ends a test, moves traffic, writes a setting) must ask the account
 * itself (`accountOpen` of `@erp/jobs` with the tenant's billing stage) and do nothing while the
 * account is not open.
 */
export const TENANT_TICK_STEPS: readonly TenantTickStep[] = [resendIndexStep(), purgeUnitsStep];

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

/** Defines the job and its hourly schedule, unless this process knows them already. */
export function registerExperimentsTenantTickJob(): void {
  if (jobByName(EXPERIMENTS_TENANT_TICK_JOB)) return;
  const job = defineJob({
    name: EXPERIMENTS_TENANT_TICK_JOB,
    queue: 'automation',
    feature: 'experiments.core',
    handler: (ctx) => tenantTick(ctx),
  });
  defineSchedule({ name: EXPERIMENTS_TENANT_TICK_JOB, job, everySeconds: 3_600 });
}
