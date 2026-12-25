// TikTok's list of transfers against our deposits, and what silence means (Q41.1242): single sentences,
// the timelines of Q41.1282 and seeded properties.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type DepositFact, putIn } from '../../../src/advertising/managed/deposit-amount.ts';
import {
  judgeDoubt,
  matchTransfers,
  readListFrom,
  type TransferEntry,
} from '../../../src/advertising/managed/deposit-match.ts';

const START = Date.parse('2026-12-01T10:00:00.000Z');
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();
const H = 60;
const D = 24 * H;

const row = (
  id: string,
  deltaMinor: number,
  minutes: number,
  more: Partial<DepositFact> = {},
): DepositFact => ({
  id,
  deltaMinor,
  movedMinor: null,
  cause: deltaMinor > 0 ? 'top_up' : 'lower',
  state: 'unknown',
  failedHow: null,
  sentAt: at(minutes),
  transactionId: null,
  transfer: true,
  netMinor: null,
  endedAt: null,
  ...more,
});
const done = { state: 'done' } as const;
const refused = { state: 'failed', failedHow: 'answer' } as const;
const silent = { state: 'failed', failedHow: 'silence' } as const;

const entry = (
  id: string,
  deltaMinor: number,
  minutes: number,
  more: Partial<TransferEntry> = {},
): TransferEntry => ({
  id,
  accountId: 'acc',
  deltaMinor,
  outOfCenterMinor: deltaMinor,
  at: at(minutes),
  transfer: true,
  ...more,
});

/** The answer as `entry>row` and `entry>outside`, sorted. */
function pairs(rows: readonly DepositFact[], entries: readonly TransferEntry[]): string[] {
  const { matched, outside } = matchTransfers('acc', rows, entries);
  return [
    ...matched.map((match) => `${match.entry.id}>${match.depositId}`),
    ...outside.map((left) => `${left.id}>outside`),
  ].sort();
}

/** The rows as they stand after the matches are stored. */
function stored(rows: readonly DepositFact[], entries: readonly TransferEntry[]): DepositFact[] {
  const { matched } = matchTransfers('acc', rows, entries);
  return rows.map((old) => {
    const match = matched.find((found) => found.depositId === old.id);
    if (!match) return old;
    const { netMinor } = match;
    const { id, outOfCenterMinor } = match.entry;
    return {
      ...old,
      state: 'done',
      failedHow: null,
      transactionId: id,
      movedMinor: outOfCenterMinor,
      netMinor,
    };
  });
}

const money = (rows: readonly DepositFact[], spentMinor = 0) =>
  putIn({ rows, spentMinor, seenMinor: null });

