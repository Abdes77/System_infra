/** Money counts when it is paid (Q41.512, contract section 7), and the end of collection. */

import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FundsAlarm,
  fundsAlarm,
  setFundsAlarm,
} from '../../../src/advertising/funds/alarm.ts';
import { type FundingRow, ledgerOf, readFunding } from '../../../src/advertising/funds/book.ts';
import {
  type ChargeRow,
  chargeOf,
  insertCharge,
  type NewCharge,
  saveCharge,
} from '../../../src/advertising/funds/charges.ts';
import { ensureInvoice, markVoid, settleVoid } from '../../../src/advertising/funds/invoice.ts';
import { windDown } from '../../../src/advertising/funds/stop.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  aroundList,
  Crash,
  change,
  chargesOf,
  claim,
  claimedCharge,
  crashAt,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  fund,
  fundsRig,
  ledgerRows,
  START,
  setCustomer,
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
beforeAll(async () => {
  rig = await fundsRig();
});
beforeEach(() => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
});
afterEach(() => rig.setClock(START));
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

/** 1,000.00 with a fee of 15%, and the stand-in's tax of 25% on both. */
const MEDIA = 100_000;
const FEE = 15_000;
const TAX = 28_750;
const TOTAL = MEDIA + FEE + TAX;
const IN_30_DAYS = new Date('2027-01-09T12:00:00Z');
const RENEWING = { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA };

type Db = FundsTenant['db'];
const rowOf = (db: Db, id: string) => db.read((tx) => chargeOf(tx, id));
const fundingOf = async (db: Db) => (await db.read((tx) => readFunding(tx))) as FundingRow;
const leftOf = async (db: Db) => (await db.read((tx) => ledgerOf(tx))).leftMinor;
const sync = (id: string, deps = rig.deps()) => syncInvoice(id, deps);
const payOnPage = (id: string) => rig.control(`/mock/invoices/${id}/pay`);

/** The invoice of a charge, open at Stripe. */
async function opened(db: Db, charge: ChargeRow): Promise<string> {
  const claimed = await claim(db, charge.id, rig.now());
  return ((await ensureInvoice(db, claimed, rig.deps())) as Stripe.Invoice).id;
}
/** A tenant that agreed to 1,000.00 a month, with an open invoice for its first charge. */
async function invoiced(more: Partial<NewCharge> = {}, balance = 0) {
  const tenant = await rig.tenant();
  const { db, tenantId, customer } = tenant;
  await fund(db, RENEWING);
  if (balance !== 0) {
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: balance,
      currency: 'eur',
    });
  }
  const charge = await claimedCharge(tenant, rig.now(), more);
  const { id } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
  return { tenant, tenantId, db, charge, id };
}

/** An invoice somebody made at Stripe by hand, finalised and paid. */
async function handmade(
  customer: string,
  metadata: Stripe.MetadataParam,
  { lines = [MEDIA, FEE], currency = 'eur' }: { lines?: number[]; currency?: string } = {},
): Promise<string> {
  const { stripe } = rig;
  const { id } = await stripe.invoices.create({
    customer,
    currency,
    automatic_tax: { enabled: true },
    metadata,
  });
  for (const [i, amount] of lines.entries()) {
    const part = ['advertising', 'fee'][i] ?? 'more';
    await stripe.invoiceItems.create({
      invoice: id,
      customer,
      amount,
      currency,
      tax_behavior: 'exclusive',
      metadata: { part },
    });
  }
  await stripe.invoices.finalizeInvoice(id);
  await payOnPage(id);
  return id;
}
/** The invoice inside the stand-in, to give it values its routes never make. */
const atStripe = (id: string) => rig.mock.state.invoices.get(id) as object;
/** The payment of an invoice inside the stand-in. */
const paymentAt = (id: string) =>
  ([...rig.mock.state.invoicePayments.values()] as { invoice: string }[]).find(
    ({ invoice }) => invoice === id,
  ) as object;
const named = (tenantId: string, chargeId: string) => ({
  kind: 'advertising_funds',
  tenantId,
  chargeId,
});

