// `advanceRun`: the one writer of a run's progress (docs/design/part-08.md 2.30, 2.31, 2.42, 4.5).
// The step job, the wake-up of a wait, `decideApproval` (T08ES07) and `retryRun` move a run only
// through this file, inside a transaction they own (the job's `ctx.commit`, a change of theirs):
// - `done`: the step run is `done` with its `output` (and what `inCommit` returns), the outcome's
//   `vars` are merged into the run's, `steps_done` + 1 and today's `steps` + 1; then the step
//   `nextStep` names for the branch gets a new step run (next `seq`, fresh `command_id`) and its
//   job, or the run is `done` with `finished_at`;
// - `wait`: the step run is `waiting` with `wake_at` and the `outbox_id` of its job, queued for
//   that time (`enqueueJob` with `runAt`; a past time runs at once); the run is `waiting`;
// - `hold`: the step run and the run are `waiting` (an approval waits for a decision);
// - `fail`: the step run and the run are `failed` with the code (`error_detail` at most 500
//   characters, never a record value; the run's `error_step_id` is the step); its `inCommit`
//   records what the step did before it failed (the emails an email step sent, T08ES15).
// A wait or a hold counts its step when it ends (`done`); a failure counts nothing.
import type { Json, JsonObject, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { nextStep, type WorkflowBody } from '@erp/workflow';
import {
  RUN_COLUMNS,
  RUN_ENDED,
  type RunRow,
  runRowOf,
  STEP_RUN_COLUMNS,
  STEP_RUN_OPEN,
  type StepRunRow,
  stepRunRowOf,
  WORKFLOWS_STEP_JOB,
} from './runs.ts';
import type { StepOutcome } from './steps/index.ts';
import { addUsage } from './usage.ts';

/** The largest `output` of a step run and `vars` of a run, in bytes of their JSON (3.2). */
export const STEP_OUTPUT_MAX_BYTES = 16384;
export const RUN_VARS_MAX_BYTES = 32768;
/** The longest `error_detail`. */
export const ERROR_DETAIL_MAX = 500;

/**
 * Thrown by `advanceRun` when the run is over or the step run is no longer open (a cancel, a
 * second run of the job): the caller's transaction rolls back and nothing is written.
 */
export class StaleStepError extends Error {
  constructor() {
    super('workflow step run is no longer open');
    this.name = 'StaleStepError';
  }
}

export interface AdvanceOptions {
  /** The body the run started from; read from its definition row when absent. */
  body?: WorkflowBody;
  /** When the runner started; the step run's `started_at` when it has none. */
  startedAt?: Date;
}

export interface AdvanceResult {
  /** The run's status after the step. */
  status: RunRow['status'];
  /** The step run made for the next step, if any. */
  nextStepRunId: string | null;
}

const bytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8');

/** The body of the definition `hash` of workflow `workflowId`, in `tx`; null when none. */
export async function definitionBody(
  tx: { tenantId: string; query: TenantWriteTx['query'] },
  workflowId: string,
  hash: string,
): Promise<WorkflowBody | null> {
  const [row] = await tx.query<{ body: unknown }>(
    `select body from tenant.workflow_definitions
      where tenant_id = $1::uuid and workflow_id = $2::uuid and hash = $3`,
    [tx.tenantId, workflowId, hash],
  );
  return row ? (row.body as WorkflowBody) : null;
}

/**
 * Queues step `stepId` of run `runId` as a new step run (the next `seq`, a fresh id and
 * `command_id`, status `queued`) with its job `workflows.step`, whose outbox id it keeps.
 * Resolves to the step run's id.
 */
export async function queueStepRun(
  tx: TenantWriteTx,
  runId: string,
  stepId: string,
): Promise<string> {
  const stepRunId = newId();
  const outboxId = await enqueueJob(tx, WORKFLOWS_STEP_JOB, { runId, stepRunId });
  await tx.query(
    `insert into tenant.workflow_step_runs
       (tenant_id, id, run_id, step_id, seq, status, command_id, outbox_id)
     select $1::uuid, $2::uuid, $3::uuid, $4::uuid,
            coalesce(max(seq), 0) + 1, 'queued', $5::uuid, $6::uuid
       from tenant.workflow_step_runs where tenant_id = $1::uuid and run_id = $3::uuid`,
    [tx.tenantId, stepRunId, runId, stepId, newId(), outboxId],
  );
  return stepRunId;
}

/** The run and the step run as they are now, the run locked; `StaleStepError` when over. */
async function lockOpen(
  tx: TenantWriteTx,
  runId: string,
  stepRunId: string,
): Promise<{ run: RunRow; stepRun: StepRunRow }> {
  const [runRow] = await tx.query(
    `select ${RUN_COLUMNS} from tenant.workflow_runs
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, runId],
  );
  const [stepRow] = await tx.query(
    `select ${STEP_RUN_COLUMNS} from tenant.workflow_step_runs
      where tenant_id = $1::uuid and id = $2::uuid and run_id = $3::uuid for update`,
    [tx.tenantId, stepRunId, runId],
  );
  if (!runRow || !stepRow) throw new StaleStepError();
  const run = runRowOf(runRow);
  const stepRun = stepRunRowOf(stepRow);
  if (RUN_ENDED.includes(run.status) || !STEP_RUN_OPEN.includes(stepRun.status)) {
    throw new StaleStepError();
  }
  return { run, stepRun };
}

async function failStep(
  tx: TenantWriteTx,
  run: RunRow,
  stepRun: StepRunRow,
  code: string,
  detail: string | undefined,
  startedAt: Date | null,
): Promise<AdvanceResult> {
  await tx.query(
    `update tenant.workflow_step_runs
        set status = 'failed', error_code = $3, error_detail = $4,
            started_at = coalesce(started_at, $5::timestamptz, now()), finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [
      tx.tenantId,
      stepRun.id,
      code,
      detail === undefined ? null : detail.slice(0, ERROR_DETAIL_MAX),
      startedAt,
    ],
  );
  await tx.query(
    `update tenant.workflow_runs
        set status = 'failed', error_code = $3, error_step_id = $4::uuid,
            finished_at = now(), updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, run.id, code, stepRun.stepId],
  );
  return { status: 'failed', nextStepRunId: null };
}

/**
 * Records `outcome` of step run `stepRun` of run `run` in `tx` and moves the run on (see the head
 * of this file). The run and the step run are read again under a lock: when the run is over or
 * the step run no longer open, `StaleStepError` is thrown and the caller's transaction must roll
 * back. `inCommit` of a `done` or a `hold` is called in `tx` after the step run is recorded.
 */
export async function advanceRun(
  tx: TenantWriteTx,
  run: RunRow,
  stepRun: StepRunRow,
  outcome: StepOutcome,
  opts: AdvanceOptions = {},
): Promise<AdvanceResult> {
  const now = await lockOpen(tx, run.id, stepRun.id);
  const startedAt = opts.startedAt ?? null;
  switch (outcome.kind) {
    case 'fail': {
      const failed = await failStep(
        tx,
        now.run,
        now.stepRun,
        outcome.code,
        outcome.detail,
        startedAt,
      );
      if (outcome.inCommit) await outcome.inCommit(tx);
      return failed;
    }
    case 'wait': {
      const until = outcome.until;
      if (!(until instanceof Date) || Number.isNaN(until.getTime())) {
        throw new TypeError('advanceRun: a wait needs a valid date');
      }
      const outboxId = await enqueueJob(
        tx,
        WORKFLOWS_STEP_JOB,
        { runId: run.id, stepRunId: stepRun.id },
        { runAt: until },
      );
      await tx.query(
        `update tenant.workflow_step_runs
            set status = 'waiting', wake_at = $3::timestamptz, outbox_id = $4::uuid,
                started_at = coalesce(started_at, $5::timestamptz, now())
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, stepRun.id, until, outboxId, startedAt],
      );
      await setRunStatus(tx, run.id, 'waiting');
      return { status: 'waiting', nextStepRunId: null };
    }
    case 'hold': {
      await tx.query(
        `update tenant.workflow_step_runs
            set status = 'waiting', started_at = coalesce(started_at, $3::timestamptz, now())
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, stepRun.id, startedAt],
      );
      const added = outcome.inCommit ? await outcome.inCommit(tx) : undefined;
      if (added && Object.keys(added).length > 0) await mergeOutput(tx, stepRun.id, added);
      await setRunStatus(tx, run.id, 'waiting');
      return { status: 'waiting', nextStepRunId: null };
    }
    case 'done':
      return doneStep(tx, now.run, now.stepRun, outcome, opts.body, startedAt);
  }
}

async function setRunStatus(tx: TenantWriteTx, runId: string, status: RunRow['status']) {
  await tx.query(
    `update tenant.workflow_runs set status = $3, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, runId, status],
  );
}

