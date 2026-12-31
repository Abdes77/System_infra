// KC4, the second half (once.test.ts has the first): a workspace whose database places are all
// taken refuses a commit of `webhooks.deliver` (`TenantBusyError`). When the answer of a call is
// saved, only the saving is repeated, until the run is cut off; when a call is claimed, none is
// made. Seven calls are the most, whatever is refused.
import { registerPreCommitCheck, TenantBusyError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  endpointOf,
  makeDue,
  newDelivery,
  outcomesOf,
  runDirectly,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let b: DeliverBench;
let stopCheck: (() => void) | null = null;

beforeAll(async () => {
  b = await deliverBench();
}, 60_000);

afterEach(async () => {
  stopCheck?.();
  stopCheck = null;
  b.receiver.reset();
  await clearEndpoints(b.db);
});

afterAll(async () => {
  await b?.close();
}, 30_000);

/** Refuses the commits of `action` as a busy workspace does, `times` times. */
function refuse(action: string, times: number, then = () => {}): { refused: number } {
  const seen = { refused: 0 };
  stopCheck = registerPreCommitCheck(async (change) => {
    if (change.action !== action || seen.refused >= times) return;
    seen.refused += 1;
    then();
    throw new TenantBusyError();
  });
  return seen;
}

describe('a workspace that is busy', () => {
  it('when the answer is saved: the saving is repeated, the call is not', async () => {
    const d = await newDelivery(b);
    const seen = refuse('webhook.deliver', 2);
    expect(outcomesOf(await b.run(), d.jobId)).toEqual(['done']);
    expect(seen.refused).toBe(2);
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });

  it('when the call is claimed: no call and no attempt', async () => {
    const d = await newDelivery(b);
    refuse('webhook.claim', 1);
    expect(outcomesOf(await b.run(), d.jobId)).toEqual(['again']);
    expect(b.receiver.received).toEqual([]);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', attempts: 0 });
    await makeDue(b.db, d.id);
    await b.run();
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });

  it('until every run is cut: seven calls, then interrupted, and nothing counted', async () => {
    const d = await newDelivery(b);
    let cut = new AbortController();
    refuse('webhook.deliver', Number.POSITIVE_INFINITY, () => cut.abort(new Error('cut off')));
    // The runner's own limit cuts the first run off; the run after it waits for the claim's time.
    expect(outcomesOf(await b.run({ timeLimitMs: 400 }), d.jobId)).toEqual(['failed', 'again']);
    for (let attempt = 1; attempt <= 7; attempt += 1) {
      if (attempt > 1) {
        // The later ones are cut off by their signal, which is all the runner's limit does.
        cut = new AbortController();
        const run = () => runDirectly(b.db, d.jobId, { deliveryId: d.id }, cut.signal);
        await expect(run()).rejects.toMatchObject({ name: 'AbortError' });
        expect(await run()).toMatchObject({ again: { afterSeconds: expect.any(Number) } });
      }
      expect(b.receiver.received).toHaveLength(attempt);
      expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', attempts: attempt });
      await makeDue(b.db, d.id);
    }
    stopCheck?.();
    await b.run();
    expect(b.receiver.received).toHaveLength(7);
    expect(await b.delivery(d.id)).toMatchObject({
      status: 'failed',
      lastCode: 'interrupted',
      attempts: 7,
    });
    expect(await endpointOf(b.db, d.endpointId)).toMatchObject({ status: 'active', failures: 0 });
  }, 20_000);
});
