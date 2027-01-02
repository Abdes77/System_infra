// Staff jobs by the reach of the tenant's database (T12HS03, `tenantRole: 'reach'`): in a database in
// state B a job opens its tenant as `erp_ops` and the platform as `erp_admin`, its final failure too;
// where the process does not reach the database, a worker and a drain pass take nothing, use no attempt
// and write no heartbeat, and a host that reaches it takes the job; one that stops being reached
// between the fetch and the opening is queued again. The rebuild of both topic sets works in a process
// without an address of `erp_client`.
//
// The file has a database of its own in state B (`scratchInState`); a "host" is the environment the
// process has at that moment. A database that is off is asked anew each time, so none keeps an answer.
import {
  AUDIT_LOG_SOURCE,
  authDb,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  setDbRole,
  withTickReach,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue, type Queue, type QueueJob } from '@erp/db/queue';
import { type ScratchInState, scratchInState } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReach } from '../../db/src/reach.ts';
import { endTenantPools } from '../../db/src/tenant-db.ts';
import {
  adminOnly,
  dispatchUrl,
  type Env,
  on,
  only,
  processEnv,
  tenantIn,
  tenantUrl,
} from '../../db/test/ops-role/support.ts';
import {
  consumeDead,
  type DrainOptions,
  defineJob,
  dispatchOnce,
  drainOnce,
  enqueueJob,
  type JobDef,
  rebuildPointers,
  runJob,
  startWorker,
  type WorkerHandle,
} from '../src/index.ts';

const HOOK_MS = 120_000;
const WHO = 'select current_user::text as name';
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let db: ScratchInState;
let env: Env = {};
let tenantId = '';
let queue: Queue;
/** What each run of the job `sees` saw: the tenant's role, by `ctx.db` and by a handle of its own. */
const seen: string[][] = [];
/** What the `failed` hook of the job `fails` and of `sees` saw, with the code it was given. */
const hooked: string[][] = [];
let sees: JobDef;
let fails: JobDef;
let workers: WorkerHandle[] = [];

/**
 * The environment of a staff process: the addresses of `erp_admin` and the dispatcher, none of
 * `erp_client`, and those of `erp_ops` on the host that reaches the database.
 */
const host = (reaches: boolean): void =>
  processEnv({
    ...adminOnly(env),
    ...only(env, 'DISPATCH'),
    ...(reaches ? only(env, 'OPS') : {}),
  });

/** Rows as the owner sees them inside the tenant of the file. */
const owned = (text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
  on(tenantUrl(env), (sql) =>
    sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return [...(await tx.unsafe(text, params as never[]))];
    }),
  );

/** The attempts of an event, and whether it is closed. */
async function eventOf(ref: string): Promise<{ attempts: number; closed: boolean }> {
  const [row] = await owned(
    `select attempts, processed_at is not null as closed from tenant.outbox where id = $1::uuid
     union all
     select attempts, processed_at is not null from tenant.outbox_v2 where id = $1::uuid`,
    [ref],
  );
  return { attempts: Number(row?.attempts), closed: row?.closed === true };
}

/** The staff jobs in the queue's table, the finished ones apart. */
const queued = (): Promise<Record<string, unknown>[]> =>
  owned(
    `select data->>'ref' as ref, state::text, retry_count, (data->>'n')::int as n,
            extract(epoch from start_after - created_on)::int as wait
       from pgboss.job where name = 'staff' and state in ('created', 'retry', 'active', 'failed')
      order by created_on`,
  );

const beats = (): Promise<Record<string, unknown>[]> =>
  owned('select id::text, kind, seen_at from jobs.workers order by seen_at');

