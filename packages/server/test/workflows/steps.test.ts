// The step job `workflows.step` (docs/design/part-08.md 2.30, 2.31, 2.32, 2.36, 2.41, 2.42, 4.5;
// step T08ES03), with test runners in place of the step types' own: a step that is done queues
// the next one (or ends the run), a condition takes its branch from a formula evaluated as the
// principal, a wait in the past continues at once and one in the future waits for its job, a hold
// waits, `inCommit` shares the step's commit, a failure fails the step and the run with its code,
// a thrown error is retried and fails `retries_exhausted` on the last attempt, a repeated job does
// nothing, the 201st step fails `step_limit`, a tenant that cannot write pauses the run for an
// hour and the run continues once it can, a formula naming a field gone since the start fails
// `definition_stale`, `workflows.core` switched off fails `feature_off` (the job itself runs: its
// feature is `core`), a member removed fails `principal_gone`; `cancelRun` and `retryRun`.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import {
  commitChange,
  type JsonObject,
  type SqlRunner,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, enqueueJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { stepTypes } from '@erp/workflow';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { PAUSE_SECONDS, STEP_LIMIT } from '../../src/jobs/workflows-step.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { type RuntimeReader, runtimeReader } from '../../src/middleware/tenant-state.ts';
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';
import { PLAN_CACHE_MAX, planCacheSize } from '../../src/workflows/plans.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { renderTemplate } from '../../src/workflows/render.ts';
import {
  cancelRun,
  retryRun,
  type StartRunInput,
  startRun,
  WORKFLOWS_STEP_JOB,
} from '../../src/workflows/runs.ts';
import type { StepContext, StepOutcome } from '../../src/workflows/steps/index.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import { dayUsage } from '../../src/workflows/usage.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

type Body = Record<string, unknown>;
const notify = (id: string, next?: string) => ({
  id,
  type: 'notify',
  to: { roles: [ROLE_IDS.viewer] },
  title: { en: 'Something happened' },
  ...(next ? { next } : {}),
});
const bodyOf = (name: string, start: string, steps: unknown[]): Body => ({
  name: { en: name },
  enabled: true,
  start,
  trigger: { kind: 'button', typeId: DEAL },
  runAs: { kind: 'trigger' },
  steps,
});

/** Step ids, fresh per file run. */
const S = Object.fromEntries(
  [
    'one',
    'two',
    'cond',
    'then',
    'else',
    'wait',
    'afterWait',
    'hold',
    'approved',
    'stale',
    'staleThen',
    'single',
    'removed',
    'removedThen',
    'write',
    'told',
    'toldAgain',
    'sends',
  ].map((k) => [k, newId()]),
) as Record<string, string>;
const W = {
  chain: newId(),
  branch: newId(),
  wait: newId(),
  hold: newId(),
  stale: newId(),
  single: newId(),
  removed: newId(),
  tell: newId(),
  sends: newId(),
};
/** A field of the tenant's own on deals, removed by a later version in one test. */
const FLAG = newId();
const flagField = {
  id: FLAG,
  kind: 'field',
  key: 'x_flag',
  rev: 1,
  body: { typeId: DEAL, type: 'text', name: { en: 'Flag' }, order: 900 },
} as ConfigObject;
const condition = (id: string, formula: string, then: string, otherwise?: string) => ({
  id,
  type: 'condition',
  when: { formula },
  then,
  ...(otherwise ? { else: otherwise } : {}),
});
const BODIES: Record<keyof typeof W, Body> = {
  chain: bodyOf('Two steps', S.one as string, [
    notify(S.one as string, S.two),
    notify(S.two as string),
  ]),
  branch: bodyOf('Big deals', S.cond as string, [
    condition(S.cond as string, 'name = "Big deal"', S.then as string, S.else),
    notify(S.then as string),
    notify(S.else as string),
  ]),
  wait: bodyOf('Wait first', S.wait as string, [
    { id: S.wait, type: 'wait', hours: 1, next: S.afterWait },
    notify(S.afterWait as string),
  ]),
  hold: bodyOf('Approve first', S.hold as string, [
    {
      id: S.hold,
      type: 'approval',
      approvers: { roles: [ROLE_IDS.sales] },
      mode: 'any',
      title: { en: 'Approve {record}' },
      approved: S.approved,
    },
    notify(S.approved as string),
  ]),
  stale: bodyOf('Goes stale', S.stale as string, [
    condition(S.stale as string, 'name = "x"', S.staleThen as string),
    notify(S.staleThen as string),
  ]),
  single: bodyOf('One step', S.single as string, [notify(S.single as string)]),
  removed: bodyOf('Uses a field', S.removed as string, [
    condition(S.removed as string, 'x_flag = "y"', S.removedThen as string),
    notify(S.removedThen as string),
  ]),
  tell: bodyOf('Write, then tell', S.write as string, [
    {
      id: S.write,
      type: 'updateRecord',
      target: { kind: 'trigger' },
      values: { [NAME]: { formula: '"Big deal"' } },
      next: S.told,
    },
    notify(S.told as string, S.toldAgain),
    notify(S.toldAgain as string),
  ]),
  sends: bodyOf('Sends', S.sends as string, [notify(S.sends as string)]),
};
const workflowObjects = (Object.keys(W) as (keyof typeof W)[]).map(
  (k) =>
    ({ id: W[k], kind: 'workflow', key: `x_wf_${k}`, rev: 1, body: BODIES[k] }) as ConfigObject,
);

