/**
 * The job `advertising.funds-closeout` (contract section 10), for a tenant without the feature key.
 * `B100` is a budget of 310.00: 220.00 for the 22 days that are left on 10 December.
 */
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { createTestTenant } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import { CLOSEOUT_JOB, type JobDeps, runCloseout } from '../../../src/advertising/funds/job.ts';
import { openRefunds } from '../../../src/advertising/funds/refund-rows.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { stopFunds } from '../../../src/advertising/funds/stop.ts';
import {
  chargesOf,
  type FundsRig,
  type FundsTenant,
  fundingOf,
  fundsRig,
  invoicesAt,
  jobContext,
  leftOf,
  moneyBackAt,
  payableNow,
  receivedOf,
  refundRows,
  START,
  wentBack,
  withCall,
} from './support.ts';

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(async () => {
  await rig.close();
});

const B100 = 31_000;
const B200 = 62_000;
const REST = 22_000;
const DAY = 86_400;

/** The dependencies of a tenant whose key was taken away. */
const keyOff = (deps: FundsDeps = rig.deps()): FundsDeps => ({
  ...deps,
  platform: Object.assign(Object.create(platformApi()), {
    tenant_runtime: async (id: string) => ({
      ...(await platformApi().tenant_runtime(id)),
      features: ['core'],
    }),
  }),
});
const run = ({ db }: Pick<FundsTenant, 'db'>, deps: JobDeps = keyOff()) =>
  runCloseout({ ...jobContext(db), job: CLOSEOUT_JOB }, deps);
const set = (tenant: FundsTenant, budgetMinor: number) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());
async function started() {
  const tenant = await rig.tenant();
  expect(await set(tenant, B100)).toMatchObject({ paid: true });
  return tenant;
}
/** The same with an open invoice for a raise to 200. */
async function withUnpaid() {
  const tenant = await started();
  await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
  expect(await set(tenant, B200)).toMatchObject({ paid: false });
  return tenant;
}
const statesOf = async ({ db }: FundsTenant) =>
  (await chargesOf(db)).map(({ purpose, state, tries }) => [purpose, state, tries]);
/** `deps` whose Stripe notes every call of this method. */
function noting(path: `${string}.${string}`) {
  const calls: unknown[] = [];
  const stripe = withCall(rig.stripe, path, (call, args) => {
    calls.push(args[0]);
    return call(...args);
  });
  return { calls, deps: keyOff({ ...rig.deps(), stripe }) };
}
/** A context that counts its reads. */
function countedReads(tenantId: string) {
  const reads = { times: 0 };
  const db = getTenantDb(tenantId);
  const counting = {
    tenantId,
    read: (...args: Parameters<TenantDb['read']>) => {
      reads.times += 1;
      return db.read(...args);
    },
  } as TenantDb;
  return { reads, db: counting };
}

