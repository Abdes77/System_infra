// The engine end to end, once (step T08ES21; docs/design/part-08.md 2.30 to 2.42, 4.5). Everything
// goes through the product's own wiring: records are saved through the API, the jobs run through
// the worker harness from their outbox events, the tenant's state is read by the engine's own
// readers (no test seam of `src/workflows/testing.ts`), and the people act through procedures.
//   1. An administrator saves a deal (`records.create`): the trigger job starts "Qualify", which
//      updates the deal's probability as its service role; that save starts "Chained" (depth 2).
//   2. "Qualify" waits an hour (its delayed job is made due, as the clock would), notifies the
//      administrators and asks them for an approval with an escalation due in two hours.
//   3. The administrator approves through `approvals.decide`: the run ends `done` in
//      `workflows.runGet`, every step `done` in order.
//   4. A second deal's run, open at its approval, is cancelled through `workflows.cancel`: its
//      step runs, its escalation job and its approval end with it, its notification is archived.
//   5. An endpoint made through `workflowHooks.create` and called with a signed body starts the
//      webhook workflow "Incoming", which runs to its end with the declared input.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConfigObject } from '@erp/config';
import { FEATURE_KEYS } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { WorkflowBody } from '@erp/workflow';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { isStartable } from '../../src/workflows/runs.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

/** The service role of the workflows: reads and updates deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e921';
const W = { qualify: newId(), chained: newId(), incoming: newId() };
const S = Object.fromEntries(
  ['update', 'wait', 'notify', 'approval', 'approved', 'rejected', 'chained', 'incoming'].map(
    (k) => [k, newId()],
  ),
) as Record<string, string>;
const f = (formula: string) => ({ formula });
const asBot = { kind: 'role', roleId: BOT_ROLE };
const workflow = (
  id: string,
  key: string,
  name: string,
  trigger: object,
  steps: object[],
): ConfigObject =>
  ({
    id,
    kind: 'workflow',
    key: `x_wf_int_${key}`,
    rev: 1,
    body: {
      name: { en: name },
      enabled: true,
      trigger,
      runAs: asBot,
      start: (steps[0] as { id: string }).id,
      steps,
    },
  }) as ConfigObject;

const objects: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_int_bot',
    rev: 1,
    body: {
      name: { en: 'Integration bot' },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
    },
  } as ConfigObject,
  workflow(W.qualify, 'qualify', 'Qualify', { kind: 'record', typeId: DEAL, on: ['created'] }, [
    {
      id: S.update,
      type: 'updateRecord',
      target: { kind: 'trigger' },
      values: { [PROBABILITY]: f('40') },
      next: S.wait,
    },
    { id: S.wait, type: 'wait', hours: 1, next: S.notify },
    {
      id: S.notify,
      type: 'notify',
      to: { roles: [ROLE_IDS.admin] },
      title: { en: 'A deal was qualified' },
      next: S.approval,
    },
    {
      id: S.approval,
      type: 'approval',
      approvers: { roles: [ROLE_IDS.admin] },
      mode: 'any',
      title: { en: 'Approve {record}' },
      dueHours: 2,
      escalateTo: { roles: [ROLE_IDS.sales] },
      approved: S.approved,
      rejected: S.rejected,
    },
    { id: S.approved, type: 'condition', when: f('1 = 1') },
    { id: S.rejected, type: 'condition', when: f('1 = 1') },
  ]),
  workflow(
    W.chained,
    'chained',
    'Chained',
    { kind: 'record', typeId: DEAL, on: ['updated'], fields: [PROBABILITY] },
    [{ id: S.chained, type: 'condition', when: f('probability = 40') }],
  ),
  workflow(
    W.incoming,
    'incoming',
    'Incoming',
    { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
    [{ id: S.incoming, type: 'condition', when: f('1 = 1') }],
  ),
];

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let admin: Member;

const call = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const ok = async <T>(m: Member, path: string, input?: unknown): Promise<T> => {
  const res = await call<T>(m, path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

type Row = Record<string, unknown>;
const asOwner = <T>(fn: (q: (sql: string, params: unknown[]) => Promise<Row[]>) => Promise<T>) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn((sql, params) => c.query(sql, params) as Promise<Row[]>);
    await c.query('commit');
    return out;
  });

/** The runs of the tenant, oldest first. */
const runs = () =>
  asOwner((q) =>
    q(
      `select id::text as id, workflow_id::text as workflow_id, record_id::text as record_id,
              status, depth, input from tenant.workflow_runs
        where tenant_id = $1::uuid order by started_at, id`,
      [ws.tenantId],
    ),
  );
const runOf = async (workflowId: string, recordId: string | null) => {
  const found = (await runs()).filter(
    (r) => r.workflow_id === workflowId && (recordId === null || r.record_id === recordId),
  );
  expect(found).toHaveLength(1);
  return found[0] as Row;
};
const stepRuns = (runId: string) =>
  asOwner((q) =>
    q(
      `select id::text as id, step_id::text as step_id, status, outbox_id::text as outbox_id
         from tenant.workflow_step_runs where tenant_id = $1::uuid and run_id = $2::uuid
        order by seq`,
      [ws.tenantId, runId],
    ),
  );
