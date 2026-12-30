/**
 * Refunds that fail, are refused, or whose answer is lost (Q41.520, contract section 11). 1,000.00
 * costs 1,437.50: a fee of 15%, and the stand-in's tax of 25% on both. Every event of the stand-in
 * reaches the webhook before the call that made it answers, unless a case drops them.
 */
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { type FundsDeps, fundsActor } from '../../../src/advertising/funds/deps.ts';
import {
  beginRefunds,
  continueRefund,
  refundableMinor,
} from '../../../src/advertising/funds/refund.ts';
import type { RefundCause, RefundRow } from '../../../src/advertising/funds/refund-rows.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import {
  type FundsRig,
  finishCharges,
  fundingOf,
  fundsRig,
  ledgerRows,
  leftOf,
  moneyBackAt,
  refundRows,
  START,
  spend,
  stoppedTenant,
  wentBack,
  whileAt,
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
  await deliver('deliver');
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

type Tenant = Awaited<ReturnType<typeof stoppedTenant>>;
const refund = (db: TenantDb, cause: RefundCause = 'stopped', deps: FundsDeps = rig.deps()) =>
  beginRefunds(db, fundsActor(), cause, deps);
const deliver = (mode: 'deliver' | 'drop') => rig.control('/mock/events', { mode });
const invoiceOf = ({ paid }: Tenant): string => String(paid[0]?.invoiceId);
const lastRow = async (db: TenantDb) => (await refundRows(db)).at(-1) as RefundRow;
/** What the alarm of a failed refund says. */
const failure = ({ tenantId, paid }: Tenant, { id: refundId }: RefundRow) => ({
  code: 'refund_failed',
  tenantId,
  ...paid[0],
  refundId,
});
const holdNext = ({ customer }: Tenant) =>
  rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
const failRefund = ({ stripeRefundId }: RefundRow, act: 'fail' | 'cancel' = 'fail') =>
  rig.control(`/mock/refunds/${stripeRefundId}/${act}`, { reason: 'insufficient_funds' });

/** A refund that waits for weeks and then fails; answers its row. */
async function failed(tenant: Tenant): Promise<RefundRow> {
  await holdNext(tenant);
  await refund(tenant.db);
  await rig.advance(45 * DAY);
  await failRefund(await lastRow(tenant.db));
  return lastRow(tenant.db);
}
/** Runs everything that could take a refund up again, and expects that none does anything. */
async function expectOver(tenant: Tenant): Promise<void> {
  const { db, customer } = tenant;
  const state = async () => ({
    ledger: await ledgerRows(db),
    rows: (await refundRows(db)).map(({ id, state, errorCode }) => [id, state, errorCode]),
    notes: moneyBackAt(rig, customer).notes.length,
    refunds: moneyBackAt(rig, customer).refunds.length,
    alarms: alarms.length,
  });
  const before = await state();
  for (const { id } of await refundRows(db)) await continueRefund(db, id, rig.deps());
  await syncInvoice(invoiceOf(tenant), rig.deps());
  await rig.advance(25 * HOUR);
  await syncInvoice(invoiceOf(tenant), rig.deps());
  await finishCharges(db, rig.deps());
  expect(await state()).toEqual(before);
}
async function expectAgreed(tenant: Tenant): Promise<void> {
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
}

