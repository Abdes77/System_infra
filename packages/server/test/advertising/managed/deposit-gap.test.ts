// What may be written off (TADM contract section 7, `deposit-gap`): the traps of the limit for reversing, the
// table of the contract, each condition alone, and seeded histories with the truth beside what we know.
import { readdirSync, readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DepositFact } from '../../../src/advertising/managed/deposit-amount.ts';
import {
  autoWriteOff,
  type DatedReading,
  gapMinor,
  gapReading,
} from '../../../src/advertising/managed/deposit-gap.ts';
import { lossRoom } from '../../../src/advertising/managed/deposit-loss.ts';

const H = 3_600_000;
const D = 24 * H;
/** Midnight of the account's zone, which is UTC here. */
const START = Date.parse('2027-03-01T00:00:00.000Z');
const at = (ms: number) => new Date(START + ms).toISOString();
const dayOf = (ms: number) => at(ms).slice(0, 10);

const row = (deltaMinor: number, more: Partial<DepositFact> = {}): DepositFact => ({
  id: `${deltaMinor}`,
  deltaMinor,
  movedMinor: null,
  cause: deltaMinor > 0 ? 'top_up' : 'lower',
  state: 'done',
  failedHow: null,
  sentAt: at(4 * H),
  transactionId: null,
  transfer: true,
  netMinor: null,
  endedAt: at(4 * H + 1000),
  ...more,
});
const loss = (deltaMinor: number) => row(deltaMinor, { cause: 'loss', sentAt: null });
const silent = { state: 'failed', failedHow: 'silence' } as const;
const reading = (ms: number, balanceMinor: number): DatedReading => ({
  day: dayOf(ms),
  askedAt: at(ms),
  balanceMinor,
});

describe('a low balance is no loss', () => {
  it('a write-off on late figures would send money twice', () => {
    // 400.00 in, 40.00 a day: the balance has every day, the figures all but the last one.
    const rows = [row(40_000)];
    const days = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const evening = (day: number) => reading(day * D - H, 40_000 - 4_000 * day);
    const room = days.map((day) =>
      lossRoom({ rows, spentMinor: 4_000 * (day - 1), seenMinor: null }, 40_000 - 4_000 * day),
    );
    // What the rule before said, and why it stays only as the limit for reversing.
    expect(room).toEqual(days.map(() => 4_000));
    const gaps = days.map((day) => {
      const now = at(day * D);
      const found = gapReading({
        rows,
        readings: days.slice(0, day).map(evening),
        listReadAt: now,
        closedUnreadSince: null,
        now,
      });
      // Only the first two days are a week old by the ninth.
      expect(found?.day ?? null).toBe(day < 8 ? null : dayOf((day - 8) * D));
      if (found === null) return 0;
      return gapMinor({ rows, reading: found, spentThroughMinor: 4_000 * (day - 7) });
    });
    expect(gaps).toEqual(days.map(() => 0));
    // Nor by a reading of any other day, once its figures are there.
    for (const day of days) {
      const input = { rows, reading: evening(day), spentThroughMinor: 4_000 * day };
      expect(gapMinor(input)).toBe(0);
    }
  });

  it('money in silence is no loss', () => {
    // 150.00 received: 100.00 in, 50.00 without an answer and never found, 90.00 spent, 10.00 there.
    const rows = [row(10_000), row(5_000, silent)];
    const input = { rows, reading: reading(2 * D, 1_000), spentThroughMinor: 9_000 };
    expect(gapMinor(input)).toBe(0);
  });

  it('nothing but the reversal of a loss reads that limit', () => {
    const folder = new URL('../../../src/advertising/managed/', import.meta.url);
    const uses = readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts'))
      .flatMap((name) => {
        const code = readFileSync(new URL(name, folder), 'utf8').replace(
          /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
          '',
        );
        return code
          .split('\n')
          .flatMap((line) => (/\blossRoom\b/.test(line) ? [[name, line.trim()]] : []));
      });
    expect(uses).toEqual([
      [
        'deposit-loss.ts',
        'export function lossRoom(a: AccountMoney, balanceMinor: number): number {',
      ],
      ['deposit-loss.ts', 'const aboveLimit = standing - big(lossRoom(a, balanceMinor));'],
    ]);
  });
});

