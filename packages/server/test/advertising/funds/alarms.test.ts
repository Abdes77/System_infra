/**
 * Staff are told once of one invoice and one cause (contract section 7), however often the invoice
 * is read: by a try, by Stripe's events, by the job and by a call that comes again. The events of
 * the stand-in go to the webhook of the whole app here, as Stripe sends them.
 */
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { saveCharge } from '../../../src/advertising/funds/charges.ts';
import { ensureInvoice } from '../../../src/advertising/funds/invoice.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import {
  agreedTenant,
  change,
  chargesOf,
  claimedCharge,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fundingOf,
  fundsRig,
  ledgerRows,
  START,
  setCustomer,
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
afterEach(() => rig.setClock(START));
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const sync = (id: string) => syncInvoice(id, rig.deps());
const told = () => alarms.map(({ code, invoiceId }) => [code, invoiceId]);
/** The invoice inside the stand-in: somebody changed it at Stripe. */
const atStripe = (id: string) =>
  rig.mock.state.invoices.get(id) as { total_excluding_tax: number; metadata: object };

/** An open invoice for a charge that a try is under way for. */
async function invoiced() {
  const tenant = await agreedTenant(rig);
  const charge = await claimedCharge(tenant, rig.now());
  const { id } = (await ensureInvoice(tenant.db, charge, rig.deps())) as Stripe.Invoice;
  return { tenant, charge, id };
}
/** The job, four times: a quarter of an hour apart, the time after which it reads again. */
async function anHour({ db }: FundsTenant): Promise<void> {
  for (let n = 0; n < 4; n += 1) {
    await rig.advance(900);
    await finishCharges(db, rig.deps());
  }
}

describe('funds alarms', () => {
  it('paid without money: the try, the events, their repetition and the job tell once', async () => {
    const tenant = await agreedTenant(rig);
    const { db, customer } = tenant;
    // 709.68 and 15% and the tax make 1,020.16 (22 of 31 days): 0.30 more than the credit.
    const total = Math.round((70_968 + 10_645) * 1.25);
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: 30 - total,
      currency: 'eur',
    });
    await setBudget(db, tenant.actor(), { budgetMinor: 100_000, currency: 'EUR' }, rig.deps());
    const [charge] = await chargesOf(db);
    const id = String(charge?.stripeInvoiceId);
    expect(charge).toMatchObject({ state: 'void', nextAt: null });
    for (const _ of [1, 2, 3]) await sync(id);
    await anHour(tenant);
    expect(told()).toEqual([['paid_without_money', id]]);
    expect(await ledgerRows(db)).toEqual([]);
  });

  it('an open invoice that does not match, read by the job every 15 minutes: told once', async () => {
    const { tenant, charge, id } = await invoiced();
    // The bank waits for the customer, so the job reads the invoice and tries nothing.
    await change(tenant.db, (tx) =>
      saveCharge(tx, charge.id, { state: 'failed', nextAt: null, leaseUntil: null }),
    );
    const right = atStripe(id).total_excluding_tax;
    atStripe(id).total_excluding_tax = right - 1;
    await Promise.all([sync(id), sync(id)]);
    await anHour(tenant);
    expect(told()).toEqual([['invoice_mismatch', id]]);

    // Put right, and wrong again: that is another fault, told of once too.
    atStripe(id).total_excluding_tax = right;
    await sync(id);
    expect(told()).toHaveLength(1);
    atStripe(id).total_excluding_tax = right + 1;
    for (const _ of [1, 2]) await sync(id);
    expect(told()).toEqual([
      ['invoice_mismatch', id],
      ['invoice_mismatch', id],
    ]);
  });

  it('another cause of the same invoice, and another invoice of the same cause, are told of', async () => {
    const { id } = await invoiced();
    const right = atStripe(id).total_excluding_tax;
    atStripe(id).total_excluding_tax = right - 1;
    await sync(id);
    atStripe(id).total_excluding_tax = right;
    await rig.stripe.invoices.pay(id, { paid_out_of_band: true });
    for (const _ of [1, 2]) await sync(id);
    const other = await invoiced();
    atStripe(other.id).total_excluding_tax = 1;
    for (const _ of [1, 2]) await sync(other.id);
    expect(told()).toEqual([
      ['invoice_mismatch', id],
      ['paid_without_money', id],
      ['invoice_mismatch', other.id],
    ]);
  });

  it('two invoices of one charge, both wrong: each is told of once', async () => {
    const { tenant, charge, id } = await invoiced();
    const { tenantId, customer } = tenant;
    const metadata = { kind: 'advertising_funds', tenantId, chargeId: charge.id };
    const second = (await rig.stripe.invoices.create({ customer, currency: 'usd', metadata })).id;
    atStripe(id).total_excluding_tax = 1;
    for (const invoiceId of [id, second, id, second]) await sync(invoiceId);
    expect(told()).toEqual([
      ['invoice_mismatch', id],
      ['invoice_mismatch', second],
    ]);
  });

  it('an invoice that leads to no charge: told once where one of our rows can keep it', async () => {
    const { tenant, id } = await invoiced();
    const { tenantId, customer } = tenant;
    const metadata = { kind: 'advertising_funds', tenantId, chargeId: newId() };
    const stranger = (await rig.stripe.invoices.create({ customer, metadata })).id;
    for (const _ of [1, 2]) await sync(stranger);
    expect(told()).toEqual([['invoice_mismatch', stranger]]);

    // Its customer belongs to two organizations now: only our own row says whose the invoice is.
    const other = await rig.tenant();
    await setCustomer(other.tenantId, customer);
    const before = await fundingOf(other.db);
    // `fundingOf` does not show what is remembered.
    const remembered = () =>
      other.db.read((tx) =>
        tx.query('select alarms from tenant.ads_funding where tenant_id = $1::uuid', [tx.tenantId]),
      );
    expect(await remembered()).toEqual([{ alarms: [] }]);
    for (const _ of [1, 2]) await sync(id);
    expect(alarms.slice(1)).toEqual([{ code: 'invoice_mismatch', tenantId: null, invoiceId: id }]);

    // What stands at Stripe alone can name anybody, so it writes nothing for the one it names.
    atStripe(stranger).metadata = { ...metadata, tenantId: other.tenantId };
    await sync(stranger);
    expect(told().at(-1)).toEqual(['invoice_mismatch', stranger]);
    expect(await fundingOf(other.db)).toEqual(before);
    expect(await remembered()).toEqual([{ alarms: [] }]);
  });

  it('an invoice of an organization that was deleted: told of, and no failure', async () => {
    // A refund or a dispute can come months later. An error would have Stripe send it for days.
    const { id: customer } = await rig.stripe.customers.create({ name: 'Deleted' });
    const metadata = { kind: 'advertising_funds', tenantId: newId(), chargeId: newId() };
    const orphan = (await rig.stripe.invoices.create({ customer, metadata })).id;
    const nothing = { tenantId: null, chargeId: null, booked: 0, state: null };
    expect(await sync(orphan)).toEqual(nothing);
    expect(alarms).toEqual([{ code: 'invoice_mismatch', tenantId: null, invoiceId: orphan }]);
  });
});
