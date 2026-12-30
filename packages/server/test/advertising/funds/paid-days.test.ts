/** Which days of a month are paid, and the moment a charge keeps (Q41.529, contract section 17.3). */
import { getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import * as fc from 'fast-check';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { bookEntry, lockFunding, saveFunding } from '../../../src/advertising/funds/book.ts';
import {
  applyPaid,
  type ChargePurpose,
  type ChargeRow,
  chargeOf,
  insertCharge,
  isUnpaid,
  type NewCharge,
  saveCharge,
  unpaidCharges,
} from '../../../src/advertising/funds/charges.ts';
import { paidDays } from '../../../src/advertising/funds/coverage.ts';
import { ensureInvoice, markVoid, settleVoid } from '../../../src/advertising/funds/invoice.ts';
import { windDown } from '../../../src/advertising/funds/stop.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { change, claimedCharge, type FundsRig, fund, fundsRig, START } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400_000;
const JANUARY = { month: '2027-01', throughMonth: '2027-01' };
/** Noon in UTC of a day given as `12-10`; January and February are those of 2027. */
const noon = (day: string): Date =>
  new Date(`${day.startsWith('12') ? 2026 : 2027}-${day}T12:00:00Z`);

const newDb = async (): Promise<TenantDb> => getTenantDb((await createTestTenant()).tenantId);
const daysOf = async (db: TenantDb, month: string, at: Date): Promise<number> =>
  (await db.read((tx) => paidDays(tx, month, at))).days;

// ---- What happens to a tenant, by the functions of the product, without Stripe ----

type Ask = Partial<Omit<NewCharge, 'purpose'>>;

const make = async (tx: TenantWriteTx, purpose: ChargePurpose, at: Date, more: Ask = {}) => {
  const month = more.month ?? at.toISOString().slice(0, 7);
  const charge = {
    purpose,
    month,
    throughMonth: month,
    budgetMinor: 100_000,
    mediaMinor: 100_000,
    feeBp: 1_500,
    currency: 'EUR',
    ...more,
  };
  return (await insertCharge(tx, charge, at)).charge;
};
/** A start as `setBudget` makes it: what is unpaid becomes void, and the stop is over. */
const begin = async (tx: TenantWriteTx, at: Date, more?: Ask) => {
  await lockFunding(tx);
  for (const { id } of await unpaidCharges(tx)) await markVoid(tx, id, at);
  await saveFunding(tx, { renew: true, refundAfter: null, stoppedAt: null });
  return make(tx, 'first', at, more);
};
/** The money of a charge comes. On a void one it leaves what `countVoid` leaves (tested below). */
const payIn = async (tx: TenantWriteTx, { id }: ChargeRow, at: Date) => {
  const charge = await chargeOf(tx, id);
  if (charge.state === 'void') await saveCharge(tx, id, { nextAt: null, paidAt: at });
  else await applyPaid(tx, charge, at);
};

/** The same, each in a change of its own, by the day. */
const story = (db: TenantDb) => {
  const first = (day: string | Date, more?: Ask) =>
    change(db, (tx) => begin(tx, typeof day === 'string' ? noon(day) : day, more));
  const pay = (charge: ChargeRow, day: string | Date) =>
    change(db, (tx) => payIn(tx, charge, typeof day === 'string' ? noon(day) : day));
  const ask = (purpose: ChargePurpose, day: string, more?: Ask) =>
    change(db, (tx) => make(tx, purpose, noon(day), more));
  return {
    first,
    pay,
    ask,
    renewal: (day: string, more?: Ask) => ask('renewal', day, { ...JANUARY, ...more }),
    paidFirst: async (day: string | Date, more?: Ask) => pay(await first(day, more), day),
    stop: (day: string, days: 7 | 30 = 7) => change(db, (tx) => windDown(tx, noon(day), days)),
    /** Voids a charge that something else replaces. */
    drop: ({ id }: ChargeRow, day: string) => change(db, (tx) => markVoid(tx, id, noon(day))),
  };
};
type Story = ReturnType<typeof story>;

/** Staff put money in or take it out; without a `day` the row only has the time it was written. */
const adjust = (db: TenantDb, mediaMinor: number, day: string | null, createdAt = START) =>
  change(db, async (tx) => {
    await lockFunding(tx);
    await tx.query(
      `insert into tenant.ads_funds (tenant_id, id, source_key, kind, media_minor, fee_minor,
         tax_minor, currency, day, created_at)
       values ($1::uuid, $2::uuid, $3, 'adjusted', $4::bigint, 0, 0, 'EUR', $5::date,
         $6::timestamptz)`,
      [tx.tenantId, newId(), `adjust:${newId()}`, mediaMinor, day, createdAt.toISOString()],
    );
  });

/** What happened, the day it is asked on, and the days paid in December and January. */
type Case = [
  what: string,
  tell: (s: Story, db: TenantDb) => Promise<unknown>,
  asked: string,
  december: number,
  january: number,
];

/** `first` A of 1 December, unpaid when collection stops on the 3rd. */
const unpaidAtStop = async (s: Story) => {
  const a = await s.first('12-01');
  await s.stop('12-03');
  return a;
};

const TABLE: Case[] = [
  ['made and paid on 10 December', (s) => s.paidFirst('12-10'), '12-10', 22, 0],
  [
    'made on 10 December, paid on the 14th',
    async (s) => s.pay(await s.first('12-10'), '12-14'),
    '12-14',
    18,
    0,
  ],
  [
    'made and paid on 28 December, through January',
    (s) => s.paidFirst('12-28', { throughMonth: '2027-01' }),
    '12-28',
    4,
    31,
  ],
  [
    'the same, paid on 2 January',
    async (s) => s.pay(await s.first('12-28', { throughMonth: '2027-01' }), '01-02'),
    '01-02',
    0,
    30,
  ],
  [
    'the renewal of January paid on 27 December',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
    },
    '12-27',
    22,
    31,
  ],
  [
    'the same with a renewal of 0: carried over',
    async (s) => {
      await s.paidFirst('12-10');
      await s.renewal('12-27', { mediaMinor: 0 });
    },
    '12-27',
    22,
    31,
  ],
  [
    'that renewal unpaid',
    async (s) => {
      await s.paidFirst('12-10');
      await s.renewal('12-27');
    },
    '12-27',
    22,
    0,
  ],
  [
    'that renewal paid on 8 January',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '01-08');
    },
    '01-08',
    22,
    24,
  ],
  [
    'paid for January, stopped on 5 January',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
      await s.stop('01-05');
    },
    '01-05',
    0,
    0,
  ],
  [
    'started again on 12 January, paid on the 13th',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
      await s.stop('01-05');
      await s.pay(await s.first('01-12'), '01-13');
    },
    '01-13',
    0,
    19,
  ],
  [
    'the same, but what was left covers the new first',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
      await s.stop('01-05');
      await s.first('01-12', { mediaMinor: 0 });
    },
    '01-12',
    0,
    20,
  ],
  [
    'A of 1 December, stopped, B made on the 10th, A paid on the 10th',
    async (s) => {
      const a = await unpaidAtStop(s);
      await s.first('12-10');
      await s.pay(a, '12-10');
    },
    '12-10',
    22,
    0,
  ],
  [
    "the same, but A's money came on the 5th, before B",
    async (s) => {
      await s.pay(await unpaidAtStop(s), '12-05');
      await s.first('12-10');
    },
    '12-10',
    0,
    0,
  ],
  [
    'the same, once B is paid on the 11th',
    async (s) => {
      await s.pay(await unpaidAtStop(s), '12-05');
      await s.pay(await s.first('12-10'), '12-11');
    },
    '12-11',
    21,
    0,
  ],
];

