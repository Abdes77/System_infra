// The pause of an endpoint (design part 9, 2.19 and section 5): ten deliveries in a row that failed
// for good, or a role that is gone, pause it once, with one event; what is not the receiver's
// failure never counts. A change somebody made during a call is not overwritten, and two answers
// of one endpoint saved side by side both land.
import { registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deliverJobHooks } from '../../src/jobs/webhooks-deliver.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { WEBHOOK_PAUSE_AFTER, WEBHOOK_RESUME_SLICE } from '../../src/webhooks/deliver.ts';
import { inChange } from '../inbox/support.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  BLIND_ROLE,
  clearEndpoints,
  clearQueueOf,
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  dueAt,
  type EndpointInput,
  endpointOf,
  eventsOf,
  makeDue,
  meeting,
  outcomesOf,
  patchRow,
  queueDelivery,
  runDirectly,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const states = runtimeReader();
let b: DeliverBench;
let recordId: string;

beforeAll(async () => {
  b = await deliverBench();
  recordId = (await b.deals.create(DEAL, { values: { [NAME]: 'Paused', [STAGE]: 'lead' } })).id;
  await b.run();
}, 60_000);

afterEach(async () => {
  deliverJobHooks.runtime = null;
  b.receiver.reset();
  await clearEndpoints(b.db);
});

afterAll(async () => {
  await b?.close();
}, 30_000);

/** A delivery whose next call is its last. */
const last = (endpointId: string) => queue(endpointId, 6);
const queue = (endpointId: string, attempts = 0) =>
  queueDelivery(b.db, { endpointId, typeId: DEAL, recordId, attempts });
/** Runs `count` deliveries of the endpoint that fail for good. */
async function failForGood(endpointId: string, count: number): Promise<void> {
  b.receiver.answerWith(...Array<number>(count).fill(500));
  for (let i = 0; i < count; i += 1) await last(endpointId);
  await b.run();
}
const pausesOf = (endpointId: string) => eventsOf(b.db, 'webhook.pause', endpointId);

describe('failures in a row', () => {
  it('pause the endpoint at ten; a later delivery is held without a call', async () => {
    expect(WEBHOOK_PAUSE_AFTER).toBe(10);
    const endpointId = await b.endpoint();
    await failForGood(endpointId, 9);
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 9 });
    expect(await pausesOf(endpointId)).toEqual([]);
    await failForGood(endpointId, 1);
    expect(await endpointOf(b.db, endpointId)).toEqual({
      status: 'paused',
      pausedReason: 'failing',
      failures: 10,
    });
    expect(await pausesOf(endpointId)).toEqual([{ endpointId, reason: 'failing' }]);

    b.receiver.reset();
    // One already queued, as others of the endpoint are when it pauses, and one that waits for a retry.
    const fresh = await queue(endpointId);
    const retried = await queue(endpointId, 3);
    await b.run();
    for (const [id, attempts] of [
      [fresh.id, 0],
      [retried.id, 3],
    ] as const) {
      expect(await b.delivery(id)).toMatchObject({
        status: 'held',
        attempts,
        nextAt: null,
        outboxId: null,
        finishedAt: null,
      });
    }
    expect(b.receiver.received).toEqual([]);
    expect(await pausesOf(endpointId)).toHaveLength(1);
  });

  it('start again after a delivery; a failure that is tried again does not count', async () => {
    const endpointId = await b.endpoint({ failures: 8 });
    await failForGood(endpointId, 1);
    b.receiver.answerWith(500);
    const { id } = await queue(endpointId);
    await b.run();
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 9 });
    await makeDue(b.db, id);
    await b.run();
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 0 });
    await failForGood(endpointId, 1);
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 1 });
  });

  it('pause once when two fail at the same moment', async () => {
    const endpointId = await b.endpoint({ failures: 9 });
    const jobs = [await last(endpointId), await last(endpointId)];
    const both = meeting(2);
    b.receiver.answerWith(500, 500);
    b.receiver.intercept = async (req, policy, send) => {
      const answer = await send(req, policy);
      await both();
      return answer;
    };
    await Promise.all(jobs.map((j) => runDirectly(b.db, j.jobId, { deliveryId: j.id })));
    for (const j of jobs) {
      expect(await b.delivery(j.id)).toMatchObject({ status: 'failed', attempts: 7 });
    }
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'paused', failures: 10 });
    expect(await pausesOf(endpointId)).toHaveLength(1);
  });

  it('never count what is not the receiver’s failure', async () => {
    const wrong = await b.endpoint({ failures: 9, secrets: { current: 'not a key' } });
    const unopened = await last(wrong);
    const endpointId = await b.endpoint({ failures: 9 });
    const interrupted = await queue(endpointId, 7);
    const gone = await queueDelivery(b.db, { endpointId, topic: 'webhook.test' });
    const deleted = await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId: newId() });
    const blind = await b.endpoint({ failures: 9, roleId: BLIND_ROLE });
    const unseen = await queue(blind);
    await b.run();
    deliverJobHooks.runtime = {
      async get(tenantId) {
        const state = await states.get(tenantId);
        const limits = { ...state?.limits, 'webhooks.deliveries_month': 1, 'limits.enforce': 1 };
        return state && { ...state, limits };
      },
    };
    // The first call uses up the month; the second is refused.
    const other = await b.endpoint();
    await queue(other);
    await b.run();
    const refused = await queue(endpointId);
    await b.run();
    const ends = [unopened, interrupted, gone, deleted, unseen, refused];
    expect(await Promise.all(ends.map(async (e) => (await b.delivery(e.id)).lastCode))).toEqual([
      'secrets_unavailable',
      'interrupted',
      'event_gone',
      'not_visible',
      'not_visible',
      'quota',
    ]);
    for (const id of [wrong, endpointId, blind]) {
      expect(await endpointOf(b.db, id)).toMatchObject({ status: 'active', failures: 9 });
      expect(await pausesOf(id)).toEqual([]);
    }
  });
});

