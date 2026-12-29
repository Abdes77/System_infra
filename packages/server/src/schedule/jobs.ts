// The jobs of the schedule (docs/design/part-37.md 4; autobuild/SPEC.md Q37.37, Q37.52): the
// schedules `schedule.holds.sweep` (`sweep.ts`; every 600 seconds, for every tenant with
// `schedule.core`), `schedule.calendly.sync` (`calendly-sync.ts`; daily, for every tenant with
// `schedule.calendly`) and `schedule.calendars.sync` (`calendars/sync.ts`; every 300 seconds, for
// every tenant with `schedule.calendars`, and on the events of a booking or a calendar that
// changed), all on the queue `automation`. Listed in `registerServerJobs()` (`../jobs/index.ts`);
// a second call changes nothing.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import {
  BOOKING_CANCELLED,
  BOOKING_CONFIRMED,
  CALENDARS_SYNC_EVERY_SECONDS,
  SCHEDULE_CALENDARS_CHANGED,
  SCHEDULE_CALENDARS_SYNC_JOB,
  syncCalendars,
} from './calendars/sync.ts';
import {
  CALENDLY_SYNC_EVERY_SECONDS,
  SCHEDULE_CALENDLY_SYNC_JOB,
  syncCalendly,
} from './calendly-sync.ts';
import { SCHEDULE_HOLDS_SWEEP_JOB, SWEEP_EVERY_SECONDS, sweepHolds } from './sweep.ts';

export { SCHEDULE_CALENDARS_SYNC_JOB, SCHEDULE_CALENDLY_SYNC_JOB, SCHEDULE_HOLDS_SWEEP_JOB };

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
  if (!jobByName(SCHEDULE_CALENDARS_SYNC_JOB)) {
    const sync = defineJob({
      name: SCHEDULE_CALENDARS_SYNC_JOB,
      queue: 'automation',
      feature: 'schedule.calendars',
      handler: (ctx) => syncCalendars(ctx),
    });
    defineSchedule({
      name: SCHEDULE_CALENDARS_SYNC_JOB,
      job: sync,
      everySeconds: CALENDARS_SYNC_EVERY_SECONDS,
    });
    onEvent(BOOKING_CONFIRMED, sync);
    onEvent(BOOKING_CANCELLED, sync);
    onEvent(SCHEDULE_CALENDARS_CHANGED, sync);
  }
}
