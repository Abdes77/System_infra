// What staff are told about the money at a TikTok account (TADMS26c): each state of a deposit against
// its schema, what is left and what may be written off along the table of contract section 7, and what
// must never come out.
import { DEPOSIT_STATES, depositAccountSchema, depositRowSchema } from '@erp/api-contract-admin';
import { describe, expect, it } from 'vitest';
import {
  type AccountMoneyFacts,
  type DepositRowFact,
  depositAccountOf,
  depositRowOf,
  errorOf,
} from '../../src/advertising/money-views.ts';
import {
  ACCOUNT,
  balanceOf,
  D,
  H,
  MARKS,
  moneyFacts,
  row,
  T1,
  T2,
  time,
  uuid,
} from './view-facts.ts';

/** The view, accepted by its schema as it is. */
const account = (facts: AccountMoneyFacts) => {
  const view = depositAccountOf(facts);
  expect(depositAccountSchema.parse(view)).toEqual(view);
  return view;
};
const one = (fact: DepositRowFact, more: Partial<AccountMoneyFacts> = {}) => {
  const view = depositRowOf(moneyFacts({ deposits: [fact], ...more }), fact);
  expect(depositRowSchema.parse(view)).toEqual(view);
  return view;
};
const open = { state: 'unknown', endedAt: null } as const;
const silent = { state: 'failed', failedHow: 'silence' } as const;

