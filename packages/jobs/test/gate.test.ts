// Gated jobs (T15US05a, repair of KINB9): an event of a tenant known to lack the job's feature queues
// no job of it and is closed all the same; the decision is made once, at dispatch, and travels with
// the event's other jobs; every doubt queues the job. Through the real dispatcher, runner and queue,
// on this file's own tenants; only `tenant_runtime` can be made to hang or fail for one of them.
import {
  commitChange,
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  updateOutboxRow,
  writePointer,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type Queue, type QueueJob, type QueueJobData, WORK_QUEUES } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildsOverlap,
  defineJob,
  dispatchOnce,
  enqueueJob,
  type JobContext,
  type JobResult,
  onEvent,
  rebuildPointers,
  runJob,
} from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

const platform = vi.hoisted(() => ({
  /** The tenants asked at dispatch or by a run, in order. */
  asked: [] as string[],
  answers: new Map<string, () => Promise<never>>(),
  /** Every answer on its way or given. */
  given: [] as Promise<unknown>[],
}));
vi.mock('@erp/db', async (original) => {
  const db = await original<typeof import('@erp/db')>();
  return {
    ...db,
    platformApi: (...args: Parameters<typeof db.platformApi>) => {
      const api = db.platformApi(...args);
      return {
        ...api,
        tenant_runtime: (tenantId: string) => {
          platform.asked.push(tenantId);
          const answer = platform.answers.get(tenantId)?.() ?? api.tenant_runtime(tenantId);
          platform.given.push(answer.catch(() => {}));
          return answer;
        },
      };
    },
  };
});

const run = newId().replaceAll('-', '').slice(-12);
const PLAN = `gatetest-${run}`;
const FEATURE = `gatetest.f${run}`;
const TOPIC = 'gatetest.saved';
const GATED = 'gatetest.gated';
const PLAIN = 'gatetest.plain';
const BUILD = `20261229T000000Z-${run}`;

let scratch: ScratchQueue;
let queue: Queue;
let a: TestTenant;
let b: TestTenant;
const heartbeats: string[] = [];
/** What `fetched` handed out: a case that runs none of it would leave its tenant's place taken. */
const held: QueueJob[] = [];
/** The jobs that ran their handler: `<job> <a or b>`. */
let ran: string[] = [];