describe('refund: failed', () => {
  it('in full: booked back, staff told, not tried again', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer, paid } = tenant;
    const row = await failed(tenant);
    expect(row).toMatchObject({ state: 'failed', errorCode: 'insufficient_funds' });
    expect((await ledgerRows(db)).slice(1)).toEqual([
      ['refunded', `refund:${row.id}`, -MEDIA, -FEE, -TAX, paid[0]?.chargeId],
      ['refunded', `refund_failed:${row.id}`, MEDIA, FEE, TAX, paid[0]?.chargeId],
    ]);
    expect(alarms).toEqual([failure(tenant, row)]);
    expect(await leftOf(db)).toBe(MEDIA);
    expect(await refundableMinor(db)).toBe(MEDIA);
    expect((await fundingOf(db)).refundAfter).toBeNull();
    for (const cause of ['stopped', 'asked', 'deleted'] as const) {
      expect(await refund(db, cause)).toMatchObject({ refundMinor: 0 });
    }
    await expectOver(tenant);
    expect(moneyBackAt(rig, customer).refunds).toHaveLength(1);
    await expectAgreed(tenant);
  });

  it('a part of an invoice whose other part was spent: no credit note pays it instead', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    await failed(tenant);
    expect(await leftOf(tenant.db)).toBe(60_000);
    expect(await refund(tenant.db, 'asked')).toMatchObject({ refundMinor: 0 });
    await expectOver(tenant);
  });

  it('with a part to the balance: only the card part comes back, and is all that is sent again', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: 50_000 });
    const { db, customer } = tenant;
    const row = await failed(tenant);
    expect(row).toMatchObject({ refundMinor: TOTAL - 50_000, creditMinor: 50_000 });
    // 93,750 of 143,750: 65,217.4 of the media, 9,782.6 of the fee, the rest of the tax.
    expect((await ledgerRows(db)).at(-1)?.slice(2, 5)).toEqual([65_218, 9_783, 18_749]);
    expect(await leftOf(db)).toBe(65_218);
    await expectAgreed(tenant);

    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 65_218 });
    expect(await lastRow(db)).toMatchObject({
      via: 'refund',
      refundMinor: TOTAL - 50_000,
      creditMinor: 0,
      state: 'done',
    });
    const { balance } = (await rig.stripe.customers.retrieve(customer)) as Stripe.Customer;
    expect(balance).toBe(-50_000);
    await expectAgreed(tenant);
  });

  it('canceled counts as failed', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await holdNext(tenant);
    await refund(tenant.db);
    await failRefund(await lastRow(tenant.db), 'cancel');
    const row = await lastRow(tenant.db);
    expect(row.state).toBe('failed');
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect(alarms).toEqual([failure(tenant, row)]);
    await expectOver(tenant);
  });

  it('one that had arrived and comes back later, its event lost: found by a sync', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await refund(tenant.db);
    const row = await lastRow(tenant.db);
    expect(row.state).toBe('done');
    await deliver('drop');
    await failRefund(row);
    expect(await leftOf(tenant.db)).toBe(0);
    // Two syncs at once: booked back once, one alarm.
    await Promise.all([1, 2].map(() => syncInvoice(invoiceOf(tenant), rig.deps())));
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect(alarms).toEqual([failure(tenant, row)]);
    await expectOver(tenant);
  });

  it('an answer read before the refund arrived does not take it back', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await holdNext(tenant);
    await refund(tenant.db);
    const row = await lastRow(tenant.db);
    // `for await` takes the list itself, so what stands in for it is no promise.
    async function* readEarlier(call: (...args: unknown[]) => Promise<unknown>, args: unknown[]) {
      const { data } = (await call(...args)) as { data: Stripe.Refund[] };
      await rig.control(`/mock/refunds/${row.stripeRefundId}/succeed`);
      yield* data;
    }
    const stripe = withCall(rig.stripe, 'refunds.list', readEarlier as never);
    await syncInvoice(invoiceOf(tenant), { ...rig.deps(), stripe });
    expect((await lastRow(tenant.db)).state).toBe('done');
  });
});

