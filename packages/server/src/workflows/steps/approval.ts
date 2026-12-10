// The runner of `approval` (docs/design/part-08.md 2.37, 4.5 "Step runners"): the people of
// `approvers` are resolved as `notify` resolves its recipients (named users, holders of named
// roles in the published configuration, user fields evaluated as the principal; members of the
// tenant now, each once); more than 200 fails `too_many_recipients`, none fails `no_approvers`.
// The outcome is `hold`: the step and the run wait for a decision (`../approvals.ts`). In the
// step's commit (`inCommit`) the task is written: one `tenant.workflow_approvals` row (the
// author's `title`, `mode`, `due_at` = now + `dueHours`, the trigger record), one
// `workflow_approval_assignees` row per person (`added_by 'step'`), the notification
// `workflow.approval` to each (`subject: { approvalId }`, `dedupeKey` the approval id) and, with
// `dueHours`, the delayed job `workflows.escalate` `{ approvalId }` due at `due_at`, whose outbox
// id is kept in `escalate_outbox_id`. A step run that already has its approval (a second delivery
// of the job that got past the lock) writes nothing again.
import type { JsonObject, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import type { Step } from '@erp/workflow';
import { MAX_RECIPIENTS, notify } from '../../notifications/notify.ts';
import { APPROVAL_KIND, WORKFLOWS_ESCALATE_JOB } from '../runs.ts';
import type { StepContext } from './index.ts';
import { recipientsOf } from './notify.ts';
import { defineStepRunner } from './registry.ts';

type ApprovalStep = Extract<Step, { type: 'approval' }>;

const HOUR_MS = 3_600_000;

/** The record the approval is about: the run's trigger record, or none. */
function recordOf(ctx: StepContext): { typeId: string; recordId: string } | null {
  const { typeId, recordId } = ctx.run;
  return typeId !== null && recordId !== null ? { typeId, recordId } : null;
}

/** The approval of step run `stepRunId` already written, if any. */
async function existingApproval(tx: TenantWriteTx, stepRunId: string): Promise<string | null> {
  const [row] = await tx.query<{ id: string }>(
    `select id::text as id from tenant.workflow_approvals
      where tenant_id = $1::uuid and step_run_id = $2::uuid limit 1`,
    [tx.tenantId, stepRunId],
  );
  return row?.id ?? null;
}

defineStepRunner('approval', async (ctx) => {
  const step = ctx.step as ApprovalStep;
  const userIds = await recipientsOf(ctx, step.approvers);
  if (userIds.length > MAX_RECIPIENTS) {
    return { kind: 'fail', code: 'too_many_recipients', detail: String(userIds.length) };
  }
  if (userIds.length === 0) return { kind: 'fail', code: 'no_approvers' };
  const record = recordOf(ctx);
  return {
    kind: 'hold',
    async inCommit(tx): Promise<JsonObject> {
      const found = await existingApproval(tx, ctx.stepRun.id);
      if (found !== null) return { approvalId: found };
      const approvalId = newId();
      const dueAt =
        step.dueHours === undefined ? null : new Date(Date.now() + step.dueHours * HOUR_MS);
      await tx.query(
        `insert into tenant.workflow_approvals
           (tenant_id, id, run_id, step_run_id, workflow_id, type_id, record_id, title, mode,
            state, due_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::jsonb,
                 $9, 'open', $10::timestamptz)`,
        [
          tx.tenantId,
          approvalId,
          ctx.run.id,
          ctx.stepRun.id,
          ctx.run.workflowId,
          record?.typeId ?? null,
          record?.recordId ?? null,
          JSON.stringify(step.title),
          step.mode,
          dueAt,
        ],
      );
      await tx.query(
        `insert into tenant.workflow_approval_assignees (tenant_id, approval_id, user_id, added_by)
         select $1::uuid, $2::uuid, u, 'step' from unnest($3::uuid[]) as u`,
        [tx.tenantId, approvalId, userIds],
      );
      // No actor: an approver who caused the run is asked like everyone else.
      const { created } = await notify(
        tx,
        {
          kind: APPROVAL_KIND,
          userIds,
          actorUserId: null,
          ...(record ?? {}),
          subject: { approvalId },
          dedupeKey: approvalId,
        },
        { features: ctx.features },
      );
      if (dueAt !== null) {
        const outboxId = await enqueueJob(
          tx,
          WORKFLOWS_ESCALATE_JOB,
          { approvalId },
          { runAt: dueAt },
        );
        await tx.query(
          `update tenant.workflow_approvals set escalate_outbox_id = $3::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, approvalId, outboxId],
        );
      }
      return { approvalId, approvers: userIds.length, notified: created };
    },
  };
});