describe('funds closeout', () => {
  it('a payment nobody told of is booked', async () => {
    const tenant = await withUnpaid();
    const invoiceId = (await chargesOf(tenant.db)).at(-1)?.stripeInvoiceId;
    await rig.control(`/mock/invoices/${invoiceId}/pay`);
    await rig.advance(900);
    await run(tenant);
    expect((await receivedOf(tenant.db))[0]).toBe(2 * REST);
  });

  it('a payment of the last minutes too, before anything is voided', async () => {
    const tenant = await withUnpaid();
    const invoiceId = (await chargesOf(tenant.db)).at(-1)?.stripeInvoiceId;
    await rig.control(`/mock/invoices/${invoiceId}/pay`);
    await run(tenant);
    expect((await receivedOf(tenant.db))[0]).toBe(2 * REST);
    expect((await chargesOf(tenant.db)).map(({ state }) => state)).toEqual(['paid', 'paid']);
  });

  it('what is unpaid is voided, at Stripe too; no try and no renewal, though both are due', async () => {
    const tenant = await withUnpaid();
    await rig.setClock('2026-12-27T08:00:00Z');
    const { calls, deps } = noting('invoices.pay');
    await run(tenant, deps);
    expect(calls).toEqual([]);
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', 1],
      ['raise', 'void', 1],
    ]);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(await tenant.db.read(unsettledVoids)).toEqual([]);
    expect(await invoicesAt(rig.stripe, tenant.customer)).toHaveLength(2);
    // Only the key is gone: nobody stopped, so nothing is due back.
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, refundAfter: null });
  });

  it('a first charge nobody paid for 14 days ends collection, as with the key', async () => {
    const tenant = await rig.tenant();
    await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
    expect(await set(tenant, B100)).toMatchObject({ paid: false });
    await rig.advance(14 * DAY);
    await run(tenant);
    expect(await statesOf(tenant)).toEqual([['first', 'void', 1]]);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, stoppedAt: rig.now() });
  });

  it('stopped, begun again, not paid, and then without the key: what was left still goes back', async () => {
    const tenant = await started();
    const { db, customer } = tenant;
    await stopFunds(db, tenant.actor(), { refundNow: true }, rig.deps());
    await rig.advance(DAY);
    await rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
    expect(await set(tenant, B200)).toMatchObject({ paid: false });
    await run(tenant);
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', 1],
      ['first', 'void', 1],
    ]);
    // Nothing is in force and nothing can be paid any more, so collection is over.
    expect(await fundingOf(db)).toMatchObject({ renew: false, stoppedAt: rig.now() });
    await rig.advance(30 * DAY - 1);
    await run(tenant);
    expect(await refundRows(db)).toEqual([]);
    await rig.advance(1);
    await run(tenant);
    expect(await refundRows(db)).toMatchObject([{ cause: 'stopped', mediaMinor: REST }]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    expect(await leftOf(db)).toBe(0);
  });

  it('what is left of a stopped tenant goes back on its day, once', async () => {
    const tenant = await started();
    const { db, customer } = tenant;
    await stopFunds(db, tenant.actor(), { refundNow: true }, rig.deps());
    await rig.advance(7 * DAY - 1);
    await run(tenant);
    expect(await refundRows(db)).toEqual([]);
    for (let day = 0; day < 3; day += 1) {
      await rig.advance(DAY);
      expect(await run(tenant)).toBeUndefined();
    }
    expect(await refundRows(db)).toMatchObject([{ cause: 'asked', mediaMinor: REST }]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    expect(await leftOf(db)).toBe(0);
  });

  it('a refund that waits at Stripe is followed to its end', async () => {
    const tenant = await started();
    const { db, customer } = tenant;
    await stopFunds(db, tenant.actor(), { refundNow: true }, rig.deps());
    await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    await rig.advance(7 * DAY);
    await run(tenant);
    const [waiting] = await refundRows(db);
    expect(waiting).toMatchObject({ state: 'waiting' });
    await rig.control(`/mock/refunds/${waiting?.stripeRefundId}/succeed`);
    await rig.advance(DAY);
    await run(tenant);
    expect(await db.read(openRefunds)).toEqual([]);
    const { ours, stripes } = await wentBack(rig, tenant);
    expect(ours).toEqual(stripes);
  });

  it('a paid invoice is read at every daily run, also at one that comes a little early', async () => {
    const tenant = await started();
    const { calls, deps } = noting('invoicePayments.list');
    for (const seconds of [DAY, DAY - 30, DAY - 30, 60]) {
      await rig.advance(seconds);
      await run(tenant, deps);
    }
    const paid = calls.filter((one) => (one as Stripe.InvoicePaymentListParams).status === 'paid');
    expect(paid).toHaveLength(3);
  });

  it('an error names the job and its class', async () => {
    const tenant = await withUnpaid();
    const stripe = withCall(rig.stripe, 'invoices.retrieve', () => {
      throw new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'silent' });
    });
    await expect(run(tenant, keyOff({ ...rig.deps(), stripe }))).rejects.toThrow(
      new Error(`${CLOSEOUT_JOB}: an item failed (StripeConnectionError)`),
    );
  });

  it('a tenant that has the key: one read, and everything stays as it is', async () => {
    const tenant = await withUnpaid();
    await rig.setClock('2026-12-27T08:00:00Z');
    const before = await statesOf(tenant);
    const { reads, db } = countedReads(tenant.tenantId);
    expect(await run({ db }, rig.deps())).toBeUndefined();
    expect(reads.times).toBe(1);
    expect(await statesOf(tenant)).toEqual(before);
  });

  it('a tenant that never used advertising: one read, and nobody else is asked', async () => {
    const { tenantId } = await createTestTenant();
    const { reads, db } = countedReads(tenantId);
    const nobody = new Proxy({}, { get: () => () => Promise.reject(new Error('asked')) });
    const deps = { ...rig.deps(), platform: nobody } as JobDeps;
    expect(await run({ db }, deps)).toBeUndefined();
    expect(reads.times).toBe(1);
  });
});