describe('a role that is gone', () => {
  it('holds the deliveries and pauses the endpoint once', async () => {
    const endpointId = await b.endpoint({ roleId: newId() });
    const first = await queue(endpointId);
    const second = await queue(endpointId);
    await b.run();
    const seen = [await b.delivery(first.id), await b.delivery(second.id)];
    expect(seen.map((d) => d.status)).toEqual(['held', 'held']);
    expect(seen.map((d) => d.attempts)).toEqual([0, 0]);
    // The second found the endpoint paused already.
    expect(seen.map((d) => d.lastCode).sort()).toEqual(['role_gone', null].sort());
    expect(await endpointOf(b.db, endpointId)).toMatchObject({
      status: 'paused',
      pausedReason: 'role_gone',
      failures: 0,
    });
    expect(await pausesOf(endpointId)).toEqual([{ endpointId, reason: 'role_gone' }]);
    expect(b.receiver.received).toEqual([]);
  });
});

describe('an endpoint that changed between the read and the end without a call', () => {
  /** Changes the endpoint in the end's transaction, before that locks the endpoint. */
  async function runWhile(endpointId: string, set: string) {
    let changes = 0;
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action !== 'webhook.deliver' || changes > 0) return;
      changes += 1;
      await patchRow(b.db, 'webhook_endpoints', endpointId, set);
    });
    try {
      return await b.run();
    } finally {
      stop();
      expect(changes).toBe(1);
    }
  }

  it('stays disabled when its role is gone too, and the delivery expires', async () => {
    const endpointId = await b.endpoint({ roleId: newId() });
    const { id } = await queue(endpointId);
    await runWhile(endpointId, `status = 'disabled'`);
    expect(await b.delivery(id)).toMatchObject({ status: 'expired', lastCode: 'endpoint_off' });
    expect(await endpointOf(b.db, endpointId)).toMatchObject({
      status: 'disabled',
      pausedReason: null,
    });
    expect(await pausesOf(endpointId)).toEqual([]);
  });

  it('is looked at again when it is active after all: the delivery is not held', async () => {
    const endpointId = await b.endpoint({ status: 'paused' });
    const { id, jobId } = await queue(endpointId);
    expect(outcomesOf(await runWhile(endpointId, `status = 'active'`), jobId)).toEqual(['again']);
    expect(await b.delivery(id)).toMatchObject({ status: 'queued', attempts: 0, outboxId: jobId });
    await makeDue(b.db, id);
    await b.run();
    expect(await b.delivery(id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });
});

