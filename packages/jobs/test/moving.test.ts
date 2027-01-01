// TS6DS07e: jobs of a tenant that is being moved (docs/design/part-30.md 2.21, Q30.56), on target
// `multi`: `erp_multi_a` is `main`, `erp_multi_b` is `b`. The test plays the move: it sets the
// hosting rows of its own tenants, copies an outbox row and changes the route. Every queue of this
// file gives a job one attempt only, so a refusal that used one would fail the job for good.
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { type QueueJob, type QueueJobData, SETTLE_JOB, type WorkQueueName } from '@erp/db/queue';
import {
  grantTenantFeature,
  type ScratchQueue,
  scratchQueue,
  setTenantWorkWaitMs,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMultiTenant, type MultiTenant, multiEnv } from '../../db/test/multi.ts';
import {
  configureJobs,
  consumeDead,
  defineJob,
  defineSchedule,
  dispatchOnce,
  drainOnce,
  enqueueJob,
  type JobContext,
  type JobDef,
  type JobResult,
  type RunOutcome,
  rebuildPointers,
  runJob,
} from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

/** The tenants whose database the runner asked whether it can be written, in order. */
const seam = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  const asking: typeof real.commitChange = (db, change) => {
    if (change.action === 'job.ask_writable') seam.asked.push(db.tenantId);
    return real.commitChange(db, change);
  };
  return { ...real, commitChange: asking };
});

type DatabaseId = 'main' | 'b';
type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

const targetOf = (id: DatabaseId) => (id === 'main' ? 'tenant' : 'tenant:b');
const jobName = () => `movetest.${newId().replaceAll('-', '')}`;
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

let main: ScratchQueue;
let b: ScratchQueue;
const queueOf = (id: DatabaseId) => (id === 'main' ? main : b);
let logged: string[] = [];
let errors: string[] = [];
let drainBuild = '';
const reported = vi.fn();

const change = (over: Partial<Change<string>> = {}): Change<string> => ({
  actor: actor(),
  action: 'movetest.change',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply: async () => '',
  audit: () => ({}),
  events: () => [{ topic: 'movetest.noise', payload: {} }],
  ...over,
});
/** The change of a handler: its audit row with the action `movetest.effect` is what is counted. */
const effect = (ctx: JobContext) => change({ actor: ctx.actor, action: 'movetest.effect' });

/** Statements as the migrator in one tenant database, with the tenant set. */
function inDatabase<T>(id: DatabaseId, t: MultiTenant, fn: (q: Query) => Promise<T>): Promise<T> {
  return withConn('migrator', targetOf(id), async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const out = await fn((sql, params) => c.query(sql, params ?? []));
    await c.query('commit');
    return out;
  });
}

async function countIn(id: DatabaseId, t: MultiTenant, action: string): Promise<number> {
  const [row] = await inDatabase(id, t, (q) =>
    q(
      `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid and action = $2)::int
            + (select count(*) from tenant.audit_log_v2 where tenant_id = $1::uuid and action = $2)::int
              as n`,
      [t.tenantId, action],
    ),
  );
  return Number(row?.n);
}
const effects = (t: MultiTenant, id: DatabaseId = 'main') => countIn(id, t, 'movetest.effect');

/** The event `ref` in one database: whether it is closed, and the failures counted on it. */
async function eventIn(id: DatabaseId, t: MultiTenant, ref: string) {
  const [row] = await inDatabase(id, t, (q) =>
    q(
      `select processed_at is not null as closed, attempts from tenant.outbox where id = $1::uuid
       union all
       select processed_at is not null, attempts from tenant.outbox_v2 where id = $1::uuid`,
      [ref],
    ),
  );
  return row;
}

const setState = (id: DatabaseId, t: MultiTenant, state: string, movedTo: string | null = null) =>
  inDatabase(id, t, (q) =>
    q('select hosting.set_state($1::uuid, $2, $3)', [t.tenantId, state, movedTo]),
  );

