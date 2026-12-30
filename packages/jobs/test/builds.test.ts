// T08ES16b: events written while an old and a new build run together reach every subscriber of the
// new build exactly once and are then processed (docs/ARCHITECTURE.md 20.2 and 20.14). One process
// plays both builds: before each dispatch pass or run the registry is filled with that build's
// jobs, as `dispatch.test.ts` does, and two heartbeats with `workerIds` stand for the two builds'
// workers. Both builds subscribe a job to the same topic; only the new build has the second job.
// Every run of a job writes one audit row through `ctx.commit`, as the upgrade rehearsal's probes
// do, so an effect that happened twice shows as two rows.
import type { Actor, Change } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { type Queue, type QueueJob, type QueueName, WORK_QUEUES } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  buildsOverlap,
  defineJob,
  dispatchOnce,
  type JobContext,
  onEvent,
  type RunOutcome,
  runJob,
  startWorker,
} from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
});

const unique = () => newId().replaceAll('-', '');
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });
const EFFECT = 'buildstest.effect';
const HOUR = 60 * 60 * 1000;

type Which = 'old' | 'new';

/** The change of one run: one audit row naming the event and the job. */
function effect(ctx: JobContext): Change<null> {
  return {
    actor: ctx.actor,
    action: EFFECT,
    object: { kind: 'buildstest', id: ctx.event?.id ?? ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({ job: ctx.job }),
    // Due a day later: it adds nothing to the passes of the test.
    events: () => [
      { topic: 'buildstest.done', payload: {}, availableAt: new Date(Date.now() + 24 * HOUR) },
    ],
  };
}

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

describe('T08ES16b: two live builds', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let t: TestTenant;
  const heartbeats: string[] = [];

  beforeAll(async () => {
    scratch = await scratchQueue();
    queue = scratch.queue;
    // A plan with feature `core`, the feature of this file's jobs (as `run.test.ts`).
    const plan = `buildstestplan${unique().slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    t = await createTestTenant({ planKey: plan });
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.workers where id = any($1::uuid[])', [heartbeats]);
      if (t) {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
      }
    });
    if (t) await purgeTenant(t.tenantId);
  }, 30_000);
  afterEach(async () => {
    resetJobs();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
    );
    for (const name of [...WORK_QUEUES, 'dead'] as QueueName[]) {
      for (;;) {
        const jobs = await queue.fetch(name, { batchSize: 50 });
        if (jobs.length === 0) break;
        for (const j of jobs) await queue.complete(name, j.id);
      }
    }
  });

  /**
   * One scene: a topic, the job names of each build and the builds' heartbeats. `common` is
   * subscribed in both builds, `extra` in the new build only, `dropped` (when asked) in the old
   * build only.
   */
  function scene(options: { dropped?: boolean } = {}) {
    const run = unique();
    const topic = `buildstest.${run}.created`;
    const common = `buildstest.common${run}`;
    const extra = `buildstest.extra${run}`;
    const dropped = `buildstest.dropped${run}`;
    const ids: Record<Which, string> = { old: newId(), new: newId() };
    const builds: Record<Which, string> = {
      old: `20261211T000000Z-${run.slice(0, 7)}`,
      new: `20261211T010000Z-${run.slice(0, 7)}`,
    };
    heartbeats.push(ids.old, ids.new);
    const workerIds = [ids.old, ids.new];
    const handler = async (ctx: JobContext) => {
      await ctx.commit(effect(ctx));
    };

    /** Fills the registry with the jobs of `which`. */
    const as = (which: Which) => {
      resetJobs();
      const names = which === 'old' ? [common, ...(options.dropped ? [dropped] : [])] : [common];
      if (which === 'new' && !options.dropped) names.push(extra);
      for (const name of names) {
        onEvent(topic, defineJob({ name, queue: 'interactive', feature: 'core', handler }));
      }
    };

    return {
      topic,
      common,
      extra,
      dropped,
      builds,
      /** The worker of `which` beats (at `at`, default now). */
      beat: (which: Which, at?: Date) =>
        queue.beat(
          { id: ids[which], kind: 'worker', queues: ['interactive'], build: builds[which] },
          at ? { at } : {},
        ),
      /** The worker of `which` stops: its last heartbeat names no build (`startWorker`'s stop). */
      leave: (which: Which) =>
        queue.beat({ id: ids[which], kind: 'worker', queues: ['interactive'], build: null }),
      /** One dispatch pass of `which`. */
      dispatch: (which: Which) => {
        as(which);
        return dispatchOnce(queue, { tenantIds: [t.tenantId], workerIds });
      },
      /**
       * Runs in `which`, as its worker does, the jobs `fetched` before and then every job that is
       * ready, until none is. Resolves to `<job>:<outcome>` per run, sorted.
       */
      run: async (
        which: Which,
        fetched: readonly QueueJob[] = [],
        since?: Date,
      ): Promise<string[]> => {
        as(which);
        const out: string[] = [];
        const one = async (job: QueueJob) => {
          const outcome: RunOutcome = await runJob(job, {
            queue,
            role: 'client',
            overlap: () => buildsOverlap(queue, workerIds, builds[which]),
            ...(since ? { since } : {}),
          });
          out.push(`${(job.data as { job: string }).job}:${outcome}`);
        };
        for (const job of fetched) await one(job);
        for (;;) {
          const jobs = await queue.fetch('interactive', { batchSize: 50 });
          if (jobs.length === 0) return out.sort();
          for (const job of jobs) await one(job);
        }
      },
    };
  }

  /** Writes `n` events of `topic` in one change; resolves to their outbox ids. */
  async function write(topic: string, n: number): Promise<string[]> {
    const ids = await commitChange(getTenantDb(t.tenantId), {
      actor: actor(),
      action: 'buildstest.write',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      async apply(tx) {
        const out: string[] = [];
        for (let i = 0; i < n; i++) out.push(await writeEvent(tx, { topic, payload: { i } }));
        return out;
      },
      audit: () => ({}),
      events: () => [{ topic, payload: { i: n } }],
    });
    const [last] = await inTenant<{ id: string }>(
      t,
      `select id::text from tenant.outbox where topic = $1 and payload ->> 'i' = $2`,
      [topic, String(n)],
    );
    return [...ids, String(last?.id)];
  }

  /** The ready jobs of queue `interactive` one fetch takes (at most 2 of a tenant), not run. */
  const fetchSome = () => queue.fetch('interactive', { batchSize: 50 });

  /** `<job>:<outcome>` for each of `refs` and each of `jobs`, sorted. */
  const outcomes = (refs: readonly string[], jobs: readonly string[], outcome: RunOutcome) =>
    refs.flatMap(() => jobs.map((j) => `${j}:${outcome}`)).sort();

  /** Makes every pointer of `refs` due now. */
  const makeDue = (refs: readonly string[]) =>
    withConn('dispatch', 'tenant', (c) =>
      c.query('update jobs.due set run_at = now() where outbox_id = any($1::uuid[])', [refs]),
    );

  const pointers = async (refs: readonly string[]): Promise<number> => {
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ n: number }>(
        'select count(*)::int as n from jobs.due where outbox_id = any($1::uuid[])',
        [refs],
      ),
    );
    return rows[0]?.n ?? 0;
  };

  /** Per event: the effects of each job (audit rows) and whether it is processed. */
  async function state(refs: readonly string[]) {
    const rows = await inTenant<{ id: string; processed: boolean; runs: Record<string, number> }>(
      t,
      `select o.id::text as id, o.processed_at is not null as processed,
              coalesce((select jsonb_object_agg(job, n) from (
                select a.detail ->> 'job' as job, count(*)::int as n from tenant.audit_log a
                 where a.action = $2 and a.object_id = o.id::text group by 1) r), '{}') as runs
         from tenant.outbox o where o.id = any($1::uuid[])`,
      [refs, EFFECT],
    );
    return new Map(rows.map((r) => [r.id, { processed: r.processed, runs: r.runs }]));
  }

  /** Every event ran each of `jobs` exactly once, no other job, and is processed or not. */
  async function expectEvents(
    refs: readonly string[],
    jobs: readonly string[],
    processed: boolean,
  ): Promise<void> {
    const found = await state(refs);
    expect(found.size).toBe(refs.length);
    for (const ref of refs) {
      expect(found.get(ref), ref).toEqual({
        processed,
        runs: Object.fromEntries(jobs.map((j) => [j, 1])),
      });
    }
  }

  it('the old build dispatches first: the new build still runs its own job once per event', async () => {
    const s = scene();
    await s.beat('old');
    await s.beat('new');
    const refs = await write(s.topic, 2);

    // The old build takes the events first and sends them to its job; the pointers stay.
    const first = await s.dispatch('old');
    expect(first).toMatchObject({ claimed: 3, sent: 3, deleted: 0, left: 3 });
    expect(await s.run('old')).toEqual(outcomes(refs, [s.common], 'done'));
    await expectEvents(refs, [s.common], false);
    expect(await pointers(refs)).toBeGreaterThanOrEqual(refs.length);

    // The new build takes them next: its own job runs, the shared one is done already.
    await makeDue(refs);
    await s.dispatch('new');
    expect(await s.run('new')).toEqual(
      [...outcomes(refs, [s.common], 'skipped'), ...outcomes(refs, [s.extra], 'done')].sort(),
    );
    await expectEvents(refs, [s.common, s.extra], false);

    // The old build again, interleaved: nothing runs twice.
    await makeDue(refs);
    await s.dispatch('old');
    expect(await s.run('old')).toEqual(outcomes(refs, [s.common], 'skipped'));
    await expectEvents(refs, [s.common, s.extra], false);

    // The old build stops; the new one is alone, sends the events once more and closes them.
    await s.leave('old');
    await makeDue(refs);
    const last = await s.dispatch('new');
    expect(last).toMatchObject({ left: 0, failed: 0 });
    expect(last.deleted).toBe(last.claimed);
    expect(await s.run('new')).toEqual(outcomes(refs, [s.common, s.extra], 'skipped'));
    await expectEvents(refs, [s.common, s.extra], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('the new build runs a job of an event the old build dispatched; then the old build dies', async () => {
    const s = scene();
    await s.beat('old');
    await s.beat('new');
    const refs = await write(s.topic, 1);

    await s.dispatch('old');
    // The new build's worker runs the shared job: its list holds `extra`, which nobody sent yet.
    expect(await s.run('new')).toEqual(outcomes(refs, [s.common], 'done'));
    await expectEvents(refs, [s.common], false);

    await makeDue(refs);
    await s.dispatch('new');
    expect(await s.run('new')).toEqual(
      [...outcomes(refs, [s.common], 'skipped'), ...outcomes(refs, [s.extra], 'done')].sort(),
    );
    await expectEvents(refs, [s.common, s.extra], false);

    // The old worker dies without a word: its heartbeat ages past the window.
    await s.beat('old', new Date(Date.now() - HOUR));
    await makeDue(refs);
    await s.dispatch('new');
    await s.run('new');
    await expectEvents(refs, [s.common, s.extra], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('an event the old build dispatched alone, run once the new build beats, reaches the new build', async () => {
    const s = scene();
    await s.beat('old');
    const refs = await write(s.topic, 1);

    // Alone, the old build dispatches as before and deletes the pointers.
    const alone = await s.dispatch('old');
    expect(alone).toMatchObject({ claimed: 2, sent: 2, deleted: 2, left: 0 });
    expect(await pointers(refs)).toBe(0);
    const fetched = await fetchSome();
    expect(fetched).toHaveLength(2);

    // The new build beats before those jobs run: the old build's runs point at the events again.
    await s.beat('new');
    expect(await s.run('old', fetched)).toEqual(outcomes(refs, [s.common], 'done'));
    await expectEvents(refs, [s.common], false);
    expect(await pointers(refs)).toBe(refs.length);

    await s.dispatch('new');
    await s.run('new');
    await expectEvents(refs, [s.common, s.extra], false);

    await s.leave('old');
    await makeDue(refs);
    await s.dispatch('new');
    await s.run('new');
    await expectEvents(refs, [s.common, s.extra], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('after the old build is gone: events of the overlap reach the new build once and close', async () => {
    const s = scene();
    await s.beat('old');
    await s.beat('new');
    const refs = await write(s.topic, 1);

    await s.dispatch('old');
    const fetched = await fetchSome();
    expect(fetched).toHaveLength(2);
    // The old worker stops with these jobs fetched: it has left, so its last runs close nothing.
    await s.leave('old');
    expect(await s.run('old', fetched)).toEqual(outcomes(refs, [s.common], 'done'));
    await expectEvents(refs, [s.common], false);

    // The new build alone: one pass sends the events to both its jobs and deletes the pointers.
    await makeDue(refs);
    const alone = await s.dispatch('new');
    expect(alone).toMatchObject({ left: 0, failed: 0 });
    expect(await s.run('new')).toEqual(
      [...outcomes(refs, [s.common], 'skipped'), ...outcomes(refs, [s.extra], 'done')].sort(),
    );
    await expectEvents(refs, [s.common, s.extra], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('jobs the old build sent alone, run by the new build after the old one left, reach the new build', async () => {
    const s = scene();
    await s.beat('old');
    const refs = await write(s.topic, 1);
    await s.dispatch('old');
    expect(await pointers(refs)).toBe(0);
    const fetched = await fetchSome();
    expect(fetched).toHaveLength(2);
    await s.beat('new');
    // The new worker's first heartbeat: the events were written before it.
    const since = new Date(Date.now() + 10_000);
    await s.leave('old');
    // Alone now, the new build runs the old build's jobs: its list holds `extra`, which nobody
    // sent, so each run points at its event again instead of leaving it open for ever.
    expect(await s.run('new', fetched, since)).toEqual(outcomes(refs, [s.common], 'done'));
    await expectEvents(refs, [s.common], false);
    expect(await pointers(refs)).toBe(refs.length);
    await s.dispatch('new');
    expect(await s.run('new', [], since)).toEqual(
      [...outcomes(refs, [s.common], 'skipped'), ...outcomes(refs, [s.extra], 'done')].sort(),
    );
    await expectEvents(refs, [s.common, s.extra], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('a worker that stops leaves the live builds before its last jobs end', async () => {
    const build = `20261211T020000Z-${unique().slice(0, 7)}`;
    const w = await startWorker({
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: false,
      build,
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: [t.tenantId],
      superviseIntervalSeconds: 1,
      stopGraceMs: 1_000,
    });
    heartbeats.push(w.id);
    expect(await queue.liveBuilds(90, { ids: [w.id] })).toEqual([build]);
    await w.stop();
    expect(await queue.liveBuilds(90, { ids: [w.id] })).toEqual([]);
    const [row] = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ kind: string; build: string | null }>(
        'select kind, build from jobs.workers where id = $1::uuid',
        [w.id],
      ),
    );
    expect(row).toEqual({ kind: 'worker', build: null });
  });

  it('a new build that drops a job of the old build leaves no event open', async () => {
    const s = scene({ dropped: true });
    await s.beat('old');
    await s.beat('new');
    const refs = await write(s.topic, 1);

    await s.dispatch('old');
    await s.run('old');
    await makeDue(refs);
    await s.dispatch('new');
    expect(await s.run('new')).toEqual(outcomes(refs, [s.common], 'skipped'));
    await expectEvents(refs, [s.common, s.dropped], false);

    await s.leave('old');
    await makeDue(refs);
    await s.dispatch('new');
    await s.run('new');
    await expectEvents(refs, [s.common, s.dropped], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('one build alone dispatches, runs and closes at once, as before', async () => {
    const s = scene();
    await s.beat('new');
    const refs = await write(s.topic, 1);
    const counts = await s.dispatch('new');
    expect(counts).toMatchObject({ claimed: 2, sent: 4, deleted: 2, left: 0 });
    expect(await pointers(refs)).toBe(0);
    expect(await s.run('new')).toEqual(outcomes(refs, [s.common, s.extra], 'done'));
    await expectEvents(refs, [s.common, s.extra], true);
    expect(await pointers(refs)).toBe(0);
  });

  it('buildsOverlap counts the live builds, and a process whose own build has left', async () => {
    const s = scene();
    const ids = heartbeats.slice(-2);
    await s.beat('old');
    expect(await buildsOverlap(queue, ids)).toBe(false);
    expect(await buildsOverlap(queue, ids, s.builds.old)).toBe(false);
    // The new build's worker has not beaten: from its side another build may be the one alive.
    expect(await buildsOverlap(queue, ids, s.builds.new)).toBe(true);
    await s.beat('new');
    expect(await buildsOverlap(queue, ids)).toBe(true);
    await s.leave('old');
    expect(await queue.liveBuilds(90, { ids })).toEqual([s.builds.new]);
    expect(await buildsOverlap(queue, ids, s.builds.new)).toBe(false);
    expect(await buildsOverlap(queue, ids, s.builds.old)).toBe(true);
    expect(await buildsOverlap(queue, [])).toBe(false);
  });
});
