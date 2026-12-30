// Schedules (docs/design/part-08.md 2.31, 2.34, 4.5; step T08ES09): `workflows.arm`, started by
// every `config.published`, gives each enabled schedule workflow one row of
// `tenant.workflow_schedules` and one durable delayed job `workflows.fire`; a fire starts the run
// once (key `sch:<at>`) and arms the next time from now. The engine's clock (`setClock`) is moved
// by the test: a daily 09:00 Europe/Stockholm schedule fires once a day and stays at 09:00 local
// time across the spring and the autumn change of clocks, `UTC` has none, a republish with another
// hour moves the job, disabling and removing take the row and the job away, a worker that wakes
// after two missed times fires once, a repeated job starts no second run, a `runAs: role` workflow
// runs as that role, and `workflows.schedule` switched on after the publish needs no republish.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { commitChange, type JsonObject, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  configureJobs,
  type JobContext,
  type JobResult,
  jobByName,
  subscribersOf,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { WORKFLOWS_ARM_JOB } from '../../src/jobs/workflows-arm.ts';
import { WORKFLOWS_FIRE_JOB } from '../../src/jobs/workflows-fire.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { setClock } from '../../src/workflows/clock.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

/** The service role every schedule workflow here runs as. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e901';
const botRole = {
  id: BOT_ROLE,
  kind: 'role',
  key: 'x_wf_sched_bot',
  rev: 1,
  body: { name: { en: 'Schedule bot' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
} as ConfigObject;

const KEYS = ['daily', 'autumn', 'utc', 'moving', 'disable', 'remove', 'missed', 'repeat', 'late'];
type Key = (typeof KEYS)[number];
const W = Object.fromEntries(KEYS.map((k) => [k, newId()])) as Record<Key, string>;
const STEP = Object.fromEntries(KEYS.map((k) => [k, newId()])) as Record<Key, string>;

const STOCKHOLM = 'Europe/Stockholm';
const workflow = (
  k: Key,
  o: { hour?: number; timeZone?: string; enabled?: boolean; rev?: number } = {},
): ConfigObject =>
  ({
    id: W[k],
    kind: 'workflow',
    key: `x_wf_sched_${k}`,
    rev: o.rev ?? 1,
    body: {
      name: { en: `Schedule ${k}` },
      enabled: o.enabled ?? true,
      start: STEP[k],
      trigger: {
        kind: 'schedule',
        every: 'day',
        hour: o.hour ?? 9,
        minute: 0,
        timeZone: o.timeZone ?? STOCKHOLM,
      },
      runAs: { kind: 'role', roleId: BOT_ROLE },
      steps: [{ id: STEP[k], type: 'condition', when: { formula: '1 = 1' } }],
    },
  }) as ConfigObject;

/** The first publish: every workflow but `late`, which a later publish adds. */
const firstObjects = [
  botRole,
  ...KEYS.filter((k) => k !== 'late').map((k) =>
    workflow(k, k === 'utc' ? { timeZone: 'UTC' } : {}),
  ),
];

/** The test's clock: Friday 29 March 2030, two days before Stockholm's spring change. */
const T0 = new Date('2030-03-29T06:00:00.000Z');
let clock = T0;
const at = (iso: string) => {
  clock = new Date(iso);
};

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

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

interface ScheduleRow {
  rev: number;
  spec: Record<string, unknown>;
  nextAt: string;
  outboxId: string;
  lastFiredAt: string | null;
}
const rowOf = (k: Key): Promise<ScheduleRow | undefined> =>
  asOwner(async (tx) => {
    const [r] = await tx.query(
      `select rev, spec, next_at, outbox_id::text as outbox_id, last_fired_at
         from tenant.workflow_schedules where tenant_id = $1 and workflow_id = $2`,
      [tx.tenantId, W[k]],
    );
    if (!r) return undefined;
    return {
      rev: Number(r.rev),
      spec: r.spec as Record<string, unknown>,
      nextAt: new Date(r.next_at as string).toISOString(),
      outboxId: r.outbox_id as string,
      lastFiredAt: r.last_fired_at ? new Date(r.last_fired_at as string).toISOString() : null,
    };
  });
