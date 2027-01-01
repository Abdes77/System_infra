/**
 * Fourteen months of one tenant (Q41.516, Q41.518): the clock moves, spending is booked day by day,
 * and every invoice is compared with an amount worked out by hand. The cases follow one another.
 *
 * The budget is 930.00: 30.00 a day in a month of 31 days, 31.00 in one of 30, 33.22 in one of 28.
 * The fee is 15%. The spending of a day is booked two days later, so on the day of a renewal, five
 * days before the month, six days are not settled.
 */
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, dayOf } from '../../../src/advertising/funds/amounts.ts';
import { ledgerOf } from '../../../src/advertising/funds/book.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import {
  agreedTenant,
  change,
  chargesOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fundsRig,
  invoicesAt,
  messagesOf,
  payableNow,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const BUDGET = 93_000;

/** What advertising spent: per account, from this day to that one, so much a day. */
const SPENDING: [account: string, from: string, to: string, perDay: number][] = [
  ['a', '2026-12-10', '2026-12-31', 2_500],
  ['a', '2027-01-01', '2027-03-09', 3_000],
  ['a', '2027-03-10', '2027-04-15', 6_000],
  ['a', '2027-04-16', '2027-04-30', 3_000],
  ['a', '2027-05-01', '2027-05-31', 2_000],
  ['a', '2027-06-01', '2027-07-03', 3_000],
  // The money for July never came: advertising stands still until August.
  ['a', '2027-07-04', '2027-07-31', 0],
  ['a', '2027-08-01', '2027-08-31', 3_000],
  // A second account, whose figures come two days later than those of the first; then it is closed.
  ['a', '2027-09-01', '2027-10-31', 2_000],
  ['b', '2027-09-01', '2027-10-05', 1_000],
  ['a', '2027-11-01', '2027-12-03', 3_000],
  // The worker stood still, so the money for December came on the 10th.
  ['a', '2027-12-04', '2027-12-09', 0],
  ['a', '2027-12-10', '2027-12-31', 2_500],
  ['a', '2028-01-01', '2028-01-04', 3_000],
  ['a', '2028-01-05', '2028-01-31', 1_000],
];
const SETTLED_AFTER: Record<string, number> = { a: 2, b: 4 };

let rig: FundsRig;
let tenant: FundsTenant;
beforeAll(async () => {
  rig = await fundsRig({ webhooks: true });
  await rig.setClock('2026-12-10T12:00:00Z');
  tenant = await agreedTenant(rig);
});
afterAll(async () => {
  await rig.close();
});

const bookedTo: Record<string, string> = {};
/** Books every day that is settled by now, each by itself. */
async function bookSettled(): Promise<void> {
  const today = dayOf(rig.now());
  await change(tenant.db, async (tx) => {
    for (const [accountId, from, to, spendMinor] of SPENDING) {
      const settled = addDays(today, -(SETTLED_AFTER[accountId] as number));
      for (let day = from; day <= to && day <= settled; day = addDays(day, 1)) {
        if (day <= (bookedTo[accountId] ?? '')) continue;
        await bookSpend(tx, { accountId, day, spendMinor, currency: 'EUR' });
        bookedTo[accountId] = day;
      }
    }
  });
}

/** Noon of the day: what is settled is booked, then the job runs. */
async function on(...days: string[]): Promise<void> {
  for (const day of days) {
    await rig.setClock(`${day}T12:00:00Z`);
    await bookSettled();
    await finishCharges(tenant.db, rig.deps());
  }
}
/** The days of a month on which the job has nothing to charge, up to the renewal. */
const quietly = (month: string) => on(...['01', '02', '03', '15'].map((day) => `${month}-${day}`));

const set = (budgetMinor: number) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());
const nextPayment = (plan: object) =>
  rig.control(`/mock/customers/${tenant.customer}/next-payment`, plan);

const seen = new Set<string>();
/** The invoices since the last look: how they stand, their media and their fee. */
async function newInvoices(): Promise<unknown[][]> {
  const invoices = await invoicesAt(rig.stripe, tenant.customer);
  const fresh = invoices.filter(({ id }) => !seen.has(id));
  for (const { id } of fresh) seen.add(id);
  return fresh.map(({ status, lines }) => [status, ...lines.map(([, amount]) => amount)]);
}
const leftNow = async () => (await tenant.db.read(ledgerOf)).leftMinor;