describe('sync: a paid invoice', () => {
  it('the ledger, the charge, the budget in force and the event', async () => {
    const { tenantId, db, charge, id } = await invoiced();
    await payOnPage(id);
    expect(await sync(id)).toEqual({ tenantId, chargeId: charge.id, booked: 1, state: 'paid' });
    expect(await ledgerRows(db)).toEqual([['received', `paid:${id}`, MEDIA, FEE, TAX, charge.id]]);
    expect(await rowOf(db, charge.id)).toMatchObject({
      state: 'paid',
      taxMinor: TAX,
      nextAt: null,
      leaseUntil: null,
      syncedAt: START,
    });
    expect(await fundingOf(db)).toMatchObject({
      budgetMinor: MEDIA,
      currency: 'EUR',
      renew: true,
      refundAfter: null,
    });
    expect(await eventsOf(tenantId)).toEqual([
      { topic: 'advertising.funds.received', payload: { chargeId: charge.id, purpose: 'first' } },
    ]);
    expect(alarms).toEqual([]);
  });

  it('found by the charge it names when no id was stored, which is stored then', async () => {
    const tenant = await rig.tenant();
    const { db, tenantId, customer } = tenant;
    await fund(db, RENEWING);
    const charge = await claimedCharge(tenant, rig.now());
    const dying = ensureInvoice(db, charge, rig.deps(crashAt('draft')));
    await expect(dying).rejects.toThrow(Crash);
    const id = await handmade(customer, named(tenantId, charge.id));
    expect(await sync(id)).toMatchObject({ booked: 1, state: 'paid' });
    expect(await rowOf(db, charge.id)).toMatchObject({ stripeInvoiceId: id });
  });

  it('a renewal for a month ahead counts from that month', async () => {
    const { db, id } = await invoiced({
      purpose: 'renewal',
      month: '2027-01',
      throughMonth: '2027-01',
    });
    await payOnPage(id);
    await sync(id);
    expect(await fundingOf(db)).toMatchObject({
      budgetMinor: null,
      nextBudgetMinor: MEDIA,
      nextFrom: '2027-01',
    });
  });

  it('of a closed tenant, booked like any other', async () => {
    const { tenantId, db, id } = await invoiced();
    await payOnPage(id);
    await closeTenant(tenantId);
    expect(await sync(id)).toMatchObject({ booked: 1, state: 'paid' });
    expect(await leftOf(db)).toBe(MEDIA);
  });

  it('one voided at Stripe makes the row void; one that is gone changes nothing', async () => {
    const { tenantId, db, charge, id } = await invoiced();
    await rig.stripe.invoices.voidInvoice(id);
    expect(await sync(id)).toEqual({ tenantId, chargeId: charge.id, booked: 0, state: 'void' });
    expect(await rowOf(db, charge.id)).toMatchObject({ nextAt: null, syncedAt: START });
    expect((await fundingOf(db)).renew).toBe(true);
    expect(await sync('in_gone')).toEqual({
      tenantId: null,
      chargeId: null,
      booked: 0,
      state: null,
    });
    expect(await ledgerRows(db)).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it('a draft deleted while it is read is gone: nothing changes and nothing fails', async () => {
    const { tenant, db, charge } = await invoiced();
    const draft = await rig.stripe.invoices.create({
      customer: tenant.customer,
      currency: 'eur',
      metadata: { kind: 'advertising_funds', tenantId: tenant.tenantId, chargeId: charge.id },
    });
    const before = await rowOf(db, charge.id);
    const stripe = aroundList(rig.stripe, 'invoicePayments.list', {
      before: () => rig.stripe.invoices.del(draft.id),
    });
    expect(await sync(draft.id, { ...rig.deps(), stripe })).toEqual({
      tenantId: null,
      chargeId: null,
      booked: 0,
      state: null,
    });
    expect(await rowOf(db, charge.id)).toEqual(before);
    expect(alarms).toEqual([]);
  });

  it('an invoice that is no draft is never taken for gone: the sync fails', async () => {
    const { db, charge, id } = await invoiced();
    await payOnPage(id);
    const before = await rowOf(db, charge.id);
    const stripe = aroundList(rig.stripe, 'invoicePayments.list', {
      before: () => rig.stripe.invoicePayments.list({ invoice: 'in_gone' }),
    });
    await expect(sync(id, { ...rig.deps(), stripe })).rejects.toMatchObject({
      code: 'resource_missing',
    });
    expect(await rowOf(db, charge.id)).toEqual(before);
    expect(await sync(id)).toMatchObject({ booked: 1, state: 'paid' });
  });

  it('another invoice that names the charge, voided at Stripe, does not end the charge', async () => {
    const { tenant, db, charge } = await invoiced();
    const other = await rig.stripe.invoices.create({
      customer: tenant.customer,
      currency: 'eur',
      metadata: named(tenant.tenantId, charge.id),
    });
    await rig.stripe.invoiceItems.create({ invoice: other.id, amount: 1_000 });
    await rig.stripe.invoices.finalizeInvoice(other.id);
    await rig.stripe.invoices.voidInvoice(other.id);
    expect(await sync(other.id)).toMatchObject({ booked: 0, state: 'open' });
    expect((await rowOf(db, charge.id)).state).toBe('open');
  });
});

describe('sync: repeated and at once', () => {
  it('again, and late: only the time of the sync changes', async () => {
    const { tenantId, db, charge, id } = await invoiced();
    await payOnPage(id);
    await sync(id);
    // Lowered since: a repeat must not raise it again.
    await fund(db, { budgetMinor: 80_000 });
    const before = [await ledgerRows(db), await fundingOf(db), await eventsOf(tenantId)];
    await rig.advance(40 * 86_400);
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'paid' });
    expect([await ledgerRows(db), await fundingOf(db), await eventsOf(tenantId)]).toEqual(before);
    expect((await rowOf(db, charge.id)).syncedAt).toEqual(rig.now());
    expect(alarms).toEqual([]);
  });

  it('from several processes at once: booked by one', async () => {
    const { tenantId, db, id } = await invoiced();
    await payOnPage(id);
    const results = await Promise.all([1, 2, 3, 4].map(() => sync(id)));
    expect(results.map(({ booked }) => booked).sort()).toEqual([0, 0, 0, 1]);
    expect(results.every(({ state }) => state === 'paid')).toBe(true);
    expect(await ledgerRows(db)).toHaveLength(1);
    expect(await eventsOf(tenantId)).toHaveLength(1);
  });

  it('one that read the invoice before it was paid comes last: no change, no alarm', async () => {
    const { db, id } = await invoiced();
    const stripe = withCall(rig.stripe, 'invoices.retrieve', async (call, args) => {
      const old = await call(...args);
      await payOnPage(id);
      await sync(id);
      return old;
    });
    expect(await sync(id, { ...rig.deps(), stripe })).toMatchObject({ booked: 0, state: 'paid' });
    expect(await ledgerRows(db)).toHaveLength(1);
    expect(alarms).toEqual([]);
  });

  it('a booked invoice whose metadata is turned to another charge pays nothing more', async () => {
    const { tenant, db, charge, id } = await invoiced();
    await payOnPage(id);
    await sync(id);
    const second = await claimedCharge(tenant, rig.now(), { purpose: 'raise' });
    await rig.stripe.invoices.update(id, { metadata: { chargeId: second.id } });
    expect(await sync(id)).toMatchObject({ chargeId: charge.id, booked: 0 });
    expect((await rowOf(db, second.id)).state).toBe('draft');
  });
});

