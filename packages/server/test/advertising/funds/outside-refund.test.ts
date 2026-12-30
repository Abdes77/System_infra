/**
 * Refunds and credit notes made in Stripe's dashboard (Q41.521, contract section 12). 1,000.00 costs
 * 1,437.50: a fee of 15%, and the stand-in's tax of 25% on both; so a loss is divided
 * 100 : 15 : 28.75. Every event reaches the webhook of the whole app before the call that made it
 * answers, unless a case holds or drops them.
 */

import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { ledgerOf } from '../../../src/advertising/funds/book.ts';
import { chargeOf, insertCharge } from '../../../src/advertising/funds/charges.ts';
import { fundsActor } from '../../../src/advertising/funds/deps.ts';
import { lossesOf } from '../../../src/advertising/funds/dispute.ts';
import { ensureInvoice, markVoid } from '../../../src/advertising/funds/invoice.ts';
import { CLOSEOUT_JOB, runCloseout } from '../../../src/advertising/funds/job.ts';
import { beginRefunds, continueRefund } from '../../../src/advertising/funds/refund.ts';
import type { RefundRow } from '../../../src/advertising/funds/refund-rows.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { testModeKey } from '../../live/ads-funds.guard.ts';
import {
  aroundList,
  Crash,
  change,
  claimedCharge,
  crashAt,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fund,
  fundingOf,
  fundsRig,
  jobContext,
  ledgerRows,
  leftMoments,
  leftOf,
  moneyBackAt,
  payCharge,
  refundRows,
  START,
  spend,
  stoppedTenant,
  switchOff,
  wentBack,
  whileAt,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
const alarms: FundsAlarm[] = [];
beforeAll(async () => {
  rig = await fundsRig({ webhooks: true });
});
beforeEach(() => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
});
afterEach(async () => {
  await mode('drop');
  await rig.control('/mock/events/release');
  await mode('deliver');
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
const DAY = 86_400;

const mode = (to: 'deliver' | 'hold' | 'drop') => rig.control('/mock/events', { mode: to });
/** A person refunds the payment of the invoice in the dashboard; without an amount all that is left. */
const refundThere = (invoiceId: string, amount?: number) =>
  rig.control<Stripe.Refund>(`/mock/invoices/${invoiceId}/refund`, { ...(amount && { amount }) });
const creditThere = (invoiceId: string, body: object = {}) =>
  rig.control<Stripe.CreditNote>(`/mock/invoices/${invoiceId}/credit-note`, body);
const failThere = (refundId: string) => rig.control(`/mock/refunds/${refundId}/fail`);
const sync = (invoiceId: string, stripe = rig.stripe) =>
  syncInvoice(invoiceId, { ...rig.deps(), stripe });
const inDays = (days: number) => new Date(rig.now().getTime() + days * DAY * 1_000);
const invoiceOf = ({ paid }: Awaited<ReturnType<typeof stoppedTenant>>) =>
  String(paid[0]?.invoiceId);
const giveBack = (db: FundsTenant['db'], deps = rig.deps()) =>
  beginRefunds(db, fundsActor(), 'stopped', deps);
const refundRow = async (db: FundsTenant['db']) => (await refundRows(db))[0] as RefundRow;

/** A tenant in collection with one paid invoice. */
async function collecting() {
  const tenant = await rig.tenant();
  await fund(tenant.db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
  return { ...tenant, ...(await payCharge(rig, tenant, MEDIA)) };
}
/** The rows of what went back: key, media, fee, tax. */
const refundedOf = async ({ db }: Pick<FundsTenant, 'db'>) =>
  (await ledgerRows(db)).filter(([kind]) => kind === 'refunded').map((row) => row.slice(1, 5));
const absorbedOf = async ({ db }: Pick<FundsTenant, 'db'>) =>
  (await db.read(ledgerOf)).absorbedMinor;
/** By our ledger the same went back as by the stand-in's own. */
async function expectAgreed(tenant: FundsTenant): Promise<void> {
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
}
/** Told again, at once and a day later: nothing changes. */
async function expectSettled(tenant: FundsTenant, invoiceId: string): Promise<void> {
  const before = [await ledgerRows(tenant.db), alarms.length];
  await Promise.all([sync(invoiceId), sync(invoiceId)]);
  await rig.advance(25 * 3_600);
  await finishCharges(tenant.db, rig.deps());
  expect([await ledgerRows(tenant.db), alarms.length]).toEqual(before);
}

describe('outside refund', () => {
  it('of a part: off the ledger in proportion, the watchdog is told, collection goes on', async () => {
    const tenant = await collecting();
    const { id } = await refundThere(tenant.invoiceId, 57_500);
    expect(await refundedOf(tenant)).toEqual([[`refund:${id}:1`, -40_000, -6_000, -11_500]]);
    expect(await leftOf(tenant.db)).toBe(60_000);
    expect((await eventsOf(tenant.tenantId)).at(-1)).toEqual({
      topic: 'advertising.funds.lowered',
      payload: { cause: 'refund' },
    });
    expect((await fundingOf(tenant.db)).renew).toBe(true);
    expect(alarms).toEqual([]);
    await expectAgreed(tenant);
    await expectSettled(tenant, tenant.invoiceId);
  });

  it('of parts, one after the other, until nothing is left', async () => {
    const tenant = await collecting();
    for (const amount of [1_000, 33_333, undefined]) await refundThere(tenant.invoiceId, amount);
    const { leftMinor, feeMinor, taxMinor } = await tenant.db.read(ledgerOf);
    expect([leftMinor, feeMinor, taxMinor]).toEqual([0, 0, 0]);
    await expectAgreed(tenant);
  });

  it('that fails later comes back, and is due back when the tenant has stopped', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await fund(tenant.db, { refundAfter: null });
    const { id } = await refundThere(invoiceOf(tenant), 57_500);
    expect((await fundingOf(tenant.db)).refundAfter).toBeNull();
    await failThere(id);
    expect(await refundedOf(tenant)).toEqual([
      [`refund:${id}:1`, -40_000, -6_000, -11_500],
      [`refund_failed:${id}:2`, 40_000, 6_000, 11_500],
    ]);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect((await fundingOf(tenant.db)).refundAfter).toEqual(inDays(30));
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('by a credit note: its part to the balance by the note, its part to the card by the refund', async () => {
    // 500.00 of credit had paid a part: the card paid 937.50.
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: 50_000 });
    await fund(tenant.db, { renew: true });
    const note = await creditThere(invoiceOf(tenant));
    const refund = String(note.refunds[0]?.refund);
    const rows = await refundedOf(tenant);
    expect(rows.map(([key]) => key).sort()).toEqual([`credit:${note.id}:1`, `refund:${refund}:1`]);
    const sumOf = (key: string) =>
      rows
        .filter(([other]) => other === key)
        .flatMap((row) => row.slice(1))
        .reduce<number>((sum, one) => sum - Number(one), 0);
    expect(sumOf(`credit:${note.id}:1`)).toBe(50_000);
    expect(sumOf(`refund:${refund}:1`)).toBe(TOTAL - 50_000);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('that a credit note only links is one loss, not two', () => {
    const refund = { id: 're_1', created: 1, amount: 700, status: 'succeeded', metadata: {} };
    const note = {
      id: 'cn_1',
      created: 2,
      post_payment_amount: 1_000,
      out_of_band_amount: null,
      customer_balance_transaction: 'cbtxn_1',
      refunds: [{ amount_refunded: 700, refund: 're_1', type: 'refund' }],
      metadata: {},
    };
    const facts = { refunds: [refund], notes: [note], disputes: [] } as never;
    expect(lossesOf(facts, [])).toEqual([
      { id: 're_1', type: 'refund', targetMinor: 700 },
      { id: 'cn_1', type: 'credit', targetMinor: 300 },
    ]);
  });

  it.each([100, 1_001, 33_333])(
    'of %i: what is left still goes back by our credit note',
    async (n) => {
      const tenant = await stoppedTenant(rig, [MEDIA]);
      await refundThere(invoiceOf(tenant), n);
      const left = await leftOf(tenant.db);
      expect(await giveBack(tenant.db)).toMatchObject({ refundMinor: left });
      expect(await refundRow(tenant.db)).toMatchObject({ via: 'credit_note', state: 'done' });
      expect(alarms).toEqual([]);
      const view = await tenant.db.read(ledgerOf);
      expect(view).toMatchObject({ leftMinor: 0, feeMinor: 0 });
      // Media and fee of the loss were rounded up, so the tax can keep up to two cents that Stripe
      // has not in its credit note. At 25% on the sum it is never the other way round; at another
      // rate, or with the tax rounded by line, it can be, by one cent: that refund is refused.
      expect(view.taxMinor).toBeGreaterThanOrEqual(0);
      expect(view.taxMinor).toBeLessThanOrEqual(2);
      await expectAgreed(tenant);
    },
  );

  it('of an invoice whose money never counted books nothing', async () => {
    const tenant = await collecting();
    // A second invoice for the same charge, over another amount than the charge.
    const { id } = await rig.stripe.invoices.create({
      customer: tenant.customer,
      currency: 'eur',
      auto_advance: false,
      automatic_tax: { enabled: true },
      metadata: { kind: 'advertising_funds', tenantId: tenant.tenantId, chargeId: tenant.chargeId },
    });
    await rig.stripe.invoiceItems.create({
      customer: tenant.customer,
      invoice: id,
      amount: 5_000,
      currency: 'eur',
      tax_behavior: 'exclusive',
      metadata: { part: 'advertising' },
    });
    await rig.stripe.invoices.finalizeInvoice(String(id));
    await rig.control(`/mock/invoices/${id}/pay`);
    expect(alarms.at(-1)).toMatchObject({ code: 'invoice_mismatch', invoiceId: id });
    await refundThere(String(id));
    expect(await ledgerRows(tenant.db)).toHaveLength(1);
  });
});

describe('outside refund: our own is not counted twice', () => {
  it('ours are known by the id of a row, and the refund of our note by that note', () => {
    const refund = (id: string, metadata: object) =>
      ({ id, created: 1, amount: 700, status: 'succeeded', metadata }) as Stripe.Refund;
    const note = {
      id: 'cn_1',
      created: 1,
      post_payment_amount: 1_000,
      customer_balance_transaction: 'cbtxn_1',
      refunds: [{ amount_refunded: 700, refund: 're_1' }],
      metadata: { refundId: 'row_1' },
    } as unknown as Stripe.CreditNote;
    const refunds = [refund('re_1', {}), refund('re_2', { refundId: 'row_2' })];
    const facts = { notes: [note], refunds, disputes: [] };
    const row = (id: string) => ({ id, stripeCreditNoteId: null, stripeRefundId: null });
    expect(lossesOf(facts, [row('row_1'), row('row_2')])).toEqual([]);
    // An id that is none of our rows was written by somebody else.
    expect(lossesOf(facts, [row('row_1')]).map(({ id }) => id)).toEqual(['re_2']);
  });

  /** What our own refund of all leaves in the ledger, by a credit note or by `refunds.create`. */
  async function expectOwn(tenant: Awaited<ReturnType<typeof stoppedTenant>>): Promise<void> {
    const rows = await refundRows(tenant.db);
    const keys = (await refundedOf(tenant)).map(([key]) => key);
    expect(keys).toEqual(
      rows.flatMap(({ id, state }) =>
        state === 'failed' ? [`refund:${id}`, `refund_failed:${id}`] : [`refund:${id}`],
      ),
    );
    expect(rows.at(-1)?.state).toBe('done');
    expect(await leftOf(tenant.db)).toBe(0);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  }

  it.each(['made', 'reversed'] as const)('a credit note, its events %s', async (order) => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    await mode('hold');
    await giveBack(tenant.db);
    await rig.control('/mock/events/release', { order });
    await expectOwn(tenant);
  });

  it.each(['made', 'reversed'] as const)(
    'a failed one sent again, its events %s',
    async (order) => {
      const tenant = await stoppedTenant(rig, [MEDIA]);
      await giveBack(tenant.db);
      await mode('hold');
      await failThere(String((await refundRow(tenant.db)).stripeRefundId));
      await sync(invoiceOf(tenant));
      await beginRefunds(tenant.db, fundsActor(), 'staff', rig.deps());
      await rig.control('/mock/events/release', { order });
      expect((await refundRows(tenant.db)).map(({ via }) => via)).toEqual([
        'credit_note',
        'refund',
      ]);
      await expectOwn(tenant);
    },
  );

  it('one that went to the balance', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: 50_000 });
    await giveBack(tenant.db);
    await expectOwn(tenant);
  });

  it.each([
    ['refunds.list', 'before'],
    ['refunds.list', 'after'],
    ['creditNotes.list', 'before'],
    ['creditNotes.list', 'after'],
  ] as const)('made while another sync reads, %s: %s', async (path, when) => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    const { db } = tenant;
    await mode('drop');
    await expect(giveBack(db, rig.deps(crashAt('refund_booked')))).rejects.toThrow(Crash);
    const { id } = await refundRow(db);
    let isMade = false;
    // Stripe makes it, and the process that asked for it dies before it books anything.
    const make = async () => {
      if (isMade) return;
      isMade = true;
      const dies = continueRefund(db, id, rig.deps(crashAt('credit_note')));
      await expect(dies).rejects.toThrow(Crash);
    };
    await sync(invoiceOf(tenant), aroundList(rig.stripe, path, { [when]: make }));
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(1);
    await sync(invoiceOf(tenant));
    await expectOwn(tenant);
  });

  it('beside one from the dashboard: each is booked once', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    await giveBack(tenant.db);
    await spend(tenant.db, 0);
    const { id } = await refundThere(invoiceOf(tenant));
    const own = await refundRow(tenant.db);
    expect(await refundedOf(tenant)).toEqual([
      [`refund:${own.id}`, -60_000, -9_000, -17_250],
      [`refund:${id}:1`, -40_000, -6_000, -11_500],
    ]);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });
});

