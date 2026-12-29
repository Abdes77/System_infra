// An account that does not pay (`../src/account.ts`; design part 49, 4.6; review I): what the
// runner does with a job of each `account` while its tenant is read-only or shut, and what a
// running trial's offer takes away. On a scratch queue with this file's own tenants.
import type { Change, Json } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJob, QueueJobData } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_WAIT_SECONDS,
  accountDecision,
  accountOf,
  accountOpen,
  defineJob,
  defineSchedule,
  enqueueJob,
  type JobAccount,
  jobFeatures,
  nameJobAccounts,
  runJob,
  runSchedules,
  syncSchedules,
} from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const jobName = () => `accounttest.${newId().replaceAll('-', '')}`;

describe('the rule', () => {
  it('an account is open when it is active and neither read-only nor shut', () => {
    expect(accountOpen({ status: 'active', stage: 'ok' })).toBe(true);
    expect(accountOpen({ status: 'active', stage: 'past_due' })).toBe(true);
    expect(accountOpen({ status: 'active', stage: 'restricted' })).toBe(false);
    expect(accountOpen({ status: 'active', stage: 'shut' })).toBe(false);
    expect(accountOpen({ status: 'closed', stage: 'ok' })).toBe(false);
  });

  it('open: every job runs; not open: only `records` runs, `drops` is passed by, `waits` waits', () => {
    for (const account of ['waits', 'drops', 'records'] as JobAccount[]) {
      expect(accountDecision(account, true, false)).toBe('run');
      expect(accountDecision(account, true, true)).toBe('run');
    }
    expect(accountDecision('records', false, false)).toBe('run');
    expect(accountDecision('records', false, true)).toBe('run');
    expect(accountDecision('drops', false, false)).toBe('skip');
    expect(accountDecision('drops', false, true)).toBe('skip');
    expect(accountDecision('waits', false, false)).toBe('wait');
    // A scheduled job has no event to keep: the schedule comes again.
    expect(accountDecision('waits', false, true)).toBe('skip');
  });

  it('a running trial loses the features its offer switches off, never `signin.network`', () => {
    const features = ['core', 'inbox.ai.reply', 'signin.network'];
    const off = ['inbox.ai.reply', 'signin.network'];
    expect(jobFeatures(features, { state: 'trialing', trialFeaturesOff: off })).toEqual([
      'core',
      'signin.network',
    ]);
    expect(jobFeatures(features, { state: 'trialing', trialFeaturesOff: null })).toEqual(features);
    expect(jobFeatures(features, { state: 'active', trialFeaturesOff: off })).toEqual(features);
  });

  it('a job names its account at defineJob or in a list; neither is `waits`; an unknown one is refused', () => {
    const handler = async () => {};
    const own = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      account: 'records',
      handler,
    });
    const listed = defineJob({ name: jobName(), queue: 'bulk', feature: 'core', handler });
    const none = defineJob({ name: jobName(), queue: 'bulk', feature: 'core', handler });
    nameJobAccounts({ [listed.name]: 'drops', [own.name]: 'drops' });
    expect(accountOf(own)).toBe('records');
    expect(accountOf(listed)).toBe('drops');
    expect(accountOf(none)).toBe('waits');
    expect(() =>
      defineJob({
        name: jobName(),
        queue: 'bulk',
        feature: 'core',
        account: 'never' as JobAccount,
        handler,
      }),
    ).toThrow(/unknown account/);
    expect(() => nameJobAccounts({ x: 'never' as JobAccount })).toThrow(/unknown account/);
    resetJobs();
  });
});

