// TS6CS03: `Queue.nextWork`, the time until the next work of one tenant database
// (docs/design/part-30.md 2.15, autobuild/SPEC.md Q30.42), as `erp_dispatch` on a scratch queue.
// `jobs.due` and `jobs.schedules` are shared by parallel test files: the pointers and the schedule
// rows here have tenants and names of their own, and every call names them.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type NextWorkOptions,
  openQueue,
  type Queue,
  type QueueJobData,
  type QueueName,
  WORK_QUEUES,
} from '../src/queue.ts';
import { type ScratchQueue, scratchQueue, withConn } from '../src/testing.ts';

const MINUTE = 60_000;
const ALL: readonly QueueName[] = [...WORK_QUEUES, 'dead'];
const suffix = randomUUID().slice(0, 8);
const tenant = randomUUID();
const other = randomUUID();
const near = `nextwork.${suffix}.near`;
const far = `nextwork.${suffix}.far`;

let scratch: ScratchQueue;
let queue: Queue;

const dispatch = (text: string, values: unknown[]) =>
  withConn('dispatch', 'tenant', (c) => c.query(text, values));

/** The answer for everything this file makes, unless `over` names less. */
const next = (over: Partial<NextWorkOptions> = {}) =>
  queue.nextWork({ queues: ALL, schedules: [near, far], tenantIds: [tenant], ...over });

/** `ms` from now, less the few seconds a slow machine may take in between. */
function expectIn(actual: number | null, ms: number): void {
  expect(actual).not.toBeNull();
  expect(actual as number).toBeLessThanOrEqual(ms);
  expect(actual as number).toBeGreaterThan(ms - 30_000);
}

const pointer = (tenantId: string, inSeconds: number) =>
  dispatch(
    `insert into jobs.due (tenant_id, outbox_id, topic, run_at)
     values ($1::uuid, $2::uuid, 'test.nextwork', now() + make_interval(secs => $3::float8))`,
    [tenantId, randomUUID(), inSeconds],
  );

const schedule = (name: string, inSeconds: number) =>
  dispatch(
    `insert into jobs.schedules (name, job, every_seconds, next_run_at)
     values ($1, 'test.nextwork', 3600, now() + make_interval(secs => $2::float8))`,
    [name, inSeconds],
  );

const data = (): QueueJobData => ({
  v: 1,
  job: 'test.nextwork',
  tenantId: tenant,
  ref: randomUUID(),
  n: 0,
});
const inMinutes = (n: number) => new Date(Date.now() + n * MINUTE);

async function clean(): Promise<void> {
  await dispatch('delete from jobs.due where tenant_id = any($1::uuid[])', [[tenant, other]]);
  await dispatch('delete from jobs.schedules where name = any($1::text[])', [[near, far]]);
  if (scratch) await dispatch(`delete from ${scratch.schema}.job`, []);
}

