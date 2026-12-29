// TS10AS16: a pass scoped to tenant A never claims, fetches, locks, runs, retries, moves to dead
// or deletes a job of tenant B. The real worker path on one scratch queue that holds the jobs of
// both tenants: a pointer in `jobs.due`, a ready job, a ready retry, an active job past its expiry
// and a dead-letter copy in `dead`, of each tenant. Driven through every entry point that takes a
// tenant scope: `drainOnce` and `startWorker` with `tenantIds` (dispatch, supervise, fetch, run and
// the dead consumer), `rebuildPointers` for one tenant, and the test harness `runJobsUntilIdle`.
// B's rows (pg-boss's job rows, its pointers, its failures) and a job whose data names no tenant
// are compared before and after; A's jobs show that the pass did its work. A queue opened for A
// claims no pointer of B either, whatever the call names (TS10AS18). `scopeClaimStatement` is held
// against the statements pg-boss itself builds.
import { createRequire } from 'node:module';
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  openQueue,
  type Queue,
  type QueueJobData,
  QueueScopeError,
  scopeClaimStatement,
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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  defineJob,
  drainOnce,
  type JobDef,
  jobEvent,
  rebuildPointers,
  startWorker,
} from '../src/index.ts';
import { closeJobsHarness, runJobsUntilIdle } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** A change whose only event queues `job` with `{ mark }`. */
function queueing(job: JobDef, mark: string): Change<null> {
  return {
    actor: actor(),
    action: 'tenantscope.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(job, { mark })],
  };
}

const markOf = (payload: Json | undefined): string =>
  String((payload as { mark?: unknown } | null | undefined)?.mark ?? '');

