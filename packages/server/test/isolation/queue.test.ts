// K1, the queue between two tenants (docs/design/part-02.md section 5, T02A attacks 3, 4, 5, 9,
// 11 and 12). With the product's job configuration (`registerServerJobs()`: its scrubber of
// failure messages), on scratch queues and with this file's own tenants: a forged queue job does
// nothing; queue data is only `{ v, job, tenantId, ref, n }` (`refs` for `@settle`); a failing
// handler leaves nothing of its error but the code, also when the error reaches the worker
// process itself; two tenants that commit at the same time each
// get their own job; a schedule claimed in a tenant database queues jobs for its active tenants
// only; the rebuild of one tenant writes nothing in another. Under `pnpm test:split` attack 11
// runs with one scratch queue per tenant database.
import './faults.ts';
import { type Change, commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type Queue,
  QueueDataError,
  type QueueJob,
  type QueueJobData,
  type QueueName,
  SETTLE_JOB,
  WORK_QUEUES,
} from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import {
  consumeDead,
  defineJob,
  defineSchedule,
  enqueueJob,
  onEvent,
  rebuildPointers,
  runJob,
  runSchedules,
  stopOnSignal,
  syncSchedules,
} from '@erp/jobs';
import {
  closeJobsHarness,
  resetJobs,
  resetReportThrottle,
  runJobsUntilIdle,
} from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOB_MESSAGE_WITHHELD, registerServerJobs } from '../../src/index.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const suffix = newId().replaceAll('-', '').slice(-12);
let counter = 0;
/** A job, topic or schedule name of this run of the file. */
const unique = (what: string) => `k1queue.${suffix}.${what}${++counter}`;
const ATTEMPTS = 2;

const actor = () => ({ userId: null, staffId: null, requestId: newId() });

/** A change of the system actor whose effect is `apply`, with one noise event. */
function changeOf<T>(apply: Change<T>['apply']): Change<T> {
  return {
    actor: actor(),
    action: 'k1queue.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'k1queue.noise', payload: {} }],
  };
}

/** An event of `topic` in tenant `t`; resolves to its outbox id. */
const eventOf = (t: TestTenant, topic: string, payload: Json = {}) =>
  commitChange(
    getTenantDb(t.tenantId),
    changeOf((tx) => writeEvent(tx, { topic, payload })),
  );

/** The outbox id of a queued job `name` in tenant `t`. */
const queueingOf = (t: TestTenant, name: string, payload: Json = {}) =>
  commitChange(
    getTenantDb(t.tenantId),
    changeOf((tx) => enqueueJob(tx, name, payload)),
  );

/** Runs `sql` as erp_admin inside tenant `t`, read only. */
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

/** The outbox row `id` of tenant `t` and the jobs recorded done for it. */
async function eventState(t: TestTenant, id: string) {
  const [row] = await inTenant<{ processed: boolean; attempts: number }>(
    t,
    `select processed_at is not null as processed, attempts from tenant.outbox where id = $1::uuid`,
    [id],
  );
  const done = await inTenant<{ job: string }>(
    t,
    'select job from tenant.jobs_done where outbox_id = $1::uuid',
    [id],
  );
  return { row: row ?? null, done: done.map((d) => d.job) };
}

/** Counts of tenant `t`'s rows: audit rows, outbox rows, jobs_done rows and pointers. */
async function countsOf(t: TestTenant) {
  const [row] = await inTenant<{ audit: number; outbox: number; done: number }>(
    t,
    `select (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as outbox,
            (select count(*)::int from tenant.jobs_done where tenant_id = $1::uuid) as done`,
    [t.tenantId],
  );
  const due = await withConn('dispatch', t.target, (c) =>
    c.query<{ n: number }>('select count(*)::int as n from jobs.due where tenant_id = $1::uuid', [
      t.tenantId,
    ]),
  );
  return { ...row, due: due[0]?.n ?? 0 };
}

