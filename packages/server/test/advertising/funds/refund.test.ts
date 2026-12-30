/**
 * What is left goes back to where it came from (Q41.520, contract sections 11 and 17.6). 1,000.00
 * costs 1,437.50: a fee of 15%, and the stand-in's tax of 25% on both.
 */
import {
  AUDIT_LOG_SOURCE,
  getTenantDb,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import { type FundsDeps, fundsActor } from '../../../src/advertising/funds/deps.ts';
import { ensureInvoice, markVoid } from '../../../src/advertising/funds/invoice.ts';
import {
  beginRefunds,
  continueRefund,
  refundableMinor,
} from '../../../src/advertising/funds/refund.ts';
import { openRefunds, type RefundCause } from '../../../src/advertising/funds/refund-rows.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { type BudgetSharePort, registerBudgetShare } from '../../../src/advertising/share-port.ts';
import {
  Crash,
  change,
  claimedCharge,
  crashAt,
  eventsOf,
  type FundsRig,
  finishCharges,
  fund,
  fundingOf,
  fundsRig,
  ledgerRows,
  leftOf,
  moneyBackAt,
  payCharge,
  refundRows,
  START,
  spend,
  stop,
  stoppedTenant,
  wentBack,
  whileAt,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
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

const MEDIA = 100_000;
const FEE = 15_000;
const TAX = 28_750;
const TOTAL = MEDIA + FEE + TAX;
const HOUR = 3_600;
const DAY = 24 * HOUR;

const refund = (db: TenantDb, deps: FundsDeps = rig.deps(), cause: RefundCause = 'stopped') =>
  beginRefunds(db, fundsActor(), cause, deps);
const adjust = (db: TenantDb, mediaMinor: number) =>
  change(db, (tx) =>
    bookEntry(tx, {
      sourceKey: 'adjust:1',
      kind: 'adjusted',
      mediaMinor,
      feeMinor: 0,
      taxMinor: 0,
      currency: 'EUR',
      accountId: null,
      day: null,
      chargeId: null,
      note: null,
    }),
  );
/** Neither side has more than the other, and nothing is on its way. */
async function expectSettled(tenant: Parameters<typeof wentBack>[1]): Promise<void> {
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
  expect(await tenant.db.read(openRefunds)).toEqual([]);
}

describe('refund: paid back', () => {
  it('all of one invoice: a credit note with both lines, the rows, the event', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer, tenantId, paid } = tenant;
    const chargeId = paid[0]?.chargeId;
    expect(await refundableMinor(db)).toBe(MEDIA);
    expect(await refund(db)).toEqual({ refundMinor: MEDIA, isShareOpen: false });

    const [row, ...more] = await refundRows(db);
    expect(more).toEqual([]);
    const { notes, refunds } = moneyBackAt(rig, customer);
    expect(row).toMatchObject({
      chargeId,
      currency: 'EUR',
      cause: 'stopped',
      via: 'credit_note',
      mediaMinor: MEDIA,
      feeMinor: FEE,
      taxMinor: TAX,
      refundMinor: TOTAL,
      creditMinor: 0,
      state: 'done',
      stripeCreditNoteId: notes[0]?.id,
      stripeRefundId: refunds[0]?.id,
      errorCode: null,
      syncedAt: rig.now(),
      createdAt: rig.now(),
    });
    expect(notes).toMatchObject([
      {
        total: TOTAL,
        out_of_band_amount: null,
        lines: { data: [{ amount: MEDIA }, { amount: FEE }] },
        metadata: { kind: 'advertising_funds', tenantId, refundId: row?.id },
      },
    ]);
    expect(refunds).toMatchObject([{ amount: TOTAL, status: 'succeeded' }]);
    expect((await ledgerRows(db)).slice(1)).toEqual([
      ['refunded', `refund:${row?.id}`, -MEDIA, -FEE, -TAX, chargeId],
    ]);
    expect((await eventsOf(tenantId)).at(-1)).toEqual({
      topic: 'advertising.funds.lowered',
      payload: { cause: 'refund' },
    });
    expect(await leftOf(db)).toBe(0);
    expect(await refundableMinor(db)).toBe(0);
    // No job plans it again.
    expect((await fundingOf(db)).refundAfter).toBeNull();
    expect(alarms).toEqual([]);
    await expectSettled(tenant);

    // Asked again there is nothing to do.
    expect(await refund(db)).toEqual({ refundMinor: 0, isShareOpen: false });
    expect(await refundRows(db)).toHaveLength(1);
  });

  it('three invoices, a part spent: the newest whole, then a part, the oldest not at all', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA, 50_000, 40_000], { spent: 130_000 });
    const [, second, third] = tenant.paid;
    expect(await refund(tenant.db)).toMatchObject({ refundMinor: 60_000 });
    expect(await refundRows(tenant.db)).toMatchObject([
      { chargeId: third?.chargeId, mediaMinor: 40_000, feeMinor: 6_000, taxMinor: 11_500 },
      { chargeId: second?.chargeId, mediaMinor: 20_000, feeMinor: 3_000, taxMinor: 5_750 },
    ]);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectSettled(tenant);
  });

  it('in parts, with odd amounts: together exactly what was paid', async () => {
    const tenant = await stoppedTenant(rig, [33_333], { spent: 22_221 });
    const { db } = tenant;
    await refund(db);
    // Less was spent than was booked, twice.
    for (const spent of [11_110, 0]) {
      await spend(db, spent);
      await refund(db);
    }
    expect((await refundRows(db)).map(({ mediaMinor }) => mediaMinor)).toEqual([
      11_112, 11_111, 11_110,
    ]);
    const { stripes } = await wentBack(rig, tenant);
    // 33,333 + 5,000 and a quarter of both.
    expect(stripes).toEqual([[tenant.paid[0]?.invoiceId, 47_916]]);
    await expectSettled(tenant);
  });

  it('money put in by staff stays', async () => {
    const tenant = await stoppedTenant(rig, [40_000]);
    await adjust(tenant.db, 25_000);
    expect(await refundableMinor(tenant.db)).toBe(40_000);
    expect(await refund(tenant.db)).toMatchObject({ refundMinor: 40_000 });
    expect(await leftOf(tenant.db)).toBe(25_000);
    expect(await refund(tenant.db)).toMatchObject({ refundMinor: 0 });
    await expectSettled(tenant);
  });

  it('a fee of 0%: only the line with an amount', async () => {
    const tenant = await rig.tenant({ feeBp: 0 });
    await fund(tenant.db, { renew: true, agreedBudgetMinor: MEDIA });
    await payCharge(rig, tenant, 40_000, { feeBp: 0 });
    await stop(rig, tenant.db);
    await refund(tenant.db);
    expect(moneyBackAt(rig, tenant.customer).notes).toMatchObject([
      { total: 50_000, lines: { data: [{ amount: 40_000 }] } },
    ]);
    await expectSettled(tenant);
  });

  it('a tenant that never paid, one that started again: nothing', async () => {
    const { db } = await rig.tenant();
    expect(await refund(db)).toEqual({ refundMinor: 0, isShareOpen: false });
    const paying = await stoppedTenant(rig, [40_000]);
    await fund(paying.db, { renew: true });
    expect(await refund(paying.db, rig.deps(), 'staff')).toMatchObject({ refundMinor: 0 });
    expect(await refundRows(paying.db)).toEqual([]);
  });
});

