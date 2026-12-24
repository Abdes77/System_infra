/**
 * Before a tenant is deleted its advertising money is settled (Q41.522, contract sections 13 and
 * 17.6). 1,000.00 costs 1,437.50: a fee of 15%, and the stand-in's tax of 25% on both. The clock
 * starts on 10 December.
 */
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import {
  type FundsNotSettledReason,
  settleFundsForDeletion,
} from '../../../src/advertising/funds/deletion.ts';
import { type FundsDeps, fundsActor } from '../../../src/advertising/funds/deps.ts';
import { ensureInvoice } from '../../../src/advertising/funds/invoice.ts';
import { beginRefunds } from '../../../src/advertising/funds/refund.ts';
import { openRefunds } from '../../../src/advertising/funds/refund-rows.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import { adjustFunds, staffRefund } from '../../../src/advertising/funds/staff.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { type BudgetSharePort, registerBudgetShare } from '../../../src/advertising/share-port.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  change,
  chargesOf,
  claimedCharge,
  type FundsRig,
  type FundsTenant,
  fund,
  fundingOf,
  fundsRig,
  invoicesAt,
  leftOf,
  moneyBackAt,
  payableNow,
  payCharge,
  refundRows,
  START,
  stop,
  wentBack,
  withCall,
} from './support.ts';

let rig: FundsRig;
const alarms: FundsAlarm[] = [];
const noPort = () => registerBudgetShare(null as unknown as BudgetSharePort);
beforeAll(async () => {
  rig = await fundsRig();
});
beforeEach(() => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
});
afterEach(async () => {
  noPort();
  await rig.setClock(START);
});
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const DAY = 86_400;
const MEDIA = 100_000;
const OPEN = 'advertising_not_settled';
const REFUND = 'advertising_refund_open';

const settle = ({ tenantId }: Pick<FundsTenant, 'tenantId'>, deps: FundsDeps = rig.deps()) =>
  settleFundsForDeletion(tenantId, deps);
const refused = (
  tenant: Pick<FundsTenant, 'tenantId'>,
  reason: FundsNotSettledReason,
  deps?: FundsDeps,
) => expect(settle(tenant, deps)).rejects.toMatchObject({ name: 'FundsNotSettledError', reason });

/** A closed tenant that paid one invoice for each media and was never stopped. */
async function closedTenant(medias = [MEDIA]) {
  const tenant = await rig.tenant();
  const { db, tenantId } = tenant;
  await fund(db, { renew: true, budgetMinor: MEDIA, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
  const paid = [];
  for (const mediaMinor of medias) {
    paid.push(await payCharge(rig, tenant, mediaMinor));
    await rig.advance(3_600);
  }
  await closeTenant(tenantId);
  return { ...tenant, paid };
}
const spendDay = (db: TenantDb, day: string, spendMinor: number) =>
  change(db, (tx) => bookSpend(tx, { accountId: 'act_1', day, spendMinor, currency: 'EUR' }));
const next = (customer: string, what: 'refund', body: object) =>
  rig.control(`/mock/customers/${customer}/next-${what}`, body);
const staff = () => ({ userId: null, staffId: newId(), requestId: newId() });
/** Neither side has more than the other, and nothing is on its way. */
async function expectSettled(tenant: FundsTenant): Promise<void> {
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
  expect(await tenant.db.read((tx) => openRefunds(tx))).toEqual([]);
}
/** Every method of Stripe that is called fails the test. */
const noStripe = (): Stripe =>
  new Proxy(rig.stripe, {
    get(client, name) {
      if (name === 'errors') return client.errors;
      throw new Error(`Stripe was called: ${String(name)}`);
    },
  });
const silent = (path: `${string}.${string}`): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, async () => {
    throw new rig.stripe.errors.StripeConnectionError({ message: 'no answer' } as never);
  }),
});

