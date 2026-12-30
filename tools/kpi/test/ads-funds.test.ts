// Tests of `node tools/kpi/ads-funds.mjs --only KAD15` (TADYS14a, TADYS14b). `ads-funds readings`: the verdict
// on made-up data, and the runs that say nothing. `ads-funds sample`: three tenants through three
// months with the real product, database and stand-in, in this process; an error at a point takes the
// place of the kill. The run with real processes is `--sample` of the command.
//
// Tests of `--only KAD16` (TADYS14c), the ledger against the invoices, refunds and disputes of the
// stand-in: `ads-funds ledger` the comparison on made-up data, `ads-funds ledger sample` a tenant for
// each plot, with the real product, database and stand-in.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import type { FundsPoint } from '../../../packages/server/src/advertising/funds/deps.ts';
import { setFundsAlarm } from '../../../packages/server/src/advertising/funds/index.ts';
import { startStripeMock } from '../../stripe-mock/server.mjs';
import {
  COMMON,
  childEnv,
  DATABASE,
  Died,
  EVENT_KINDS,
  FEE_BP,
  historyOf,
  historyText,
  judgeLane,
  judgeTenant,
  kad15Reading,
  NAMED,
  NAMED_MIN,
  PERIODS,
  POINTS,
  rngOf,
  rowsQuery,
  runLane,
  SEED,
  scheduleOf,
  sinceBooked,
  summed,
  TENANTS,
} from '../ads-funds.mjs';
import {
  judgeLedger,
  judgeLedgerLane,
  kad16Reading,
  LEDGER_KIND_MIN,
  LEDGER_KINDS,
  LEDGER_TENANTS,
  ledgerHistoryOf,
  ledgerHistoryText,
  ledgerRowsQuery,
  PLOTS,
  partsLeft,
  runLedgerLane,
  summedLedger,
} from '../ads-funds-ledger.mjs';
import { createFundsWorker } from '../ads-funds-worker.ts';
import { repoRoot } from '../lib.mjs';

const POINT_LIST: Record<FundsPoint, true> = {
  claimed: true,
  draft: true,
  stored: true,
  line_advertising: true,
  line_fee: true,
  finalized: true,
  opened: true,
  paid: true,
  void_marked: true,
  voided: true,
  credit_restored: true,
  refund_booked: true,
  credit_note: true,
};

// ---- Made-up data ----

const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);
/** 4,200 a day in January, 4,650 in February. */
const BUDGET = 130_200;

type Purpose = 'first' | 'raise' | 'renewal';
interface Paid {
  id: string;
  purpose: Purpose;
  /** The day the charge was made. */
  day: string;
  through: string;
  budget: number;
  media: number;
  state?: string;
  /** What the ledger has of it; default: all of it. Null: no row. */
  credited?: number | null;
  /** What the stand-in shows of the invoice. */
  invoice?: Record<string, unknown>;
}

/** A tenant with these charges, each with its own paid invoice. */
function tenantWith(log: Record<string, unknown>[], paid: Paid[]) {
  const feeOf = (media: number) => Math.round(media * 0.15);
  return {
    log: [{ do: 'fee', feeBp: FEE_BP }, ...log],
    refunds: [],
    invoices: paid.map(({ id, media, invoice }) => {
      const parts = { mediaMinor: media, feeMinor: feeOf(media), taxMinor: 0 };
      return {
        id: `in_${id}`,
        chargeId: id,
        status: 'paid',
        ...parts,
        paidMinor: media + feeOf(media),
        creditUsedMinor: 0,
        refundedMinor: 0,
        ...invoice,
      };
    }),
    charges: paid.map(({ id, purpose, day, through, budget, state = 'paid' }) => ({
      id,
      purpose,
      period: purpose === 'renewal' ? through : day.slice(0, 7),
      throughMonth: through,
      budgetMinor: budget,
      state,
      invoiceId: `in_${id}`,
      createdAt: noon(day),
    })),
    received: paid
      .filter(({ credited }) => credited !== null)
      .map(({ id, media, credited }) => ({
        chargeId: id,
        invoiceId: `in_${id}`,
        mediaMinor: credited ?? media,
      })),
  };
}

const ask = (day: string, ...budgets: number[]) => ({
  do: 'ask',
  at: noon(day),
  budgets,
  held: budgets.length > 1,
});
const spend = (day: string, spendMinor: number) => ({
  do: 'spend',
  at: noon(day) + 86_400_000,
  day,
  spendMinor,
});
/** 22 of 31 days of January. */
const first: Paid = {
  id: 'c1',
  purpose: 'first',
  day: '2027-01-10',
  through: '2027-01',
  budget: BUDGET,
  media: 92_400,
};
/** Made on the 27th, when 25,200 is left for the 26th to the 31st: nothing is carried over. */
const renewal: Paid = {
  id: 'c2',
  purpose: 'renewal',
  day: '2027-01-27',
  through: '2027-02',
  budget: BUDGET,
  media: BUDGET,
};
const JANUARY = [ask('2027-01-10', BUDGET), spend('2027-01-25', 67_200)];

const faultsOf = (log: Record<string, unknown>[], paid: Paid[]) =>
  judgeTenant(tenantWith(log, paid)).faults.map(({ kind, month }: Record<string, unknown>) => [
    kind,
    month,
  ]);

// ---- A run that gives a reading ----

const goodRun = () => ({
  tenants: TENANTS,
  periods: PERIODS,
  seed: SEED,
  kills: POINTS.map((point: string) => ({ point, signal: 'SIGKILL', wasWaiting: true })),
  events: Object.fromEntries(EVENT_KINDS.map((kind: string) => [kind, 1])),
  kinds: Object.fromEntries([
    ...COMMON.map((kind: string) => [kind, 1]),
    ...NAMED.map((kind: string) => [kind, NAMED_MIN]),
  ]),
  faults: [] as { tenant: number; kind: string; month: string }[],
});

