// TK4S02: the reproducing test of track TK4 (an upgrade loses no queued job). TK4S01 measured the
// cause (autobuild/reports/TK4S01.md, "Cause:"): the worker drains one busy tenant at 5.2 to 9.6
// jobs a second while it produces 9.9 to 11.2 events a second, because the 8 fetch loops of
// queue `interactive` poll in phase once per 500 ms and the per-tenant limit of 2 admits only 2
// jobs of a tenant inside each burst; the backlog grows for the whole load. This test runs that
// load on the real path, with the product's settings: events committed with `commitChange` in two
// test tenants, a job taking them through `onEvent`, the dispatcher and the worker of `startWorker`
// in this process on a scratch queue. It fails before TK4S03's repair and passes after it; TK4S03
// may not edit it or its fixture (fixtures/tenant-drain.ts).
//
// Phase 1, the rate: the busy tenant commits 1.25 × acme's highest measured rate (14 a second) for
//   20 s, the second tenant 1.25 × globex's (7.3 a second) at the same time; each handler works
//   TK4S01's median run time (30 ms). Every job is done within 10 s after the last commit, the
//   second tenant's p95 wait from commit to start is at most 3 s, every job ran exactly once.
// Phase 2, the backlog: the busy tenant commits 300 events in one transaction; the second tenant
//   commits at its rate while they drain. Its p95 wait is at most 3 s; at most `perTenant`
//   handlers of one tenant and `perWorker` in all ran at once; every job ran exactly once.
// Phase 3, idle: with everything done, the worker sends no more fetches of `interactive` than
//   today's 8 loops at one fetch per 0.5 s each allow.
import type { Actor, Change } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { QUEUE_SETTINGS } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startWorker, type WorkerHandle } from '../src/index.ts';
import {
  BUSY_PER_S,
  countFetches,
  type DrainJob,
  defineDrainJob,
  type FetchCounter,
  OTHER_PER_S,
  TODAY_FETCH_LOOPS,
  TODAY_POLL_SECONDS,
} from './fixtures/tenant-drain.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Phase 1: how long both tenants produce, in seconds. */
const LOAD_SECONDS = 20;
/** Phase 1: every job is done at most this long after the last commit, in ms (the brief: ≤ 15 s). */
const DONE_WINDOW_MS = 10_000;
/** The second tenant's p95 wait from commit to the start of its job, in ms. */
const OTHER_P95_MS = 3_000;
/** Phase 2: the busy tenant's events committed at once. */
const BACKLOG = 300;
/** Phase 2: how long the second tenant produces while the backlog drains, in seconds. */
const BACKLOG_OTHER_SECONDS = 6;
/**
 * Phase 2: everything is done this long after the backlog's commit, in ms: the backlog at the
 * busy tenant's phase-1 rate (300 / 14 a second = 21.4 s). Only a worker that fails phase 2's
 * rate reaches it; it keeps the test from waiting without end.
 */
const BACKLOG_DEADLINE_MS = Math.ceil((BACKLOG / BUSY_PER_S) * 1000);
/** Phase 3: the pause after the last job before the idle count starts, and the count's length. */
const IDLE_SETTLE_MS = 500;
const IDLE_MS = 3_000;
/** How often the test looks whether the jobs are done, in ms. */
const POLL_MS = 200;

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** The p-th percentile (nearest rank) of `values`; 0 for none. */
function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] as number;
}