describe('fourteen months', () => {
  it('1, December: begun on the 10th for 22 days', async () => {
    expect(await set(BUDGET)).toMatchObject({ ok: true, paid: true });
    expect(await newInvoices()).toEqual([['paid', 66_000, 9_900]]);
    await on('2026-12-11', '2026-12-20', '2026-12-26');
    expect(await newInvoices()).toEqual([]);
    // 660 − 16 × 25 = 260 are left, 6 × 30 = 180 are needed: 80 are carried.
    await on('2026-12-27', '2026-12-28', '2026-12-31');
    expect(await newInvoices()).toEqual([['paid', 85_000, 12_750]]);
  });

  it('2, January: all but 30.00 is spent', async () => {
    await quietly('2027-01');
    // Paid 660 + 850, spent 550 + 25 × 30: 210 are left, 180 are needed.
    await on('2027-01-26', '2027-01-27', '2027-01-31');
    expect(await newInvoices()).toEqual([['paid', 90_000, 13_500]]);
  });

  it('3, February: 28 days, renewed on the 24th', async () => {
    await quietly('2027-02');
    await on('2027-02-23');
    expect(await newInvoices()).toEqual([]);
    // 930 were there on the 1st: 270 are left, 6 × 33.22 = 199.32 are needed, 70.68 are carried.
    await on('2027-02-24', '2027-02-28');
    expect(await newInvoices()).toEqual([['paid', 85_932, 12_890]]);
  });

  it('4, March: raised to twice as much on the 10th', async () => {
    await quietly('2027-03');
    await rig.setClock('2027-03-10T12:00:00Z');
    expect(await set(2 * BUDGET)).toMatchObject({ ok: true, paid: true });
    // 22 days at 30.00 more.
    expect(await newInvoices()).toEqual([['paid', 66_000, 9_900]]);
    // 949.32 + 660 − 9 × 30 − 16 × 60 = 379.32 are left, 6 × 60 = 360 are needed.
    await on('2027-03-11', '2027-03-26', '2027-03-27', '2027-03-31');
    expect(await newInvoices()).toEqual([['paid', 184_068, 27_610]]);
  });

  it('5, April: lowered again on the 16th', async () => {
    await quietly('2027-04');
    await rig.setClock('2027-04-16T12:00:00Z');
    expect(await set(BUDGET)).toMatchObject({ ok: true, paid: true, chargeMinor: 0 });
    expect(await newInvoices()).toEqual([]);
    // 1,860 − 15 × 60 − 9 × 30 = 690 are left, 6 × 31 = 186 are needed, 504 are carried.
    await on('2027-04-25', '2027-04-26', '2027-04-30');
    expect(await newInvoices()).toEqual([['paid', 42_600, 6_390]]);
  });

  it('6, May: little is spent', async () => {
    await quietly('2027-05');
    // 936 − 25 × 20 = 436 are left, 180 are needed, 256 are carried.
    await on('2027-05-26', '2027-05-27', '2027-05-31');
    expect(await newInvoices()).toEqual([['paid', 67_400, 10_110]]);
  });

  it('7, June: until the renewal nothing is asked for', async () => {
    await quietly('2027-06');
    expect(await newInvoices()).toEqual([]);
  });

  it('7, June: the renewal for July is declined, four times', async () => {
    // 990 − 24 × 30 = 270 are left, 186 are needed, 84 are carried.
    for (const day of ['2027-06-26', '2027-06-28', '2027-06-30']) {
      await nextPayment({ fail: 'card_declined' });
      await on(day, addDays(day, 1));
    }
    expect(await newInvoices()).toEqual([['open', 84_600, 12_690]]);
  });

  it('8, July: it stays unpaid, and nothing is owed for it', async () => {
    await nextPayment({ fail: 'card_declined' });
    await on('2027-07-02');
    expect((await chargesOf(tenant.db)).at(-1)).toMatchObject({ state: 'failed', tries: 4 });
    // 90.00 were left from June: three days.
    await on('2027-07-05', '2027-07-15', '2027-07-26');
    expect(await leftNow()).toBe(0);
    expect(await newInvoices()).toEqual([]);
    await on('2027-07-27', '2027-07-31');
    expect(await newInvoices()).toEqual([['paid', 93_000, 13_950]]);
    const [july, august] = (await chargesOf(tenant.db)).slice(-2);
    expect(july).toMatchObject({ throughMonth: '2027-07', state: 'void', mediaMinor: 84_600 });
    expect(august).toMatchObject({ throughMonth: '2027-08', state: 'paid' });
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('9, August: no webhook arrives, and the customer pays on the page', async () => {
    await rig.control('/mock/events', { mode: 'drop' });
    await quietly('2027-08');
    // 930 − 25 × 30 = 180 are left and needed.
    await nextPayment({ fail: 'card_declined' });
    await on('2027-08-27');
    expect(await newInvoices()).toEqual([['open', 93_000, 13_950]]);
    const renewal = (await chargesOf(tenant.db)).at(-1);
    await rig.control(`/mock/invoices/${renewal?.stripeInvoiceId}/pay`);
    expect(await leftNow()).toBe(18_000);
    await on('2027-08-28');
    expect((await chargesOf(tenant.db)).at(-1)).toMatchObject({ state: 'paid', tries: 1 });
    expect(await leftNow()).toBe(93_000 + 15_000);
    await on('2027-08-31');
    await rig.control('/mock/events', { mode: 'deliver' });
    expect(await newInvoices()).toEqual([]);
  });

  it('10, September: two accounts, settled to different days', async () => {
    await quietly('2027-09');
    // A is booked to the 24th and B to the 22nd: 930 − 480 − 220 = 230 are left. The 8 days from the
    // 23rd need 248 less the 40 A has booked of them: 22 are carried.
    await on('2027-09-25', '2027-09-26', '2027-09-30');
    expect(await newInvoices()).toEqual([['paid', 90_800, 13_620]]);
  });

  it('11, October: the second account is closed on the 5th', async () => {
    await quietly('2027-10');
    // 938 − 500 − 50 = 388 are left, 180 are needed, 208 are carried.
    await on('2027-10-26', '2027-10-27', '2027-10-31');
    expect(await newInvoices()).toEqual([['paid', 72_200, 10_830]]);
  });

  it('12, November: the worker stands still from the 20th', async () => {
    await quietly('2027-11');
    await on('2027-11-19');
    expect(await newInvoices()).toEqual([]);
    expect(await leftNow()).toBe(99_000 - 17 * 3_000);
  });

  it('13, December: renewed late, on the 10th, for the 22 days left', async () => {
    // 990 − 900 lasted for three days; nothing is left, and nothing of the days before is charged.
    await on('2027-12-10');
    expect(await newInvoices()).toEqual([['paid', 66_000, 9_900]]);
    await on('2027-12-11', '2027-12-20', '2027-12-26');
    expect(await newInvoices()).toEqual([]);
    await on('2027-12-27', '2027-12-31');
    expect(await newInvoices()).toEqual([['paid', 85_000, 12_750]]);
  });

  it('14, January: lowered to a third on the 5th, and February costs nothing', async () => {
    await quietly('2028-01');
    await rig.setClock('2028-01-05T12:00:00Z');
    expect(await set(31_000)).toMatchObject({ ok: true, paid: true, chargeMinor: 0 });
    // 960 − 4 × 30 − 21 × 10 = 630 are left, 60 are needed: more than the 310 are carried.
    await on('2028-01-26', '2028-01-27', '2028-01-31', '2028-02-02');
    expect(await newInvoices()).toEqual([]);
    expect((await chargesOf(tenant.db)).at(-1)).toMatchObject({
      purpose: 'renewal',
      throughMonth: '2028-02',
      state: 'paid',
      budgetMinor: 31_000,
      mediaMinor: 0,
      stripeInvoiceId: null,
    });
  });

  it('afterwards: the ledger is what Stripe has, and every month was asked for once', async () => {
    const charges = await chargesOf(tenant.db);
    const renewed = charges.filter(({ purpose }) => purpose === 'renewal');
    const months = renewed.map(({ throughMonth }) => throughMonth);
    expect(months).toHaveLength(14);
    expect(new Set(months).size).toBe(14);
    expect(charges.filter(({ state }) => state !== 'paid')).toHaveLength(1);

    const { data } = await rig.stripe.invoices.list({ customer: tenant.customer, limit: 100 });
    const paid = data.filter(({ status }) => status === 'paid');
    const { receivedMinor, feeMinor, taxMinor, absorbedMinor } = await tenant.db.read(ledgerOf);
    expect(paid.reduce((sum, { amount_paid }) => sum + amount_paid, 0)).toBe(
      receivedMinor + feeMinor + taxMinor,
    );
    expect(absorbedMinor).toBe(0);
    // One message for each month that was renewed, and one for each try that was declined.
    const kinds = (await messagesOf(tenant.db)).map(({ kind }) => kind);
    expect(kinds.filter((kind) => kind === 'advertising.funds.renewed')).toHaveLength(13);
    expect(kinds.filter((kind) => kind === 'advertising.funds.payment_failed')).toHaveLength(5);
  });
});
