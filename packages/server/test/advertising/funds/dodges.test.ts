/**
 * Attempts to lose us money, to keep a customer's, or to reach another tenant (track TADY, step 15),
 * each one tried against the Stripe stand-in. `100` is a budget of 310.00, which is 10.00 a day.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { bookEntry, ledgerOf, lockFunding } from '../../../src/advertising/funds/book.ts';
import {
  type ChargeRow,
  inForce,
  insertCharge,
  saveCharge,
  unsettledVoids,
} from '../../../src/advertising/funds/charges.ts';
import { settleFundsForDeletion } from '../../../src/advertising/funds/deletion.ts';
import { FUNDS_FEATURE, type FundsDeps, fundsActor } from '../../../src/advertising/funds/deps.ts';
import { lossesOf } from '../../../src/advertising/funds/dispute.ts';
import { setFeeOverride } from '../../../src/advertising/funds/fee.ts';
import { ensureInvoice, markVoid } from '../../../src/advertising/funds/invoice.ts';
import { CLOSEOUT_JOB, runCloseout, runFunds } from '../../../src/advertising/funds/job.ts';
import { beginRefunds } from '../../../src/advertising/funds/refund.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import { adjustFunds, staffRefund } from '../../../src/advertising/funds/staff.ts';
import { stopFunds } from '../../../src/advertising/funds/stop.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { type BudgetSharePort, registerBudgetShare } from '../../../src/advertising/share-port.ts';
import { createApp } from '../../../src/app.ts';
import { createStripeClient } from '../../../src/billing/index.ts';
import { subscriptionsOf } from '../../billing/support.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  agreedTenant,
  aroundList,
  change,
  chargesOf,
  copyPaid,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fund,
  fundingOf,
  fundsRig,
  jobContext,
  ledgerRows,
  leftOf,
  moneyBackAt,
  type PaidCharge,
  payableNow,
  payCharge,
  receivedOf,
  refundRows,
  START,
  SWEDEN,
  setAdmin,
  spend,
  stop,
  stoppedTenant,
  switchOff,
  wentBack,
  whileAt,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
const alarms: FundsAlarm[] = [];
/** The alarms of this tenant, or of none: a case that ran out of time still raises its own. */
const alarmsOf = ({ tenantId }: Pick<FundsTenant, 'tenantId'>) =>
  alarms.filter((alarm) => alarm.tenantId === null || alarm.tenantId === tenantId);
beforeAll(async () => {
  rig = await fundsRig({ webhooks: true });
});
beforeEach(async () => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
  // No event arrives, unless a case says so: nobody may depend on one.
  await mode('drop');
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  registerBudgetShare(null as unknown as BudgetSharePort);
  await rig.setClock(START);
});
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const B100 = 31_000;
const B200 = 62_000;
const B300 = 93_000;
/** The media of the 22 days that are left on 10 December, for each 100. */
const REST = 22_000;
const DAY = 86_400;

const mode = (to: 'deliver' | 'drop') => rig.control('/mock/events', { mode: to });
const set = (tenant: FundsTenant, budgetMinor: number, deps = rig.deps()) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, deps);
const run = (tenant: Pick<FundsTenant, 'db'>, deps = rig.deps()) => finishCharges(tenant.db, deps);
const staff = () => ({ userId: null, staffId: newId(), requestId: newId() });
const decline = ({ customer }: FundsTenant) =>
  rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
const payOnPage = (id: string | null | undefined) => rig.control(`/mock/invoices/${id}/pay`);
const last = async ({ db }: Pick<FundsTenant, 'db'>) => (await chargesOf(db)).at(-1) as ChargeRow;
const mediaOf = async ({ db }: Pick<FundsTenant, 'db'>) => (await receivedOf(db))[0];
const balanceOf = async ({ customer }: FundsTenant) =>
  ((await rig.stripe.customers.retrieve(customer)) as Stripe.Customer).balance;
const statesOf = async ({ db }: Pick<FundsTenant, 'db'>) =>
  (await chargesOf(db)).map(({ purpose, state, mediaMinor }) => [purpose, state, mediaMinor]);
const spendDay = (db: TenantDb, day: string, spendMinor: number) =>
  change(db, (tx) => bookSpend(tx, { accountId: 'act_1', day, spendMinor, currency: 'EUR' }));
const present = async ({ db }: FundsTenant) => inForce(await fundingOf(db), rig.now());
/** `deps` whose Stripe never answers this method. */
const silent = (path: `${string}.${string}`): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, noAnswer),
});
const noAnswer = async (): Promise<never> => {
  throw new rig.stripe.errors.StripeConnectionError({ message: 'no answer' } as never);
};
/** The closing job, once a day, with the runs that go on at once. */
async function closeout({ db }: Pick<FundsTenant, 'db'>): Promise<void> {
  while (await runCloseout({ ...jobContext(db), job: CLOSEOUT_JOB }, rig.deps()));
}
/** 100 in force and paid on 10 December. */
async function started(options?: Parameters<FundsRig['tenant']>[0]) {
  const tenant = await rig.tenant(options);
  expect(await set(tenant, B100)).toMatchObject({ paid: true });
  return tenant;
}
/** Neither side has more than the other. */
async function expectAgreed(tenant: FundsTenant): Promise<void> {
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
}