const name = (tenantId: string) => (tenantId === a.tenantId ? 'a' : 'b');
const feature = (t: TestTenant, on: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set features = excluded.features`,
      [t.tenantId, JSON.stringify({ [FEATURE]: on })],
    ),
  );
const change = (t: TestTenant, topic: string, enqueue?: string) =>
  commitChange(getTenantDb(t.tenantId), {
    actor: { userId: null, staffId: newId(), requestId: newId() },
    action: 'gatetest.save',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      if (enqueue) await enqueueJob(tx, enqueue, {});
    },
    audit: () => ({}),
    events: () => [{ topic, payload: {} as Json }],
  });
const save = (t: TestTenant) => change(t, TOPIC);
const open = async (t: TestTenant): Promise<number> =>
  (
    await getTenantDb(t.tenantId).read((tx) =>
      tx.query(
        `select 1 from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid and o.processed_at is null`,
        [tx.tenantId],
      ),
    )
  ).length;

const dispatch = (options: Parameters<typeof dispatchOnce>[1] = {}, on: Queue = queue) =>
  dispatchOnce(on, { tenantIds: [a.tenantId, b.tenantId], workerIds: [], ...options });
/** The jobs that are ready now, by name and, but for `a`, tenant. */
async function fetched(on: Queue = queue): Promise<Map<string, QueueJob>> {
  const out = new Map<string, QueueJob>();
  for (const queueName of WORK_QUEUES) {
    for (const job of await on.fetch(queueName, { batchSize: 50 })) {
      const d = job.data as QueueJobData;
      const key = d.tenantId === a.tenantId ? d.job : `${d.job} b`;
      // One of a kind in each case: a second one would stay active and unseen.
      expect(out.has(key), key).toBe(false);
      out.set(key, job);
      held.push(job);
    }
  }
  return out;
}
const execute = (job: QueueJob | undefined, on: Queue = queue) =>
  runJob(job as QueueJob, { queue: on });
/** Runs what is queued until nothing is ready: `<job> <tenant> <outcome>`. */
async function drain(on: Queue = queue): Promise<string[]> {
  const out: string[] = [];
  for (;;) {
    const jobs = (
      await Promise.all(WORK_QUEUES.map((queueName) => on.fetch(queueName, { batchSize: 50 })))
    ).flat();
    if (jobs.length === 0) return out.sort();
    for (const job of jobs) {
      const d = job.data as QueueJobData;
      out.push(`${d.job} ${name(d.tenantId)} ${await execute(job, on)}`);
    }
  }
}

const note = (ctx: JobContext) => ran.push(`${ctx.job} ${name(ctx.tenantId)}`);
const gated = (gate = true) =>
  onEvent(
    'gatetest.*',
    defineJob({
      name: GATED,
      queue: 'automation',
      feature: FEATURE,
      account: 'records',
      ...(gate ? { gated: true as const } : {}),
      handler: async (ctx) => void note(ctx),
    }),
  );
const plain = (handler: (ctx: JobContext) => Promise<JobResult> = async () => {}) =>
  onEvent(
    'gatetest.*',
    defineJob({
      name: PLAIN,
      queue: 'interactive',
      feature: 'core',
      account: 'records',
      handler: async (ctx) => {
        note(ctx);
        return handler(ctx);
      },
    }),
  );

beforeAll(async () => {
  scratch = await scratchQueue({ retryDelay: 0 });
  queue = scratch.queue;
  await withConn('migrator', 'platform', async (c) => {
    for (const key of ['core', FEATURE]) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(`insert into platform.plans (key, name) values ($1, 'Gate')`, [PLAN]);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
      [PLAN],
    );
  });
  a = await createTestTenant({ planKey: PLAN });
  b = await createTestTenant({ planKey: PLAN });
}, 60_000);
beforeEach(async () => {
  resetJobs();
  platform.answers.clear();
  // What an earlier case left: its events are taken by nobody and its jobs are dropped.
  for (const job of held.splice(0)) await queue.complete(job.queue, job.id);
  for (const queueName of WORK_QUEUES) {
    for (;;) {
      const jobs = await queue.fetch(queueName, { batchSize: 50 });
      if (jobs.length === 0) break;
      for (const job of jobs) await queue.complete(queueName, job.id);
    }
  }
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [[a.tenantId, b.tenantId]]),
  );
  for (const t of [a, b]) await feature(t, false);
  gated();
  ran = [];
  platform.asked.length = 0;
});
afterAll(async () => {
  resetJobs();
  await scratch?.drop();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.workers where id = any($1::uuid[])', [heartbeats]);
    for (const t of [a, b]) {
      if (t) await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
    }
  });
  for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
}, 60_000);

/** How many events are open more than before `work`. */
async function leftOpen(t: TestTenant, work: () => Promise<unknown>): Promise<number> {
  const before = await open(t);
  await work();
  return (await open(t)) - before;
}

it('`gated` needs the job`s own account `records`, and is `true` or left out', () => {
  const def = {
    name: 'gatetest.def',
    queue: 'automation' as const,
    feature: 'core',
    handler: async () => {},
  };
  expect(() => defineJob({ ...def, gated: true })).toThrow(/account "records" may be gated/);
  expect(() => defineJob({ ...def, account: 'waits', gated: true })).toThrow(/may be gated/);
  expect(() => defineJob({ ...def, account: 'records', gated: false as never })).toThrow(
    /gated is true or left out/,
  );
  expect(defineJob({ ...def, account: 'records', gated: true }).gated).toBe(true);
});