describe('matching', () => {
  it('by transaction id first, against every row, whatever amount or state', () => {
    const rows = [
      row('a', 50, 0),
      row('b', 70, -40 * D, { ...refused, transactionId: 't1' }),
      row('o', -60, 0, { ...done, cause: 'outside', transfer: false, transactionId: 't2' }),
    ];
    const entries = [entry('t1', 50, 1), entry('t2', -60, 1, { transfer: false })];
    expect(pairs(rows, entries)).toEqual(['t1>b', 't2>o']);
  });

  it('an outside entry read a second time is recognised', () => {
    const first = entry('t9', 80, 0);
    expect(pairs([], [first])).toEqual(['t9>outside']);
    const kept = row('o', 80, 0, { ...done, cause: 'outside', sentAt: null, transactionId: 't9' });
    expect(pairs([kept], [first])).toEqual(['t9>o']);
  });

  it.each(['sending', 'unknown', 'done'] as const)('by amount a row that is %s', (state) => {
    expect(pairs([row('a', 50, 0, { state })], [entry('t', 50, 1)])).toEqual(['t>a']);
  });

  it.each([
    ['ready', { state: 'ready' }],
    ['refused with an answer', refused],
    ['a loss', { ...done, cause: 'loss' }],
    ['outside', { ...done, cause: 'outside' }],
    ['of another amount', { deltaMinor: 51 }],
    ['of the other direction', { deltaMinor: -50 }],
    ['with another id', { transactionId: 'u' }],
    ['never sent', { sentAt: null }],
  ] as const)('never by amount a row %s', (_name, more) => {
    expect(pairs([row('a', 50, 0, more)], [entry('t', 50, 1)])).toEqual(['t>outside']);
  });

  it('takes a row sent at most 10 minutes after the entry', () => {
    expect(pairs([row('a', 50, 10)], [entry('t', 50, 0)])).toEqual(['t>a']);
    expect(pairs([row('a', 50, 11)], [entry('t', 50, 0)])).toEqual(['t>outside']);
  });

  it('matches the amount with or without tax', () => {
    const taxed = entry('t', 100, 1, { outOfCenterMinor: 119 });
    expect(pairs([row('a', 100, 0)], [taxed])).toEqual(['t>a']);
    expect(pairs([row('a', 119, 0)], [taxed])).toEqual(['t>a']);
    expect(pairs([row('a', 110, 0)], [taxed])).toEqual(['t>outside']);
  });

  it('money in: an entry proves no tax inside a deposit while another asked for what arrived', () => {
    const entries = [entry('t', 16, 3 * D + 60, { outOfCenterMinor: 18 })];
    const nets = (rows: DepositFact[]) =>
      matchTransfers('acc', rows, entries).matched.map((one) => [one.depositId, one.netMinor]);
    const taxed = row('b', 18, 3 * D);
    expect(nets([taxed])).toEqual([['b', 16]]);
    // In 16 is silent and still counts: 16 and 18, not 16 and 16. Read again, nothing changes.
    const rows = [row('a', 16, 0, silent), taxed];
    expect(nets(rows)).toEqual([['b', null]]);
    expect(money(stored(rows, entries))).toBe(34);
    expect(nets(stored(rows, entries))).toEqual([['b', null]]);
    // Staff say that the 16 never arrived: read again, the entry proves the tax.
    const settled = stored(rows, entries).map((one) =>
      one.id === 'a' ? { ...one, failedHow: 'staff' as const } : one,
    );
    expect(nets(settled)).toEqual([['b', 16]]);
    // The other one holds an entry of just its amount, or one whose tax inside was proven; or it was sent after
    // this entry's time.
    const holds = (movedMinor: number | null, netMinor: number | null) =>
      row('a', 16, 0, { ...done, transactionId: 't2', movedMinor, netMinor });
    expect(nets([holds(16, 16), taxed])).toEqual([['b', 16]]);
    expect(nets([holds(16, 14), taxed])).toEqual([['b', 16]]);
    expect(nets([row('a', 16, 4 * D), taxed])).toEqual([['b', 16]]);
    // It holds an entry that shows tax on top of it, or one that proved nothing: that may be another deposit's.
    expect(nets([holds(18, 16), taxed])).toEqual([['b', null]]);
    expect(nets([holds(16, null), taxed])).toEqual([['b', null]]);
    expect(nets([holds(null, null), taxed])).toEqual([['b', null]]);
    // One of two that asked for 16 was sent later and has no entry: the first may hold that one's.
    expect(nets([holds(16, 16), row('c', 16, 4 * D), taxed])).toEqual([['b', null]]);
    expect(nets([holds(16, 16), row('c', 16, 4 * D, refused), taxed])).toEqual([['b', 16]]);
    // Tax on top of a deposit for just what arrived.
    expect(nets([row('a', 16, 0)])).toEqual([['a', 16]]);
  });

  it('money in: an entry known by its id with other amounts than the deposit proves no tax inside it', () => {
    const byId = row('b', 18, 0, { ...done, transactionId: 't' });
    const net = (deltaMinor: number, outOfCenterMinor: number) =>
      matchTransfers('acc', [byId], [entry('t', deltaMinor, 0, { outOfCenterMinor })]).matched.map(
        (one) => one.netMinor,
      );
    expect(net(16, 18)).toEqual([16]);
    // 17 or 20 were taken for a deposit of 18, and 16 arrived: nobody knows what that is. It counts whole.
    expect(net(16, 17)).toEqual([null]);
    expect(net(16, 20)).toEqual([null]);
    const taken = (deltaMinor: number, outOfCenterMinor: number) => [
      {
        ...byId,
        movedMinor: outOfCenterMinor,
        netMinor: net(deltaMinor, outOfCenterMinor)[0] ?? null,
      },
    ];
    expect(money(taken(16, 17))).toBe(18);
    expect(money(taken(16, 20))).toBe(20);
    // More arrived than was asked for: that counts.
    expect(net(19, 21)).toEqual([19]);
  });

  it('money in: an entry proves no tax inside a deposit while a row that asked for what arrived holds another entry', () => {
    // In 14 without an answer, called silent; then in 16 and in 18, both done. TikTok takes 2 on top of the
    // first two, and the 14 arrive two days late: 14 + 16 + 18 = 48 lie there.
    const rows = [row('a', 14, 0, silent), row('b', 16, D, done), row('c', 18, D + 5, done)];
    const ofA = entry('ta', 14, 2 * D, { outOfCenterMinor: 16 });
    const ofB = entry('tb', 16, D, { outOfCenterMinor: 18 });
    // The entry of the first goes to the done row of 16 and proves nothing there: the 14 is still waited for.
    const first = stored(rows, [ofA]);
    expect(first.map((one) => [one.id, one.transactionId, one.netMinor])).toEqual([
      ['a', null, null],
      ['b', 'ta', null],
      ['c', null, null],
    ]);
    // The entry of the 16 can only go to the 18. It is no tax inside it: its own row holds another's entry.
    const second = stored(first, [ofA, ofB]);
    expect(second.find((one) => one.id === 'c')).toMatchObject({
      transactionId: 'tb',
      netMinor: null,
    });
    expect(money(second)).toBe(48);
    // Staff settle the 14 as never arrived (it did: that word is refused in TADMS20d): read again, both prove.
    const settled = second.map((one) =>
      one.id === 'a' ? { ...one, failedHow: 'staff' as const } : one,
    );
    expect(money(stored(stored(settled, [ofA, ofB]), [ofA, ofB]))).toBe(14 + 16);
    // Both entries in one list: each finds its own row.
    expect(money(stored(rows, [ofA, ofB]))).toBe(48);
  });

  it('gives two entries of one amount within ten minutes two rows', () => {
    const rows = [row('a', 50, 0), row('b', 50, 8)];
    expect(pairs(rows, [entry('t2', 50, 9), entry('t1', 50, 1)])).toEqual(['t1>a', 't2>b']);
    expect(pairs([row('a', 50, 0)], [entry('t2', 50, 9), entry('t1', 50, 1)])).toEqual([
      't1>a',
      't2>outside',
    ]);
  });

  it('takes the nearest; at one distance the older row, then the lower id', () => {
    expect(pairs([row('a', 50, -30), row('b', 50, -3)], [entry('t', 50, 0)])).toEqual(['t>b']);
    expect(pairs([row('a', 50, 4), row('b', 50, -4)], [entry('t', 50, 0)])).toEqual(['t>b']);
    expect(pairs([row('b', 50, -4), row('a', 50, -4)], [entry('t', 50, 0)])).toEqual(['t>a']);
  });

  it.each([silent, { state: 'failed', failedHow: 'staff' } as const])(
    'finds a row failed by $failedHow only when no other can have it',
    (failed) => {
      const lost = row('f', 50, 0, failed);
      expect(pairs([lost, row('a', 50, -3 * D)], [entry('t', 50, 1)])).toEqual(['t>a']);
      expect(pairs([lost], [entry('t', 50, 1)])).toEqual(['t>f']);
      expect(pairs([lost], [entry('t', 50, 35 * D)])).toEqual(['t>f']);
      expect(pairs([lost], [entry('t', 50, 35 * D + 1)])).toEqual(['t>outside']);
      expect(pairs([lost], [entry('t', 50, -11)])).toEqual(['t>outside']);
    },
  );

  it('never matches by amount what is not called a transfer', () => {
    const not = entry('t', 50, 1, { transfer: false });
    for (const open of [row('a', 50, 0), row('a', 50, 0, silent)]) {
      expect(pairs([open], [not])).toEqual(['t>outside']);
    }
  });

  it('takes an entry the list repeats once', () => {
    const twice = [entry('t', 50, 1), entry('t', 50, 1)];
    expect(pairs([row('a', 50, 0), row('b', 50, 0)], twice)).toEqual(['t>a']);
  });

  it('throws on an entry of another account, also in a list of only such entries', () => {
    const foreign = entry('t', 50, 1, { accountId: 'other' });
    expect(() => matchTransfers('acc', [row('a', 50, 0)], [foreign])).toThrow(/another account/);
    expect(() => matchTransfers('acc', [], [entry('u', 1, 0), foreign])).toThrow();
  });

  it('gives money back to the done row first, so that nothing counts as returned twice', () => {
    const rows = [row('in', 100, -D, done), row('a', -50, 0, done), row('b', -50, 5)];
    const entries = [entry('t', -50, 3)];
    expect(pairs(rows, entries)).toEqual(['t>a']);
    expect(money(rows)).toBe(50);
    expect(money(stored(rows, entries))).toBe(50);
    expect(pairs([row('a', -50, -2 * D, done), row('b', -50, 3)], entries)).toEqual(['t>a']);
    // Within the group of done rows the nearest is taken.
    expect(pairs([row('a', -50, -D, done), row('c', -50, 0, done)], entries)).toEqual(['t>c']);
  });

  describe('an entry of money back whose own row took another one', () => {
    /** Each entry in a list of its own, stored before the next is read, with what is new as `outside`. */
    const inTurn = (rows: DepositFact[], entries: TransferEntry[]) =>
      entries.reduce((all, one) => {
        const { outside } = matchTransfers('acc', all, [one]);
        const added = outside.map(({ id, deltaMinor, outOfCenterMinor, transfer }) =>
          row(`o-${id}`, deltaMinor, 0, {
            ...done,
            cause: 'outside',
            transactionId: id,
            movedMinor: outOfCenterMinor,
            netMinor: deltaMinor,
            transfer,
          }),
        );
        return [...stored(all, [one]), ...added];
      }, rows);
    const ids = (rows: DepositFact[]) => rows.map((one) => `${one.id}:${one.transactionId}`);
    const paidIn = row('in', 100, -D, { ...done, transactionId: 't0' });

    it('proves the done row that has none, so that two movements never count as three', () => {
      // Sent at 0 and 7, TikTok's times 4 minutes early, the second listed first.
      const rows = [paidIn, row('a', -5, 0, done), row('b', -5, 7, done)];
      const after = inTurn(rows, [entry('tb', -5, 3), entry('ta', -5, -4)]);
      expect(money(after)).toBe(90);
      expect(ids(after)).toEqual(['in:t0', 'a:tb', 'b:ta']);
      // Both in one list: each to its own row.
      expect(pairs(rows, [entry('tb', -5, 3), entry('ta', -5, -4)])).toEqual(['ta>a', 'tb>b']);
    });

    it('also when tax makes the amounts of two rows alike', () => {
      const rows = [paidIn, row('a', -50, 0, done), row('b', -45, 3 * H, done)];
      const taxed = (id: string, delta: number, out: number, minutes: number) =>
        entry(id, delta, minutes, { outOfCenterMinor: out });
      // TikTok takes the tax from what comes back: 45 of the 50 came, and 41 of the 45.
      const ours = inTurn(rows, [taxed('ta', -50, -45, 3 * H - 9), taxed('tb', -45, -41, 3 * H)]);
      expect(ids(ours)).toEqual(['in:t0', 'a:ta', 'b:tb']);
      expect(money(ours)).toBe(100 - 86);
      // It takes the tax besides, and the second is listed first: it looks like the first one.
      const besides = [taxed('tb', -50, -45, 3 * H), taxed('ta', -55, -50, 1)];
      const after = inTurn(rows, besides);
      expect(ids(after)).toEqual(['in:t0', 'a:tb', 'b:ta']);
      expect(money(after)).toBe(100 - 90);
    });

    it('through more than two rows', () => {
      const rows = [paidIn, row('a', -5, 0, done), row('b', -5, 7, done), row('c', -5, 14, done)];
      const after = inTurn(rows, [entry('tc', -5, 5), entry('tb', -5, -2), entry('ta', -5, -9)]);
      expect(money(after)).toBe(85);
      expect(after).toHaveLength(4);
    });

    it('but nothing that cannot be an own one: it came back besides', () => {
      const taken = row('a', -5, 0, { ...done, transactionId: 't1', movedMinor: -5, netMinor: -5 });
      const waits = row('b', -5, D, done);
      // No row that has its entry was sent by then; another amount; a row that is no money back by us.
      expect(pairs([waits], [entry('t', -5, H)])).toEqual(['t>outside']);
      expect(pairs([taken, waits], [entry('t', -5, -11)])).toEqual(['t>outside']);
      expect(pairs([taken, waits], [entry('t', -6, H)])).toEqual(['t>outside']);
      expect(pairs([taken, row('b', -80, D, done)], [entry('t', -5, H)])).toEqual(['t>outside']);
      const byHand = { ...taken, cause: 'outside' } as const;
      expect(pairs([byHand, waits], [entry('t', -5, H)])).toEqual(['t>outside']);
      // An open row does not count as returned, so nothing proves it here.
      expect(pairs([taken, row('b', -5, D)], [entry('t', -5, H)])).toEqual(['t>outside']);
      expect(pairs([taken, row('b', -5, D, silent)], [entry('t', -5, H)])).toEqual(['t>outside']);
    });

    it('never for money in: there it would hide what was put in', () => {
      const taken = row('a', 5, 0, { ...done, transactionId: 't1', movedMinor: 5, netMinor: 5 });
      expect(pairs([taken, row('b', 5, D, done)], [entry('t', 5, H)])).toEqual(['t>outside']);
    });
  });

  it.each([
    ['the done row', 0, 5, 't>a'],
    ['the open row', 5, 0, 't>b'],
  ])('money in: %s is nearer and putIn stays', (_name, doneAt, openAt, pair) => {
    const rows = [row('a', 50, doneAt, done), row('b', 50, openAt)];
    const entries = [entry('t', 50, 1)];
    expect(pairs(rows, entries)).toEqual([pair]);
    expect(money(rows)).toBe(100);
    expect(money(stored(rows, entries))).toBe(100);
  });
});

