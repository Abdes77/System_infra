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
    const { id, outOfCenterMinor } = match.entry;
    return {
      ...old,
      state: 'done',
      failedHow: null,
      transactionId: id,
      movedMinor: outOfCenterMinor,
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
