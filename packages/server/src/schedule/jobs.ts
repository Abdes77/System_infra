// The jobs of the schedule (docs/design/part-37.md 4; autobuild/SPEC.md Q37.37): the schedules
// `schedule.holds.sweep` (`sweep.ts`; every 600 seconds, for every tenant with `schedule.core`)
// and `schedule.calendly.sync` (`calendly-sync.ts`; daily, for every tenant with
// `schedule.calendly`), both on the queue `automation`. Listed in `registerServerJobs()`
// (`../jobs/index.ts`); a second call changes nothing.
import { defineJob, defineSchedule, jobByName } from '@erp/jobs';
import {
  CALENDLY_SYNC_EVERY_SECONDS,
  SCHEDULE_CALENDLY_SYNC_JOB,
  syncCalendly,
} from './calendly-sync.ts';
import { SCHEDULE_HOLDS_SWEEP_JOB, SWEEP_EVERY_SECONDS, sweepHolds } from './sweep.ts';

export { SCHEDULE_CALENDLY_SYNC_JOB, SCHEDULE_HOLDS_SWEEP_JOB };

/** Registers the schedule's jobs in this process. */
export function registerScheduleJobs(): void {
  if (!jobByName(SCHEDULE_HOLDS_SWEEP_JOB)) {
    const sweep = defineJob({
      name: SCHEDULE_HOLDS_SWEEP_JOB,
      queue: 'automation',
      feature: 'schedule.core',
      handler: (ctx) => sweepHolds(ctx),
    });
    defineSchedule({
      name: SCHEDULE_HOLDS_SWEEP_JOB,
      job: sweep,
      everySeconds: SWEEP_EVERY_SECONDS,
      mayWait: true,
    });
  }
  if (!jobByName(SCHEDULE_CALENDLY_SYNC_JOB)) {
    const sync = defineJob({
      name: SCHEDULE_CALENDLY_SYNC_JOB,
      queue: 'automation',
      feature: 'schedule.calendly',
      handler: (ctx) => syncCalendly(ctx),
    });
    defineSchedule({
      name: SCHEDULE_CALENDLY_SYNC_JOB,
      job: sync,
      everySeconds: CALENDLY_SYNC_EVERY_SECONDS,
    });
  }
}