const MORE: Case[] = [
  ['a first that is not paid', (s) => s.first('12-10'), '12-10', 0, 0],
  ['a first of 0', (s) => s.first('12-10', { mediaMinor: 0 }), '12-10', 22, 0],
  [
    'the last moment of December in UTC',
    (s) => s.paidFirst(new Date('2026-12-31T23:59:59.999Z'), { throughMonth: '2027-01' }),
    '01-01',
    1,
    31,
  ],
  [
    'the first moment of January in UTC',
    async (s) => {
      const charge = await s.first('12-31', { throughMonth: '2027-01' });
      await s.pay(charge, new Date('2027-01-01T00:00:00Z'));
    },
    '01-01',
    0,
    31,
  ],
  [
    'the first moment of December in UTC',
    (s) => s.paidFirst(new Date('2026-12-01T00:00:00Z')),
    '12-01',
    31,
    0,
  ],
  [
    'a renewal paid on the last day of January',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '01-31');
    },
    '01-31',
    22,
    1,
  ],
  [
    'a dispute: collection ends with 30 days',
    async (s) => {
      await s.paidFirst('12-10');
      await s.stop('12-12', 30);
    },
    '12-12',
    0,
    0,
  ],
  [
    'an abandoned first, whose money comes after all',
    async (s) => {
      const a = await s.first('12-10');
      await s.stop('12-14', 30);
      await s.pay(a, '12-15');
    },
    '12-15',
    0,
    0,
  ],
  [
    'a new start in the same month, not paid yet, with January paid before the stop',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
      await s.stop('12-28');
      await s.first('12-29');
    },
    '12-29',
    0,
    0,
  ],
  [
    'the same, paid on the 30th: only what the new first pays for',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
      await s.stop('12-28');
      await s.pay(await s.first('12-29'), '12-30');
    },
    '12-30',
    2,
    0,
  ],
  [
    'all of that in one moment: what was made before the new first does not count',
    async (s) => {
      await s.paidFirst('12-28');
      await s.pay(await s.renewal('12-28'), '12-28');
      await s.stop('12-28');
      await s.first('12-28');
    },
    '12-28',
    0,
    0,
  ],
  [
    'a first replaced by a first and paid later',
    async (s) => {
      const a = await s.first('12-10');
      await s.first('12-11');
      await s.pay(a, '12-13');
    },
    '12-13',
    19,
    0,
  ],
  [
    'the same, all in one moment',
    async (s) => {
      const a = await s.first('12-10');
      await s.first('12-10');
      await s.pay(a, '12-10');
    },
    '12-10',
    22,
    0,
  ],
  [
    'both turn out to be paid: the days of the earlier money',
    async (s) => {
      const a = await s.first('12-10');
      const b = await s.first('12-11');
      await s.pay(a, '12-13');
      await s.pay(b, '12-15');
    },
    '12-15',
    19,
    0,
  ],
  [
    'a replaced first of two months, paid in January',
    async (s) => {
      const a = await s.first('12-28', { throughMonth: '2027-01' });
      await s.first('01-03');
      await s.pay(a, '01-04');
    },
    '01-04',
    0,
    28,
  ],
  [
    'a void raise that was paid',
    async (s) => {
      await s.first('12-10');
      const raise = await s.ask('raise', '12-11', { throughMonth: '2027-01' });
      await s.drop(raise, '12-12');
      await s.pay(raise, '12-12');
    },
    '12-12',
    0,
    0,
  ],
  [
    'a void renewal that was paid',
    async (s) => {
      await s.paidFirst('12-10');
      const renewal = await s.renewal('12-27');
      await s.drop(renewal, '12-28');
      await s.pay(renewal, '12-28');
    },
    '12-28',
    22,
    0,
  ],
  [
    'a renewal of the order before, paid after the new first was made',
    async (s) => {
      await s.paidFirst('12-10');
      const renewal = await s.renewal('12-27');
      await s.stop('12-28');
      await s.first('12-29');
      await s.pay(renewal, '12-30');
    },
    '12-30',
    0,
    0,
  ],
  [
    'a raise in this month, paid',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.ask('raise', '12-15', { budgetMinor: 200_000 }), '12-15');
    },
    '12-15',
    22,
    0,
  ],
  [
    'a raise with January paid too',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27'), '12-27');
      const both = { budgetMinor: 200_000, throughMonth: '2027-01' };
      await s.pay(await s.ask('raise', '12-28', both), '12-28');
    },
    '12-28',
    22,
    31,
  ],
  [
    'a raise says January is paid, but no renewal does',
    async (s) => {
      await s.paidFirst('12-10');
      await s.pay(await s.ask('raise', '12-28', { throughMonth: '2027-01' }), '12-28');
    },
    '12-28',
    22,
    0,
  ],
  [
    'a lowering in this month',
    async (s, db) => {
      await s.paidFirst('12-10');
      await fund(db, { budgetMinor: 10_000, wantedMinor: 10_000 });
    },
    '12-15',
    22,
    0,
  ],
  [
    'a lowering with January paid too',
    async (s, db) => {
      await s.paidFirst('12-10');
      await s.pay(await s.renewal('12-27', { budgetMinor: 300_000 }), '12-27');
      const next = { nextBudgetMinor: null, nextFrom: null };
      await fund(db, { budgetMinor: 10_000, wantedMinor: 10_000, ...next });
    },
    '12-28',
    22,
    31,
  ],
  [
    'money of staff beside a charge that is not paid',
    async (s, db) => {
      await adjust(db, 1_000, '2026-12-05');
      await s.first('12-10');
    },
    '12-10',
    0,
    0,
  ],
  [
    'a charge paid before the column was there',
    async (s, db) => {
      const { id } = await s.first('12-10');
      await change(db, (tx) => saveCharge(tx, id, { state: 'paid' }));
    },
    '12-10',
    0,
    0,
  ],
];