describe('funds deletion: comes to an end', () => {
  it('closed and never stopped: stopped by the first call, paid back 7 days later, then settled', async () => {
    const tenant = await closedTenant([MEDIA, 40_000]);
    const { db, customer } = tenant;
    const other = await closedTenant();
    await spendDay(db, '2026-12-09', 30_000);
    await refused(tenant, OPEN);
    const stoppedAt = rig.now();
    expect(await fundingOf(db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      stoppedAt,
      // As soon as spending allows, also when the tenant is opened again and the job pays it back.
      refundAfter: new Date(stoppedAt.getTime() + 7 * DAY * 1_000),
    });
    await spendDay(db, '2026-12-10', 10_000);
    await rig.advance(7 * DAY - 1);
    await refused(tenant, OPEN);
    // Asking again does not move the day.
    expect(await fundingOf(db)).toMatchObject({ stoppedAt });
    expect(await refundRows(db)).toEqual([]);

    await rig.advance(1);
    await next(customer, 'refund', { pending: 'insufficient_funds' });
    await refused(tenant, REFUND);
    const rows = await refundRows(db);
    expect(rows).toMatchObject([
      { cause: 'deleted', mediaMinor: 40_000 },
      { cause: 'deleted', mediaMinor: 60_000 },
    ]);
    await refused(tenant, REFUND);
    expect(await refundRows(db)).toHaveLength(2);

    const waiting = rows.find(({ state }) => state === 'waiting');
    await rig.control(`/mock/refunds/${waiting?.stripeRefundId}/succeed`);
    await settle(tenant);
    await settle(tenant);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(2);
    expect(await leftOf(db)).toBe(0);
    await expectSettled(tenant);
    // Nobody else's money was touched.
    expect(await leftOf(other.db)).toBe(MEDIA);
    expect(await fundingOf(other.db)).toMatchObject({ renew: true, stoppedAt: null });
  });

  it('never stopped and lead finding open: the first call stops it, so it ends', async () => {
    const tenant = await closedTenant();
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async () => 'open',
    });
    await refused(tenant, OPEN);
    await rig.advance(34 * DAY);
    await refused(tenant, OPEN);
    await rig.advance(DAY);
    await settle(tenant);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectSettled(tenant);
  });

  it('money of staff only, never a budget, lead finding open: stopped by the first call too', async () => {
    const tenant = await rig.tenant();
    const { db } = tenant;
    await adjustFunds(db, staff(), { mediaMinor: 5_000, reason: 'Our own company' }, rig.deps());
    await closeTenant(tenant.tenantId);
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async () => 'open',
    });
    await refused(tenant, OPEN);
    expect(await fundingOf(db)).toMatchObject({ renew: false, stoppedAt: rig.now() });
    await rig.advance(35 * DAY - 1);
    await refused(tenant, OPEN);
    await rig.advance(1);
    await settle(tenant);
  });

  it('a refund that had arrived came back and nobody was told: found, and refused', async () => {
    const tenant = await closedTenant();
    const { db } = tenant;
    await refused(tenant, OPEN);
    await rig.advance(7 * DAY);
    await settle(tenant);
    const [row] = await refundRows(db);
    expect(row).toMatchObject({ state: 'done' });
    await rig.control(`/mock/refunds/${row?.stripeRefundId}/fail`, { reason: 'declined' });
    await refused(tenant, REFUND);
    expect(await leftOf(db)).toBe(MEDIA);
  });

  it('a refund that waits on another invoice than the one its charge holds is followed', async () => {
    const tenant = await rig.tenant();
    const { db, tenantId, customer } = tenant;
    await fund(db, { renew: true, agreedBudgetMinor: MEDIA });
    const charge = await claimedCharge(tenant, rig.now());
    const { id: held } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    const { id: other } = await rig.stripe.invoices.create({
      customer,
      currency: 'eur',
      automatic_tax: { enabled: true },
      metadata: { kind: 'advertising_funds', tenantId, chargeId: charge.id },
    });
    for (const [part, amount] of [
      ['advertising', MEDIA],
      ['fee', 15_000],
    ] as const) {
      await rig.stripe.invoiceItems.create({
        invoice: other,
        customer,
        amount,
        currency: 'eur',
        tax_behavior: 'exclusive',
        metadata: { part },
      });
    }
    await rig.stripe.invoices.finalizeInvoice(other);
    await rig.control(`/mock/invoices/${other}/pay`);
    expect(await syncInvoice(other, rig.deps())).toMatchObject({ booked: 1 });
    await stop(rig, db);
    await closeTenant(tenantId);
    await rig.advance(7 * DAY);

    await next(customer, 'refund', { pending: 'insufficient_funds' });
    await refused(tenant, REFUND);
    const [row] = await refundRows(db);
    await rig.control(`/mock/refunds/${row?.stripeRefundId}/succeed`);
    // The invoice its charge holds knows nothing of it.
    await syncInvoice(held, rig.deps());
    expect(await refundRows(db)).toMatchObject([{ state: 'waiting' }]);
    await settle(tenant);
    expect(await refundRows(db)).toMatchObject([{ state: 'done' }]);
    expect(moneyBackAt(rig, customer).notes).toMatchObject([{ invoice: other }]);
  });

  it('days of spending are missing: refused for 35 days, then settled', async () => {
    const tenant = await closedTenant();
    const { db } = tenant;
    await spendDay(db, '2026-12-09', 30_000);
    await refused(tenant, OPEN);
    // The account's last booked day is out of the window one day after this one.
    for (const day of ['2026-12-18', '2027-01-13']) {
      await rig.setClock(`${day}T23:00:00Z`);
      await refused(tenant, OPEN);
    }
    expect(await refundRows(db)).toEqual([]);
    await rig.setClock('2027-01-14T23:00:00Z');
    await settle(tenant);
    expect(await refundRows(db)).toMatchObject([{ mediaMinor: 70_000, state: 'done' }]);
    await expectSettled(tenant);
  });

  it('Stripe does not answer before the refund, or its answer is lost: refused, paid back once', async () => {
    const tenant = await closedTenant();
    const { db, customer } = tenant;
    await refused(tenant, OPEN);
    await rig.advance(7 * DAY);
    await expect(settle(tenant, silent('creditNotes.preview'))).rejects.toMatchObject({
      reason: OPEN,
      message: expect.stringContaining('(StripeConnectionError)'),
    });
    expect(await refundRows(db)).toEqual([]);

    const losing = withCall(rig.stripe, 'creditNotes.create', async (call, args) => {
      await call(...args);
      throw new rig.stripe.errors.StripeConnectionError({ message: 'lost' } as never);
    });
    await refused(tenant, REFUND, { ...rig.deps(), stripe: losing });
    // Its refund is on its way, so that is the reason, whatever else cannot be read.
    await refused(tenant, REFUND, silent('invoices.retrieve'));
    await rig.advance(2 * DAY);
    await settle(tenant);
    expect(await refundRows(db)).toMatchObject([{ state: 'done' }]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    await expectSettled(tenant);
  });

  it('two calls at once: paid back once', async () => {
    const tenant = await closedTenant();
    await refused(tenant, OPEN);
    await rig.advance(7 * DAY);
    await Promise.allSettled([settle(tenant), settle(tenant)]);
    await settle(tenant);
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(1);
    await expectSettled(tenant);
  });

  it('what is no failure of Stripe is thrown as it is', async () => {
    const tenant = await closedTenant();
    const stripe = withCall(rig.stripe, 'invoices.retrieve', async () => {
      throw new RangeError('a fault of ours');
    });
    await expect(settle(tenant, { ...rig.deps(), stripe })).rejects.toThrow(RangeError);
  });
});

