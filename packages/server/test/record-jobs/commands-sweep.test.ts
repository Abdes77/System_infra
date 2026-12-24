// The daily sweep of the command log (step T03S05; docs/design/part-03.md 4.6; records.md §6.14):
// `registerServerJobs()` defines the job `records.commands.sweep` (queue `bulk`, feature `core`)
// and its schedule every 86,400 seconds, once however often it is called. A scheduled run, on a
// scratch queue, deletes the commands older than 14 days of the tenant it runs for and nothing of
// another tenant; a second run deletes nothing and writes nothing.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import {
  configureJobs,
  jobByName,
  registeredJobs,
  registeredSchedules,
  runJob,
  runSchedules,
  subscribersOf,
  syncSchedules,
} from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  COMMANDS_SWEEP_EVERY_SECONDS,
  COMMANDS_SWEEP_JOB,
  registerRecordJobs,
} from '../../src/jobs/record-jobs.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const suffix = newId().replaceAll('-', '').slice(-12);

/** A plan with the feature `core`, which the sweep job names. */
async function corePlan(): Promise<string> {
  const plan = `sweeptestplan${suffix}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1) on conflict do nothing', [
      plan,
    ]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')
       on conflict do nothing`,
      [plan],
    );
  });
  return plan;
}

/** Runs `sql` inside tenant `t` as the admin role and commits. */
const inTenant = <T>(t: TestTenant, sql: string, params: unknown[] = []) =>
  withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** `count` commands of `t` written `days` days ago. */
const insertCommands = (t: TestTenant, count: number, days: number) =>
  inTenant(
    t,
    `insert into tenant.command_log
       (tenant_id, command_id, actor_user_id, action, object_kind, object_id, created_at)
     select $1::uuid, gen_random_uuid(), gen_random_uuid(), 'record.create', 'type',
            gen_random_uuid()::text, now() - make_interval(days => $2::int, secs => g)
       from generate_series(1, $3::int) g`,
    [t.tenantId, days, count],
  );

const state = async (t: TestTenant) =>
  (
    await inTenant<{ old: number; fresh: number; sweeps: number }>(
      t,
      `select
         (select count(*) from tenant.command_log
           where created_at < now() - interval '14 days')::int as old,
         (select count(*) from tenant.command_log
           where created_at >= now() - interval '14 days')::int as fresh,
         (select count(*) from tenant.audit_log where action = 'command_log.sweep')::int as sweeps`,
    )
  )[0];

describe('the job records.commands.sweep', () => {
  afterAll(() => {
    resetJobs();
  });

  it('is defined on queue bulk with feature core and scheduled every 86,400 seconds, once', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerRecordJobs();
    const job = jobByName(COMMANDS_SWEEP_JOB);
    expect(job).toMatchObject({ name: COMMANDS_SWEEP_JOB, queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === COMMANDS_SWEEP_JOB)).toHaveLength(1);
    const schedules = registeredSchedules().filter((s) => s.name === COMMANDS_SWEEP_JOB);
    expect(schedules).toHaveLength(1);
    expect(schedules[0]?.job).toBe(job);
    expect(schedules[0]?.everySeconds).toBe(86_400);
    expect(COMMANDS_SWEEP_EVERY_SECONDS).toBe(86_400);
    // `enqueueJob` and the isolation case start it through the event `job.<name>`.
    expect(subscribersOf(`job.${COMMANDS_SWEEP_JOB}`)).toEqual([job]);
  });
});

describe('a scheduled run of records.commands.sweep', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let a: TestTenant;
  let b: TestTenant;

  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    scratch = await scratchQueue({ retryDelay: 0 });
    queue = scratch.queue;
    const planKey = await corePlan();
    a = await createTestTenant({ planKey });
    b = await createTestTenant({ planKey });
    await insertCommands(a, 6, 15);
    await insertCommands(a, 2, 13);
    await insertCommands(a, 1, 0);
    await insertCommands(b, 5, 20);
    await insertCommands(b, 1, 0);
  }, 60_000);

  afterAll(async () => {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.schedules where name = $1', [COMMANDS_SWEEP_JOB]),
    );
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
    await scratch?.drop();
    resetJobs();
  }, 30_000);

  /** Makes the schedule due, runs it for A alone and runs the jobs it queued. */
  const runForA = async () => {
    await syncSchedules(queue, { scheduleNames: [COMMANDS_SWEEP_JOB] });
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [COMMANDS_SWEEP_JOB],
      ),
    );
    const counts = await runSchedules(queue, {
      tenantIds: [a.tenantId],
      scheduleNames: [COMMANDS_SWEEP_JOB],
    });
    expect(counts).toMatchObject({ claimed: 1, sent: 1 });
    const fetched = await queue.fetch('bulk', { batchSize: 10 });
    const outcomes: string[] = [];
    for (const job of fetched) {
      expect(job.data).toMatchObject({ job: COMMANDS_SWEEP_JOB, tenantId: a.tenantId, ref: null });
      outcomes.push(await runJob(job, { queue }));
    }
    return outcomes;
  };

  it("deletes A's commands older than 14 days and nothing of B; a second run changes nothing", async () => {
    expect(await runForA()).toEqual(['done']);
    expect(await state(a)).toEqual({ old: 0, fresh: 3, sweeps: 1 });
    expect(await state(b)).toEqual({ old: 5, fresh: 1, sweeps: 0 });

    expect(await runForA()).toEqual(['done']);
    expect(await state(a)).toEqual({ old: 0, fresh: 3, sweeps: 1 });
    expect(await state(b)).toEqual({ old: 5, fresh: 1, sweeps: 0 });
    // B's own handle still finds every row of B: only A was swept.
    const [row] = await getTenantDb(b.tenantId).read((tx) =>
      tx.query<{ n: number }>('select count(*)::int as n from tenant.command_log'),
    );
    expect(row?.n).toBe(6);
  }, 60_000);
});
