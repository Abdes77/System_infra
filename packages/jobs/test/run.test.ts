// T02AS07: one run of one queue job (docs/design/part-02.md sections 2.3 to 2.6, 4 "One run"),
// on a scratch queue with this file's own tenants. The jobs are put into the queue with
// `queue.send` and fetched by the test; the dispatcher follows in T02AS08.
import type { Actor, Change, Json, TenantWriteTx } from '@erp/db';
import { commitChange, getTenantDb, markEventDone, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type Queue,
  type QueueJob,
  type QueueJobData,
  type QueueName,
  WORK_QUEUES,
} from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelJob,
  configureJobs,
  defineJob,
  enqueueJob,
  FAILED_HOOK_MS,
  type JobContext,
  type JobResult,
  onEvent,
  RUN_LIMIT_MS,
  runFailedHook,
  runJob,
} from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
  vi.restoreAllMocks();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const jobName = () => `jobtest.${newId().replaceAll('-', '')}`;
const MISSING_FEATURE = 'jobtest.none';

const testActor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** A change that writes the outbox row of job `name` and resolves to its id. */
function queueing(name: string, payload: Json): Change<string> {
  return {
    actor: testActor(),
    action: 'jobtest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => enqueueJob(tx, name, payload),
    audit: () => ({}),
    events: () => [{ topic: 'jobtest.queued', payload: {} }],
  };
}

/** A change whose effect is its audit row (object id `marker`) and one event holding it. */
function effect(
  actor: Actor,
  marker: string,
  apply: (tx: TenantWriteTx) => Promise<void> = async () => {},
): Change<void> {
  return {
    actor,
    action: 'jobtest.effect',
    object: { kind: 'test', id: marker },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'jobtest.effect', payload: { marker } }],
  };
}

const eventFor = (t: TestTenant, name: string, payload: Json = {}) =>
  commitChange(getTenantDb(t.tenantId), queueing(name, payload));

/** An event of `topic` (not a job topic); resolves to its outbox id. */
async function topicEvent(t: TestTenant, topic: string): Promise<string> {
  let id = '';
  await commitChange(getTenantDb(t.tenantId), {
    ...queueing('unused', {}),
    apply: async (tx) => {
      id = await writeEvent(tx, { topic, payload: { n: 1 } });
      return id;
    },
  });
  return id;
}

/** Runs `sql` as erp_admin inside tenant `t` (read only, rolled back). */
function inTenant<R extends Record<string, unknown>>(
  t: TestTenant,
  sql: string,
  params: unknown[],
) {
  return withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(sql, params);
    await c.query('rollback');
    return rows;
  });
}

async function outboxRow(t: TestTenant, id: string) {
  const [row] = await inTenant<{ processed_at: Date | null; attempts: number }>(
    t,
    'select processed_at, attempts from tenant.outbox where id = $1::uuid',
    [id],
  );
  return row;
}

async function doneJobs(t: TestTenant, outboxId: string): Promise<string[]> {
  const rows = await inTenant<{ job: string }>(
    t,
    'select job from tenant.jobs_done where outbox_id = $1::uuid order by job',
    [outboxId],
  );
  return rows.map((r) => r.job);
}

async function effects(t: TestTenant, marker: string): Promise<{ audit: number; outbox: number }> {
  const [row] = await inTenant<{ audit: number; outbox: number }>(
    t,
    `select (select count(*)::int from tenant.audit_log where object_id = $1) as audit,
            (select count(*)::int from tenant.outbox where payload ->> 'marker' = $1) as outbox`,
    [marker],
  );
  return row as { audit: number; outbox: number };
}