describe('a pass scoped to tenant A never touches a job of tenant B (TS10AS16)', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  let scratch: ScratchQueue;
  let queue: Queue;
  let a: TestTenant;
  let b: TestTenant;
  let job: JobDef;
  // tenant id -> the handler runs for it
  const handled = new Map<string, number>();
  // marks whose first run asks to run again in a second
  const againOnce = new Set<string>();
  const workers: string[] = [];

  const runsOf = (tenantId: string) => handled.get(tenantId) ?? 0;

  const dataOf = (tenantId: string): QueueJobData => ({
    v: 1,
    job: job.name,
    tenantId,
    ref: newId(),
    n: 0,
  });

  /** Sends one job of `tenantId` and fetches exactly that job (nothing else is ready then). */
  const sendAndFetch = async (tenantId: string): Promise<string> => {
    const id = await queue.send('interactive', dataOf(tenantId));
    const [fetched] = await queue.fetch('interactive', { batchSize: 1 });
    expect(fetched?.id).toBe(id);
    return id as string;
  };

  /**
   * Plants the same set of waiting jobs for both tenants: a dead-letter copy (failed on its last
   * attempt), an active job past its expiry, B's ready retry, a ready job and a pointer.
   */
  const plant = async (): Promise<void> => {
    for (const t of [a, b]) {
      const id = await sendAndFetch(t.tenantId);
      await queue.fail('interactive', id, { code: 'tenantscope', message: 'first attempt' });
      const [again] = await queue.fetch('interactive', { batchSize: 1 });
      expect(again?.id).toBe(id);
      await queue.fail('interactive', id, { code: 'tenantscope', message: 'last attempt' });
    }
    for (const t of [a, b]) {
      const id = await sendAndFetch(t.tenantId);
      // The run that fetched it died an hour ago.
      await withConn('dispatch', 'tenant', (c) =>
        c.query(
          `update ${scratch.schema}.job set started_on = started_on - interval '1 hour'
            where id = $1::uuid`,
          [id],
        ),
      );
    }
    const retry = await sendAndFetch(b.tenantId);
    await queue.fail('interactive', retry, { code: 'tenantscope', message: 'retried at once' });
    for (const t of [a, b]) {
      await queue.send('interactive', dataOf(t.tenantId));
      await commitChange(getTenantDb(t.tenantId), queueing(job, `pointer:${newId()}`));
    }
  };

  /** A job of `interactive` whose data names no tenant (only raw SQL can make one). */
  const plantNoTenant = async (): Promise<string> => {
    const [row] = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ id: string }>(
        `insert into ${scratch.schema}.job (name, data) values ('interactive', $1::jsonb)
         returning id::text`,
        [JSON.stringify({ v: 1, job: job.name, ref: null, n: 0 })],
      ),
    );
    return row?.id as string;
  };

  /** The queue row of job `id`, as it is now. */
  const rowOf = async (id: string) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query(
        `select state::text, retry_count, started_on, heartbeat_on, completed_on, output
           from ${scratch.schema}.job where id = $1::uuid`,
        [id],
      ),
    );

  /** Everything of `tenantId` the queue and the dispatcher hold, as it is now. */
  const snapshot = async (tenantId: string) =>
    withConn('dispatch', 'tenant', async (c) => ({
      jobs: await c.query(
        `select id::text, name, state::text, retry_count, start_after, started_on, heartbeat_on,
                completed_on, keep_until, output, data
           from ${scratch.schema}.job where data->>'tenantId' = $1 order by id`,
        [tenantId],
      ),
      due: await c.query(
        `select seq::text, outbox_id::text, topic, run_at, tries
           from jobs.due where tenant_id = $1::uuid order by seq`,
        [tenantId],
      ),
      failures: await c.query(
        'select id::text, code from jobs.failures where tenant_id = $1::uuid order by id',
        [tenantId],
      ),
    }));

  /** A's jobs still waiting (created, retry or active) in the scratch queue. */
  const waiting = async (tenantId: string) =>
    Number(
      (
        await withConn('dispatch', 'tenant', (c) =>
          c.query<{ n: number }>(
            `select count(*)::int as n from ${scratch.schema}.job
              where data->>'tenantId' = $1 and state in ('created', 'retry', 'active')`,
            [tenantId],
          ),
        )
      )[0]?.n,
    );

  /** Removes what the previous case left of both tenants: the queue rows, pointers, failures. */
  const clear = async (): Promise<void> => {
    const ids = [a.tenantId, b.tenantId];
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query(
        `delete from ${scratch.schema}.job
          where data->>'tenantId' = any($1::text[]) or not (data ? 'tenantId')`,
        [ids],
      );
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    });
  };

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1, expireInSeconds: 30 });
    queue = scratch.queue;
    const plan = `tenantscopeplan${suffix}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    [a, b] = await Promise.all([
      createTestTenant({ planKey: plan }),
      createTestTenant({ planKey: plan }),
    ]);
    job = defineJob({
      name: `tenantscope.run${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        handled.set(ctx.tenantId, runsOf(ctx.tenantId) + 1);
        const mark = markOf(ctx.event?.payload);
        if (againOnce.delete(mark)) return { again: { afterSeconds: 1 } };
      },
    });
  }, 30_000);

  afterAll(async () => {
    await closeJobsHarness();
    if (a && b) {
      await clear();
      if (workers.length > 0) {
        await withConn('dispatch', 'tenant', (c) =>
          c.query('delete from jobs.workers where id = any($1::uuid[])', [workers]),
        );
      }
      await purgeTenant(a.tenantId);
      await purgeTenant(b.tenantId);
    }
    await scratch?.drop();
  }, 30_000);

  it('drainOnce with tenantIds dispatches, expires, runs and takes the dead jobs of A only', async () => {
    await plant();
    const noTenant = await plantNoTenant();
    const noTenantBefore = await rowOf(noTenant);
    const before = await snapshot(b.tenantId);
    const runsOfB = runsOf(b.tenantId);
    const runsOfA = runsOf(a.tenantId);

    const result = await drainOnce({
      budgetMs: 10_000,
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      now: new Date(Date.now() + 60 * 60 * 1000),
      workerIds: [],
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: [a.tenantId],
      superviseIntervalSeconds: 1,
    });

    expect(await snapshot(b.tenantId)).toEqual(before);
    expect(await rowOf(noTenant)).toEqual(noTenantBefore);
    expect(runsOf(b.tenantId)).toBe(runsOfB);
    // A's pointer, its ready job and its expired job ran; its dead job became a failure.
    expect(result).toMatchObject({ ran: true, dispatched: 1, jobs: 3 });
    expect(runsOf(a.tenantId)).toBe(runsOfA + 1);
    expect(await waiting(a.tenantId)).toBe(0);
    expect((await snapshot(a.tenantId)).failures).toHaveLength(1);
    await clear();
  }, 30_000);

  it('startWorker with tenantIds dispatches, expires, runs and takes the dead jobs of A only', async () => {
    await plant();
    const noTenant = await plantNoTenant();
    const noTenantBefore = await rowOf(noTenant);
    const before = await snapshot(b.tenantId);
    const runsOfB = runsOf(b.tenantId);
    const runsOfA = runsOf(a.tenantId);

    const worker = await startWorker({
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: [a.tenantId],
      superviseIntervalSeconds: 1,
      stopGraceMs: 1_000,
    });
    workers.push(worker.id);
    try {
      const until = Date.now() + 10_000;
      while (
        Date.now() < until &&
        ((await waiting(a.tenantId)) > 0 ||
          (await snapshot(a.tenantId)).failures.length === 0 ||
          runsOf(a.tenantId) === runsOfA)
      ) {
        await sleep(100);
      }
    } finally {
      await worker.stop();
    }

    expect(await snapshot(b.tenantId)).toEqual(before);
    expect(await rowOf(noTenant)).toEqual(noTenantBefore);
    expect(runsOf(b.tenantId)).toBe(runsOfB);
    expect(runsOf(a.tenantId)).toBe(runsOfA + 1);
    expect(await waiting(a.tenantId)).toBe(0);
    expect((await snapshot(a.tenantId)).failures).toHaveLength(1);
    await clear();
  }, 30_000);

  it('rebuildPointers for A writes no pointer of B', async () => {
    await commitChange(getTenantDb(b.tenantId), queueing(job, `pointer:${newId()}`));
    await commitChange(getTenantDb(a.tenantId), queueing(job, `pointer:${newId()}`));
    const before = await snapshot(b.tenantId);
    const result = await rebuildPointers({ tenantIds: [a.tenantId] });
    expect(result).toMatchObject({ tenants: 1, pointers: 1 });
    expect(await snapshot(b.tenantId)).toEqual(before);
    await clear();
  }, 30_000);

  it('runJobsUntilIdle with tenantIds returns and runs no job of another tenant', async () => {
    // B's job runs once and asks to run again in a second: its next queue job waits in the
    // harness's scratch queue.
    const mark = `again:${newId()}`;
    againOnce.add(mark);
    await commitChange(getTenantDb(b.tenantId), queueing(job, mark));
    const first = await runJobsUntilIdle({ tenantIds: [b.tenantId] });
    expect(first.map((r) => [r.tenantId, r.outcome])).toEqual([[b.tenantId, 'again']]);
    const runsOfB = runsOf(b.tenantId);
    const runsOfA = runsOf(a.tenantId);
    await commitChange(getTenantDb(a.tenantId), queueing(job, `pointer:${newId()}`));
    await sleep(1_100);

    // B's queue job is ready now; a run for A neither runs nor returns it.
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(ran.map((r) => r.tenantId)).toEqual([a.tenantId]);
    expect(runsOf(a.tenantId)).toBe(runsOfA + 1);
    expect(runsOf(b.tenantId)).toBe(runsOfB);

    // B's own run takes it.
    const last = await runJobsUntilIdle({ tenantIds: [b.tenantId] });
    expect(last.map((r) => [r.tenantId, r.outcome])).toEqual([[b.tenantId, 'done']]);
    expect(runsOf(b.tenantId)).toBe(runsOfB + 1);
  }, 30_000);

  // Last: the events of the pointers it claims stay in the outbox, so a rebuild would find them.
  it('claimDue of a queue opened for A claims pointers of A only: the tenants of a call only narrow it', async () => {
    for (const t of [a, b]) {
      await commitChange(getTenantDb(t.tenantId), queueing(job, `pointer:${newId()}`));
    }
    const before = { a: await snapshot(a.tenantId), b: await snapshot(b.tenantId) };
    const scoped = await openQueue({ schema: scratch.schema, tenantIds: [a.tenantId] });
    try {
      expect(await scoped.claimDue(500, { tenantIds: [b.tenantId] })).toEqual([]);
      expect(await scoped.claimDue(500, { tenantIds: [] })).toEqual([]);
      expect(await snapshot(b.tenantId)).toEqual(before.b);
      expect(await snapshot(a.tenantId)).toEqual(before.a);

      const both = await scoped.claimDue(500, { tenantIds: [b.tenantId, a.tenantId] });
      expect(both.map((p) => [p.tenantId, p.tries])).toEqual([[a.tenantId, 1]]);
      await commitChange(getTenantDb(a.tenantId), queueing(job, `pointer:${newId()}`));
      const all = await scoped.claimDue();
      expect(all.map((p) => [p.tenantId, p.tries])).toEqual([[a.tenantId, 1]]);
      expect(await snapshot(b.tenantId)).toEqual(before.b);
    } finally {
      await scoped.close();
    }
    // A queue without a scope claims what the call names, as before.
    const [ofB] = await queue.claimDue(500, { tenantIds: [b.tenantId] });
    expect(ofB?.tenantId).toBe(b.tenantId);
    await clear();
  }, 30_000);
});

