// How much money may move (Q41.1240): the states worked out by hand (but their members `back`,
// which are the rules of deposit-loss.ts), single rules, and seeded properties.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type AccountMoney,
  amountIn,
  type DepositFact,
  freeMinor,
  heldMinor,
  monthMinor,
  nextBase,
  outAtReading,
  putIn,
  seenAtReading,
  unexplained,
} from '../../../src/advertising/managed/deposit-amount.ts';
import { type MoneyState, moneyStates } from './expected/read.ts';

function computed({ given }: MoneyState) {
  const account = given.account;
  const put = putIn(account);
  const free = freeMinor({
    receivedMinor: given.receivedMinor,
    costs: given.costs,
    putIns: [put, ...given.otherPutIns],
  });
  const month = monthMinor({ ...given, putInMinor: put });
  const unknown = unexplained(account);
  return {
    putIn: put,
    free,
    month,
    in: amountIn({ ...given, monthMinor: month, freeMinor: free }),
    held: heldMinor({
      putInMinor: put,
      spentMinor: account.spentMinor,
      untilEndMinor: given.untilEndMinor,
    }),
    ...(unknown === 0 ? {} : { unexplained: unknown }),
  };
}

const row = (deltaMinor: number, more: Partial<DepositFact> = {}): DepositFact => ({
  id: `${deltaMinor}`,
  deltaMinor,
  movedMinor: null,
  cause: deltaMinor > 0 ? 'top_up' : 'lower',
  state: 'done',
  failedHow: null,
  sentAt: null,
  transactionId: null,
  transfer: true,
  netMinor: null,
  endedAt: null,
  ...more,
});

const account = (rows: DepositFact[], spentMinor = 0): AccountMoney => ({
  rows,
  spentMinor,
  seenMinor: null,
});

describe('the states worked out by hand', () => {
  const states = moneyStates();

  it('are thirty-five', () => expect(states).toHaveLength(35));

  it.each(states)('$id', (state) => {
    const { back: _back, ...expected } = state.expect;
    expect(computed(state)).toEqual(expected);
  });
});

