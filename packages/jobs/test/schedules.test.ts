// T02AS15: schedules (docs/design/part-02.md section 2.9). On a scratch queue in database `main`,
// with the test's own tenants and schedule names (`jobs.schedules` is shared by parallel test
// files): `syncSchedules` twice leaves one row and keeps `next_run_at`; a due schedule queues one
// job per active tenant and none for a closed one; the handler sees no event and an idempotency
// key with the scheduled time; a due row this process did not register is never claimed; two
// workers, and twenty concurrent `runSchedules` calls, run a schedule once per tenant and time; an
// earlier run that still waits keeps the next one away; with `tenantIds` and no `scheduleNames`
// nothing is claimed; the staff worker claims none. Under `pnpm test:split` a tenant of database
// `b` is queued in `b`'s queue only.
// TS6CS01: the tenants come from `database_tenants` for the queue's own database, never from
// `sweep_tenants`, but for a platform database that does not have the function yet.
// TS6CS03: `wakingSchedules` names the schedules a sleeping database has to wake for.
// TWS3S09: a schedule with `among` queues for the tenants it names of those it was asked about.
import { newId } from '@erp/db/id';
import type { Queue, QueueJob } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defineJob,
  defineSchedule,
  type JobDef,
  runJob,
  runSchedules,
  type ScheduleAmong,
  type StartWorkerOptions,
  startWorker,
  syncSchedules,
  type WorkerHandle,
  wakingSchedules,
} from '../src/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What the platform calls of `runSchedules` were, and what they are to answer. */
const platform = vi.hoisted(() => ({
  calls: [] as { name: string; args: readonly unknown[] }[],
  /** `database_tenants` does not exist (migration 3022 is not applied). */
  missing: false,
  /** This tenant moved to another database after its page was read. */
  moved: null as string | null,
}));

// The real platform API, its calls of a schedule pass noted. `missing` makes the call to a
// function PostgreSQL really does not have, so the error is the server's own.
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const { withConn: conn } = await import('@erp/db/testing');
  return {
    ...real,
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      return {
        ...api,
        async sweep_tenants(after: string | null, limit: number) {
          platform.calls.push({ name: 'sweep_tenants', args: [after, limit] });
          return api.sweep_tenants(after, limit);
        },
        async sweep_region_tenants(region: string, after: string | null, limit: number) {
          platform.calls.push({ name: 'sweep_region_tenants', args: [region, after, limit] });
          return api.sweep_region_tenants(region, after, limit);
        },
        async database_tenants(databaseId: string, after: string | null, limit: number) {
          platform.calls.push({ name: 'database_tenants', args: [databaseId, after, limit] });
          if (platform.missing) {
            await conn('client', 'platform', (c) =>
              c.query('select * from platform_api.database_tenants_missing($1::text)', [
                databaseId,
              ]),
            );
          }
          return api.database_tenants(databaseId, after, limit);
        },
        async tenant_runtime(id: string) {
          platform.calls.push({ name: 'tenant_runtime', args: [id] });
          const runtime = await api.tenant_runtime(id);
          return runtime && id === platform.moved
            ? { ...runtime, databaseId: 'elsewhere' }
            : runtime;
        },
      };
    },
  };
});
/** The arguments of the noted calls of one platform function. */
const callsOf = (name: string) => platform.calls.filter((c) => c.name === name).map((c) => c.args);
beforeEach(() => {
  platform.calls = [];
  platform.missing = false;
  platform.moved = null;
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/**
 * The pause between two schedule passes of a test worker (the product's 10 s, SCHEDULE_EVERY_MS,
 * through the seam `scheduleEveryMs`): a schedule made due again is claimed within it, and the
 * 2 s pauses of the cases below hold several passes of each worker.
 */
const SCHEDULE_PASS_MS = 500;
const split = tenantDatabases().length > 1;
const suffix = newId().replaceAll('-', '').slice(-12);
let counter = 0;
/** A schedule or job name unique to this run of the file. */
const uniqueName = (what: string) => `schedtest.${suffix}.${what}${++counter}`;

/** One run a handler saw. */
interface Seen {
  tenantId: string;
  event: unknown;
  key: string;
}

async function until<T>(what: string, probe: () => Promise<T | null>, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== null) return v;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await sleep(200);
  }
}