let ws: Workspace;
let bigDeal: string;
let smallDeal: string;

/** What each step does, by step id; a step without an entry is done. */
const behaviours = new Map<string, (ctx: StepContext) => Promise<StepOutcome>>();
/** The step runs the test runners ran, in order. */
const calls: { stepId: string; stepRunId: string; attempt: number }[] = [];
const callsOf = (stepId: string) => calls.filter((c) => c.stepId === stepId);

const testRunner = async (ctx: StepContext): Promise<StepOutcome> => {
  calls.push({ stepId: ctx.step.id, stepRunId: ctx.stepRun.id, attempt: ctx.job.attempt });
  const behaviour = behaviours.get(ctx.step.id);
  return behaviour ? behaviour(ctx) : { kind: 'done' };
};

const FEATURES_ON = { 'workflows.core': true, 'workflows.approvals': true };

beforeAll(async () => {
  ws = await crmWorkspace('standard', [flagField, ...workflowObjects]);
  await overrideFeatures(ws.tenantId, FEATURES_ON);
  resetJobs();
  registerServerJobs();
  for (const type of ['notify', 'condition', 'wait', 'approval', 'updateRecord']) {
    setTestStepRunner(type, testRunner);
  }
  const admin = await principalOf(
    ws.db,
    { kind: 'user', userId: ws.members.admin.userId, roleId: null },
    'wf-steps-test',
  );
  bigDeal = (await admin.store.create(DEAL, { values: { [NAME]: 'Big deal', [STAGE]: 'lead' } }))
    .id;
  smallDeal = (await admin.store.create(DEAL, { values: { [NAME]: 'Small', [STAGE]: 'lead' } })).id;
}, 120_000);

afterAll(async () => {
  clearTestStepRunners();
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

beforeEach(() => {
  // A reader of its own per test: no state cached from another test.
  setStepRuntime(runtimeReader());
});
afterEach(() => {
  behaviours.clear();
});

/** A reader whose state is the tenant's with `patch` applied. */
const patched = (patch: (s: TenantState) => Partial<TenantState>): RuntimeReader => {
  const reader = runtimeReader();
  return {
    async get(id) {
      const state = await reader.get(id);
      return state ? { ...state, ...patch(state) } : null;
    },
  };
};
const readOnly = () =>
  patched((s) => ({ billing: { ...s.billing, stage: 'restricted' } as TenantState['billing'] }));

/** Starts a run of workflow `workflowId` on `recordId` as the sales member. */
async function start(
  workflowId: string,
  recordId: string = bigDeal,
  startedBy: string = ws.members.sales.userId,
): Promise<string> {
  const s: StartRunInput = {
    workflowId,
    trigger: { kind: 'button', recordId, commandId: newId() },
    startedBy,
    depth: 1,
  };
  const result = await startRun(ws.db, null, s, { runtime: runtimeReader() });
  if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
  return result.runId;
}

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const stepJobs = (ran: Awaited<ReturnType<typeof runJobs>>) =>
  ran.filter((r) => r.job === WORKFLOWS_STEP_JOB).map((r) => r.outcome);

/** Runs `fn` as the table owner in the tenant, committed (what only a test writes by hand). */
const asOwner = <T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });

type Row = Record<string, unknown>;
/** The run, its step runs (by `seq`) and its audit actions, with each row's transaction id. */
const state = (runId: string) =>
  asOwner(async (tx) => {
    const [run] = await tx.query(
      'select *, xmin::text as tx from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [tx.tenantId, runId],
    );
    const steps = await tx.query(
      `select *, xmin::text as tx from tenant.workflow_step_runs
        where tenant_id = $1 and run_id = $2 order by seq`,
      [tx.tenantId, runId],
    );
    return { run: run as Row, steps: steps as Row[] };
  });

