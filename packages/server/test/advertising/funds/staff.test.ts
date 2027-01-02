/**
 * What staff see and do with a tenant's advertising money (Q41.524, contract sections 13, 17.6 and
 * 17.7). A budget of 310.00 is 10.00 a day in a month of 31 days; the fee is 15%, and the stand-in's
 * tax 25% on both.
 */
import { type Actor, platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import { unpaidCharges, unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import { paidDays } from '../../../src/advertising/funds/coverage.ts';
import { type FundsDeps, fundsActor } from '../../../src/advertising/funds/deps.ts';
import { setFeeOverride } from '../../../src/advertising/funds/fee.ts';
import { beginRefunds } from '../../../src/advertising/funds/refund.ts';
import { openRefunds } from '../../../src/advertising/funds/refund-rows.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend, lastDayOfStop } from '../../../src/advertising/funds/spend.ts';
import {
  adjustFunds,
  checkInvoiced,
  compareSpend,
  fundsOverview,
  fundsRows,
  ledgerSpendOf,
  staffRefund,
} from '../../../src/advertising/funds/staff.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import type { LedgerEntry } from '../../../src/advertising/funds/types.ts';
import { type BudgetSharePort, registerBudgetShare } from '../../../src/advertising/share-port.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  agreedTenant,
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
  leftOf,
  messagesOf,
  moneyBackAt,
  payableNow,
  payCharge,
  refundRows,
  START,
  spend,
  stoppedTenant,
  wentBack,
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
const noPort = () => registerBudgetShare(null as unknown as BudgetSharePort);
beforeAll(async () => {
  rig = await fundsRig();
});
beforeEach(() => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
});
afterEach(async () => {
  noPort();
  await rig.setClock(START);
});
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const DAY = 86_400;
const MEDIA = 100_000;
/** 10.00 a day in December and January. */
const B = 31_000;

const staff = (requestId = newId()): Actor => ({ userId: null, staffId: newId(), requestId });
const adjust = (db: TenantDb, mediaMinor: number, deps = rig.deps(), actor = staff()) =>
  adjustFunds(db, actor, { mediaMinor, reason: 'Goodwill' }, deps);
const refund = (db: TenantDb, deps = rig.deps()) => staffRefund(db, staff(), deps);

/** The dependencies of a tenant whose features are what `change` makes of its own. */
const withFeatures = (featuresOf: (own: string[]) => string[]): FundsDeps => ({
  ...rig.deps(),
  platform: Object.assign(Object.create(platformApi()), {
    tenant_runtime: async (id: string) => {
      const runtime = await platformApi().tenant_runtime(id);
      return runtime && { ...runtime, features: featuresOf(runtime.features) };
    },
  }),
});
const keyOff = () => withFeatures(() => ['core']);
const finderKey = () => withFeatures((own) => [...own, 'finder.core']);

const book = (db: TenantDb, more: Partial<LedgerEntry> & Pick<LedgerEntry, 'sourceKey' | 'kind'>) =>
  change(db, (tx) => bookIn(tx, more));
const bookIn = (
  tx: TenantWriteTx,
  more: Partial<LedgerEntry> & Pick<LedgerEntry, 'sourceKey' | 'kind'>,
) =>
  bookEntry(tx, {
    mediaMinor: 0,
    feeMinor: 0,
    taxMinor: 0,
    currency: 'EUR',
    accountId: null,
    day: null,
    chargeId: null,
    note: null,
    ...more,
  });
const spendDay = (db: TenantDb, day: string, spendMinor: number, accountId = 'act_1') =>
  change(db, (tx) => bookSpend(tx, { accountId, day, spendMinor, currency: 'EUR' }));
/** 10.00, or `spendMinor`, on each day from `from` to `to`. */
const spendDays = (db: TenantDb, from: string, to: string, spendMinor = 1_000) =>
  change(db, async (tx) => {
    for (let time = Date.parse(from); time <= Date.parse(to); time += DAY * 1_000) {
      const day = new Date(time).toISOString().slice(0, 10);
      await bookSpend(tx, { accountId: 'act_1', day, spendMinor, currency: 'EUR' });
    }
  });

/** Every method of Stripe that is called fails the test. */
const noStripe = (): Stripe =>
  new Proxy(rig.stripe, {
    get(client, name) {
      if (name === 'errors') return client.errors;
      throw new Error(`Stripe was called: ${String(name)}`);
    },
  });
/** Stripe does what it is asked, and its answer is lost. */
const losing = (path: `${string}.${string}`): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, async (call, args) => {
    await call(...args);
    throw new rig.stripe.errors.StripeConnectionError({
      message: 'the answer was lost',
    } as never);
  }),
});