const told = async (tell: Case[1]): Promise<TenantDb> => {
  const db = await newDb();
  await tell(story(db), db);
  return db;
};

describe('funds readers: paidDays', () => {
  it.each([...TABLE, ...MORE])('%s', async (_what, tell, asked, december, january) => {
    const db = await told(tell);
    const at = noon(asked);
    expect(await db.read((tx) => paidDays(tx, '2026-12', at))).toEqual({ days: december, of: 31 });
    expect(await db.read((tx) => paidDays(tx, '2027-01', at))).toEqual({ days: january, of: 31 });
    // No case pays for the month before or the one after.
    expect(await db.read((tx) => paidDays(tx, '2026-11', at))).toEqual({ days: 0, of: 30 });
    expect(await db.read((tx) => paidDays(tx, '2027-02', at))).toEqual({ days: 0, of: 28 });
  });

  it('a tenant with nothing, with an empty funding row, and one that stopped without a charge', async () => {
    const db = await newDb();
    expect(await daysOf(db, '2026-12', START)).toBe(0);
    await fund(db, { currency: 'EUR', renew: true });
    expect(await daysOf(db, '2026-12', START)).toBe(0);
    await adjust(db, 1_000, '2026-12-10');
    expect(await daysOf(db, '2026-12', START)).toBe(22);
    await story(db).stop('12-10');
    expect(await daysOf(db, '2026-12', START)).toBe(0);
  });

  it('February of a leap year', async () => {
    const db = await newDb();
    const charge = await story(db).first(new Date('2028-02-01T09:00:00Z'));
    await story(db).pay(charge, new Date('2028-02-29T09:00:00Z'));
    const at = new Date('2028-02-29T10:00:00Z');
    expect(await db.read((tx) => paidDays(tx, '2028-02', at))).toEqual({ days: 1, of: 29 });
    expect(await db.read((tx) => paidDays(tx, '2028-03', at))).toEqual({ days: 0, of: 31 });
  });

  it('only money of staff: from the day it was put in, for the present month alone', async () => {
    const db = await newDb();
    await adjust(db, 1_000, '2026-12-14');
    // More later, and some taken out again: the first day stays.
    await adjust(db, 500, '2026-12-20');
    await adjust(db, -300, '2026-12-02');
    expect(await daysOf(db, '2026-12', noon('12-20'))).toBe(18);
    expect(await daysOf(db, '2027-01', noon('12-20'))).toBe(0);
    // Put in in an earlier month: the whole one counts, and December is no longer the present one.
    expect(await daysOf(db, '2027-01', noon('01-05'))).toBe(31);
    expect(await daysOf(db, '2026-12', noon('01-05'))).toBe(0);
    await adjust(db, -1_200, '2027-01-05');
    expect(await daysOf(db, '2027-01', noon('01-05'))).toBe(0);
  });

  it('only money of staff, without a day: the UTC day it was written', async () => {
    const db = await newDb();
    await adjust(db, 1_000, null, new Date('2026-12-14T23:30:00-03:00'));
    expect(await daysOf(db, '2026-12', noon('12-20'))).toBe(17);
  });

  it('what lead finding used is no money of staff', async () => {
    const db = await newDb();
    await adjust(db, 100, '2026-12-14');
    const used = { feeMinor: 0, taxMinor: 0, currency: 'EUR', accountId: null, chargeId: null };
    await change(db, (tx) =>
      bookEntry(tx, {
        ...used,
        sourceKey: 'finder:2026-12-15:1',
        kind: 'shared',
        mediaMinor: -100,
        day: '2026-12-15',
        note: null,
      }),
    );
    expect(await daysOf(db, '2026-12', noon('12-20'))).toBe(18);
  });

  it('the rows of another tenant change nothing', async () => {
    const [stopped, paying, empty] = [await newDb(), await newDb(), await newDb()];
    await story(paying).paidFirst('12-10');
    await story(stopped).stop('12-10');
    await adjust(stopped, 1_000, '2026-12-01');
    expect(await daysOf(paying, '2026-12', START)).toBe(22);
    expect(await daysOf(stopped, '2026-12', START)).toBe(0);
    expect(await daysOf(empty, '2026-12', START)).toBe(0);
  });

  it.each(['2026-13', '2026-00', '2026-1', '26-12', '2026-12-01', ' 2026-12', '2026-12\n', ''])(
    'a month that is no YYYY-MM throws: %j',
    async (month) => {
      const db = await newDb();
      await expect(daysOf(db, month, START)).rejects.toThrow('no YYYY-MM');
    },
  );
});

