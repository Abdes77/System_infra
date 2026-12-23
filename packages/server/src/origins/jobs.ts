// The two jobs of the origins (autobuild/SPEC.md Q41.1609, Q41.1642): `origins.clean`, which takes
// every `record.deleted`, and `origins.keep`, daily. Both have the feature `core`: a person's traces
// go away also for a tenant without advertising. Only the handlers here read the clock.
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import { SLICE_MS } from '../limits/bulk.ts';
import { cleanRecord } from './clean.ts';
import { keepSlice } from './keep.ts';
import { isUuid } from './store.ts';

export const ORIGINS_CLEAN_JOB = 'origins.clean';
export const ORIGINS_KEEP_JOB = 'origins.keep';
/** Once a day per tenant. */
export const ORIGINS_KEEP_EVERY_SECONDS = 86_400;

/** `record.deleted { typeId, id }`: a payload that names no record changes nothing. */
async function clean(ctx: JobContext): Promise<void> {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return;
  const { typeId, id } = payload;
  if (!isUuid(typeId) || !isUuid(id)) return;
  await cleanRecord(ctx.db, {
    typeId,
    recordId: id,
    now: new Date().toISOString(),
    actor: ctx.actor,
    commit: (change) => ctx.commit(change),
  });
}

/**
 * One slice, then `again` until nothing is left. The slice is committed with `commitChange` and not
 * with `ctx.commit`, which would record an event done and end the work after its first slice.
 */
async function keep(ctx: JobContext): Promise<JobResult> {
  const until = Date.now() + SLICE_MS;
  const { more } = await keepSlice(ctx.db, new Date().toISOString(), {
    actor: ctx.actor,
    stop: () => ctx.signal.aborted || Date.now() >= until,
  });
  if (more) return { again: { afterSeconds: 0 } };
}

/** Defines both jobs, the event and the schedule, unless this process knows them already. */
export function registerOriginJobs(): void {
  if (!jobByName(ORIGINS_CLEAN_JOB)) {
    const job = defineJob({
      name: ORIGINS_CLEAN_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: clean,
    });
    onEvent('record.deleted', job);
  }
  if (!jobByName(ORIGINS_KEEP_JOB)) {
    const job = defineJob({
      name: ORIGINS_KEEP_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: keep,
    });
    defineSchedule({
      name: ORIGINS_KEEP_JOB,
      job,
      everySeconds: ORIGINS_KEEP_EVERY_SECONDS,
    });
  }
}