const auditCount = (action: string, runId: string) =>
  asOwner(async (tx) => {
    const [row] = await tx.query<{ n: string }>(
      `select count(*) as n from tenant.audit_log
        where tenant_id = $1 and action = $2 and detail->>'runId' = $3`,
      [tx.tenantId, action, runId],
    );
    return Number(row?.n ?? 0);
  });

/** The step job's handler, called with a context of the job's event `outboxId`, committing plainly. */
async function callHandler(outboxId: string): Promise<JobResult> {
  const def = jobByName(WORKFLOWS_STEP_JOB);
  if (!def) throw new Error('workflows.step is not registered');
  const [event] = await asOwner((tx) =>
    tx.query('select id::text as id, topic, payload, created_at from tenant.outbox where id = $1', [
      outboxId,
    ]),
  );
  if (!event) throw new Error('no such event');
  const ctx: JobContext = {
    job: def.name,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: 'job:steps-test' },
    event: {
      id: String(event.id),
      topic: String(event.topic),
      payload: event.payload as JsonObject,
      createdAt: new Date(event.created_at as string),
    },
    idempotencyKey: `${def.name}:${String(event.id)}`,
    commit: (change) => commitChange(ws.db, change),
  };
  return def.handler(ctx);
}

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return String((error as ValidationError).issues[0]?.code);
  }
  throw new Error('expected a ValidationError');
};

