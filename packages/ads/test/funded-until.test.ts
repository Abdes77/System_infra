// @vitest-environment node
// `fundedUntil` (Q41.125): the need on its day, worked out with `test/reference/spend.ts`, is covered and on no
// later one, and the guard finds no `funds` for the end day moved there.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fundedUntil } from '../src/budget.ts';
import { addDays, dayStart, localDayAt } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import {
  afterChange,
  endDayChange,
  moneyAgainst,
  type StateInput,
  smallState,
} from './budget-inputs.ts';
import { broken, changeOf, createOf, deepFreeze, guardInput } from './guard-inputs.ts';
import { referenceItemAfter, referenceWorstCase } from './reference/spend.ts';
import { rowsOf } from './spend-items.ts';

const todayIn = ({ now }: StateInput, { timeZone }: GuardAccount): string =>
  localDayAt(Date.parse(now), timeZone);
const managedOf = ({ accounts }: StateInput): GuardAccount[] =>
  accounts.filter(({ origin }) => origin === 'managed');
const earliest = (input: StateInput): string =>
  managedOf(input)
    .map((account) => todayIn(input, account))
    .sort()[0] as string;

// ---------- the need, a second time ----------

/** What was read since `from` on days that are settled. */
function settled({ figuresReadAt, platform, from, timeZone, spend }: GuardAccount): number {
  if (figuresReadAt === null) return 0;
  const to = Date.parse(figuresReadAt) - CAPABILITIES[platform].spend.settleHours * 3_600_000;
  return spend
    .filter(({ day }) => day >= from && dayStart(addDays(day, 1), timeZone) <= to)
    .reduce((sum, { minor }) => sum + minor, 0);
}

/** The state with every campaign that runs ending on `day`; only for states without a start in flight. */
function endingOn(input: StateInput, day: string): StateInput {
  const accounts = managedOf(input).map((account) => {
    const { platform, timeZone } = account;
    const today = todayIn(input, account);
    const at = { sentAt: input.now, confirmedAt: input.now, platform, timeZone };
    const items = account.items.map((item): GuardItem => {
      const flying = input.inFlight.flatMap(({ accountId, action }) =>
        accountId === account.id && action.kind === 'set_end_day' && action.objectId === item.id
          ? [action.toDay]
          : [],
      );
      const isPast = item.endDay !== null && [item.endDay, ...flying].every((end) => end < today);
      if (item.status !== 'active' || isPast || item.endDay === day) return item;
      if (platform !== 'google') return { ...item, endDay: day };
      const move = { kind: 'set_end_day', objectId: item.id, fromDay: null, toDay: day } as const;
      return referenceItemAfter(item, move, at);
    });
    return { ...account, items };
  });
  return { ...input, accounts };
}

function needOn(input: StateInput, day: string): number {
  const costs = referenceWorstCase(endingOn(input, day));
  return managedOf(input).reduce((sum, account) => {
    const open = costs[account.id]?.untilEndMinor as number;
    return sum + account.spentBeforeMinor + settled(account) + open;
  }, 0);
}

const isStart = ({ action }: StateInput['inFlight'][number]): boolean =>
  action.kind === 'set_status';
const states = fc
  .oneof(smallState(), smallState(true))
  .filter((input) => managedOf(input).length > 0);

describe('fundedUntil', () => {
  it.each([1, 2, 3])('is the last day whose need is covered (%i)', async (seed) => {
    let between = 0;
    await fc.assert(
      fc.property(states, (made) => {
        const input = { ...made, inFlight: made.inFlight.filter((change) => !isStart(change)) };
        const first = earliest(input);
        const all = Array.from({ length: 36 }, (_, n) => addDays(first, n));
        const received = input.funds?.receivedMinor as number;
        const covered = all.filter((day) => needOn(input, day) <= received);
        expect(fundedUntil(input)).toBe(covered.at(-1) ?? null);
        if (covered.length > 0 && covered.length < 36) between += 1;
      }),
      { numRuns: 80, seed },
    );
    expect(between).toBeGreaterThan(15);
  });

  it.each([1, 2, 3])('is a day the guard finds no `funds` for (%i)', async (seed) => {
    let asked = 0;
    await fc.assert(
      fc.property(states, (made) => {
        // one campaign, of the first managed account; others would keep an end day of their own
        const [account] = managedOf(made) as [GuardAccount];
        const items = account.items.filter(({ id }) => id === 'c');
        const spend = account.spend.filter(({ itemId }) => itemId === 'c');
        const inFlight = made.inFlight
          .filter(({ action }) => action.kind !== 'create_campaign')
          .map((change) => ({ ...change, accountId: account.id }));
        const input = { ...made, accounts: [{ ...account, items, spend }], inFlight };
        const until = fundedUntil(input);
        // the end day it has: nothing to send, and at Google a move to the same day would cost more
        if (until === items[0]?.endDay) return;
        // while it can cost more as it is, the guard refuses every move that raises
        const need = referenceWorstCase(input)[account.id]?.untilEndMinor ?? Infinity;
        const received = made.funds?.receivedMinor as number;
        if (until === null || need + settled(account) > received) return;
        asked += 1;
        expect(moneyAgainst(input, endDayChange(input, account.id, until))).not.toContain('funds');
      }),
      { numRuns: 150, seed },
    );
    expect(asked).toBeGreaterThan(40);
  });
});

