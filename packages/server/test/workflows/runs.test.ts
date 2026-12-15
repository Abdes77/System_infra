// Starting a workflow run (docs/design/part-08.md 2.32, 2.34, 2.40, 2.41, 4.5; step T08ES02).
// A started run writes, in one transaction, the run with its principal, depth, configuration
// version and trigger columns, the definition row of its body by hash (one row for two runs of
// the same body), `runs` + 1 of today's usage, the first step run (`queued`) and its job
// `workflows.step`, whose outbox id the step run keeps. Given a transaction, everything goes into
// it. Each of the seven refusals answers its literal and writes nothing but its skipped count:
// 'disabled', 'feature_off', 'limit', 'chain', 'read_only', 'no_user', 'duplicate'.

import { createHash } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { commitChange, type SqlRunner, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { canonicalJson } from '@erp/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import type { TenantState } from '../../src/middleware/context.ts';
import { type RuntimeReader, runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  type StartRunInput,
  type StartRunOptions,
  startRun,
  WORKFLOWS_STEP_JOB,
} from '../../src/workflows/runs.ts';
import { dayUsage, monthUsage, type UsageCounts } from '../../src/workflows/usage.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const SKIPPED = [
  'disabled',
  'feature_off',
  'limit',
  'chain',
  'read_only',
  'no_user',
  'duplicate',
] as const;

type Body = Record<string, unknown>;
const notify = (id: string) => ({
  id,
  type: 'notify',
  to: { roles: [ROLE_IDS.viewer] },
  title: { en: 'Something happened' },
});
const bodyOf = (name: string, extra: Body): Body => {
  const step = newId();
  return {
    name: { en: name },
    enabled: true,
    start: step,
    trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
    runAs: { kind: 'trigger' },
    steps: [notify(step)],
    ...extra,
  };
};
const byRole = { kind: 'role', roleId: ROLE_IDS.sales };

const W = {
  record: newId(),
  button: newId(),
  schedule: newId(),
  webhook: newId(),
  off: newId(),
  approval: newId(),
};
const approvalStep = newId();
const BODIES: Record<keyof typeof W, Body> = {
  record: bodyOf('On a new deal', {}),
  button: bodyOf('A button', { trigger: { kind: 'button', typeId: DEAL }, runAs: byRole }),
  schedule: bodyOf('Every hour', {
    trigger: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
    runAs: byRole,
  }),
  webhook: bodyOf('Incoming', {
    trigger: { kind: 'webhook', inputs: [{ name: 'amount', type: 'number' }] },
    runAs: byRole,
  }),
  off: bodyOf('Switched off', { enabled: false }),
  approval: {
    ...bodyOf('Needs approvals', {}),
    start: approvalStep,
    steps: [
      {
        id: approvalStep,
        type: 'approval',
        approvers: { roles: [ROLE_IDS.sales] },
        mode: 'any',
        title: { en: 'Approve {record}' },
      },
    ],
  },
};
const workflowObjects = (Object.keys(W) as (keyof typeof W)[]).map(
  (k) =>
    ({
      id: W[k],
      kind: 'workflow',
      key: `x_wf_${k}`,
      rev: 1,
      body: BODIES[k],
    }) as ConfigObject,
);

let ws: Workspace;
let starter: string;

beforeAll(async () => {
  ws = await crmWorkspace('standard', workflowObjects);
  // Everything but approvals: the approval workflow lacks a feature.
  await overrideFeatures(ws.tenantId, {
    'workflows.core': true,
    'workflows.schedule': true,
    'workflows.incoming': true,
    'workflows.approvals': false,
  });
  starter = ws.members.sales.userId;
}, 120_000);

/** A fresh reader each time: no cached state between tests. */
const fresh = (): StartRunOptions => ({ runtime: runtimeReader() });
/** A reader whose state is the tenant's with `patch` applied. */
const patched = (patch: (s: TenantState) => Partial<TenantState>): StartRunOptions => {
  const reader = runtimeReader();
  const runtime: RuntimeReader = {
    async get(id) {
      const state = await reader.get(id);
      return state ? { ...state, ...patch(state) } : null;
    },
  };
  return { runtime };
};

const recordTrigger = () => ({
  kind: 'record' as const,
  typeId: DEAL,
  recordId: newId(),
  version: 1,
  event: 'created',
  outboxId: newId(),
});
const startOf = (extra: Partial<StartRunInput> = {}): StartRunInput => ({
  workflowId: W.record,
  trigger: recordTrigger(),
  startedBy: starter,
  depth: 1,
  ...extra,
});

