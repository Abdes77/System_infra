// The job `workflows.step` (docs/design/part-08.md 2.30, 2.31, 2.36, 2.41, 2.42, 4.5): one run of
// one step run, payload `{ runId, stepRunId }`, queue `automation`. Its job feature is `core`
// (always on): the runner skips a job whose feature the tenant lacks without running it, so the
// `workflows.*` keys are checked here and a switched-off key fails the run with `feature_off`.
//   1. One read transaction: the run, the step run, the definition the run names (by hash). A
//      step run that is not `queued`, `running` or `waiting`, or a run that is over: nothing.
//      A `waiting` wait whose job this is (its `outbox_id`) is woken: it finishes as `done`.
//   2. The tenant's state: `workflows.core` or the step type's key off → `feature_off`; a step
//      type that writes while the billing stage is `restricted` or `shut` → the run is `paused`
//      (a change of its own: `ctx.commit` would record the event done) and the job comes back in
//      an hour (`again`); it goes on as `running` once the tenant can write.
//   3. `steps_done` at 200 → `step_limit`; the principal (`principalFor`; `principal_gone`,
//      `role_gone`).
//   4. The runner of the step's type, with no transaction open, watching `ctx.signal`.
//   5. One `ctx.commit` of `advanceRun` (audit action and event `workflow.step.finish`,
//      identifiers only).
// A `RunFailure` thrown on the way fails the step and the run with its code; any other error is
// transient: the job throws and is retried (5 attempts on `automation`), and on the last attempt
// the step and the run fail with `retries_exhausted`, the error's code as the detail (never its
// text, which may hold a record value). The last attempt gives the runner 15 seconds, so a step
// that always runs too long still fails within the job's 20 (detail `timeout`). A write of a record
// type that is being moved (`RecordTypeMovingError`) is no failure, on the last attempt neither: it
// is thrown again, and the runner runs the job later without using an attempt.
import { type Change, commitChange, type JsonObject, type TenantDb } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { RecordTypeMovingError } from '@erp/records';
import { stepTypes, type WorkflowBody } from '@erp/workflow';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import {
  type AdvanceOptions,
  type AdvanceResult,
  advanceRun,
  StaleStepError,
} from '../workflows/advance.ts';
import { isRunErrorCode, type RunErrorCode } from '../workflows/codes.ts';
import { RunFailure } from '../workflows/errors.ts';
import { bindEvaluator, stepEvaluator } from '../workflows/plans.ts';
import { principalFor } from '../workflows/principal.ts';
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
} from '../workflows/runs.ts';
import {
  runnerOf,
  type StepContext,
  type StepOutcome,
  WRITING_STEP_TYPES,
} from '../workflows/steps/index.ts';

export { WORKFLOWS_STEP_JOB };

/** The most steps one run does (2.40): the step after them fails with `step_limit`. */
export const STEP_LIMIT = 200;
/** How long a step that writes waits while its tenant cannot write. */
export const PAUSE_SECONDS = 3600;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * The named test seam of this job: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache). Set only by `../workflows/testing.ts`; null outside tests.
 */
export const stepJobHooks: { runtime: RuntimeReader | null } = { runtime: null };

const sharedRuntime = runtimeReader();

interface Loaded {
  run: RunRow;
  stepRun: StepRunRow;
  body: WorkflowBody | null;
}

function payloadOf(ctx: JobContext): { runId: string; stepRunId: string } | null {
  const p = ctx.event?.payload as { runId?: unknown; stepRunId?: unknown } | null | undefined;
  if (typeof p !== 'object' || p === null) return null;
  const { runId, stepRunId } = p;
  if (typeof runId !== 'string' || typeof stepRunId !== 'string') return null;
  return UUID.test(runId) && UUID.test(stepRunId) ? { runId, stepRunId } : null;
}

