// T02AS04: the queue client `@erp/db/queue` (docs/design/part-02.md sections 2.1 to 2.7): a whole
// cycle as `erp_dispatch` on a scratch pg-boss schema, then openQueue, ensureQueues and one
// supervise pass on the real schema `pgboss`, and at the end the role still owns nothing.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../src/contract.ts';
import { DbEnvError } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { commitChange, getTenantDb } from '../src/index.ts';
import {
  assertDispatchConfigured,
  BURST_READY,
  DEAD_QUEUE,
  dispatchConfigured,
  dispatchDatabaseIds,
  JobFailure,
  jobKey,
  openQueue,
  parseQueueData,
  QUEUE_NAMES,
  QUEUE_SETTINGS,
  type Queue,
  QueueDataError,
  type QueueError,
  type QueueJob,
  type QueueJobData,
  type QueueName,
  queueOptionsFor,
  WORK_QUEUES,
  workOptionsFor,
} from '../src/queue.ts';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '../src/testing.ts';
import { testChange } from './write-path/support.ts';

const DENIED = '42501';
const OVERRIDES = { expireInSeconds: 2, retryDelay: 1, retryLimit: 1 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const data = (over: Partial<QueueJobData> = {}): QueueJobData => ({
  v: 1,
  job: 'test.queue',
  tenantId: randomUUID(),
  ref: randomUUID(),
  n: 0,
  ...over,
});

/** Fetches until a job comes back or `ms` passed. */
async function fetchWithin(queue: Queue, name: QueueName, ms: number) {
  const until = Date.now() + ms;
  for (;;) {
    const jobs = await queue.fetch(name);
    if (jobs.length > 0 || Date.now() > until) return jobs;
    await sleep(100);
  }
}

/** A row of a job table, read as erp_dispatch. */
async function jobRow(schema: string, id: string) {
  const rows = await withConn('dispatch', 'tenant', (c) =>
    c.query<{ name: string; state: string; output: unknown; retry_count: number }>(
      `select name, state, output, retry_count from ${schema}.job where id = $1`,
      [id],
    ),
  );
  return rows[0];
}

/** Queue rows of a pg-boss schema, read as erp_dispatch. */
function queueRows(schema: string) {
  return withConn('dispatch', 'tenant', (c) =>
    c.query<{
      name: string;
      policy: string;
      retry_limit: number;
      retry_delay: number;
      retry_backoff: boolean;
      retry_delay_max: number | null;
      expire_seconds: number;
      dead_letter: string | null;
      partition: boolean;
    }>(
      `select name, policy, retry_limit, retry_delay, retry_backoff, retry_delay_max,
              expire_seconds, dead_letter, partition
         from ${schema}.queue where name = any($1::text[]) order by name`,
      [[...QUEUE_NAMES]],
    ),
  );
}

describe('the queue client on a scratch schema, as erp_dispatch', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  beforeAll(async () => {
    scratch = await scratchQueue(OVERRIDES);
    queue = scratch.queue;
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 30_000);

  it('connects as erp_dispatch in a schema of its own', async () => {
    expect(scratch.schema).toMatch(/^pgboss_t_[0-9]+_[0-9a-f]+$/);
    expect(queue.schema).toBe(scratch.schema);
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query<{ usename: string }>(
        `select distinct usename::text from pg_stat_activity where application_name = 'erp-dispatch'`,
      ),
    );
    expect(rows.map((r) => r.usename)).toEqual(['erp_dispatch']);
  });

  it('ensureQueues runs twice and leaves the seven queues with the overrides, exclusive, dead letter dead', async () => {
    const first = await queue.ensureQueues(OVERRIDES);
    const second = await queue.ensureQueues(OVERRIDES);
    expect(second).toEqual(first);
    const rows = await queueRows(scratch.schema);
    expect(rows.map((r) => r.name).sort()).toEqual([...QUEUE_NAMES].sort());
    for (const r of rows) {
      expect(r.policy, r.name).toBe('exclusive');
      expect(r.partition, r.name).toBe(false);
      expect(r.expire_seconds, r.name).toBe(2);
      if (r.name === DEAD_QUEUE) {
        expect(r.retry_limit).toBe(0);
        expect(r.dead_letter).toBeNull();
      } else {
        expect([r.retry_limit, r.retry_delay, r.retry_backoff, r.dead_letter], r.name).toEqual([
          1,
          1,
          true,
          DEAD_QUEUE,
        ]);
      }
    }
  });

  it('send, fetch and complete: the job carries id, queue, data, attempt, lastAttempt, createdOn', async () => {
    const d = data();
    const id = await queue.send('interactive', d);
    expect(id).toEqual(expect.any(String));
    const [job] = await queue.fetch('interactive');
    expect(job).toEqual({
      id,
      queue: 'interactive',
      data: d,
      attempt: 1,
      lastAttempt: false,
      createdOn: expect.any(Date),
    } satisfies QueueJob);
    expect(await queue.complete('interactive', id as string)).toBe(true);
    expect(await queue.complete('interactive', id as string)).toBe(false);
    expect((await jobRow(scratch.schema, id as string))?.state).toBe('completed');
  });

  it('jobs made within one millisecond are fetched in the order of their events', async () => {
    // Two of each of eight tenants (a tenant has two places), the newer event's job first in the table.
    const refs = Array.from({ length: 16 }, () => newId());
    const tenantIds = Array.from({ length: 8 }, () => randomUUID());
    for (const [i, ref] of [...refs.entries()].reverse()) {
      await queue.send('interactive', data({ tenantId: tenantIds[i % 8] as string, ref }));
    }
    await withConn('migrator', 'tenant', async (c) => {
      await c.query(
        `update ${scratch.schema}.job
            set created_on = date_trunc('milliseconds', now())
                  + array_position($2::text[], data ->> 'ref') * interval '1 microsecond'
          where data ->> 'tenantId' = any($1::text[])`,
        [tenantIds, refs],
      );
      // As autovacuum does at a moment of its own: the plan of the claim is then another one.
      await c.query(`analyze ${scratch.schema}.job`);
    });
    const jobs = await queue.fetch('interactive', { batchSize: 50, tenantIds });
    for (const job of jobs) await queue.complete('interactive', job.id);
    expect(jobs.map((job) => (job.data as QueueJobData).ref)).toEqual(refs);
  });

  it('the same key sent twice queues once, also while the job runs; another n is another key', async () => {
    const d = data();
    expect(jobKey(d)).toBe(`test.queue:${d.ref}#0`);
    expect(jobKey({ ...d, ref: null })).toBe(`test.queue:${d.tenantId}#0`);
    const id = await queue.send('interactive', d);
    expect(id).toEqual(expect.any(String));
    expect(await queue.send('interactive', d)).toBeNull();
    const [job] = await queue.fetch('interactive');
    expect(job?.id).toBe(id);
    expect(await queue.send('interactive', d)).toBeNull();
    const next = await queue.send('interactive', { ...d, n: 1 });
    expect(next).toEqual(expect.any(String));
    const [cont] = await queue.fetch('interactive');
    expect(cont?.id).toBe(next);
    await queue.complete('interactive', id as string);
    await queue.complete('interactive', next as string);
  });

  it('a failed job is retried after the queue delay with its attempt count, then lands in dead; only { code, message } is stored', async () => {
    const d = data({ job: 'test.retry' });
    const id = (await queue.send('interactive', d)) as string;
    const [first] = await queue.fetch('interactive');
    expect([first?.id, first?.attempt, first?.lastAttempt]).toEqual([id, 1, false]);
    const failure = { code: 'test_failed', message: 'first run failed' };
    expect(await queue.fail('interactive', id, failure)).toBe(true);
    const row = await jobRow(scratch.schema, id);
    expect([row?.state, row?.output]).toEqual(['retry', failure]);
    // Not before the retry delay.
    expect(await queue.fetch('interactive')).toEqual([]);
    const [second] = await fetchWithin(queue, 'interactive', 5_000);
    expect([second?.id, second?.attempt, second?.lastAttempt]).toEqual([id, 2, true]);
    expect(await queue.fail('interactive', id, failure)).toBe(true);
    expect((await jobRow(scratch.schema, id))?.state).toBe('failed');
    expect(await queue.fetch('interactive')).toEqual([]);
    const [dead] = await fetchWithin(queue, DEAD_QUEUE, 2_000);
    expect(dead).toMatchObject({ queue: DEAD_QUEUE, data: d, attempt: 1, lastAttempt: true });
    expect(await queue.complete(DEAD_QUEUE, dead?.id as string)).toBe(true);
  }, 20_000);

  it('fail passes nothing but a cleaned code and message (queue pdf)', async () => {
    const id = (await queue.send('pdf', data())) as string;
    await queue.fetch('pdf');
    const raw = Object.assign(new Error('x'.repeat(800)), {
      code: 'bad code with spaces',
      detail: 'secret@example.com',
    });
    await queue.fail('pdf', id, raw);
    const output = (await jobRow(scratch.schema, id))?.output as Record<string, string>;
    expect(Object.keys(output).sort()).toEqual(['code', 'message']);
    expect(output.code).toBe('error');
    expect(output.message).toHaveLength(500);
  });

  it('a job fetched and never completed returns after its expiry only once supervise() ran (queue bulk)', async () => {
    const d = data({ job: 'test.expire' });
    const id = (await queue.send('bulk', d)) as string;
    const [job] = await queue.fetch('bulk');
    expect(job?.id).toBe(id);
    await scratch.age(id, 3); // past the scratch expiry of 2 s, on the job's own start time
    expect(await queue.fetch('bulk')).toEqual([]);
    expect((await jobRow(scratch.schema, id))?.state).toBe('active');
    await queue.supervise();
    const [again] = await fetchWithin(queue, 'bulk', 5_000);
    expect([again?.id, again?.attempt]).toEqual([id, 2]);
    await queue.complete('bulk', id);
  }, 20_000);

  // T09ES01b: a customer's receiver that hangs holds its workspace's webhooks only.
  it('while a tenant has an active job on webhooks, its job on automation is handed out and a second webhook job waits', async () => {
    const tenantId = randomUUID();
    const first = await queue.send('webhooks', data({ tenantId }));
    const [active] = await queue.fetch('webhooks');
    expect(active?.id).toBe(first);
    const second = await queue.send('webhooks', data({ tenantId }));
    const workflow = await queue.send('automation', data({ tenantId }));
    const [handedOut] = await queue.fetch('automation');
    expect(handedOut?.id).toBe(workflow);
    expect(await queue.fetch('webhooks')).toEqual([]);
    await queue.complete('automation', workflow as string);
    await queue.complete('webhooks', first as string);
    // Its place is free again.
    const [next] = await queue.fetch('webhooks');
    expect(next?.id).toBe(second);
    await queue.complete('webhooks', second as string);
  });

  // In a small table the claim walks an index by time and gives its rows back in that order by luck;
  // in a bigger one it gives them back as they are stored, and a new row may take a freed place in front.
  it('a fetch of several jobs hands them out oldest first, however their rows are stored', async () => {
    for (let i = 0; i < 300; i++) await queue.send('bulk', data());
    const done = await queue.fetch('bulk', { batchSize: 300 });
    for (const j of done) await queue.complete('bulk', j.id);
    expect(done).toHaveLength(300);

    const sent: string[] = [];
    for (let i = 0; i < 6; i++) sent.push((await queue.send('bulk', data())) as string);
    // Written again one by one, the first one first: the row stored last is that of the oldest job.
    await withConn('dispatch', 'tenant', async (c) => {
      for (const [i, id] of sent.entries()) {
        await c.query(
          `update ${scratch.schema}.job set created_on = now() - make_interval(mins => $2::int)
            where id = $1::uuid`,
          [id, i + 1],
        );
      }
    });
    const jobs = await queue.fetch('bulk', { batchSize: 10 });
    for (const j of jobs) await queue.complete('bulk', j.id);
    expect(jobs.map((j) => sent.indexOf(j.id))).toEqual([5, 4, 3, 2, 1, 0]);
  });

  // `webhooks` too (T09E): a workspace that floods it holds one place, the next goes to another.
  it('a tenant with many waiting jobs takes no more than its per-tenant share of one fetch batch', async () => {
    for (const name of ['automation', 'interactive', 'webhooks'] as const) {
      const busy = randomUUID();
      const other = randomUUID();
      for (let i = 0; i < 6; i++) await queue.send(name, data({ tenantId: busy }));
      await queue.send(name, data({ tenantId: other }));
      const jobs = await queue.fetch(name, { batchSize: 7 });
      const of = (t: string) => jobs.filter((j) => (j.data as QueueJobData).tenantId === t).length;
      const share = QUEUE_SETTINGS[name].perTenant as number;
      expect(of(busy), name).toBeGreaterThanOrEqual(1);
      expect(of(busy), name).toBeLessThanOrEqual(share);
      expect(of(other), name).toBe(1);
      for (const j of jobs) await queue.complete(name, j.id);
      // The rest of the busy tenant's jobs, a share at a time, so later tests find the queue empty.
      for (let left = 6 - of(busy); left > 0; ) {
        const more = await queue.fetch(name, { batchSize: 7 });
        expect(more.length, name).toBeGreaterThan(0);
        expect(more.length, name).toBeLessThanOrEqual(share);
        for (const j of more) await queue.complete(name, j.id);
        left -= more.length;
      }
      expect(await queue.fetch(name)).toEqual([]);
    }
  });

  it('send refuses data that is not exactly { v, job, tenantId, ref, n } (refs only on @settle)', async () => {
    const d = data();
    const refused: unknown[] = [
      { ...d, extra: 1 },
      { v: 1, job: d.job, tenantId: d.tenantId, n: 0 },
      { ...d, tenantId: 'not-a-uuid' },
      { ...d, refs: [randomUUID()] },
      { ...d, ref: 'x' },
      { ...d, n: -1 },
      { ...d, n: 1.5 },
      { ...d, v: 2 },
      { ...d, job: 'bad:job#name' },
      { ...d, job: '@settle', refs: [] },
      { ...d, job: '@settle', refs: Array.from({ length: 501 }, () => randomUUID()) },
      { ...d, job: '@settle', refs: ['nope'] },
      null,
      [d],
    ];
    for (const r of refused) {
      await expect(
        queue.send('interactive', r as QueueJobData),
        JSON.stringify(r)?.slice(0, 80),
      ).rejects.toBeInstanceOf(QueueDataError);
    }
    await expect(queue.send('dead' as 'interactive', d)).rejects.toThrow(/unknown work queue/);
    const settle = data({ job: '@settle', ref: null, refs: [randomUUID(), randomUUID()] });
    const id = await queue.send('interactive', settle);
    const [job] = await queue.fetch('interactive');
    expect([job?.id, job?.data]).toEqual([id, settle]);
    await queue.complete('interactive', id as string);
  });

  it('`without` is taken as 1 to 100 names of other jobs beside a ref, and changes no key', async () => {
    const d = data();
    const without = ['invoicing.recalc', 'on.record.*'];
    const refused: Record<string, unknown>[] = [
      { ...d, without: [] },
      { ...d, without: 'invoicing.recalc' },
      { ...d, without: undefined },
      { ...d, without: null },
      { ...d, without: ['bad:job#name'] },
      { ...d, without: [7] },
      { ...d, without: ['@settle'] },
      { ...d, without: ['ok', d.job] },
      { ...d, without: Array.from({ length: 101 }, (_, i) => `job.${i}`) },
      { ...d, ref: null, without },
      { ...d, job: '@settle', refs: [randomUUID()], without },
      { ...d, job: '@settle', ref: null, refs: [randomUUID()], without },
    ];
    for (const r of refused) {
      expect(() => parseQueueData(r), JSON.stringify(r).slice(0, 200)).toThrow(QueueDataError);
    }
    expect(parseQueueData({ ...d, without })).toEqual({ ...d, without });
    expect(jobKey({ ...d, without })).toBe(jobKey(d));
    // Data without it is byte for byte what it was.
    expect(JSON.stringify(parseQueueData(d))).toBe(
      JSON.stringify({ v: 1, job: d.job, tenantId: d.tenantId, ref: d.ref, n: d.n }),
    );
    const id = await queue.send('interactive', { ...d, without });
    // The same job, whoever is left out: one waits per key.
    expect(await queue.send('interactive', d)).toBeNull();
    const [job] = await queue.fetch('interactive');
    expect([job?.id, job?.data]).toEqual([id, { ...d, without }]);
    await queue.complete('interactive', id as string);
  });

  it('work runs jobs with the product limits; a thrown JobFailure is stored as its code and message, any other error as internal', async () => {
    const seen: QueueJob[] = [];
    const ok = data({ job: 'test.work.ok' });
    const cleaned = data({ job: 'test.work.cleaned' });
    const raw = data({ job: 'test.work.raw' });
    const info = await queue.work('interactive', async (job) => {
      seen.push(job);
      const job_ = (job.data as QueueJobData).job;
      if (job_ === cleaned.job) throw new JobFailure('test_cleaned', 'a cleaned message');
      if (job_ === raw.job) throw new Error('mail secret@example.com failed for value 42');
    });
    expect(info.options).toEqual({
      batchSize: 1,
      includeMetadata: true,
      localConcurrency: 8,
      groupConcurrency: 2,
      pollingIntervalSeconds: 0.5,
      burstWhenReadyExceeds: BURST_READY,
    });
    const ids = await Promise.all([ok, cleaned, raw].map((d) => queue.send('interactive', d)));
    const until = Date.now() + 5_000;
    while (Date.now() < until) {
      const states = await Promise.all(ids.map((id) => jobRow(scratch.schema, id as string)));
      if (states.every((s) => s?.state !== 'created' && s?.state !== 'active')) break;
      await sleep(100);
    }
    const [a, b, c] = await Promise.all(ids.map((id) => jobRow(scratch.schema, id as string)));
    expect(a?.state).toBe('completed');
    expect([b?.state, b?.output]).toEqual([
      'retry',
      { code: 'test_cleaned', message: 'a cleaned message' },
    ]);
    expect(c?.state).toBe('retry');
    expect(c?.output).toEqual({
      code: 'internal',
      message: 'The job failed with an error that was not cleaned.',
    });
    expect(JSON.stringify(c?.output)).not.toContain('secret@example.com');
    expect(seen[0]).toMatchObject({ queue: 'interactive', attempt: 1, lastAttempt: false });
  }, 20_000);
});

