// KC4, the second half (once.test.ts has the first): a workspace whose database places are all
// taken refuses a commit of `webhooks.deliver` (`TenantBusyError`). When the answer of a call is
// saved, only the saving is repeated, until the run is cut off; when a call is claimed, none is
// made. Seven calls are the most, whatever is refused.
import { registerPreCommitCheck, TenantBusyError } from '@erp/db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  endpointOf,
  makeDue,
  newDelivery,
  outcomesOf,
} from './support.ts';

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
function refuse(action: string, times: number): { refused: number } {
  const seen = { refused: 0 };
  stopCheck = registerPreCommitCheck(async (change) => {
    if (change.action !== action || seen.refused >= times) return;
    seen.refused += 1;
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
    refuse('webhook.deliver', Number.POSITIVE_INFINITY);
    for (let attempt = 1; attempt <= 7; attempt += 1) {
      // The run is cut off, the one after it waits for the claim's time.
      expect(outcomesOf(await b.run({ timeLimitMs: 400 }), d.jobId)).toEqual(['failed', 'again']);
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
