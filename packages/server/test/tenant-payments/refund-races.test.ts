// Refunds at once (steps TWS9S07 and TWS9S14; autobuild/SPEC.md Q45.907). The stand-in gives back whatever it is
// asked for in the first part (`enforceRefundLimit: false`), so what keeps the sum within the
// payment is our own lock. In the second part it refuses, as Stripe does, what no row of ours can
// know: a refund by hand between our look and our sending.
import { type Actor, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import {
  type AppRig,
  type Paid,
  plannedTenant,
  refundEffectsOf,
  refundRowsOf,
  runRefundJob,
  startPaymentsRig,
  storedPayment,
} from './payments-rig.ts';
import type { PayingTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const ALL = 24_950;
const admin: Actor = { userId: newId(), staffId: null, requestId: 'payments-refund-races' };
beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
afterAll(() => resetJobs());
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const refund = (p: Paid, amountMinor: number, commandId: string) =>
  refundPayment(p.t.db, admin, { paymentId: p.paymentId, amountMinor, commandId });
const codeOf = (error: unknown): string => {
  if (!(error instanceof ValidationError)) throw error;
  return error.issues.map((i) => i.code).join();
};
const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);

/** mulberry32: the same rounds in every run. */
function numbers(seed: number) {
  let a = seed;
  return (below: number): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * below);
  };
}

