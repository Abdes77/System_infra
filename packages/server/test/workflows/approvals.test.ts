// Approvals, the engine (docs/design/part-08.md 2.37, 4.5; step T08ES07): an approval step
// resolves its approvers, writes the task and its assignees, notifies them and holds the run;
// `decideApproval` decides it in mode `any` (the first decision) and `all` (every assignee
// approves, or the first rejection rejects), archives the notifications, takes back the
// escalation and continues the run in the right lane; the job `workflows.escalate` adds the
// `escalateTo` people after `dueHours` and keeps the task open; a non-assignee gets
// `NotFoundError`, a decided task `CONFLICT`; 201 approvers fail, none fail `no_approvers`; a
// cancelled run cancels its task and archives its notifications.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  decideApproval,
  getApproval,
  listApprovals,
  openApprovalCount,
} from '../../src/workflows/approvals.ts';
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { cancelRun, startRun, WORKFLOWS_ESCALATE_JOB } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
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

/** A service role that reads deals: the principal of every workflow here. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e701';
/** A role held by more than 200 members. */
const CROWD_ROLE = '0190f300-0000-7000-8000-00000000e702';
const role = (id: string, key: string, rules: object): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const roles = [
  role(BOT_ROLE, 'x_wf_appr_bot', { [DEAL]: { read: { allow: true } } }),
  role(CROWD_ROLE, 'x_wf_appr_crowd', {}),
];

/** A user id that is no member of the tenant. */
const STRANGER = newId();

const f = (formula: string) => ({ formula });
const S = Object.fromEntries(
  ['any', 'anyOk', 'anyNo', 'all', 'allOk', 'allNo', 'esc', 'escOk', 'escNo', 'crowd', 'none'].map(
    (k) => [k, newId()],
  ),
) as Record<string, string>;
const W = { any: newId(), all: newId(), esc: newId(), crowd: newId(), none: newId() };
const bodyOf = (name: string, steps: { id: string }[]) => ({
  name: { en: name },
  enabled: true,
  start: steps[0]?.id,
  trigger: { kind: 'button', typeId: DEAL },
  runAs: { kind: 'role', roleId: BOT_ROLE },
  steps,
});
/** A last step that changes nothing. */
const end = (id: string) => ({ id, type: 'condition', when: f('1 = 1') });
const TITLE = { en: 'Approve {record}' };
const BODIES: Record<keyof typeof W, ReturnType<typeof bodyOf>> = {
  any: bodyOf('Any approves', [
    {
      id: S.any as string,
      type: 'approval',
      approvers: { users: [STRANGER], roles: [ROLE_IDS.admin] },
      mode: 'any',
      title: TITLE,
      dueHours: 2,
      escalateTo: { roles: [ROLE_IDS.sales] },
      approved: S.anyOk,
      rejected: S.anyNo,
    },
    end(S.anyOk as string),
    end(S.anyNo as string),
  ] as { id: string }[]),
  all: bodyOf('All approve', [
    {
      id: S.all as string,
      type: 'approval',
      approvers: { roles: [ROLE_IDS.admin, ROLE_IDS.sales] },
      mode: 'all',
      title: TITLE,
      approved: S.allOk,
      rejected: S.allNo,
    },
    end(S.allOk as string),
    end(S.allNo as string),
  ] as { id: string }[]),
  esc: bodyOf('Escalate', [
    {
      id: S.esc as string,
      type: 'approval',
      approvers: { roles: [ROLE_IDS.admin] },
      mode: 'all',
      title: TITLE,
      dueHours: 1,
      escalateTo: { users: [STRANGER], roles: [ROLE_IDS.sales, ROLE_IDS.admin] },
      approved: S.escOk,
      rejected: S.escNo,
    },
    end(S.escOk as string),
    end(S.escNo as string),
  ] as { id: string }[]),
  crowd: bodyOf('Ask everyone', [
    {
      id: S.crowd as string,
      type: 'approval',
      approvers: { roles: [CROWD_ROLE] },
      mode: 'any',
      title: TITLE,
    },
  ] as { id: string }[]),
  none: bodyOf('Ask nobody', [
    {
      id: S.none as string,
      type: 'approval',
      approvers: { users: [STRANGER] },
      mode: 'any',
      title: TITLE,
    },
  ] as { id: string }[]),
};
const workflowObjects = (Object.keys(W) as (keyof typeof W)[]).map(
  (k) =>
    ({
      id: W[k],
      kind: 'workflow',
      key: `x_wf_appr_${k}`,
      rev: 1,
      body: BODIES[k],
    }) as ConfigObject,
);

