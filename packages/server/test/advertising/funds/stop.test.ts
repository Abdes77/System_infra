/**
 * The end of collection, and what is left going back without a person (Q41.518, Q41.519, Q41.529,
 * contract sections 10, 11 and 17.6). `B100` is a budget of 310.00, which costs 220.00 for the 22
 * days that are left on 10 December, the day of every stop here.
 */
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps, FundsPoint } from '../../../src/advertising/funds/deps.ts';
import { runCloseout, runFunds } from '../../../src/advertising/funds/job.ts';
import { openRefunds } from '../../../src/advertising/funds/refund-rows.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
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
  vi.restoreAllMocks();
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

const B100 = 31_000;
const B200 = 62_000;
const REST = 22_000;
const DAY = 86_400;
/** The last day it was anywhere at the stop, 12:00 UTC on the 10th (`lastDayOfStop`). */
const STOP_DAY = '2026-12-11';

/** This many days after the stop, and some seconds. */
const at = (days: number, seconds = 0) => new Date(START.getTime() + (days * DAY + seconds) * 1000);
const toDay = (days: number, seconds = 0) => rig.setClock(at(days, seconds));
const set = (tenant: FundsTenant, budgetMinor: number, deps = rig.deps()) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, deps);
const stop = (tenant: FundsTenant, refundNow = false, deps = rig.deps()) =>
  stopFunds(tenant.db, tenant.actor(), { refundNow }, deps);
const run = ({ db }: FundsTenant, deps: FundsDeps = rig.deps()) => runFunds(jobContext(db), deps);
const silence = () =>
  new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'silent' });
const silentAt = (path: `${string}.${string}`): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, () => Promise.reject(silence())),
});
/** 100 in force and paid. */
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
  expect(payableNow(rig, tenant.customer)).toBe(1);
  return tenant;
}
/** 100 paid, and stopped at `START`: due in 7 days. */
async function stopped() {
  const tenant = await started();
  await stop(tenant, true);
  return tenant;
}
const spent = (db: TenantDb, day: string, spendMinor: number, accountId = 'act_1') =>
  change(db, (tx) => bookSpend(tx, { accountId, day, spendMinor, currency: 'EUR' }));
const dueBack = async ({ db }: FundsTenant) => (await fundingOf(db)).refundAfter;
const auditOf = async (tenantId: string, action: string) =>
  getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query(
      `select a.detail from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid and a.action = $2`,
      [tenantId, action],
    ),
  );
/** This media went back by one credit note, and neither side has more than the other. */
async function expectPaidBack(tenant: FundsTenant, mediaMinor: number, cause = 'asked') {
  const { db, customer } = tenant;
  expect(await refundRows(db)).toMatchObject([{ mediaMinor, cause, state: 'done' }]);
  expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
  expect(await leftOf(db)).toBe(0);
  expect(await dueBack(tenant)).toBeNull();
  const { ours, stripes } = await wentBack(rig, tenant);
  expect(ours).toEqual(stripes);
}
async function expectHeld({ db, customer }: FundsTenant) {
  expect(await refundRows(db)).toEqual([]);
  expect(moneyBackAt(rig, customer).notes).toEqual([]);
}