// ---------- by hand ----------

const NOW = '2027-01-16T12:00:00Z';
/** A campaign of 1,000 a day that starts today; nothing was spent. */
function stateOf(
  receivedMinor: number,
  changed: Partial<GuardAccount> = {},
  item: Partial<GuardItem> = {},
): StateInput {
  const campaign: GuardItem = {
    id: 'c',
    ours: true,
    status: 'active',
    dailyMinor: 1000,
    lifetimeLeftMinor: null,
    endDay: '2027-01-20',
    days: [{ day: '2027-01-16', maxMinor: 1000 }],
    since: null,
    edits: [],
    ...item,
  };
  const account: GuardAccount = {
    id: 'a',
    platform: 'amazon',
    origin: 'managed',
    currency: 'EUR',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor: 1_000_000,
    figuresReadAt: NOW,
    from: '2027-01-01',
    spend: [],
    spentBeforeMinor: 0,
    items: [campaign],
    ...changed,
  };
  return {
    now: NOW,
    stopped: false,
    total: { limitMinor: 1_000_000, currency: 'EUR', rates: {} },
    funds: { receivedMinor, currency: 'EUR' },
    accounts: [account],
    inFlight: [],
  };
}
const running = (changed: Partial<GuardAccount>): GuardAccount =>
  stateOf(0, changed).accounts[0] as GuardAccount;