let ws: Workspace;
let sales: RecordStore;

function asOwner<T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}

/** Adds `count` members holding `roleId`, written straight into the sign-in tables. */
async function addCrowd(count: number, roleId: string): Promise<void> {
  const ids = Array.from({ length: count }, () => newId());
  await withConn('admin', 'platform', async (c) => {
    await c.query(
      `insert into auth."user" (id, name, email, email_verified)
       select u, 'Crowd ' || n, 'crowd-' || u::text || '@example.test', true
       from unnest($1::uuid[]) with ordinality as t(u, n)`,
      [ids],
    );
    await c.query(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       select gen_random_uuid(), $2::uuid, u, 'member', now() from unnest($1::uuid[]) as u`,
      [ids, ws.tenantId],
    );
  });
  await asOwner((tx) =>
    tx.query(
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select $1::uuid, u, $2::uuid from unnest($3::uuid[]) as u`,
      [tx.tenantId, roleId, ids],
    ),
  );
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [...roles, ...workflowObjects]);
  await overrideFeatures(ws.tenantId, {
    'workflows.core': true,
    'workflows.approvals': true,
    'notifications.inbox': true,
  });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  sales = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.sales.userId, roleId: null },
      'wf-approvals-test',
    )
  ).store;
  await addCrowd(201, CROWD_ROLE);
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

const deal = (name: string): Promise<RecordRow> =>
  sales.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead' } as Parameters<RecordStore['create']>[1]['values'],
  });

