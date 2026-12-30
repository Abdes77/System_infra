/**
 * The job `advertising.funds-closeout` (contract section 10), for a tenant without the feature key.
 * `B100` is a budget of 310.00: 220.00 for the 22 days that are left on 10 December.
 */
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookEntry, ledgerOf } from '../../../src/advertising/funds/book.ts';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import { paidDays } from '../../../src/advertising/funds/coverage.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import { CLOSEOUT_JOB, runCloseout, runFunds } from '../../../src/advertising/funds/job.ts';
import { openRefunds } from '../../../src/advertising/funds/refund-rows.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend, isSpendOpen, lastDays } from '../../../src/advertising/funds/spend.ts';
import { stopFunds } from '../../../src/advertising/funds/stop.ts';
import { type BudgetSharePort, registerBudgetShare } from '../../../src/advertising/share-port.ts';
import {
  Crash,
  change,
  chargesOf,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  fund,
  fundingOf,
  fundsRig,
  invoicesAt,
  jobContext,
  ledgerRows,
  leftOf,
  moneyBackAt,
  payableNow,
  receivedOf,
  refundRows,
  START,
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
const run = ({ db }: Pick<FundsTenant, 'db'>, deps: FundsDeps = keyOff()) =>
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
    const deps = { ...rig.deps(), platform: nobody } as FundsDeps;
    expect(await run({ db }, deps)).toBeUndefined();
    expect(reads.times).toBe(1);
  });
});

