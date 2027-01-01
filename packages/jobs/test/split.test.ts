// T02AS10: the queue per tenant database, under `pnpm test:split` (tenant databases `main` and
// `b`; with one database the file is skipped). A tenant of database `b` writes its pointer into
// `b`'s `jobs.due`; the dispatcher of `b`'s queue turns it into a job of `b`'s queue, and the
// dispatcher of `main` never sees it. `runJobsUntilIdle` reaches the tenants of every database.
import type { Actor, TenantWriteTx } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defineJob, dispatchOnce, onEvent, runJob } from '../src/index.ts';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
});

const unique = () => newId().replaceAll('-', '');
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });
const split = tenantDatabases().length > 1;

/** One outbox row of `topic` in tenant `t`, written by `commitChange`; resolves to its id. */
function write(t: TestTenant, topic: string): Promise<string> {
  return commitChange(getTenantDb(t.tenantId), {
    actor: actor(),
    action: 'splittest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx: TenantWriteTx) => writeEvent(tx, { topic, payload: {} }),
    audit: () => ({}),
    events: () => [{ topic: 'splittest.noise', payload: {} }],
  });
}

/** The pointers of tenant `t` in the `jobs.due` of its own database. */
function pointersOf(t: TestTenant): Promise<{ outbox_id: string }[]> {
  return withConn('dispatch', t.target, (c) =>
    c.query<{ outbox_id: string }>(
      'select outbox_id::text from jobs.due where tenant_id = $1::uuid',
      [t.tenantId],
    ),
  );
}

describe.skipIf(!split)('one queue per tenant database (pnpm test:split)', () => {
  let plan: string;
  let a: TestTenant;
  let b: TestTenant;
  const scratch: ScratchQueue[] = [];

  beforeAll(async () => {
    plan = `splittestplan${unique().slice(0, 12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    a = await createTestTenant({ planKey: plan });
    b = await createTestTenant({ planKey: plan, database: 'b' });
  }, 30_000);
  afterAll(async () => {
    await closeJobsHarness();
    for (const s of scratch) await s.drop();
    for (const t of [a, b].filter(Boolean)) {
      await withConn('dispatch', t.target, async (c) => {
        await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
        await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
      });
      await purgeTenant(t.tenantId);
    }
  }, 30_000);
  afterEach(() => resetJobs());

  it("dispatches a tenant of database b from b's pointers into b's queue only", async () => {
    const main = await scratchQueue({ databaseId: 'main', retryDelay: 0 });
    scratch.push(main);
    const other = await scratchQueue({ databaseId: 'b', retryDelay: 0 });
    scratch.push(other);
    const seen: { tenantId: string; event: string | undefined }[] = [];
    const job = defineJob({
      name: `splittest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        seen.push({ tenantId: ctx.tenantId, event: ctx.event?.id });
      },
    });
    const topic = `splittest.${unique()}.made`;
    onEvent(topic, job);
    const inA = await write(a, topic);
    const inB = await write(b, topic);
    expect((await pointersOf(b)).map((p) => p.outbox_id)).toContain(inB);
    expect((await pointersOf(a)).map((p) => p.outbox_id)).not.toContain(inB);

    const tenantIds = [a.tenantId, b.tenantId];
    const fromMain = await dispatchOnce(main.queue, { tenantIds, workerIds: [] });
    const fromB = await dispatchOnce(other.queue, { tenantIds, workerIds: [] });
    // Each pass claims the two pointers of its own database only (the event and the noise).
    expect(fromMain.claimed).toBe(2);
    expect(fromB.claimed).toBe(2);

    const jobsOf = async (queue: Queue) => {
      const jobs = await queue.fetch('interactive', { batchSize: 50 });
      return jobs.filter((j) => (j.data as { job: string }).job === job.name);
    };
    const inMain = await jobsOf(main.queue);
    const inOther = await jobsOf(other.queue);
    expect(inMain.map((j) => j.data)).toEqual([
      { v: 1, job: job.name, tenantId: a.tenantId, ref: inA, n: 0 },
    ]);
    expect(inOther.map((j) => j.data)).toEqual([
      { v: 1, job: job.name, tenantId: b.tenantId, ref: inB, n: 0 },
    ]);
    for (const j of inMain) expect(await runJob(j, { queue: main.queue })).toBe('done');
    for (const j of inOther) expect(await runJob(j, { queue: other.queue })).toBe('done');
    expect(seen).toEqual(
      expect.arrayContaining([
        { tenantId: a.tenantId, event: inA },
        { tenantId: b.tenantId, event: inB },
      ]),
    );
    expect(seen).toHaveLength(2);
    expect(await pointersOf(a)).toEqual([]);
    expect(await pointersOf(b)).toEqual([]);
  }, 30_000);

  it('runJobsUntilIdle runs the jobs of a tenant of database b', async () => {
    const seen: string[] = [];
    const job = defineJob({
      name: `splittest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        seen.push(ctx.tenantId);
      },
    });
    const topic = `splittest.${unique()}.harness`;
    onEvent(topic, job);
    const ref = await write(b, topic);

    const ran = await runJobsUntilIdle({ tenantIds: [b.tenantId] });
    expect(ran.filter((r) => r.job === job.name)).toEqual([
      { job: job.name, tenantId: b.tenantId, ref, outcome: 'done' },
    ]);
    expect(seen).toEqual([b.tenantId]);
    expect(await pointersOf(b)).toEqual([]);
  }, 30_000);
});
