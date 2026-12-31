/**
 * A person sets the budget (Q41.514, Q41.515, contract section 9). `100` is a budget of 310.00: with
 * the 22 days that are left on 10 December it costs 220.00, a fee of 15% and the stand-in's 25% tax.
 */
import { type Actor, AUDIT_LOG_SOURCE, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inForce } from '../../../src/advertising/funds/amounts.ts';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps, FundsPoint } from '../../../src/advertising/funds/deps.ts';
import { setFeeOverride } from '../../../src/advertising/funds/fee.ts';
import { markVoid } from '../../../src/advertising/funds/invoice.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { windDown } from '../../../src/advertising/funds/stop.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import {
  Crash,
  change,
  chargesOf,
  countingAccount,
  crashAt,
  dueCharge,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fund,
  fundingOf,
  fundsRig,
  invoicesAt,
  overdueSince,
  payableNow,
  receivedOf,
  START,
  setCustomer,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(async () => {
  await rig.close();
});

const B100 = 31_000;
const B200 = 62_000;
const B300 = 93_000;
/** Media, fee and tax of the 22 days, for each 100 of budget. */
const REST = 22_000;
const FEE = 3_300;
const TAX = 6_325;
const money = (hundreds: number) => [REST * hundreds, FEE * hundreds, TAX * hundreds];
const total = (hundreds: number) => (REST + FEE + TAX) * hundreds;
const PAID = (chargeMinor: number) => ({ ok: true, paid: true, chargeMinor, paymentUrl: null });

const set = (tenant: FundsTenant, budgetMinor: number, deps: FundsDeps = rig.deps()) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: tenant.currency }, deps);
const decline = ({ customer }: FundsTenant) =>
  rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
const payOnPage = (id: string | null | undefined) => rig.control(`/mock/invoices/${id}/pay`);
const statesOf = async ({ db }: FundsTenant) =>
  (await chargesOf(db)).map(({ purpose, state, budgetMinor }) => [purpose, state, budgetMinor]);
const last = async ({ db }: FundsTenant) => {
  const charge = (await chargesOf(db)).at(-1);
  if (!charge) throw new Error('the tenant has no charge');
  return charge;
};
const heldAt = async ({ db }: FundsTenant, at: Date | string = rig.now()) =>
  inForce(await fundingOf(db), new Date(at));
const setFee = ({ db }: FundsTenant, feeBp: number) =>
  setFeeOverride(db, { userId: null, staffId: newId(), requestId: newId() }, feeBp);

/** 100 in force and paid on 10 December. */
async function started(options: Parameters<FundsRig['tenant']>[0] = {}) {
  const tenant = await rig.tenant(options);
  expect(await set(tenant, B100)).toEqual(PAID(total(1)));
  return tenant;
}
/** The same with an unpaid charge for `budget`, whose invoice is open. */
async function withUnpaid(tenant: FundsTenant, budget: number) {
  await decline(tenant);
  expect(await set(tenant, budget)).toMatchObject({ paid: false });
  const charge = await last(tenant);
  expect(charge).toMatchObject({ state: 'failed', budgetMinor: budget });
  return charge;
}
/** A renewal for January as the job makes it on 28 December, paid or left open. */
async function renewed(tenant: FundsTenant, budgetMinor: number, isPaid = true) {
  await rig.setClock('2026-12-28T12:00:00Z');
  const month = '2027-01';
  await fund(tenant.db, { agreedBudgetMinor: budgetMinor, wantedMinor: budgetMinor });
  const { id } = await dueCharge(tenant, rig.now(), {
    purpose: 'renewal',
    month,
    throughMonth: month,
    budgetMinor,
    mediaMinor: budgetMinor,
  });
  if (!isPaid) await decline(tenant);
  const { state } = await attemptCharge(tenant.db, id, rig.deps());
  expect(state).toBe(isPaid ? 'paid' : 'failed');
  return id;
}
/** `deps` in which this call of Stripe is never answered. */
const silent = (path: `${string}.${string}`): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, () => {
    throw new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'silent' });
  }),
});