describe('refund: the ledger falls first', () => {
  it('before Stripe is called the money is gone from the ledger: a spend cannot use it', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer } = tenant;
    const [answer] = await whileAt(
      'refund_booked',
      (at) => refund(db, rig.deps(at)),
      async () => {
        expect(moneyBackAt(rig, customer).notes).toEqual([]);
        expect(await leftOf(db)).toBe(0);
        await spend(db, 30_000);
      },
    );
    expect(answer).toMatchObject({ refundMinor: MEDIA });
    expect((await ledgerRows(db)).slice(2)).toEqual([
      ['spent', 'spent:act_1:2026-12-09:1', -30_000, 0, 0, null],
      ['absorbed', 'absorbed:spent:act_1:2026-12-09:1', 30_000, 0, 0, null],
    ]);
    expect(await leftOf(db)).toBe(0);
    await expectSettled(tenant);
  });

  it('a spend booked after Stripe was asked for the tax: planned again with what is left', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    let previews = 0;
    const stripe = withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
      previews += 1;
      const note = await call(...args);
      if (previews === 1) await spend(tenant.db, 60_000);
      return note;
    });
    expect(await refund(tenant.db, { ...rig.deps(), stripe })).toMatchObject({
      refundMinor: 40_000,
    });
    expect(previews).toBe(2);
    expect(await refundRows(tenant.db)).toMatchObject([
      { mediaMinor: 40_000, feeMinor: 6_000, taxMinor: 11_500, state: 'done' },
    ]);
    await expectSettled(tenant);
  });

  it('two callers at once: paid back once', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA, 40_000]);
    const answers = await Promise.all([refund(tenant.db), refund(tenant.db, rig.deps(), 'staff')]);
    expect(answers.map(({ refundMinor }) => refundMinor).sort((a, b) => a - b)).toEqual([
      0, 140_000,
    ]);
    expect(await refundRows(tenant.db)).toHaveLength(2);
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(2);
    await expectSettled(tenant);
  });

  it('two that make the same refund at once: one credit note', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await expect(refund(tenant.db, rig.deps(crashAt('refund_booked')))).rejects.toThrow(Crash);
    const [row] = await refundRows(tenant.db);
    await whileAt(
      'credit_note',
      (at) => continueRefund(tenant.db, String(row?.id), rig.deps(at)),
      () => syncInvoice(String(tenant.paid[0]?.invoiceId), rig.deps()),
    );
    expect(moneyBackAt(rig, tenant.customer).refunds).toHaveLength(1);
    await expectSettled(tenant);
  });
});

