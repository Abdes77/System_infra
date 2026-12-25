// Money back and losses (Q41.1243, what may lie there of Q41.1202): the members `back` of the states worked
// out by hand, one case for each sentence on amounts, the losses of timelines 4 and 6, seeded properties.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type AccountMoney,
  type DepositFact,
  putIn,
} from '../../../src/advertising/managed/deposit-amount.ts';
import {
  amountBack,
  leftMinor,
  lossRoom,
  lossToReverse,
} from '../../../src/advertising/managed/deposit-loss.ts';
import { moneyStates } from './expected/read.ts';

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
const loss = (deltaMinor: number) => row(deltaMinor, { cause: 'loss' });
const account = (
  rows: DepositFact[],
  spentMinor = 0,
  seenMinor: number | null = null,
): AccountMoney => ({ rows, spentMinor, seenMinor });

const back = moneyStates().filter((state) => state.given.back !== undefined);

describe('the members back of the states worked out by hand', () => {
  it('are three', () => expect(back).toHaveLength(3));

  it.each(back)('$id', ({ given, expect: end }) => {
    if (!given.back) throw new Error('no back');
    const { how, maxBackMinor } = given.back;
    const ask = how === 'all' ? { how } : { how, monthMinor: end.month, freeMinor: end.free };
    expect(amountBack({ ask, balanceMinor: given.balanceMinor, maxBackMinor })).toBe(end.back);
  });
});

describe('how much is asked back', () => {
  const ask = (
    input: Parameters<typeof amountBack>[0]['ask'],
    balanceMinor = 100,
    maxBackMinor: number | null = null,
  ) => amountBack({ ask: input, balanceMinor, maxBackMinor });
  const lower = (monthMinor: number, freeMinor: number) =>
    ({ how: 'lower', monthMinor, freeMinor }) as const;

  it.each([
    ['all of the balance when stopped, leaving or idle', ask({ how: 'all' }), -100],
    ['as much as the lower of month and free is below 0', ask(lower(-20, -70)), -70],
    ['the same with the two changed round', ask(lower(-70, 10)), -70],
    ['nothing when neither is below 0', ask(lower(0, 5)), 0],
    ['nothing, and never money in, when both are above 0', ask(lower(3, 5)), 0],
    ['nothing, and never money in, for an amount below 0', ask({ how: 'amount', minor: -5 }), 0],
    ['the amount staff name', ask({ how: 'amount', minor: 30 }), -30],
    ['all when staff ask for all', ask({ how: 'all' }, 7), -7],
    ['at most the balance by name', ask({ how: 'amount', minor: 300 }), -100],
    ['at most the balance when lower', ask(lower(-500, 0)), -100],
    ['at most maxBackMinor', ask({ how: 'all' }, 100, 60), -60],
    ['the balance alone without maxBackMinor', ask({ how: 'all' }, 100, null), -100],
    ['nothing of an empty balance', ask({ how: 'all' }, 0), 0],
    ['nothing of a balance below 0', ask(lower(-5, -5), -8), 0],
  ])('%s', (_name, got, wanted) => {
    expect(got).toBe(wanted);
  });

  it('refuses an amount that is no safe whole number', () => {
    expect(() => ask({ how: 'amount', minor: 1.5 })).toThrow(RangeError);
  });
});

