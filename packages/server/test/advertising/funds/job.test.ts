/**
 * The job `advertising.funds` (Q41.518, contract section 10). `100` is a budget of 310.00, which is
 * 10.00 a day: 220.00 for the 22 days that are left on 10 December.
 */
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, grantTenantFeature } from '@erp/db/testing';
import { registeredJobs, registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { inForce } from '../../../src/advertising/funds/amounts.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import {
  type ChargeRow,
  chargeOf,
  insertCharge,
  saveCharge,
  unsettledVoids,
} from '../../../src/advertising/funds/charges.ts';
import {
  FUNDS_FEATURE,
  type FundsDeps,
  type FundsPoint,
} from '../../../src/advertising/funds/deps.ts';
import { markVoid } from '../../../src/advertising/funds/invoice.ts';
import {
  CLOSEOUT_JOB,
  registerFundsJobs,
  runCloseout,
  runFunds,
} from '../../../src/advertising/funds/job.ts';
import { makeRenewal } from '../../../src/advertising/funds/renewal.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import {
  Crash,
  change,
  chargesOf,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fund,
  fundingOf,
  fundsRig,
  invoicesAt,
  jobContext,
  ledgerRows,
  payableNow,
  receivedOf,
  refundRows,
  START,
  setCustomer,
  switchOff,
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
const B300 = 93_000;
/** The media of the 22 days, for each 100. */
const REST = 22_000;
const MINUTE = 60;
const DAY = 86_400;
const RENEWAL_DAY = '2026-12-27T08:00:00Z';

const set = (tenant: FundsTenant, budgetMinor: number, deps = rig.deps()) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, deps);
const run = ({ db }: Pick<FundsTenant, 'db'>, deps: FundsDeps = rig.deps()) =>
  runFunds(jobContext(db), deps);
const decline = ({ customer }: FundsTenant) =>
  rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
const payOnPage = (id: string | null | undefined) => rig.control(`/mock/invoices/${id}/pay`);
const last = async ({ db }: FundsTenant) => (await chargesOf(db)).at(-1) as ChargeRow;
const statesOf = async ({ db }: FundsTenant) =>
  (await chargesOf(db)).map(({ purpose, state, mediaMinor }) => [purpose, state, mediaMinor]);
const mediaOf = async ({ db }: FundsTenant) => (await receivedOf(db))[0];
const paymentsOf = async ({ customer }: FundsTenant) =>
  (await invoicesAt(rig.stripe, customer)).reduce((sum, { payments }) => sum + payments, 0);

/** 100 in force and paid on 10 December. */
async function started() {
  const tenant = await rig.tenant();
  expect(await set(tenant, B100)).toMatchObject({ paid: true });
  return tenant;
}
/** The same with an unpaid charge for this budget, whose invoice is open. */
async function withUnpaid(tenant: FundsTenant, budgetMinor: number) {
  await decline(tenant);
  expect(await set(tenant, budgetMinor)).toMatchObject({ paid: false });
  return last(tenant);
}
/** On 27 December, with a raise to 200 not paid: the renewal for January replaces it. */
async function toRenew() {
  const tenant = await started();
  await rig.setClock(RENEWAL_DAY);
  await withUnpaid(tenant, B200);
  await rig.advance(15 * MINUTE);
  return tenant;
}
/** What becomes of `toRenew`: one renewal at the budget wanted, paid once. */
async function expectRenewed(tenant: FundsTenant) {
  expect(await statesOf(tenant)).toEqual([
    ['first', 'paid', REST],
    ['raise', 'void', 5_000],
    ['renewal', 'paid', B200],
  ]);
  expect(await mediaOf(tenant)).toBe(REST + B200);
  expect(await paymentsOf(tenant)).toBe(2);
  expect(payableNow(rig, tenant.customer)).toBe(0);
  expect(await tenant.db.read(unsettledVoids)).toEqual([]);
  expect(await fundingOf(tenant.db)).toMatchObject({
    budgetMinor: B100,
    nextBudgetMinor: B200,
    nextFrom: '2027-01',
  });
}

