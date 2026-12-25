// The job `totals.plan` (docs/design/part-32.md 2.3, track TS9B): which stored totals a tenant with
// the feature `totals.rollups` keeps. It runs after every publish, on its event, so a publish
// neither waits for it nor fails with it, and once a day, because record types grow and what is no
// longer needed goes away after a week.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { type PlanTenantOptions, planTenant } from '../totals/plan-tenant.ts';

export const TOTALS_PLAN_JOB = 'totals.plan';
export const TOTALS_PLAN_EVERY_SECONDS = 86_400;

/**
 * Defines `totals.plan`, its event and its schedule, unless this process knows the job already. The
 * event's payload is not read: the published configuration of the moment is what counts.
 */
export function registerTotalsPlanJob(options: PlanTenantOptions = {}): void {
  if (jobByName(TOTALS_PLAN_JOB)) return;
  const job = defineJob({
    name: TOTALS_PLAN_JOB,
    queue: 'bulk',
    feature: 'totals.rollups',
    handler: async (ctx) => {
      await planTenant(ctx, options);
    },
  });
  onEvent('config.published', job);
  defineSchedule({ name: TOTALS_PLAN_JOB, job, everySeconds: TOTALS_PLAN_EVERY_SECONDS });
}
