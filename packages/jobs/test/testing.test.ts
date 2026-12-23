// TVSP2S06d: the option `concurrent` of `runJobsUntilIdle` runs a pass as a worker's loops do. The
// queues run side by side and the jobs of one fetch at once, never more than the queue's own
// limits give one worker (`perWorker`) and one tenant (`perTenant`); a failure leaves the job
// beside it alone, an event waits for no backlog of another queue, and what ran comes back in the
// order of the fetch. Without the option jobs run one after the other. The jobs meet at a gate or
// wait for each other, so no case depends on how long something takes.
import type { Actor } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { QUEUE_SETTINGS } from '@erp/db/queue';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { configureJobs, defineJob, type JobContext, type JobDef, onEvent } from '../src/index.ts';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** One event of `topic` in tenant `t`, in a change of its own; resolves to its outbox id. */
async function write(t: TestTenant, topic: string): Promise<string> {
  const db = getTenantDb(t.tenantId);
  const mark = newId();
  await commitChange(db, {
    actor: actor(),
    action: 'harnesstest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [{ topic, payload: { mark } }],
  });
  const [row] = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id from tenant.outbox where tenant_id = $1::uuid and payload->>'mark' = $2`,
      [tx.tenantId, mark],
    ),
  );
  if (!row) throw new Error('the event was not written');
  return row.id;
}

/** Opens once `n` jobs wait at it; a job that waits alone for 5 s fails instead. */
function gate(n: number) {
  let waiting = 0;
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return () => {
    if (++waiting >= n) open();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alone = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`fewer than ${n} jobs ran at once`)), 5_000);
    });
    return Promise.race([opened, alone]).finally(() => clearTimeout(timer));
  };
}

/** Counts the handlers running at once: the most in all and the most of one tenant. */
function meter() {
  const now = new Map<string, number>();
  const most = { all: 0, tenant: 0 };
  const sum = () => [...now.values()].reduce((a, b) => a + b, 0);
  const measured =
    (body: (ctx: JobContext) => Promise<void>) =>
    async (ctx: JobContext): Promise<void> => {
      now.set(ctx.tenantId, (now.get(ctx.tenantId) ?? 0) + 1);
      most.tenant = Math.max(most.tenant, now.get(ctx.tenantId) as number);
      most.all = Math.max(most.all, sum());
      try {
        await body(ctx);
      } finally {
        now.set(ctx.tenantId, (now.get(ctx.tenantId) as number) - 1);
      }
    };
  return { most, measured };
}

/** Lets every job that can start start. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 50));

describe('runJobsUntilIdle, option concurrent', () => {
  let plan: string;
  const tenants: TestTenant[] = [];
  const ids = () => tenants.map((t) => t.tenantId);
  const first = () => tenants[0] as TestTenant;

  beforeAll(async () => {
    plan = `harnesstestplan${newId().replaceAll('-', '').slice(0, 12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    for (let n = 0; n < 3; n++) tenants.push(await createTestTenant({ planKey: plan }));
  }, 30_000);
  afterAll(async () => {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids()]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids()]);
    });
    for (const t of tenants) await purgeTenant(t.tenantId);
  }, 30_000);
  afterEach(() => {
    resetJobs();
    configureJobs({});
  });

  /** Registers a job of `queue` for a topic of its own; resolves to the topic. */
  function jobOn(queue: JobDef['queue'], handler: JobDef['handler']): string {
    const name = `harnesstest.${queue}`;
    onEvent(name, defineJob({ name, queue, feature: 'core', handler }));
    return name;
  }

  it('without it jobs run one after the other, in every queue', async () => {
    const { most, measured } = meter();
    const interactive = jobOn('interactive', measured(pause));
    const automation = jobOn('automation', measured(pause));
    for (const t of tenants) {
      await write(t, interactive);
      await write(t, interactive);
      await write(t, automation);
    }
    const ran = await runJobsUntilIdle({ tenantIds: ids() });
    expect(ran.map((r) => r.outcome)).toEqual(Array(9).fill('done'));
    expect(most).toEqual({ all: 1, tenant: 1 });
  });

  it('two jobs of a tenant run at once, a third waits for the next fetch', async () => {
    const { most, measured } = meter();
    const meet = gate(2);
    const topic = jobOn(
      'interactive',
      measured(async () => {
        await meet();
        await pause();
      }),
    );
    const written = [
      await write(first(), topic),
      await write(first(), topic),
      await write(first(), topic),
    ];
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ran.map((r) => [r.ref, r.outcome])).toEqual(written.map((id) => [id, 'done']));
    expect(QUEUE_SETTINGS.interactive.perTenant).toBe(2);
    expect(most).toEqual({ all: 2, tenant: 2 });
  });

  it('tenants run beside each other, no more jobs than one worker takes', async () => {
    const { most, measured } = meter();
    const meet = gate(2);
    const topic = jobOn(
      'bulk',
      measured(async () => {
        await meet();
        await pause();
      }),
    );
    for (const t of tenants) await write(t, topic);
    await write(first(), topic);
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ran.map((r) => r.outcome)).toEqual(Array(4).fill('done'));
    expect(QUEUE_SETTINGS.bulk).toMatchObject({ perWorker: 2, perTenant: 1 });
    expect(most).toEqual({ all: 2, tenant: 1 });
  });

  it('the queues run side by side; what ran comes back in the order of the fetches', async () => {
    const meet = gate(2);
    const second = tenants[1] as TestTenant;
    const interactive = jobOn('interactive', meet);
    // The first tenant's job waits for the interactive one. That one's event is written by the
    // second tenant's job, so its fetch comes after both, however long any fetch takes.
    const automation = jobOn('automation', async (ctx) => {
      if (ctx.tenantId === second.tenantId) await write(second, interactive);
      else await meet();
    });
    await write(first(), automation);
    await write(second, automation);
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ran.map((r) => [r.job, r.tenantId, r.outcome])).toEqual([
      [automation, first().tenantId, 'done'],
      [automation, second.tenantId, 'done'],
      [interactive, second.tenantId, 'done'],
    ]);
  });

  it('dispatches past the backlog of another queue, and leaves no event unsettled', async () => {
    const order: string[] = [];
    // The backlog stands until all six interactive jobs ran: a dispatch that waited for it would
    // never bring the last three.
    const automation = jobOn('automation', async (ctx) => {
      while (order.filter((o) => o === 'interactive').length < 6 && !ctx.signal.aborted) {
        await pause();
      }
      order.push('automation');
    });
    // `harnesstest.noise` has no subscriber: an `@settle` job in `interactive` closes it. A second
    // dispatch that met that job waiting would leave the pointer of the next noise for a minute.
    const interactive = jobOn('interactive', async (ctx) => {
      order.push('interactive');
      const from = (ctx.event?.payload as { from?: string } | undefined)?.from;
      if (from === 'job') return;
      await commitChange(ctx.db, {
        actor: ctx.actor,
        action: 'harnesstest.answer',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => {},
        audit: () => ({}),
        events: () => [
          { topic: 'harnesstest.noise', payload: {} },
          { topic: interactive, payload: { from: 'job' } },
        ],
      });
    });
    for (let n = 0; n < 8; n++) await write(first(), automation);
    for (let n = 0; n < 3; n++) await write(first(), interactive);
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ran.filter((r) => r.outcome !== 'done')).toEqual([]);
    expect(order.filter((o) => o === 'automation')).toHaveLength(8);
    expect(order.filter((o) => o === 'interactive')).toHaveLength(6);
    // The three events the jobs wrote ran while `automation` still had jobs waiting.
    expect(order.lastIndexOf('interactive')).toBeLessThan(order.lastIndexOf('automation'));
    const open = await getTenantDb(first().tenantId).read((tx) =>
      tx.query('select id from tenant.outbox where tenant_id = $1::uuid and processed_at is null', [
        tx.tenantId,
      ]),
    );
    expect(open).toEqual([]);
    const due = await withConn('dispatch', 'tenant', (c) =>
      c.query('select seq from jobs.due where tenant_id = $1::uuid', [first().tenantId]),
    );
    expect(due).toEqual([]);
  });

  it('returns the order of the fetch when the first job ends last', async () => {
    const ended: string[] = [];
    const written: string[] = [];
    let secondEnded: () => void = () => {};
    const second = new Promise<void>((resolve) => {
      secondEnded = resolve;
    });
    const topic = jobOn('interactive', async (ctx) => {
      const id = ctx.event?.id as string;
      if (id === written[0]) await second;
      ended.push(id);
      if (id === written[1]) secondEnded();
    });
    written.push(await write(first(), topic), await write(first(), topic));
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ended).toEqual([...written].reverse());
    expect(ran.map((r) => r.ref)).toEqual(written);
  });

  it('gives up after `maxPasses`, and the next call goes on with what was left', async () => {
    let endless = true;
    const topic = jobOn('interactive', async () => (endless ? { again: {} } : undefined));
    const written = await write(first(), topic);
    await expect(
      runJobsUntilIdle({ tenantIds: ids(), concurrent: true, maxPasses: 5 }),
    ).rejects.toThrow('still busy after 5 passes');
    endless = false;
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ran.map((r) => [r.ref, r.outcome])).toEqual([[written, 'done']]);
  });

  it('a job that fails leaves the one beside it alone and is tried again', async () => {
    const meet = gate(2);
    const written: string[] = [];
    const runs: string[] = [];
    const topic = jobOn('interactive', async (ctx) => {
      const id = ctx.event?.id as string;
      runs.push(id);
      await meet();
      if (id === written[0] && ctx.attempt === 1) throw new Error('fails once');
      // Still running when the job beside it has failed.
      await pause();
    });
    written.push(await write(first(), topic), await write(first(), topic));
    const ran = await runJobsUntilIdle({ tenantIds: ids(), concurrent: true });
    expect(ran.map((r) => [r.ref, r.outcome])).toEqual([
      [written[0], 'failed'],
      [written[1], 'done'],
      [written[0], 'done'],
    ]);
    expect(runs.filter((id) => id === written[1])).toHaveLength(1);
  });
});