describe('a scratch queue with retryDelay 0 (the zero delays of later test helpers)', () => {
  let scratch: ScratchQueue;
  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1, expireInSeconds: 2 });
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 30_000);

  it('retries a failed job at once, and ensureQueues switches back-off on and off again', async () => {
    const { queue } = scratch;
    const zero = (await queueRows(scratch.schema)).find((r) => r.name === 'interactive');
    expect([zero?.retry_delay, zero?.retry_backoff, zero?.retry_delay_max]).toEqual([
      0,
      false,
      null,
    ]);

    const id = (await queue.send('interactive', data({ job: 'test.zero' }))) as string;
    const [first] = await queue.fetch('interactive');
    expect(first?.id).toBe(id);
    await queue.fail('interactive', id, { code: 'test_failed', message: 'again' });
    // pg-boss's back-off would wait at least 1 s; without it the retry is due now.
    const [second] = await queue.fetch('interactive');
    expect([second?.id, second?.attempt, second?.lastAttempt]).toEqual([id, 2, true]);
    await queue.complete('interactive', id);

    await queue.ensureQueues({ retryDelay: 1 });
    const on = (await queueRows(scratch.schema)).find((r) => r.name === 'interactive');
    expect([on?.retry_delay, on?.retry_backoff, on?.retry_delay_max]).toEqual([1, true, 300]);
    await queue.ensureQueues({ retryDelay: 0 });
    const off = (await queueRows(scratch.schema)).find((r) => r.name === 'interactive');
    expect([off?.retry_delay, off?.retry_backoff, off?.retry_delay_max]).toEqual([0, false, null]);
  }, 20_000);
});