/** The switch of a move (2.21, steps 4 and 5): `ref` is copied, the route changed, `b` rebuilt. */
async function switchToB(t: MultiTenant, ref?: string): Promise<void> {
  for (const table of ref ? ['tenant.outbox', 'tenant.outbox_v2'] : []) {
    const rows = await inDatabase('main', t, (q) =>
      q(`select to_jsonb(o)::text as row from ${table} o where id = $1::uuid`, [ref]),
    );
    for (const { row } of rows) {
      await inDatabase('b', t, (q) =>
        q(
          `insert into ${table} select * from jsonb_populate_record(null::${table}, $1::text::jsonb)`,
          [row],
        ),
      );
    }
  }
  await setState('b', t, 'active');
  await withConn('migrator', 'platform', (c) =>
    c.query(`update platform.tenants set database_id = 'b' where id = $1::uuid`, [t.tenantId]),
  );
  await setState('main', t, 'moved', 'b');
  await rebuildPointers({ tenantId: t.tenantId });
}

/** A tenant on `main` that has the feature `core` and wrote a row there. */
async function newTenant(): Promise<MultiTenant> {
  const t = await createMultiTenant(await multiEnv(), 'main');
  await grantTenantFeature(t.tenantId, 'core');
  await commitChange(getTenantDb(t.tenantId), change());
  return t;
}

const eventFor = (t: MultiTenant, name: string, payload: Json = {}) =>
  commitChange(getTenantDb(t.tenantId), change({ apply: (tx) => enqueueJob(tx, name, payload) }));
const topicEvent = (t: MultiTenant, topic: string) =>
  commitChange(
    getTenantDb(t.tenantId),
    change({ apply: (tx) => writeEvent(tx, { topic, payload: {} }) }),
  );

const define = (
  handler: (ctx: JobContext) => Promise<JobResult>,
  queue: WorkQueueName = 'interactive',
): JobDef => defineJob({ name: jobName(), queue, feature: 'core', handler });

const dataOf = (t: MultiTenant, job: string, ref: string | null, n = 0): QueueJobData => ({
  v: 1,
  job,
  tenantId: t.tenantId,
  ref,
  n,
});

interface Waiting {
  name: string;
  data: QueueJobData;
  seconds: number;
}
/** The jobs of the tenant that wait in one queue database, with the seconds until each starts. */
function waiting(t: MultiTenant, id: DatabaseId = 'main'): Promise<Waiting[]> {
  return withConn('dispatch', targetOf(id), (c) =>
    c.query<Waiting & Record<string, unknown>>(
      `select name, data, extract(epoch from start_after - now())::float8 as seconds
         from ${queueOf(id).schema}.job
        where data ->> 'tenantId' = $1 and state < 'active' and name <> 'dead'
        order by (data ->> 'n')::int`,
      [t.tenantId],
    ),
  );
}

/** Makes the tenant's waiting jobs due now and claims the first of them. */
async function nextJob(
  t: MultiTenant,
  id: DatabaseId = 'main',
  name: WorkQueueName = 'interactive',
): Promise<QueueJob | undefined> {
  const { schema, queue } = queueOf(id);
  await withConn('migrator', targetOf(id), (c) =>
    c.query(
      `update ${schema}.job set start_after = now() - interval '1 second'
        where data ->> 'tenantId' = $1 and state < 'active'`,
      [t.tenantId],
    ),
  );
  const [job] = await queue.fetch(name, { tenantIds: [t.tenantId] });
  return job;
}

/** Runs the tenant's next job of one queue as a worker does; it must be there. */
async function runNext(
  t: MultiTenant,
  id: DatabaseId = 'main',
  name: WorkQueueName = 'interactive',
): Promise<RunOutcome> {
  const job = await nextJob(t, id, name);
  if (!job) throw new Error('no job waits');
  // Each run is the first of its job, so none has used an attempt.
  expect([job.attempt, job.lastAttempt]).toEqual([1, true]);
  return runJob(job, { queue: queueOf(id).queue, role: 'client' });
}

