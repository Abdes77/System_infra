// The run procedures of `workflows.*` (docs/design/part-08.md 2.32, 2.36, 2.40, 4.5; step T08ES11):
// `list` gives the published workflows with their runs of 7 days and the month's usage against the
// four limits; `runs` pages the runs newest first with filters; `runGet` gives a run and its steps,
// each step's output reduced to identifiers, the branch and the status (never a value, a record id
// only when the caller's store reads the record); `cancel` ends one run or every open run of a
// workflow with their queued and waiting jobs and open approvals; `retry` starts a failed run's step
// again; `start` runs a published, enabled button workflow for any member, with the rules of 2.36
// (roles, a readable record of the trigger's type) and the month's limit, once per `commandId`.
// Runs go through the API and the jobs (`runJobsUntilIdle`).
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { reducedOutput } from '../../src/procedures/workflows.ts';
import { testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import {
  clearTestStepRunners,
  setStepRuntime,
  setTestStepRunner,
} from '../../src/workflows/testing.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  configureJobs({});
});

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** Reads, creates and updates every deal: the role of the service-role workflows. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e821';
/** Holds `config.edit.workflows`; reads won deals only and never their amount. */
const AUDITOR_ROLE = '0190f300-0000-7000-8000-00000000e822';
const seedActor = { userId: null, staffId: null, requestId: 'workflows-procedures-seed' };
const SECRET_AMOUNT = 987_654;
const SECRET_TEXT = 'Peek secret value';

const roles: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_proc_bot',
    rev: 1,
    body: {
      name: { en: 'Workflow bot' },
      grants: {},
      rules: {
        [DEAL]: { read: { allow: true }, create: { allow: true }, update: { allow: true } },
      },
    },
  } as ConfigObject,
  {
    id: AUDITOR_ROLE,
    kind: 'role',
    key: 'x_wf_proc_auditor',
    rev: 1,
    body: {
      name: { en: 'Workflow auditor' },
      grants: { 'config.edit.workflows': true },
      rules: {
        [DEAL]: {
          read: {
            allow: true,
            when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
          },
          fields: { [AMOUNT]: 'hidden' },
        },
      },
    },
  } as ConfigObject,
];

const W = {
  click: newId(),
  peek: newId(),
  wait: newId(),
  approve: newId(),
  fail: newId(),
  roles: newId(),
  bare: newId(),
  off: newId(),
  rec: newId(),
  bot: newId(),
};
type Key = keyof typeof W;
const S = Object.fromEntries(Object.keys(W).map((k) => [k, newId()])) as Record<Key, string>;
const NAMES: Record<Key, string> = {
  click: 'Mark clicked',
  peek: 'Peek',
  wait: 'Wait a day',
  approve: 'Ask the admins',
  fail: 'Nameless copy',
  roles: 'Sales only',
  bare: 'No record',
  off: 'Switched off',
  rec: 'On delete',
  bot: 'As the bot',
};
const condition = (k: Key) => [{ id: S[k], type: 'condition', when: { formula: '1 = 1' } }];
const asTrigger = { kind: 'trigger' };
const asBot = { kind: 'role', roleId: BOT_ROLE };
const onDeals = { kind: 'button', typeId: DEAL };

function workflow(
  k: Key,
  steps: unknown[],
  runAs: Record<string, unknown> = asTrigger,
  trigger: Record<string, unknown> = onDeals,
  extra: Record<string, unknown> = {},
): ConfigObject {
  return {
    id: W[k],
    kind: 'workflow',
    key: `x_wf_proc_${k}`,
    rev: 1,
    body: { name: { en: NAMES[k] }, enabled: true, start: S[k], trigger, runAs, steps, ...extra },
  } as ConfigObject;
}

