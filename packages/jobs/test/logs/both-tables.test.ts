// T11AS04 (docs/design/part-11.md 2.3 and 4.1, Q11.8): the job runner, `cancelJob` and the
// rebuild read and update the outbox in both of its tables. Events are written with the flag
// `legacy` (old table), this process is switched to `v2` with the seam of T11AS03, more are
// written (new table), and every event is delivered exactly once to every job subscribed to it,
// with `processed_at` set on the table that holds the row. Runs in both flag states (`pnpm test`
// and `pnpm test:logs-v2`): every state the file needs comes from the per-process seam.
import type { Actor, Json, TenantDb, TenantWriteTx } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import type { QueueJob, QueueJobData } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  useTestLogFlag,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  cancelJob,
  configureJobs,
  defineJob,
  enqueueJob,
  type JobContext,
  onEvent,
  rebuildPointers,
  runJob,
} from '../../src/index.ts';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '../../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const unique = () => newId().replaceAll('-', '');
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Table = 'outbox' | 'outbox_v2';

/** Commits a change whose `apply` is `apply`; resolves to what `apply` resolved to. */
function commitWith<T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: actor(),
    action: 'logsjobtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'logsjobtest.noise', payload: {} }],
  });
}

/** One event of `topic` in tenant `t`, written with the flag `flag`; resolves to its id. */
function write(t: TestTenant, flag: 'legacy' | 'v2', topic: string, payload: Json = {}) {
  useTestLogFlag(flag);
  return commitWith(getTenantDb(t.tenantId), (tx) => writeEvent(tx, { topic, payload }));
}

/** Runs `sql` as erp_admin inside tenant `t` (read only, rolled back). */
function inTenant<R extends Record<string, unknown>>(
  t: TestTenant,
  sql: string,
  params: unknown[],
): Promise<R[]> {
  return withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(sql, params);
    await c.query('rollback');
    return rows;
  });
}

/** Where the outbox row `id` is, and whether it is processed there; one entry per table holding it. */
async function placeOf(t: TestTenant, id: string) {
  return inTenant<{ table: Table; processed: boolean; attempts: number }>(
    t,
    `select 'outbox' as table, processed_at is not null as processed, attempts
       from tenant.outbox where id = $1::uuid
     union all
     select 'outbox_v2', processed_at is not null, attempts
       from tenant.outbox_v2 where id = $1::uuid`,
    [id],
  );
}

async function doneJobs(t: TestTenant, outboxId: string): Promise<string[]> {
  const rows = await inTenant<{ job: string }>(
    t,
    'select job from tenant.jobs_done where outbox_id = $1::uuid order by job',
    [outboxId],
  );
  return rows.map((r) => r.job);
}

/** The pointers of tenant `t`, but those of the rebuild's own event `jobs.rebuilt`. */
const pointersOf = (t: TestTenant) =>
  withConn('dispatch', t.target, (c) =>
    c.query<{ outbox_id: string; topic: string }>(
      `select outbox_id::text as outbox_id, topic from jobs.due
        where tenant_id = $1::uuid and topic <> 'jobs.rebuilt'`,
      [t.tenantId],
    ),
  );