describe('fundedUntil by hand', () => {
  it('counts a day at the most it can cost', () => {
    // 2 budgets a day from the 16th on
    expect(fundedUntil(stateOf(10_000))).toBe('2027-01-20');
    expect(fundedUntil(stateOf(9999))).toBe('2027-01-19');
    expect(fundedUntil(stateOf(2000))).toBe('2027-01-16');
    // what was spent before counts too
    expect(fundedUntil(stateOf(10_000, { spentBeforeMinor: 5000 }))).toBe('2027-01-17');
    // at most 31 budgets in January: the 31st and all after it up to 28 in February
    expect(fundedUntil(stateOf(31_000))).toBe('2027-01-31');
    expect(fundedUntil(stateOf(33_000))).toBe('2027-02-01');
    expect(fundedUntil(stateOf(10_000_000))).toBe('2027-02-20');
  });

  it('at Google counts what moving the end day costs', () => {
    const days = rowsOf('2027-01-01', '2027-01-16', 1000);
    const spend = rowsOf('2027-01-01', '2027-01-14', 2000).map(({ day, maxMinor }) => ({
      itemId: 'c',
      day,
      minor: maxMinor,
    }));
    const google = (receivedMinor: number) =>
      fundedUntil(stateOf(receivedMinor, { platform: 'google', spend }, { days }));
    // 28,000 read. As it is only 2,400 can follow in January, up to the 20th that it has. A move brings 2,000 for
    // the 15th and 2 budgets a day again
    expect(google(30_400)).toBe('2027-01-20');
    expect(google(37_999)).toBe('2027-01-20');
    expect(google(40_000)).toBe('2027-01-20');
    expect(google(41_999)).toBe('2027-01-20');
    expect(google(42_000)).toBe('2027-01-21');
    expect(google(30_399)).toBeNull();
  });

  it('takes the earliest today of several accounts, and what all of them need', () => {
    const east = running({ id: 'e', timeZone: 'Pacific/Kiritimati' }); // the 17th
    const west = running({ id: 'w', timeZone: 'Pacific/Pago_Pago' }); // the 16th
    const night = { ...stateOf(0), now: '2027-01-16T11:30:00Z' };
    const input = (receivedMinor: number, accounts = [east, west]): StateInput => ({
      ...night,
      accounts: accounts.map((one) => ({ ...one, figuresReadAt: night.now })),
      funds: { receivedMinor, currency: 'EUR' },
    });
    // Pago Pago shows the 16th at 00:30, Kiritimati the 17th at 01:30: its 16th is over, and can cost 2,000
    expect(fundedUntil(input(1e9))).toBe('2027-02-20');
    expect(fundedUntil(input(1e9, [east]))).toBe('2027-02-21');
    expect(fundedUntil(input(4000))).toBe('2027-01-16');
    expect(fundedUntil(input(3999))).toBeNull();
    expect(fundedUntil(input(8000))).toBe('2027-01-17');
    // a connected account is not paid from the funds and has no part in it
    const theirs = { ...west, origin: 'connected' as const };
    expect(fundedUntil(input(4000, [east, theirs]))).toBe('2027-01-17');
  });

  it('is a day for several campaigns when the moves to an earlier day go first', () => {
    for (const platform of ['amazon', 'google'] as const) {
      const [early] = running({}).items.map((item) => ({ ...item, endDay: '2027-01-17' })) as [
        GuardItem,
      ];
      const items = [early, { ...early, id: 'd', endDay: '2027-01-27' }];
      const input = stateOf(28_000, { platform, items });
      // 2 campaigns, 2 budgets a day, 7 days; as they are it is 2 and 12 days, also 28,000
      expect(fundedUntil(input)).toBe('2027-01-22');
      const later = endDayChange(input, 'a', '2027-01-22', 'c');
      const nearer = endDayChange(input, 'a', '2027-01-22', 'd');
      expect(moneyAgainst(input, later)).toStrictEqual(['funds']);
      expect(moneyAgainst(input, nearer)).toStrictEqual([]);
      expect(moneyAgainst(afterChange(input, nearer), later)).toStrictEqual([]);
    }
  });

  it('counts a campaign without an end day, one in flight, and none that is over or paused', () => {
    expect(fundedUntil(stateOf(10_000, {}, { endDay: null }))).toBe('2027-01-20');
    const over = { endDay: '2027-01-15', days: [] };
    expect(fundedUntil(stateOf(0, {}, over))).toBe('2027-02-20');
    expect(fundedUntil(stateOf(0, {}, { status: 'paused', days: [] }))).toBe('2027-02-20');
    // nothing runs, but more was spent than received
    expect(fundedUntil(stateOf(4999, { spentBeforeMinor: 5000 }, over))).toBeNull();

    const empty = stateOf(10_000, { items: [] });
    const start = { kind: 'set_status', objectId: null, planKey: 'c1', status: 'active' } as const;
    const made = changeOf('a', createOf('c1', 1000, '2027-02-05', 'amazon'));
    expect(fundedUntil({ ...empty, inFlight: [made] })).toBe('2027-02-20');
    expect(fundedUntil({ ...empty, inFlight: [made, changeOf('a', start)] })).toBe('2027-01-20');
  });

  it('agrees with the guard on a campaign at Google whose start or making is in flight', () => {
    const start = { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' } as const;
    const made = createOf('c1', 1000, '2027-01-20');
    const byKey = { ...start, objectId: null, planKey: 'c1' };
    const listed = (receivedMinor: number) => ({
      ...stateOf(receivedMinor, { platform: 'google' }, { status: 'paused', days: [] }),
      inFlight: [changeOf('a', start)],
    });
    const unlisted = (receivedMinor: number) => ({
      ...stateOf(receivedMinor, { platform: 'google', items: [] }),
      inFlight: [changeOf('a', made), changeOf('a', byKey)],
    });
    for (let received = 12_000; received < 70_000; received += 1700) {
      for (const [input, id] of [
        [listed(received), 'c'],
        [unlisted(received), 'a/c1'],
      ] as const) {
        const until = fundedUntil(input) as string;
        expect(until >= '2027-01-20').toBe(true);
        expect(moneyAgainst(input, endDayChange(input, 'a', until, id))).toStrictEqual([]);
        if (until === '2027-02-20') continue;
        const next = endDayChange(input, 'a', addDays(until, 1), id);
        expect(moneyAgainst(input, next)).toStrictEqual(['funds']);
      }
    }
  });

  it('is null in each case of Q41.125', () => {
    const covered = stateOf(1e9);
    const { accounts } = covered;
    const nulls: [string, StateInput][] = [
      ['not even today', stateOf(1999)],
      ['no funds', { ...covered, funds: null }],
      ['no managed account', stateOf(1e9, { origin: 'connected' })],
      ['no account', { ...covered, accounts: [] }],
      ['a budget is not known', stateOf(1e9, {}, { dailyMinor: null })],
      ['another currency', { ...covered, funds: { receivedMinor: 1e9, currency: 'USD' } }],
      ['data that are none', stateOf(1e9, { timeZone: 'nowhere' })],
      ['two accounts with one id', { ...covered, accounts: [...accounts, ...accounts] }],
      ['no instant', { ...covered, now: 'never' }],
      ['funds that are no amount', stateOf(Number.NaN)],
      ['funds below 0', stateOf(-1, {}, { status: 'paused', days: [] })],
    ];
    for (const [why, input] of nulls) {
      expect([why, fundedUntil(input)]).toStrictEqual([why, null]);
    }
  });

  it('never throws, changes nothing and is at most 35 days ahead', async () => {
    const picks = fc.record({ pick: fc.nat(), which: fc.nat({ max: 8 }) });
    await fc.assert(
      fc.property(guardInput(), picks, fc.boolean(), (made, { pick, which }, isSound) => {
        const input: GuardInput = deepFreeze(isSound ? made : broken(made, pick, which));
        const until = fundedUntil(input);
        if (until === null) return;
        const first = earliest(input);
        expect(until >= first && until <= addDays(first, 35)).toBe(true);
      }),
      { numRuns: 200, seed: 9 },
    );
  });
});
