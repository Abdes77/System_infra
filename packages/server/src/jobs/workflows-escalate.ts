// The job `workflows.escalate` (docs/design/part-08.md 2.37, 4.5): an approval past its due time,
// payload `{ approvalId }`, queue `automation`, queued by the approval step for `due_at`. Its job
// feature is `core` (always on); it does nothing when the tenant lacks `workflows.approvals`.
//   1. One read transaction: the approval, its run, its step run and the definition the run
//      names. A task that is not `open`, or was escalated before: nothing.
//   2. The people of the step's `escalateTo` are resolved as the step resolves its approvers
//      (named users, holders of named roles, user fields evaluated as the run's principal at the
//      step's place; members now, each once; the first 200). A principal that is gone resolves
//      nobody: the task is left as it is (the run fails at its next step anyway).
//   A tenant that cannot write (billing stage `restricted` or `shut`) is not escalated now: the
//   job comes back in an hour (`again`), as a writing step waits (2.41, T08ES15).
//   3. One `ctx.commit` (audit action and event `approval.escalate`, identifiers only): the task,
//      locked, still open and not escalated, gets the people who are not assignees yet
//      (`added_by 'escalation'`; the assignees it has are kept), the notification
//      `workflow.approval_escalated` to each person added (`dedupeKey` the approval id; an
//      assignee who is named again has the approval's own notification already), and
//      `escalated_at`. It stays open.
import type { JsonObject, TenantDb } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import type { Step, WorkflowBody } from '@erp/workflow';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { MAX_RECIPIENTS, notify } from '../notifications/notify.ts';
import { RunFailure } from '../workflows/errors.ts';
import { bindEvaluator, stepEvaluator } from '../workflows/plans.ts';
import { principalFor } from '../workflows/principal.ts';
import {
  APPROVAL_ESCALATED_KIND,
  RUN_COLUMNS,
  type RunRow,
  runRowOf,
  STEP_RUN_COLUMNS,
  type StepRunRow,
  stepRunRowOf,
  WORKFLOWS_ESCALATE_JOB,
} from '../workflows/runs.ts';
import type { StepContext } from '../workflows/steps/index.ts';
import { recipientsOf } from '../workflows/steps/notify.ts';
import { PAUSE_SECONDS, stepJobHooks } from './workflows-step.ts';

export { WORKFLOWS_ESCALATE_JOB };

type ApprovalStep = Extract<Step, { type: 'approval' }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sharedRuntime = runtimeReader();

/** The reader of the tenant's state: the step job's test seam when set, else the shared one. */
const runtimeOf = (): RuntimeReader => stepJobHooks.runtime ?? sharedRuntime;

interface Loaded {
  approvalId: string;
  run: RunRow;
  stepRun: StepRunRow;
  body: WorkflowBody | null;
}

function approvalIdOf(ctx: JobContext): string | null {
  const p = ctx.event?.payload as { approvalId?: unknown } | null | undefined;
  if (typeof p !== 'object' || p === null) return null;
  const id = p.approvalId;
  return typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null;
}

/** The open, not yet escalated approval `approvalId` with its run, step run and body; or null. */
function load(db: TenantDb, approvalId: string): Promise<Loaded | null> {
  return db.read(async (tx) => {
    const [approval] = await tx.query<{ run_id: string; step_run_id: string }>(
      `select run_id::text as run_id, step_run_id::text as step_run_id
         from tenant.workflow_approvals
        where tenant_id = $1::uuid and id = $2::uuid and state = 'open' and escalated_at is null`,
      [tx.tenantId, approvalId],
    );
    if (!approval) return null;
    const [runRow] = await tx.query(
      `select ${RUN_COLUMNS} from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, approval.run_id],
    );
    const [stepRow] = await tx.query(
      `select ${STEP_RUN_COLUMNS} from tenant.workflow_step_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, approval.step_run_id],
    );
    if (!runRow || !stepRow) return null;
    const run = runRowOf(runRow);
    const [def] = await tx.query<{ body: unknown }>(
      `select body from tenant.workflow_definitions
        where tenant_id = $1::uuid and workflow_id = $2::uuid and hash = $3`,
      [tx.tenantId, run.workflowId, run.defHash],
    );
    return {
      approvalId,
      run,
      stepRun: stepRunRowOf(stepRow),
      body: (def?.body as WorkflowBody | undefined) ?? null,
    };
  });
}