describe('a tenant without the feature', () => {
  it('gets no such job; the event`s other job carries the name, and closes the event', async () => {
    plain();
    expect(
      await leftOpen(a, async () => {
        await save(a);
        expect(await dispatch()).toMatchObject({ claimed: 1, sent: 1, deleted: 1, left: 0 });
        const jobs = await fetched();
        expect([...jobs.keys()]).toEqual([PLAIN]);
        const data = jobs.get(PLAIN)?.data as QueueJobData;
        expect(data).toEqual({
          v: 1,
          job: PLAIN,
          tenantId: a.tenantId,
          ref: data.ref,
          n: 0,
          without: [GATED],
        });
        expect(await execute(jobs.get(PLAIN))).toBe('done');
      }),
    ).toBe(0);
    expect(ran).toEqual([`${PLAIN} a`]);
  });

  it('has an event that no other job takes settled', async () => {
    expect(
      await leftOpen(a, async () => {
        await save(a);
        expect(await dispatch()).toMatchObject({ sent: 1, settled: 1, deleted: 1 });
        expect(await drain()).toEqual(['@settle a done']);
      }),
    ).toBe(0);
  });

  it('stands beside one that has it: each is decided by its own features', async () => {
    plain();
    await feature(b, true);
    await save(a);
    await save(b);
    expect(await dispatch()).toMatchObject({ sent: 3, deleted: 2 });
    expect(await drain()).toEqual([`${GATED} b done`, `${PLAIN} a done`, `${PLAIN} b done`]);
  });

  it('still gets the job when it is asked for by name', async () => {
    await change(a, 'elsewhere.done', GATED);
    await dispatch();
    // Queued as every explicit job is; the run then finds the feature missing.
    expect(await drain()).toContain(`${GATED} a skipped`);
  });

  it('keeps `without` over a continuation, and the event is closed at its end', async () => {
    let runs = 0;
    plain(async () => (++runs < 3 ? { again: {} } : undefined));
    expect(
      await leftOpen(a, async () => {
        await save(a);
        await dispatch();
        const first = (await fetched()).get(PLAIN);
        expect(await execute(first)).toBe('again');
        const second = (await fetched()).get(PLAIN);
        expect(second?.data).toEqual({ ...(first?.data as QueueJobData), n: 1 });
        await feature(a, true);
        expect(await execute(second)).toBe('again');
        expect(await drain()).toEqual([`${PLAIN} a done`]);
      }),
    ).toBe(0);
  });
});

it('the data of every other job is what it was: five keys, no `without`', async () => {
  plain();
  await feature(a, true);
  await save(a);
  await dispatch();
  const jobs = await fetched();
  expect([...jobs.keys()].sort()).toEqual([GATED, PLAIN]);
  for (const [job, { data }] of jobs) {
    const { ref } = data as QueueJobData;
    expect(Object.keys(data as object).sort()).toEqual(['job', 'n', 'ref', 'tenantId', 'v']);
    expect(data).toEqual({ v: 1, job, tenantId: a.tenantId, ref, n: 0 });
  }
});

describe('the feature is switched', () => {
  it('on between dispatch and run: the event is closed, and the very next save computes', async () => {
    plain();
    expect(
      await leftOpen(a, async () => {
        await save(a);
        await dispatch();
        await feature(a, true);
        expect(await drain()).toEqual([`${PLAIN} a done`]);
      }),
    ).toBe(0);
    // Nothing of the answer "no" was kept.
    await save(a);
    await dispatch();
    expect(await drain()).toEqual([`${GATED} a done`, `${PLAIN} a done`]);
  });

  it('off and on again while the job waits: it is computed, then the event is closed', async () => {
    plain();
    await feature(a, true);
    await save(a);
    const before = await open(a);
    await dispatch();
    const jobs = await fetched();
    await feature(a, false);
    expect(await execute(jobs.get(PLAIN))).toBe('done');
    expect(await open(a)).toBe(before);
    await feature(a, true);
    expect(await execute(jobs.get(GATED))).toBe('done');
    expect(ran).toEqual([`${PLAIN} a`, `${GATED} a`]);
    expect(await open(a)).toBe(before - 1);
  });

  it('on, then a rebuild after the queue was lost: judged again and computed', async () => {
    plain();
    const lost = await scratchQueue({ retryDelay: 0 });
    try {
      await save(a);
      await dispatch({}, lost.queue);
    } finally {
      await lost.drop();
    }
    await feature(a, true);
    await rebuildPointers({ tenantIds: [a.tenantId] });
    await dispatch();
    await drain();
    expect(ran).toContain(`${GATED} a`);
    expect(ran).toContain(`${PLAIN} a`);
    expect(await open(a)).toBe(0);
  });
});