describe('{ resume }', () => {
  /** Writes `count` rows as `webhooks.resume` leaves them: queued, without a job. */
  const resumed = (endpointId: string, count: number) =>
    inChange(b.db, (tx) =>
      tx.query(
        `insert into tenant.webhook_deliveries
           (tenant_id, id, endpoint_id, event_id, topic, status, next_at)
         select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), 'record.updated',
                'queued', clock_timestamp()
           from generate_series(1, $3::int)`,
        [tx.tenantId, endpointId, count],
      ),
    );
  const slice = (endpointId: string) => runDirectly(b.db, newId(), { resume: endpointId });
  const rowsOf = async (endpointId: string) =>
    (await deliveriesOf(b.db)).filter((d) => d.endpointId === endpointId);

  it('gives every row of an active endpoint its job, 200 a slice', async () => {
    const endpointId = await b.endpoint();
    await resumed(endpointId, WEBHOOK_RESUME_SLICE + 5);
    expect(await slice(endpointId)).toEqual({ again: { afterSeconds: 0 } });
    expect((await rowsOf(endpointId)).filter((d) => d.outboxId === null)).toHaveLength(5);
    expect(await slice(endpointId)).toBeUndefined();
    const rows = await rowsOf(endpointId);
    expect(rows).toHaveLength(WEBHOOK_RESUME_SLICE + 5);
    expect(rows.every((d) => d.status === 'queued' && d.nextAt !== null)).toBe(true);
    expect(new Set(rows.map((d) => d.outboxId)).size).toBe(rows.length);
    const [one] = rows;
    expect(await dueAt(b.db, one?.outboxId as string)).toEqual(one?.nextAt);
    // Nothing is left: nothing is written.
    const before = await eventsOf(b.db, 'webhook.queue', endpointId);
    expect(await slice(endpointId)).toBeUndefined();
    expect(await eventsOf(b.db, 'webhook.queue', endpointId)).toEqual(before);
    // The rows are of no record: their own runs are not of interest here.
    await clearQueueOf([b.ws.tenantId]);
  });

  it.each([
    ['paused again', { status: 'paused' }, 'held', null],
    ['disabled', { status: 'disabled' }, 'expired', 'endpoint_off'],
    ['removed', null, 'expired', 'endpoint_off'],
  ] as [string, EndpointInput | null, string, string | null][])(
    'follows an endpoint that was %s',
    async (_what, input, status, lastCode) => {
      const endpointId = input ? await b.endpoint(input) : newId();
      await resumed(endpointId, 2);
      expect(await slice(endpointId)).toBeUndefined();
      const rows = await rowsOf(endpointId);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toMatchObject({ status, lastCode, nextAt: null, outboxId: null });
        expect(row.finishedAt === null).toBe(status === 'held');
      }
    },
  );
});

describe('a change made during the call', () => {
  it('is not overwritten: an expired delivery stays, and its endpoint is not counted for', async () => {
    const endpointId = await b.endpoint({ failures: 9 });
    const { id } = await last(endpointId);
    b.receiver.answerWith(500);
    b.receiver.intercept = async (req, policy, send) => {
      const answer = await send(req, policy);
      await patchRow(
        b.db,
        'webhook_deliveries',
        id,
        `status = 'expired', last_code = 'stuck', outbox_id = null`,
      );
      return answer;
    };
    await b.run();
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(id)).toMatchObject({
      status: 'expired',
      lastCode: 'stuck',
      lastStatus: null,
    });
    expect(await endpointOf(b.db, endpointId)).toMatchObject({ status: 'active', failures: 9 });
  });

  it.each([500, 200])(
    'leaves an endpoint disabled that was disabled meanwhile (answer %i)',
    async (status) => {
      const endpointId = await b.endpoint({ failures: 9 });
      const { id } = await last(endpointId);
      b.receiver.answerWith(status);
      b.receiver.intercept = async (req, policy, send) => {
        await patchRow(b.db, 'webhook_endpoints', endpointId, `status = 'disabled'`);
        return send(req, policy);
      };
      await b.run();
      expect(await b.delivery(id)).toMatchObject({
        status: status === 200 ? 'delivered' : 'failed',
        lastStatus: status,
      });
      expect(await endpointOf(b.db, endpointId)).toEqual({
        status: 'disabled',
        pausedReason: null,
        failures: 9,
      });
      expect(await pausesOf(endpointId)).toEqual([]);
    },
  );

  it('expires a retry of an endpoint that was disabled or removed', async () => {
    const off = await b.endpoint({ status: 'disabled' });
    const rows = [await queue(off, 2), await queue(newId(), 2)];
    await b.run();
    for (const { id } of rows) {
      expect(await b.delivery(id)).toMatchObject({ status: 'expired', lastCode: 'endpoint_off' });
    }
    expect(b.receiver.received).toEqual([]);
  });
});

describe('two answers saved side by side', () => {
  it('both land: a 2xx and a last failure of one endpoint', async () => {
    for (let round = 0; round < 5; round += 1) {
      const endpointId = await b.endpoint();
      const good = await queue(endpointId);
      const bad = await last(endpointId);
      const both = meeting(2);
      b.receiver.intercept = async (req, policy, send) => {
        const answer = await send(req, policy);
        await both();
        return req.headers?.['webhook-id'] === bad.eventId ? { ...answer, status: 500 } : answer;
      };
      // A deadlock (40P01) would be thrown by one of the two.
      await Promise.all([good, bad].map((j) => runDirectly(b.db, j.jobId, { deliveryId: j.id })));
      expect(await b.delivery(good.id)).toMatchObject({ status: 'delivered' });
      expect(await b.delivery(bad.id)).toMatchObject({ status: 'failed', lastCode: 'http_500' });
      const { failures } = await endpointOf(b.db, endpointId);
      expect([0, 1]).toContain(failures);
    }
  });
});