describe('funds staff: overview and rows', () => {
  it('a tenant that never used advertising: nothing', async () => {
    const { db } = await rig.tenant({ feeBp: null });
    expect(await fundsOverview(db, rig.deps())).toEqual({
      budgetMinor: null,
      wantedMinor: null,
      nextBudgetMinor: null,
      nextFrom: null,
      currency: 'EUR',
      feeBp: null,
      feeSource: null,
      agreedAt: null,
      renew: false,
      stoppedAt: null,
      refundAfter: null,
      refundableMinor: 0,
      ledger: {
        receivedMinor: 0,
        spentMinor: 0,
        leftMinor: 0,
        absorbedMinor: 0,
        feeMinor: 0,
        taxMinor: 0,
        currency: null,
      },
      charges: [],
      refunds: [],
      alarms: [],
    });
    expect(await fundsRows(db)).toEqual({ rows: [], nextCursor: null });
  });

  it('a running tenant with a raise that is not paid; no payment page in the answer', async () => {
    const tenant = await rig.tenant();
    const { db, customer } = tenant;
    const set = (budgetMinor: number) =>
      setBudget(db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());
    await set(B);
    await rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
    await set(2 * B);
    const overview = await fundsOverview(db, rig.deps());
    expect(overview).toMatchObject({
      budgetMinor: B,
      wantedMinor: 2 * B,
      nextBudgetMinor: null,
      feeBp: 1_500,
      feeSource: 'tenant',
      agreedAt: START.toISOString(),
      renew: true,
      stoppedAt: null,
      refundableMinor: 22_000,
      ledger: { leftMinor: 22_000, currency: 'EUR' },
      charges: [
        {
          purpose: 'raise',
          state: 'failed',
          mediaMinor: 22_000,
          feeMinor: 3_300,
          errorCode: 'card_declined',
        },
      ],
      refunds: [],
    });
    const [, unpaid] = await chargesOf(db);
    expect(unpaid?.paymentUrl).toMatch(/^http/);
    expect(JSON.stringify(overview)).not.toMatch(/http|paymentUrl|@/);
    // The same without the key, and for a closed tenant.
    expect(await fundsOverview(db, keyOff())).toEqual(overview);
    await closeTenant(tenant.tenantId);
    expect(await fundsOverview(db, rig.deps())).toEqual(overview);
    expect((await fundsRows(db)).rows).toHaveLength(1);
  });

  it('a next budget: until its month begins, and from then on as the one that holds', async () => {
    const { db } = await rig.tenant();
    await fund(db, { budgetMinor: B, nextBudgetMinor: 2 * B, nextFrom: '2027-01' });
    expect(await fundsOverview(db, rig.deps())).toMatchObject({
      budgetMinor: B,
      nextBudgetMinor: 2 * B,
      nextFrom: '2027-01',
    });
    await rig.setClock('2027-01-01T00:00:00Z');
    expect(await fundsOverview(db, rig.deps())).toMatchObject({
      budgetMinor: 2 * B,
      nextBudgetMinor: null,
      nextFrom: null,
    });
  });

  it('refunds that wait and that failed, with what staff could pay back', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db, customer } = tenant;
    await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    await beginRefunds(db, fundsActor(), 'stopped', rig.deps());
    const waiting = await fundsOverview(db, rig.deps());
    expect(waiting).toMatchObject({
      refundableMinor: 0,
      refunds: [{ state: 'waiting', mediaMinor: MEDIA, cause: 'stopped', errorCode: null }],
    });
    await rig.control(`/mock/refunds/${waiting.refunds[0]?.stripeRefundId}/fail`, {
      reason: 'insufficient_funds',
    });
    await syncInvoice(String(tenant.paid[0]?.invoiceId), rig.deps());
    expect(await db.read((tx) => openRefunds(tx))).toEqual([]);
    expect(await fundsOverview(db, rig.deps())).toMatchObject({
      refundableMinor: MEDIA,
      refunds: [{ state: 'failed', errorCode: 'insufficient_funds' }],
    });
  });

  it('every kind by its code; the four markers are marked, nothing else is', async () => {
    const { db, tenantId } = await rig.tenant();
    await adjust(db, 5_000);
    const time = START.toISOString();
    for (const key of ['fee_missing:2026-12', `key_off:${time}`, `key_on:${time}`]) {
      await book(db, { sourceKey: key, kind: 'adjusted', note: key.split(':')[0] });
    }
    await book(db, { sourceKey: `share_open:${time}`, kind: 'shared' });
    await book(db, { sourceKey: 'finder:1', kind: 'shared', mediaMinor: -300, day: '2026-12-10' });
    await spendDay(db, '2026-12-10', 700);
    await book(db, { sourceKey: 'dispute:du_1:1', kind: 'disputed', chargeId: tenantId });
    const { rows } = await fundsRows(db);
    expect(rows.map((row) => [row.kind, row.isMarker, row.mediaMinor, row.note])).toEqual([
      ['disputed', false, 0, null],
      ['spent', false, -700, null],
      ['shared', false, -300, null],
      ['shared', true, 0, null],
      ['adjusted', true, 0, 'key_on'],
      ['adjusted', true, 0, 'key_off'],
      ['adjusted', true, 0, 'fee_missing'],
      ['adjusted', false, 5_000, 'Goodwill'],
    ]);
    expect(rows[1]).toEqual({
      id: expect.any(String),
      kind: 'spent',
      isMarker: false,
      mediaMinor: -700,
      feeMinor: 0,
      taxMinor: 0,
      currency: 'EUR',
      accountId: 'act_1',
      day: '2026-12-10',
      chargeId: null,
      note: null,
      createdAt: expect.stringMatching(/^\d{4}-.*Z$/),
    });
    // The keys are ours.
    expect(JSON.stringify(rows)).not.toMatch(/share_open:|key_o\w+:|adjust:|finder:/);
  });

  it('a reason that reads like a marker stays a correction', async () => {
    const { db } = await rig.tenant();
    await adjustFunds(db, staff(), { mediaMinor: 1, reason: 'key_off:' }, rig.deps());
    expect((await fundsRows(db)).rows).toMatchObject([{ isMarker: false, note: 'key_off:' }]);
  });

  it('in pages, newest first, each row once; rows written meanwhile change no later page', async () => {
    const { db } = await rig.tenant();
    await change(db, async (tx) => {
      for (let n = 1; n <= 7; n += 1) {
        await bookIn(tx, { sourceKey: `adjust:${n}`, kind: 'adjusted', mediaMinor: n });
      }
    });
    const seen: number[][] = [];
    let cursor: string | undefined;
    do {
      const page = await fundsRows(db, { limit: 3, ...(cursor && { cursor }) });
      seen.push(page.rows.map(({ mediaMinor }) => mediaMinor));
      cursor = page.nextCursor ?? undefined;
      await adjust(db, 100);
    } while (cursor);
    expect(seen).toEqual([[7, 6, 5], [4, 3, 2], [1]]);
    // A page that is just full is the last one.
    expect(await fundsRows(db, { limit: 10 })).toMatchObject({ nextCursor: null });
  });

  it('50 rows by default, 100 at most; 101 and a cursor that is none are refused', async () => {
    const { db } = await rig.tenant();
    await change(db, async (tx) => {
      for (let n = 1; n <= 101; n += 1) {
        await bookIn(tx, { sourceKey: `adjust:${n}`, kind: 'adjusted', mediaMinor: 1 });
      }
    });
    expect((await fundsRows(db)).rows).toHaveLength(50);
    expect((await fundsRows(db, { limit: 100 })).rows).toHaveLength(100);
    for (const limit of [101, 0, -1, 1.5, Number.NaN]) {
      const refused = { code: 'bad_input', path: 'limit' };
      await expect(fundsRows(db, { limit }), String(limit)).rejects.toMatchObject(refused);
    }
    for (const cursor of ['', 'x', `${newId()}'`]) {
      const refused = { code: 'bad_input', path: 'cursor' };
      await expect(fundsRows(db, { cursor }), cursor).rejects.toMatchObject(refused);
    }
  });
});

