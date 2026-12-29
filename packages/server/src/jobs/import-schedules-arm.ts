// The job `import_schedules.arm` (docs/design/part-09.md 2.43): arms every active scheduled import
// whose queued firing is gone, after each `config.published` and once a day, queue `bulk`. A firing
// arms the next one itself, so this heals only what a firing cannot: a tenant restore, which sets the
// jobs aside, a job that failed for good, a build that did not know the job. A tenant with nothing to
// heal costs one read. Its feature is `core`, as that of `workflows.arm`: arming asks for no key, each
// firing does (`feature_off`), so a schedule goes on by itself once its keys are on again.
import { defineJob, defineSchedule, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { type ArmedLost, armLost, lostSchedules } from '../import-schedules/arm.ts';
import { clockNow } from '../workflows/clock.ts';

export const IMPORT_SCHEDULES_ARM_JOB = 'import_schedules.arm';
/** Once a day per tenant. */
export const IMPORT_SCHEDULES_ARM_EVERY_SECONDS = 86_400;

async function runArm(ctx: JobContext): Promise<void> {
  const lost = await lostSchedules(ctx.db);
  if (lost.length === 0) return;
  await ctx.commit<ArmedLost>({
    actor: ctx.actor,
    action: 'import_schedule.arm',
    object: { kind: 'import_schedules', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => armLost(tx, lost, clockNow()),
    audit: (done) => ({ ...done }),
    events: (done) => [{ topic: 'import_schedule.arm', payload: { ...done } }],
  });
}

/** Defines the job, its subscription and its daily schedule once; a second call changes nothing. */
export function registerImportSchedulesArmJob(): void {
  if (jobByName(IMPORT_SCHEDULES_ARM_JOB)) return;
  const job = defineJob({
    name: IMPORT_SCHEDULES_ARM_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: runArm,
  });
  onEvent('config.published', job);
  defineSchedule({
    name: IMPORT_SCHEDULES_ARM_JOB,
    job,
    everySeconds: IMPORT_SCHEDULES_ARM_EVERY_SECONDS,
  });
}
