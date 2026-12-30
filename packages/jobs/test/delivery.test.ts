// T02AS08: delivery end to end with `runJobsUntilIdle` of `@erp/jobs/testing` (the real
// dispatcher and runner on a scratch queue, zero retry delays): every event reaches the jobs that
// asked for it once, `outboxHandlers` entries run as `on.<key>` with the argument of tenancy.md
// §5.4, events nobody takes are settled, and a job that always throws ends as one failure.
import type { Actor, Json, OutboxDelivery, TenantDb, TenantWriteTx } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue } from '@erp/db/queue';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  configureJobs,
  defineJob,
  enqueueJob,
  type JobContext,
  onEvent,
  registerOutboxHandlers,
} from '../src/index.ts';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const unique = () => newId().replaceAll('-', '');
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** Commits a change whose `apply` is `apply`; resolves to what `apply` resolved to. */
function commitWith<T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: actor(),
    action: 'deliverytest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    // The change's own event: a topic nobody takes, settled like any other.
    events: () => [{ topic: 'deliverytest.noise', payload: {} }],
  });
}

/** One outbox row of `topic` in tenant `t`; resolves to its id. */
const write = (t: TestTenant, topic: string, payload: Json = {}) =>
  commitWith(getTenantDb(t.tenantId), (tx) => writeEvent(tx, { topic, payload }));

/** Runs `sql` as erp_admin inside tenant `t` (read only, rolled back). */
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

async function outboxRow(t: TestTenant, id: string) {
  const [row] = await inTenant<{ processed_at: Date | null; attempts: number }>(
    t,
    'select processed_at, attempts from tenant.outbox where id = $1::uuid',
    [id],
  );
  return row;
}

async function doneJobs(t: TestTenant, outboxId: string): Promise<string[]> {
  const rows = await inTenant<{ job: string }>(
    t,
    'select job from tenant.jobs_done where outbox_id = $1::uuid order by job',
    [outboxId],
  );
  return rows.map((r) => r.job);
}

/** A second pointer for `outboxId`, as a pointer delivered twice would be. */
function pointAgain(t: TestTenant, outboxId: string, topic: string): Promise<unknown> {
  return withConn('dispatch', 'tenant', (c) =>
    c.query('insert into jobs.due (tenant_id, outbox_id, topic) values ($1::uuid, $2::uuid, $3)', [
      t.tenantId,
      outboxId,
      topic,
    ]),
  );
}

const ofJob = (ran: RanJob[], job: string) => ran.filter((r) => r.job === job);

