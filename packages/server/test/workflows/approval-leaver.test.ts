// Approvals asked of somebody who leaves the workspace (docs/design/part-08.md 2.37): their open
// tasks go with their membership, on every way out (an administrator, the directory, a removal that
// was cut short), and who is left decides. Nobody left: rejected, with the reason, and the owner of
// the workflow is told. Somebody who comes back finds no old task.
import type { ConfigObject } from '@erp/config';
import { commitChange, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { WORKFLOWS_CLEANUP_JOB } from '../../src/jobs/workflows-cleanup.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { reducedOutput } from '../../src/procedures/workflows.ts';
import { removeAccess } from '../../src/scim/mapping.ts';
import { testApp } from '../../src/testing.ts';
import { decideApproval, openApprovalCount, settleLeft } from '../../src/workflows/approvals.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const ASKED = newId();
const W = { all: newId(), any: newId() };
const LANE = { ask: newId(), yes: newId(), no: newId() };
const flow = (mode: keyof typeof W) => ({
  id: W[mode],
  kind: 'workflow',
  key: `x_leaver_${mode}`,
  rev: 1,
  body: {
    name: { en: mode },
    enabled: true,
    start: LANE.ask,
    trigger: { kind: 'button' },
    runAs: { kind: 'role', roleId: ROLE_IDS.sales },
    steps: [
      {
        id: LANE.ask,
        type: 'approval',
        approvers: { roles: [ASKED] },
        mode,
        title: { en: 'Approve this' },
        approved: LANE.yes,
        rejected: LANE.no,
      },
      { id: LANE.yes, type: 'condition', when: { formula: '1 = 1' } },
      { id: LANE.no, type: 'condition', when: { formula: '1 = 1' } },
    ],
  },
});
const objects = [
  {
    id: ASKED,
    kind: 'role',
    key: 'x_leaver',
    rev: 1,
    body: { name: { en: 'Asked' }, grants: {}, rules: {} },
  },
  flow('all'),
  flow('any'),
] as ConfigObject[];

const app = testApp();
const seed = { userId: null, staffId: null, requestId: 'approval-leaver-seed' };
let ws: Workspace;
let asked: string[] = [];

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, {
    'workflows.core': true,
    'workflows.approvals': true,
    'notifications.inbox': true,
  });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
}, 120_000);

// Nobody of a case is asked in the next one.
afterEach(async () => {
  for (const userId of asked) await setUserRoles(ws.db, seed, userId, []);
  asked = [];
});

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

function asOwner<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}
const rows = (sql: string, ...params: unknown[]) =>
  asOwner((tx) => tx.query(sql, [ws.tenantId, ...params]));
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

/** A new member who is asked. */
async function member(): Promise<string> {
  const userId = await findOrCreateUser(`${unique('leaver')}@example.test`);
  await addOrganizationMember(ws.tenantId, userId);
  await setUserRoles(ws.db, seed, userId, [ASKED]);
  asked.push(userId);
  return userId;
}
/** A run that waits for everybody asked now. */
async function waiting(mode: keyof typeof W) {
  const started = await startRun(
    ws.db,
    null,
    {
      workflowId: W[mode],
      trigger: { kind: 'button', commandId: newId() },
      startedBy: ws.members.admin.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
  await runJobs();
  const { runId } = started;
  const [approval] = await rows(
    'select id from tenant.workflow_approvals where tenant_id = $1 and run_id = $2',
    runId,
  );
  return { runId, id: String(approval?.id) };
}
type Waiting = Awaited<ReturnType<typeof waiting>>;
const decide = (userId: string, id: string, decision: 'approve' | 'reject') =>
  decideApproval(
    ws.db,
    { userId, staffId: null, requestId: 'approval-leaver' },
    { id, decision, commandId: newId() },
  );

/** The daily `workflows.cleanup`, as the worker runs it. */
async function dailyPass(): Promise<void> {
  const def = jobByName(WORKFLOWS_CLEANUP_JOB);
  if (!def) throw new Error('workflows.cleanup is not registered');
  await def.handler({
    job: def.name,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: ws.db,
    actor: seed,
    idempotencyKey: `leaver:${newId()}`,
    commit: (change) => commitChange(ws.db, change),
  });
}

/** The ways out of a workspace. */
const leaves = {
  async removed(userId: string) {
    const { session } = ws.members.admin;
    const res = await answer(app.as(session, ws.host).call('members.remove', { userId }));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  },
  async directory(userId: string) {
    await endMembership(userId);
    await removeAccess(ws.tenantId, userId, seed);
  },
  async cutShort(userId: string) {
    await endMembership(userId);
    await dailyPass();
  },
};
const WAYS = Object.keys(leaves) as (keyof typeof leaves)[];
const endMembership = (userId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      ws.tenantId,
      userId,
    ]),
  );