/** The run, its step run and its definition's body, in one read transaction of the tenant. */
function load(db: TenantDb, runId: string, stepRunId: string): Promise<Loaded | null> {
  return db.read(async (tx) => {
    const [runRow] = await tx.query(
      `select ${RUN_COLUMNS} from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, runId],
    );
    if (!runRow) return null;
    const [stepRow] = await tx.query(
      `select ${STEP_RUN_COLUMNS} from tenant.workflow_step_runs
        where tenant_id = $1::uuid and id = $2::uuid and run_id = $3::uuid`,
      [tx.tenantId, stepRunId, runId],
    );
    if (!stepRow) return null;
    const run = runRowOf(runRow);
    const [def] = await tx.query<{ body: unknown }>(
      `select body from tenant.workflow_definitions
        where tenant_id = $1::uuid and workflow_id = $2::uuid and hash = $3`,
      [tx.tenantId, run.workflowId, run.defHash],
    );
    return { run, stepRun: stepRunRowOf(stepRow), body: (def?.body as WorkflowBody) ?? null };
  });
}

const noCheck = async (): Promise<void> => {};

/** The actor of a step's writes: the system, request id `wf:<run id>:<step run id>`. */
const stepActor = (run: RunRow, stepRun: StepRunRow) => ({
  userId: null,
  staffId: null,
  requestId: `wf:${run.id}:${stepRun.id}`,
});

/** The change that records `outcome` of the step run (`workflow.step.finish`). */
function finishChange(
  run: RunRow,
  stepRun: StepRunRow,
  outcome: StepOutcome,
  opts: AdvanceOptions,
): Change<AdvanceResult> {
  const ids = { runId: run.id, stepRunId: stepRun.id, stepId: stepRun.stepId };
  return {
    actor: stepActor(run, stepRun),
    action: 'workflow.step.finish',
    object: { kind: 'workflow_run', id: run.id },
    authorize: noCheck,
    validate: noCheck,
    apply: (tx) => advanceRun(tx, run, stepRun, outcome, opts),
    audit: (r): JsonObject => ({
      ...ids,
      outcome: outcome.kind,
      status: r.status,
      ...(outcome.kind === 'fail' ? { code: outcome.code } : {}),
      ...(r.nextStepRunId ? { nextStepRunId: r.nextStepRunId } : {}),
    }),
    events: (r) => [{ topic: 'workflow.step.finish', payload: { ...ids, status: r.status } }],
  };
}

/** Records the outcome in the job's commit; a step run closed meanwhile records nothing. */
async function record(
  ctx: JobContext,
  loaded: Loaded,
  outcome: StepOutcome,
  opts: AdvanceOptions,
): Promise<void> {
  try {
    await ctx.commit(finishChange(loaded.run, loaded.stepRun, outcome, opts));
  } catch (error) {
    if (error instanceof StaleStepError) return;
    throw error;
  }
}

/** The run is `paused` (a change of its own, so the event stays open for the next attempt). */
async function pause(ctx: JobContext, run: RunRow, stepRun: StepRunRow): Promise<void> {
  if (run.status === 'paused') return;
  await commitChange(ctx.db, {
    actor: stepActor(run, stepRun),
    action: 'workflow.run.pause',
    object: { kind: 'workflow_run', id: run.id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      await tx.query(
        `update tenant.workflow_runs set status = 'paused', updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and status in ('running', 'waiting')`,
        [tx.tenantId, run.id],
      );
      return { runId: run.id, stepRunId: stepRun.id };
    },
    audit: (r) => r,
    events: (r) => [{ topic: 'workflow.run.pause', payload: r }],
  });
}

/** The feature key of a step type, as `@erp/workflow` defines it. */
const featureOf = (type: string): string | undefined =>
  stepTypes().find((d) => d.type === type)?.feature;

/** The code of a transient error, kept as the step's detail: never its text. */
function detailOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && CODE.test(code) ? code : undefined;
}

/**
 * How long the runner may take on the last attempt: the job's limit is 20 seconds, and a run cut
 * off by it cannot commit, so the last attempt stops waiting earlier and fails the step itself.
 */
export const LAST_ATTEMPT_RUNNER_MS = 15_000;

/** A runner that took too long; its code is the step's detail. */
class StepTimeout extends Error {
  readonly code = 'timeout';
  constructor() {
    super('workflows.step: the step ran past its time limit');
    this.name = 'StepTimeout';
  }
}

/** `running`, or a `StepTimeout` once `LAST_ATTEMPT_RUNNER_MS` passed. */
async function withinLastAttempt<T>(running: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StepTimeout()), LAST_ATTEMPT_RUNNER_MS);
  });
  running.catch(() => {});
  try {
    return await Promise.race([running, limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function runStep(ctx: JobContext): Promise<JobResult> {
  const payload = payloadOf(ctx);
  if (!payload) return;
  const loaded = await load(ctx.db, payload.runId, payload.stepRunId);
  if (!loaded) return;
  const { run, stepRun, body } = loaded;
  if (RUN_ENDED.includes(run.status) || !STEP_RUN_OPEN.includes(stepRun.status)) return;
  const fail = (code: RunErrorCode, detail?: string) =>
    record(
      ctx,
      loaded,
      detail === undefined ? { kind: 'fail', code } : { kind: 'fail', code, detail },
      {
        ...(body ? { body } : {}),
      },
    );
  const step = body?.steps.find((s) => s.id === stepRun.stepId);
  if (!body || !step) return fail('definition_stale');
  try {
    if (stepRun.status === 'waiting') {
      // Only the job a wait queued for its time wakes it; an approval waits for its decision.
      if (stepRun.wakeAt !== null && ctx.event?.id === stepRun.outboxId) {
        await record(ctx, loaded, { kind: 'done' }, { body });
      }
      return;
    }
    const state = await (stepJobHooks.runtime ?? sharedRuntime).get(ctx.tenantId);
    if (!state) return;
    const feature = featureOf(step.type);
    const needed = ['workflows.core', ...(feature ? [feature] : [])];
    if (!needed.every((key) => state.features.includes(key))) return fail('feature_off');
    const stage = state.billing.stage;
    if (WRITING_STEP_TYPES.has(step.type) && (stage === 'restricted' || stage === 'shut')) {
      await pause(ctx, run, stepRun);
      return { again: { afterSeconds: PAUSE_SECONDS } };
    }
    if (run.stepsDone >= STEP_LIMIT) return fail('step_limit');
    const principal = await principalFor(ctx.db, run, stepRun.id);
    const runner = runnerOf(step.type);
    if (!runner) return fail('step_unknown');
    const evaluator = stepEvaluator({ db: ctx.db, run, body, stepId: step.id, principal });
    const stepCtx: StepContext = {
      job: ctx,
      run,
      stepRun,
      step,
      body,
      principal,
      evaluate: (formula, purpose, expect) => evaluator.evaluate(formula, purpose, expect),
      features: state.features,
      limits: state.limits,
    };
    bindEvaluator(stepCtx, evaluator);
    const startedAt = new Date();
    const outcome = await (ctx.lastAttempt ? withinLastAttempt(runner(stepCtx)) : runner(stepCtx));
    if (ctx.signal.aborted) throw new StepTimeout();
    if (!outcome || !['done', 'wait', 'hold', 'fail'].includes(outcome.kind)) {
      throw new TypeError(`workflows.step: the runner of ${step.type} answered no outcome`);
    }
    await record(ctx, loaded, outcome, { body, startedAt });
  } catch (error) {
    if (error instanceof RunFailure) {
      return fail(isRunErrorCode(error.code) ? error.code : 'step_unknown');
    }
    // The record type of the step's write is being moved: no failure of the step on any attempt.
    // The runner runs the job again and uses no attempt.
    if (error instanceof RecordTypeMovingError) throw error;
    if (ctx.lastAttempt) return fail('retries_exhausted', detailOf(error));
    throw error;
  }
}

/** Defines the job `workflows.step` once; a second call changes nothing. */
export function registerWorkflowsStepJob(): void {
  if (jobByName(WORKFLOWS_STEP_JOB)) return;
  defineJob({
    name: WORKFLOWS_STEP_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runStep,
  });
}