describe('funds readers: the answer stays', async () => {
  const MONTHS = ['2026-12', '2027-01'];
  const answers = (db: TenantDb, at: Date) =>
    db.read(async (tx) => {
      const days: number[] = [];
      for (const month of MONTHS) days.push((await paidDays(tx, month, at)).days);
      return days;
    });

  it.each([...TABLE, ...MORE])('on every later day: %s', async (_what, tell, asked, ...days) => {
    const db = await told(tell);
    const from = noon(asked).getTime();
    for (let at = from; at < noon('02-15').getTime(); at += DAY) {
      expect(await answers(db, new Date(at)), new Date(at).toISOString()).toEqual(days);
    }
  });

  it('only money of staff: on every later day of the month', async () => {
    const db = await newDb();
    await adjust(db, 1_000, '2026-12-14');
    for (let day = 14; day <= 31; day++) {
      expect(await daysOf(db, '2026-12', noon(`12-${day}`)), `${day}`).toBe(18);
    }
  });

  // ---- Generated histories ----

  const HAPPENINGS = [
    ...(['begin', 'begin', 'stop', 'renew', 'renew', 'raise', 'lower'] as const),
    ...(['pay', 'pay', 'pay', 'pay'] as const),
  ];
  const step = fc.record({
    what: fc.constantFrom(...HAPPENINGS),
    /** Often 0: then several things happen in one moment. */
    wait: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 9 * DAY })),
    /** Which of the charges whose money has not come; often 0, the newest. */
    which: fc.oneof(fc.constant(0), fc.nat()),
    isFree: fc.nat({ max: 3 }).map((n) => n === 0),
    isLong: fc.boolean(),
  });
  const SEED = 41_529;
  const HISTORIES = await fc.sample(fc.array(step, { minLength: 6, maxLength: 14 }), {
    seed: SEED,
    numRuns: 40,
  });

  /** Plays a history in one transaction; answers how often a month was paid, and rose to it. */
  async function play(db: TenantDb, steps: (typeof HISTORIES)[number]) {
    let at = START;
    const met = { paid: 0, rose: 0 };
    await change(db, async (tx) => {
      await lockFunding(tx);
      const charges: ChargeRow[] = [];
      const read = async () => {
        const days: number[] = [];
        for (const month of ['2026-12', '2027-01', '2027-02', '2027-03']) {
          const answer = await paidDays(tx, month, at);
          expect(answer.of).toBe(new Date(`${month}-01`).getUTCMonth() === 1 ? 28 : 31);
          expect(answer.days).toBeGreaterThanOrEqual(0);
          expect(answer.days).toBeLessThanOrEqual(answer.of);
          days.push(answer.days);
        }
        met.paid += days.filter((one) => one > 0).length;
        return days;
      };
      const add = async (made: Promise<ChargeRow>) => void charges.push(await made);
      /** The present order: begun and not stopped. */
      let order: 'none' | 'unpaid' | 'paid' = 'none';
      let before = await read();
      for (const { what, wait, which, isFree, isLong } of steps) {
        at = new Date(at.getTime() + wait);
        // Time alone changes nothing.
        expect(await read()).toEqual(before);
        const month = at.toISOString().slice(0, 7);
        const next = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1));
        const nextMonth = next.toISOString().slice(0, 7);
        const media = isFree ? { mediaMinor: 0 } : {};
        let hasMoneyCome = false;
        if (what === 'begin' && order !== 'paid') {
          await add(begin(tx, at, { ...media, ...(isLong && { throughMonth: nextMonth }) }));
          order = isFree ? 'paid' : 'unpaid';
          before = await read();
          // Money of an older first that came in this very moment would count.
          if (!isFree && wait > 0) expect(before).toEqual([0, 0, 0, 0]);
          continue;
        }
        if (what === 'stop') {
          await windDown(tx, at, isLong ? 7 : 30);
          order = 'none';
          before = await read();
          expect(before).toEqual([0, 0, 0, 0]);
          continue;
        }
        if (what === 'renew' && order === 'paid') {
          const [made] = await tx.query(
            `select 1 from tenant.ads_charges where tenant_id = $1::uuid and purpose = 'renewal'
              and state <> 'void' and through_month = $2`,
            [tx.tenantId, nextMonth],
          );
          const renewal = { ...media, month: nextMonth, throughMonth: nextMonth };
          if (!made) await add(make(tx, 'renewal', at, renewal));
          hasMoneyCome = isFree;
        } else if (what === 'raise' && order === 'paid') {
          await add(make(tx, 'raise', at, { ...media, month, throughMonth: nextMonth }));
        } else if (what === 'lower') {
          await saveFunding(tx, { wantedMinor: 1 });
        } else if (what === 'pay') {
          const rows = await Promise.all(charges.map(({ id }) => chargeOf(tx, id)));
          const owed = rows.filter(({ paidAt }) => paidAt === null).reverse();
          const charge = owed[which % Math.max(1, owed.length)];
          if (charge) {
            await payIn(tx, charge, at);
            if (charge.purpose === 'first' && isUnpaid(charge)) order = 'paid';
            hasMoneyCome = true;
          }
        }
        const after = await read();
        // Money that comes raises a month from 0; nothing else changes any.
        const expected = before.map((days, i) => (days === 0 && hasMoneyCome ? after[i] : days));
        expect(after).toEqual(expected);
        met.rose += after.filter((days, i) => days > (before[i] ?? 0)).length;
        before = after;
      }
      at = new Date(at.getTime() + 100 * DAY);
      expect(await read()).toEqual(before);
    });
    return met;
  }

  it.each([0, 1, 2, 3])(`generated histories, seed ${SEED}, part %i of 4`, async (part) => {
    const met = { paid: 0, rose: 0 };
    for (const [i, steps] of HISTORIES.entries()) {
      if (i % 4 !== part) continue;
      const { paid, rose } = await play(await newDb(), steps);
      met.paid += paid;
      met.rose += rose;
    }
    // Else the histories say nothing.
    expect(met.paid).toBeGreaterThan(40);
    expect(met.rose).toBeGreaterThan(4);
  });
});