describe('setBudget: refused', () => {
  const NO_CUSTOMER = { ok: false, reason: 'no_customer' };
  const CURRENCY = { ok: false, reason: 'currency' };
  const FEE_NOT_SET = { ok: false, reason: 'fee_not_set' };

  it('a workspace that does not pay its subscription is refused, and nothing changes', async () => {
    const tenant = await rig.tenant();
    await set(tenant, B100);
    const before = [await fundingOf(tenant.db), await statesOf(tenant)];
    const notOpen = { name: 'FundsError', code: 'account_not_open' };
    for (const [stage, days] of [
      ['restricted', 20],
      ['shut', 400],
    ] as const) {
      expect(await overdueSince(tenant, days)).toBe(stage);
      for (const budget of [B200, B100, B100 / 2]) {
        await expect(set(tenant, budget)).rejects.toMatchObject(notOpen);
      }
    }
    expect([await fundingOf(tenant.db), await statesOf(tenant)]).toEqual(before);
    expect(await invoicesAt(rig.stripe, tenant.customer)).toHaveLength(1);

    // In order again; billing is asked once for the whole call, and the fee reads the plan as before.
    await overdueSince(tenant, null);
    const { asked, deps } = countingAccount(rig.deps());
    expect(await set(tenant, B200, deps)).toMatchObject({ ok: true, paid: true });
    expect(asked).toEqual({ runtime: 2, billing: 1 });
  });

  it('each reason in its order, each before the ones after it, and nothing is written', async () => {
    const tenant = await rig.tenant({ feeBp: null });
    const { db, tenantId } = tenant;
    const customer = tenant.customer;
    await setCustomer(tenantId, null);
    const before = await fundingOf(db);
    const ask = (actor: Actor, budgetMinor: number, currency: string, deps = rig.deps()) =>
      setBudget(db, actor, { budgetMinor, currency }, deps);
    const system = { userId: null, staffId: null, requestId: newId() };
    const off = Object.assign(Object.create(platformApi()), {
      tenant_runtime: async (id: string) => ({
        ...(await platformApi().tenant_runtime(id)),
        features: ['core'],
      }),
    });

    const withoutKey = ask(system, 0, 'HUF', { ...rig.deps(), platform: off });
    await expect(withoutKey).rejects.toMatchObject({ name: 'FundsError', code: 'feature_off' });
    for (const actor of [system, { ...tenant.actor(), staffId: newId() }]) {
      await expect(ask(actor, 0, 'HUF')).rejects.toMatchObject({ code: 'agreement_missing' });
    }
    for (const budget of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      const asked = ask(tenant.actor(), budget, 'HUF');
      await expect(asked).rejects.toMatchObject({ code: 'bad_input' });
    }
    // Not listed, or not written in upper case.
    for (const currency of ['HUF', 'eur', '']) {
      expect(await ask(tenant.actor(), B100, currency)).toEqual(CURRENCY);
    }
    expect(await ask(tenant.actor(), B100, 'EUR')).toEqual(FEE_NOT_SET);
    await setFee(tenant, 0);
    expect(await ask(tenant.actor(), B100, 'EUR')).toEqual(NO_CUSTOMER);

    expect(await fundingOf(db)).toEqual({ ...before, feeBpOverride: 0 });
    expect(await chargesOf(db)).toEqual([]);
    // A fee of 0 is a fee: nothing else was in the way.
    await setCustomer(tenantId, customer);
    expect(await ask(tenant.actor(), B100, 'EUR')).toEqual(PAID(REST * 1.25));
  });

  it('another currency than the ledger, an unfinished charge, or the budget in force', async () => {
    const usd = (tenant: FundsTenant) => set({ ...tenant, currency: 'USD' }, B200);
    const paid = await started();
    expect(await usd(paid)).toEqual(CURRENCY);
    // Also after a stop: the ledger has one currency.
    await change(paid.db, (tx) => windDown(tx, rig.now(), 30));
    expect(await usd(paid)).toEqual(CURRENCY);

    const unpaid = await rig.tenant();
    const { id } = await withUnpaid(unpaid, B100);
    expect(await usd(unpaid)).toEqual(CURRENCY);
    // Void, but Stripe was not told: it may have been paid.
    await change(unpaid.db, (tx) => markVoid(tx, id, rig.now()));
    expect(await usd(unpaid)).toEqual(CURRENCY);
    await finishCharges(unpaid.db, rig.deps());
    expect(await usd(unpaid)).toMatchObject({ ok: true, paid: true });

    const free = await rig.tenant();
    expect(await set(free, 500)).toEqual(PAID(0));
    expect(await usd(free)).toEqual(CURRENCY);
  });

  it('another call began in its own currency just before the transaction', async () => {
    const tenant = await rig.tenant();
    let calls = 0;
    const platform = Object.assign(Object.create(platformApi()), {
      tenant_runtime: async (id: string) => {
        calls += 1;
        // The second time is for the fee, after the currency was looked at.
        if (calls === 2) await set(tenant, B100);
        return platformApi().tenant_runtime(id);
      },
    });
    const usd = { ...tenant, currency: 'USD' };
    expect(await set(usd, B200, { ...rig.deps(), platform })).toEqual(CURRENCY);
    expect(calls).toBeGreaterThan(1);
    expect(await statesOf(tenant)).toEqual([['first', 'paid', B100]]);
    expect(await fundingOf(tenant.db)).toMatchObject({ wantedMinor: B100, currency: 'EUR' });
  });
});