describe('ads-funds readings', () => {
  it('a month paid once and renewed once: nothing is found, and the sums are to the unit', () => {
    const verdict = judgeTenant(tenantWith(JANUARY, [first, renewal]));
    expect(verdict.faults).toEqual([]);
    expect(verdict.sums).toEqual([0, 0]);
    expect([...verdict.kinds].sort()).toEqual(['first', 'renewal']);
  });

  it('finds a double charge: of the first month, of a renewal, and for no charge', () => {
    const again = { ...first, id: 'c1b' };
    expect(faultsOf(JANUARY, [first, again])).toEqual([['twice', '2027-01']]);
    const twice = { ...renewal, id: 'c2b' };
    expect(faultsOf(JANUARY, [first, renewal, twice])).toEqual([['twice', '2027-02']]);
    // A void charge is no excuse: its money was taken too.
    const replaced = { ...renewal, state: 'void' };
    expect(faultsOf(JANUARY, [first, replaced, twice])).toEqual([['twice', '2027-02']]);
    const data = tenantWith(JANUARY, [first, renewal]);
    data.charges.pop();
    data.received.pop();
    expect(judgeTenant(data).faults).toMatchObject([{ kind: 'twice', month: null }]);
  });

  it('finds one unit too much in a first charge and in a renewal', () => {
    const more = (charge: Paid) => ({ ...charge, media: charge.media + 1 });
    expect(faultsOf(JANUARY, [more(first)])).toEqual([['twice', '2027-01']]);
    expect(faultsOf(JANUARY, [first, more(renewal)])).toEqual([['twice', '2027-02']]);
  });

  it('what was not spent is carried in, so the full budget again is a double charge', () => {
    const idle = [JANUARY[0], spend('2027-01-25', 60_000)] as Record<string, unknown>[];
    expect(faultsOf(idle, [first, renewal])).toEqual([['twice', '2027-02']]);
    expect(faultsOf(idle, [first, { ...renewal, media: BUDGET - 7_200 }])).toEqual([]);
  });

  it('a month that is paid is renewed no second time, also when its money is spent already', () => {
    const log = [...JANUARY, spend('2027-02-19', 25_200 + BUDGET)];
    // Nothing is left on the 20th, and 9 days of February are.
    const again = { ...renewal, id: 'c3', day: '2027-02-20', media: 41_850 };
    expect(faultsOf(log, [first, renewal, again])).toEqual([['twice', '2027-02']]);
    // Nor when a first charge late in January paid for February too: 5 days and the month.
    const both = { ...first, day: '2027-01-27', through: '2027-02', media: 21_000 + BUDGET };
    const spent = [ask('2027-01-27', BUDGET), spend('2027-02-19', 21_000 + BUDGET)];
    expect(faultsOf(spent, [both])).toEqual([]);
    expect(faultsOf(spent, [both, again])).toEqual([['twice', '2027-02']]);
  });

  it('a renewal made late in its month is for the days left of it', () => {
    const log = [JANUARY[0], spend('2027-01-31', 92_400)] as Record<string, unknown>[];
    const late = { ...renewal, day: '2027-02-10', media: 88_350 };
    expect(faultsOf(log, [first, late])).toEqual([]);
    expect(faultsOf(log, [first, { ...late, media: 88_351 }])).toEqual([['twice', '2027-02']]);
  });

  it('nothing is kept for the days before collection began', () => {
    // Twice the budget on the 10th, half of it from the 11th on: 22 days of 4,200 are too much.
    const log = [ask('2027-01-10', 2 * BUDGET), ask('2027-01-11', BUDGET)];
    const double = { ...first, budget: 2 * BUDGET, media: 184_800 };
    const next = { ...renewal, media: BUDGET - 92_400 };
    expect(faultsOf(log, [double, next])).toEqual([]);
    const over = { ...next, media: next.media + 1 };
    expect(faultsOf(log, [double, over])).toEqual([['twice', '2027-02']]);
  });

  it('a higher budget that was renewed holds from its month on, and a raise adds to that', () => {
    // The raise of the 26th was declined; the renewal is for the budget it asked for.
    const log = [...JANUARY, ask('2027-01-26', 2 * BUDGET), ask('2027-02-17', 3 * BUDGET)];
    const higher = { ...renewal, budget: 2 * BUDGET, media: 2 * BUDGET };
    // 12 of 28 days of one budget more.
    const raise = { purpose: 'raise', day: '2027-02-17', through: '2027-02' } as const;
    const more = { ...raise, id: 'c3', budget: 3 * BUDGET, media: 55_800 };
    expect(faultsOf(log, [first, higher, more])).toEqual([]);
    const over = { ...more, media: more.media + 1 };
    expect(faultsOf(log, [first, higher, over])).toEqual([['twice', '2027-02']]);
  });

  it('a renewal that was replaced pays for no month, so a raise is for this month alone', () => {
    const log = [...JANUARY, ask('2027-01-28', 2 * BUDGET)];
    const replaced = { ...renewal, state: 'void' };
    const raise = { purpose: 'raise', day: '2027-01-28', through: '2027-01' } as const;
    const rest = { ...raise, id: 'c3', budget: 2 * BUDGET, media: 16_800 };
    expect(faultsOf(log, [first, replaced, rest])).toEqual([]);
    const over = { ...rest, media: rest.media + BUDGET };
    expect(faultsOf(log, [first, replaced, over])).toEqual([['twice', '2027-01']]);
    // February is then renewed anew, less all that is left but 6 days of 8,400.
    const anew = { ...renewal, id: 'c4', day: '2027-01-28', budget: 2 * BUDGET, media: 138_600 };
    expect(faultsOf(log, [first, replaced, rest, anew])).toEqual([]);
    const dear = { ...anew, media: anew.media + 1 };
    expect(faultsOf(log, [first, replaced, rest, dear])).toEqual([['twice', '2027-02']]);
  });

  it('a renewal that counted as paid without money ended collection: the next charge is a first', () => {
    const log = [...JANUARY, spend('2027-01-31', 25_200), ask('2027-02-10', BUDGET)];
    const total = BUDGET + BUDGET * 0.15;
    const short = { paidMinor: 0, creditUsedMinor: total - 30 };
    const ended = { ...renewal, state: 'void', credited: null, invoice: short };
    // 19 of 28 days, with nothing left of January.
    const begun = { ...first, id: 'c3', day: '2027-02-10', through: '2027-02', media: 88_350 };
    expect(faultsOf(log, [first, ended, begun])).toEqual([]);
    const over = { ...begun, media: begun.media + 1 };
    expect(faultsOf(log, [first, ended, over])).toEqual([['twice', '2027-02']]);
  });

  it('two paid raises: their sum decides, and one unit too much is found', () => {
    // 16 of 31 days. The first raise was replaced while it was paid; the second is the rest.
    const log = [ask('2027-01-10', BUDGET), ask('2027-01-16', 2 * BUDGET, 3 * BUDGET)];
    const half = {
      purpose: 'raise',
      day: '2027-01-16',
      through: '2027-01',
      media: 67_200,
    } as const;
    const raise = { ...half, id: 'c2', budget: 2 * BUDGET, state: 'void' };
    const rest = { ...half, id: 'c3', budget: 3 * BUDGET };
    const paid = [first, raise, rest];
    expect(faultsOf(log, paid)).toEqual([]);
    expect(judgeTenant(tenantWith(log, paid)).kinds).toContain('asked twice while paying');
    const over = { ...rest, media: rest.media + 1 };
    expect(faultsOf(log, [first, raise, over])).toEqual([['twice', '2027-01']]);
    // The whole of the second on top of the first.
    const whole = { ...rest, media: 2 * rest.media };
    expect(faultsOf(log, [first, raise, whole])).toEqual([['twice', '2027-01']]);
  });

  it('a renewal the job made between two asks is for the first; the next pays the difference', () => {
    const day = '2027-01-28';
    const log = [...JANUARY, ask(day, 2 * BUDGET, 3 * BUDGET)];
    const between = { ...renewal, day, budget: 2 * BUDGET, media: 2 * BUDGET };
    // 4 of 31 days of two budgets more, and one more in February.
    const raise = { day, id: 'c3', purpose: 'raise', through: '2027-02' } as const;
    const last = { ...raise, budget: 3 * BUDGET, media: 33_600 + BUDGET };
    const verdict = judgeTenant(tenantWith(log, [first, between, last]));
    expect(verdict.faults).toEqual([]);
    expect(verdict.sums).toEqual([0, 0, 0]);
    const over = { ...last, media: last.media + 1 };
    expect(faultsOf(log, [first, between, over])).toEqual([['twice', '2027-01']]);
    const dear = { ...between, media: between.media + 1 };
    expect(faultsOf(log, [first, dear, last])).toEqual([['twice', '2027-02']]);
    // February in full on top of what the renewal paid for it.
    const whole = { ...last, media: 33_600 + 2 * BUDGET };
    expect(faultsOf(log, [first, between, whole])).toEqual([['twice', '2027-01']]);
  });

  it('a lowering that a kill cut off may have come through or not; one that was answered did', () => {
    // Raised to three on the 16th and paid; then asked for less, and for a little more than that.
    const log = [ask('2027-01-10', BUDGET), ask('2027-01-16', 3 * BUDGET, BUDGET, 2 * BUDGET)];
    const cut = [log[0], { ...log[1], cut: true }] as Record<string, unknown>[];
    const raise = { purpose: 'raise', day: '2027-01-16', through: '2027-01' } as const;
    const paid = [first, { ...raise, id: 'c2', budget: 3 * BUDGET, media: 134_400 }];
    // Spent up to the 25th; six days of the budget in force are kept, the rest is carried over.
    const spent = spend('2027-01-25', 226_800 - 60_000);
    const keeps = (budget: number) => 60_000 - (6 * budget) / 31;
    const next = (held: number) => ({
      ...renewal,
      id: 'c3',
      budget: 2 * BUDGET,
      media: 2 * BUDGET - Math.max(0, keeps(held)),
    });
    expect(faultsOf([...cut, spent], [...paid, next(2 * BUDGET)])).toEqual([]);
    expect(faultsOf([...cut, spent], [...paid, next(BUDGET)])).toEqual([]);
    expect(faultsOf([...log, spent], [...paid, next(2 * BUDGET)])).toEqual([['twice', '2027-02']]);
    const over = { ...next(2 * BUDGET), media: next(2 * BUDGET).media + 1 };
    expect(faultsOf([...cut, spent], [...paid, over])).toEqual([['twice', '2027-02']]);
  });

  it('a payment after a stop, or before anything was asked for, was asked for by nobody', () => {
    const stopped = [...JANUARY, { do: 'stop', at: noon('2027-01-26') }];
    expect(faultsOf(stopped, [first, renewal])).toEqual([['twice', '2027-02']]);
    expect(faultsOf([ask('2027-01-16', BUDGET)], [first])).toEqual([['twice', '2027-01']]);
  });

  it('after a stop what is left is taken off, less what Stripe paid back', () => {
    const log = [ask('2027-01-10', BUDGET), { do: 'stop', at: noon('2027-01-16') }];
    // 12 days of February are left.
    const february = [...log, ask('2027-02-17', BUDGET)];
    const again = { ...first, id: 'c2', day: '2027-02-17', through: '2027-02', media: 55_800 };
    expect(faultsOf(february, [first, again])).toEqual([['twice', '2027-02']]);
    const refunds = [{ at: noon('2027-01-27'), invoiceId: 'in_c1', mediaMinor: 92_400 }];
    const data = { ...tenantWith(february, [first, again]), refunds };
    expect(judgeTenant(data).faults).toEqual([]);
    // Paid back only after the owner began again: then the money was still there.
    const late = [{ ...refunds[0], at: noon('2027-02-18') }];
    expect(judgeTenant({ ...data, refunds: late }).faults).toMatchObject([{ kind: 'twice' }]);
  });

  it('a refund counts from when it was booked, and only when Stripe made it', () => {
    const made = [
      { at: 50, refundId: 'r1' },
      { at: 60, refundId: 'r2' },
      { at: 70, refundId: 'by hand' },
    ];
    const booked = [
      { id: 'r1', createdAt: 40 },
      { id: 'r2', createdAt: 65 },
      { id: 'never made', createdAt: 10 },
    ];
    expect(sinceBooked(made, booked).map(({ at }: { at: number }) => at)).toEqual([40, 60, 70]);
    expect(sinceBooked([], booked)).toEqual([]);
  });

  it('finds a credit without a payment, also of an invoice Stripe marked paid without money', () => {
    const open = { ...first, invoice: { status: 'open', paidMinor: 0 } };
    expect(faultsOf(JANUARY, [open])).toEqual([['no_payment', '2027-01']]);
    const total = 92_400 + 13_860;
    const short = { ...first, invoice: { paidMinor: 0, creditUsedMinor: total - 30 } };
    expect(faultsOf(JANUARY, [short])).toEqual([['no_payment', '2027-01']]);
    expect(faultsOf(JANUARY, [{ ...short, credited: null }])).toEqual([]);
    expect(faultsOf(JANUARY, [{ ...first, credited: 92_401 }])).toEqual([
      ['no_payment', '2027-01'],
    ]);
    // Paid from customer credit in full is paid.
    const credit = { ...first, invoice: { paidMinor: 0, creditUsedMinor: total } };
    expect(faultsOf(JANUARY, [credit])).toEqual([]);
  });

  it('finds a payment that was never credited, or not in full', () => {
    expect(faultsOf(JANUARY, [{ ...first, credited: null }])).toEqual([
      ['not_credited', '2027-01'],
    ]);
    expect(faultsOf(JANUARY, [{ ...first, credited: 92_399 }])).toEqual([
      ['not_credited', '2027-01'],
    ]);
  });

  it('finds a fee that is not 15% of the media, one unit too much or too little, or none', () => {
    const fees = (feeMinor: number, media = 92_400) => {
      const paidMinor = media + feeMinor;
      return faultsOf(JANUARY, [{ ...first, media, invoice: { feeMinor, paidMinor } }]);
    };
    expect(fees(13_860)).toEqual([]);
    for (const wrong of [13_861, 13_859, 0]) expect(fees(wrong)).toEqual([['fee', '2027-01']]);
    // Half a unit goes away from zero: 92,390 at 15% is 13,858.5.
    expect(fees(13_859, 92_390)).toEqual([]);
    expect(fees(13_858, 92_390)).toEqual([['fee', '2027-01']]);
    // One that nobody paid is not judged, and a log without the fee gives no verdict.
    const open = {
      ...first,
      credited: null,
      invoice: { status: 'open', paidMinor: 0, feeMinor: 1 },
    };
    expect(faultsOf(JANUARY, [open])).toEqual([]);
    expect(() => judgeTenant({ ...tenantWith(JANUARY, [first]), log: JANUARY })).toThrow('the fee');
    const faults = [{ tenant: 7, kind: 'fee', month: '2027-02' }];
    const reading = kad15Reading({ ...goodRun(), faults });
    expect(reading).toMatchObject({ value: 1, pass: false });
    expect(reading.detail).toContain('1 with a wrong fee');
  });

  it('a complete run: 0 meets the target; a tenant month counts once, whatever is wrong in it', () => {
    expect(kad15Reading(goodRun())).toMatchObject({ value: 0, pass: true });
    const faults = [
      { tenant: 7, kind: 'twice', month: '2027-02' },
      { tenant: 7, kind: 'not_credited', month: '2027-02' },
      { tenant: 7, kind: 'twice', month: '2027-03' },
      { tenant: 8, kind: 'twice', month: '2027-03' },
    ];
    expect(kad15Reading({ ...goodRun(), faults })).toMatchObject({ value: 3, pass: false });
  });

  it('the lanes are added up, and only a tenant that was judged counts', () => {
    const lane = (tenant: number, kinds: string[]) => ({
      kills: [{ point: 'paid', signal: 'SIGKILL', wasWaiting: true }],
      events: { made: 5, delivered: 4, repeated: 1, reordered: 1, dropped: 2 },
      alarms: { invoice_mismatch: tenant },
      told: Array.from({ length: tenant }, () => ({ code: 'invoice_mismatch', invoiceId: 'in_a' })),
      foreign: ['in_a'],
      besides: 3,
      verdicts: [
        {
          member: { history: { tenant } },
          facts: { invoices: [] },
          faults: [{ kind: 'twice', month: '2027-02' }],
          kinds: new Set(kinds),
          sums: [0, -1],
        },
      ],
    });
    const lanes = [lane(1, ['first', 'raise']), lane(2, ['first'])];
    const run = summed(lanes, { tenants: TENANTS, periods: PERIODS, seed: SEED });
    expect(run).toMatchObject({
      tenants: 2,
      kinds: { first: 2, raise: 1, renewal: 0 },
      events: { made: 10, repeated: 2, dropped: 4 },
      alarms: { invoice_mismatch: 3 },
      alarmed: { invoice_mismatch: { invoices: 1, most: 3, caused: 1 } },
      besides: 6,
      sums: { all: 4, exact: 2 },
      faults: [{ tenant: 1, kind: 'twice' }, { tenant: 2 }],
    });
    expect(run.kills).toHaveLength(2);
    expect(() => kad15Reading(run)).toThrow('2 tenants');
  });

  it.each(POINTS as FundsPoint[])('no reading without a landed kill at %s', (point) => {
    const run = goodRun();
    const others = run.kills.filter((kill: { point: string }) => kill.point !== point);
    const refusal = `no kill landed at ${point}`;
    expect(() => kad15Reading({ ...run, kills: others })).toThrow(refusal);
    // A worker that ended by itself, or did nothing there, was not killed there.
    for (const miss of [
      { point, signal: null, wasWaiting: true },
      { point, signal: 'SIGKILL', wasWaiting: false },
    ]) {
      expect(() => kad15Reading({ ...run, kills: [...others, miss] })).toThrow(refusal);
    }
  });

  it('no reading of a run that is too small or lacks an event or a history', () => {
    const run = goodRun();
    expect(() => kad15Reading({ ...run, tenants: 999 })).toThrow('999 tenants');
    expect(() => kad15Reading({ ...run, periods: 9 })).toThrow('9 periods');
    for (const kind of EVENT_KINDS) {
      const events = { ...run.events, [kind]: 0 };
      expect(() => kad15Reading({ ...run, events })).toThrow(`no event was ${kind}`);
    }
    for (const kind of COMMON) {
      const kinds = { ...run.kinds, [kind]: 0 };
      expect(() => kad15Reading({ ...run, kinds })).toThrow(`no history with: ${kind}`);
    }
    for (const kind of NAMED) {
      const kinds = { ...run.kinds, [kind]: 49 };
      expect(() => kad15Reading({ ...run, kinds })).toThrow(`${kind} 49`);
    }
  });

  it('the command refuses 999 tenants, and 9 periods, and writes nothing', () => {
    const file = join(repoRoot, 'autobuild', 'kpi.json');
    const before = readFileSync(file, 'utf8');
    for (const size of [
      ['--tenants', '999'],
      ['--periods', '9'],
    ]) {
      const command = join(repoRoot, 'tools', 'kpi', 'ads-funds.mjs');
      const run = spawnSync(process.execPath, [command, '--only', 'KAD15', ...size]);
      expect(run.status).toBe(1);
      expect(String(run.stderr)).toContain('there is no reading');
    }
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('knows every point of the product', () => {
    expect([...POINTS].sort()).toEqual(Object.keys(POINT_LIST).sort());
  });

  it('a history is made of the seed and the number alone, and the plan holds every kind often enough', () => {
    expect(historyOf(SEED, 12, PERIODS)).toEqual(historyOf(SEED, 12, PERIODS));
    expect(historyText(historyOf(SEED, 12, PERIODS))).toContain(`seed ${SEED}, tenant 12: 2027-01`);
    const histories = Array.from({ length: TENANTS }, (_, i) => historyOf(SEED, i, PERIODS));
    const count = (
      test: (action: Record<string, never[]> & { trouble?: { kind: string } }) => boolean,
    ) =>
      histories.filter(({ months }: { months: Record<string, never>[] }) =>
        months.some(({ act, after }) => [act, after].some((action) => action && test(action))),
      ).length;
    const plenty = NAMED_MIN + 25;
    expect(count(({ budgets }) => budgets?.length === 2)).toBeGreaterThan(plenty);
    expect(count(({ budgets }) => budgets?.length === 3)).toBeGreaterThan(plenty);
    expect(count(({ trouble }) => trouble?.kind === 'credit')).toBeGreaterThan(plenty);
    expect(
      count(({ trouble }) => ['deleted', 'line'].includes(trouble?.kind ?? '')),
    ).toBeGreaterThan(plenty);
  });

  it('the steps of a lane go forward in time and can reach every point', () => {
    const histories = Array.from({ length: 100 }, (_, i) => historyOf(SEED, i, PERIODS));
    const steps = scheduleOf(histories, PERIODS, rngOf(SEED)) as { at: number; points: string[] }[];
    const times = steps.map(({ at }) => at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Set(steps.flatMap(({ points }) => points))).toEqual(new Set(POINTS));
  });

  it('the children get the database and the folder of the measure, and no key of Stripe', () => {
    const env = childEnv('/tmp/measure') as Record<string, string | undefined>;
    const urls = Object.keys(env).filter((name) => /_DATABASE_URL$/.test(name));
    expect(urls.length).toBeGreaterThanOrEqual(7);
    for (const name of urls) expect(env[name]).toMatch(new RegExp(`/${DATABASE}$`));
    expect(env.STRIPE_SECRET_KEY).toBeUndefined();
    expect(env.FAKE_INBOX_DIR).toBe('/tmp/measure/inbox');
  });
});

// ---- The sample ----

type Command = Parameters<ReturnType<typeof createFundsWorker>['run']>[0];

/** A worker in this process: at its point it fails, with all else it does, and answers no more. */
function startWorkerHere(url: string) {
  return ({ arm, onDeath }: { arm: never; onDeath(kill: unknown): void }) => {
    let point: string | null = null;
    let isTold = false;
    const running = new Set<Promise<unknown>>();
    const worker = createFundsWorker({
      stripeUrl: url,
      arm,
      isDead: () => point !== null,
      async onPoint(at) {
        point = at.point;
        throw new Error('killed');
      },
    });
    return {
      async call(command: Command) {
        const work = worker.run(command);
        running.add(work);
        const [result] = await Promise.allSettled([work]);
        if (point === null) {
          running.delete(work);
          if (result.status === 'rejected') throw result.reason;
          return result.value;
        }
        await Promise.allSettled(running);
        if (!isTold) onDeath({ point, signal: 'SIGKILL', wasWaiting: true });
        isTold = true;
        throw new Died();
      },
      async stop() {},
    };
  };
}

/** These tenants through the months. */
async function sampleOf(histories: ReturnType<typeof historyOf>[], kills = 0) {
  const periods = 3;
  const seed = SEED;
  let listener = (_: string) => {};
  const mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string) => {
      listener(payload);
      return { status: 200 };
    },
  });
  setFundsAlarm(() => {});
  try {
    const lane = await runLane({
      histories,
      periods,
      seed,
      standIn: {
        url: mock.url,
        onEvent(given: typeof listener) {
          listener = given;
        },
      },
      startWorker: startWorkerHere(mock.url),
      // One is enough here, in the renewal of the second month: the rest is for real processes.
      mayDie: ({ kind, m }: { kind: string; m: number }) =>
        kills > 0 && kind === 'renew' && m === 1,
    });
    const verdicts = await judgeLane(lane, {
      url: mock.url,
      readRows: (ids: string[]) =>
        Promise.all(
          ids.map(async (id) => {
            const [found] = await getTenantDb(id).read((tx) => tx.query(rowsQuery([`'${id}'`])));
            return found?.row;
          }),
        ),
    });
    return { ...lane, verdicts };
  } finally {
    setFundsAlarm(null);
    await mock.close();
  }
}

