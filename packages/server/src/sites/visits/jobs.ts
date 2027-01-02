// The jobs of visits (track TWS3), listed in `registerServerJobs()` of
// packages/server/src/jobs/index.ts.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { tenantsWithRows } from './among.ts';
import { foldBeacons } from './fold.ts';
import { cleanVisits } from './keep.ts';
import { countOutcome } from './outcome.ts';

/** Makes visits and the sums of the day of the page views that arrived. */
export const SITES_VISITS_JOB = 'sites.visits';
/** Counts an outcome, and writes at its visit what it led to. */
export const SITES_VISIT_OUTCOME_JOB = 'sites.visit-outcome';
/** Removes what was kept of visitors for as long as it may be. */
export const SITES_VISITS_CLEAN_JOB = 'sites.visits-clean';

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
  const clean = defineJob({
    name: SITES_VISITS_CLEAN_JOB,
    queue: 'bulk',
    // Not under the features of the websites: what a visitor was told about the time things are kept
    // holds after they were switched off, for an account that does not pay, and for a company that
    // closed, until its deletion begins to remove everything.
    feature: 'core',
    account: 'settles',
    handler: (ctx) => cleanVisits(ctx),
  });
  defineSchedule({
    name: SITES_VISITS_CLEAN_JOB,
    job: clean,
    everySeconds: 3_600,
    // Rows whose time is over were written before the database fell asleep: keep.ts reckons with a
    // pass that comes late.
    mayWait: true,
    among: tenantsWithRows('any'),
  });
}
