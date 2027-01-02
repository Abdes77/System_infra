// T02AS14: drain mode, the stand-in for the missing worker host (docs/design/part-02.md sections
// 2.7 and 4, "Processes"). On a scratch queue in database `main`, with the test's own tenant, its
// own heartbeat ids and `now` an hour ahead (`jobs.workers` is shared by parallel test files): a
// pass without a heartbeat dispatches and runs the waiting jobs and logs `drain.run`; a `worker`
// heartbeat younger than 30 seconds keeps it away and it logs nothing; `drain` and `staff`
// heartbeats do not count; with less than 3 seconds left no job starts; a job past the budget is
// aborted and retried by the next pass; a job fetched by a pass that died runs after its expiry.
// The note a worker writes on the platform (TS6CS08) obeys the same seams.
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb, platformApi } from '@erp/db';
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
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { firstDatabase } from '../src/drain.ts';
import {
  type DrainOptions,
  defineJob,
  defineSchedule,
  drainOnce,
  type JobDef,
  jobEvent,
  servesCursor,
} from '../src/index.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  vi.restoreAllMocks();
});

const EXPIRE_SECONDS = 6;
const HOUR_AHEAD = new Date(Date.now() + 60 * 60 * 1000);
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** A change whose only event queues `job` with `{ mark }`. */
function queueing(job: JobDef, mark: string): Change<null> {
  return {
    actor: actor(),
    action: 'draintest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(job, { mark })],
  };
}

/** The mark of the event a run was started for. */
const markOf = (payload: Json | undefined): string =>
  String((payload as { mark?: unknown } | null | undefined)?.mark ?? '');