const tenant = (i: number) => historyOf(SEED, i, 3);
/** The same tenant, asking a third time while its first charge is paid. */
function thirdAsk(i: number) {
  const history = tenant(i);
  history.months[0].after.budgets.push(169_260);
  return history;
}

// Tenants that begin late in January: every charge is a tenth of a second.
describe('ads-funds sample', () => {
  // The first tenant of a process also opens the connections, builds the app and loads what it uses.
  beforeAll(async () => {
    await sampleOf([tenant(305)]);
  });

  it.each([
    { list: [tenant(305), tenant(625), tenant(195)], kills: 0, wanted: [NAMED[0], 'lowering'] },
    { list: [thirdAsk(305), tenant(985), tenant(175)], kills: 0, wanted: [NAMED[1], 'raise'] },
    { list: [tenant(715), tenant(245), tenant(175)], kills: 1, wanted: [NAMED[2], NAMED[3]] },
    { list: [tenant(124), tenant(175), tenant(195)], kills: 0, wanted: [NAMED[4], 'renewal'] },
  ])(
    '$wanted.0, $wanted.1, $kills killed: nobody is charged twice',
    async ({ list, kills, wanted }) => {
      const run = await sampleOf(list, kills);
      expect(run.verdicts.flatMap(({ faults }: { faults: unknown[] }) => faults)).toEqual([]);
      const kinds = run.verdicts.flatMap((verdict: { kinds: Set<string> }) => [...verdict.kinds]);
      expect(kinds).toEqual(expect.arrayContaining(wanted));
      expect(run.kills).toHaveLength(kills);
    },
  );
});