const workflows: ConfigObject[] = [
  workflow('click', [
    {
      id: S.click,
      name: { en: 'Write the description' },
      type: 'updateRecord',
      target: { kind: 'trigger' },
      values: { [DESCRIPTION]: { formula: '"clicked"' } },
    },
  ]),
  workflow(
    'peek',
    [
      {
        id: S.peek,
        type: 'createRecord',
        typeId: DEAL,
        values: { [NAME]: { formula: '"Peek copy"' } },
      },
    ],
    asBot,
  ),
  workflow('wait', [{ id: S.wait, type: 'wait', hours: 24 }]),
  workflow('approve', [
    {
      id: S.approve,
      type: 'approval',
      approvers: { roles: [ROLE_IDS.admin] },
      mode: 'any',
      title: { en: 'Approve {record}' },
    },
  ]),
  workflow('fail', [
    { id: S.fail, type: 'createRecord', typeId: DEAL, values: { [STAGE]: { formula: 'stage' } } },
  ]),
  workflow('roles', condition('roles'), asTrigger, { ...onDeals, roles: [ROLE_IDS.sales] }),
  workflow('bare', condition('bare'), asTrigger, { kind: 'button' }),
  workflow('off', condition('off'), asTrigger, onDeals, { enabled: false }),
  workflow('rec', condition('rec'), asTrigger, { kind: 'record', typeId: DEAL, on: ['deleted'] }),
  workflow('bot', condition('bot'), asBot),
];

interface RunItem {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerKind: string;
  status: string;
  depth: number;
  startedAt: string;
  finishedAt: string | null;
  errorCode: string | null;
  errorStep: string | null;
  record: { typeId: string; recordId: string; label: string } | null;
  startedBy: { id: string; name: string } | null;
}
interface StepItem {
  id: string;
  stepId: string;
  name: string;
  type: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  waitUntil: string | null;
  output: Record<string, unknown>;
}
interface ListAnswer {
  items: {
    id: string;
    key: string;
    name: string;
    triggerKind: string;
    enabled: boolean;
    runs7d: number;
    failed7d: number;
    open: number;
  }[];
  usage: {
    month: { runs: number; calls: number; skippedLimit: number; skippedChain: number };
    today: { emails: number };
    limits: Record<string, number>;
  };
}

type Who = 'admin' | 'sales' | 'viewer' | 'auditor';
let ws: Workspace;
let adminStore: RecordStore;
const appOf = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let app = appOf();
const sessionOf = (who: Who) => (who === 'auditor' ? ws.mover : ws.members[who]).session;
const call = async <T = unknown>(who: Who, path: string, input?: unknown) =>
  (await app.as(sessionOf(who), ws.host).call(path, input)) as { status: number; data: T };
const ok = async <T>(who: Who, path: string, input?: unknown): Promise<T> => {
  const res = await call<T>(who, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const codeOf = (data: unknown) => (data as { code?: string } | undefined)?.code;
const issueCodes = (data: unknown) =>
  ((data as { data?: { issues?: { code: string }[] } }).data?.issues ?? []).map((i) => i.code);
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

const asOwner = (sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, [ws.tenantId, ...params]);
    await c.query('commit');
    return rows;
  });
const runCount = async () =>
  Number(
    (await asOwner('select count(*)::int as n from tenant.workflow_runs where tenant_id = $1'))[0]
      ?.n,
  );
const runRow = async (runId: string) =>
  (
    await asOwner(
      'select * from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid',
      [runId],
    )
  )[0] as Record<string, unknown>;
const stepRows = (runId: string) =>
  asOwner(
    `select s.*, o.processed_at as job_processed_at from tenant.workflow_step_runs s
       left join tenant.outbox o on o.tenant_id = s.tenant_id and o.id = s.outbox_id
      where s.tenant_id = $1::uuid and s.run_id = $2::uuid order by s.seq`,
    [runId],
  );

/** A deal made by the admin (owner and creator). */
async function deal(name: string, stage = 'lead', amount?: number) {
  return adminStore.create(DEAL, {
    values: {
      [NAME]: name,
      [STAGE]: stage,
      ...(amount !== undefined ? { [AMOUNT]: { amount, currency: 'EUR' } } : {}),
    } as never,
  });
}

const start = (who: Who, k: Key, recordId?: string, commandId = newId()) =>
  call<{ runId: string }>(who, 'workflows.start', {
    workflowId: W[k],
    ...(recordId !== undefined ? { recordId } : {}),
    commandId,
  });