const send = (t: MultiTenant, job: string, ref: string | null, id: DatabaseId = 'main') =>
  queueOf(id).queue.send('interactive', dataOf(t, job, ref));
const linesOf = (event: string) =>
  logged
    .filter((l) => l.startsWith(`${event} `))
    .map((l) => JSON.parse(l.slice(event.length + 1)) as Record<string, unknown>);

beforeAll(async () => {
  for (const [name, value] of Object.entries(await multiEnv())) vi.stubEnv(name, value);
  main = await scratchQueue({ databaseId: 'main', retryLimit: 0, retryDelay: 0 });
  b = await scratchQueue({ databaseId: 'b', retryLimit: 0, retryDelay: 0 });
  drainBuild = `movetest-${newId()}`;
}, 60_000);

afterAll(async () => {
  await main?.drop();
  await b?.drop();
  for (const id of ['main', 'b'] as const) {
    await withConn('dispatch', targetOf(id), (c) =>
      c.query(`delete from jobs.workers where kind = 'drain' and build = $1`, [drainBuild]),
    );
  }
  vi.unstubAllEnvs();
}, 60_000);

beforeEach(() => {
  logged = [];
  errors = [];
  seam.asked.length = 0;
  reported.mockReset();
  configureJobs({ report: reported });
  vi.spyOn(console, 'log').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetJobs();
  configureJobs({});
  setTenantWorkWaitMs(null);
});

/** No refusal of a case reached the final-failure path. */
function expectNoFailure(): void {
  expect(errors).toEqual([]);
  expect(reported).not.toHaveBeenCalled();
}