const approvalOf = async (runId: string) => {
  const [row] = await asOwner((q) =>
    q(
      `select id::text as id, state, escalate_outbox_id::text as escalate_outbox_id
         from tenant.workflow_approvals where tenant_id = $1::uuid and run_id = $2::uuid`,
      [ws.tenantId, runId],
    ),
  );
  return row as Row;
};
const outboxRow = async (id: string) => {
  const [row] = await asOwner((q) =>
    q('select processed_at from tenant.outbox where tenant_id = $1::uuid and id = $2::uuid', [
      ws.tenantId,
      id,
    ]),
  );
  return row as Row;
};
/** The notifications of `dedupeKey`, by user. */
const notifications = (dedupeKey: string) =>
  asOwner((q) =>
    q(
      `select user_id::text as user_id, kind, archived_at from tenant.notifications
        where tenant_id = $1::uuid and dedupe_key = $2 order by user_id`,
      [ws.tenantId, dedupeKey],
    ),
  );

/**
 * The wait of `runId` falls due: its delayed job (the outbox row and its pointer in `jobs.due`)
 * is made due now, as the clock would.
 */
async function wakeUp(runId: string): Promise<void> {
  const wait = (await stepRuns(runId)).find((s) => s.step_id === S.wait);
  expect(wait).toMatchObject({ status: 'waiting' });
  await asOwner((q) =>
    q(
      `update tenant.outbox set available_at = now()
        where tenant_id = $1::uuid and id = $2::uuid and processed_at is null`,
      [ws.tenantId, wait?.outbox_id],
    ),
  );
  await withConn('dispatch', 'tenant', (c) =>
    c.query(
      'update jobs.due set run_at = now() where tenant_id = $1::uuid and outbox_id = $2::uuid',
      [ws.tenantId, wait?.outbox_id],
    ),
  );
}

async function saveDeal(name: string): Promise<string> {
  const deal = await ok<{ id: string }>(admin, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead' },
  });
  return deal.id;
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  admin = ws.members.admin;
  const workflowKeys = FEATURE_KEYS.filter((k) => k.startsWith('workflows.'));
  await overrideFeatures(ws.tenantId, {
    ...Object.fromEntries(workflowKeys.map((k) => [k, true])),
    'notifications.inbox': true,
  });
  // Made after the overrides; the engine's own readers first read this tenant after them too.
  app = testApp();
  resetJobs();
  registerServerJobs();
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

