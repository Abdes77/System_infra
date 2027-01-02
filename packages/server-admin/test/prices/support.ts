// What the tests of `src/prices` share: a stand-in of Stripe per file, the staff's database with places
// where the process dies, and counts of what there is. The plans are those of `linedPlan`, which are
// retired at the end, not deleted: a plan with lines cannot be.
import { AsyncLocalStorage } from 'node:async_hooks';
import { type AuthDb, authDb, type PlanPrice } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { expect } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { linedPlan, retirePlans } from '../../../server/test/billing/price-lines.ts';
import { PriceError, type PriceErrorCode } from '../../src/prices/index.ts';
import type { PriceToMake, WriteLine } from '../../src/prices/make.ts';
import { sql } from '../plans/support.ts';

export const STAFF = newId();

export interface Stand {
  mock: StripeMock;
  stripe: StripeClient;
  db: AuthDb;
  /** Requests to Stripe that were made from inside a transaction. */
  within: string[];
  /** A plan; with `sold` it has a Stripe price with its lookup key, on a product of its own. */
  plan(sold?: { amount?: number; [field: string]: unknown }): Promise<string>;
  close(): Promise<void>;
}

export async function stand(): Promise<Stand> {
  const mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  const stripe = createStripeClient({ mockUrl: mock.url });
  const real = authDb('admin');
  const inside = new AsyncLocalStorage<true>();
  const within: string[] = [];
  stripe.on('request', (r: { method: string; path: string }) => {
    if (inside.getStore()) within.push(`${r.method} ${r.path}`);
  });
  const db: AuthDb = {
    query: (text, params) => real.query(text, params),
    transaction: (fn) => real.transaction((tx) => inside.run(true, () => fn(tx))),
  };
  return {
    mock,
    stripe,
    db,
    within,
    async plan(sold) {
      const { key } = await linedPlan({ mock, stripe }, 'mk');
      if (sold) {
        const { amount = 900, ...fields } = sold;
        const price = mock.addPrice({
          lookup_key: key,
          unit_amount: amount,
          tax_behavior: 'exclusive',
        });
        Object.assign(mock.state.prices.get(price.id) as object, fields);
      }
      return key;
    },
    async close() {
      await retirePlans();
      await mock.close();
      await closeConnections();
    },
  };
}

export const DIED = 'the process died';

/** The database of a process that dies before, or directly after, its `nth` transaction. */
export function dying(db: AuthDb, nth: number, when: 'before' | 'after'): AuthDb {
  let count = 0;
  return {
    query: (text, params) => db.query(text, params),
    transaction: async (fn) => {
      count += 1;
      if (count === nth && when === 'before') throw new Error(DIED);
      const result = await db.transaction(fn);
      if (count === nth) throw new Error(DIED);
      return result;
    },
  };
}

/** A price to make; 9.00 euros a month without tax unless said otherwise. */
export const toMake = (planKey: string, fields: Partial<PriceToMake> = {}): PriceToMake => ({
  id: newId(),
  planKey,
  currency: 'EUR',
  amountMinor: 900,
  interval: 'month',
  tax: 'exclusive',
  ...fields,
});

/** A writer, and what it was told. */
export function writer(): { by: WriteLine; told: { line: PlanPrice; repeated: boolean }[] } {
  const told: { line: PlanPrice; repeated: boolean }[] = [];
  const by: WriteLine = {
    staffId: STAFF,
    written: async (_tx, line, repeated) => {
      told.push({ line, repeated });
    },
  };
  return { by, told };
}

export const linesOf = (planKey: string) =>
  sql<{ id: string; stripe_price_id: string | null; in_use: boolean; created_by: string | null }>(
    `select id, stripe_price_id, in_use, created_by from platform.plan_prices
      where plan_key = $1 order by created_at, id`,
    [planKey],
  );

/** Every price at the stand-in that carries this line's id. */
export const stripePricesOf = (mock: StripeMock, lineId: string) =>
  [...mock.state.prices.values()].filter((p) => p.metadata?.planPriceId === lineId);

/** That many newer prices on the product, so that an older one is not on the first page of the list. */
export function crowd(mock: StripeMock, product: string, count = 120): void {
  const like = [...mock.state.prices.values()][0];
  for (let i = 0; i < count; i += 1) {
    const id = `price_crowd_${newId()}`;
    mock.state.prices.set(id, {
      ...like,
      unit_amount: 900,
      id,
      product,
      lookup_key: null,
      metadata: {},
      created: Math.floor(Date.now() / 1000) + 60,
    });
  }
}

/** The work is refused with this code. */
export async function refused(work: Promise<unknown>, code: PriceErrorCode): Promise<void> {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(PriceError);
  expect((error as PriceError).code).toBe(code);
}