describe('a busy tenant is drained in time and the others are served (TK4)', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  let scratch: ScratchQueue;
  let drain: DrainJob;
  let fetches: FetchCounter;
  let worker: WorkerHandle | null = null;
  const tenants: TestTenant[] = [];
  // event key -> its tenant and the time its commit returned
  const committed = new Map<string, { tenantId: string; at: number }>();

  /** Commits the events of `keys` in one transaction of tenant `tenantId`. */
  const commitEvents = async (tenantId: string, keys: readonly string[]): Promise<void> => {
    const change: Change<null> = {
      actor: actor(),
      action: 'tenantdrain.produce',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => keys.map((k) => ({ topic: drain.topic, payload: { k } })),
    };
    await commitChange(getTenantDb(tenantId), change);
    const at = Date.now();
    for (const k of keys) committed.set(k, { tenantId, at });
  };

  /**
   * Open-loop production: event n of `count` is committed at `startAt + n / perSecond`, whether
   * or not the earlier commits have returned. Resolves to the keys once every commit returned.
   */
  const produce = async (
    tenantId: string,
    label: string,
    perSecond: number,
    count: number,
    startAt: number,
  ): Promise<string[]> => {
    const keys: string[] = [];
    const pending: Promise<void>[] = [];
    for (let n = 0; n < count; n++) {
      const wait = startAt + (n * 1000) / perSecond - Date.now();
      if (wait > 0) await sleep(wait);
      const key = `${label}:${n}`;
      keys.push(key);
      pending.push(commitEvents(tenantId, [key]));
    }
    await Promise.all(pending);
    return keys;
  };

  /** Events of this phase done (`processed_at`, or the job's `jobs_done` row), per tenant. */
  const doneCounts = (phase: string) =>
    withConn('admin', 'tenant', async (c) => {
      const out = new Map<string, number>();
      for (const t of tenants) {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from tenant.outbox o
            where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'k' like $3
              and (o.processed_at is not null
                   or exists (select from tenant.jobs_done d
                               where d.tenant_id = o.tenant_id and d.outbox_id = o.id
                                 and d.job = $4))`,
          [t.tenantId, drain.topic, `${phase}:%`, drain.job.name],
        );
        await c.query('rollback');
        out.set(t.tenantId, Number(row?.n ?? 0));
      }
      return out;
    });

  /**
   * Waits until `expected` events of the phase are done in all, or until `deadline`. Resolves to
   * the number done and the time the last was seen done (null when not all were).
   */
  const waitDone = async (phase: string, expected: number, deadline: number) => {
    for (;;) {
      const counts = await doneCounts(phase);
      const done = [...counts.values()].reduce((a, b) => a + b, 0);
      if (done >= expected) return { done, at: Date.now() as number | null };
      if (Date.now() > deadline) return { done, at: null };
      await sleep(POLL_MS);
    }
  };

  /** The waits from commit to start of the jobs of `keys` (a job not started: until `now`). */
  const waitsOf = (keys: readonly string[], now: number): number[] => {
    const firstStart = new Map<string, number>();
    for (const r of drain.recorder.runs) {
      if (!firstStart.has(r.key)) firstStart.set(r.key, r.startedAt);
    }
    return keys.map((k) => {
      const c = committed.get(k);
      const started = firstStart.get(k) ?? now;
      return Math.max(0, started - (c?.at ?? now));
    });
  };

  /** Of `keys`: how many ran more than once, and how many never ran. */
  const runCounts = (keys: readonly string[]) => {
    const runs = new Map<string, number>();
    for (const r of drain.recorder.runs) runs.set(r.key, (runs.get(r.key) ?? 0) + 1);
    return {
      twice: keys.filter((k) => (runs.get(k) ?? 0) > 1).length,
      never: keys.filter((k) => (runs.get(k) ?? 0) === 0).length,
    };
  };

  /** The run time of the completed jobs on the queue (pg-boss `completed_on - started_on`). */
  const queueRunP50 = async (): Promise<number | null> => {
    const [row] = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ p50: number | null }>(
        `select round(percentile_cont(0.5) within group
                  (order by extract(epoch from completed_on - started_on) * 1000))::int as p50
           from ${scratch.schema}.job where name = 'interactive' and state = 'completed'`,
      ),
    );
    return row?.p50 ?? null;
  };

  beforeAll(async () => {
    scratch = await scratchQueue();
    const plan = `tenantdrainplan${suffix}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    tenants.push(await createTestTenant({ planKey: plan }));
    tenants.push(await createTestTenant({ planKey: plan }));
    drain = defineDrainJob(suffix);
    fetches = countFetches(scratch.schema, 'interactive');
    worker = await startWorker({
      role: 'client',
      kind: 'worker',
      queues: ['interactive'],
      dispatch: true,
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: tenants.map((t) => t.tenantId),
    });
  }, 30_000);

  afterAll(async () => {
    await worker?.stop();
    fetches?.stop();
    if (tenants.length > 0) {
      const ids = tenants.map((t) => t.tenantId);
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
        await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
        if (worker) await c.query('delete from jobs.workers where id = $1::uuid', [worker.id]);
      });
      for (const id of ids) await purgeTenant(id);
    }
    await scratch?.drop();
  }, 30_000);

  it('drains a busy tenant within the window, serves the other within 3 s, and polls no more when idle', async () => {
    const [busy, other] = tenants as [TestTenant, TestTenant];

    // Phase 1, the rate.
    const busyCount = Math.round(BUSY_PER_S * LOAD_SECONDS) + 1;
    const otherCount = Math.round(OTHER_PER_S * LOAD_SECONDS) + 1;
    const loadStart = Date.now() + 200;
    const [busyKeys, otherKeys] = await Promise.all([
      produce(busy.tenantId, 'p1:busy', BUSY_PER_S, busyCount, loadStart),
      produce(other.tenantId, 'p1:other', OTHER_PER_S, otherCount, loadStart),
    ]);
    const p1Keys = [...busyKeys, ...otherKeys];
    const lastCommit = Math.max(...p1Keys.map((k) => committed.get(k)?.at ?? 0));
    const p1 = await waitDone('p1', p1Keys.length, lastCommit + DONE_WINDOW_MS);
    const p1Now = Date.now();
    const p1Runs = runCounts(p1Keys);
    const firstBusy = committed.get(busyKeys[0] as string)?.at ?? loadStart;
    const p1Summary = {
      busyCommitted: busyKeys.length,
      busyPerSecond: Number(((busyKeys.length - 1) / ((lastCommit - firstBusy) / 1000)).toFixed(2)),
      otherCommitted: otherKeys.length,
      done: p1.done,
      doneAfterLastCommitMs: p1.at === null ? null : p1.at - lastCommit,
      busyWaitP95Ms: percentile(waitsOf(busyKeys, p1Now), 95),
      otherWaitP95Ms: percentile(waitsOf(otherKeys, p1Now), 95),
      ranTwice: p1Runs.twice,
      neverRan: p1Runs.never,
      queueRunP50Ms: await queueRunP50(),
    };
    const p1Text = `phase 1: ${JSON.stringify(p1Summary)}`;
    console.log(`tenant-drain ${p1Text}`);
    expect(p1.done, `every job done within ${DONE_WINDOW_MS} ms; ${p1Text}`).toBe(p1Keys.length);
    expect(p1Summary.otherWaitP95Ms, `the second tenant's p95 wait; ${p1Text}`).toBeLessThanOrEqual(
      OTHER_P95_MS,
    );
    expect(p1Runs, `every job ran exactly once; ${p1Text}`).toEqual({ twice: 0, never: 0 });

    // Phase 2, the backlog.
    const backlogKeys = Array.from({ length: BACKLOG }, (_, n) => `p2:busy:${n}`);
    await commitEvents(busy.tenantId, backlogKeys);
    const backlogAt = committed.get(backlogKeys[0] as string)?.at as number;
    const p2OtherKeys = await produce(
      other.tenantId,
      'p2:other',
      OTHER_PER_S,
      Math.round(OTHER_PER_S * BACKLOG_OTHER_SECONDS) + 1,
      Date.now(),
    );
    const p2Keys = [...backlogKeys, ...p2OtherKeys];
    const p2 = await waitDone('p2', p2Keys.length, backlogAt + BACKLOG_DEADLINE_MS);
    const p2Now = Date.now();
    const p2Runs = runCounts(p2Keys);
    const p2Summary = {
      backlog: backlogKeys.length,
      otherCommitted: p2OtherKeys.length,
      done: p2.done,
      drainedAfterMs: p2.at === null ? null : p2.at - backlogAt,
      otherWaitP95Ms: percentile(waitsOf(p2OtherKeys, p2Now), 95),
      peakPerTenant: drain.recorder.peakPerTenant(),
      peakAll: drain.recorder.peakAll(),
      ranTwice: p2Runs.twice,
      neverRan: p2Runs.never,
    };
    const p2Text = `phase 2: ${JSON.stringify(p2Summary)}`;
    console.log(`tenant-drain ${p2Text}`);
    expect(p2.done, `every job done within ${BACKLOG_DEADLINE_MS} ms; ${p2Text}`).toBe(
      p2Keys.length,
    );
    expect(p2Summary.otherWaitP95Ms, `the second tenant's p95 wait; ${p2Text}`).toBeLessThanOrEqual(
      OTHER_P95_MS,
    );
    expect(
      p2Summary.peakPerTenant,
      `handlers of one tenant at once; ${p2Text}`,
    ).toBeLessThanOrEqual(QUEUE_SETTINGS.interactive.perTenant as number);
    expect(p2Summary.peakAll, `handlers at once in the worker; ${p2Text}`).toBeLessThanOrEqual(
      QUEUE_SETTINGS.interactive.perWorker,
    );
    expect(p2Runs, `every job ran exactly once; ${p2Text}`).toEqual({ twice: 0, never: 0 });

    // Phase 3, idle.
    await sleep(IDLE_SETTLE_MS);
    const idleFrom = Date.now();
    await sleep(IDLE_MS);
    const idleTo = Date.now();
    const idleFetches = fetches.between(idleFrom, idleTo);
    // In a window of T s each loop fetches at most T / interval + 1 times.
    const allowed =
      TODAY_FETCH_LOOPS * (Math.floor((idleTo - idleFrom) / 1000 / TODAY_POLL_SECONDS) + 1);
    const p3Text = `phase 3: ${JSON.stringify({
      idleMs: idleTo - idleFrom,
      idleFetches,
      allowed,
      fetchesInAll: fetches.times.length,
    })}`;
    console.log(`tenant-drain ${p3Text}`);
    // The counter sees the worker's fetches at all (phases 1 and 2 needed many).
    expect(fetches.times.length, `fetches counted; ${p3Text}`).toBeGreaterThan(0);
    expect(idleFetches, `fetches of an idle worker; ${p3Text}`).toBeLessThanOrEqual(allowed);
  }, 100_000);
});