describe('funds staff: adjust', () => {
  it('up and down, with the day of the clock and the reason; what is left is answered', async () => {
    const { db, tenantId } = await rig.tenant();
    // Late in the evening in UTC: the day is that of the clock, in UTC.
    await rig.setClock('2026-12-12T23:59:59Z');
    expect(await adjust(db, 5_000)).toEqual({ leftMinor: 5_000 });
    expect(await adjust(db, -2_000)).toEqual({ leftMinor: 3_000 });
    expect((await fundsRows(db)).rows).toMatchObject([
      { kind: 'adjusted', mediaMinor: -2_000, day: '2026-12-12', note: 'Goodwill' },
      { kind: 'adjusted', mediaMinor: 5_000, day: '2026-12-12', note: 'Goodwill' },
    ]);
    // Only what lowers the money is told, so that the watchdog looks at once.
    expect(await eventsOf(tenantId)).toEqual([
      { topic: 'advertising.funds.lowered', payload: { cause: 'adjusted' } },
    ]);
  });

  it('never below 0, and to 0 exactly', async () => {
    const { db } = await rig.tenant();
    await expect(adjust(db, -1)).rejects.toMatchObject({ code: 'below_zero' });
    await adjust(db, 5_000);
    await expect(adjust(db, -5_001)).rejects.toMatchObject({ code: 'below_zero' });
    expect(await leftOf(db)).toBe(5_000);
    expect(await adjust(db, -5_000)).toEqual({ leftMinor: 0 });
  });

  it('two at once that together would go below 0: one is refused', async () => {
    const { db } = await rig.tenant();
    await adjust(db, 5_000);
    const both = await Promise.allSettled([adjust(db, -3_000), adjust(db, -3_000)]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await leftOf(db)).toBe(2_000);
  });

  it('the same request twice books once, also at the same moment and when nothing is left', async () => {
    const { db } = await rig.tenant();
    const put = staff();
    const twice = await Promise.all([1, 2].map(() => adjust(db, 5_000, rig.deps(), put)));
    expect(twice).toEqual([{ leftMinor: 5_000 }, { leftMinor: 5_000 }]);
    const take = staff();
    expect(await adjust(db, -5_000, rig.deps(), take)).toEqual({ leftMinor: 0 });
    expect(await adjust(db, -5_000, rig.deps(), take)).toEqual({ leftMinor: 0 });
    expect((await fundsRows(db)).rows).toHaveLength(2);
  });

  it('a gift is not refundable', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 30_000 });
    await adjust(tenant.db, 50_000);
    expect(await fundsOverview(tenant.db, rig.deps())).toMatchObject({
      refundableMinor: MEDIA,
      ledger: { leftMinor: 120_000 },
    });
    const { db } = await rig.tenant();
    await adjust(db, 50_000);
    expect(await fundsOverview(db, rig.deps())).toMatchObject({ refundableMinor: 0 });
  });

  it('a tenant without any charge: its paid days count from the day of the row', async () => {
    const { db } = await rig.tenant();
    await rig.setClock('2026-12-22T01:00:00Z');
    await adjust(db, 5_000);
    const days = (month: string) => db.read((tx) => paidDays(tx, month, rig.now()));
    expect(await days('2026-12')).toEqual({ days: 10, of: 31 });
    await rig.setClock('2027-01-05T00:00:00Z');
    expect(await days('2027-01')).toEqual({ days: 31, of: 31 });
  });

  it('refused: nobody but staff, no amount, a reason too short or long, an unknown currency', async () => {
    const { db } = await rig.tenant();
    const put = (mediaMinor: number, reason = 'Goodwill', actor = staff()) =>
      adjustFunds(db, actor, { mediaMinor, reason }, rig.deps());
    for (const actor of [fundsActor(), { ...fundsActor(), userId: newId() }]) {
      await expect(put(1, 'Goodwill', actor)).rejects.toMatchObject({ name: 'ForbiddenError' });
    }
    for (const mediaMinor of [0, 0.5, Number.NaN, 2 ** 53]) {
      const refused = { code: 'bad_input', path: 'mediaMinor' };
      await expect(put(mediaMinor), String(mediaMinor)).rejects.toMatchObject(refused);
    }
    for (const reason of ['', 'ab', '  ab  ', 'x'.repeat(501), 'a\0bc', 'abc\ud800']) {
      const refused = { code: 'bad_input', path: 'reason' };
      await expect(put(1, reason), JSON.stringify(reason)).rejects.toMatchObject(refused);
    }
    expect((await fundsRows(db)).rows).toEqual([]);
    // Each character counts once, whatever it takes in memory.
    expect(await put(1, 'abc')).toEqual({ leftMinor: 1 });
    expect(await put(1, '\u{1f600}'.repeat(500))).toEqual({ leftMinor: 2 });
    // More than could be counted exactly together with what is there.
    await expect(put(Number.MAX_SAFE_INTEGER)).rejects.toMatchObject({ path: 'mediaMinor' });

    const { db: other } = await rig.tenant();
    await fund(other, { currency: null });
    await expect(adjust(other, 1)).rejects.toMatchObject({ code: 'bad_input', path: 'currency' });
    // The currency of the rows decides, whatever the funding row says.
    await adjust(db, 1);
    await fund(db, { currency: 'USD' });
    expect(await adjust(db, 1)).toEqual({ leftMinor: 4 });
    expect((await fundsRows(db, { limit: 1 })).rows).toMatchObject([{ currency: 'EUR' }]);
  });
});