describe('outside refund: more than is left', () => {
  it('we carry what was spent; it is taken back when the refund fails', async () => {
    const tenant = await collecting();
    await spend(tenant.db, 40_000);
    const { id } = await refundThere(tenant.invoiceId);
    const { chargeId } = tenant;
    expect((await ledgerRows(tenant.db)).slice(2)).toEqual([
      ['refunded', `refund:${id}:1`, -MEDIA, -FEE, -TAX, chargeId],
      ['absorbed', `absorbed:refund:${id}:1`, 40_000, 0, 0, chargeId],
    ]);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectSettled(tenant, tenant.invoiceId);
    await failThere(id);
    expect([await leftOf(tenant.db), await absorbedOf(tenant)]).toEqual([60_000, 0]);
  });
});

describe('outside refund: while ours is pending', () => {
  /** 1,000.00 paid and 200.00 spent: our refund is of 800.00, booked but not yet made. */
  const waiting = (credit = 0) => stoppedTenant(rig, [MEDIA], { spent: 20_000, credit });
  /** Ours is booked, `there` happens in the dashboard with its events, then ours goes on. */
  async function meanwhile({ db }: FundsTenant, there: () => Promise<unknown>): Promise<RefundRow> {
    const [answer] = await whileAt('refund_booked', (at) => giveBack(db, rig.deps(at)), there);
    expect(answer).toMatchObject({ refundMinor: 0 });
    const own = await refundRow(db);
    expect(own).toMatchObject({ state: 'failed', mediaMinor: 80_000, stripeCreditNoteId: null });
    return own;
  }
  /** From the booking of our refund on nothing was left at any moment. */
  async function expectNothingLeft({ db }: FundsTenant): Promise<void> {
    const moments = await leftMoments(db);
    const booked = moments.findIndex(([left]) => left === 0);
    expect(moments.slice(0, booked)).toEqual([
      [MEDIA, 0],
      [80_000, 0],
    ]);
    expect(moments.slice(booked).every(([left]) => left === 0)).toBe(true);
  }
  /** Ours of 800.00 with 120.00 and 230.00, booked and booked back. */
  const ours = ({ id }: RefundRow) => ({
    booked: [`refund:${id}`, -80_000, -12_000, -23_000],
    back: [`refund_failed:${id}`, 80_000, 12_000, 23_000],
  });

  it('ours is refused: the refund of the dashboard is booked in full, in two rows', async () => {
    const tenant = await waiting();
    let id = '';
    const own = await meanwhile(tenant, async () => {
      ({ id } = await refundThere(invoiceOf(tenant)));
    });
    expect(await refundedOf(tenant)).toEqual([
      ours(own).booked,
      [`refund:${id}:1`, -20_000, -3_000, -5_750],
      ours(own).back,
      [`refund:${id}:2`, -80_000, -12_000, -23_000],
    ]);
    await expectNothingLeft(tenant);
    expect(await absorbedOf(tenant)).toBe(20_000);
    expect(alarms.map(({ code }) => code)).toEqual(['refund_failed']);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('the same with its event lost: booked back and booked in one change', async () => {
    const tenant = await waiting();
    await mode('drop');
    let id = '';
    const own = await meanwhile(tenant, async () => {
      ({ id } = await refundThere(invoiceOf(tenant)));
    });
    expect(await refundedOf(tenant)).toEqual([
      ours(own).booked,
      ours(own).back,
      [`refund:${id}:1`, -MEDIA, -FEE, -TAX],
    ]);
    await expectNothingLeft(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('with a credit note of the dashboard, a part of it to the balance', async () => {
    const tenant = await waiting(50_000);
    const own = await meanwhile(tenant, () => creditThere(invoiceOf(tenant)));
    const { notes, refunds } = moneyBackAt(rig, tenant.customer);
    const rows = await refundedOf(tenant);
    const totalOf = (prefix: string) =>
      rows
        .filter(([key]) => String(key).startsWith(prefix))
        .flatMap((row) => row.slice(1))
        .reduce<number>((sum, one) => sum - Number(one), 0);
    expect(totalOf(`credit:${notes[0]?.id}:`)).toBe(50_000);
    expect(totalOf(`refund:${refunds[0]?.id}:`)).toBe(TOTAL - 50_000);
    expect(totalOf(`refund:${own.id}`) + totalOf(`refund_failed:${own.id}`)).toBe(0);
    await expectNothingLeft(tenant);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('that then fails: all of it comes back', async () => {
    const tenant = await waiting();
    let id = '';
    await meanwhile(tenant, async () => {
      ({ id } = await refundThere(invoiceOf(tenant)));
    });
    await failThere(id);
    expect((await refundedOf(tenant)).at(-1)).toEqual([`refund_failed:${id}:3`, MEDIA, FEE, TAX]);
    expect([await leftOf(tenant.db), await absorbedOf(tenant)]).toEqual([80_000, 0]);
    expect((await fundingOf(tenant.db)).refundAfter).toEqual(inDays(30));
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('ours fails later, and the dashboard refunds all before we know of it', async () => {
    const tenant = await waiting();
    await rig.control(`/mock/customers/${tenant.customer}/next-refund`, {
      pending: 'insufficient_funds',
    });
    await giveBack(tenant.db);
    const own = await refundRow(tenant.db);
    expect(own.state).toBe('waiting');
    await mode('hold');
    await failThere(String(own.stripeRefundId));
    const { id } = await refundThere(invoiceOf(tenant));
    await rig.control('/mock/events/release', { order: 'reversed' });
    expect(await refundedOf(tenant)).toEqual([
      ours(own).booked,
      ours(own).back,
      [`refund:${id}:1`, -MEDIA, -FEE, -TAX],
    ]);
    await expectNothingLeft(tenant);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceOf(tenant));
  });

  it('ours waits at Stripe while the rest is refunded, and fails then: only ours comes back', async () => {
    const tenant = await waiting();
    await rig.control(`/mock/customers/${tenant.customer}/next-refund`, {
      pending: 'insufficient_funds',
    });
    await giveBack(tenant.db);
    const own = await refundRow(tenant.db);
    const { id } = await refundThere(invoiceOf(tenant));
    expect(await refundedOf(tenant)).toEqual([
      ours(own).booked,
      [`refund:${id}:1`, -20_000, -3_000, -5_750],
    ]);
    await failThere(String(own.stripeRefundId));
    // Stripe has 800.00 of it again, 200.00 of which we had carried.
    expect([await leftOf(tenant.db), await absorbedOf(tenant)]).toEqual([60_000, 0]);
    await expectAgreed(tenant);
  });

  it.each(['refund_booked', 'credit_note'] as const)(
    'ours dies at %s: the next sync leaves nothing out',
    async (point) => {
      const tenant = await waiting();
      await mode('drop');
      await expect(giveBack(tenant.db, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
      await refundThere(invoiceOf(tenant));
      await sync(invoiceOf(tenant));
      await expectNothingLeft(tenant);
      await expectAgreed(tenant);
      await expectSettled(tenant, invoiceOf(tenant));
    },
  );
});

describe('outside refund: key off', () => {
  it('is booked by its event, and by the closing job when that is lost', async () => {
    const tenant = await collecting();
    await switchOff(tenant);
    await refundThere(tenant.invoiceId, 57_500);
    expect(await leftOf(tenant.db)).toBe(60_000);
    await mode('drop');
    await refundThere(tenant.invoiceId);
    await rig.advance(DAY);
    await runCloseout({ ...jobContext(tenant.db), job: CLOSEOUT_JOB }, rig.deps());
    expect(await leftOf(tenant.db)).toBe(0);
    await expectAgreed(tenant);
  });
});

describe('outside refund: every event lost', () => {
  it('found by the daily reading, and not before it is due', async () => {
    const tenant = await collecting();
    await mode('drop');
    const { id } = await refundThere(tenant.invoiceId, 57_500);
    await rig.advance(DAY - 1);
    await finishCharges(tenant.db, rig.deps());
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    await rig.advance(1);
    await finishCharges(tenant.db, rig.deps());
    expect(await refundedOf(tenant)).toEqual([[`refund:${id}:1`, -40_000, -6_000, -11_500]]);
    await failThere(id);
    await rig.advance(DAY);
    await finishCharges(tenant.db, rig.deps());
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    await expectAgreed(tenant);
  });

  it('that of the payment too: paid and refunded are booked in one change', async () => {
    const tenant = await rig.tenant();
    await fund(tenant.db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
    const charge = await claimedCharge(tenant, rig.now());
    const { id } = (await ensureInvoice(tenant.db, charge, rig.deps())) as Stripe.Invoice;
    await mode('drop');
    await rig.control(`/mock/invoices/${id}/pay`);
    await refundThere(id);
    await sync(id);
    expect(await leftMoments(tenant.db)).toEqual([[0, 0]]);
    expect(await ledgerRows(tenant.db)).toHaveLength(2);
  });
});

describe('outside refund: restored credit is no loss', () => {
  it('the credit note that gave customer credit back is left out, one of the dashboard is not', async () => {
    const tenant = await rig.tenant();
    const { db, customer } = tenant;
    await fund(db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
    // 9.70 of credit for an invoice of 10.00: Stripe marks it paid, and we give the credit back.
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: -970,
      currency: 'eur',
    });
    const charge = await claimedCharge(tenant, rig.now(), { mediaMinor: 700, feeBp: 1_429 });
    await ensureInvoice(db, charge, rig.deps());
    // The event of the payment has ended the charge already.
    const row = await db.read((tx) => chargeOf(tx, charge.id));
    const id = String(row.stripeInvoiceId);
    expect(row.state).toBe('void');
    const notes = (await rig.stripe.creditNotes.list({ invoice: id })).data;
    expect(notes).toMatchObject([{ metadata: { restores: charge.id }, total: 1_000 }]);
    await sync(id);
    expect(await ledgerRows(db)).toEqual([]);

    const [restoring] = notes as [Stripe.CreditNote];
    const byHand = { ...restoring, id: 'cn_by_hand', metadata: {} };
    expect(lossesOf({ notes: [restoring, byHand], refunds: [], disputes: [] }, [])).toEqual([
      { id: 'cn_by_hand', type: 'credit', targetMinor: 1_000 },
    ]);
  });
});

describe('outside refund: a void charge that was paid', () => {
  it.each(['refund', 'dispute'] as const)(
    'its %s is found too when the event is lost',
    async (what) => {
      const tenant = await collecting();
      const { db } = tenant;
      // A raise that was given up and turns out to be paid: void, but its money counts.
      const raise = await change(db, (tx) =>
        insertCharge(
          tx,
          {
            purpose: 'raise',
            month: '2026-12',
            throughMonth: '2026-12',
            budgetMinor: 2 * MEDIA,
            mediaMinor: 50_000,
            feeBp: 1_500,
            currency: 'EUR',
          },
          rig.now(),
        ),
      );
      const { id } = (await ensureInvoice(db, raise.charge, rig.deps())) as Stripe.Invoice;
      await change(db, (tx) => markVoid(tx, raise.charge.id, rig.now()));
      await rig.control(`/mock/invoices/${id}/pay`);
      expect((await db.read((tx) => chargeOf(tx, raise.charge.id))).state).toBe('void');
      expect(await leftOf(db)).toBe(150_000);

      await mode('drop');
      await rig.control(`/mock/invoices/${id}/${what}`);
      await rig.advance(DAY);
      await finishCharges(db, rig.deps());
      expect((await ledgerRows(db)).at(-1)).toEqual([
        what === 'refund' ? 'refunded' : 'disputed',
        expect.stringMatching(/^(refund:re|dispute:du)_\w+:1$/),
        -50_000,
        -7_500,
        -14_375,
        raise.charge.id,
      ]);
      expect(await leftOf(db)).toBe(MEDIA);
      expect((await fundingOf(db)).renew).toBe(what === 'refund');
    },
  );
});

describe('the live check: which key it takes', () => {
  const key = (STRIPE_SECRET_KEY?: string, ERP_LIVE?: string) =>
    testModeKey({ STRIPE_SECRET_KEY, ERP_LIVE });

  it('is skipped unless it is asked for and there is a key', () => {
    expect(key(undefined, '1')).toBeNull();
    expect(key('', '1')).toBeNull();
    expect(key('sk_test_1')).toBeNull();
    expect(key('sk_test_1', '0')).toBeNull();
    expect(key('sk_test_1', '1')).toBe('sk_test_1');
  });

  it.each(['sk_live_1', 'rk_live_1', 'rk_test_1', 'pk_test_1', ' sk_test_1', 'SK_TEST_1', 'x'])(
    'refuses %j and does not repeat it',
    (wrong) => {
      expect(() => key(wrong, '1')).toThrow(
        /^ads-funds\.live: refusing a key that is not a test key/,
      );
      expect(() => key(wrong, '1')).not.toThrow(wrong === 'x' ? 'refusing x' : wrong);
    },
  );
});