/** Queues a job of the tenant from inside the scope, as erp_ops; resolves to its event. */
const enqueue = (job: JobDef): Promise<string> =>
  withTickReach(() =>
    commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: 'reachtest.queue',
      object: { kind: 'test', id: tenantId },
      authorize: async () => {},
      validate: async () => {},
      async apply(tx) {
        expect((await tx.query(WHO))[0]?.name).toBe('erp_ops');
        return enqueueJob(tx, job, { mark: 1 });
      },
      audit: () => ({}),
      // A change names an event; nobody subscribes to this one.
      events: () => [{ topic: 'reachtest.queued', payload: {} }],
    }),
  );

/** As `enqueue`, and hands the job to the queue. */
async function send(job: JobDef): Promise<string> {
  host(true);
  const ref = await enqueue(job);
  await dispatchOnce(queue);
  return ref;
}

const drain = (options: Partial<DrainOptions> = {}) =>
  drainOnce({
    budgetMs: 10_000,
    role: 'admin',
    tenantRole: 'reach',
    kind: 'staff',
    queues: ['staff'],
    dispatch: false,
    databaseIds: ['main'],
    // The workers of the cases before this one count for no pass.
    workerIds: [],
    ...options,
  });

async function work(): Promise<WorkerHandle> {
  const worker = await startWorker({
    role: 'admin',
    tenantRole: 'reach',
    kind: 'staff',
    queues: ['staff'],
    dispatch: false,
    databaseIds: ['main'],
    offMs: 200,
    stopGraceMs: 1_000,
  });
  workers.push(worker);
  return worker;
}

async function until(what: string, holds: () => boolean | Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (!(await holds())) {
    if (Date.now() > end) throw new Error(`waited too long for: ${what}`);
    await sleep(100);
  }
}

/** Takes from erp_ops what every opening needs; `give` returns it. */
const take = () => owned('revoke usage on schema tenant, hosting from erp_ops');
const give = () => owned('grant usage on schema tenant, hosting to erp_ops');

beforeAll(async () => {
  db = await scratchInState('B');
  env = db.env;
  setDbRole('admin');
  tenantId = await on(tenantUrl(env), tenantIn);
  host(true);
  queue = await openQueue();
  await queue.ensureQueues();
  // Staff jobs of the test only (staff code defines the real ones in packages/server-admin).
  const names = ['sees', 'fails'].map((what) => `staff.reachtest.${what}`);
  const failed: JobDef['failed'] = async (ctx) => {
    const own = await getTenantDb(ctx.tenantId).read((tx) => tx.query(WHO));
    const [row] = await ctx.db.read((tx) => tx.query(WHO));
    hooked.push([ctx.code, String(row?.name), String(own[0]?.name)]);
  };
  sees = defineJob({
    name: names[0] ?? '',
    queue: 'staff',
    feature: 'admin.core',
    async handler(ctx) {
      const name = async (of: typeof ctx.db) =>
        String((await of.read((tx) => tx.query(WHO)))[0]?.name);
      const platform = String((await authDb().query(WHO))[0]?.name);
      seen.push([await name(ctx.db), await name(getTenantDb(ctx.tenantId)), platform]);
    },
    failed,
  });
  fails = defineJob({
    name: names[1] ?? '',
    queue: 'staff',
    feature: 'admin.core',
    async handler() {
      throw new Error('it fails');
    },
    failed,
  });
}, HOOK_MS);

beforeEach(async () => {
  seen.length = 0;
  hooked.length = 0;
  forgetReach('main');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await owned('delete from jobs.workers');
  await owned('delete from pgboss.job');
});

afterEach(async () => {
  await Promise.all(workers.map((worker) => worker.stop()));
  workers = [];
  vi.restoreAllMocks();
});

afterAll(async () => {
  await queue?.close();
  await endTenantPools();
  vi.unstubAllEnvs();
  setDbRole('client');
  await db?.drop();
}, HOOK_MS);

