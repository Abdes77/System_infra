// The job `screens.share.expire` (docs/design/part-46.md, step TAS5S08r): a schedule runs it daily
// per tenant. One run clears one slice of the tenant's shared screens (`expireShares`): shares past
// their end go with their openings, addresses and notes go 30 days after sending, and a
// share whose sending never ended is closed. A full slice, of openings or of shares, returns
// `again`, so the next run goes on until none is left.
//
// It is the only thing that limits how long addresses and notes are kept. Its feature is therefore
// `core`, not `assistant.share`: a schedule queues a job only for tenants that have the feature, and
// the shares of a tenant that lost `assistant.share` must end too.
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { expireShares } from '../share/store.ts';

export const SCREENS_SHARE_EXPIRE_JOB = 'screens.share.expire';

/**
 * One run of `screens.share.expire` at `now` (default: the current time; the tests' clock): one
 * slice, `again` when it was full.
 */
export async function sharesExpireRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const more = await expireShares(ctx, options.now ?? new Date());
  return more ? { again: { afterSeconds: 1 } } : undefined;
}

/** Defines `screens.share.expire` and its daily schedule, unless this process knows it already. */
export function registerScreensShareExpireJob(): void {
  if (jobByName(SCREENS_SHARE_EXPIRE_JOB)) return;
  const job = defineJob({
    name: SCREENS_SHARE_EXPIRE_JOB,
    queue: 'bulk',
    feature: 'core',
    // Deletes addresses, notes and screens when their time has come, in every billing stage.
    account: 'records',
    handler: (ctx) => sharesExpireRun(ctx),
  });
  defineSchedule({ name: SCREENS_SHARE_EXPIRE_JOB, job, everySeconds: 86400 });
}