/** Creates the plan with feature `core` that the test tenants use. */
async function corePlan(): Promise<string> {
  const plan = `schedtestplan${suffix}`;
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

/** A job that records each run, and a schedule of it every `everySeconds`. */
function scheduled(everySeconds = 60): { name: string; job: JobDef; seen: Seen[] } {
  const seen: Seen[] = [];
  const job = defineJob({
    name: uniqueName('job'),
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      seen.push({ tenantId: ctx.tenantId, event: ctx.event, key: ctx.idempotencyKey });
    },
  });
  const name = uniqueName('every');
  defineSchedule({ name, job, everySeconds });
  return { name, job, seen };
}

/** The row of schedule `name` in `jobs.schedules` of `target`. */
async function scheduleRow(name: string, target: TestTenant['target'] = 'tenant') {
  const rows = await withConn('dispatch', target, (c) =>
    c.query<{ job: string; every_seconds: number; next_run_at: Date; last_run_at: Date | null }>(
      'select job, every_seconds, next_run_at, last_run_at from jobs.schedules where name = $1',
      [name],
    ),
  );
  return rows;
}

/** Makes schedule `name` due again (the interval has passed). */
async function makeDue(name: string, target: TestTenant['target'] = 'tenant'): Promise<void> {
  await withConn('dispatch', target, (c) =>
    c.query(`update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`, [
      name,
    ]),
  );
}

/** The waiting jobs of `job` in the queue's `interactive` queue (fetched, so they become active). */
async function fetchJobs(queue: Queue, job: JobDef): Promise<QueueJob[]> {
  const out: QueueJob[] = [];
  for (;;) {
    const jobs = await queue.fetch('interactive', { batchSize: 50 });
    if (jobs.length === 0) return out;
    out.push(...jobs.filter((j) => (j.data as { job: string }).job === job.name));
  }
}

const cleanupSchedules = async (target: TestTenant['target']) => {
  await withConn('dispatch', target, (c) =>
    c.query('delete from jobs.schedules where name like $1', [`schedtest.${suffix}.%`]),
  );
};

