// T08E merge-check L2, finding F-27 (independent review of T08ES15): a click in the builder's preview changes
// nothing. T08ES15 and T08ES16a made `workflows.start` answer `FORBIDDEN` under a read-only preview
// and under any preview as roles (`live` included, configuration.md §8.3); `approvals.decide`,
// `workflows.retry` and `workflows.cancel` advance or end runs too, so they answer the same and
// change nothing: the approval stays open, the failed run stays failed with no new step run, the
// waiting run stays waiting. Without a preview header, and with the roles header alone (ignored
// without a preview, §8.2), each call does its work. The addresses of a workflow (`workflowHooks`)
// answer the same since TUI04S17: none is made, renewed or removed from a preview.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { type GrantWorkspace, grantWorkspace } from '../permissions/support.ts';
import { COMPANY } from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const seedActor = { userId: null, staffId: null, requestId: 'workflows-preview-guard-seed' };
const W = { approval: newId(), failing: newId(), called: newId() };
const STEP = { approval: newId(), failing: newId(), called: newId() };

let g: GrantWorkspace;
/** The role the approvals are asked of; the mover holds it, and previews as it. */
let approverRole: string;

async function seedPublish(ops: unknown[]): Promise<number> {
  const draft = await getDraft(g.ws.db);
  const view = await applyDraftOps(g.ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
  return (
    await publish(g.ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev })
  ).version;
}

const button = (id: string, step: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  op: 'add',
  object: {
    id,
    kind: 'workflow',
    key: `x_wf_${id.slice(-8)}`,
    body: {
      name: { en: 'A button' },
      enabled: true,
      trigger: { kind: 'button' },
      runAs: { kind: 'trigger' },
      start: step.id,
      steps: [step],
      ...more,
    },
  },
});

const runJobs = () => runJobsUntilIdle({ tenantIds: [g.ws.tenantId], maxPasses: 500 });
/** Rows of the tenant, read as the owner. */
const asOwner = (sql: string, params: unknown[] = []) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [g.ws.tenantId]);
    const rows = await c.query(sql, [g.ws.tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
const runState = async (runId: string) => {
  const [run] = await asOwner(
    'select status from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid',
    [runId],
  );
  const [steps] = await asOwner(
    'select count(*)::int as n from tenant.workflow_step_runs where tenant_id = $1::uuid and run_id = $2::uuid',
    [runId],
  );
  return { status: run?.status, stepRuns: steps?.n };
};
const start = async (workflowId: string): Promise<string> => {
  const res = await g.call(g.ws.mover, 'workflows.start', { workflowId, commandId: newId() });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  await runJobs();
  return (res.data as { runId: string }).runId;
};

/** The previews that may change nothing: read-only, and as roles (`live` included). */
const previews = (): [string, Record<string, string>][] => [
  ['read-only preview', { [PREVIEW_HEADER]: '1' }],
  ['preview as roles', { [PREVIEW_HEADER]: 'live', [PREVIEW_ROLES_HEADER]: approverRole }],
  ['read-only preview as roles', { [PREVIEW_HEADER]: '1', [PREVIEW_ROLES_HEADER]: approverRole }],
];
const forbidden = (res: { status: number; data: unknown }, label: string) => {
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(403);
  expect(res.data, label).toMatchObject({ code: 'FORBIDDEN' });
};

beforeAll(async () => {
  g = await grantWorkspace({
    features: {
      'workflows.core': true,
      'workflows.approvals': true,
      'workflows.incoming': true,
      [ROLE_PREVIEW_FEATURE]: true,
    },
  });
  approverRole = g.roleOf['config.publish'];
  await seedPublish([
    button(W.approval, {
      id: STEP.approval,
      type: 'approval',
      approvers: { roles: [approverRole] },
      mode: 'any',
      title: { en: 'Approve' },
    }),
    // The clicker may not create companies: the run fails `forbidden`.
    button(W.failing, { id: STEP.failing, type: 'createRecord', typeId: COMPANY, values: {} }),
    // Called from outside: it runs as a role, with an address of its own.
    button(
      W.called,
      { id: STEP.called, type: 'condition', when: { formula: '1 = 1' } },
      { trigger: { kind: 'webhook', inputs: [] }, runAs: { kind: 'role', roleId: approverRole } },
    ),
  ]);
  await setUserRoles(g.ws.db, seedActor, g.ws.mover.userId, [
    g.roleOf['config.edit.workflows'],
    approverRole,
  ]);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
}, 400_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [g.ws.tenantId]),
  );
  resetJobs();
}, 30_000);