/** `deps` that count the readings of each invoice, one for each sync, and may take time for it. */
function counted(onCall: () => void = () => {}) {
  const syncs: string[] = [];
  const reading = withCall(rig.stripe, 'invoices.retrieve', (call, args) => {
    onCall();
    return call(...args);
  });
  const stripe = withCall(reading, 'invoicePayments.list', (call, args) => {
    onCall();
    const { invoice, status } = args[0] as Stripe.InvoicePaymentListParams;
    if (status === 'paid') syncs.push(invoice as string);
    return call(...args);
  });
  return { syncs, deps: { ...rig.deps(), stripe } };
}
/** `deps` in which Stripe never answers a call of this method that `isMeant` picks. */
const silent = (path: `${string}.${string}`, isMeant = (_id: unknown) => true): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, (call, args) => {
    if (!isMeant(args[0])) return call(...args);
    throw new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'silent' });
  }),
});
const SILENT = 'advertising.funds: an item failed (StripeConnectionError)';

/** A raise with a draft at Stripe that nobody tries, or a paid one with a refund under way. */
async function invoiced(tenant: FundsTenant, kind: 'unpaid' | 'refund') {
  const { db, customer, tenantId } = tenant;
  const { charge } = await change(db, (tx) =>
    insertCharge(
      tx,
      {
        purpose: 'raise',
        month: '2026-12',
        throughMonth: '2026-12',
        budgetMinor: B100,
        mediaMinor: 10_000,
        feeBp: 1_500,
        currency: 'EUR',
      },
      rig.now(),
    ),
  );
  const { id } = await rig.stripe.invoices.create({
    customer,
    currency: 'eur',
    metadata: { kind: 'advertising_funds', tenantId, chargeId: charge.id },
  });
  await change(db, async (tx) => {
    const state = kind === 'unpaid' ? 'open' : 'paid';
    await saveCharge(tx, charge.id, { state, nextAt: null, stripeInvoiceId: id });
    if (kind === 'unpaid') return;
    await bookEntry(tx, {
      sourceKey: `paid:${id}`,
      kind: 'received',
      mediaMinor: 10_000,
      feeMinor: 1_500,
      taxMinor: 0,
      currency: 'EUR',
      accountId: null,
      day: null,
      chargeId: charge.id,
      note: null,
    });
    await tx.query(
      `insert into tenant.ads_refunds (tenant_id, id, charge_id, media_minor, fee_minor, tax_minor,
         currency, cause, via, refund_minor, credit_minor, state)
       values ($1::uuid, $2::uuid, $3::uuid, 0, 0, 0, 'EUR', 'staff', 'refund', 0, 0, 'waiting')`,
      [tx.tenantId, newId(), charge.id],
    );
  });
  return { chargeId: charge.id, invoiceId: id };
}
const rowOf = (db: TenantDb, id: string) => db.read((tx) => chargeOf(tx, id));

