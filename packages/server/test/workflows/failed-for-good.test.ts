// Review G (autobuild/reviews/chain-f/G-concurrency.md), findings G1 and G2: what a workflow job
// that failed for good OUTSIDE its handler leaves behind. The platform is away while the runner
// reads the tenant's runtime, so the handler never starts; on the last attempt the job's own
// `failed` (`@erp/jobs` `failed.ts`) closes it: a firing arms the schedule anew, a step ends its
// run `failed`, `retries_exhausted`. A job killed with no runner at all (only `failEvent` ran) is
// closed by the daily pass of `workflows.cleanup` (`closeLost`).
import type { ConfigObject } from '@erp/config';
import { failEvent, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { registeredSchedules, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const outage = vi.hoisted(() => ({ on: false }));
vi.mock('@erp/db', async (orig) => {
  const real = await orig<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...a: Parameters<typeof real.platformApi>) =>
      new Proxy(real.platformApi(...a), {
        get: (t, k) =>
          outage.on && k === 'tenant_runtime'
            ? async () => {
                throw Object.assign(new Error('platform down'), { code: 'ECONNREFUSED' });
              }
            : Reflect.get(t, k),
      }),
  };
});

import { registerServerJobs } from '../../src/jobs/index.ts';
import { closeLost, WORKFLOWS_CLEANUP_JOB } from '../../src/jobs/workflows-cleanup.ts';
import { failStepForGood } from '../../src/jobs/workflows-step.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { retryRun, startRun } from '../../src/workflows/runs.ts';
import { WORKFLOWS_FIRE_JOB } from '../../src/workflows/schedules.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const ROLE = newId();
const role = {
  id: ROLE,
  kind: 'role',
  key: 'x_ffg_bot',
  rev: 1,
  body: { name: { en: 'G' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
} as ConfigObject;
const S = { id: newId(), step: newId() };
const B = { id: newId(), step: newId() };
const wf = (w: { id: string; step: string }, key: string, trigger: unknown) =>
  ({
    id: w.id,
    kind: 'workflow',
    key,
    rev: 1,
    body: {
      name: { en: key },
      enabled: true,
      start: w.step,
      trigger,
      runAs: { kind: 'role', roleId: ROLE },
      steps: [{ id: w.step, type: 'condition', when: { formula: '1 = 1' } }],
    },
  }) as ConfigObject;

let ws: Workspace;
const actor = { userId: null, staffId: null, requestId: 'ffg' };
const own = <T>(fn: (tx: SqlRunner) => Promise<T>) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ query: (s, p) => c.query(s, p) } as SqlRunner);
    await c.query('commit');
    return out;
  });
const jobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
const fakeQueue = {
  databaseId: 'main',
  send: async () => newId(),
  complete: async () => true,
  fail: async () => true,
} as never;
/** The last attempt of `job` for the event `ref` (null: a schedule's run), as the worker runs it. */
const last = (job: string, ref: string | null) =>
  runJob(
    {
      id: newId(),
      queue: 'automation',
      data: { v: 1, job, tenantId: ws.tenantId, ref, n: 0 },
      attempt: 5,
      lastAttempt: true,
      createdOn: new Date(),
    } as never,
    { queue: fakeQueue, role: 'client' },
  );