describe('the timelines', () => {
  it('1: a refused transfer back does not take the entry of the one that went', () => {
    const rows = [
      row('in', 100, 0, done),
      row('no', -80, H, refused),
      row('yes', -80, H + 5, done),
    ];
    // The entry's time is nearest to the refused row.
    const entries = [entry('t', -80, H + 1)];
    expect(pairs(rows, entries)).toEqual(['t>yes']);
    expect(money(rows, 20)).toBe(20);
    expect(money(stored(rows, entries), 20)).toBe(20);
  });

  it('2: in 50 refused, in 50 done: put in is 50', () => {
    const rows = [row('no', 50, 0, refused), row('yes', 50, 1, done)];
    const entries = [entry('t', 50, 0)];
    expect(pairs(rows, entries)).toEqual(['t>yes']);
    expect(money(stored(rows, entries))).toBe(50);
  });

  it('3: a transfer failed by silence arrives at hour 75 and is done', () => {
    const rows = [row('a', 50, 0, silent)];
    expect(money(rows)).toBe(50);
    const entries = [entry('t', 50, 75 * H)];
    expect(pairs(rows, entries)).toEqual(['t>a']);
    expect(stored(rows, entries)[0]?.state).toBe('done');
    expect(money(stored(rows, entries))).toBe(50);
  });
});