describe('charges: paid at', () => {
  let rig: FundsRig;
  beforeAll(async () => {
    rig = await fundsRig();
  });
  afterEach(() => rig.setClock(START));
  afterAll(async () => {
    await rig.close();
  });

  const paidAtOf = async (db: TenantDb, { id }: ChargeRow) =>
    (await db.read((tx) => chargeOf(tx, id))).paidAt;
  const sync = (invoiceId: string) => syncInvoice(invoiceId, rig.deps());
  /** A tenant with an open invoice for a charge made at `START`, of this month or the next. */
  async function invoiced(purpose: ChargePurpose = 'first') {
    const tenant = await rig.tenant();
    const { db } = tenant;
    await fund(db, { renew: true, agreedBudgetMinor: 100_000, wantedMinor: 100_000 });
    const month = purpose === 'renewal' ? '2027-01' : '2026-12';
    const charge = await claimedCharge(tenant, rig.now(), { purpose, month });
    const { id } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    return { tenant, db, charge, id };
  }
  const payOnPage = (id: string) => rig.control(`/mock/invoices/${id}/pay`);
  const PURPOSES: ChargePurpose[] = ['first', 'renewal', 'raise'];
  const LEARNED = noon('12-14');

  it.each(PURPOSES)(
    'a %s: when the sync learned of the money, and never again',
    async (purpose) => {
      const { db, charge, id } = await invoiced(purpose);
      await rig.setClock(noon('12-13'));
      await payOnPage(id);
      expect(await paidAtOf(db, charge)).toBeNull();
      // Not the time of the payment at Stripe, and not that of the database.
      await rig.setClock(LEARNED);
      expect(await sync(id)).toMatchObject({ booked: 1, state: 'paid' });
      expect(await paidAtOf(db, charge)).toEqual(LEARNED);

      await rig.setClock(noon('12-15'));
      expect(await sync(id)).toMatchObject({ booked: 0, state: 'paid' });
      await rig.setClock(noon('02-01'));
      expect(await sync(id)).toMatchObject({ booked: 0, state: 'paid' });
      await change(db, (tx) => applyPaid(tx, charge, rig.now()));
      expect(await paidAtOf(db, charge)).toEqual(LEARNED);
    },
  );

  it.each(PURPOSES)('a %s of 0 is paid at the moment it is made', async (purpose) => {
    const db = await newDb();
    const charge = await change(db, (tx) => make(tx, purpose, LEARNED, { mediaMinor: 0 }));
    expect(charge).toMatchObject({ state: 'paid', paidAt: LEARNED });
  });

  it.each(
    PURPOSES.flatMap((purpose) => [
      [purpose, 'replaced', false] as const,
      [purpose, 'stopped', true] as const,
    ]),
  )('a void %s whose money came: %s', async (purpose, _how, isStopped) => {
    const { db, charge, id } = await invoiced(purpose);
    if (isStopped) await change(db, (tx) => windDown(tx, rig.now(), 7));
    else await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await payOnPage(id);
    expect(await settleVoid(db, charge.id, rig.deps())).toBe('paid');
    expect(await paidAtOf(db, charge)).toBeNull();
    await rig.setClock(LEARNED);
    expect(await sync(id)).toMatchObject({ booked: 1, state: 'void' });
    expect(await paidAtOf(db, charge)).toEqual(LEARNED);
    const isCounted = purpose === 'first' && !isStopped;
    expect(await daysOf(db, '2026-12', LEARNED)).toBe(isCounted ? 18 : 0);

    await rig.setClock(noon('12-20'));
    await sync(id);
    expect(await paidAtOf(db, charge)).toEqual(LEARNED);
  });

  it('a second invoice of a void charge does not move it', async () => {
    const { db, tenant, charge, id } = await invoiced();
    await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await payOnPage(id);
    await rig.setClock(LEARNED);
    await sync(id);
    // The row forgets its invoice and is made after it, so the next attempt makes a second one.
    await change(db, (tx) =>
      saveCharge(tx, charge.id, {
        state: 'draft',
        stripeInvoiceId: null,
        createdAt: noon('12-16'),
      }),
    );
    await rig.setClock(noon('12-18'));
    const unsent = { ...(await db.read((tx) => chargeOf(tx, charge.id))), tries: 7 };
    const second = (await ensureInvoice(db, unsent, rig.deps())) as Stripe.Invoice;
    expect(second.id).not.toBe(id);
    expect(second.customer).toBe(tenant.customer);
    await change(db, (tx) => markVoid(tx, charge.id, rig.now()));
    await payOnPage(second.id);
    expect(await sync(second.id)).toMatchObject({ booked: 1, state: 'void' });
    expect(await paidAtOf(db, charge)).toEqual(LEARNED);
  });

  it('null: unpaid, declined, void, and marked paid without money', async () => {
    const open = await invoiced();
    expect(await sync(open.id)).toMatchObject({ booked: 0 });
    expect(await paidAtOf(open.db, open.charge)).toBeNull();

    const declined = await rig.tenant({ card: 'none' });
    await fund(declined.db, { renew: true, agreedBudgetMinor: 100_000, wantedMinor: 100_000 });
    const due = await change(declined.db, (tx) => make(tx, 'first', rig.now()));
    const { state } = await attemptCharge(declined.db, due.id, rig.deps());
    expect(isUnpaid({ state })).toBe(true);
    expect(await paidAtOf(declined.db, due)).toBeNull();
    await change(declined.db, (tx) => saveCharge(tx, due.id, { state: 'failed' }));
    expect(await paidAtOf(declined.db, due)).toBeNull();

    const gone = await invoiced();
    await change(gone.db, (tx) => markVoid(tx, gone.charge.id, rig.now()));
    expect(await settleVoid(gone.db, gone.charge.id, rig.deps())).toBe('void');
    expect(await sync(gone.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await paidAtOf(gone.db, gone.charge)).toBeNull();

    const byHand = await invoiced();
    await rig.stripe.invoices.pay(byHand.id, { paid_out_of_band: true });
    expect(await sync(byHand.id)).toMatchObject({ booked: 0, state: 'void' });
    expect(await paidAtOf(byHand.db, byHand.charge)).toBeNull();
  });
});
