/**
 * A person's budget and a refund while a move closes the tenant between a call to Stripe and the row of
 * it (TS6DS14a, point 4; docs/design/part-30.md 2.4). At every point at which a process can die the
 * window comes instead: the write that follows is refused, the caller is told so, and whoever asks again
 * after it, a person or the job, ends with one invoice, one payment and one booking of it.
 */
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type FundsDeps,
  type FundsPoint,
  fundsActor,
} from '../../../src/advertising/funds/deps.ts';
import { beginRefunds, continueRefund } from '../../../src/advertising/funds/refund.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { hostingRefusal } from '../../../src/middleware/hosting.ts';
import { setHosting } from '../../hosting/support.ts';
import {
  chargesOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fundsRig,
  invoicesAt,
  ledgerRows,
  moneyBackAt,
  receivedOf,
  refundRows,
  START,
  stoppedTenant,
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
let closed: string | null = null;
beforeAll(async () => {
  rig = await fundsRig();
}, 60_000);
const open = async () => {
  if (closed) await setHosting(closed, null);
  closed = null;
};
afterEach(async () => {
  await open();
  await rig.setClock(START);
});
afterAll(() => rig.close());

/** 310.00 a month: 220.00 for the 22 days that are left, 15% fee, 25% tax. */
const B100 = 31_000;
const B200 = 62_000;
const MONEY = [22_000, 3_300, 6_325];
const TOTAL = 31_625;
/** Longer than a try holds its charge. */
const LEASE_SECONDS = 11 * 60;

/** `deps` in which the tenant is closed at this point; `calls`: how often Stripe was asked to pay. */
function windowAt({ tenantId }: { tenantId: string }, point: FundsPoint) {
  const calls = { pay: 0 };
  let isOver = false;
  const at: FundsDeps['at'] = async (reached) => {
    if (reached !== point || isOver) return;
    isOver = true;
    closed = tenantId;
    await setHosting(tenantId, 'read_only');
  };
  const stripe = withCall(rig.stripe, 'invoices.pay', (call, args) => {
    calls.pay += 1;
    return call(...args);
  });
  return { calls, deps: { ...rig.deps(at), stripe } };
}
const set = (tenant: FundsTenant, budgetMinor: number, deps: FundsDeps) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: tenant.currency }, deps);
const refused = async (work: Promise<unknown>) =>
  expect(hostingRefusal(await work.catch((error: unknown) => error))).not.toBeNull();

describe('a budget set while the window comes', () => {
  const POINTS: FundsPoint[] = [
    'claimed',
    'draft',
    'stored',
    'line_advertising',
    'line_fee',
    'finalized',
    'opened',
    'paid',
  ];
  it.each(POINTS)('at "%s": the money is taken once and booked once', async (point) => {
    const tenant = await rig.tenant();
    const { db, customer } = tenant;
    const { deps, calls } = windowAt(tenant, point);
    await refused(set(tenant, B100, deps));
    const takenInWindow = calls.pay;
    // Nothing is paid behind a refusal: the only payment made is the one the window came after.
    expect(takenInWindow).toBe(point === 'paid' ? 1 : 0);
    expect(await ledgerRows(db)).toEqual([]);
    await open();

    // At once: the try that was cut still holds the charge, so nothing is tried beside it.
    expect(await set(tenant, B100, deps)).toMatchObject({ ok: true, paid: false });
    expect(calls.pay).toBe(takenInWindow);
    await rig.advance(LEASE_SECONDS);
    expect(await set(tenant, B100, deps)).toEqual({
      ok: true,
      paid: true,
      chargeMinor: TOTAL,
      paymentUrl: null,
    });
    expect(calls.pay).toBe(1);
    expect(await receivedOf(db)).toEqual(MONEY);
    expect((await ledgerRows(db)).length).toBe(1);
    expect((await chargesOf(db)).map(({ state }) => state)).toEqual(['paid']);
    expect(await invoicesAt(rig.stripe, customer)).toMatchObject([{ status: 'paid', payments: 1 }]);
    // And the job finds nothing to do.
    await finishCharges(db, deps);
    expect(calls.pay).toBe(1);
    expect(await receivedOf(db)).toEqual(MONEY);
  });

  it('after the payment the job alone books it, without the person', async () => {
    const tenant = await rig.tenant();
    const { deps, calls } = windowAt(tenant, 'paid');
    await refused(set(tenant, B100, deps));
    await open();
    await rig.advance(LEASE_SECONDS + 15 * 60);
    await finishCharges(tenant.db, deps);
    expect(calls.pay).toBe(1);
    expect(await receivedOf(tenant.db)).toEqual(MONEY);
  });

  it.each(['void_marked', 'voided'] as const)(
    'at "%s": the charge it replaces is never paid beside the new one',
    async (point) => {
      const tenant = await rig.tenant();
      const { db, customer } = tenant;
      await rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
      expect(await set(tenant, B200, rig.deps())).toMatchObject({ ok: true, paid: false });
      const { deps, calls } = windowAt(tenant, point);
      await refused(set(tenant, B100, deps));
      expect(calls.pay).toBe(0);
      await open();
      expect(await set(tenant, B100, deps)).toMatchObject({ ok: true, paid: true });
      expect(calls.pay).toBe(1);
      expect(await receivedOf(db)).toEqual(MONEY);
      expect((await invoicesAt(rig.stripe, customer)).map(({ status }) => status)).toEqual([
        'void',
        'paid',
      ]);
    },
  );
});

describe('a refund while the window comes', () => {
  it.each(['refund_booked', 'credit_note'] as const)(
    'at "%s": it stays on its way and the money goes back once',
    async (point) => {
      const tenant = await stoppedTenant(rig, [100_000]);
      const { db, customer } = tenant;
      const { deps } = windowAt(tenant, point);
      await refused(beginRefunds(db, fundsActor(), 'stopped', deps));
      const [row] = await refundRows(db);
      expect(row?.state).toBe('sending');
      // The ledger fell before, and the note has a key of its own: it is made once, whoever asks.
      expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
      await open();
      await continueRefund(db, String(row?.id), deps);
      await continueRefund(db, String(row?.id), deps);
      expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
      expect((await refundRows(db)).map(({ state }) => state)).toEqual(['done']);
      const { ours, stripes } = await wentBack(rig, tenant);
      expect(ours).toEqual(stripes);
      expect(ours).toEqual([[tenant.paid[0]?.invoiceId, 143_750]]);
    },
  );
});
