// The job `workflows.fire` (docs/design/part-08.md 2.31, 2.34, 4.5): one firing of a schedule,
// payload `{ workflowId, at }` (`at` an ISO time), queue `automation`, job feature `core`, queued
// by `workflows.arm` and by itself with `runAt` = `at` (a durable delayed job). In one
// `ctx.commit` (audit action and event `workflow.schedule.fire`, identifiers only): when the
// tenant's row of the workflow still exists with `next_at` = `at`, `startRun` (key `sch:<at ISO>`,
// so a repeated job starts no second run; `feature_off`, `disabled` and the other refusals start
// nothing), then the next time from now (a missed time is not made up), its job, `outbox_id` and
// `last_fired_at`. A row that no longer matches (re-armed, removed, fired already): nothing.
import { commitChange, type JsonObject } from '@erp/db';
import { defineJob, enqueueJob, type FailedContext, type JobContext, jobByName } from '@erp/jobs';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { clockNow } from '../workflows/clock.ts';
import {
  type FireResult,
  fireSchedule,
  scheduleDue,
  WORKFLOWS_ARM_JOB,
  WORKFLOWS_FIRE_JOB,
} from '../workflows/schedules.ts';
import { stepJobHooks } from './workflows-step.ts';

export { WORKFLOWS_FIRE_JOB };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sharedRuntime = runtimeReader();

/** The reader of the tenant's state: the step job's test seam when set, else the shared one. */
const runtimeOf = (): RuntimeReader => stepJobHooks.runtime ?? sharedRuntime;

/** The payload's workflow id and time; null when either is missing or malformed. */
function payloadOf(ctx: Pick<JobContext, 'event'>): { workflowId: string; at: Date } | null {
  const p = ctx.event?.payload as { workflowId?: unknown; at?: unknown } | null | undefined;
  if (typeof p !== 'object' || p === null) return null;
  const { workflowId, at } = p;
  if (typeof workflowId !== 'string' || !UUID.test(workflowId) || typeof at !== 'string') {
    return null;
  }
  const time = new Date(at);
  if (!Number.isFinite(time.getTime())) return null;
  return { workflowId: workflowId.toLowerCase(), at: time };
}

async function runFire(ctx: JobContext): Promise<void> {
  const payload = payloadOf(ctx);
  if (!payload) return;
  const { workflowId, at } = payload;
  if (!(await scheduleDue(ctx.db, workflowId, at))) return;
  const ids = { workflowId, at: at.toISOString() };
  await ctx.commit<FireResult>({
    actor: ctx.actor,
    action: 'workflow.schedule.fire',
    object: { kind: 'workflow', id: workflowId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => fireSchedule(ctx.db, tx, workflowId, at, clockNow(), { runtime: runtimeOf() }),
    audit: (r): JsonObject => ({ ...ids, ...r }),
    events: (r) => [{ topic: 'workflow.schedule.fire', payload: { ...ids, ...r } }],
  });
}

/**
 * The firing failed for good (review G, G1): only a firing that succeeds arms the next one, so
 * the schedule would stand still. `workflows.arm` is queued: it arms every row whose job is gone,
 * done or failed for good from now (a missed time is not made up).
 */
async function fireFailed(ctx: FailedContext): Promise<void> {
  const payload = payloadOf(ctx);
  if (!payload) return;
  const ids = { workflowId: payload.workflowId, at: payload.at.toISOString(), code: ctx.code };
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'workflow.schedule.fire_failed',
    object: { kind: 'workflow', id: payload.workflowId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => enqueueJob(tx, WORKFLOWS_ARM_JOB, {}),
    audit: (): JsonObject => ids,
    events: () => [{ topic: 'workflow.schedule.fire_failed', payload: ids }],
  });
}

/** Defines the job `workflows.fire` once; a second call changes nothing. */
export function registerWorkflowsFireJob(): void {
  if (jobByName(WORKFLOWS_FIRE_JOB)) return;
  defineJob({
    name: WORKFLOWS_FIRE_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runFire,
    failed: fireFailed,
  });
}