const deletePointers = (t: TestTenant) =>
  withConn('dispatch', t.target, (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
  );

const doneRuns = (ran: RanJob[], job: string, ref: string) =>
  ran.filter((r) => r.job === job && r.ref === ref && r.outcome === 'done');

describe('the job runner reads both outbox tables (Q11.8)', () => {
  let plan: string;
  let a: TestTenant;
  let b: TestTenant;

  beforeAll(async () => {
    plan = `logsjobplan${unique().slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    a = await createTestTenant({ planKey: plan });
    b = await createTestTenant({ planKey: plan });
  }, 30_000);
  afterAll(async () => {
    useTestLogFlag(null);
    await closeJobsHarness();
    for (const t of [a, b]) {
      if (!t) continue;
      await withConn('dispatch', t.target, async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
      });
      await purgeTenant(t.tenantId);
    }
  }, 30_000);
  afterEach(() => {
    useTestLogFlag(null);
    resetJobs();
    configureJobs({});
  });

  it('delivers events written before and after the switch exactly once to each subscribed job', async () => {
    const topic = `logsjobtest.${unique()}.made`;
    const marks: { job: string; ref: string }[] = [];
    const handler = async (ctx: JobContext) => {
      // A commit takes the row lock of the event on the table that holds it.
      await ctx.commit({
        actor: ctx.actor,
        action: 'logsjobtest.effect',
        object: { kind: 'test', id: String(ctx.event?.id) },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => {
          marks.push({ job: ctx.job, ref: String(ctx.event?.id) });
        },
        audit: () => ({}),
        events: () => [{ topic: 'logsjobtest.effect', payload: {} }],
      });
    };
    const first = defineJob({
      name: `logsjobtest.a${unique()}`,
      queue: 'interactive',
      feature: 'core',
      handler,
    });
    const second = defineJob({
      name: `logsjobtest.b${unique()}`,
      queue: 'automation',
      feature: 'core',
      handler,
    });
    onEvent(topic, first);
    onEvent(topic, second);

    const old = [await write(a, 'legacy', topic, { n: 1 }), await write(a, 'legacy', topic)];
    const ofB = await write(b, 'legacy', topic);
    // The switch of this process: the next saves write the new table.
    const fresh = [await write(a, 'v2', topic, { n: 3 }), await write(a, 'v2', topic)];
    for (const id of old) expect((await placeOf(a, id)).map((p) => p.table)).toEqual(['outbox']);
    for (const id of fresh) {
      expect((await placeOf(a, id)).map((p) => p.table)).toEqual(['outbox_v2']);
    }

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId, b.tenantId] });
    for (const ref of [...old, ...fresh, ofB]) {
      for (const job of [first.name, second.name]) {
        expect(doneRuns(ran, job, ref), `${job} for ${ref}`).toHaveLength(1);
        expect(marks.filter((m) => m.job === job && m.ref === ref)).toHaveLength(1);
      }
    }
    for (const ref of [...old, ...fresh]) {
      expect(await doneJobs(a, ref)).toEqual([first.name, second.name].sort());
    }
    // `processed_at` is set on the table that holds the row, and the row was not copied.
    for (const id of old) {
      expect(await placeOf(a, id)).toEqual([{ table: 'outbox', processed: true, attempts: 0 }]);
    }
    for (const id of fresh) {
      expect(await placeOf(a, id)).toEqual([{ table: 'outbox_v2', processed: true, attempts: 0 }]);
    }
    expect(await placeOf(b, ofB)).toEqual([{ table: 'outbox', processed: true, attempts: 0 }]);
    // Nothing is left to do, also with the flag back on `legacy`.
    useTestLogFlag('legacy');
    expect(await runJobsUntilIdle({ tenantIds: [a.tenantId, b.tenantId] })).toEqual([]);
    expect(marks).toHaveLength((old.length + fresh.length + 1) * 2);
  });

  it('finds no event of another tenant in either table', async () => {
    const topic = `logsjobtest.${unique()}.foreign`;
    let calls = 0;
    const job = defineJob({
      name: `logsjobtest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    onEvent(topic, job);
    const old = await write(b, 'legacy', topic);
    const fresh = await write(b, 'v2', topic);
    // Pointers of tenant A that name B's events: the run reads inside A and finds nothing.
    await deletePointers(b);
    await withConn('dispatch', a.target, async (c) => {
      for (const ref of [old, fresh]) {
        await c.query(
          'insert into jobs.due (tenant_id, outbox_id, topic) values ($1::uuid, $2::uuid, $3)',
          [a.tenantId, ref, topic],
        );
      }
    });
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(ran.filter((r) => r.job === job.name).map((r) => r.outcome)).toEqual([
      'skipped',
      'skipped',
    ]);
    expect(calls).toBe(0);
    expect(await doneJobs(b, old)).toEqual([]);
    expect(await doneJobs(b, fresh)).toEqual([]);
    expect(await placeOf(b, old)).toEqual([{ table: 'outbox', processed: false, attempts: 0 }]);
    expect(await placeOf(b, fresh)).toEqual([
      { table: 'outbox_v2', processed: false, attempts: 0 },
    ]);
    // Delivered in B, once each.
    await rebuildPointers({ tenantId: b.tenantId });
    const inB = await runJobsUntilIdle({ tenantIds: [b.tenantId] });
    expect(doneRuns(inB, job.name, old)).toHaveLength(1);
    expect(doneRuns(inB, job.name, fresh)).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it('cancelJob marks a queued job of either table done, whatever the flag is now', async () => {
    let calls = 0;
    const job = defineJob({
      name: `logsjobtest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    useTestLogFlag('legacy');
    const old = await commitWith(getTenantDb(a.tenantId), (tx) => enqueueJob(tx, job, { n: 1 }));
    useTestLogFlag('v2');
    const fresh = await commitWith(getTenantDb(a.tenantId), (tx) => enqueueJob(tx, job, { n: 2 }));
    expect((await placeOf(a, old)).map((p) => p.table)).toEqual(['outbox']);
    expect((await placeOf(a, fresh)).map((p) => p.table)).toEqual(['outbox_v2']);

    // The row of the old table cancelled while the flag says v2, and the other way round.
    await commitWith(getTenantDb(a.tenantId), (tx) => cancelJob(tx, old));
    useTestLogFlag('legacy');
    await commitWith(getTenantDb(a.tenantId), (tx) => cancelJob(tx, fresh));
    expect(await placeOf(a, old)).toEqual([{ table: 'outbox', processed: true, attempts: 0 }]);
    expect(await placeOf(a, fresh)).toEqual([{ table: 'outbox_v2', processed: true, attempts: 0 }]);

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(ran.filter((r) => r.job === job.name).map((r) => r.outcome)).toEqual([
      'skipped',
      'skipped',
    ]);
    expect(calls).toBe(0);

    // cancelJob of tenant B names A's rows: nothing changes in A.
    const other = await commitWith(getTenantDb(a.tenantId), (tx) => enqueueJob(tx, job, {}));
    await commitWith(getTenantDb(b.tenantId), (tx) => cancelJob(tx, other));
    expect(await placeOf(a, other)).toEqual([{ table: 'outbox', processed: false, attempts: 0 }]);
    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(calls).toBe(1);
  });

  it('the rebuild points again at the pending rows of both tables, staff rows by role only', async () => {
    const topic = `logsjobtest.${unique()}.rebuilt`;
    const runs: string[] = [];
    const job = defineJob({
      name: `logsjobtest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        runs.push(String(ctx.event?.id));
      },
    });
    onEvent(topic, job);
    const old = await write(a, 'legacy', topic);
    const fresh = await write(a, 'v2', topic);
    // Processed or failed for good: not pointed at again, in either table.
    const doneOld = await write(a, 'legacy', topic);
    const failedNew = await write(a, 'v2', topic);
    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    runs.length = 0;
    useTestLogFlag(null);
    const reopen = (table: Table, id: string, attempts: number) =>
      withConn('admin', a.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        await c.query(
          `update tenant.${table} set processed_at = null, attempts = $2 where id = $1::uuid`,
          [id, attempts],
        );
        await c.query(`delete from tenant.jobs_done where outbox_id = $1::uuid`, [id]);
        await c.query('commit');
      });
    // `old` and `fresh` are open again, as if their jobs had not run; the queue is lost.
    await reopen('outbox', old, 0);
    await reopen('outbox_v2', fresh, 0);
    await reopen('outbox_v2', failedNew, 10);
    // A staff job's row in the new table: only the admin role points at it.
    const staffRow = newId();
    await withConn('admin', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      await c.query(
        `insert into tenant.outbox_v2 (tenant_id, id, topic, payload)
         values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
        [a.tenantId, staffRow, `job.staff.logsjobtest${unique()}`],
      );
      await c.query('commit');
    });
    await deletePointers(a);

    const client = await rebuildPointers({ tenantId: a.tenantId });
    expect(client.pointers).toBe(2);
    const pointed = (await pointersOf(a)).map((p) => p.outbox_id).sort();
    expect(pointed).toEqual([old, fresh].sort());
    expect(pointed).not.toContain(doneOld);
    expect(pointed).not.toContain(failedNew);

    await deletePointers(a);
    const admin = await rebuildPointers({
      tenantId: a.tenantId,
      role: 'admin',
      topics: 'staff',
    });
    expect(admin.pointers).toBe(1);
    expect((await pointersOf(a)).map((p) => p.outbox_id)).toEqual([staffRow]);
    // The staff row is not this test's to run: closed again before the client pointers return.
    await deletePointers(a);
    await commitWith(getTenantDb(a.tenantId, 'admin'), (tx) => cancelJob(tx, staffRow));

    await rebuildPointers({ tenantId: a.tenantId });
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(doneRuns(ran, job.name, old)).toHaveLength(1);
    expect(doneRuns(ran, job.name, fresh)).toHaveLength(1);
    expect(runs.sort()).toEqual([old, fresh].sort());
    expect(await placeOf(a, old)).toEqual([{ table: 'outbox', processed: true, attempts: 0 }]);
    expect(await placeOf(a, fresh)).toEqual([{ table: 'outbox_v2', processed: true, attempts: 0 }]);
    // A second rebuild finds nothing pending.
    expect(await rebuildPointers({ tenantId: a.tenantId })).toEqual({ tenants: 0, pointers: 0 });
  });

  describe('two runs of one job for an event of the new table', () => {
    let scratch: ScratchQueue;
    beforeAll(async () => {
      scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1 });
    });
    afterAll(async () => {
      await scratch?.drop();
    });

    async function fetchOne(): Promise<QueueJob> {
      const until = Date.now() + 3_000;
      for (;;) {
        const [job] = await scratch.queue.fetch('interactive');
        if (job) return job;
        if (Date.now() > until) throw new Error('no job fetched');
        await sleep(100);
      }
    }

    it('commit the effect once: the row lock is taken on the table that holds the row', async () => {
      const marker = newId();
      let entered = 0;
      let open!: () => void;
      const both = new Promise<void>((resolve) => {
        open = resolve;
      });
      const job = defineJob({
        name: `logsjobtest.${unique()}`,
        queue: 'interactive',
        feature: 'core',
        async handler(ctx) {
          if (++entered === 2) open();
          await both;
          await ctx.commit({
            actor: ctx.actor,
            action: 'logsjobtest.once',
            object: { kind: 'test', id: marker },
            authorize: async () => {},
            validate: async () => {},
            apply: async () => {},
            audit: () => ({}),
            events: () => [{ topic: 'logsjobtest.effect', payload: {} }],
          });
        },
      });
      useTestLogFlag('v2');
      const ref = await commitWith(getTenantDb(a.tenantId), (tx) => enqueueJob(tx, job, {}));
      await deletePointers(a);
      expect((await placeOf(a, ref)).map((p) => p.table)).toEqual(['outbox_v2']);
      const data: QueueJobData = { v: 1, job: job.name, tenantId: a.tenantId, ref, n: 0 };
      await scratch.queue.send('interactive', data);
      const firstRun = await fetchOne();
      await scratch.queue.send('interactive', { ...data, n: 1 });
      const secondRun = await fetchOne();
      const outcomes = await Promise.all([
        runJob(firstRun, { queue: scratch.queue, role: 'client' }),
        runJob(secondRun, { queue: scratch.queue, role: 'client' }),
      ]);
      expect(outcomes.sort()).toEqual(['done', 'skipped']);
      const effects = await inTenant<{ n: number }>(
        a,
        `select (select count(*) from tenant.audit_log where object_id = $1)
              + (select count(*) from tenant.audit_log_v2 where object_id = $1) as n`,
        [marker],
      );
      expect(Number(effects[0]?.n)).toBe(1);
      expect(await doneJobs(a, ref)).toEqual([job.name]);
      expect(await placeOf(a, ref)).toEqual([{ table: 'outbox_v2', processed: true, attempts: 0 }]);
    });
  });
});