describe('a refused job waits and uses no attempt', () => {
  it.each([
    // In `read_only` the event is read and the handler's commit is refused; else the read is.
    { state: 'read_only', movedTo: null, refusedCalls: 1 },
    { state: 'incoming', movedTo: null, refusedCalls: 0 },
    { state: 'moved', movedTo: 'b', refusedCalls: 0 },
  ])('$state: twelve refusals, then one run', async ({ state, movedTo, refusedCalls }) => {
    const t = await newTenant();
    let calls = 0;
    const job = define(async (ctx) => {
      calls++;
      await ctx.commit(effect(ctx));
    });
    const ref = await eventFor(t, job.name);
    await setState('main', t, state, movedTo);
    await send(t, job.name, ref);
    for (let n = 1; n <= 12; n++) {
      expect(await runNext(t)).toBe('again');
      const [next, ...more] = await waiting(t);
      expect(more).toEqual([]);
      expect(next).toMatchObject({ name: 'interactive', data: dataOf(t, job.name, ref, n) });
      expect(next?.seconds).toBeGreaterThan(25);
      expect(next?.seconds).toBeLessThanOrEqual(30);
    }
    expect(calls).toBe(refusedCalls);
    expect(await eventIn('main', t, ref)).toEqual({ closed: false, attempts: 0 });
    expect(linesOf('job.waits')).toEqual([
      { job: job.name, tenantId: t.tenantId, databaseId: 'main' },
    ]);

    await setState('main', t, 'active');
    expect(await runNext(t)).toBe('done');
    expect(calls).toBe(refusedCalls + 1);
    expect(await effects(t)).toBe(1);
    expect((await eventIn('main', t, ref))?.closed).toBe(true);
    expect(await waiting(t)).toEqual([]);
    expectNoFailure();
  });

  it('a refusal the handler wrapped is one too; the same text in an error of its own is not', async () => {
    const t = await newTenant();
    const job = define(async (ctx) => {
      try {
        await ctx.commit(effect(ctx));
      } catch (error) {
        throw new Error('not saved', { cause: new Error('no change', { cause: error }) });
      }
    });
    const ref = await eventFor(t, job.name);
    await setState('main', t, 'read_only');
    await send(t, job.name, ref);
    expect(await runNext(t)).toBe('again');
    await setState('main', t, 'active');
    expect(await runNext(t)).toBe('done');
    expect(await effects(t)).toBe(1);
    expectNoFailure();

    const own = define(async () => {
      throw Object.assign(new Error('TENANT_MOVING'), { code: 'TENANT_MOVING' });
    });
    await send(t, own.name, await eventFor(t, own.name));
    expect(await runNext(t)).toBe('failed');
    expect(reported).toHaveBeenCalledTimes(1);
  });

  it('the settling job goes back to its queue with its ids, beside another one that waits', async () => {
    const t = await newTenant();
    const topic = `${jobName()}.made`;
    const refs = [
      await topicEvent(t, topic),
      await topicEvent(t, topic),
      await topicEvent(t, topic),
    ];
    const settle = (ids: string[]) => ({ ...dataOf(t, SETTLE_JOB, null), refs: ids });
    await setState('main', t, 'read_only');
    await main.queue.send('bulk', settle(refs.slice(0, 2)));
    expect(await runNext(t, 'main', 'bulk')).toBe('again');
    expect(await waiting(t)).toMatchObject([
      { name: 'bulk', data: { n: 1, refs: refs.slice(0, 2) } },
    ]);

    // The next pass of the dispatcher made another one, whose next key the first one holds.
    await main.queue.send('bulk', settle(refs.slice(2)));
    const second = (await main.queue.fetch('bulk', { tenantIds: [t.tenantId] }))[0] as QueueJob;
    expect(await runJob(second, { queue: main.queue, role: 'client' })).toBe('again');
    expect((await waiting(t)).map((w) => w.data.refs)).toEqual([refs.slice(0, 2), refs.slice(2)]);

    for (let i = 0; i < 12; i++) expect(await runNext(t, 'main', 'bulk')).toBe('again');
    await setState('main', t, 'active');
    expect(await runNext(t, 'main', 'bulk')).toBe('done');
    expect(await runNext(t, 'main', 'bulk')).toBe('done');
    for (const ref of refs) expect((await eventIn('main', t, ref))?.closed).toBe(true);
    expect(await waiting(t)).toEqual([]);
    expectNoFailure();
  });

  it('a tenant whose places are all taken waits the same way, and is not taken for a move', async () => {
    const t = await newTenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set limits = '{"db.concurrent": 1, "limits.enforce": 1}'
          where tenant_id = $1::uuid`,
        [t.tenantId],
      ),
    );
    let calls = 0;
    const job = define(async (ctx) => {
      calls++;
      await ctx.commit(effect(ctx));
    });
    const ref = await eventFor(t, job.name);
    const other = await topicEvent(t, `${jobName()}.made`);
    let release = () => {};
    let holds = () => {};
    const held = new Promise<void>((resolve) => {
      holds = resolve;
    });
    const reading = getTenantDb(t.tenantId).read(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
          holds();
        }),
    );
    await held;
    setTenantWorkWaitMs(20);
    await send(t, job.name, ref);
    for (let n = 1; n <= 12; n++) {
      expect(await runNext(t)).toBe('again');
      const [next] = await waiting(t);
      expect(next?.data).toEqual(dataOf(t, job.name, ref, n));
      expect(next?.seconds).toBeLessThanOrEqual(1);
    }
    await main.queue.send('pdf', { ...dataOf(t, SETTLE_JOB, null), refs: [other] });
    expect(await runNext(t, 'main', 'pdf')).toBe('again');
    expect(linesOf('job.waits')).toEqual([]);

    release();
    await reading;
    expect(await runNext(t)).toBe('done');
    expect(await runNext(t, 'main', 'pdf')).toBe('done');
    expect([calls, await effects(t)]).toEqual([1, 1]);
    expect((await eventIn('main', t, other))?.closed).toBe(true);
    expect(seam.asked).toEqual([]);
    expectNoFailure();
  });
});

describe('a closed tenant', () => {
  const closed = async () => {
    const t = await newTenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
        [t.tenantId],
      ),
    );
    return t;
  };
  /** A deletion of the tenant that stands where its cursor says; null takes it away. */
  const deletion = (t: MultiTenant, state: string, cursor: Json) =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.tenant_operations where tenant_id = $1::uuid', [
        t.tenantId,
      ]);
      if (cursor === null) return;
      await c.query(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ($1::uuid, $2::uuid, 'delete', $3, $4::text::jsonb)`,
        [newId(), t.tenantId, state, JSON.stringify(cursor)],
      );
    });
  const settle = (t: MultiTenant, ref: string) => ({
    ...dataOf(t, SETTLE_JOB, null),
    refs: [ref],
  });

  it('settles its events after the window of its move, and stops once its deletion removes rows', async () => {
    const t = await closed();
    const ref = await topicEvent(t, `${jobName()}.made`);
    await setState('main', t, 'read_only');
    await main.queue.send('bulk', settle(t, ref));
    // In a window, also beside a deletion that waits for the end of the move.
    for (let i = 0; i < 3; i++) expect(await runNext(t, 'main', 'bulk')).toBe('again');
    await deletion(t, 'queued', { phase: 'objects' });
    expect(await runNext(t, 'main', 'bulk')).toBe('again');
    // The same mark on the database, and no end of it: the deletion is past its line.
    for (const state of ['running', 'failed']) {
      await main.queue.send('bulk', settle(t, ref));
      await deletion(t, state, { phase: 'purge' });
      while ((await waiting(t)).length > 0) {
        expect(await runNext(t, 'main', 'bulk')).toBe('skipped');
      }
    }
    expect((await eventIn('main', t, ref))?.closed).toBe(false);
    await deletion(t, '', null);
    expectNoFailure();
  });

  it('runs its settling job after the window, there or in the new database, and no other', async () => {
    const [here, moved] = [await closed(), await closed()];
    const settling = defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      account: 'settles',
      handler: async (ctx) => {
        await ctx.commit(effect(ctx));
      },
    });
    const other = define(async (ctx) => {
      await ctx.commit(effect(ctx));
    });
    const refs = [
      await eventFor(here, settling.name),
      await eventFor(moved, settling.name),
    ] as const;
    for (const [t, ref] of [
      [here, refs[0]],
      [moved, refs[1]],
    ] as const) {
      await setState('main', t, 'read_only');
      await send(t, settling.name, ref);
      for (let i = 0; i < 3; i++) expect(await runNext(t)).toBe('again');
      expect(await effects(t)).toBe(0);
    }
    await setState('main', here, 'active');
    expect(await runNext(here)).toBe('done');
    expect(await effects(here)).toBe(1);
    await send(here, other.name, await eventFor(here, other.name));
    expect(await runNext(here)).toBe('skipped');

    await switchToB(moved, refs[1]);
    expect(await runNext(moved)).toBe('skipped');
    await dispatchOnce(b.queue, { tenantIds: [moved.tenantId], workerIds: [] });
    expect(await runNext(moved, 'b')).toBe('done');
    expect([await effects(moved, 'main'), await effects(moved, 'b')]).toEqual([0, 1]);
    expectNoFailure();
  });
});