describe('funds job: phases', () => {
  it('both jobs are registered once: one every 15 minutes with its key, one a day for all', () => {
    resetJobs();
    try {
      registerFundsJobs();
      registerFundsJobs();
      expect(registeredJobs()).toMatchObject([
        { name: 'advertising.funds', queue: 'automation', feature: 'advertising.funds' },
        { name: 'advertising.funds-closeout', queue: 'automation', feature: 'core' },
      ]);
      expect(registeredSchedules()).toMatchObject([
        { name: 'advertising.funds', everySeconds: 900 },
        { name: 'advertising.funds-closeout', everySeconds: 86_400 },
      ]);
    } finally {
      resetJobs();
    }
  });

  it('a tenant that never used advertising costs one read, and nobody else is asked', async () => {
    const { tenantId } = await createTestTenant();
    let reads = 0;
    const ctx = jobContext({
      tenantId,
      read: (...args: Parameters<TenantDb['read']>) => {
        reads += 1;
        return getTenantDb(tenantId).read(...args);
      },
    } as TenantDb);
    const nobody = new Proxy({}, { get: () => () => Promise.reject(new Error('asked')) });
    expect(await runFunds(ctx, { ...rig.deps(), platform: nobody } as FundsDeps)).toBeUndefined();
    expect(reads).toBe(1);
  });

  it('1: an invoice paid on the page is found without an event, 15 minutes after the last look', async () => {
    const tenant = await rig.tenant();
    const { stripeInvoiceId } = await withUnpaid(tenant, B100);
    await run(tenant);
    await payOnPage(stripeInvoiceId);
    await rig.advance(15 * MINUTE - 1);
    await run(tenant);
    expect(await mediaOf(tenant)).toBe(0);
    await rig.advance(1);
    await run(tenant);
    expect(await mediaOf(tenant)).toBe(REST);
    expect(await fundingOf(tenant.db)).toMatchObject({ budgetMinor: B100 });
  });

  it('2: a try is made when it is due, not before', async () => {
    const tenant = await rig.tenant();
    await withUnpaid(tenant, B100);
    await rig.advance(DAY - 1);
    await run(tenant);
    expect(await last(tenant)).toMatchObject({ state: 'failed', tries: 1 });
    await rig.advance(1);
    await run(tenant);
    expect(await last(tenant)).toMatchObject({ state: 'paid', tries: 2 });
  });

  it('2: what is unpaid without renewal is voided, at Stripe too', async () => {
    const tenant = await rig.tenant();
    await withUnpaid(tenant, B100);
    await fund(tenant.db, { renew: false });
    await run(tenant);
    expect(await last(tenant)).toMatchObject({ state: 'void', nextAt: null, tries: 1 });
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('3: the renewal is made, tried and paid in one run; the next runs do nothing', async () => {
    const tenant = await toRenew();
    expect(await run(tenant)).toBeUndefined();
    await expectRenewed(tenant);
    const before = await statesOf(tenant);
    const events = await eventsOf(tenant.tenantId);
    for (const day of ['2026-12-27T08:30:00Z', '2026-12-31T23:59:59Z', '2027-01-01T00:00:00Z']) {
      await rig.setClock(day);
      expect(await run(tenant)).toBeUndefined();
    }
    expect(await statesOf(tenant)).toEqual(before);
    expect(await eventsOf(tenant.tenantId)).toEqual(events);
    expect(await fundingOf(tenant.db)).toMatchObject({ budgetMinor: B200, nextFrom: null });
  });

  it('3: a renewal that is declined is tried 3 days and 1 day before the month and on its second day', async () => {
    const tenant = await started();
    const tries: [string, number][] = [
      ['2026-12-27T00:00:00Z', 1],
      ['2026-12-28T23:59:59Z', 1],
      ['2026-12-29T00:00:00Z', 2],
      ['2026-12-31T00:00:00Z', 3],
      ['2027-01-01T00:00:00Z', 3],
      ['2027-01-02T00:00:00Z', 4],
      ['2027-01-20T00:00:00Z', 4],
    ];
    for (const [moment, count] of tries) {
      await rig.setClock(moment);
      await decline(tenant);
      await run(tenant);
      expect(await last(tenant), moment).toMatchObject({ purpose: 'renewal', tries: count });
    }
    expect(await mediaOf(tenant)).toBe(REST);
    // What was paid keeps its budget, and nothing is owed: the next month is asked for anew.
    expect(inForce(await fundingOf(tenant.db), rig.now())).toBe(B100);
    await rig.control(`/mock/customers/${tenant.customer}/next-payment`, {});
    await rig.setClock('2027-01-27T00:00:00Z');
    await run(tenant);
    expect((await statesOf(tenant)).map(([purpose, state]) => [purpose, state])).toEqual([
      ['first', 'paid'],
      ['renewal', 'void'],
      ['renewal', 'paid'],
    ]);
  });

  it('an error in one item does not stop the others, and names only its class', async () => {
    const tenant = await started();
    const items = [];
    for (let n = 0; n < 3; n += 1) items.push(await invoiced(tenant, 'unpaid'));
    const bad = items[0]?.invoiceId;
    const deps = silent('invoices.retrieve', (id) => id === bad);
    // The renewal is due as well, and is made after the error.
    await rig.setClock(RENEWAL_DAY);
    await expect(run(tenant, deps)).rejects.toThrow(new Error(SILENT));
    for (const { chargeId } of items) {
      expect(await rowOf(tenant.db, chargeId)).toMatchObject({ syncedAt: rig.now() });
    }
    expect((await last(tenant)).purpose).toBe('renewal');
  });

  it('invoices that are gone at Stripe do not hold up the others', async () => {
    const tenant = await started();
    const gone = [];
    for (let n = 0; n < 11; n += 1) gone.push(await invoiced(tenant, 'unpaid'));
    for (const { invoiceId } of gone) await rig.stripe.invoices.del(invoiceId);
    await rig.advance(MINUTE);
    const { chargeId, invoiceId } = await invoiced(tenant, 'unpaid');
    const { syncs, deps } = counted();
    expect(await run(tenant, deps)).toEqual({ again: { afterSeconds: 0 } });
    expect(syncs).toEqual([]);
    expect(await run(tenant, deps)).toBeUndefined();
    expect(syncs).toEqual([invoiceId]);
    expect(await rowOf(tenant.db, chargeId)).toMatchObject({ syncedAt: rig.now() });
  });
});

const TRYING: FundsPoint[] = [
  'claimed',
  'draft',
  'stored',
  'line_advertising',
  'line_fee',
  'finalized',
  'opened',
  'paid',
];
const POINTS: FundsPoint[] = ['void_marked', 'voided', ...TRYING];

describe('funds job: two workers', () => {
  it.each(POINTS)('the other one runs while the first is at %s', async (point) => {
    const tenant = await toRenew();
    const [first, second] = await whileAt(
      point,
      (at) => run(tenant, rig.deps(at)),
      () => run(tenant),
    );
    expect([first, second]).toEqual([undefined, undefined]);
    await expectRenewed(tenant);
  });

  it('four really at once', async () => {
    const tenant = await toRenew();
    await Promise.all([1, 2, 3, 4].map(() => run(tenant)));
    await rig.advance(11 * MINUTE);
    await finishCharges(tenant.db, rig.deps());
    await expectRenewed(tenant);
  });
});

describe('funds job: a kill at each point', () => {
  /** The process dies at the point: nothing of the run comes after it. */
  async function killed({ db }: FundsTenant, point: FundsPoint) {
    const process = new AbortController();
    const deps = rig.deps((reached) => {
      if (reached !== point) return;
      process.abort();
      throw new Crash(point);
    });
    await expect(runFunds(jobContext(db, process.signal), deps)).rejects.toThrow('(Crash)');
  }

  it.each(POINTS)('a renewal, at %s', async (point) => {
    const tenant = await toRenew();
    await killed(tenant, point);
    expect(payableNow(rig, tenant.customer)).toBeLessThanOrEqual(1);
    await rig.advance(15 * MINUTE);
    await run(tenant);
    await expectRenewed(tenant);
  });

  it('a renewal, after it was made and before it is tried', async () => {
    const tenant = await toRenew();
    expect(await makeRenewal(tenant.db, rig.now(), rig.deps())).toMatchObject({ tries: 0 });
    await run(tenant);
    await expectRenewed(tenant);
  });

  it.each<FundsPoint>(['void_marked', 'voided'])(
    'the end of an abandoned first charge, at %s',
    async (point) => {
      const tenant = await rig.tenant();
      await rig.control(`/mock/customers/${tenant.customer}/cards/remove`);
      expect(await set(tenant, B100)).toMatchObject({ paid: false });
      await rig.advance(14 * DAY);
      await killed(tenant, point);
      await rig.advance(15 * MINUTE);
      await run(tenant);
      expect(await last(tenant)).toMatchObject({ state: 'void', nextAt: null });
      expect(payableNow(rig, tenant.customer)).toBe(0);
      expect(await fundingOf(tenant.db)).toMatchObject({
        renew: false,
        refundAfter: new Date(START.getTime() + 44 * DAY * 1000),
      });
    },
  );
});

describe('funds job: slices', () => {
  /** 30 refunds and charges to sync, a try, a budget that begins, and a paid charge to read. */
  async function busy() {
    const tenant = await started();
    const first = await last(tenant);
    await rig.advance(2 * DAY);
    const items = [];
    for (let n = 0; n < 30; n += 1) items.push(await invoiced(tenant, n % 2 ? 'refund' : 'unpaid'));
    const due = await change(tenant.db, async (tx) => {
      const charge = { purpose: 'raise', month: '2026-12', throughMonth: '2026-12' } as const;
      const more = { budgetMinor: B100, mediaMinor: 5_000, feeBp: 1_500, currency: 'EUR' };
      return (await insertCharge(tx, { ...charge, ...more }, rig.now())).charge;
    });
    await fund(tenant.db, { nextBudgetMinor: B200, nextFrom: '2026-12' });
    return { tenant, first, items: items.map(({ invoiceId }) => invoiceId).sort(), due };
  }

  it('30 to sync and a slow Stripe: every phase is reached, and nothing is synced twice', async () => {
    const { tenant, first, items, due } = await busy();
    let time = 0;
    const { syncs, deps } = counted(() => {
      time += 500;
    });
    const slow: FundsDeps = { ...deps, ticks: () => time };
    let runs = 0;
    for (let again: unknown = true; again; runs += 1) {
      const began = time;
      again = await run(tenant, slow);
      // One item may begin just before the end of the slice; the longest is a try.
      expect(time - began).toBeLessThan(4_000 + 20 * 500);
      expect(runs).toBeLessThan(30);
    }
    expect(runs).toBeGreaterThan(5);
    const ofItems = syncs.filter((id) => items.includes(id));
    expect(ofItems.toSorted()).toEqual(items);
    expect(await rowOf(tenant.db, due.id)).toMatchObject({ state: 'paid' });
    expect((await fundingOf(tenant.db)).nextFrom).toBeNull();
    expect(syncs.filter((id) => id === first.stripeInvoiceId)).toHaveLength(1);

    syncs.length = 0;
    await rig.advance(15 * MINUTE - 1);
    await run(tenant, deps);
    expect(syncs).toEqual([]);
    await rig.advance(1);
    while (await run(tenant, deps));
    expect(syncs.toSorted()).toEqual(items);
  });

  it('a run reads ten unfinished invoices at most, the one read longest ago first', async () => {
    const tenant = await started();
    const items: string[] = [];
    for (let n = 0; n < 12; n += 1) {
      const { chargeId, invoiceId } = await invoiced(tenant, 'unpaid');
      const syncedAt = new Date(rig.now().getTime() - (16 + n) * MINUTE * 1000);
      await change(tenant.db, (tx) => saveCharge(tx, chargeId, { syncedAt }));
      items.unshift(invoiceId);
    }
    const { syncs, deps } = counted();
    expect(await run(tenant, deps)).toEqual({ again: { afterSeconds: 0 } });
    expect(syncs).toEqual(items.slice(0, 10));
    expect(await run(tenant, deps)).toBeUndefined();
    expect(syncs).toEqual(items);
  });

  it('a run that is aborted starts nothing', async () => {
    const tenant = await toRenew();
    const before = await statesOf(tenant);
    const process = new AbortController();
    process.abort();
    const again = await runFunds(jobContext(tenant.db, process.signal), rig.deps());
    expect(again).toEqual({ again: { afterSeconds: 0 } });
    expect(await statesOf(tenant)).toEqual(before);
  });
});

describe('funds job: switched off', () => {
  it.each([
    ['the key is off', { features: ['core'] }],
    ['the tenant is closed', { status: 'closed' }],
  ])('%s: no renewal, no try, and Stripe is not asked', async (_what, patch) => {
    const tenant = await toRenew();
    const before = await statesOf(tenant);
    const platform = Object.assign(Object.create(platformApi()), {
      tenant_runtime: async (id: string) => ({
        ...(await platformApi().tenant_runtime(id)),
        ...patch,
      }),
    });
    const { syncs, deps } = counted();
    expect(await run(tenant, { ...deps, platform })).toBeUndefined();
    expect(await statesOf(tenant)).toEqual(before);
    expect(syncs).toEqual([]);
    // On again: it goes on.
    await run(tenant);
    await expectRenewed(tenant);
  });
});

describe('funds job: paid charges read again', () => {
  /** Whether this run reads the invoice. */
  const reads = async (tenant: FundsTenant, invoiceId: string | null) => {
    const { syncs, deps } = counted();
    await run(tenant, deps);
    return syncs.filter((id) => id === invoiceId).length;
  };

  it('once a day, until 150 days after it was made', async () => {
    const tenant = await started();
    const { stripeInvoiceId: id } = await last(tenant);
    // Nothing else is to be done for this tenant.
    await fund(tenant.db, { renew: false });
    await rig.advance(DAY - 1);
    expect(await reads(tenant, id)).toBe(0);
    await rig.advance(1);
    expect(await reads(tenant, id)).toBe(1);
    expect(await reads(tenant, id)).toBe(0);
    await rig.setClock(new Date(START.getTime() + 150 * DAY * 1000 - 1000));
    expect(await reads(tenant, id)).toBe(1);
    await rig.advance(2 * DAY);
    expect(await reads(tenant, id)).toBe(0);
  });

  it('a void one whose money came too; not one that was never paid', async () => {
    const tenant = await rig.tenant();
    const paid = await withUnpaid(tenant, B100);
    await change(tenant.db, (tx) => markVoid(tx, paid.id, rig.now()));
    await payOnPage(paid.stripeInvoiceId);
    await run(tenant);
    expect(await rowOf(tenant.db, paid.id)).toMatchObject({ state: 'void', paidAt: rig.now() });
    const unpaid = await withUnpaid(tenant, B200);
    await change(tenant.db, (tx) => markVoid(tx, unpaid.id, rig.now()));
    await fund(tenant.db, { renew: false });
    await run(tenant);
    await rig.advance(DAY);
    const { syncs, deps } = counted();
    await run(tenant, deps);
    expect(syncs).toEqual([paid.stripeInvoiceId]);
  });

  it('one that gave no answer is read again in 15 minutes, not on the next day', async () => {
    const tenant = await started();
    const { stripeInvoiceId: id } = await last(tenant);
    await rig.advance(DAY);
    await expect(run(tenant, silent('invoicePayments.list'))).rejects.toThrow(SILENT);
    await rig.advance(15 * MINUTE - 1);
    expect(await reads(tenant, id)).toBe(0);
    await rig.advance(1);
    expect(await reads(tenant, id)).toBe(1);
  });

  it('one whose customer is no tenant of ours any more is read once a day too', async () => {
    const tenant = await started();
    const { stripeInvoiceId: id } = await last(tenant);
    await setCustomer(tenant.tenantId, null);
    const alarms: unknown[] = [];
    setFundsAlarm((alarm) => {
      alarms.push(alarm);
    });
    try {
      await rig.advance(DAY);
      expect(await reads(tenant, id)).toBe(1);
      await rig.advance(15 * MINUTE);
      expect(await reads(tenant, id)).toBe(0);
      expect(alarms).toMatchObject([{ code: 'invoice_mismatch', invoiceId: id }]);
    } finally {
      setFundsAlarm(null);
    }
  });
});

describe('funds job: a replaced charge that was paid', () => {
  /** 100 in force; a raise to 200 is open at Stripe. */
  async function raising() {
    const tenant = await started();
    const { stripeInvoiceId } = await withUnpaid(tenant, B200);
    return { tenant, invoice: stripeInvoiceId as string };
  }
  /** In all 300 was paid, each 100 once. */
  async function expect300(tenant: FundsTenant) {
    expect(await mediaOf(tenant)).toBe(3 * REST);
    expect(await paymentsOf(tenant)).toBe(3);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(inForce(await fundingOf(tenant.db), rig.now())).toBe(B300);
  }

  it('setBudget died after its transaction', async () => {
    const { tenant, invoice } = await raising();
    const dying = rig.deps((point) => {
      if (point === 'void_marked') throw new Crash(point);
    });
    await expect(set(tenant, B300, dying)).rejects.toThrow(Crash);
    await payOnPage(invoice);
    await run(tenant);
    await expect300(tenant);
  });

  it('Stripe was silent, for setBudget and for the job: nothing is tried until it answers', async () => {
    const { tenant, invoice } = await raising();
    await payOnPage(invoice);
    const mute = silent('invoicePayments.list');
    expect(await set(tenant, B300, mute)).toMatchObject({ paid: false });
    await expect(run(tenant, mute)).rejects.toThrow(SILENT);
    expect(await last(tenant)).toMatchObject({ state: 'draft', tries: 0, stripeInvoiceId: null });
    await rig.advance(MINUTE);
    await run(tenant);
    await expect300(tenant);
  });

  it.each<FundsPoint>(['void_marked', 'voided', ...TRYING])(
    'the job runs while setBudget is at %s',
    async (point) => {
      const { tenant, invoice } = await raising();
      const isPaid = point === 'void_marked';
      const [answer] = await whileAt(
        point,
        (at) => set(tenant, B300, rig.deps(at)),
        async () => {
          if (isPaid) await payOnPage(invoice);
          await run(tenant);
        },
      );
      expect(answer).toMatchObject({ ok: true, paid: true });
      await run(tenant);
      if (isPaid) return expect300(tenant);
      expect(await mediaOf(tenant)).toBe(3 * REST);
      expect(await paymentsOf(tenant)).toBe(2);
      expect(payableNow(rig, tenant.customer)).toBe(0);
    },
  );

  it('a raise replaced by a renewal: the renewal is made anew with the carried money', async () => {
    const tenant = await started();
    // Nothing was spent: 220.00 are left, and 5 days of December may still cost something.
    await change(tenant.db, (tx) =>
      bookSpend(tx, { accountId: 'a', day: '2026-12-26', spendMinor: 0, currency: 'EUR' }),
    );
    await rig.setClock(RENEWAL_DAY);
    const { stripeInvoiceId } = await withUnpaid(tenant, B200);
    const deps = rig.deps(async (point) => {
      if (point === 'void_marked') await payOnPage(stripeInvoiceId);
    });
    // Lowered meanwhile to 150, so that some of the 50.00 is left over.
    await fund(tenant.db, { wantedMinor: 46_500, agreedBudgetMinor: 46_500 });
    await run(tenant, deps);
    expect(await statesOf(tenant)).toEqual([
      ['first', 'paid', REST],
      ['raise', 'void', 5_000],
      // 465 − (220 − 50), and then 465 − (270 − 75).
      ['renewal', 'void', 29_500],
      ['renewal', 'paid', 27_000],
    ]);
    expect(await mediaOf(tenant)).toBe(REST + 5_000 + 27_000);
    expect(await paymentsOf(tenant)).toBe(3);
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('a renewal replaced by a lowering and paid all the same pays for the lower month', async () => {
    const tenant = await started();
    await rig.setClock(RENEWAL_DAY);
    await decline(tenant);
    await run(tenant);
    const renewal = await last(tenant);
    expect(renewal).toMatchObject({ purpose: 'renewal', state: 'failed', mediaMinor: B100 });
    const deps = rig.deps(async (point) => {
      if (point === 'void_marked') await payOnPage(renewal.stripeInvoiceId);
    });
    expect(await set(tenant, 15_500, deps)).toMatchObject({ paid: true, chargeMinor: 0 });
    await run(tenant);
    // 310.00 came for January and 155.00 are wanted: nothing more is charged.
    expect((await statesOf(tenant)).slice(1)).toEqual([
      ['renewal', 'void', B100],
      ['renewal', 'paid', 0],
    ]);
    expect(await paymentsOf(tenant)).toBe(2);
  });

  it('a first charge for two months, replaced and paid: neither month is charged again', async () => {
    await rig.setClock('2026-12-28T08:00:00Z');
    const tenant = await rig.tenant();
    const { stripeInvoiceId } = await withUnpaid(tenant, B100);
    await payOnPage(stripeInvoiceId);
    expect(await set(tenant, B200)).toMatchObject({ paid: true });
    // Twice 40.00 for the four days and 310.00 for January.
    expect(await mediaOf(tenant)).toBe(70_000);
    for (const day of ['2026-12-28T09:00:00Z', '2027-01-01T00:00:00Z', '2027-01-15T00:00:00Z']) {
      await rig.setClock(day);
      await run(tenant);
    }
    expect(await mediaOf(tenant)).toBe(70_000);
    expect(await paymentsOf(tenant)).toBe(2);
    expect(inForce(await fundingOf(tenant.db), rig.now())).toBe(B200);
  });
});

describe('funds job: the key comes back', () => {
  /** To this many days and seconds after the first run without the key, which is at `START`. */
  const toDay = (days: number, seconds = 0) =>
    rig.setClock(new Date(START.getTime() + (days * DAY + seconds) * 1000));
  const closeout = ({ db }: FundsTenant) =>
    runCloseout({ ...jobContext(db), job: CLOSEOUT_JOB }, rig.deps());
  const keyBack = ({ tenantId }: FundsTenant) => grantTenantFeature(tenantId, FUNDS_FEATURE);
  /** The markers in the order booked: which, and on what day after `START`. */
  const markersOf = async ({ db }: FundsTenant) =>
    (await ledgerRows(db)).flatMap(([, key]) => {
      const [, which, at] = /^(key_on|key_off):(.*)$/.exec(String(key)) ?? [];
      return at ? [[which, (Date.parse(at) - START.getTime()) / (DAY * 1000)]] : [];
    });
  /** 100 in force, and the key away since the first run at `START`. */
  async function away() {
    const tenant = await started();
    await switchOff(tenant);
    await closeout(tenant);
    expect(await markersOf(tenant)).toEqual([['key_off', 0]]);
    return tenant;
  }
  /** Collection goes on until this day without the key, and ends on it. */
  async function expectEndOn(tenant: FundsTenant, days: number) {
    await toDay(days, -1);
    await closeout(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, refundAfter: null });
    await toDay(days);
    await closeout(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, stoppedAt: rig.now() });
  }

  it('back on day 3 and away again: the count begins anew', async () => {
    const tenant = await away();
    await toDay(3);
    await keyBack(tenant);
    await run(tenant);
    await run(tenant);
    expect(await markersOf(tenant)).toEqual([
      ['key_off', 0],
      ['key_on', 3],
    ]);
    await switchOff(tenant);
    for (const days of [4, 7, 10]) {
      await toDay(days);
      await closeout(tenant);
      expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: B100 });
    }
    await expectEndOn(tenant, 11);
    expect(await markersOf(tenant)).toEqual([
      ['key_off', 0],
      ['key_on', 3],
      ['key_off', 4],
    ]);
  });

  it('a budget set in between begins it anew, though no run saw the key', async () => {
    const tenant = await away();
    await toDay(5);
    await keyBack(tenant);
    // A lower one makes no charge: the order alone counts.
    expect(await set(tenant, 15_500)).toMatchObject({ paid: true, chargeMinor: 0 });
    await switchOff(tenant);
    await toDay(7);
    await closeout(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: 15_500 });
    await expectEndOn(tenant, 12);
    expect(await markersOf(tenant)).toEqual([['key_off', 0]]);
  });

  it('back after the end: a new first charge costs less by what is left, and nothing goes back', async () => {
    const tenant = await away();
    await expectEndOn(tenant, 7);
    await toDay(10);
    await keyBack(tenant);
    await run(tenant);
    expect(await markersOf(tenant)).toEqual([
      ['key_off', 0],
      ['key_on', 10],
    ]);
    // Back alone begins nothing.
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false });
    expect(await set(tenant, B300)).toMatchObject({ paid: true });
    // Twelve days of December are left.
    expect(await last(tenant)).toMatchObject({ purpose: 'first', mediaMinor: 36_000 - REST });
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, refundAfter: null });
    await switchOff(tenant);
    await toDay(11);
    await closeout(tenant);
    await expectEndOn(tenant, 18);
    expect(await refundRows(tenant.db)).toEqual([]);
  });

  it('no marker while the key was never away', async () => {
    const tenant = await started();
    for (const days of [0, 1, 8]) {
      await toDay(days);
      await run(tenant);
      await closeout(tenant);
    }
    expect(await markersOf(tenant)).toEqual([]);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: B100 });
  });
});