// ---- KAD16 ----

type Parts = [media: number, fee: number, tax: number];
const partsOf = ([mediaMinor, feeMinor, taxMinor]: Parts) => ({ mediaMinor, feeMinor, taxMinor });
/** 1,150.00 with tax: 800.00 of media, 120.00 fee and 230.00 tax. */
const WHOLE: Parts = [80_000, 12_000, 23_000];
const REFUND_ID = '01a2aa6b-b565-774d-9262-b51d8352ae08';

const ledgerInvoice = (more: object = {}) => ({
  id: 'in_1',
  chargeId: 'charge-1',
  status: 'paid',
  ...partsOf(WHOLE),
  paidMinor: 115_000,
  creditUsedMinor: 0,
  refundedMinor: 0,
  disputedMinor: 0,
  ...more,
});
const row = (kind: string, key: string, parts: Parts, chargeId: string | null = 'charge-1') => ({
  kind,
  key,
  chargeId,
  ...partsOf(parts),
});
const RECEIVED = row('received', 'paid:in_1', WHOLE);

/** What the comparison takes, of a tenant with one paid invoice and whole amounts. */
const facts = (more: object = {}) => ({
  invoices: [ledgerInvoice()],
  rows: [RECEIVED],
  charges: [],
  refunds: [],
  moves: new Map(),
  did: new Set<string>(),
  isWhole: true,
  balanceMinor: 0,
  givenMinor: 0,
  usedMinor: 0,
  sharedMinor: 0,
  ...more,
});
const ledgerFaultsOf = (more: object = {}) =>
  judgeLedger(facts(more)).faults.map(({ kind, minor }: { kind: string; minor: number }) => [
    kind,
    minor,
  ]);

