// The jobs of the websites (track TWS1), listed in `registerServerJobs()` of
// packages/server/src/jobs/index.ts.
import { defineJob, type JobContext, type JobResult, jobByName, onEvent } from '@erp/jobs';
import { forgetOutcomeRecord, hasOutcomeOf } from './outcomes.ts';

/** Empties a deleted record out of the outcomes that name it. */
export const SITES_FORGET_JOB = 'sites.forget';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The handler of `sites.forget`, on `record.deleted { typeId, id, version }`: the pair of the record
 * goes from the tenant's outcomes, as their record and as their lead; counts and sums stay. A
 * tenant without an outcome of the record, as nearly every one is, costs one read and nothing is
 * written. The audit row and the event hold ids and a number only.
 */
export async function forgetDeletedRecord(ctx: JobContext): Promise<JobResult> {
  const payload = ctx.event?.payload as { typeId?: unknown; id?: unknown } | null | undefined;
  const { typeId, id } = payload ?? {};
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return;
  if (typeof id !== 'string' || !UUID.test(id)) return;
  if (!(await ctx.db.read((tx) => hasOutcomeOf(tx, typeId, id)))) return;
  await ctx.commit({
    actor: ctx.actor,
    action: 'site.outcomes.forget',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => forgetOutcomeRecord(tx, typeId, id),
    audit: (outcomes) => ({ typeId, outcomes }),
    events: () => [{ topic: 'site.outcomes.forgotten', payload: { typeId, id } }],
  });
}

/**
 * Defines the jobs of the websites, unless this process knows them already. `sites.forget` runs
 * under `core`, not under `sites.core`: the outcomes of a site that was switched off name the
 * deleted record too.
 */
export function registerSitesJobs(): void {
  if (jobByName(SITES_FORGET_JOB)) return;
  const job = defineJob({
    name: SITES_FORGET_JOB,
    queue: 'automation',
    feature: 'core',
    handler: (ctx) => forgetDeletedRecord(ctx),
  });
  onEvent('record.deleted', job);
}
