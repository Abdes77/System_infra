// The jobs of the record store (docs/design/part-03.md section 4.6). T03S05: the daily sweep of
// the command log, `records.commands.sweep`, which deletes the repeat-safe commands older than 14
// days (records.md §6.14) of the tenant it runs for. Later steps of part 03 add the link, unique
// and number jobs to `registerRecordJobs()`.
import { sweepCommands } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, jobByName } from '@erp/jobs';

export const COMMANDS_SWEEP_JOB = 'records.commands.sweep';
/** Once a day per tenant. */
export const COMMANDS_SWEEP_EVERY_SECONDS = 86_400;

/**
 * The handler of `records.commands.sweep`: the tenant's commands older than 14 days, deleted in
 * batches of 5,000, each batch one change through `ctx.commit`. It reads nothing of the event:
 * the tenant is the one of the run. Running it twice deletes nothing the second time.
 */
export async function sweepCommandLog(ctx: JobContext): Promise<void> {
  await sweepCommands(ctx.db, undefined, (change) => ctx.commit(change));
}

/** Defines the record jobs and their schedules, unless this process knows them already. */
export function registerRecordJobs(): void {
  if (!jobByName(COMMANDS_SWEEP_JOB)) {
    const job = defineJob({
      name: COMMANDS_SWEEP_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => sweepCommandLog(ctx),
    });
    defineSchedule({ name: COMMANDS_SWEEP_JOB, job, everySeconds: COMMANDS_SWEEP_EVERY_SECONDS });
  }
}