/** The statement builders of the installed pg-boss (`@erp/db` depends on it, this package does not). */
interface Plans {
  QUEUE_POLICIES: Record<string, string>;
  fetchNextJob(options: Record<string, unknown>): { text: string; values: unknown[] };
  completeJobs(schema: string, table: string, includeQueued: boolean, fenced: boolean): string;
  cancelJobs(schema: string, table: string, fenced: boolean): string;
  resumeJobs(schema: string, table: string): string;
  restoreJobs(schema: string, table: string): string;
  retryJobs(schema: string, table: string): string;
  touchJobs(schema: string, table: string, fenced: boolean): string;
  failJobsById(schema: string, table: string, fenced: boolean): string;
}
const plans = createRequire(new URL('../../db/package.json', import.meta.url))(
  'pg-boss/dist/plans.js',
) as Plans;

describe('scopeClaimStatement (TS10AS16)', () => {
  const tenant = newId();
  /** The claim pg-boss itself builds for a queue of `policy`. */
  const claimOf = (policy: string, more: Record<string, unknown> = {}) =>
    plans.fetchNextJob({
      schema: 's',
      table: 'job',
      name: 'interactive',
      policy,
      limit: 1,
      includeMetadata: true,
      ...more,
    });
  const POLICIES = Object.values(plans.QUEUE_POLICIES);
  const claim = claimOf('exclusive').text;
  const CONDITION = /NOT j\.blocked AND j\.data->>'tenantId' = ANY\(\$(\d+)::text\[\]\)/g;

  it('knows the policies of pg-boss', () => {
    expect(POLICIES).toEqual(expect.arrayContaining(['standard', 'exclusive', 'key_strict_fifo']));
  });

  it.each(POLICIES)(
    'adds the tenant condition inside the claim pg-boss builds for the policy %s, as the next parameter',
    (policy) => {
      for (const groupConcurrency of [undefined, 1, 2]) {
        for (const limit of [1, 5]) {
          const { text, values } = claimOf(policy, { groupConcurrency, limit });
          const scoped = scopeClaimStatement(text, values, [tenant]);
          const found = [...scoped.text.matchAll(CONDITION)];
          expect(found).toHaveLength(1);
          // The condition is the only change, and it is in the part that picks and locks.
          expect(scoped.text.replace(CONDITION, 'NOT j.blocked')).toBe(text);
          const at = found[0]?.index ?? -1;
          expect(at).toBeGreaterThan(text.indexOf('next AS ('));
          expect(at).toBeLessThan(text.indexOf('FOR UPDATE OF j SKIP LOCKED'));
          expect(Number(found[0]?.[1])).toBe(values.length + 1);
          expect(scoped.values).toEqual([...values, [tenant]]);
        }
      }
    },
  );

  it('leaves every other statement as it is', () => {
    const other = 'UPDATE s.job SET state = $1 WHERE id = ANY($2::uuid[])';
    expect(scopeClaimStatement(other, ['created', []], [tenant])).toEqual({
      text: other,
      values: ['created', []],
    });
  });

  it.each([
    ['complete', plans.completeJobs('s', 'job', false, true)],
    ['cancel', plans.cancelJobs('s', 'job', true)],
    ['resume', plans.resumeJobs('s', 'job')],
    ['restore', plans.restoreJobs('s', 'job')],
    ['retry', plans.retryJobs('s', 'job')],
    ['touch', plans.touchJobs('s', 'job', true)],
    ['fail', plans.failJobsById('s', 'job', true)],
  ])("leaves pg-boss's own statement to %s a job as it is", (_what, text) => {
    expect(scopeClaimStatement(text, ['interactive', []], [tenant])).toEqual({
      text,
      values: ['interactive', []],
    });
  });

  it('refuses a claim it cannot scope, before it runs', () => {
    expect(() => scopeClaimStatement(claim.replace('NOT j.blocked', 'true'), [], [tenant])).toThrow(
      QueueScopeError,
    );
    expect(() =>
      scopeClaimStatement(
        claim.replace('ORDER BY j.priority', 'AND NOT j.blocked ORDER BY j.priority'),
        [],
        [tenant],
      ),
    ).toThrow(QueueScopeError);
  });

  // TS10AS18: each shape makes a job active, so it is a claim, but not the one the scope knows.
  const SET = /UPDATE s\.job j SET\s+state = 'active',/;
  it.each([
    ['another alias', "UPDATE s.job AS j SET state = 'active',"],
    ['no alias', "UPDATE s.job SET state = 'active',"],
    ['another column first', "UPDATE s.job j SET heartbeat_on = now(), state = 'active',"],
    [
      'another column first, read from a query',
      "UPDATE s.job j SET n = (SELECT 1 FROM s.queue WHERE name = 'x'), state = 'active',",
    ],
    ['a cast', "UPDATE s.job j SET state = CAST('active' AS s.job_state),"],
    ['a list of columns', "UPDATE s.job j SET (state, heartbeat_on) = ('active', now()),"],
    ['a quoted column', `UPDATE "s"."job" j SET "state" = 'active',`],
    ['lower case', "update s.job as j set state='active',"],
    ['the state as a parameter', 'UPDATE s.job j SET state = $1::s.job_state,'],
  ])('refuses a claim of another shape (%s) with QueueScopeError', (_what, head) => {
    expect(claim).toMatch(SET);
    const text = claim.replace(SET, () => head);
    expect(() => scopeClaimStatement(text, ['active'], [tenant])).toThrow(QueueScopeError);
  });
});