describe('ads-funds ledger', () => {
  const refunded = ledgerInvoice({ refundedMinor: 46_000 });
  const OURS = row('refunded', `refund:${REFUND_ID}`, [-32_000, -4_800, -9_200]);

  it('finds nothing where both say the same', () => {
    expect(ledgerFaultsOf()).toEqual([]);
    expect(ledgerFaultsOf({ invoices: [refunded], rows: [RECEIVED, OURS] })).toEqual([]);
    expect(
      ledgerFaultsOf({ invoices: [ledgerInvoice({ status: 'void', paidMinor: 0 })], rows: [] }),
    ).toEqual([]);
  });

  it('finds a row that was changed by hand, by one minor unit in any part, also moved between parts', () => {
    const changed = (parts: Parts) =>
      ledgerFaultsOf({ invoices: [refunded], rows: [RECEIVED, { ...OURS, ...partsOf(parts) }] });
    expect(changed([-31_999, -4_800, -9_200])).toEqual([['ledger', 1]]);
    expect(changed([-32_000, -4_801, -9_200])).toEqual([['ledger', 1]]);
    expect(changed([-32_000, -4_800, -9_199])).toEqual([['ledger', 1]]);
    expect(changed([-32_001, -4_800, -9_199])).toEqual([['ledger', 2]]);
  });

  it('finds a row that is missing, one twice, and money that never came', () => {
    expect(ledgerFaultsOf({ rows: [] })).toEqual([['ledger', 115_000]]);
    expect(ledgerFaultsOf({ invoices: [refunded] })).toEqual([['ledger', 46_000]]);
    expect(ledgerFaultsOf({ rows: [RECEIVED, RECEIVED] })).toEqual([['ledger', 115_000]]);
    expect(ledgerFaultsOf({ invoices: [ledgerInvoice({ paidMinor: 0 })] })).toEqual([
      ['ledger', 115_000],
    ]);
    expect(ledgerFaultsOf({ invoices: [] })).toEqual([['ledger', 115_000]]);
  });

  it('refunded and disputed above what was paid is no difference: only what was paid can be gone', () => {
    const invoices = [ledgerInvoice({ refundedMinor: 46_000, disputedMinor: 115_000 })];
    const rest = row('disputed', 'dispute:du_1:1', [-48_000, -7_200, -13_800]);
    expect(ledgerFaultsOf({ invoices, rows: [RECEIVED, OURS, rest] })).toEqual([]);
    // Taken from the ledger twice, it is one.
    const all = row('disputed', 'dispute:du_1:1', [-80_000, -12_000, -23_000]);
    expect(ledgerFaultsOf({ invoices, rows: [RECEIVED, OURS, all] })).toContainEqual([
      'ledger',
      46_000,
    ]);
  });

  it('finds a customer balance that is not where it began', () => {
    expect(ledgerFaultsOf({ balanceMinor: 1 })).toEqual([['balance', 1]]);
    expect(ledgerFaultsOf({ givenMinor: 500, balanceMinor: 500 })).toEqual([]);
    // Credit pays an invoice, and comes back with what went back of it above the card's part.
    const byCredit = { paidMinor: 65_000, creditUsedMinor: 50_000 };
    const invoices = [ledgerInvoice(byCredit)];
    expect(ledgerFaultsOf({ invoices, givenMinor: 50_000, balanceMinor: 0 })).toEqual([]);
    expect(ledgerFaultsOf({ invoices, givenMinor: 50_000, balanceMinor: 50_000 })).toEqual([
      ['balance', 50_000],
    ]);
  });

  it('finds spending and shared money that differ, and less than nothing left', () => {
    const spent = row('spent', 'spent:act_1:2027-01-01:1', [-1_000, 0, 0], null);
    const shared = row('shared', 'finder:2027-01-01:1', [-2_000, 0, 0], null);
    const rows = [RECEIVED, spent, shared];
    expect(ledgerFaultsOf({ rows, usedMinor: 1_000, sharedMinor: 2_000 })).toEqual([]);
    expect(ledgerFaultsOf({ rows, usedMinor: 1_001, sharedMinor: 2_000 })).toEqual([['used', 1]]);
    expect(ledgerFaultsOf({ rows, usedMinor: 1_000, sharedMinor: 0 })).toEqual([['shared', 2_000]]);
    const more = row('spent', 'spent:act_1:2027-01-02:1', [-90_000, 0, 0], null);
    expect(ledgerFaultsOf({ rows: [RECEIVED, more], usedMinor: 90_000 })).toEqual([
      ['left below 0', 10_000],
    ]);
    // What we bear is carried by a row of its own; a refund of ours may never need one.
    const borne = row('absorbed', `absorbed:${more.key}`, [10_000, 0, 0], null);
    expect(ledgerFaultsOf({ rows: [RECEIVED, more, borne], usedMinor: 90_000 })).toEqual([]);
    const used = [
      row('spent', 'spent:act_1:2027-01-01:1', [-60_000, 0, 0], null),
      OURS,
      row('absorbed', `absorbed:${OURS.key}`, [12_000, 0, 0], null),
    ];
    const told = { invoices: [refunded], rows: [RECEIVED, ...used], usedMinor: 60_000 };
    expect(ledgerFaultsOf(told)).toEqual([['used money refunded', 12_000]]);
  });

  it('rounds the parts by the rule of the contract, in the order in which the ledger can have learned', () => {
    // 1,001.00: media 696.35, fee 104.45, tax 200.20.
    const invoice = partsOf([69_635, 10_445, 20_020]);
    const dispute = (targetMinor: number) => ({
      oursMinor: 0,
      outside: [{ id: 'du_1', targetMinor }],
    });
    const lost = (part: number) => {
      const media = Math.ceil((69_635 * part) / 100_100);
      const fee = Math.ceil((10_445 * part) / 100_100);
      return partsOf([69_635 - media, 10_445 - fee, 20_020 - (part - media - fee)]);
    };
    expect(partsLeft(invoice, [dispute(33_333)])).toEqual({
      inOrder: [lost(33_333)],
      parts: [lost(33_333)],
    });
    // All of it disputed and a part back: that both were learned of at once is the other course.
    const both = partsLeft(invoice, [dispute(100_100), dispute(33_333)]);
    expect(both.inOrder).toHaveLength(1);
    expect(both.parts).toEqual(expect.arrayContaining([both.inOrder[0], lost(33_333)]));
    expect(both.parts.length).toBeLessThanOrEqual(2);
    for (const { mediaMinor, feeMinor, taxMinor } of both.parts) {
      expect(mediaMinor + feeMinor + taxMinor).toBe(100_100 - 33_333);
    }
    // Any other parts are a fault, though the sum is right.
    const { mediaMinor, feeMinor, taxMinor } = lost(33_333);
    const judged = (more: Parts) =>
      ledgerFaultsOf({
        isWhole: false,
        invoices: [ledgerInvoice({ ...invoice, paidMinor: 100_100, disputedMinor: 33_333 })],
        moves: new Map([['in_1', [dispute(33_333)]]]),
        rows: [
          row('received', 'paid:in_1', [
            mediaMinor + more[0],
            feeMinor + more[1],
            taxMinor + more[2],
          ]),
        ],
      });
    expect(judged([0, 0, 0])).toEqual([]);
    expect(judged([1, 0, -1])).toEqual([['ledger', 2]]);
    expect(judged([0, 0, 1])).toEqual([['ledger', 1]]);
  });

  const goodRun = () => ({
    tenants: LEDGER_TENANTS,
    seed: SEED,
    kinds: Object.fromEntries(LEDGER_KINDS.map((kind) => [kind, LEDGER_KIND_MIN])),
    events: { made: 10, delivered: 9 },
    invoices: 4_000,
    partial: 800,
    learnedLater: 3,
    faults: [] as { minor: number; tenant: number }[],
  });

  it('the reading is the sum of the differences, and passes only at 0', () => {
    expect(kad16Reading(goodRun())).toMatchObject({ value: 0, pass: true });
    const faults = [
      { minor: 1, tenant: 4 },
      { minor: 2, tenant: 4 },
    ];
    const reading = kad16Reading({ ...goodRun(), faults });
    expect(reading).toMatchObject({ value: 3, pass: false });
    expect(reading.detail).toContain('in 1 of 1000 tenants');
  });

  it('no reading below 1,000 tenants or with a kind of history fewer than 50 times', () => {
    expect(() => kad16Reading({ ...goodRun(), tenants: 999 })).toThrow('999 tenants');
    for (const kind of LEDGER_KINDS) {
      const kinds = { ...goodRun().kinds, [kind]: 49 };
      expect(() => kad16Reading({ ...goodRun(), kinds })).toThrow(`${kind} 49`);
    }
  });

  it('the command refuses 999 tenants and writes nothing', () => {
    const files = ['autobuild/kpi.json', 'docs/KPI_LOG.md'].map((file) => join(repoRoot, file));
    const before = files.map((file) => readFileSync(file, 'utf8'));
    const command = join(repoRoot, 'tools', 'kpi', 'ads-funds.mjs');
    const args = [command, '--only', 'KAD16', '--tenants', '999'];
    const run = spawnSync(process.execPath, args);
    expect(run.status).toBe(1);
    expect(String(run.stderr)).toContain('there is no reading');
    expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(before);
  });

  it('a history is made of the seed and the number alone, and every plot is dealt often', () => {
    expect(ledgerHistoryOf(SEED, 12)).toEqual(ledgerHistoryOf(SEED, 12));
    expect(ledgerHistoryText(ledgerHistoryOf(SEED, 12))).toContain(`seed ${SEED}, tenant 12 (`);
    const histories = Array.from({ length: LEDGER_TENANTS }, (_, i) => ledgerHistoryOf(SEED, i));
    for (const plot of PLOTS) {
      const mine = histories.filter(({ plots }: { plots: string[] }) => plots.includes(plot));
      expect(mine.length, plot).toBeGreaterThanOrEqual(LEDGER_KIND_MIN + 25);
      for (const { steps } of mine.slice(0, 5)) {
        const days = steps.map(({ day }: { day: number }) => day);
        expect(days).toEqual(days.toSorted((a: number, b: number) => a - b));
      }
    }
  });
});