describe('setBudget: first', () => {
  it('charges the rest of the month, and the agreement is written with its person', async () => {
    const tenant = await started();
    const { db, tenantId, userId } = tenant;
    const charge = await last(tenant);
    expect(charge).toMatchObject({
      purpose: 'first',
      period: '2026-12',
      throughMonth: '2026-12',
      mediaMinor: REST,
      feeMinor: FEE,
      feeBp: 1_500,
    });
    expect(await receivedOf(db)).toEqual(money(1));
    expect(await fundingOf(db)).toMatchObject({
      budgetMinor: B100,
      wantedMinor: B100,
      nextBudgetMinor: null,
      renew: true,
      agreedAt: START,
      agreedBy: userId,
      agreedFeeBp: 1_500,
      agreedBudgetMinor: B100,
    });
    const [audit] = await getTenantDb(tenantId, 'admin').read((tx) =>
      tx.query(
        `select actor_user_id, detail from ${AUDIT_LOG_SOURCE} a
          where tenant_id = $1::uuid and action = 'advertising.funds.budget_set'`,
        [tenantId],
      ),
    );
    expect(audit).toEqual({
      actor_user_id: userId,
      detail: {
        changes: { agreedFeeBp: [null, 1_500], agreedBudgetMinor: [null, B100] },
        currency: 'EUR',
        chargeId: charge.id,
        voided: [],
      },
    });
  });

  it('with fewer than 10 days left the next month is paid too', async () => {
    await rig.setClock('2026-12-28T12:00:00Z');
    const tenant = await rig.tenant();
    // 4 of 31 days, and a month: 40.00 + 310.00, with fee and tax.
    expect(await set(tenant, B100)).toEqual(PAID(35_000 + 5_250 + 10_063));
    expect(await last(tenant)).toMatchObject({ mediaMinor: 35_000, throughMonth: '2027-01' });
    // A raise then pays the difference for both: again 350.00.
    expect(await set(tenant, B200)).toMatchObject({ paid: true });
    expect(await last(tenant)).toMatchObject({ mediaMinor: 35_000, throughMonth: '2027-01' });
  });

  it('covered by what was left: 0 is charged, the budget is in force, and it is told', async () => {
    const tenant = await started();
    await change(tenant.db, (tx) => windDown(tx, rig.now(), 30));
    expect(await heldAt(tenant)).toBeNull();
    expect(await set(tenant, B100)).toEqual(PAID(0));
    const { id, ...free } = await last(tenant);
    expect(free).toMatchObject({
      purpose: 'first',
      period: '2026-12#2',
      mediaMinor: 0,
      feeMinor: 0,
    });
    expect(await heldAt(tenant)).toBe(B100);
    expect((await eventsOf(tenant.tenantId)).at(-1)).toEqual({
      topic: 'advertising.funds.received',
      payload: { chargeId: id, purpose: 'first' },
    });
    expect(await receivedOf(tenant.db)).toEqual(money(1));
  });

  it('not paid: no budget is in force, and the answer has the amount and the page', async () => {
    const tenant = await rig.tenant();
    await decline(tenant);
    const answer = await set(tenant, B100);
    const { paymentUrl, id } = await last(tenant);
    expect(paymentUrl).toMatch(/^http.*invoice/);
    expect(answer).toEqual({ ok: true, paid: false, chargeMinor: total(1), paymentUrl });
    expect(await heldAt(tenant)).toBeNull();
    // The same again: the same charge, tried again.
    expect(await set(tenant, B100)).toEqual(PAID(total(1)));
    expect(await last(tenant)).toMatchObject({ id, tries: 2 });
    expect(await heldAt(tenant)).toBe(B100);
  });

  it('without an address: a fresh page to correct it, the tax still unknown', async () => {
    const tenant = await rig.tenant({ address: null });
    const answer = await set(tenant, B100);
    expect(answer).toMatchObject({ paid: false, chargeMinor: REST + FEE });
    const again = await set(tenant, B100);
    expect(again).toMatchObject({ paid: false, paymentUrl: expect.stringMatching(/^http/) });
    expect(await last(tenant)).toMatchObject({ errorCode: 'tax_location', paymentUrl: null });
    expect(await chargesOf(tenant.db)).toHaveLength(1);
  });

  it('another budget before it is paid: voided and made anew', async () => {
    const tenant = await rig.tenant();
    await withUnpaid(tenant, B100);
    expect(await set(tenant, B200)).toEqual(PAID(total(2)));
    expect(await statesOf(tenant)).toEqual([
      ['first', 'void', B100],
      ['first', 'paid', B200],
    ]);
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('asked again in a later month: made anew for the days that are left then', async () => {
    const tenant = await rig.tenant();
    await withUnpaid(tenant, B100);
    await rig.setClock('2027-01-10T12:00:00Z');
    expect(await set(tenant, B200)).toEqual(PAID(total(2)));
    const raise = await withUnpaid(tenant, B300);
    await rig.setClock('2027-02-01T12:00:00Z');
    // The whole of February, not 22 days of January.
    expect(await set(tenant, B300)).toMatchObject({ paid: true });
    expect(await last(tenant)).toMatchObject({ purpose: 'raise', mediaMinor: B100 });
    expect((await last(tenant)).id).not.toBe(raise.id);
  });
});

describe('setBudget: raise and lower', () => {
  it('a raise costs the difference for the days left, and holds when it is paid', async () => {
    const tenant = await started();
    await withUnpaid(tenant, B200);
    expect(await heldAt(tenant)).toBe(B100);
    expect(await set(tenant, B200)).toEqual(PAID(total(1)));
    expect(await heldAt(tenant)).toBe(B200);
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', B100],
      ['raise', 'paid', B200],
    ]);
    expect(await receivedOf(tenant.db)).toEqual(money(2));
    // The same budget again: nothing to pay.
    expect(await set(tenant, B200)).toEqual(PAID(0));
    expect(await chargesOf(tenant.db)).toHaveLength(2);
  });

  it('a second raise replaces an unpaid one', async () => {
    const tenant = await started();
    const old = await withUnpaid(tenant, B200);
    expect(await set(tenant, B300)).toEqual(PAID(total(2)));
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', B100],
      ['raise', 'void', B200],
      ['raise', 'paid', B300],
    ]);
    const invoice = await rig.stripe.invoices.retrieve(old.stripeInvoiceId as string);
    expect(invoice.status).toBe('void');
  });

  it('a lower budget holds at once, costs nothing, and ends an unpaid raise', async () => {
    const tenant = await started();
    await withUnpaid(tenant, B200);
    expect(await set(tenant, 20_000)).toEqual(PAID(0));
    expect(await fundingOf(tenant.db)).toMatchObject({
      budgetMinor: 20_000,
      wantedMinor: 20_000,
      agreedBudgetMinor: 20_000,
    });
    expect((await last(tenant)).state).toBe('void');
    expect(payableNow(rig, tenant.customer)).toBe(0);
    // Back to the budget in force ends an unpaid raise too.
    await withUnpaid(tenant, B200);
    expect(await set(tenant, 20_000)).toEqual(PAID(0));
    expect((await last(tenant)).state).toBe('void');
  });

  it.each([
    ['raised', B300],
    ['lowered', 20_000],
    ['set to the budget in force', B100],
  ])('an unpaid renewal of another amount is voided when the budget is %s', async (_, budget) => {
    const tenant = await started();
    const id = await renewed(tenant, B200, false);
    expect(await set(tenant, budget)).toMatchObject({ paid: true });
    const renewal = (await chargesOf(tenant.db)).find((charge) => charge.id === id);
    expect(renewal?.state).toBe('void');
    expect(await heldAt(tenant)).toBe(budget);
    expect(await heldAt(tenant, '2027-01-01T00:00:00Z')).toBe(budget);
  });

  it('an unpaid renewal of the same budget is tried again', async () => {
    const tenant = await started();
    const id = await renewed(tenant, B100, false);
    expect(await set(tenant, B100)).toMatchObject({ paid: true });
    expect(await last(tenant)).toMatchObject({ id, state: 'paid' });
  });

  it.each([
    // The rest of December only: January is paid at 300.
    [B200, 4_000],
    [B300, 8_000],
    [124_000, 12_000 + 31_000],
  ])('with January paid at 300, a raise to %i costs %i', async (budget, media) => {
    const tenant = await started();
    await renewed(tenant, B300);
    await set(tenant, budget);
    expect(await last(tenant)).toMatchObject({
      purpose: 'raise',
      mediaMinor: media,
      throughMonth: '2027-01',
    });
    expect(await heldAt(tenant)).toBe(budget);
    expect(await heldAt(tenant, '2027-01-01T00:00:00Z')).toBe(budget);
  });

  describe('300 paid for January: never above what was asked last', () => {
    /** The budget in force on 28 December, and on 1 January. */
    const held = async (tenant: FundsTenant) => [
      await heldAt(tenant),
      await heldAt(tenant, '2027-01-01T00:00:00Z'),
    ];
    async function january300() {
      const tenant = await started();
      await renewed(tenant, B300);
      expect(await held(tenant)).toEqual([B100, B300]);
      return tenant;
    }

    it.each([15_500, B100])('%i asked', async (budget) => {
      const tenant = await january300();
      expect(await set(tenant, budget)).toEqual(PAID(0));
      expect(await held(tenant)).toEqual([budget, budget]);
      expect(await fundingOf(tenant.db)).toMatchObject({ nextBudgetMinor: null, nextFrom: null });
    });

    it('50, then 100, then 200, each raise first not paid and then paid', async () => {
      const tenant = await january300();
      await set(tenant, 15_500);
      expect(await held(tenant)).toEqual([15_500, 15_500]);
      await withUnpaid(tenant, B100);
      expect(await held(tenant)).toEqual([15_500, 15_500]);
      expect(await set(tenant, B100)).toMatchObject({ paid: true });
      expect(await held(tenant)).toEqual([B100, B100]);
      await withUnpaid(tenant, B200);
      expect(await held(tenant)).toEqual([B100, B100]);
      expect(await set(tenant, B200)).toMatchObject({ paid: true });
      expect(await held(tenant)).toEqual([B200, B200]);
    });
  });

  it('300 paid for January and 200 asked: January falls to 200 before the raise is paid', async () => {
    const tenant = await started();
    await renewed(tenant, B300);
    await withUnpaid(tenant, B200);
    expect(await heldAt(tenant)).toBe(B100);
    expect(await heldAt(tenant, '2027-01-01T00:00:00Z')).toBe(B200);
    // In January the paid budget of January holds, also before the job wrote it over.
    await rig.setClock('2027-01-05T12:00:00Z');
    expect(await set(tenant, B200)).toEqual(PAID(0));
    expect(await fundingOf(tenant.db)).toMatchObject({ budgetMinor: B200, nextFrom: null });
  });

  it('raises under the floor hold at once, but are counted together', async () => {
    const tenant = await started();
    // 5.50 more a month: 3.91 for the 22 days, 4.50 with the fee.
    const small = 550;
    expect(await set(tenant, B100 + small)).toEqual(PAID(0));
    expect(await last(tenant)).toMatchObject({ purpose: 'raise', state: 'paid', mediaMinor: 0 });
    expect(await heldAt(tenant)).toBe(B100 + small);
    // The second one pays for both: 11.00 × 22 of 31 days.
    await set(tenant, B100 + 2 * small);
    expect(await last(tenant)).toMatchObject({ state: 'paid', mediaMinor: 781 });
    // What was paid for is not counted again.
    expect(await set(tenant, B100 + 3 * small)).toEqual(PAID(0));
    // Lower, then up to what was paid before the small step: from the budget in force, as always.
    await set(tenant, B100);
    await set(tenant, B200);
    expect(await last(tenant)).toMatchObject({ mediaMinor: REST });
  });

  it('small raises after a renewal for January count from the budget paid for each month', async () => {
    const tenant = await started();
    await renewed(tenant, B300);
    // 30.00 more a month: 3.88 for 4 days of December.
    expect(await set(tenant, B100 + 3_000)).toEqual(PAID(0));
    await set(tenant, B100 + 6_000);
    // 60.00 × 4 of 31 days: December was paid at 310.00. January fell to 340.00 with the first
    // step, and what was paid above that is carried over: 30.00.
    expect(await last(tenant)).toMatchObject({ mediaMinor: 775 + 3_000 });
  });

  it('a lower fee holds for a charge that is not paid yet, a higher one does not', async () => {
    const tenant = await started();
    const old = await withUnpaid(tenant, B200);
    await setFee(tenant, 2_000);
    await decline(tenant);
    await set(tenant, B200);
    expect(await last(tenant)).toMatchObject({ id: old.id, feeBp: 1_500, tries: 2 });
    await setFee(tenant, 1_000);
    expect(await set(tenant, B200)).toEqual(PAID((REST + 2_200) * 1.25));
    expect(await last(tenant)).toMatchObject({ feeBp: 1_000, feeMinor: 2_200 });
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', B100],
      ['raise', 'void', B200],
      ['raise', 'paid', B200],
    ]);
    expect((await fundingOf(tenant.db)).agreedFeeBp).toBe(1_000);
  });

  it('a raise that ends without a payment is not answered as paid', async () => {
    const tenant = await started();
    const deps: FundsDeps = {
      ...rig.deps(),
      // Somebody voids the invoice at Stripe just before it is paid.
      stripe: withCall(rig.stripe, 'invoices.pay', async (call, args) => {
        await rig.stripe.invoices.voidInvoice(args[0] as string);
        return call(...args);
      }),
    };
    expect(await set(tenant, B200, deps)).toEqual({
      ok: true,
      paid: false,
      chargeMinor: 0,
      paymentUrl: null,
    });
    expect(await heldAt(tenant)).toBe(B100);
  });
});

