// The job `limits.measure` (docs/design/part-06.md 2.12 and 4.2, "Jobs"): every 15 minutes, for a
// tenant that has a quota on a measured amount (`records.count` or `storage.bytes` with a value),
// today's `seats`, `records` and `storage_bytes` are counted and written with `set`, through the
// same `measureTenantUsage` as the daily sweep, so the quotas read amounts at most 15 minutes old.
// A tenant without either quota ends at once and nothing is counted. The limits are read from
// `platform_api.tenant_runtime` (the plan's, then the tenant's override) with the billing state
// applied (`tenantAllowance`: a trial's offer limits hold), as the request path reads them, so a
// quota a trial offer gives is measured as often as a plan's (docs/DECISIONS.md, T06CS04 and the
// T06C merge review of T06B).
import { platformApi } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, jobByName } from '@erp/jobs';
import { quotaLimit, RECORDS_COUNT, STORAGE_BYTES } from '../limits/quota.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import { measureTenantUsage, type UsageSweepOptions } from '../usage-sweep.ts';

export const LIMITS_MEASURE_JOB = 'limits.measure';
export const LIMITS_MEASURE_SCHEDULE = 'limits.measure';
/** How often the schedule runs the job for each tenant. */
export const LIMITS_MEASURE_EVERY_SECONDS = 900;

/** The quotas whose amounts this job measures. */
const MEASURED_QUOTAS = [RECORDS_COUNT.key, STORAGE_BYTES.key] as const;

/** Whether limits give `records.count` or `storage.bytes` a value. */
export function measuresFor(limits: Readonly<Record<string, number>>): boolean {
  return MEASURED_QUOTAS.some((key) => quotaLimit(limits, key) !== null);
}

/**
 * The handler of `limits.measure`: true when it measured and wrote today's values, false when the
 * tenant has no quota on a measured amount (or no runtime row).
 */
export async function measureLimits(
  ctx: Pick<JobContext, 'tenantId'>,
  options: UsageSweepOptions = {},
): Promise<boolean> {
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (!runtime) return false;
  const { limits } = await tenantAllowance(ctx.tenantId, runtime);
  if (!measuresFor(limits)) return false;
  await measureTenantUsage(ctx.tenantId, options);
  return true;
}

/** Defines `limits.measure` and its schedule, unless this process knows the job already. */
export function registerLimitsMeasureJob(): void {
  if (jobByName(LIMITS_MEASURE_JOB)) return;
  const job = defineJob({
    name: LIMITS_MEASURE_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: async (ctx) => {
      await measureLimits(ctx);
    },
  });
  defineSchedule({
    name: LIMITS_MEASURE_SCHEDULE,
    job,
    everySeconds: LIMITS_MEASURE_EVERY_SECONDS,
    mayWait: true,
  });
}
