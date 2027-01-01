// T02AS15: rebuild (docs/design/part-02.md section 2.12). Events of three tenants: some processed,
// some with `attempts` 10, one delayed, one staff job (`job.staff.*`) written as the admin role.
// The scratch queue's jobs are emptied (as the migrator) and the tenants' pointers deleted (as
// `erp_dispatch`), as if the queue were lost. `rebuildPointers` then a worker deliver every
// unprocessed event with `attempts < 10` exactly once and nothing else; the staff row gets its
// pointer only with `role: 'admin'`; a second rebuild and worker run change nothing; `tenantId`
// touches one tenant only.
import type { Actor, Change, OutboxEvent, TenantWriteTx } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type DrainOptions,
  type DrainResult,
  defineJob,
  dispatchOnce,
  drainOnce,
  type JobDef,
  onEvent,
  rebuildPointers,
} from '../src/index.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  vi.restoreAllMocks();
});

const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });
const DELAY_MS = 4_000;

/** A change that writes `event` with `writeEvent` and resolves to its outbox id. */
function writing(event: OutboxEvent): Change<string> {
  return {
    actor: actor(),
    action: 'rebuildtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx: TenantWriteTx) => writeEvent(tx, event),
    audit: () => ({}),
    events: () => [{ topic: 'rebuildtest.noise', payload: {} }],
  };
}