describe('a Stripe without a limit', () => {
  let rig: AppRig;
  let shop: PayingTenant;
  beforeAll(async () => {
    rig = await startPaymentsRig('gate', {}, { enforceRefundLimit: false });
    rig.use();
    shop = await plannedTenant(rig);
  });
  afterAll(() => rig.close());

  it('50 rounds of 4 calls at once: never more than was paid less what was given by hand', {
    timeout: 180_000,
  }, async () => {
    const drawn = numbers(20_261_223);
    const seen = { refused: 0, repeated: 0, byHand: 0, several: 0 };
    for (let round = 0; round < 50; round += 1) {
      const p = await rig.paid(shop);
      let byHand = 0;
      for (let n = drawn(3); n > 0; n -= 1) {
        const amount = 1 + drawn(ALL / 4);
        // Their events are lost.
        await rig.during(() => rig.connect.refundByHand(p.intentId, amount));
        byHand += amount;
      }
      // Any two are more than was paid now and then, all four always.
      const calls = Array.from({ length: 4 }, () => ({
        amount: Math.floor(ALL / 4) + 1 + drawn(ALL / 2),
        commandId: newId(),
      }));
      if (drawn(2) === 0) calls[3] = calls[0] as (typeof calls)[0];
      const results = await Promise.allSettled(calls.map((c) => refund(p, c.amount, c.commandId)));
      const codes = results.flatMap((r) => (r.status === 'rejected' ? [codeOf(r.reason)] : []));
      expect(codes.filter((code) => code !== 'refund_too_large')).toEqual([]);

      // A repeat may have met the first sending of its command and got no clear answer.
      for (const row of await refundRowsOf(p)) {
        if (row.state === 'asked') expect(await runRefundJob(shop, row.id)).toBe('done');
      }
      const there = rig.refundsAt(p.intentId);
      const ours = there.filter((r) => r.metadata.erp_refund !== undefined);
      const what = `round ${round}: ${ours.map((r) => r.amount).join(' + ')} beside ${byHand}`;
      expect(sum(ours.map((r) => r.amount)), what).toBeLessThanOrEqual(ALL - byHand);
      expect(sum(there.map((r) => r.amount)), what).toBe(sum(ours.map((r) => r.amount)) + byHand);
      // One refund for a command, in our rows and there; the purpose heard the total, by whomever.
      const own = await refundRowsOf(p);
      expect(new Set(own.map((r) => r.command_id)).size).toBe(own.length);
      expect(own.map((r) => r.id).sort()).toEqual(ours.map((r) => r.metadata.erp_refund).sort());
      expect(own.map((r) => r.state)).toEqual(own.map(() => 'done'));
      const heard = await refundEffectsOf(p);
      expect(Math.min(1, ...heard), what).toBeGreaterThan(0);
      expect(sum(heard), what).toBe(rig.totalAt(p.intentId));
      expect(await storedPayment(p)).toMatchObject({
        ...{ alarm_code: null, refunded_minor: rig.totalAt(p.intentId) },
      });
      seen.refused += codes.length;
      seen.repeated += Number(calls[3] === calls[0]);
      seen.byHand += Number(byHand > 0);
      seen.several += Number(own.length > 1);
    }
    // The rounds had what they are about.
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(4);
  });

  it('40 rounds of two or three senders of one command, one of them refused: one refund or none', {
    timeout: 120_000,
  }, async () => {
    const drawn = numbers(14);
    const seen = { made: 0, none: 0, refused: 0 };
    for (let round = 0; round < 40; round += 1) {
      const p = await rig.paid(shop);
      const [amount, commandId] = [ALL / 2, newId()];
      // The refusal is not kept under the key: it meets whichever sending comes first or second.
      let nth = drawn(2);
      const stop = rig.connect.onRequest(({ op, phase }) => {
        if (op !== 'refunds.create' || phase !== 'received') return;
        if (nth === 0) rig.connect.fail('refunds.create', 400);
        nth -= 1;
      });
      const results = await Promise.allSettled(
        Array.from({ length: 2 + drawn(2) }, () => refund(p, amount, commandId)),
      );
      stop();
      rig.connect.clearFaults();
      const codes = results.flatMap((r) => (r.status === 'rejected' ? [codeOf(r.reason)] : []));
      expect(codes.filter((code) => code !== 'refund_refused')).toEqual([]);
      const live = rig.refundsAt(p.intentId);
      expect(live.length, `round ${round}`).toBeLessThanOrEqual(1);
      // The next one looks first: it gets what is left and no more.
      const left = ALL - amount * live.length;
      const over = await refund(p, left + 1, newId()).catch(codeOf);
      expect(over, `round ${round}`).toBe('refund_too_large');
      expect(await refund(p, left, newId())).toMatchObject({ state: 'refunded' });
      const [first] = await refundRowsOf(p);
      expect(first?.state, `round ${round}`).toBe(live.length === 1 ? 'done' : 'failed');
      expect(sum(rig.refundsAt(p.intentId).map((r) => r.amount))).toBe(ALL);
      expect(sum(await refundEffectsOf(p))).toBe(ALL);
      expect((await storedPayment(p)).alarm_code).toBeNull();
      seen.made += live.length;
      seen.none += 1 - live.length;
      seen.refused += Number(codes.length > 0);
    }
    expect(seen.made).toBeGreaterThan(4);
    expect(seen.refused).toBeGreaterThan(4);
  });
});

describe('a Stripe with its limit', () => {
  let rig: AppRig;
  let shop: PayingTenant;
  beforeAll(async () => {
    rig = await startPaymentsRig();
    rig.use();
    shop = await plannedTenant(rig);
  });
  afterAll(() => rig.close());

  it('a refund by hand between our look and our sending: ours is refused and failed', async () => {
    const p = await rig.paid(shop);
    let made = false;
    const stop = rig.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'refunds.create' || phase !== 'received' || made) return;
      made = true;
      await rig.connect.refundByHand(p.intentId, ALL - 100);
    });
    const error = await refund(p, 101, newId()).catch((e: unknown) => e);
    stop();
    expect(codeOf(error)).toBe('refund_refused');
    expect(made).toBe(true);
    expect(await refundRowsOf(p)).toMatchObject([
      { state: 'failed', error_code: 'amount_too_large' },
    ]);
    expect(rig.refundsAt(p.intentId).map((r) => r.amount)).toEqual([ALL - 100]);
    // What is left can be given, and the one by hand is known by then.
    expect(await refund(p, 100, newId())).toMatchObject({ state: 'refunded' });
    expect((await refundEffectsOf(p)).sort((a, b) => a - b)).toEqual([100, ALL - 100]);
  });
});