describe('the workflow engine together', () => {
  it('a save, a chain, a wait, a notification, an approval, a cancel and an incoming call', async () => {
    // 1. Two saves: each starts "Qualify"; its update starts "Chained" one level deeper.
    const first = await saveDeal('Integrate one');
    const second = await saveDeal('Integrate two');
    await runJobs();
    const run1 = await runOf(W.qualify, first);
    const run2 = await runOf(W.qualify, second);
    for (const [run, dealId] of [
      [run1, first],
      [run2, second],
    ] as const) {
      expect(run).toMatchObject({ status: 'waiting', depth: 1 });
      const chained = await runOf(W.chained, dealId);
      expect(chained).toMatchObject({ status: 'done', depth: 2 });
      const deal = await ok<{ values: Record<string, unknown> }>(admin, 'records.get', {
        typeId: DEAL,
        id: dealId,
      });
      expect(deal.values[PROBABILITY]).toBe(40);
    }

    // 2. The waits fall due: each run notifies the administrators and asks them to approve.
    await wakeUp(run1.id as string);
    await wakeUp(run2.id as string);
    await runJobs();
    for (const run of [run1, run2]) {
      const steps = await stepRuns(run.id as string);
      expect(steps.map((s) => [s.step_id, s.status])).toEqual([
        [S.update, 'done'],
        [S.wait, 'done'],
        [S.notify, 'done'],
        [S.approval, 'waiting'],
      ]);
      const notified = await notifications(steps[2]?.id as string);
      expect(notified).toEqual([
        { user_id: admin.userId, kind: 'workflow.notify', archived_at: null },
      ]);
      const approval = await approvalOf(run.id as string);
      expect(approval.state).toBe('open');
      expect((await outboxRow(approval.escalate_outbox_id as string)).processed_at).toBeNull();
    }
    const open = await ok<{ items: { id: string; title: string }[]; open: number }>(
      admin,
      'approvals.list',
      { filter: 'open' },
    );
    expect(open.open).toBe(2);
    const approval1 = await approvalOf(run1.id as string);
    const approval2 = await approvalOf(run2.id as string);
    expect(open.items.map((i) => i.id).sort()).toEqual(
      [approval1.id as string, approval2.id as string].sort(),
    );
    expect(open.items.find((i) => i.id === approval1.id)?.title).toBe('Approve Integrate one');

    // 3. The administrator approves the first: its run goes on to the approved lane and ends.
    const decided = await ok<{ state: string }>(admin, 'approvals.decide', {
      id: approval1.id,
      decision: 'approve',
      commandId: newId(),
    });
    expect(decided.state).toBe('approved');
    await runJobs();
    const got = await ok<{
      run: { status: string; triggerKind: string; record: { recordId: string } | null };
      steps: { stepId: string; type: string; status: string; output: Record<string, unknown> }[];
    }>(admin, 'workflows.runGet', { runId: run1.id });
    expect(got.run).toMatchObject({
      status: 'done',
      triggerKind: 'record',
      record: { recordId: first },
    });
    expect(got.steps.map((s) => [s.stepId, s.type, s.status])).toEqual([
      [S.update, 'updateRecord', 'done'],
      [S.wait, 'wait', 'done'],
      [S.notify, 'notify', 'done'],
      [S.approval, 'approval', 'done'],
      [S.approved, 'condition', 'done'],
    ]);
    // What each runner wrote is what the history shows: the names agree across the steps.
    expect(got.steps.map((s) => s.output)).toEqual([
      { recordId: first },
      {},
      {},
      { approvalId: approval1.id, decision: 'approved' },
      { branch: 'then' },
    ]);
    expect((await outboxRow(approval1.escalate_outbox_id as string)).processed_at).not.toBeNull();

    // 4. The second run, open at its approval, is cancelled with its jobs and its approval.
    expect(await ok(admin, 'workflows.cancel', { runId: run2.id })).toEqual({ cancelled: 1 });
    const cancelled = await ok<{ run: { status: string }; steps: { status: string }[] }>(
      admin,
      'workflows.runGet',
      { runId: run2.id },
    );
    expect(cancelled.run.status).toBe('cancelled');
    expect(cancelled.steps.map((s) => s.status)).toEqual(['done', 'done', 'done', 'cancelled']);
    expect((await approvalOf(run2.id as string)).state).toBe('cancelled');
    expect((await outboxRow(approval2.escalate_outbox_id as string)).processed_at).not.toBeNull();
    const asked = await notifications(approval2.id as string);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((n) => n.archived_at !== null)).toBe(true);
    const after = await ok<{ items: unknown[]; open: number }>(admin, 'approvals.list', {
      filter: 'open',
    });
    expect(after).toMatchObject({ items: [], open: 0 });
    // Nothing of the cancelled run runs any more.
    await runJobs();
    expect((await runOf(W.qualify, second)).status).toBe('cancelled');

    // 5. An incoming call starts the webhook workflow.
    const hook = await ok<{ id: string; url: string; secret: string }>(
      admin,
      'workflowHooks.create',
      { id: newId(), workflowId: W.incoming },
    );
    expect(hook.url).toMatch(new RegExp(`/api/hooks/${hook.id}$`));
    const body = JSON.stringify({ title: 'From outside', ignored: 1 });
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/hooks/${hook.id}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: signWebhookBody(hook.secret, body, new Date()),
        },
        body,
      }),
    );
    expect(res.status).toBe(202);
    await runJobs();
    const incoming = await runOf(W.incoming, null);
    expect(incoming).toMatchObject({ status: 'done', depth: 1, input: { title: 'From outside' } });
    const listed = await ok<{ items: { id: string; status: string; triggerKind: string }[] }>(
      admin,
      'workflows.runs',
      { workflowId: W.incoming },
    );
    expect(listed.items).toEqual([
      expect.objectContaining({ id: incoming.id, status: 'done', triggerKind: 'webhook' }),
    ]);
  }, 60_000);

  it('one test decides what every kind of trigger may start', () => {
    const body = (objects.find((o) => o.id === W.qualify) as { body: WorkflowBody }).body;
    expect(isStartable(body, 'record')).toBe(true);
    for (const kind of ['button', 'schedule', 'webhook'] as const) {
      expect(isStartable(body, kind)).toBe(false);
    }
    expect(isStartable({ ...body, enabled: false }, 'record')).toBe(false);
    const { start: _start, ...noStart } = body;
    expect(isStartable(noStart, 'record')).toBe(false);
    expect(isStartable(null, 'record')).toBe(false);
    expect(isStartable(undefined, 'webhook')).toBe(false);
  });

  it('the test seams of the engine are reachable from tests only', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '../../src');
    const files = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => ({ path: relative(src, join(src, f)).replaceAll('\\', '/'), text: '' }));
    for (const f of files) f.text = readFileSync(join(src, f.path), 'utf8');
    const offenders = (pattern: RegExp, allowed: string[]) =>
      files.filter((f) => !allowed.includes(f.path) && pattern.test(f.text)).map((f) => f.path);
    // Nothing of the product loads `workflows/testing.ts`, the one writer of the seams.
    expect(offenders(/from '[^']*\/testing\.ts'/, [])).toEqual([]);
    // The seams are written there only: the runtime readers, the test runners, the clock.
    expect(
      offenders(/\b(stepJobHooks|triggerJobHooks|hookReceiveHooks)\.runtime\s*=[^=]/, [
        'workflows/testing.ts',
      ]),
    ).toEqual([]);
    expect(offenders(/\btestRunners\.(set|clear|delete)\(/, ['workflows/testing.ts'])).toEqual([]);
    expect(offenders(/\bsetClock\(/, ['workflows/clock.ts'])).toEqual([]);
  });
});