describe('funds staff: first correction', () => {
  /** A tenant that never set a budget: nothing says its currency. */
  async function without(options = {}) {
    const tenant = await rig.tenant(options);
    await fund(tenant.db, { currency: null });
    return tenant;
  }
  const put = (db: TenantDb, mediaMinor: number, currency?: string) =>
    adjustFunds(db, staff(), { mediaMinor, reason: 'Goodwill', currency }, rig.deps());
  const REFUSED = { code: 'bad_input', path: 'currency' };
  const rowsOf = async (db: TenantDb) =>
    (await fundsRows(db)).rows.map(({ mediaMinor, currency }) => [mediaMinor, currency]);

  it('booked in the currency given; the next one needs none', async () => {
    const { db } = await without();
    expect(await put(db, 5_000, 'SEK')).toEqual({ leftMinor: 5_000 });
    expect(await put(db, 1_000)).toEqual({ leftMinor: 6_000 });
    expect(await put(db, -2_000, 'SEK')).toEqual({ leftMinor: 4_000 });
    expect(await rowsOf(db)).toEqual([
      [-2_000, 'SEK'],
      [1_000, 'SEK'],
      [5_000, 'SEK'],
    ]);
    expect(await fundsOverview(db, rig.deps())).toMatchObject({ currency: 'SEK' });
  });

  it('none given, or one we do not charge in: refused, nothing is written', async () => {
    const { db } = await without();
    for (const currency of [undefined, '', 'eur', 'EURO', 'XXX', 'HUF', 'EUR ']) {
      await expect(put(db, 1, currency), String(currency)).rejects.toMatchObject(REFUSED);
    }
    // Below 0 stays below 0, whatever the currency.
    await expect(put(db, -1, 'EUR')).rejects.toMatchObject({ code: 'below_zero' });
    expect(await rowsOf(db)).toEqual([]);
    expect(await fundsOverview(db, rig.deps())).toMatchObject({ currency: null });
  });

  it('another than the tenant has: refused, whether a row or only its funding says it', async () => {
    const { db } = await rig.tenant();
    await expect(put(db, 1, 'USD')).rejects.toMatchObject(REFUSED);
    expect(await rowsOf(db)).toEqual([]);
    expect(await put(db, 1, 'EUR')).toEqual({ leftMinor: 1 });
    for (const currency of ['USD', 'XXX']) {
      await expect(put(db, 1, currency)).rejects.toMatchObject(REFUSED);
    }
    expect(await rowsOf(db)).toEqual([[1, 'EUR']]);
  });

  it('two at once with two currencies: one is booked, the other refused', async () => {
    const { db } = await without();
    const both = await Promise.allSettled([put(db, 700, 'EUR'), put(db, 700, 'USD')]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(both.find((one) => one.status === 'rejected')).toMatchObject({ reason: REFUSED });
    expect(await rowsOf(db)).toHaveLength(1);
    expect(await leftOf(db)).toBe(700);
  });

  it('a budget set afterwards costs what is missing, and is refused in another currency', async () => {
    const tenant = await without();
    const { db } = tenant;
    await put(db, 10_000, 'EUR');
    const set = (currency: string) =>
      setBudget(db, tenant.actor(), { budgetMinor: B, currency }, rig.deps());
    expect(await set('USD')).toEqual({ ok: false, reason: 'currency' });
    // 22 days of December are 220.00, and 100.00 are there.
    expect(await set('EUR')).toMatchObject({ ok: true, paid: true });
    expect(await chargesOf(db)).toMatchObject([{ state: 'paid', mediaMinor: 12_000 }]);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: B, currency: 'EUR', renew: true });
    expect(await leftOf(db)).toBe(22_000);
  });

  it('there is enough: the budget holds without a card, and nothing is charged', async () => {
    const tenant = await without({ card: 'none' });
    const { db, customer } = tenant;
    await put(db, 22_000, 'EUR');
    const budget = { budgetMinor: B, currency: 'EUR' };
    expect(await setBudget(db, tenant.actor(), budget, rig.deps())).toEqual({
      ok: true,
      paid: true,
      chargeMinor: 0,
      paymentUrl: null,
    });
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: B, currency: 'EUR', renew: true });
    expect(await invoicesAt(rig.stripe, customer)).toEqual([]);
    expect(await leftOf(db)).toBe(22_000);
  });
});