interface Snapshot {
  runs: number;
  definitions: number;
  stepRuns: number;
  jobs: number;
  starts: number;
  usage: UsageCounts;
}
/** What a start can write, for the whole tenant. */
const snapshot = (): Promise<Snapshot> =>
  ownerRead(async (tx) => {
    const count = async (sql: string, params: unknown[] = []) =>
      Number((await tx.query<{ n: string }>(sql, [tx.tenantId, ...params]))[0]?.n ?? 0);
    return {
      runs: await count('select count(*) as n from tenant.workflow_runs where tenant_id = $1'),
      definitions: await count(
        'select count(*) as n from tenant.workflow_definitions where tenant_id = $1',
      ),
      stepRuns: await count(
        'select count(*) as n from tenant.workflow_step_runs where tenant_id = $1',
      ),
      jobs: await count(
        'select count(*) as n from tenant.outbox where tenant_id = $1 and topic = $2',
        [`job.${WORKFLOWS_STEP_JOB}`],
      ),
      starts: await count(
        `select count(*) as n from tenant.audit_log where tenant_id = $1 and action = $2`,
        ['workflow.run.start'],
      ),
      usage: await dayUsage(tx),
    };
  });

const runRow = (runId: string) =>
  ownerRead(async (tx) => {
    const [run] = await tx.query(
      'select *, xmin::text as tx from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [tx.tenantId, runId],
    );
    const steps = await tx.query(
      'select *, xmin::text as tx from tenant.workflow_step_runs where tenant_id = $1 and run_id = $2',
      [tx.tenantId, runId],
    );
    return { run, steps };
  });

/** Reads as the owner role (the client role cannot read the audit log), in the tenant. */
const ownerRead = <T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      return await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    } finally {
      await c.query('rollback');
    }
  });

const hashOf = (body: Body) => createHash('sha256').update(canonicalJson(body)).digest('hex');