const rowMust = async (k: Key): Promise<ScheduleRow> => {
  const row = await rowOf(k);
  if (!row) throw new Error(`no schedule row of ${k}`);
  return row;
};

const outboxRow = (id: string) =>
  asOwner(async (tx) => {
    const [r] = await tx.query(
      `select topic, payload, available_at, processed_at from tenant.outbox
        where tenant_id = $1 and id = $2`,
      [tx.tenantId, id],
    );
    return r as Record<string, unknown>;
  });

/** The fire jobs of a workflow not done yet. */
const openFires = (k: Key) =>
  asOwner((tx) =>
    tx.query<{ at: string }>(
      `select payload->>'at' as at from tenant.outbox
        where tenant_id = $1 and topic = $2 and payload->>'workflowId' = $3
          and processed_at is null`,
      [tx.tenantId, `job.${WORKFLOWS_FIRE_JOB}`, W[k]],
    ),
  );

const runsOf = (k: Key) =>
  asOwner((tx) =>
    tx.query<{
      trigger_kind: string;
      trigger_key: string;
      principal_kind: string;
      principal_role_id: string | null;
      started_by: string | null;
      depth: number;
    }>(
      `select trigger_kind, trigger_key, principal_kind, principal_role_id::text as principal_role_id,
              started_by::text as started_by, depth
         from tenant.workflow_runs where tenant_id = $1 and workflow_id = $2
        order by trigger_key`,
      [tx.tenantId, W[k]],
    ),
  );

/**
 * Runs the job of outbox row `outboxId` once, as the worker would when its time comes, and marks
 * the row done afterwards as the runner does.
 */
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
    actor: { userId: null, staffId: null, requestId: 'job:schedules-test' },
    event: {
      id: String(event.id),
      topic: String(event.topic),
      payload: event.payload as JsonObject,
      createdAt: new Date(event.created_at as string),
    },
    idempotencyKey: `${def.name}:${String(event.id)}`,
    commit: (change) => commitChange(ws.db, change),
  };
  const result = await def.handler(ctx);
  // The runner records the event done once its one subscriber ran it: so does the test.
  await asOwner((tx) =>
    tx.query(
      `update tenant.outbox set processed_at = now()
        where tenant_id = $1 and id = $2 and processed_at is null`,
      [tx.tenantId, outboxId],
    ),
  );
  return result;
}

/**
 * Fires the queued job of `k`: the clock is set to `wake` (default 30 seconds after the time the
 * row waits for) and the job of the row's `outbox_id` runs. Resolves to the time it was queued for.
 */
async function fire(k: Key, wake?: string): Promise<string> {
  const row = await rowMust(k);
  at(wake ?? new Date(new Date(row.nextAt).getTime() + 30_000).toISOString());
  await callHandler(WORKFLOWS_FIRE_JOB, row.outboxId);
  return row.nextAt;
}

/** Publishes a new version: `change` maps the published objects to the new ones. */
async function republish(change: (objects: ConfigObject[]) => ConfigObject[]): Promise<void> {
  const published = await getPublished(ws.db);
  if (!published) throw new Error('no published version');
  const doc = published.doc as { schemaVersion: number; objects: ConfigObject[] };
  await commitVersion(
    ws.db,
    { userId: null, staffId: null, requestId: 'wf-schedules-test' },
    {
      source: 'upgrade',
      expectedVersion: published.version,
      pins: published.pins,
      doc: { ...doc, objects: change(doc.objects) },
    },
  );
  await runJobs();
}

beforeAll(async () => {
  setClock(() => clock);
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace('standard', firstObjects);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.schedule': true });
  setStepRuntime(runtimeReader());
  // The provisioning's `config.published` arms the schedules at T0.
  await runJobs();
}, 120_000);