describe('funds staff: money put in renews', () => {
  /** Money of staff only, no card, 310.00 a month since 10 December, 10.00 spent every day. */
  async function ownCompany() {
    const tenant = await agreedTenant(rig, { card: 'none' });
    const { db } = tenant;
    await adjust(db, 22_000);
    const budget = { budgetMinor: B, currency: 'EUR' };
    expect(await setBudget(db, tenant.actor(), budget, rig.deps())).toMatchObject({ paid: true });
    return tenant;
  }
  /** The same on 30 December: the renewal for January was made on the 27th, and nobody paid it. */
  async function unpaidRenewal() {
    const tenant = await ownCompany();
    await spendDays(tenant.db, '2026-12-10', '2026-12-26');
    await rig.setClock('2026-12-27T08:00:00Z');
    await finishCharges(tenant.db, rig.deps());
    await rig.setClock('2026-12-30T12:00:00Z');
    expect(await renewalsOf(tenant)).toEqual([['2027-01', B, 'open']]);
    return tenant;
  }
  const renewalsOf = async ({ db }: Pick<FundsTenant, 'db'>) =>
    (await chargesOf(db))
      .filter(({ purpose }) => purpose === 'renewal')
      .map(({ throughMonth, mediaMinor, state }) => [throughMonth, mediaMinor, state]);
  const daysOf = async ({ db }: Pick<FundsTenant, 'db'>, month: string) =>
    (await db.read((tx) => paidDays(tx, month, rig.now()))).days;

  it('two turns of the month: put in on the 30th for the whole month, on the 5th for the days left', async () => {
    const tenant = await unpaidRenewal();
    const { db, customer, userId } = tenant;
    expect(await daysOf(tenant, '2027-01')).toBe(0);
    expect(payableNow(rig, customer)).toBe(1);

    // 5.00 are left of December for five days; what is put in is just January.
    expect(await adjust(db, B)).toEqual({ leftMinor: B + 5_000 });
    expect(await renewalsOf(tenant)).toEqual([
      ['2027-01', B, 'void'],
      ['2027-01', 0, 'paid'],
    ]);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: B, wantedMinor: B, renew: true });
    expect(await daysOf(tenant, '2027-01')).toBe(31);
    // The old invoice can be paid no more.
    expect(payableNow(rig, customer)).toBe(0);
    expect(await db.read(unsettledVoids)).toEqual([]);
    const renewed = (await messagesOf(db)).filter(({ kind }) => kind.endsWith('renewed'));
    expect(renewed).toMatchObject([{ userId, key: 'ads-funds:renewed:2027-01' }]);

    await spendDays(db, '2026-12-27', '2027-01-26');
    await rig.setClock('2027-01-27T08:00:00Z');
    await finishCharges(db, rig.deps());
    expect((await renewalsOf(tenant)).at(-1)).toEqual(['2027-02', B, 'open']);
    await spendDays(db, '2027-01-27', '2027-01-31');
    // Nothing is left, so the advertising stands still.
    await spendDays(db, '2027-02-01', '2027-02-04', 0);
    await rig.setClock('2027-02-05T12:00:00Z');
    // 24 of the 28 days are left: 310.00 × 24 / 28, rounded up.
    expect(await adjust(db, 26_572)).toEqual({ leftMinor: 26_572 });
    expect((await renewalsOf(tenant)).slice(-2)).toEqual([
      ['2027-02', B, 'void'],
      ['2027-02', 0, 'paid'],
    ]);
    expect(await daysOf(tenant, '2027-02')).toBe(24);
    expect(await fundingOf(db)).toMatchObject({ budgetMinor: B });
    expect(payableNow(rig, customer)).toBe(0);
    // Nobody paid anything, and the job finds nothing more to do.
    await finishCharges(db, rig.deps());
    expect(await renewalsOf(tenant)).toHaveLength(4);
  });

  it('too little: a smaller renewal is due, the old invoice is void', async () => {
    const tenant = await unpaidRenewal();
    const { db, customer } = tenant;
    expect(await adjust(db, 10_000)).toEqual({ leftMinor: 15_000 });
    expect(await renewalsOf(tenant)).toEqual([
      ['2027-01', B, 'void'],
      ['2027-01', B - 10_000, 'draft'],
    ]);
    const [due] = await db.read((tx) => unpaidCharges(tx));
    // The fee is that of today, on the smaller amount: 15% of 210.00.
    expect(due).toMatchObject({ nextAt: rig.now(), feeBp: 1_500, feeMinor: 3_150 });
    await finishCharges(db, rig.deps());
    expect((await invoicesAt(rig.stripe, customer)).map(({ status }) => status)).toEqual([
      'void',
      'open',
    ]);
  });

  it('the same request twice: one renewal', async () => {
    const tenant = await unpaidRenewal();
    const actor = staff();
    await adjust(tenant.db, 10_000, rig.deps(), actor);
    const renewals = await renewalsOf(tenant);
    expect(await adjust(tenant.db, 10_000, rig.deps(), actor)).toEqual({ leftMinor: 15_000 });
    expect(await renewalsOf(tenant)).toEqual(renewals);
    expect(renewals).toHaveLength(2);
  });

  it('the old invoice was paid meanwhile: its money is carried, nothing is paid twice', async () => {
    const tenant = await unpaidRenewal();
    const { db, customer } = tenant;
    const [invoice] = await invoicesAt(rig.stripe, customer);
    await rig.control(`/mock/invoices/${invoice?.id}/pay`);
    expect(await adjust(db, 10_000)).toEqual({ leftMinor: 15_000 + B });
    await finishCharges(db, rig.deps());
    expect((await renewalsOf(tenant)).at(-1)).toEqual(['2027-01', 0, 'paid']);
    expect(await invoicesAt(rig.stripe, customer)).toMatchObject([{ status: 'paid', payments: 1 }]);
    expect(payableNow(rig, customer)).toBe(0);
    expect(await daysOf(tenant, '2027-01')).toBe(31);
  });

  it('Stripe is silent: booked and renewed all the same, the job ends the old invoice', async () => {
    const tenant = await unpaidRenewal();
    const { db, customer } = tenant;
    const silent = withCall(rig.stripe, 'invoices.voidInvoice', async () => {
      throw new rig.stripe.errors.StripeConnectionError({ message: 'no answer' } as never);
    });
    const answer = await adjust(db, B, { ...rig.deps(), stripe: silent });
    expect(answer).toEqual({ leftMinor: B + 5_000 });
    expect((await renewalsOf(tenant)).at(-1)).toEqual(['2027-01', 0, 'paid']);
    expect(await db.read(unsettledVoids)).toHaveLength(1);
    await finishCharges(db, rig.deps());
    expect(payableNow(rig, customer)).toBe(0);
    expect(await db.read(unsettledVoids)).toEqual([]);
  });

  it('money taken out, collection ended or the key off: nothing is made', async () => {
    const tenant = await unpaidRenewal();
    const { db } = tenant;
    const same = async () => expect(await renewalsOf(tenant)).toEqual([['2027-01', B, 'open']]);
    await adjust(db, -1_000);
    await same();
    await adjust(db, B, keyOff());
    await same();
    await fund(db, { renew: false });
    await adjust(db, B);
    await same();
  });

  it('the month of the renewal is over: it ends, and the job makes the one that is due', async () => {
    const tenant = await unpaidRenewal();
    const { db } = tenant;
    await rig.setClock('2027-02-01T00:00:00Z');
    await adjust(db, B);
    expect(await renewalsOf(tenant)).toEqual([['2027-01', B, 'void']]);
    await finishCharges(db, rig.deps());
    expect((await renewalsOf(tenant)).map(([month]) => month)).toEqual(['2027-01', '2027-02']);
  });

  it('no fee is set any more: it ends, staff are told, and the job makes it when there is one', async () => {
    const tenant = await unpaidRenewal();
    const { db } = tenant;
    await setFeeOverride(db, staff(), null);
    await adjust(db, B);
    expect(await renewalsOf(tenant)).toEqual([['2027-01', B, 'void']]);
    await finishCharges(db, rig.deps());
    expect(alarms).toEqual([{ code: 'fee_missing', tenantId: tenant.tenantId }]);
    await setFeeOverride(db, staff(), 1_500);
    await finishCharges(db, rig.deps());
    expect((await renewalsOf(tenant)).at(-1)).toEqual(['2027-01', 0, 'paid']);
  });

  it('lead finding keeps money open: it is not carried into the new renewal', async () => {
    const tenant = await unpaidRenewal();
    registerBudgetShare({
      view: async () => ({ claimedMinor: 10_000, openMinor: 8_000 }),
      settle: async () => 'open',
    });
    // Five days of 210.00 are 33.90, with the 80.00 kept open 113.90; 360.00 are left.
    expect(await adjust(tenant.db, B)).toEqual({ leftMinor: 36_000 });
    expect((await renewalsOf(tenant)).at(-1)).toEqual(['2027-01', B - (36_000 - 11_390), 'draft']);
  });
});

