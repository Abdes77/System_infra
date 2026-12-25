// The jobs of the Business Profile, listed in `registerServerJobs()` (`../../jobs/index.ts`). The
// daily schedule starts `advertising.business-profile` for every tenant with the key; `read-job.ts`
// says what is due. `advertising.business-profile.clean` runs daily for every tenant: its key is
// `core`, so what is too old goes with our own key off too.
import { defineJob, defineSchedule, jobByName } from '@erp/jobs';
import { BUSINESS_PROFILE_CLEAN_JOB, cleanBusinessProfile } from './clean-job.ts';
import { BUSINESS_PROFILE_JOB, readBusinessProfile } from './read-job.ts';

export const BUSINESS_PROFILE_EVERY_SECONDS = 86_400;

/** Registers the jobs in this process; a second call changes nothing. */
export function registerBusinessProfileJobs(): void {
  if (jobByName(BUSINESS_PROFILE_JOB)) return;
  const jobs = [
    defineJob({
      name: BUSINESS_PROFILE_JOB,
      queue: 'bulk',
      feature: 'advertising.business_profile',
      handler: (ctx) => readBusinessProfile(ctx),
    }),
    defineJob({
      name: BUSINESS_PROFILE_CLEAN_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => cleanBusinessProfile(ctx),
    }),
  ];
  for (const job of jobs) {
    defineSchedule({ name: job.name, job, everySeconds: BUSINESS_PROFILE_EVERY_SECONDS });
  }
}