describe('a loss is ours', () => {
  it('is at most deposits in less deposits back, known spending and balance', () => {
    const rows = [row(100), row(-10)];
    expect(lossRoom(account(rows, 50), 15)).toBe(25);
    expect(lossRoom(account(rows, 50), -15)).toBe(40);
    expect(lossRoom(account(rows, 95), 0)).toBe(0);
    expect(lossRoom(account([], 5), 0)).toBe(0);
  });

  it('counts the rows as putIn does, but money in only when it is done, and no losses', () => {
    const rows = [
      row(100, { movedMinor: 119 }),
      row(10, { state: 'sending' }),
      row(10, { state: 'unknown' }),
      row(10, { state: 'failed', failedHow: 'silence' }),
      row(10, { state: 'failed', failedHow: 'answer' }),
      row(10, { state: 'ready' }),
      row(-50, { movedMinor: -45 }),
      row(-20, { state: 'unknown' }),
      row(-60, { cause: 'outside', transfer: false }),
      row(6, { cause: 'outside', transfer: false }),
      loss(-30),
    ];
    expect(lossRoom(account(rows), 0)).toBe(119 - 45 + 6);
  });

  it('leaves what is seen out, so a closed unreadable account counts with balance 0', () => {
    const closed = account([row(100), loss(-40)], 60, 100);
    expect(lossRoom(closed, 0)).toBe(40);
    expect(lossToReverse(closed, 0)).toBe(0);
    // Nor does what is seen above our own rows make room.
    expect(lossRoom(account([row(100)], 60, 130), 0)).toBe(40);
    // A reading that succeeds afterwards reverses the loss.
    expect(lossToReverse(closed, 40)).toBe(40);
  });

  it('is taken back also while money in is in doubt', () => {
    // 20 in, 5 of it written off, all of it seen again: 7 spent and 13 there. 6 more left without an answer.
    for (const state of [
      { state: 'unknown' },
      { state: 'sending' },
      { state: 'failed', failedHow: 'silence' },
    ] as const) {
      expect(lossToReverse(account([row(20), loss(-5), row(6, state)], 7), 13)).toBe(5);
    }
  });

  it('is taken back as far as money appears, so it is not subtracted twice', () => {
    const rows = [row(100), loss(-40)];
    expect(lossToReverse(account(rows, 60), 0)).toBe(0);
    expect(lossToReverse(account(rows, 60), 15)).toBe(15);
    // The figures show the spending late.
    expect(lossToReverse(account(rows, 90), 0)).toBe(30);
    // A deposit back is found.
    expect(lossToReverse(account([...rows, row(-25)], 60), 0)).toBe(25);
    // Losses of the account together, less what was reversed before.
    expect(lossToReverse(account([row(100), loss(-30), loss(-10), loss(15)], 60), 20)).toBe(5);
    expect(lossToReverse(account([row(100)], 60), 40)).toBe(0);
  });

  it('written off while the balance could not be read: the first reading that succeeds takes all of it back', () => {
    const since = '2027-03-02T08:00:00.000Z';
    const blind = (deltaMinor: number, endedAt: string | null = '2027-03-10T08:00:00.000Z') =>
      row(deltaMinor, { cause: 'loss', endedAt });
    // 100 in, suspended, all written off. Lifted: 100 lie there again, 20 are spent at once and no figure has
    // them. By the limit alone these 20 look like a loss that stands, and would be sent once more.
    const rows = [row(100), blind(-100)];
    expect(lossToReverse(account(rows, 0), 80)).toBe(80);
    expect(lossToReverse(account(rows, 0), 80, since)).toBe(100);
    expect(lossToReverse(account(rows, 0), 80, null)).toBe(80);
    // Also when TikTok kept all of it: a dated reading proves that a week later, not this one.
    expect(lossToReverse(account(rows, 0), 0, since)).toBe(100);
    // What was written off before stands: 9 of tax by a dated reading, then the 1 that lay there.
    const tax = blind(-9, '2027-02-20T08:00:00.000Z');
    expect(lossToReverse(account([row(100), tax, blind(-1)], 90), 0, since)).toBe(1);
    expect(lossToReverse(account([row(100), tax], 90), 1, since)).toBe(0);
    // At the instant itself, and a loss of which nobody knows when it was booked: taken back.
    expect(lossToReverse(account([row(100), blind(-40, since)], 60), 0, since)).toBe(40);
    expect(lossToReverse(account([row(100), blind(-40, null)], 60), 0, since)).toBe(40);
    // Less what was reversed since, and never more than stands; the limit holds besides.
    expect(lossToReverse(account([row(100), blind(-40), blind(15)], 60), 0, since)).toBe(25);
    expect(lossToReverse(account([row(100), tax, blind(9)], 90), 0, since)).toBe(0);
    expect(lossToReverse(account([row(100), tax, blind(-1)], 90), 5, since)).toBe(5);
    expect(() => lossToReverse(account(rows, 0), 80, '2027-03-02 08:00')).toThrow(RangeError);
  });

  it('follows timeline 4: written off, seen again, reversed, brought back', () => {
    const rows = [row(100)];
    expect(lossRoom(account(rows, 0), 0)).toBe(100);
    // Hour 201: suspended, balance 0, 60 known.
    expect(lossRoom(account(rows, 60), 0)).toBe(40);
    rows.push(loss(-40));
    expect(putIn(account(rows, 60, 60))).toBe(60);
    // Hour 301: 40 lie there again.
    expect(lossToReverse(account(rows, 60), 40)).toBe(40);
    rows.push(loss(40));
    expect(putIn(account(rows, 60, 100))).toBe(100);
    expect(lossToReverse(account(rows, 60), 40)).toBe(0);
    // Hours 302 to 304: brought back, then 40 go in again.
    rows.push(row(-40));
    expect(lossToReverse(account(rows, 60), 0)).toBe(0);
    expect(lossRoom(account(rows, 60), 0)).toBe(0);
    expect(putIn(account([...rows, row(40)], 60, 60))).toBe(100);
  });

  it('follows timeline 6: nothing to write off while the 40 lie there, and 40 are left', () => {
    const rows = [row(100), row(-40, { state: 'failed', failedHow: 'answer' })];
    expect(lossRoom(account(rows, 60), 40)).toBe(0);
    const left = leftMinor(account(rows, 60, 100), {
      balance: { minor: 40, readAt: '2027-03-09T08:00:00.000Z' },
      lastDepositEndedAt: '2027-03-02T08:00:00.000Z',
      lastPauseAt: '2027-03-02T08:00:00.000Z',
    });
    expect(left).toBe(40);
  });
});

