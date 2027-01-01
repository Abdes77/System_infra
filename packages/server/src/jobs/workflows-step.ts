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
// that always runs too long still fails within the job's 20 (detail `timeout`). The runner's signal
// ends then, and the runner looks at it before each effect: a step recorded as failed does no more.
import { type Change, commitChange, type JsonObject, type TenantDb } from '@erp/db';
import {
  defineJob,
  type FailedContext,
  type JobContext,
  type JobResult,
  jobByName,
} from '@erp/jobs';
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
  ACCOUNT_WAITED_VAR,
  type EarlierTry,
  earlierTries,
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
 * The named test seams of this job: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache), and `lastAttemptMs` the time of the last attempt in place of
 * `LAST_ATTEMPT_RUNNER_MS`. Set only by `../workflows/testing.ts`; null outside tests.
 */
export const stepJobHooks: { runtime: RuntimeReader | null; lastAttemptMs: number | null } = {
  runtime: null,
  lastAttemptMs: null,
};

const sharedRuntime = runtimeReader();

interface Loaded {
  run: RunRow;
  stepRun: StepRunRow;
  body: WorkflowBody | null;
  earlier: EarlierTry[];
}

function payloadOf(ctx: Pick<JobContext, 'event'>): { runId: string; stepRunId: string } | null {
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
    const stepRun = stepRunRowOf(stepRow);
    const earlier = await earlierTries(tx, stepRun);
    return { run, stepRun, body: (def?.body as WorkflowBody) ?? null, earlier };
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

/**
 * A run paused for the account longer than this sends nothing by itself when it goes on: neither
 * the step it paused at nor a step after it.
 */
export const ACCOUNT_WAIT_LIMIT_MS = 24 * 3_600_000;
/** The step types that send to people or to an outside system. */
export const SENDING_STEP_TYPES: ReadonlySet<string> = new Set([
  'email',
  'notify',
  'callConnector',
]);

/**
 * The run goes on after a pause longer than `ACCOUNT_WAIT_LIMIT_MS`: it remembers the wait in its
 * `vars` (`ACCOUNT_WAITED_VAR`) until a person retries it (`retryRun` forgets it). A change of its
 * own before the step runs, once; the step's end moves the run on (`advanceRun`), so a step that
 * is tried again still finds the run `paused` since the same time.
 */
async function resumeAfterLongWait(
  ctx: JobContext,
  run: RunRow,
  stepRun: StepRunRow,
): Promise<void> {
  if (run.vars[ACCOUNT_WAITED_VAR] === true) return;
  await commitChange(ctx.db, {
    actor: stepActor(run, stepRun),
    action: 'workflow.run.resume',
    object: { kind: 'workflow_run', id: run.id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      await tx.query(
        `update tenant.workflow_runs
            set vars = vars || jsonb_build_object($3::text, true)
          where tenant_id = $1::uuid and id = $2::uuid and finished_at is null`,
        [tx.tenantId, run.id, ACCOUNT_WAITED_VAR],
      );
      return { runId: run.id, stepRunId: stepRun.id };
    },
    audit: (r) => r,
    events: (r) => [{ topic: 'workflow.run.resume', payload: r }],
  });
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

/**
 * What `run` answers, or a `StepTimeout` once `LAST_ATTEMPT_RUNNER_MS` passed. The signal `run` gets
 * ends with the job's or at that time, before the timeout is thrown: what runs on sees it.
 */
async function withinLastAttempt<T>(
  job: AbortSignal,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new AbortController();
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const timeout = new StepTimeout();
      late.abort(timeout);
      reject(timeout);
    }, stepJobHooks.lastAttemptMs ?? LAST_ATTEMPT_RUNNER_MS);
  });
  const running = run(AbortSignal.any([job, late.signal]));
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
  const { run, stepRun, body, earlier } = loaded;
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
    const stage = state.billing.stage;
    const cannotWrite = stage === 'restricted' || stage === 'shut';
    const featuresOn = needed.every((key) => state.features.includes(key));
    // A read-only tenant may have lost the features to its billing policy (`readonly_features`):
    // that is a wait until the company pays, never the final `feature_off` (review I, the trap).
    if (cannotWrite && (WRITING_STEP_TYPES.has(step.type) || !featuresOn)) {
      await pause(ctx, run, stepRun);
      return { again: { afterSeconds: PAUSE_SECONDS } };
    }
    // The account is open again. What the run would have sent more than a day ago is not sent
    // late by itself (review R5, MUST 2 and SHOULD A): judged where the run goes on, whatever that
    // step is, and kept on the run, so that it stops before the first step that sends, this one or
    // a later one. It ends `failed`, `account_waited`, named in its history, and a person retries
    // it (`workflows.retry`) or leaves it. `updated_at` is the time of the pause: nothing moves
    // it while the run is paused.
    const waitedNow =
      run.status === 'paused' && Date.now() - run.updatedAt.getTime() > ACCOUNT_WAIT_LIMIT_MS;
    if (SENDING_STEP_TYPES.has(step.type) && (waitedNow || run.vars[ACCOUNT_WAITED_VAR] === true)) {
      return fail('account_waited');
    }
    if (waitedNow) await resumeAfterLongWait(ctx, run, stepRun);
    if (!featuresOn) return fail('feature_off');
    if (run.stepsDone >= STEP_LIMIT) return fail('step_limit');
    const principal = await principalFor(ctx.db, run, stepRun.id);
    const runner = runnerOf(step.type);
    if (!runner) return fail('step_unknown');
    const evaluator = stepEvaluator({ db: ctx.db, run, body, stepId: step.id, principal });
    const runWith = (signal: AbortSignal): Promise<StepOutcome> => {
      const stepCtx: StepContext = {
        job: { ...ctx, signal },
        run,
        stepRun,
        step,
        body,
        earlier,
        principal,
        evaluate: (formula, purpose, expect) => evaluator.evaluate(formula, purpose, expect),
        features: state.features,
        limits: state.limits,
        billing: state.billing,
      };
      bindEvaluator(stepCtx, evaluator);
      return runner(stepCtx);
    };
    const startedAt = new Date();
    const outcome = await (ctx.lastAttempt
      ? withinLastAttempt(ctx.signal, runWith)
      : runWith(ctx.signal));
    if (ctx.signal.aborted) throw new StepTimeout();
    if (!outcome || !['done', 'wait', 'hold', 'fail'].includes(outcome.kind)) {
      throw new TypeError(`workflows.step: the runner of ${step.type} answered no outcome`);
    }
    await record(ctx, loaded, outcome, { body, startedAt });
  } catch (error) {
    if (error instanceof RunFailure) {
      return fail(isRunErrorCode(error.code) ? error.code : 'step_unknown');
    }
    if (ctx.lastAttempt) return fail('retries_exhausted', detailOf(error));
    throw error;
  }
}