describe('refund: tried again', () => {
  it('by a refund of the payment, never by a second credit note', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer, tenantId } = tenant;
    await failed(tenant);
    expect(await refund(db, 'staff')).toEqual({ refundMinor: MEDIA, isShareOpen: false });
    const row = await lastRow(db);
    expect(row).toMatchObject({
      via: 'refund',
      cause: 'staff',
      mediaMinor: MEDIA,
      feeMinor: FEE,
      taxMinor: TAX,
      refundMinor: TOTAL,
      stripeCreditNoteId: null,
      state: 'done',
    });
    const { notes, refunds } = moneyBackAt(rig, customer);
    expect(notes).toHaveLength(1);
    expect(refunds).toMatchObject([
      { status: 'failed' },
      {
        id: row.stripeRefundId,
        amount: TOTAL,
        status: 'succeeded',
        metadata: { kind: 'advertising_funds', tenantId, refundId: row.id },
      },
    ]);
    expect(await leftOf(db)).toBe(0);
    expect(alarms).toHaveLength(1);
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 0 });
    await expectOver(tenant);
    await expectAgreed(tenant);
  });

  it('twice failed, then paid', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer } = tenant;
    await failed(tenant);
    await holdNext(tenant);
    await refund(db, 'staff');
    expect((await lastRow(db)).state).toBe('waiting');
    await failRefund(await lastRow(db));
    expect(await leftOf(db)).toBe(MEDIA);
    expect(alarms).toHaveLength(2);
    expect(await refund(db)).toMatchObject({ refundMinor: 0 });
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: MEDIA });
    expect((await refundRows(db)).map(({ via, state }) => [via, state])).toEqual([
      ['credit_note', 'failed'],
      ['refund', 'failed'],
      ['refund', 'done'],
    ]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    await expectAgreed(tenant);
  });

  it('a part spent meanwhile: the rest, in the proportion of what failed; later what is free again', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db } = tenant;
    await failed(tenant);
    await spend(db, 40_000);
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 60_000 });
    expect(await lastRow(db)).toMatchObject({
      via: 'refund',
      mediaMinor: 60_000,
      feeMinor: 9_000,
      taxMinor: 17_250,
      refundMinor: 86_250,
    });
    await spend(db, 0);
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 40_000 });
    expect(await lastRow(db)).toMatchObject({ via: 'refund', refundMinor: 57_500, state: 'done' });
    await expectAgreed(tenant);
  });

  /** 60,000 failed, and 40,000 that were booked as spent are free again. */
  async function withRestAbove() {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    await failed(tenant);
    await spend(tenant.db, 0);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    alarms.length = 0;
    return tenant;
  }
  const NEW = async (db: TenantDb) =>
    (await refundRows(db)).slice(1).map((row) => [row.via, row.mediaMinor, row.state]);

  it('with a rest above the failed part: the credit note first, both arrive', async () => {
    const tenant = await withRestAbove();
    expect(await refund(tenant.db, 'staff')).toMatchObject({ refundMinor: MEDIA });
    expect(await NEW(tenant.db)).toEqual([
      ['credit_note', 40_000, 'done'],
      ['refund', 60_000, 'done'],
    ]);
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(2);
    expect(await leftOf(tenant.db)).toBe(0);
    await expectAgreed(tenant);
  });

  it('the same where credit had paid a part: the card gets what it paid, the balance the rest', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { credit: 50_000, spent: 40_000 });
    await failed(tenant);
    await spend(tenant.db, 0);
    expect(await refund(tenant.db, 'staff')).toMatchObject({ refundMinor: MEDIA });
    // Of the 93,750 the card paid, 86,250 are for the refund that failed.
    expect((await refundRows(tenant.db)).slice(1)).toMatchObject([
      { via: 'credit_note', refundMinor: 7_500, creditMinor: 50_000, state: 'done' },
      { via: 'refund', refundMinor: 86_250, creditMinor: 0, state: 'done' },
    ]);
    await expectAgreed(tenant);
  });

  it('with such a rest and without staff: only the credit note for the rest', async () => {
    const tenant = await withRestAbove();
    expect(await refund(tenant.db)).toMatchObject({ refundMinor: 40_000 });
    expect(await NEW(tenant.db)).toEqual([['credit_note', 40_000, 'done']]);
    expect(await leftOf(tenant.db)).toBe(60_000);
    await expectAgreed(tenant);
  });

  it('no answer to the credit note: the refund waits for it, then both arrive', async () => {
    const tenant = await withRestAbove();
    const { db, customer } = tenant;
    const stripe = withCall(rig.stripe, 'creditNotes.create', () => Promise.reject(silence()));
    await refund(db, 'staff', { ...rig.deps(), stripe });
    expect(await NEW(db)).toEqual([
      ['credit_note', 40_000, 'sending'],
      ['refund', 60_000, 'sending'],
    ]);
    expect(moneyBackAt(rig, customer).refunds).toHaveLength(1);
    // Whichever is gone on with, the credit note is made first.
    await continueRefund(db, (await lastRow(db)).id, rig.deps());
    expect(await NEW(db)).toEqual([
      ['credit_note', 40_000, 'done'],
      ['refund', 60_000, 'done'],
    ]);
    await expectAgreed(tenant);
  });

  it('the retry refused: booked back once, one alarm, and it is over', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer } = tenant;
    await failed(tenant);
    alarms.length = 0;
    await rig.control(`/mock/customers/${customer}/next-refund`, {
      refuse: 400,
      code: 'charge_disputed',
    });
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 0 });
    const row = await lastRow(db);
    expect(row).toMatchObject({ via: 'refund', state: 'failed', errorCode: 'charge_disputed' });
    expect(await leftOf(db)).toBe(MEDIA);
    expect(alarms).toEqual([failure(tenant, row)]);
    await expectOver(tenant);
    // Staff may ask again; it goes out by a refund as before.
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: MEDIA });
    await expectAgreed(tenant);
  });

  it('the credit note beside a retry refused: that one fails, the retry arrives', async () => {
    const tenant = await withRestAbove();
    const { db, customer } = tenant;
    await rig.control(`/mock/customers/${customer}/next-credit-note`, { refuse: 400 });
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 60_000 });
    expect(await NEW(db)).toEqual([
      ['credit_note', 40_000, 'failed'],
      ['refund', 60_000, 'done'],
    ]);
    expect(await leftOf(db)).toBe(40_000);
    expect(alarms).toHaveLength(1);
    await expectOver(tenant);
    await expectAgreed(tenant);
  });

  it('a credit note after a retry, which Stripe refuses: failed at once, nothing booked, one alarm', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    const { db } = tenant;
    await failed(tenant);
    await refund(db, 'staff');
    await spend(db, 0);
    alarms.length = 0;
    const before = await ledgerRows(db);
    expect(await refund(db, 'staff')).toMatchObject({ refundMinor: 0 });
    const row = await lastRow(db);
    expect(row).toMatchObject({
      via: 'credit_note',
      mediaMinor: 40_000,
      taxMinor: 0,
      refundMinor: 0,
      creditMinor: 0,
      state: 'failed',
    });
    expect(await ledgerRows(db)).toEqual(before);
    expect(alarms).toEqual([failure(tenant, row)]);
    await expectOver(tenant);
  });
});