describe('refund: a crash at each point', () => {
  /** Every way in which the refund goes on after a crash. */
  const waysOn: [string, (db: TenantDb, invoiceId: string) => Promise<unknown>][] = [
    ['asked again', (db) => refund(db)],
    ['a webhook', (_, invoiceId) => syncInvoice(invoiceId, rig.deps())],
    ['the job', (db) => finishCharges(db, rig.deps())],
  ];
  const cases = (['refund_booked', 'credit_note'] as const).flatMap((point) =>
    waysOn.map(([way, goOn]) => ({ point, way, goOn })),
  );

  it.each(cases)('$point, then $way: one refund', async ({ point, goOn, way }) => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer, paid } = tenant;
    await expect(refund(db, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
    expect(await refundRows(db)).toMatchObject([{ state: 'sending', refundMinor: TOTAL }]);
    expect(await leftOf(db)).toBe(0);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(point === 'credit_note' ? 1 : 0);

    await rig.advance(HOUR);
    await goOn(db, String(paid[0]?.invoiceId));
    // Asked again nothing is left to plan, so the row waits for the sync.
    if (way === 'asked again') await finishCharges(db, rig.deps());
    expect(await refundRows(db)).toMatchObject([{ state: 'done' }]);
    expect(moneyBackAt(rig, customer).refunds).toHaveLength(1);
    await expectSettled(tenant);
  });

  it('two invoices, dead after the first credit note: the second follows', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA, 40_000]);
    await expect(refund(tenant.db, rig.deps(crashAt('credit_note')))).rejects.toThrow(Crash);
    expect(await tenant.db.read(openRefunds)).toHaveLength(2);
    await rig.advance(HOUR);
    await finishCharges(tenant.db, rig.deps());
    expect((await refundRows(tenant.db)).map(({ state }) => state)).toEqual(['done', 'done']);
    await expectSettled(tenant);
  });

  it('money is free again before the old refund went on: that one first, then the new', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    const { db } = tenant;
    await expect(refund(db, rig.deps(crashAt('refund_booked')))).rejects.toThrow(Crash);
    await spend(db, 0);
    expect(await refund(db)).toMatchObject({ refundMinor: 40_000 });
    expect((await refundRows(db)).map((row) => [row.mediaMinor, row.state])).toEqual([
      [60_000, 'done'],
      [40_000, 'done'],
    ]);
    await expectSettled(tenant);
  });

  it('before the rows are written: nothing happened', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const stripe = withCall(rig.stripe, 'creditNotes.preview', () =>
      Promise.reject(new Crash('refund_booked')),
    );
    await expect(refund(tenant.db, { ...rig.deps(), stripe })).rejects.toThrow(Crash);
    expect(await refundRows(tenant.db)).toEqual([]);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect((await fundingOf(tenant.db)).refundAfter).not.toBeNull();
    await refund(tenant.db);
    await expectSettled(tenant);
  });
});