/** The workspace has not paid for so many days; null: it has. */
const overdueFor = (days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [ws.tenantId, days === null ? null : new Date(Date.now() - days * 86_400_000)],
    ),
  );

async function stateOf({ runId, id }: Waiting) {
  await runJobs();
  const [approval] = await rows(
    'select state from tenant.workflow_approvals where tenant_id = $1 and id = $2',
    id,
  );
  const steps = await rows(
    `select step_id::text as step_id, status, output from tenant.workflow_step_runs
      where tenant_id = $1 and run_id = $2 order by seq`,
    runId,
  );
  const [run] = await rows(
    'select status from tenant.workflow_runs where tenant_id = $1 and id = $2',
    runId,
  );
  return {
    state: approval?.state,
    run: run?.status,
    lane: steps.length > 1 ? steps.at(-1)?.step_id : null,
    output: steps[0]?.output as Record<string, unknown>,
  };
}
const open = { state: 'open', run: 'waiting', lane: null };
const approved = { state: 'approved', run: 'done', lane: LANE.yes };
const rejected = { state: 'rejected', run: 'done', lane: LANE.no };
/** Who was told that the approval ended. */
const told = async ({ id }: Waiting) =>
  (
    await rows(
      `select user_id::text as user_id, kind, subject from tenant.notifications
        where tenant_id = $1 and dedupe_key = $2 order by user_id`,
      `ended:${id}`,
    )
  ).map((n) => ({ ...n }));