describe('doubt', () => {
  const judge = (more: Partial<Parameters<typeof judgeDoubt>[0]> = {}) =>
    judgeDoubt({
      deltaMinor: 50,
      sentAt: at(0),
      balanceBeforeMinor: 200,
      balanceSinceMinor: 200,
      completeReads: 3,
      lastCompleteAt: at(D),
      now: at(D),
      pausedSeconds: 0,
      ...more,
    });

  it('silence after three complete reads over 24 hours and no sign in the balance', () => {
    expect(judge()).toBe('silence');
    expect(judge({ balanceSinceMinor: 150 })).toBe('silence');
    expect(judge({ balanceSinceMinor: null })).toBe('silence');
  });

  it('a balance that speaks for money in goes to staff', () => {
    expect(judge({ balanceSinceMinor: 201 })).toBe('ask_staff');
  });

  it('for money back the balance must be lower by the amount', () => {
    const back = { deltaMinor: -50 };
    expect(judge({ ...back, balanceSinceMinor: 151 })).toBe('silence');
    expect(judge({ ...back, balanceSinceMinor: 150 })).toBe('ask_staff');
    expect(judge({ ...back, balanceSinceMinor: 260 })).toBe('silence');
  });

  it('two complete reads in 24 hours go to staff, before that they wait', () => {
    expect(judge({ completeReads: 2 })).toBe('ask_staff');
    expect(judge({ completeReads: 0, lastCompleteAt: null })).toBe('ask_staff');
    expect(judge({ completeReads: 2, now: at(D - 1), lastCompleteAt: at(H) })).toBe('wait');
  });

  it('three early reads prove nothing, and a balance alone does not hurry', () => {
    const early = { lastCompleteAt: at(H), now: at(3 * D) };
    expect(judge(early)).toBe('wait');
    expect(judge({ ...early, balanceSinceMinor: 300 })).toBe('wait');
    expect(judge({ lastCompleteAt: null })).toBe('wait');
  });

  it('hours in which reading was not allowed do not count', () => {
    const paused = { pausedSeconds: 48 * 3600 };
    expect(judge({ ...paused, lastCompleteAt: at(3 * D - 1), now: at(3 * D - 1) })).toBe('wait');
    expect(judge({ ...paused, lastCompleteAt: at(3 * D), now: at(3 * D) })).toBe('silence');
    expect(judge({ ...paused, completeReads: 2, now: at(3 * D - 1) })).toBe('wait');
  });
});