describe('a refused job does not repeat its outside calls', () => {
  it('calls out at the first refusal, not while the tenant is remembered, and once afterwards', async () => {
    const [t, neighbour] = [await newTenant(), await newTenant()];
    const called: string[] = [];
    const job = define(async (ctx) => {
      called.push(ctx.tenantId);
      await ctx.commit(effect(ctx));
    });
    const ref = await eventFor(t, job.name);
    await setState('main', t, 'read_only');
    await send(t, job.name, ref);

    const start = Date.now();
    let passed = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => start + passed);
    // Each refusal starts the minute again: 100 seconds after the first one nothing is called.
    for (const at of [0, 30_000, 59_000, 100_000]) {
      passed = at;
      expect(await runNext(t)).toBe('again');
    }
    expect(called).toEqual([t.tenantId]);
    expect(seam.asked).toEqual([t.tenantId, t.tenantId, t.tenantId]);
    // One line a minute: at 0 and at 100 seconds.
    expect(linesOf('job.waits')).toHaveLength(2);

    // The other tenant of the process is neither asked nor delayed.
    await send(neighbour, job.name, await eventFor(neighbour, job.name));
    expect(await runNext(neighbour)).toBe('done');
    expect(called).toEqual([t.tenantId, neighbour.tenantId]);
    expect(seam.asked).not.toContain(neighbour.tenantId);
    expect(linesOf('job.waits')).toHaveLength(2);

    await setState('main', t, 'active');
    expect(await runNext(t)).toBe('done');
    expect(called).toEqual([t.tenantId, neighbour.tenantId, t.tenantId]);
    expect([await effects(t), await effects(neighbour)]).toEqual([1, 1]);
    // The question left nothing, and is not asked again once it was answered.
    expect(await countIn('main', t, 'job.ask_writable')).toBe(0);
    await send(t, job.name, await eventFor(t, job.name));
    expect(await runNext(t)).toBe('done');
    expect(seam.asked).toHaveLength(4);
    expectNoFailure();
  });

  it('a job that only reads runs in the window', async () => {
    const t = await newTenant();
    const read: string[] = [];
    const job = define(async (ctx) => {
      const [row] = await ctx.db.read((tx) =>
        tx.query<{ name: string }>('select current_database()::text as name'),
      );
      read.push(String(row?.name));
    });
    await setState('main', t, 'read_only');
    await send(t, job.name, null);
    expect(await runNext(t)).toBe('done');
    expect(read).toEqual(['erp_multi_a']);
    expect(await waiting(t)).toEqual([]);
    expect(linesOf('job.waits')).toEqual([]);
    expectNoFailure();
  });
});

