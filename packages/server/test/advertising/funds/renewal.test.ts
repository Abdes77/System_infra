/**
 * The renewal (Q41.516, Q41.529, contract sections 8 and 17.4). A budget of `B` is 3,100.00, which
 * is 100.00 a day in December and in January; every amount was worked out by hand.
 */
import { getTenantDb, platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import {
  inForce,
  isManaged,
  lastSettledDay,
  type NeedInput,
  needOf,
  renewalMonth,
} from '../../../src/advertising/funds/amounts.ts';
import {
  bookEntry,
  ledgerOf,
  lockFunding,
  saveFunding,
} from '../../../src/advertising/funds/book.ts';
import {
  applyPaid,
  type ChargePurpose,
  type ChargeRow,
  chargeOf,
  insertCharge,
  type NewCharge,
  saveCharge,
} from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import { setFeeOverride } from '../../../src/advertising/funds/fee.ts';
import { markVoid } from '../../../src/advertising/funds/invoice.ts';
import { makeRenewal, monthCovered } from '../../../src/advertising/funds/renewal.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { bookSpend } from '../../../src/advertising/funds/spend.ts';
import { windDown } from '../../../src/advertising/funds/stop.ts';
import { type BudgetSharePort, registerBudgetShare } from '../../../src/advertising/share-port.ts';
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
  ledgerRows,
  messagesOf,
  payableNow,
  receivedOf,
  START,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const B = 310_000;
/** The dates of October to December are of 2026, the others of 2027. */
const at = (day: string, time = '12:00:00'): Date =>
  new Date(`${day.startsWith('1') ? 2026 : 2027}-${day}T${time}Z`);
const isoDay = (day: string) => at(day).toISOString().slice(0, 10);

const noPort = () => registerBudgetShare(null as unknown as BudgetSharePort);
/** A port of lead finding with these answers; the months it was asked for. */
function share(claimedMinor: number, openMinor: number): string[][] {
  const asked: string[][] = [];
  registerBudgetShare({
    view: async (_tx, months) => {
      asked.push(months);
      return { claimedMinor, openMinor };
    },
    settle: async () => 'open',
  });
  return asked;
}
afterEach(noPort);

// ---- What happens to a tenant, by the functions of the product, without Stripe ----

const setFee = (db: TenantDb, feeBp: number | null) =>
  setFeeOverride(db, { userId: null, staffId: newId(), requestId: newId() }, feeBp);

/** A tenant that agreed to `budgetMinor` and has the fee of 15%. */
async function agreed(budgetMinor = B): Promise<TenantDb> {
  const db = getTenantDb((await createTestTenant()).tenantId);
  await setFee(db, 1_500);
  await wants(db, budgetMinor);
  return db;
}
const wants = (db: TenantDb, budgetMinor: number) =>
  fund(db, {
    currency: 'EUR',
    renew: true,
    stoppedAt: null,
    wantedMinor: budgetMinor,
    agreedAt: START,
    agreedBy: newId(),
    agreedFeeBp: 1_500,
    agreedBudgetMinor: budgetMinor,
  });

const make = (db: TenantDb, purpose: ChargePurpose, day: string, more: Partial<NewCharge> = {}) => {
  const month = more.month ?? isoDay(day).slice(0, 7);
  const charge = {
    purpose,
    month,
    throughMonth: month,
    budgetMinor: B,
    mediaMinor: B,
    feeBp: 1_500,
    currency: 'EUR',
    ...more,
  };
  return change(db, async (tx) => (await insertCharge(tx, charge, at(day))).charge);
};
/** The money of a charge comes, on a void one as `countVoid` leaves it. */
const payIn = (db: TenantDb, { id }: Pick<ChargeRow, 'id'>, day: string) =>
  change(db, async (tx) => {
    await lockFunding(tx);
    const charge = await chargeOf(tx, id);
    await book(tx, 'received', `paid:${id}`, charge.mediaMinor, { chargeId: id });
    if (charge.state !== 'void') return applyPaid(tx, charge, at(day));
    await saveCharge(tx, id, { nextAt: null, paidAt: at(day) });
    await saveFunding(tx, { budgetMinor: charge.budgetMinor });
  });
const book = (
  tx: TenantWriteTx,
  kind: 'received' | 'shared',
  sourceKey: string,
  mediaMinor: number,
  more: { chargeId?: string; day?: string } = {},
) =>
  bookEntry(tx, {
    sourceKey,
    kind,
    mediaMinor,
    feeMinor: 0,
    taxMinor: 0,
    currency: 'EUR',
    accountId: null,
    day: more.day ?? null,
    chargeId: more.chargeId ?? null,
    note: null,
  });
/** Collection begins with a `first` of this media, made and paid on the day. */
const begin = async (db: TenantDb, day: string, mediaMinor = B, more: Partial<NewCharge> = {}) =>
  payIn(db, await make(db, 'first', day, { mediaMinor, ...more }), day);
/** The account's days from `from` to `to` are booked with this spending each. */
const spend = (db: TenantDb, accountId: string, from: string, to: string, spendMinor: number) =>
  change(db, async (tx) => {
    for (let time = at(from).getTime(); time <= at(to).getTime(); time += 86_400_000) {
      const day = new Date(time).toISOString().slice(0, 10);
      await bookSpend(tx, { accountId, day, spendMinor, currency: 'EUR' });
    }
  });
const uses = (db: TenantDb, n: number, mediaMinor: number, day?: string) =>
  change(db, (tx) => book(tx, 'shared', `finder:${n}`, -mediaMinor, day ? { day } : {}));

const leftOf = async (db: TenantDb) => (await db.read(ledgerOf)).leftMinor;
/** The media of the renewal made at this moment; null when none was. */
const renewalAt = async (db: TenantDb, day: string, deps?: FundsDeps) =>
  (await makeRenewal(db, at(day), deps))?.mediaMinor ?? null;

type Case = [what: string, tell: (db: TenantDb) => Promise<unknown>, day: string, media: number];

describe('renewal: amounts', () => {
  const CASES: Case[] = [
    [
      // Nothing is booked, so all 31 days may still cost 100.00.
      'no account has booked anything: nothing is carried over',
      (db) => begin(db, '12-01'),
      '12-27',
      B,
    ],
    [
      // Left 3,100 − 26 × 80 = 1,020; five days need 500; 520 are carried.
      'one account',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-26', 8_000);
      },
      '12-27',
      258_000,
    ],
    [
      // Left 3,100 − 26 × 60 = 1,540; 11 days need 1,100 less the 360 booked; 800 are carried.
      'several accounts: the days are counted from the slowest',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-26', 6_000);
        await spend(db, 'b', '12-01', '12-20', 0);
      },
      '12-27',
      230_000,
    ],
    [
      // The same with the 25th corrected to 100: left and need are both 40 lower.
      'a day booked after the slowest and corrected later counts as it is now',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-26', 6_000);
        await spend(db, 'a', '12-25', '12-25', 10_000);
        await spend(db, 'b', '12-01', '12-20', 0);
      },
      '12-27',
      230_000,
    ],
    [
      // The need is 500, not 1,100; the 500 that are left are needed.
      'A settled to the 26th with 100 a day, B to the 20th with 0',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-26', 10_000);
        await spend(db, 'b', '12-15', '12-20', 0);
      },
      '12-27',
      B,
    ],
    [
      // Left 1,800; five days need 500; 1,300 are carried.
      'an account closed 30 days ago has no days to come',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '11-27', '11-27', 0);
        await spend(db, 'b', '12-01', '12-26', 5_000);
      },
      '12-27',
      180_000,
    ],
    [
      // Left 3,100; the 22 days from the 10th need 2,200; 900 are carried.
      'started again on 10 December after a stop: no day before it counts',
      async (db) => {
        await begin(db, '12-01');
        await change(db, (tx) => windDown(tx, at('12-05'), 30));
        await wants(db, B);
        // 22 days cost 2,200, and 3,100 were left: a charge of 0, paid at once.
        await make(db, 'first', '12-10', { mediaMinor: 0 });
      },
      '12-27',
      220_000,
    ],
    [
      // 22 days were paid; the 12 from the 20th on need 1,200; 1,000 are carried.
      'made on 10 December and paid on the 20th: the days from the 20th count',
      async (db) => payIn(db, await make(db, 'first', '12-10', { mediaMinor: 220_000 }), '12-20'),
      '12-27',
      210_000,
    ],
    [
      // The second one is newer, but no money came for it: 12 days need 1,200; 1,000 are carried.
      'replaced by another first charge and paid on the 20th: its days count, not those of the other',
      async (db) => {
        const paid = await make(db, 'first', '12-10', { mediaMinor: 220_000 });
        await change(db, (tx) => markVoid(tx, paid.id, at('12-12')));
        const other = await make(db, 'first', '12-12', { mediaMinor: 200_000 });
        await payIn(db, paid, '12-20');
        await change(db, (tx) => markVoid(tx, other.id, at('12-20')));
      },
      '12-27',
      210_000,
    ],
    [
      // Left 3,100 − 31 × 80 − 5 × 20 = 520; two days need 200; 320 of the 24 days are carried.
      'late: only the days left, less what is not needed until yesterday',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-31', 8_000);
        await spend(db, 'a', '01-01', '01-05', 2_000);
      },
      '01-08',
      208_000,
    ],
    [
      // Left 700; the one day of December needs 100; 600 are carried.
      'on the second day of the month it is not late yet',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-30', 8_000);
      },
      '01-02',
      250_000,
    ],
    [
      // Left 3,100 − 32 × 50 = 1,500; the 31st needs 100 less the 50 booked; 1,450 are carried.
      'what is booked of the new month already is not taken off the need of the old one',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-31', 5_000);
        await spend(db, 'a', '01-01', '01-01', 5_000);
        await spend(db, 'b', '12-30', '12-30', 0);
      },
      '01-02',
      165_000,
    ],
    [
      'on the third day it is: 29 days, and nothing is left for the two before',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-31', 10_000);
      },
      '01-03',
      290_000,
    ],
    [
      'more was spent than there was: never above the budget wanted',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-26', 20_000);
      },
      '12-27',
      B,
    ],
    [
      // 1,000 a month is 32.26 a day; 4,900 were left over from before.
      'a lower budget: all of it is carried over',
      async (db) => {
        await begin(db, '12-01', 500_000);
        await spend(db, 'a', '12-01', '12-26', 0);
        await wants(db, 100_000);
        await fund(db, { budgetMinor: 100_000 });
      },
      '12-27',
      0,
    ],
    [
      // The wanted 6,200 less what is left above the need of the 3,100 in force.
      'a higher budget is wanted: the days before it still cost the present one',
      async (db) => {
        await begin(db, '12-01');
        await spend(db, 'a', '12-01', '12-26', 8_000);
        await wants(db, 2 * B);
      },
      '12-27',
      620_000 - 52_000,
    ],
    [
      // Raised later that day: the first charge of the 2nd is void and paid, for its 30 days.
      'collection began on the second day: that month costs the 30 days that were left',
      async (db) => {
        const first = await make(db, 'first', '01-02', { mediaMinor: 300_000 });
        await change(db, (tx) => markVoid(tx, first.id, at('01-02')));
        await payIn(db, first, '01-02');
      },
      '01-02',
      0,
    ],
  ];

  const withFinder: FundsDeps = {
    platform: Object.assign(Object.create(platformApi()), {
      tenant_runtime: async (id: string) => {
        const runtime = await platformApi().tenant_runtime(id);
        return { ...runtime, features: [...(runtime?.features ?? []), 'finder.core'] };
      },
    }),
  };
  const WAYS: [way: string, prepare: () => unknown, deps?: FundsDeps][] = [
    ['no port', noPort],
    ['a port that answers 0 and 0', () => share(0, 0)],
    ['the key finder.core and no port', noPort, withFinder],
  ];
  describe.each(WAYS)('%s', (_way, prepare, deps) => {
    it.each(CASES)('%s', async (_what, tell, day, media) => {
      prepare();
      const db = await agreed();
      await tell(db);
      expect(await renewalAt(db, day, deps)).toBe(media);
    });
  });

  it('fully carried over: 0, recorded, the budget is in force, and it is told once', async () => {
    const rig = await fundsRig();
    try {
      const { db, tenantId } = await agreedTenant(rig);
      await wants(db, 100_000);
      await begin(db, '12-01', 500_000);
      await fund(db, { budgetMinor: 80_000 });
      const before = await ledgerRows(db);
      const made = await makeRenewal(db, at('12-27'), rig.deps());
      expect(made).toMatchObject({
        purpose: 'renewal',
        period: '2027-01',
        throughMonth: '2027-01',
        state: 'paid',
        budgetMinor: 100_000,
        mediaMinor: 0,
        feeMinor: 0,
        taxMinor: 0,
        stripeInvoiceId: null,
        paidAt: at('12-27'),
      });
      expect(await ledgerRows(db)).toEqual(before);
      const funding = await fundingOf(db);
      expect([at('12-31'), at('01-01')].map((day) => inForce(funding, day))).toEqual([
        80_000, 100_000,
      ]);
      expect((await eventsOf(tenantId)).at(-1)).toEqual({
        topic: 'advertising.funds.received',
        payload: { chargeId: made?.id, purpose: 'renewal' },
      });
      expect(await makeRenewal(db, at('12-28'), rig.deps())).toBeNull();
      expect(await messagesOf(db)).toMatchObject([
        { kind: 'advertising.funds.renewed', subject: { chargeId: made?.id } },
      ]);
    } finally {
      await rig.close();
    }
  });

  it('the lower of the fee agreed to and the present one', async () => {
    const [higher, lower] = [await agreed(), await agreed()];
    for (const db of [higher, lower]) await begin(db, '12-01');
    await setFee(higher, 2_000);
    await setFee(lower, 1_000);
    expect(await makeRenewal(higher, at('12-27'))).toMatchObject({
      feeBp: 1_500,
      feeMinor: 46_500,
    });
    expect(await makeRenewal(lower, at('12-27'))).toMatchObject({ feeBp: 1_000, feeMinor: 31_000 });
  });

  it('the need alone, in the examples of the contract', () => {
    const need = (openDays: number, bookedMinor: number) =>
      needOf({
        inForceMinor: B,
        monthDays: 31,
        openDays,
        bookedMinor,
        claimedMinor: 0,
        openMinor: 0,
        isManaged: true,
        isMonthPaid: false,
      });
    expect(need(11, 60_000)).toBe(50_000);
    expect(need(5, 0)).toBe(50_000);
    expect(need(5, 90_000)).toBe(0);
  });

  it.each<[string, string[], string | null, string]>([
    ['no account: from the beginning', [], '2026-12-01', '2026-11-30'],
    ['nothing at all: 35 days', [], null, '2026-11-22'],
    ['an old beginning: 35 days', [], '2026-05-01', '2026-11-22'],
    ['the slowest of two', ['2026-12-26', '2026-12-20'], '2026-12-01', '2026-12-20'],
    ['7 days behind counts', ['2026-12-26', '2026-12-19'], '2026-12-01', '2026-12-19'],
    ['8 days behind does not', ['2026-12-26', '2026-12-18'], '2026-12-01', '2026-12-26'],
    ['all of them silent: from there', ['2026-12-05'], '2026-12-01', '2026-12-05'],
    ['booked before the money was there', ['2026-12-05'], '2026-12-10', '2026-12-09'],
    ['longer ago than 35 days', ['2026-11-21'], null, '2026-11-22'],
  ])('the last settled day on 27 December: %s', (_what, lastDays, began, day) => {
    expect(lastSettledDay(lastDays, began, at('12-27'))).toBe(day);
  });
});

