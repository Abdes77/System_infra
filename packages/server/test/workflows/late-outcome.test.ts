// What a step brings home too late (docs/design/part-08.md 2.30, 2.32): a run that was cancelled
// while its step was at work stays cancelled, and a job delivered twice moves its run once. The
// step run and the run are read again under a lock (`lockOpen` of ../../src/workflows/advance.ts).
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, type JobContext, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { cancelRun, startRun, WORKFLOWS_STEP_JOB } from '../../src/workflows/runs.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const [S1, S2, W] = [newId(), newId(), newId()];
const TWO_STEPS = {
  id: W,
  kind: 'workflow',
  key: 'x_wf_late',
  rev: 1,
  body: {
    name: { en: 'Two steps' },
    enabled: true,
    start: S1,
    trigger: { kind: 'button' },
    runAs: { kind: 'role', roleId: ROLE_IDS.sales },
    steps: [
      // biome-ignore lint/suspicious/noThenProperty: `then` is the name of the step's branch (WORKFLOWS.md).
      { id: S1, type: 'condition', when: { formula: '1 = 1' }, then: S2 },
      { id: S2, type: 'condition', when: { formula: '1 = 1' } },
    ],
  },
} as ConfigObject;

let ws: Workspace;

function asOwner<T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [TWO_STEPS]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
}, 120_000);

afterEach(() => clearTestStepRunners());

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

async function start(): Promise<string> {
  const started = await startRun(
    ws.db,
    null,
    {
      workflowId: W,
      trigger: { kind: 'button', commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
  return started.runId;
}
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
const seen = (runId: string) =>
  asOwner(async (tx) => {
    const [run] = await tx.query(
      'select status, steps_done from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [tx.tenantId, runId],
    );
    const steps = await tx.query(
      `select step_id::text as step_id, status from tenant.workflow_step_runs
        where tenant_id = $1 and run_id = $2 order by seq`,
      [tx.tenantId, runId],
    );
    return { run, steps };
  });

describe('an outcome that comes too late', () => {
  it('of a run cancelled meanwhile is not recorded, and no next step is queued', async () => {
    let ran = 0;
    setTestStepRunner('condition', async (ctx) => {
      ran++;
      const admin = { userId: ws.members.admin.userId, staffId: null, requestId: 'late-test' };
      await cancelRun(ws.db, admin, ctx.run.id);
      return { kind: 'done', branch: 'then', output: { branch: 'then' } };
    });
    const runId = await start();
    await runJobs();
    expect(ran).toBe(1);
    expect(await seen(runId)).toEqual({
      run: { status: 'cancelled', steps_done: 0 },
      steps: [{ step_id: S1, status: 'cancelled' }],
    });
  }, 60_000);

  it('of a job delivered twice at once moves the run once', async () => {
    const runId = await start();
    const [event] = await asOwner((tx) =>
      tx.query(
        `select o.id::text as id, o.topic, o.payload, o.created_at from tenant.outbox o
           join tenant.workflow_step_runs s on s.tenant_id = $1 and s.outbox_id = o.id
          where s.run_id = $2`,
        [tx.tenantId, runId],
      ),
    );
    if (!event) throw new Error('no such event');
    // Both have read the open step run before either of them ends it.
    let arrived = 0;
    let open = () => {};
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    setTestStepRunner('condition', async () => {
      if (++arrived === 2) open();
      await both;
      return { kind: 'done', branch: 'then', output: { branch: 'then' } };
    });
    const def = jobByName(WORKFLOWS_STEP_JOB);
    if (!def) throw new Error('workflows.step is not registered');
    const ctx: JobContext = {
      job: def.name,
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: 'job:late-test' },
      event: {
        id: String(event.id),
        topic: String(event.topic),
        payload: event.payload as JsonObject,
        createdAt: new Date(event.created_at as string),
      },
      idempotencyKey: `${def.name}:${String(event.id)}`,
      commit: (change) => commitChange(ws.db, change),
    };
    await Promise.all([def.handler(ctx), def.handler(ctx)]);
    expect(await seen(runId)).toEqual({
      run: { status: 'running', steps_done: 1 },
      steps: [
        { step_id: S1, status: 'done' },
        { step_id: S2, status: 'queued' },
      ],
    });
  }, 60_000);
});
