// The money of prepaid advertising is no revenue of a subscription (docs/DECISIONS.md, TADY merge): the
// event, the daily reading, the command over old invoices and the last reading before a deletion
// agree on it, for the invoice, its refund and its dispute, while the subscription of the same company
// is counted beside it. The clock stands in 2020, as in daily.test.ts.
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import { FUNDS_INVOICE_KIND, revenueOfEvent, type StripeClient } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runFleetTick } from '../../src/fleet/tick.ts';
import { backfillRevenue, revenuePart, storeRevenueBeforeDelete } from '../../src/revenue/index.ts';
import { holdOldRows } from './old-rows.ts';
import { DAY, revenueRig, seconds } from './rig.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const rig = revenueRig();
const { sid, plant, company, happened, paid, rowsOf } = rig;
const START = Date.parse('2020-03-10T03:00:00.000Z');
const on = (days: number): Date => new Date(START + days * DAY);

let stripe: StripeClient;
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdOldRows();
}, 120_000);
beforeEach(async () => {
  ({ stripe } = await rig.start());
  resetReportThrottle();
});
afterEach(() => rig.stop());
afterAll(async () => {
  await rig.cleanUp();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`tady\\_${rig.run}n%`]),
  );
  await release?.();
  await closeConnections();
  vi.resetModules();
});

/** An invoice with all that can happen to its money: paid, given back in part, disputed and won. */
async function wholeStory(invoice: Awaited<ReturnType<typeof paid>>) {
  const { charge } = invoice;
  const refund = { id: sid('re'), charge: charge.id, amount: 1000, status: 'succeeded' };
  const dispute = {
    id: sid('du'),
    charge: charge.id,
    amount: 500,
    created: seconds(on(-0.5)),
    balance_transactions: [{ amount: -500 }, { amount: 500 }],
  };
  await plant({
    refunds: [{ ...refund, created: seconds(on(-0.5)) }],
    disputes: [dispute],
  });
  return {
    ids: [invoice.id, refund.id, dispute.id],
    events: [
      invoice.event,
      await happened('charge.refunded', charge, on(-0.5)),
      await happened('refund.created', refund, on(-0.5)),
      await happened('charge.dispute.funds_withdrawn', dispute, on(-0.4)),
      await happened('charge.dispute.funds_reinstated', dispute, on(-0.3)),
    ],
  };
}

/** A company that paid for its subscription and for advertising. */
async function paying() {
  const mine = await company();
  const plan = await paid(mine.subscription, on(-1));
  const advertising = await paid(mine.subscription, on(-1), { subscription: null });
  const object: object = advertising.event.data.object;
  await plant({ invoices: [{ ...object, metadata: { kind: FUNDS_INVOICE_KIND } }] });
  return { ...mine, plan: await wholeStory(plan), advertising: await wholeStory(advertising) };
}

it.each(['event', 'day', 'command'] as const)(
  'read by %s: the subscription is counted, the advertising is not',
  async (way) => {
    const { plan, advertising } = await paying();
    const platform = platformApi('admin');
    if (way === 'event') {
      for (const event of [...advertising.events, ...plan.events]) {
        const result = await revenueOfEvent({ stripe, platform }, event);
        if (advertising.events.includes(event)) {
          expect(result, event.type).toEqual({ added: 0, skipped: 'no_subscription' });
        }
      }
    } else if (way === 'day') {
      const { errors, parts } = await runFleetTick({
        budgetMs: 20_000,
        now: on(0),
        cursorPrefix: sid('tady'),
        parts: [revenuePart({ stripe })],
      });
      expect(errors).toEqual([]);
      // Nothing of it is asked for again on the next days, or reported as lost.
      expect(parts.revenue).toMatchObject({ detail: { read: 10, open: 0, givenUp: 0, done: 1 } });
    } else {
      await backfillRevenue({ stripe, platform }, { from: on(-30), now: on(0), budgetMs: 60_000 });
    }
    expect((await rowsOf(...plan.ids)).map((r) => [r.source, r.amount])).toEqual([
      ['dispute', -500],
      ['dispute_won', 500],
      ['invoice', 3000],
      ['refund', -1000],
    ]);
    expect(await rowsOf(...advertising.ids)).toEqual([]);
  },
);

it('read before the deletion of the company: the same', async () => {
  const { tenantId, plan, advertising } = await paying();
  expect(
    await storeRevenueBeforeDelete(tenantId, { stripe, platform: platformApi('admin') }),
  ).toEqual({ added: 1, complete: true });
  expect((await rowsOf(...plan.ids)).map((r) => r.amount)).toEqual([3000]);
  expect(await rowsOf(...advertising.ids)).toEqual([]);
});