describe('renewal: the share of lead finding', () => {
  /** 1,000.00 a month: 32.26 a day, and 19.36 without the share of 400.00. */
  const BUDGET = 100_000;
  const begun = async (day = '12-01', mediaMinor = BUDGET) => {
    const db = await agreed(BUDGET);
    await begin(db, day, mediaMinor, { budgetMinor: BUDGET });
    return db;
  };

  it('the example of contract 17.5: 1,000.00, and 793.56 without the port', async () => {
    const tell = async () => {
      const db = await begun();
      await spend(db, 'a', '12-01', '12-25', 2_000);
      await uses(db, 1, 10_000);
      return db;
    };
    expect(await renewalAt(await tell(), '12-27')).toBe(79_356);
    const asked = share(40_000, 30_000);
    expect(await renewalAt(await tell(), '12-27')).toBe(100_000);
    // For the present month alone, though the renewal is for the next one.
    expect(asked).toEqual([['2026-12']]);
  });

  it('nobody manages an account: only what is open is kept', async () => {
    share(40_000, 10_000);
    const db = await begun();
    await uses(db, 1, 30_000);
    expect(await renewalAt(db, '12-27')).toBe(40_000);
  });

  it('nobody manages an account, over four months: what is left does not grow', async () => {
    const db = await begun();
    const months = ['12', '01', '02', '03'];
    for (const [n, month] of months.entries()) {
      expect(await leftOf(db)).toBe(BUDGET);
      await uses(db, 2 * n, 30_000);
      share(40_000, 10_000);
      const renewal = await makeRenewal(db, at(`${month}-27`));
      expect(renewal).toMatchObject({ mediaMinor: 40_000, state: 'draft' });
      await payIn(db, renewal as ChargeRow, `${month}-27`);
      await uses(db, 2 * n + 1, 10_000);
    }
    expect(await leftOf(db)).toBe(BUDGET);
  });

  it.each([
    // 12 days: 387.10 were paid, 12 × 19.36 + 300 are needed.
    ['7 days after the beginning', '12-20', 38_710, 100_000],
    // 19 days: 612.91 were paid, 19 × 19.36 + 300 are needed.
    ['14 days after it', '12-13', 61_291, 100_000],
    // 20 days: 645.17 were paid, and only the 300 are kept.
    ['15 days after it', '12-12', 64_517, 65_483],
  ])('no account yet, %s', async (_what, day, paid, media) => {
    share(40_000, 30_000);
    expect(await renewalAt(await begun(day, paid), '12-27')).toBe(media);
  });

  it('the 14 days begin when the first charge was made, not when its money came', async () => {
    share(40_000, 30_000);
    const db = await agreed(BUDGET);
    const media = { mediaMinor: 64_517, budgetMinor: BUDGET };
    // Made 15 days ago and paid 12 days ago: only the 300 are kept.
    await payIn(db, await make(db, 'first', '12-12', media), '12-15');
    expect(await renewalAt(db, '12-27')).toBe(65_483);
  });

  it.each([
    // 18 days: 18 × 19.36 + 300 = 648.48 are needed of 1,000.
    ['14 days ago: its days are kept', '12-13', 64_848],
    ['15 days ago: nobody manages it', '12-12', 30_000],
  ])('the last booked day was %s', async (_what, day, media) => {
    share(40_000, 30_000);
    const db = await begun();
    await spend(db, 'a', '12-01', day, 0);
    expect(await renewalAt(db, '12-27')).toBe(media);
  });

  /** Paused, and booked with 0 every day until the 25th: six days are not settled. */
  const paused = async () => {
    const db = await begun();
    await spend(db, 'a', '12-01', '12-25', 0);
    return db;
  };

  it('an account paused for a month keeps only its days that are not settled', async () => {
    share(40_000, 30_000);
    // 6 × 19.36 + 300 = 416.16 of 1,000.
    expect(await renewalAt(await paused(), '12-27')).toBe(41_616);
  });

  it('no account, and a share of 0 and 0: the rule without a share', async () => {
    share(0, 0);
    expect(await renewalAt(await begun(), '12-27')).toBe(100_000);
  });

  it('a share that rises next month: the present one counts', async () => {
    registerBudgetShare({
      view: async (_tx, months) => ({
        claimedMinor: months.includes('2027-01') ? 80_000 : 40_000,
        openMinor: 30_000,
      }),
      settle: async () => 'open',
    });
    expect(await renewalAt(await paused(), '12-27')).toBe(41_616);
  });

  it('a share above the budget in force: nothing of it is left for advertising', async () => {
    share(150_000, 30_000);
    expect(await renewalAt(await paused(), '12-27')).toBe(30_000);
    // The days at the whole budget, 6 × 32.26, when those are more.
    share(150_000, 5_000);
    expect(await renewalAt(await paused(), '12-27')).toBe(19_356);
  });

  it('a shared row with the day of today moves no settled day and is no spending', async () => {
    share(40_000, 30_000);
    const db = await paused();
    await uses(db, 1, 10_000, isoDay('12-27'));
    expect(await renewalAt(db, '12-27')).toBe(51_616);
  });

  it('a late renewal keeps the same, up to yesterday', async () => {
    share(40_000, 30_000);
    const db = await begun();
    await spend(db, 'a', '12-01', '12-31', 0);
    await spend(db, 'a', '01-01', '01-05', 0);
    // 24 days cost 774.20; 2 × 19.36 + 300 = 338.72 of 1,000 are needed.
    expect(await renewalAt(db, '01-08')).toBe(77_420 - (100_000 - 33_872));
  });

  it.each([
    ['booked with 0 for the day before its first day', true, 59_360],
    ['nothing booked', false, 40_000],
  ])('an account that starts on 22 December, %s', async (_what, isBooked, media) => {
    share(40_000, 30_000);
    const db = await begun();
    await uses(db, 1, 10_000);
    if (isBooked) await spend(db, 'a', '12-21', '12-21', 0);
    expect(await renewalAt(db, '12-27')).toBe(media);
  });

  it('a month a void first charge has paid: the share of that month is not charged again', async () => {
    // Four days and January: 129.04 and 1,000.00, of which lead finding keeps January's 400.
    const paid = async () => {
      const db = await agreed(BUDGET);
      const more = { mediaMinor: 112_904, budgetMinor: BUDGET, throughMonth: '2027-01' };
      const first = await make(db, 'first', '12-28', more);
      await change(db, (tx) => markVoid(tx, first.id, at('12-28')));
      await payIn(db, first, '12-28');
      return db;
    };
    share(40_000, 45_000);
    expect(await renewalAt(await paid(), '12-28')).toBe(0);
    noPort();
    expect(await renewalAt(await paid(), '12-28')).toBe(0);
  });

  it('the rules in their order, without a database', () => {
    const need = (more: Partial<NeedInput>) =>
      needOf({
        inForceMinor: BUDGET,
        monthDays: 31,
        openDays: 6,
        bookedMinor: 0,
        claimedMinor: 40_000,
        openMinor: 30_000,
        isManaged: true,
        isMonthPaid: false,
        ...more,
      });
    expect(need({})).toBe(41_616);
    expect(need({ isMonthPaid: true })).toBe(19_356);
    expect(need({ isMonthPaid: true, isManaged: false })).toBe(19_356);
    expect(need({ isManaged: false })).toBe(30_000);
    expect(need({ isManaged: false, claimedMinor: 0, openMinor: 0 })).toBe(19_356);
    // Only one of the two is 0: there is a share.
    expect(need({ claimedMinor: 0 })).toBe(49_356);
    expect(need({ openMinor: 0 })).toBe(19_356);
    expect(isManaged([], '2026-12-13', at('12-27'))).toBe(true);
    expect(isManaged([], '2026-12-12', at('12-27'))).toBe(false);
    expect(isManaged([], null, at('12-27'))).toBe(false);
  });
});