describe('the table of the contract', () => {
  // Whole units there, hundredths here. R is the reading of day 3; 8 days later the list was read 6 days after it.
  const R = 3 * D;
  const inDoubt = { state: 'unknown', endedAt: null } as const;
  const cases: {
    name: string;
    rows: DepositFact[];
    spent: number | null;
    balance: number;
    gap: number;
    job: number;
    closed?: boolean;
    now?: number;
    ourCost?: number;
  }[] = [
    {
      name: 'A tax out of the balance',
      rows: [row(100_00)],
      spent: 90_00,
      balance: 1_00,
      gap: 9_00,
      job: 9_00,
    },
    {
      name: 'B figures a day late',
      rows: [row(400_00)],
      spent: 120_00,
      balance: 280_00,
      gap: 0,
      job: 0,
    },
    {
      name: 'C money in silence',
      rows: [row(100_00), row(50_00, silent)],
      spent: 90_00,
      balance: 10_00,
      gap: 0,
      job: 0,
    },
    {
      name: 'D written off before',
      rows: [row(100_00), loss(-9_00)],
      spent: 90_00,
      balance: 1_00,
      gap: 0,
      job: 0,
    },
    {
      name: 'E money back in doubt',
      rows: [row(100_00), row(-30_00, inDoubt)],
      spent: 60_00,
      balance: 10_00,
      gap: 0,
      job: 0,
    },
    {
      name: 'F an unclear entry below 0',
      rows: [
        row(100_00),
        row(-60_00, { cause: 'outside', transfer: false, movedMinor: -60_00, netMinor: -60_00 }),
      ],
      spent: 40_00,
      balance: 0,
      gap: 0,
      job: 0,
    },
    {
      name: 'G tax on top',
      rows: [row(100_00, { movedMinor: 119_00, netMinor: 100_00 })],
      spent: 40_00,
      balance: 60_00,
      gap: 0,
      job: 0,
      ourCost: 19_00,
    },
    {
      name: 'H tax inside',
      rows: [row(100_00, { movedMinor: 100_00, netMinor: 90_91 })],
      spent: 40_00,
      balance: 50_91,
      gap: 0,
      job: 0,
      ourCost: 9_09,
    },
    {
      name: 'I closed and not readable',
      rows: [row(100_00)],
      spent: 55_00,
      balance: 45_00,
      gap: 45_00,
      job: 0,
      closed: true,
    },
    {
      name: 'J a reading of 6 days',
      rows: [row(100_00)],
      spent: 90_00,
      balance: 1_00,
      gap: 0,
      job: 0,
      now: R + 6 * D,
    },
    {
      name: 'J a day not settled',
      rows: [row(100_00)],
      spent: null,
      balance: 1_00,
      gap: 0,
      job: 0,
    },
  ];

  it.each(cases)('$name', ({ rows, spent, balance, gap, job, closed, now, ourCost }) => {
    const found = gapReading({
      rows,
      // The account that was closed showed its balance the day before.
      readings: closed ? [reading(R - D, balance)] : [reading(R, balance)],
      listReadAt: at(R + 6 * D),
      closedUnreadSince: closed ? { day: dayOf(R), at: at(R) } : null,
      now: at(now ?? R + 8 * D),
    });
    expect(found === null).toBe(now !== undefined);
    const gapFound = found ? gapMinor({ rows, reading: found, spentThroughMinor: spent }) : 0;
    expect(gapFound).toBe(gap);
    const standing = rows.reduce((sum, r) => (r.cause === 'loss' ? sum - r.deltaMinor : sum), 0);
    const known = { spentThroughMinor: spent ?? 0, standingMinor: standing };
    expect(autoWriteOff({ gapMinor: gapFound, ...known })).toBe(job);
    const cost = rows.reduce((sum, r) => sum + ((r.movedMinor ?? 0) - (r.netMinor ?? 0)), 0);
    expect(cost).toBe(ourCost ?? 0);
  });
});