describe('work: a loop that ran a job fetches the next at once (TK4S03)', () => {
  let scratch: ScratchQueue;
  beforeAll(async () => {
    scratch = await scratchQueue();
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 30_000);

  it('drains one tenant faster than one fetch per polling interval, within the per-tenant and per-worker limits, each job once', async () => {
    const { queue } = scratch;
    const settings = QUEUE_SETTINGS.interactive;
    const busy = randomUUID();
    const other = randomUUID();
    const BUSY = 40;
    const OTHER = 4;
    for (let i = 0; i < BUSY; i++) await queue.send('interactive', data({ tenantId: busy }));
    for (let i = 0; i < OTHER; i++) await queue.send('interactive', data({ tenantId: other }));
    const runs = new Map<string, number>();
    const running = new Map<string, number>();
    let runningAll = 0;
    let peakPerTenant = 0;
    let peakAll = 0;
    const started = Date.now();
    let lastEnd = started;
    const info = await queue.work('interactive', async (job) => {
      const { tenantId } = job.data as QueueJobData;
      runs.set(job.id, (runs.get(job.id) ?? 0) + 1);
      running.set(tenantId, (running.get(tenantId) ?? 0) + 1);
      runningAll++;
      peakPerTenant = Math.max(peakPerTenant, running.get(tenantId) as number);
      peakAll = Math.max(peakAll, runningAll);
      await sleep(20);
      running.set(tenantId, (running.get(tenantId) as number) - 1);
      runningAll--;
      lastEnd = Date.now();
    });
    expect(info.options).toEqual(workOptionsFor('interactive'));
    expect(info.id).toMatch(/^[0-9a-f-]{36}$/);
    const until = Date.now() + 15_000;
    while (runs.size < BUSY + OTHER && Date.now() < until) await sleep(50);
    const drainedMs = lastEnd - started;
    expect(runs.size, `jobs run after ${drainedMs} ms`).toBe(BUSY + OTHER);
    expect([...runs.values()].every((n) => n === 1)).toBe(true);
    // One fetch per loop and polling interval gives a tenant its 2 slots once per 0.5 s: the 40
    // jobs would take at least (40 / 2 - 1) × 0.5 s = 9.5 s. A loop that fetches again after its
    // job takes them in well under a second; 4 s leaves room for a slow machine.
    expect(drainedMs).toBeLessThan(4_000);
    expect(peakPerTenant).toBeLessThanOrEqual(settings.perTenant as number);
    expect(peakAll).toBeLessThanOrEqual(settings.perWorker);
    // Every job settled once, by the loop that ran it. pg-boss completes a job after its handler
    // has returned, so the last ones may still be `active` for a moment when the handlers are done.
    const states = () =>
      withConn('dispatch', 'tenant', (c) =>
        c.query<{ state: string; n: number }>(
          `select state::text as state, count(*)::int as n from ${scratch.schema}.job
            where name = 'interactive' group by state order by state`,
        ),
      );
    let rows = await states();
    const settleUntil = Date.now() + 5_000;
    while (!(rows.length === 1 && rows[0]?.state === 'completed') && Date.now() < settleUntil) {
      await sleep(50);
      rows = await states();
    }
    expect(rows).toEqual([{ state: 'completed', n: BUSY + OTHER }]);
  }, 30_000);
});

describe('pointers of jobs.due as erp_dispatch', () => {
  let tenant: TestTenant;
  let queue: Queue;
  beforeAll(async () => {
    tenant = await createTestTenant();
    queue = await openQueue();
  }, 30_000);
  afterAll(async () => {
    await queue?.close({ timeoutMs: 1000 });
    await purgeTenant(tenant.tenantId);
  }, 30_000);

  const moveDue = (seq: string) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query(`update jobs.due set run_at = now() - interval '1 second' where seq = $1::bigint`, [
        seq,
      ]),
    );

  it('a pointer written by commitChange is claimed once by two concurrent claims and comes back after 60 s only if not deleted', async () => {
    const request = randomUUID();
    await commitChange(getTenantDb(tenant.tenantId), testChange(request));
    const only = { tenantIds: [tenant.tenantId] };
    const [one, two] = await Promise.all([queue.claimDue(500, only), queue.claimDue(500, only)]);
    const claimed = [...one, ...two];
    expect(claimed).toHaveLength(1);
    const p = claimed[0];
    expect(p).toMatchObject({ tenantId: tenant.tenantId, topic: 'test.pointer', tries: 1 });
    expect(p?.seq).toMatch(/^[0-9]+$/);
    const ahead = (p?.runAt.getTime() ?? 0) - Date.now();
    expect(ahead).toBeGreaterThan(50_000);
    expect(ahead).toBeLessThanOrEqual(61_000);
    // Not due again within its 60 seconds.
    expect(await queue.claimDue(500, only)).toEqual([]);
    // After them (the test moves run_at instead of waiting) it comes back, one try more.
    await moveDue(p?.seq as string);
    const back = await queue.claimDue(500, only);
    expect(back.map((b) => [b.seq, b.outboxId, b.tries])).toEqual([[p?.seq, p?.outboxId, 2]]);
    // Deleted, it never comes back.
    expect(await queue.deleteDue([p?.seq as string])).toBe(1);
    await moveDue(p?.seq as string);
    expect(await queue.claimDue(500, only)).toEqual([]);
    expect(await queue.deleteDue([])).toBe(0);
  });

  it('a pointer another transaction keeps from deletion (for key share) is still claimed, and is deleted once that transaction ends', async () => {
    await commitChange(getTenantDb(tenant.tenantId), testChange(randomUUID()));
    const only = { tenantIds: [tenant.tenantId] };
    await withConn('dispatch', 'tenant', async (hold) => {
      await hold.query('begin');
      const held = await hold.query<{ seq: string }>(
        'select seq::text as seq from jobs.due where tenant_id = $1::uuid for key share',
        [tenant.tenantId],
      );
      expect(held).toHaveLength(1);
      const claimed = await queue.claimDue(500, only);
      expect(claimed.map((p) => p.seq)).toEqual([held[0]?.seq]);
      // The delete waits for `hold`.
      const deleted = queue.deleteDue([held[0]?.seq as string]);
      await hold.query('commit');
      expect(await deleted).toBe(1);
    });
  });

  it('claimDue takes 1 to 500 pointers and only UUID tenant ids', async () => {
    await expect(queue.claimDue(0)).rejects.toThrow(TypeError);
    await expect(queue.claimDue(501)).rejects.toThrow(TypeError);
    await expect(queue.claimDue(1, { tenantIds: ['x'] })).rejects.toThrow(TypeError);
    await expect(queue.deleteDue(['1; drop table jobs.due'])).rejects.toThrow(TypeError);
  });
});