describe('refund: waiting', () => {
  it('held by Stripe for weeks, then paid', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer, paid } = tenant;
    const invoiceId = String(paid[0]?.invoiceId);
    await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    expect(await refund(db)).toMatchObject({ refundMinor: MEDIA });
    const [row] = await refundRows(db);
    expect(row).toMatchObject({ state: 'waiting', refundMinor: TOTAL });
    expect(await db.read(openRefunds)).toHaveLength(1);
    expect(await leftOf(db)).toBe(0);

    for (let week = 0; week < 3; week += 1) {
      await rig.advance(7 * DAY);
      await continueRefund(db, String(row?.id), rig.deps());
      expect(await refund(db)).toMatchObject({ refundMinor: 0 });
      expect(await refundRows(db)).toMatchObject([{ state: 'waiting', syncedAt: rig.now() }]);
    }
    await rig.control(`/mock/refunds/${row?.stripeRefundId}/succeed`);
    await syncInvoice(invoiceId, rig.deps());
    expect(await refundRows(db)).toMatchObject([{ state: 'done' }]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    expect(alarms).toEqual([]);
    await expectSettled(tenant);
  });
});

describe('refund: credit balance', () => {
  it('the card gets back at most what it paid, the balance the rest', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: 50_000 });
    await refund(tenant.db);
    expect(await refundRows(tenant.db)).toMatchObject([
      { refundMinor: TOTAL - 50_000, creditMinor: 50_000, state: 'done' },
    ]);
    const customer = (await rig.stripe.customers.retrieve(tenant.customer)) as Stripe.Customer;
    expect(customer.balance).toBe(-50_000);
    await expectSettled(tenant);
  });

  it('in two parts: the card first, the second only as far as the card still has some', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: 50_000, spent: 40_000 });
    await refund(tenant.db);
    // 60,000 of media are 86,250 in all.
    expect(await refundRows(tenant.db)).toMatchObject([{ refundMinor: 86_250, creditMinor: 0 }]);
    await spend(tenant.db, 0);
    await refund(tenant.db);
    expect((await refundRows(tenant.db))[1]).toMatchObject({
      refundMinor: 7_500,
      creditMinor: 50_000,
    });
    await expectSettled(tenant);
  });

  it('paid wholly from credit: all to the balance, no refund', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: TOTAL });
    await refund(tenant.db);
    expect(await refundRows(tenant.db)).toMatchObject([
      { refundMinor: 0, creditMinor: TOTAL, state: 'done', stripeRefundId: null },
    ]);
    expect(moneyBackAt(rig, tenant.customer).refunds).toEqual([]);
    await expectSettled(tenant);
  });
});