describe('funds deletion: failed refund', () => {
  async function failed() {
    const tenant = await closedTenant();
    const { db, customer } = tenant;
    await refused(tenant, OPEN);
    await rig.advance(7 * DAY);
    await next(customer, 'refund', { pending: 'insufficient_funds' });
    await refused(tenant, REFUND);
    const [row] = await refundRows(db);
    await rig.control(`/mock/refunds/${row?.stripeRefundId}/fail`, { reason: 'declined' });
    // The deletion does not try again by itself.
    await refused(tenant, REFUND);
    await refused(tenant, REFUND);
    expect(await refundRows(db)).toMatchObject([{ state: 'failed' }]);
    expect(await leftOf(db)).toBe(MEDIA);
    expect(alarms).toMatchObject([{ code: 'refund_failed' }]);
    return tenant;
  }

  it('staff pay it back again: settled', async () => {
    const tenant = await failed();
    expect(await staffRefund(tenant.db, staff(), rig.deps())).toEqual({ refundMinor: MEDIA });
    await settle(tenant);
    await expectSettled(tenant);
  });

  it('staff paid it by hand and book it out: settled, nothing goes out at Stripe', async () => {
    const tenant = await failed();
    const { db, customer } = tenant;
    const out = (mediaMinor: number) =>
      adjustFunds(db, staff(), { mediaMinor, reason: 'Paid by bank transfer' }, rig.deps());
    await out(1 - MEDIA);
    await refused(tenant, REFUND);
    await out(-1);
    await settle(tenant);
    expect(moneyBackAt(rig, customer).refunds).toHaveLength(1);
  });
});

describe('funds deletion: nothing to settle', () => {
  const silentStripe = () => ({ ...rig.deps(), stripe: noStripe() });

  it('no row in the ledger and no charge: neither Stripe nor lead finding is asked', async () => {
    const tenant = await rig.tenant();
    let asked = 0;
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async () => {
        asked += 1;
        return 'open';
      },
    });
    const before = await fundingOf(tenant.db);
    await settle(tenant, silentStripe());
    // Another tenant's money is none of its own.
    await closedTenant();
    await settle(tenant, silentStripe());
    // A deletion that is run again: the tenant is gone.
    await settle({ tenantId: newId() }, silentStripe());
    expect(asked).toBe(0);
    expect(await fundingOf(tenant.db)).toEqual(before);
  });

  it('only money of staff: collection ends, and nothing is asked of Stripe', async () => {
    const tenant = await rig.tenant();
    const { db } = tenant;
    await fund(db, { renew: true });
    await adjustFunds(db, staff(), { mediaMinor: 5_000, reason: 'Goodwill' }, rig.deps());
    await settle(tenant, silentStripe());
    expect(await fundingOf(db)).toMatchObject({ renew: false, stoppedAt: rig.now() });
    expect(await leftOf(db)).toBe(5_000);
  });
});