describe('a database that is not reached', () => {
  it('keeps its jobs from a drain pass, without an attempt or a heartbeat; a host that reaches it takes them', async () => {
    const ref = await send(sees);
    host(false);
    expect(await drain()).toMatchObject({ ran: false, jobs: 0, failed: 0, unreached: ['main'] });
    expect(await queued()).toMatchObject([{ ref, state: 'created', retry_count: 0, n: 0 }]);
    expect(await beats()).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
    expect(await eventOf(ref)).toEqual({ attempts: 0, closed: false });

    host(true);
    const result = await drain();
    expect(result).toMatchObject({ ran: true, jobs: 1, failed: 0 });
    expect(result).not.toHaveProperty('unreached');
    expect(seen).toEqual([['erp_ops', 'erp_ops', 'erp_admin']]);
    expect(await eventOf(ref)).toMatchObject({ closed: true });
    expect(await beats()).toMatchObject([{ kind: 'drain' }]);
  });

  it('keeps its jobs from a worker as well, whose lane asks again until it is reached', async () => {
    const ref = await send(sees);
    host(false);
    const first = await work();
    await sleep(1_000); // it asks every 200 ms
    expect(await queued()).toMatchObject([{ ref, state: 'created', retry_count: 0, n: 0 }]);
    expect(await beats()).toEqual([]);
    const lines = vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));
    expect(lines.filter((l) => l.startsWith('worker.database_off '))).toHaveLength(1);
    await first.stop();
    expect(await beats()).toEqual([]);

    // A second host, which has the address of erp_ops.
    host(true);
    const second = await work();
    await until('the job to run', () => seen.length === 1);
    expect(seen).toEqual([['erp_ops', 'erp_ops', 'erp_admin']]);
    expect(await beats()).toMatchObject([{ id: second.id, kind: 'staff' }]);
  });

  it('is taken up by the same worker once it is reached again', async () => {
    const ref = await send(sees);
    host(false);
    await work();
    expect(await beats()).toEqual([]);
    host(true);
    await until('the job to run', () => seen.length === 1);
    await until('the event to close', async () => (await eventOf(ref)).closed);
  });

  it('ends an open lane before its next heartbeat, and opens a new one when it is back', async () => {
    host(true);
    await work();
    const [before] = await beats();
    expect(before).toMatchObject({ kind: 'staff' });
    await take();
    try {
      // What the first refused job of the lane does.
      forgetReach('main');
      const off = () =>
        vi.mocked(console.warn).mock.calls.some((c) => String(c[0]).includes('database_off'));
      await until('the lane to find it', off);
      const [last] = await beats();
      const ref = await send(sees).catch(() => null);
      expect(ref).toBeNull(); // nothing of the tenant is reached now
      await sleep(1_000);
      expect(await beats()).toEqual([last]);
    } finally {
      await give();
    }
    await send(sees);
    await until('the job to run', () => seen.length === 1);
  }, 60_000);

  it('between the fetch and the opening: the job is queued again, no attempt used', async () => {
    const ref = await send(sees);
    const [job] = await queue.fetch('staff', { batchSize: 1 });
    expect(job).toBeDefined();
    await take();
    try {
      const options = { queue, role: 'admin', tenantRole: 'reach' } as const;
      expect(await runJob(job as QueueJob, options)).toBe('again');
      expect(seen).toEqual([]);
      const [next, ...more] = await queued();
      expect(more).toEqual([]);
      expect(next).toMatchObject({ ref, state: 'created', retry_count: 0, n: 1 });
      expect(Number(next?.wait)).toBeGreaterThan(20);
      expect(await eventOf(ref)).toEqual({ attempts: 0, closed: false });
      // The pass that follows takes nothing more.
      expect(await drain()).toMatchObject({ ran: false, jobs: 0, unreached: ['main'] });
    } finally {
      await give();
    }
    await owned(`update pgboss.job set start_after = now() where state = 'created'`);
    expect(await drain()).toMatchObject({ jobs: 1, failed: 0 });
    expect(seen).toHaveLength(1);
  });
});