describe('runJob and runSchedules for an account that is not open', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let open: TestTenant;
  let restricted: TestTenant;
  let shut: TestTenant;
  let trial: TestTenant;
  let plan: string;
  let calls: string[];

  function queueing(name: string): Change<string> {
    return {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 'accounttest.queue',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, name, {} as Json),
      audit: () => ({}),
      events: () => [{ topic: 'accounttest.queued', payload: {} }],
    };
  }
  const eventFor = (t: TestTenant, name: string) =>
    commitChange(getTenantDb(t.tenantId), queueing(name));

  async function sendAndFetch(t: TestTenant, job: string, ref: string | null): Promise<QueueJob> {
    const data: QueueJobData = { v: 1, job, tenantId: t.tenantId, ref, n: 0 };
    const id = await queue.send('bulk', data);
    const until = Date.now() + 3_000;
    for (;;) {
      const jobs = await queue.fetch('bulk', { tenantIds: [t.tenantId] });
      const found = jobs.find((j) => j.id === id);
      if (found) return found;
      if (Date.now() > until) throw new Error('the job was not fetched');
    }
  }

  async function doneJobs(t: TestTenant, outboxId: string): Promise<string[]> {
    return withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<{ job: string }>(
        'select job from tenant.jobs_done where outbox_id = $1::uuid',
        [outboxId],
      );
      await c.query('rollback');
      return rows.map((r) => r.job);
    });
  }

  const waitingRows = (job: string) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query<{ n: number; start_after: Date }>(
        `select (data ->> 'n')::int as n, start_after from ${scratch.schema}.job
          where name = 'bulk' and data ->> 'job' = $1 and state = 'created'`,
        [job],
      ),
    );

  const define = (account: JobAccount | undefined) =>
    defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      ...(account ? { account } : {}),
      async handler(ctx) {
        calls.push(`${ctx.job}:${ctx.tenantId}`);
      },
    });

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0 });
    queue = scratch.queue;
    plan = `accounttestplan${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    open = await createTestTenant({ planKey: plan });
    restricted = await createTestTenant({ planKey: plan });
    shut = await createTestTenant({ planKey: plan });
    trial = await createTestTenant({ planKey: plan });
    await withConn('migrator', 'platform', async (c) => {
      for (const [t, days] of [
        [restricted, 20],
        [shut, 40],
      ] as const) {
        await c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since)
           values ($1::uuid, now() - $2 * interval '1 day')
           on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
          [t.tenantId, days],
        );
      }
    });
  }, 60_000);

  afterAll(async () => {
    await scratch?.drop();
    for (const t of [open, restricted, shut, trial]) if (t) await purgeTenant(t.tenantId);
  }, 30_000);

  afterEach(() => {
    resetJobs();
  });

  it('`waits`: not run, not done, queued again in an hour on the other key, as long as it lasts', async () => {
    calls = [];
    const job = define(undefined);
    for (const t of [restricted, shut]) {
      const ref = await eventFor(t, job.name);
      const fetched = await sendAndFetch(t, job.name, ref);
      const before = Date.now();
      expect(await runJob(fetched, { queue, role: 'client' })).toBe('again');
      expect(await doneJobs(t, ref)).toEqual([]);
      const rows = (await waitingRows(job.name)).filter(
        (r) => new Date(r.start_after).getTime() >= before + (ACCOUNT_WAIT_SECONDS - 60) * 1000,
      );
      expect(rows.map((r) => r.n)).toContain(1);
    }
    expect(calls).toEqual([]);
    // The open tenant runs it.
    const ref = await eventFor(open, job.name);
    expect(await runJob(await sendAndFetch(open, job.name, ref), { queue, role: 'client' })).toBe(
      'done',
    );
    expect(calls).toEqual([`${job.name}:${open.tenantId}`]);
  }, 60_000);

  it('`drops`: not run, recorded done; `records`: runs in every stage', async () => {
    calls = [];
    const drops = define('drops');
    const records = define('records');
    for (const t of [restricted, shut]) {
      const dropped = await eventFor(t, drops.name);
      expect(
        await runJob(await sendAndFetch(t, drops.name, dropped), { queue, role: 'client' }),
      ).toBe('skipped');
      expect(await doneJobs(t, dropped)).toEqual([drops.name]);
      const kept = await eventFor(t, records.name);
      expect(
        await runJob(await sendAndFetch(t, records.name, kept), { queue, role: 'client' }),
      ).toBe('done');
    }
    expect(calls).toEqual([
      `${records.name}:${restricted.tenantId}`,
      `${records.name}:${shut.tenantId}`,
    ]);
  }, 60_000);

  it('what a trial offer switches off stops a job that waits, never one that records', async () => {
    calls = [];
    const feature = `accounttest.${newId().replaceAll('-', '').slice(-12)}`;
    const offer = newId();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.features (key) values ($1)', [feature]);
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
         on conflict (tenant_id) do update set features = excluded.features`,
        [trial.tenantId, JSON.stringify({ [feature]: true })],
      );
      await c.query(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, created_by, features_off)
         values ($1::uuid, 'campaign', $2, $3, 14, false, $4::uuid, $5::text[])`,
        [offer, `at-${offer.slice(-12)}`, plan, newId(), [feature]],
      );
      await c.query(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id)
         values ($1::uuid, now() + interval '5 days', $2::uuid)
         on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at,
           trial_offer_id = excluded.trial_offer_id`,
        [trial.tenantId, offer],
      );
    });
    const handler = async (ctx: { job: string }) => {
      calls.push(ctx.job);
    };
    const waits = defineJob({ name: jobName(), queue: 'bulk', feature, handler });
    const records = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature,
      account: 'records',
      handler,
    });
    const off = await eventFor(trial, waits.name);
    expect(
      await runJob(await sendAndFetch(trial, waits.name, off), { queue, role: 'client' }),
    ).toBe('skipped');
    expect(await doneJobs(trial, off)).toEqual([waits.name]);
    const on = await eventFor(trial, records.name);
    expect(
      await runJob(await sendAndFetch(trial, records.name, on), { queue, role: 'client' }),
    ).toBe('done');
    expect(calls).toEqual([records.name]);
    // The schedules judge the same way: the trial's tenant gets the recording job only.
    defineSchedule({ name: waits.name, job: waits, everySeconds: 3600 });
    defineSchedule({ name: records.name, job: records, everySeconds: 3600 });
    const scheduleNames = [waits.name, records.name];
    await syncSchedules(queue, { scheduleNames });
    try {
      expect(
        await runSchedules(queue, { tenantIds: [trial.tenantId], scheduleNames }),
      ).toMatchObject({ claimed: 2, sent: 1 });
      const sent = await queue.fetch('bulk', { batchSize: 20, tenantIds: [trial.tenantId] });
      expect(sent.map((j) => (j.data as QueueJobData).job)).toEqual([records.name]);
    } finally {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.schedules where name = any($1)', [scheduleNames]),
      );
    }
  }, 60_000);

  it('`waits`, hop after hop: the event comes again each hour on alternating keys, and runs once the account is open', async () => {
    calls = [];
    const job = define(undefined);
    const t = await createTestTenant({ planKey: plan });
    try {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since)
           values ($1::uuid, now() - interval '40 days')`,
          [t.tenantId],
        ),
      );
      const ref = await eventFor(t, job.name);
      /** The waiting job of the event, made due now and fetched. */
      const next = async (): Promise<QueueJob> => {
        await withConn('migrator', 'tenant', (c) =>
          c.query(
            `update ${scratch.schema}.job set start_after = now()
              where name = 'bulk' and data ->> 'job' = $1 and state = 'created'`,
            [job.name],
          ),
        );
        const until = Date.now() + 5_000;
        for (;;) {
          const jobs = await queue.fetch('bulk', { tenantIds: [t.tenantId] });
          const found = jobs.find((j) => (j.data as QueueJobData).job === job.name);
          if (found) return found;
          if (Date.now() > until) throw new Error('the waiting job is gone');
        }
      };
      let fetched = await sendAndFetch(t, job.name, ref);
      const keys: number[] = [];
      for (let hop = 0; hop < 3; hop++) {
        expect(await runJob(fetched, { queue, role: 'client' })).toBe('again');
        fetched = await next();
        keys.push((fetched.data as QueueJobData).n);
      }
      expect(keys).toEqual([1, 2, 1]);
      expect(await doneJobs(t, ref)).toEqual([]);
      expect(calls).toEqual([]);
      // The company pays: the same event runs, once.
      await withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenant_billing set past_due_since = null where tenant_id = $1', [
          t.tenantId,
        ]),
      );
      expect(await runJob(fetched, { queue, role: 'client' })).toBe('done');
      expect(calls).toEqual([`${job.name}:${t.tenantId}`]);
      expect(await doneJobs(t, ref)).toEqual([job.name]);
      expect(await waitingRows(job.name)).toEqual([]);
    } finally {
      await purgeTenant(t.tenantId);
    }
  }, 60_000);

  it('`drops` with `dropped`: called once with the event before it is recorded done, never for an open account; a throw fails the run', async () => {
    calls = [];
    const seen: { tenantId: string; eventId: string | undefined; code: string }[] = [];
    let fail = true;
    const job = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      account: 'drops',
      async handler(ctx) {
        calls.push(`${ctx.job}:${ctx.tenantId}`);
      },
      async dropped(ctx) {
        if (fail) throw new Error('the tenant database is away');
        seen.push({ tenantId: ctx.tenantId, eventId: ctx.event?.id, code: ctx.code });
      },
    });
    const ref = await eventFor(shut, job.name);
    const first = await sendAndFetch(shut, job.name, ref);
    expect(await runJob(first, { queue, role: 'client' })).toBe('failed');
    expect(await doneJobs(shut, ref)).toEqual([]);
    fail = false;
    // The queue tries the failed run again.
    let retried: QueueJob | undefined;
    for (const until = Date.now() + 5_000; !retried && Date.now() < until; ) {
      const jobs = await queue.fetch('bulk', { tenantIds: [shut.tenantId] });
      retried = jobs.find((j) => j.id === first.id);
    }
    if (!retried) throw new Error('the failed run was not tried again');
    expect(await runJob(retried, { queue, role: 'client' })).toBe('skipped');
    expect(seen).toEqual([{ tenantId: shut.tenantId, eventId: ref, code: 'account_not_open' }]);
    expect(await doneJobs(shut, ref)).toEqual([job.name]);
    const kept = await eventFor(open, job.name);
    expect(await runJob(await sendAndFetch(open, job.name, kept), { queue, role: 'client' })).toBe(
      'done',
    );
    expect(seen).toHaveLength(1);
    expect(calls).toEqual([`${job.name}:${open.tenantId}`]);
  }, 60_000);

  it('a schedule passes a tenant that is not open by, unless its job `records`', async () => {
    calls = [];
    const waits = define(undefined);
    const records = define('records');
    defineSchedule({ name: waits.name, job: waits, everySeconds: 3600 });
    defineSchedule({ name: records.name, job: records, everySeconds: 3600 });
    const scheduleNames = [waits.name, records.name];
    const tenantIds = [open.tenantId, restricted.tenantId, shut.tenantId];
    await syncSchedules(queue, { scheduleNames });
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = any($1)`,
        [scheduleNames],
      ),
    );
    try {
      expect(await runSchedules(queue, { tenantIds, scheduleNames })).toMatchObject({
        claimed: 2,
        sent: 4,
      });
      // A fetch takes a few jobs per tenant: until none is left.
      for (;;) {
        const fetched = await queue.fetch('bulk', { batchSize: 20, tenantIds });
        if (fetched.length === 0) break;
        for (const job of fetched) await runJob(job, { queue, role: 'client' });
      }
      expect([...calls].sort()).toEqual(
        [
          `${waits.name}:${open.tenantId}`,
          ...tenantIds.map((id) => `${records.name}:${id}`),
        ].sort(),
      );
    } finally {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.schedules where name = any($1)', [scheduleNames]),
      );
    }
  }, 60_000);
});