describe('refund: after 24 hours', () => {
  it.each([
    ['the credit note was made', 'credit_note'],
    ['it was not made', 'refund_booked'],
  ] as const)('Stripe has forgotten the key and %s: one refund', async (_, point) => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await expect(refund(tenant.db, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
    await rig.advance(25 * HOUR);
    await syncInvoice(String(tenant.paid[0]?.invoiceId), rig.deps());
    expect(await refundRows(tenant.db)).toMatchObject([{ state: 'done' }]);
    expect(moneyBackAt(rig, tenant.customer).refunds).toHaveLength(1);
    await expectSettled(tenant);
  });
});

describe('refund: of a void charge that was paid', () => {
  it('its money goes back as any other', async () => {
    const tenant = await rig.tenant();
    const { db } = tenant;
    await fund(db, { renew: true, agreedBudgetMinor: MEDIA });
    const charge = await claimedCharge(tenant, rig.now());
    const { id } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await rig.control(`/mock/invoices/${id}/pay`);
    expect(await syncInvoice(id, rig.deps())).toMatchObject({ state: 'void', booked: 1 });
    await stop(rig, db);
    expect(await refund(db)).toMatchObject({ refundMinor: MEDIA });
    expect(await refundRows(db)).toMatchObject([{ chargeId: charge.id, state: 'done' }]);
    await expectSettled(tenant);
  });
});

describe('refund: of a charge that two invoices paid', () => {
  /** A second invoice for the charge, made by hand with the same lines, and paid. */
  async function payByAnother(tenantId: string, customer: string, chargeId: string) {
    const { stripe } = rig;
    const { id } = await stripe.invoices.create({
      customer,
      currency: 'eur',
      automatic_tax: { enabled: true },
      metadata: { kind: 'advertising_funds', tenantId, chargeId },
    });
    for (const [part, amount] of [
      ['advertising', MEDIA],
      ['fee', FEE],
    ] as const) {
      await stripe.invoiceItems.create({
        invoice: id,
        customer,
        amount,
        currency: 'eur',
        tax_behavior: 'exclusive',
        metadata: { part },
      });
    }
    await stripe.invoices.finalizeInvoice(id);
    await rig.control(`/mock/invoices/${id}/pay`);
    return id;
  }

  it.each([
    ['at once', 0],
    ['after Stripe forgot the key', 25 * HOUR],
  ])(
    'the other one is paid while an answer is lost, %s: looked for where it was made',
    async (_, later) => {
      const tenant = await rig.tenant();
      const { db, tenantId, customer } = tenant;
      await fund(db, { renew: true, agreedBudgetMinor: MEDIA });
      const charge = await claimedCharge(tenant, rig.now());
      const { id: held } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
      const other = await payByAnother(tenantId, customer, charge.id);
      expect(await syncInvoice(other, rig.deps())).toMatchObject({ booked: 1, state: 'paid' });
      await stop(rig, db);
      await expect(refund(db, rig.deps(crashAt('credit_note')))).rejects.toThrow(Crash);

      // The invoice the charge holds was still open, and is paid now.
      await rig.control(`/mock/invoices/${held}/pay`);
      await rig.advance(later);
      expect(await syncInvoice(held, rig.deps())).toMatchObject({ booked: 1 });
      expect(await refundRows(db)).toMatchObject([{ state: 'done', refundMinor: TOTAL }]);
      expect(moneyBackAt(rig, customer).notes).toMatchObject([{ invoice: other }]);
      expect(await leftOf(db)).toBe(MEDIA);
      expect(alarms).toEqual([]);
    },
  );
});

// ---- Lead finding ----

const FINDER_USED = (n: number, mediaMinor: number) => ({
  sourceKey: `finder:2026-12-10:${n}`,
  kind: 'shared' as const,
  mediaMinor: -mediaMinor,
  feeMinor: 0,
  taxMinor: 0,
  currency: 'EUR',
  accountId: null,
  day: '2026-12-10',
  chargeId: null,
  note: null,
});
/** A port whose `settle` does `work`, given the number of the call; how often it was asked. */
function finder(
  work: (call: number, tx: TenantWriteTx) => Promise<'settled' | 'open'> | 'settled' | 'open',
) {
  const asked = { times: 0 };
  registerBudgetShare({
    view: async () => ({ claimedMinor: 0, openMinor: 0 }),
    settle: async (tx) => {
      asked.times += 1;
      return work(asked.times, tx);
    },
  });
  return asked;
}
/** Every method of Stripe that is called while `work` runs fails the test. */
const noStripe = (): Stripe =>
  new Proxy(rig.stripe, {
    get(client, name) {
      if (name === 'errors') return client.errors;
      throw new Error(`Stripe was called: ${String(name)}`);
    },
  });
/** The dependencies of a tenant with the feature key of lead finding. */
const withFinderKey = (): FundsDeps => ({
  ...rig.deps(),
  platform: Object.assign(Object.create(platformApi()), {
    tenant_runtime: async (id: string) => {
      const runtime = await platformApi().tenant_runtime(id);
      return runtime && { ...runtime, features: [...runtime.features, 'finder.core'] };
    },
  }),
});
const OPEN = { refundMinor: 0, isShareOpen: true };

describe('refund: lead finding settles first', () => {
  it('what it books as it settles is not paid back', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const asked = finder(async (_, tx) => {
      await bookEntry(tx, FINDER_USED(1, 30_000));
      return 'settled';
    });
    expect(await refund(tenant.db)).toEqual({ refundMinor: 70_000, isShareOpen: false });
    expect(asked.times).toBe(2);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectSettled(tenant);
  });

  it('what it books between the two transactions is not paid back either', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    finder(async (call, tx) => {
      if (call > 1) await bookEntry(tx, FINDER_USED(1, 30_000));
      return 'settled';
    });
    expect(await refund(tenant.db)).toEqual({ refundMinor: 70_000, isShareOpen: false });
    expect(await refundRows(tenant.db)).toMatchObject([{ mediaMinor: 70_000, state: 'done' }]);
    await expectSettled(tenant);
  });

  it('open: no row, no call to Stripe, its bookings kept; settled later: paid back', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    let answer: 'open' | 'settled' = 'open';
    finder(async (_, tx) => {
      await bookEntry(tx, FINDER_USED(1, 30_000));
      return answer;
    });
    expect(await refund(tenant.db, { ...rig.deps(), stripe: noStripe() })).toEqual(OPEN);
    expect(await refundRows(tenant.db)).toEqual([]);
    expect(await leftOf(tenant.db)).toBe(70_000);
    // It stays due.
    expect((await fundingOf(tenant.db)).refundAfter).not.toBeNull();
    answer = 'settled';
    expect(await refund(tenant.db)).toEqual({ refundMinor: 70_000, isShareOpen: false });
    await expectSettled(tenant);
  });

  it('open again in the second transaction: nothing is written, its bookings are kept', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    finder(async (call, tx) => {
      if (call === 1) return 'settled';
      await bookEntry(tx, FINDER_USED(1, 30_000));
      return 'open';
    });
    expect(await refund(tenant.db)).toEqual(OPEN);
    expect(await refundRows(tenant.db)).toEqual([]);
    expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
    expect(await leftOf(tenant.db)).toBe(70_000);
  });

  it('a crash between the two: the next call pays back once', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    finder(async (_, tx) => {
      await bookEntry(tx, FINDER_USED(1, 30_000));
      return 'settled';
    });
    const stripe = withCall(rig.stripe, 'creditNotes.preview', () =>
      Promise.reject(new Crash('refund_booked')),
    );
    await expect(refund(tenant.db, { ...rig.deps(), stripe })).rejects.toThrow(Crash);
    expect(await leftOf(tenant.db)).toBe(70_000);
    expect(await refund(tenant.db)).toMatchObject({ refundMinor: 70_000 });
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(1);
    await expectSettled(tenant);
  });

  it('the tenant starts again before the first: nothing, the port is not asked', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const asked = finder(() => 'settled');
    const { db } = tenant;
    // Right after the look without a lock, before the first transaction.
    const read = db.read.bind(db);
    vi.spyOn(db, 'read').mockImplementationOnce(async (work) => {
      const answer = await read(work);
      await fund(db, { renew: true });
      return answer;
    });
    expect(await refund(db)).toEqual({ refundMinor: 0, isShareOpen: false });
    expect(asked.times).toBe(0);
    expect(await refundRows(tenant.db)).toEqual([]);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
  });

  it.each(['stopped', 'deleted'] as const)(
    'the tenant starts again before the second (%s): nothing, the port is not asked again',
    async (cause) => {
      const tenant = await stoppedTenant(rig, [MEDIA]);
      const asked = finder(() => 'settled');
      const stripe = withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
        const note = await call(...args);
        await fund(tenant.db, { renew: true });
        return note;
      });
      expect(await refund(tenant.db, { ...rig.deps(), stripe }, cause)).toEqual({
        refundMinor: 0,
        isShareOpen: false,
      });
      expect(asked.times).toBe(1);
      expect(await refundRows(tenant.db)).toEqual([]);
      expect(await leftOf(tenant.db)).toBe(MEDIA);
    },
  );

  it('only money of staff: 0, the port is not asked, but before a deletion it is', async () => {
    const { db } = await rig.tenant();
    await adjust(db, 5_000);
    await fund(db, { stoppedAt: rig.now() });
    const asked = finder(() => 'open');
    for (const cause of ['stopped', 'asked', 'staff'] as const) {
      expect(await refund(db, rig.deps(), cause)).toEqual({ refundMinor: 0, isShareOpen: false });
    }
    expect(asked.times).toBe(0);
    expect(await refund(db, rig.deps(), 'deleted')).toEqual(OPEN);
    expect(asked.times).toBe(1);
  });

  it('no port but a `shared` row, or no row but the key: open', async () => {
    const used = await stoppedTenant(rig, [MEDIA]);
    await change(used.db, (tx) => bookEntry(tx, FINDER_USED(1, 0)));
    expect(await refund(used.db, { ...rig.deps(), stripe: noStripe() })).toEqual(OPEN);
    const keyed = await stoppedTenant(rig, [MEDIA]);
    expect(await refund(keyed.db, { ...withFinderKey(), stripe: noStripe() })).toEqual(OPEN);
    expect(await refundRows(keyed.db)).toEqual([]);
    expect(await leftOf(keyed.db)).toBe(MEDIA);
  });
});