describe('a failed job that staff retry', () => {
  /** As `jobs.retry` of the staff API: the event is reset and a pointer names the one job. */
  const retry = (t: TestTenant, outboxId: string, job: string) =>
    commitChange(getTenantDb(t.tenantId), {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 'job.retry',
      object: { kind: 'job', id: outboxId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        expect(await updateOutboxRow(tx, outboxId, { attempts: 0, availableAt: 'now' })).toBe(true);
        await writePointer(tx, { outboxId, topic: `job.${job}` });
      },
      audit: () => ({}),
      events: () => [{ topic: 'jobs.failure.retried', payload: {} }],
    });

  it.each([
    [false, 'skipped'],
    [true, 'done'],
  ])('closes the event the gated job was left out of; the feature by then: %s', async (on, end) => {
    let broken = true;
    plain(async () => {
      if (broken) throw new Error('broken');
    });
    expect(
      await leftOpen(a, async () => {
        await save(a);
        await dispatch();
        const data = (await fetched()).get(PLAIN)?.data as QueueJobData;
        expect(data.without).toEqual([GATED]);
        // The last attempt failed: the job is gone from the queue and the event has given up.
        for (const job of held.splice(0)) await queue.complete(job.queue, job.id);
        broken = false;
        await feature(a, on);
        await retry(a, data.ref as string, PLAIN);
        await dispatch();
        const outcomes = await drain();
        expect(outcomes).toContain(`${PLAIN} a done`);
        expect(outcomes).toContain(`${GATED} a ${end}`);
        // The event of the retry itself has no subscriber and is settled in the same passes.
        expect(outcomes).toContain('@settle a done');
      }),
    ).toBe(0);
  });
});

it('a pointer claimed before queues the job: an earlier pass may have done so', async () => {
  plain();
  await save(a);
  await queue.claimDue(10, { tenantIds: [a.tenantId] });
  await withConn('dispatch', 'tenant', (c) =>
    c.query('update jobs.due set run_at = now() where tenant_id = $1::uuid', [a.tenantId]),
  );
  await dispatch();
  expect(platform.asked).toEqual([]);
  const jobs = await fetched();
  expect([...jobs.keys()].sort()).toEqual([GATED, PLAIN]);
  expect(jobs.get(PLAIN)?.data).not.toHaveProperty('without');
});

describe('tenants that have the feature', () => {
  const EVENTS = 12;
  /** Saves for both in turn, and the passes of small claims until all of it ran. */
  const passes = async (): Promise<{ asked: number; order: string[]; passes: number }> => {
    for (let i = 0; i < EVENTS; i++) {
      await save(a);
      await save(b);
    }
    const order: string[] = [];
    platform.given.length = 0;
    const noted: Queue = {
      ...queue,
      send: async (queueName, data, options) => {
        // Both answers are there after the first job: the order does not hang on their speed.
        await Promise.all(platform.given);
        if (data.job === GATED) order.push(name(data.tenantId));
        return queue.send(queueName, data, options);
      },
    };
    expect(await dispatch({}, noted)).toMatchObject({ sent: 4 * EVENTS, deleted: 2 * EVENTS });
    const asked = platform.given.length;
    for (let count = 0; ; count++) {
      let found = 0;
      for (const queueName of WORK_QUEUES) {
        for (const job of await queue.fetch(queueName, { batchSize: 4 })) {
          found++;
          expect(await execute(job)).toBe('done');
        }
      }
      if (found === 0) return { asked, order, passes: count };
    }
  };

  it('cost as many passes as with a job that is not gated: their jobs stay mixed as the events were', async () => {
    for (const t of [a, b]) await feature(t, true);
    resetJobs();
    gated(false);
    plain();
    const before = await passes();
    expect(before.asked).toBe(0);
    resetJobs();
    gated();
    plain();
    const now = await passes();
    expect(now.asked).toBe(2);
    // One automation job per tenant and pass: no fewer passes are possible.
    expect(before.passes).toBe(EVENTS);
    expect(now.passes).toBe(before.passes);
    // Only the very first pointer may be of the tenant that answered first.
    expect(now.order.slice(2)).toEqual(before.order.slice(2));
  }, 60_000);
});

