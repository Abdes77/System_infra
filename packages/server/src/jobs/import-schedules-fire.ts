// The job `import_schedules.fire` (docs/design/part-09.md 2.43, 4.6): one firing of a scheduled
// import, payload `{ scheduleId, at, manual? }` (`at` an ISO time), queue `bulk`, queued by
// `../import-schedules/arm.ts` with `runAt` = `at` and by `importSchedules.runNow`. What it does is in
// `../import-schedules/fire.ts`. Its feature is `core`: under `imports.scheduled` the runner would
// drop the event of a tenant whose key is off, and the schedule would never fire again.
import { defineJob, type JobContext, jobByName } from '@erp/jobs';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../import-schedules/arm.ts';
import { type FireOptions, type Firing, fireImportSchedule } from '../import-schedules/fire.ts';
import { UUID } from '../procedures/csv-import.ts';

/** The firing an event names; null for anything else. */
function firingOf(ctx: JobContext): Firing | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { scheduleId, at, manual } = payload;
  if (typeof scheduleId !== 'string' || !UUID.test(scheduleId) || typeof at !== 'string') {
    return null;
  }
  const time = new Date(at);
  if (!Number.isFinite(time.getTime())) return null;
  return { scheduleId, at: time, manual: manual === true };
}

/** Defines the job once; a second call changes nothing. */
export function registerImportSchedulesFireJob(options: FireOptions = {}): void {
  if (jobByName(IMPORT_SCHEDULES_FIRE_JOB)) return;
  defineJob({
    name: IMPORT_SCHEDULES_FIRE_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: async (ctx) => {
      const firing = firingOf(ctx);
      if (firing) await fireImportSchedule(ctx, firing, options);
    },
  });
}
