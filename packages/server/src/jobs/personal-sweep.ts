// The job `personal.sweep` (autobuild/SPEC.md Q47.9): once a day per tenant one run of `sweepRun`
// goes through who has a personal layer, and asks for the next run while there is more to do. Its
// feature is `core`, not one of `personal.*`: a schedule queues a job only for tenants that have the
// feature, and what people who left had made must go also when the tenant loses the layer.
//
// It is started by its schedule only, never with `enqueueJob` or from an event: a run writes several
// changes, and a job started by an event is recorded as done with its first commit
// (packages/jobs/src/run.ts), so a run killed after that one would be skipped, not repeated.
import { defineJob, defineSchedule, jobByName } from '@erp/jobs';
import { sweepRun } from '../personal/sweep.ts';

export const PERSONAL_SWEEP_JOB = 'personal.sweep';

/** Defines `personal.sweep` and its daily schedule, unless this process knows it already. */
export function registerPersonalSweepJob(): void {
  if (jobByName(PERSONAL_SWEEP_JOB)) return;
  const job = defineJob({
    name: PERSONAL_SWEEP_JOB,
    queue: 'bulk',
    feature: 'core',
    // Deletes what is due, notes and stamps, and nothing else: it goes on for an account that does
    // not pay (`@erp/jobs` account.ts).
    account: 'records',
    handler: (ctx) => sweepRun(ctx),
  });
  defineSchedule({ name: PERSONAL_SWEEP_JOB, job, everySeconds: 86400 });
}