describe('somebody who was asked leaves', () => {
  it.each(WAYS)(
    '%s: everybody left has approved, so it is approved',
    async (way) => {
      const [stays, goes] = [await member(), await member()];
      const task = await waiting('all');
      expect(await decide(stays, task.id, 'approve')).toMatchObject({ state: 'open' });
      await leaves[way](goes);
      expect(await stateOf(task)).toMatchObject(approved);
      expect(await told(task)).toEqual([]);
      const notices = await rows(
        `select 1 from tenant.notifications where tenant_id = $1 and dedupe_key = $2
        and archived_at is null`,
        task.id,
      );
      expect(notices).toEqual([]);
    },
    60_000,
  );

  it.each(['all', 'any'] as const)(
    'mode %s: who is left decides',
    async (mode) => {
      const [stays, goes] = [await member(), await member()];
      const task = await waiting(mode);
      await leaves.removed(goes);
      expect(await stateOf(task)).toMatchObject(open);
      await expect(decide(goes, task.id, 'approve')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await decide(stays, task.id, 'approve')).toMatchObject({ state: 'approved' });
      expect(await stateOf(task)).toMatchObject(approved);
    },
    60_000,
  );

  it('one yes of three is not enough when another leaves, and the notice of who left is put away', async () => {
    const [yes, waits, goes] = [await member(), await member(), await member()];
    const task = await waiting('all');
    await decide(yes, task.id, 'approve');
    await leaves.removed(goes);
    expect(await stateOf(task)).toMatchObject(open);
    const shown = await rows(
      `select user_id::text as user_id from tenant.notifications
        where tenant_id = $1 and dedupe_key = $2 and archived_at is null`,
      task.id,
    );
    expect(shown.map((n) => n.user_id).sort()).toEqual([yes, waits].sort());
    await decide(waits, task.id, 'approve');
    expect(await stateOf(task)).toMatchObject(approved);
  }, 60_000);

  it('a yes of somebody who has left too does not decide alone', async () => {
    const [first, last] = [await member(), await member()];
    const task = await waiting('all');
    await decide(first, task.id, 'approve');
    await leaves.removed(first);
    await leaves.removed(last);
    expect(await stateOf(task)).toMatchObject(rejected);
    expect(await told(task)).toHaveLength(1);
  }, 60_000);

  it('is settled by the daily pass when the job is lost', async () => {
    const goes = await member();
    const task = await waiting('all');
    await leaves.removed(goes);
    await rows(
      `update tenant.outbox set processed_at = now()
        where tenant_id = $1 and topic = 'job.workflows.leave' and processed_at is null`,
    );
    expect(await stateOf(task)).toMatchObject(open);
    await dailyPass();
    expect(await stateOf(task)).toMatchObject(rejected);
    expect(await told(task)).toHaveLength(1);
  }, 60_000);

  it('nothing is decided while the account is not open, and then it is', async () => {
    const goes = await member();
    const task = await waiting('all');
    await leaves.removed(goes);
    await overdueFor(40);
    // A reader keeps what it read for a while.
    setStepRuntime(runtimeReader());
    try {
      await dailyPass();
      expect(await stateOf(task)).toMatchObject(open);
      expect(await told(task)).toEqual([]);
    } finally {
      await overdueFor(null);
      setStepRuntime(runtimeReader());
    }
    await dailyPass();
    expect(await stateOf(task)).toMatchObject(rejected);
  }, 60_000);

  it('one approval that cannot be settled holds up nobody else in the daily pass', async () => {
    const lost = `update tenant.outbox set processed_at = now()
      where tenant_id = $1 and topic = 'job.workflows.leave' and processed_at is null`;
    const hash = 'update tenant.workflow_runs set def_hash = $3 where tenant_id = $1 and id = $2';
    const first = await member();
    const [broken, fine] = [await waiting('all'), await waiting('all')];
    await leaves.removed(first);
    await rows(lost);
    const [run] = await rows(
      'select def_hash from tenant.workflow_runs where tenant_id = $1 and id = $2',
      broken.runId,
    );
    const cut = await member();
    const theirs = await waiting('all');
    await endMembership(cut);
    await rows(hash, broken.runId, 'gone');
    try {
      await expect(dailyPass()).rejects.toThrow();
      expect(await stateOf(fine)).toMatchObject(rejected);
      expect(await stateOf(theirs)).toMatchObject(rejected);
      expect(await stateOf(broken)).toMatchObject(open);
    } finally {
      await rows(hash, broken.runId, run?.def_hash);
    }
    await dailyPass();
    expect(await stateOf(broken)).toMatchObject(rejected);
  }, 60_000);

  it('what they decided before they left stands', async () => {
    const [stays, goes] = [await member(), await member()];
    const task = await waiting('all');
    await decide(goes, task.id, 'approve');
    await leaves.removed(goes);
    expect(await stateOf(task)).toMatchObject(open);
    await decide(stays, task.id, 'approve');
    expect(await stateOf(task)).toMatchObject(approved);
  }, 60_000);

  it.each(WAYS)(
    '%s: nobody is left, so it is rejected and the owner is told',
    async (way) => {
      const goes = await member();
      const task = await waiting(way === 'removed' ? 'any' : 'all');
      await leaves[way](goes);
      const now = await stateOf(task);
      expect(now).toMatchObject(rejected);
      expect(now.output).toMatchObject({ decision: 'rejected', reason: 'no_approvers' });
      expect(reducedOutput('approval', now.output as never, () => false)).toMatchObject({
        reason: 'no_approvers',
      });
      // The workspace was made by a seed: nobody published the workflow.
      const { runId, id } = task;
      const userId = ws.members.admin.userId;
      const subject = { runId, approvalId: id };
      expect(await told(task)).toEqual([
        { user_id: userId, kind: 'workflow.approval_ended', subject },
      ]);
      // A second run of the job finds nothing to do.
      const again = { members: new Set<string>(), admins: [userId] };
      expect(await settleLeft(ws.db, seed, { approvalId: id, userId: goes }, again)).toBeNull();
    },
    60_000,
  );

  it('the owner is who published the workflow, while they are a member', async () => {
    const publisher = ws.members.viewer.userId;
    const published = (by: string | null) =>
      rows('update tenant.config_versions set created_by = $2 where tenant_id = $1', by);
    await published(publisher);
    try {
      const goes = await member();
      const task = await waiting('all');
      await leaves.removed(goes);
      await stateOf(task);
      expect((await told(task)).map((n) => n.user_id)).toEqual([publisher]);
      const last = await member();
      await published(last);
      const own = await waiting('all');
      await leaves.removed(last);
      await stateOf(own);
      expect((await told(own)).map((n) => n.user_id)).toEqual([ws.members.admin.userId]);
    } finally {
      await published(null);
    }
  }, 60_000);

  it('who comes back finds no old task, and is not asked for it', async () => {
    const [stays, goes] = [await member(), await member()];
    const task = await waiting('all');
    expect(await openApprovalCount(ws.db, goes)).toBe(1);
    await leaves.removed(goes);
    await addOrganizationMember(ws.tenantId, goes);
    await setUserRoles(ws.db, seed, goes, [ASKED]);
    expect(await openApprovalCount(ws.db, goes)).toBe(0);
    await decide(stays, task.id, 'approve');
    expect(await stateOf(task)).toMatchObject(approved);
  }, 60_000);

  it('a member keeps their tasks, and a removal is noted once with their number', async () => {
    const [stays, goes] = [await member(), await member()];
    const tasks = [await waiting('all'), await waiting('any')];
    await removeAccess(ws.tenantId, stays, seed);
    await dailyPass();
    expect(await openApprovalCount(ws.db, stays)).toBe(2);
    await leaves.removed(goes);
    const noted = await rows(
      `select detail from tenant.audit_log
        where tenant_id = $1 and action = 'approval.leave' and object_id = $2`,
      goes,
    );
    expect(noted).toEqual([{ detail: { userId: goes, approvals: 2 } }]);
    for (const task of tasks) expect(await stateOf(task)).toMatchObject(open);
  }, 60_000);
});