describe('setBudget: again after a stop', () => {
  it('a first charge, less what is left, and nothing is paid back any more', async () => {
    const tenant = await started();
    await change(tenant.db, (tx) => windDown(tx, rig.now(), 30));
    await rig.advance(86_400);
    await decline(tenant);
    // 200 for 21 days is 420.00; 220.00 are left.
    const owed = { paid: false, chargeMinor: (20_000 + 3_000) * 1.25 };
    expect(await set(tenant, B200)).toMatchObject(owed);
    expect(await fundingOf(tenant.db)).toMatchObject({
      renew: true,
      stoppedAt: null,
      refundAfter: null,
      budgetMinor: null,
      wantedMinor: B200,
    });
    expect(await set(tenant, B200)).toMatchObject({ paid: true });
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', B100],
      ['first', 'paid', B200],
    ]);
    expect(await heldAt(tenant)).toBe(B200);
  });

  it('a charge the stop ended was paid all the same: it is counted once', async () => {
    const tenant = await rig.tenant();
    const { stripeInvoiceId } = await withUnpaid(tenant, B100);
    await change(tenant.db, (tx) => windDown(tx, rig.now(), 30));
    await payOnPage(stripeInvoiceId);
    // The first charge of 200 was made before Stripe said so; 100 of it is paid already.
    expect(await set(tenant, B200)).toEqual(PAID(total(1)));
    expect(await receivedOf(tenant.db)).toEqual(money(2));
    expect(await heldAt(tenant)).toBe(B200);
  });
});

