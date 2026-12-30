/** Customer credit given back for an invoice Stripe marked paid without money (contract section 7). */

import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { type FundingRow, readFunding } from '../../../src/advertising/funds/book.ts';
import {
  type ChargeRow,
  chargeOf,
  type NewCharge,
  saveCharge,
} from '../../../src/advertising/funds/charges.ts';
import { ensureInvoice, markVoid } from '../../../src/advertising/funds/invoice.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import {
  Crash,
  change,
  claimedCharge,
  crashAt,
  type FundsRig,
  type FundsTenantOptions,
  fund,
  fundsRig,
  ledgerRows,
  START,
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

/** 7.00 and a fee of 1.00, with the stand-in's tax of 25%: 10.00 in all. */
const LINES = { mediaMinor: 700, feeBp: 1_429 };
const TOTAL = 1_000;

interface Asked {
  /** The customer's balance before the invoice; below 0 it is credit. */
  balance: number;
  charge?: Partial<NewCharge>;
  tenant?: FundsTenantOptions;
  /** Amounts under our own floor, which no charge has when it is made. */
  tiny?: Pick<ChargeRow, 'mediaMinor' | 'feeMinor'>;
}

/** A tenant that agreed, with a balance, and a finalised invoice of 10.00 for a charge. */
async function invoiced({ balance, charge: more, tenant: options, tiny }: Asked) {
  const tenant = await rig.tenant(options);
  const { db, tenantId, customer } = tenant;
  await fund(db, { renew: true, agreedBudgetMinor: 700, wantedMinor: 700, budgetMinor: 700 });
  if (balance !== 0) {
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: balance,
      currency: 'eur',
    });
  }
  const charge = await claimedCharge(tenant, rig.now(), { ...LINES, ...more });
  if (tiny) await change(db, (tx) => saveCharge(tx, charge.id, tiny));
  const invoice = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
  const { id } = invoice;
  return {
    db,
    tenantId,
    customer,
    charge,
    id,
    invoice,
    balanceNow: async () =>
      ((await rig.stripe.customers.retrieve(customer)) as Stripe.Customer).balance,
    notes: async () => (await rig.stripe.creditNotes.list({ invoice: id })).data,
    rowNow: () => db.read((tx) => chargeOf(tx, charge.id)),
    fundingNow: async () => (await db.read((tx) => readFunding(tx))) as FundingRow,
    alarm: {
      code: 'paid_without_money',
      tenantId,
      chargeId: charge.id,
      invoiceId: id,
    },
  };
}
const sync = (id: string, deps = rig.deps()) => syncInvoice(id, deps);

