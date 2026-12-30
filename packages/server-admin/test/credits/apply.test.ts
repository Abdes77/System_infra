// Applying a month's service credits (T11CS03) against the Stripe stand-in: what is sent, once
// only (a repeat, a lost idempotency key), a found transaction, a mismatch, failures left to
// retry, the refusals, `applied_by`, and paging. Months of this file: 2020.
import { closeConnections, newTenantId } from '@erp/db/testing';
import type { StripeClient } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applyCredits,
  type CreditsDeps,
  CreditsError,
  computeCredits,
  readCreditMonth,
  readCreditRow,
  setHeld,
  setManualUptime,
} from '../../src/credits/index.ts';
import {
  asMigrator,
  clearMonths,
  creditsLock,
  fixedSource,
  newCustomer,
  plant,
  SLOW,
  STAFF,
  type StripeMock,
  standIn,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let mock: StripeMock;
let stripe: StripeClient;

beforeAll(async () => {
  ({ mock, stripe } = await standIn());
});
afterAll(async () => {
  await mock.close();
});

/** Tenants with a customer and one paid invoice of `fee` in `month` each. */
async function payers(
  month: string,
  fees: number[],
  currency = 'eur',
): Promise<[string, string][]> {
  const out: [string, string][] = [];
  for (const fee of fees) {
    const customer = await newCustomer(stripe);
    await plant(mock, { customer, amount_excluding_tax: fee, month, currency });
    out.push([newTenantId(), customer]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

const deps = (tenants: [string, string][], extra: CreditsDeps = {}): CreditsDeps => ({
  stripe,
  customers: new Map(tenants),
  source: fixedSource({}),
  ...extra,
});

/** Types the figure (98: 25 %) and computes the month. */
async function computed(month: string, tenants: [string, string][], pct = 98): Promise<void> {
  await setManualUptime(month, pct, 'test');
  const page = await computeCredits(month, {}, deps(tenants));
  expect(page.done).toBe(true);
}

const txnsOf = (customer: string) => mock.state.balanceTransactions.get(customer) ?? [];

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CreditsError);
    return (error as CreditsError).code;
  }
  throw new Error('expected a CreditsError');
}

describe('applyCredits', () => {
  it(
    'sends minus the credit with the month text, ids as metadata and the key; twice credits once; a found transaction is reused',
    async () => {
      const month = '2020-01';
      await clearMonths(month);
      const tenants = await payers(month, [10_000]);
      const [[tenant, customer]] = tenants as [[string, string]];
      await creditsLock(async () => {
        await computed(month, tenants);
        const first = await applyCredits(
          month,
          {},
          deps(tenants, { audit: { source: 'staff', staffId: STAFF } }),
        );
        expect(first).toEqual({ applied: 1, failed: [], done: true, next: null });
        const txns = txnsOf(customer);
        expect(txns).toHaveLength(1);
        expect(txns[0]).toMatchObject({
          amount: -2_500,
          currency: 'eur',
          description: 'Service credit 2020-01',
          metadata: { tenant_id: tenant, month },
        });
        expect(mock.state.customers.get(customer)?.balance).toBe(-2_500);
        const key = mock.state.idempotency.get(`credit:${tenant}:${month}`);
        expect(key).toBeDefined();
        // Only the amount, the currency, the month's text and the ids go to Stripe.
        const [, , params] = JSON.parse(key?.fingerprint as string) as [
          string,
          string,
          Record<string, unknown>,
        ];
        expect(params).toEqual({
          amount: '-2500',
          currency: 'eur',
          description: 'Service credit 2020-01',
          metadata: { tenant_id: tenant, month },
        });
        const row = await readCreditRow(tenant, month);
        expect(row).toMatchObject({ state: 'applied', creditMinor: 2_500 });
        expect(row?.appliedAt).not.toBeNull();
        const [stored] = await asMigrator<{ stripe_txn_id: string; applied_by: string }>(
          `select stripe_txn_id, applied_by::text as applied_by from platform.service_credits
            where tenant_id = $1::uuid and month = $2::date`,
          [tenant, `${month}-01`],
        );
        expect(stored).toEqual({ stripe_txn_id: txns[0]?.id, applied_by: STAFF });
        expect((await readCreditMonth(month))?.appliedAt).not.toBeNull();

        // Again: nothing left to apply, nothing sent.
        expect(await applyCredits(month, {}, deps(tenants))).toEqual({
          applied: 0,
          failed: [],
          done: true,
          next: null,
        });
        expect(txnsOf(customer)).toHaveLength(1);

        // More than 24 hours later Stripe has forgotten the key, and the row was left
        // `computed` (its update was lost): the transaction is found and reused.
        mock.state.idempotency.clear();
        await asMigrator(
          `update platform.service_credits set state = 'computed', stripe_txn_id = null,
                  applied_at = null, applied_by = null
            where tenant_id = $1::uuid and month = $2::date`,
          [tenant, `${month}-01`],
        );
        await asMigrator(
          'update platform.uptime_months set applied_at = null where month = $1::date',
          [`${month}-01`],
        );
        const again = await applyCredits(month, {}, deps(tenants));
        expect(again.applied).toBe(1);
        expect(txnsOf(customer)).toHaveLength(1);
        expect(mock.state.idempotency.size).toBe(0);
        const [reused] = await asMigrator<{ stripe_txn_id: string }>(
          `select stripe_txn_id from platform.service_credits
            where tenant_id = $1::uuid and month = $2::date`,
          [tenant, `${month}-01`],
        );
        expect(reused?.stripe_txn_id).toBe(txns[0]?.id);
        expect(mock.state.customers.get(customer)?.balance).toBe(-2_500);
      });
    },
    SLOW,
  );

  it(
    'refuses a found transaction of another amount (amount_mismatch) and leaves the row computed',
    async () => {
      const month = '2020-02';
      await clearMonths(month);
      const tenants = await payers(month, [10_000, 4_000]);
      const [[odd, oddCustomer], [fine]] = tenants as [[string, string], [string, string]];
      await creditsLock(async () => {
        await computed(month, tenants);
        await stripe.customers.createBalanceTransaction(oddCustomer, {
          amount: -100,
          currency: 'eur',
          metadata: { tenant_id: odd, month },
        });
        const page = await applyCredits(month, {}, deps(tenants));
        expect(page).toEqual({
          applied: 1,
          failed: [{ tenantId: odd, code: 'amount_mismatch' }],
          done: true,
          next: null,
        });
        expect(txnsOf(oddCustomer)).toHaveLength(1);
        expect((await readCreditRow(odd, month))?.state).toBe('computed');
        expect((await readCreditRow(fine, month))?.state).toBe('applied');
        expect((await readCreditMonth(month))?.appliedAt).toBeNull();
      });
    },
    SLOW,
  );

  it(
    'leaves a row whose Stripe call failed computed, and applies it on the next call',
    async () => {
      const month = '2020-03';
      await clearMonths(month);
      const tenants = await payers(month, [10_000]);
      const [[tenant, customer]] = tenants as [[string, string]];
      await creditsLock(async () => {
        await computed(month, tenants);
        await asMigrator(
          `update platform.service_credits set stripe_customer_id = 'cus_gone'
            where tenant_id = $1::uuid and month = $2::date`,
          [tenant, `${month}-01`],
        );
        const page = await applyCredits(month, {}, deps(tenants));
        expect(page.failed).toEqual([{ tenantId: tenant, code: 'resource_missing' }]);
        expect(page.applied).toBe(0);
        expect((await readCreditRow(tenant, month))?.state).toBe('computed');
        expect((await readCreditMonth(month))?.appliedAt).toBeNull();
        await asMigrator(
          `update platform.service_credits set stripe_customer_id = $3
            where tenant_id = $1::uuid and month = $2::date`,
          [tenant, `${month}-01`, customer],
        );
        expect((await applyCredits(month, {}, deps(tenants))).applied).toBe(1);
        expect((await readCreditMonth(month))?.appliedAt).not.toBeNull();
        expect(txnsOf(customer)).toHaveLength(1);
      });
    },
    SLOW,
  );

  it(
    'refuses a bad month, a month not computed and a held month',
    async () => {
      const month = '2020-04';
      await clearMonths(month);
      const tenants = await payers(month, [10_000]);
      const [[, customer]] = tenants as [[string, string]];
      expect(await codeOf(applyCredits('2020-4', {}, deps(tenants)))).toBe('invalid_month');
      await creditsLock(async () => {
        expect(await codeOf(applyCredits(month, {}, deps(tenants)))).toBe('not_computed');
        expect(await codeOf(setHeld(month, true))).toBe('not_found');
        await computed(month, tenants);
        expect((await setHeld(month, true)).held).toBe(true);
        expect(await codeOf(applyCredits(month, {}, deps(tenants)))).toBe('month_held');
        expect((await setHeld(month, false)).held).toBe(false);
        // A changed figure clears `computed_at`: compute again before applying.
        await setManualUptime(month, 90, 'corrected');
        expect(await codeOf(applyCredits(month, {}, deps(tenants)))).toBe('not_computed');
        expect(txnsOf(customer)).toHaveLength(0);
        await computeCredits(month, {}, deps(tenants));
        expect((await applyCredits(month, {}, deps(tenants))).applied).toBe(1);
        expect(txnsOf(customer)[0]?.amount).toBe(-5_000);
      });
    },
    SLOW,
  );

  it(
    'applies page by page in tenant order, the month applied only after the last page',
    async () => {
      const month = '2020-05';
      await clearMonths(month);
      const tenants = await payers(
        month,
        [1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000, 8_000, 9_000],
      );
      await creditsLock(async () => {
        await computed(month, tenants);
        let after: string | null = null;
        const cursors: string[] = [];
        let total = 0;
        for (;;) {
          const page = await applyCredits(
            month,
            { after, budgetMs: 0 },
            deps(tenants, { audit: { source: 'cli', staffId: STAFF } }),
          );
          total += page.applied;
          expect(page.failed).toEqual([]);
          if (page.done) break;
          expect(page.applied).toBe(4);
          expect((await readCreditMonth(month))?.appliedAt).toBeNull();
          cursors.push(page.next as string);
          after = page.next;
        }
        expect(total).toBe(9);
        expect(cursors).toEqual([tenants[3]?.[0], tenants[7]?.[0]]);
        expect((await readCreditMonth(month))?.appliedAt).not.toBeNull();
        for (const [, customer] of tenants) expect(txnsOf(customer)).toHaveLength(1);
      });
    },
    SLOW,
  );
});