describe('refund: lead finding stays open', () => {
  const later = (days: number) => rig.setClock(new Date(START.getTime() + days * DAY * 1000));
  const SHARE_OPEN = (tenantId: string) => ({ code: 'share_open', tenantId });
  /** A tenant stopped at `START` whose lead finding used 30,000 and does not settle. */
  async function stuck() {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await fund(tenant.db, { stoppedAt: START });
    finder(async (_, tx) => {
      await bookEntry(tx, FINDER_USED(1, 30_000));
      return 'open';
    });
    return tenant;
  }

  it('one day after the stop a deletion is held, without an alarm', async () => {
    const { db } = await stuck();
    await later(1);
    expect(await refund(db, rig.deps(), 'deleted')).toEqual(OPEN);
    expect(alarms).toEqual([]);
    expect((await ledgerRows(db)).filter(([, key]) => String(key).startsWith('share_'))).toEqual(
      [],
    );
  });

  it('from two days on one alarm, however often and by whomever; paid back at 35 days', async () => {
    const tenant = await stuck();
    const { db, tenantId } = tenant;
    await later(2);
    for (const cause of ['stopped', 'asked', 'staff', 'deleted'] as const) {
      expect(await refund(db, rig.deps(), cause)).toEqual(OPEN);
    }
    expect(alarms).toEqual([SHARE_OPEN(tenantId)]);
    const key = `share_open:${START.toISOString()}`;
    expect(await ledgerRows(db)).toContainEqual(['shared', key, 0, 0, 0, null]);
    expect(await leftOf(db)).toBe(70_000);

    await later(34);
    expect(await refund(db)).toEqual(OPEN);
    expect(await refundRows(db)).toEqual([]);
    await later(35);
    expect(await refund(db)).toEqual({ refundMinor: 70_000, isShareOpen: false });
    expect(alarms).toEqual([SHARE_OPEN(tenantId)]);
    expect(await leftOf(db)).toBe(0);
    await expectSettled(tenant);
  });

  it('two callers at once: one alarm', async () => {
    const { db, tenantId } = await stuck();
    await later(3);
    expect(await Promise.all([refund(db), refund(db, rig.deps(), 'staff')])).toEqual([OPEN, OPEN]);
    expect(alarms).toEqual([SHARE_OPEN(tenantId)]);
  });

  it('first asked at 35 days: paid back, one alarm', async () => {
    const tenant = await stuck();
    await later(35);
    expect(await refund(tenant.db)).toEqual({ refundMinor: 70_000, isShareOpen: false });
    expect(alarms).toEqual([SHARE_OPEN(tenant.tenantId)]);
    await expectSettled(tenant);
  });

  it('stopped again after a new start: an alarm of its own', async () => {
    const { db, tenantId } = await stuck();
    await later(2);
    await refund(db);
    await fund(db, { renew: true, stoppedAt: null });
    await later(10);
    await stop(rig, db);
    await later(11);
    expect(await refund(db)).toEqual(OPEN);
    expect(alarms).toHaveLength(1);
    await later(12);
    await refund(db);
    await refund(db);
    expect(alarms).toEqual([SHARE_OPEN(tenantId), SHARE_OPEN(tenantId)]);
  });
});