describe('delivery through the job queue', () => {
  let plan: string;
  let a: TestTenant;
  let b: TestTenant;
  let failing: TestTenant;
  const tenants = () => [a, b, failing].filter(Boolean);

  beforeAll(async () => {
    plan = `deliverytestplan${unique().slice(0, 12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    a = await createTestTenant({ planKey: plan });
    b = await createTestTenant({ planKey: plan });
    failing = await createTestTenant({ planKey: plan });
  }, 30_000);
  afterAll(async () => {
    await closeJobsHarness();
    const ids = tenants().map((t) => t.tenantId);
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
    });
    for (const t of tenants()) await purgeTenant(t.tenantId);
  }, 30_000);
  afterEach(() => {
    resetJobs();
    configureJobs({});
  });

  it('requires the tenants of the test', async () => {
    await expect(runJobsUntilIdle({ tenantIds: [] })).rejects.toThrow(TypeError);
    await expect(runJobsUntilIdle(undefined as unknown as { tenantIds: string[] })).rejects.toThrow(
      TypeError,
    );
  });

  it('runs each of two subscribed jobs once, and only then sets processed_at', async () => {
    const topic = `deliverytest.${unique()}.created`;
    const seen: { job: string; processed: boolean }[] = [];
    const handler = async (ctx: JobContext) => {
      const rows = await ctx.db.read((tx) =>
        tx.query<{ processed: boolean }>(
          'select processed_at is not null as processed from tenant.outbox where id = $1::uuid',
          [ctx.event?.id],
        ),
      );
      seen.push({ job: ctx.job, processed: rows[0]?.processed === true });
    };
    const first = defineJob({
      name: `deliverytest.a${unique()}`,
      queue: 'interactive',
      feature: 'core',
      handler,
    });
    const second = defineJob({
      name: `deliverytest.b${unique()}`,
      queue: 'automation',
      feature: 'core',
      handler,
    });
    onEvent(topic, first);
    onEvent(topic, second);
    const ref = await write(a, topic, { n: 1 });

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(ofJob(ran, first.name)).toEqual([
      { job: first.name, tenantId: a.tenantId, ref, outcome: 'done' },
    ]);
    expect(ofJob(ran, second.name)).toEqual([
      { job: second.name, tenantId: a.tenantId, ref, outcome: 'done' },
    ]);
    // Each job ran once, and neither saw the event processed while it ran.
    expect(seen.map((s) => s.job).sort()).toEqual([first.name, second.name].sort());
    expect(seen.every((s) => !s.processed)).toBe(true);
    expect(await doneJobs(a, ref)).toEqual([first.name, second.name].sort());
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();
  });

  it('runs nothing again for a pointer delivered twice, or in a second run', async () => {
    const topic = `deliverytest.${unique()}.twice`;
    let calls = 0;
    const job = defineJob({
      name: `deliverytest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler() {
        calls++;
      },
    });
    onEvent(topic, job);
    const ref = await write(a, topic);
    await pointAgain(a, ref, topic);

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(ofJob(ran, job.name)).toEqual([
      { job: job.name, tenantId: a.tenantId, ref, outcome: 'done' },
    ]);
    expect(calls).toBe(1);

    expect(await runJobsUntilIdle({ tenantIds: [a.tenantId] })).toEqual([]);
    expect(calls).toBe(1);

    // A pointer that arrives after the job finished starts a run that ends quietly.
    await pointAgain(a, ref, topic);
    const late = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(late).toEqual([{ job: job.name, tenantId: a.tenantId, ref, outcome: 'skipped' }]);
    expect(calls).toBe(1);
  });

  it('calls an outboxHandlers entry as job on.<key> with the argument of tenancy.md §5.4', async () => {
    const prefix = `deliverytest.${unique()}`;
    const exact: OutboxDelivery[] = [];
    const wide: OutboxDelivery[] = [];
    registerOutboxHandlers({
      [`${prefix}.created`]: async (e) => void exact.push(e),
      [`${prefix}.*`]: async (e) => void wide.push(e),
    });
    const ref = await write(a, `${prefix}.created`, { name: 'Ada', n: 2 });

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    const expected = {
      id: ref,
      tenantId: a.tenantId,
      topic: `${prefix}.created`,
      payload: { name: 'Ada', n: 2 },
      attempts: 0,
    };
    expect(exact).toEqual([expected]);
    expect(wide).toEqual([expected]);
    expect(ofJob(ran, `on.${prefix}.created`)).toEqual([
      { job: `on.${prefix}.created`, tenantId: a.tenantId, ref, outcome: 'done' },
    ]);
    expect(await doneJobs(a, ref)).toEqual([`on.${prefix}.*`, `on.${prefix}.created`].sort());
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();
  });

  it('passes attempts as the runs before this one when an entry throws', async () => {
    const topic = `deliverytest.${unique()}.retried`;
    const attempts: number[] = [];
    registerOutboxHandlers({
      [topic]: async (e) => {
        attempts.push(e.attempts);
        if (e.attempts === 0) throw new Error('first run fails');
      },
    });
    const ref = await write(a, topic);
    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(attempts).toEqual([0, 1]);
    expect((await outboxRow(a, ref))?.processed_at).not.toBeNull();
  });

  it('delivers to an outboxHandlers entry keyed job.x what enqueueJob(tx, x) queued, once', async () => {
    const x = `deliverytest.${unique()}`;
    const delivered: OutboxDelivery[] = [];
    registerOutboxHandlers({ [`job.${x}`]: async (e) => void delivered.push(e) });
    const ref = await commitWith(getTenantDb(a.tenantId), (tx) =>
      enqueueJob(tx, x, { invoice: 7 }),
    );

    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    await pointAgain(a, ref, `job.${x}`);
    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(delivered).toEqual([
      { id: ref, tenantId: a.tenantId, topic: `job.${x}`, payload: { invoice: 7 }, attempts: 0 },
    ]);
  });

  it('counts rounds of work, not the jobs of one tenant, against the limit of passes', async () => {
    const topic = `deliverytest.${unique()}.many`;
    const job = defineJob({
      name: `deliverytest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler() {},
    });
    onEvent(topic, job);
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) ids.push(await write(a, topic, { marker: i }));

    // Two passes do the work, the last one finds nothing.
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId], maxPasses: 5 });
    expect(new Set(ofJob(ran, job.name).map((r) => r.ref))).toEqual(new Set(ids));
    expect(ofJob(ran, job.name)).toHaveLength(30);
  });

  it.each([
    ['with an event it writes', false],
    ['inside its queue', true],
  ])(
    'gives up on a job that queues itself for ever, %s',
    async (_, inQueue) => {
      let runs = 0;
      let stop = false;
      const job = defineJob({
        name: `deliverytest.${unique()}`,
        queue: 'interactive',
        feature: 'core',
        async handler() {
          runs++;
          if (stop) return undefined;
          if (inQueue) return { again: { afterSeconds: 0, loop: true } };
          await write(a, topic, {});
          return undefined;
        },
      });
      const topic = `deliverytest.${unique()}.forever`;
      onEvent(topic, job);
      await write(a, topic, {});
      await expect(runJobsUntilIdle({ tenantIds: [a.tenantId], maxPasses: 6 })).rejects.toThrow(
        'still busy after 6 passes',
      );
      expect(runs).toBeGreaterThan(1);
      // Told to stop, it leaves nothing for the next case.
      stop = true;
      await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    },
    30_000,
  );

  it('gives each of two tenants that commit the same topic a job with its own tenant and event', async () => {
    const topic = `deliverytest.${unique()}.shared`;
    const seen: { tenantId: string; event: string | undefined; marker: unknown }[] = [];
    const job = defineJob({
      name: `deliverytest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        seen.push({
          tenantId: ctx.tenantId,
          event: ctx.event?.id,
          marker: (ctx.event?.payload as { marker?: unknown } | undefined)?.marker,
        });
      },
    });
    onEvent(topic, job);
    const inA = await write(a, topic, { marker: 'a' });
    const inB = await write(b, topic, { marker: 'b' });

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId, b.tenantId] });
    expect(ofJob(ran, job.name)).toEqual(
      expect.arrayContaining([
        { job: job.name, tenantId: a.tenantId, ref: inA, outcome: 'done' },
        { job: job.name, tenantId: b.tenantId, ref: inB, outcome: 'done' },
      ]),
    );
    expect(ofJob(ran, job.name)).toHaveLength(2);
    expect(seen).toHaveLength(2);
    expect(seen).toEqual(
      expect.arrayContaining([
        { tenantId: a.tenantId, event: inA, marker: 'a' },
        { tenantId: b.tenantId, event: inB, marker: 'b' },
      ]),
    );
  });

  it('settles events nobody takes in one @settle job per tenant', async () => {
    const topic = `deliverytest.${unique()}.nobody`;
    const inA = [await write(a, topic), await write(a, topic), await write(a, topic)];
    const inB = [await write(b, topic), await write(b, topic)];

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId, b.tenantId] });
    const settles = ofJob(ran, '@settle');
    expect(settles.map((r) => r.tenantId).sort()).toEqual([a.tenantId, b.tenantId].sort());
    expect(settles.every((r) => r.ref === null && r.outcome === 'done')).toBe(true);
    expect(ran.filter((r) => r.job !== '@settle')).toEqual([]);
    for (const id of inA) expect((await outboxRow(a, id))?.processed_at).not.toBeNull();
    for (const id of inB) expect((await outboxRow(b, id))?.processed_at).not.toBeNull();
  });

  it('settles the events that handlers wrote themselves, also when several jobs of one tenant ran', async () => {
    const topic = `deliverytest.${unique()}.created`;
    const effect = `deliverytest.${unique()}.effect`;
    let runs = 0;
    const job = defineJob({
      name: `deliverytest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        runs++;
        // Nobody takes `effect`: it is settled by a later dispatch pass of the same run.
        await ctx.commit({
          actor: ctx.actor,
          action: 'deliverytest.effect',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async () => null,
          audit: () => ({}),
          events: () => [{ topic: effect, payload: {} }],
        });
      },
    });
    onEvent(topic, job);
    // More jobs than one pass takes for a tenant (on `interactive` 20 fetches of two), so the tenant's
    // first `@settle` job waits behind them. With 40 or fewer this case would prove nothing.
    const jobs = 60;
    for (let i = 0; i < jobs; i++) await write(a, topic);

    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(runs).toBe(jobs);
    expect(ofJob(ran, job.name).map((r) => r.outcome)).toEqual(Array(jobs).fill('done'));
    const [events] = await inTenant<{ n: number; open: number }>(
      a,
      `select count(*)::int as n, count(*) filter (where processed_at is null)::int as open
         from tenant.outbox where topic = $1`,
      [effect],
    );
    expect(events).toEqual({ n: jobs, open: 0 });
    const pointers = await withConn('dispatch', 'tenant', (c) =>
      c.query('select 1 from jobs.due where tenant_id = $1::uuid and topic = $2', [
        a.tenantId,
        effect,
      ]),
    );
    expect(pointers).toEqual([]);
  }, 30_000);

  it('records a job that throws on every attempt as one failure, with attempts 10 on its event', async () => {
    let runs = 0;
    const job = defineJob({
      name: `deliverytest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler() {
        runs++;
        throw new Error('always fails');
      },
    });
    const ref = await commitWith(getTenantDb(failing.tenantId), (tx) => enqueueJob(tx, job, {}));

    const ran = await runJobsUntilIdle({ tenantIds: [failing.tenantId] });
    // Interactive: five attempts (design 2.5), retried at once by the scratch queue.
    expect(runs).toBe(5);
    expect(ofJob(ran, job.name).map((r) => r.outcome)).toEqual(Array(5).fill('failed'));
    expect(await outboxRow(failing, ref)).toMatchObject({ processed_at: null, attempts: 10 });

    const product = await openQueue();
    try {
      const { rows } = await product.failures.list({ tenantId: failing.tenantId });
      expect(rows).toEqual([
        expect.objectContaining({
          queue: 'interactive',
          job: job.name,
          tenantId: failing.tenantId,
          outboxId: ref,
          attempts: 5,
          code: 'error',
          state: 'open',
        }),
      ]);
    } finally {
      await product.close({ timeoutMs: 1000 });
    }
    // Nothing more happens in a second run.
    expect(await runJobsUntilIdle({ tenantIds: [failing.tenantId] })).toEqual([]);
    expect(runs).toBe(5);
  }, 30_000);
});