/**
 * Ends the step run and its run `failed` with `retries_exhausted` when the job of the event
 * `outboxId` failed for good outside the handler (review G, G2: the runner failed before the
 * handler started, the run was cut off at its limit, or the job expired without a runner). Only
 * while that event is still the one the open step run waits for; a run that ended, a step run
 * that is closed or one that waits for another job is left alone. Safe to repeat. Resolves to
 * whether it ended the run.
 */
export async function failStepForGood(
  db: TenantDb,
  ids: { runId: string; stepRunId: string; outboxId: string },
  detail?: string,
): Promise<boolean> {
  const loaded = await load(db, ids.runId, ids.stepRunId);
  if (!loaded) return false;
  const { run, stepRun, body } = loaded;
  if (RUN_ENDED.includes(run.status) || !STEP_RUN_OPEN.includes(stepRun.status)) return false;
  if (stepRun.outboxId !== ids.outboxId) return false;
  const outcome: StepOutcome =
    detail !== undefined && CODE.test(detail)
      ? { kind: 'fail', code: 'retries_exhausted', detail }
      : { kind: 'fail', code: 'retries_exhausted' };
  try {
    await commitChange(db, finishChange(run, stepRun, outcome, body ? { body } : {}));
    return true;
  } catch (error) {
    if (error instanceof StaleStepError) return false;
    throw error;
  }
}

/** The job's own "failed for good" (`@erp/jobs` `failed.ts`). */
async function stepFailed(ctx: FailedContext): Promise<void> {
  const payload = payloadOf(ctx);
  if (!payload || !ctx.event) return;
  await failStepForGood(ctx.db, { ...payload, outboxId: ctx.event.id }, ctx.code);
}

/** Defines the job `workflows.step` once; a second call changes nothing. */
export function registerWorkflowsStepJob(): void {
  if (jobByName(WORKFLOWS_STEP_JOB)) return;
  defineJob({
    name: WORKFLOWS_STEP_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runStep,
    failed: stepFailed,
  });
}