afterAll(async () => {
  setClock(null);
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

describe('the jobs workflows.arm and workflows.fire', () => {
  it('are defined once on queue automation with feature core; arm takes config.published', () => {
    registerServerJobs();
    const arm = jobByName(WORKFLOWS_ARM_JOB);
    const fireJob = jobByName(WORKFLOWS_FIRE_JOB);
    expect(arm).toMatchObject({ queue: 'automation', feature: 'core' });
    expect(fireJob).toMatchObject({ queue: 'automation', feature: 'core' });
    expect(subscribersOf('config.published')).toContain(arm);
    expect(subscribersOf(`job.${WORKFLOWS_FIRE_JOB}`)).toEqual([fireJob]);
  });

  it('the publish arms one row and one delayed job per schedule workflow', async () => {
    const row = await rowMust('daily');
    expect(row).toMatchObject({
      rev: 1,
      spec: { kind: 'schedule', every: 'day', hour: 9, minute: 0, timeZone: STOCKHOLM },
      nextAt: '2030-03-29T08:00:00.000Z',
      lastFiredAt: null,
    });
    const job = await outboxRow(row.outboxId);
    expect(job).toMatchObject({
      topic: `job.${WORKFLOWS_FIRE_JOB}`,
      payload: { workflowId: W.daily, at: '2030-03-29T08:00:00.000Z' },
      processed_at: null,
    });
    expect(new Date(job.available_at as string).toISOString()).toBe('2030-03-29T08:00:00.000Z');
    expect((await rowMust('utc')).nextAt).toBe('2030-03-29T09:00:00.000Z');
    expect(await rowOf('late')).toBeUndefined();
  });
});

describe('a daily schedule at 09:00', () => {
  it('Europe/Stockholm fires once a day over three days, at 09:00 across the spring change', async () => {
    const fired = [await fire('daily'), await fire('daily'), await fire('daily')];
    // CET (+01:00) on Friday and Saturday, CEST (+02:00) from Sunday 31 March.
    expect(fired).toEqual([
      '2030-03-29T08:00:00.000Z',
      '2030-03-30T08:00:00.000Z',
      '2030-03-31T07:00:00.000Z',
    ]);
    const row = await rowMust('daily');
    expect(row.nextAt).toBe('2030-04-01T07:00:00.000Z');
    expect(row.lastFiredAt).toBe('2030-03-31T07:00:30.000Z');
    expect(await openFires('daily')).toEqual([{ at: '2030-04-01T07:00:00.000Z' }]);
    const runs = await runsOf('daily');
    expect(runs.map((r) => r.trigger_key)).toEqual(fired.map((t) => `sch:${t}`));
    // A `runAs: role` workflow runs as that role, started by nobody, at depth 1.
    for (const run of runs) {
      expect(run).toMatchObject({
        trigger_kind: 'schedule',
        principal_kind: 'role',
        principal_role_id: BOT_ROLE,
        started_by: null,
        depth: 1,
      });
    }
    await runJobs();
    const done = await asOwner((tx) =>
      tx.query<{ status: string }>(
        'select status from tenant.workflow_runs where tenant_id = $1 and workflow_id = $2',
        [tx.tenantId, W.daily],
      ),
    );
    expect(done.map((r) => r.status)).toEqual(['done', 'done', 'done']);
  });

  it('Europe/Stockholm stays at 09:00 local time across the autumn change', async () => {
    // The worker wakes in October: the March time fires once and the next follows from now.
    await fire('autumn', '2030-10-25T12:00:00.000Z');
    const fired = [await fire('autumn'), await fire('autumn'), await fire('autumn')];
    // CEST (+02:00) on Saturday 26 October, CET (+01:00) from Sunday 27 October.
    expect(fired).toEqual([
      '2030-10-26T07:00:00.000Z',
      '2030-10-27T08:00:00.000Z',
      '2030-10-28T08:00:00.000Z',
    ]);
    expect((await rowMust('autumn')).nextAt).toBe('2030-10-29T08:00:00.000Z');
    expect((await runsOf('autumn')).map((r) => r.trigger_key)).toEqual([
      'sch:2030-03-29T08:00:00.000Z',
      ...fired.map((t) => `sch:${t}`),
    ]);
  });

  it('UTC, a zone without a change of clocks, fires at 09:00 UTC every day', async () => {
    const fired = [await fire('utc'), await fire('utc'), await fire('utc')];
    expect(fired).toEqual([
      '2030-03-29T09:00:00.000Z',
      '2030-03-30T09:00:00.000Z',
      '2030-03-31T09:00:00.000Z',
    ]);
    expect((await rowMust('utc')).nextAt).toBe('2030-04-01T09:00:00.000Z');
    expect(await runsOf('utc')).toHaveLength(3);
  });
});

describe('a stopped worker and a repeated job', () => {
  it('wakes after two missed times: fires once and arms the next time from now', async () => {
    // Friday 08:00Z and Saturday 08:00Z have passed when the worker wakes on Saturday noon.
    const fired = await fire('missed', '2030-03-30T12:00:00.000Z');
    expect(fired).toBe('2030-03-29T08:00:00.000Z');
    expect((await runsOf('missed')).map((r) => r.trigger_key)).toEqual([
      'sch:2030-03-29T08:00:00.000Z',
    ]);
    const row = await rowMust('missed');
    expect(row.nextAt).toBe('2030-03-31T07:00:00.000Z');
    expect(await openFires('missed')).toEqual([{ at: '2030-03-31T07:00:00.000Z' }]);
  });

  it('a repeated fire job starts no second run (key sch:<at>)', async () => {
    const first = await rowMust('repeat');
    await fire('repeat');
    expect(await runsOf('repeat')).toHaveLength(1);
    const moved = await rowMust('repeat');
    // The same job again: the row waits for another time now, so nothing happens.
    await callHandler(WORKFLOWS_FIRE_JOB, first.outboxId);
    expect(await rowMust('repeat')).toEqual(moved);
    expect(await runsOf('repeat')).toHaveLength(1);
    // Even with the row put back to that time, the trigger key keeps it to one run.
    await asOwner((tx) =>
      tx.query(
        `update tenant.workflow_schedules set next_at = $3::timestamptz
          where tenant_id = $1 and workflow_id = $2`,
        [tx.tenantId, W.repeat, first.nextAt],
      ),
    );
    await callHandler(WORKFLOWS_FIRE_JOB, first.outboxId);
    expect((await runsOf('repeat')).map((r) => r.trigger_key)).toEqual([`sch:${first.nextAt}`]);
  });
});

describe('a publish', () => {
  it('with another hour cancels the old job and arms the new time; others keep their job', async () => {
    at('2030-03-29T06:00:00.000Z');
    const before = await rowMust('moving');
    const kept = await rowMust('utc');
    await republish((objects) =>
      objects.map((o) => (o.id === W.moving ? workflow('moving', { hour: 14, rev: 2 }) : o)),
    );
    expect((await outboxRow(before.outboxId)).processed_at).not.toBeNull();
    const row = await rowMust('moving');
    expect(row).toMatchObject({ rev: 2, nextAt: '2030-03-29T13:00:00.000Z' });
    expect(row.spec).toMatchObject({ hour: 14 });
    expect(row.outboxId).not.toBe(before.outboxId);
    const job = await outboxRow(row.outboxId);
    expect(job).toMatchObject({
      payload: { workflowId: W.moving, at: '2030-03-29T13:00:00.000Z' },
      processed_at: null,
    });
    expect(new Date(job.available_at as string).toISOString()).toBe('2030-03-29T13:00:00.000Z');
    expect(await openFires('moving')).toEqual([{ at: '2030-03-29T13:00:00.000Z' }]);
    // The old job, run anyway, finds a row that waits for another time: nothing.
    await callHandler(WORKFLOWS_FIRE_JOB, before.outboxId);
    expect(await runsOf('moving')).toHaveLength(0);
    // An unchanged workflow keeps its row and its job.
    expect(await rowMust('utc')).toEqual(kept);
    expect((await outboxRow(kept.outboxId)).processed_at).toBeNull();
  });

  it('that disables or removes a workflow deletes its row and cancels its job', async () => {
    const disabled = await rowMust('disable');
    const removed = await rowMust('remove');
    await republish((objects) =>
      objects
        .filter((o) => o.id !== W.remove)
        .map((o) => (o.id === W.disable ? workflow('disable', { enabled: false, rev: 2 }) : o)),
    );
    expect(await rowOf('disable')).toBeUndefined();
    expect(await rowOf('remove')).toBeUndefined();
    expect((await outboxRow(disabled.outboxId)).processed_at).not.toBeNull();
    expect((await outboxRow(removed.outboxId)).processed_at).not.toBeNull();
    expect(await openFires('disable')).toEqual([]);
    expect(await openFires('remove')).toEqual([]);
    // A job that had already left the outbox finds no row: nothing.
    await callHandler(WORKFLOWS_FIRE_JOB, disabled.outboxId);
    expect(await runsOf('disable')).toHaveLength(0);
  });

  it('arms anew from now an unchanged workflow whose job is no longer pending', async () => {
    // A tenant restore brings back a row whose job already ran, or sets aside a job written after
    // its restore point (docs/design/part-38.md 2.6), then publishes the configuration again.
    at('2030-04-01T10:00:00.000Z');
    const before = await rowMust('utc');
    expect(before.nextAt).toBe('2030-04-01T09:00:00.000Z');
    await asOwner((tx) =>
      tx.query(
        `update tenant.outbox set processed_at = now()
          where tenant_id = $1 and id = $2 and processed_at is null`,
        [tx.tenantId, before.outboxId],
      ),
    );
    const daily = await rowMust('daily');
    await republish((objects) => objects);
    const row = await rowMust('utc');
    // The missed time is not made up: the next one follows from now.
    expect(row).toMatchObject({ rev: before.rev, spec: before.spec });
    expect(row.nextAt).toBe('2030-04-02T09:00:00.000Z');
    expect(row.outboxId).not.toBe(before.outboxId);
    expect(await openFires('utc')).toEqual([{ at: '2030-04-02T09:00:00.000Z' }]);
    // A row whose job is still pending keeps it.
    expect(await rowMust('daily')).toEqual(daily);
    expect((await outboxRow(daily.outboxId)).processed_at).toBeNull();
  });

  it('while workflows.schedule is off arms it; the fire starts nothing and arms the next time', async () => {
    await overrideFeatures(ws.tenantId, { 'workflows.schedule': false });
    setStepRuntime(runtimeReader());
    at('2030-04-02T10:00:00.000Z');
    await republish((objects) => [...objects, workflow('late')]);
    const armed = await rowMust('late');
    expect(armed.nextAt).toBe('2030-04-03T07:00:00.000Z');

    await fire('late');
    expect(await runsOf('late')).toHaveLength(0);
    const audit = await asOwner((tx) =>
      tx.query<{ detail: Record<string, unknown> }>(
        `select detail from tenant.audit_log
          where tenant_id = $1 and action = 'workflow.schedule.fire' and object_id = $2`,
        [tx.tenantId, W.late],
      ),
    );
    expect(audit.map((a) => a.detail)).toEqual([
      expect.objectContaining({ fired: true, skipped: 'feature_off', runId: null }),
    ]);
    const next = await rowMust('late');
    expect(next.nextAt).toBe('2030-04-04T07:00:00.000Z');
    expect(await openFires('late')).toEqual([{ at: '2030-04-04T07:00:00.000Z' }]);

    // The key switched on, no republish: the next fire starts a run.
    await overrideFeatures(ws.tenantId, { 'workflows.schedule': true });
    setStepRuntime(runtimeReader());
    await fire('late');
    expect((await runsOf('late')).map((r) => r.trigger_key)).toEqual([
      'sch:2030-04-04T07:00:00.000Z',
    ]);
    expect((await rowMust('late')).nextAt).toBe('2030-04-05T07:00:00.000Z');
  });
});
