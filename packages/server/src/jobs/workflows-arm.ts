// The job `workflows.arm` (docs/design/part-08.md 2.31, 4.5): started by every `config.published`
// (publish, rollback and upgrade all write that event), queue `automation`, job feature `core`
// (T08ES03: the handler, not the runner, minds the `workflows.*` keys; arming minds none, so a key
// switched on later needs no republish). It reads the tenant's published configuration now (the
// event's payload is not read: the published configuration of the moment is what counts) and, in
// one `ctx.commit` (audit action and event `workflow.schedules.arm`, identifiers only), makes
// `tenant.workflow_schedules` equal to its schedule workflows with `armSchedules`. A tenant with
// no schedule workflow and no schedule row commits nothing.
import type { JsonObject } from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { clockNow } from '../workflows/clock.ts';
import { publishedConfig } from '../workflows/principal.ts';
import {
  type ArmResult,
  armSchedules,
  hasScheduleRows,
  scheduledWorkflows,
  WORKFLOWS_ARM_JOB,
} from '../workflows/schedules.ts';

export { WORKFLOWS_ARM_JOB };

async function runArm(ctx: JobContext): Promise<void> {
  const published = await publishedConfig(ctx.tenantId);
  const effective = published?.effective ?? null;
  if (scheduledWorkflows(effective).length === 0 && !(await hasScheduleRows(ctx.db))) return;
  await ctx.commit<ArmResult>({
    actor: ctx.actor,
    action: 'workflow.schedules.arm',
    object: { kind: 'workflow_schedules', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => armSchedules(tx, effective, clockNow()),
    audit: (r): JsonObject => ({
      version: published?.version ?? null,
      armed: r.armed,
      kept: r.kept,
      removed: r.removed,
    }),
    events: (r) => [
      {
        topic: 'workflow.schedules.arm',
        payload: { armed: r.armed, kept: r.kept, removed: r.removed },
      },
    ],
  });
}

/** Defines the job `workflows.arm` and its `config.published` subscription once; again: nothing. */
export function registerWorkflowsArmJob(): void {
  if (jobByName(WORKFLOWS_ARM_JOB)) return;
  const job = defineJob({
    name: WORKFLOWS_ARM_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runArm,
  });
  onEvent('config.published', job);
}
