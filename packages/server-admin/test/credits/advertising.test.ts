// Service credits leave advertising invoices out (Q41.526): they are no fee of the subscription.
// Month of this file: 2013-03.
import { closeConnections, newTenantId } from '@erp/db/testing';
import type { StripeClient } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { computeCredits, readCreditRow } from '../../src/credits/index.ts';
import {
  clearMonths,
  creditsLock,
  fixedSource,
  inMonth,
  newCustomer,
  plant,
  SLOW,
  type StripeMock,
  standIn,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const MONTH = '2013-03';
let mock: StripeMock;
let stripe: StripeClient;

beforeAll(async () => {
  ({ mock, stripe } = await standIn());
});
afterAll(async () => {
  await mock.close();
});

/** The stand-in's time in seconds; null: the real time. */
const setClock = (now: number | null) =>
  fetch(`${mock.url}/mock/clock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ now }),
  });

/** A paid one-off invoice of the month, with these metadata. */
async function paidInvoice(customer: string, amount: number, metadata: Record<string, string>) {
  await setClock(inMonth(MONTH));
  try {
    const { id } = await stripe.invoices.create({ customer, currency: 'eur', metadata });
    await stripe.invoiceItems.create({ customer, invoice: id, amount, currency: 'eur' });
    await stripe.invoices.finalizeInvoice(id);
    const res = await fetch(`${mock.url}/mock/invoices/${id}/pay`, { method: 'POST' });
    if (res.status !== 200) throw new Error(`paidInvoice: HTTP ${res.status}`);
    return await stripe.invoices.retrieve(id);
  } finally {
    await setClock(null);
  }
}

describe('service credits: advertising invoices', () => {
  it(
    'the same credit with and without a paid advertising invoice in the month',
    async () => {
      await clearMonths(MONTH);
      const names = ['without', 'with', 'other', 'only'] as const;
      const tenants = await Promise.all(
        names.map(async (name) => {
          const customer = await newCustomer(stripe);
          return { name, id: newTenantId(), customer };
        }),
      );
      for (const { name, customer } of tenants) {
        if (name === 'only') continue;
        await plant(mock, { customer, amount_excluding_tax: 10_000, month: MONTH });
      }
      const [, both, other, only] = tenants as [
        (typeof tenants)[0],
        (typeof tenants)[0],
        (typeof tenants)[0],
        (typeof tenants)[0],
      ];
      for (const { customer } of [both, only]) {
        const kind = 'advertising_funds';
        const invoice = await paidInvoice(customer, 115_000, { kind });
        expect(invoice).toMatchObject({ status: 'paid', created: inMonth(MONTH) });
      }
      // Only this kind is left out: another one-off invoice counts as before.
      await paidInvoice(other.customer, 2_000, { kind: 'something_else' });

      const rows = await creditsLock(async () => {
        const page = await computeCredits(
          MONTH,
          {},
          {
            stripe,
            customers: new Map(tenants.map(({ id, customer }) => [id, customer])),
            source: fixedSource({ [MONTH]: 98 }),
          },
        );
        expect(page).toMatchObject({ done: true, failed: [] });
        return Promise.all(tenants.map(({ id }) => readCreditRow(id, MONTH)));
      });
      const figures = rows.map((row) => [row?.feeMinor, row?.creditMinor, row?.state]);
      expect(figures).toEqual([
        [10_000, 2_500, 'computed'],
        [10_000, 2_500, 'computed'],
        [12_000, 3_000, 'computed'],
        [0, 0, 'none'],
      ]);
    },
    SLOW,
  );
});