describe('drainOnce', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  const build = `draintest-${suffix}`;
  let scratch: ScratchQueue;
  let queue: Queue;
  let plan: string;
  let t: TestTenant;
  const heartbeats: string[] = [];
  // mark of the event -> the runs of the job for it
  const runs = new Map<string, number>();
  const aborted: string[] = [];
  let ok: JobDef;
  let cut: JobDef;

  const count = (ref: string) => runs.get(ref) ?? 0;

  const drain = (options: Partial<DrainOptions> = {}) =>
    drainOnce({
      budgetMs: 10_000,
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      build,
      now: HOUR_AHEAD,
      workerIds: [],
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: [t.tenantId],
      superviseIntervalSeconds: 1,
      ...options,
    });

  /** Queues the job in the tenant; resolves to the mark of its event. */
  const enqueue = async (job: JobDef): Promise<string> => {
    const mark = newId();
    await commitChange(getTenantDb(t.tenantId), queueing(job, mark));
    return mark;
  };

  /** A heartbeat of the test, `ageMs` before the hour-ahead clock. */
  const beat = async (kind: 'worker' | 'staff' | 'drain', ageMs: number): Promise<string> => {
    const id = newId();
    heartbeats.push(id);
    await queue.beat(
      { id, kind, queues: ['interactive'], build: null },
      { at: new Date(HOUR_AHEAD.getTime() - ageMs) },
    );
    return id;
  };

  const pointers = async () =>
    Number(
      (
        await withConn('dispatch', 'tenant', (c) =>
          c.query<{ n: number }>('select count(*)::int as n from jobs.due where tenant_id = $1', [
            t.tenantId,
          ]),
        )
      )[0]?.n,
    );

  /** The `drain.run` lines and `drain.error` lines written while `fn` ran. */
  const logged = async <T>(fn: () => Promise<T>) => {
    const out: string[] = [];
    const err: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...a) => void out.push(a.join(' ')));
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation((...a) => void err.push(a.join(' ')));
    try {
      const value = await fn();
      return {
        value,
        runs: out.filter((l) => l.startsWith('drain.run ')),
        errors: err.filter((l) => l.startsWith('drain.error ')),
      };
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  };

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 2, expireInSeconds: EXPIRE_SECONDS });
    queue = scratch.queue;
    plan = `draintestplan${suffix}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    t = await createTestTenant({ planKey: plan });
    ok = defineJob({
      name: `draintest.ok${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        const ref = markOf(ctx.event?.payload);
        runs.set(ref, count(ref) + 1);
      },
    });
    // The first run waits until it is cut off; a later one finishes.
    cut = defineJob({
      name: `draintest.cut${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        const ref = markOf(ctx.event?.payload);
        runs.set(ref, count(ref) + 1);
        if (count(ref) === 1) {
          await new Promise<void>((resolve) =>
            ctx.signal.addEventListener('abort', () => resolve()),
          );
          aborted.push(ref);
        }
      },
    });
  }, 30_000);

  afterEach(async () => {
    // Every case leaves the queue empty for the next one.
    await drain({ budgetMs: 10_000 });
  }, 30_000);

  afterAll(async () => {
    if (t) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
        await c.query(
          `delete from jobs.workers where id = any($1::uuid[]) or (kind = 'drain' and build = $2)`,
          [heartbeats, build],
        );
      });
      await purgeTenant(t.tenantId);
    }
    await scratch?.drop();
  }, 30_000);

  it('without a heartbeat a pass dispatches and runs the waiting jobs and writes drain.run', async () => {
    const one = await enqueue(ok);
    const two = await enqueue(ok);
    const { value, runs: lines, errors } = await logged(() => drain());
    expect(value).toMatchObject({ ran: true, dispatched: 2, jobs: 2, failed: 0 });
    expect(value.ms).toBeGreaterThanOrEqual(0);
    expect(count(one)).toBe(1);
    expect(count(two)).toBe(1);
    expect(await pointers()).toBe(0);
    expect(lines).toHaveLength(1);
    const fields = JSON.parse(lines[0]?.slice('drain.run '.length) ?? '{}');
    expect(fields).toMatchObject({
      kind: 'worker',
      databaseId: 'main',
      dispatched: 2,
      jobs: 2,
      failed: 0,
    });
    expect(typeof fields.ms).toBe('number');
    // A pass on the scratch queue of `main` touches no other database.
    expect(errors).toEqual([]);
    // Its own heartbeat is of kind `drain`, with the build.
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ queues: string[] }>(
        `select queues from jobs.workers where kind = 'drain' and build = $1`,
        [build],
      ),
    );
    expect(rows).toEqual([{ queues: ['interactive'] }]);
  }, 30_000);

  it('with a worker heartbeat younger than 30 seconds it does nothing and logs nothing', async () => {
    const ref = await enqueue(ok);
    const young = await beat('worker', 5_000);
    const { value, runs: lines, errors } = await logged(() => drain({ workerIds: [young] }));
    expect(value).toMatchObject({ ran: false, dispatched: 0, jobs: 0, failed: 0 });
    expect(lines).toEqual([]);
    expect(errors).toEqual([]);
    expect(count(ref)).toBe(0);
    // The pointer was not even claimed.
    expect(await pointers()).toBe(1);

    // A heartbeat of 40 seconds is not alive: the pass runs.
    const old = await beat('worker', 40_000);
    const again = await drain({ workerIds: [old] });
    expect(again).toMatchObject({ ran: true, jobs: 1, failed: 0 });
    expect(count(ref)).toBe(1);
  }, 30_000);

  it('a heartbeat of kind drain or staff does not count as a worker', async () => {
    const ref = await enqueue(ok);
    const ids = [await beat('drain', 1_000), await beat('staff', 1_000)];
    const value = await drain({ workerIds: ids });
    expect(value).toMatchObject({ ran: true, dispatched: 1, jobs: 1, failed: 0 });
    expect(count(ref)).toBe(1);
  }, 30_000);

  it('with less than 3 seconds left no job starts', async () => {
    const ref = await enqueue(ok);
    const value = await drain({ budgetMs: 2_500 });
    expect(value).toMatchObject({ ran: true, dispatched: 1, jobs: 0 });
    expect(count(ref)).toBe(0);
    // The job waits for the next pass.
    expect(await drain()).toMatchObject({ ran: true, jobs: 1, failed: 0 });
    expect(count(ref)).toBe(1);
  }, 30_000);

  it('with minStartMs above what is left a waiting job is not fetched and keeps all its attempts', async () => {
    const ref = await enqueue(ok);
    const row = () =>
      withConn('dispatch', 'tenant', (c) =>
        c.query<{ state: string; retry_count: number; started: boolean }>(
          `select state, retry_count, started_on is not null as started
             from ${scratch.schema}.job where data->>'job' = $1 and state <> 'completed'`,
          [ok.name],
        ),
      );
    // Enough for any other job (more than 3 seconds), too little for one that asks for 6.
    const value = await drain({ budgetMs: 5_000, minStartMs: 6_000 });
    expect(value).toMatchObject({ ran: true, dispatched: 1, jobs: 0 });
    expect(count(ref)).toBe(0);
    expect(await row()).toEqual([{ state: 'created', retry_count: 0, started: false }]);
    // The same budget without the option starts it.
    expect(await drain({ budgetMs: 5_000 })).toMatchObject({ ran: true, jobs: 1, failed: 0 });
    expect(count(ref)).toBe(1);
  }, 30_000);

  it('a job that runs past the budget is aborted and is retried by the next pass', async () => {
    const ref = await enqueue(cut);
    const started = Date.now();
    const value = await drain({ budgetMs: 4_000 });
    expect(Date.now() - started).toBeLessThan(EXPIRE_SECONDS * 1000);
    expect(value).toMatchObject({ ran: true, dispatched: 1, jobs: 1, failed: 1 });
    expect(aborted).toContain(ref);
    expect(count(ref)).toBe(1);
    const next = await drain();
    expect(next).toMatchObject({ ran: true, jobs: 1, failed: 0 });
    expect(count(ref)).toBe(2);
  }, 30_000);

  it('a job fetched by a pass that then died runs in a later pass after its expiry', async () => {
    const ref = await enqueue(ok);
    // A pass that only dispatches (too little budget to start a job).
    expect(await drain({ budgetMs: 2_000 })).toMatchObject({ dispatched: 1, jobs: 0 });
    // A pass that fetched the job and died before it ran it: no worker anywhere completes it.
    const [fetched] = await queue.fetch('interactive', { batchSize: 1 });
    expect((fetched?.data as { job?: string } | undefined)?.job).toBe(ok.name);
    // Before the expiry the job is still active: nothing runs it.
    expect(await drain()).toMatchObject({ ran: true, jobs: 0 });
    expect(count(ref)).toBe(0);
    // The expiry passes: the job's start moves back EXPIRE_SECONDS + 1 s (instead of waiting).
    await scratch.age(fetched?.id as string, EXPIRE_SECONDS + 1);
    expect(await drain()).toMatchObject({ ran: true, jobs: 1, failed: 0 });
    expect(count(ref)).toBe(1);
  }, 40_000);

  it('with scheduleNames a client pass syncs, claims and runs its schedule; the admin drain claims none', async () => {
    const tenants: string[] = [];
    const scheduled = defineJob({
      name: `draintest.scheduled${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        tenants.push(ctx.tenantId);
      },
    });
    const name = `draintest.every${suffix}`;
    defineSchedule({ name, job: scheduled, everySeconds: 60 });
    const row = async () =>
      (
        await withConn('dispatch', 'tenant', (c) =>
          c.query<{ last_run_at: Date | null }>(
            'select last_run_at from jobs.schedules where name = $1',
            [name],
          ),
        )
      )[0];
    try {
      // The staff drain and a client pass without scheduleNames leave it alone.
      await drain({ role: 'admin', kind: 'staff', queues: ['staff'], scheduleNames: [name] });
      await drain();
      expect(await row()).toBeUndefined();
      expect(await drain({ scheduleNames: [name] })).toMatchObject({ ran: true, jobs: 1 });
      expect(tenants).toEqual([t.tenantId]);
      expect((await row())?.last_run_at).not.toBeNull();
      // Claimed: the next pass within the interval runs nothing.
      expect(await drain({ scheduleNames: [name] })).toMatchObject({ ran: true, jobs: 0 });
      expect(tenants).toEqual([t.tenantId]);
    } finally {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.schedules where name = $1', [name]),
      );
    }
  }, 30_000);

  it('a question of `among` nobody answers takes a part of the budget: the events and jobs still run', async () => {
    const tenants: string[] = [];
    const chosen = defineJob({
      name: `draintest.chosen${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        tenants.push(ctx.tenantId);
      },
    });
    const name = `draintest.among${suffix}`;
    const given: (number | undefined)[] = [];
    defineSchedule({
      name,
      job: chosen,
      everySeconds: 60,
      // As `tenantsWithRows` does when a tenant hangs: the time it has, then it names them.
      among: async (_databaseId, ids, withinMs) => {
        given.push(withinMs);
        await new Promise((resolve) => setTimeout(resolve, withinMs ?? 60_000));
        return ids;
      },
    });
    const mark = await enqueue(ok);
    try {
      expect(await drain({ budgetMs: 8_000, scheduleNames: [name] })).toMatchObject({
        ran: true,
        dispatched: 1,
        jobs: 2,
        failed: 0,
      });
      expect(given).toHaveLength(1);
      expect(given[0]).toBeGreaterThan(0);
      expect(given[0]).toBeLessThanOrEqual(2_000);
      expect(count(mark)).toBe(1);
      expect(tenants).toEqual([t.tenantId]);
    } finally {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.schedules where name = $1', [name]),
      );
    }
  }, 30_000);

  it('a schedule that cannot be synced is logged and the pass still delivers the events', async () => {
    // The registry takes 60.5 seconds; the queue takes whole seconds only, so the sync throws.
    const name = `draintest.broken${suffix}`;
    defineSchedule({ name, job: ok, everySeconds: 60.5 });
    const mark = await enqueue(ok);
    const { value, errors } = await logged(() => drain({ scheduleNames: [name] }));
    expect(value).toMatchObject({ ran: true, dispatched: 1, jobs: 1, failed: 0 });
    expect(count(mark)).toBe(1);
    expect(errors).toHaveLength(1);
    expect(JSON.parse(errors[0]?.slice('drain.error '.length) ?? '{}')).toMatchObject({
      kind: 'worker',
      databaseId: 'main',
      step: 'schedules',
    });
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query('select 1 from jobs.schedules where name = $1', [name]),
    );
    expect(rows).toEqual([]);
  }, 30_000);

  it('drain-live-worker: the note of a worker keeps the pass from opening the database only when workerIds names it, by the clock of now', async () => {
    const ref = await enqueue(ok);
    const worker = newId();
    // On the shared platform: an hour ahead and of a worker nobody else names, it counts for no
    // pass of another file.
    const says = (ageMs: number) =>
      platformApi().job_cursor_set(
        servesCursor('worker'),
        JSON.stringify({
          at: new Date(HOUR_AHEAD.getTime() - ageMs).toISOString(),
          worker,
          serves: ['main'],
        }),
      );
    try {
      await says(1_000);
      const { value, runs: lines, errors } = await logged(() => drain({ workerIds: [worker] }));
      expect(value).toMatchObject({ ran: false, dispatched: 0, jobs: 0, failed: 0 });
      expect([...lines, ...errors]).toEqual([]);
      expect(count(ref)).toBe(0);
      expect(await pointers()).toBe(1);
      // Too old, it says nothing, and there is no heartbeat of that worker.
      await says(30_000);
      expect(await drain({ workerIds: [worker], budgetMs: 2_000 })).toMatchObject({
        ran: true,
        dispatched: 1,
      });
      // `[]` counts none, however fresh.
      await says(0);
      expect(await drain()).toMatchObject({ ran: true, jobs: 1, failed: 0 });
      expect(count(ref)).toBe(1);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.job_cursors where name = $1 and cursor like $2', [
          servesCursor('worker'),
          `%${worker}%`,
        ]),
      );
    }
  }, 30_000);

  it('a database without a dispatch URL throws TypeError', async () => {
    await expect(drain({ databaseIds: ['nowhere'] })).rejects.toBeInstanceOf(TypeError);
  });
});

describe('firstDatabase: the turns of a long list', () => {
  it('with 300 databases and passes that reach 40 of them, none waits longer than half an hour', () => {
    const [n, reached] = [300, 40];
    const last = new Array<number>(n).fill(0);
    let longest = 0;
    for (let minute = 1; minute <= 2 * n; minute++) {
      const first = firstDatabase(minute, n);
      for (let i = 0; i < reached; i++) {
        const index = (first + i) % n;
        longest = Math.max(longest, minute - (last[index] as number));
        last[index] = minute;
      }
    }
    longest = Math.max(longest, ...last.map((minute) => 2 * n - minute));
    expect(longest).toBeLessThanOrEqual(30);
  });

  it('each database is the first exactly once in as many minutes as there are databases', () => {
    expect(firstDatabase(29_000_001, 0)).toBe(0);
    for (const n of [1, 2, 3, 5, 10, 12, 131, 300]) {
      const firsts = Array.from({ length: n }, (_, i) => firstDatabase(29_000_001 + i, n));
      expect(new Set(firsts).size, String(n)).toBe(n);
    }
  });
});