describe('funds job: a workspace that does not pay its subscription', () => {
  /** The stage of billing as the platform answers it to the job. */
  const inStage = (stage: 'ok' | 'grace' | 'restricted' | 'shut'): FundsDeps => {
    const real = platformApi();
    const billing_state: typeof real.billing_state = async (tenantId) =>
      ({ ...(await real.billing_state(tenantId)), stage }) as Awaited<
        ReturnType<typeof real.billing_state>
      >;
    return { ...rig.deps(), platform: { ...real, billing_state } };
  };

  it.each(['restricted', 'shut'] as const)(
    '%s: neither a try nor a renewal, and what is paid is booked; in order again, both',
    async (stage) => {
      const tenant = await started();
      const raise = await withUnpaid(tenant, B200);
      await rig.setClock(RENEWAL_DAY);
      const before = await paymentsOf(tenant);
      await run(tenant, inStage(stage));
      expect(await paymentsOf(tenant)).toBe(before);
      expect(await statesOf(tenant)).toEqual([
        ['first', 'paid', REST],
        ['raise', 'failed', raise.mediaMinor],
      ]);
      expect(payableNow(rig, tenant.customer)).toBe(1);
      // The customer pays the open one by hand: that is theirs to do, and it counts.
      await payOnPage(raise.stripeInvoiceId);
      await rig.advance(15 * MINUTE);
      await run(tenant, inStage(stage));
      expect(await mediaOf(tenant)).toBe(REST + raise.mediaMinor);
      expect(await paymentsOf(tenant)).toBe(before + 1);

      await rig.advance(15 * MINUTE);
      await run(tenant, inStage('grace'));
      expect((await last(tenant)).purpose).toBe('renewal');
      expect((await last(tenant)).state).toBe('paid');
      expect(await paymentsOf(tenant)).toBe(before + 2);
    },
  );

  it('shut and stopped: what is left goes back all the same', async () => {
    const tenant = await started();
    const now = rig.now();
    await fund(tenant.db, {
      renew: false,
      budgetMinor: null,
      wantedMinor: null,
      stoppedAt: now,
      refundAfter: now,
    });
    await rig.advance(8 * DAY);
    await run(tenant, inStage('shut'));
    expect((await refundRows(tenant.db)).length).toBe(1);
    expect(await mediaOf(tenant)).toBe(0);
  });

  it('both jobs go on in every stage of billing', () => {
    registerFundsJobs();
    const accounts = registeredJobs()
      .filter(({ name }) => name === 'advertising.funds' || name === CLOSEOUT_JOB)
      .map(({ account }) => account);
    expect(accounts).toEqual(['records', 'settles']);
    resetJobs();
  });
});