describe('from when the list is read', () => {
  const from = (lastCompleteAt: number | null, lastLongAt: number | null) =>
    readListFrom({
      lastCompleteAt: lastCompleteAt === null ? null : at(lastCompleteAt),
      lastLongAt: lastLongAt === null ? null : at(lastLongAt),
      now: at(0),
    });

  it('48 hours before the last complete read', () => {
    expect(from(-D, -6 * D)).toBe(at(-3 * D));
  });

  it('35 days once a week, and when an instant is missing', () => {
    expect(from(-D, -7 * D)).toBe(at(-35 * D));
    expect(from(-D, null)).toBe(at(-35 * D));
    expect(from(null, -D)).toBe(at(-35 * D));
  });

  it('skips nothing after a long gap in reading', () => {
    expect(from(-50 * D, -50 * D)).toBe(at(-52 * D));
    expect(from(-50 * D, -D)).toBe(at(-52 * D));
  });
});

describe('properties', () => {
  const amount = fc.constantFrom(50, -50, 80, -80);
  const when = fc.constantFrom(-40 * D, -D, -12, -5, 0, 5, 12, D);
  const some = fc.constantFrom('t0', 't1', 't2');
  const rowsOf = fc
    .array(
      fc.record({
        deltaMinor: amount,
        minutes: when,
        state: fc.constantFrom('ready', 'sending', 'unknown', 'done', 'failed'),
        failedHow: fc.constantFrom('answer', 'silence', 'staff'),
        transactionId: fc.option(some, { nil: null, freq: 4 }),
      }),
      { maxLength: 6 },
    )
    .map((made) =>
      made.map(({ deltaMinor, minutes, ...more }, index) =>
        row(`r${index}`, deltaMinor, minutes, {
          ...more,
          failedHow: more.state === 'failed' ? more.failedHow : null,
          // One id stands on one row only.
          transactionId:
            made.findIndex((other) => other.transactionId === more.transactionId) === index
              ? more.transactionId
              : null,
        }),
      ),
    );
  const entriesOf = fc
    .uniqueArray(
      fc.record({
        id: fc.constantFrom('t0', 't1', 't2', 't3', 't4', 't5'),
        deltaMinor: amount,
        minutes: when,
        transfer: fc.boolean(),
      }),
      { maxLength: 6, selector: (made) => made.id },
    )
    .map((made) =>
      made.map(({ id, deltaMinor, minutes, transfer }) =>
        entry(id, deltaMinor, minutes, { transfer }),
      ),
    );
  const seeded = { seed: 411242, numRuns: 500 };

  it('no row and no entry twice, and every entry is answered', async () => {
    await fc.assert(
      fc.property(rowsOf, entriesOf, (rows, entries) => {
        const { matched, outside } = matchTransfers('acc', rows, entries);
        const used = matched.map((match) => match.depositId);
        expect(new Set(used).size).toBe(used.length);
        const answered = [...matched.map((match) => match.entry.id), ...outside.map((e) => e.id)];
        expect(answered.sort()).toEqual(entries.map((e) => e.id).sort());
      }),
      seeded,
    );
  });

  it('the order of the input changes nothing', async () => {
    await fc.assert(
      fc.property(
        rowsOf,
        entriesOf,
        fc.array(fc.nat(), { minLength: 12, maxLength: 12 }),
        (rows, entries, keys) => {
          let drawn = 0;
          const shuffled = <T>(list: readonly T[]) =>
            list
              .map((item) => ({ item, key: keys[drawn++ % keys.length] ?? 0 }))
              .sort((a, b) => a.key - b.key)
              .map(({ item }) => item);
          expect(matchTransfers('acc', shuffled(rows), shuffled(entries))).toEqual(
            matchTransfers('acc', rows, entries),
          );
        },
      ),
      seeded,
    );
  });

  it('never more counts as returned than came back, whatever is listed first', async () => {
    const move = fc.record({
      size: fc.constantFrom(41, 45, 50),
      taxed: fc.boolean(),
      gap: fc.integer({ min: 1, max: 15 }),
      early: fc.integer({ min: 0, max: 10 }),
      /** `lost`, `silent`: it moved and we do not know; `never`: it did not; `hand`: somebody else moved it. */
      how: fc.constantFrom('done', 'done', 'done', 'lost', 'silent', 'never', 'hand'),
      listed: fc.integer({ min: 0, max: 8 }),
    });
    const history = fc.array(move, { minLength: 2, maxLength: 6 });
    let mended = 0;
    await fc.assert(
      fc.property(history, fc.boolean(), (made, besides) => {
        let minutes = 0;
        const all = made.map((one, index) => {
          minutes += one.gap;
          const tax = one.taxed ? (besides ? 5 : -5) : 0;
          // Asked for is the amount without tax, or, when TikTok takes the tax besides, the one with it.
          const [net, out] = besides ? [one.size + tax, one.size] : [one.size, one.size + tax];
          const listed = entry(`t${index}`, -net, minutes - one.early, { outOfCenterMinor: -out });
          return {
            ...one,
            id: `r${index}`,
            sent: minutes,
            came: Math.min(net, out),
            entry: listed,
          };
        });
        let rows = [row('in', 10_000, -D, { ...done, transactionId: 't' })];
        rows.push(
          ...all
            .filter((one) => one.how !== 'hand')
            .map((one) => {
              const state = one.how === 'done' ? done : one.how === 'silent' ? silent : {};
              return row(one.id, -one.size, one.sent, state);
            }),
        );
        for (let time = 0; time <= 8; time += 1) {
          const list = all.filter((one) => one.how !== 'never' && one.listed <= time);
          const entries = list.map((one) => one.entry);
          const { matched, outside } = matchTransfers('acc', rows, entries);
          mended += matched.filter(({ depositId, entry: { at: when } }) => {
            const sentAt = rows.find((one) => one.id === depositId)?.sentAt ?? when;
            return Date.parse(sentAt) - Date.parse(when) > 10 * 60_000;
          }).length;
          rows = [
            ...stored(rows, entries),
            ...outside.map(({ id, deltaMinor, outOfCenterMinor }) =>
              row(`o-${id}`, deltaMinor, 0, {
                ...done,
                cause: 'outside',
                transactionId: id,
                movedMinor: outOfCenterMinor,
                netMinor: deltaMinor,
              }),
            ),
          ];
          // Of what no list has yet nobody can know the tax.
          const came = all.map((one) => {
            if (list.includes(one)) return one.came;
            return one.how === 'done' ? one.size : 0;
          });
          expect(10_000 - money(rows)).toBeLessThanOrEqual(came.reduce((sum, n) => sum + n, 0));
        }
      }),
      { seed: 411_242, numRuns: 1000 },
    );
    expect(mended).toBeGreaterThan(20);
  });

  it('never less counts as put in than arrived, whatever is listed first', async () => {
    const move = fc.record({
      size: fc.constantFrom(14, 16, 18),
      tax: fc.constantFrom('none', 'top', 'inside'),
      taxMinor: fc.constantFrom(1, 2),
      gap: fc.integer({ min: 1, max: 15 }),
      early: fc.integer({ min: 0, max: 10 }),
      /** How long after it was sent the money moved, when no answer came. */
      late: fc.constantFrom(0, 0, 20, 2 * D),
      /** `lost`, `silent`: it moved and we do not know; `never`: it did not. */
      how: fc.constantFrom('done', 'done', 'done', 'lost', 'silent', 'never'),
      listed: fc.integer({ min: 0, max: 8 }),
    });
    const history = fc.array(move, { minLength: 2, maxLength: 6 });
    let unproven = 0;
    let proven = 0;
    await fc.assert(
      fc.property(history, (made) => {
        let minutes = 0;
        const all = made.map((one, index) => {
          minutes += one.gap;
          const top = one.tax === 'top' ? one.taxMinor : 0;
          const inside = one.tax === 'inside' ? one.taxMinor : 0;
          const movedAt = minutes + (one.how === 'done' ? 0 : one.late);
          const listed = entry(`t${index}`, one.size - inside, movedAt - one.early, {
            outOfCenterMinor: one.size + top,
          });
          return {
            ...one,
            id: `r${index}`,
            sent: minutes,
            arrived: one.size - inside,
            entry: listed,
          };
        });
        let rows = all.map((one) => {
          const state = one.how === 'done' ? done : one.how === 'silent' ? silent : {};
          return row(one.id, one.size, one.sent, state);
        });
        // All that moved lies there, listed or not; what never moved is still waited for and counts besides.
        const arrived = all.reduce((sum, one) => sum + (one.how === 'never' ? 0 : one.arrived), 0);
        for (let time = 0; time <= 8; time += 1) {
          const entries = all
            .filter((one) => one.how !== 'never' && one.listed <= time)
            .map((one) => one.entry);
          const { matched, outside } = matchTransfers('acc', rows, entries);
          for (const { depositId, entry: found, netMinor } of matched) {
            const asked = rows.find((one) => one.id === depositId)?.deltaMinor ?? 0;
            if (found.deltaMinor < asked) {
              if (netMinor === null) unproven += 1;
              else proven += 1;
            }
          }
          rows = [
            ...stored(rows, entries),
            ...outside.map(({ id, deltaMinor, outOfCenterMinor, at: sentAt }) =>
              row(`o-${id}`, deltaMinor, 0, {
                ...done,
                cause: 'outside',
                sentAt,
                transactionId: id,
                movedMinor: outOfCenterMinor,
                netMinor: deltaMinor,
              }),
            ),
          ];
          expect(money(rows)).toBeGreaterThanOrEqual(arrived);
        }
      }),
      { seed: 411_242, numRuns: 3000 },
    );
    // Both happen: an entry that proves tax inside its deposit, and one that may be another deposit's.
    expect(proven).toBeGreaterThan(100);
    expect(unproven).toBeGreaterThan(20);
  });

  it('a second call after the matches are stored matches nothing new', async () => {
    await fc.assert(
      fc.property(rowsOf, entriesOf, (rows, entries) => {
        // The entries without a row are stored too, as rows `outside`.
        const first = matchTransfers('acc', rows, entries);
        const added = first.outside.map((left) =>
          row(`o-${left.id}`, left.deltaMinor, 0, {
            ...done,
            cause: 'outside',
            sentAt: null,
            transactionId: left.id,
            transfer: left.transfer,
          }),
        );
        const again = [...stored(rows, entries), ...added];
        const expected = [
          ...first.matched.map((match) => `${match.entry.id}>${match.depositId}`),
          ...first.outside.map((left) => `${left.id}>o-${left.id}`),
        ].sort();
        expect(pairs(again, entries)).toEqual(expected);
      }),
      seeded,
    );
  });
});
