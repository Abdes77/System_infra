// The jobs of the integrations (docs/design/part-37.md section 3; autobuild/SPEC.md Q37.74).
// `integrations.plan` (queue `automation`) takes every `record.*` event, as `workflows.trigger`
// does (`../jobs/workflows-trigger.ts`), and like it its job feature is `core` (always on) while
// the key `integrations.core` is checked here, first, through the shared 30 s reader of the
// tenant's state: a job whose feature a tenant lacks ends `skipped` for every record save of
// every such tenant, which suites that expect every run of a save to end `done` refuse. A tenant
// without the key: nothing is read or written. Only `record.created` and `record.updated` with a
// payload `{ typeId, id, version }` (`payloadOf` of that file) are planned (`planRecordEvent` of
// `plan.ts`, with the tenant's features); `record.deleted`, any other topic and any other payload
// do nothing. The event is read in the job's own tenant: an id of another tenant finds no record
// there and plans nothing.
//
// `integrations.deliver` (queue `automation`, feature `integrations.core`) takes
// `integrations.event.planned { id }` and makes one attempt of that journal row (`deliverOnce` of
// `deliver.ts`) with the tenant's features and limits from the same reader; a row to be tried
// later answers `{ again: { afterSeconds } }`, so the wait is the queue's own delayed job. It
// writes only through `commitChange(ctx.db, …)`, never `ctx.commit`, which would mark the event
// done and make the queue skip the `again` continuation (`packages/jobs/src/run.ts`). An id of
// another tenant finds no row in the job's tenant and does nothing. The schedule
// `integrations.sweep` (every 300 s, `sweep.ts`) plans the rows again that nothing works on.
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import { payloadOf } from '../jobs/workflows-trigger.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { deliverOnce } from './deliver.ts';
import { PLANNED_TOPIC, planRecordEvent } from './plan.ts';
import type { SyncEvent } from './rules.ts';
import { INTEGRATIONS_SWEEP_JOB, SWEEP_EVERY_SECONDS, sweepIntegrations } from './sweep.ts';

export const INTEGRATIONS_PLAN_JOB = 'integrations.plan';
export const INTEGRATIONS_DELIVER_JOB = 'integrations.deliver';
export { INTEGRATIONS_SWEEP_JOB };

/** The topics `integrations.plan` acts on, and the rule event each is. */
const TOPICS = new Map<string, SyncEvent>([
  ['record.created', 'created'],
  ['record.updated', 'updated'],
]);

/**
 * The named test seam of these jobs: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache), so a test can change a tenant's features between runs;
 * `now`, when set, is the clock of `integrations.deliver` and `integrations.sweep`, so a test can
 * run a delayed retry. Null outside tests.
 */
export const integrationJobHooks: {
  runtime: RuntimeReader | null;
  now: (() => Date) | null;
} = { runtime: null, now: null };

const sharedRuntime = runtimeReader();

async function runPlan(ctx: JobContext): Promise<void> {
  const event = ctx.event;
  const kind = event ? TOPICS.get(event.topic) : undefined;
  if (!event || kind === undefined) return;
  const state = await (integrationJobHooks.runtime ?? sharedRuntime).get(ctx.tenantId);
  const features = state?.features ?? [];
  if (!features.includes('integrations.core')) return;
  const payload = payloadOf(event.payload);
  if (!payload) return;
  await planRecordEvent(
    ctx,
    { eventId: event.id, event: kind, typeId: payload.typeId, recordId: payload.id },
    features,
  );
}

const clock = (): Date => integrationJobHooks.now?.() ?? new Date();

/** The row id of an `integrations.event.planned` payload `{ id }`; null for any other payload. */
function rowIdOf(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const id = (payload as { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

async function runDeliver(ctx: JobContext): Promise<JobResult> {
  const id = rowIdOf(ctx.event?.payload);
  if (id === null) return;
  const state = await (integrationJobHooks.runtime ?? sharedRuntime).get(ctx.tenantId);
  const result = await deliverOnce(ctx.db, ctx.actor, id, {
    now: clock,
    features: state?.features ?? [],
    limits: state?.limits ?? {},
    lastAttempt: ctx.lastAttempt,
  });
  return result.again === undefined ? undefined : { again: { afterSeconds: result.again } };
}

/** Defines the integration jobs and their subscriptions once; again: nothing. */
export function registerIntegrationJobs(): void {
  if (!jobByName(INTEGRATIONS_PLAN_JOB)) {
    const plan = defineJob({
      name: INTEGRATIONS_PLAN_JOB,
      queue: 'automation',
      feature: 'core',
      handler: runPlan,
    });
    onEvent('record.*', plan);
  }
  if (!jobByName(INTEGRATIONS_DELIVER_JOB)) {
    const deliver = defineJob({
      name: INTEGRATIONS_DELIVER_JOB,
      queue: 'automation',
      feature: 'integrations.core',
      handler: runDeliver,
    });
    onEvent(PLANNED_TOPIC, deliver);
  }
  if (!jobByName(INTEGRATIONS_SWEEP_JOB)) {
    const sweep = defineJob({
      name: INTEGRATIONS_SWEEP_JOB,
      queue: 'automation',
      feature: 'integrations.core',
      handler: (ctx) => sweepIntegrations(ctx, clock()),
    });
    defineSchedule({ name: INTEGRATIONS_SWEEP_JOB, job: sweep, everySeconds: SWEEP_EVERY_SECONDS });
  }
}