describe('the reading that proves a gap', () => {
  const R = 10 * D;
  const base = {
    rows: [row(100), row(20, { sentAt: at(R - H), endedAt: at(R - 1000) })],
    readings: [reading(R, 40)],
    listReadAt: at(R + 5 * D),
    closedUnreadSince: null,
    now: at(R + 7 * D),
  };
  const day = (input: Parameters<typeof gapReading>[0]) => gapReading(input)?.day ?? null;

  it('counts from 7 days on, with a list that began 5 days after it', () => {
    expect(gapReading(base)).toEqual(reading(R, 40));
  });

  it.each<[string, Partial<typeof base>]>([
    ['it is a second younger than 7 days', { now: at(R + 7 * D - 1000) }],
    ['the list began a second before the 5 days', { listReadAt: at(R + 5 * D - 1000) }],
    ['a deposit in ended after it', { rows: [row(100, { endedAt: at(R + 1000) })] }],
    ['a deposit in ended at the same instant', { rows: [row(100, { endedAt: at(R) })] }],
    ['a deposit in is open', { rows: [row(100, { state: 'unknown', endedAt: null })] }],
    ['a deposit in was found later', { rows: [row(5, { cause: 'outside', endedAt: at(R + D) })] }],
    ['there is none', { readings: [] }],
  ])('none when %s', (_name, change) => {
    expect(gapReading({ ...base, ...change })).toBeNull();
  });

  it('none when no list was ever read', () => {
    expect(gapReading({ ...base, listReadAt: null })).toBeNull();
  });

  it('is not held up by what does not come before it, by money back or by a loss', () => {
    const rows = [
      ...base.rows,
      row(7, { state: 'ready', sentAt: null, endedAt: null }),
      row(8, { state: 'sending', sentAt: at(R), endedAt: null }),
      row(-9, { state: 'unknown', endedAt: null }),
      loss(3),
    ];
    expect(day({ ...base, rows })).toBe(dayOf(R));
  });

  it('is the newest that does, in any order', () => {
    const readings = [3, 1, 12, 9, 10, 4].map((n) => reading(n * D, n));
    expect(day({ ...base, readings })).toBe(dayOf(R));
    const rows = [...base.rows, row(5, { sentAt: at(5 * D), endedAt: at(9 * D + H) })];
    expect(day({ ...base, rows, readings: readings.filter((r) => r.balanceMinor !== 10) })).toBe(
      dayOf(4 * D),
    );
  });

  it('is the day a closed account began to be unreadable, with a balance of 0', () => {
    const closed = { ...base, closedUnreadSince: { day: dayOf(R + D), at: at(R + D) } };
    // Six days: the last reading of its balance is what counts.
    expect(gapReading(closed)).toEqual(reading(R, 40));
    const later = { ...closed, listReadAt: at(R + 6 * D), now: at(R + 8 * D) };
    expect(gapReading(later)).toEqual(reading(R + D, 0));
    expect(gapReading({ ...later, now: at(R + 8 * D - 1000) })).toEqual(reading(R, 40));
    expect(gapReading({ ...later, listReadAt: at(R + 6 * D - 1000) })).toEqual(reading(R, 40));
  });

  it('of a closed account is held up by a deposit that was on its way only until that has ended', () => {
    const since = { day: dayOf(R + D), at: at(R + D) };
    const later = {
      ...base,
      closedUnreadSince: since,
      listReadAt: at(R + 6 * D),
      now: at(R + 8 * D),
    };
    const onItsWay = (more: Partial<DepositFact>) => [
      ...base.rows,
      row(30, { sentAt: at(R + D - H), ...more }),
    ];
    // Still open: nothing is known of it, so the last reading of the balance is what counts.
    const open = onItsWay({ state: 'unknown', endedAt: null });
    expect(gapReading({ ...later, rows: open })).toEqual(reading(R, 40));
    // Ended after the account could no longer be read: called silent, found by the list, settled by staff. Its
    // balance counts as 0 whatever arrived, so the day stands: else what TikTok keeps could never be written off.
    for (const ended of [
      silent,
      { state: 'done' },
      { state: 'failed', failedHow: 'staff' },
    ] as const) {
      const rows = onItsWay({ ...ended, endedAt: at(R + 2 * D) });
      expect(gapReading({ ...later, rows })).toEqual(reading(R + D, 0));
    }
    // What the list found later, with a time before that day.
    const found = [
      ...base.rows,
      row(5, { cause: 'outside', sentAt: at(R + D - H), endedAt: at(R + 3 * D) }),
    ];
    expect(gapReading({ ...later, rows: found })).toEqual(reading(R + D, 0));
    // What arrived is then in the gap, what is called silent is not: 100 + 20 in, and 30 or 5 more.
    const gapOf = (rows: DepositFact[]) =>
      gapMinor({ rows, reading: reading(R + D, 0), spentThroughMinor: 70 });
    expect(gapOf(onItsWay({ state: 'done', endedAt: at(R + 2 * D) }))).toBe(80);
    expect(gapOf(onItsWay({ ...silent, endedAt: at(R + 2 * D) }))).toBe(50);
    expect(gapOf(found)).toBe(55);
  });

  it('refuses an instant without its zone', () => {
    expect(() => gapReading({ ...base, now: '2027-03-18T00:00:00' })).toThrow(RangeError);
    const rows = [row(100, { sentAt: 'yesterday' })];
    expect(() => gapReading({ ...base, rows })).toThrow(RangeError);
  });
});

