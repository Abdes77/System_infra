// T02AS14: the cron route drains the queue before the sweep while no worker is alive
// (docs/design/part-02.md sections 2.7 and 4, "Processes"). The drain here is the real
// `drainOnce` on a scratch queue with the test's own tenant and heartbeats; the sweep is a probe
// that stops the walk after one tenant, and the sweep's cursor is put back afterwards.
import { type Actor, type Change, commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { type DrainOptions, defineJob, drainOnce, type JobDef, jobEvent } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CronJob } from '../../src/cron.ts';
import { CRON_CURSOR, type CronRouteOptions, cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// `dispatchConfigured()` answers false while `noDispatch.on` is set; everything else is real.
const noDispatch = vi.hoisted(() => ({ on: false }));
vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return {
    ...real,
    dispatchConfigured: (...args: Parameters<typeof real.dispatchConfigured>) =>
      noDispatch.on ? false : real.dispatchConfigured(...args),
  };
});

const SECRET = 'cron-drain-secret';
const APP_HOST = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const HOUR_AHEAD = new Date(Date.now() + 60 * 60 * 1000);
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

interface Answer {
  done: boolean;
  tenants: number;
  failures: number;
  drain: { ran: boolean; jobs: number; failed: number };
}

describe('the cron route drains before the sweep', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  const build = `crondrain-${suffix}`;
  let scratch: ScratchQueue;
  let t: TestTenant;
  let job: JobDef;
  // This file's own cursor of the sweep: the shared `cron.sweep` is left to nobody's tests.
  const sweepCursor = `${CRON_CURSOR}.test-drain-${suffix}`;
  let cursor: string | null = null;
  const marks: string[] = [];
  const heartbeats: string[] = [];

  /** The real drain on the scratch queue, as the route's default runs it. */
  const realDrain =
    (seams: Partial<DrainOptions> = {}) =>
    (budgetMs: number) =>
      drainOnce({
        budgetMs,
        role: 'client',
        kind: 'worker',
        queues: ['interactive', 'automation', 'bulk', 'pdf'],
        dispatch: true,
        build,
        now: HOUR_AHEAD,
        workerIds: [],
        schema: scratch.schema,
        databaseIds: ['main'],
        tenantIds: [t.tenantId],
        superviseIntervalSeconds: 1,
        ...seams,
      });

  // The route's clock: the probe moves it past the budget, so a call sweeps one tenant only.
  const clock = { t: 5_000 };

  /** A sweep job that records what is left of the budget and ends the walk after one tenant. */
  const probe = (order: string[], left: number[]): CronJob => ({
    name: 'probe',
    async run(_tenantId, budget) {
      order.push('sweep');
      left.push(budget.remainingMs());
      clock.t += 1_000_000;
    },
  });

  const call = async (options: CronRouteOptions): Promise<{ status: number; body: Answer }> => {
    const res = await testApp({
      routes: [cronRoute({ now: () => clock.t, cursor: sweepCursor, ...options })],
    }).fetch(
      new Request(`https://${APP_HOST}/api/internal/cron`, {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET },
      }),
    );
    return { status: res.status, body: (await res.json()) as Answer };
  };

  const enqueue = async (): Promise<string> => {
    const mark = newId();
    const change: Change<null> = {
      actor: actor(),
      action: 'crondrain.queue',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [jobEvent(job, { mark })],
    };
    await commitChange(getTenantDb(t.tenantId), change);
    return mark;
  };

  beforeAll(async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    cursor = await platformApi().job_cursor_get(sweepCursor);
    scratch = await scratchQueue({ retryDelay: 0 });
    const plan = `crondrainplan${suffix}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    t = await createTestTenant({ planKey: plan });
    job = defineJob({
      name: `crondrain.job${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        marks.push(String((ctx.event?.payload as { mark?: unknown } | null)?.mark));
      },
    });
  }, 30_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await platformApi().job_cursor_set(sweepCursor, cursor ?? '');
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

  // Each call sweeps one tenant and the next goes on after it. Every case starts the walk again,
  // so its sweep always meets one, also on a new database where this file's tenant is the only one.
  beforeEach(async () => {
    await platformApi().job_cursor_set(sweepCursor, '');
  });

  it('drains first when the dispatch URL is set and no worker is alive, then sweeps', async () => {
    const mark = await enqueue();
    const order: string[] = [];
    const budgets: number[] = [];
    const drain = realDrain();
    const { status, body } = await call({
      jobs: [probe(order, [])],
      budgetMs: 20_000,
      drain: async (budgetMs) => {
        order.push('drain');
        budgets.push(budgetMs);
        return drain(budgetMs);
      },
    });
    expect(status).toBe(200);
    expect(budgets).toEqual([12_000]);
    expect(order[0]).toBe('drain');
    expect(order).toEqual(['drain', 'sweep']);
    expect(body.drain).toEqual({ ran: true, jobs: 1, failed: 0 });
    expect(marks).toContain(mark);
  }, 30_000);

  it('leaves the sweep what is left of its 20 seconds', async () => {
    const order: string[] = [];
    const left: number[] = [];
    const { body } = await call({
      jobs: [probe(order, left)],
      drain: async (budgetMs) => {
        order.push('drain');
        clock.t += budgetMs;
        return { ran: true, jobs: 0, failed: 0 };
      },
    });
    expect(order).toEqual(['drain', 'sweep']);
    expect(left).toEqual([8_000]);
    expect(body.tenants).toBe(1);
  });

  it('skips the drain with a live worker', async () => {
    const mark = await enqueue();
    const worker = newId();
    heartbeats.push(worker);
    await scratch.queue.beat(
      { id: worker, kind: 'worker', queues: ['interactive'], build: null },
      { at: new Date(HOUR_AHEAD.getTime() - 5_000) },
    );
    const order: string[] = [];
    const { status, body } = await call({
      jobs: [probe(order, [])],
      drain: realDrain({ workerIds: [worker] }),
    });
    expect(status).toBe(200);
    expect(body.drain).toEqual({ ran: false, jobs: 0, failed: 0 });
    expect(marks).not.toContain(mark);
    expect(order[0]).toBe('sweep');
    // Without the live worker the next call runs it.
    const next = await call({ jobs: [], drain: realDrain() });
    expect(next.body.drain).toEqual({ ran: true, jobs: 1, failed: 0 });
    expect(marks).toContain(mark);
  }, 30_000);

  it('skips the drain without the dispatch URL', async () => {
    // The process as if the dispatch URL were not set (`dispatchConfigured()` is false).
    noDispatch.on = true;
    try {
      const order: string[] = [];
      const { status, body } = await call({
        jobs: [probe(order, [])],
        drain: async () => {
          order.push('drain');
          return { ran: true, jobs: 1, failed: 0 };
        },
      });
      expect(status).toBe(200);
      expect(order[0]).toBe('sweep');
      expect(order).not.toContain('drain');
      expect(body.drain).toEqual({ ran: false, jobs: 0, failed: 0 });
    } finally {
      noDispatch.on = false;
    }
  });

  // T09ES01b: the second pass, on the queue `webhooks`, after the sweep.
  it("runs everybody's jobs before a webhook call that hangs, also while it waits to be tried again", async () => {
    const steps: string[] = [];
    const second = defineJob({
      name: `crondrain.second${suffix}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        // The first round queues the second straight into the queue: the pass dispatches once.
        if (ctx.event === undefined) {
          steps.push('second round');
          return;
        }
        steps.push('first round');
        await scratch.queue.send('interactive', {
          v: 1,
          job: second.name,
          tenantId: t.tenantId,
          ref: null,
          n: 0,
        });
      },
    });
    const hang = defineJob({
      name: `crondrain.hang${suffix}`,
      queue: 'webhooks',
      feature: 'core',
      async handler(ctx) {
        steps.push('hanging');
        await new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
        steps.push('cut off');
      },
    });
    const queueOne = (def: JobDef) =>
      commitChange(getTenantDb(t.tenantId), {
        actor: actor(),
        action: 'crondrain.queue',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({}),
        events: () => [jobEvent(def, {})],
      });
    // The route asks for both passes; the second one here has a short time of its own.
    const passes = {
      drain: realDrain(),
      webhookDrain: () => realDrain({ queues: ['webhooks'], minStartMs: 500 })(1_500),
    };

    await queueOne(hang);
    await queueOne(second);
    const first = await call({ jobs: [], ...passes });
    expect(steps).toEqual(['first round', 'second round', 'hanging', 'cut off']);
    expect(first.body.drain).toEqual({ ran: true, jobs: 2, failed: 0 });

    // The hanging job is back in its queue; a further job of everybody's still runs before it.
    steps.length = 0;
    await queueOne(second);
    const next = await call({ jobs: [], ...passes });
    expect(steps).toEqual(['first round', 'second round', 'hanging', 'cut off']);
    expect(next.body.drain).toEqual({ ran: true, jobs: 2, failed: 0 });
  }, 30_000);

  it('still sweeps when the drain throws, and logs the error scrubbed', async () => {
    const logged: string[] = [];
    const spy = vi
      .spyOn(console, 'error')
      .mockImplementation((...args) => void logged.push(args.map(String).join(' ')));
    const order: string[] = [];
    try {
      const { status, body } = await call({
        jobs: [probe(order, [])],
        drain: async () => {
          throw new Error('drain broke at postgres://erp_dispatch:pw@db/x');
        },
      });
      expect(status).toBe(200);
      expect(order[0]).toBe('sweep');
      expect(body.drain).toEqual({ ran: false, jobs: 0, failed: 0 });
    } finally {
      spy.mockRestore();
    }
    const text = logged.join('\n');
    expect(text).toContain('cron: drain failed');
    expect(text).not.toContain('erp_dispatch:pw@');
  });
});
