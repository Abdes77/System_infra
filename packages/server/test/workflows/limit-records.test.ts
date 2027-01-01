// H1: a workflow's `createRecord` step asks the quota `records.count` as `records.create` does. At a
// used-up limit the step ends `limit_records`, which the run shows in words, and no record is added;
// a step whose record was written before its job was cut off still gets that record.

import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { registerServerJobs } from '../../src/jobs/index.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const BOT_ROLE = '0190f300-0000-7000-8000-00000000e4b1';
const STEP = newId();
const WF = newId();
const objects = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_lr_bot',
    rev: 1,
    body: {
      name: { en: 'Bot' },
      grants: {},
      rules: { [DEAL]: { read: { allow: true }, create: { allow: true } } },
    },
  },
  {
    id: WF,
    kind: 'workflow',
    key: 'x_lr_copy',
    rev: 1,
    body: {
      name: { en: 'Copy' },
      enabled: true,
      start: STEP,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'role', roleId: BOT_ROLE },
      steps: [
        {
          id: STEP,
          type: 'createRecord',
          typeId: DEAL,
          values: { [NAME]: { formula: '"Copy of " & name' }, [STAGE]: { formula: 'stage' } },
        },
      ],
    },
  },
] as unknown as ConfigObject[];

let ws: Workspace;
const kept = setQuotaUsage(quotaUsageCache());

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
}, 120_000);

afterAll(async () => {
  setQuotaUsage(kept);
  setStepRuntime(null);
  await closeJobsHarness();
  resetJobs();
}, 30_000);

/**
 * The quota: 6,000 records allowed, 6,001 measured; enforced, or only observed. Above 5,000 the
 * measure is what counts; the exact number of a small limit is `limits/exact-count.test.ts`.
 */
async function fill(enforce: 0 | 1): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [ws.tenantId, JSON.stringify({ 'records.count': 6000, 'limits.enforce': enforce })],
    );
    await c.query(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, (now() at time zone 'UTC')::date, 'records', 6001)
       on conflict (tenant_id, day, metric) do update set value = 6001`,
      [ws.tenantId],
    );
  });
  setQuotaUsage(quotaUsageCache());
  setStepRuntime(runtimeReader());
}

const adminStore = async () =>
  (await principalOf(ws.db, { kind: 'user', userId: ws.members.admin.userId, roleId: null }, 'lr'))
    .store;

/** A deal called `name`, and a run of the copying workflow started on it. */
async function started(name: string): Promise<string> {
  const deal = await (await adminStore()).create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead' } as never,
  });
  const run = await startRun(
    ws.db,
    null,
    {
      workflowId: WF,
      trigger: { kind: 'button', recordId: deal.id, commandId: newId() },
      startedBy: ws.members.admin.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in run)) throw new Error(JSON.stringify(run));
  return run.runId;
}
const work = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
const copiesOf = async (name: string) =>
  (await (await adminStore()).list({ typeId: DEAL, limit: 100 })).rows.filter(
    (r) => (r.values as Record<string, unknown>)[NAME] === `Copy of ${name}`,
  );
const runOf = async (runId: string) => {
  const [run] = await ws.db.read((tx) =>
    tx.query<{ status: string; error_code: string | null; step: string | null; command: string }>(
      `select r.status, r.error_code, s.error_code as step, s.command_id::text as command
         from tenant.workflow_runs r
         join tenant.workflow_step_runs s on s.tenant_id = r.tenant_id and s.run_id = r.id
        where r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [tx.tenantId, runId],
    ),
  );
  return run;
};

it('adds no record at a used-up limit, where records.create answers 402, and says why', async () => {
  await fill(1);
  const refused = await testApp()
    .as(ws.members.admin.session, ws.host)
    .call('records.create', { typeId: DEAL, values: { [NAME]: 'Too many', [STAGE]: 'lead' } });
  expect(refused.status).toBe(402);

  const runId = await started('First');
  await work();
  expect(await copiesOf('First')).toEqual([]);
  expect(await runOf(runId)).toMatchObject({
    status: 'failed',
    error_code: 'limit_records',
    step: 'limit_records',
  });
  expect(en.workflows.errors.limit_records).toMatch(/as many records as its plan allows/);
}, 120_000);

it('a step whose record was written before its job was cut off ends with that record', async () => {
  await fill(1);
  const runId = await started('Second');
  const run = await runOf(runId);
  const bot = await principalOf(ws.db, { kind: 'role', userId: null, roleId: BOT_ROLE }, 'lr');
  const made = await bot.store.create(DEAL, {
    values: { [NAME]: 'Copy of Second', [STAGE]: 'lead' } as never,
    commandId: run?.command as string,
  });
  await work();
  expect(await runOf(runId)).toMatchObject({ status: 'done', error_code: null });
  expect((await copiesOf('Second')).map((r) => r.id)).toEqual([made.id]);
}, 120_000);

it('adds the record while the limit is only observed', async () => {
  await fill(0);
  const runId = await started('Third');
  await work();
  expect(await runOf(runId)).toMatchObject({ status: 'done' });
  expect(await copiesOf('Third')).toHaveLength(1);
}, 120_000);