describe('funds deletion: void', () => {
  /** A tenant whose first charge can still be paid on its page. */
  async function unpaidTenant(renew = true) {
    const tenant = await rig.tenant();
    const { db } = tenant;
    await fund(db, { renew, ...(!renew && { stoppedAt: rig.now() }) });
    const charge = await claimedCharge(tenant, rig.now());
    const { id } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    await closeTenant(tenant.tenantId);
    expect(payableNow(rig, tenant.customer)).toBe(1);
    return { ...tenant, invoiceId: id };
  }

  it.each([
    ['never stopped', true],
    ['stopped before', false],
  ])('an unpaid invoice, %s: void at Stripe too, and settled at once', async (_, renew) => {
    const tenant = await unpaidTenant(renew);
    await settle(tenant);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(await chargesOf(tenant.db)).toMatchObject([{ state: 'void', nextAt: null }]);
    expect(await invoicesAt(rig.stripe, tenant.customer)).toMatchObject([{ status: 'void' }]);
  });

  it('Stripe is silent: refused while the invoice can be paid', async () => {
    const tenant = await unpaidTenant();
    await refused(tenant, OPEN, silent('invoices.voidInvoice'));
    expect(payableNow(rig, tenant.customer)).toBe(1);
    expect(await tenant.db.read(unsettledVoids)).toHaveLength(1);
    await settle(tenant);
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('paid and never told of: its money is booked and paid back', async () => {
    const tenant = await unpaidTenant();
    const { db, invoiceId } = tenant;
    await rig.control(`/mock/invoices/${invoiceId}/pay`);
    await refused(tenant, OPEN);
    expect(await leftOf(db)).toBe(MEDIA);
    await rig.advance(7 * DAY);
    await settle(tenant);
    expect(await leftOf(db)).toBe(0);
    await expectSettled(tenant);
  });
});

describe('funds deletion: lead finding still under way', () => {
  /** A port that books 300.00 of letters when it is asked, and answers `now`. */
  function finder(now: 'open' | 'settled', usedMinor = 30_000) {
    const port = { now, times: 0 };
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async (tx) => {
        port.times += 1;
        await bookEntry(tx, {
          sourceKey: 'finder:1',
          kind: 'shared',
          mediaMinor: -usedMinor,
          feeMinor: 0,
          taxMinor: 0,
          currency: 'EUR',
          accountId: null,
          day: null,
          chargeId: null,
          note: null,
        });
        return port.now;
      },
    });
    return port;
  }

  it('open: refused, its bookings kept; then paid back less what it used', async () => {
    const tenant = await closedTenant();
    const { db } = tenant;
    const port = finder('open');
    // It closes its month when it is asked, so it is asked only after the spending.
    await refused(tenant, OPEN);
    await rig.advance(7 * DAY - 1);
    await refused(tenant, OPEN);
    expect(port.times).toBe(0);
    await rig.advance(1);
    await refused(tenant, OPEN);
    expect(port.times).toBe(1);
    expect(await leftOf(db)).toBe(70_000);
    expect(await refundRows(db)).toEqual([]);
    port.now = 'settled';
    await settle(tenant);
    expect(await refundRows(db)).toMatchObject([{ mediaMinor: 70_000, state: 'done' }]);
    await expectSettled(tenant);
  });

  it('nothing is left to pay back: refused all the same until it is settled', async () => {
    const tenant = await closedTenant();
    await refused(tenant, OPEN);
    await beginRefunds(tenant.db, fundsActor(), 'stopped', rig.deps());
    expect(await leftOf(tenant.db)).toBe(0);
    const port = finder('open', 0);
    await rig.advance(7 * DAY);
    await refused(tenant, OPEN);
    port.now = 'settled';
    await settle(tenant);
    expect(port.times).toBe(2);
  });

  it('open for ever: one alarm, refused at 34 days, settled after 35', async () => {
    const tenant = await closedTenant();
    const { db, tenantId } = tenant;
    finder('open');
    await refused(tenant, OPEN);
    for (const days of [7, 1, 26]) {
      await rig.advance(days * DAY);
      await refused(tenant, OPEN);
    }
    expect(alarms).toEqual([{ code: 'share_open', tenantId }]);
    await rig.advance(DAY);
    await settle(tenant);
    expect(alarms).toHaveLength(1);
    expect(await refundRows(db)).toMatchObject([{ mediaMinor: 70_000, state: 'done' }]);
    await expectSettled(tenant);
  });
});
