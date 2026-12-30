// T08E merge-check L1, finding F-26 (independent review of T08ES15): the per-tenant limits of workflows hold
// exactly under concurrency. Before, `startRun` (runs a month), the `callConnector` step (calls a
// month) and the `email` step (emails a day) read the usage without a lock and counted it in a later
// commit, so jobs running at the same time could all see room for one more and all go. Now each
// locks today's usage row before it checks (`lockUsage`), and the steps count what they will use in
// the commit that checks (`reserveUsage`), giving back what they did not use when the step ends
// (`settleUsage`). Here many starts and many step jobs run at once against a limit with room for two
// (three runs): exactly that many go, the others are refused, and the usage counts what went.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { WORKFLOWS_STEP_JOB } from '../../src/jobs/workflows-step.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { type RuntimeReader, runtimeReader } from '../../src/middleware/tenant-state.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { dayUsage, monthUsage } from '../../src/workflows/usage.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-wf-limits-'));

/** The calls the connector step made (the connector call is replaced: no outside system here). */
const made: string[] = [];
vi.mock('../../src/connectors/call.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/connectors/call.ts')>();
  return {
    ...actual,
    callConnector: async (_db: unknown, _actor: unknown, c: { stepRunId?: string }) => {
      // Long enough for every concurrent job to be between its check and its commit.
      await new Promise((resolve) => setTimeout(resolve, 100));
      made.push(String(c.stepRunId));
      return { ok: true, status: 200, output: {}, ms: 100 };
    },
  };
});

const BOT_ROLE = '0190f300-0000-7000-8000-00000000e701';
const W = { plain: newId(), email: newId(), call: newId() };
const S = { plain: newId(), email: newId(), call: newId() };
const ADDRESS = `limits-${newId()}@example.test`;
const button = (id: string, name: string, step: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'workflow',
    key: `x_wf_lim_${id.slice(-6)}`,
    rev: 1,
    body: {
      name: { en: name },
      enabled: true,
      start: step.id,
      trigger: { kind: 'button' },
      runAs: { kind: 'role', roleId: BOT_ROLE },
      steps: [step],
    },
  }) as ConfigObject;
const objects: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_lim_bot',
    rev: 1,
    body: { name: { en: 'Bot' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
  } as ConfigObject,
  button(W.plain, 'Plain', { id: S.plain, type: 'condition', when: { formula: '1 = 1' } }),
  button(W.email, 'Mail', {
    id: S.email,
    type: 'email',
    to: [{ formula: `"${ADDRESS}"` }],
    subject: { en: 'Hello' },
    body: { en: 'Hello' },
  }),
  button(W.call, 'Call', {
    id: S.call,
    type: 'callConnector',
    connectionId: newId(),
    operation: 'request',
    input: {},
  }),
];

/** How many run at once. */
const N = 8;
let ws: Workspace;

/** A reader of the tenant's state with `limits` laid over its limits. */
const limited = (limits: Record<string, number>): RuntimeReader => {
  const reader = runtimeReader();
  return {
    async get(id) {
      const state = await reader.get(id);
      return state ? ({ ...state, limits: { ...state.limits, ...limits } } as TenantState) : null;
    },
  };
};

function asOwner<T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}

const start = async (workflowId: string, runtime: RuntimeReader = runtimeReader()) =>
  startRun(
    ws.db,
    null,
    { workflowId, trigger: { kind: 'button', commandId: newId() }, startedBy: null, depth: 1 },
    { runtime },
  );

/** Starts `n` runs of `workflowId` one after another; the outbox ids of their first step jobs. */
async function startMany(workflowId: string, n: number): Promise<string[]> {
  const runIds: string[] = [];
  for (let i = 0; i < n; i++) {
    const result = await start(workflowId);
    if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
    runIds.push(result.runId);
  }
  return asOwner(async (tx) =>
    (
      await tx.query<{ outbox_id: string }>(
        `select outbox_id::text as outbox_id from tenant.workflow_step_runs
          where tenant_id = $1::uuid and run_id = any($2::uuid[])`,
        [tx.tenantId, runIds],
      )
    ).map((r) => r.outbox_id),
  );
}

/** Runs the step job of `outboxId` once, as a worker would. */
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
    actor: { userId: null, staffId: null, requestId: 'job:limits-concurrent-test' },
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