describe('the gap', () => {
  const R = 10 * D;
  const gap = (rows: DepositFact[], spentThroughMinor: number | null = 0, balanceMinor = 0) =>
    gapMinor({ rows, reading: reading(R, balanceMinor), spentThroughMinor });

  it('takes of money in only what is done, a transfer, and sent before the reading', () => {
    expect(gap([row(100)])).toBe(100);
    for (const state of ['ready', 'sending', 'unknown', 'failed'] as const) {
      expect(gap([row(100, { state })]), state).toBe(0);
    }
    expect(gap([row(100, { cause: 'outside', transfer: false })])).toBe(0);
    expect(gap([row(100, { sentAt: at(R) })])).toBe(0);
    expect(gap([row(100, { sentAt: null })])).toBe(0);
    // Without its entry the amount that was asked for, not the higher one that was taken.
    expect(gap([row(100, { movedMinor: 119 })])).toBe(100);
    expect(gap([row(100, { movedMinor: 121, netMinor: 110 })])).toBe(110);
    expect(gap([row(100, { movedMinor: 100, netMinor: -90 })])).toBe(0);
    // Its entry may be another deposit's.
    expect(gap([row(100, { transactionId: 't', movedMinor: 100 })])).toBe(0);
  });

  it('takes off all money back that may have left by then, with the higher amount', () => {
    const left = (more: Partial<DepositFact>) => gap([row(100), row(-30, more)]);
    expect(left({})).toBe(70);
    expect(left({ movedMinor: -25 })).toBe(70);
    expect(left({ movedMinor: -40 })).toBe(60);
    expect(left({ state: 'sending' })).toBe(70);
    expect(left({ state: 'unknown' })).toBe(70);
    expect(left(silent)).toBe(70);
    expect(left({ sentAt: null })).toBe(70);
    expect(left({ cause: 'outside', transfer: false })).toBe(70);
    // Sent at the instant of the reading, which may not hold it any more.
    expect(left({ sentAt: at(R) })).toBe(70);
    expect(left({ sentAt: at(R + 1) })).toBe(100);
    expect(left({ state: 'failed', failedHow: 'answer' })).toBe(100);
    expect(left({ state: 'failed', failedHow: 'staff' })).toBe(100);
  });

  it('takes off spending, a balance above 0 and the losses that stand, and is never below 0', () => {
    expect(gap([row(100)], 60, 25)).toBe(15);
    expect(gap([row(100)], 60, -25)).toBe(40);
    expect(gap([row(100), loss(-10), loss(4)], 60, 25)).toBe(9);
    expect(gap([row(100), loss(5)], 60, 25)).toBe(15);
    expect(gap([row(100)], 108)).toBe(0);
    expect(gap([row(100)], null)).toBe(0);
    expect(() => gap([row(100)], 1.5)).toThrow(RangeError);
  });

  it('is written off by the job only up to 12 % of the spending, all or nothing', () => {
    const job = (gapped: number, spent: number, standing = 0) =>
      autoWriteOff({ gapMinor: gapped, spentThroughMinor: spent, standingMinor: standing });
    expect([job(12, 100), job(13, 100)]).toEqual([12, 0]);
    expect([job(11, 99), job(12, 99)]).toEqual([11, 0]);
    expect([job(5, 100, 7), job(6, 100, 7)]).toEqual([5, 0]);
    expect([job(0, 100), job(1, 0), job(-3, 100)]).toEqual([0, 0, 0]);
    // Losses below 0 are no losses: they make no room for a gap above what tax can be.
    expect([job(12, 100, -5), job(13, 100, -5), job(1, -100)]).toEqual([12, 0, 0]);
  });
});