/** The people `escalateTo` names, as the run's principal reads at the step's place. */
async function escalationPeople(
  ctx: JobContext,
  loaded: Loaded,
  step: ApprovalStep,
  state: Pick<StepContext, 'features' | 'limits' | 'billing'>,
): Promise<string[] | null> {
  const to = step.escalateTo;
  if (!to || !loaded.body) return [];
  const { run, stepRun, body } = loaded;
  let principal: Awaited<ReturnType<typeof principalFor>>;
  try {
    principal = await principalFor(ctx.db, run, stepRun.id);
  } catch (error) {
    if (error instanceof RunFailure) return null;
    throw error;
  }
  const evaluator = stepEvaluator({ db: ctx.db, run, body, stepId: step.id, principal });
  const stepCtx: StepContext = {
    job: ctx,
    run,
    stepRun,
    step,
    body,
    earlier: [],
    principal,
    evaluate: (formula, purpose, expect) => evaluator.evaluate(formula, purpose, expect),
    features: state.features,
    limits: state.limits,
    billing: state.billing,
  };
  bindEvaluator(stepCtx, evaluator);
  try {
    return (await recipientsOf(stepCtx, to)).slice(0, MAX_RECIPIENTS);
  } catch (error) {
    // A user formula that no longer works out reaches nobody; the named people are still asked.
    if (!(error instanceof RunFailure)) throw error;
    return (await recipientsOf(stepCtx, { ...to, userFields: [] })).slice(0, MAX_RECIPIENTS);
  }
}

interface Escalated {
  escalated: boolean;
  added: number;
  notified: number;
}

async function runEscalate(ctx: JobContext): Promise<JobResult> {
  const approvalId = approvalIdOf(ctx);
  if (!approvalId) return;
  const state = await runtimeOf().get(ctx.tenantId);
  if (!state) return;
  const loaded = await load(ctx.db, approvalId);
  if (!loaded) return;
  // A tenant that cannot write adds no assignee and sends nothing until it can (2.41). Asked
  // before the feature: a read-only tenant may have lost `workflows.approvals` to its billing
  // policy, and its escalation waits for the payment instead of being lost (review I, the trap).
  const stage = state.billing.stage;
  if (stage === 'restricted' || stage === 'shut') return { again: { afterSeconds: PAUSE_SECONDS } };
  if (!state.features.includes('workflows.approvals')) return;
  const step = loaded.body?.steps.find((s) => s.id === loaded.stepRun.stepId);
  const people = step?.type === 'approval' ? await escalationPeople(ctx, loaded, step, state) : [];
  if (people === null) return;
  const ids = { approvalId, runId: loaded.run.id };
  await ctx.commit<Escalated>({
    actor: ctx.actor,
    action: 'approval.escalate',
    object: { kind: 'workflow_approval', id: approvalId },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx) {
      const [open] = await tx.query<{ type_id: string | null; record_id: string | null }>(
        `select type_id::text as type_id, record_id::text as record_id
           from tenant.workflow_approvals
          where tenant_id = $1::uuid and id = $2::uuid and state = 'open'
            and escalated_at is null
          for update`,
        [tx.tenantId, approvalId],
      );
      if (!open) return { escalated: false, added: 0, notified: 0 };
      const added = await tx.query<{ user_id: string }>(
        `insert into tenant.workflow_approval_assignees (tenant_id, approval_id, user_id, added_by)
         select $1::uuid, $2::uuid, u, 'escalation' from unnest($3::uuid[]) as u
         on conflict (tenant_id, approval_id, user_id) do nothing
         returning user_id::text as user_id`,
        [tx.tenantId, approvalId, people],
      );
      const record =
        open.type_id !== null && open.record_id !== null
          ? { typeId: open.type_id, recordId: open.record_id }
          : {};
      const { created } = await notify(
        tx,
        {
          kind: APPROVAL_ESCALATED_KIND,
          userIds: added.map((r) => r.user_id),
          actorUserId: null,
          ...record,
          subject: { approvalId },
          dedupeKey: approvalId,
        },
        { features: state.features },
      );
      await tx.query(
        `update tenant.workflow_approvals set escalated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, approvalId],
      );
      return { escalated: true, added: added.length, notified: created };
    },
    audit: (r): JsonObject => ({ ...ids, ...r }),
    events: (r) => [{ topic: 'approval.escalate', payload: { ...ids, escalated: r.escalated } }],
  });
}

/** Defines the job `workflows.escalate` once; a second call changes nothing. */
export function registerWorkflowsEscalateJob(): void {
  if (jobByName(WORKFLOWS_ESCALATE_JOB)) return;
  defineJob({
    name: WORKFLOWS_ESCALATE_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runEscalate,
  });
}