describe('sync: credit given back', () => {
  it('total 1,000 with 970 credit: the customer has 970 credit again and owes nothing', async () => {
    const made = await invoiced({ balance: -970 });
    expect(made.invoice).toMatchObject({
      status: 'paid',
      total: TOTAL,
      amount_paid: 0,
      starting_balance: -970,
      ending_balance: 30,
    });
    expect(await made.balanceNow()).toBe(30);

    expect(await sync(made.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await made.balanceNow()).toBe(-970);
    expect(await made.notes()).toMatchObject([
      {
        total: TOTAL,
        refunds: [],
        lines: { data: [{ amount: 700 }, { amount: 100 }] },
        metadata: {
          kind: 'advertising_funds',
          tenantId: made.tenantId,
          restores: made.charge.id,
        },
      },
    ]);
    expect(await made.rowNow()).toMatchObject({ state: 'void', nextAt: null });
    expect(await made.fundingNow()).toMatchObject({ renew: false, budgetMinor: null });
    expect(await ledgerRows(made.db)).toEqual([]);
    expect(alarms).toEqual([made.alarm]);

    // Again, and late: the balance stays.
    await sync(made.id);
    await rig.advance(40 * 86_400);
    await sync(made.id);
    expect(await made.balanceNow()).toBe(-970);
    expect(await made.notes()).toHaveLength(1);
  });

  it.each([
    ['without credit', 0],
    ['with a debt from before, which stays', 5],
  ])('%s: what the invoice left as a debt is gone', async (_, balance) => {
    // 0.30 in all, less than Stripe charges.
    const made = await invoiced({ balance, tiny: { mediaMinor: 21, feeMinor: 3 } });
    expect(made.invoice).toMatchObject({ status: 'paid', total: 30 });
    expect(await made.balanceNow()).toBe(balance + 30);
    await sync(made.id);
    expect(await made.balanceNow()).toBe(balance);
    expect(await made.notes()).toHaveLength(1);
    expect(alarms).toEqual([made.alarm]);
  });

  it('a fee of 0%: only the line with an amount is credited', async () => {
    const made = await invoiced({
      balance: -970,
      charge: { mediaMinor: 800, feeBp: 0 },
      tenant: { feeBp: 0 },
    });
    await sync(made.id);
    expect(await made.balanceNow()).toBe(-970);
    expect(await made.notes()).toMatchObject([{ lines: { data: [{ amount: 800 }] } }]);
  });

  it.each([
    ['at once', 0],
    ['25 hours later, when Stripe forgot the key', 25 * 3_600],
  ])('a crash after the credit note, and again %s: one credit note', async (_, seconds) => {
    const made = await invoiced({ balance: -970 });
    await expect(sync(made.id, rig.deps(crashAt('credit_restored')))).rejects.toThrow(Crash);
    // The row is not touched yet; the credit is back.
    expect((await made.rowNow()).state).toBe('open');
    expect(await made.balanceNow()).toBe(-970);
    await rig.advance(seconds);
    expect(await sync(made.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await made.notes()).toHaveLength(1);
    expect(await made.balanceNow()).toBe(-970);
    expect(alarms).toEqual([made.alarm]);
  });

  it('two at once: one credit note', async () => {
    const made = await invoiced({ balance: -970 });
    await whileAt(
      'credit_restored',
      (at) => sync(made.id, rig.deps(at)),
      () => sync(made.id),
    );
    expect(await made.notes()).toHaveLength(1);
    // Both looked before either had made one: the key holds.
    const both = await invoiced({ balance: -970 });
    let looked = 0;
    let go = () => {};
    const bothLooked = new Promise<void>((resolve) => {
      go = resolve;
    });
    const stripe = withCall(rig.stripe, 'creditNotes.create', async (call, args) => {
      looked += 1;
      if (looked === 2) go();
      await bothLooked;
      return call(...args);
    });
    await Promise.all([1, 2].map(() => sync(both.id, { ...rig.deps(), stripe })));
    expect(looked).toBe(2);
    expect(await both.notes()).toHaveLength(1);
    expect(await both.balanceNow()).toBe(-970);
  });

  it('a void charge: the credit is back, collection goes on', async () => {
    const made = await invoiced({ balance: -970 });
    await change(made.db, (tx) => markVoid(tx, made.charge.id, rig.now()));
    expect(await sync(made.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await made.balanceNow()).toBe(-970);
    expect((await made.rowNow()).nextAt).toBeNull();
    expect((await made.fundingNow()).renew).toBe(true);
    expect(alarms).toEqual([made.alarm]);
  });

  it.each([
    ['without credit', 0, 0],
    ['after a part of the credit was used', -400, 0],
  ])('marked paid out of band %s: nothing given back, alarm', async (_, balance, left) => {
    const made = await invoiced({ balance });
    expect(made.invoice.status).toBe('open');
    await rig.stripe.invoices.pay(made.id, { paid_out_of_band: true });
    expect(await sync(made.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await made.notes()).toEqual([]);
    expect(await made.balanceNow()).toBe(left);
    expect(alarms).toEqual([made.alarm]);
  });

  it('paid wholly from credit: that is money, and nothing is given back', async () => {
    const made = await invoiced({ balance: -TOTAL });
    expect(await sync(made.id)).toMatchObject({ booked: 1, state: 'paid' });
    expect(await made.notes()).toEqual([]);
    expect(await made.balanceNow()).toBe(0);
    expect(alarms).toEqual([]);
  });

  it('an invoice that does not match its charge: nothing given back', async () => {
    const made = await invoiced({ balance: -970 });
    await rig.stripe.invoices.update(made.id, { metadata: { kind: 'subscription' } });
    await sync(made.id);
    expect(await made.notes()).toEqual([]);
    expect(alarms).toMatchObject([{ code: 'invoice_mismatch' }]);
  });

  it('the credit note refused: alarm, collection ended, the balance left to staff', async () => {
    const made = await invoiced({ balance: -970 });
    await rig.control(`/mock/customers/${made.customer}/next-credit-note`, { refuse: 400 });
    expect(await sync(made.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await made.notes()).toEqual([]);
    expect(await made.balanceNow()).toBe(30);
    expect(await made.fundingNow()).toMatchObject({ renew: false, budgetMinor: null });
    expect(alarms).toEqual([made.alarm]);
  });

  it('refused, then put right by staff: a later sync does not give it back a second time', async () => {
    const made = await invoiced({ balance: -970 });
    await rig.control(`/mock/customers/${made.customer}/next-credit-note`, { refuse: 400 });
    await sync(made.id);
    await rig.stripe.customers.createBalanceTransaction(made.customer, {
      amount: -TOTAL,
      currency: 'eur',
    });
    expect(await made.balanceNow()).toBe(-970);
    // Stripe has forgotten the key with the refusal, and would take the credit note now.
    await rig.advance(25 * 3_600);
    expect(await sync(made.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await made.notes()).toEqual([]);
    expect(await made.balanceNow()).toBe(-970);
  });

  it('Stripe does not answer: thrown, nothing decided; the next sync does all of it', async () => {
    const made = await invoiced({ balance: -970 });
    const stripe = withCall(rig.stripe, 'creditNotes.create', () =>
      Promise.reject(new Error('Stripe does not answer')),
    );
    await expect(sync(made.id, { ...rig.deps(), stripe })).rejects.toThrow('does not answer');
    expect((await made.rowNow()).state).toBe('open');
    expect((await made.fundingNow()).renew).toBe(true);
    expect(alarms).toEqual([]);
    await sync(made.id);
    expect(await made.balanceNow()).toBe(-970);
    expect(alarms).toEqual([made.alarm]);
  });
});