async function mergeOutput(tx: TenantWriteTx, stepRunId: string, added: JsonObject) {
  await tx.query(
    `update tenant.workflow_step_runs set output = output || $3::jsonb
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, stepRunId, JSON.stringify(added)],
  );
}

async function doneStep(
  tx: TenantWriteTx,
  run: RunRow,
  stepRun: StepRunRow,
  outcome: Extract<StepOutcome, { kind: 'done' }>,
  given: WorkflowBody | undefined,
  startedAt: Date | null,
): Promise<AdvanceResult> {
  const body = given ?? (await definitionBody(tx, run.workflowId, run.defHash));
  if (!body) throw new Error('advanceRun: the definition of the run is missing');
  const output: Record<string, Json> = { ...(outcome.output ?? {}) };
  const vars: Record<string, Json> = { ...run.vars, ...(outcome.vars ?? {}) };
  if (bytes(output) > STEP_OUTPUT_MAX_BYTES || bytes(vars) > RUN_VARS_MAX_BYTES) {
    return failStep(tx, run, stepRun, 'too_large', undefined, startedAt);
  }
  await tx.query(
    `update tenant.workflow_step_runs
        set status = 'done', output = $3::jsonb,
            started_at = coalesce(started_at, $4::timestamptz, now()), finished_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, stepRun.id, JSON.stringify(output), startedAt],
  );
  const added = outcome.inCommit ? await outcome.inCommit(tx) : undefined;
  if (added && Object.keys(added).length > 0) await mergeOutput(tx, stepRun.id, added);
  await addUsage(tx, { steps: 1 });
  const next = nextStep(body, stepRun.stepId, outcome.branch ?? 'next');
  if (next !== null) {
    const nextStepRunId = await queueStepRun(tx, run.id, next);
    await tx.query(
      `update tenant.workflow_runs
          set status = 'running', vars = $3::jsonb, steps_done = steps_done + 1,
              updated_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, run.id, JSON.stringify(vars)],
    );
    return { status: 'running', nextStepRunId };
  }
  await tx.query(
    `update tenant.workflow_runs
        set status = 'done', vars = $3::jsonb, steps_done = steps_done + 1,
            finished_at = now(), updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, run.id, JSON.stringify(vars)],
  );
  return { status: 'done', nextStepRunId: null };
}