/** Creates the plan with feature `core` the tenants of this file use. */
async function corePlan(): Promise<string> {
  const plan = `k1queueplan${suffix}`;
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

let plan: string;
const tenants: TestTenant[] = [];
const scratches: ScratchQueue[] = [];
let scratch: ScratchQueue;
let queue: Queue;
let a: TestTenant;
let b: TestTenant;
let logged: string[];

const tenant = async (opts: { status?: 'active' | 'closed'; database?: string } = {}) => {
  const t = await createTestTenant({ planKey: plan, ...opts });
  tenants.push(t);
  return t;
};

const dataOf = (t: TestTenant | string, job: string, ref: string | null): QueueJobData => ({
  v: 1,
  job,
  tenantId: typeof t === 'string' ? t : t.tenantId,
  ref,
  n: 0,
});

async function fetchWithin(name: QueueName, ms = 5_000): Promise<QueueJob[]> {
  const until = Date.now() + ms;
  for (;;) {
    const jobs = await queue.fetch(name);
    if (jobs.length > 0 || Date.now() > until) return jobs;
    await sleep(100);
  }
}

/** Sends `data` to the scratch queue and fetches it back. */
async function sendAndFetch(data: QueueJobData): Promise<QueueJob> {
  const id = await queue.send('interactive', data);
  expect(id).toBeTruthy();
  const [job] = await fetchWithin('interactive');
  expect(job?.id).toBe(id);
  return job as QueueJob;
}

/** Every row of every table of the scratch schema, with the job rows' data and output. */
async function scratchRowsText(): Promise<string> {
  return withConn('dispatch', 'tenant', async (c) => {
    const tables = await c.query<{ name: string }>(
      `select table_name as name from information_schema.tables
        where table_schema = $1 and table_type = 'BASE TABLE'`,
      [scratch.schema],
    );
    const out: string[] = [];
    for (const { name } of tables) {
      const rows = await c.query<{ row: string }>(
        `select r::text as row from ${scratch.schema}."${name}" r`,
      );
      out.push(...rows.map((r) => r.row));
    }
    const jobs = await c.query<{ row: string }>(
      `select concat_ws(' ', id, name, data::text, output::text) as row from ${scratch.schema}.job`,
    );
    out.push(...jobs.map((r) => r.row));
    return out.join('\n');
  });
}

/** Stands in for Sentry: the DSN is set and `fetch` records the bodies it is given. */
function stubSentry(): string[] {
  const bodies: string[] = [];
  vi.stubEnv('SENTRY_DSN', 'https://k@sentry.test/1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
      bodies.push(String(init?.body ?? ''));
      return new Response('{}', { status: 200 });
    }),
  );
  return bodies;
}
function unstubSentry(): void {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
}

beforeAll(async () => {
  resetJobs();
  // The product's configuration of jobs: its scrubber of failure messages.
  registerServerJobs();
  scratch = await scratchQueue({ retryDelay: 0, retryLimit: ATTEMPTS - 1, expireInSeconds: 5 });
  scratches.push(scratch);
  queue = scratch.queue;
  plan = await corePlan();
  a = await tenant();
  b = await tenant();
}, 60_000);

afterAll(async () => {
  await closeJobsHarness();
  for (const s of scratches) await s.drop();
  const ids = tenants.map((t) => t.tenantId);
  for (const db of tenantDatabases()) {
    await withConn('dispatch', db.target, async (c) => {
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
      await c.query('delete from jobs.schedules where name like $1', [`k1queue.${suffix}.%`]);
    });
  }
  for (const id of ids) await purgeTenant(id);
  resetJobs();
}, 60_000);

beforeEach(() => {
  logged = [];
  for (const level of ['error', 'warn', 'log', 'info'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
    });
  }
});

/** Completes every job of every queue of the scratch schema (retries come back at once). */
async function drainQueues(): Promise<void> {
  for (const name of [...WORK_QUEUES, 'dead'] as QueueName[]) {
    for (;;) {
      const jobs = await queue.fetch(name, { batchSize: 50 });
      if (jobs.length === 0) break;
      for (const j of jobs) await queue.complete(name, j.id);
    }
  }
}