describe('sync: refused', () => {
  /** Nothing booked, one alarm with ids only. */
  async function expectRefused(db: Db, alarm: FundsAlarm) {
    expect(await ledgerRows(db)).toEqual([]);
    expect(await eventsOf(db.tenantId)).toEqual([]);
    expect(alarms).toEqual([alarm]);
  }
  const mismatch = (tenantId: string | null, invoiceId: string, chargeId?: string) => ({
    code: 'invoice_mismatch' as const,
    tenantId,
    invoiceId,
    ...(chargeId && { chargeId }),
  });

  it.each([
    ['names another tenant', () => ({ tenantId: newId() })],
    ['names no tenant', () => ({ tenantId: '' })],
    ['is of another kind', () => ({ kind: 'subscription' })],
  ])('the metadata %s', async (_, metadata) => {
    const { tenantId, db, charge, id } = await invoiced();
    await payOnPage(id);
    await rig.stripe.invoices.update(id, { metadata: metadata() });
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'open' });
    await expectRefused(db, mismatch(tenantId, id, charge.id));
  });

  it.each(['its own', "the charge's"])(
    'an invoice of another tenant with this charge, naming %s tenant',
    async (whose) => {
      const { tenantId, db, charge } = await invoiced();
      const other = await rig.tenant();
      const metadata = named(whose === 'its own' ? other.tenantId : tenantId, charge.id);
      const id = await handmade(other.customer, metadata);
      expect(await sync(id)).toMatchObject({ tenantId: other.tenantId, chargeId: null });
      await expectRefused(db, mismatch(other.tenantId, id));
      expect(await ledgerRows(other.db)).toEqual([]);
      expect((await rowOf(db, charge.id)).state).toBe('open');
    },
  );

  it.each([
    ['advertising', { lines: [MEDIA - 1, FEE] }],
    ['fee', { lines: [MEDIA, FEE + 1] }],
    ['split of the same sum', { lines: [MEDIA + 1, FEE - 1] }],
    ['number of lines', { lines: [MEDIA, FEE, 1] }],
    ['currency', { currency: 'usd' }],
  ])('another %s than the row', async (_, more) => {
    const tenant = await rig.tenant();
    const { db, tenantId, customer } = tenant;
    const charge = await claimedCharge(tenant, rig.now());
    const id = await handmade(customer, named(tenantId, charge.id), more);
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'draft' });
    await expectRefused(db, mismatch(tenantId, id, charge.id));
  });

  it('not paid: open, and a void Stripe was not told of stays unsettled', async () => {
    const { tenantId, db, charge, id } = await invoiced();
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'open' });
    expect(await ledgerRows(db)).toEqual([]);
    expect(await eventsOf(tenantId)).toEqual([]);
    expect((await rowOf(db, charge.id)).syncedAt).toEqual(START);
    await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await sync(id);
    // It can still be paid, so the void must not count as settled.
    expect(await rowOf(db, charge.id)).toMatchObject({ state: 'void', nextAt: START });
    expect(await ledgerRows(db)).toEqual([]);
    // The invoice is right and only not paid yet: nobody has to look at it.
    expect(alarms).toEqual([]);
    expect(await settleVoid(db, charge.id, rig.deps())).toBe('void');
  });

  it('given up at Stripe, or a draft with none, one or both lines: nothing, no alarm', async () => {
    const { db, id } = await invoiced();
    Object.assign(atStripe(id), { status: 'uncollectible' });
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'open' });
    expect(await ledgerRows(db)).toEqual([]);

    for (const point of ['stored', 'line_advertising', 'line_fee'] as const) {
      const tenant = await rig.tenant();
      const charge = await claimedCharge(tenant, rig.now());
      const dying = ensureInvoice(tenant.db, charge, rig.deps(crashAt(point)));
      await expect(dying).rejects.toThrow(Crash);
      const { stripeInvoiceId } = await rowOf(tenant.db, charge.id);
      expect(await sync(stripeInvoiceId as string)).toMatchObject({ booked: 0, state: 'draft' });
      expect(await ledgerRows(tenant.db)).toEqual([]);
    }
    expect(alarms).toEqual([]);
  });

  it.each([
    ['names another tenant', { metadata: named(newId(), newId()) }],
    ['is of another kind', { metadata: { kind: 'subscription' } }],
    ['is in another currency', { currency: 'usd' }],
    ['has another total without tax', { total_excluding_tax: MEDIA + FEE - 1 }],
    ['asks for more than the row', null],
  ])('not paid, and wrong: an invoice that %s raises the alarm', async (_, wrong) => {
    const { tenantId, db, charge, id } = await invoiced();
    if (wrong) Object.assign(atStripe(id), wrong);
    else await change(db, (tx) => saveCharge(tx, charge.id, { mediaMinor: MEDIA - 1 }));
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'open' });
    await expectRefused(db, mismatch(tenantId, id, charge.id));
  });

  it('a total without tax that is not the sum of the lines, or is missing', async () => {
    for (const total_excluding_tax of [MEDIA + FEE - 1, null]) {
      const { db, id } = await invoiced();
      await payOnPage(id);
      Object.assign(atStripe(id), { total_excluding_tax });
      expect(await sync(id)).toMatchObject({ booked: 0, state: 'open' });
      expect(await ledgerRows(db)).toEqual([]);
    }
    expect(alarms.map(({ code }) => code)).toEqual(['invoice_mismatch', 'invoice_mismatch']);
  });

  it('a customer two organizations share', async () => {
    const { tenant, db, id } = await invoiced();
    await payOnPage(id);
    const other = await rig.tenant();
    await setCustomer(other.tenantId, tenant.customer);
    expect(await sync(id)).toEqual({ tenantId: null, chargeId: null, booked: 0, state: null });
    await expectRefused(db, mismatch(null, id));
  });

  it('a charge in another currency than the ledger', async () => {
    const { tenant, tenantId, db, id } = await invoiced();
    await payOnPage(id);
    await sync(id);
    const charge = await claimedCharge({ db, currency: 'USD' }, rig.now(), { purpose: 'raise' });
    const other = await handmade(tenant.customer, named(tenantId, charge.id), { currency: 'usd' });
    expect(await sync(other)).toMatchObject({ booked: 0, state: 'draft' });
    expect(alarms).toEqual([mismatch(tenantId, other, charge.id)]);
    expect(await ledgerRows(db)).toHaveLength(1);
  });

  it('a refused invoice of a void charge no longer holds up the tenant', async () => {
    const { tenantId, db, charge, id } = await invoiced();
    await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await payOnPage(id);
    await rig.stripe.invoices.update(id, { metadata: { tenantId: newId() } });
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
    expect((await rowOf(db, charge.id)).nextAt).toBeNull();
    await expectRefused(db, mismatch(tenantId, id, charge.id));
  });

  it('an alarm never throws: without a listener, or with one that fails, it is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const alarm = mismatch(null, 'in_1');
      setFundsAlarm(null);
      await fundsAlarm(alarm);
      setFundsAlarm(() => Promise.reject(new Error('down')));
      await fundsAlarm(alarm);
      expect(log.mock.calls).toEqual([
        ['advertising.funds.alarm', alarm],
        ['advertising.funds.alarm', alarm],
      ]);
    } finally {
      log.mockRestore();
    }
  });
});