describe('startRun: a started run', () => {
  it('writes the run, its definition, the usage, the first step run and its job in one transaction', async () => {
    const before = await snapshot();
    const s = startOf();
    const result = await startRun(ws.db, null, s, fresh());
    if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
    const { run, steps } = await runRow(result.runId);
    const trigger = s.trigger as ReturnType<typeof recordTrigger>;
    expect(run).toMatchObject({
      workflow_id: W.record,
      def_hash: hashOf(BODIES.record),
      trigger_kind: 'record',
      trigger_key: `rec:${trigger.outboxId}`,
      type_id: DEAL,
      record_id: trigger.recordId,
      record_version: 1,
      event: 'created',
      started_by: starter,
      principal_kind: 'user',
      principal_user_id: starter,
      principal_role_id: null,
      depth: 1,
      status: 'running',
      input: null,
      steps_done: 0,
    });
    const published = await ws.db.read((tx) =>
      tx.query<{ v: number }>('select published_version as v from tenant.config_state'),
    );
    expect(run?.config_version).toBe(Number(published[0]?.v));
    expect(steps).toHaveLength(1);
    const step = steps[0] as Record<string, unknown>;
    expect(step).toMatchObject({
      seq: 1,
      step_id: BODIES.record.start,
      status: 'queued',
      email_state: 'none',
    });
    expect(step.command_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(step.command_id).not.toBe(step.id);
    const [job, definition, usage, audit] = await ownerRead(async (tx) => [
      (
        await tx.query(
          'select *, xmin::text as tx from tenant.outbox where tenant_id = $1 and id = $2',
          [tx.tenantId, step.outbox_id],
        )
      )[0],
      (
        await tx.query(
          'select *, xmin::text as tx from tenant.workflow_definitions where tenant_id = $1 and workflow_id = $2',
          [tx.tenantId, W.record],
        )
      )[0],
      (
        await tx.query(
          `select xmin::text as tx from tenant.workflow_usage
            where tenant_id = $1 and day = (now() at time zone 'utc')::date`,
          [tx.tenantId],
        )
      )[0],
      (
        await tx.query(
          `select *, xmin::text as tx from tenant.audit_log
            where tenant_id = $1 and action = 'workflow.run.start' and detail->>'runId' = $2`,
          [tx.tenantId, result.runId],
        )
      )[0],
    ]);
    expect(job).toMatchObject({
      topic: `job.${WORKFLOWS_STEP_JOB}`,
      payload: { runId: result.runId, stepRunId: step.id },
      processed_at: null,
    });
    expect(definition).toMatchObject({ hash: hashOf(BODIES.record), body: BODIES.record });
    expect(audit).toMatchObject({
      object_kind: 'workflow',
      object_id: W.record,
      actor_user_id: starter,
      detail: { workflowId: W.record, runId: result.runId, trigger: 'record' },
    });
    // One transaction: every row carries the id of the transaction that wrote it last.
    for (const row of [steps[0], job, definition, usage, audit]) expect(row?.tx).toBe(run?.tx);
    const after = await snapshot();
    expect(after).toEqual({
      runs: before.runs + 1,
      definitions: before.definitions + 1,
      stepRuns: before.stepRuns + 1,
      jobs: before.jobs + 1,
      starts: before.starts + 1,
      usage: { ...before.usage, runs: before.usage.runs + 1 },
    });
  });

  it('given a transaction, writes into it: its rollback leaves nothing, its commit everything', async () => {
    const actor = { userId: null, staffId: null, requestId: 'wf-runs-test' };
    const inChange = (fn: (tx: TenantWriteTx) => Promise<unknown>) =>
      commitChange(ws.db, {
        actor,
        action: 'test.wf_job',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: fn,
        audit: () => ({}),
        events: () => [{ topic: 'test.wf_job', payload: {} }],
      });
    const before = await snapshot();
    await expect(
      inChange(async (tx) => {
        const r = await startRun(ws.db, tx, startOf(), fresh());
        expect(r).toHaveProperty('runId');
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await snapshot()).toEqual(before);

    const s = startOf({
      workflowId: W.button,
      trigger: { kind: 'button', recordId: newId(), commandId: newId() },
    });
    const result = (await inChange((tx) => startRun(ws.db, tx, s, fresh()))) as { runId: string };
    const { run, steps } = await runRow(result.runId);
    expect(run).toMatchObject({
      trigger_kind: 'button',
      trigger_key: `btn:${(s.trigger as { commandId: string }).commandId}`,
      type_id: DEAL,
      record_id: (s.trigger as { recordId: string }).recordId,
      principal_kind: 'role',
      principal_role_id: ROLE_IDS.sales,
      principal_user_id: null,
      started_by: starter,
    });
    expect(steps).toHaveLength(1);
    const after = await snapshot();
    // No audit row of its own: the caller's change is the one recorded.
    expect(after.starts).toBe(before.starts);
    expect(after.runs).toBe(before.runs + 1);
    expect(after.jobs).toBe(before.jobs + 1);
    expect(after.usage.runs).toBe(before.usage.runs + 1);
  });

  it('a schedule and an incoming call: their trigger keys, the input, a role principal', async () => {
    const at = new Date('2026-12-10T09:05:00.000Z');
    const scheduled = await startRun(
      ws.db,
      null,
      startOf({ workflowId: W.schedule, trigger: { kind: 'schedule', at }, startedBy: null }),
      fresh(),
    );
    if (!('runId' in scheduled)) throw new Error(`skipped: ${scheduled.skipped}`);
    expect((await runRow(scheduled.runId)).run).toMatchObject({
      trigger_kind: 'schedule',
      trigger_key: 'sch:2026-12-10T09:05:00.000Z',
      principal_kind: 'role',
      principal_role_id: ROLE_IDS.sales,
      started_by: null,
      record_id: null,
    });
    const digest = 'a'.repeat(64);
    const hooked = await startRun(
      ws.db,
      null,
      startOf({
        workflowId: W.webhook,
        trigger: { kind: 'webhook', receiptDigest: digest, input: { amount: 12 } },
        startedBy: null,
        depth: 2,
      }),
      fresh(),
    );
    if (!('runId' in hooked)) throw new Error(`skipped: ${hooked.skipped}`);
    expect((await runRow(hooked.runId)).run).toMatchObject({
      trigger_kind: 'webhook',
      trigger_key: `hook:${digest}`,
      input: { amount: 12 },
      depth: 2,
    });
  });

  it('keeps one definition row for two runs of the same body', async () => {
    const count = () =>
      ws.db.read(async (tx) =>
        tx.query<{ hash: string }>(
          'select hash from tenant.workflow_definitions where tenant_id = $1 and workflow_id = $2',
          [tx.tenantId, W.button],
        ),
      );
    const first = await startRun(
      ws.db,
      null,
      startOf({ workflowId: W.button, trigger: { kind: 'button', commandId: newId() } }),
      fresh(),
    );
    const second = await startRun(
      ws.db,
      null,
      startOf({ workflowId: W.button, trigger: { kind: 'button', commandId: newId() } }),
      fresh(),
    );
    if (!('runId' in first) || !('runId' in second)) throw new Error('a run was skipped');
    expect(first.runId).not.toBe(second.runId);
    const [a, b] = await Promise.all([runRow(first.runId), runRow(second.runId)]);
    expect(a.run?.def_hash).toBe(b.run?.def_hash);
    expect(await count()).toEqual([{ hash: hashOf(BODIES.button) }]);
  });
});

describe('startRun: the seven refusals write nothing but their skipped count', () => {
  const refused = async (
    expected: (typeof SKIPPED)[number],
    s: StartRunInput,
    options: StartRunOptions = fresh(),
    counted: Partial<UsageCounts> = {},
  ) => {
    const before = await snapshot();
    expect(await startRun(ws.db, null, s, options)).toEqual({ skipped: expected });
    const after = await snapshot();
    const usage = { ...before.usage };
    for (const [k, v] of Object.entries(counted)) usage[k as keyof UsageCounts] += v as number;
    expect(after).toEqual({ ...before, usage });
  };

  it("'disabled': a workflow switched off, one not published, a trigger it does not have", async () => {
    await refused('disabled', startOf({ workflowId: W.off }));
    await refused('disabled', startOf({ workflowId: newId() }));
    await refused('disabled', startOf({ trigger: { kind: 'button', commandId: newId() } }));
  });

  it("'feature_off': a step type whose feature is off", async () => {
    await refused('feature_off', startOf({ workflowId: W.approval }));
    await refused(
      'feature_off',
      startOf(),
      patched((s) => ({ features: s.features.filter((f) => f !== 'workflows.core') })),
    );
  });

  it("'limit': the month's runs at the limit; skipped_limit rises", async () => {
    await startRun(ws.db, null, startOf(), fresh());
    const month = await ws.db.read((tx) => monthUsage(tx));
    expect(month.runs).toBeGreaterThan(0);
    const atLimit = patched((s) => ({
      limits: { ...s.limits, 'workflows.runsPerMonth': month.runs },
    }));
    await refused('limit', startOf(), atLimit, { skippedLimit: 1 });
    // One more allowed: it starts.
    const under = patched((s) => ({
      limits: { ...s.limits, 'workflows.runsPerMonth': month.runs + 1 },
    }));
    expect(await startRun(ws.db, null, startOf(), under)).toHaveProperty('runId');
  });

  it("'chain': deeper than five; skipped_chain rises", async () => {
    await refused('chain', startOf({ depth: 6 }), fresh(), { skippedChain: 1 });
    expect(await startRun(ws.db, null, startOf({ depth: 5 }), fresh())).toHaveProperty('runId');
  });

  it("'read_only': a tenant whose billing stage is restricted or shut", async () => {
    for (const stage of ['restricted', 'shut'] as const) {
      await refused(
        'read_only',
        startOf(),
        patched((s) => ({ billing: { ...s.billing, stage } })),
      );
    }
    expect(
      await startRun(
        ws.db,
        null,
        startOf(),
        patched((s) => ({ billing: { ...s.billing, stage: 'past_due' } })),
      ),
    ).toHaveProperty('runId');
  });

  it("'no_user': a run as the trigger's person without one", async () => {
    await refused('no_user', startOf({ startedBy: null }));
  });

  it("'duplicate': the same trigger a second time, alone or inside a transaction", async () => {
    const s = startOf();
    expect(await startRun(ws.db, null, s, fresh())).toHaveProperty('runId');
    await refused('duplicate', s);
    const before = await snapshot();
    const inTx = await commitChange(ws.db, {
      actor: { userId: null, staffId: null, requestId: 'wf-runs-test' },
      action: 'test.wf_job',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => startRun(ws.db, tx, s, fresh()),
      audit: () => ({}),
      events: () => [{ topic: 'test.wf_job', payload: {} }],
    });
    expect(inTx).toEqual({ skipped: 'duplicate' });
    expect(await snapshot()).toEqual(before);
  });

  it('names every reason of design 4.5', () => {
    expect([...SKIPPED].sort()).toEqual(
      ['chain', 'disabled', 'duplicate', 'feature_off', 'limit', 'no_user', 'read_only'].sort(),
    );
  });
});
