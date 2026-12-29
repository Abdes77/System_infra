// TAB2S05e: what companies paid before the webhook and the daily reading, from the lists of the
// Stripe stand-in. The command around it is tested in tools/billing/test.
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type BackfillResult, backfillRevenue } from '../../src/revenue/index.ts';
import { DAY, revenueRig, seconds } from './rig.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const rig = revenueRig();
const { sid, plant, company, paid, rowsOf, amounts } = rig;
const FROM = new Date('2026-06-01T00:00:00.000Z');
const NOW = new Date('2026-12-01T00:00:00.000Z');
/** The time `days` after `FROM`. */
const on = (days: number): Date => new Date(FROM.getTime() + days * DAY);

let stripe: StripeClient;
let calls: string[];
beforeEach(async () => {
  ({ stripe, calls } = await rig.start());
});
afterEach(() => rig.stop());
afterAll(() => rig.cleanUp());

const run = (
  input: { budgetMs?: number; resume?: string | null } = {},
  platform: PlatformApi = platformApi('admin'),
) => backfillRevenue({ stripe, platform }, { from: FROM, now: NOW, budgetMs: 60_000, ...input });

/** An invoice made at `made` and paid at `at`. */
async function madeAt(subscription: string, made: Date, at: Date): Promise<string> {
  const { id, event } = await paid(subscription, at);
  await plant({ invoices: [{ ...event.data.object, created: seconds(made) }] });
  return id;
}
async function refund(charge: string, at: Date, status = 'succeeded'): Promise<string> {
  const id = sid('re');
  await plant({ refunds: [{ id, charge, amount: 1000, status, created: seconds(at) }] });
  return id;
}
async function dispute(charge: string, at: Date, moves: number[]): Promise<string> {
  const id = sid('du');
  const balance_transactions = moves.map((amount) => ({ amount }));
  await plant({
    disputes: [{ id, charge, amount: 500, created: seconds(at), balance_transactions }],
  });
  return id;
}

it('stores invoices by the day they were paid', async () => {
  const mine = await company();
  const before = await paid(mine.subscription, on(-0.1));
  const first = await paid(mine.subscription, on(0));
  const waited = await madeAt(mine.subscription, on(-89), on(1));
  const tooOld = await madeAt(mine.subscription, on(-91), on(1));
  expect(await run()).toEqual({
    done: true,
    resume: null,
    read: 2,
    added: 2,
    skipped: 0,
    failed: [],
  });
  const row = { source: 'invoice', amount: 3000, tenant: mine.tenantId, person: mine.userId };
  expect(await rowsOf(first.id, waited)).toEqual([row, row]);
  expect(await amounts(before.id, tooOld)).toEqual([]);
});

it('stores refunds and disputes, also those of an invoice paid before the day', async () => {
  const { subscription } = await company();
  const old = await paid(subscription, on(-30));
  const back = await refund(old.charge.id, on(2));
  const failed = await refund(old.charge.id, on(3), 'failed');
  const early = await refund((await paid(subscription, on(-40))).charge.id, on(-1));
  const lost = await dispute((await paid(subscription, on(-119))).charge.id, on(-119), [-500]);
  const won = await dispute((await paid(subscription, on(5))).charge.id, on(6), [-500, 500]);
  const waiting = await dispute((await paid(subscription, on(7))).charge.id, on(8), []);
  // Two invoices, two refunds, three disputes; the one without funds moved is skipped.
  expect(await run()).toMatchObject({ done: true, read: 7, skipped: 1, failed: [] });
  expect(await amounts(old.id)).toEqual([3000]);
  expect(await amounts(back)).toEqual([-1000]);
  expect(await amounts(failed)).toEqual([-1000, 1000]);
  expect(await amounts(early, waiting)).toEqual([]);
  expect(await amounts(lost)).toEqual([-500]);
  expect(await amounts(won)).toEqual([-500, 500]);
  // One reading of the charge stores both of its refunds.
  expect(calls.filter((c) => c.includes('/v1/refunds?charge='))).toHaveLength(1);
});

it('a second run adds nothing and reads no stored invoice again', async () => {
  const { subscription } = await company();
  const invoice = await paid(subscription, on(1));
  const back = await refund(invoice.charge.id, on(2));
  expect(await run()).toMatchObject({ read: 2, added: 2 });
  await plant({ refunds: [{ id: back, charge: 'ch_none', amount: 1, status: 'x', created: 1 }] });
  calls.length = 0;
  expect(await run()).toMatchObject({ done: true, read: 1, added: 0, skipped: 0, failed: [] });
  expect(calls).toHaveLength(3);
  expect(await amounts(invoice.id, back)).toEqual([3000, -1000]);
});

it('money of no company is skipped', async () => {
  const none = await paid(sid('sub'), on(1));
  const byHand = await paid(sid('sub'), on(1), { subscription: null });
  await plant({ refunds: [{ id: sid('re'), charge: null, created: seconds(on(1)) }] });
  expect(await run()).toMatchObject({ done: true, read: 3, added: 0, skipped: 3, failed: [] });
  expect(calls).not.toContain(`GET /v1/invoices/${byHand.id}`);
  expect(await amounts(none.id, byHand.id)).toEqual([]);
});

it('goes on where a call stopped, over pages and lists', async () => {
  const { subscription } = await company();
  const oldest = await paid(subscription, on(1));
  const middle = await paid(subscription, on(3));
  const back = await refund(oldest.charge.id, on(4));
  const lost = await dispute(middle.charge.id, on(5), [-500]);
  // A page full of invoices that are not of a subscription, between the two.
  const status_transitions = { paid_at: seconds(on(2)) };
  await plant({
    invoices: Array.from({ length: 100 }, () => ({
      id: sid('in'),
      status: 'paid',
      created: seconds(on(2)),
      status_transitions,
      parent: null,
    })),
  });
  const answers: BackfillResult[] = [];
  let resume: string | null = null;
  do {
    const answer = await run({ budgetMs: 0, resume });
    expect(answer.read).toBeLessThanOrEqual(1);
    answers.push(answer);
    resume = answer.resume;
  } while (resume);
  expect(answers[0]?.resume).toBe(`invoices:${middle.id}`);
  expect(answers.at(-1)?.done).toBe(true);
  const sum = (name: 'read' | 'added' | 'skipped') => answers.reduce((n, a) => n + a[name], 0);
  expect([sum('read'), sum('added'), sum('skipped')]).toEqual([104, 4, 100]);
  expect(await amounts(oldest.id, middle.id, back, lost)).toEqual([-500, 3000, 3000, -1000]);
});

it('what fails is listed and passed over, and the next run stores it', async () => {
  const { subscription } = await company();
  const bad = await paid(subscription, on(2));
  const good = await paid(subscription, on(1));
  const real = platformApi('admin');
  const revenue_put = vi
    .fn(real.revenue_put)
    .mockRejectedValueOnce(Object.assign(new Error('secret'), { code: 'GONE' }));
  expect(await run({}, { ...real, revenue_put })).toMatchObject({
    done: true,
    read: 2,
    added: 1,
    failed: [{ id: bad.id, code: 'GONE' }],
  });
  expect(await run()).toMatchObject({ read: 2, added: 1, failed: [] });
  expect(await amounts(bad.id, good.id)).toEqual([3000, 3000]);
});

it('a list that cannot be read, or a place that is none, is an error', async () => {
  await expect(run({ resume: 'events:evt_1' })).rejects.toThrow(RangeError);
  stripe = createStripeClient({ mockUrl: 'http://127.0.0.1:1' });
  await expect(run()).rejects.toMatchObject({ type: 'StripeConnectionError' });
});