describe('funds staff: refund', () => {
  const invoiceOf = ({ paid }: Awaited<ReturnType<typeof stoppedTenant>>) =>
    String(paid[0]?.invoiceId);
  /** A tenant that paid and stopped `days` ago. */
  async function stoppedFor(days: number, medias = [MEDIA], more = {}) {
    const tenant = await stoppedTenant(rig, medias, more);
    await rig.advance(days * DAY);
    return tenant;
  }
  /** A port that books 300.00 whenever it is asked, and answers `answer.now`. */
  function finder(answer: { now: 'open' | 'settled' }) {
    const asked = { times: 0 };
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async (tx) => {
        asked.times += 1;
        await bookIn(tx, { sourceKey: 'finder:1', kind: 'shared', mediaMinor: -30_000 });
        return answer.now;
      },
    });
    return asked;
  }
  const OPEN = { name: 'FundsError', code: 'spend_open' };
  /** Neither side has more than the other, and nothing is on its way. */
  async function expectSettled(tenant: FundsTenant): Promise<void> {
    const { ours, stripes } = await wentBack(rig, tenant);
    expect(ours).toEqual(stripes);
    expect(await tenant.db.read((tx) => openRefunds(tx))).toEqual([]);
  }

  it('while spending is open: refused, Stripe and the port are not asked', async () => {
    const asked = finder({ now: 'settled' });
    const silent = { ...rig.deps(), stripe: noStripe() };
    const running = await rig.tenant();
    await fund(running.db, { renew: true });
    await payCharge(rig, running, MEDIA);
    await expect(refund(running.db, silent)).rejects.toMatchObject(OPEN);
    const tenant = await stoppedFor(6);
    await expect(refund(tenant.db, silent)).rejects.toMatchObject(OPEN);
    expect(asked.times).toBe(0);
    noPort();
    await rig.advance(DAY);
    expect(await refund(tenant.db)).toEqual({ refundMinor: MEDIA });
    await expectSettled(tenant);
  });

  it('the figures reader stalled before the stop: refused for 35 days, or until the day comes', async () => {
    const asked = finder({ now: 'settled' });
    // Booked up to the 9th, stopped on the 10th.
    const [comes, never] = [
      await stoppedFor(8, [MEDIA], { spent: 40_000 }),
      await stoppedFor(8, [MEDIA], { spent: 40_000 }),
    ];
    for (const { db } of [comes, never]) await expect(refund(db)).rejects.toMatchObject(OPEN);
    expect(asked.times).toBe(0);
    noPort();
    await spendDay(comes.db, (await stopDayOf(comes)) ?? '', 10_000);
    expect(await refund(comes.db)).toEqual({ refundMinor: 50_000 });
    await rig.advance(35 * DAY);
    expect(await refund(never.db)).toEqual({ refundMinor: 60_000 });
    await expectSettled(never);
  });
  const stopDayOf = async ({ db }: FundsTenant) => {
    const { stoppedAt } = await fundingOf(db);
    return stoppedAt && lastDayOfStop(stoppedAt);
  };

  it('a failed refund again, by a refund of the payment; asked twice: paid once', async () => {
    const tenant = await stoppedFor(7);
    const { db, customer } = tenant;
    await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    expect(await refund(db)).toEqual({ refundMinor: MEDIA });
    const [first] = await refundRows(db);
    await rig.control(`/mock/refunds/${first?.stripeRefundId}/fail`, { reason: 'declined' });
    await syncInvoice(invoiceOf(tenant), rig.deps());
    expect(await leftOf(db)).toBe(MEDIA);

    const answers = await Promise.all([refund(db), refund(db)]);
    expect(answers.map(({ refundMinor }) => refundMinor).sort()).toEqual([0, MEDIA]);
    expect(await refund(db)).toEqual({ refundMinor: 0 });
    expect(await refundRows(db)).toMatchObject([
      { via: 'credit_note', state: 'failed' },
      { via: 'refund', state: 'done', cause: 'staff' },
    ]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    expect(await leftOf(db)).toBe(0);
    await expectSettled(tenant);
  });

  it.each(['open', 'closed'])(
    'the answer lost, the tenant %s: asked again, paid once',
    async (how) => {
      const tenant = await stoppedFor(7);
      const { db, customer } = tenant;
      // The job of a closed tenant does not run, so nothing else would end this refund.
      if (how === 'closed') await closeTenant(tenant.tenantId);
      expect(await refund(db, losing('creditNotes.create'))).toEqual({ refundMinor: MEDIA });
      expect(await refundRows(db)).toMatchObject([{ state: 'sending' }]);
      // Longer than Stripe keeps the key.
      await rig.advance(2 * DAY);
      expect(await refund(db)).toEqual({ refundMinor: 0 });
      expect(await refundRows(db)).toMatchObject([{ state: 'done' }]);
      expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
      await expectSettled(tenant);
    },
  );

  it('after a dispute: the other invoice, and the disputed one once the dispute is won', async () => {
    const tenant = await rig.tenant();
    const { db } = tenant;
    await fund(db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
    const { invoiceId } = await payCharge(rig, tenant, MEDIA);
    await rig.advance(3_600);
    await payCharge(rig, tenant, 40_000);
    const { id } = await rig.control<Stripe.Dispute>(`/mock/invoices/${invoiceId}/dispute`, {});
    await syncInvoice(invoiceId, rig.deps());
    expect(await fundingOf(db)).toMatchObject({ renew: false, stoppedAt: rig.now() });
    await expect(refund(db)).rejects.toMatchObject(OPEN);
    await rig.advance(7 * DAY);
    expect(await refund(db)).toEqual({ refundMinor: 40_000 });
    expect(await leftOf(db)).toBe(0);
    await rig.control(`/mock/disputes/${id}/win`);
    await syncInvoice(invoiceId, rig.deps());
    expect(await refund(db)).toEqual({ refundMinor: MEDIA });
    await expectSettled(tenant);
  });

  it('a closed tenant, and one without the key', async () => {
    const closed = await stoppedFor(7);
    await closeTenant(closed.tenantId);
    expect(await refund(closed.db)).toEqual({ refundMinor: MEDIA });
    await expectSettled(closed);
    const without = await stoppedFor(7);
    expect(await refund(without.db, keyOff())).toEqual({ refundMinor: MEDIA });
    await expectSettled(without);
  });

  it('money that came free after the refund: a day corrected downwards', async () => {
    const tenant = await stoppedFor(0, [MEDIA], { spent: 40_000 });
    const { db } = tenant;
    await spendDay(db, '2026-12-11', 0);
    await rig.advance(7 * DAY);
    expect(await refund(db)).toEqual({ refundMinor: 60_000 });
    await spend(db, 10_000);
    expect(await fundsOverview(db, rig.deps())).toMatchObject({ refundableMinor: 30_000 });
    expect(await refund(db)).toEqual({ refundMinor: 30_000 });
    await expectSettled(tenant);
  });

  it('lead finding under way: refused, its bookings kept; settled: paid back less what it used', async () => {
    const tenant = await stoppedFor(7);
    const { db } = tenant;
    const answer: { now: 'open' | 'settled' } = { now: 'open' };
    finder(answer);
    await expect(refund(db, { ...rig.deps(), stripe: noStripe() })).rejects.toMatchObject(OPEN);
    expect(await leftOf(db)).toBe(70_000);
    expect(await refundRows(db)).toEqual([]);
    expect(alarms).toEqual([{ code: 'share_open', tenantId: tenant.tenantId }]);
    answer.now = 'settled';
    expect(await refund(db)).toEqual({ refundMinor: 70_000 });
    expect(await leftOf(db)).toBe(0);
    await expectSettled(tenant);
  });

  it('this process has no port and the tenant the key of lead finding: refused', async () => {
    const tenant = await stoppedFor(7);
    await expect(refund(tenant.db, finderKey())).rejects.toMatchObject(OPEN);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect(await refundRows(tenant.db)).toEqual([]);
  });

  it('a running tenant with money of staff only: 0, and the port is not asked', async () => {
    const asked = finder({ now: 'settled' });
    const { db } = await rig.tenant();
    await adjust(db, 50_000);
    await fund(db, { renew: true });
    const silent = { ...rig.deps(), stripe: noStripe() };
    expect(await refund(db, silent)).toEqual({ refundMinor: 0 });
    // Stopped, the gift stays too.
    await fund(db, { renew: false, stoppedAt: rig.now() });
    expect(await refund(db, silent)).toEqual({ refundMinor: 0 });
    expect(asked.times).toBe(0);
    expect(await leftOf(db)).toBe(50_000);
  });

  it('a caller with little time: a part is paid back, the next call the rest, none twice', async () => {
    const SECOND = 1_000;
    /** A call that has this time, where each credit note takes two seconds. */
    const call = (db: TenantDb, options?: { sliceMs?: number }) => {
      let made = 0;
      const stripe = withCall(rig.stripe, 'creditNotes.create', (create, args) => {
        made += 1;
        return create(...args);
      });
      const deps = { ...rig.deps(), stripe, ticks: () => made * 2 * SECOND };
      return staffRefund(db, staff(), deps, options);
    };
    const medias = Array.from({ length: 6 }, () => 10_000);
    const tenant = await stoppedFor(7, medias);
    const { db, customer } = tenant;
    // No time at all: nothing is begun, and nothing is lost.
    for (const sliceMs of [0, -1]) {
      expect(await call(db, { sliceMs })).toEqual({ refundMinor: 0 });
    }
    expect(await leftOf(db)).toBe(60_000);
    // Four at a time; then the time is over.
    expect(await call(db, { sliceMs: 5 * SECOND })).toEqual({ refundMinor: 40_000 });
    expect(await leftOf(db)).toBe(20_000);
    expect(await call(db, { sliceMs: 5 * SECOND })).toEqual({ refundMinor: 20_000 });
    expect(await call(db, { sliceMs: 5 * SECOND })).toEqual({ refundMinor: 0 });
    expect(await refundRows(db)).toHaveLength(6);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(6);
    await expectSettled(tenant);

    // Without it, and with more than the 14 seconds: as before, 8 of 9 (16 seconds).
    for (const options of [undefined, { sliceMs: 60 * SECOND }]) {
      const many = await stoppedFor(7, [...medias, ...medias.slice(0, 3)]);
      expect(await call(many.db, options)).toEqual({ refundMinor: 80_000 });
      expect(await call(many.db, options)).toEqual({ refundMinor: 10_000 });
      await expectSettled(many);
    }
  }, 60_000);

  it('nobody but staff', async () => {
    const tenant = await stoppedFor(7);
    const asked = staffRefund(tenant.db, tenant.actor(), rig.deps());
    await expect(asked).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(await leftOf(tenant.db)).toBe(MEDIA);
  });
});