describe('the real schema pgboss as erp_dispatch', () => {
  it('openQueue, ensureQueues and one supervise pass emit no permission error; the queues hold the product values', async () => {
    const errors: QueueError[] = [];
    const queue = await openQueue({ onError: (e) => errors.push(e) });
    try {
      expect(queue.schema).toBe('pgboss');
      const ensured = await queue.ensureQueues();
      await queue.supervise();
      expect(errors.filter((e) => e.code === DENIED)).toEqual([]);
      expect(errors).toEqual([]);

      // Design 2.5: what ensureQueues passed on.
      const byName = Object.fromEntries(ensured.map((q) => [q.name, q.options]));
      const expected = {
        interactive: [4, 5, 300],
        automation: [4, 30, 3600],
        bulk: [4, 60, 3600],
        pdf: [2, 30, 600],
        webhooks: [4, 30, 3600],
        staff: [4, 60, 3600],
      } as const;
      for (const name of WORK_QUEUES) {
        const [retryLimit, retryDelay, retryDelayMax] = expected[name];
        expect(byName[name], name).toEqual({
          policy: 'exclusive',
          expireInSeconds: 30,
          retryLimit,
          retryDelay,
          retryBackoff: true,
          retryDelayMax,
          deadLetter: 'dead',
        });
      }
      expect(byName.dead).toEqual({
        policy: 'exclusive',
        expireInSeconds: 30,
        retryLimit: 0,
        retryDelay: 0,
        retryBackoff: false,
      });
      // ... and what the database holds.
      const rows = await queueRows('pgboss');
      expect(rows.map((r) => r.name).sort()).toEqual([...QUEUE_NAMES].sort());
      for (const r of rows) {
        const o = queueOptionsFor(r.name as (typeof QUEUE_NAMES)[number]);
        expect(
          [r.policy, r.expire_seconds, r.retry_limit, r.retry_delay, r.dead_letter, r.partition],
          r.name,
        ).toEqual([o.policy, 30, o.retryLimit, o.retryDelay, o.deadLetter ?? null, false]);
      }
    } finally {
      await queue.close({ timeoutMs: 1000 });
    }
  }, 30_000);

  it('work passes the per-worker and per-tenant limits and polling of design 2.5', () => {
    const expected = {
      interactive: [8, 2, 0.5],
      automation: [4, 1, 0.5],
      bulk: [2, 1, 2],
      // 0.5 s in place of the design's 2: a person waits for the file (TUI10S18, docs/DECISIONS.md).
      pdf: [2, 1, 0.5],
      webhooks: [8, 1, 0.5],
      staff: [2, 1, 2],
    } as const;
    for (const name of WORK_QUEUES) {
      const [localConcurrency, groupConcurrency, pollingIntervalSeconds] = expected[name];
      expect(workOptionsFor(name), name).toEqual({
        batchSize: 1,
        includeMetadata: true,
        localConcurrency,
        groupConcurrency,
        pollingIntervalSeconds,
        burstWhenReadyExceeds: BURST_READY,
      });
    }
    expect(workOptionsFor('dead')).toEqual({
      batchSize: 1,
      includeMetadata: true,
      localConcurrency: 1,
      pollingIntervalSeconds: 2,
      burstWhenReadyExceeds: BURST_READY,
    });
  });
});