async function start(workflowId: string, recordId: string): Promise<string> {
  const result = await startRun(
    ws.db,
    null,
    {
      workflowId,
      trigger: { kind: 'button', recordId, commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
  return result.runId;
}

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

type Row = Record<string, unknown>;
const state = (runId: string) =>
  asOwner(async (tx) => {
    const [run] = await tx.query(
      'select * from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [tx.tenantId, runId],
    );
    const steps = await tx.query(
      'select * from tenant.workflow_step_runs where tenant_id = $1 and run_id = $2 order by seq',
      [tx.tenantId, runId],
    );
    const [approval] = await tx.query(
      'select * from tenant.workflow_approvals where tenant_id = $1 and run_id = $2',
      [tx.tenantId, runId],
    );
    const assignees = approval
      ? await tx.query(
          `select user_id::text as user_id, added_by, decision, comment
             from tenant.workflow_approval_assignees
            where tenant_id = $1 and approval_id = $2 order by user_id`,
          [tx.tenantId, approval.id],
        )
      : [];
    return {
      run: run as Row,
      steps: steps as Row[],
      approval: approval as Row,
      assignees: assignees as Row[],
    };
  });

const notificationsOf = (approvalId: string) =>
  asOwner((tx) =>
    tx.query<{ user_id: string; kind: string; subject: unknown; archived_at: unknown }>(
      `select user_id::text as user_id, kind, subject, archived_at, type_id::text as type_id,
              record_id::text as record_id
         from tenant.notifications where tenant_id = $1 and dedupe_key = $2
        order by kind, user_id`,
      [tx.tenantId, approvalId],
    ),
  );

const outboxRow = (id: string) =>
  asOwner(async (tx) => {
    const [row] = await tx.query(
      'select topic, payload, available_at, processed_at from tenant.outbox where id = $1',
      [id],
    );
    return row as Row;
  });

/** Runs the job of outbox row `outboxId` once, as the worker would when its time comes. */
async function callHandler(name: string, outboxId: string): Promise<JobResult> {
  const def = jobByName(name);
  if (!def) throw new Error(`${name} is not registered`);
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
    actor: { userId: null, staffId: null, requestId: 'job:approvals-test' },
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

const actorOf = (userId: string) => ({ userId, staffId: null, requestId: 'approvals-test' });
const decide = (userId: string, id: string, decision: 'approve' | 'reject', comment?: string) =>
  decideApproval(ws.db, actorOf(userId), {
    id,
    decision,
    commandId: newId(),
    ...(comment === undefined ? {} : { comment }),
  });

const stepsOf = (steps: Row[]) => steps.map((s) => [s.step_id, s.status]);

describe('the approval step', () => {
  it('resolves the approvers, writes the task, notifies them and holds the run', async () => {
    const d = await deal('Hold me');
    const before = Date.now();
    const runId = await start(W.any, d.id);
    await runJobs();
    const { run, steps, approval, assignees } = await state(runId);
    expect(run.status).toBe('waiting');
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ step_id: S.any, status: 'waiting' });
    expect(approval).toMatchObject({
      step_run_id: steps[0]?.id,
      workflow_id: W.any,
      type_id: DEAL,
      record_id: d.id,
      title: TITLE,
      mode: 'any',
      state: 'open',
      escalated_at: null,
      decided_at: null,
    });
    const due = new Date(approval.due_at as string).getTime();
    expect(due).toBeGreaterThanOrEqual(before + 2 * 3_600_000);
    expect(due).toBeLessThanOrEqual(Date.now() + 2 * 3_600_000);
    // The stranger is no member: only the admin is asked.
    expect(assignees).toEqual([
      { user_id: ws.members.admin.userId, added_by: 'step', decision: null, comment: null },
    ]);
    expect(steps[0]?.output).toEqual({ approvalId: approval.id, approvers: 1, notified: 1 });
    expect(await notificationsOf(approval.id as string)).toEqual([
      {
        user_id: ws.members.admin.userId,
        kind: 'workflow.approval',
        subject: { approvalId: approval.id },
        archived_at: null,
        type_id: DEAL,
        record_id: d.id,
      },
    ]);
    // The escalation is queued for the due time.
    const job = await outboxRow(approval.escalate_outbox_id as string);
    expect(job).toMatchObject({
      topic: `job.${WORKFLOWS_ESCALATE_JOB}`,
      payload: { approvalId: approval.id },
      processed_at: null,
    });
    expect(new Date(job.available_at as string).getTime()).toBe(due);
    // The assignee sees it; nobody else does.
    expect(await openApprovalCount(ws.db, ws.members.admin.userId)).toBeGreaterThanOrEqual(1);
    const mine = await getApproval(ws.db, ws.members.admin.userId, approval.id as string);
    expect(mine).toMatchObject({ id: approval.id, state: 'open', mode: 'any', myDecision: null });
    expect(mine?.assignees).toEqual([
      {
        userId: ws.members.admin.userId,
        addedBy: 'step',
        decision: null,
        decidedAt: null,
        comment: null,
      },
    ]);
    expect(await getApproval(ws.db, ws.members.viewer.userId, approval.id as string)).toBeNull();
    const listed = await listApprovals(ws.db, ws.members.admin.userId, { filter: 'open' });
    expect(listed.items.map((i) => i.id)).toContain(approval.id);
  }, 30_000);

  it('201 approvers fail too_many_recipients; nobody to ask fails no_approvers', async () => {
    const d = await deal('Crowd');
    const crowd = await start(W.crowd, d.id);
    const none = await start(W.none, d.id);
    await runJobs();
    const c = await state(crowd);
    expect(c.run).toMatchObject({ status: 'failed', error_code: 'too_many_recipients' });
    expect(c.steps[0]).toMatchObject({ status: 'failed', error_code: 'too_many_recipients' });
    expect(c.approval).toBeUndefined();
    const n = await state(none);
    expect(n.run).toMatchObject({ status: 'failed', error_code: 'no_approvers' });
    expect(n.approval).toBeUndefined();
    // Every code has its text.
    expect(RUN_ERROR_CODES).toContain('no_approvers');
    expect(en.workflows.errors.no_approvers).toMatch(/approval/);
  }, 60_000);
});

describe('decideApproval', () => {
  it('mode any: the first decision decides, archives, cancels the escalation, takes the lane', async () => {
    const d = await deal('Any');
    const runId = await start(W.any, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const id = approval.id as string;

    // A member who is not an assignee, and an unknown id: not found.
    await expect(decide(ws.members.viewer.userId, id, 'approve')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    await expect(decide(ws.members.admin.userId, newId(), 'approve')).rejects.toMatchObject({
      name: 'NotFoundError',
    });

    expect(await decide(ws.members.admin.userId, id, 'reject', 'Too expensive')).toEqual({
      id,
      state: 'rejected',
    });
    await runJobs();
    const after = await state(runId);
    expect(after.approval).toMatchObject({ state: 'rejected' });
    expect(after.approval.decided_at).not.toBeNull();
    expect(after.assignees[0]).toMatchObject({ decision: 'reject', comment: 'Too expensive' });
    expect(after.run.status).toBe('done');
    expect(stepsOf(after.steps)).toEqual([
      [S.any, 'done'],
      [S.anyNo, 'done'],
    ]);
    expect(after.steps[0]?.output).toMatchObject({ approvalId: id, decision: 'rejected' });
    const notes = await notificationsOf(id);
    expect(notes).toHaveLength(1);
    expect(notes.every((n) => n.archived_at !== null)).toBe(true);
    expect((await outboxRow(approval.escalate_outbox_id as string)).processed_at).not.toBeNull();

    // The same decision again answers the current state; the other decision is a conflict.
    expect(await decide(ws.members.admin.userId, id, 'reject')).toEqual({ id, state: 'rejected' });
    await expect(decide(ws.members.admin.userId, id, 'approve')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    // The escalation job finds the task decided: nothing changes.
    await callHandler(WORKFLOWS_ESCALATE_JOB, approval.escalate_outbox_id as string);
    expect((await state(runId)).approval.escalated_at).toBeNull();
    const decided = await listApprovals(ws.db, ws.members.admin.userId, { filter: 'decided' });
    expect(decided.items.find((i) => i.id === id)).toMatchObject({
      state: 'rejected',
      myDecision: 'reject',
    });
  }, 30_000);

  it('mode any approved takes the approved lane', async () => {
    const d = await deal('Any ok');
    const runId = await start(W.any, d.id);
    await runJobs();
    const { approval } = await state(runId);
    expect(await decide(ws.members.admin.userId, approval.id as string, 'approve')).toMatchObject({
      state: 'approved',
    });
    await runJobs();
    const after = await state(runId);
    expect(after.run.status).toBe('done');
    expect(stepsOf(after.steps)).toEqual([
      [S.any, 'done'],
      [S.anyOk, 'done'],
    ]);
  }, 30_000);

  it('mode all: approved when every assignee approves', async () => {
    const d = await deal('All ok');
    const runId = await start(W.all, d.id);
    await runJobs();
    const { approval, assignees } = await state(runId);
    const id = approval.id as string;
    expect(assignees.map((a) => a.user_id)).toEqual(
      [ws.members.admin.userId, ws.members.sales.userId].sort(),
    );
    expect(await decide(ws.members.admin.userId, id, 'approve')).toEqual({ id, state: 'open' });
    await runJobs();
    expect((await state(runId)).run.status).toBe('waiting');
    // The same decision again: the current state; the other one: a conflict.
    expect(await decide(ws.members.admin.userId, id, 'approve')).toEqual({ id, state: 'open' });
    await expect(decide(ws.members.admin.userId, id, 'reject')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    // The admin decided: it is no longer open for them, still for sales.
    const adminOpen = await listApprovals(ws.db, ws.members.admin.userId, { filter: 'open' });
    expect(adminOpen.items.map((i) => i.id)).not.toContain(id);
    const salesOpen = await listApprovals(ws.db, ws.members.sales.userId, { filter: 'open' });
    expect(salesOpen.items.map((i) => i.id)).toContain(id);

    expect(await decide(ws.members.sales.userId, id, 'approve')).toEqual({ id, state: 'approved' });
    await runJobs();
    const after = await state(runId);
    expect(after.run.status).toBe('done');
    expect(stepsOf(after.steps)).toEqual([
      [S.all, 'done'],
      [S.allOk, 'done'],
    ]);
    const notes = await notificationsOf(id);
    expect(notes).toHaveLength(2);
    expect(notes.every((n) => n.archived_at !== null)).toBe(true);
  }, 30_000);

  it('mode all: the first rejection rejects', async () => {
    const d = await deal('All no');
    const runId = await start(W.all, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const id = approval.id as string;
    expect(await decide(ws.members.admin.userId, id, 'approve')).toEqual({ id, state: 'open' });
    expect(await decide(ws.members.sales.userId, id, 'reject')).toEqual({ id, state: 'rejected' });
    await runJobs();
    const after = await state(runId);
    expect(after.run.status).toBe('done');
    expect(stepsOf(after.steps)).toEqual([
      [S.all, 'done'],
      [S.allNo, 'done'],
    ]);
    // A decided task: CONFLICT for an assignee who had not decided yet too.
    const again = await start(W.all, d.id);
    await runJobs();
    const second = (await state(again)).approval.id as string;
    expect(await decide(ws.members.sales.userId, second, 'reject')).toMatchObject({
      state: 'rejected',
    });
    await expect(decide(ws.members.admin.userId, second, 'approve')).rejects.toMatchObject({
      code: 'CONFLICT',
      reason: 'not_open',
    });
  }, 30_000);
});

describe('decideApproval and cancelRun together', () => {
  it('a decision waits for the run lock before it locks the task (no deadlock with a cancel)', async () => {
    const d = await deal('Lock order');
    const runId = await start(W.any, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const id = approval.id as string;
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      // Hold the run as `cancelRun` does first.
      await c.query(
        'select 1 from tenant.workflow_runs where tenant_id = $1 and id = $2 for update',
        [ws.tenantId, runId],
      );
      const [{ pid }] = (await c.query('select pg_backend_pid() as pid')) as { pid: number }[];
      const decided = decide(ws.members.admin.userId, id, 'approve');
      const deadline = Date.now() + 10_000;
      for (;;) {
        const [row] = (await c.query(
          `select count(*)::int as n from pg_locks
            where not granted and $1::int = any(pg_blocking_pids(pid))`,
          [pid],
        )) as { n: number }[];
        if (Number(row?.n) > 0) break;
        if (Date.now() > deadline) throw new Error('the decision never waited for the run');
        await new Promise((r) => setTimeout(r, 25));
      }
      // The decision waits on the run and holds nothing of the task yet: a cancel would lock it.
      await c.query(
        'select 1 from tenant.workflow_approvals where tenant_id = $1 and id = $2 for update nowait',
        [ws.tenantId, id],
      );
      await c.query('rollback');
      expect(await decided).toEqual({ id, state: 'approved' });
    });
  }, 30_000);
});

describe('workflows.escalate', () => {
  it('after dueHours adds and notifies the escalateTo people and keeps the task open', async () => {
    const d = await deal('Escalate');
    const runId = await start(W.esc, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const id = approval.id as string;
    const outboxId = approval.escalate_outbox_id as string;
    expect(outboxId).toBeTruthy();

    // The due time comes: the delayed job runs (the harness does not wait for it).
    await callHandler(WORKFLOWS_ESCALATE_JOB, outboxId);
    const after = await state(runId);
    expect(after.approval.state).toBe('open');
    expect(after.approval.escalated_at).not.toBeNull();
    expect(after.run.status).toBe('waiting');
    // The admin is kept as the step added them; sales joins; the stranger is no member.
    expect(after.assignees).toEqual(
      [
        { user_id: ws.members.admin.userId, added_by: 'step', decision: null, comment: null },
        {
          user_id: ws.members.sales.userId,
          added_by: 'escalation',
          decision: null,
          comment: null,
        },
      ].sort((a, b) => a.user_id.localeCompare(b.user_id)),
    );
    const escalated = (await notificationsOf(id)).filter(
      (n) => n.kind === 'workflow.approval_escalated',
    );
    // Only the person added is told: the admin has the approval's own notification.
    expect(escalated.map((n) => n.user_id)).toEqual([ws.members.sales.userId]);
    expect(escalated[0]?.subject).toEqual({ approvalId: id });
    const [audit] = await asOwner((tx) =>
      tx.query(
        `select detail from tenant.audit_log
          where tenant_id = $1 and action = 'approval.escalate' and object_id = $2`,
        [tx.tenantId, id],
      ),
    );
    expect(audit?.detail).toMatchObject({ approvalId: id, escalated: true, added: 1 });

    // A second run of the job changes nothing.
    await callHandler(WORKFLOWS_ESCALATE_JOB, outboxId);
    expect((await state(runId)).assignees).toHaveLength(2);
    expect(await notificationsOf(id)).toHaveLength(2);

    // Mode all: the escalation assignee counts.
    expect(await decide(ws.members.admin.userId, id, 'approve')).toEqual({ id, state: 'open' });
    expect(await decide(ws.members.sales.userId, id, 'approve')).toEqual({ id, state: 'approved' });
    await runJobs();
    const done = await state(runId);
    expect(stepsOf(done.steps)).toEqual([
      [S.esc, 'done'],
      [S.escOk, 'done'],
    ]);
    expect((await notificationsOf(id)).every((n) => n.archived_at !== null)).toBe(true);
  }, 30_000);
});

describe('workflows.escalate without workflows.approvals', () => {
  it('does nothing when the tenant lacks the feature', async () => {
    const d = await deal('Escalate off');
    const runId = await start(W.esc, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const real = runtimeReader();
    setStepRuntime({
      async get(tenantId) {
        const s = await real.get(tenantId);
        return s && { ...s, features: s.features.filter((k) => k !== 'workflows.approvals') };
      },
    });
    try {
      await callHandler(WORKFLOWS_ESCALATE_JOB, approval.escalate_outbox_id as string);
    } finally {
      setStepRuntime(runtimeReader());
    }
    const after = await state(runId);
    expect(after.approval).toMatchObject({ state: 'open', escalated_at: null });
    expect(after.assignees.map((a) => a.added_by)).toEqual(['step']);
    expect(await notificationsOf(approval.id as string)).toHaveLength(1);
    // With the feature on, the same job escalates.
    await callHandler(WORKFLOWS_ESCALATE_JOB, approval.escalate_outbox_id as string);
    expect((await state(runId)).approval.escalated_at).not.toBeNull();
  }, 30_000);
});

describe('workflows.escalate in a tenant that cannot write (T08ES15)', () => {
  it('adds nobody and sends nothing while the billing stage is restricted or shut; comes back in an hour', async () => {
    const d = await deal('Escalate read-only');
    const runId = await start(W.esc, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const real = runtimeReader();
    for (const stage of ['restricted', 'shut'] as const) {
      setStepRuntime({
        async get(tenantId) {
          const s = await real.get(tenantId);
          return s && { ...s, billing: { ...s.billing, stage } };
        },
      });
      try {
        const result = await callHandler(
          WORKFLOWS_ESCALATE_JOB,
          approval.escalate_outbox_id as string,
        );
        expect(result, stage).toEqual({ again: { afterSeconds: 3600 } });
      } finally {
        setStepRuntime(runtimeReader());
      }
      const after = await state(runId);
      expect(after.approval, stage).toMatchObject({ state: 'open', escalated_at: null });
      expect(
        after.assignees.map((a) => a.added_by),
        stage,
      ).toEqual(['step']);
      expect(await notificationsOf(approval.id as string), stage).toHaveLength(1);
    }
    // Once the tenant can write again, the same job escalates.
    await callHandler(WORKFLOWS_ESCALATE_JOB, approval.escalate_outbox_id as string);
    expect((await state(runId)).approval.escalated_at).not.toBeNull();
  }, 30_000);
});

describe('workflows.escalate in a read-only tenant whose billing policy took the feature', () => {
  it('comes back in an hour and escalates once the company pays: the escalation is not lost', async () => {
    const d = await deal('Escalate policy');
    const runId = await start(W.esc, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const real = runtimeReader();
    // In `restricted` a policy's `readonly_features` removes features from the state the job reads.
    setStepRuntime({
      async get(tenantId) {
        const s = await real.get(tenantId);
        return (
          s && {
            ...s,
            billing: { ...s.billing, stage: 'restricted' },
            features: s.features.filter((key) => !key.startsWith('workflows.')),
          }
        );
      },
    });
    try {
      expect(
        await callHandler(WORKFLOWS_ESCALATE_JOB, approval.escalate_outbox_id as string),
      ).toEqual({ again: { afterSeconds: 3600 } });
    } finally {
      setStepRuntime(runtimeReader());
    }
    expect((await state(runId)).approval).toMatchObject({ state: 'open', escalated_at: null });
    await callHandler(WORKFLOWS_ESCALATE_JOB, approval.escalate_outbox_id as string);
    expect((await state(runId)).approval.escalated_at).not.toBeNull();
  }, 30_000);
});

describe('cancelRun', () => {
  it('a cancelled run cancels its task, its escalation and its notifications', async () => {
    const d = await deal('Cancel');
    const runId = await start(W.any, d.id);
    await runJobs();
    const { approval } = await state(runId);
    const id = approval.id as string;
    await cancelRun(ws.db, actorOf(ws.members.admin.userId), runId);
    const after = await state(runId);
    expect(after.run.status).toBe('cancelled');
    expect(after.approval.state).toBe('cancelled');
    expect((await outboxRow(approval.escalate_outbox_id as string)).processed_at).not.toBeNull();
    const notes = await notificationsOf(id);
    expect(notes).toHaveLength(1);
    expect(notes.every((n) => n.archived_at !== null)).toBe(true);
    await expect(decide(ws.members.admin.userId, id, 'approve')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  }, 30_000);
});
