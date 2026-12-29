// The retries of `webhooks.deliver` (design part 9, 2.19): every answer but a `2xx` and every
// failed connection is tried again, seven attempts in all, about 24 hours apart from the first to
// the last; `Retry-After` is not read. No test waits: a retry is made due (`makeDue`).
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_RETRY_SECONDS,
  WEBHOOKS_DELIVER_JOB,
} from '../../src/webhooks/deliver.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import { refusingGate } from './receiver.ts';
import {
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  dueAt,
  endpointOf,
  makeDue,
  patchRow,
  queueDelivery,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let b: DeliverBench;
let recordId: string;

beforeAll(async () => {
  b = await deliverBench();
  recordId = (await b.deals.create(DEAL, { values: { [NAME]: 'Retried', [STAGE]: 'lead' } })).id;
  await b.run();
}, 60_000);

afterEach(async () => {
  b.receiver.reset();
  await clearEndpoints(b.db);
});

afterAll(async () => {
  await b?.close();
}, 30_000);

const queue = (endpointId: string, attempts = 0) =>
  queueDelivery(b.db, { endpointId, typeId: DEAL, recordId, attempts });
const clock = () =>
  withConn('migrator', 'tenant', async (c) => {
    const [row] = await c.query<{ now: Date }>('select clock_timestamp() as now');
    return new Date(row?.now as Date).getTime();
  });

describe('a receiver that fails', () => {
  it('is called seven times, at the six distances, whatever its failure is, then given up', async () => {
    expect([...WEBHOOK_RETRY_SECONDS]).toEqual([60, 300, 1800, 7200, 21600, 54000]);
    expect(WEBHOOK_MAX_ATTEMPTS).toBe(7);
    const endpointId = await b.endpoint();
    const { id, eventId } = await queue(endpointId);
    const refused = await refusingGate();
    const timeouts: unknown[] = [];
    let call = 0;
    b.receiver.intercept = (req, policy, send) => {
      call += 1;
      timeouts.push(policy.timeoutMs);
      if (call === 6) return refused.request(req, policy);
      // The fifth call hangs: its 10 seconds are cut to 200 ms here only.
      return send(req, call === 5 ? { ...policy, timeoutMs: 200 } : policy);
    };
    // A `Retry-After` changes nothing.
    const busy = { status: 503, headers: { 'retry-after': '1' } };
    b.receiver.answerWith(busy, 429, 400, 302, { hang: true }, 500);
    const codes = ['http_503', 'http_429', 'http_400', 'http_302', 'timeout', 'connect_failed'];

    let jobId: string | null = null;
    for (const [i, code] of codes.entries()) {
      const before = await clock();
      await b.run();
      const after = await clock();
      const row = await b.delivery(id);
      const status = code.startsWith('http_') ? Number(code.slice(5)) : null;
      expect(row).toMatchObject({ status: 'queued', attempts: i + 1, lastCode: code });
      expect(row.lastStatus).toBe(status);
      expect(row.finishedAt).toBeNull();
      expect(row.outboxId).not.toBe(jobId);
      jobId = row.outboxId;
      // The new job is due exactly when the row says, the distance after the answer was saved.
      const wait = (WEBHOOK_RETRY_SECONDS[i] ?? 0) * 1000;
      const due = await dueAt(b.db, jobId as string);
      expect(due).toEqual(row.nextAt);
      expect(due.getTime()).toBeGreaterThanOrEqual(before + wait);
      expect(due.getTime()).toBeLessThanOrEqual(after + wait);
      // Before its time nothing runs.
      expect((await b.run()).filter((r) => r.job === WEBHOOKS_DELIVER_JOB)).toEqual([]);
      await makeDue(b.db, id);
    }
    await b.run();
    expect(await b.delivery(id)).toMatchObject({
      status: 'failed',
      attempts: 7,
      lastStatus: 500,
      lastCode: 'http_500',
      nextAt: null,
      outboxId: null,
      deliveredAt: null,
    });
    expect((await b.delivery(id)).finishedAt).not.toBeNull();
    expect(timeouts).toEqual(Array(7).fill(10_000));
    // Six reached the receiver, all as the one event.
    expect(b.receiver.received).toHaveLength(6);
    expect(new Set(b.receiver.received.map((r) => r.headers['webhook-id']))).toEqual(
      new Set([eventId]),
    );
    expect(b.receiver.received.every((r) => r.verified)).toBe(true);
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 1 });
  }, 20_000);

  it('is delivered to on a later attempt, and called no more', async () => {
    const endpointId = await b.endpoint({ failures: 3 });
    const { id } = await queue(endpointId);
    b.receiver.answerWith(503, 429, 204);
    await b.run();
    await makeDue(b.db, id);
    await b.run();
    await makeDue(b.db, id);
    await b.run();
    expect(await b.delivery(id)).toMatchObject({
      status: 'delivered',
      attempts: 3,
      lastStatus: 204,
      lastCode: null,
    });
    await b.run();
    expect(b.receiver.received).toHaveLength(3);
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 0 });
  });
});

describe('a job that is no longer the delivery’s', () => {
  it('does nothing', async () => {
    const endpointId = await b.endpoint();
    const { id } = await queue(endpointId, 2);
    // As `webhooks.redeliver` leaves it: queued again with a job of its own.
    const next = await queue(endpointId);
    await patchRow(b.db, 'webhook_deliveries', id, `outbox_id = '${next.jobId}'`);
    await patchRow(b.db, 'webhook_deliveries', next.id, `status = 'expired', outbox_id = null`);
    const ran = await b.run();
    expect(ran.filter((r) => r.job === WEBHOOKS_DELIVER_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    expect(b.receiver.received).toEqual([]);
    expect(await b.delivery(id)).toMatchObject({ status: 'queued', attempts: 2, lastCode: null });
    expect(await b.delivery(next.id)).toMatchObject({ status: 'expired', attempts: 0 });
  });
});