describe('stop', () => {
  it.each([
    [false, 30],
    [true, 7],
  ])('refundNow %s: collection ends at once, the rest is due in %i days', async (now, days) => {
    const tenant = await started();
    await stop(tenant, now);
    expect(await fundingOf(tenant.db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      wantedMinor: null,
      nextBudgetMinor: null,
      nextFrom: null,
      stoppedAt: START,
      refundAfter: at(days),
    });
    expect((await eventsOf(tenant.tenantId)).at(-1)).toEqual({
      topic: 'advertising.funds.lowered',
      payload: { cause: 'ended' },
    });
    expect(await auditOf(tenant.tenantId, 'advertising.funds.stopped')).toEqual([
      { detail: { refundNow: now } },
    ]);
  });

  it('an unpaid invoice is void, at Stripe too', async () => {
    const tenant = await withUnpaid();
    await stop(tenant);
    expect((await chargesOf(tenant.db)).map(({ state }) => state)).toEqual(['paid', 'void']);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(await tenant.db.read(unsettledVoids)).toEqual([]);
  });

  it('dead before Stripe was told of the void: the job tells it', async () => {
    const tenant = await withUnpaid();
    const deps = rig.deps((point) => {
      if (point === 'void_marked') throw new Crash(point);
    });
    await expect(stop(tenant, false, deps)).rejects.toThrow(Crash);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: at(30) });
    await run(tenant);
    expect(payableNow(rig, tenant.customer)).toBe(0);
    expect(await tenant.db.read(unsettledVoids)).toEqual([]);
  });

  const ATTEMPT: FundsPoint[] = [
    'claimed',
    'draft',
    'stored',
    'line_advertising',
    'line_fee',
    'finalized',
    'opened',
    'paid',
  ];
  it.each(ATTEMPT)('an attempt that runs, at %s: nothing stays payable or kept', async (point) => {
    const tenant = await rig.tenant();
    const { db, customer } = tenant;
    await whileAt(
      point,
      (reached) => set(tenant, B100, rig.deps(reached)),
      () => stop(tenant),
    );
    // Past the lease of the attempt.
    await rig.advance(900);
    await run(tenant);
    const paid = point === 'paid' ? REST : 0;
    expect((await receivedOf(db))[0]).toBe(paid);
    expect(await fundingOf(db)).toMatchObject({ renew: false, budgetMinor: null });
    expect((await chargesOf(db)).map(({ state }) => state)).toEqual(['void']);
    expect(await db.read(unsettledVoids)).toEqual([]);
    const kept = (await invoicesAt(rig.stripe, customer)).filter(({ status }) => status !== 'void');
    expect(kept.map(({ status }) => status)).toEqual(paid > 0 ? ['paid'] : []);

    await toDay(31);
    await run(tenant);
    if (paid > 0) await expectPaidBack(tenant, paid, 'stopped');
    else await expectHeld(tenant);
    expect(await dueBack(tenant)).toBeNull();
  });

  it('a payment that arrives after it: counted, starts nothing, and goes back 30 days later', async () => {
    const tenant = await withUnpaid();
    const { db } = tenant;
    // Stripe did not hear of the void, and the customer still has the page.
    await stop(tenant, true, silentAt('invoices.voidInvoice'));
    const invoiceId = (await chargesOf(db)).at(-1)?.stripeInvoiceId;
    await toDay(3);
    await rig.control(`/mock/invoices/${invoiceId}/pay`);
    await run(tenant);
    expect((await receivedOf(db))[0]).toBe(2 * REST);
    expect(await fundingOf(db)).toMatchObject({ renew: false, budgetMinor: null });
    expect(await dueBack(tenant)).toEqual(at(33));

    await toDay(33, -1);
    await run(tenant);
    await expectHeld(tenant);
    await toDay(33);
    await run(tenant);
    expect((await refundRows(db)).map(({ mediaMinor }) => mediaMinor)).toEqual([REST, REST]);
    expect(await leftOf(db)).toBe(0);
  });

  it('a payment that arrives after all was paid back goes back too', async () => {
    const tenant = await withUnpaid();
    const { db } = tenant;
    const silent = silentAt('invoices.voidInvoice');
    await stop(tenant, true, silent);
    const invoiceId = (await chargesOf(db)).at(-1)?.stripeInvoiceId;
    await toDay(7);
    await expect(run(tenant, silent)).rejects.toThrow('StripeConnectionError');
    await expectPaidBack(tenant, REST);
    await rig.control(`/mock/invoices/${invoiceId}/pay`);
    await toDay(8);
    await run(tenant);
    expect(await dueBack(tenant)).toEqual(at(38));
    await toDay(38);
    await run(tenant);
    expect((await refundRows(db)).map(({ mediaMinor }) => mediaMinor)).toEqual([REST, REST]);
    expect(await leftOf(db)).toBe(0);
  });

  it('a second one with refundNow brings the day forward, never back', async () => {
    const tenant = await started();
    await stop(tenant);
    await toDay(2);
    await stop(tenant, true);
    expect(await fundingOf(tenant.db)).toMatchObject({ stoppedAt: START, refundAfter: at(9) });
    await toDay(3);
    await stop(tenant, true);
    await stop(tenant);
    expect(await fundingOf(tenant.db)).toMatchObject({ stoppedAt: START, refundAfter: at(9) });
    await toDay(9);
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });

  it('setBudget clears it: nothing goes back on the old day', async () => {
    const tenant = await stopped();
    await toDay(1);
    expect(await set(tenant, B100)).toMatchObject({ paid: true });
    expect(await fundingOf(tenant.db)).toMatchObject({
      renew: true,
      stoppedAt: null,
      refundAfter: null,
    });
    await toDay(8);
    await run(tenant);
    await expectHeld(tenant);
  });
});

