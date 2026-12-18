// The schedule `integrations.sweep` (docs/design/part-37.md section 3; autobuild/SPEC.md Q37.75):
// no journal row stays `pending` for ever. Every 300 seconds, for every tenant with
// `integrations.core`, the `pending` rows of `tenant.integration_events` that are due and whose
// claim is empty or ran out more than `LOCK_GRACE_SECONDS` ago (a run cut off after its claim, an
// event lost, a delayed retry whose job is gone), at most `SWEEP_BATCH` of them, oldest first, get
// a new `integrations.event.planned { id }`, which `integrations.deliver` takes. A row planned
// again while a run works on it is harmless: the claim of `deliver.ts` lets one run push it.
// The pattern of the inbox's sweep (`../inbox/sweep.ts`): the rows are read in the run's one
// `ctx.commit`, which always names `integrations.sweep.done { count }` (ids and a count only);
// the run answers `again` when more rows were waiting.
import type { JobContext, JobResult } from '@erp/jobs';
import { PLANNED_TOPIC } from './plan.ts';

export const INTEGRATIONS_SWEEP_JOB = 'integrations.sweep';
/** How often the sweep runs for every tenant with `integrations.core`. */
export const SWEEP_EVERY_SECONDS = 300;
/** The most rows one run plans again. */
export const SWEEP_BATCH = 200;
/** A claim this long out of date belongs to a run that is no more. */
export const LOCK_GRACE_SECONDS = 60;
/** The event every sweep commit names: `{ count }` of the rows planned again. */
export const SWEEP_DONE_TOPIC = 'integrations.sweep.done';
/** When a run that left rows waiting runs again. */
const AGAIN_AFTER_SECONDS = 1;

/**
 * The handler of the schedule `integrations.sweep`, its clock injectable (`now`, default the
 * system clock). Resolves to `again` when more than `SWEEP_BATCH` rows were waiting.
 */
export async function sweepIntegrations(
  ctx: JobContext,
  now: Date = new Date(),
): Promise<JobResult> {
  const found = await ctx.commit<{ ids: string[]; more: boolean }>({
    actor: ctx.actor,
    action: INTEGRATIONS_SWEEP_JOB,
    object: { kind: 'integrations_sweep', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx) {
      const rows = await tx.query<{ id: string }>(
        `select id::text from tenant.integration_events
          where tenant_id = $1::uuid and state = 'pending' and next_attempt_at <= $2::timestamptz
            and (locked_until is null
                 or locked_until < $2::timestamptz - make_interval(secs => $3))
          order by created_at, id
          limit $4`,
        [tx.tenantId, now, LOCK_GRACE_SECONDS, SWEEP_BATCH + 1],
      );
      return {
        ids: rows.slice(0, SWEEP_BATCH).map((r) => r.id),
        more: rows.length > SWEEP_BATCH,
      };
    },
    audit: (r) => ({ ids: r.ids, more: r.more }),
    events: (r) => [
      ...r.ids.map((id) => ({ topic: PLANNED_TOPIC, payload: { id } })),
      { topic: SWEEP_DONE_TOPIC, payload: { count: r.ids.length } },
    ],
  });
  return found.more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;
}