const sched = async () => {
  const [row] = await own((tx) =>
    tx.query<{ outbox_id: string; attempts: number; processed_at: Date | null }>(
      `select s.outbox_id::text as outbox_id, o.attempts, o.processed_at
         from tenant.workflow_schedules s
         join tenant.outbox o on o.tenant_id = s.tenant_id and o.id = s.outbox_id
        where s.tenant_id = $1 and s.workflow_id = $2`,
      [ws.tenantId, S.id],
    ),
  );
  if (!row) throw new Error('no schedule row');
  return row;
};
const runOf = async (runId: string) => {
  const [row] = await own((tx) =>
    tx.query<{ status: string; error_code: string | null; step: string; outbox_id: string }>(
      `select r.status, r.error_code, s.status as step, s.outbox_id::text as outbox_id
         from tenant.workflow_runs r
         join tenant.workflow_step_runs s on s.tenant_id = r.tenant_id and s.run_id = r.id
        where r.tenant_id = $1 and r.id = $2 order by s.id limit 1`,
      [ws.tenantId, runId],
    ),
  );
  if (!row) throw new Error('no run');
  return row;
};
const begin = async () => {
  const r = await startRun(
    ws.db,
    null,
    {
      workflowId: B.id,
      trigger: { kind: 'button', commandId: newId() },
      startedBy: null,
      depth: 1,
    } as never,
    { runtime: runtimeReader() },
  );
  if (!('runId' in r)) throw new Error(JSON.stringify(r));
  return { runId: r.runId, ref: (await runOf(r.runId)).outbox_id };
};

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace('standard', [
    role,
    wf(S, 'x_wf_ffg_sched', { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' }),
    wf(B, 'x_wf_ffg_btn', { kind: 'button' }),
  ]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.schedule': true });
  setStepRuntime(runtimeReader());
  await jobs();
}, 120_000);

afterAll(async () => {
  outage.on = false;
  setStepRuntime(null);
  await closeJobsHarness();
  resetJobs();
}, 30_000);

it('G1: a firing that failed for good before its handler arms the schedule anew', async () => {
  const before = await sched();
  expect(before.attempts).toBe(0);
  outage.on = true;
  expect(await last(WORKFLOWS_FIRE_JOB, before.outbox_id)).toBe('failed');
  outage.on = false;
  // The event failed for good, and the job's `failed` queued `workflows.arm`.
  const [failed] = await own((tx) =>
    tx.query<{ attempts: number }>(
      'select attempts from tenant.outbox where tenant_id = $1 and id = $2',
      [ws.tenantId, before.outbox_id],
    ),
  );
  expect(failed?.attempts).toBe(10);
  await jobs();
  const after = await sched();
  expect(after.outbox_id).not.toBe(before.outbox_id);
  expect(after).toMatchObject({ attempts: 0, processed_at: null });
}, 60_000);

it('G1: a schedule whose firing was killed with no runner is armed by the daily pass', async () => {
  const before = await sched();
  // What the consumer of `dead` does for an expired job when the job's `failed` could not run.
  await failEvent(ws.db, before.outbox_id);
  expect(await closeLost({ db: ws.db, actor })).toEqual({ steps: 0, armed: true });
  await jobs();
  const after = await sched();
  expect(after.outbox_id).not.toBe(before.outbox_id);
  expect(after).toMatchObject({ attempts: 0, processed_at: null });
  // Nothing lost: the pass writes nothing.
  expect(await closeLost({ db: ws.db, actor })).toEqual({ steps: 0, armed: false });
}, 60_000);

it('G2: a step whose last attempt failed before its handler ends the run failed, retries_exhausted', async () => {
  const r = await begin();
  outage.on = true;
  expect(await last('workflows.step', r.ref)).toBe('failed');
  outage.on = false;
  expect(await runOf(r.runId)).toMatchObject({
    status: 'failed',
    error_code: 'retries_exhausted',
    step: 'failed',
  });
  // A failed run can be retried: that was refused while it stood `running`.
  await retryRun(ws.db, actor, r.runId);
  await jobs();
  expect(
    (
      await own((tx) =>
        tx.query<{ status: string }>(
          'select status from tenant.workflow_runs where tenant_id = $1 and id = $2',
          [ws.tenantId, r.runId],
        ),
      )
    )[0]?.status,
  ).toBe('done');
}, 60_000);

it('G2: a step run whose job was killed with no runner is closed by the daily pass', async () => {
  const r = await begin();
  await failEvent(ws.db, r.ref);
  expect((await runOf(r.runId)).status).toBe('running');
  expect(await closeLost({ db: ws.db, actor })).toEqual({ steps: 1, armed: false });
  expect(await runOf(r.runId)).toMatchObject({
    status: 'failed',
    error_code: 'retries_exhausted',
    step: 'failed',
  });
  expect(await closeLost({ db: ws.db, actor })).toEqual({ steps: 0, armed: false });
}, 60_000);

it('G2: the daily pass leaves a run alone whose job waits or failed only for now, and the run goes on', async () => {
  const waiting = await begin();
  const retried = await begin();
  // Nine of ten: the event is tried again.
  await own((tx) =>
    tx.query('update tenant.outbox set attempts = 9 where tenant_id = $1 and id = $2', [
      ws.tenantId,
      retried.ref,
    ]),
  );
  expect(await closeLost({ db: ws.db, actor })).toEqual({ steps: 0, armed: false });
  for (const r of [waiting, retried]) {
    expect(await runOf(r.runId)).toMatchObject({ status: 'running', step: 'queued' });
  }
  await own((tx) =>
    tx.query('update tenant.outbox set attempts = 0 where tenant_id = $1 and id = $2', [
      ws.tenantId,
      retried.ref,
    ]),
  );
  await jobs();
  for (const r of [waiting, retried]) expect((await runOf(r.runId)).status).toBe('done');
}, 60_000);

it('G2: the end of an event the step run no longer waits for ends nothing', async () => {
  const r = await begin();
  const { id: stepRunId } = (
    await own((tx) =>
      tx.query<{ id: string }>(
        'select id::text as id from tenant.workflow_step_runs where tenant_id = $1 and run_id = $2',
        [ws.tenantId, r.runId],
      ),
    )
  )[0] as { id: string };
  // The job that is dead is an older one of the same step run (a wait that queued its wake-up).
  const ids = { runId: r.runId, stepRunId };
  expect(await failStepForGood(ws.db, { ...ids, outboxId: newId() }, 'expired')).toBe(false);
  expect(await runOf(r.runId)).toMatchObject({ status: 'running', step: 'queued' });
  expect(await failStepForGood(ws.db, { ...ids, outboxId: r.ref }, 'expired')).toBe(true);
  expect((await runOf(r.runId)).status).toBe('failed');
}, 60_000);

it('G2: the scheduled run of workflows.cleanup closes a lost step run', async () => {
  expect(registeredSchedules().find((s) => s.job.name === WORKFLOWS_CLEANUP_JOB)).toMatchObject({
    everySeconds: 86_400,
  });
  const r = await begin();
  await failEvent(ws.db, r.ref);
  expect(await last(WORKFLOWS_CLEANUP_JOB, null)).toBe('done');
  expect(await runOf(r.runId)).toMatchObject({
    status: 'failed',
    error_code: 'retries_exhausted',
    step: 'failed',
  });
}, 60_000);