describe('nextWork', () => {
  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 600, retryLimit: 1 });
    queue = scratch.queue;
  }, 30_000);
  afterEach(clean);
  afterAll(async () => {
    await clean();
    await scratch?.drop();
  }, 30_000);

  it('next-empty: queues, tenants and schedules with nothing to do give null', async () => {
    expect(await next()).toBeNull();
    expect(await next({ queues: [], schedules: [], tenantIds: [] })).toBeNull();
    // Work that is over is no work.
    const id = await queue.send('interactive', data());
    await queue.fetch('interactive');
    expect(await queue.complete('interactive', id as string)).toBe(true);
    expect(await next()).toBeNull();
  });

  it('next-pointer: the earliest run_at of the named tenants, at most 0 when it is due, and a claimed one when it comes back', async () => {
    await pointer(tenant, 40 * 60);
    await pointer(tenant, 20 * 60);
    await pointer(other, 5 * 60);
    expectIn(await next(), 20 * MINUTE);
    expectIn(await next({ tenantIds: [tenant, other] }), 5 * MINUTE);
    // Without `tenantIds` everybody's count.
    const everybody = await queue.nextWork({ queues: [], schedules: [] });
    expect(everybody as number).toBeLessThanOrEqual(5 * MINUTE);

    await pointer(tenant, -60);
    const due = await next();
    expect(due as number).toBeLessThanOrEqual(-59_000);
    // Claimed and not deleted (its dispatcher died): back 60 s later, never lost.
    expect(await queue.claimDue(500, { tenantIds: [tenant] })).toHaveLength(1);
    expectIn(await next(), MINUTE);
  });

  it('next-infinite: a pointer that is never due is no work and hides none; one due since ever is due', async () => {
    const planted = (runAt: string) =>
      dispatch(
        `insert into jobs.due (tenant_id, outbox_id, topic, run_at)
         values ($1::uuid, $2::uuid, 'test.nextwork', $3::text::timestamptz)`,
        [tenant, randomUUID(), runAt],
      );
    await planted('infinity');
    expect(await next()).toBeNull();
    await pointer(tenant, 20 * 60);
    expectIn(await next(), 20 * MINUTE);
    await planted('-infinity');
    expect(await next()).toBeLessThanOrEqual(0);
  });

  it('next-waiting-job: a job sent with startAfter counts at that time, one without is due, and a retry at its own', async () => {
    await queue.send('bulk', data(), { startAfter: inMinutes(30) });
    expectIn(await next(), 30 * MINUTE + 1_000);
    await queue.send('interactive', data());
    expect(await next()).toBeLessThanOrEqual(0);

    const [job] = await queue.fetch('interactive');
    await queue.fail('interactive', job?.id as string, { code: 'test', message: 'again' });
    const [row] = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ state: string; ms: number }>(
        `select state, (extract(epoch from start_after - now()) * 1000)::float8 as ms
           from ${scratch.schema}.job where id = $1::uuid`,
        [job?.id],
      ),
    );
    expect(row?.state).toBe('retry');
    // pg-boss spreads the delay, so the time is the row's own.
    expect(row?.ms).toBeGreaterThan(MINUTE);
    expectIn(await next({ queues: ['interactive'] }), (row?.ms ?? 0) + 1);
  });

  it('next-running-job: a job that runs is 0, whatever else waits', async () => {
    await pointer(tenant, 20 * 60);
    await queue.send('automation', data());
    expect(await queue.fetch('automation')).toHaveLength(1);
    expect(await next()).toBe(0);
    expect(await next({ queues: ['automation'], tenantIds: [] })).toBe(0);
  });

  it('next-schedule: only the named rows count, a due one is at most 0', async () => {
    await schedule(near, 10 * 60);
    await schedule(far, 50 * 60);
    expectIn(await next(), 10 * MINUTE);
    expectIn(await next({ schedules: [far] }), 50 * MINUTE);
    expect(await next({ schedules: [] })).toBeNull();
    expect(await next({ schedules: [`nextwork.${suffix}.unknown`] })).toBeNull();
    await dispatch('update jobs.schedules set next_run_at = now() where name = $1', [far]);
    expect(await next()).toBeLessThanOrEqual(0);
    expectIn(await next({ schedules: [near] }), 10 * MINUTE);
  });

  it('next-own-queues: a job of another queue, dead included, does not count, nor one of another schema', async () => {
    await queue.send('staff', data());
    const others = ALL.filter((name) => name !== 'staff');
    expect(await next({ queues: others })).toBeNull();
    expect(await next({ queues: ['staff'] })).toBeLessThanOrEqual(0);

    // A final failure waits in `dead`: seen by who names that queue, and only there.
    await dispatch(`update ${scratch.schema}.job set retry_limit = 0`, []);
    const [job] = await queue.fetch('staff');
    await queue.fail('staff', job?.id as string, { code: 'test', message: 'over' });
    expect(await next({ queues: WORK_QUEUES })).toBeNull();
    expect(await next({ queues: ['dead'] })).toBeLessThanOrEqual(0);

    const second = await scratchQueue();
    try {
      expect(
        await second.queue.nextWork({ queues: ALL, schedules: [], tenantIds: [tenant] }),
      ).toBeNull();
    } finally {
      await second.drop();
    }
  });

  it('the earliest of the three decides', async () => {
    await pointer(tenant, 30 * 60);
    await queue.send('pdf', data(), { startAfter: inMinutes(20) });
    await schedule(near, 10 * 60);
    expectIn(await next(), 10 * MINUTE);
    expectIn(await next({ schedules: [] }), 20 * MINUTE + 1_000);
    expectIn(await next({ schedules: [], queues: [] }), 30 * MINUTE);
  });

  it('next-scoped: a queue opened for one tenant sees no pointer and no job of another', async () => {
    const own = await openQueue({ schema: scratch.schema, tenantIds: [tenant] });
    try {
      const ask = (over: Partial<NextWorkOptions> = {}) =>
        own.nextWork({ queues: ALL, schedules: [], ...over });
      await pointer(other, -60);
      await queue.send('interactive', { ...data(), tenantId: other });
      expect(await ask()).toBeNull();
      // Naming the other one widens nothing.
      expect(await ask({ tenantIds: [tenant, other] })).toBeNull();
      expect(await next({ tenantIds: [other] })).toBeLessThanOrEqual(0);

      await pointer(tenant, 20 * 60);
      expectIn(await ask(), 20 * MINUTE);
      await queue.send('interactive', data());
      expect(await ask()).toBeLessThanOrEqual(0);
    } finally {
      await own.close({ timeoutMs: 1000 });
    }
  });

  it('refuses a queue it does not know and tenant ids that are not UUIDs', async () => {
    await expect(next({ queues: ['none' as QueueName] })).rejects.toThrow(TypeError);
    await expect(next({ tenantIds: ['x'] })).rejects.toThrow(TypeError);
    await expect(next({ schedules: [1 as unknown as string] })).rejects.toThrow(TypeError);
  });
});
