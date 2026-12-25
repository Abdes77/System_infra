// The jobs of the Business Profile, listed in `registerServerJobs()` (`../../jobs/index.ts`). The
// daily schedule starts `advertising.business-profile` for every tenant with the key; `read-job.ts`
// says what is due.
import { defineJob, defineSchedule, jobByName } from '@erp/jobs';
import { BUSINESS_PROFILE_JOB, readBusinessProfile } from './read-job.ts';

export const BUSINESS_PROFILE_EVERY_SECONDS = 86_400;

/** Registers the jobs in this process; a second call changes nothing. */
export function registerBusinessProfileJobs(): void {
  if (jobByName(BUSINESS_PROFILE_JOB)) return;
  const job = defineJob({
    name: BUSINESS_PROFILE_JOB,
    queue: 'bulk',
    feature: 'advertising.business_profile',
    handler: (ctx) => readBusinessProfile(ctx),
  });
  defineSchedule({
    name: BUSINESS_PROFILE_JOB,
    job,
    everySeconds: BUSINESS_PROFILE_EVERY_SECONDS,
  });
}