// T03S30a: a worker loop that got a job asks for the next one at once while jobs wait. Without
// it one tenant's jobs on `bulk` (2 loops, 1 per tenant, polling every 2 s) ran at most one per
// poll, so 10 jobs took 9 s or more; with it they run back to back.
describe('a busy worker loop fetches again at once while jobs wait', () => {
  let scratch: ScratchQueue;
  beforeAll(async () => {
    scratch = await scratchQueue(OVERRIDES);
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 30_000);

  it('runs ten jobs of one tenant on bulk well within one polling interval per job', async () => {
    const tenantId = randomUUID();
    const jobs = Array.from({ length: 10 }, () => data({ job: 'test.burst', tenantId }));
    for (const d of jobs) expect(await scratch.queue.send('bulk', d)).not.toBeNull();
    // The monitor pass writes the ready count that a queue opened afterwards caches.
    const until = Date.now() + 10_000;
    for (;;) {
      await scratch.queue.supervise();
      const rows = await withConn('dispatch', 'tenant', (c) =>
        c.query<{ ready_count: number }>(
          `select ready_count from ${scratch.schema}.queue where name = 'bulk'`,
        ),
      );
      if (Number(rows[0]?.ready_count) >= jobs.length || Date.now() > until) break;
      await sleep(200);
    }
    const worker = await openQueue({ schema: scratch.schema, superviseIntervalSeconds: 1 });
    try {
      const started: number[] = [];
      await worker.work('bulk', async () => {
        started.push(Date.now());
      });
      const deadline = Date.now() + 15_000;
      while (started.length < jobs.length && Date.now() < deadline) await sleep(50);
      expect(started).toHaveLength(jobs.length);
      // Without the burst the ten runs are at least nine polls of 2 s apart (one tenant, one
      // job at a time on `bulk`); back to back they take a fraction of one poll.
      expect(Math.max(...started) - Math.min(...started)).toBeLessThan(
        QUEUE_SETTINGS.bulk.pollingSeconds * 1000,
      );
    } finally {
      await worker.close({ timeoutMs: 1000 });
    }
  }, 40_000);
});

describe('dispatch configuration', () => {
  const testEnv = parseEnv(readFileSync('.env.test', 'utf8')) as Record<string, string>;
  const withoutDispatch = Object.fromEntries(
    Object.entries(testEnv).filter(([k]) => !k.startsWith('DISPATCH_')),
  );

  it('is false for .env.test without the dispatch variables and true with them', async () => {
    expect(dispatchConfigured(testEnv)).toBe(true);
    expect(dispatchDatabaseIds(testEnv)).toEqual(['main']);
    expect(() => assertDispatchConfigured(testEnv)).not.toThrow();

    expect(dispatchConfigured(withoutDispatch)).toBe(false);
    expect(dispatchDatabaseIds(withoutDispatch)).toEqual([]);
    expect(() => assertDispatchConfigured(withoutDispatch)).toThrow(DbEnvError);
    expect(() => assertDispatchConfigured(withoutDispatch)).toThrow(/DISPATCH_TENANT_DATABASE_URL/);
    await expect(openQueue({ env: withoutDispatch })).rejects.toBeInstanceOf(DbEnvError);
    await expect(openQueue({ env: testEnv, databaseId: 'zz' })).rejects.toThrow(
      /DISPATCH_TENANT_DATABASE_URL_ZZ/,
    );
  });

  it('an environment with no database URL at all is the local dev target, which is configured', () => {
    expect(dispatchConfigured({})).toBe(true);
    expect(dispatchDatabaseIds({})).toEqual(['main']);
    expect(
      dispatchDatabaseIds({ ...testEnv, DISPATCH_TENANT_DATABASE_URL_B: 'postgres://x/b' }),
    ).toEqual(['main', 'b']);
  });
});

describe('after the whole cycle', () => {
  it('erp_dispatch owns no table, sequence, function, type or schema', async () => {
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query<{ owned: number }>(
        `select (select count(*)::int from pg_class where relowner = r.oid)
              + (select count(*)::int from pg_proc where proowner = r.oid)
              + (select count(*)::int from pg_namespace where nspowner = r.oid)
              + (select count(*)::int from pg_type where typowner = r.oid) as owned
           from pg_roles r where r.rolname = 'erp_dispatch'`,
      ),
    );
    expect(rows).toEqual([{ owned: 0 }]);
  });
});