// ---- Stripe's answers ----

const silence = () =>
  new rig.stripe.errors.StripeConnectionError({ message: 'no answer' } as never);
const answered = (statusCode: number, type: string) =>
  new rig.stripe.errors.StripeError({ message: 'no', type, statusCode } as never);
/** Stripe does the work, but its answer never comes. */
const losing = (path: 'creditNotes.create' | 'refunds.create'): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, async (call, args) => {
    await call(...args);
    throw silence();
  }),
});

describe('refund: an answer lost', () => {
  const cases = (['credit_note', 'refund'] as const).flatMap((via) =>
    [0, 25 * HOUR].flatMap((later) =>
      [0, 60_000].flatMap((spent) =>
        ['a sync', 'the refund itself'].map((way) => ({ via, later, spent, way })),
      ),
    ),
  );
  it.each(cases)(
    '$via, looked at by $way $later s later, $spent of the invoice not refunded: paid once',
    async ({ via, later, spent, way }) => {
      const tenant = await stoppedTenant(rig, [MEDIA], { spent });
      const { db, customer } = tenant;
      if (via === 'refund') await failed(tenant);
      alarms.length = 0;
      await deliver('drop');
      const path = via === 'refund' ? 'refunds.create' : 'creditNotes.create';
      const media = MEDIA - spent;
      expect(await refund(db, 'staff', losing(path))).toMatchObject({ refundMinor: media });
      expect(await lastRow(db)).toMatchObject({ via, state: 'sending' });
      const made = moneyBackAt(rig, customer).refunds.length;

      await rig.advance(later);
      if (way === 'a sync') await syncInvoice(invoiceOf(tenant), rig.deps());
      else await continueRefund(db, (await lastRow(db)).id, rig.deps());
      expect(await lastRow(db)).toMatchObject({ via, state: 'done' });
      expect(moneyBackAt(rig, customer).refunds).toHaveLength(made);
      expect(await leftOf(db)).toBe(0);
      expect(alarms).toEqual([]);
      await expectOver(tenant);
      await expectAgreed(tenant);
    },
  );
});