describe('L2 (F-27): a preview that may change nothing decides, retries and cancels nothing', () => {
  it('approvals.decide: FORBIDDEN under each such preview, the approval stays open; decided without one', async () => {
    const runId = await start(W.approval);
    expect((await runState(runId)).status).toBe('waiting');
    const list = await g.call(g.ws.mover, 'approvals.list', { filter: 'open' });
    expect(list.status, JSON.stringify(list.data)).toBe(200);
    const items = (list.data as { items: { id: string; runId?: string }[] }).items;
    expect(items.length).toBeGreaterThan(0);
    const approvalId = (items[0] as { id: string }).id;
    const decide = (headers: Record<string, string>) =>
      g.call(
        g.ws.mover,
        'approvals.decide',
        { id: approvalId, decision: 'approve', commandId: newId() },
        headers,
      );
    for (const [label, headers] of previews()) {
      forbidden(await decide(headers), label);
      const got = await g.call(g.ws.mover, 'approvals.get', { id: approvalId });
      expect((got.data as { state: string }).state, label).toBe('open');
      expect((await runState(runId)).status, label).toBe('waiting');
    }
    // The roles header alone is no preview: the decision is made.
    const decided = await decide({ [PREVIEW_ROLES_HEADER]: approverRole });
    expect(decided.status, JSON.stringify(decided.data)).toBe(200);
    expect((decided.data as { state: string }).state).toBe('approved');
    await runJobs();
    expect((await runState(runId)).status).toBe('done');
  }, 180_000);

  it('workflows.retry: FORBIDDEN under each such preview, nothing runs again; retried without one', async () => {
    const runId = await start(W.failing);
    const failed = await runState(runId);
    expect(failed.status).toBe('failed');
    for (const [label, headers] of previews()) {
      forbidden(await g.call(g.ws.mover, 'workflows.retry', { runId }, headers), label);
      expect(await runState(runId), label).toEqual(failed);
    }
    const retried = await g.call(g.ws.mover, 'workflows.retry', { runId });
    expect(retried.status, JSON.stringify(retried.data)).toBe(200);
    await runJobs();
    // The step ran again (one more step run) and failed again.
    expect(await runState(runId)).toEqual({ status: 'failed', stepRuns: failed.stepRuns + 1 });
  }, 180_000);

  it('workflows.cancel: FORBIDDEN under each such preview, by run and by workflow; cancelled without one', async () => {
    const runId = await start(W.approval);
    expect((await runState(runId)).status).toBe('waiting');
    for (const [label, headers] of previews()) {
      for (const input of [{ runId }, { workflowId: W.approval }]) {
        forbidden(await g.call(g.ws.mover, 'workflows.cancel', input, headers), label);
        expect((await runState(runId)).status, label).toBe('waiting');
      }
    }
    const cancelled = await g.call(g.ws.mover, 'workflows.cancel', { runId });
    expect(cancelled.status, JSON.stringify(cancelled.data)).toBe(200);
    expect(cancelled.data).toEqual({ cancelled: 1 });
    expect((await runState(runId)).status).toBe('cancelled');
  }, 180_000);

  it('workflowHooks: create, rotate and remove are FORBIDDEN under each such preview, and list answers', async () => {
    const hooks = () =>
      asOwner(
        `select id, secret_box, rotated_at, disabled_at from tenant.workflow_hooks
          where tenant_id = $1::uuid order by id`,
      );
    const id = newId();
    const made = await g.call(g.ws.mover, 'workflowHooks.create', { id, workflowId: W.called });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const before = await hooks();
    expect(before).toHaveLength(1);
    for (const [label, headers] of previews()) {
      for (const [procedure, input] of [
        ['create', { id: newId(), workflowId: W.called }],
        ['rotate', { id }],
        ['remove', { id }],
        // Refused before anything is looked up: what is not there is not told apart.
        ['create', { id: newId(), workflowId: newId() }],
        ['rotate', { id: newId() }],
        ['remove', { id: newId() }],
      ] as const) {
        const res = await g.call(g.ws.mover, `workflowHooks.${procedure}`, input, headers);
        forbidden(res, `${label}: ${procedure}`);
      }
      expect(await hooks(), label).toEqual(before);
      const list = await g.call(
        g.ws.mover,
        'workflowHooks.list',
        { workflowId: W.called },
        headers,
      );
      expect(list.status, JSON.stringify(list.data)).toBe(200);
      expect((list.data as { items: { id: string }[] }).items.map((h) => h.id)).toEqual([id]);
    }
    // The roles header alone is no preview: the address is renewed, then removed.
    const alone = { [PREVIEW_ROLES_HEADER]: approverRole };
    const rotated = await g.call(g.ws.mover, 'workflowHooks.rotate', { id }, alone);
    expect(rotated.status, JSON.stringify(rotated.data)).toBe(200);
    const removed = await g.call(g.ws.mover, 'workflowHooks.remove', { id }, alone);
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect((await hooks())[0]?.disabled_at).not.toBeNull();
  }, 180_000);
});