describe('renewal: once a month', () => {
  const renewals = async (db: TenantDb) =>
    (await chargesOf(db))
      .filter(({ purpose }) => purpose === 'renewal')
      .map(({ period, state }) => [period, state]);
  /** One day before the last try: a renewal nobody paid. */
  const failed = async (db: TenantDb) => {
    const made = (await makeRenewal(db, at('12-27'))) as ChargeRow;
    await change(db, (tx) => saveCharge(tx, made.id, { state: 'failed', nextAt: null }));
    return made;
  };

  it('from the 27th at 00:00, once, also across the turn of the month', async () => {
    const db = await agreed();
    await begin(db, '12-01');
    expect(await makeRenewal(db, at('12-26', '23:59:59'))).toBeNull();
    const made = await makeRenewal(db, at('12-27', '00:00:00'));
    expect(made).toMatchObject({ period: '2027-01', state: 'draft' });
    const later = [
      at('12-27', '00:00:00'),
      at('12-31', '23:59:59'),
      at('01-01', '00:00:00'),
      at('01-03'),
      at('01-26', '23:59:59'),
    ];
    for (const now of later) expect(await makeRenewal(db, now)).toBeNull();
    await payIn(db, made as ChargeRow, '01-02');
    for (const now of later) expect(await makeRenewal(db, now)).toBeNull();
    expect(await makeRenewal(db, at('01-27', '00:00:00'))).toMatchObject({ period: '2027-02' });
    expect(await renewals(db)).toEqual([
      ['2027-01', 'paid'],
      ['2027-02', 'draft'],
    ]);
  });

  it.each([
    ['2026-12-26T23:59:59Z', '2026-12'],
    ['2026-12-27T00:00:00Z', '2027-01'],
    ['2027-01-01T00:00:00Z', '2027-01'],
    ['2027-02-23T23:59:59Z', '2027-02'],
    ['2027-02-24T00:00:00Z', '2027-03'],
    ['2028-02-25T00:00:00Z', '2028-03'],
  ])('at %s the month is %s', (now, month) => {
    expect(renewalMonth(new Date(now))).toBe(month);
  });

  it('five at the same moment make one', async () => {
    const db = await agreed();
    await begin(db, '12-01');
    const made = await Promise.all([1, 2, 3, 4, 5].map(() => makeRenewal(db, at('12-27'))));
    expect(made.filter(Boolean)).toHaveLength(1);
    expect(await renewals(db)).toEqual([['2027-01', 'draft']]);
  });

  it('an unpaid one covers its month; the next one voids it, and it is not made again', async () => {
    const db = await agreed();
    await begin(db, '12-01');
    await failed(db);
    for (const day of ['01-02', '01-10', '01-26']) expect(await renewalAt(db, day)).toBeNull();
    expect(await makeRenewal(db, at('01-27'))).toMatchObject({ period: '2027-02' });
    // January is covered by nothing now, but its days are over.
    for (const day of ['01-27', '01-28', '01-31', '02-01']) {
      expect(await renewalAt(db, day)).toBeNull();
    }
    expect(await renewals(db)).toEqual([
      ['2027-01', 'void'],
      ['2027-02', 'draft'],
    ]);
  });

  it('an unpaid raise is replaced, and the budget wanted is renewed', async () => {
    const db = await agreed();
    await begin(db, '12-01');
    await wants(db, 2 * B);
    const raise = await make(db, 'raise', '12-26', { budgetMinor: 2 * B, mediaMinor: 60_000 });
    expect(await makeRenewal(db, at('12-27'))).toMatchObject({ budgetMinor: 2 * B });
    expect(await db.read((tx) => chargeOf(tx, raise.id))).toMatchObject({ state: 'void' });
  });

  it('a renewal that was voided is made anew for its month', async () => {
    const db = await agreed();
    await begin(db, '12-01');
    const { id } = await failed(db);
    await change(db, (tx) => markVoid(tx, id, at('12-28')));
    expect(await makeRenewal(db, at('12-28'))).toMatchObject({ period: '2027-01#2' });
    expect(await renewalAt(db, '12-29')).toBeNull();
  });

  it('covered: by a renewal for it or a first charge that reaches it, unless void', () => {
    const charge = (purpose: ChargePurpose, month: string, more: object = {}) =>
      ({ purpose, period: month, throughMonth: month, state: 'paid', ...more }) as ChargeRow;
    const covered = (...charges: ChargeRow[]) =>
      ['2026-12', '2027-01', '2027-02'].filter((month) => monthCovered(charges, month));
    const twoMonths = { throughMonth: '2027-01' };
    expect(covered()).toEqual([]);
    expect(covered(charge('first', '2026-12'))).toEqual(['2026-12']);
    expect(covered(charge('first', '2026-12', twoMonths))).toEqual(['2026-12', '2027-01']);
    expect(covered(charge('first', '2026-12', { ...twoMonths, state: 'void' }))).toEqual([]);
    expect(covered(charge('renewal', '2027-01', { state: 'failed' }))).toEqual(['2027-01']);
    expect(covered(charge('renewal', '2027-01', { state: 'void' }))).toEqual([]);
    // A raise makes a month dearer that something else pays for.
    expect(covered(charge('raise', '2026-12', twoMonths))).toEqual([]);
  });

  it.each<[string, Parameters<typeof fund>[1]]>([
    ['collection has ended', { renew: false }],
    ['no budget is in force', { budgetMinor: null }],
    ['nobody agreed', { agreedAt: null }],
  ])('%s: none', async (_what, patch) => {
    const db = await agreed();
    await begin(db, '12-01');
    await fund(db, patch);
    expect(await renewalAt(db, '12-27')).toBeNull();
    expect(await renewals(db)).toEqual([]);
  });

  it('no fee is set any more: no charge, and one alarm for the month', async () => {
    const db = await agreed();
    await begin(db, '12-01');
    await setFee(db, null);
    const alarms: unknown[] = [];
    setFundsAlarm((alarm) => {
      alarms.push(alarm);
    });
    try {
      const before = await db.read(ledgerOf);
      await Promise.all([renewalAt(db, '12-27'), renewalAt(db, '12-27')]);
      for (const day of ['12-28', '01-01', '01-26']) expect(await renewalAt(db, day)).toBeNull();
      expect(alarms).toEqual([{ code: 'fee_missing', tenantId: db.tenantId }]);
      expect(await renewalAt(db, '01-27')).toBeNull();
      expect(alarms).toHaveLength(2);
      expect(await db.read(ledgerOf)).toEqual(before);
      expect(await renewals(db)).toEqual([]);
      // With a fee again it is made, late.
      await setFee(db, 1_500);
      expect(await renewalAt(db, '02-03')).not.toBeNull();
    } finally {
      setFundsAlarm(null);
    }
  });
});