describe('depositRowOf', () => {
  it('each state of a deposit', () => {
    const states = {
      ready: one(row(100, { state: 'ready', sentAt: null, endedAt: null })),
      sending: one(row(100, { state: 'sending', endedAt: null })),
      unknown: one(row(100, open)),
      done: one(row(100)),
      failed: one(row(100, { state: 'failed', failedHow: 'answer' })),
    };
    expect(Object.keys(states)).toEqual([...DEPOSIT_STATES]);
    expect(Object.values(states).map((r) => [r.mayAct, r.whyNot, r.waitsFor])).toEqual([
      [true, null, null],
      [false, 'under_way', null],
      [false, 'in_doubt', 'staff'],
      [true, null, null],
      [true, null, null],
    ]);
    expect(states.unknown.waitsForText).toContain('Do not send the money again');
    expect(states.done).toMatchObject({ movedMinor: null, netMinor: null, ourCostMinor: null });
    expect(states.failed.failedHowText).toBe('The platform refused it.');
  });

  it('who has no right for money may do nothing', () => {
    const view = one(row(100, open), { mayMoney: false, now: time(30 * D) });
    expect(view.settle).toMatchObject({ mayAct: false, whyNot: 'no_right', mayFrom: null });
    expect(one(row(100), { mayMoney: false }).whyNot).toBe('no_right');
  });

  it('settle: from when `maySettle` allows either word', () => {
    // Sent at 4 h. `done` from 5 days on; `failed` only after a long read 10 days on.
    const before = one(row(100, open), { now: time(D), balance: null });
    expect(before.settle).toMatchObject({
      mayAct: false,
      whyNot: 'twin_open',
      mayFrom: time(4 * H + 5 * D),
    });
    const after = one(row(100, open), { now: time(4 * H + 5 * D), balance: null });
    expect(after.settle).toMatchObject({ mayAct: true, mayFrom: null });
    // Money back in doubt may be called failed at once.
    expect(one(row(-100, open), { now: time(D) }).settle.mayAct).toBe(true);
    expect(one(row(100)).settle).toMatchObject({ whyNot: 'not_open', mayFrom: null });
    // One that has not ended is not "not open any more".
    for (const state of ['ready', 'sending'] as const) {
      expect(one(row(100, { state, endedAt: null })).settle.whyNot, state).toBe('under_way');
    }
    expect(one(row(100, silent), { now: time(30 * D) }).settle.mayAct).toBe(true);
  });

  it('settle: a done deposit takes the entry of an outside row', () => {
    const own = row(100);
    const found = row(100, { id: uuid(90), cause: 'outside', sentAt: time(5 * H) });
    const balance = balanceOf({ transfersLongReadAt: time(20 * D) });
    const facts = moneyFacts({ deposits: [own, found], balance, now: time(30 * D) });
    expect(depositRowOf(facts, own).settle.mayAct).toBe(true);
    // Until TikTok's list was read late enough it waits for that; a time behind us is none to wait for.
    const settle = (now: string) =>
      depositRowOf({ ...facts, balance: balanceOf(), now }, own).settle;
    const from = time(4 * H + 10 * D);
    expect(settle(time(8 * D))).toMatchObject({ whyNot: 'twin_open', mayFrom: from });
    expect(settle(time(30 * D))).toMatchObject({ whyNot: 'twin_open', mayFrom: null });
    // Without that entry there is nothing to settle.
    expect(depositRowOf({ ...facts, deposits: [own] }, own).settle.whyNot).toBe('not_open');
  });

  it('one that failed by silence waits for staff until it is settled or found', () => {
    for (const amount of [100, -100]) {
      const view = one(row(amount, silent), { now: time(30 * D) });
      expect(view).toMatchObject({ waitsFor: 'staff', mayAct: true, whyNot: null });
      expect(view.waitsForText).toContain('then settle this deposit');
      expect(view.settle.mayAct).toBe(true);
    }
    const ends: Partial<DepositRowFact>[] = [
      { state: 'failed', failedHow: 'staff' },
      { state: 'done', transactionId: '778899' },
      // An entry stands in it: `settle` refuses it too.
      { ...silent, transactionId: '778899' },
    ];
    for (const end of ends) {
      const view = one(row(100, end), { now: time(30 * D) });
      expect([view.waitsFor, view.waitsForText, view.settle.whyNot]).toEqual([
        null,
        null,
        'not_open',
      ]);
    }
  });

  it('an unclear entry waits for staff', () => {
    const view = one(row(-60, { cause: 'outside', transfer: false, sentAt: time(H) }));
    expect(view).toMatchObject({ waitsFor: 'staff', isTransfer: false });
    expect(view.waitsForText).toContain('does not say that this is a transfer');
    expect(view.settle.mayAct).toBe(true);
  });

  it('a row given to another shows the id and says where it went', () => {
    const view = one(row(100, { cause: 'outside', state: 'failed', failedHow: 'staff' }));
    expect(view.failedHowText).toBe('Our staff looked and found that it did not take place.');
    const given = one(
      row(100, {
        cause: 'outside',
        state: 'failed',
        failedHow: 'staff',
        transactionId: 'given:778899',
      }),
    );
    expect(given.transactionId).toBe('778899');
    expect(given.failedHowText).toBe('Its transfer is counted at another deposit.');
  });

  it('our cost: tax that an entry proved, a loss, and its reversal', () => {
    const costs = [
      row(100_00, { movedMinor: 119_00, netMinor: 100_00 }),
      row(-100_00, { movedMinor: -100_00, netMinor: -90_91 }),
      row(-9_00, { cause: 'loss', sentAt: null }),
      row(4_00, { cause: 'loss', sentAt: null }),
      row(50_00, { movedMinor: 59_00, netMinor: 50_00, state: 'failed', failedHow: 'staff' }),
    ].map((fact) => one(fact).ourCostMinor);
    expect(costs).toEqual([19_00, 9_09, 9_00, -4_00, null]);
  });

  it('the class and code of an error, never its words', () => {
    expect(errorOf({ class: 'policy', code: 'X1', message: MARKS })).toEqual({
      class: 'policy',
      classText: "The platform's advertising rules forbid it.",
      code: 'X1',
    });
    expect(errorOf({ class: MARKS, code: MARKS })).toMatchObject({ class: 'unknown', code: null });
    expect([errorOf(null), errorOf(MARKS), errorOf([1])]).toEqual([null, null, null]);
  });
});

// The table of contract section 7, hundredths here. R is the reading of day 3; the list was read 6 days
// after it and now is 8 days after it.
const R = 3 * D;
const at = (balanceMinor: number) => ({
  day: time(R).slice(0, 10),
  askedAt: time(R),
  balanceMinor,
});
const loss = (deltaMinor: number) => row(deltaMinor, { cause: 'loss', sentAt: null });
const TABLE: [string, DepositRowFact[], number | null, number, number | null, number][] = [
  // name, rows, spent, balance read, write-off shown, left at most
  ['A tax out of the balance', [row(100_00)], 90_00, 1_00, 9_00, 1_00],
  ['B figures a day late', [row(400_00)], 120_00, 280_00, 0, 280_00],
  ['C money in silence', [row(100_00), row(50_00, silent)], 90_00, 10_00, 0, 60_00],
  ['D written off before', [row(100_00), loss(-9_00)], 90_00, 1_00, 0, 1_00],
  ['E money back in doubt', [row(100_00), row(-30_00, open)], 60_00, 10_00, 0, 10_00],
  [
    'F an unclear entry below 0',
    [row(100_00), row(-60_00, { cause: 'outside', transfer: false })],
    40_00,
    0,
    0,
    0,
  ],
  ['G tax on top', [row(100_00, { movedMinor: 119_00, netMinor: 100_00 })], 40_00, 60_00, 0, 60_00],
  ['H tax inside', [row(100_00, { movedMinor: 100_00, netMinor: 90_91 })], 40_00, 50_91, 0, 50_91],
];