describe('funds staff: compare', () => {
  it('the spending of the account in the month, with corrections and nothing else', async () => {
    const { db } = await rig.tenant();
    await adjust(db, MEDIA);
    await spendDay(db, '2026-11-30', 1);
    await spendDay(db, '2026-12-01', 1_000);
    await spendDay(db, '2026-12-31', 500);
    // Corrected in January, booked for December.
    await rig.setClock('2027-01-05T00:00:00Z');
    await spendDay(db, '2026-12-31', 700);
    await spendDay(db, '2027-01-01', 20);
    await spendDay(db, '2026-12-10', 9_000, 'act_2');
    await book(db, { sourceKey: 'finder:1', kind: 'shared', mediaMinor: -300, day: '2026-12-10' });
    const of = (accountId: string, month: string) => ledgerSpendOf(db, { accountId, month });
    expect(await of('act_1', '2026-12')).toEqual({ spentMinor: 1_700, currency: 'EUR' });
    expect(await of('act_1', '2026-11')).toEqual({ spentMinor: 1, currency: 'EUR' });
    expect(await of('act_2', '2026-12')).toEqual({ spentMinor: 9_000, currency: 'EUR' });
    expect(await of('act_3', '2026-12')).toEqual({ spentMinor: 0, currency: 'EUR' });
  });

  it('spending we carried counts as spending; what is absorbed is none', async () => {
    const { db } = await rig.tenant();
    await adjust(db, 100);
    await spendDay(db, '2026-12-01', 1_000);
    expect(await leftOf(db)).toBe(0);
    const spent = await ledgerSpendOf(db, { accountId: 'act_1', month: '2026-12' });
    expect(spent.spentMinor).toBe(1_000);
  });

  const eur = (spentMinor: number) => ({ spentMinor, currency: 'EUR' });
  const line = (invoicedMinor: number, currency = 'EUR') => ({ invoicedMinor, currency });
  it.each([
    ['equal', eur(10_000), line(10_000), [10_000, 0, 0, true]],
    ['1% less', eur(9_900), line(10_000), [9_900, -100, -100, true]],
    ['1% more', eur(10_100), line(10_000), [10_100, 100, 100, true]],
    ['just above 1%', eur(10_101), line(10_000), [10_101, 101, 101, false]],
    ['a hair above 1%', eur(989_999), line(1_000_000), [989_999, -10_001, -101, false]],
    ['nothing booked', eur(0), line(10_000), [0, -10_000, -10_000, false]],
    ['nothing on either side', eur(0), line(0), [0, 0, 0, true]],
    ['invoiced 0 and booked', eur(1), line(0), [1, 1, null, false]],
    ['another currency', eur(10_000), line(10_000, 'USD'), [0, -10_000, -10_000, false]],
    ['another currency, 0', eur(10_000), line(0, 'USD'), [0, 0, 0, false]],
    ['an empty ledger, 0', { spentMinor: 0, currency: null }, line(0), [0, 0, 0, true]],
    [
      'the largest amounts',
      eur(Number.MAX_SAFE_INTEGER),
      line(1),
      [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER, false],
    ],
  ])('%s', (_what, spend, invoiced, [ledgerMinor, diffMinor, diffBp, ok]) => {
    const answer = compareSpend(spend, invoiced);
    expect(answer).toEqual({ ledgerMinor, diffMinor, diffBp, ok });
  });

  it('refuses a line no platform can have invoiced, by its member', () => {
    const good = { accountId: 'act_1', month: '2026-12', invoicedMinor: 0, currency: 'EUR' };
    expect(() => checkInvoiced(good)).not.toThrow();
    for (const [path, values] of [
      ['accountId', ['', 'x'.repeat(201), 'a\0', '\udc00']],
      ['month', ['', '2026-13', '2026-1', '2026-12-01']],
      ['invoicedMinor', [-1, 0.5, Number.NaN, 2 ** 53]],
      ['currency', ['', 'eur', 'EURO']],
    ] as const) {
      for (const value of values) {
        let refused: unknown;
        try {
          checkInvoiced({ ...good, [path]: value });
        } catch (error) {
          refused = error;
        }
        expect(refused, JSON.stringify(value)).toMatchObject({ code: 'bad_input', path });
      }
    }
  });
});