describe('renewal: not while the first is unpaid', () => {
  it('none in the month nor before the next, also with a budget in force', async () => {
    const db = await agreed();
    const first = await make(db, 'first', '12-20');
    for (const day of ['12-20', '12-27', '01-02', '01-05']) {
      expect(await renewalAt(db, day)).toBeNull();
    }
    await fund(db, { budgetMinor: B });
    expect(await renewalAt(db, '12-27')).toBeNull();
    await payIn(db, first, '12-28');
    expect(await renewalAt(db, '12-28')).not.toBeNull();
  });
});

describe('with the stand-in of Stripe', () => {
  let rig: FundsRig;
  beforeAll(async () => {
    rig = await fundsRig();
  });
  afterEach(() => rig.setClock(START));
  afterAll(async () => {
    setFundsAlarm(null);
    await rig.close();
  });

  const set = (tenant: FundsTenant, budgetMinor: number) =>
    setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());
  const decline = ({ customer }: FundsTenant) =>
    rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
  const jobOn = async (tenant: FundsTenant, ...moments: (string | Date)[]) => {
    for (const moment of moments) {
      await rig.setClock(moment);
      await finishCharges(tenant.db, rig.deps());
    }
  };
  const statesOf = async ({ db }: FundsTenant) =>
    (await chargesOf(db)).map(({ purpose, state }) => [purpose, state]);

  describe('renewal: not after an abandoned first', () => {
    /** No charge for the running month nor the next, whatever the job does. */
    async function expectOver(tenant: FundsTenant, endedAt: Date) {
      expect(await fundingOf(tenant.db)).toMatchObject({
        renew: false,
        budgetMinor: null,
        wantedMinor: null,
        stoppedAt: endedAt,
        refundAfter: new Date(endedAt.getTime() + 30 * 86_400_000),
      });
      await jobOn(tenant, '2026-12-25T00:00:00Z', '2026-12-27T00:00:00Z', '2027-01-04T00:00:00Z');
      expect(await statesOf(tenant)).toEqual([['first', 'void']]);
      expect(await receivedOf(tenant.db)).toEqual([0, 0, 0]);
      expect(payableNow(rig, tenant.customer)).toBe(0);
    }

    it('unpaid for 14 days', async () => {
      const tenant = await rig.tenant();
      await rig.control(`/mock/customers/${tenant.customer}/cards/remove`);
      expect(await set(tenant, 31_000)).toMatchObject({ paid: false });
      await jobOn(tenant, '2026-12-13T12:00:00Z', '2026-12-24T11:59:59Z');
      expect(await fundingOf(tenant.db)).toMatchObject({ renew: true });
      expect(payableNow(rig, tenant.customer)).toBe(1);
      await jobOn(tenant, '2026-12-24T12:00:00Z');
      expect((await eventsOf(tenant.tenantId)).at(-1)).toEqual({
        topic: 'advertising.funds.lowered',
        payload: { cause: 'ended' },
      });
      await expectOver(tenant, new Date('2026-12-24T12:00:00Z'));
      expect(await invoicesAt(rig.stripe, tenant.customer)).toMatchObject([{ status: 'void' }]);
    });

    it('paid in the last moment, and nobody was told: it goes on', async () => {
      const tenant = await rig.tenant();
      await rig.control(`/mock/customers/${tenant.customer}/cards/remove`);
      expect(await set(tenant, 31_000)).toMatchObject({ paid: false });
      await jobOn(tenant, '2026-12-24T11:59:00Z');
      const [charge] = await chargesOf(tenant.db);
      expect(charge).toMatchObject({ state: 'open', syncedAt: rig.now() });
      await rig.control(`/mock/invoices/${charge?.stripeInvoiceId}/pay`);
      // Less than 15 minutes since the invoice was read: only the last look finds it.
      await jobOn(tenant, '2026-12-24T12:00:00Z');
      expect(await fundingOf(tenant.db)).toMatchObject({ renew: true, budgetMinor: 31_000 });
      expect((await receivedOf(tenant.db))[0]).toBe(22_000);
    });

    it('paid without money', async () => {
      setFundsAlarm(() => {});
      const tenant = await rig.tenant();
      // All but 0.30 of it is covered by credit, and Stripe charges nothing so small.
      await rig.stripe.customers.createBalanceTransaction(tenant.customer, {
        amount: 30 - (22_000 + 3_300 + 6_325),
        currency: 'eur',
      });
      expect(await set(tenant, 31_000)).toMatchObject({ paid: false });
      await expectOver(tenant, START);
    });
  });

  describe('renewal: the new budget begins with its month', () => {
    it('100 in force and 300 wanted: 100 until 31 December, 300 from 1 January, without a job', async () => {
      const tenant = await rig.tenant();
      expect(await set(tenant, 31_000)).toMatchObject({ paid: true });
      await rig.setClock('2026-12-27T08:00:00Z');
      await decline(tenant);
      expect(await set(tenant, 93_000)).toMatchObject({ paid: false });
      await jobOn(tenant, '2026-12-27T08:15:00Z');
      expect(await statesOf(tenant)).toEqual([
        ['first', 'paid'],
        ['raise', 'void'],
        ['renewal', 'paid'],
      ]);
      const held = async (day: string) => inForce(await fundingOf(tenant.db), new Date(day));
      expect(await held('2026-12-27T08:15:00Z')).toBe(31_000);
      expect(await held('2026-12-31T23:59:59.999Z')).toBe(31_000);
      expect(await held('2027-01-01T00:00:00Z')).toBe(93_000);
      // The job only writes it over.
      expect(await fundingOf(tenant.db)).toMatchObject({
        budgetMinor: 31_000,
        nextBudgetMinor: 93_000,
        nextFrom: '2027-01',
      });
      await jobOn(tenant, '2027-01-01T00:00:00Z');
      expect(await fundingOf(tenant.db)).toMatchObject({
        budgetMinor: 93_000,
        nextBudgetMinor: null,
        nextFrom: null,
      });
      expect(await held('2027-01-01T00:00:00Z')).toBe(93_000);
      expect(await statesOf(tenant)).toHaveLength(3);
    });
  });
});