describe('depositAccountOf', () => {
  it.each(TABLE)(
    'left is at most, write-off shown: %s',
    (_name, rows, spent, balance, off, left) => {
      const view = account(
        moneyFacts({
          deposits: rows,
          spentMinor: spent,
          spentThrough: '2027-03-03',
          writeOffSpent: spent === null ? null : { day: at(0).day, minor: spent },
          balance: balanceOf({
            balanceMinor: balance,
            balanceReadAt: time(R + D),
            readings: [at(balance)],
            transfersLongReadAt: time(R + 6 * D),
          }),
          now: time(R + 8 * D),
        }),
      );
      expect(view.writeOffMinor).toBe(off);
      expect(view.writeOffDay).toBe(at(0).day);
      expect(view.writeOff).toMatchObject(
        off === 0 ? { mayAct: false, whyNot: 'nothing_there' } : { mayAct: true, whyNot: null },
      );
      expect(view.leftAtMostMinor).toBe(left);
    },
  );

  it('closed and not readable for a week: the whole gap is shown', () => {
    const view = account(
      moneyFacts({
        state: 'closed',
        deposits: [row(100_00)],
        spentMinor: 55_00,
        writeOffSpent: { day: at(0).day, minor: 55_00 },
        balance: balanceOf({
          closedAt: time(R),
          unreadableSince: time(R),
          transfersLongReadAt: time(R + 6 * D),
        }),
        now: time(R + 8 * D),
      }),
    );
    expect(view).toMatchObject({ writeOffMinor: 45_00, mayAct: false, whyNot: 'closed' });
    expect(view.back.mayAct).toBe(true);
  });

  const young = balanceOf({ readings: [at(10)], transfersLongReadAt: time(R + 6 * D) });
  const base = { deposits: [row(100_00)], balance: young, spentMinor: 90_00 };

  it('no reading that is a week old: from when', () => {
    const view = account(moneyFacts({ ...base, now: time(R + 6 * D) }));
    expect(view).toMatchObject({ writeOffMinor: null, writeOffDay: null });
    expect(view.writeOff).toMatchObject({ whyNot: 'too_early', mayFrom: time(R + 7 * D) });
  });

  it('of several young readings the oldest says from when', () => {
    const later = { day: '2027-03-05', askedAt: time(R + D), balanceMinor: 10 };
    const balance = balanceOf({ readings: [later, at(10)] });
    const view = account(moneyFacts({ ...base, balance, now: time(R + 6 * D) }));
    expect(view.writeOff.mayFrom).toBe(time(R + 7 * D));
  });

  it('a day is promised only for a reading that can prove a gap then', () => {
    // The deposit was sent before the reading of day 3 and ended after it: that one never will.
    const late = row(50_00, { sentAt: time(R - H), endedAt: time(R + H) }, 2);
    const after = { day: '2027-03-06', askedAt: time(R + 2 * D), balanceMinor: 10 };
    const facts = { ...base, deposits: [row(100_00), late], now: time(R + 3 * D) };
    const of = (readings: (typeof after)[]) =>
      account(moneyFacts({ ...facts, balance: balanceOf({ readings }) })).writeOff;
    expect(of([at(10), after])).toMatchObject({ whyNot: 'too_early', mayFrom: time(R + 9 * D) });
    expect(of([at(10)])).toMatchObject({ whyNot: 'too_early', mayFrom: null });
  });

  it('an account that nobody can read: from a week after that day', () => {
    const closed = { closedAt: time(R), unreadableSince: time(R + H) };
    const suspended = { suspendedSince: { day: at(0).day, at: time(R + H) } };
    for (const blind of [closed, suspended]) {
      const facts = { ...base, balance: balanceOf(blind), now: time(R + 2 * D) };
      expect(account(moneyFacts(facts)).writeOff).toMatchObject({
        whyNot: 'too_early',
        mayFrom: time(R + H + 7 * D),
      });
    }
    // An open account that only fails to answer is not taken as empty.
    const fails = balanceOf({ unreadableSince: time(R + H) });
    const view = account(moneyFacts({ ...base, balance: fails, now: time(R + 2 * D) }));
    expect(view.writeOff).toMatchObject({ whyNot: 'not_known', mayFrom: null });
  });

  it('nothing to bring back only where nothing lies there for certain', () => {
    const none = { balanceMinor: 0, balanceReadAt: time(2 * D) };
    const back = (deposits: DepositRowFact[], more: Partial<AccountMoneyFacts> = {}) =>
      account(moneyFacts({ deposits, balance: balanceOf(none), ...more })).back.whyNot;
    expect(back([row(100_00)])).toBe('nothing_there');
    // Also after a later pause, and while the spending is not known.
    expect(back([row(100_00)], { lastPauseAt: time(3 * D) })).toBe('nothing_there');
    expect(back([row(100_00)], { spentMinor: null })).toBe('nothing_there');
    // Money that arrived after the balance was read, or that may still arrive.
    expect(back([row(100_00), row(50_00, { endedAt: time(3 * D) }, 2)])).toBeNull();
    expect(back([row(100_00), row(50_00, silent, 2)])).toBeNull();
    // As much went back before, which says nothing of what came since.
    const since = [row(-50_00, {}, 3), row(50_00, { endedAt: time(3 * D) }, 2)];
    expect(back(since)).toBeNull();
  });

  it('a balance that was read before the last deposit ended proves nothing', () => {
    const view = account(
      moneyFacts({
        deposits: [row(100_00), row(50_00, { endedAt: time(3 * D) }, 2)],
        balance: balanceOf({ balanceMinor: 1_00, balanceReadAt: time(2 * D) }),
      }),
    );
    expect(view.leftAtMostMinor).toBe(150_00);
  });

  it('a balance that was read before the last pause is not what is left', () => {
    const balance = balanceOf({ balanceMinor: 1_00, balanceReadAt: time(2 * D) });
    const left = (lastPauseAt: string | null) =>
      account(moneyFacts({ balance, spentMinor: 30_00, lastPauseAt })).leftAtMostMinor;
    expect([left(time(D)), left(time(3 * D)), left(null)]).toEqual([1_00, 70_00, 1_00]);
  });

  it('at an account that has ended, money only comes back', () => {
    for (const state of ['left', 'closed'] as const) {
      const view = account(moneyFacts({ state }));
      expect([view.whyNot, view.back.whyNot], state).toEqual(['closed', null]);
    }
    expect(account(moneyFacts({ state: 'leaving' })).mayAct).toBe(true);
  });

  it('while the gate of managed spending is shut no money goes in, and it still comes back', () => {
    const shut = { spendingRefused: 'no_invoice_comparison' } as const;
    const view = account(moneyFacts(shut));
    expect(view).toMatchObject({ mayAct: false, whyNot: 'no_invoice_comparison' });
    expect(view.whyNotText).toContain('No money may go into managed accounts');
    expect([view.back.whyNot, account(moneyFacts({})).mayAct]).toEqual([null, true]);
    // What holds this account alone is said first: it is still so when the gate opens.
    const why = (more: Partial<AccountMoneyFacts>) =>
      account(moneyFacts({ ...shut, ...more })).whyNot;
    expect(why({ deposits: [row(100, open)] })).toBe('in_doubt');
    expect(why({ deposits: [row(100, { state: 'sending' })] })).toBe('under_way');
    expect(why({ state: 'left' })).toBe('closed');
    expect(why({ mayMoney: false })).toBe('no_invoice_comparison');
  });

  it('why there is none yet', () => {
    const why = (more: Partial<AccountMoneyFacts>) => {
      const view = account(moneyFacts({ ...base, now: time(R + 8 * D), ...more }));
      expect(view.writeOffMinor).toBeNull();
      return [view.writeOff.whyNot, view.writeOff.mayFrom];
    };
    // No reading at all, the spending of its day unknown, of another day, all spending unknown.
    expect(why({ balance: null })).toEqual(['not_known', null]);
    expect(why({ writeOffSpent: null })).toEqual(['not_known', null]);
    expect(why({ writeOffSpent: { day: '2027-03-09', minor: 1 } })).toEqual(['not_known', null]);
    const spent = { day: at(0).day, minor: 90_00 };
    expect(why({ writeOffSpent: spent, spentMinor: null })).toEqual(['not_known', null]);
    expect(why({ writeOffSpent: spent, timeZone: null })).toEqual(['not_known', null]);
  });

  it('a null figure never becomes 0', () => {
    const view = account(
      moneyFacts({ deposits: [row(100_00)], balance: null, spentMinor: null, spentThrough: null }),
    );
    for (const name of [
      'putInMinor',
      'spentMinor',
      'spentThrough',
      'balanceMinor',
      'readAt',
      'leftAtMostMinor',
      'minInMinor',
      'maxBackMinor',
      'backAskedMinor',
      'writeOffMinor',
    ] as const) {
      expect(view[name], name).toBeNull();
    }
    // Nothing was proven, which is what the word says.
    expect(view.ourCostMinor).toBe(0);
    const nothing = account(moneyFacts({ currency: null, deposits: [], balance: null }));
    expect(nothing).toMatchObject({ putInMinor: null, ourCostMinor: null, currencyDigits: null });
  });

  it('every figure where all is known', () => {
    const view = account(
      moneyFacts({
        deposits: [row(100_00, { movedMinor: 119_00, netMinor: 100_00 }), row(-10_00, {}, 2)],
        spentMinor: 30_00,
        spentThrough: '2027-03-04',
        balance: balanceOf({
          balanceMinor: 60_00,
          balanceReadAt: time(2 * D),
          minInMinor: 20_00,
          maxBackMinor: 55_00,
          backAskedAt: time(2 * D),
          backAskedMinor: 5_00,
        }),
      }),
    );
    expect(view).toMatchObject({
      tenantName: 'Bakery GmbH',
      platformName: 'TikTok',
      currency: 'EUR',
      currencyDigits: 2,
      putInMinor: 90_00,
      spentMinor: 30_00,
      spentThrough: '2027-03-04',
      balanceMinor: 60_00,
      readAt: time(2 * D),
      ourCostMinor: 19_00,
      minInMinor: 20_00,
      maxBackMinor: 55_00,
      backAskedMinor: 5_00,
      mayAct: true,
    });
    expect(view.rows).toHaveLength(2);
  });

  it('the rows are the newest first; doubt and no account hold the next movement', () => {
    const rows = [row(100, {}, 1), row(200, open, 2), row(300, { state: 'sending' }, 3)];
    const view = account(moneyFacts({ deposits: rows }));
    expect(view.rows.map((r) => r.deltaMinor)).toEqual([300, 200, 100]);
    expect(view).toMatchObject({ mayAct: false, whyNot: 'in_doubt' });
    // Money back may be asked for while a deposit is open: the ask is kept.
    expect(view.back.mayAct).toBe(true);
    expect(account(moneyFacts({ deposits: [row(1, { state: 'sending' })] })).whyNot).toBe(
      'under_way',
    );
    expect(account(moneyFacts({ externalId: null, deposits: [] })).whyNot).toBe('no_account');
    const empty = account(
      moneyFacts({
        deposits: [],
        balance: balanceOf({ balanceMinor: 0, balanceReadAt: time(D) }),
      }),
    );
    expect(empty.back.whyNot).toBe('nothing_there');
    expect(account(moneyFacts({ mayMoney: false })).back.whyNot).toBe('no_right');
  });

  it('throws for a row of another customer or account, without a value of it', () => {
    const foreign = { tenantId: T2 };
    const places: Partial<AccountMoneyFacts>[] = [
      { deposits: [row(100), row(7_654_321, { ...foreign, note: MARKS }, 2)] },
      { deposits: [row(100, { accountId: uuid(77) })] },
      { balance: balanceOf({ ...foreign, balanceMinor: 7_654_321, balanceReadAt: time(D) }) },
      { balance: balanceOf({ accountId: uuid(77) }) },
      { stops: [{ ...foreign, cause: MARKS, since: time(0), endsWhen: null }] },
    ];
    for (const place of places) {
      for (const view of [depositAccountOf, (f: AccountMoneyFacts) => depositRowOf(f, row(5))]) {
        expect(() => view(moneyFacts(place))).toThrow(/another (customer|account)/);
        expect(() => view(moneyFacts(place))).not.toThrow(/ZZ|7654321/);
      }
    }
    expect(() => depositRowOf(moneyFacts({}), row(5, foreign))).toThrow(/another customer/);
    // An amount in dollars is never shown, nor added up, as one in euros; nor where none is known.
    const dollars = row(5, { currency: 'USD' });
    expect(() => depositRowOf(moneyFacts({}), dollars)).toThrow(/another currency/);
    expect(() => depositAccountOf(moneyFacts({ deposits: [dollars] }))).toThrow(/another currency/);
    expect(() => depositAccountOf(moneyFacts({ currency: null }))).toThrow(/another currency/);
    expect(T1).not.toBe(T2);
    expect(ACCOUNT).not.toBe(uuid(77));
  });
});
