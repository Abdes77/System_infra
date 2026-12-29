// Calls at the same time on one month (T11CS03): the month lock spans the Stripe calls, so a
// waive, a computation or a second apply waits for an apply to end, and each credit is sent once.
// A schedule change clears `computed_at` of every month not yet applied. Months: 2019.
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
  readSchedule,
  setManualUptime,
  waiveCredit,
  withMonthLock,
  writeSchedule,
} from '../../src/credits/index.ts';
import {
  clearMonths,
  creditsLock,
  DEFAULT_BANDS,
  fixedSource,
  gatedStripe,
  newCustomer,
  plant,
  SLOW,
  type StripeMock,
  settled,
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

async function payers(month: string, count: number): Promise<[string, string][]> {
  const out: [string, string][] = [];
  for (let i = 0; i < count; i++) {
    const customer = await newCustomer(stripe);
    await plant(mock, { customer, amount_excluding_tax: 10_000, month });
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

async function computed(month: string, tenants: [string, string][]): Promise<void> {
  await setManualUptime(month, 98, 'test');
  expect((await computeCredits(month, {}, deps(tenants))).done).toBe(true);
}

const txnsOf = (customer: string) => mock.state.balanceTransactions.get(customer) ?? [];

describe('one month at a time', () => {
  it(
    'a waive during an apply waits and finds the credit applied',
    async () => {
      const month = '2019-01';
      await clearMonths(month);
      const tenants = await payers(month, 2);
      const [, [last, lastCustomer]] = tenants as [[string, string], [string, string]];
      await creditsLock(async () => {
        await computed(month, tenants);
        const gated = gatedStripe(stripe);
        const apply = applyCredits(month, {}, deps(tenants, { stripe: gated.client }));
        await gated.arrived;
        const waive = waiveCredit(last, month, 'goodwill');
        expect(await settled(waive)).toBe(false);
        gated.release();
        expect((await apply).applied).toBe(2);
        await expect(waive).rejects.toMatchObject({ code: 'not_waivable' });
        expect((await readCreditRow(last, month))?.state).toBe('applied');
        expect(txnsOf(lastCustomer)).toHaveLength(1);
      });
    },
    SLOW,
  );

  it(
    'a computation during an apply waits and leaves the applied rows as they are',
    async () => {
      const month = '2019-02';
      await clearMonths(month);
      const tenants = await payers(month, 2);
      await creditsLock(async () => {
        await setManualUptime(month, 98, 'test');
        expect((await computeCredits(month, {}, deps(tenants))).done).toBe(true);
        const gated = gatedStripe(stripe);
        const apply = applyCredits(month, {}, deps(tenants, { stripe: gated.client }));
        await gated.arrived;
        const compute = computeCredits(month, {}, deps(tenants));
        expect(await settled(compute)).toBe(false);
        gated.release();
        expect((await apply).applied).toBe(2);
        const page = await compute;
        expect(page.done).toBe(true);
        expect(page.month.computedAt).not.toBeNull();
        for (const [tenant, customer] of tenants) {
          expect(await readCreditRow(tenant, month)).toMatchObject({
            state: 'applied',
            creditMinor: 2_500,
          });
          expect(txnsOf(customer)).toHaveLength(1);
        }
        // Nothing is left to apply.
        expect((await applyCredits(month, {}, deps(tenants))).applied).toBe(0);
      });
    },
    SLOW,
  );

  it(
    'two applies at once send one transaction per tenant',
    async () => {
      const month = '2019-03';
      await clearMonths(month);
      const tenants = await payers(month, 5);
      await creditsLock(async () => {
        await computed(month, tenants);
        const [a, b] = await Promise.all([
          applyCredits(month, {}, deps(tenants)),
          applyCredits(month, {}, deps(tenants)),
        ]);
        expect(a.applied + b.applied).toBe(5);
        expect([a.applied, b.applied].sort()).toEqual([0, 5]);
        for (const [, customer] of tenants) {
          expect(txnsOf(customer)).toHaveLength(1);
          expect(mock.state.customers.get(customer)?.balance).toBe(-2_500);
        }
      });
    },
    SLOW,
  );

  it(
    'writeSchedule clears computed_at of the months not applied and refuses bad bands',
    async () => {
      const open = '2019-04';
      const done = '2019-05';
      await clearMonths(open, done);
      const tenants = await payers(open, 1);
      const others = await payers(done, 1);
      await creditsLock(async () => {
        await computed(open, tenants);
        await computed(done, others);
        expect((await applyCredits(done, {}, deps(others))).applied).toBe(1);
        const before = await readCreditMonth(done);
        const bands = [
          { belowPct: 99.95, creditPct: 5 },
          { belowPct: 98.5, creditPct: 30 },
          { belowPct: 9.5, creditPct: 50 }, // as text it would stand first
        ];
        expect(await writeSchedule(bands)).toEqual(bands);
        expect(await readSchedule()).toEqual(bands);
        expect((await readCreditMonth(open))?.computedAt).toBeNull();
        expect((await readCreditMonth(done))?.computedAt).toBe(before?.computedAt);
        // The next computation follows the new bands; the applied month keeps its credits.
        await computeCredits(open, {}, deps(tenants));
        expect((await readCreditRow(tenants[0]?.[0] as string, open))?.creditPct).toBe(30);
        expect((await readCreditRow(others[0]?.[0] as string, done))?.creditPct).toBe(25);
        await expect(
          writeSchedule([
            { belowPct: 99, creditPct: 10 },
            { belowPct: 95, creditPct: 5 },
          ]),
        ).rejects.toSatisfy(
          (e: unknown) =>
            e instanceof CreditsError &&
            e.code === 'invalid_bands' &&
            e.issues?.[0]?.code === 'credit_not_ascending',
        );
        expect(await readSchedule()).toEqual(bands);
        expect(await writeSchedule(DEFAULT_BANDS)).toEqual(DEFAULT_BANDS);
      });
    },
    SLOW,
  );

  it(
    'writeSchedule also takes the lock of a month that opened while it waited',
    async () => {
      const first = '2019-06';
      const later = '2019-07';
      await clearMonths(first, later);
      const tenants = await payers(later, 1);
      await creditsLock(async () => {
        await setManualUptime(first, 98, 'test');
        // Holds a month lock until `release` (a transaction of its own).
        const hold = async (month: string) => {
          let release!: () => void;
          const gate = new Promise<void>((done) => {
            release = done;
          });
          let held!: () => void;
          const taken = new Promise<void>((done) => {
            held = done;
          });
          const ended = withMonthLock(month, async () => {
            held();
            await gate;
          });
          await taken;
          return { release, ended };
        };
        const a = await hold(first);
        let b: Awaited<ReturnType<typeof hold>> | undefined;
        const write = writeSchedule([
          { belowPct: 99.95, creditPct: 5 },
          { belowPct: 98.5, creditPct: 30 },
        ]);
        try {
          // It read the open months and waits for the lock of the first.
          expect(await settled(write)).toBe(false);
          // Another month opens and is computed under the bands still in place.
          await setManualUptime(later, 98, 'test');
          expect((await computeCredits(later, {}, deps(tenants))).done).toBe(true);
          b = await hold(later);
          a.release();
          await a.ended;
          // It must not touch the new month without its lock.
          expect(await settled(write)).toBe(false);
          expect((await readCreditMonth(later))?.computedAt).not.toBeNull();
        } finally {
          a.release();
          b?.release();
          await Promise.allSettled([a.ended, b?.ended, write]);
        }
        await write;
        expect((await readCreditMonth(later))?.computedAt).toBeNull();
        expect((await readCreditMonth(first))?.computedAt).toBeNull();
      });
    },
    SLOW,
  );
});