const started = async (who: Who, k: Key, recordId?: string): Promise<string> => {
  const res = await start(who, k, recordId);
  expect(res.status, `${k} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data.runId;
};

beforeAll(async () => {
  ws = await crmWorkspace('standard', [...roles, ...workflows]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.approvals': true });
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR_ROLE]);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  app = appOf();
  adminStore = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.admin.userId, roleId: null },
      'wf-procedures-test',
    )
  ).store;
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

describe('workflows.start', () => {
  it('answers the run of a button click; the same commandId answers the same run and starts nothing', async () => {
    const target = await deal('Start deal');
    const commandId = newId();
    const first = await start('admin', 'click', target.id, commandId);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const { runId } = first.data;
    expect(Object.keys(first.data)).toEqual(['runId']);
    expect(await runRow(runId)).toMatchObject({
      workflow_id: W.click,
      trigger_kind: 'button',
      trigger_key: `btn:${commandId}`,
      type_id: DEAL,
      record_id: target.id,
      started_by: ws.members.admin.userId,
      principal_kind: 'user',
      principal_user_id: ws.members.admin.userId,
      depth: 1,
    });
    const count = await runCount();
    const again = await start('admin', 'click', target.id, commandId);
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    expect(again.data).toEqual({ runId });
    expect(await runCount()).toBe(count);
    // Another member with the same command id: refused, nothing started.
    const other = await start('sales', 'click', target.id, commandId);
    expect(other.status, JSON.stringify(other.data)).toBe(409);
    expect(codeOf(other.data)).toBe('CONFLICT');
    expect(JSON.stringify(other.data)).not.toContain(runId);
    expect(await runCount()).toBe(count);
    // Any member starts a button workflow, also one without a record.
    const bare = await started('viewer', 'bare');
    expect(await runRow(bare)).toMatchObject({
      type_id: null,
      record_id: null,
      started_by: ws.members.viewer.userId,
    });
    await runJobs();
    expect((await adminStore.get(DEAL, target.id))?.values[DESCRIPTION]).toBe('clicked');
  }, 60_000);

  it('answers NOT_FOUND unless the workflow is a published, enabled button workflow of the clicker’s roles with its keys on', async () => {
    const target = await deal('Not found deal');
    const count = await runCount();
    for (const [label, workflowId, who = 'admin'] of [
      ['unknown', newId()],
      ['record trigger', W.rec],
      ['disabled', W.off],
      ['unknown, of a viewer', newId(), 'viewer'],
      ['viewer without the trigger role', W.roles, 'viewer'],
    ] as [string, string, Who?][]) {
      const res = await call(who, 'workflows.start', {
        workflowId,
        recordId: target.id,
        commandId: newId(),
      });
      expect(res.status, label).toBe(404);
      expect(codeOf(res.data), label).toBe('NOT_FOUND');
    }
    // A key the body needs switched off after publishing.
    await overrideFeatures(ws.tenantId, { 'workflows.approvals': false });
    try {
      app = appOf();
      const res = await start('admin', 'approve', target.id);
      expect(res.status, JSON.stringify(res.data)).toBe(404);
      expect(codeOf(res.data)).toBe('NOT_FOUND');
    } finally {
      await overrideFeatures(ws.tenantId, { 'workflows.approvals': true });
      app = appOf();
    }
    expect(await runCount()).toBe(count);
  }, 60_000);

  it('answers FORBIDDEN for a record the clicker cannot read (also as a service role) and for a record of another type', async () => {
    const lead = await deal('Forbidden lead');
    const won = await deal('Forbidden won', 'won');
    const company = await adminStore.create(COMPANY, {
      values: { [COMPANY_NAME]: 'Forbidden company' } as never,
    });
    const count = await runCount();
    const refusals: [string, Who, Key, string | undefined][] = [
      ['auditor on a lead they cannot read', 'auditor', 'click', lead.id],
      ['auditor on a lead, service-role workflow', 'auditor', 'bot', lead.id],
      ['a company on a deal button', 'admin', 'click', company.id],
      ['an unknown record', 'admin', 'click', newId()],
      ['a record on a button without a type', 'admin', 'bare', lead.id],
    ];
    for (const [label, who, k, recordId] of refusals) {
      const res = await start(who, k, recordId);
      expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(403);
      expect(codeOf(res.data), label).toBe('FORBIDDEN');
      expect(JSON.stringify(res.data), label).not.toContain('Forbidden');
    }
    // A clicker who may not read the trigger's type at all (no role): FORBIDDEN, not an error.
    await setUserRoles(ws.db, seedActor, ws.mover.userId, []);
    try {
      for (const k of ['click', 'bot'] as const) {
        const res = await start('auditor', k, won.id);
        expect(res.status, `${k} without a role: ${JSON.stringify(res.data)}`).toBe(403);
        expect(codeOf(res.data), k).toBe('FORBIDDEN');
      }
    } finally {
      await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR_ROLE]);
    }
    expect(await runCount()).toBe(count);
    // The holder of the role, and a reader of the record, start them.
    await started('sales', 'roles', lead.id);
    await started('auditor', 'bot', won.id);
    await started('auditor', 'click', won.id);
    expect(await runCount()).toBe(count + 3);
  }, 60_000);

  it('answers VALIDATION limit_runs over the month’s runs; skippedLimit rises', async () => {
    const target = await deal('Limit deal');
    const before = await ok<ListAnswer>('admin', 'workflows.list');
    await setLimits(ws.tenantId, { 'workflows.runsPerMonth': before.usage.month.runs });
    try {
      app = appOf();
      const count = await runCount();
      const res = await start('admin', 'click', target.id);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(codeOf(res.data)).toBe('VALIDATION');
      expect(issueCodes(res.data)).toEqual(['limit_runs']);
      expect(await runCount()).toBe(count);
      const after = await ok<ListAnswer>('admin', 'workflows.list');
      expect(after.usage.month.runs).toBe(before.usage.month.runs);
      expect(after.usage.month.skippedLimit).toBe(before.usage.month.skippedLimit + 1);
      expect(after.usage.limits.runsPerMonth).toBe(before.usage.month.runs);
    } finally {
      await setLimits(ws.tenantId, { 'workflows.runsPerMonth': 100_000 });
      app = appOf();
    }
    await started('admin', 'click', target.id);
  }, 60_000);
});

describe('workflows.list', () => {
  it('gives each published workflow with its runs of 7 days, failed and open, and the usage against the limits', async () => {
    const target = await deal('List deal');
    await started('admin', 'fail', target.id);
    await started('admin', 'wait', target.id);
    await runJobs();
    const listed = await ok<ListAnswer>('admin', 'workflows.list');
    const byId = new Map(listed.items.map((i) => [i.id, i]));
    for (const k of Object.keys(W) as Key[]) {
      expect(byId.get(W[k]), k).toMatchObject({
        key: `x_wf_proc_${k}`,
        name: NAMES[k],
        enabled: k !== 'off',
        triggerKind: k === 'rec' ? 'record' : 'button',
      });
    }
    const counts = await asOwner(
      `select workflow_id::text as id, count(*)::int as runs,
              count(*) filter (where status = 'failed')::int as failed,
              count(*) filter (where status in ('running', 'waiting', 'paused'))::int as open
         from tenant.workflow_runs where tenant_id = $1::uuid group by workflow_id`,
    );
    for (const c of counts) {
      expect(byId.get(String(c.id)), String(c.id)).toMatchObject({
        runs7d: c.runs,
        failed7d: c.failed,
        open: c.open,
      });
    }
    expect(byId.get(W.fail)?.failed7d).toBeGreaterThan(0);
    expect(byId.get(W.wait)?.open).toBeGreaterThan(0);
    expect(byId.get(W.off)).toMatchObject({ runs7d: 0, failed7d: 0, open: 0 });
    // The usage of the month and of today, from the usage rows.
    const [sums] = await asOwner(
      `select coalesce(sum(runs), 0)::int as runs, coalesce(sum(calls), 0)::int as calls,
              coalesce(sum(skipped_limit), 0)::int as "skippedLimit",
              coalesce(sum(skipped_chain), 0)::int as "skippedChain"
         from tenant.workflow_usage where tenant_id = $1::uuid
          and day >= date_trunc('month', (now() at time zone 'utc'))::date`,
    );
    expect(listed.usage.month).toEqual(sums);
    expect(listed.usage.month.runs).toBe(await runCount());
    expect(listed.usage.today).toEqual({ emails: 0 });
    expect(Object.keys(listed.usage.limits).sort()).toEqual(
      ['active', 'callsPerMonth', 'emailsPerDay', 'runsPerMonth'].sort(),
    );
    expect(listed.usage.limits).toMatchObject({
      callsPerMonth: 5000,
      emailsPerDay: 200,
      active: 50,
    });
  }, 60_000);
});

describe('workflows.runs and workflows.runGet', () => {
  it('runs: newest first in pages after the cursor, by workflow and by status', async () => {
    const target = await deal('Paging deal');
    for (let i = 0; i < 5; i += 1) await started('admin', 'click', target.id);
    await runJobs();
    const all = await ok<{ items: RunItem[]; nextCursor: string | null }>(
      'admin',
      'workflows.runs',
      {
        workflowId: W.click,
        limit: 50,
      },
    );
    expect(all.items.length).toBeGreaterThanOrEqual(5);
    expect(all.items.every((r) => r.workflowId === W.click)).toBe(true);
    expect(all.nextCursor).toBeNull();
    for (let i = 1; i < all.items.length; i += 1) {
      const [a, b] = [all.items[i - 1] as RunItem, all.items[i] as RunItem];
      expect(a.startedAt >= b.startedAt, 'newest first').toBe(true);
    }
    const paged: RunItem[] = [];
    let cursor: string | null | undefined;
    for (let page = 0; page < 20; page += 1) {
      const res: { items: RunItem[]; nextCursor: string | null } = await ok(
        'admin',
        'workflows.runs',
        { workflowId: W.click, limit: 2, ...(cursor ? { cursor } : {}) },
      );
      expect(res.items.length).toBeLessThanOrEqual(2);
      paged.push(...res.items);
      cursor = res.nextCursor;
      if (!cursor) break;
    }
    expect(paged.map((r) => r.id)).toEqual(all.items.map((r) => r.id));
    // A run as the history shows it.
    expect(all.items[0]).toEqual({
      id: expect.any(String),
      workflowId: W.click,
      workflowName: NAMES.click,
      triggerKind: 'button',
      status: 'done',
      depth: 1,
      startedAt: expect.any(String),
      finishedAt: expect.any(String),
      errorCode: null,
      errorStep: null,
      record: { typeId: DEAL, recordId: target.id, label: 'Paging deal' },
      startedBy: { id: ws.members.admin.userId, name: expect.any(String) },
    });
    // By status, over every workflow.
    const failed = await ok<{ items: RunItem[] }>('admin', 'workflows.runs', {
      status: 'failed',
      limit: 50,
    });
    expect(failed.items.length).toBeGreaterThan(0);
    expect(failed.items.every((r) => r.status === 'failed')).toBe(true);
    const none = await ok<{ items: RunItem[] }>('admin', 'workflows.runs', { workflowId: newId() });
    expect(none).toEqual({ items: [], nextCursor: null });
    const bad = await call('admin', 'workflows.runs', { cursor: 'not-a-cursor' });
    expect(bad.status).toBe(422);
    expect(issueCodes(bad.data)).toEqual(['invalid']);
  }, 60_000);

  it('gives the record and its label only to a caller who reads it; startedBy is the id and the name', async () => {
    const lead = await deal('Hidden lead');
    const won = await deal('Visible won', 'won');
    const hiddenRun = await started('admin', 'click', lead.id);
    const shownRun = await started('admin', 'click', won.id);
    await runJobs();
    const page = await ok<{ items: RunItem[] }>('auditor', 'workflows.runs', {
      workflowId: W.click,
      limit: 50,
    });
    const byId = new Map(page.items.map((r) => [r.id, r]));
    expect(byId.get(hiddenRun)?.record).toBeNull();
    expect(byId.get(shownRun)?.record).toEqual({
      typeId: DEAL,
      recordId: won.id,
      label: 'Visible won',
    });
    expect(JSON.stringify(page)).not.toContain('Hidden lead');
    expect(JSON.stringify(page)).not.toContain(lead.id);
    for (const run of page.items) {
      expect(Object.keys(run.startedBy ?? {}).sort()).toEqual(['id', 'name']);
      expect(run.startedBy?.name ?? '').not.toContain('@');
    }
    const got = await ok<{ run: RunItem; steps: StepItem[] }>('auditor', 'workflows.runGet', {
      runId: hiddenRun,
    });
    expect(got.run.record).toBeNull();
    expect(got.steps).toEqual([
      {
        id: expect.any(String),
        stepId: S.click,
        name: 'Write the description',
        type: 'updateRecord',
        status: 'done',
        startedAt: expect.any(String),
        finishedAt: expect.any(String),
        errorCode: null,
        waitUntil: null,
        // The record id only for a reader of the record.
        output: {},
      },
    ]);
    expect(JSON.stringify(got)).not.toContain(lead.id);
    const asAdmin = await ok<{ run: RunItem; steps: StepItem[] }>('admin', 'workflows.runGet', {
      runId: hiddenRun,
    });
    expect(asAdmin.run.record).toEqual({ typeId: DEAL, recordId: lead.id, label: 'Hidden lead' });
    expect(asAdmin.steps[0]?.output).toEqual({ recordId: lead.id });
    const missing = await call('admin', 'workflows.runGet', { runId: newId() });
    expect(missing.status).toBe(404);
    expect(codeOf(missing.data)).toBe('NOT_FOUND');
  }, 60_000);

  it('TUI04S01: startedBy of a record trigger’s run is null for a caller who can read neither its record nor every record of the type', async () => {
    const lead = await deal('Starter lead');
    const won = await deal('Starter won', 'won');
    const gone = await deal('Starter gone', 'won');
    await adminStore.remove(DEAL, gone.id, { expectedVersion: gone.version });
    const person = ws.members.sales.userId;
    const base = await started('admin', 'click', won.id);
    /** A finished run of `kind` on `recordId`, as the engine writes one, started by the seller. */
    const seedRun = async (kind: string, recordId: string | null): Promise<string> => {
      const id = newId();
      await asOwner(
        `insert into tenant.workflow_runs
           (tenant_id, id, workflow_id, def_hash, config_version, trigger_kind, trigger_key,
            type_id, record_id, record_version, event, started_by, principal_kind,
            principal_user_id, status, finished_at)
         select tenant_id, $2::uuid, workflow_id, def_hash, config_version, $3, $2::text,
                case when $4::uuid is null then null else $5::uuid end, $4::uuid,
                case when $3 = 'record' then 1 end, case when $3 = 'record' then 'created' end,
                $6::uuid, 'user', $6::uuid, 'done', now()
           from tenant.workflow_runs where tenant_id = $1::uuid and id = $7::uuid`,
        [id, kind, recordId, DEAL, person, base],
      );
      return id;
    };
    const kinds = ['record', 'schedule', 'button', 'webhook'] as const;
    // [who, the record, who may be told the person of a run of a record trigger]
    const cases: [string, Who, string, boolean][] = [
      ['reads the record', 'auditor', won.id, true],
      ['reads the type under a condition, not this record', 'auditor', lead.id, false],
      ['reads the type under a condition, the record is deleted', 'auditor', gone.id, false],
      ['reads every record, this one', 'admin', lead.id, true],
      ['reads every record, but this one is deleted', 'admin', gone.id, true],
    ];
    const runs = new Map<string, string>();
    for (const recordId of [won.id, lead.id, gone.id]) {
      for (const kind of kinds) runs.set(`${kind}/${recordId}`, await seedRun(kind, recordId));
    }
    for (const [label, who, recordId, told] of cases) {
      const page = await ok<{ items: RunItem[] }>(who, 'workflows.runs', { limit: 50 });
      for (const kind of kinds) {
        const at = `${label}, ${kind}`;
        const runId = runs.get(`${kind}/${recordId}`) as string;
        const listed = page.items.find((r) => r.id === runId);
        const got = await ok<{ run: RunItem }>(who, 'workflows.runGet', { runId });
        expect(listed, at).toEqual(got.run);
        // The run itself stays visible, whoever asks.
        expect(got.run, at).toMatchObject({ id: runId, triggerKind: kind, status: 'done' });
        if (kind === 'record' && !told) {
          expect(got.run.startedBy, at).toBeNull();
          expect(got.run.record, at).toBeNull();
          expect(JSON.stringify(got), at).not.toContain(person);
        } else {
          expect(got.run.startedBy, at).toEqual({ id: person, name: expect.any(String) });
        }
      }
    }
  }, 60_000);

  it('runGet gives no value of a step’s output: not of a field hidden from the caller, nor any other', async () => {
    const won = await deal('Peek won', 'won', SECRET_AMOUNT);
    // The step's stored output holds values the run's principal read (as a connector's declared
    // outputs would): the amount the auditor may not see and a text.
    setTestStepRunner('createRecord', async () => ({
      kind: 'done',
      output: {
        recordId: won.id,
        amount: SECRET_AMOUNT,
        [AMOUNT]: { amount: SECRET_AMOUNT, currency: 'EUR' },
        name: SECRET_TEXT,
        branch: SECRET_TEXT,
        status: SECRET_TEXT,
      },
    }));
    let runId: string;
    try {
      runId = await started('admin', 'peek', won.id);
      await runJobs();
    } finally {
      clearTestStepRunners();
    }
    const [stored] = await stepRows(runId);
    expect(JSON.stringify(stored?.output)).toContain(String(SECRET_AMOUNT));
    for (const who of ['auditor', 'admin'] as const) {
      const got = await ok<{ run: RunItem; steps: StepItem[] }>(who, 'workflows.runGet', {
        runId,
      });
      expect(got.steps).toHaveLength(1);
      expect(got.steps[0]).toMatchObject({ stepId: S.peek, type: 'createRecord', name: '' });
      // The auditor reads the won deal (not its amount): its id, and nothing else.
      expect(got.steps[0]?.output, who).toEqual({ recordId: won.id });
      const text = JSON.stringify(got);
      expect(text, who).not.toContain(String(SECRET_AMOUNT));
      expect(text, who).not.toContain(SECRET_TEXT);
    }
  }, 60_000);

  it('reducedOutput keeps per step type only identifiers, the branch and the status', () => {
    const all = (_: string) => true;
    const none = (_: string) => false;
    const id = newId();
    expect(reducedOutput('condition', { branch: 'then', extra: 'x' }, all)).toEqual({
      branch: 'then',
    });
    expect(reducedOutput('condition', { branch: 'secret' }, all)).toEqual({});
    expect(
      reducedOutput('approval', { approvalId: id, decision: 'approved', approvers: 3 }, all),
    ).toEqual({ approvalId: id, decision: 'approved' });
    expect(reducedOutput('updateRecord', { recordId: id, skipped: true }, all)).toEqual({
      recordId: id,
      skipped: true,
    });
    expect(reducedOutput('updateRecord', { recordId: id, skipped: true }, none)).toEqual({
      skipped: true,
    });
    expect(reducedOutput('createRecord', { recordId: 'not an id' }, all)).toEqual({});
    expect(reducedOutput('email', { email: 'sent', sent: 2 }, all)).toEqual({ email: 'sent' });
    expect(reducedOutput('email', { email: 'Some text value' }, all)).toEqual({});
    expect(reducedOutput('callConnector', { status: 200, total: 9, name: 'x' }, all)).toEqual({
      status: 200,
    });
    expect(reducedOutput('callConnector', { status: 'secret' }, all)).toEqual({});
    expect(reducedOutput('wait', { waited: false }, all)).toEqual({ waited: false });
    expect(reducedOutput('notify', { recipients: 2, notified: 2 }, all)).toEqual({});
    expect(reducedOutput('unknown', { recordId: id, branch: 'then' }, all)).toEqual({});
  });
});

describe('workflows.cancel', () => {
  it('cancels a run whose step is queued: its job is taken back and never runs', async () => {
    const target = await deal('Queued deal');
    const runId = await started('admin', 'click', target.id);
    const [queued] = await stepRows(runId);
    expect(queued).toMatchObject({ status: 'queued', job_processed_at: null });
    expect(await ok('admin', 'workflows.cancel', { runId })).toEqual({ cancelled: 1 });
    expect(await runRow(runId)).toMatchObject({ status: 'cancelled' });
    const [step] = await stepRows(runId);
    expect(step?.status).toBe('cancelled');
    expect(step?.job_processed_at).not.toBeNull();
    await runJobs();
    expect(await runRow(runId)).toMatchObject({ status: 'cancelled' });
    expect((await adminStore.get(DEAL, target.id))?.values[DESCRIPTION] ?? null).toBeNull();
    // Already over: nothing more to cancel.
    expect(await ok('admin', 'workflows.cancel', { runId })).toEqual({ cancelled: 0 });
  }, 60_000);

  it('cancels a waiting run: runGet shows when it wakes, and the wake job is taken back', async () => {
    const target = await deal('Waiting deal');
    const runId = await started('admin', 'wait', target.id);
    await runJobs();
    expect(await runRow(runId)).toMatchObject({ status: 'waiting' });
    const got = await ok<{ run: RunItem; steps: StepItem[] }>('admin', 'workflows.runGet', {
      runId,
    });
    expect(got.run.status).toBe('waiting');
    expect(got.steps[0]).toMatchObject({ status: 'waiting', type: 'wait' });
    const wake = Date.parse(got.steps[0]?.waitUntil ?? '');
    expect(wake).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    expect(await ok('admin', 'workflows.cancel', { runId })).toEqual({ cancelled: 1 });
    const [step] = await stepRows(runId);
    expect(step?.status).toBe('cancelled');
    expect(step?.job_processed_at).not.toBeNull();
  }, 60_000);

  it('cancels every open run of a workflow, their open approvals with them', async () => {
    const target = await deal('Approval deal');
    const runs = [await started('admin', 'approve', target.id)];
    runs.push(await started('sales', 'approve', target.id));
    await runJobs();
    const approvals = () =>
      asOwner(
        `select state from tenant.workflow_approvals
          where tenant_id = $1::uuid and run_id = any($2::uuid[])`,
        [runs],
      );
    expect((await approvals()).map((a) => a.state)).toEqual(['open', 'open']);
    const done = await started('admin', 'click', target.id);
    await runJobs();
    expect(await ok('admin', 'workflows.cancel', { workflowId: W.approve })).toEqual({
      cancelled: 2,
    });
    for (const runId of runs) expect(await runRow(runId)).toMatchObject({ status: 'cancelled' });
    expect((await approvals()).map((a) => a.state)).toEqual(['cancelled', 'cancelled']);
    expect(await ok('admin', 'workflows.cancel', { workflowId: W.approve })).toEqual({
      cancelled: 0,
    });
    // A run that is done, and a workflow without runs: nothing cancelled; an unknown run: NOT_FOUND.
    expect(await ok('admin', 'workflows.cancel', { runId: done })).toEqual({ cancelled: 0 });
    expect(await runRow(done)).toMatchObject({ status: 'done' });
    expect(await ok('admin', 'workflows.cancel', { workflowId: newId() })).toEqual({
      cancelled: 0,
    });
    const missing = await call('admin', 'workflows.cancel', { runId: newId() });
    expect(missing.status).toBe(404);
    const both = await call('admin', 'workflows.cancel', { runId: done, workflowId: W.click });
    expect(both.status).toBe(400);
  }, 60_000);
});

describe('workflows.retry', () => {
  it('starts the failed step of a failed run again; any other run is not_failed', async () => {
    const target = await deal('Retry deal');
    const runId = await started('admin', 'fail', target.id);
    await runJobs();
    expect(await runRow(runId)).toMatchObject({ status: 'failed', error_code: 'invalid_value' });
    expect(await ok('admin', 'workflows.retry', { runId })).toEqual({ ok: true });
    expect(await runRow(runId)).toMatchObject({ status: 'running', error_code: null });
    const steps = await stepRows(runId);
    expect(steps.map((s) => [s.seq, s.status])).toEqual([
      [1, 'failed'],
      [2, 'queued'],
    ]);
    await runJobs();
    expect(await runRow(runId)).toMatchObject({ status: 'failed' });
    const got = await ok<{ steps: StepItem[] }>('admin', 'workflows.runGet', { runId });
    expect(got.steps.map((s) => s.status)).toEqual(['failed', 'failed']);
    // A run that is not failed.
    const done = await started('admin', 'click', target.id);
    await runJobs();
    const refused = await call('admin', 'workflows.retry', { runId: done });
    expect(refused.status).toBe(422);
    expect(issueCodes(refused.data)).toEqual(['not_failed']);
    expect(await runRow(done)).toMatchObject({ status: 'done' });
    const missing = await call('admin', 'workflows.retry', { runId: newId() });
    expect(missing.status).toBe(404);
  }, 60_000);
});

describe('the feature and the grant', () => {
  it('answers FORBIDDEN without config.edit.workflows (start stays open to members), NOT_FOUND without workflows.core', async () => {
    const target = await deal('Gate deal');
    const runId = await started('admin', 'click', target.id);
    const edits: [string, unknown][] = [
      ['workflows.list', undefined],
      ['workflows.runs', {}],
      ['workflows.runGet', { runId }],
      ['workflows.cancel', { runId }],
      ['workflows.retry', { runId }],
    ];
    for (const who of ['viewer', 'sales'] as const) {
      for (const [path, input] of edits) {
        const res = await call(who, path, input);
        expect(res.status, `${who} ${path}`).toBe(403);
        expect(codeOf(res.data), `${who} ${path}`).toBe('FORBIDDEN');
      }
    }
    expect(await runRow(runId)).toMatchObject({ status: 'running' });
    // The auditor holds the grant alone.
    expect((await call('auditor', 'workflows.runGet', { runId })).status).toBe(200);
    await overrideFeatures(ws.tenantId, { 'workflows.core': false });
    try {
      app = appOf();
      for (const [path, input] of [
        ...edits,
        ['workflows.start', { workflowId: W.click, recordId: target.id, commandId: newId() }],
      ] as [string, unknown][]) {
        const res = await call('admin', path, input);
        expect(res.status, path).toBe(404);
        expect(codeOf(res.data), path).toBe('NOT_FOUND');
      }
    } finally {
      await overrideFeatures(ws.tenantId, { 'workflows.core': true });
      app = appOf();
    }
    await runJobs();
  }, 60_000);
});