describe('sync: which money counts', () => {
  it.each([
    ['a credit balance pays all of it', -(TOTAL + 5_000), 0],
    ['a credit balance pays a part', -43_750, TOTAL - 43_750],
    ['a debt from before is collected with it', 500, TOTAL + 500],
  ])('%s', async (_, balance, charged) => {
    const { db, charge, id } = await invoiced({}, balance);
    const invoice = await rig.stripe.invoices.retrieve(id);
    expect(invoice.amount_due).toBe(charged);
    if (charged > 0) await payOnPage(id);
    expect(await sync(id)).toMatchObject({ booked: 1, state: 'paid' });
    expect(await ledgerRows(db)).toEqual([['received', `paid:${id}`, MEDIA, FEE, TAX, charge.id]]);
    expect(alarms).toEqual([]);
  });

  /** An invoice Stripe marks paid although 0.30 of it was never paid. */
  const tooSmall = (more: Partial<NewCharge> = {}) => invoiced(more, -(TOTAL - 30));
  const ENDED = {
    renew: false,
    budgetMinor: null,
    wantedMinor: null,
    stoppedAt: START,
    refundAfter: IN_30_DAYS,
  };

  it.each(['first', 'renewal'] as const)(
    "under Stripe's minimum: a %s ends, and collection with it",
    async (purpose) => {
      const { tenantId, db, charge, id } = await tooSmall({ purpose });
      expect((await rig.stripe.invoices.retrieve(id)).status).toBe('paid');
      expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
      expect(await rowOf(db, charge.id)).toMatchObject({ state: 'void', nextAt: null });
      expect(await fundingOf(db)).toMatchObject(ENDED);
      expect(await ledgerRows(db)).toEqual([]);
      expect(await eventsOf(tenantId)).toEqual([
        { topic: 'advertising.funds.lowered', payload: { cause: 'ended' } },
      ]);
      expect(alarms).toEqual([
        { code: 'paid_without_money', tenantId, chargeId: charge.id, invoiceId: id },
      ]);
    },
  );

  it('a raise, or a charge that was void before, ends alone', async () => {
    const raise = await tooSmall({ purpose: 'raise' });
    expect(await sync(raise.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await fundingOf(raise.db)).toMatchObject({ renew: true, refundAfter: null });

    const replaced = await tooSmall();
    await change(replaced.db, (tx) => markVoid(tx, replaced.charge.id, rig.now()));
    expect(await sync(replaced.id)).toMatchObject({ booked: 0, state: 'void' });
    expect((await rowOf(replaced.db, replaced.charge.id)).nextAt).toBeNull();
    expect(await fundingOf(replaced.db)).toMatchObject({ renew: true, refundAfter: null });
    expect(alarms.map(({ code }) => code)).toEqual(['paid_without_money', 'paid_without_money']);
  });

  it('marked paid out of band: no money, whatever the invoice says', async () => {
    const { db, id } = await invoiced();
    const invoice = await rig.stripe.invoices.pay(id, { paid_out_of_band: true });
    expect(invoice).toMatchObject({ status: 'paid', amount_paid: TOTAL });
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await fundingOf(db)).toMatchObject(ENDED);
    expect(alarms).toMatchObject([{ code: 'paid_without_money' }]);
  });

  it('a payment record, and a payment of less than the total, are not enough', async () => {
    for (const change of [
      { payment: { type: 'payment_record', payment_record: 'pr_1' } },
      { amount_paid: TOTAL - 1 },
    ]) {
      const { db, id } = await invoiced();
      await payOnPage(id);
      Object.assign(paymentAt(id), change);
      expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
      expect(await ledgerRows(db)).toEqual([]);
    }
    expect(alarms.map(({ code }) => code)).toEqual(['paid_without_money', 'paid_without_money']);
  });

  it('a payment that only covers the total together with a debt from before', async () => {
    const { db, id } = await invoiced({}, 500);
    await payOnPage(id);
    Object.assign(paymentAt(id), { amount_paid: TOTAL });
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await ledgerRows(db)).toEqual([]);
  });

  it.each([
    ['is still there', -TOTAL],
    ['may still be there', null],
  ])('a credit balance that %s afterwards paid nothing', async (_, ending_balance) => {
    const { db, id } = await invoiced({}, -TOTAL);
    Object.assign(atStripe(id), { ending_balance });
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await ledgerRows(db)).toEqual([]);
  });

  it('a second invoice for a charge: its money counts, but without money it ends nothing', async () => {
    const { tenant, tenantId, db, charge } = await invoiced();
    const metadata = named(tenantId, charge.id);
    const empty = await handmade(tenant.customer, metadata);
    Object.assign(paymentAt(empty), { amount_paid: 0 });
    expect(await sync(empty)).toMatchObject({ booked: 0, state: 'open' });
    expect((await fundingOf(db)).renew).toBe(true);
    expect(alarms).toMatchObject([{ code: 'paid_without_money', chargeId: charge.id }]);

    const second = await handmade(tenant.customer, metadata);
    expect(await sync(second)).toMatchObject({ booked: 1, state: 'paid' });
    // Booked for one charge, it cannot be turned to another one.
    const next = await claimedCharge(tenant, rig.now(), { purpose: 'raise' });
    await rig.stripe.invoices.update(second, { metadata: { chargeId: next.id } });
    expect(await sync(second)).toMatchObject({ booked: 0 });
    expect((await rowOf(db, next.id)).state).toBe('draft');
    expect(await ledgerRows(db)).toHaveLength(1);
  });
});

