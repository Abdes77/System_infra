// The job `webhooks.cleanup` (contract section 7, "Cleanup"): deliveries older than 90 days and
// those of an endpoint that is gone are deleted in slices; a queued delivery more than a day past
// its time that no job will take up ends `expired`, `stuck`, and can be redelivered, while one
// whose job is still open is left alone, however old.
import {
  getTenantDb,
  platformApi,
  registerPreCommitCheck,
  type TenantDb,
  updateOutboxRow,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { enqueueJob, registeredSchedules } from '@erp/jobs';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { WEBHOOKS_CLEANUP_JOB, webhooksCleanupRun } from '../../src/jobs/webhooks-cleanup.ts';
import { seedTenant } from '../../src/testing.ts';
import { redeliver } from '../../src/webhooks/store.ts';
import { inTenant } from '../email/tenant-support.ts';
import { inChange } from '../inbox/support.ts';
import {
  addEndpoint,
  clearEndpoints,
  clearQueueOf,
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  jobContext,
  newDelivery,
  patchRow,
  runDirectly,
  seedDeliveries,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let b: DeliverBench;
let other: string | undefined;

beforeAll(async () => {
  b = await deliverBench();
}, 90_000);

afterEach(async () => {
  b.receiver.reset();
  await clearEndpoints(b.db);
  await clearDeliveries(b.db);
});

afterAll(async () => {
  if (other) await clearQueueOf([other]);
  await b?.close();
}, 30_000);

const clearDeliveries = (db: TenantDb) =>
  inChange(db, (tx) =>
    tx.query('delete from tenant.webhook_deliveries where tenant_id = $1::uuid', [tx.tenantId]),
  );

const actor = () => ({ userId: null, staffId: null, requestId: `job:${newId()}` });

/** One run of the job at `now`, as the runner calls it. */
const cleanup = (now?: Date, db: TenantDb = b.db) =>
  webhooksCleanupRun(jobContext(db, WEBHOOKS_CLEANUP_JOB), now ? { now } : {});

const idsLeft = async (db: TenantDb = b.db) => new Set((await deliveriesOf(db)).map((d) => d.id));
/** The audit rows the job wrote. */
const audited = async () =>
  (
    await inTenant(b.ws.tenantId, (q) =>
      q(
        `select id from tenant.audit_log
          where tenant_id = $1::uuid and action = 'webhook.cleanup'`,
        [b.ws.tenantId],
      ),
    )
  ).length;

describe('what is old or has no endpoint', () => {
  it('is deleted: older than 90 days to the second, whatever its status', async () => {
    const now = new Date();
    const limit = now.getTime() - 90 * DAY;
    const endpointId = await b.endpoint();
    const row = async (createdAt: number, status: string, of = endpointId) =>
      (await seedDeliveries(b.db, { endpointId: of, status, createdAt: new Date(createdAt) }))[0];
    const kept = [
      await row(limit + 1000, 'delivered'),
      await row(limit + 1000, 'held'),
      await row(now.getTime(), 'failed'),
    ];
    for (const status of ['delivered', 'failed', 'held', 'queued', 'skipped', 'expired']) {
      await row(limit - 1000, status);
    }
    await row(now.getTime(), 'delivered', newId());
    expect(await cleanup(now)).toBeUndefined();
    expect(await idsLeft()).toEqual(new Set(kept));
  });

  it('goes in slices of 1,000: 2,500 rows take three runs', async () => {
    const endpointId = await b.endpoint();
    const createdAt = new Date(Date.now() - 100 * DAY);
    await seedDeliveries(b.db, { endpointId, rows: 2000, status: 'delivered', createdAt });
    await seedDeliveries(b.db, { endpointId: newId(), rows: 500, status: 'failed' });
    const [kept] = await seedDeliveries(b.db, { endpointId, status: 'delivered' });
    const left = async () => (await idsLeft()).size;
    const before = await audited();

    expect(await cleanup()).toEqual({ again: { afterSeconds: 60 } });
    expect(await left()).toBe(1501);
    expect(await cleanup()).toEqual({ again: { afterSeconds: 60 } });
    expect(await left()).toBe(501);
    expect(await cleanup()).toBeUndefined();
    expect(await idsLeft()).toEqual(new Set([kept]));
    expect(await audited()).toBe(before + 3);
    // Nothing to do: nothing is written.
    expect(await cleanup()).toBeUndefined();
    expect(await audited()).toBe(before + 3);
  });
});

/** An outbox event of the tenant, as `set` leaves it. */
const event = (set?: { processedAt?: 'now'; attempts?: number }) =>
  inChange(b.db, async (tx) => {
    const id = await enqueueJob(
      tx,
      'webhooks.deliver',
      { deliveryId: newId() },
      { runAt: new Date(Date.now() + DAY) },
    );
    if (set) await updateOutboxRow(tx, id, set);
    return id;
  });

describe('a queued delivery more than a day past its time', () => {
  it('is left alone while its job is open, else ends stuck and can be redelivered', async () => {
    const open = await newDelivery(b);
    await patchRow(
      b.db,
      'webhook_deliveries',
      open.id,
      `next_at = clock_timestamp() - interval '25 hours'`,
    );
    const nextAt = new Date(Date.now() - 25 * HOUR);
    const stuckRow = async (outboxId: string | null) => {
      const endpointId = open.endpointId;
      const [id] = await seedDeliveries(b.db, { endpointId, nextAt, outboxId });
      return id as string;
    };
    const stuck = [
      await stuckRow(null),
      await stuckRow(newId()),
      await stuckRow(await event({ processedAt: 'now' })),
      await stuckRow(await event({ attempts: 10 })),
    ];
    // An event the job has tried and will try again is open too.
    const retrying = await stuckRow(await event({ attempts: 9 }));
    expect(await cleanup()).toBeUndefined();

    for (const id of stuck) {
      const row = await b.delivery(id);
      expect(row).toMatchObject({
        status: 'expired',
        lastCode: 'stuck',
        nextAt: null,
        outboxId: null,
      });
      expect(row.finishedAt).not.toBeNull();
    }
    expect(await b.delivery(open.id)).toMatchObject({ status: 'queued', outboxId: open.jobId });
    expect(await b.delivery(retrying)).toMatchObject({ status: 'queued' });

    await redeliver(b.db, actor(), stuck[0] as string);
    expect(await b.delivery(stuck[0] as string)).toMatchObject({ status: 'queued', attempts: 0 });
    await b.run();
    // The one left alone is still delivered by its own job.
    expect(await b.delivery(open.id)).toMatchObject({ status: 'delivered' });
  });

  it('is passed over once: 250 left alone do not keep the run from the stuck one behind', async () => {
    const endpointId = await b.endpoint();
    const outboxId = await event();
    const open = await seedDeliveries(b.db, {
      endpointId,
      rows: 250,
      nextAt: new Date(Date.now() - 30 * HOUR),
      outboxId,
    });
    const [behind] = await seedDeliveries(b.db, {
      endpointId,
      nextAt: new Date(Date.now() - 25 * HOUR),
    });
    expect(await cleanup()).toBeUndefined();
    expect(await b.delivery(behind as string)).toMatchObject({
      status: 'expired',
      lastCode: 'stuck',
    });
    const rows = await deliveriesOf(b.db);
    expect(rows.filter((r) => r.status === 'queued').map((r) => r.id)).toHaveLength(open.length);
  });

  it('waits for the next run when this one has looked for 15 seconds', async () => {
    const endpointId = await b.endpoint();
    const nextAt = new Date(Date.now() - 25 * HOUR);
    await seedDeliveries(b.db, { endpointId, rows: 250, nextAt });
    const ended = async () =>
      (await deliveriesOf(b.db)).filter((d) => d.status === 'expired' && d.lastCode === 'stuck');
    const clock = Date.now;
    let commits = 0;
    // The clock passes the limit while the first batch of 200 is written, the second commit.
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action !== 'webhook.cleanup') return;
      commits += 1;
      if (commits === 2) vi.spyOn(Date, 'now').mockImplementation(() => clock() + 15_000);
    });
    try {
      expect(await cleanup()).toBeUndefined();
    } finally {
      stop();
      vi.restoreAllMocks();
    }
    expect(await ended()).toHaveLength(200);
    expect(await cleanup()).toBeUndefined();
    expect(await ended()).toHaveLength(250);
  });

  it('is not one that is due in 15 hours or less than a day late', async () => {
    const endpointId = await b.endpoint();
    const now = Date.now();
    const at = (nextAt: number) =>
      seedDeliveries(b.db, { endpointId, nextAt: new Date(nextAt), outboxId: null });
    await at(now + 15 * HOUR);
    await at(now - 23 * HOUR);
    expect(await cleanup()).toBeUndefined();
    expect((await deliveriesOf(b.db)).map((d) => d.status)).toEqual(['queued', 'queued']);
  });

  it('is skipped while a job holds it, and taken by the next run', async () => {
    const endpointId = await b.endpoint();
    const [id] = await seedDeliveries(b.db, {
      endpointId,
      nextAt: new Date(Date.now() - 25 * HOUR),
    });
    await inChange(b.db, async (tx) => {
      await tx.query(
        `select 1 from tenant.webhook_deliveries
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, id],
      );
      await cleanup();
    });
    expect(await b.delivery(id as string)).toMatchObject({ status: 'queued' });
    await cleanup();
    expect(await b.delivery(id as string)).toMatchObject({ status: 'expired' });
  });
});

describe('the job', () => {
  it('leaves a 30-day-old delivery just redelivered, which is then delivered', async () => {
    const row = await newDelivery(b);
    await runDirectly(b.db, row.jobId, { deliveryId: row.id });
    await patchRow(b.db, 'webhook_deliveries', row.id, `created_at = now() - interval '30 days'`);
    b.receiver.reset();
    await redeliver(b.db, actor(), row.id);
    expect(await cleanup()).toBeUndefined();
    await b.run();
    expect(await b.delivery(row.id)).toMatchObject({ status: 'delivered', attempts: 1 });
    expect(b.receiver.received).toHaveLength(1);
  });

  it('runs daily, also for a workspace without webhooks.core', async () => {
    expect(registeredSchedules().find((s) => s.name === WEBHOOKS_CLEANUP_JOB)).toMatchObject({
      everySeconds: 86400,
      job: { queue: 'bulk', feature: 'core' },
    });
    const subdomain = `whc${newId().replaceAll('-', '').slice(-10)}`;
    const users = [`${subdomain}@example.test`];
    other = (await seedTenant({ subdomain, plan: 'standard', users })).tenantId;
    const runtime = await platformApi().tenant_runtime(other);
    expect(runtime?.features).not.toContain('webhooks.core');
    const db = getTenantDb(other);
    const endpointId = await addEndpoint(db);
    await seedDeliveries(db, { endpointId, createdAt: new Date(Date.now() - 100 * DAY) });
    await inChange(db, (tx) => enqueueJob(tx, WEBHOOKS_CLEANUP_JOB, {}));
    const ran = await runJobsUntilIdle({ tenantIds: [other] });
    expect(ran.filter((r) => r.job === WEBHOOKS_CLEANUP_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(await idsLeft(db)).toEqual(new Set());
  });
});