describe('the final failure of a staff job', () => {
  it('marks the event as erp_ops, on the last attempt', async () => {
    const ref = await send(fails);
    await owned(`update pgboss.job set retry_limit = 0`);
    expect(await drain()).toMatchObject({ jobs: 1, failed: 1 });
    expect(hooked).toEqual([['error', 'erp_ops', 'erp_ops']]);
    // erp_admin holds nothing on the outbox of this database: only erp_ops can have written it.
    expect((await eventOf(ref)).attempts).toBeGreaterThanOrEqual(10);
  });

  it('is marked by the consumer of dead when no runner was there, and left while the database is off', async () => {
    const ref = await send(sees);
    await owned(`update pgboss.job set retry_limit = 0`);
    expect(await queue.fetch('staff', { batchSize: 1 })).toHaveLength(1);
    await owned(
      `update pgboss.job set started_on = now() - interval '1 hour' where state = 'active'`,
    );
    await queue.supervise({ tenantIds: [tenantId] });
    expect(await owned(`select name from pgboss.job where name = 'dead'`)).toHaveLength(1);
    host(false);
    expect(await consumeDead(queue, { role: 'admin', tenantRole: 'reach' })).toBe(0);
    expect(await eventOf(ref)).toEqual({ attempts: 0, closed: false });
    expect(hooked).toEqual([]);
    host(true);
    expect(await consumeDead(queue, { role: 'admin', tenantRole: 'reach' })).toBe(1);
    // The job's own "failed for good" (failed.ts) opens the tenant the same way.
    expect(hooked).toEqual([['expired', 'erp_ops', 'erp_ops']]);
    expect((await eventOf(ref)).attempts).toBeGreaterThanOrEqual(10);
  });
});

describe('rebuildPointers by reach', () => {
  it('writes the pointers of both topic sets in a process without an address of erp_client', async () => {
    host(true);
    expect(
      Object.keys(process.env).filter((k) => k.startsWith('CLIENT_') && process.env[k]),
    ).toEqual([]);
    const tick = defineJob({
      name: 'reachtest.tenant',
      queue: 'bulk',
      feature: 'core',
      handler: async () => {},
    });
    const refs = { staff: await enqueue(sees), tenant: await enqueue(tick) };
    // The queue was lost: no pointer is left. Only the dispatcher sees them.
    const dispatcher = dispatchUrl(env);
    await on(dispatcher, (sql) => sql.unsafe('delete from jobs.due'));
    const pointed = async () =>
      new Set(
        (
          await on(dispatcher, (sql) => sql.unsafe('select outbox_id::text as id from jobs.due'))
        ).map((row) => row.id),
      );
    const base = { tenantId, role: 'admin', tenantRole: 'reach' } as const;
    expect(await rebuildPointers({ ...base, topics: 'tenant' })).toMatchObject({ tenants: 1 });
    const first = await pointed();
    expect([first.has(refs.tenant), first.has(refs.staff)]).toEqual([true, false]);
    expect(await rebuildPointers({ ...base, topics: 'staff' })).toMatchObject({ tenants: 1 });
    expect((await pointed()).has(refs.staff)).toBe(true);
    // The audit rows and the events name the role that wrote, not the one the caller asked with.
    const said = await owned(
      `select 'audit' as at, detail->>'role' as role, detail->>'topics' as topics
         from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid and a.action = 'jobs.rebuild'
       union all
       select 'event', payload->>'role', payload->>'topics'
         from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid and o.topic = 'jobs.rebuilt'
       order by 1, 3`,
      [tenantId],
    );
    expect(said).toEqual(
      ['audit', 'event'].flatMap((at) =>
        ['staff', 'tenant'].map((topics) => ({ at, role: 'ops', topics })),
      ),
    );
  });

  it('refuses the staff topics as erp_client before any connection', async () => {
    await expect(rebuildPointers({ tenantId, topics: 'staff' })).rejects.toThrow(TypeError);
  });
});