/** Units of 1.00 in a story: budget and media. */
const of = (units: number) => units * 1_000;
type Wanted = Pick<NewCharge, 'purpose'> & { to: number; for: number; month?: string };

/** Makes a charge; an unpaid one it replaces is voided in the same transaction, as `setBudget` does. */
async function ask(tenant: FundsTenant, wanted: Wanted, replaces?: string): Promise<ChargeRow> {
  const { db, currency } = tenant;
  const month = wanted.month ?? '2026-12';
  await fund(db, { renew: true, agreedBudgetMinor: of(wanted.to), wantedMinor: of(wanted.to) });
  return change(
    db,
    async (tx) => {
      if (replaces) await markVoid(tx, replaces, rig.now());
      return insertCharge(
        tx,
        {
          purpose: wanted.purpose,
          month,
          throughMonth: month,
          budgetMinor: of(wanted.to),
          mediaMinor: of(wanted.for),
          feeBp: 1_500,
          currency,
        },
        rig.now(),
      );
    },
    ({ events }) => events,
  ).then(({ charge }) => charge);
}
/** Charge A with an open invoice, replaced by B, and A paid on its page all the same. */
async function replacedAndPaid(before: Partial<FundingRow>, first: Wanted, second?: Wanted) {
  const tenant = await rig.tenant();
  await fund(tenant.db, before);
  const a = await ask(tenant, first);
  const id = await opened(tenant.db, a);
  const b = second && (await ask(tenant, second, a.id));
  if (!b) await change(tenant.db, (tx) => markVoid(tx, a.id, rig.now()));
  await payOnPage(id);
  return { tenant, db: tenant.db, a, b, id };
}
/** The charges as the story tells them, oldest first. */
const storyOf = async (db: Db) =>
  (await chargesOf(db)).map(({ purpose, state, budgetMinor, mediaMinor, nextAt }) => ({
    purpose,
    state,
    to: budgetMinor / 1_000,
    for: mediaMinor / 1_000,
    due: nextAt !== null,
  }));