describe('funds closeout: the key stays away', () => {
  afterEach(() => registerBudgetShare(null as unknown as BudgetSharePort));

  /** To this many days and seconds after the first run without the key, which is at `START`. */
  const toDay = (days: number, seconds = 0) =>
    rig.setClock(new Date(START.getTime() + (days * DAY + seconds) * 1000));
  const inDays = (days: number) => new Date(START.getTime() + days * DAY * 1000);
  const markersOf = async (db: TenantDb) =>
    (await ledgerRows(db)).filter(([, key]) => /^key_o(n|ff):/.test(String(key)));
  const MARKER = ['adjusted', `key_off:${START.toISOString()}`, 0, 0, 0, null];
  const endsOf = async ({ tenantId }: FundsTenant) =>
    (await eventsOf(tenantId)).filter(({ payload }) => payload.cause === 'ended');
  /** Money put in by staff. */
  const gift = (db: TenantDb, mediaMinor: number) =>
    change(db, (tx) =>
      bookEntry(tx, {
        sourceKey: 'adjust:gift',
        kind: 'adjusted',
        mediaMinor,
        feeMinor: 0,
        taxMinor: 0,
        currency: 'EUR',
        accountId: null,
        day: '2026-12-05',
        chargeId: null,
        note: 'gift',
      }),
    );
  const ENDED = { topic: 'advertising.funds.lowered', payload: { cause: 'ended' } };
  /** 100 in force, and the key away since the first run at `START`. */
  async function away() {
    const tenant = await started();
    await run(tenant);
    expect(await markersOf(tenant.db)).toEqual([MARKER]);
    return tenant;
  }
  /** Collection ended this many days after the key went, once, and nothing went back yet. */
  async function expectEnded(tenant: FundsTenant, days = 7) {
    expect(await fundingOf(tenant.db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      wantedMinor: null,
      nextBudgetMinor: null,
      stoppedAt: inDays(days),
      refundAfter: inDays(days + 30),
    });
    expect(await endsOf(tenant)).toEqual([ENDED]);
    expect(await refundRows(tenant.db)).toEqual([]);
    expect(await markersOf(tenant.db)).toEqual([MARKER]);
  }
  /** What was left went back in one refund, and Stripe has the same as we. */
  async function expectPaidBack(tenant: FundsTenant, mediaMinor: number) {
    expect(await refundRows(tenant.db)).toMatchObject([
      { cause: 'stopped', state: 'done', mediaMinor },
    ]);
    expect(moneyBackAt(rig, tenant.customer).notes).toHaveLength(1);
    expect(await leftOf(tenant.db)).toBe(0);
    const { ours, stripes } = await wentBack(rig, tenant);
    expect(ours).toEqual(stripes);
  }

  it('six days end nothing, the seventh ends collection, and 30 days later the rest goes back once', async () => {
    const tenant = await started();
    const { db } = tenant;
    for (let day = 0; day <= 6; day += 1) {
      await toDay(day);
      expect(await run(tenant)).toBeUndefined();
      expect(await fundingOf(db)).toMatchObject({ renew: true, refundAfter: null });
      expect(await markersOf(db)).toEqual([MARKER]);
    }
    await toDay(7, -1);
    await run(tenant);
    expect(await fundingOf(db)).toMatchObject({ renew: true, budgetMinor: B100 });
    expect(await endsOf(tenant)).toEqual([]);
    await toDay(7);
    await run(tenant);
    await expectEnded(tenant);

    for (const [days, seconds] of [
      [8, 0],
      [37, -1],
    ] as const) {
      await toDay(days, seconds);
      await run(tenant);
      await expectEnded(tenant);
      expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
    }
    for (const days of [37, 38, 39]) {
      await toDay(days);
      await run(tenant);
      await expectPaidBack(tenant, REST);
    }
  });

  it('spending that is still open holds the money, as after any stop', async () => {
    const tenant = await away();
    const { db } = tenant;
    const spent = (day: string, spendMinor: number) =>
      change(db, (tx) => bookSpend(tx, { accountId: 'act_1', day, spendMinor, currency: 'EUR' }));
    await toDay(7);
    // Collection ends on 17 December at 12:00 UTC, on the 18th far ahead; that is not booked yet.
    await spent('2026-12-16', 2_000);
    await run(tenant);
    await expectEnded(tenant);
    await toDay(37);
    await run(tenant);
    await expectEnded(tenant);
    await spent('2026-12-17', 0);
    await run(tenant);
    await expectEnded(tenant);
    await spent('2026-12-18', 0);
    await run(tenant);
    await expectPaidBack(tenant, REST - 2_000);
  });

  it('lead finding that is still under way holds it too', async () => {
    const tenant = await away();
    let answer: 'open' | 'settled' = 'open';
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async () => answer,
    });
    await toDay(7);
    await run(tenant);
    await toDay(37);
    await run(tenant);
    await expectEnded(tenant);
    answer = 'settled';
    await toDay(38);
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });

  it('a job that did not run for 8 days ends it at its next run, not twice', async () => {
    const tenant = await away();
    for (const days of [8, 8, 9]) {
      await toDay(days);
      await run(tenant);
      await expectEnded(tenant, 8);
    }
  });

  it('workers at once give one marker, one end and one refund', async () => {
    const tenant = await started();
    const four = () => Promise.all([1, 2, 3, 4].map(() => run(tenant)));
    await four();
    expect(await markersOf(tenant.db)).toEqual([MARKER]);
    await toDay(7);
    await four();
    await expectEnded(tenant);
    await toDay(37);
    await four();
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });

  it('the other worker runs while the first is at void_marked', async () => {
    const tenant = await away();
    await toDay(7);
    await whileAt(
      'void_marked',
      (at) => run(tenant, keyOff(rig.deps(at))),
      () => run(tenant),
    );
    await expectEnded(tenant);
  });

  it('a kill at void_marked: ended once, and paid back once', async () => {
    const tenant = await away();
    await toDay(7);
    const process = new AbortController();
    const dying = rig.deps((point) => {
      if (point !== 'void_marked') return;
      process.abort();
      throw new Crash(point);
    });
    const ctx = { ...jobContext(tenant.db, process.signal), job: CLOSEOUT_JOB };
    await expect(runCloseout(ctx, keyOff(dying))).rejects.toThrow('(Crash)');
    await expectEnded(tenant);
    await toDay(8);
    await run(tenant);
    await expectEnded(tenant);
    await toDay(37);
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });

  it('the key is back while the run is under way: nothing is noted and nothing ends', async () => {
    const tenant = await started();
    /** Off when the run begins, on when it is asked again. */
    const returning = () => {
      let asked = 0;
      const platform = Object.assign(Object.create(platformApi()), {
        tenant_runtime: async (id: string) => {
          asked += 1;
          return (asked === 1 ? keyOff().platform : platformApi())?.tenant_runtime(id);
        },
      });
      return { ...rig.deps(), platform };
    };
    await run(tenant, returning());
    expect(await markersOf(tenant.db)).toEqual([]);
    await run(tenant);
    await toDay(7);
    await run(tenant, returning());
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: B100 });
    expect(await endsOf(tenant)).toEqual([]);
  });

  it('money of staff only: it ends too, and nothing of the gift goes back at Stripe', async () => {
    const tenant = await rig.tenant();
    const { db, customer } = tenant;
    await gift(db, 50_000);
    expect(await set(tenant, B100)).toMatchObject({ paid: true, chargeMinor: 0 });
    await run(tenant);
    await toDay(7);
    await run(tenant);
    await expectEnded(tenant);
    for (const days of [37, 38]) {
      await toDay(days);
      await run(tenant);
      expect(await fundingOf(db)).toMatchObject({ renew: false, refundAfter: null });
      expect(await refundRows(db)).toEqual([]);
      expect(moneyBackAt(rig, customer)).toEqual({ refunds: [], notes: [] });
      expect(await leftOf(db)).toBe(50_000);
    }
  });

  it('a tenant that was stopped before gets no marker, and keeps its day', async () => {
    const tenant = await started();
    await stopFunds(tenant.db, tenant.actor(), { refundNow: false }, rig.deps());
    for (const days of [1, 8, 9]) {
      await toDay(days);
      await run(tenant);
    }
    expect(await markersOf(tenant.db)).toEqual([]);
    expect(await fundingOf(tenant.db)).toMatchObject({
      stoppedAt: START,
      refundAfter: inDays(30),
    });
    expect(await endsOf(tenant)).toHaveLength(1);
  });

  it.each(['a charge', 'only money of staff'])(
    'the markers change no answer: a tenant with %s',
    async (what) => {
      const tenant = what === 'a charge' ? await started() : await rig.tenant();
      const { db } = tenant;
      if (what !== 'a charge') {
        await gift(db, 50_000);
        await fund(db, { renew: true });
      }
      await change(db, (tx) =>
        bookSpend(tx, { accountId: 'act_1', day: '2026-12-10', spendMinor: 700, currency: 'EUR' }),
      );
      const answers = () =>
        db.read(async (tx) => ({
          ledger: await ledgerOf(tx),
          december: await paidDays(tx, '2026-12', rig.now()),
          january: await paidDays(tx, '2027-01', rig.now()),
          lastDays: await lastDays(tx, rig.now()),
          isSpendOpen: await isSpendOpen(tx, rig.now()),
        }));
      const before = await answers();
      expect(before.december.days).toBeGreaterThan(0);
      expect(before.lastDays).toHaveLength(1);
      await run(tenant);
      expect(await answers()).toEqual(before);
      await runFunds(jobContext(db), rig.deps());
      expect((await markersOf(db)).map(([, key]) => String(key).split(':')[0])).toEqual([
        'key_off',
        'key_on',
      ]);
      expect(await answers()).toEqual(before);
    },
  );
});