/** These tenants through their histories, and what the comparison says of them. */
async function ledgerSampleOf(
  histories: ReturnType<typeof ledgerHistoryOf>[],
  beforeJudging = async (_: { tenantId: string }[]) => {},
) {
  let listener = (_: string) => {};
  const mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string) => {
      listener(payload);
      return { status: 200 };
    },
  });
  setFundsAlarm(() => {});
  try {
    const worker = createFundsWorker({ stripeUrl: mock.url, leadFinding: true });
    const lane = await runLedgerLane({
      histories,
      standIn: {
        url: mock.url,
        onEvent(given: typeof listener) {
          listener = given;
        },
      },
      worker: { call: (command: Command) => worker.run(command), async stop() {} },
    });
    await beforeJudging(lane.members);
    const verdicts = await judgeLedgerLane(lane, {
      url: mock.url,
      readRows: (ids: string[]) =>
        Promise.all(
          ids.map(async (id) => {
            const query = ledgerRowsQuery([`'${id}'`]);
            const [found] = await getTenantDb(id).read((tx) => tx.query(query));
            return found?.row;
          }),
        ),
    });
    return summedLedger([{ ...lane, verdicts }], { seed: SEED });
  } finally {
    setFundsAlarm(null);
    await mock.close();
  }
}

// One tenant and one plot each, about a second.
describe('ads-funds ledger sample', () => {
  beforeAll(async () => {
    await ledgerSampleOf([ledgerHistoryOf(SEED, 3, ['plain'])]);
  });

  it.each([
    { plot: 'plain', i: 3, wanted: ['first charge', 'renewal', 'stop', 'dashboard refund'] },
    { plot: 'waits', i: 61, wanted: ['refund that waited'] },
    { plot: 'fails', i: 62, wanted: ['refund that failed', 'refund tried again'] },
    { plot: 'refused', i: 62, wanted: ['refund refused', 'lost events'] },
    { plot: 'dashboard while pending', i: 3, wanted: ['dashboard refund while ours was pending'] },
    {
      plot: 'dispute while pending',
      i: 0,
      wanted: ['dispute while our refund was pending', 'dispute won', 'raise'],
    },
    { plot: 'answer lost', i: 61, wanted: ['refund whose answer was lost', 'rounded amounts'] },
    { plot: 'dispute', i: 2, wanted: ['dispute', 'lowering', 'declined card'] },
    {
      plot: 'part back',
      i: 62,
      wanted: ['dispute lost with a part back', 'dispute of what was refunded'],
    },
    { plot: 'void paid', i: 3, wanted: ['void charge paid, then disputed'] },
    { plot: 'credit', i: 3, wanted: ['paid by credit without money'] },
    { plot: 'credit', i: 61, wanted: ['paid by credit in full'] },
    { plot: 'next month', i: 5, wanted: ['budget raised for next month'] },
    { plot: 'key away', i: 3, wanted: ['key away for over 7 days, collection ended'] },
    { plot: 'lead finding', i: 62, wanted: ['lead finding used money before the refund'] },
    { plot: 'late spending', i: 5, wanted: ['late spending', 'spending after the refund'] },
    { plot: 'one line', i: 62, wanted: ['dashboard credit note on one line'] },
  ])('$plot ($i): the ledger is what Stripe has, to the unit', async ({ plot, i, wanted }) => {
    const { faults, kinds } = await ledgerSampleOf([ledgerHistoryOf(SEED, i, [plot])]);
    expect(faults.map(({ kind, text }: Record<string, string>) => `${kind}: ${text}`)).toEqual([]);
    for (const kind of wanted) expect(kinds[kind], kind).toBe(1);
  });

  it('one row of the ledger changed by hand in the database is found', async () => {
    const run = await ledgerSampleOf([ledgerHistoryOf(SEED, 3, ['plain'])], async ([member]) => {
      await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query("select set_config('app.tenant_id', $1, true)", [member?.tenantId]);
        const changed = await c.query(
          `update tenant.ads_funds set tax_minor = tax_minor - 1
            where tenant_id = $1::uuid and kind = 'received' and id = (
              select id from tenant.ads_funds
               where tenant_id = $1::uuid and kind = 'received' order by id limit 1)
          returning id`,
          [member?.tenantId],
        );
        expect(changed).toHaveLength(1);
        await c.query('commit');
      });
    });
    expect(run.faults).toMatchObject([{ kind: 'ledger', minor: 1 }]);
  });
});