describe('sync: void and paid', () => {
  const RAISE_A: Wanted = { purpose: 'raise', to: 200, for: 50 };
  const RAISE_B: Wanted = { purpose: 'raise', to: 300, for: 100 };
  const VOID_A = { purpose: 'raise', state: 'void', to: 200, for: 50, due: false };

  it.each([
    ['the webhook before settleVoid', false],
    ['the webhook after settleVoid', true],
  ])('a raise replaced by a higher one: only the rest is due; %s', async (_, isToldFirst) => {
    const { tenant, db, a, b, id } = await replacedAndPaid(
      { budgetMinor: of(100) },
      RAISE_A,
      RAISE_B,
    );
    if (isToldFirst) expect(await settleVoid(db, a.id, rig.deps())).toBe('paid');
    expect(await sync(id)).toMatchObject({ chargeId: a.id, booked: 1, state: 'void' });
    if (!isToldFirst) expect(await settleVoid(db, a.id, rig.deps())).toBe('void');

    const story = [
      VOID_A,
      { purpose: 'raise', state: 'void', to: 300, for: 100, due: false },
      { purpose: 'raise', state: 'draft', to: 300, for: 50, due: true },
    ];
    const events = [
      { topic: 'advertising.funds.received', payload: { chargeId: a.id, purpose: 'raise' } },
    ];
    const check = async () => {
      expect(await storyOf(db)).toEqual(story);
      expect(await fundingOf(db)).toMatchObject({ budgetMinor: of(200), renew: true });
      expect(await leftOf(db)).toBe(of(50));
      expect(await eventsOf(tenant.tenantId)).toEqual(events);
    };
    await check();
    // Again: nothing.
    expect(await sync(id)).toMatchObject({ booked: 0, state: 'void' });
    await check();
    expect(alarms).toEqual([]);

    // The rest is paid: in all what the higher raise alone would have cost.
    const rest = (await chargesOf(db)).find(({ state }) => state === 'draft') as ChargeRow;
    expect(rest.throughMonth).toBe(b?.throughMonth);
    const restId = await opened(db, rest);
    await payOnPage(restId);
    await sync(restId);
    const view = await db.read((tx) => ledgerOf(tx));
    expect(view).toMatchObject({ leftMinor: of(100), feeMinor: of(15), taxMinor: 28_750 });
    expect((await fundingOf(db)).budgetMinor).toBe(of(300));
  });

  it('syncs of the same invoice at once make it cheaper once', async () => {
    const { db, id } = await replacedAndPaid({ budgetMinor: of(100) }, RAISE_A, RAISE_B);
    await Promise.all([sync(id), sync(id), sync(id)]);
    expect((await storyOf(db)).map(({ for: media }) => media)).toEqual([50, 100, 50]);
    expect(await leftOf(db)).toBe(of(50));
  });

  it('the replacement is not above it: nothing is left to pay, and it holds at once', async () => {
    const { tenant, db, a, id } = await replacedAndPaid({ budgetMinor: of(100) }, RAISE_A, {
      purpose: 'raise',
      to: 150,
      for: 25,
    });
    await sync(id);
    const story = await storyOf(db);
    expect(story).toEqual([
      VOID_A,
      { purpose: 'raise', state: 'void', to: 150, for: 25, due: false },
      { purpose: 'raise', state: 'paid', to: 150, for: 0, due: false },
    ]);
    // As far as the tenant has agreed, not to the 200 of the charge that was replaced.
    expect((await fundingOf(db)).budgetMinor).toBe(of(150));
    const free = (await chargesOf(db))[2] as ChargeRow;
    expect(await eventsOf(tenant.tenantId)).toEqual([
      { topic: 'advertising.funds.received', payload: { chargeId: a.id, purpose: 'raise' } },
      { topic: 'advertising.funds.received', payload: { chargeId: free.id, purpose: 'raise' } },
    ]);
  });

  it('a first replaced by a first', async () => {
    const { db, id } = await replacedAndPaid(
      {},
      { purpose: 'first', to: 100, for: 70 },
      { purpose: 'first', to: 200, for: 140 },
    );
    await sync(id);
    expect(await storyOf(db)).toEqual([
      { purpose: 'first', state: 'void', to: 100, for: 70, due: false },
      { purpose: 'first', state: 'void', to: 200, for: 140, due: false },
      { purpose: 'raise', state: 'draft', to: 200, for: 70, due: true },
    ]);
    expect((await fundingOf(db)).budgetMinor).toBe(of(100));
  });

  it('an unpaid renewal is voided and not made here', async () => {
    const { db, id } = await replacedAndPaid({ budgetMinor: of(100) }, RAISE_A, {
      purpose: 'renewal',
      to: 200,
      for: 200,
      month: '2027-01',
    });
    await sync(id);
    expect(await storyOf(db)).toEqual([
      VOID_A,
      { purpose: 'renewal', state: 'void', to: 200, for: 200, due: false },
    ]);
    expect((await fundingOf(db)).budgetMinor).toBe(of(200));
  });

  it('two renewals of one month: the money is carried over, no budget changes', async () => {
    const january = { purpose: 'renewal', month: '2027-01' } as const;
    const { db, id } = await replacedAndPaid(
      { budgetMinor: of(100) },
      { ...january, to: 100, for: 100 },
      { ...january, to: 300, for: 300 },
    );
    await sync(id);
    expect((await storyOf(db)).map(({ state }) => state)).toEqual(['void', 'void']);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: of(100), nextBudgetMinor: null });
    expect(await leftOf(db)).toBe(of(100));
  });

  it('a paid renewal leaves an unpaid raise as it is', async () => {
    const { db, id } = await replacedAndPaid(
      { budgetMinor: of(100) },
      { purpose: 'renewal', to: 100, for: 100, month: '2027-01' },
      RAISE_B,
    );
    await sync(id);
    expect((await storyOf(db))[1]).toMatchObject({ state: 'draft', to: 300, for: 100 });
    expect((await fundingOf(db)).budgetMinor).toBe(of(100));
  });

  it('lowered since: the budget stays low and the money is carried over', async () => {
    const { db, id } = await replacedAndPaid({ budgetMinor: of(100) }, RAISE_A);
    await fund(db, { budgetMinor: of(80), wantedMinor: of(80), agreedBudgetMinor: of(80) });
    await sync(id);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: of(80), renew: true });
    expect(await storyOf(db)).toEqual([VOID_A]);
    expect(await leftOf(db)).toBe(of(50));
  });

  it.each([
    ['higher one stays', 300, { nextBudgetMinor: of(300), nextFrom: '2027-01' }],
    ['lower one goes', 150, { nextBudgetMinor: null, nextFrom: null }],
  ])('the budget paid for next month: a %s', async (_, next, expected) => {
    const { db, id } = await replacedAndPaid({ budgetMinor: of(100) }, RAISE_A);
    await fund(db, { nextBudgetMinor: of(next), nextFrom: '2027-01' });
    await sync(id);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: of(200), ...expected });
  });

  it('after a stop: booked, no budget, the rest due back 30 days from now', async () => {
    const { tenant, db, a, id } = await replacedAndPaid({ budgetMinor: of(100) }, RAISE_A);
    await change(db, (tx) => windDown(tx, rig.now(), 7));
    await rig.advance(86_400);
    await sync(id);
    expect(await storyOf(db)).toEqual([VOID_A]);
    expect(await fundingOf(db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      stoppedAt: START,
      refundAfter: new Date(IN_30_DAYS.getTime() + 86_400_000),
    });
    expect(await leftOf(db)).toBe(of(50));
    expect(await eventsOf(tenant.tenantId)).toEqual([
      { topic: 'advertising.funds.received', payload: { chargeId: a.id, purpose: 'raise' } },
    ]);
  });
});