describe('schedules', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let a: TestTenant;
  let b: TestTenant;
  let closed: TestTenant;
  let tenantIds: string[];
  const workers: WorkerHandle[] = [];

  const start = async (options: Partial<StartWorkerOptions>): Promise<WorkerHandle> => {
    const w = await startWorker({
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds,
      superviseIntervalSeconds: 1,
      scheduleEveryMs: SCHEDULE_PASS_MS,
      stopGraceMs: 3_000,
      ...options,
    });
    workers.push(w);
    return w;
  };

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0 });
    queue = scratch.queue;
    const planKey = await corePlan();
    a = await createTestTenant({ planKey });
    b = await createTestTenant({ planKey });
    closed = await createTestTenant({ planKey, status: 'closed' });
    tenantIds = [a.tenantId, b.tenantId, closed.tenantId];
  }, 30_000);

  afterAll(async () => {
    await Promise.allSettled(workers.map((w) => w.stop()));
    await cleanupSchedules('tenant');
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.workers where id = any($1::uuid[])', [
        workers.map((w) => w.id),
      ]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenantIds ?? []]);
    });
    for (const id of tenantIds ?? []) await purgeTenant(id);
    await scratch?.drop();
  }, 30_000);

  it('syncSchedules twice leaves one row and keeps next_run_at', async () => {
    const s = scheduled(120);
    await syncSchedules(queue, { scheduleNames: [s.name] });
    const [first] = await scheduleRow(s.name);
    expect(first).toMatchObject({ job: s.job.name, every_seconds: 120, last_run_at: null });
    // Not due any more: a second sync must not make it due again.
    await withConn('dispatch', 'tenant', (c) =>
      c.query(`update jobs.schedules set next_run_at = now() + interval '1 hour' where name = $1`, [
        s.name,
      ]),
    );
    const [moved] = await scheduleRow(s.name);
    await syncSchedules(queue, { scheduleNames: [s.name] });
    const rows = await scheduleRow(s.name);
    expect(rows).toHaveLength(1);
    expect(new Date(rows[0]?.next_run_at as Date).getTime()).toBe(
      new Date(moved?.next_run_at as Date).getTime(),
    );
    expect(await runSchedules(queue, { tenantIds, scheduleNames: [s.name] })).toEqual({
      claimed: 0,
      sent: 0,
      waiting: 0,
    });
  });

  it('a due schedule queues one job per active tenant and none for a closed one; the handler sees no event and the scheduled time', async () => {
    const s = scheduled();
    await syncSchedules(queue, { scheduleNames: [s.name] });
    const before = Date.now();
    const counts = await runSchedules(queue, { tenantIds, scheduleNames: [s.name] });
    expect(counts).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    const jobs = await fetchJobs(queue, s.job);
    expect(jobs.map((j) => j.data)).toEqual(
      expect.arrayContaining([
        { v: 1, job: s.job.name, tenantId: a.tenantId, ref: null, n: 0 },
        { v: 1, job: s.job.name, tenantId: b.tenantId, ref: null, n: 0 },
      ]),
    );
    expect(jobs).toHaveLength(2);
    for (const j of jobs) expect(await runJob(j, { queue, role: 'client' })).toBe('done');
    const after = Date.now();
    expect(s.seen.map((x) => x.tenantId).sort()).toEqual([a.tenantId, b.tenantId].sort());
    for (const seen of s.seen) {
      expect(seen.event).toBeUndefined();
      const prefix = `${s.job.name}:${seen.tenantId}:`;
      expect(seen.key.startsWith(prefix)).toBe(true);
      const at = new Date(seen.key.slice(prefix.length));
      expect(at.toISOString()).toBe(seen.key.slice(prefix.length));
      expect(at.getTime()).toBeGreaterThanOrEqual(before - 5_000);
      expect(at.getTime()).toBeLessThanOrEqual(after + 5_000);
    }
    // Claimed: the next run is an interval away.
    const [row] = await scheduleRow(s.name);
    expect(row?.last_run_at).not.toBeNull();
    expect(new Date(row?.next_run_at as Date).getTime()).toBeGreaterThan(Date.now() + 50_000);
    expect((await runSchedules(queue, { tenantIds, scheduleNames: [s.name] })).claimed).toBe(0);
  });

  it('a due schedule of a feature the tenants lack is claimed and queues nothing', async () => {
    // The plan of `a` and `b` has `core` only: a run for them would only be skipped.
    const seen: string[] = [];
    const job = defineJob({
      name: uniqueName('job'),
      queue: 'interactive',
      feature: `schedtest.${suffix}.off`,
      async handler(ctx) {
        seen.push(ctx.tenantId);
      },
    });
    const name = uniqueName('every');
    defineSchedule({ name, job, everySeconds: 60 });
    await syncSchedules(queue, { scheduleNames: [name] });
    expect(await runSchedules(queue, { tenantIds, scheduleNames: [name] })).toEqual({
      claimed: 1,
      sent: 0,
      waiting: 0,
    });
    expect(await fetchJobs(queue, job)).toEqual([]);
    expect(seen).toEqual([]);
    // Claimed all the same: the next run is an interval away.
    const [row] = await scheduleRow(name);
    expect(row?.last_run_at).not.toBeNull();
  });

  it('never claims a due row of a name this process did not register', async () => {
    const foreign = uniqueName('foreign');
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `insert into jobs.schedules (name, job, every_seconds, next_run_at)
         values ($1, 'schedtest.unknown', 60, now() - interval '1 minute')`,
        [foreign],
      ),
    );
    const [before] = await scheduleRow(foreign);
    const s = scheduled();
    await syncSchedules(queue, { scheduleNames: [s.name, foreign] });
    expect(
      await runSchedules(queue, { tenantIds: [a.tenantId], scheduleNames: [foreign, s.name] }),
    ).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    const [after] = await scheduleRow(foreign);
    expect(after?.last_run_at).toBeNull();
    expect(new Date(after?.next_run_at as Date).getTime()).toBe(
      new Date(before?.next_run_at as Date).getTime(),
    );
    expect(after?.job).toBe('schedtest.unknown');
    const jobs = await fetchJobs(queue, s.job);
    expect(jobs).toHaveLength(1);
    for (const j of jobs) expect(await runJob(j, { queue, role: 'client' })).toBe('done');
  });

  it('with tenantIds and no scheduleNames nothing is synced or claimed, by runSchedules, a worker or a staff worker', async () => {
    const s = scheduled();
    await syncSchedules(queue, { scheduleNames: [s.name] });
    expect(await runSchedules(queue, { tenantIds })).toEqual({ claimed: 0, sent: 0, waiting: 0 });
    const w = await start({});
    const staff = await start({
      role: 'admin',
      kind: 'staff',
      queues: ['staff'],
      scheduleNames: [s.name],
    });
    await sleep(2_000);
    await w.stop();
    await staff.stop();
    const [row] = await scheduleRow(s.name);
    expect(row?.last_run_at).toBeNull();
    expect(s.seen).toEqual([]);
  }, 20_000);

  it('two workers on one queue run a schedule once per tenant, and once more after the interval', async () => {
    const s = scheduled();
    const options = { scheduleNames: [s.name] };
    await start(options);
    await start(options);
    const runsOf = (n: number) =>
      until(`${n} runs`, async () => (s.seen.length >= n ? [...s.seen] : null));
    await runsOf(2);
    // A further pass of either worker within the interval runs nothing.
    await sleep(2_000);
    expect(s.seen.map((x) => x.tenantId).sort()).toEqual([a.tenantId, b.tenantId].sort());

    await makeDue(s.name);
    await runsOf(4);
    await sleep(2_000);
    for (const w of workers) await w.stop();
    expect(s.seen).toHaveLength(4);
    for (const t of [a, b]) {
      const keys = s.seen.filter((x) => x.tenantId === t.tenantId).map((x) => x.key);
      expect(keys).toHaveLength(2);
      expect(new Set(keys).size).toBe(2);
    }
  }, 40_000);

  it('twenty concurrent runSchedules claim once; a run that still waits keeps the next one away', async () => {
    const s = scheduled();
    await syncSchedules(queue, { scheduleNames: [s.name] });
    const round = async () => {
      const all = await Promise.all(
        Array.from({ length: 20 }, () =>
          runSchedules(queue, { tenantIds, scheduleNames: [s.name] }),
        ),
      );
      return all.reduce(
        (sum, c) => ({
          claimed: sum.claimed + c.claimed,
          sent: sum.sent + c.sent,
          waiting: sum.waiting + c.waiting,
        }),
        { claimed: 0, sent: 0, waiting: 0 },
      );
    };
    expect(await round()).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    const first = await fetchJobs(queue, s.job);
    expect(first).toHaveLength(2);

    // The interval passes while the first runs are still active: nothing new for either tenant.
    await makeDue(s.name);
    expect(await round()).toEqual({ claimed: 1, sent: 0, waiting: 2 });
    for (const j of first) expect(await runJob(j, { queue, role: 'client' })).toBe('done');

    await makeDue(s.name);
    expect(await round()).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    const second = await fetchJobs(queue, s.job);
    expect(second).toHaveLength(2);
    for (const j of second) expect(await runJob(j, { queue, role: 'client' })).toBe('done');
    expect(s.seen).toHaveLength(4);
    for (const t of [a, b]) {
      expect(s.seen.filter((x) => x.tenantId === t.tenantId)).toHaveLength(2);
    }
  }, 30_000);

  it("schedule-own-database: a due schedule queues jobs for the tenants of the queue's database only and never walks all tenants", async () => {
    const s = scheduled();
    const options = { tenantIds, scheduleNames: [s.name] };
    await syncSchedules(queue, options);
    platform.calls = [];
    expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    const jobs = await fetchJobs(queue, s.job);
    expect(jobs.map((j) => (j.data as { tenantId: string }).tenantId).sort()).toEqual(
      [a.tenantId, b.tenantId].sort(),
    );
    for (const j of jobs) expect(await runJob(j, { queue, role: 'client' })).toBe('done');
    // Pages of the queue's own database, each from the last id of the one before.
    const pages = callsOf('database_tenants');
    expect(pages.length).toBeGreaterThan(0);
    for (const [databaseId, , limit] of pages) expect([databaseId, limit]).toEqual(['main', 500]);
    expect(pages[0]?.[1]).toBeNull();
    expect([...callsOf('sweep_tenants'), ...callsOf('sweep_region_tenants')]).toEqual([]);
    // The closed tenant is in no page: its runtime was never asked for.
    expect(callsOf('tenant_runtime').flat()).not.toContain(closed.tenantId);

    // The same tenants on the queue of another database: none is asked about, none queued.
    platform.calls = [];
    const other = Object.create(queue, { databaseId: { value: `other${suffix}` } }) as Queue;
    await makeDue(s.name);
    expect(await runSchedules(other, options)).toEqual({ claimed: 1, sent: 0, waiting: 0 });
    expect(callsOf('database_tenants')).toEqual([[`other${suffix}`, null, 500]]);
    expect(callsOf('tenant_runtime')).toEqual([]);
    expect([...callsOf('sweep_tenants'), ...callsOf('sweep_region_tenants')]).toEqual([]);

    // A tenant that moved to another database after its page was read is left out.
    platform.moved = b.tenantId;
    await makeDue(s.name);
    expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    const last = await fetchJobs(queue, s.job);
    expect(last.map((j) => (j.data as { tenantId: string }).tenantId)).toEqual([a.tenantId]);
    for (const j of last) expect(await runJob(j, { queue, role: 'client' })).toBe('done');
  });

  it('schedule-before-migration: without the function the claimed schedule still queues its jobs, and one line is logged', async () => {
    const s = scheduled();
    const options = { tenantIds, scheduleNames: [s.name] };
    await syncSchedules(queue, options);
    platform.missing = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (let round = 0; round < 2; round++) {
        platform.calls = [];
        await makeDue(s.name);
        expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 2, waiting: 0 });
        // It asked for the tenants of its database, then walked those of the deployment's region
        // (track TS7B) from the start, page by page.
        expect(platform.calls.slice(0, 2)).toEqual([
          { name: 'database_tenants', args: ['main', null, 500] },
          { name: 'sweep_region_tenants', args: ['eu', null, 500] },
        ]);
        for (const [region, , limit] of callsOf('sweep_region_tenants')) {
          expect([region, limit]).toEqual(['eu', 500]);
        }
        // Never the tenants of every region.
        expect(callsOf('sweep_tenants')).toEqual([]);
        const jobs = await fetchJobs(queue, s.job);
        expect(jobs.map((j) => (j.data as { tenantId: string }).tenantId).sort()).toEqual(
          [a.tenantId, b.tenantId].sort(),
        );
        for (const j of jobs) expect(await runJob(j, { queue, role: 'client' })).toBe('done');
      }
      const lines = warn.mock.calls.map((c) => String(c[0]));
      expect(lines.filter((l) => l.startsWith('schedules.fallback '))).toEqual([
        'schedules.fallback {"databaseId":"main","missing":"platform_api.database_tenants","using":"platform_api.sweep_region_tenants"}',
      ]);
    } finally {
      warn.mockRestore();
    }
    // Once the migration is applied the next pass uses the function again.
    platform.missing = false;
    platform.calls = [];
    await makeDue(s.name);
    expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 2, waiting: 0 });
    expect([...callsOf('sweep_tenants'), ...callsOf('sweep_region_tenants')]).toEqual([]);
  });

  /** A schedule of a job on `feature`, with or without `mayWait`; its name. */
  const waking = (feature: string, mayWait: boolean): string => {
    const job = defineJob({
      name: uniqueName('job'),
      queue: 'bulk',
      feature,
      handler: async () => {},
    });
    const name = uniqueName('every');
    defineSchedule({ name, job, everySeconds: 600, mayWait });
    return name;
  };

  it('may-wait: a schedule with mayWait is left out of wakingSchedules; runSchedules claims it as any other', async () => {
    const waits = waking('core', true);
    const wakes = waking('core', false);
    const scheduleNames = [waits, wakes];
    expect(await wakingSchedules('main', { tenantIds, scheduleNames })).toEqual([wakes]);
    // Only what waits is asked about: no tenant has to be looked up.
    platform.calls = [];
    expect(await wakingSchedules('main', { tenantIds, scheduleNames: [waits] })).toEqual([]);
    expect(platform.calls).toEqual([]);
    // Without names, a call restricted to tenants names no schedule, as in `runSchedules`.
    expect(await wakingSchedules('main', { tenantIds })).toEqual([]);

    await syncSchedules(queue, { scheduleNames });
    expect(await runSchedules(queue, { tenantIds, scheduleNames })).toMatchObject({ claimed: 2 });
  });

  describe('among', () => {
    /** A schedule that asks `among`, and how it was asked. */
    const choosing = (among: ScheduleAmong, feature = 'core') => {
      const asked: { databaseId: string; ids: string[] }[] = [];
      const job = defineJob({
        name: uniqueName('job'),
        queue: 'interactive',
        feature,
        handler: async () => {},
      });
      const name = uniqueName('every');
      defineSchedule({
        name,
        job,
        everySeconds: 60,
        among: async (databaseId, ids, withinMs) => {
          asked.push({ databaseId, ids: [...ids].sort() });
          return among(databaseId, ids, withinMs);
        },
      });
      return { name, job, asked };
    };
    const both = () => [a.tenantId, b.tenantId].sort();
    /** The tenants `job` was queued for. Every job that waits is run: a tenant has few places. */
    const tenantsSent = async (job: JobDef) => {
      const sent: string[] = [];
      for (;;) {
        const jobs = await queue.fetch('interactive', { batchSize: 50 });
        if (jobs.length === 0) return sent.sort();
        for (const j of jobs) {
          expect(await runJob(j, { queue, role: 'client' })).toBe('done');
          const data = j.data as { job: string; tenantId: string };
          if (data.job === job.name) sent.push(data.tenantId);
        }
      }
    };
    const isDue = async (name: string) => (await queue.dueSchedules([name])).length === 1;

    it('is asked once, before the claim, about the tenants the job would run for, and queues for those it names', async () => {
      const due: boolean[] = [];
      const s = choosing(async () => {
        due.push(await isDue(s.name));
        return [b.tenantId, b.tenantId];
      });
      const options = { tenantIds, scheduleNames: [s.name] };
      await syncSchedules(queue, options);
      expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
      expect(s.asked).toEqual([{ databaseId: 'main', ids: both() }]);
      expect(due).toEqual([true]);
      expect(await tenantsSent(s.job)).toEqual([b.tenantId]);
      // Not due: not asked.
      expect((await runSchedules(queue, options)).claimed).toBe(0);
      expect(s.asked).toHaveLength(1);
    });

    it('queues nothing for an id it was not asked about', async () => {
      const s = choosing(async () => [closed.tenantId, b.tenantId, newId(), 'nobody']);
      const options = { tenantIds: [a.tenantId, closed.tenantId], scheduleNames: [s.name] };
      await syncSchedules(queue, options);
      expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 0, waiting: 0 });
      expect(s.asked).toEqual([{ databaseId: 'main', ids: [a.tenantId] }]);
      expect(await tenantsSent(s.job)).toEqual([]);
    });

    it('is not asked when no tenant has the feature, and the schedule is claimed', async () => {
      const s = choosing(async (_id, ids) => ids, `schedtest.${suffix}.off`);
      const options = { tenantIds, scheduleNames: [s.name] };
      await syncSchedules(queue, options);
      expect(await runSchedules(queue, options)).toEqual({ claimed: 1, sent: 0, waiting: 0 });
      expect(s.asked).toEqual([]);
    });

    it('that throws leaves its schedule due for the next pass, and the others run', async () => {
      let broken = true;
      const s = choosing(async (_id, ids) => {
        if (broken) throw Object.assign(new Error('secret text'), { code: 'ECONNRESET' });
        return ids;
      });
      const other = choosing(async () => [a.tenantId]);
      const plain = scheduled();
      const options = { tenantIds, scheduleNames: [s.name, other.name, plain.name] };
      await syncSchedules(queue, options);
      const claimed: string[] = [];
      const onClaimed = (names: readonly string[]) => void claimed.push(...names);
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(await runSchedules(queue, { ...options, onClaimed })).toEqual({
          claimed: 2,
          sent: 3,
          waiting: 0,
        });
        expect(error.mock.calls.map((c) => String(c[0]))).toEqual([
          `schedules.error {"schedule":"${s.name}","tenantId":null,"databaseId":"main","code":"ECONNRESET"}`,
        ]);
      } finally {
        error.mockRestore();
      }
      expect(claimed).toEqual([plain.name, other.name]);
      expect(await isDue(s.name)).toBe(true);
      broken = false;
      expect(await runSchedules(queue, { ...options, onClaimed })).toEqual({
        claimed: 1,
        sent: 2,
        waiting: 0,
      });
      expect(claimed.at(-1)).toBe(s.name);
      expect(await tenantsSent(s.job)).toEqual(both());
    });

    it('holds no other schedule of the pass up, however long it takes', async () => {
      let answer = (_ids: readonly string[]): void => {};
      let reached = (): void => {};
      const asking = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const s = choosing(() => {
        reached();
        return new Promise((resolve) => {
          answer = resolve;
        });
      });
      const plain = scheduled();
      // In this order: the one that asks is due first.
      const options = { tenantIds, scheduleNames: [s.name, plain.name] };
      await syncSchedules(queue, options);
      const pass = runSchedules(queue, options);
      await asking;
      expect(await isDue(plain.name)).toBe(false);
      expect(await tenantsSent(plain.job)).toEqual(both());
      expect(await isDue(s.name)).toBe(true);
      answer([a.tenantId]);
      expect(await pass).toEqual({ claimed: 2, sent: 3, waiting: 0 });
    });

    it('is told how long it may take: `askMs` is shared by all that ask, and without it there is none', async () => {
      const given: (number | undefined)[] = [];
      const asks = () =>
        choosing(async (_id, _ids, withinMs) => {
          given.push(withinMs);
          return [];
        });
      const names = [asks().name, asks().name];
      const options = { tenantIds, scheduleNames: names };
      await syncSchedules(queue, options);
      expect(await runSchedules(queue, { ...options, askMs: 10_000 })).toMatchObject({
        claimed: 2,
      });
      const [first = 0, second = 0] = given;
      expect(first).toBeGreaterThan(4_000);
      expect(first).toBeLessThanOrEqual(5_000);
      // The first was quick: what it left is the second's.
      expect(second).toBeGreaterThan(5_000);
      expect(second).toBeLessThanOrEqual(10_000);

      const free = asks();
      given.length = 0;
      await syncSchedules(queue, { tenantIds, scheduleNames: [free.name] });
      await runSchedules(queue, { tenantIds, scheduleNames: [free.name] });
      expect(given).toEqual([undefined]);
    });

    it('of two passes at once one claims, and one job a tenant is queued', async () => {
      const s = choosing(async (_id, ids) => ids);
      const options = { tenantIds, scheduleNames: [s.name] };
      await syncSchedules(queue, options);
      const passes = await Promise.all([1, 2, 3].map(() => runSchedules(queue, options)));
      expect(passes.reduce((n, { claimed }) => n + claimed, 0)).toBe(1);
      expect(await tenantsSent(s.job)).toEqual(both());
    });

    it('never wakes a sleeping database, also without mayWait', async () => {
      const s = choosing(async (_id, ids) => ids);
      expect(await wakingSchedules('main', { tenantIds, scheduleNames: [s.name] })).toEqual([]);
      expect(s.asked).toEqual([]);
    });

    it('is refused when it is no function', () => {
      const { job } = scheduled();
      const among = [a] as unknown as ScheduleAmong;
      const name = uniqueName('every');
      expect(() => defineSchedule({ name, job, everySeconds: 60, among })).toThrow(
        `schedule "${name}": among must be a function`,
      );
    });
  });

  it('schedule-feature: a schedule no active tenant of that database has the feature of is left out', async () => {
    const has = waking('core', false);
    const lacks = waking(`schedtest.${suffix}.off`, false);
    const scheduleNames = [has, lacks];
    expect(await wakingSchedules('main', { tenantIds, scheduleNames })).toEqual([has]);
    // No active tenant there: a closed one, one that moved away, or another database.
    const only = (id: string) => ({ tenantIds: [id], scheduleNames });
    expect(await wakingSchedules('main', only(closed.tenantId))).toEqual([]);
    platform.moved = a.tenantId;
    expect(await wakingSchedules('main', only(a.tenantId))).toEqual([]);
    platform.moved = null;
    expect(await wakingSchedules(`other${suffix}`, { tenantIds, scheduleNames })).toEqual([]);
  });
});