afterEach(async () => {
  vi.restoreAllMocks();
  await drainQueues();
});

describe('queue jobs between tenants', () => {
  it('T02A attack 3: a forged queue job naming tenant B and an outbox id of tenant A does nothing', async () => {
    let calls = 0;
    const job = defineJob({
      name: unique('forged'),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    const ref = await queueingOf(a, job.name, { marker: 'of A' });
    const before = { a: await countsOf(a), b: await countsOf(b) };
    // The runner looks for the outbox row inside B only, where it is not.
    const forged = await sendAndFetch(dataOf(b, job.name, ref));
    expect(await runJob(forged, { queue, role: 'client' })).toBe('skipped');
    expect(calls).toBe(0);
    expect(await eventState(a, ref)).toEqual({
      row: { processed: false, attempts: 0 },
      done: [],
    });
    expect(await eventState(b, ref)).toEqual({ row: null, done: [] });
    expect({ a: await countsOf(a), b: await countsOf(b) }).toEqual(before);
    // An `@settle` naming B with A's outbox id settles nothing of A either.
    const settle = await sendAndFetch({ ...dataOf(b, SETTLE_JOB, null), refs: [ref] });
    expect(await runJob(settle, { queue, role: 'client' })).toBe('done');
    expect((await eventState(a, ref)).row).toEqual({ processed: false, attempts: 0 });
    // Control: the same job with A's own tenant runs, once.
    const real = await sendAndFetch(dataOf(a, job.name, ref));
    expect(await runJob(real, { queue, role: 'client' })).toBe('done');
    expect(calls).toBe(1);
    expect((await eventState(a, ref)).done).toEqual([job.name]);
  }, 30_000);

  it('T02A attack 4: queue data holding anything but { v, job, tenantId, ref, n } (or refs for @settle) is refused at send and at the run', async () => {
    let calls = 0;
    const job = defineJob({
      name: unique('data'),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    const ref = await queueingOf(a, job.name);
    const good = dataOf(a, job.name, ref);
    const bad: Record<string, unknown>[] = [
      { ...good, payload: { email: 'someone@example.com' } },
      { ...good, email: 'someone@example.com' },
      { ...good, refs: [ref] },
      { ...good, v: 2 },
      { v: 1, job: job.name, tenantId: a.tenantId, ref },
      { ...good, tenantId: 'not-a-uuid' },
      { ...good, ref: 'not-a-uuid' },
      { ...good, n: -1 },
      { ...dataOf(a, SETTLE_JOB, null), refs: [ref], extra: true },
      { ...dataOf(a, SETTLE_JOB, null) },
    ];
    // At send: refused before anything reaches the queue.
    for (const data of bad) {
      await expect(
        queue.send('interactive', data as unknown as QueueJobData),
        JSON.stringify(data),
      ).rejects.toThrow(QueueDataError);
    }
    expect(await queue.fetch('interactive')).toEqual([]);
    // At the run: a job whose data was changed in the queue fails with `bad_data`, touching nothing.
    const refs = [ref];
    for (const data of bad) {
      const mine = await queueingOf(a, job.name);
      refs.push(mine);
      const fetched = await sendAndFetch(dataOf(a, job.name, mine));
      const tampered = { ...fetched, data };
      expect(await runJob(tampered, { queue, role: 'client' }), JSON.stringify(data)).toBe(
        'failed',
      );
      // Its retry is not run: the queue is emptied before the next one.
      await drainQueues();
    }
    expect(calls).toBe(0);
    for (const id of refs) {
      expect(await eventState(a, id)).toEqual({ row: { processed: false, attempts: 0 }, done: [] });
    }
    const lines = logged.filter((l) => l.startsWith('job.failed '));
    expect(lines).toHaveLength(bad.length);
    for (const line of lines) {
      expect(JSON.parse(line.slice('job.failed '.length))).toMatchObject({ code: 'bad_data' });
    }
    expect(logged.join('\n')).not.toContain('someone@example.com');
  }, 30_000);

  it('T02A attack 5: a handler that throws an error holding an email address and a field value leaves neither in jobs.failures, the queue job rows or a log line', async () => {
    const email = `leak.${newId().slice(0, 8)}@example.com`;
    const value = `FieldValue${newId().replaceAll('-', '')}`;
    // The field value is tenant data: a record's value, read by the job from its tenant.
    const job = defineJob({
      name: unique('throws'),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        const p = ctx.event?.payload as { email: string; value: string };
        throw Object.assign(new Error(`could not save ${p.email}: amount ${p.value}`), {
          code: 'k1queue_failed',
          detail: `${p.email} ${p.value}`,
          cause: new Error(p.value),
        });
      },
    });
    resetReportThrottle();
    const sent = stubSentry();
    try {
      const ref = await queueingOf(a, job.name, { email, value });
      const id = await queue.send('interactive', dataOf(a, job.name, ref));
      for (let run = 1; run <= ATTEMPTS; run++) {
        const [fetched] = await fetchWithin('interactive');
        expect([fetched?.id, fetched?.attempt]).toEqual([id, run]);
        expect(await runJob(fetched as QueueJob, { queue, role: 'client' })).toBe('failed');
      }
      expect(await consumeDead(queue)).toBe(1);
      const failures = await withConn('dispatch', 'tenant', (c) =>
        c.query<{ row: string; code: string }>(
          'select f::text as row, code from jobs.failures f where id = $1::uuid',
          [id],
        ),
      );
      expect(failures).toHaveLength(1);
      expect(failures[0]?.code).toBe('k1queue_failed');
      const kept = [failures[0]?.row ?? '', await scratchRowsText()].join('\n');
      expect(kept).toContain(String(id));
      expect(kept).not.toContain(email);
      expect(kept).not.toContain(value);
      const lines = logged.filter((l) => l.startsWith('job.failed '));
      expect(lines).toHaveLength(ATTEMPTS);
      const all = logged.join('\n');
      expect(all).not.toContain(email);
      expect(all).not.toContain(value);
      expect(all).not.toContain(email.split('@')[0]);
      // The one report of the final failure reached the stand-in without the planted values.
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      const sentText = sent.join('\n');
      expect(sentText).not.toContain(email);
      expect(sentText).not.toContain(value);
      expect(sentText).not.toContain(email.split('@')[0]);
    } finally {
      unstubSentry();
    }
  }, 30_000);

  it("T02A attack 5: an error of a job that reaches the worker process itself (a rejection nobody waited for, an exception thrown outside the run) leaves neither the email address nor the field value in the worker's log line", async () => {
    const email = `leak.${newId().slice(0, 8)}@example.com`;
    const value = `FieldValue${newId().replaceAll('-', '')}`;
    type Listener = (...args: unknown[]) => void;
    const events = ['unhandledRejection', 'uncaughtException', 'SIGTERM', 'SIGINT'] as const;
    const listeners = (event: (typeof events)[number]) =>
      process.listeners(event as 'SIGTERM') as unknown as Listener[];
    const had = new Map(events.map((event) => [event, listeners(event)]));
    const added = (event: (typeof events)[number]) =>
      listeners(event).filter((l) => !had.get(event)?.includes(l));
    resetReportThrottle();
    const sent = stubSentry();
    // The worker ends its process on an uncaught exception; this one is the test's.
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    // What an error of a job may hold of its tenant: in the message, in a code that is no code,
    // as a rejection with a text and no error at all.
    const errors: unknown[] = [
      Object.assign(new Error(`could not save ${email}: amount ${value}`), {
        code: 'k1queue_stray',
        detail: `${email} ${value}`,
        cause: new Error(value),
      }),
      Object.assign(new Error(`amount ${value}`), { code: `${value} of ${email}` }),
      `could not save ${email}: amount ${value}`,
    ];
    // The wiring of a worker entry (`pnpm worker`, `pnpm worker:staff`), with the product's
    // scrubber; its listeners are called as the process calls them, then taken off again.
    stopOnSignal({ id: newId(), stop: async () => {} });
    try {
      const [onRejection, ...moreRejection] = added('unhandledRejection');
      const [onException, ...moreException] = added('uncaughtException');
      expect([moreRejection, moreException]).toEqual([[], []]);
      for (const error of errors) {
        onRejection?.(error, Promise.resolve());
        onException?.(error, 'uncaughtException');
      }
      // The exit follows the report (2 s at most): wait for it, never assume it.
      await vi.waitFor(() => expect(exit.mock.calls).toEqual(errors.map(() => [1])));
      expect(sent.length).toBeGreaterThan(0);
      const sentText = sent.join('\n');
      expect(sentText).not.toContain(email);
      expect(sentText).not.toContain(value);
      expect(sentText).not.toContain(email.split('@')[0]);
    } finally {
      unstubSentry();
      for (const event of events) {
        for (const l of added(event)) process.removeListener(event, l as never);
      }
    }
    const lines = logged
      .filter((l) => l.startsWith('worker.error '))
      .map((l) => JSON.parse(l.slice('worker.error '.length)) as unknown);
    const kept = (step: string, code?: string) => ({
      step,
      ...(code ? { code } : {}),
      message: JOB_MESSAGE_WITHHELD,
    });
    expect(lines).toEqual([
      kept('unhandled', 'k1queue_stray'),
      kept('uncaught', 'k1queue_stray'),
      kept('unhandled'),
      kept('uncaught'),
      kept('unhandled'),
      kept('uncaught'),
    ]);
    const all = logged.join('\n');
    expect(all).not.toContain(email);
    expect(all).not.toContain(value);
    expect(all).not.toContain(email.split('@')[0]);
  });

  it("T02A attack 9: two tenants commit the same topic at the same time; each job's context carries its own tenant and event", async () => {
    const seen: { tenantId: string; event: string | undefined; own: number }[] = [];
    const job = defineJob({
      name: unique('both'),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        // What the job reads through its own `db`: the event, inside its own tenant.
        const rows = await ctx.db.read((tx) =>
          tx.query<{ n: number }>(
            'select count(*)::int as n from tenant.outbox where id = $1::uuid',
            [ctx.event?.id],
          ),
        );
        seen.push({ tenantId: ctx.tenantId, event: ctx.event?.id, own: rows[0]?.n ?? 0 });
      },
    });
    const topic = unique('topic');
    onEvent(topic, job);
    // Two tenants of their own: no event of the cases above is waiting in them.
    const x = await tenant();
    const y = await tenant();
    const refs = new Map<string, string>();
    const rounds = 5;
    const written = await Promise.all(
      Array.from({ length: rounds }, () => [x, y])
        .flat()
        .map(async (t) => ({ t, ref: await eventOf(t, topic, { by: t.tenantId }) })),
    );
    for (const { t, ref } of written) refs.set(ref, t.tenantId);
    const ran = await runJobsUntilIdle({ tenantIds: [x.tenantId, y.tenantId] });
    const runs = ran.filter((r) => r.job === job.name);
    expect(runs).toHaveLength(rounds * 2);
    for (const r of runs) {
      expect(r.outcome).toBe('done');
      expect(refs.get(r.ref as string), `the run of ${r.ref}`).toBe(r.tenantId);
    }
    expect(seen).toHaveLength(rounds * 2);
    for (const s of seen) {
      expect(refs.get(s.event as string), `the context of ${s.event}`).toBe(s.tenantId);
      expect(s.own).toBe(1);
    }
    for (const t of [x, y]) {
      expect(seen.filter((s) => s.tenantId === t.tenantId)).toHaveLength(rounds);
    }
  }, 60_000);

  it('T02A attack 11: a schedule claimed in a tenant database queues jobs only for the active tenants of that database', async () => {
    const dbs = tenantDatabases();
    // An active tenant in every tenant database, and a closed one in `main`.
    const open = new Map<string, TestTenant>();
    for (const db of dbs) open.set(db.id, await tenant({ database: db.id }));
    const closed = await tenant({ status: 'closed' });
    const tenantIds = [...open.values(), closed].map((t) => t.tenantId);
    const seen: string[] = [];
    const job = defineJob({
      name: unique('scheduled'),
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        seen.push(ctx.tenantId);
      },
    });
    const name = unique('every');
    defineSchedule({ name, job, everySeconds: 60 });
    const options = { tenantIds, scheduleNames: [name] };
    // One scratch queue per tenant database, as a worker has one queue per database.
    const queues = new Map<string, Queue>();
    for (const db of dbs) {
      const s = await scratchQueue({ databaseId: db.id, retryDelay: 0 });
      scratches.push(s);
      queues.set(db.id, s.queue);
      await syncSchedules(s.queue, options);
    }
    for (const [id, q] of queues) {
      expect(await runSchedules(q, options), id).toEqual({ claimed: 1, sent: 1, waiting: 0 });
    }
    for (const [id, q] of queues) {
      const jobs: QueueJob[] = [];
      for (;;) {
        const got = await q.fetch('interactive', { batchSize: 50 });
        if (got.length === 0) break;
        jobs.push(...got.filter((j) => (j.data as { job: string }).job === job.name));
      }
      // Only the active tenant of this database: no tenant of another database, no closed one.
      expect(
        jobs.map((j) => j.data),
        id,
      ).toEqual([{ v: 1, job: job.name, tenantId: open.get(id)?.tenantId, ref: null, n: 0 }]);
      for (const j of jobs) expect(await runJob(j, { queue: q, role: 'client' })).toBe('done');
    }
    expect(seen.sort()).toEqual([...open.values()].map((t) => t.tenantId).sort());
    expect(seen).not.toContain(closed.tenantId);
  }, 60_000);

  it('T02A attack 12: rebuildPointers({ tenantId: A }) writes nothing in tenant B: no pointer, no audit row', async () => {
    const topic = unique('rebuild');
    const inA = await eventOf(a, topic);
    const inB = await eventOf(b, topic);
    // The queue is lost: both tenants' pointers are gone.
    for (const t of [a, b]) {
      await withConn('dispatch', t.target, (c) =>
        c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
      );
    }
    const beforeB = await countsOf(b);
    expect(beforeB.due).toBe(0);
    const rebuildAudits = async (t: TestTenant) =>
      (
        await inTenant<{ n: number }>(
          t,
          `select count(*)::int as n from tenant.audit_log
            where tenant_id = $1::uuid and action = 'jobs.rebuild'`,
          [t.tenantId],
        )
      )[0]?.n ?? 0;
    const auditsA = await rebuildAudits(a);

    const result = await rebuildPointers({ tenantId: a.tenantId });
    expect(result.tenants).toBe(1);
    // Control: A got its pointers and its audit row.
    const pointedA = await withConn('dispatch', a.target, (c) =>
      c.query<{ outbox_id: string }>(
        'select outbox_id::text from jobs.due where tenant_id = $1::uuid',
        [a.tenantId],
      ),
    );
    expect(pointedA.map((p) => p.outbox_id)).toContain(inA);
    expect(await rebuildAudits(a)).toBe(auditsA + 1);
    // B: nothing at all.
    expect(await countsOf(b)).toEqual(beforeB);
    expect(await rebuildAudits(b)).toBe(0);
    const pointedB = await withConn('dispatch', b.target, (c) =>
      c.query('select 1 from jobs.due where outbox_id = $1::uuid', [inB]),
    );
    expect(pointedB).toEqual([]);
  }, 30_000);
});
