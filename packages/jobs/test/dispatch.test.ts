// T02AS08: one dispatch pass (docs/design/part-02.md sections 2.2 to 2.5, 4 "One dispatch pass"),
// on a scratch queue with this file's own tenants: pointers of `jobs.due` become queue jobs that
// carry the pointer's tenant and outbox id, staff jobs go to queue `staff`, unknown jobs stay and
// then fail, and events nobody takes are settled unless two builds are alive.
import type { Actor, Json, TenantDb } from '@erp/db';
import { commitChange, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue, type Queue, type QueueJob, type QueueName, WORK_QUEUES } from '@erp/db/queue';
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
  configureJobs,
  DISPATCH_MAX_TRIES,
  defineJob,
  dispatchOnce,
  onEvent,
  registerOutboxHandlers,
} from '../src/index.ts';
import { resetJobs } from '../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const unique = () => newId().replaceAll('-', '');
const noop = async () => {};
const actor = (): Actor => ({ userId: null, staffId: newId(), requestId: newId() });

/** Writes one outbox row of `topic` (and its pointer) in `db`; resolves to its id. */
function writeTopic(db: TenantDb, topic: string, payload: Json = {}): Promise<string> {
  return commitChange(db, {
    actor: actor(),
    action: 'dispatchtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic, payload }),
    audit: () => ({}),
    // The change's own event: a topic nobody takes, settled like any other.
    events: () => [{ topic: 'dispatchtest.noise', payload: {} }],
  });
}

const write = (t: TestTenant, topic: string, payload: Json = {}) =>
  writeTopic(getTenantDb(t.tenantId), topic, payload);

interface PointerRow {
  seq: string;
  tenant_id: string;
  outbox_id: string;
  topic: string;
  tries: number;
}

/** The pointers of `outboxId`, read as erp_dispatch. */
function pointersOf(outboxId: string): Promise<PointerRow[]> {
  return withConn('dispatch', 'tenant', (c) =>
    c.query<PointerRow & Record<string, unknown>>(
      `select seq::text as seq, tenant_id::text as tenant_id, outbox_id::text as outbox_id,
              topic, tries
         from jobs.due where outbox_id = $1::uuid order by seq`,
      [outboxId],
    ),
  );
}

/** Makes the pointers of `outboxId` due now, optionally with `tries` claims behind them. */
function makeDue(outboxId: string, tries?: number): Promise<unknown> {
  return withConn('dispatch', 'tenant', (c) =>
    c.query(
      `update jobs.due set run_at = now(), tries = coalesce($2::int, tries)
        where outbox_id = $1::uuid`,
      [outboxId, tries ?? null],
    ),
  );
}