describe('runJob', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let plan: string;
  let a: TestTenant;
  let b: TestTenant;
  let closed: TestTenant;
  let logged: string[];

  /** A row of the scratch schema's job table, read as erp_dispatch. */
  async function jobRow(id: string) {
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ state: string; output: unknown; data: unknown; start_after: Date }>(
        `select state, output, data, start_after from ${scratch.schema}.job where id = $1`,
        [id],
      ),
    );
    return rows[0];
  }

  async function fetchWithin(name: QueueName, ms = 3_000): Promise<QueueJob[]> {
    const until = Date.now() + ms;
    for (;;) {
      const jobs = await queue.fetch(name);
      if (jobs.length > 0 || Date.now() > until) return jobs;
      await sleep(100);
    }
  }

  /** Sends `data`, fetches it back and returns the fetched job. */
  async function sendAndFetch(data: QueueJobData, name: QueueName = 'interactive') {
    const id = await queue.send(name as 'interactive', data);
    expect(id).toBeTruthy();
    const [job] = await fetchWithin(name);
    expect(job?.id).toBe(id);
    return job as QueueJob;
  }

  const dataOf = (t: TestTenant | string, job: string, ref: string | null): QueueJobData => ({
    v: 1,
    job,
    tenantId: typeof t === 'string' ? t : t.tenantId,
    ref,
    n: 0,
  });

  const failedLines = () =>
    logged
      .filter((l) => l.startsWith('job.failed '))
      .map((l) => JSON.parse(l.slice('job.failed '.length)) as Record<string, unknown>);

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1, expireInSeconds: 2 });
    queue = scratch.queue;
    // The random end of the id: its first 12 characters are the millisecond, which two test
    // files that start together share (the plan key then collided).
    plan = `jobtestplan${newId().replaceAll('-', '').slice(-12)}`;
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
    closed = await createTestTenant({ planKey: plan, status: 'closed' });
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
    for (const t of [a, b, closed]) if (t) await purgeTenant(t.tenantId);
  }, 30_000);
  beforeEach(() => {
    logged = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    resetJobs();
    configureJobs({});
    // Retries come back at once (delay 0): leave every queue empty for the next test.
    for (const name of [...WORK_QUEUES, 'dead'] as QueueName[]) {
      for (;;) {
        const jobs = await queue.fetch(name, { batchSize: 50 });
        if (jobs.length === 0) break;
        for (const j of jobs) await queue.complete(name, j.id);
      }
    }
  });

  it('runs a job once with the context of design section 10, then records it done', async () => {
    const seen: JobContext[] = [];
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        seen.push(ctx);
      },
    });
    const ref = await eventFor(a, job.name, { hello: 'world' });
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('done');
    expect(seen).toHaveLength(1);
    const ctx = seen[0] as JobContext;
    expect(ctx.job).toBe(job.name);
    expect(ctx.tenantId).toBe(a.tenantId);
    expect(ctx.db.tenantId).toBe(a.tenantId);
    expect([ctx.attempt, ctx.lastAttempt]).toEqual([1, false]);
    expect(ctx.actor).toEqual({ userId: null, staffId: null, requestId: `job:${fetched.id}` });
    expect(ctx.event).toMatchObject({
      id: ref,
      topic: `job.${job.name}`,
      payload: { hello: 'world' },
    });
    expect(ctx.event?.createdAt).toBeInstanceOf(Date);
    expect(ctx.idempotencyKey).toBe(`${job.name}:${ref}`);
    expect(ctx.signal.aborted).toBe(false);
    expect((await jobRow(fetched.id))?.state).toBe('completed');
    expect(await doneJobs(a, ref)).toEqual([job.name]);
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();

    // A second queue job for the same event and job runs nothing.
    const again = await sendAndFetch(dataOf(a, job.name, ref));
    expect(again.id).not.toBe(fetched.id);
    expect(await runJob(again, { queue, role: 'client' })).toBe('skipped');
    expect(seen).toHaveLength(1);
    expect((await jobRow(again.id))?.state).toBe('completed');
  });

  it('a job whose event is done for it, processed, gone or cancelled runs nothing', async () => {
    let calls = 0;
    const job = defineJob({
      name: jobName(),
      queue: 'automation',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    const done = await eventFor(a, job.name);
    await markEventDone(getTenantDb(a.tenantId), done, job.name, null);
    const processed = await eventFor(a, job.name);
    await markEventDone(getTenantDb(a.tenantId), processed, 'jobtest.other', []);
    const cancelled = await eventFor(a, job.name);
    await commitChange(getTenantDb(a.tenantId), {
      ...queueing(job.name, {}),
      apply: async (tx) => {
        await cancelJob(tx, cancelled);
        return cancelled;
      },
    });
    for (const ref of [done, processed, cancelled, newId()]) {
      const fetched = await sendAndFetch(dataOf(a, job.name, ref), 'automation');
      expect(await runJob(fetched, { queue, role: 'client' }), ref).toBe('skipped');
      expect((await jobRow(fetched.id))?.state).toBe('completed');
    }
    expect(calls).toBe(0);
    expect(await doneJobs(a, processed)).toEqual(['jobtest.other']);
    expect(await doneJobs(a, cancelled)).toEqual([]);
  });

  it('a closed tenant, a gone tenant and a missing feature run nothing; the feature case is recorded done', async () => {
    let calls = 0;
    const handler = async () => {
      calls++;
    };
    const job = defineJob({ name: jobName(), queue: 'interactive', feature: 'core', handler });
    const off = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: MISSING_FEATURE,
      handler,
    });

    const ofClosed = await eventFor(closed, job.name);
    const c = await sendAndFetch(dataOf(closed, job.name, ofClosed));
    expect(await runJob(c, { queue, role: 'client' })).toBe('skipped');
    expect((await jobRow(c.id))?.state).toBe('completed');
    expect(await doneJobs(closed, ofClosed)).toEqual([]);
    expect((await outboxRow(closed, ofClosed))?.processed_at).toBeNull();

    const gone = await sendAndFetch(dataOf(newId(), job.name, newId()));
    expect(await runJob(gone, { queue, role: 'client' })).toBe('skipped');
    expect((await jobRow(gone.id))?.state).toBe('completed');

    const ref = await eventFor(a, off.name);
    const f = await sendAndFetch(dataOf(a, off.name, ref));
    expect(await runJob(f, { queue, role: 'client' })).toBe('skipped');
    expect((await jobRow(f.id))?.state).toBe('completed');
    expect(await doneJobs(a, ref)).toEqual([off.name]);
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();
    expect(calls).toBe(0);
    expect(failedLines()).toEqual([]);
  });

  it('a scheduled job (ref null) has no event, and its key holds the queue job time', async () => {
    const seen: JobContext[] = [];
    const job = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      async handler(ctx) {
        seen.push(ctx);
      },
    });
    const fetched = await sendAndFetch(dataOf(a, job.name, null), 'bulk');
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('done');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.event).toBeUndefined();
    expect(seen[0]?.idempotencyKey).toBe(
      `${job.name}:${a.tenantId}:${fetched.createdOn.toISOString()}`,
    );
  });

  it('an event is processed only when every subscribed job is done', async () => {
    const topic = `jobtest.t${newId().replaceAll('-', '')}`;
    const handler = async () => {};
    const one = defineJob({ name: jobName(), queue: 'interactive', feature: 'core', handler });
    const two = defineJob({ name: jobName(), queue: 'interactive', feature: 'core', handler });
    onEvent(topic, one);
    onEvent(topic, two);
    const ref = await topicEvent(a, topic);
    const first = await sendAndFetch(dataOf(a, one.name, ref));
    expect(await runJob(first, { queue, role: 'client' })).toBe('done');
    expect((await outboxRow(a, ref))?.processed_at).toBeNull();
    const second = await sendAndFetch(dataOf(a, two.name, ref));
    expect(await runJob(second, { queue, role: 'client' })).toBe('done');
    expect(await doneJobs(a, ref)).toEqual([one.name, two.name].sort());
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();
  });

  it('subscribersOf given by the caller decides when the event is processed', async () => {
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {},
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    const subscribersOf = () => [job.name, 'jobtest.elsewhere'];
    expect(await runJob(fetched, { queue, role: 'client', subscribersOf })).toBe('done');
    expect(await doneJobs(a, ref)).toEqual([job.name]);
    expect((await outboxRow(a, ref))?.processed_at).toBeNull();
  });

  it('ctx.commit that throws leaves neither its effect nor jobs_done', async () => {
    const marker = newId();
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        await ctx.commit(
          effect(ctx.actor, marker, async (tx) => {
            await writeEvent(tx, { topic: 'jobtest.partial', payload: { marker } });
            throw Object.assign(new Error('the change failed'), { code: 'jobtest_boom' });
          }),
        );
      },
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('failed');
    expect((await jobRow(fetched.id))?.output).toEqual({
      code: 'jobtest_boom',
      message: 'error message withheld',
    });
    expect(await effects(a, marker)).toEqual({ audit: 0, outbox: 0 });
    expect(await doneJobs(a, ref)).toEqual([]);
    expect((await outboxRow(a, ref))?.processed_at).toBeNull();
  });

  it('an effect committed through ctx.commit, then a crash before complete, is not repeated', async () => {
    const marker = newId();
    let calls = 0;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        calls++;
        await ctx.commit(effect(ctx.actor, marker));
      },
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    // The process dies after the handler's commit and before `complete`.
    const crashing: Queue = {
      ...queue,
      complete: async () => {
        throw new Error('the process died');
      },
    };
    await expect(runJob(fetched, { queue: crashing, role: 'client' })).rejects.toThrow(/died/);
    expect(await effects(a, marker)).toEqual({ audit: 1, outbox: 1 });
    expect(await doneJobs(a, ref)).toEqual([job.name]);
    expect((await jobRow(fetched.id))?.state).toBe('active');
    await scratch.age(fetched.id, 2.5); // past the scratch expiry of 2 s
    await queue.supervise();
    const [rerun] = await fetchWithin('interactive', 5_000);
    expect([rerun?.id, rerun?.attempt]).toEqual([fetched.id, 2]);
    expect(await runJob(rerun as QueueJob, { queue, role: 'client' })).toBe('skipped');
    expect(calls).toBe(1);
    expect(await effects(a, marker)).toEqual({ audit: 1, outbox: 1 });
    expect((await jobRow(fetched.id))?.state).toBe('completed');
  }, 20_000);

  it('two runs of one job for one event at the same time commit the effect once', async () => {
    const marker = newId();
    let entered = 0;
    let open!: () => void;
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        // Both runs have read the event as open before either commits.
        if (++entered === 2) open();
        await both;
        await ctx.commit(effect(ctx.actor, marker));
      },
    });
    const ref = await eventFor(a, job.name);
    // A run and its continuation after a crash between `send` and `complete`: two queue jobs.
    const first = await sendAndFetch(dataOf(a, job.name, ref));
    const second = await sendAndFetch({ ...dataOf(a, job.name, ref), n: 1 });
    const outcomes = await Promise.all([
      runJob(first, { queue, role: 'client' }),
      runJob(second, { queue, role: 'client' }),
    ]);
    expect(outcomes.sort()).toEqual(['done', 'skipped']);
    expect(await effects(a, marker)).toEqual({ audit: 1, outbox: 1 });
    expect(await doneJobs(a, ref)).toEqual([job.name]);
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();
    expect((await jobRow(first.id))?.state).toBe('completed');
    expect((await jobRow(second.id))?.state).toBe('completed');
    expect(failedLines()).toEqual([]);
  });

  it('again queues a continuation with n + 1 that uses no attempt, and records nothing until the end', async () => {
    const attempts: number[] = [];
    const job = defineJob({
      name: jobName(),
      queue: 'automation',
      feature: 'core',
      async handler(ctx): Promise<JobResult> {
        attempts.push(ctx.attempt);
        return attempts.length < 3 ? { again: {} } : undefined;
      },
    });
    const ref = await eventFor(a, job.name);
    let fetched = await sendAndFetch(dataOf(a, job.name, ref), 'automation');
    for (let n = 0; n < 2; n++) {
      expect(await runJob(fetched, { queue, role: 'client' })).toBe('again');
      expect((await jobRow(fetched.id))?.state).toBe('completed');
      expect(await doneJobs(a, ref)).toEqual([]);
      expect((await outboxRow(a, ref))?.processed_at).toBeNull();
      const [next] = await fetchWithin('automation');
      expect(next?.data).toEqual({ ...dataOf(a, job.name, ref), n: n + 1 });
      expect([next?.attempt, next?.lastAttempt]).toEqual([1, false]);
      fetched = next as QueueJob;
    }
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('done');
    expect(attempts).toEqual([1, 1, 1]);
    expect(await doneJobs(a, ref)).toEqual([job.name]);
  });

  it('again with afterSeconds delays the continuation', async () => {
    const job = defineJob({
      name: jobName(),
      queue: 'pdf',
      feature: 'core',
      async handler() {
        return { again: { afterSeconds: 120 } };
      },
    });
    const fetched = await sendAndFetch(dataOf(a, job.name, null), 'pdf');
    const before = Date.now();
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('again');
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ id: string; start_after: Date }>(
        `select id, start_after from ${scratch.schema}.job
          where name = 'pdf' and data ->> 'job' = $1 and (data ->> 'n')::int = 1`,
        [job.name],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(new Date(rows[0]?.start_after as Date).getTime()).toBeGreaterThanOrEqual(
      before + 110_000,
    );
    expect(await queue.fetch('pdf')).toEqual([]);
  });

  /** An error of the shape of `RecordTypeMovingError` (`@erp/records`, which jobs cannot import). */
  const movingError = (retryAfterSeconds: unknown = 5, code: unknown = 'RECORD_TYPE_MOVING') =>
    Object.assign(new Error('saving is paused'), { code, typeId: newId(), retryAfterSeconds });

  /** The waiting continuations of `job` in `name`, with the time each may start. */
  const waiting = (name: QueueName, job: string) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query<{ data: QueueJobData; start_after: Date }>(
        `select data, start_after from ${scratch.schema}.job
          where name = $1 and data ->> 'job' = $2 and state = 'created'`,
        [name, job],
      ),
    );

  it('a job refused because its type is moving runs again and uses no attempt', async () => {
    const reported = vi.fn();
    configureJobs({ report: reported });
    let moving = true;
    const attempts: number[] = [];
    const job = defineJob({
      name: jobName(),
      queue: 'automation',
      feature: 'core',
      async handler(ctx) {
        attempts.push(ctx.attempt);
        // From inside the run's own commit, as a write of the job would meet it.
        await ctx.commit(
          effect(ctx.actor, newId(), async () => {
            if (moving) throw movingError();
          }),
        );
      },
    });
    const ref = await eventFor(a, job.name);
    let fetched = await sendAndFetch(dataOf(a, job.name, ref), 'automation');
    // Refused on every run, more often than the queue has attempts (2 here), and also on a last
    // attempt: each time one continuation 5 seconds later, never sooner.
    for (let n = 0; n < 4; n++) {
      const before = Date.now();
      const run = { ...fetched, lastAttempt: n % 2 === 1 };
      expect(await runJob(run, { queue, role: 'client' })).toBe('again');
      expect((await jobRow(fetched.id))?.state).toBe('completed');
      expect(await doneJobs(a, ref)).toEqual([]);
      expect(await outboxRow(a, ref)).toEqual({ processed_at: null, attempts: 0 });
      const next = await waiting('automation', job.name);
      expect(next.map((r) => r.data)).toEqual([{ ...dataOf(a, job.name, ref), n: n + 1 }]);
      const at = new Date(next[0]?.start_after as Date).getTime();
      expect(at).toBeGreaterThanOrEqual(before + 5_000);
      expect(at).toBeLessThanOrEqual(Date.now() + 5_000);
      expect(await queue.fetch('automation')).toEqual([]);
      await withConn('dispatch', 'tenant', (c) =>
        c.query(
          `update ${scratch.schema}.job set start_after = now()
            where name = 'automation' and data ->> 'job' = $1 and state = 'created'`,
          [job.name],
        ),
      );
      const [again] = await fetchWithin('automation');
      expect(again?.attempt).toBe(1);
      fetched = again as QueueJob;
    }
    expect(failedLines()).toEqual([]);
    expect(reported).not.toHaveBeenCalled();
    moving = false;
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('done');
    expect(attempts).toEqual([1, 1, 1, 1, 1]);
    expect(await doneJobs(a, ref)).toEqual([job.name]);
  });

  it('an error that only looks like it stays a failure', async () => {
    let thrown: unknown;
    const job = defineJob({
      name: jobName(),
      queue: 'automation',
      feature: 'core',
      async handler() {
        throw thrown;
      },
    });
    const looks: unknown[] = [
      movingError(undefined, 'RECORD_TYPE_MOVED'),
      ...[0, -5, 61, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '5', null].map((s) =>
        movingError(s),
      ),
      Object.assign(new Error('no wait'), { code: 'RECORD_TYPE_MOVING' }),
      'RECORD_TYPE_MOVING',
      null,
    ];
    for (const look of looks) {
      thrown = look;
      const fetched = await sendAndFetch(dataOf(a, job.name, null), 'automation');
      const outcome = await runJob(fetched, { queue, role: 'client' });
      expect(outcome, String((look as { retryAfterSeconds?: unknown })?.retryAfterSeconds)).toBe(
        'failed',
      );
      // The retry (delay 0) is taken off the queue, so the next case fetches its own job.
      const [retry] = await fetchWithin('automation');
      expect(retry?.id).toBe(fetched.id);
      await queue.complete('automation', fetched.id);
    }
    // The bounds themselves are waits.
    for (const seconds of [1, 60]) {
      thrown = movingError(seconds);
      const fetched = await sendAndFetch(dataOf(b, job.name, null), 'automation');
      expect(await runJob(fetched, { queue, role: 'client' })).toBe('again');
      await withConn('dispatch', 'tenant', (c) =>
        c.query(`delete from ${scratch.schema}.job where data ->> 'job' = $1`, [job.name]),
      );
    }
  }, 20_000);

  it('a job knows how long it may still run', async () => {
    const seen: number[] = [];
    let after: (() => number) | undefined;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        after = () => ctx.remainingMs();
        seen.push(ctx.remainingMs());
        await sleep(100);
        seen.push(ctx.remainingMs());
      },
    });
    // The worker gives no limit of its own: 20 seconds.
    const worker = await sendAndFetch(dataOf(a, job.name, null));
    expect(await runJob(worker, { queue, role: 'client' })).toBe('done');
    // The minute route gives what is left of its budget.
    const drain = await sendAndFetch(dataOf(a, job.name, null));
    expect(await runJob(drain, { queue, role: 'client', timeLimitMs: 1_000 })).toBe('done');
    const [w1, w2, d1, d2] = seen as [number, number, number, number];
    expect(w1).toBeLessThanOrEqual(RUN_LIMIT_MS);
    expect(w1).toBeGreaterThan(RUN_LIMIT_MS - 1_000);
    expect(w1 - w2).toBeGreaterThanOrEqual(95);
    expect(d1).toBeLessThanOrEqual(1_000);
    expect(d1).toBeGreaterThan(500);
    expect(d1 - d2).toBeGreaterThanOrEqual(95);

    // Cut off: 0, and never below it afterwards.
    const cut = await sendAndFetch(dataOf(a, job.name, null));
    expect(await runJob(cut, { queue, role: 'client', timeLimitMs: 30 })).toBe('failed');
    expect(after?.()).toBe(0);
    await sleep(100);
    expect(after?.()).toBe(0);
    expect(seen.at(-1)).toBe(0);
  });

  it('loop-merges: with `loop` the continuations alternate between the keys 1 and 2; without it the number still grows', async () => {
    let loop = true;
    const job = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      async handler(): Promise<JobResult> {
        return { again: loop ? { afterSeconds: 0, loop: true } : { afterSeconds: 0 } };
      },
    });
    let fetched = await sendAndFetch(dataOf(a, job.name, null), 'bulk');
    const numbers: number[] = [];
    const goOn = async (times: number) => {
      for (let i = 0; i < times; i++) {
        expect(await runJob(fetched, { queue, role: 'client' })).toBe('again');
        const [next] = await fetchWithin('bulk');
        fetched = next as QueueJob;
        numbers.push((fetched.data as unknown as QueueJobData).n);
      }
    };
    await goOn(5);
    expect(numbers).toEqual([1, 2, 1, 2, 1]);
    loop = false;
    await goOn(3);
    expect(numbers.slice(5)).toEqual([2, 3, 4]);
    loop = true;
    await goOn(3);
    expect(numbers.slice(8)).toEqual([1, 2, 1]);
    await queue.complete('bulk', fetched.id);
  });

  it('loop-merges: two loops of one tenant become one; the loop of another tenant goes on beside it', async () => {
    const job = defineJob({
      name: jobName(),
      queue: 'bulk',
      feature: 'core',
      async handler(): Promise<JobResult> {
        return { again: { loop: true } };
      },
    });
    const start = (t: TestTenant, n: number) =>
      queue.send('bulk', { ...dataOf(t, job.name, null), n });
    /** The numbers of the tenant's waiting jobs. */
    const waiting = async (t: TestTenant) =>
      (
        await withConn('dispatch', 'tenant', (c) =>
          c.query<{ n: number }>(
            `select (data ->> 'n')::int as n from ${scratch.schema}.job
              where name = 'bulk' and state = 'created' and data ->> 'job' = $1
                and data ->> 'tenantId' = $2 order by 1`,
            [job.name, t.tenantId],
          ),
        )
      ).map((r) => Number(r.n));
    const step = async () => {
      const [fetched] = await fetchWithin('bulk');
      expect(await runJob(fetched as QueueJob, { queue, role: 'client' })).toBe('again');
    };
    for (const n of [0, 1]) expect(await start(a, n)).toBeTruthy();
    // A key that waits is not taken twice.
    expect(await start(a, 0)).toBeNull();
    // `#0` ends on the key `#1` of the other loop.
    await step();
    expect(await waiting(a)).toEqual([1]);
    for (let i = 0; i < 4; i++) {
      await step();
      expect(await waiting(a)).toHaveLength(1);
    }
    // A schedule beside the living loop, and two loops one key apart.
    expect(await start(a, 0)).toBeTruthy();
    for (let i = 0; i < 4; i++) await step();
    expect(await waiting(a)).toHaveLength(1);
    expect(await start(b, 0)).toBeTruthy();
    for (let i = 0; i < 4; i++) await step();
    expect(await waiting(a)).toHaveLength(1);
    expect(await waiting(b)).toHaveLength(1);
  });

  it('a handler that ignores its signal is cut at the limit, counted as timeout, and cannot commit afterwards', async () => {
    expect(RUN_LIMIT_MS).toBe(20_000);
    const marker = newId();
    const slowMarker = newId();
    let finished!: () => void;
    const ended = new Promise<void>((resolve) => {
      finished = resolve;
    });
    let late: unknown;
    let signal: AbortSignal | undefined;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        signal = ctx.signal;
        await sleep(600);
        try {
          await ctx.commit(effect(ctx.actor, marker));
        } catch (error) {
          late = error;
        }
        finished();
      },
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    const started = Date.now();
    expect(await runJob(fetched, { queue, role: 'client', timeLimitMs: 200 })).toBe('failed');
    expect(Date.now() - started).toBeLessThan(550);
    expect(signal?.aborted).toBe(true);
    expect((await jobRow(fetched.id))?.output).toMatchObject({ code: 'timeout' });
    await ended;
    expect((late as { code?: string })?.code).toBe('timeout');
    expect(await effects(a, marker)).toEqual({ audit: 0, outbox: 0 });
    expect(await doneJobs(a, ref)).toEqual([]);
    expect(failedLines()).toEqual([
      { job: job.name, queue: 'interactive', tenantId: a.tenantId, code: 'timeout', attempt: 1 },
    ]);

    // A commit already under way when the limit passes rolls back.
    let slowDone!: () => void;
    const slowEnded = new Promise<void>((resolve) => {
      slowDone = resolve;
    });
    const slow = defineJob({
      name: jobName(),
      queue: 'automation',
      feature: 'core',
      async handler(ctx) {
        try {
          await ctx.commit(effect(ctx.actor, slowMarker, () => sleep(600)));
        } finally {
          slowDone();
        }
      },
    });
    const ref2 = await eventFor(a, slow.name);
    const f2 = await sendAndFetch(dataOf(a, slow.name, ref2), 'automation');
    expect(await runJob(f2, { queue, role: 'client', timeLimitMs: 200 })).toBe('failed');
    await slowEnded;
    expect(await effects(a, slowMarker)).toEqual({ audit: 0, outbox: 0 });
    expect(await doneJobs(a, ref2)).toEqual([]);
  });

  it('a commit past its last check when the limit passes has landed before the run is given up', async () => {
    const marker = newId();
    let committed = false;
    let afterwards: unknown;
    let finished!: () => void;
    const ended = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        const started = Date.now();
        const change = effect(ctx.actor, marker);
        await ctx.commit({
          ...change,
          // The limit passes inside `events`, after the runner's last check: the timer fires
          // while the event rows are written, with the transaction about to commit.
          events: (result) => {
            while (Date.now() - started < 300) {
              // Holds the event loop, so the timer cannot fire before `events` has returned.
            }
            return change.events(result);
          },
        });
        committed = true;
        try {
          await ctx.commit(effect(ctx.actor, newId()));
        } catch (error) {
          afterwards = error;
        }
        finished();
      },
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    // What the run has committed at the moment the runner gives it up and fails the job.
    let committedAtFail: boolean | undefined;
    const watching: Queue = {
      ...queue,
      fail: (...args) => {
        committedAtFail = committed;
        return queue.fail(...args);
      },
    };
    expect(await runJob(fetched, { queue: watching, role: 'client', timeLimitMs: 200 })).toBe(
      'failed',
    );
    // Nothing of this run is still on its way to the database: the commit is in.
    expect(committedAtFail).toBe(true);
    expect(await effects(a, marker)).toEqual({ audit: 1, outbox: 1 });
    expect(await doneJobs(a, ref)).toEqual([job.name]);
    expect((await jobRow(fetched.id))?.output).toMatchObject({ code: 'timeout' });
    await ended;
    expect((afterwards as { code?: string })?.code).toBe('timeout');
    // The retry finds the job done and repeats nothing.
    const [retry] = await fetchWithin('interactive');
    expect(retry?.id).toBe(fetched.id);
    expect(await runJob(retry as QueueJob, { queue, role: 'client' })).toBe('skipped');
    expect(await effects(a, marker)).toEqual({ audit: 1, outbox: 1 });
  });

  it('a scrubber that throws still fails the job, with a fixed message', async () => {
    configureJobs({
      scrub: (text) => {
        throw new Error(`cannot scrub: ${text}`);
      },
    });
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        throw Object.assign(new Error('secret@example.com'), { code: 'jobtest_scrub' });
      },
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('failed');
    expect((await jobRow(fetched.id))?.output).toEqual({
      code: 'jobtest_scrub',
      message: 'error message withheld (the scrubber failed)',
    });
    expect(failedLines()).toHaveLength(1);
    expect(logged.join('\n')).not.toContain('example.com');
  });

  it('a job naming tenant B with an outbox id of tenant A does nothing in either tenant', async () => {
    let calls = 0;
    const handler = async () => {
      calls++;
    };
    const job = defineJob({ name: jobName(), queue: 'interactive', feature: 'core', handler });
    const off = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: MISSING_FEATURE,
      handler,
    });
    for (const def of [job, off]) {
      const ref = await eventFor(a, def.name);
      const forged = await sendAndFetch(dataOf(b, def.name, ref));
      expect(await runJob(forged, { queue, role: 'client' })).toBe('skipped');
      expect(await doneJobs(a, ref)).toEqual([]);
      expect(await doneJobs(b, ref)).toEqual([]);
      expect(await outboxRow(a, ref)).toMatchObject({ processed_at: null, attempts: 0 });
    }
    expect(calls).toBe(0);
  });

  it('data with an extra key fails with bad_data and touches nothing', async () => {
    let calls = 0;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    const ref = await eventFor(a, job.name);
    const fetched = await sendAndFetch(dataOf(a, job.name, ref));
    const tampered = { ...fetched, data: { ...(fetched.data as object), extra: 1 } };
    expect(await runJob(tampered, { queue, role: 'client' })).toBe('failed');
    expect((await jobRow(fetched.id))?.output).toMatchObject({ code: 'bad_data' });
    expect(calls).toBe(0);
    expect(await doneJobs(a, ref)).toEqual([]);
    expect(await outboxRow(a, ref)).toMatchObject({ processed_at: null, attempts: 0 });
    expect(failedLines()).toEqual([
      { job: null, queue: 'interactive', tenantId: null, code: 'bad_data', attempt: 1 },
    ]);
  });

  it('an unknown job name fails with unknown_job', async () => {
    const name = jobName();
    const fetched = await sendAndFetch(dataOf(a, name, newId()));
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('failed');
    expect((await jobRow(fetched.id))?.output).toMatchObject({ code: 'unknown_job' });
    expect(failedLines()).toEqual([
      { job: name, queue: 'interactive', tenantId: a.tenantId, code: 'unknown_job', attempt: 1 },
    ]);
  });

  it('a throw is failed with its code and the scrubbed message, cut at 500; on the last attempt failEvent runs first', async () => {
    configureJobs({ scrub: (text) => text.replaceAll(/\S+@\S+/g, '[email]') });
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        if (ctx.attempt === 1) {
          throw Object.assign(new Error(`mail to someone@example.com ${'x'.repeat(800)}`), {
            code: 'jobtest_first',
          });
        }
        throw Object.assign(new Error('second'), { code: 'not a valid code' });
      },
    });
    const ref = await eventFor(a, job.name);
    const first = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(first, { queue, role: 'client' })).toBe('failed');
    const output = (await jobRow(first.id))?.output as { code: string; message: string };
    expect(Object.keys(output).sort()).toEqual(['code', 'message']);
    expect(output.code).toBe('jobtest_first');
    expect(output.message).toHaveLength(500);
    expect(output.message.startsWith('mail to [email] xxx')).toBe(true);
    expect((await outboxRow(a, ref))?.attempts).toBe(0);
    const [second] = await fetchWithin('interactive');
    expect([second?.id, second?.lastAttempt]).toEqual([first.id, true]);
    expect(await runJob(second as QueueJob, { queue, role: 'client' })).toBe('failed');
    expect((await jobRow(first.id))?.output).toEqual({ code: 'error', message: 'second' });
    expect((await outboxRow(a, ref))?.attempts).toBe(10);
    expect(failedLines().map((l) => [l.code, l.attempt])).toEqual([
      ['jobtest_first', 1],
      ['error', 2],
    ]);
    expect(logged.join('\n')).not.toContain('example.com');
  });

  it('failed: called once the last attempt failed, with the event and the code; never for an earlier attempt', async () => {
    const seen: { attempt: string; topic: string | undefined; code: string; tenantId: string }[] =
      [];
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        throw Object.assign(new Error('no'), { code: 'jobtest_no' });
      },
      async failed(ctx) {
        seen.push({
          attempt: ctx.actor.requestId,
          topic: ctx.event?.topic,
          code: ctx.code,
          tenantId: ctx.tenantId,
        });
      },
    });
    const ref = await eventFor(a, job.name);
    const first = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(first, { queue, role: 'client' })).toBe('failed');
    expect(seen).toEqual([]);
    const [second] = await fetchWithin('interactive');
    expect(second?.lastAttempt).toBe(true);
    expect(await runJob(second as QueueJob, { queue, role: 'client' })).toBe('failed');
    expect(seen).toEqual([
      {
        attempt: `job:${first.id}`,
        topic: `job.${job.name}`,
        code: 'jobtest_no',
        tenantId: a.tenantId,
      },
    ]);
    expect((await outboxRow(a, ref))?.attempts).toBe(10);
  });

  it('failed: also called when the run fails for good before its handler starts; a hook that throws changes nothing', async () => {
    let handled = 0;
    let hooks = 0;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        handled++;
      },
      async failed() {
        hooks++;
        throw new Error('the hook itself fails, with a secret@example.com');
      },
    });
    const ref = await eventFor(a, job.name);
    // The run fails where the runner reads who else waits for the event: before the handler.
    const options = {
      queue,
      role: 'client' as const,
      subscribersOf: () => {
        throw Object.assign(new Error('away'), { code: 'jobtest_away' });
      },
    };
    const first = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(first, options)).toBe('failed');
    expect(hooks).toBe(0);
    const [second] = await fetchWithin('interactive');
    expect(await runJob(second as QueueJob, options)).toBe('failed');
    expect(handled).toBe(0);
    expect(hooks).toBe(1);
    expect((await jobRow(first.id))?.output).toMatchObject({ code: 'jobtest_away' });
    expect(logged.filter((l) => l.startsWith('job.failed_hook '))).toHaveLength(1);
    expect(logged.join('\n')).not.toContain('example.com');
  });

  it('failed: a hook that never answers is given up after 5 seconds, its signal aborted, with a log line', async () => {
    let signal: AbortSignal | undefined;
    const job = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {},
      failed(ctx) {
        signal = ctx.signal;
        return new Promise<void>(() => {});
      },
    });
    expect(FAILED_HOOK_MS).toBe(5_000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let ended = false;
      const failed = { id: newId(), job: job.name, tenantId: a.tenantId, ref: null, code: 'x' };
      const running = runFailedHook(failed, 'client').then(() => {
        ended = true;
      });
      await vi.advanceTimersByTimeAsync(4_999);
      expect([ended, signal?.aborted]).toEqual([false, false]);
      await vi.advanceTimersByTimeAsync(1);
      expect([ended, signal?.aborted]).toEqual([true, true]);
      await running;
    } finally {
      vi.useRealTimers();
    }
    expect(logged.filter((l) => l.startsWith('job.failed_hook '))).toHaveLength(1);
  });

  it('@settle sets processed_at for its ids in its tenant only', async () => {
    const one = await topicEvent(a, 'jobtest.nobody');
    const two = await topicEvent(a, 'jobtest.nobody');
    const ofB = await topicEvent(b, 'jobtest.nobody');
    const fetched = await sendAndFetch({
      v: 1,
      job: '@settle',
      tenantId: a.tenantId,
      ref: null,
      n: 0,
      refs: [one, two, ofB],
    });
    expect(await runJob(fetched, { queue, role: 'client' })).toBe('done');
    expect((await outboxRow(a, one))?.processed_at).not.toBeNull();
    expect((await outboxRow(a, two))?.processed_at).not.toBeNull();
    expect((await outboxRow(b, ofB))?.processed_at).toBeNull();
  });
});