describe('rebuildPointers', () => {
  const suffix = newId().replaceAll('-', '').slice(-12);
  const topic = `rebuildtest.${suffix}.made`;
  const effectTopic = `rebuildtest.${suffix}.effect`;
  const build = `rebuildtest-${suffix}`;
  let scratch: ScratchQueue;
  let queue: Queue;
  let tenants: TestTenant[];
  let job: JobDef;
  let staffJob: JobDef;
  const staffRuns: string[] = [];
  // tenant id -> outbox ids by kind
  const events = new Map<
    string,
    { pending: string[]; processed: string[]; failed: string[]; delayed: string[] }
  >();
  let staffRef: string;

  const ids = () => tenants.map((t) => t.tenantId);

  /** Runs one statement as the admin role inside tenant `t`. */
  const asAdmin = async <R extends Record<string, unknown>>(
    t: TestTenant,
    text: string,
    params: unknown[],
  ): Promise<R[]> =>
    withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<R>(text, params);
      await c.query('commit');
      return rows;
    });

  /** The effects committed per event of tenant `t`: outbox id -> count. */
  const effects = async (t: TestTenant): Promise<Map<string, number>> => {
    const rows = await asAdmin<{ ref: string; n: number }>(
      t,
      `select payload->>'ref' as ref, count(*)::int as n from tenant.outbox
        where tenant_id = $1::uuid and topic = $2 group by 1`,
      [t.tenantId, effectTopic],
    );
    return new Map(rows.map((r) => [r.ref, r.n]));
  };

  /** The pointers of tenant `t`. */
  const pointers = (t: TestTenant) =>
    withConn('dispatch', t.target, (c) =>
      c.query<{ outbox_id: string; topic: string; run_at: Date }>(
        'select outbox_id::text, topic, run_at from jobs.due where tenant_id = $1::uuid',
        [t.tenantId],
      ),
    );

  /**
   * Moves the event `id` of tenant `t` and its pointer back by `ms`, as if that much time had
   * passed since it was written: the database's clock says when both are due.
   */
  const age = async (t: TestTenant, id: string, ms: number): Promise<void> => {
    const back = `- make_interval(secs => $3::float8 / 1000)`;
    const events = await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query(
        `update tenant.outbox set available_at = available_at ${back}
          where tenant_id = $1::uuid and id = $2::uuid returning id`,
        [t.tenantId, id, ms],
      );
      await c.query('commit');
      return rows;
    });
    const due = await withConn('dispatch', t.target, (c) =>
      c.query(
        `update jobs.due set run_at = run_at ${back}
          where tenant_id = $1::uuid and outbox_id = $2::uuid returning seq`,
        [t.tenantId, id, ms],
      ),
    );
    expect([events.length, due.length]).toEqual([1, 1]);
  };

  /** The `jobs.rebuild` audit rows of tenant `t`. */
  const rebuildAudits = async (t: TestTenant) =>
    (
      await asAdmin<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.audit_log
          where tenant_id = $1::uuid and action = 'jobs.rebuild' and object_kind = 'jobs'
            and object_id = $1::text and request_id = 'jobs:rebuild'`,
        [t.tenantId],
      )
    )[0]?.n ?? 0;

  /** The jobs in the scratch queue's job table. */
  const queuedJobs = async () =>
    (
      await withConn('dispatch', 'tenant', (c) =>
        c.query<{ n: number }>(`select count(*)::int as n from ${scratch.schema}.job`),
      )
    )[0]?.n ?? 0;

  const drain = (options: Partial<DrainOptions>): Promise<DrainResult> =>
    drainOnce({
      budgetMs: 15_000,
      role: 'client',
      kind: 'worker',
      queues: ['interactive', 'automation', 'bulk', 'pdf'],
      dispatch: true,
      build,
      workerIds: [],
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: ids(),
      superviseIntervalSeconds: 1,
      ...options,
    });

  /** The worker: client and staff passes until a pass of both finds nothing; resolves to the jobs run. */
  const work = async (): Promise<number> => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    let total = 0;
    try {
      for (let pass = 0; pass < 20; pass++) {
        const client = await drain({});
        const staff = await drain({
          role: 'admin',
          kind: 'staff',
          queues: ['staff'],
          dispatch: false,
        });
        total += client.jobs + staff.jobs;
        if (client.dispatched === 0 && client.jobs === 0 && staff.jobs === 0) return total;
      }
    } finally {
      log.mockRestore();
    }
    throw new Error('the worker is still busy after 20 passes');
  };

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0 });
    queue = scratch.queue;
    const plan = `rebuildtestplan${suffix}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    tenants = [];
    for (let i = 0; i < 3; i++) tenants.push(await createTestTenant({ planKey: plan }));

    job = defineJob({
      name: `rebuildtest.${suffix}.job`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        await ctx.commit({
          actor: ctx.actor,
          action: 'rebuildtest.effect',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async () => null,
          audit: () => ({}),
          events: () => [{ topic: effectTopic, payload: { ref: ctx.event?.id ?? null } }],
        });
      },
    });
    onEvent(topic, job);
    // A staff job of the test only (staff code defines the real ones in packages/server-admin).
    const staffName = `staff.rebuildtest.${suffix}`;
    staffJob = defineJob({
      name: staffName,
      queue: 'staff',
      feature: 'admin.core',
      async handler(ctx) {
        staffRuns.push(ctx.event?.id ?? '');
      },
    });
  }, 30_000);

  afterAll(async () => {
    if (tenants) {
      await withConn('dispatch', 'tenant', async (c) => {
        await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids()]);
        await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids()]);
        await c.query('delete from jobs.workers where build = $1', [build]);
      });
      for (const t of tenants) await purgeTenant(t.tenantId);
    }
    await scratch?.drop();
  }, 30_000);

  it('delivers every unprocessed event with attempts < 10 once after the queue is lost', async () => {
    const [a, b, c] = tenants as [TestTenant, TestTenant, TestTenant];
    const write = (t: TestTenant, event: OutboxEvent, role: 'client' | 'admin' = 'client') =>
      commitChange(getTenantDb(t.tenantId, role), writing(event));
    for (const t of tenants) {
      const mine = { pending: [], processed: [], failed: [], delayed: [] } as {
        pending: string[];
        processed: string[];
        failed: string[];
        delayed: string[];
      };
      events.set(t.tenantId, mine);
      for (let i = 0; i < 2; i++) mine.pending.push(await write(t, { topic, payload: {} }));
      mine.processed.push(await write(t, { topic, payload: {} }));
      mine.failed.push(await write(t, { topic, payload: {} }));
    }
    const ofA = events.get(a.tenantId);
    ofA?.delayed.push(
      await write(a, { topic, payload: {}, availableAt: new Date(Date.now() + DELAY_MS) }),
    );
    staffRef = await write(a, { topic: `job.${staffJob.name}`, payload: {} }, 'admin');
    for (const t of tenants) {
      const mine = events.get(t.tenantId);
      await asAdmin(
        t,
        `update tenant.outbox set processed_at = now()
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [t.tenantId, mine?.processed],
      );
      await asAdmin(
        t,
        `update tenant.outbox set attempts = 10
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [t.tenantId, mine?.failed],
      );
    }

    // The queue had the work, then it was lost: its jobs emptied, the pointers gone.
    await dispatchOnce(queue, { tenantIds: ids(), workerIds: [] });
    expect(await queuedJobs()).toBeGreaterThan(0);
    await withConn('migrator', 'tenant', (conn) => conn.query(`delete from ${scratch.schema}.job`));
    await withConn('dispatch', 'tenant', (conn) =>
      conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids()]),
    );
    expect(await queuedJobs()).toBe(0);

    // `tenantId` touches one tenant only.
    const one = await rebuildPointers({ tenantId: a.tenantId });
    expect(one.tenants).toBe(1);
    const pointedA = await pointers(a);
    // One pointer per row, and the one of the change's own event `jobs.rebuilt`.
    expect(pointedA.filter((p) => p.topic === 'jobs.rebuilt')).toHaveLength(1);
    expect(pointedA.length).toBe(one.pointers + 1);
    expect(await pointers(b)).toEqual([]);
    expect(await pointers(c)).toEqual([]);
    expect(await rebuildAudits(a)).toBe(1);
    expect(await rebuildAudits(b)).toBe(0);
    expect(await rebuildAudits(c)).toBe(0);
    const pointed = new Set(pointedA.map((p) => p.outbox_id));
    for (const id of [...(ofA?.pending ?? []), ...(ofA?.delayed ?? [])]) {
      expect(pointed.has(id)).toBe(true);
    }
    for (const id of [...(ofA?.processed ?? []), ...(ofA?.failed ?? []), staffRef]) {
      expect(pointed.has(id)).toBe(false);
    }
    // The delayed event's pointer is due when the event is, not before.
    const delayed = pointedA.find((p) => p.outbox_id === ofA?.delayed[0]);
    expect(new Date(delayed?.run_at as Date).getTime()).toBeGreaterThan(Date.now() + 1_000);

    // The tenants of a database that a switch-over lost are left out.
    expect(
      await rebuildPointers({
        tenantIds: [b.tenantId, c.tenantId],
        exceptDatabases: [b.databaseId],
      }),
    ).toEqual({ tenants: 0, pointers: 0 });
    const rest = await rebuildPointers({ tenantIds: [b.tenantId, c.tenantId] });
    expect(rest.tenants).toBe(2);
    const staff = await rebuildPointers({ tenantIds: ids(), role: 'admin' });
    expect(staff).toEqual({ tenants: 1, pointers: 1 });
    const staffPointers = (await pointers(a)).filter((p) => p.outbox_id === staffRef);
    expect(staffPointers).toEqual([
      expect.objectContaining({ outbox_id: staffRef, topic: `job.${staffJob.name}` }),
    ]);

    await age(a, ofA?.delayed[0] as string, DELAY_MS);
    expect(await work()).toBeGreaterThan(0);
    for (const t of tenants) {
      const mine = events.get(t.tenantId);
      const counted = await effects(t);
      for (const id of [...(mine?.pending ?? []), ...(mine?.delayed ?? [])]) {
        expect(counted.get(id)).toBe(1);
      }
      for (const id of [...(mine?.processed ?? []), ...(mine?.failed ?? [])]) {
        expect(counted.has(id)).toBe(false);
      }
    }
    expect(staffRuns).toEqual([staffRef]);

    // A second rebuild and worker run change nothing.
    const auditsBefore = await Promise.all(tenants.map(rebuildAudits));
    expect(await rebuildPointers({ tenantIds: ids() })).toEqual({ tenants: 0, pointers: 0 });
    expect(await rebuildPointers({ tenantIds: ids(), role: 'admin' })).toEqual({
      tenants: 0,
      pointers: 0,
    });
    expect(await Promise.all(tenants.map(rebuildAudits))).toEqual(auditsBefore);
    for (const t of tenants) expect(await pointers(t)).toEqual([]);
    expect(await work()).toBe(0);
    for (const t of tenants) {
      const mine = events.get(t.tenantId);
      const counted = await effects(t);
      for (const id of [...(mine?.pending ?? []), ...(mine?.delayed ?? [])]) {
        expect(counted.get(id)).toBe(1);
      }
    }
    expect(staffRuns).toEqual([staffRef]);
  }, 90_000);

  it('rejects a tenant id that is not a UUID', async () => {
    await expect(rebuildPointers({ tenantId: 'not-a-uuid' })).rejects.toThrow(TypeError);
    await expect(rebuildPointers({ tenantIds: ['x'] })).rejects.toThrow(TypeError);
  });
});