describe('stop: paid back once', () => {
  it.each([
    ['asked', true, 7],
    ['stopped', false, 30],
  ])('%s: on its day, not before; later runs do nothing', async (cause, refundNow, days) => {
    const tenant = await started();
    await stop(tenant, refundNow);
    await toDay(days, -1);
    await run(tenant);
    await expectHeld(tenant);
    for (const seconds of [0, 900, DAY]) {
      await toDay(days, seconds);
      expect(await run(tenant)).toBeUndefined();
      await expectPaidBack(tenant, REST, cause);
    }
    expect(await auditOf(tenant.tenantId, 'advertising.funds.refund_booked')).toHaveLength(1);
  });

  it('spending of the last days is booked late: it is waited for and not paid back', async () => {
    const tenant = await started();
    const { db } = tenant;
    await spent(db, '2026-12-09', 1_000);
    await spent(db, STOP_DAY, 500, 'act_2');
    await stop(tenant, true);
    for (const days of [7, 12]) {
      await toDay(days);
      await run(tenant);
      await expectHeld(tenant);
      expect(await dueBack(tenant)).toEqual(at(7));
    }
    await spent(db, STOP_DAY, 2_000);
    await run(tenant);
    await expectPaidBack(tenant, REST - 3_500);
  });

  it('a day that is never booked holds it for less than 35 days', async () => {
    const tenant = await started();
    await spent(tenant.db, '2026-12-09', 1_000);
    await stop(tenant, true);
    await toDay(34);
    await run(tenant);
    await expectHeld(tenant);
    await toDay(35);
    await run(tenant);
    await expectPaidBack(tenant, REST - 1_000);
  });

  it('nothing is left: the day is cleared, and the next run writes nothing', async () => {
    const tenant = await started();
    const { db, tenantId } = tenant;
    await spent(db, STOP_DAY, REST);
    await stop(tenant, true);
    await toDay(7);
    for (let runs = 0; runs < 2; runs += 1) {
      await run(tenant);
      await expectHeld(tenant);
      expect(await dueBack(tenant)).toBeNull();
    }
    expect(await auditOf(tenantId, 'advertising.funds.nothing_to_refund')).toHaveLength(1);
  });

  it('nothing is left, and money arrives before the day is cleared: its new day stays', async () => {
    const tenant = await started();
    const { db } = tenant;
    await spent(db, STOP_DAY, REST);
    await stop(tenant, true);
    await toDay(7);
    const read = db.read.bind(db);
    let isPlanned = false;
    vi.spyOn(db, 'read').mockImplementation(async (work) => {
      const answer = await read(work);
      const seen: object = Object(answer);
      // The job has looked once more after it found nothing to plan.
      if (isPlanned && 'refundAfter' in seen) {
        isPlanned = false;
        await fund(getTenantDb(db.tenantId), { refundAfter: at(37) });
      }
      if ('plan' in seen) isPlanned = true;
      return answer;
    });
    await run(tenant);
    vi.restoreAllMocks();
    expect(isPlanned).toBe(false);
    expect(await dueBack(tenant)).toEqual(at(37));
  });

  it('a refund that fails is not begun again', async () => {
    const tenant = await stopped();
    const { db, customer } = tenant;
    await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    await toDay(7);
    await run(tenant);
    const [row] = await refundRows(db);
    await rig.control(`/mock/refunds/${row?.stripeRefundId}/fail`, {
      reason: 'insufficient_funds',
    });
    for (const days of [8, 9, 40]) {
      await toDay(days);
      await run(tenant);
      expect(await refundRows(db)).toMatchObject([{ id: row?.id, state: 'failed' }]);
      expect(moneyBackAt(rig, customer).refunds).toHaveLength(1);
    }
    expect(await leftOf(db)).toBe(REST);
    expect(alarms).toMatchObject([{ code: 'refund_failed', refundId: row?.id }]);
  });

  it('one that is refused at the preview is not begun again', async () => {
    const tenant = await stopped();
    const { db } = tenant;
    const refusal = new rig.stripe.errors.StripeError({
      message: 'no',
      type: 'invalid_request_error',
      statusCode: 400,
    } as never);
    let previews = 0;
    const stripe = withCall(rig.stripe, 'creditNotes.preview', () => {
      previews += 1;
      return Promise.reject(refusal);
    });
    for (const days of [7, 8, 40]) {
      await toDay(days);
      await run(tenant, { ...rig.deps(), stripe });
    }
    expect(previews).toBe(1);
    expect(await refundRows(db)).toMatchObject([{ state: 'failed', refundMinor: 0 }]);
    expect(moneyBackAt(rig, tenant.customer).notes).toEqual([]);
    expect(await leftOf(db)).toBe(REST);
    expect(alarms).toMatchObject([{ code: 'refund_failed' }]);
  });

  it('Stripe is silent before anything is booked: it stays due, and the next run pays back', async () => {
    const tenant = await stopped();
    await toDay(7);
    await expect(run(tenant, silentAt('creditNotes.preview'))).rejects.toThrow(
      'advertising.funds: an item failed (StripeConnectionError)',
    );
    await expectHeld(tenant);
    expect(await dueBack(tenant)).toEqual(at(7));
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });

  const POINTS: FundsPoint[] = ['refund_booked', 'credit_note'];
  it.each(POINTS)('a kill at %s: the next run goes on with it', async (point) => {
    const tenant = await stopped();
    await toDay(7);
    const process = new AbortController();
    const deps = rig.deps((reached) => {
      if (reached !== point) return;
      process.abort();
      throw new Crash(point);
    });
    await expect(runFunds(jobContext(tenant.db, process.signal), deps)).rejects.toThrow('(Crash)');
    expect(await leftOf(tenant.db)).toBe(0);
    await toDay(7, 900);
    await run(tenant);
    await expectPaidBack(tenant, REST);
    expect(await tenant.db.read(openRefunds)).toEqual([]);
  });

  it.each(POINTS)('another worker runs while the first is at %s', async (point) => {
    const tenant = await stopped();
    await toDay(7);
    await whileAt(
      point,
      (reached) => run(tenant, rig.deps(reached)),
      () => run(tenant),
    );
    await toDay(7, 900);
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });

  it('three workers at once', async () => {
    const tenant = await stopped();
    await toDay(7);
    await Promise.all([1, 2, 3].map(() => run(tenant)));
    await toDay(7, 900);
    await run(tenant);
    await expectPaidBack(tenant, REST);
  });
});