/** The status and error code of the step runs behind `outboxIds`, counted. */
const outcomes = (outboxIds: string[]) =>
  asOwner(async (tx) => {
    const rows = await tx.query<{ status: string; error_code: string | null }>(
      `select status, error_code from tenant.workflow_step_runs
        where tenant_id = $1::uuid and outbox_id = any($2::uuid[])`,
      [tx.tenantId, outboxIds],
    );
    const counted: Record<string, number> = {};
    for (const r of rows) {
      const key = r.error_code === null ? r.status : `${r.status}:${r.error_code}`;
      counted[key] = (counted[key] ?? 0) + 1;
    }
    return counted;
  });

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.connectors': true });
  resetJobs();
  registerServerJobs();
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

describe('L1 (F-26): concurrent starts and steps cannot pass the per-tenant limits', () => {
  it('runsPerMonth: of many starts at once with room for three, exactly three start', async () => {
    const before = await ws.db.read((tx) => monthUsage(tx));
    const runtime = limited({ 'workflows.runsPerMonth': before.runs + 3 });
    const results = await Promise.all(Array.from({ length: N }, () => start(W.plain, runtime)));
    const started = results.filter((r) => 'runId' in r);
    expect(started).toHaveLength(3);
    expect(results.filter((r) => 'skipped' in r && r.skipped === 'limit')).toHaveLength(N - 3);
    const after = await ws.db.read((tx) => monthUsage(tx));
    expect(after.runs).toBe(before.runs + 3);
    expect(after.skippedLimit).toBe(before.skippedLimit + N - 3);
  }, 120_000);

  it('runsPerMonth: starts inside callers’ transactions at once hold the limit as well', async () => {
    const before = await ws.db.read((tx) => monthUsage(tx));
    const runtime = limited({ 'workflows.runsPerMonth': before.runs + 2 });
    const results = await Promise.all(
      Array.from({ length: N }, () =>
        commitChange(ws.db, {
          actor: { userId: null, staffId: null, requestId: 'wf-limits-concurrent' },
          action: 'test.wf_limits',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) =>
            startRun(
              ws.db,
              tx,
              {
                workflowId: W.plain,
                trigger: { kind: 'button', commandId: newId() },
                startedBy: null,
                depth: 1,
              },
              { runtime },
            ),
          audit: () => ({}),
          events: () => [{ topic: 'test.wf_limits', payload: {} }],
        }),
      ),
    );
    expect(results.filter((r) => 'runId' in r)).toHaveLength(2);
    expect((await ws.db.read((tx) => monthUsage(tx))).runs).toBe(before.runs + 2);
  }, 120_000);

  it('emailsPerDay: of many email steps at once with room for two messages, exactly two send', async () => {
    const jobs = await startMany(W.email, N);
    const before = await ws.db.read((tx) => dayUsage(tx));
    const inboxBefore = (await readFakeInbox(ADDRESS)).length;
    setStepRuntime(limited({ 'workflows.emailsPerDay': before.emails + 2 }));
    try {
      await Promise.all(jobs.map((id) => callHandler(id)));
    } finally {
      setStepRuntime(null);
    }
    expect(await outcomes(jobs)).toEqual({ done: 2, 'failed:limit_emails': N - 2 });
    expect((await readFakeInbox(ADDRESS)).length).toBe(inboxBefore + 2);
    expect((await ws.db.read((tx) => dayUsage(tx))).emails).toBe(before.emails + 2);
  }, 120_000);

  it('callsPerMonth: of many connector steps at once with room for two calls, exactly two call', async () => {
    const jobs = await startMany(W.call, N);
    const before = await ws.db.read((tx) => monthUsage(tx));
    made.length = 0;
    setStepRuntime(limited({ 'workflows.callsPerMonth': before.calls + 2 }));
    try {
      await Promise.all(jobs.map((id) => callHandler(id)));
    } finally {
      setStepRuntime(null);
    }
    expect(await outcomes(jobs)).toEqual({ done: 2, 'failed:limit_calls': N - 2 });
    expect(made).toHaveLength(2);
    expect((await ws.db.read((tx) => monthUsage(tx))).calls).toBe(before.calls + 2);
  }, 120_000);
});