describe('seeded histories', () => {
  const hour = (min: number, max: number) => fc.integer({ min, max });
  const percent = hour(0, 25);
  const transfer = fc.record({
    minor: hour(20, 200),
    hour: hour(0, 24 * 25),
    /** How it goes: with an answer, without one and later or never, or refused. */
    how: fc.constantFrom('done', 'done', 'late', 'never', 'refused'),
    arrives: hour(1, 5 * 24),
    listed: hour(0, 5 * 24),
    tax: fc.constantFrom('none', 'inside', 'top'),
    percent,
  });
  const history = fc.record({
    ins: fc.array(transfer, { minLength: 1, maxLength: 4 }),
    /** Money back, by us or by hand; what TikTok keeps of it does not change what left the account. */
    backs: fc.array(transfer, { maxLength: 3 }),
    spends: fc.array(
      fc.record({
        part: hour(5, 90),
        hour: hour(1, 24 * 25),
        late: hour(0, 24),
        tax: hour(0, 11),
        after: hour(0, 72),
      }),
      { minLength: 2, maxLength: 12 },
    ),
    kept: fc.option(fc.record({ hour: hour(24, 24 * 20), percent: hour(1, 100) })),
    readAt: hour(0, 23),
  });

  /** 2,000 histories; a batch is one test and stays far below its time limit. */
  const batches = Array.from({ length: 16 }, (_, index) => ({ seed: 411_243 + index }));

  it.each(batches)(
    'the gap is never more than what truly went to tax or was kept: seed $seed',
    async ({ seed }) => {
      let gaps = 0;
      let exact = 0;
      await fc.assert(
        fc.property(history, ({ ins, backs, spends, kept, readAt }) => {
          // The truth, hour by hour.
          const moves = ins.map((one) => {
            const minutes = Math.floor((one.minor * one.percent) / 100);
            const inside = one.tax === 'inside' ? minutes : 0;
            const never = one.how === 'never' || one.how === 'refused';
            const arrives = never ? null : one.hour + (one.how === 'late' ? one.arrives : 0);
            const top = one.tax === 'top' ? minutes : 0;
            return {
              ...one,
              inside,
              top,
              arrivesAt: arrives,
              found: (arrives ?? 1e9) + one.listed,
            };
          });
          const readings: DatedReading[] = [];
          const gone: number[] = [];
          const left: (typeof backs)[number][] = [];
          const spent: { hour: number; known: number; minor: number }[] = [];
          const taxes: { hour: number; minor: number }[] = [];
          let balance = 0;
          let lost = 0;
          for (let h = 0; h <= 24 * 40; h += 1) {
            for (const one of moves) {
              if (one.arrivesAt !== h) continue;
              balance += one.minor - one.inside;
              lost += one.inside;
            }
            for (const tax of taxes.filter((one) => one.hour === h)) {
              balance -= tax.minor;
              lost += tax.minor;
            }
            for (const one of spends.filter((other) => other.hour === h && balance > 0)) {
              const minor = Math.ceil((balance * one.part) / 100);
              balance -= minor;
              spent.push({ hour: h, known: h + one.late, minor });
              taxes.push({ hour: h + one.after + 1, minor: Math.floor((minor * one.tax) / 100) });
            }
            for (const one of backs.filter((other) => other.hour === h)) {
              if (one.how === 'never' || one.how === 'refused' || one.minor > balance) continue;
              balance -= one.minor;
              left.push(one);
            }
            if (kept?.hour === h && balance > 0) {
              const minor = Math.floor((balance * kept.percent) / 100);
              balance -= minor;
              lost += minor;
            }
            if (h % 24 === readAt) {
              readings.push(reading(h * H, balance));
              gone.push(lost);
            }
            if (h % 24 !== 0 || h < 24 * 7) continue;

            // What we know at this hour.
            const back = (one: (typeof backs)[number]): DepositFact[] => {
              const moved = left.includes(one);
              const times = { sentAt: at(one.hour * H), endedAt: at(one.hour * H + 1) };
              if (one.hour > h) return [];
              if (moved && (one.how === 'done' || one.hour + one.listed <= h)) {
                return [row(-one.minor, times)];
              }
              // Refused, or not so much was there: no row that counts.
              if (one.how !== 'late' && one.how !== 'never') return [];
              const open = h - one.hour < 24;
              return [
                row(
                  -one.minor,
                  open ? { ...times, state: 'unknown', endedAt: null } : { ...times, ...silent },
                ),
              ];
            };
            const rows = [
              ...moves.flatMap((one): DepositFact[] => {
                if (one.hour > h) return [];
                const sentAt = at(one.hour * H);
                if (one.how === 'refused')
                  return [row(one.minor, { sentAt, state: 'failed', failedHow: 'answer' })];
                if (one.found <= h) {
                  const entry = {
                    movedMinor: one.minor + one.top,
                    netMinor: one.minor - one.inside,
                  };
                  const ended = one.how === 'done' ? one.hour * H + 1 : one.found * H;
                  return [row(one.minor, { sentAt, endedAt: at(ended), ...entry })];
                }
                if (one.how === 'done')
                  return [row(one.minor, { sentAt, endedAt: at(one.hour * H + 1) })];
                if (h - one.hour < 24)
                  return [row(one.minor, { sentAt, state: 'unknown', endedAt: null })];
                return [row(one.minor, { sentAt, endedAt: at((one.hour + 24) * H), ...silent })];
              }),
              ...backs.flatMap(back),
            ];
            const found = gapReading({
              rows,
              readings: readings.slice(-21),
              listReadAt: at(h * H),
              closedUnreadSince: null,
              now: at(h * H),
            });
            if (found === null) continue;
            const through = spent.filter((one) => dayOf(one.hour * H) <= found.day);
            if (through.some((one) => one.known > h)) throw new Error('a day is not settled');
            const spentThroughMinor = through.reduce((sum, one) => sum + one.minor, 0);
            const gap = gapMinor({ rows, reading: found, spentThroughMinor });
            const truth = gone[readings.findIndex((one) => one.day === found.day)] ?? 0;
            if (gap > truth) throw new Error(`hour ${h}: gap ${gap}, truly gone ${truth}`);
            if (gap > 0) gaps += 1;
            if (gap > 0 && gap === truth) exact += 1;
          }
        }),
        { seed, numRuns: 125 },
      );
      // The histories do show gaps, and many of them whole: the rule is no constant 0.
      expect(gaps).toBeGreaterThan(300);
      expect(exact).toBeGreaterThan(60);
    },
  );
});