describe('the platform', () => {
  it('is asked once for a tenant and pass, and only for a tenant with an event of a gated job', async () => {
    onEvent(
      'other.saved',
      defineJob({
        name: 'gatetest.other',
        queue: 'automation',
        feature: 'core',
        handler: async () => {},
      }),
    );
    for (let i = 0; i < 5; i++) await save(a);
    await change(b, 'other.saved');
    await dispatch();
    expect(platform.asked).toEqual([a.tenantId]);
  });

  it('that fails for one tenant queues its job; the other tenant is decided as ever', async () => {
    plain();
    platform.answers.set(a.tenantId, async () => {
      throw new Error('no connection');
    });
    await save(a);
    await save(b);
    expect(await dispatch()).toMatchObject({ sent: 3, deleted: 2 });
    platform.answers.clear();
    expect(await drain()).toEqual([`${GATED} a skipped`, `${PLAIN} a done`, `${PLAIN} b done`]);
  });

  it('that hangs for one tenant: the others` jobs go first, its own at the limit, all of them', async () => {
    plain();
    onEvent(
      'other.saved',
      defineJob({
        name: 'gatetest.other',
        queue: 'automation',
        feature: 'core',
        handler: async () => {},
      }),
    );
    let release = () => {};
    platform.answers.set(
      a.tenantId,
      () =>
        new Promise<never>((_, reject) => {
          release = () => reject(new Error('given up'));
        }),
    );
    const LIMIT = 1_500;
    const sent: { job: string; ms: number }[] = [];
    let began = 0;
    const timed: Queue = {
      ...queue,
      send: async (queueName, data, options) => {
        sent.push({ job: `${data.job} ${name(data.tenantId)}`, ms: Date.now() - began });
        return queue.send(queueName, data, options);
      },
    };
    // The hanging tenant's event is the oldest: its place in the pass must not matter.
    await save(a);
    await save(b);
    await change(b, 'other.saved');
    began = Date.now();
    await dispatch({ gateLimitMs: LIMIT }, timed);
    expect(Date.now() - began).toBeLessThan(LIMIT + 5_000);
    expect(
      sent
        .map((s) => s.job)
        .slice(0, 2)
        .sort(),
    ).toEqual(['gatetest.other b', `${PLAIN} b`]);
    expect(
      sent
        .map((s) => s.job)
        .slice(2)
        .sort(),
    ).toEqual([`${GATED} a`, `${PLAIN} a`]);
    for (const s of sent.slice(0, 2)) expect(s.ms).toBeLessThan(LIMIT - 50);
    for (const s of sent.slice(2)) expect(s.ms).toBeGreaterThanOrEqual(LIMIT - 50);

    // While its question is open it is not asked again, and no pass waits for it.
    await save(a);
    platform.asked.length = 0;
    began = Date.now();
    await dispatch({ gateLimitMs: 60_000 });
    expect(Date.now() - began).toBeLessThan(30_000);
    expect(platform.asked).toEqual([]);

    // Answered at last: asked as ever.
    release();
    platform.answers.clear();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await drain();
    await save(a);
    platform.asked.length = 0;
    await dispatch();
    expect(platform.asked).toEqual([a.tenantId]);
    expect(await drain()).toEqual([`${PLAIN} a done`]);
  });
});

describe('builds alive', () => {
  const beat = async (build: string) => {
    const id = newId();
    heartbeats.push(id);
    await queue.beat({ id, kind: 'worker', queues: ['interactive'], build });
    return id;
  };
  const names = async (options: Parameters<typeof dispatchOnce>[1]) => {
    platform.asked.length = 0;
    await save(a);
    await dispatch(options);
    const asked = platform.asked.length;
    const jobs = await fetched();
    const without = [...jobs.values()].some((j) => 'without' in (j.data as object));
    for (const job of jobs.values()) await queue.complete(job.queue, job.id);
    return { jobs: [...jobs.keys()].sort(), asked, without };
  };
  const all = { jobs: [GATED, PLAIN], asked: 0, without: false };

  it('two: nothing is left out and nobody is asked; alone again: left out', async () => {
    plain();
    const own = await beat(BUILD);
    const other = await beat(`${BUILD}-old`);
    expect(await names({ build: BUILD, workerIds: [own, other] })).toEqual(all);
    expect(await buildsOverlap(queue, [own])).toBe(false);
    expect(await names({ build: BUILD, workerIds: [own] })).toEqual({
      jobs: [PLAIN],
      asked: 1,
      without: true,
    });
  });

  it('one that is not this one, or this one without a heartbeat: nothing is left out', async () => {
    plain();
    const other = await beat(`${BUILD}-old`);
    expect(await names({ build: BUILD, workerIds: [other] })).toEqual(all);
    expect(await names({ workerIds: [other] })).toEqual(all);
    expect(await names({ build: BUILD, workerIds: [] })).toEqual(all);
  });
});