describe('what may still lie there', () => {
  const early = '2027-03-01T00:00:00.000Z';
  const late = '2027-03-03T00:00:00.000Z';
  const read = { minor: 0, readAt: '2027-03-02T00:00:00.000Z' };
  const facts = { balance: read, lastDepositEndedAt: early, lastPauseAt: early };
  const open = account([row(100), loss(-40)], 30);

  it('is 0 after a balance of 0 read after the last deposit and the last pause', () => {
    expect(leftMinor(open, facts)).toBe(0);
    expect(leftMinor(open, { ...facts, balance: { ...read, minor: -3 } })).toBe(0);
    expect(leftMinor(open, { ...facts, lastPauseAt: null })).toBe(0);
    // Money by hand, of which no row is there yet: no deposit ended.
    const byHand = account([], 0, 50);
    const none = { balance: read, lastDepositEndedAt: null, lastPauseAt: null };
    expect(leftMinor(byHand, none)).toBe(0);
    expect(leftMinor(byHand, { ...none, balance: { ...read, readAt: '' } })).toBe(50);
  });

  it('what is left is what was seen', () => {
    // 100.00 in, 90.00 spent, 9.00 tax taken out of the balance: 1.00 lies there, not 10.00.
    const seen = { ...facts, balance: { ...read, minor: 100 } };
    expect(leftMinor(account([row(10_000)], 9_000, 9_100), seen)).toBe(100);
    expect(leftMinor(open, seen)).toBe(100);
    // Without the proof the difference is all that can be said: at most.
    expect(leftMinor(account([row(10_000)], 9_000, 9_100), { ...seen, lastPauseAt: late })).toBe(
      1_000,
    );
  });

  it.each([
    ['no balance was ever read', { balance: null }],
    ['a deposit ended after the reading', { lastDepositEndedAt: late }],
    ['a deposit is done and nobody says when', { lastDepositEndedAt: null }],
    ['a pause came after the reading', { lastPauseAt: late }],
    ['the pause is of the same instant', { lastPauseAt: read.readAt }],
    ['the reading has no readable instant', { balance: { ...read, readAt: '' } }],
    ['the reading does not say its zone', { balance: { ...read, readAt: '2027-03-02T00:00:00' } }],
    ['the pause does not say its zone', { lastPauseAt: '2027-03-01T00:00:00' }],
  ])('is putIn with the losses added back, above spending, when %s', (_name, change) => {
    expect(leftMinor(open, { ...facts, ...change })).toBe(70);
  });

  it.each([
    ['sending', null],
    ['unknown', null],
    ['failed', 'silence'],
  ] as const)('is not 0 while a deposit in is %s', (state, failedHow) => {
    expect(leftMinor(account([row(100, { state, failedHow })]), facts)).toBe(100);
  });

  it('is 0 although a deposit back is in doubt, or one in failed with an answer', () => {
    const rows = [
      row(100),
      row(-10, { state: 'unknown' }),
      row(10, { state: 'failed', failedHow: 'answer' }),
    ];
    expect(leftMinor(account(rows), facts)).toBe(0);
  });

  it('counts what is seen, and is 0 when nothing was put in above spending', () => {
    expect(leftMinor(account([row(100)], 50, 130), { ...facts, balance: null })).toBe(80);
    expect(leftMinor(account([row(100)], 108), { ...facts, balance: null })).toBe(0);
  });
});

