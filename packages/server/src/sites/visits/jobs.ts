// The jobs of visits (track TWS3), listed in `registerServerJobs()` of
// packages/server/src/jobs/index.ts.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { tenantsWithRows } from './among.ts';
import { foldBeacons } from './fold.ts';
import { countOutcome } from './outcome.ts';

/** Makes visits and the sums of the day of the page views that arrived. */
export const SITES_VISITS_JOB = 'sites.visits';
/** Counts an outcome, and writes at its visit what it led to. */
export const SITES_VISIT_OUTCOME_JOB = 'sites.visit-outcome';

/** Defines the jobs of visits, unless this process knows them already. */
export function registerSiteVisitsJobs(): void {
  if (jobByName(SITES_VISITS_JOB)) return;
  const visits = defineJob({
    name: SITES_VISITS_JOB,
    // Behind nobody's workflow.
    queue: 'bulk',
    feature: 'sites.tracking',
    // Records what already happened: the website of an account that does not pay can be online.
    account: 'records',
    handler: (ctx) => foldBeacons(ctx),
  });
  defineSchedule({
    name: SITES_VISITS_JOB,
    job: visits,
    everySeconds: 60,
    mayWait: true,
    among: tenantsWithRows('beacons'),
  });
  const outcome = defineJob({
    name: SITES_VISIT_OUTCOME_JOB,
    queue: 'bulk',
    feature: 'sites.tracking',
    account: 'records',
    handler: (ctx) => countOutcome(ctx),
  });
  onEvent('site.outcome.recorded', outcome);
}