describe('dispatchOnce', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let a: TestTenant;
  let b: TestTenant;
  const workers: string[] = [];

  /** Every ready job of `name` in the scratch queue, completed so the queue stays empty. */
  async function take(name: QueueName): Promise<QueueJob[]> {
    const out: QueueJob[] = [];
    for (;;) {
      const jobs = await queue.fetch(name, { batchSize: 50 });
      if (jobs.length === 0) return out;
      for (const j of jobs) await queue.complete(name, j.id);
      out.push(...jobs);
    }
  }

  beforeAll(async () => {
    scratch = await scratchQueue();
    queue = scratch.queue;
    a = await createTestTenant();
    b = await createTestTenant();
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.workers where id = any($1::uuid[])', [workers]);
      await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [
        [a?.tenantId, b?.tenantId].filter(Boolean),
      ]);
      await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [
        [a?.tenantId, b?.tenantId].filter(Boolean),
      ]);
    });
    for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
  }, 30_000);
  afterEach(async () => {
    resetJobs();
    configureJobs({});
    // Leave no pointer of this file due and no job in the scratch queue for the next test.
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [[a.tenantId, b.tenantId]]),
    );
    for (const name of [...WORK_QUEUES, 'dead'] as QueueName[]) await take(name);
  });

  it('sends one queue job per subscribed job with the pointer tenant and outbox id, then deletes the pointer', async () => {
    const topic = `dispatchtest.${unique()}.created`;
    const first = defineJob({
      name: `dispatchtest.a${unique()}`,
      queue: 'interactive',
      feature: 'core',
      handler: noop,
    });
    const second = defineJob({
      name: `dispatchtest.b${unique()}`,
      queue: 'automation',
      feature: 'core',
      handler: noop,
    });
    onEvent(topic, first);
    onEvent('dispatchtest.*', second);
    const inA = await write(a, topic);
    const inB = await write(b, topic);
    expect(await pointersOf(inA)).toHaveLength(1);

    const counts = await dispatchOnce(queue, {
      tenantIds: [a.tenantId, b.tenantId],
      workerIds: [],
    });
    // Two events of `topic` (two jobs each) and two noise events (taken by `dispatchtest.*`).
    expect(counts).toMatchObject({ claimed: 4, failed: 0, left: 0, settled: 0, deleted: 4 });
    expect(counts.sent).toBe(6);

    const interactive = (await take('interactive')).map((j) => j.data);
    const automation = (await take('automation')).map((j) => j.data);
    expect(interactive).toEqual(
      expect.arrayContaining([
        { v: 1, job: first.name, tenantId: a.tenantId, ref: inA, n: 0 },
        { v: 1, job: first.name, tenantId: b.tenantId, ref: inB, n: 0 },
      ]),
    );
    expect(interactive).toHaveLength(2);
    expect(automation).toEqual(
      expect.arrayContaining([
        { v: 1, job: second.name, tenantId: a.tenantId, ref: inA, n: 0 },
        { v: 1, job: second.name, tenantId: b.tenantId, ref: inB, n: 0 },
      ]),
    );
    expect(automation).toHaveLength(4);
    expect(await pointersOf(inA)).toEqual([]);
    expect(await pointersOf(inB)).toEqual([]);
  });

  it('claims only the pointers of the tenants it is given', async () => {
    const topic = `dispatchtest.${unique()}.only`;
    onEvent(
      topic,
      defineJob({
        name: `dispatchtest.${unique()}`,
        queue: 'interactive',
        feature: 'core',
        handler: noop,
      }),
    );
    const inA = await write(a, topic);
    const inB = await write(b, topic);
    const counts = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(counts.claimed).toBe(2);
    expect(await pointersOf(inA)).toEqual([]);
    expect(await pointersOf(inB)).toMatchObject([{ tries: 0 }]);
    const sent = await take('interactive');
    expect(sent.map((j) => (j.data as { tenantId: string }).tenantId)).toEqual(
      expect.arrayContaining([a.tenantId]),
    );
    expect(sent.every((j) => (j.data as { tenantId: string }).tenantId === a.tenantId)).toBe(true);
  });

  it('queues one job for a pointer delivered twice and deletes both pointers', async () => {
    const topic = `dispatchtest.${unique()}.twice`;
    const job = defineJob({
      name: `dispatchtest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      handler: noop,
    });
    onEvent(topic, job);
    const ref = await write(a, topic);
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `insert into jobs.due (tenant_id, outbox_id, topic)
         select tenant_id, outbox_id, topic from jobs.due where outbox_id = $1::uuid`,
        [ref],
      ),
    );
    expect(await pointersOf(ref)).toHaveLength(2);
    const counts = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(counts.duplicates).toBe(1);
    expect(await pointersOf(ref)).toEqual([]);
    const sent = (await take('interactive')).filter((j) => (j.data as { ref: string }).ref === ref);
    expect(sent.map((j) => j.data)).toEqual([
      { v: 1, job: job.name, tenantId: a.tenantId, ref, n: 0 },
    ]);
  });

  it('sends a pointer job.staff.<name> to queue staff, though this process does not know the job', async () => {
    const name = `staff.dispatchtest.${unique()}`;
    // Only the admin role may write such a pointer (tenancy.md §1.4).
    const ref = await writeTopic(getTenantDb(a.tenantId, 'admin'), `job.${name}`);
    const counts = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(counts.failed).toBe(0);
    expect(await pointersOf(ref)).toEqual([]);
    expect((await take('staff')).map((j) => j.data)).toEqual([
      { v: 1, job: name, tenantId: a.tenantId, ref, n: 0 },
    ]);
    const elsewhere = (await take('interactive')).filter(
      (j) => (j.data as { job: string }).job === name,
    );
    expect(elsewhere).toEqual([]);
  });

  it('leaves an unknown job.<name> for a later build, and after 10 claims records unknown_job', async () => {
    const name = `dispatchtest.${unique()}`;
    const ref = await write(a, `job.${name}`);
    const first = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(first.left).toBe(1);
    expect(await pointersOf(ref)).toMatchObject([{ tries: 1 }]);
    // A claimed pointer is not due for 60 seconds.
    expect((await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] })).claimed).toBe(0);

    await makeDue(ref, DISPATCH_MAX_TRIES - 2);
    expect((await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] })).left).toBe(1);
    expect(await pointersOf(ref)).toMatchObject([{ tries: DISPATCH_MAX_TRIES - 1 }]);

    await makeDue(ref);
    const last = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(last).toMatchObject({ claimed: 1, failed: 1, deleted: 1, sent: 0 });
    expect(await pointersOf(ref)).toEqual([]);
    const product = await openQueue();
    try {
      const { rows } = await product.failures.list({ tenantId: a.tenantId });
      expect(rows.filter((r) => r.outboxId === ref)).toEqual([
        expect.objectContaining({
          job: name,
          queue: 'interactive',
          tenantId: a.tenantId,
          outboxId: ref,
          attempts: DISPATCH_MAX_TRIES,
          code: 'unknown_job',
          state: 'open',
        }),
      ]);
    } finally {
      await product.close({ timeoutMs: 1000 });
    }
    // No queue job was ever sent for it.
    for (const n of WORK_QUEUES) {
      const sent = (await take(n)).filter((j) => (j.data as { job: string }).job === name);
      expect(sent).toEqual([]);
    }
  });

  it('settles events nobody takes with one @settle job per tenant', async () => {
    const topic = `dispatchtest.${unique()}.nobody`;
    const inA = [await write(a, topic), await write(a, topic), await write(a, topic)];
    const inB = [await write(b, topic), await write(b, topic)];
    const counts = await dispatchOnce(queue, {
      tenantIds: [a.tenantId, b.tenantId],
      workerIds: [],
    });
    // Five events and five noise events.
    expect(counts).toMatchObject({ claimed: 10, settled: 10, sent: 2, deleted: 10, left: 0 });
    const settles = await take('interactive');
    expect(settles).toHaveLength(2);
    const byTenant = new Map(
      settles.map((j) => {
        const d = j.data as { job: string; tenantId: string; ref: null; refs: string[] };
        expect(d.job).toBe('@settle');
        expect(d.ref).toBeNull();
        return [d.tenantId, d.refs] as const;
      }),
    );
    expect(byTenant.get(a.tenantId)).toEqual(expect.arrayContaining(inA));
    expect(byTenant.get(a.tenantId)).toHaveLength(6);
    expect(byTenant.get(b.tenantId)).toEqual(expect.arrayContaining(inB));
    expect(byTenant.get(b.tenantId)).toHaveLength(4);
  });

  it('leaves events nobody takes while two builds are alive', async () => {
    const one = newId();
    const two = newId();
    workers.push(one, two);
    await queue.beat({
      id: one,
      kind: 'worker',
      queues: ['interactive'],
      build: `build-${unique()}`,
    });
    await queue.beat({
      id: two,
      kind: 'drain',
      queues: ['interactive'],
      build: `build-${unique()}`,
    });
    const topic = `dispatchtest.${unique()}.nobody`;
    const ref = await write(a, topic);

    const counts = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [one, two] });
    expect(counts).toMatchObject({ claimed: 2, settled: 0, sent: 0, left: 2, deleted: 0 });
    expect(await pointersOf(ref)).toMatchObject([{ tries: 1 }]);
    expect(await take('interactive')).toEqual([]);

    // With one build alive the same pointers are settled.
    await withConn('dispatch', 'tenant', (c) =>
      c.query('update jobs.due set run_at = now() where tenant_id = $1::uuid', [a.tenantId]),
    );
    const after = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [one] });
    expect(after).toMatchObject({ claimed: 2, settled: 2, sent: 1, left: 0, deleted: 2 });
    expect(await pointersOf(ref)).toEqual([]);
    const [settle] = await take('interactive');
    expect((settle?.data as { refs?: string[] } | undefined)?.refs).toContain(ref);
  });

  it('deletes only the pointers whose jobs were all sent when a send fails, and passes the error on', async () => {
    const sentTopic = `dispatchtest.${unique()}.sent`;
    const halfTopic = `dispatchtest.${unique()}.half`;
    const first = defineJob({
      name: `dispatchtest.a${unique()}`,
      queue: 'interactive',
      feature: 'core',
      handler: noop,
    });
    const second = defineJob({
      name: `dispatchtest.b${unique()}`,
      queue: 'automation',
      feature: 'core',
      handler: noop,
    });
    onEvent(sentTopic, first);
    onEvent(halfTopic, first);
    onEvent(halfTopic, second);
    // In pointer order: `sent`, its noise, `half`, its noise.
    const sent = await write(a, sentTopic);
    const half = await write(a, halfTopic);

    // The queue fails while it sends the second job of `half`.
    const broken: Queue = Object.create(queue);
    broken.send = async (name, data, options) => {
      if (data.job === second.name) throw new Error('the queue is away');
      return queue.send(name, data, options);
    };
    await expect(dispatchOnce(broken, { tenantIds: [a.tenantId], workerIds: [] })).rejects.toThrow(
      'the queue is away',
    );
    // `sent` had its one job sent: its pointer is gone. `half` had one of two: its pointer stays,
    // and so does every pointer the pass had not reached (the noise events are not settled).
    expect(await pointersOf(sent)).toEqual([]);
    expect(await pointersOf(half)).toMatchObject([{ tries: 1 }]);
    const left = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ n: number }>('select count(*)::int as n from jobs.due where tenant_id = $1::uuid', [
        a.tenantId,
      ]),
    );
    expect(left[0]?.n).toBe(3);

    // The next pass (the pointers are due again after 60 seconds) sends what is missing; the job
    // that was sent before and still waits is not queued twice.
    await withConn('dispatch', 'tenant', (c) =>
      c.query('update jobs.due set run_at = now() where tenant_id = $1::uuid', [a.tenantId]),
    );
    const again = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(again).toMatchObject({ claimed: 3, duplicates: 1, settled: 2, left: 0, deleted: 3 });
    expect(await pointersOf(half)).toEqual([]);
    const ofFirst = (await take('interactive'))
      .map((j) => j.data as { job: string; ref: string | null })
      .filter((d) => d.job === first.name);
    expect(ofFirst.map((d) => d.ref).sort()).toEqual([sent, half].sort());
    expect((await take('automation')).map((j) => j.data)).toEqual([
      { v: 1, job: second.name, tenantId: a.tenantId, ref: half, n: 0 },
    ]);
  });

  it('leaves events nobody takes while an @settle job of the tenant still waits, and settles them later', async () => {
    const topic = `dispatchtest.${unique()}.nobody`;
    const early = await write(a, topic);
    const first = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(first).toMatchObject({ claimed: 2, settled: 2, sent: 1, deleted: 2 });

    // The first @settle job is not taken yet: the ids of a later event are not in it.
    const late = await write(a, topic);
    const second = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(second).toMatchObject({ claimed: 2, settled: 0, sent: 0, left: 2, deleted: 0 });
    expect(await pointersOf(late)).toMatchObject([{ tries: 1 }]);

    const [waiting, ...others] = await take('interactive');
    expect(others).toEqual([]);
    const refs = (waiting?.data as { refs?: string[] } | undefined)?.refs;
    expect(refs).toContain(early);
    expect(refs).not.toContain(late);

    await withConn('dispatch', 'tenant', (c) =>
      c.query('update jobs.due set run_at = now() where tenant_id = $1::uuid', [a.tenantId]),
    );
    const third = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(third).toMatchObject({ claimed: 2, settled: 2, sent: 1, left: 0, deleted: 2 });
    expect(await pointersOf(late)).toEqual([]);
    const [settle] = await take('interactive');
    expect((settle?.data as { refs?: string[] } | undefined)?.refs).toContain(late);
  });

  it('goes on past a subscribed job whose name the queue refuses, and records bad_data after 10 claims', async () => {
    // An `on.<key>` job of more than 200 characters: the registry takes it, the queue does not.
    const longTopic = `dispatchtest.${unique()}.${'x'.repeat(200)}`;
    registerOutboxHandlers({ [longTopic]: noop });
    const goodTopic = `dispatchtest.${unique()}.good`;
    const good = defineJob({
      name: `dispatchtest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      handler: noop,
    });
    onEvent(goodTopic, good);
    const refused = await write(a, longTopic);
    const taken = await write(a, goodTopic);

    // The pointer behind the refused one is sent all the same: the pass does not stop.
    const first = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(first).toMatchObject({ claimed: 4, failed: 0, left: 1, settled: 2, deleted: 3 });
    expect(await pointersOf(refused)).toMatchObject([{ tries: 1 }]);
    expect(await pointersOf(taken)).toEqual([]);
    const sent = (await take('interactive')).map((j) => j.data as { job: string; ref: unknown });
    expect(sent.filter((d) => d.job === good.name)).toEqual([
      { v: 1, job: good.name, tenantId: a.tenantId, ref: taken, n: 0 },
    ]);
    expect(sent.filter((d) => d.ref === refused)).toEqual([]);

    await makeDue(refused, DISPATCH_MAX_TRIES - 1);
    const last = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(last).toMatchObject({ claimed: 1, failed: 1, deleted: 1, sent: 0 });
    expect(await pointersOf(refused)).toEqual([]);
    const product = await openQueue();
    try {
      const { rows } = await product.failures.list({ tenantId: a.tenantId });
      expect(rows.filter((r) => r.outboxId === refused)).toEqual([
        expect.objectContaining({
          job: '@unknown',
          queue: 'interactive',
          tenantId: a.tenantId,
          attempts: DISPATCH_MAX_TRIES,
          code: 'bad_data',
          state: 'open',
        }),
      ]);
    } finally {
      await product.close({ timeoutMs: 1000 });
    }
  });

  it('keeps a pointer of a job topic out of the settle job while a job of this process takes it', async () => {
    const name = `dispatchtest.${unique()}`;
    const job = defineJob({ name, queue: 'bulk', feature: 'core', handler: noop });
    const ref = await write(a, `job.${name}`);
    const counts = await dispatchOnce(queue, { tenantIds: [a.tenantId], workerIds: [] });
    expect(counts).toMatchObject({ claimed: 2, sent: 2, settled: 1 });
    expect((await take('bulk')).map((j) => j.data)).toEqual([
      { v: 1, job: job.name, tenantId: a.tenantId, ref, n: 0 },
    ]);
    const [settle] = await take('interactive');
    expect((settle?.data as { refs?: string[] } | undefined)?.refs).not.toContain(ref);
  });
});