describe('after the switch', () => {
  const pass = (t: MultiTenant, id: DatabaseId) =>
    drainOnce({
      budgetMs: 20_000,
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      build: drainBuild,
      schema: queueOf(id).schema,
      databaseIds: [id],
      tenantIds: [t.tenantId],
      workerIds: [],
    });

  it.each(['main', 'b'] as const)(
    'an event that waits on both queues runs once, on the target (%s first)',
    async (first) => {
      const t = await newTenant();
      const databases: string[] = [];
      const job = define(async (ctx) => {
        await ctx.commit({
          ...effect(ctx),
          apply: async (tx) => {
            const [row] = await tx.query<{ name: string }>(
              'select current_database()::text as name',
            );
            databases.push(String(row?.name));
            return '';
          },
        });
      });
      const tenantIds = [t.tenantId];
      const ref = await eventFor(t, job.name);
      await dispatchOnce(main.queue, { tenantIds, workerIds: [] });
      await switchToB(t, ref);
      await dispatchOnce(b.queue, { tenantIds, workerIds: [] });

      const outcomes: Record<string, RunOutcome> = {};
      for (const id of first === 'main' ? (['main', 'b'] as const) : (['b', 'main'] as const)) {
        for (;;) {
          const fetched = await nextJob(t, id);
          if (!fetched) break;
          const outcome = await runJob(fetched, { queue: queueOf(id).queue, role: 'client' });
          if ((fetched.data as QueueJobData).job === job.name) outcomes[id] = outcome;
        }
      }
      expect(outcomes).toEqual({ main: 'skipped', b: 'done' });
      expect(databases).toEqual(['erp_multi_b']);
      expect([await effects(t, 'main'), await effects(t, 'b')]).toEqual([0, 1]);
      expect((await eventIn('b', t, ref))?.closed).toBe(true);
      expect([await waiting(t, 'main'), await waiting(t, 'b')]).toEqual([[], []]);
      expectNoFailure();
    },
  );

  it('a job without an event on the old queue runs, on the new database', async () => {
    const t = await newTenant();
    const job = define(async (ctx) => {
      await ctx.commit(effect(ctx));
    });
    await setState('main', t, 'read_only');
    await send(t, job.name, null);
    expect(await runNext(t)).toBe('again');
    await switchToB(t);
    expect(await runNext(t)).toBe('done');
    expect([await effects(t, 'main'), await effects(t, 'b')]).toEqual([0, 1]);
    expectNoFailure();
  });

  // `consumeDead` ends the event of a job that expired without a runner and calls its `failed`: not
  // from the old queue, whose event the new one still runs.
  it('an event whose job expired on the old queue is ended there only while the tenant is there', async () => {
    const [gone, here] = [await newTenant(), await newTenant()];
    const tenantIds = [gone.tenantId, here.tenantId];
    const ended: unknown[] = [];
    const name = jobName();
    defineJob({
      name,
      queue: 'interactive',
      feature: 'core',
      handler: async (ctx) => {
        await ctx.commit(effect(ctx));
      },
      failed: async (ctx) => {
        ended.push([ctx.tenantId, ctx.event?.id, ctx.code]);
      },
    });
    const refs = [await eventFor(gone, name), await eventFor(here, name)] as const;
    await dispatchOnce(main.queue, { tenantIds, workerIds: [] });
    for (const t of [gone, here]) {
      const fetched = await nextJob(t);
      expect(fetched?.data).toMatchObject({ job: name });
      // Nobody answers, and its time is over.
      await withConn('migrator', targetOf('main'), (c) =>
        c.query(
          `update ${main.schema}.job set started_on = now() - interval '1 day' where id = $1::uuid`,
          [fetched?.id],
        ),
      );
    }
    await switchToB(gone, refs[0]);
    await main.queue.supervise();
    expect(await consumeDead(main.queue, { role: 'client', tenantIds })).toBe(2);
    await withConn('dispatch', targetOf('main'), (c) =>
      c.query('delete from jobs.failures where outbox_id = any($1::uuid[])', [refs]),
    );
    expect(ended).toEqual([[here.tenantId, refs[1], 'expired']]);
    expect(await eventIn('main', here, refs[1])).toMatchObject({ attempts: 10 });
    expect(await eventIn('b', gone, refs[0])).toMatchObject({ closed: false, attempts: 0 });
    await dispatchOnce(b.queue, { tenantIds, workerIds: [] });
    expect(await runNext(gone, 'b')).toBe('done');
    expect(await effects(gone, 'b')).toBe(1);
  });

  it('the drain pass does the same', async () => {
    const t = await newTenant();
    const seen: (string | null)[] = [];
    const handler = async (ctx: JobContext) => {
      await ctx.commit(effect(ctx));
      seen.push(ctx.event?.id ?? null);
    };
    const [job, plain] = [define(handler), define(handler)];
    const ref = await eventFor(t, job.name);
    await send(t, plain.name, null);
    await setState('main', t, 'read_only');
    expect(await pass(t, 'main')).toMatchObject({ ran: true, failed: 0 });
    expect(seen).toEqual([]);
    expect((await waiting(t)).map((w) => w.data.job)).toEqual(
      expect.arrayContaining([job.name, plain.name]),
    );

    await switchToB(t, ref);
    await withConn('migrator', 'tenant', (c) =>
      c.query(`update ${main.schema}.job set start_after = now() where data ->> 'tenantId' = $1`, [
        t.tenantId,
      ]),
    );
    expect(await pass(t, 'main')).toMatchObject({ ran: true, failed: 0 });
    expect(seen).toEqual([null]);
    expect(await pass(t, 'b')).toMatchObject({ ran: true, failed: 0 });
    expect(seen).toEqual([null, ref]);
    expect([await effects(t, 'main'), await effects(t, 'b')]).toEqual([0, 2]);
    expect((await eventIn('b', t, ref))?.closed).toBe(true);
    expect(await waiting(t, 'main')).toEqual([]);
    expectNoFailure();
  });
});