describe('single rules', () => {
  const paid = row(100);

  it('counts money back only when done, with the smaller amount', () => {
    for (const state of ['ready', 'sending', 'unknown', 'failed'] as const) {
      expect(putIn(account([paid, row(-30, { state })]))).toBe(100);
    }
    expect(putIn(account([paid, row(-30, { movedMinor: -40 })]))).toBe(70);
  });

  it('tax on top does not touch the customer', () => {
    // 100.00 received and asked for, 119.00 taken, 100.00 arrived: the 19.00 are ours.
    const rows = [row(10_000, { movedMinor: 11_900, netMinor: 10_000, transactionId: 't1' })];
    const put = putIn({ rows, spentMinor: 0, seenMinor: 10_000 });
    expect(freeMinor({ receivedMinor: 10_000, costs: [], putIns: [put] })).toBe(0);
  });

  it('an entry that says that nothing arrived proves no tax: money in counts with the higher amount', () => {
    const found = (netMinor: number, movedMinor = 119) =>
      putIn(account([row(100, { movedMinor, netMinor, transactionId: 't1' })]));
    expect([found(0), found(-100), found(0, 100)]).toEqual([119, 119, 100]);
    // One unit arrived, says the entry: that is believed, and the rest is our cost.
    expect(found(1)).toBe(1);
  });

  it('adds the losses back only when asked, with their exact amount', () => {
    const rows = [paid, row(-40, { cause: 'loss', movedMinor: -90 })];
    expect(putIn(account(rows))).toBe(60);
    expect(putIn(account(rows), { losses: 'added_back' })).toBe(100);
  });

  it('counts a reading as spending plus a balance that is never below 0', () => {
    expect(seenAtReading({ spentMinor: 80, balanceMinor: 20 })).toBe(100);
    expect(seenAtReading({ spentMinor: 80, balanceMinor: -8 })).toBe(80);
  });

  it('takes money in doubt as not arrived, money back in doubt as returned, at a reading', () => {
    const doubts = [
      row(60, { state: 'sending' }),
      row(60, { id: 'u', state: 'unknown' }),
      row(60, { id: 's', state: 'failed', failedHow: 'silence' }),
    ];
    // The kept seenMinor holds the claims; the base must not.
    const claimed = { rows: [paid, ...doubts], spentMinor: 50, seenMinor: 280 };
    expect(outAtReading(claimed, 20)).toBe(80);
    expect(outAtReading(account([paid, row(-30, { state: 'unknown' })], 10), 20)).toBe(50);
    // Failed by silence: no balance since was lower by the amount, so it has not returned.
    const silentBack = row(-30, { state: 'failed', failedHow: 'silence' });
    expect(outAtReading(account([paid, silentBack], 10), 20)).toBe(80);
    const unsaid = row(-60, { cause: 'outside', transfer: false });
    expect(outAtReading(account([paid, unsaid]), 40)).toBe(60);
    expect(outAtReading(account([paid], 90), 40)).toBe(90);
    expect(outAtReading(account([paid]), -5)).toBe(100);
  });

  it('copies the old out to the base at the first reading of a month only', () => {
    const first = nextBase(
      { month: null, baseMinor: null, outMinor: null },
      {
        month: '2027-02',
        outMinor: 200,
      },
    );
    expect(first).toEqual({ month: '2027-02', baseMinor: null, outMinor: 200 });
    const second = nextBase(first, { month: '2027-02', outMinor: 230 });
    expect(second).toEqual({ month: '2027-02', baseMinor: null, outMinor: 230 });
    const march = nextBase(second, { month: '2027-03', outMinor: 260 });
    expect(march).toEqual({ month: '2027-03', baseMinor: 230, outMinor: 260 });
    expect(nextBase(march, { month: '2027-03', outMinor: 270 }).baseMinor).toBe(230);
    expect(nextBase(march, { month: '2027-02', outMinor: 270 })).toEqual({
      month: '2027-03',
      baseMinor: 230,
      outMinor: 270,
    });
  });

  it('counts what the figures of the month show when the base says less', () => {
    const input = {
      limitMinor: 100,
      nextLimitMinor: null,
      figuresMonthMinor: 60,
      putInMinor: 80,
      balanceMinor: 20,
      spentBeforeMonthMinor: 0,
    };
    // The base was taken while the account was suspended, so it is 50 too high.
    expect(monthMinor({ ...input, baseMinor: 50 })).toBe(20);
    expect(monthMinor({ ...input, baseMinor: 0, figuresMonthMinor: 10 })).toBe(20);
  });

  it('answers free 0 for any unknown figure, and below 0 only when all are known', () => {
    const all = { receivedMinor: 100, costs: [80], putIns: [50] };
    expect(freeMinor(all)).toBe(-30);
    expect(freeMinor({ ...all, receivedMinor: null })).toBe(0);
    expect(freeMinor({ ...all, costs: [null] })).toBe(0);
    expect(freeMinor({ ...all, putIns: [50, null] })).toBe(0);
  });

  it('uses 1 as the smallest amount when the platform does not say', () => {
    const input = { needMinor: 1, balanceMinor: -5, monthMinor: 9, freeMinor: 9, minInMinor: null };
    expect(amountIn(input)).toEqual({ deltaMinor: 1, small: false });
    expect(amountIn({ ...input, freeMinor: -3 })).toEqual({ deltaMinor: 0, small: false });
  });

  it('sends the smallest amount only when the month and what is left both allow it', () => {
    const input = {
      needMinor: 30,
      balanceMinor: 0,
      monthMinor: 50,
      freeMinor: 50,
      minInMinor: 50,
    };
    expect(amountIn(input)).toEqual({ deltaMinor: 50, small: false });
    expect(amountIn({ ...input, monthMinor: 49 })).toEqual({ deltaMinor: 0, small: true });
    expect(amountIn({ ...input, freeMinor: 49 })).toEqual({ deltaMinor: 0, small: true });
  });

  it('throws for a fraction and beyond the safe integers', () => {
    const huge = Number.MAX_SAFE_INTEGER;
    expect(() => putIn(account([row(huge), row(huge, { id: 'b' })]))).toThrow(RangeError);
    expect(() => putIn(account([row(1.5)]))).toThrow(RangeError);
    expect(() => seenAtReading({ spentMinor: huge, balanceMinor: 1 })).toThrow(RangeError);
    expect(() => freeMinor({ receivedMinor: -huge, costs: [huge], putIns: [] })).toThrow(
      RangeError,
    );
    expect(() => heldMinor({ putInMinor: 2 ** 53, spentMinor: 0, untilEndMinor: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('properties', () => {
  const seeded = { seed: 411240, numRuns: 500 };
  const amount = fc.integer({ min: 0, max: 1_000 });
  const size = fc.integer({ min: 1, max: 1_000 });
  const fact = fc
    .record({
      size,
      sign: fc.constantFrom(1, -1),
      moved: fc.option(size, { nil: null }),
      state: fc.constantFrom('ready', 'sending', 'unknown', 'done', 'failed'),
      how: fc.constantFrom('answer', 'silence', 'staff'),
      transfer: fc.boolean(),
    })
    .map((r) =>
      row(r.sign * r.size, {
        movedMinor: r.moved === null ? null : r.sign * r.moved,
        state: r.state,
        failedHow: r.state === 'failed' ? r.how : null,
        transfer: r.transfer,
      }),
    );
  const money = fc.record({
    rows: fc.array(fact, { maxLength: 8 }),
    spentMinor: amount,
    seenMinor: fc.option(fc.integer({ min: 0, max: 3_000 }), { nil: null }),
  });
  const rest = fc.record({
    receivedMinor: fc.integer({ min: 0, max: 8_000 }),
    costs: fc.array(amount, { maxLength: 3 }),
    otherPutIns: fc.array(amount, { maxLength: 3 }),
    limitMinor: fc.integer({ min: 0, max: 8_000 }),
    baseMinor: fc.option(amount, { nil: null }),
    balanceMinor: fc.integer({ min: -100, max: 1_000 }),
    needMinor: fc.integer({ min: 0, max: 3_000 }),
    minInMinor: fc.option(size, { nil: null }),
  });
  type Rest = typeof rest extends fc.Arbitrary<infer T> ? T : never;

  function sent(a: AccountMoney, r: Rest): number {
    const put = putIn(a);
    const free = freeMinor({
      receivedMinor: r.receivedMinor,
      costs: r.costs,
      putIns: [put, ...r.otherPutIns],
    });
    const month = monthMinor({
      ...r,
      nextLimitMinor: null,
      figuresMonthMinor: 0,
      spentBeforeMonthMinor: 0,
      putInMinor: put,
    });
    return amountIn({ ...r, monthMinor: month, freeMinor: free }).deltaMinor;
  }

  const inDoubt = (f: DepositFact) =>
    f.state === 'sending' || f.state === 'unknown' || f.failedHow === 'silence';

  it('raising an amount in doubt never lowers putIn or raises what goes in', async () => {
    await fc.assert(
      fc.property(money, rest, size, fc.nat(), (a, r, more, at) => {
        const doubtful = a.rows.filter(inDoubt);
        const chosen = doubtful[at % Math.max(1, doubtful.length)];
        fc.pre(chosen !== undefined);
        const sign = Math.sign(chosen.deltaMinor);
        const raised = {
          ...chosen,
          deltaMinor: chosen.deltaMinor + sign * more,
          movedMinor: chosen.movedMinor === null ? null : chosen.movedMinor + sign * more,
        };
        const after = { ...a, rows: a.rows.map((f) => (f === chosen ? raised : f)) };
        expect(putIn(after)).toBeGreaterThanOrEqual(putIn(a));
        expect(sent(after, r)).toBeLessThanOrEqual(sent(a, r));
      }),
      seeded,
    );
  });

  it('putIn is never below the known spending', async () => {
    await fc.assert(
      fc.property(money, (a) => {
        expect(putIn(a)).toBeGreaterThanOrEqual(a.spentMinor);
      }),
      seeded,
    );
  });

  it('I1: after what goes in, all put in and the other costs are at most what was received', async () => {
    await fc.assert(
      fc.property(money, rest, (a, r) => {
        const delta = sent(a, r);
        fc.pre(delta > 0);
        // The claim: a row `sending`, and the same amount more is seen.
        const after = {
          ...a,
          rows: [...a.rows, row(delta, { state: 'sending' })],
          seenMinor: a.seenMinor === null ? null : a.seenMinor + delta,
        };
        const others = [...r.costs, ...r.otherPutIns].reduce((sum, c) => sum + c, 0);
        expect(putIn(after) + others).toBeLessThanOrEqual(r.receivedMinor);
      }),
      seeded,
    );
  });

  it('a refused row, or money back that is not said to be a transfer, changes nothing', async () => {
    await fc.assert(
      fc.property(money, size, fc.constantFrom(1, -1, 0), amount, (a, n, refused, balance) => {
        // 1: money in that was refused; -1: money back that was refused; 0: not a transfer.
        const extra = refused
          ? row(refused * n, { state: 'failed', failedHow: 'answer' })
          : row(-n, { cause: 'outside', transfer: false });
        const after = { ...a, rows: [...a.rows, extra] };
        expect(putIn(after)).toBe(putIn(a));
        expect(unexplained(after)).toBe(unexplained(a));
        expect(outAtReading(after, balance)).toBe(outAtReading(a, balance));
      }),
      seeded,
    );
  });

  it('a gap of an old month does not lower a new month', async () => {
    await fc.assert(
      fc.property(amount, amount, amount, amount, amount, (spent, gap, later, left, limit) => {
        const paid = spent + gap + later + left;
        fc.pre(paid > 0);
        const month = (lost: number) => {
          const rows = [row(paid)];
          const before = paid - spent - lost;
          const old = nextBase(
            { month: null, baseMinor: null, outMinor: null },
            { month: '2027-02', outMinor: outAtReading(account(rows, spent), before) },
          );
          const balance = before - later;
          const next = nextBase(old, {
            month: '2027-03',
            outMinor: outAtReading(account(rows, spent + later), balance),
          });
          return monthMinor({
            limitMinor: limit,
            nextLimitMinor: null,
            figuresMonthMinor: later,
            putInMinor: putIn(account(rows, spent + later)),
            balanceMinor: balance,
            baseMinor: next.baseMinor,
            spentBeforeMonthMinor: spent,
          });
        };
        // The same spending in the new month; only the balance is lower by the gap.
        expect(month(gap)).toBe(month(0) + gap);
        expect(month(gap)).toBe(limit - later - (paid - spent - gap - later));
      }),
      seeded,
    );
  });
});