describe('refund: no lead finding', () => {
  /** Everything a refund wrote, without ids and times that differ by tenant. */
  async function traces() {
    const tenant = await stoppedTenant(rig, [MEDIA, 40_000], { spent: 30_000 });
    const { db, tenantId } = tenant;
    const audit = () =>
      getTenantDb(tenantId, 'admin').read((tx) =>
        tx.query<{ action: string }>(
          `select a.action from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid order by a.at, a.id`,
          [tenantId],
        ),
      );
    const before = (await audit()).length;
    const events = (await eventsOf(tenantId)).length;
    expect(await refund(db)).toEqual({ refundMinor: 110_000, isShareOpen: false });
    await expectSettled(tenant);
    return {
      ledger: (await ledgerRows(db)).map(([kind, , ...amounts]) => [kind, ...amounts.slice(0, 3)]),
      refunds: (await refundRows(db)).map((row) => [
        row.via,
        row.state,
        row.mediaMinor,
        row.feeMinor,
        row.taxMinor,
        row.refundMinor,
        row.creditMinor,
      ]),
      audit: (await audit()).slice(before).map(({ action }) => action),
      events: (await eventsOf(tenantId)).slice(events),
    };
  }

  it('no port, row or key: no transaction for it; one that settles: the same ledger and refunds', async () => {
    const without = await traces();
    expect(without.audit).toEqual([
      // Both invoices read, the rows written, and each invoice read again after its credit note.
      'advertising.funds.synced',
      'advertising.funds.synced',
      'advertising.funds.refund_booked',
      'advertising.funds.synced',
      'advertising.funds.synced',
    ]);
    expect(without.events).toEqual([
      { topic: 'advertising.funds.lowered', payload: { cause: 'refund' } },
    ]);
    expect(without.ledger).toEqual([
      ['received', MEDIA, FEE, TAX],
      ['received', 40_000, 6_000, 11_500],
      ['spent', -30_000, 0, 0],
      ['refunded', -40_000, -6_000, -11_500],
      ['refunded', -70_000, -10_500, -20_125],
    ]);

    const asked = finder(() => 'settled');
    const settled = await traces();
    expect(asked.times).toBe(2);
    expect(settled.audit).toEqual(['advertising.funds.share_settled', ...without.audit]);
    expect({ ...settled, audit: [] }).toEqual({ ...without, audit: [] });
  });
});

