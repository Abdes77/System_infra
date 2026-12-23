// The job `workflows.event-trigger` (docs/design/part-41.md, Q41.2005, Q41.2006): takes the events
// of the closed list `WORKFLOW_EVENTS` on queue `automation`, each by its exact topic, and starts
// the workflows of its tenant that wait for them. Its job feature is `core` (always on, as
// `workflows.trigger`): `workflows.core` and the topic's own key are checked here.
//   1. A topic that is not on the list, or a tenant without `workflows.core` or the topic's
//      feature: nothing.
//   2. The published, enabled workflows waiting for the topic (`eventTriggersOf`,
//      ../workflows/triggers.ts) whose `where` holds for the event's inputs (`eventInput`: the
//      listed members that are text). None: nothing, so a refused event costs no run of the month.
//   3. One `ctx.commit` with the job's completion (audit action `workflow.run.start`, an event
//      `workflow.run.start { workflowId, runId }` per started run and `workflow.run.skip
//      { workflowId, reason }` per workflow not started): `startRun` for each match, trigger key
//      `evt:<event id>`, so a repeated event starts nothing twice. The run is of depth 1 and has
//      no person: it works with the rights of the role the workflow names.
// The audit row and the events hold the topic, ids and codes only: no input and nothing else of
// the payload. The tenant is the job's; no id of the payload is looked up.
import type { JsonObject } from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { WORKFLOW_EVENTS } from '@erp/workflow';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { eventDefOf, eventInput, whereHolds } from '../workflows/event-input.ts';
import { type SkipReason, startRun } from '../workflows/runs.ts';
import { eventTriggersOf } from '../workflows/triggers.ts';

export const WORKFLOWS_EVENT_TRIGGER_JOB = 'workflows.event-trigger';

/**
 * The named test seam of this job: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache). Set only by `../workflows/testing.ts`; null outside tests.
 */
export const eventTriggerJobHooks: { runtime: RuntimeReader | null } = { runtime: null };

const sharedRuntime = runtimeReader();

const noCheck = async (): Promise<void> => {};

interface Started {
  started: { workflowId: string; runId: string }[];
  skipped: { workflowId: string; reason: SkipReason }[];
}

async function runEventTrigger(ctx: JobContext): Promise<void> {
  const event = ctx.event;
  const def = event ? eventDefOf(event.topic) : undefined;
  if (!event || !def) return;
  const runtime = eventTriggerJobHooks.runtime ?? sharedRuntime;
  const state = await runtime.get(ctx.tenantId);
  if (!state?.features.includes('workflows.core') || !state.features.includes(def.feature)) return;
  const waiting = await eventTriggersOf(ctx.tenantId, def.topic);
  if (waiting.length === 0) return;
  const input = eventInput(def, event.payload);
  const matches = waiting.filter((w) => whereHolds(w.trigger.where, input));
  if (matches.length === 0) return;
  await ctx.commit<Started>({
    actor: ctx.actor,
    action: 'workflow.run.start',
    object: { kind: 'event', id: event.id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const out: Started = { started: [], skipped: [] };
      for (const { workflowId } of matches) {
        const result = await startRun(
          ctx.db,
          tx,
          {
            workflowId,
            trigger: { kind: 'event', topic: def.topic, outboxId: event.id, input },
            startedBy: null,
            depth: 1,
          },
          { runtime },
        );
        if ('runId' in result) out.started.push({ workflowId, runId: result.runId });
        else out.skipped.push({ workflowId, reason: result.skipped });
      }
      return out;
    },
    audit: (r): JsonObject => ({ topic: def.topic, started: r.started, skipped: r.skipped }),
    // Every match gives one event, so the change always has one (`commitChange` needs one).
    events: (r) => [
      ...r.started.map((s) => ({ topic: 'workflow.run.start', payload: s })),
      ...r.skipped.map((s) => ({ topic: 'workflow.run.skip', payload: s })),
    ],
  });
}

/** Defines the job and its subscription to each topic of the list once; again: nothing. */
export function registerWorkflowsEventTriggerJob(): void {
  if (jobByName(WORKFLOWS_EVENT_TRIGGER_JOB)) return;
  const job = defineJob({
    name: WORKFLOWS_EVENT_TRIGGER_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runEventTrigger,
  });
  for (const { topic } of WORKFLOW_EVENTS) onEvent(topic, job);
}