describe.skipIf(!split)('schedules per tenant database (pnpm test:split)', () => {
  const scratch: ScratchQueue[] = [];
  let a: TestTenant;
  let b: TestTenant;

  beforeAll(async () => {
    const planKey = await corePlan();
    a = await createTestTenant({ planKey });
    b = await createTestTenant({ planKey, database: 'b' });
  }, 30_000);

  afterAll(async () => {
    for (const s of scratch) await s.drop();
    for (const target of ['tenant', 'tenant:b'] as const) await cleanupSchedules(target);
    for (const t of [a, b].filter(Boolean)) await purgeTenant(t.tenantId);
  }, 30_000);

  it("queues a tenant of database b once, in b's queue, and not in main's", async () => {
    const main = await scratchQueue({ databaseId: 'main', retryDelay: 0 });
    scratch.push(main);
    const other = await scratchQueue({ databaseId: 'b', retryDelay: 0 });
    scratch.push(other);
    const s = scheduled();
    const options = { tenantIds: [a.tenantId, b.tenantId], scheduleNames: [s.name] };
    await syncSchedules(main.queue, options);
    await syncSchedules(other.queue, options);
    expect(await scheduleRow(s.name, 'tenant')).toHaveLength(1);
    expect(await scheduleRow(s.name, 'tenant:b')).toHaveLength(1);

    expect(await runSchedules(main.queue, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    expect(await runSchedules(other.queue, options)).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    // Claimed in both databases: neither queues again.
    expect((await runSchedules(main.queue, options)).claimed).toBe(0);
    expect((await runSchedules(other.queue, options)).claimed).toBe(0);

    const inMain = await fetchJobs(main.queue, s.job);
    const inOther = await fetchJobs(other.queue, s.job);
    expect(inMain.map((j) => j.data)).toEqual([
      { v: 1, job: s.job.name, tenantId: a.tenantId, ref: null, n: 0 },
    ]);
    expect(inOther.map((j) => j.data)).toEqual([
      { v: 1, job: s.job.name, tenantId: b.tenantId, ref: null, n: 0 },
    ]);
    for (const j of inOther) expect(await runJob(j, { queue: other.queue })).toBe('done');
    expect(s.seen.map((x) => x.tenantId)).toEqual([b.tenantId]);
  }, 30_000);
});