describe('setBudget: a crash at each point', () => {
  const POINTS: FundsPoint[] = [
    'void_marked',
    'voided',
    'claimed',
    'draft',
    'stored',
    'line_advertising',
    'line_fee',
    'finalized',
    'opened',
    'paid',
  ];

  it.each(POINTS)('at %s: the next call, or the job, ends with one payment', async (point) => {
    for (const goesOn of ['the next call', 'the job']) {
      const tenant = await started();
      await withUnpaid(tenant, B200);
      await expect(set(tenant, B300, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
      expect(await heldAt(tenant)).toBe(B100);
      expect(payableNow(rig, tenant.customer)).toBeLessThanOrEqual(1);
      // The lease of the try that died runs out.
      await rig.advance(601);
      if (goesOn === 'the job') await finishCharges(tenant.db, rig.deps());
      else expect(await set(tenant, B300)).toEqual(PAID(total(2)));
      expect(await receivedOf(tenant.db)).toEqual(money(3));
      expect(await heldAt(tenant)).toBe(B300);
      expect(payableNow(rig, tenant.customer)).toBe(0);
      await rig.setClock(START);
    }
  });
});

describe('setBudget: paid while it was replaced', () => {
  /** 100 in force, a raise to 200 not paid yet, whose invoice the customer can pay. */
  async function raising() {
    const tenant = await started();
    const { stripeInvoiceId } = await withUnpaid(tenant, B200);
    const invoice = stripeInvoiceId as string;
    return { tenant, invoice, sync: () => syncInvoice(invoice, rig.deps()) };
  }
  /** `then` runs the first time `path` is about to be called. */
  const before = (path: `${string}.${string}`, then: () => Promise<unknown>): FundsDeps => {
    let isDone = false;
    const stripe = withCall(rig.stripe, path, async (call, args) => {
      if (!isDone) {
        isDone = true;
        await then();
      }
      return call(...args);
    });
    return { ...rig.deps(), stripe };
  };
  const at = (point: FundsPoint, then: () => Promise<unknown>) =>
    rig.deps(async (reached) => {
      if (reached === point) await then();
    });
  /** In all 300 was paid, by three payments of 100 each, and nothing more can be paid. */
  async function expect300(tenant: FundsTenant) {
    expect(await receivedOf(tenant.db)).toEqual(money(3));
    expect(await heldAt(tenant)).toBe(B300);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(await tenant.db.read(unsettledVoids)).toEqual([]);
    const { invoices } = await (
      await fetch(`${rig.mock.url}/mock/ledger?customer=${tenant.customer}`)
    ).json();
    const paid = invoices.reduce(
      (sum: number, one: { paidMinor: number }) => sum + one.paidMinor,
      0,
    );
    expect(paid).toBe(total(3));
  }

  it('before the call, and Stripe has not said so', async () => {
    const { tenant, invoice } = await raising();
    await payOnPage(invoice);
    expect(await set(tenant, B300)).toEqual(PAID(total(1)));
    await expect300(tenant);
  });

  it('before the call, and it was booked', async () => {
    const { tenant, invoice, sync } = await raising();
    await payOnPage(invoice);
    await sync();
    expect(await set(tenant, B300)).toEqual(PAID(total(1)));
    await expect300(tenant);
  });

  it('after it was voided here, before Stripe was told', async () => {
    const { tenant, invoice } = await raising();
    expect(
      await set(
        tenant,
        B300,
        at('void_marked', () => payOnPage(invoice)),
      ),
    ).toEqual(PAID(total(1)));
    await expect300(tenant);
  });

  it('after it was voided here, and the webhook is first', async () => {
    const { tenant, invoice, sync } = await raising();
    const deps = at('void_marked', async () => {
      await payOnPage(invoice);
      await sync();
    });
    expect(await set(tenant, B300, deps)).toEqual(PAID(total(1)));
    await expect300(tenant);
  });

  it('between the last look at the invoice and the void at Stripe', async () => {
    const { tenant, invoice } = await raising();
    const deps = before('invoices.voidInvoice', () => payOnPage(invoice));
    expect(await set(tenant, B300, deps)).toEqual(PAID(total(1)));
    await expect300(tenant);
  });

  it('it paid for all that is asked now: nothing more is charged', async () => {
    const tenant = await started();
    const { stripeInvoiceId } = await withUnpaid(tenant, B300);
    await payOnPage(stripeInvoiceId);
    expect(await set(tenant, B200)).toEqual(PAID(0));
    expect(await receivedOf(tenant.db)).toEqual(money(3));
    expect(await heldAt(tenant)).toBe(B200);
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('lowered instead: the budget stays low, the money is kept', async () => {
    const { tenant, invoice } = await raising();
    expect(
      await set(
        tenant,
        20_000,
        at('void_marked', () => payOnPage(invoice)),
      ),
    ).toEqual(PAID(0));
    expect(await heldAt(tenant)).toBe(20_000);
    expect(await receivedOf(tenant.db)).toEqual(money(2));
  });

  it.each(['200 again', '300 too'])('a third call in between asks for %s', async (third) => {
    const { tenant, invoice } = await raising();
    const budget = third === '300 too' ? B300 : B200;
    const deps = at('void_marked', async () => {
      await payOnPage(invoice);
      expect(await set(tenant, budget)).toMatchObject({ paid: true });
    });
    // The third call was the last word: when it asked for 200 the raise to 300 is void.
    const isLast = third === '300 too';
    expect(await set(tenant, B300, deps)).toMatchObject({ paid: isLast, chargeMinor: 0 });
    if (!isLast) {
      expect(await receivedOf(tenant.db)).toEqual(money(2));
      expect(await heldAt(tenant)).toBe(B200);
      await set(tenant, B300);
    }
    await expect300(tenant);
  });

  it.each(['paid', 'not paid'])(
    'the process dies after the transaction, the old raise is %s',
    async (how) => {
      for (const goesOn of ['the next call', 'the job']) {
        const { tenant, invoice } = await raising();
        const dying = set(tenant, B300, rig.deps(crashAt('void_marked')));
        await expect(dying).rejects.toThrow(Crash);
        if (how === 'paid') await payOnPage(invoice);
        expect(await last(tenant)).toMatchObject({ tries: 0, stripeInvoiceId: null });
        if (goesOn === 'the job') await finishCharges(tenant.db, rig.deps());
        else expect(await set(tenant, B300)).toMatchObject({ paid: true });
        await expect300(tenant);
      }
    },
  );

  it.each([
    ['does not answer the reading of the old invoice', 'invoices.retrieve', 'paid'],
    ['does not answer the void', 'invoices.voidInvoice', 'not paid'],
    ['does not answer the sync', 'invoicePayments.list', 'paid'],
  ] as const)('Stripe %s: no charge is tried', async (_, path, how) => {
    for (const goesOn of ['the next call', 'the job']) {
      const { tenant, invoice } = await raising();
      if (how === 'paid') await payOnPage(invoice);
      expect(await set(tenant, B300, silent(path))).toEqual({
        ok: true,
        paid: false,
        chargeMinor: 2 * (REST + FEE),
        paymentUrl: null,
      });
      expect(await last(tenant)).toMatchObject({
        state: 'draft',
        budgetMinor: B300,
        tries: 0,
        stripeInvoiceId: null,
      });
      expect(await heldAt(tenant)).toBe(B100);
      if (goesOn === 'the job') await finishCharges(tenant.db, rig.deps());
      else expect(await set(tenant, B300)).toMatchObject({ paid: true });
      await expect300(tenant);
    }
  });

  it('a first charge for two months, paid while it was replaced, pays for both', async () => {
    await rig.setClock('2026-12-28T12:00:00Z');
    const tenant = await rig.tenant();
    const { stripeInvoiceId } = await withUnpaid(tenant, B100);
    await payOnPage(stripeInvoiceId);
    expect(await set(tenant, B200)).toMatchObject({ paid: true });
    // 350.00 for each 100: 4 days of December and January.
    expect((await receivedOf(tenant.db))[0]).toBe(70_000);
    expect(await set(tenant, B300)).toMatchObject({ paid: true });
    expect((await receivedOf(tenant.db))[0]).toBe(105_000);
  });

  it('the same when the raise after it comes before the cheaper charge is paid', async () => {
    await rig.setClock('2026-12-28T12:00:00Z');
    const tenant = await rig.tenant();
    const { stripeInvoiceId } = await withUnpaid(tenant, B100);
    await payOnPage(stripeInvoiceId);
    await decline(tenant);
    expect(await set(tenant, B200)).toMatchObject({ paid: false });
    expect(await heldAt(tenant)).toBe(B100);
    // The one paid charge is void, and still it paid for January.
    expect(await set(tenant, B300)).toMatchObject({ paid: true });
    expect((await receivedOf(tenant.db))[0]).toBe(105_000);
    expect(await last(tenant)).toMatchObject({ throughMonth: '2027-01' });
  });

  it('its money covered the whole new charge: the next raise pays only its own difference', async () => {
    const tenant = await rig.tenant();
    const { stripeInvoiceId } = await withUnpaid(tenant, B100);
    await rig.setClock('2026-12-22T12:00:00Z');
    await payOnPage(stripeInvoiceId);
    // 220.00 were paid; 200 for the 10 days that are left costs 200.00.
    expect(await set(tenant, B200)).toEqual(PAID(0));
    expect(await last(tenant)).toMatchObject({ purpose: 'raise', state: 'paid', mediaMinor: 0 });
    expect(await heldAt(tenant)).toBe(B200);
    // 12.00 more a month: 3.88 for 10 days, 4.46 with the fee, so it is free.
    expect(await set(tenant, B200 + 1_200)).toEqual(PAID(0));
    // It is charged with the next one, but the raise from 100 to 200 is not: 24.00 × 10 of 31 days.
    await set(tenant, B200 + 2_400);
    expect(await last(tenant)).toMatchObject({ state: 'paid', mediaMinor: 775 });
    await set(tenant, B200 + 2_400 + B100);
    expect(await last(tenant)).toMatchObject({ state: 'paid', mediaMinor: 10_000 });
  });
});