describe('sync: after a stop', () => {
  it('a void charge that is paid then makes no new charge', async () => {
    const { db, id } = await replacedAndPaid(
      { budgetMinor: of(100) },
      { purpose: 'raise', to: 200, for: 50 },
      { purpose: 'raise', to: 210, for: 50 },
    );
    await fund(db, { renew: false, budgetMinor: null, stoppedAt: START });
    await sync(id);
    expect(await storyOf(db)).toHaveLength(2);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: null, refundAfter: IN_30_DAYS });
  });

  it('a charge that was not void is paid, and still no budget is in force', async () => {
    const { db, charge, id } = await invoiced();
    await payOnPage(id);
    await fund(db, { renew: false, stoppedAt: START });
    expect(await sync(id)).toMatchObject({ booked: 1, state: 'paid' });
    expect(await rowOf(db, charge.id)).toMatchObject({ state: 'paid', taxMinor: TAX });
    expect(await fundingOf(db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      nextBudgetMinor: null,
      refundAfter: IN_30_DAYS,
    });
  });

  it('windDown ends everything at once; a second one only moves the refund forward', async () => {
    const { db, charge } = await invoiced();
    await fund(db, { budgetMinor: MEDIA, nextBudgetMinor: MEDIA, nextFrom: '2027-01' });
    await change(db, (tx) => saveCharge(tx, charge.id, { state: 'failed' }));
    const events = await change(db, (tx) => windDown(tx, rig.now(), 30));
    expect(events).toEqual([{ topic: 'advertising.funds.lowered', payload: { cause: 'ended' } }]);
    const ended = {
      renew: false,
      budgetMinor: null,
      wantedMinor: null,
      nextBudgetMinor: null,
      nextFrom: null,
      stoppedAt: START,
      agreedBudgetMinor: MEDIA,
    };
    expect(await fundingOf(db)).toMatchObject({ ...ended, refundAfter: IN_30_DAYS });
    // Stripe still has to be told.
    expect(await rowOf(db, charge.id)).toMatchObject({ state: 'void', nextAt: START });

    await rig.advance(86_400);
    const inAWeek = new Date('2026-12-18T12:00:00Z');
    for (const days of [7, 30] as const) {
      await change(db, (tx) => windDown(tx, rig.now(), days));
      expect(await fundingOf(db)).toMatchObject({ ...ended, refundAfter: inAWeek });
    }
  });
});