describe('properties', () => {
  const amount = fc.integer({ min: 0, max: 1000 });
  const fact = fc
    .record({
      deltaMinor: fc.integer({ min: -500, max: 500 }).filter((n) => n !== 0),
      movedMinor: fc.option(fc.integer({ min: -600, max: 600 })),
      cause: fc.constantFrom('top_up', 'staff', 'outside', 'loss'),
      state: fc.constantFrom('ready', 'sending', 'unknown', 'done', 'failed'),
      failedHow: fc.constantFrom('answer', 'silence', 'staff'),
      transfer: fc.boolean(),
    })
    .map(({ deltaMinor, ...more }) => row(deltaMinor, more));
  const money = fc.record({
    rows: fc.array(fact, { maxLength: 8 }),
    spentMinor: amount,
    seenMinor: fc.option(amount),
  });
  const run = { seed: 4118, numRuns: 500 };

  it('keep the losses within lossRoom after a reversal, which is then done', async () => {
    await fc.assert(
      fc.property(money, amount, (a, balance) => {
        const due = lossToReverse(a, balance);
        const rows = due === 0 ? a.rows : [...a.rows, loss(due)];
        const standing = rows
          .filter((r) => r.cause === 'loss' && r.state === 'done')
          .reduce((sum, r) => sum - r.deltaMinor, 0);
        expect(standing).toBeLessThanOrEqual(lossRoom({ ...a, rows }, balance));
        expect(lossToReverse({ ...a, rows }, balance)).toBe(0);
      }),
      run,
    );
  });

  it('restore putIn when a loss is written off and reversed by the same amount', async () => {
    await fc.assert(
      fc.property(money, fc.integer({ min: 1, max: 1000 }), (a, x) => {
        const rows = [...a.rows, loss(-x), loss(x)];
        expect(putIn({ ...a, rows })).toBe(putIn(a));
      }),
      run,
    );
  });

  it('give leftMinor what was read only with the three conditions, else what is above spending', async () => {
    const instant = fc.integer({ min: 1, max: 5 }).map((day) => `2027-03-0${day}T00:00:00.000Z`);
    const facts = fc.record({
      balance: fc.option(fc.record({ minor: fc.constantFrom(-1, 0, 1), readAt: instant })),
      lastDepositEndedAt: fc.option(instant),
      lastPauseAt: fc.option(instant),
    });
    await fc.assert(
      fc.property(money, facts, (a, f) => {
        const above = Math.max(0, putIn(a, { losses: 'added_back' }) - a.spentMinor);
        const { balance } = f;
        const proven =
          balance !== null &&
          [f.lastDepositEndedAt, f.lastPauseAt].every((at) => at === null || balance.readAt > at) &&
          (f.lastDepositEndedAt !== null ||
            !a.rows.some((r) => r.cause !== 'loss' && r.state === 'done')) &&
          !a.rows.some(
            (r) =>
              r.cause !== 'loss' &&
              r.deltaMinor > 0 &&
              (['sending', 'unknown'].includes(r.state) ||
                (r.state === 'failed' && r.failedHow === 'silence')),
          );
        expect(leftMinor(a, f)).toBe(proven ? Math.max(0, balance.minor) : above);
      }),
      run,
    );
  });
});