describe('refund: refused by Stripe', () => {
  /** What must hold when the refund was booked before Stripe refused it; `outside`: refunds not ours. */
  async function expectRefused(
    tenant: Tenant,
    errorCode: string,
    left = MEDIA,
    outside: string[] = [],
  ): Promise<void> {
    const { db } = tenant;
    const [row, ...more] = await refundRows(db);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ state: 'failed', errorCode, stripeCreditNoteId: null });
    const booked = (await ledgerRows(db)).filter(([kind]) => kind === 'refunded');
    expect(booked.map(([, key]) => key)).toEqual([
      `refund:${row?.id}`,
      `refund_failed:${row?.id}`,
      ...outside,
    ]);
    expect(await leftOf(db)).toBe(left);
    expect(alarms).toEqual([failure(tenant, row as RefundRow)]);
    expect((await fundingOf(db)).refundAfter).toBeNull();
    await expectOver(tenant);
  }

  it('a refund in the dashboard whose event was lost', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await deliver('drop');
    const [answer] = await whileAt(
      'refund_booked',
      (at) => refund(tenant.db, 'stopped', rig.deps(at)),
      () => rig.control(`/mock/invoices/${invoiceOf(tenant)}/refund`),
    );
    expect(answer).toEqual({ refundMinor: 0, isShareOpen: false });
    const { refunds } = moneyBackAt(rig, tenant.customer);
    expect(refunds).toHaveLength(1);
    // Booked back and taken by the refund of the dashboard in one change.
    await expectRefused(tenant, 'invalid_request_error', 0, [`refund:${refunds[0]?.id}:1`]);
    await expectAgreed(tenant);
  });

  it('what is left of a payment that is disputed in part', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await rig.control(`/mock/invoices/${invoiceOf(tenant)}/dispute`, { amount: TOTAL / 2 });
    expect(alarms.map(({ code }) => code)).toEqual(['dispute']);
    alarms.length = 0;
    expect(await refund(tenant.db)).toMatchObject({ refundMinor: 0 });
    await expectRefused(tenant, 'charge_disputed', MEDIA / 2);
  });

  it('the tax is another one than at the preview', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 40_000 });
    const stripe = withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
      const note = (await call(...args)) as Stripe.CreditNote;
      return { ...note, total: note.total - 100 };
    });
    expect(await refund(tenant.db, 'stopped', { ...rig.deps(), stripe })).toMatchObject({
      refundMinor: 0,
    });
    await expectRefused(tenant, 'invalid_request_error', 60_000);
    // Stripe made no credit note, so staff send it by one.
    expect(await refund(tenant.db, 'staff')).toMatchObject({ refundMinor: 60_000 });
    expect(await lastRow(tenant.db)).toMatchObject({ via: 'credit_note', state: 'done' });
    await expectAgreed(tenant);
  });

  it.each([
    [
      'more than a line has left, since the dashboard credited the media alone',
      'invalid_request_error',
      async (tenant: Tenant) => {
        const { lines } = await rig.stripe.invoices.retrieve(invoiceOf(tenant));
        const media = lines.data.find(({ amount }) => amount === MEDIA);
        await rig.control(`/mock/invoices/${invoiceOf(tenant)}/credit-note`, {
          lines: [{ type: 'invoice_line_item', invoice_line_item: media?.id, amount: 10_000 }],
        });
        return rig.stripe;
      },
    ],
    [
      'more tax than the ledger has',
      'tax_above_rest',
      async () =>
        withCall(rig.stripe, 'creditNotes.preview', async (call, args) => {
          const note = (await call(...args)) as Stripe.CreditNote;
          return { ...note, total: note.total + 1 };
        }),
    ],
  ])('at the preview, %s: failed without a ledger row', async (_, errorCode, prepare) => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db } = tenant;
    const stripe = await prepare(tenant);
    const [ledger, mediaMinor] = [await ledgerRows(db), await leftOf(db)];
    expect(await refund(db, 'stopped', { ...rig.deps(), stripe })).toMatchObject({
      refundMinor: 0,
    });
    const row = await lastRow(db);
    expect(row).toMatchObject({ state: 'failed', errorCode, mediaMinor, refundMinor: 0 });
    expect(await ledgerRows(db)).toEqual(ledger);
    expect(alarms).toEqual([failure(tenant, row)]);
    expect((await fundingOf(db)).refundAfter).toBeNull();
    await expectOver(tenant);
  });

  it('refused, but Stripe has it all the same: it is done', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const stripe = withCall(rig.stripe, 'creditNotes.create', async (call, args) => {
      await call(...args);
      throw answered(400, 'invalid_request_error');
    });
    await deliver('drop');
    expect(await refund(tenant.db, 'stopped', { ...rig.deps(), stripe })).toMatchObject({
      refundMinor: MEDIA,
    });
    expect(await lastRow(tenant.db)).toMatchObject({ state: 'done' });
    expect(alarms).toEqual([]);
    await expectAgreed(tenant);
  });

  it.each([
    ['no answer', silence],
    ['a 500', () => answered(500, 'api_error')],
    ['a 429', () => answered(429, 'rate_limit_error')],
    ['a 409', () => answered(409, 'idempotency_error')],
    ['a wrong key', () => answered(401, 'authentication_error')],
  ])('%s is no refusal: it stays `sending` and goes on later', async (_, error) => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer } = tenant;
    const stripe = withCall(rig.stripe, 'creditNotes.create', () => Promise.reject(error()));
    expect(await refund(db, 'stopped', { ...rig.deps(), stripe })).toMatchObject({
      refundMinor: MEDIA,
    });
    await expect(syncInvoice(invoiceOf(tenant), { ...rig.deps(), stripe })).rejects.toThrow();
    expect(await lastRow(db)).toMatchObject({ state: 'sending' });
    expect(await leftOf(db)).toBe(0);
    expect(alarms).toEqual([]);
    await rig.advance(HOUR);
    await finishCharges(db, rig.deps());
    expect(await lastRow(db)).toMatchObject({ state: 'done' });
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    await expectAgreed(tenant);
  });
});
