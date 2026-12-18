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
// TINTS09 adds `integrations.deliver` and `integrations.sweep` to `registerIntegrationJobs`.
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { payloadOf } from '../jobs/workflows-trigger.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { planRecordEvent } from './plan.ts';
import type { SyncEvent } from './rules.ts';

export const INTEGRATIONS_PLAN_JOB = 'integrations.plan';

/** The topics `integrations.plan` acts on, and the rule event each is. */
const TOPICS = new Map<string, SyncEvent>([
  ['record.created', 'created'],
  ['record.updated', 'updated'],
]);

/**
 * The named test seam of these jobs: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache), so a test can change a tenant's features between runs.
 * Null outside tests.
 */
export const integrationJobHooks: { runtime: RuntimeReader | null } = { runtime: null };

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
}