describe('advertising funds: dodges', () => {
  // ---- Paying less, or more than once ----

  it('TADY dodge 1: three budgets in a row while the first is being paid', async () => {
    const tenant = await rig.tenant();
    const others = async () => {
      for (const budget of [B200, B300, B200]) await set(tenant, budget);
    };
    await whileAt('finalized', (at) => set(tenant, B100, rig.deps(at)), others);
    await rig.advance(15 * 60);
    await run(tenant);
    expect(await present(tenant)).toBe(B200);
    // 300 was asked for and paid before 200 was: its 22 days once, whatever was paid by which charge.
    expect(await mediaOf(tenant)).toBe(3 * REST);
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('TADY dodge 2: a raise paid on its page after the budget was lowered raises nothing', async () => {
    const tenant = await started();
    await decline(tenant);
    expect(await set(tenant, B300)).toMatchObject({ paid: false });
    const { stripeInvoiceId } = await last(tenant);
    // Stripe does not hear of the void, so the page still takes the money.
    await set(tenant, B100, silent('invoices.voidInvoice'));
    await payOnPage(stripeInvoiceId);
    await run(tenant);
    expect(await present(tenant)).toBe(B100);
    expect(await leftOf(tenant.db)).toBe(3 * REST);
    // The money is not lost to the customer: what 100 a day will not need until then pays January.
    for (let day = 10; day <= 26; day += 1) await spendDay(tenant.db, `2026-12-${day}`, 1_000);
    await rig.setClock('2026-12-27T08:00:00Z');
    await run(tenant);
    expect((await statesOf(tenant)).at(-1)).toEqual(['renewal', 'paid', 0]);
  });

  it("TADY dodge 3: a customer's credit is never used up by an invoice nobody paid", async () => {
    const tenant = await rig.tenant();
    // The fee and the tax make 316.25 of 220.00: 0.25 short, which Stripe does not charge.
    await rig.stripe.customers.createBalanceTransaction(tenant.customer, {
      amount: -31_600,
      currency: 'eur',
    });
    for (const _ of [1, 2, 3]) {
      expect(await set(tenant, B100)).toMatchObject({ paid: false });
      await run(tenant);
      expect(await balanceOf(tenant)).toBe(-31_600);
      expect(await ledgerRows(tenant.db)).toEqual([]);
      expect(await present(tenant)).toBeNull();
      await rig.advance(3_600);
    }
  });

  it.each<[number, string, (id: string, tenant: FundsTenant) => Promise<unknown>]>([
    [4, 'marked paid by hand', (id) => rig.stripe.invoices.pay(id, { paid_out_of_band: true })],
    [
      5,
      'metadata that names a dearer charge',
      async (id) => {
        const other = await started();
        const { id: chargeId } = await last(other);
        const invoice = rig.mock.state.invoices.get(id) as { metadata: Record<string, string> };
        invoice.metadata.chargeId = chargeId;
        invoice.metadata.tenantId = other.tenantId;
        await payOnPage(id);
      },
    ],
    [
      6,
      'another currency',
      async (id) => {
        await payOnPage(id);
        Object.assign(rig.mock.state.invoices.get(id) as object, { currency: 'huf' });
      },
    ],
    [
      7,
      'a total of zero',
      async (id) => {
        const invoice = rig.mock.state.invoices.get(id) as object;
        Object.assign(invoice, { status: 'paid', total: 0, total_excluding_tax: 0 });
      },
    ],
  ])('TADY dodge %i: money in the ledger without paying: %s', async (_, __, cheat) => {
    const tenant = await rig.tenant();
    await decline(tenant);
    expect(await set(tenant, B100)).toMatchObject({ paid: false });
    const { stripeInvoiceId } = await last(tenant);
    await cheat(stripeInvoiceId as string, tenant);
    await syncInvoice(stripeInvoiceId as string, rig.deps());
    await run(tenant);
    expect(await ledgerRows(tenant.db)).toEqual([]);
    expect(await present(tenant)).toBeNull();
    expect(alarmsOf(tenant).length).toBeGreaterThan(0);
  });

  it('TADY dodge 8: an old void invoice, marked paid later, brings nothing', async () => {
    const tenant = await started();
    await decline(tenant);
    await set(tenant, B200);
    const { stripeInvoiceId } = await last(tenant);
    await set(tenant, B100);
    const invoice = rig.mock.state.invoices.get(stripeInvoiceId as string) as { status: string };
    expect(invoice.status).toBe('void');
    invoice.status = 'paid';
    await syncInvoice(stripeInvoiceId as string, rig.deps());
    expect(await mediaOf(tenant)).toBe(REST);
    expect(await present(tenant)).toBe(B100);
  });

  // ---- Getting back more than was paid ----

  /** The same tenant long after the stop: no spending is waited for any more. */
  async function stoppedLongAgo(
    ...given: Parameters<typeof stoppedTenant> extends [FundsRig, ...infer R] ? R : never
  ) {
    const tenant = await stoppedTenant(rig, ...given);
    await waitedFor(tenant);
    return tenant;
  }
  const waitedFor = ({ db }: Pick<FundsTenant, 'db'>, days = 40) =>
    fund(db, { stoppedAt: new Date(rig.now().getTime() - days * DAY * 1_000) });

  it('TADY dodge 9: the job, two of staff and late spending at once pay back what is left once', async () => {
    const tenant = await stoppedLongAgo([60_000, 40_000, 30_000], { spent: 50_000 });
    const { db } = tenant;
    await Promise.allSettled([
      run(tenant),
      staffRefund(db, staff(), rig.deps()),
      staffRefund(db, staff(), rig.deps()),
      spend(db, 55_000),
    ]);
    await rig.advance(15 * 60);
    await run(tenant);
    await staffRefund(db, staff(), rig.deps());
    // Late spending found its money there, or we carried it; never the customer twice.
    const media = (await refundRows(db))
      .filter(({ state }) => state === 'done')
      .reduce((sum, { mediaMinor }) => sum + mediaMinor, 0);
    expect(media).toBeGreaterThanOrEqual(75_000);
    expect(media).toBeLessThanOrEqual(80_000);
    expect(await leftOf(db)).toBe(0);
    await expectAgreed(tenant);
  });

  it('TADY dodge 10: spending far above the money: the rest is ours, and nothing goes back', async () => {
    const tenant = await stoppedLongAgo([10_000], { spent: 1_000_000 });
    expect(await tenant.db.read(ledgerOf)).toMatchObject({ leftMinor: 0, absorbedMinor: 990_000 });
    expect(await staffRefund(tenant.db, staff(), rig.deps())).toEqual({ refundMinor: 0 });
    expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
  });

  it('TADY dodge 11: a dispute that is won after the refund, or refunded while it runs', async () => {
    const tenant = await stoppedLongAgo([100_000]);
    const [paid] = tenant.paid as [PaidCharge];
    const { id } = await rig.control<Stripe.Dispute>(`/mock/invoices/${paid.invoiceId}/dispute`);
    await syncInvoice(paid.invoiceId, rig.deps());
    // The bank holds all of it: neither staff nor the job send it a second time.
    expect(await staffRefund(tenant.db, staff(), rig.deps())).toEqual({ refundMinor: 0 });
    await run(tenant);
    expect(moneyBackAt(rig, tenant.customer).refunds).toEqual([]);
    // We win, so it is ours again and is owed once.
    await rig.control(`/mock/disputes/${id}/win`);
    await syncInvoice(paid.invoiceId, rig.deps());
    await rig.advance(31 * DAY);
    for (const _ of [1, 2]) await run(tenant);
    expect(moneyBackAt(rig, tenant.customer).refunds).toMatchObject([{ amount: 143_750 }]);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectAgreed(tenant);
  });

  it('TADY dodge 12: money for letters already sent is not paid back', async () => {
    const tenant = await stoppedLongAgo([100_000]);
    // Longer than 35 days ago nobody waits for lead finding.
    await waitedFor(tenant, 10);
    let times = 0;
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async (tx) => {
        // Before the first refund, and it stays so however often it is asked.
        expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
        times += 1;
        await bookEntry(tx, {
          sourceKey: 'finder:dodge',
          kind: 'shared',
          mediaMinor: -30_000,
          feeMinor: 0,
          taxMinor: 0,
          currency: 'EUR',
          accountId: null,
          day: null,
          chargeId: null,
          note: null,
        });
        return times < 2 ? 'open' : 'settled';
      },
    });
    await expect(staffRefund(tenant.db, staff(), rig.deps())).rejects.toMatchObject({
      code: 'spend_open',
    });
    expect(await staffRefund(tenant.db, staff(), rig.deps())).toEqual({ refundMinor: 70_000 });
    await expectAgreed(tenant);
  });

  it('TADY dodge 13: no spending is ever booked: a renewal does not grow from month to month', async () => {
    const tenant = await agreedTenant(rig);
    await set(tenant, B100);
    const renewals: number[] = [];
    for (const day of ['2026-12-27', '2027-01-27', '2027-02-24', '2027-03-27', '2027-04-26']) {
      await rig.setClock(`${day}T08:00:00Z`);
      await run(tenant);
      renewals.push((await last(tenant)).mediaMinor);
    }
    for (const media of renewals) expect(media).toBeLessThanOrEqual(B100);
    // At most the days that can still be booked late are kept besides the month ahead.
    expect(await leftOf(tenant.db)).toBeLessThanOrEqual(Math.ceil(B100 / 28) * 40 + B100);
  });

  // ---- Other tenants, other money ----

  it("TADY dodge 14: another tenant's change never waits for this one's", async () => {
    const [slow, other] = [await started(), await rig.tenant()];
    let answer: unknown;
    await change(slow.db, async (tx) => {
      await lockFunding(tx);
      answer = await set(other, B100);
    });
    expect(answer).toMatchObject({ ok: true, paid: true });
  });

  it('TADY dodge 15: a stop while the card is charged: paid and due back, or void', async () => {
    for (const point of ['claimed', 'finalized', 'opened', 'paid'] as const) {
      const tenant = await rig.tenant();
      await whileAt(
        point,
        (at) => set(tenant, B100, rig.deps(at)),
        () => stopFunds(tenant.db, tenant.actor(), { refundNow: true }, rig.deps()),
      );
      await rig.advance(15 * 60);
      await run(tenant);
      expect(payableNow(rig, tenant.customer)).toBe(0);
      expect(await present(tenant)).toBeNull();
      const { state } = await last(tenant);
      expect(await mediaOf(tenant)).toBe(state === 'paid' || point === 'paid' ? REST : 0);
      if ((await mediaOf(tenant)) > 0)
        expect((await fundingOf(tenant.db)).refundAfter).toBeTruthy();
    }
  });

  it('TADY dodge 16: a failed payment, a dispute and a refund leave the subscription alone', async () => {
    const tenant = await rig.tenant({ card: 'subscription' });
    const stateOf = async () => ({
      stage: (await platformApi().billing_stage(tenant.tenantId)).stage,
      runtime: (await platformApi().tenant_runtime(tenant.tenantId))?.pastDueSince,
      row: await subscriptionsOf(tenant.tenantId),
      stripes: [...rig.mock.state.subscriptions.values()].filter(
        ({ customer }: { customer: string }) => customer === tenant.customer,
      ),
      credit: await balanceOf(tenant),
    });
    const before = structuredClone(await stateOf());
    await mode('deliver');
    await decline(tenant);
    await set(tenant, B100);
    await set(tenant, B100);
    const { stripeInvoiceId } = await last(tenant);
    await rig.control(`/mock/invoices/${stripeInvoiceId}/refund`, { amount: 1_000 });
    await rig.control(`/mock/invoices/${stripeInvoiceId}/dispute`, { amount: 1_000 });
    expect((await fundingOf(tenant.db)).renew).toBe(false);
    expect(await stateOf()).toEqual(before);
  });

  it('TADY dodge 17: no agreement, and a fee raised after it', async () => {
    const tenant = await agreedTenant(rig);
    await set(tenant, B100);
    await setFeeOverride(tenant.db, staff(), 3_000);
    await rig.setClock('2026-12-27T08:00:00Z');
    await run(tenant);
    expect(await last(tenant)).toMatchObject({ purpose: 'renewal', feeBp: 1_500 });

    const none = await rig.tenant();
    const { actor } = none;
    await expect(
      setBudget(none.db, staff(), { budgetMinor: B100, currency: 'EUR' }, rig.deps()),
    ).rejects.toMatchObject({ code: 'agreement_missing' });
    await fund(none.db, { renew: true, budgetMinor: B100, wantedMinor: B100 });
    await run(none);
    expect(await chargesOf(none.db)).toEqual([]);
    expect(actor().staffId).toBeNull();
  });

  it('TADY dodge 18: the key is off: nothing is charged, asked for by anybody', async () => {
    const tenant = await started();
    await switchOff(tenant);
    await rig.setClock('2026-12-27T08:00:00Z');
    await expect(set(tenant, B200)).rejects.toMatchObject({ code: 'feature_off' });
    await runFunds(jobContext(tenant.db), rig.deps());
    await closeout(tenant);
    expect(await statesOf(tenant)).toEqual([['first', 'paid', REST]]);
  });

  it('TADY dodge 19: the key goes and comes again and again: collection goes on, a stop still ends it', async () => {
    const tenant = await started();
    const key = (isOn: boolean): FundsDeps => ({
      ...rig.deps(),
      platform: Object.assign(Object.create(platformApi()), {
        tenant_runtime: async (id: string) => ({
          ...(await platformApi().tenant_runtime(id)),
          features: isOn ? ['core', FUNDS_FEATURE] : ['core'],
        }),
      }),
    });
    const off = () => runCloseout({ ...jobContext(tenant.db), job: CLOSEOUT_JOB }, key(false));
    for (let round = 0; round < 4; round += 1) {
      for (const days of [3, 3]) {
        while (await off());
        await rig.advance(days * DAY);
      }
      while (await runFunds(jobContext(tenant.db), key(true)));
      expect((await fundingOf(tenant.db)).renew).toBe(true);
    }
    // Away for good: it ends after 7 days, and what is left goes back 30 days later.
    for (const days of [6, 1, 36, 36, 0]) {
      while (await off());
      await rig.advance(days * DAY);
    }
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: null });
    expect(await leftOf(tenant.db)).toBe(0);
    await expectAgreed(tenant);
  });

  it('TADY dodge 20: amounts at the edge change nothing, or cost at least their share', async () => {
    const tenant = await rig.tenant();
    for (const budget of [0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      await expect(set(tenant, budget)).rejects.toMatchObject({ code: 'bad_input' });
    }
    // Late in the month the charge is for two: more than a number holds.
    await rig.setClock('2026-12-27T08:00:00Z');
    await expect(set(tenant, Number.MAX_SAFE_INTEGER)).rejects.toThrow(RangeError);
    await rig.setClock(START);
    expect(await chargesOf(tenant.db)).toEqual([]);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, agreedAt: null });
    await set(tenant, 10_007);
    expect(await mediaOf(tenant)).toBe(Math.ceil((10_007 * 22) / 31));
  });

  // ---- What must not be seen, and a start without Stripe ----

  it('TADY dodge 21: no name, address, link or key in a log, an event, an audit row or an error', async () => {
    const written: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...given) => {
        written.push(given);
      });
    }
    setFundsAlarm(null);
    const tenant = await agreedTenant(rig);
    await decline(tenant);
    await set(tenant, B100);
    const { paymentUrl } = await last(tenant);
    expect(paymentUrl).toMatch(/^http/);
    await set(tenant, B100);
    const { stripeInvoiceId } = await last(tenant);
    await rig.control(`/mock/invoices/${stripeInvoiceId}/dispute`, { amount: 1_000 });
    await syncInvoice(stripeInvoiceId as string, rig.deps());
    await rig.control(`/mock/customers/${tenant.customer}/next-refund`, { refuse: 400 });
    await rig.advance(36 * DAY);
    await run(tenant);
    for (const deps of [
      silent('invoices.retrieve'),
      { ...rig.deps(), stripe: aroundList(rig.stripe, 'refunds.list', { before: noAnswer }) },
    ]) {
      const failed = [
        runFunds(jobContext(tenant.db), deps),
        syncInvoice(`${stripeInvoiceId}`, deps),
      ];
      for (const one of await Promise.allSettled(failed)) {
        if (one.status === 'rejected') written.push(String(one.reason));
      }
      await rig.advance(DAY);
    }
    const admin = getTenantDb(tenant.tenantId, 'admin');
    const audit = await admin.read((tx) =>
      tx.query(
        `select a.detail from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.action like 'advertising.funds.%'`,
        [tenant.tenantId],
      ),
    );
    const events = await admin.read((tx) =>
      tx.query(
        `select topic, payload from tenant.outbox
          where tenant_id = $1::uuid and topic like 'advertising.funds.%'`,
        [tenant.tenantId],
      ),
    );
    expect(audit.length).toBeGreaterThan(5);
    expect(events.length).toBeGreaterThan(3);
    expect(written.length).toBeGreaterThan(0);
    const all = JSON.stringify([written, audit, events]);
    for (const secret of [
      'Funds test',
      '@example',
      SWEDEN.city,
      SWEDEN.line1,
      SWEDEN.postal_code,
    ]) {
      expect(all).not.toContain(secret);
    }
    for (const secret of [paymentUrl as string, 'http', 'sk_', rig.mock.secret]) {
      expect(all).not.toContain(secret);
    }
  });

  it('TADY dodge 22: the server starts without any variable of Stripe, and refuses to charge', async () => {
    for (const name of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_MOCK_URL']) {
      vi.stubEnv(name, undefined);
    }
    expect(() => createApp()).not.toThrow();
    const tenant = await rig.tenant();
    const { stripe: _, ...without } = rig.deps();
    expect(await set(tenant, B100, without)).toMatchObject({ paid: false, paymentUrl: null });
    expect(await mediaOf(tenant)).toBe(0);
    expect(await present(tenant)).toBeNull();
  });

  // ---- January, twice ----

  type First = 'paid' | 'unpaid' | 'refused';
  type Told = 'an event' | 'the job' | 'the close-out job';
  const FORMS = (['unpaid', 'refused', 'paid'] as const).flatMap((first) =>
    (['an event', 'the job', 'the close-out job'] as const).map((told) => ({ first, told })),
  );

  /**
   * December is spent to the day. The renewal for January is declined on the 27th, the tenant stops
   * while Stripe is silent, and orders 200 the same day: 5 days and January, less the 50.00 left.
   */
  async function startedAnew(first: First) {
    const tenant = await agreedTenant(rig);
    const { db } = tenant;
    await set(tenant, B100);
    for (let day = 10; day <= 26; day += 1) await spendDay(db, `2026-12-${day}`, 1_000);
    await rig.setClock('2026-12-27T08:00:00Z');
    await decline(tenant);
    await run(tenant);
    const renewal = await last(tenant);
    expect(renewal).toMatchObject({ purpose: 'renewal', state: 'failed', mediaMinor: B100 });

    const noVoid = silent('invoices.voidInvoice');
    await stopFunds(db, tenant.actor(), { refundNow: false }, noVoid);
    expect(await set(tenant, B200, noVoid)).toMatchObject({ paid: false });
    expect(await db.read(unsettledVoids)).toHaveLength(1);
    const anew = await last(tenant);
    expect(anew).toMatchObject({ purpose: 'first', throughMonth: '2027-01', mediaMinor: 67_000 });
    // No try is made while the void is open, so these two are made by hand.
    if (first === 'refused') {
      await change(db, (tx) =>
        saveCharge(tx, anew.id, { state: 'failed', errorCode: 'card_declined', tries: 1 }),
      );
    }
    if (first === 'paid') {
      const invoice = (await ensureInvoice(db, anew, rig.deps())) as Stripe.Invoice;
      if (invoice.status === 'open') await payOnPage(invoice.id);
      await syncInvoice(invoice.id, rig.deps());
    }
    return { ...tenant, renewal };
  }

  it.each(FORMS.map((form, i) => [23 + i, form.first, form.told] as [number, First, Told]))(
    'TADY dodge %i: a renewal paid after a stop and a new start, the new first %s, told by %s',
    async (_, first, told) => {
      const tenant = await startedAnew(first);
      const { db, renewal } = tenant;
      if (told === 'an event') await mode('deliver');
      await payOnPage(renewal.stripeInvoiceId);
      await mode('drop');
      if (told === 'the close-out job') {
        await switchOff(tenant);
        await closeout(tenant);
        // Nothing is collected without the key: what came for January is there to go back.
        const isPaid = first === 'paid';
        expect(await mediaOf(tenant)).toBe(REST + B100 + (isPaid ? 67_000 : 0));
        expect(await leftOf(db)).toBe(5_000 + B100 + (isPaid ? 67_000 : 0));
        for (const days of [1, 7, 36, 36]) {
          await rig.advance(days * DAY);
          await closeout(tenant);
        }
        expect(await leftOf(db)).toBe(0);
        expect(payableNow(rig, tenant.customer)).toBe(0);
        return expectAgreed(tenant);
      }
      if (first === 'refused') await decline(tenant);
      await run(tenant);
      if (first === 'refused') {
        // Refused again: only what the renewal did not pay can be tried, by anybody.
        expect(await last(tenant)).toMatchObject({ state: 'failed', mediaMinor: 36_000 });
        await set(tenant, B200);
      }
      expect(await present(tenant)).toBe(B200);
      expect(payableNow(rig, tenant.customer)).toBe(0);
      if (first !== 'paid') {
        // 27 to 31 December and January at 200, less the 50.00 of before: each once.
        expect(await mediaOf(tenant)).toBe(REST + 67_000);
        expect((await statesOf(tenant)).slice(1)).toEqual([
          ['renewal', 'void', B100],
          ['first', 'void', 67_000],
          ['first', 'paid', 36_000],
        ]);
        return;
      }
      // Paid already: the money of the renewal is what is left, and February costs less by it.
      expect(await leftOf(db)).toBe(5_000 + B100 + 67_000);
      for (const day of ['27', '28', '29', '30', '31']) {
        await spendDay(db, `2026-12-${day}`, 2_000);
      }
      for (let day = 1; day <= 26; day += 1) {
        await spendDay(db, `2027-01-${String(day).padStart(2, '0')}`, 2_000);
      }
      await rig.setClock('2027-01-27T08:00:00Z');
      await run(tenant);
      expect((await statesOf(tenant)).at(-1)).toEqual(['renewal', 'paid', B200 - B100]);
    },
  );

  it('TADY dodge 32: a renewal paid after a stop and a new start that cost nothing: it is carried over', async () => {
    const tenant = await startedAnew('unpaid');
    const { db, renewal } = tenant;
    const noVoid = silent('invoices.voidInvoice');
    // Staff put in what the new order costs, so its first charge is 0 and holds at once.
    await stopFunds(db, tenant.actor(), { refundNow: false }, noVoid);
    await adjustFunds(
      db,
      staff(),
      { mediaMinor: 67_000, reason: 'a gift', currency: 'EUR' },
      rig.deps(),
    );
    expect(await set(tenant, B200, noVoid)).toMatchObject({ ok: true });
    expect(await present(tenant)).toBe(B200);
    await payOnPage(renewal.stripeInvoiceId);
    await run(tenant);
    expect(await last(tenant)).toMatchObject({ purpose: 'first', state: 'paid', mediaMinor: 0 });
    expect(await leftOf(db)).toBe(5_000 + 67_000 + B100);
  });

  it('TADY dodge 33: money of a renewal and an open raise: cheaper only when it is for that month', async () => {
    for (const [throughMonth, mediaMinor] of [
      ['2026-12', 40_000],
      ['2027-01', 9_000],
    ] as const) {
      const tenant = await rig.tenant();
      const { db } = tenant;
      await fund(db, { renew: true, budgetMinor: B100, agreedBudgetMinor: B200 });
      const renewal = { purpose: 'renewal', month: '2027-01', throughMonth: '2027-01' } as const;
      const paid = await payChargeLate(tenant, { ...renewal, mediaMinor: B100 });
      const raise = { purpose: 'raise', month: '2026-12', budgetMinor: B200 } as const;
      await change(db, (tx) =>
        insertCharge(
          tx,
          { ...raise, throughMonth, mediaMinor: 40_000, feeBp: 1_500, currency: 'EUR' },
          rig.now(),
        ),
      );
      await syncInvoice(paid, rig.deps());
      expect(await last(tenant)).toMatchObject({ purpose: 'raise', state: 'draft', mediaMinor });
    }
  });
  /** A void charge whose invoice was paid on its page, and that nobody has told us of. */
  async function payChargeLate(tenant: FundsTenant, more: Parameters<typeof payCharge>[3]) {
    const { db } = tenant;
    const { charge } = await change(db, (tx) =>
      insertCharge(
        tx,
        {
          purpose: 'renewal',
          month: '2027-01',
          throughMonth: '2027-01',
          budgetMinor: B100,
          mediaMinor: B100,
          feeBp: 1_500,
          currency: 'EUR',
          ...more,
        },
        rig.now(),
      ),
    );
    const invoice = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await payOnPage(invoice.id);
    return invoice.id;
  }

  // ---- Many invoices ----

  /** A stopped tenant that paid `many` invoices of 10.00, all of which is due back now. */
  async function rich(many: number) {
    const tenant = await rig.tenant();
    const paid = await payCharge(rig, tenant, 1_000);
    const copies = await copyPaid(rig, tenant, paid, many - 1, rig.now());
    await rig.advance(3_600);
    await stop(rig, tenant.db);
    await waitedFor(tenant);
    return { ...tenant, paid: [paid, ...copies] };
  }
  /** A client of its own and a clock on which each of its calls takes `callMs`, while nobody waits. */
  function slow(callMs: number) {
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
    const ticks = () => (seen.calls * callMs) / seen.most;
    return { seen, ticks, deps: { ...rig.deps(), stripe, ticks } satisfies FundsDeps };
  }
  /** Everything went back once. */
  async function expectAllBack(tenant: FundsTenant, many: number): Promise<void> {
    const { notes, refunds } = moneyBackAt(rig, tenant.customer);
    expect([notes.length, refunds.length]).toEqual([many, many]);
    expect(await leftOf(tenant.db)).toBe(0);
    expect((await fundingOf(tenant.db)).refundAfter).toBeNull();
    await expectAgreed(tenant);
  }

  it.each([
    [
      34,
      'the job',
      20_000,
      ({ db }: FundsTenant, deps: FundsDeps) => runFunds(jobContext(db), deps),
    ],
    [35, 'staff', 30_000, ({ db }: FundsTenant, deps: FundsDeps) => staffRefund(db, staff(), deps)],
  ] as const)(
    'TADY dodge %i: many invoices of a stopped tenant, by %s: one call of 300 ends in time and has paid some back',
    async (_, __, limitMs, pay) => {
      const tenant = await rich(300);
      const { deps, ticks } = slow(150);
      await pay(tenant, deps);
      expect(ticks()).toBeLessThan(limitMs);
      const back = moneyBackAt(rig, tenant.customer).notes.length;
      expect(back).toBeGreaterThanOrEqual(4);
      expect(await leftOf(tenant.db)).toBe((300 - back) * 1_000);
      // Not all is planned, so the day stays.
      expect((await fundingOf(tenant.db)).refundAfter).not.toBeNull();
      await expectAgreed(tenant);
    },
  );

  it('TADY dodge 36: many invoices of a stopped tenant, by the job: cut off, begun again, all paid back once', async () => {
    const MANY = 14;
    const tenant = await rich(MANY);
    let asked = 0;
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async () => {
        // The share is settled before the first refund.
        if (asked === 0) expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
        asked += 1;
        return 'settled';
      },
    });
    const counts: number[] = [];
    for (let again: unknown = true; again; ) {
      const before = (await fundingOf(tenant.db)).refundAfter;
      expect(before === null).toBe((counts.at(-1) ?? 0) === MANY);
      again = await runFunds(jobContext(tenant.db), slow(700).deps);
      const { length } = moneyBackAt(rig, tenant.customer).notes;
      if (length < MANY) expect(length).toBeGreaterThan(counts.at(-1) ?? 0);
      counts.push(length);
      expect(counts.length).toBeLessThan(MANY);
    }
    expect(counts.length).toBeGreaterThan(2);
    expect(asked).toBeGreaterThan(0);
    await expectAllBack(tenant, MANY);
  });

  it('TADY dodge 37: many invoices of a stopped tenant, by staff: a refused one does not hold up the others', async () => {
    const MANY = 14;
    const tenant = await rich(MANY);
    const newest = tenant.paid.slice(-4).map(({ invoiceId }) => invoiceId);
    let refuses = true;
    const refusing = (deps: FundsDeps): FundsDeps => ({
      ...deps,
      stripe: withCall(deps.stripe as Stripe, 'creditNotes.preview', (call, args) => {
        const { invoice } = args[0] as Stripe.CreditNotePreviewParams;
        if (!refuses || !newest.includes(invoice as string)) return call(...args);
        throw new rig.stripe.errors.StripeInvalidRequestError({
          statusCode: 400,
          code: 'no',
        } as never);
      }),
    });
    const pay = () => staffRefund(tenant.db, staff(), refusing(slow(2_000).deps));
    let sum = 0;
    for (let calls = 0; calls < 6; calls += 1) sum += (await pay()).refundMinor;
    expect(sum).toBe((MANY - 4) * 1_000);
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(MANY - 4);
    refuses = false;
    while ((await pay()).refundMinor > 0);
    await expectAllBack(tenant, MANY);
  });

  it('TADY dodge 51: refunds that wait at Stripe, more than a call can ask after, do not stop the next one', async () => {
    const tenant = await rich(24);
    const { db } = tenant;
    await staffRefund(db, staff(), rig.deps());
    for (const { id } of moneyBackAt(rig, tenant.customer).refunds) {
      Object.assign(rig.mock.state.refunds.get(id) as object, { status: 'pending' });
    }
    await change(db, (tx) =>
      tx.query(`update tenant.ads_refunds set state = 'waiting' where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]),
    );
    await payCharge(rig, tenant, 5_000);
    await waitedFor(tenant);
    // 5 questions for each that waits, 4 at a time and half a second each: 15 s for all, 12.5 for 20.
    const { deps, seen } = slow(500);
    const ticks = () => (seen.calls * 500) / 4;
    expect(await staffRefund(db, staff(), { ...deps, ticks })).toEqual({ refundMinor: 5_000 });
  });

  it.each([
    [57, 'staff', ({ db }: FundsTenant) => staffRefund(db, staff(), rig.deps())],
    [58, 'a deletion', ({ tenantId }: FundsTenant) => settleFundsForDeletion(tenantId, rig.deps())],
  ] as const)(
    'TADY dodge %i: more than 20 refunds that have arrived meanwhile: one call with time asks after all, by %s',
    async (_, by, ask) => {
      const tenant = await rich(1);
      const { db } = tenant;
      const [paid] = tenant.paid as [PaidCharge];
      await staffRefund(db, staff(), rig.deps());
      await change(db, (tx) =>
        tx.query(`update tenant.ads_refunds set state = 'waiting' where tenant_id = $1::uuid`, [
          tx.tenantId,
        ]),
      );
      // Read a moment ago, so that nothing but the refunds themselves is asked after.
      await change(db, (tx) => saveCharge(tx, paid.chargeId, { syncedAt: rig.now() }));
      await copyPaid(rig, tenant, paid, 23, rig.now());
      if (by === 'a deletion') await closeTenant(tenant.tenantId);
      await ask(tenant);
      expect((await refundRows(db)).map(({ state }) => state)).toEqual(Array(24).fill('done'));
    },
  );

  it('TADY dodge 59: a call tries each invoice once, however much time it has', async () => {
    const tenant = await rich(6);
    const newest = tenant.paid.slice(-5).map(({ invoiceId }) => invoiceId);
    const stripe = withCall(rig.stripe, 'creditNotes.preview', (call, args) => {
      const { invoice } = args[0] as Stripe.CreditNotePreviewParams;
      if (!newest.includes(invoice as string)) return call(...args);
      throw new rig.stripe.errors.StripeInvalidRequestError({ statusCode: 400 } as never);
    });
    for (const calls of [1, 2]) {
      await staffRefund(tenant.db, staff(), { ...rig.deps(), stripe });
      expect(await refundRows(tenant.db)).toHaveLength(1 + 5 * calls);
      expect(alarmsOf(tenant)).toHaveLength(5 * calls);
    }
  });

  it('TADY dodge 52: many invoices of a stopped tenant whose newest card is closed: staff reach the older ones', async () => {
    const tenant = await stoppedLongAgo([10_000]);
    const { db, customer } = tenant;
    const [paid] = tenant.paid as [PaidCharge];
    // Every card refund came back, so staff have to try each again.
    await staffRefund(db, staff(), rig.deps());
    const [refund] = moneyBackAt(rig, customer).refunds;
    await rig.control(`/mock/refunds/${refund?.id}/fail`, { reason: 'insufficient_funds' });
    await syncInvoice(paid.invoiceId, rig.deps());
    const copies = await copyPaid(rig, tenant, paid, 11, rig.now());
    expect(await leftOf(db)).toBe(120_000);
    // The card of the newest eight fails again at once; one call has time for four.
    const closed = new Set(copies.slice(-8).map(({ chargeId }) => chargeId));
    const call = async () => {
      let sent = 0;
      const stripe = withCall(rig.stripe, 'refunds.create', async (create, args) => {
        sent += 1;
        const refund = (await create(...args)) as Stripe.Refund;
        const row = (await refundRows(db)).find(({ id }) => id === refund.metadata?.refundId);
        if (closed.has(String(row?.chargeId))) {
          await rig.control(`/mock/refunds/${refund.id}/fail`, { reason: 'declined' });
        }
        return refund;
      });
      return staffRefund(db, staff(), { ...rig.deps(), stripe, ticks: () => sent * 5_000 });
    };
    const back: number[] = [];
    for (const _ of [1, 2, 3]) back.push((await call()).refundMinor);
    // The oldest was tried before its copies, so it goes with the first three of the closed card.
    expect(back).toEqual([10_000, 0, 30_000]);
    expect(await leftOf(db)).toBe(80_000);
    await expectAgreed(tenant);
  });

  // ---- To the unit ----

  it.each([
    [38, 'a note a unit above the ledger', false],
    [39, 'Stripe refuses that note', true],
  ])(
    'TADY dodge %i: the tax of the rest rounds a unit up after a loss outside: %s',
    async (_, __, refuses) => {
      // 200.00 of 1,400.00 went back in the dashboard: 834.78, 125.22 and a tax of 240.00 are left,
      // of which Stripe works out 208.70 and 31.31 for the two lines.
      const tenant = await stoppedLongAgo([97_391]);
      const [paid] = tenant.paid as [PaidCharge];
      await rig.control(`/mock/invoices/${paid.invoiceId}/refund`, { amount: 20_000 });
      await syncInvoice(paid.invoiceId, rig.deps());
      expect(await leftOf(tenant.db)).toBe(83_478);
      const stripe = withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
        const { lines } = args[0] as Stripe.CreditNotePreviewParams;
        const total = (lines ?? []).reduce(
          (sum, { amount = 0 }) => sum + amount + Math.floor(amount * 0.25 + 0.5),
          0,
        );
        if (refuses && total > 120_000) {
          throw new rig.stripe.errors.StripeInvalidRequestError({ statusCode: 400 } as never);
        }
        return { ...((await call(...args)) as Stripe.CreditNote), total };
      });
      await run(tenant, { ...rig.deps(), stripe });
      expect(alarmsOf(tenant)).toEqual([]);
      expect(await refundRows(tenant.db)).toMatchObject([
        { via: 'refund', state: 'done', mediaMinor: 83_478, feeMinor: 12_522, taxMinor: 24_000 },
      ]);
      expect(moneyBackAt(rig, tenant.customer).refunds.map(({ amount }) => amount)).toEqual([
        20_000, 120_000,
      ]);
      const { leftMinor, feeMinor, taxMinor } = await tenant.db.read(ledgerOf);
      expect([leftMinor, feeMinor, taxMinor]).toEqual([0, 0, 0]);
      await expectAgreed(tenant);
    },
  );

  it.each([
    [60, 'it is more than a unit above', {}, 2, false],
    [61, 'customer credit paid a part of the invoice', { credit: 50_000 }, 1, false],
    [62, 'a part of the money was spent', { spent: 40_000 }, 1, true],
  ])(
    'TADY dodge %i: a note Stripe would make too high does not go out by a refund when %s',
    async (_, __, options, above, refuses) => {
      const tenant = await stoppedLongAgo([100_000], options);
      const { db, customer } = tenant;
      const [{ invoiceId }] = tenant.paid as [PaidCharge];
      await rig.control(`/mock/invoices/${invoiceId}/refund`, { amount: 20_000 });
      await syncInvoice(invoiceId, rig.deps());
      const { leftMinor, taxMinor } = await db.read(ledgerOf);
      let previews = 0;
      const stripe = withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
        previews += 1;
        if (refuses && previews === 1) {
          throw new rig.stripe.errors.StripeInvalidRequestError({ statusCode: 400 } as never);
        }
        const { lines } = args[0] as Stripe.CreditNotePreviewParams;
        const net = (lines ?? []).reduce((sum, { amount = 0 }) => sum + amount, 0);
        const total = net + taxMinor + (refuses ? 0 : above);
        return { ...((await call(...args)) as Stripe.CreditNote), total };
      });
      expect(await staffRefund(db, staff(), { ...rig.deps(), stripe })).toEqual({ refundMinor: 0 });
      expect(await refundRows(db)).toMatchObject([{ via: 'credit_note', state: 'failed' }]);
      expect(alarmsOf(tenant)).toMatchObject([{ code: 'refund_failed' }]);
      expect(await leftOf(db)).toBe(leftMinor);
      expect(moneyBackAt(rig, customer).refunds).toHaveLength(1);
      await expectAgreed(tenant);
    },
  );

  /**
   * 600.00 went back by a credit note, 400.00 that were booked as spent are free again, and 100.00
   * were refunded in the dashboard. `deps`: a Stripe whose note over the rest is a unit too high.
   */
  async function unitAboveBeside(fails: 'before' | 'later') {
    const tenant = await stoppedLongAgo([100_000], { spent: 40_000 });
    const { db, customer } = tenant;
    const [{ invoiceId }] = tenant.paid as [PaidCharge];
    await staffRefund(db, staff(), rig.deps());
    const [note] = moneyBackAt(rig, customer).refunds;
    const failNote = async () => {
      await rig.control(`/mock/refunds/${note?.id}/fail`, { reason: 'insufficient_funds' });
      await syncInvoice(invoiceId, rig.deps());
    };
    if (fails === 'before') await failNote();
    await spend(db, 0);
    await rig.control(`/mock/invoices/${invoiceId}/refund`, { amount: 10_000 });
    await syncInvoice(invoiceId, rig.deps());
    const { taxMinor } = await db.read(ledgerOf);
    const restTax = taxMinor - (fails === 'before' ? 17_250 : 0);
    const stripe = withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
      const { lines } = args[0] as Stripe.CreditNotePreviewParams;
      const net = (lines ?? []).reduce((sum, { amount = 0 }) => sum + amount, 0);
      return { ...((await call(...args)) as Stripe.CreditNote), total: net + restTax + 1 };
    });
    return { ...tenant, failNote, deps: { ...rig.deps(), stripe } satisfies FundsDeps };
  }
  const viaOf = async (db: TenantDb) =>
    (await refundRows(db)).slice(1).map(({ via, refundMinor, state }) => [via, refundMinor, state]);

  it('TADY dodge 53: a note a unit too high beside a refund that fails twice: that one can still go out', async () => {
    const tenant = await unitAboveBeside('before');
    const { db, customer, deps } = tenant;
    const stripe = withCall(deps.stripe as Stripe, 'refunds.create', async (create, args) => {
      const refund = (await create(...args)) as Stripe.Refund;
      if (refund.amount === 86_250) await rig.control(`/mock/refunds/${refund.id}/fail`);
      return refund;
    });
    expect(await staffRefund(db, staff(), { ...deps, stripe })).toEqual({ refundMinor: 33_043 });
    expect(await leftOf(db)).toBe(60_000);
    expect(await staffRefund(db, staff(), rig.deps())).toEqual({ refundMinor: 60_000 });
    expect(await viaOf(db)).toEqual([
      ['refund', 86_250, 'failed'],
      ['refund', 47_500, 'done'],
      ['refund', 86_250, 'done'],
    ]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    expect(await leftOf(db)).toBe(0);
    await expectAgreed(tenant);
  });

  it('TADY dodge 54: a note a unit too high, and an earlier refund comes back after it: it goes out again', async () => {
    const tenant = await unitAboveBeside('later');
    const { db, deps, failNote } = tenant;
    const before = await leftOf(db);
    expect(await staffRefund(db, staff(), deps)).toEqual({ refundMinor: before });
    expect(await leftOf(db)).toBe(0);
    await failNote();
    expect(await leftOf(db)).toBe(60_000);
    expect(await staffRefund(db, staff(), rig.deps())).toEqual({ refundMinor: 60_000 });
    expect((await viaOf(db)).map(([via, , state]) => [via, state])).toEqual([
      ['refund', 'done'],
      ['refund', 'done'],
    ]);
    await expectAgreed(tenant);
  });

  it('TADY dodge 55: a note a unit too high beside a failed refund, by the job: refused, and staff send both', async () => {
    const tenant = await unitAboveBeside('before');
    const { db, deps } = tenant;
    await fund(db, { refundAfter: rig.now() });
    await run(tenant, deps);
    expect(await viaOf(db)).toEqual([['credit_note', 0, 'failed']]);
    expect(await leftOf(db)).toBe(93_043);
    expect(await staffRefund(db, staff(), deps)).toEqual({ refundMinor: 93_043 });
    expect(await leftOf(db)).toBe(0);
    await expectAgreed(tenant);
  });

  // ---- One place where money is taken ----

  it('TADY dodge 40: every try passes one place: a first, a retry, a renewal and one asked for', async () => {
    const steps: string[] = [];
    const watched = (): FundsDeps => ({
      ...rig.deps((point) => {
        if (point === 'claimed') steps.push('claimed');
      }),
      stripe: withCall(rig.stripe, 'invoices.pay', (call, args) => {
        steps.push('pay');
        return call(...args);
      }),
    });
    /** What was done since: each `pay` has its own claim, made under the lock, just before it. */
    const since = () => steps.splice(0);
    const tenant = await agreedTenant(rig);
    const { db } = tenant;

    await decline(tenant);
    await set(tenant, B100, watched());
    expect(since()).toEqual(['claimed', 'pay']);
    // Asked again by a person, declined again; then tried by the job on its day.
    await decline(tenant);
    await set(tenant, B100, watched());
    expect(since()).toEqual(['claimed', 'pay']);
    await rig.advance(3 * DAY);
    await run(tenant, watched());
    expect(since()).toEqual(['claimed', 'pay']);
    expect((await last(tenant)).state).toBe('paid');
    await rig.setClock('2026-12-27T08:00:00Z');
    await run(tenant, watched());
    expect(since()).toEqual(['claimed', 'pay']);
    expect(await last(tenant)).toMatchObject({ purpose: 'renewal', state: 'paid' });

    // `mayTry` says no: another charge is not settled yet, the agreement is gone, or it is above it.
    const refusedTry = async (refuse: () => Promise<void>, isAsked: boolean) => {
      const { charge } = await change(db, async (tx) => {
        const raise = { purpose: 'raise', month: '2026-12', throughMonth: '2026-12' } as const;
        const more = { budgetMinor: B200, mediaMinor: 5_000, feeBp: 1_500, currency: 'EUR' };
        return insertCharge(tx, { ...raise, ...more }, rig.now());
      });
      await refuse();
      await attemptCharge(db, charge.id, watched(), { asked: isAsked });
      if (!isAsked) await run(tenant, watched());
      expect(since()).toEqual([]);
      await change(db, (tx) => saveCharge(tx, charge.id, { state: 'void', nextAt: null }));
    };
    const { agreedAt } = await fundingOf(db);
    for (const isAsked of [true, false]) {
      await refusedTry(() => fund(db, { agreedAt: null }), isAsked);
      await fund(db, { agreedAt });
      await refusedTry(() => fund(db, { agreedBudgetMinor: B100 }), isAsked);
      await fund(db, { agreedBudgetMinor: B200 });
    }
    // Stripe itself never tries, whatever became of an invoice.
    const { data } = await rig.stripe.invoices.list({ customer: tenant.customer, limit: 100 });
    expect(data.length).toBeGreaterThan(1);
    for (const { auto_advance } of data) expect(auto_advance).toBe(false);
  });

  it('TADY dodge 41: every try passes one place: no other file asks Stripe for a payment', () => {
    const root = new URL('../../../src/', import.meta.url);
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) =>
      name.endsWith('.ts'),
    );
    const using = (what: RegExp) =>
      files.filter((name) => what.test(readFileSync(new URL(name, root), 'utf8'))).sort();
    const funds = (...names: string[]) => names.map((name) => `advertising/funds/${name}.ts`);
    // The other file reads payments at the account of a tenant (`Stripe-Account`), never ours: what
    // its customers pay it.
    expect(using(/\binvoices\s*\.pay\b|\bpaymentIntents\b|\bcharges\s*\.create\b/)).toEqual([
      ...funds('invoice'),
      'tenant-payments/provider/stripe.ts',
    ]);
    const payments = readFileSync(new URL('tenant-payments/provider/stripe.ts', root), 'utf8');
    const intents = payments.match(
      /\binvoices\s*\.pay\b|\bpaymentIntents\b.*|\bcharges\s*\.create\b/g,
    );
    expect(intents).toHaveLength(2);
    for (const call of intents ?? []) expect(call).toMatch(/^paymentIntents\.retrieve\(.*, on\);/);
    expect(using(/\bpayInvoice\(/)).toEqual(funds('attempt', 'invoice'));
    expect(using(/\battemptCharge\(/)).toEqual(funds('attempt', 'job', 'set-budget'));
    // `pay` is called once, with what the claim answered.
    const attempt = readFileSync(new URL('advertising/funds/attempt.ts', root), 'utf8');
    expect(attempt.match(/\bawait pay\(/g)).toHaveLength(1);
    expect(attempt).toMatch(/const claimed = await claimTry\([\s\S]{0,200}await pay\(db, claimed,/);
  });

  // ---- Stripe's rate ----

  /** What a lost dispute has taken after these movements: amount, currency and rate of each. */
  const takenOf = (amount: number, currency: string, ...moved: [number, number][]) =>
    lossesOf(
      {
        notes: [],
        refunds: [],
        disputes: [
          {
            id: 'du_1',
            created: 1,
            amount,
            currency,
            status: 'lost',
            balance_transactions: moved.map(([of, exchange_rate], n) => ({
              amount: of,
              created: 1 + n,
              currency: 'usd',
              exchange_rate,
              type: 'adjustment',
            })),
          },
        ] as unknown as Stripe.Dispute[],
      },
      [],
    )[0]?.targetMinor;

  it.each([
    // 100,000 yen are 640.00 dollars; a quarter came back, at a rate that had moved.
    [42, 'JPY, between the smallest units, as Stripe says', 'jpy', 100_000, 0.64, 0.8, 75_000],
    [43, 'JPY, between whole units', 'jpy', 100_000, 0.0064, 0.0064, 75_000],
    // 100.000 dinars are 325.00 dollars.
    [44, 'KWD, between the smallest units', 'kwd', 100_000, 0.325, 0.325, 75_000],
    [45, 'KWD, between whole units', 'kwd', 100_000, 3.25, 3.25, 75_000],
  ])(
    "TADY dodge %i: Stripe's rate for %s: a quarter that comes back is a quarter",
    (_, __, currency, amount, rate, later, taken) => {
      const first = currency === 'jpy' ? 64_000 : 32_500;
      const back = rate === later ? first / 4 : (first * later) / rate / 4;
      expect(takenOf(amount, currency, [-first, rate], [back, later])).toBe(taken);
      // Nothing came back, and all of it.
      expect(takenOf(amount, currency, [-first, rate])).toBe(amount);
      expect(takenOf(amount, currency, [-first, rate], [first, rate])).toBe(0);
    },
  );

  it('TADY dodge 46: a dispute in JPY with a rate between whole units: the ledger loses what is gone', async () => {
    const tenant = await rig.tenant({ currency: 'JPY' });
    await fund(tenant.db, { renew: true, agreedBudgetMinor: 100_000, wantedMinor: 100_000 });
    const { invoiceId } = await payCharge(rig, tenant, 80_000);
    const { id } = await rig.control<Stripe.Dispute>(`/mock/invoices/${invoiceId}/dispute`);
    await rig.control(`/mock/disputes/${id}/lose`);
    const dispute = rig.mock.state.disputes.get(id) as Stripe.Dispute;
    const [out] = dispute.balance_transactions as [Stripe.BalanceTransaction];
    dispute.balance_transactions.push({ ...out, id: 'txn_back', amount: -out.amount / 4 });
    for (const one of dispute.balance_transactions) one.exchange_rate = 0.011;
    await syncInvoice(invoiceId, rig.deps());
    expect(await leftOf(tenant.db)).toBe(20_000);
  });

  // ---- Events that never came ----

  it('TADY dodge 47: a refund of an old invoice comes back and no event tells: the customer is not forgotten', async () => {
    const tenant = await stoppedLongAgo([100_000]);
    const [paid] = tenant.paid as [PaidCharge];
    await fund(tenant.db, { refundAfter: null });
    await rig.advance(200 * DAY);
    await beginRefunds(tenant.db, fundsActor(), 'stopped', rig.deps());
    expect(await refundRows(tenant.db)).toMatchObject([{ state: 'done' }]);
    const [refund] = moneyBackAt(rig, tenant.customer).refunds;
    await rig.advance(25 * DAY);
    await rig.control(`/mock/refunds/${refund?.id}/fail`);
    await run(tenant);
    expect(await leftOf(tenant.db)).toBe(100_000);
    expect(alarmsOf(tenant)).toMatchObject([{ code: 'refund_failed', invoiceId: paid.invoiceId }]);
  });

  it('TADY dodge 56: a refund that waited for 44 days comes back 28 days after it arrived, and no event tells', async () => {
    const tenant = await stoppedLongAgo([100_000]);
    await fund(tenant.db, { refundAfter: null });
    await rig.advance(200 * DAY);
    await rig.control(`/mock/customers/${tenant.customer}/next-refund`, {
      pending: 'insufficient_funds',
    });
    await beginRefunds(tenant.db, fundsActor(), 'stopped', rig.deps());
    const [refund] = moneyBackAt(rig, tenant.customer).refunds;
    await rig.advance(44 * DAY);
    Object.assign(rig.mock.state.refunds.get(refund?.id as string) as object, {
      status: 'succeeded',
    });
    await run(tenant);
    expect(await refundRows(tenant.db)).toMatchObject([{ state: 'done' }]);
    await rig.advance(28 * DAY);
    await rig.control(`/mock/refunds/${refund?.id}/fail`);
    await run(tenant);
    expect(await leftOf(tenant.db)).toBe(100_000);
    expect(alarmsOf(tenant)).toMatchObject([{ code: 'refund_failed' }]);
  });

  it('TADY dodge 48: a dispute decided long after the payment, and no event tells', async () => {
    const tenant = await started();
    const { stripeInvoiceId } = await last(tenant);
    await stopFunds(tenant.db, tenant.actor(), { refundNow: false }, rig.deps());
    await fund(tenant.db, { refundAfter: null });
    await rig.advance(118 * DAY);
    const { id } = await rig.control<Stripe.Dispute>(`/mock/invoices/${stripeInvoiceId}/dispute`);
    await run(tenant);
    expect(await leftOf(tenant.db)).toBe(0);
    await rig.advance(85 * DAY);
    await rig.control(`/mock/disputes/${id}/win`);
    await run(tenant);
    expect(await leftOf(tenant.db)).toBe(REST);
  });

  it('TADY dodge 49: a deletion with more invoices than it can read reads those first whose refund can return', async () => {
    const tenant = await rich(30);
    const { db } = tenant;
    const [oldest] = tenant.paid as [PaidCharge];
    // All was spent but the money of one, which went back and was read a moment ago.
    await spend(db, 29_000);
    await change(db, (tx) =>
      tx.query(
        `insert into tenant.ads_refunds (tenant_id, id, charge_id, media_minor, fee_minor, tax_minor,
            currency, cause, via, refund_minor, credit_minor, state)
          values ($1::uuid, $2::uuid, $3::uuid, 0, 0, 0, 'EUR', 'staff', 'refund', 0, 0, 'failed')`,
        [tx.tenantId, newId(), oldest.chargeId],
      ),
    );
    await spend(db, 1_000, 'act_2');
    await change(db, (tx) => saveCharge(tx, oldest.chargeId, { syncedAt: rig.now() }));
    await fund(db, { stoppedAt: new Date(rig.now().getTime() - 40 * DAY * 1_000) });
    await closeTenant(tenant.tenantId);
    const read: unknown[] = [];
    const stripe = withCall(rig.stripe, 'invoices.retrieve', (call, args) => {
      read.push(args[0]);
      return call(...args);
    });
    await settleFundsForDeletion(tenant.tenantId, { ...rig.deps(), stripe });
    expect(read[0]).toBe(oldest.invoiceId);
    expect(read).toHaveLength(30);
  });

  it('TADY dodge 50: a member who is no person, and one of another tenant, cannot order', async () => {
    const [mine, other] = [await rig.tenant(), await rig.tenant()];
    await expect(
      setBudget(mine.db, fundsActor(), { budgetMinor: B100, currency: 'EUR' }, rig.deps()),
    ).rejects.toMatchObject({ code: 'agreement_missing' });
    await setAdmin(other.tenantId, other.userId);
    // The invoice of one tenant, asked for through the other: it stays the one's.
    await set(mine, B100);
    const { stripeInvoiceId } = await last(mine);
    await syncInvoice(stripeInvoiceId as string, rig.deps());
    expect(await ledgerRows(other.db)).toEqual([]);
    expect(await mediaOf(mine)).toBe(REST);
  });
});