describe('refund: restored credit is no refund', () => {
  it('a credit note that gave customer credit back is left alone', async () => {
    const tenant = await stoppedTenant(rig, [40_000]);
    const { db, customer } = tenant;
    // 10.00 with 9.70 of credit: Stripe marks it paid without money, and the credit goes back.
    await fund(db, { renew: true });
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: -970,
      currency: 'eur',
    });
    const lost = await payCharge(rig, tenant, 700, { feeBp: 1_429, purpose: 'raise' });
    expect(moneyBackAt(rig, customer).notes).toMatchObject([
      { metadata: { restores: lost.chargeId } },
    ]);
    await stop(rig, db);
    expect(await refundableMinor(db)).toBe(40_000);
    expect(await refund(db)).toMatchObject({ refundMinor: 40_000 });
    const before = await ledgerRows(db);
    expect(await syncInvoice(lost.invoiceId, rig.deps())).toMatchObject({ booked: 0 });
    expect(await ledgerRows(db)).toEqual(before);
    expect(await refundRows(db)).toMatchObject([{ chargeId: tenant.paid[0]?.chargeId }]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(2);
    // The sync tells staff of the invoice without money, as before; nothing of a refund.
    expect(new Set(alarms.map(({ code }) => code))).toEqual(new Set(['paid_without_money']));
  });
});