describe('workflows.step', () => {
  it('a done step queues the next one with a fresh command id and its job, and the last one ends the run', async () => {
    behaviours.set(S.one as string, async () => ({
      kind: 'done',
      output: { n: 1 },
      vars: { first: { id: 'a' } },
    }));
    behaviours.set(S.two as string, async (ctx) => {
      // The vars of the step before are the run's now.
      expect(ctx.run.vars).toEqual({ first: { id: 'a' } });
      return { kind: 'done', vars: { second: 2 } };
    });
    const usageBefore = await asOwner((tx) => dayUsage(tx));
    const runId = await start(W.chain);
    const ran = await runJobs();
    expect(stepJobs(ran)).toEqual(['done', 'done']);
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({
      status: 'done',
      steps_done: 2,
      vars: { first: { id: 'a' }, second: 2 },
      error_code: null,
    });
    expect(run.finished_at).not.toBeNull();
    expect(steps.map((s) => [s.seq, s.step_id, s.status])).toEqual([
      [1, S.one, 'done'],
      [2, S.two, 'done'],
    ]);
    expect(steps[0]?.output).toEqual({ n: 1 });
    expect(steps[0]?.started_at).not.toBeNull();
    expect(steps[0]?.finished_at).not.toBeNull();
    expect(steps[1]?.command_id).not.toBe(steps[0]?.command_id);
    // The second step run was queued in the first one's commit, with its job.
    expect(steps[1]?.outbox_id).not.toBeNull();
    const [job] = await asOwner((tx) =>
      tx.query('select topic, payload, xmin::text as tx from tenant.outbox where id = $1', [
        steps[1]?.outbox_id,
      ]),
    );
    expect(job).toMatchObject({
      topic: `job.${WORKFLOWS_STEP_JOB}`,
      payload: { runId, stepRunId: steps[1]?.id },
    });
    expect((await asOwner((tx) => dayUsage(tx))).steps - usageBefore.steps).toBe(2);
    expect(await auditCount('workflow.step.finish', runId)).toBe(2);
  }, 30_000);

  it('a condition takes its branch from a formula on the trigger record, read as the principal', async () => {
    const answers: unknown[] = [];
    behaviours.set(S.cond as string, async (ctx) => {
      const step = ctx.step as { when: { formula: string } };
      const value = await ctx.evaluate(step.when.formula, 'condition');
      answers.push(value);
      return { kind: 'done', branch: value === true ? 'then' : 'else' };
    });
    const big = await start(W.branch, bigDeal);
    const small = await start(W.branch, smallDeal);
    await runJobs();
    expect(answers.sort()).toEqual([false, true]);
    const ranSteps = async (runId: string) => (await state(runId)).steps.map((s) => s.step_id);
    expect(await ranSteps(big)).toEqual([S.cond, S.then]);
    expect(await ranSteps(small)).toEqual([S.cond, S.else]);
    expect((await state(big)).run.status).toBe('done');
  }, 30_000);

  it('a template is drawn with the values the principal reads; plans are kept, at most 1,000', async () => {
    let drawn = '';
    behaviours.set(S.single as string, async (ctx) => {
      drawn = await renderTemplate(ctx, {
        en: 'Deal {{ name }}: big {{ name = "Big deal" }}, {{ 2 * 21 }} {{"{{"}}',
      });
      return { kind: 'done' };
    });
    const runId = await start(W.single, bigDeal);
    await runJobs();
    expect((await state(runId)).run.status).toBe('done');
    expect(drawn).toBe('Deal Big deal: big Yes, 42 {{');
    expect(planCacheSize()).toBeGreaterThan(0);
    expect(planCacheSize()).toBeLessThanOrEqual(PLAN_CACHE_MAX);
  }, 30_000);

  it('a wait in the past continues at once; one in the future waits with its job queued for that time', async () => {
    behaviours.set(S.wait as string, async () => ({
      kind: 'wait',
      until: new Date(Date.now() - 60_000),
    }));
    const past = await start(W.wait);
    expect(stepJobs(await runJobs())).toEqual(['done', 'done', 'done']);
    const done = await state(past);
    expect(done.run.status).toBe('done');
    expect(done.steps.map((s) => [s.step_id, s.status])).toEqual([
      [S.wait, 'done'],
      [S.afterWait, 'done'],
    ]);
    expect(done.steps[0]?.wake_at).not.toBeNull();
    // The runner ran once: the wake-up finishes the wait without it.
    expect(callsOf(S.wait as string).filter((c) => c.stepRunId === done.steps[0]?.id)).toHaveLength(
      1,
    );

    const until = new Date(Date.now() + 3_600_000);
    behaviours.set(S.wait as string, async () => ({ kind: 'wait', until }));
    const future = await start(W.wait);
    await runJobs();
    const waiting = await state(future);
    expect(waiting.run.status).toBe('waiting');
    expect(waiting.steps).toHaveLength(1);
    const step = waiting.steps[0] as Row;
    expect(step.status).toBe('waiting');
    expect(new Date(step.wake_at as string).getTime()).toBe(until.getTime());
    const [job] = await asOwner((tx) =>
      tx.query('select available_at, processed_at from tenant.outbox where id = $1', [
        step.outbox_id,
      ]),
    );
    expect(new Date(job?.available_at as string).getTime()).toBe(until.getTime());
    expect(job?.processed_at).toBeNull();
    // Cancelled: the run and the step run end, the wake-up job is taken back.
    await cancelRun(
      ws.db,
      { userId: ws.members.admin.userId, staffId: null, requestId: 't' },
      future,
    );
    const cancelled = await state(future);
    expect(cancelled.run.status).toBe('cancelled');
    expect(cancelled.run.finished_at).not.toBeNull();
    expect(cancelled.steps[0]?.status).toBe('cancelled');
    const [taken] = await asOwner((tx) =>
      tx.query('select processed_at from tenant.outbox where id = $1', [step.outbox_id]),
    );
    expect(taken?.processed_at).not.toBeNull();
    expect(await auditCount('workflow.run.cancel', future)).toBe(1);
  }, 30_000);

  it('inCommit runs inside the step commit; a hold waits, and cancelRun ends its approval', async () => {
    const xid = async (tx: TenantWriteTx) => {
      const [row] = await tx.query<{ x: string }>('select pg_current_xact_id()::xid::text as x');
      return row?.x as string;
    };
    let approvalId = '';
    behaviours.set(S.hold as string, async (ctx) => ({
      kind: 'hold',
      async inCommit(tx) {
        approvalId = newId();
        await tx.query(
          `insert into tenant.workflow_approvals
             (tenant_id, id, run_id, step_run_id, workflow_id, title, mode)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::jsonb, 'any')`,
          [tx.tenantId, approvalId, ctx.run.id, ctx.stepRun.id, ctx.run.workflowId, '{"en":"A"}'],
        );
        return { approvalId, tx: await xid(tx) };
      },
    }));
    const held = await start(W.hold);
    await runJobs();
    const waiting = await state(held);
    expect(waiting.run.status).toBe('waiting');
    expect(waiting.steps).toHaveLength(1);
    const step = waiting.steps[0] as Row;
    expect(step.status).toBe('waiting');
    expect(step.wake_at).toBeNull();
    const output = step.output as { approvalId: string; tx: string };
    expect(output.approvalId).toBe(approvalId);
    // One transaction: the step run, the run and what inCommit wrote.
    expect(output.tx).toBe(step.tx);
    expect(output.tx).toBe(waiting.run.tx);
    // A second run of the job of a held step does nothing.
    expect(await callHandler(step.outbox_id as string)).toBeUndefined();
    expect((await state(held)).steps[0]?.status).toBe('waiting');

    await cancelRun(
      ws.db,
      { userId: ws.members.admin.userId, staffId: null, requestId: 't' },
      held,
    );
    const [approval] = await asOwner((tx) =>
      tx.query('select state from tenant.workflow_approvals where id = $1', [approvalId]),
    );
    expect(approval?.state).toBe('cancelled');
    expect((await state(held)).steps[0]?.status).toBe('cancelled');
    // A run that is over cannot be cancelled again.
    expect(
      await codeOf(cancelRun(ws.db, { userId: null, staffId: null, requestId: 't' }, held)),
    ).toBe('not_open');

    // A done step's inCommit shares the commit too, and its answer is merged into the output.
    behaviours.set(S.single as string, async () => ({
      kind: 'done',
      output: { mine: true },
      inCommit: async (tx) => ({ tx: await xid(tx) }),
    }));
    const single = await start(W.single);
    await runJobs();
    const finished = await state(single);
    expect(finished.steps[0]?.output).toEqual({ mine: true, tx: finished.steps[0]?.tx });
    expect(finished.run.tx).toBe(finished.steps[0]?.tx);
  }, 30_000);

  it('a fail outcome fails the step and the run with its code; retryRun queues the step again with a new command id', async () => {
    behaviours.set(S.single as string, async () => ({
      kind: 'fail',
      code: 'forbidden',
      detail: 'no right to write',
    }));
    const runId = await start(W.single);
    await runJobs();
    const failed = await state(runId);
    expect(failed.run).toMatchObject({
      status: 'failed',
      error_code: 'forbidden',
      error_step_id: S.single,
      steps_done: 0,
    });
    expect(failed.run.finished_at).not.toBeNull();
    expect(failed.steps[0]).toMatchObject({
      status: 'failed',
      error_code: 'forbidden',
      error_detail: 'no right to write',
    });

    const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 't' };
    behaviours.set(S.single as string, async () => ({ kind: 'done' }));
    await retryRun(ws.db, actor, runId);
    const retried = await state(runId);
    expect(retried.run).toMatchObject({ status: 'running', error_code: null, error_step_id: null });
    expect(retried.run.finished_at).toBeNull();
    expect(retried.steps.map((s) => [s.seq, s.step_id, s.status])).toEqual([
      [1, S.single, 'failed'],
      [2, S.single, 'queued'],
    ]);
    expect(retried.steps[1]?.command_id).not.toBe(retried.steps[0]?.command_id);
    expect(retried.steps[1]?.outbox_id).not.toBeNull();
    expect(await auditCount('workflow.run.retry', runId)).toBe(1);
    // Only a failed run: a running one and a done one are `not_failed`.
    expect(await codeOf(retryRun(ws.db, actor, runId))).toBe('not_failed');
    await runJobs();
    expect((await state(runId)).run.status).toBe('done');
    expect(await codeOf(retryRun(ws.db, actor, runId))).toBe('not_failed');
  }, 30_000);

  it('a thrown error is retried; on the last attempt the step and the run fail retries_exhausted, the detail its code only', async () => {
    behaviours.set(S.single as string, async () => {
      throw Object.assign(new Error('Big deal 12345 could not be read'), { code: 'E_TEST' });
    });
    const runId = await start(W.single);
    const ran = await runJobs();
    expect(stepJobs(ran)).toEqual(['failed', 'failed', 'failed', 'failed', 'done']);
    expect(
      callsOf(S.single as string)
        .slice(-5)
        .map((c) => c.attempt),
    ).toEqual([1, 2, 3, 4, 5]);
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'failed', error_code: 'retries_exhausted' });
    expect(steps[0]).toMatchObject({
      status: 'failed',
      error_code: 'retries_exhausted',
      error_detail: 'E_TEST',
    });
  }, 30_000);

  it('a repeated job of a finished step run does nothing', async () => {
    const runId = await start(W.single);
    await runJobs();
    const before = await state(runId);
    expect(before.run.status).toBe('done');
    const runs = calls.length;
    const stepRun = before.steps[0] as Row;
    // The same job again, as a second delivery would bring it.
    await commitChange(ws.db, {
      actor: { userId: null, staffId: null, requestId: 'steps-test' },
      action: 'test.requeue',
      object: { kind: 'test', id: runId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, WORKFLOWS_STEP_JOB, { runId, stepRunId: stepRun.id as string }),
      audit: () => ({}),
      events: () => [{ topic: 'test.requeue', payload: {} }],
    });
    expect(stepJobs(await runJobs())).toEqual(['done']);
    expect(calls.length).toBe(runs);
    expect(await state(runId)).toEqual(before);
    // So does the first job again.
    expect(await callHandler(stepRun.outbox_id as string)).toBeUndefined();
    expect(await state(runId)).toEqual(before);
  }, 30_000);

  it(`a run that did ${STEP_LIMIT} steps fails step_limit without running the step`, async () => {
    const runId = await start(W.single);
    await asOwner((tx) =>
      tx.query('update tenant.workflow_runs set steps_done = $2 where id = $1', [
        runId,
        STEP_LIMIT,
      ]),
    );
    const runs = calls.length;
    await runJobs();
    expect(calls.length).toBe(runs);
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({
      status: 'failed',
      error_code: 'step_limit',
      steps_done: STEP_LIMIT,
    });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'step_limit' });
  }, 30_000);

  it('a tenant that cannot write pauses the run of a writing step for an hour; it continues once it can', async () => {
    const runId = await start(W.chain);
    setStepRuntime(readOnly());
    const runs = calls.length;
    expect(stepJobs(await runJobs())).toEqual(['again']);
    expect(calls.length).toBe(runs);
    const paused = await state(runId);
    expect(paused.run.status).toBe('paused');
    expect(paused.steps.map((s) => s.status)).toEqual(['queued']);
    expect(await auditCount('workflow.run.pause', runId)).toBe(1);
    // The job's answer, still read-only: back in an hour, nothing more written.
    const outboxId = paused.steps[0]?.outbox_id as string;
    expect(await callHandler(outboxId)).toEqual({ again: { afterSeconds: PAUSE_SECONDS } });
    expect(PAUSE_SECONDS).toBe(3600);
    expect(await auditCount('workflow.run.pause', runId)).toBe(1);
    // The tenant can write again: the step runs and the run goes on as `running`.
    setStepRuntime(runtimeReader());
    expect(await callHandler(outboxId)).toBeUndefined();
    const going = await state(runId);
    expect(going.run.status).toBe('running');
    expect(going.steps.map((s) => [s.step_id, s.status])).toEqual([
      [S.one, 'done'],
      [S.two, 'queued'],
    ]);
    await runJobs();
    expect((await state(runId)).run.status).toBe('done');
  }, 30_000);

  it('a read-only tenant whose billing policy took the workflow features waits; it is not failed feature_off', async () => {
    // In `restricted` a policy's `readonly_features` removes features from the state the job
    // reads: that is a pause until the company pays, not the company's own switch.
    const runId = await start(W.chain);
    setStepRuntime(
      patched((s) => ({
        billing: { ...s.billing, stage: 'restricted' } as TenantState['billing'],
        features: s.features.filter((key) => !key.startsWith('workflows.')),
      })),
    );
    const runs = calls.length;
    expect(stepJobs(await runJobs())).toEqual(['again']);
    expect(calls.length).toBe(runs);
    const waiting = await state(runId);
    expect(waiting.run.status).toBe('paused');
    expect(waiting.run.error_code).toBeNull();
    expect(waiting.steps.map((s) => s.status)).toEqual(['queued']);
    // Paid: the features are back and the run goes on to its end.
    setStepRuntime(runtimeReader());
    expect(await callHandler(waiting.steps[0]?.outbox_id as string)).toBeUndefined();
    await runJobs();
    expect((await state(runId)).run.status).toBe('done');
  }, 30_000);

  it('a sending step whose run waited more than 24 hours for the account does not send: the run fails account_waited for a person', async () => {
    const runId = await start(W.chain);
    setStepRuntime(readOnly());
    expect(stepJobs(await runJobs())).toEqual(['again']);
    const paused = await state(runId);
    expect(paused.run.status).toBe('paused');
    // The account stayed read-only for 25 hours, then the company paid.
    await asOwner((tx) =>
      tx.query(
        `update tenant.workflow_runs set updated_at = now() - interval '25 hours' where id = $1`,
        [runId],
      ),
    );
    setStepRuntime(runtimeReader());
    const runs = calls.length;
    expect(await callHandler(paused.steps[0]?.outbox_id as string)).toBeUndefined();
    // The step did not run: nothing was sent.
    expect(calls.length).toBe(runs);
    const after = await state(runId);
    expect(after.run).toMatchObject({ status: 'failed', error_code: 'account_waited' });
    expect(after.steps.map((s) => [s.status, s.error_code])).toEqual([
      ['failed', 'account_waited'],
    ]);
  }, 30_000);

  it('a run paused more than 24 hours at a step that only writes goes on, and stops before the sending step after it; a retry by a person sends', async () => {
    const runId = await start(W.tell);
    setStepRuntime(readOnly());
    expect(stepJobs(await runJobs())).toEqual(['again']);
    const paused = await state(runId);
    expect(paused.run.status).toBe('paused');
    await asOwner((tx) =>
      tx.query(
        `update tenant.workflow_runs set updated_at = now() - interval '25 hours' where id = $1`,
        [runId],
      ),
    );
    setStepRuntime(runtimeReader());
    // The first attempt after the payment writes nothing: the run still remembers its wait.
    behaviours.set(S.write as string, async () => {
      throw new Error('away for a moment');
    });
    const outboxId = paused.steps[0]?.outbox_id as string;
    await expect(callHandler(outboxId)).rejects.toThrow('away for a moment');
    behaviours.delete(S.write as string);
    expect(await callHandler(outboxId)).toBeUndefined();
    await runJobs();
    expect(callsOf(S.write as string)).toHaveLength(2);
    expect(callsOf(S.told as string)).toHaveLength(0);
    const stopped = await state(runId);
    expect(stopped.run).toMatchObject({
      status: 'failed',
      error_code: 'account_waited',
      error_step_id: S.told,
    });
    expect(stopped.steps.map((s) => [s.step_id, s.status, s.error_code])).toEqual([
      [S.write, 'done', null],
      [S.told, 'failed', 'account_waited'],
    ]);
    // A person decides: this step and the ones after it send.
    await retryRun(ws.db, { userId: null, staffId: null, requestId: 'steps-retry' }, runId);
    await runJobs();
    expect((await state(runId)).run).toMatchObject({ status: 'done', error_code: null });
    expect(callsOf(S.told as string)).toHaveLength(1);
    expect(callsOf(S.toldAgain as string)).toHaveLength(1);
  }, 30_000);

  it('a run paused less than 24 hours at a step that only writes sends what comes after it', async () => {
    const runId = await start(W.tell);
    setStepRuntime(readOnly());
    await runJobs();
    const paused = await state(runId);
    await asOwner((tx) =>
      tx.query(
        `update tenant.workflow_runs set updated_at = now() - interval '23 hours' where id = $1`,
        [runId],
      ),
    );
    setStepRuntime(runtimeReader());
    await callHandler(paused.steps[0]?.outbox_id as string);
    await runJobs();
    expect((await state(runId)).run).toMatchObject({ status: 'done', error_code: null });
  }, 30_000);

  it.each(['notify', 'email', 'callConnector'])(
    'after more than 24 hours for the account a step of type %s does not send',
    async (type) => {
      const feature = stepTypes().find((d) => d.type === type)?.feature as string;
      const withFeature = (s: TenantState) => ({ features: [...s.features, feature] });
      setTestStepRunner(type, testRunner);
      const runId = await start(W.sends);
      // The step's type as the run reads it: only its runner would look at the other members.
      const setType = (to: string) =>
        asOwner((tx) =>
          tx.query(
            `update tenant.workflow_definitions
              set body = jsonb_set(body, '{steps,0,type}', to_jsonb($2::text))
            where workflow_id = $1`,
            [W.sends, to],
          ),
        );
      await setType(type);
      try {
        setStepRuntime(readOnly());
        expect(stepJobs(await runJobs())).toEqual(['again']);
        const outboxId = (await state(runId)).steps[0]?.outbox_id as string;
        await asOwner((tx) =>
          tx.query(
            `update tenant.workflow_runs set updated_at = now() - interval '25 hours' where id = $1`,
            [runId],
          ),
        );
        setStepRuntime(patched(withFeature));
        const runs = calls.length;
        expect(await callHandler(outboxId)).toBeUndefined();
        expect(calls.length).toBe(runs);
        expect((await state(runId)).run).toMatchObject({
          status: 'failed',
          error_code: 'account_waited',
        });
      } finally {
        await setType('notify');
      }
    },
    30_000,
  );

  it('a step that writes nothing waits too while a read-only tenant lacks its feature; it is not failed feature_off', async () => {
    const runId = await start(W.branch);
    setStepRuntime(
      patched((s) => ({
        billing: { ...s.billing, stage: 'restricted' } as TenantState['billing'],
        features: s.features.filter((key) => !key.startsWith('workflows.')),
      })),
    );
    const runs = calls.length;
    expect(stepJobs(await runJobs())).toEqual(['again']);
    expect(calls.length).toBe(runs);
    const waiting = await state(runId);
    expect(waiting.run).toMatchObject({ status: 'paused', error_code: null });
    expect(waiting.steps.map((s) => [s.step_id, s.status])).toEqual([[S.cond, 'queued']]);
    setStepRuntime(runtimeReader());
    behaviours.set(S.cond as string, async () => ({ kind: 'done', branch: 'then' }));
    expect(await callHandler(waiting.steps[0]?.outbox_id as string)).toBeUndefined();
    await runJobs();
    expect((await state(runId)).run.status).toBe('done');
  }, 30_000);

  it('a formula naming a field removed since the run started fails definition_stale', async () => {
    behaviours.set(S.stale as string, async (ctx) => {
      const step = ctx.step as { when: { formula: string } };
      await ctx.evaluate(step.when.formula, 'condition');
      return { kind: 'done', branch: 'then' };
    });
    const runId = await start(W.stale);
    // The run's body (its definition by hash) names a field the schema no longer has.
    await asOwner((tx) =>
      tx.query(
        `update tenant.workflow_definitions
            set body = jsonb_set(body, '{steps,0,when,formula}', '"x_removed_field = 1"')
          where workflow_id = $1`,
        [W.stale],
      ),
    );
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({
      status: 'failed',
      error_code: 'definition_stale',
      error_step_id: S.stale,
    });
    expect(steps.map((s) => s.status)).toEqual(['failed']);
  }, 30_000);

  it('a field removed from the schema by a published version since the run started fails definition_stale', async () => {
    behaviours.set(S.removed as string, async (ctx) => {
      const step = ctx.step as { when: { formula: string } };
      const value = await ctx.evaluate(step.when.formula, 'condition');
      return { kind: 'done', branch: value === true ? 'then' : 'else' };
    });
    // While the field exists the formula plans (and its plan is kept) and the run goes on.
    const before = await start(W.removed);
    await runJobs();
    expect((await state(before)).run).toMatchObject({ status: 'done', error_code: null });
    const runId = await start(W.removed);
    // A new version without the field (and without the workflow naming it): the run started
    // already, so it keeps its body, and its formula no longer plans against the schema now.
    const published = await getPublished(ws.db);
    if (!published) throw new Error('no published version');
    const doc = published.doc as { schemaVersion: number; objects: { id: string }[] };
    await commitVersion(
      ws.db,
      { userId: null, staffId: null, requestId: 'wf-steps-remove-field' },
      {
        source: 'upgrade',
        expectedVersion: published.version,
        pins: published.pins,
        doc: { ...doc, objects: doc.objects.filter((o) => o.id !== FLAG && o.id !== W.removed) },
      },
    );
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({
      status: 'failed',
      error_code: 'definition_stale',
      error_step_id: S.removed,
    });
    expect(steps.map((s) => s.status)).toEqual(['failed']);
  }, 30_000);

  it('workflows.core switched off fails feature_off: the job runs, its feature is core', async () => {
    const runId = await start(W.single);
    await overrideFeatures(ws.tenantId, { 'workflows.core': false });
    try {
      setStepRuntime(runtimeReader());
      const runs = calls.length;
      expect(stepJobs(await runJobs())).toEqual(['done']);
      expect(calls.length).toBe(runs);
      expect(jobByName(WORKFLOWS_STEP_JOB)?.feature).toBe('core');
      expect((await state(runId)).run).toMatchObject({
        status: 'failed',
        error_code: 'feature_off',
      });
    } finally {
      await overrideFeatures(ws.tenantId, FEATURES_ON);
    }
  }, 30_000);

  it('a member removed since the run started fails principal_gone', async () => {
    const runId = await start(W.single, bigDeal, ws.mover.userId);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        ws.mover.userId,
      ]),
    );
    const runs = calls.length;
    await runJobs();
    expect(calls.length).toBe(runs);
    expect((await state(runId)).run).toMatchObject({
      status: 'failed',
      error_code: 'principal_gone',
    });
  }, 30_000);

  it('every code a run fails with is listed', () => {
    for (const code of [
      'principal_gone',
      'role_gone',
      'definition_stale',
      'feature_off',
      'step_limit',
      'retries_exhausted',
      'forbidden',
      'not_found',
      'invalid_formula',
    ]) {
      expect(RUN_ERROR_CODES).toContain(code);
    }
  });
});
