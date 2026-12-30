/**
 * Before a tenant is deleted its advertising money is settled (Q41.522, contract sections 13 and
 * 17.6). 1,000.00 costs 1,437.50: a fee of 15%, and the stand-in's tax of 25% on both. The clock
 * starts on 10 December.
 */
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import {
  FundsNotSettledError,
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
import { createStripeClient } from '../../../src/billing/index.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  Crash,
  change,
  chargesOf,
  claimedCharge,
  copyPaid,
  crashAt,
  type FundsRig,
  type FundsTenant,
  fund,
  fundingOf,
  fundsRig,
  invoicesAt,
  ledgerRows,
  leftOf,
  moneyBackAt,
  type PaidCharge,
  payableNow,
  payCharge,
  refundRows,
  START,
  stop,
  wentBack,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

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
    await spendDay(db, '2026-12-11', 0);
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

describe('funds deletion: many invoices', () => {
  const MANY = 300;
  const EACH = 1_000;
  /** What a call of Stripe takes. */
  const CALL_MS = 150;

  /**
   * A closed tenant with `many` paid invoices, stopped long ago, with the money of the newest
   * `left` still there. `syncedAt`: when its invoices were read; default: so long ago that it no longer counts.
   */
  async function rich(
    left: number,
    { many = MANY, syncedAt = new Date(rig.now().getTime() - 7 * DAY * 1_000) } = {},
  ) {
    const tenant = await rig.tenant();
    const { db } = tenant;
    const paid = await payCharge(rig, tenant, EACH);
    const copies = await copyPaid(rig, tenant, paid, many - 1, syncedAt);
    await change(db, (tx) =>
      tx.query(
        `update tenant.ads_charges set synced_at = $2::timestamptz
      where tenant_id = $1::uuid and id = $3::uuid`,
        [tx.tenantId, syncedAt.toISOString(), paid.chargeId],
      ),
    );
    if (left < many) await spendDay(db, '2026-12-09', (many - left) * EACH);
    const stoppedAt = new Date(rig.now().getTime() - 40 * DAY * 1_000);
    await fund(db, { renew: false, stoppedAt, refundAfter: stoppedAt });
    await closeTenant(tenant.tenantId);
    return { ...tenant, paid: [paid, ...copies] };
  }

  /**
   * A client of its own, and a clock on which each of its calls takes 150 ms while nobody waits:
   * what ran at the same moment, counted for real, shares the time.
   */
  function slow() {
    const stripe = createStripeClient({ mockUrl: rig.mock.url });
    const seen = { calls: 0, under: 0, most: 1 };
    stripe.on('request', () => {
      seen.calls += 1;
      seen.under += 1;
      seen.most = Math.max(seen.most, seen.under);
    });
    stripe.on('response', () => {
      seen.under -= 1;
    });
    const ticks = () => (seen.calls * CALL_MS) / seen.most;
    return { seen, ticks, deps: { ...rig.deps(), stripe, ticks } };
  }
  /** One call of the deletion: how long it took on that clock, and why it was refused; null: over. */
  async function once(tenant: Pick<FundsTenant, 'tenantId'>, more: Partial<FundsDeps> = {}) {
    const { seen, ticks, deps } = slow();
    const error = await settle(tenant, { ...deps, ...more }).then(
      () => null,
      (error: unknown) => error,
    );
    if (error !== null && !(error instanceof FundsNotSettledError)) throw error;
    return { ms: ticks(), most: seen.most, reason: error?.reason ?? null };
  }
  /** These were read a moment ago, as by an earlier call of the same deletion. */
  const readNow = ({ db }: FundsTenant, of: PaidCharge[]) =>
    change(db, (tx) =>
      tx.query(
        `update tenant.ads_charges set synced_at = $2::timestamptz
          where tenant_id = $1::uuid and id = any($3::uuid[])`,
        [tx.tenantId, rig.now().toISOString(), of.map(({ chargeId }) => chargeId)],
      ),
    );
  const readSince = async ({ db }: FundsTenant) =>
    (await chargesOf(db)).filter(({ syncedAt }) => syncedAt?.getTime() === rig.now().getTime())
      .length;

  /** What one call did within its time, and that it kept to it: few at once, never one by one. */
  function expectInTime({ ms, most }: { ms: number; most: number }): void {
    expect(ms).toBeLessThan(20_000);
    expect(most).toBe(4);
  }

  it('300 to read: a call ends within 20 s and refuses while one is unread', async () => {
    const tenant = await rich(0);
    const call = await once(tenant);
    expectInTime(call);
    // Nothing is left to pay back, and still it is refused.
    expect(call.reason).toBe(OPEN);
    const read = await readSince(tenant);
    expect(read).toBeGreaterThan(60);
    expect(read).toBeLessThan(MANY);
  });

  it('staff call once a day: every call gets further, and the deletion comes to an end', async () => {
    const tenant = await rich(3, { many: 24 });
    /** So slow that a call reads some of the 24 and never all. */
    const day = async () => {
      const { deps, seen } = slow();
      return once(tenant, { ...deps, ticks: () => seen.calls * 700 });
    };
    const reasons: (FundsNotSettledReason | null)[] = [];
    do {
      reasons.push((await day()).reason);
      await rig.advance(DAY);
    } while (reasons.at(-1) !== null && reasons.length < 12);
    expect(reasons.slice(0, 2)).toEqual([OPEN, OPEN]);
    expect(reasons.at(-1)).toBeNull();
    await expectSettled(tenant);
  });

  it('a kill while it reads: the next call goes on where that one stopped', async () => {
    const tenant = await rich(0);
    const asked: unknown[] = [];
    /** Dies when it asks for the invoice after so many. */
    const dying = (after: number) =>
      withCall(slow().deps.stripe, 'invoices.retrieve', (call, args) => {
        if (asked.length === after) throw new Crash('paid');
        asked.push(args[0]);
        return call(...args);
      });
    for (const after of [24, 48]) {
      const running = settle(tenant, { ...rig.deps(), stripe: dying(after) });
      await expect(running).rejects.toThrow(Crash);
      expect(await readSince(tenant)).toBe(after);
    }
    // The oldest first, and none of them twice.
    expect(asked.toSorted()).toEqual(
      tenant.paid
        .slice(0, 48)
        .map(({ invoiceId }) => invoiceId)
        .toSorted(),
    );
  });

  it('a refund made outside on the last of the 300 is found before the deletion is allowed', async () => {
    const tenant = await rich(0);
    const last = tenant.paid.at(-1) as PaidCharge;
    await rig.control(`/mock/invoices/${last.invoiceId}/refund`, { amount: 200 });
    // The calls before this one have read all but the last 60.
    await readNow(tenant, tenant.paid.slice(0, -60));
    expect(await refundedOf(tenant)).toEqual([]);
    const call = await once(tenant);
    expectInTime(call);
    expect(call.reason).toBeNull();
    expect(await refundedOf(tenant)).toEqual([last.chargeId]);
  });

  it('28 of 300 to pay back: a call ends within 20 s, has paid some back and refuses', async () => {
    const tenant = await rich(28, { syncedAt: rig.now() });
    const call = await once(tenant);
    expectInTime(call);
    expect(call.reason).toBe(REFUND);
    const { length } = moneyBackAt(rig, tenant.customer).notes;
    expect(length).toBeGreaterThan(12);
    expect(await leftOf(tenant.db)).toBe((28 - length) * EACH);
    // For the next call, or for the job when the tenant is opened again.
    expect((await fundingOf(tenant.db)).refundAfter).not.toBeNull();
  });

  it('more refunds that wait at Stripe than a call can ask after: each gets its turn', async () => {
    const tenant = await rich(12, { many: 12, syncedAt: rig.now() });
    while ((await once(tenant)).reason !== null);
    // As if Stripe had them all on their way still.
    for (const refund of moneyBackAt(rig, tenant.customer).refunds) {
      (rig.mock.state.refunds.get(refund.id) as { status: string }).status = 'pending';
    }
    await change(tenant.db, (tx) =>
      tx.query(`update tenant.ads_refunds set state = 'waiting' where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]),
    );
    const askedSince = async (since: Date) =>
      (await refundRows(tenant.db)).filter(({ syncedAt }) => syncedAt && syncedAt >= since).length;
    const since = await rig.advance(60).then(() => rig.now());
    const asked: number[] = [0];
    while ((asked.at(-1) as number) < 12 && asked.length < 8) {
      const { deps, seen } = slow();
      await refused(tenant, REFUND, { ...deps, ticks: () => seen.calls * 700 });
      asked.push(await askedSince(since));
      await rig.advance(60);
    }
    expect(asked[1]).toBeLessThan(12);
    expect(asked.at(-1)).toBe(12);
  });

  it('two calls at once: every invoice is paid back once', async () => {
    const tenant = await rich(8, { many: 10, syncedAt: rig.now() });
    for (let calls = 0; calls < 5; calls += 1) {
      const both = await Promise.all([once(tenant), once(tenant)]);
      for (const { ms } of both) expect(ms).toBeLessThan(20_000);
      if (both.some(({ reason }) => reason === null)) break;
    }
    expect(await once(tenant)).toMatchObject({ reason: null });
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(8);
    await expectSettled(tenant);
  });

  it('a kill while it pays back: nothing is lost and nothing goes back twice', async () => {
    const tenant = await rich(8, { many: 20, syncedAt: rig.now() });
    // The money is off the ledger and Stripe was not asked.
    await expect(settle(tenant, rig.deps(crashAt('refund_booked')))).rejects.toThrow(Crash);
    expect(await leftOf(tenant.db)).toBe(4 * EACH);
    expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
    while ((await once(tenant)).reason !== null);
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(8);
    await expectSettled(tenant);
  });

  it('a refund that Stripe refuses does not stand before the others, and is told of once', async () => {
    const tenant = await rich(8, { many: 20, syncedAt: rig.now() });
    const newest = tenant.paid.slice(-4).map(({ invoiceId }) => invoiceId);
    const { deps } = slow();
    const stripe = withCall(deps.stripe, 'creditNotes.preview', (call, args) => {
      const { invoice } = args[0] as Stripe.CreditNotePreviewParams;
      if (!newest.includes(invoice as string)) return call(...args);
      throw new rig.stripe.errors.StripeInvalidRequestError({
        statusCode: 400,
        code: 'no',
      } as never);
    });
    for (const _ of [1, 2]) await refused(tenant, REFUND, { ...deps, stripe });
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(4);
    expect(await leftOf(tenant.db)).toBe(4 * EACH);
    expect(alarms.map(({ invoiceId }) => invoiceId).sort()).toEqual(newest.toSorted());
    // An hour later it is tried again.
    await rig.advance(3_600);
    while ((await once(tenant)).reason !== null);
    await expectSettled(tenant);
  });
});

/** The charges the ledger has a refund of. */
const refundedOf = async ({ db }: FundsTenant) =>
  (await ledgerRows(db)).filter(([kind]) => kind === 'refunded').map((row) => row.at(-1));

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