describe('a scheduled job without a loop', () => {
  // What a window of five minutes leaves of a schedule of one minute, as the mail poll: the key of a
  // job that waits holds its number, so no start meets an earlier one. The repeated runs find
  // nothing new (packages/server/test/inbox/email/poll.test.ts runs them at once).
  it('leaves one waiting run for each interval of the window, and each runs once', async () => {
    const t = await newTenant();
    const job = define(async (ctx) => {
      await ctx.commit(effect(ctx));
    });
    await setState('main', t, 'read_only');
    for (let minute = 0; minute < 5; minute++) {
      expect(await send(t, job.name, null)).not.toBeNull();
      // Every waiting job comes twice a minute.
      for (let half = 0; half < 2; half++) {
        for (let left = (await waiting(t)).length; left > 0; left--) {
          expect(await runNext(t)).toBe('again');
        }
      }
    }
    expect(await waiting(t)).toHaveLength(5);
    await setState('main', t, 'active');
    for (let i = 0; i < 5; i++) expect(await runNext(t)).toBe('done');
    expect(await waiting(t)).toEqual([]);
    expect(await effects(t)).toBe(5);
    expectNoFailure();
  });
});

describe('a job without an end', () => {
  const loops = (runs: string[]) =>
    define(async (ctx) => {
      await ctx.commit(effect(ctx));
      runs.push(ctx.tenantId);
      return { again: { loop: true } };
    });

  it.each([1, 2, 3])(
    'goes on after the window, and one loop is left beside a second start refused %i times',
    async (refusals) => {
      const t = await newTenant();
      const runs: string[] = [];
      const job = loops(runs);
      await send(t, job.name, null);
      expect(await runNext(t)).toBe('again');
      expect(await runNext(t)).toBe('again');
      expect((await waiting(t)).map((w) => w.data.n)).toEqual([2]);

      await setState('main', t, 'read_only');
      for (let i = 0; i < 3; i++) expect(await runNext(t)).toBe('again');
      expect((await waiting(t)).map((w) => w.data.n)).toEqual([5]);
      // The schedule starts the job again: a second loop, with keys of its own.
      await send(t, job.name, null);
      for (let i = 0; i < refusals; i++) {
        for (const w of await waiting(t)) {
          expect(w.data.job).toBe(job.name);
          expect(await runNext(t)).toBe('again');
        }
      }
      expect(await waiting(t)).toHaveLength(2);
      expect(runs).toHaveLength(2);

      await setState('main', t, 'active');
      for (let i = 0; i < 6; i++) expect(await runNext(t)).toBe('again');
      expect(runs).toHaveLength(8);
      const left = await waiting(t);
      expect(left).toHaveLength(1);
      expect([1, 2]).toContain(left[0]?.data.n);
      expectNoFailure();
    },
  );

  it('ends on the old queue after the switch when a schedule starts it on the new one', async () => {
    const t = await newTenant();
    const runs: string[] = [];
    const [scheduled, alone] = [loops(runs), loops(runs)];
    defineSchedule({ name: scheduled.name, job: scheduled, everySeconds: 60 });
    await setState('main', t, 'read_only');
    for (const job of [scheduled, alone]) {
      await send(t, job.name, null);
      expect(await runNext(t)).toBe('again');
    }
    await switchToB(t);
    expect([await runNext(t), await runNext(t)].sort()).toEqual(['again', 'done']);
    expect(runs).toHaveLength(2);
    expect(await effects(t, 'b')).toBe(2);
    // Nothing else would start the other one again.
    expect((await waiting(t)).map((w) => w.data.job)).toEqual([alone.name]);
    expectNoFailure();
  });
});