describe('stop: lead finding still under way', () => {
  const USED = 5_000;
  /** A port that books what lead finding used and answers `answer`; how often it was asked. */
  function finder(answer: 'settled' | 'open') {
    const port = { answer, asked: 0 };
    registerBudgetShare({
      view: async () => ({ claimedMinor: 0, openMinor: 0 }),
      settle: async (tx) => {
        port.asked += 1;
        await bookEntry(tx, {
          sourceKey: 'finder:1',
          kind: 'shared',
          mediaMinor: -USED,
          feeMinor: 0,
          taxMinor: 0,
          currency: 'EUR',
          accountId: null,
          day: STOP_DAY,
          chargeId: null,
          note: null,
        });
        return port.answer;
      },
    });
    return port;
  }
  const keyOff = (): FundsDeps => ({
    ...rig.deps(),
    platform: Object.assign(Object.create(platformApi()), {
      tenant_runtime: async (id: string) => ({
        ...(await platformApi().tenant_runtime(id)),
        features: ['core'],
      }),
    }),
  });
  /** Each job for a tenant it is meant for, and the seconds between two of its runs. */
  const JOBS = [
    { name: 'advertising.funds', every: 900, go: run },
    {
      name: 'advertising.funds-closeout, key off',
      every: DAY,
      go: ({ db }: FundsTenant) => runCloseout(jobContext(db), keyOff()),
    },
  ];
  const shareRows = async (db: TenantDb) =>
    (await ledgerRows(db)).filter(([, key]) => String(key).startsWith('share_open:'));

  it.each(JOBS)(
    '$name: open for two runs, then settled: paid back once, less what was used',
    async ({ every, go }) => {
      const tenant = await stopped();
      const { db } = tenant;
      const port = finder('open');
      for (const seconds of [0, every]) {
        await toDay(7, seconds);
        expect(await go(tenant)).toBeUndefined();
        await expectHeld(tenant);
        expect(await dueBack(tenant)).toEqual(at(7));
        expect(await leftOf(db)).toBe(REST - USED);
      }
      expect(port.asked).toBe(2);
      port.answer = 'settled';
      for (const runs of [2, 3]) {
        await toDay(7, runs * every);
        await go(tenant);
        await expectPaidBack(tenant, REST - USED);
      }
      expect(port.asked).toBe(4);
    },
  );

  it.each(JOBS)('$name: not asked while spending may be open', async ({ go }) => {
    const tenant = await started();
    const { db } = tenant;
    await spent(db, '2026-12-09', 1_000);
    await stop(tenant, true);
    const port = finder('settled');
    for (const days of [0, 6, 7, 20]) {
      await toDay(days);
      await go(tenant);
    }
    expect(port.asked).toBe(0);
    await expectHeld(tenant);
    await spent(db, STOP_DAY, 0);
    await go(tenant);
    expect(port.asked).toBe(2);
    await expectPaidBack(tenant, REST - 1_000 - USED);
  });

  it.each(JOBS)('$name: without a port nothing is settled first', async ({ go }) => {
    const tenant = await stopped();
    await toDay(7);
    await go(tenant);
    await expectPaidBack(tenant, REST);
    expect(await auditOf(tenant.tenantId, 'advertising.funds.share_settled')).toEqual([]);
  });

  it.each([JOBS, JOBS.toReversed()])(
    'open for ever, both jobs, $name first: one alarm, and paid back once at 35 days',
    async (...jobs) => {
      const tenant = await stopped();
      const { db, tenantId } = tenant;
      const port = finder('open');
      await toDay(6);
      for (const { go } of jobs) await go(tenant);
      expect([port.asked, alarms]).toEqual([0, []]);
      const alarm = { code: 'share_open', tenantId };
      for (const days of [7, 8, 20, 34]) {
        await toDay(days);
        for (const { go } of jobs) {
          await go(tenant);
          expect(alarms).toEqual([alarm]);
        }
      }
      expect(port.asked).toBe(8);
      await expectHeld(tenant);
      for (const days of [35, 36]) {
        await toDay(days);
        for (const { go } of jobs) await go(tenant);
        await expectPaidBack(tenant, REST - USED);
      }
      expect(alarms).toEqual([alarm]);
      expect(await shareRows(db)).toHaveLength(1);
    },
  );
});
