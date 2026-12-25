// @vitest-environment node
// `guardChanges` (Q41.116 to Q41.121): every fixed case, whole verdicts compared, and what the fixed
// cases leave out, each worked out by hand. And of every input: it gives the same bytes, whatever the order of
// the lists whose order says nothing, and is left alone (Q41.121).
// Two allowed changes never pass a limit together (Q41.119): whichever of the allowed changes of a list
// work and whichever do not, every account is within its limit, and all of them within the total and the
// funds. What an account then costs is asked of `funds.ts`, not of the guard, and what all of them cost in a
// calendar month of `reference/total.ts`.
// And broken data (Q41.116): `guardChanges` never throws, answers the same bytes in any order, holds no pause back
// and lets no start pass.
// Then the watchdog (Q41.123): the fixed cases, and what holds of every input: the order says nothing, an account
// without anything of ours running is never paused, and more known spending never makes a verdict milder.
// Broken data (Q41.116): it never throws, pauses the account that cannot be read, and takes a limit that is none
// as passed.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dayStart, daysBetween } from '../src/calendar.ts';
import type { Change, ChangeAction } from '../src/change.ts';
import { accountCosts, fundsNeeded, worstCase } from '../src/funds.ts';
import {
  count,
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  type GuardVerdict,
  guardChanges,
  type Ledger,
  openLedger,
  tooOld,
  type Weighed,
  weigh,
} from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AccountCost } from '../src/spend.ts';
import { type WatchVerdict, watchSpend } from '../src/watch.ts';
import { broken, changeOf, createOf, deepFreeze, guardInput, shuffled } from './guard-inputs.ts';
import { judgedCosts, type ReferenceTotals, referenceTotals, totalsOf } from './reference/total.ts';
import { runGuardChanges, runWatchSpend, watchCases } from './run/guard.ts';
import { expectEqual, expectSame } from './same.ts';
import { runsOurs, sum, todayOf, watchInput } from './watch-inputs.ts';

runGuardChanges(guardChanges);

const item = (changed: Partial<GuardItem> = {}): GuardItem => ({
  id: 'c',
  ours: true,
  status: 'paused',
  dailyMinor: 1000,
  lifetimeLeftMinor: null,
  endDay: '2027-02-10',
  days: [],
  since: null,
  edits: [],
  ...changed,
});

const account = (changed: Partial<GuardAccount> = {}): GuardAccount => ({
  id: 'acc',
  platform: 'google',
  origin: 'connected',
  currency: 'USD',
  timeZone: 'UTC',
  mode: 'automatic',
  stopped: false,
  limitMinor: 10_000_000,
  figuresReadAt: '2027-01-16T12:00:00Z',
  from: '2027-01-01',
  spend: [],
  spentBeforeMinor: 0,
  items: [item()],
  ...changed,
});

const inputOf = (actions: ChangeAction[], changed: Partial<GuardInput> = {}): GuardInput => ({
  now: '2027-01-16T12:00:00Z',
  stopped: false,
  total: { limitMinor: 10_000_000, currency: 'USD', rates: {} },
  funds: { receivedMinor: 10_000_000, currency: 'USD' },
  accounts: [account()],
  inFlight: [],
  changes: actions.map((action) => changeOf('acc', action)),
  approved: [],
  ...changed,
});

const status = (
  to: 'active' | 'paused' | 'removed',
  objectId: string | null = 'c',
  planKey: string | null = null,
): ChangeAction => ({ kind: 'set_status', objectId, planKey, status: to });
const budget = (toMinor: number): ChangeAction => ({
  kind: 'set_budget',
  objectId: 'c',
  fromMinor: 1000,
  toMinor,
});
const endDay = (toDay: string): ChangeAction => ({
  kind: 'set_end_day',
  objectId: 'c',
  fromDay: '2027-02-10',
  toDay,
});
const answers = (input: GuardInput) =>
  guardChanges(input).map(({ verdict, reasons }) => [verdict, ...reasons].join(' '));

describe('the end of the calendar', () => {
  it('a budget sent again to an item changed in the last week there is gets an answer', () => {
    const since = { day: '9999-12-31', previousMaxMinor: 5 };
    const accounts = (platform: 'meta' | 'google') => [
      account({ platform, items: [item({ status: 'active', since })] }),
    ];
    for (const platform of ['meta', 'google'] as const) {
      expect(answers(inputOf([budget(1000)], { accounts: accounts(platform) }))).toEqual([
        'allowed',
      ]);
    }
  });
});

describe('an amount or a list that cannot be read', () => {
  const PASSES_A_PAUSE_ONLY = ['refused unknown_budget', 'allowed'];
  const both = [status('active'), status('paused')];

  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('a limit of %d', (minor) => {
    const total = { limitMinor: minor, currency: 'USD', rates: {} };
    expect(answers(inputOf(both, { total }))).toEqual(PASSES_A_PAUSE_ONLY);
    const funds = { receivedMinor: minor, currency: 'USD' };
    expect(answers(inputOf(both, { funds }))).toEqual(PASSES_A_PAUSE_ONLY);
  });

  it.each([[null], [undefined], [{}], ['c'], [[null]], [['key', 5]]])('approvals %j', (list) => {
    const approved = list as unknown as string[];
    expect(answers(inputOf(both, { approved }))).toEqual(PASSES_A_PAUSE_ONLY);
  });

  it('figures without the id of their item count as those of an item that is gone', () => {
    const spend = [{ itemId: 'gone', day: '2027-01-15', minor: 700 }];
    const lost = spend.map(({ day, minor }) => ({ day, minor })) as GuardAccount['spend'];
    const given = guardChanges(inputOf(both, { accounts: [account({ spend })] }));
    expect(given.map(({ verdict }) => verdict)).toEqual(['allowed', 'allowed']);
    expect(guardChanges(inputOf(both, { accounts: [account({ spend: lost })] }))).toEqual(given);
  });

  it('a sum of two amounts that is too large, though no rate is missing', () => {
    // 10^11 euro cents x 60,000 = 6 x 10^15 each is still a safe integer, twice as much is not
    const spend = [{ itemId: 'x', day: '2027-01-05', minor: 100_000_000_000 }];
    const euros = (id: string) => account({ id, currency: 'EUR', limitMinor: null, spend });
    const total = { limitMinor: Number.MAX_SAFE_INTEGER, currency: 'USD', rates: { EUR: '60000' } };
    const one = { total, accounts: [account(), euros('x')] };
    const two = { total, accounts: [account(), euros('x'), euros('y')] };
    expect(answers(inputOf(both, one))).toEqual(['allowed', 'allowed']);
    expect(answers(inputOf(both, two))).toEqual(PASSES_A_PAUSE_ONLY);
  });

  describe('in an amount of next month only, on 31 January', () => {
    const other = (at: string, changed: Partial<GuardItem>, rates: Record<string, string>) => {
      const euros = { id: 'x', currency: 'EUR', limitMinor: null, items: [item(changed)] };
      return inputOf(both, {
        now: at,
        total: { limitMinor: Number.MAX_SAFE_INTEGER, currency: 'USD', rates },
        accounts: [account({ figuresReadAt: at }), account({ ...euros, figuresReadAt: at })],
      });
    };

    it('a sum that is too large', () => {
      // one day of 2 x 10^11 euro cents x 10,000 = 2 x 10^15 is safe, 30.4 x 10^11 x 10,000 is not
      const running = { status: 'active', dailyMinor: 100_000_000_000 } as const;
      const at = '2027-01-31T12:00:00Z';
      expect(answers(other(at, running, { EUR: '10000' }))).toEqual(PASSES_A_PAUSE_ONLY);
      expect(answers(other(at, running, { EUR: '1000' }))).toEqual(['allowed', 'allowed']);
    });

    it('a rate that is missing', () => {
      // paused ten minutes before midnight: only 1 February can still cost something
      const paused = { days: [{ day: '2027-02-01', maxMinor: 1000 }] };
      const at = '2027-01-31T23:50:00Z';
      expect(answers(other(at, paused, {}))).toEqual(['refused no_rate', 'allowed']);
      expect(answers(other(at, {}, {}))).toEqual(['allowed', 'allowed']);
    });
  });

  it('a field of the account: its figures are not called old, the cause gives its own reason', () => {
    for (const broken of [{ timeZone: 'nowhere' }, { figuresReadAt: 'x' }, { from: 'x' }]) {
      const accounts = [account(broken)];
      expect(answers(inputOf(both, { accounts }))).toEqual(PASSES_A_PAUSE_ONLY);
    }
  });

  it.each([-1, 0.5, Number.NaN, 1e12])('a new budget of %d, also when it is lower', (minor) => {
    const safety = { kind: 'safety', cause: 'limit', at: '2027-01-16T12:00:00Z' } as const;
    const changes = [
      changeOf('acc', budget(minor)),
      changeOf('acc', budget(minor), { basis: safety }),
    ];
    const [byRunner, bySafety] = answers(inputOf([], { changes }));
    expect(byRunner).toMatch(/^refused .*unknown_budget/);
    expect(bySafety).toBe('refused not_lowering');
  });
});

describe('what may have worked already', () => {
  // Google, 3 January at noon: 1,000 a day ran on the 1st (1,000 read) and the 2nd, then it was paused.
  // Its start is in flight, and it is cut to 950. If the start worked first, the 3rd has the old budget:
  // 1,000 + 2,000 + 2 x 1,000 + 29 x 950 = 32,550. As if it were still paused: 1,000 + 2,000 + 31 x 950 =
  // 32,450. Not cut: 30,400.
  const day = (n: number) => ({ day: `2027-01-0${n}`, maxMinor: 1000 });
  const cut = (limitMinor: number) =>
    inputOf([budget(950)], {
      now: '2027-01-03T12:00:00Z',
      accounts: [
        account({
          limitMinor,
          figuresReadAt: '2027-01-03T12:00:00Z',
          items: [item({ days: [day(1), day(2)], endDay: '2027-02-05' })],
          spend: [{ itemId: 'c', day: '2027-01-01', minor: 1000 }],
        }),
      ],
      inFlight: [changeOf('acc', status('active'))],
    });

  it('a start in flight counts as worked before a cut', () => {
    expect(guardChanges(cut(32_550))[0]).toMatchObject({
      verdict: 'allowed',
      worstCase: { accountMinor: 32_550 },
    });
    expect(answers(cut(32_549))).toEqual(['refused month_cap']);
  });

  it('only a start in flight counts so: a pause in flight makes a paused campaign no dearer', () => {
    const raised = (to: 'active' | 'paused') =>
      answers(
        inputOf([budget(2000)], {
          accounts: [account({ limitMinor: 1000 })],
          inFlight: [changeOf('acc', status(to))],
        }),
      );
    expect(raised('paused')).toEqual(['allowed']);
    expect(raised('active')).toEqual(['refused month_cap next_month_cap']);
  });

  it('an end day in flight too far ahead holds back a later end day that is near', () => {
    // 35 days after 16 January is 20 February
    const later = (toDay: string) =>
      inputOf([endDay('2027-02-12')], { inFlight: [changeOf('acc', endDay(toDay))] });
    expect(answers(later('2027-02-20'))).toEqual(['allowed']);
    expect(answers(later('2027-02-21'))).toEqual(['refused no_end_day']);
  });

  it('two moved end days in the last minutes of a month count one on the other', () => {
    // 31 January, 23:50, 1,000 a day. A move works on 1 February: `previousMaxMinor` 1,000 + 1.2 x 1,000
    // = 2,200, so 2 x 2,200 + 28 x 1,000 = 32,400. The second one adds 1,200 to it: 34,800.
    const twice = (limitMinor: number) =>
      inputOf([endDay('2027-02-11'), endDay('2027-02-12')], {
        now: '2027-01-31T23:50:00Z',
        accounts: [
          account({
            limitMinor,
            figuresReadAt: '2027-01-31T23:50:00Z',
            items: [item({ status: 'active', days: [{ day: '2027-01-31', maxMinor: 1000 }] })],
          }),
        ],
      });
    const got = guardChanges(twice(34_800));
    expect(got.map((v) => [v.verdict, v.worstCase?.accountNextMinor])).toEqual([
      ['allowed', 32_400],
      ['allowed', 34_800],
    ]);
    expect(answers(twice(34_799))).toEqual(['allowed', 'refused next_month_cap']);
  });

  const cutsOf = (length: number) => Array.from({ length }, (_, n) => budget(990 - 10 * n));

  it('a list with too many budgets for one item ends in refusals, never in a pause held back', () => {
    const cuts = cutsOf(30);
    const input = inputOf([...cuts, status('paused'), status('active')], {
      now: '2027-01-31T23:50:00Z',
      accounts: [
        account({
          figuresReadAt: '2027-01-31T23:50:00Z',
          items: [item({ status: 'active', days: [{ day: '2027-01-31', maxMinor: 1000 }] })],
        }),
      ],
    });
    const got = answers(input);
    expect(got[0]).toBe('allowed');
    // the pause is counted though it was not worked out, so nothing is known of the start after it
    expect(got.slice(29)).toEqual(['refused unknown_budget', 'allowed', 'refused unknown_budget']);
  });

  it('a change that was counted without being worked out leaves nothing known of the item', () => {
    // Meta, eight cuts of which each may work before or after midnight: the pause passes 256 looks
    const got = guardChanges(
      inputOf([...cutsOf(8), status('paused'), status('active')], {
        now: '2027-01-31T23:50:00Z',
        accounts: [
          account({
            platform: 'meta',
            figuresReadAt: '2027-01-31T23:50:00Z',
            items: [item({ status: 'active', days: [{ day: '2027-01-31', maxMinor: 1000 }] })],
          }),
        ],
      }),
    ).map(({ verdict, reasons, worstCase: costs }) => [verdict, ...reasons, costs === null]);
    expect(got.slice(0, 8)).toEqual(Array(8).fill(['allowed', false]));
    expect(got.slice(8)).toEqual([
      ['allowed', true],
      ['refused', 'unknown_budget', true],
    ]);
  });

  it('the order of the days changes nothing where a list just reaches the most it may have', () => {
    // the start changes nothing; after nine cuts the item has 256 looks, all there may be
    const days = ['2027-01-30', '2027-01-31', '2027-02-01'].map((day) => ({ day, maxMinor: 1000 }));
    const ordered = (rows: GuardItem['days']) =>
      guardChanges(
        inputOf([status('active'), ...cutsOf(10)], {
          now: '2027-01-31T23:50:00Z',
          accounts: [
            account({
              figuresReadAt: '2027-01-31T23:50:00Z',
              items: [item({ status: 'active', days: rows })],
            }),
          ],
        }),
      );
    const got = ordered(days);
    expect(got.slice(0, 10).every(({ verdict }) => verdict === 'allowed')).toBe(true);
    expect(got[10]?.reasons).toEqual(['unknown_budget']);
    expect(JSON.stringify(ordered(days.toReversed()))).toBe(JSON.stringify(got));
  });
});

describe('which item a change names', () => {
  const create = createOf('c1', 1000, '2027-02-10');

  it('a campaign that is being made: by its plan key, or by the id it is counted under', () => {
    for (const start of [status('active', null, 'c1'), status('active', 'acc/c1')]) {
      const [made, started] = guardChanges(inputOf([create, start]));
      expect(made?.worstCase?.accountMinor).toBe(0);
      expect(started).toMatchObject({ verdict: 'allowed', worstCase: { accountMinor: 30_400 } });
    }
  });

  it('an id that is not known is not found, whatever the plan key beside it', () => {
    const start = status('active', 'new', 'c1');
    expect(answers(inputOf([create, start]))).toEqual(['allowed', 'refused not_ours']);
  });

  it('no lead form or ad with the plan key of a campaign', () => {
    const form = { kind: 'create_lead_form', planKey: 'c1', marker: 'abcdefghijkl', form: {} };
    const start = status('active', null, 'c1');
    const input = inputOf([form as ChangeAction, start]);
    expect(answers(input)).toEqual(['allowed', 'refused not_ours']);
  });

  it('a second create of a campaign that is started already is judged by its budget', () => {
    // 30.4 x 5,000 = 152,000 a month for the higher of the two
    const again = (limitMinor: number) =>
      inputOf([create, status('active', null, 'c1'), createOf('c1', 5000, '2027-02-10')], {
        accounts: [account({ limitMinor })],
      });
    expect(answers(again(152_000))).toEqual(['allowed', 'allowed', 'allowed']);
    expect(answers(again(151_999))).toEqual([
      'allowed',
      'allowed',
      'refused month_cap next_month_cap',
    ]);
  });
});

describe('a costless item', () => {
  const ad = item({ dailyMinor: 0, lifetimeLeftMinor: 0, endDay: null });
  const accounts = [account({ limitMinor: 0, items: [ad] })];

  it('is started without a look at money, but not with a budget in flight', () => {
    const start = [status('active')];
    expect(answers(inputOf(start, { accounts }))).toEqual(['allowed']);
    const inFlight = [changeOf('acc', budget(500))];
    // its lifetime budget is used up, so the caps give nothing
    expect(answers(inputOf(start, { accounts, inFlight }))).toEqual([
      'refused below_minimum no_end_day',
    ]);
  });
});

describe('tooOld', () => {
  const at = (hour: number, minute = 0) => ({
    now: new Date(Date.UTC(2027, 0, 16, hour, minute)).toISOString(),
  });
  const ran = (day: string, figuresReadAt: string | null, changed: Partial<GuardAccount> = {}) =>
    account({ figuresReadAt, items: [item({ days: [{ day, maxMinor: 1 }] })], ...changed });

  it('is over 24 hours after the last reading, when something ran before today', () => {
    const read = '2027-01-15T12:00:00Z';
    expect(tooOld(at(12), ran('2027-01-15', read))).toBe(false);
    expect(tooOld(at(12, 1), ran('2027-01-15', read))).toBe(true);
    expect(tooOld(at(12, 1), ran('2027-01-16', read))).toBe(false);
  });

  it('counts from the end of the first day that ran when nothing was ever read', () => {
    // In New York the 14th ends at 05:00 UTC on the 15th.
    const zone = { timeZone: 'America/New_York' };
    expect(tooOld(at(5), ran('2027-01-14', null, zone))).toBe(false);
    expect(tooOld(at(5, 1), ran('2027-01-14', null, zone))).toBe(true);
  });

  it('is true for an account that cannot be read', () => {
    for (const broken of [{ timeZone: 'nowhere' }, { figuresReadAt: 'x' }, { from: 'x' }]) {
      expect(tooOld(at(12), account(broken))).toBe(true);
    }
    expect(tooOld({ now: 'x' }, account())).toBe(true);
  });
});

it('a change that costs nothing gives worstCase, next month as Q41.119 has it: 400 inputs', async () => {
  let known = 0;
  await fc.assert(
    fc.property(guardInput(), ({ changes: _, approved, ...input }) => {
      const cap: ChangeAction = { kind: 'set_account_cap', moreMinor: 1 };
      const changes: Change[] = input.accounts.map(({ id }) => changeOf(id, cap, { key: id }));
      const costs = judgedCosts(input, worstCase);
      for (const { key, worstCase: got } of guardChanges({ ...input, changes, approved })) {
        if (got === null) continue;
        known += 1;
        expectEqual(
          [got.accountMinor, got.accountNextMinor],
          [costs[key]?.minor, costs[key]?.nextMinor],
        );
      }
    }),
    { numRuns: 400, seed: 15 },
  );
  expect(known).toBeGreaterThan(200);
});

const textOf = (input: GuardInput): string => JSON.stringify(guardChanges(input));
const seeds = fc.integer({ min: 1, max: 1 << 30 });

describe('the same input', () => {
  it.each([1, 2, 3, 4])('gives the same bytes in any order: 500 inputs, seed %i', async (seed) => {
    const verdicts = new Set<string>();
    await fc.assert(
      fc.property(guardInput(), seeds, (input, order) => {
        const before = JSON.stringify(input);
        const text = textOf(deepFreeze(input));
        expectSame(JSON.stringify(input), before);
        expectSame(textOf(shuffled(input, order)), text);
        for (const { verdict } of JSON.parse(text) as GuardVerdict[]) verdicts.add(verdict);
      }),
      { numRuns: 500, seed },
    );
    expect(verdicts.size).toBe(4);
  });
});

/** The input as it is after the changes, each applied with `itemAfter`; a create makes a paused item. */
function applied(input: GuardInput, changes: GuardInput['changes']): GuardInput {
  const accounts = input.accounts.map((account) => {
    const { id: accountId, platform, timeZone } = account;
    const items = new Map(account.items.map((item) => [item.id, item]));
    for (const { action, accountId: of } of changes) {
      if (of !== accountId) continue;
      if (action.kind === 'create_campaign') {
        const id = `${accountId}/${action.planKey}`;
        const made: GuardItem = {
          id,
          ours: true,
          status: 'paused',
          dailyMinor: action.campaign.dailyMinor,
          lifetimeLeftMinor: null,
          endDay: action.endDay,
          days: [],
          since: null,
          edits: [],
        };
        if (!items.has(id)) items.set(id, made);
      } else if ('objectId' in action) {
        const planKey = action.kind === 'set_status' ? action.planKey : null;
        const id = action.objectId ?? `${accountId}/${planKey}`;
        const item = items.get(id);
        const at = { sentAt: input.now, confirmedAt: input.now, platform, timeZone };
        if (item !== undefined) items.set(id, itemAfter(item, action, at));
      }
    }
    return { ...account, items: [...items.values()] };
  });
  return { ...input, accounts };
}

/** What each change does, asked in the way of the guard, and all that is counted at the end. */
function weighAll(
  input: GuardInput,
  verdicts: readonly GuardVerdict[],
): { weighed: Weighed[]; ledger: Ledger } {
  const ledger = openLedger(input);
  const weighed = input.changes.map((change, n) => {
    const one = weigh(ledger, change);
    if (verdicts[n]?.verdict === 'allowed') count(ledger, one);
    return one;
  });
  return { weighed, ledger };
}

/** The total of every calendar month. */
function totalsIn(input: GuardInput, costs: ReadonlyMap<string, AccountCost>): ReferenceTotals {
  return referenceTotals(
    input,
    Object.fromEntries([...costs].map(([id, { figures }]) => [id, figures])),
  );
}

describe('no selection of the allowed changes passes a limit', () => {
  it.each([10, 11, 12, 13])('500 lists, seed %i', async (seed) => {
    let raised = 0;
    let several = 0;
    await fc.assert(
      fc.property(guardInput(true), (input) => {
        const verdicts = guardChanges(input);
        const { weighed, ledger } = weighAll(input, verdicts);
        const allowed = verdicts.flatMap(({ verdict }, n) => (verdict === 'allowed' ? [n] : []));
        const raisedIn = allowed.filter((n) => weighed[n]?.isRaising);
        const last = raisedIn.at(-1);
        if (last === undefined) return;
        raised += 1;
        if (raisedIn.length > 1) several += 1;

        const owners = input.changes.map(({ accountId }) =>
          input.accounts.find(({ id }) => id === accountId),
        );
        const accountOf = (n: number) => owners[n] as GuardAccount;
        const totalLimit = input.total.limitMinor as number;
        const received = input.funds?.receivedMinor ?? 0;
        const isFunded = raisedIn.some((n) => accountOf(n).origin === 'managed');
        for (const n of raisedIn) {
          const figures = verdicts[n]?.worstCase;
          const { id, limitMinor, origin } = accountOf(n);
          if (figures === null) {
            // the month others have left has no total: the raise costs nothing in it, and the next one fits
            const { month, next } = totalsOf(totalsIn(input, weighed[n]?.costs ?? new Map()), id);
            expectSame(month, null);
            expectSame(weighed[n]?.step?.figures.ranges.this?.open, 0n);
            expect(next ?? Number.NaN).toBeLessThanOrEqual(totalLimit);
            continue;
          }
          const limits: [is: number | null | undefined, most: number | null][] = [
            [figures?.accountMinor, limitMinor],
            [figures?.accountNextMinor, limitMinor],
            [figures?.totalMinor, totalLimit],
            [figures?.totalNextMinor, totalLimit],
          ];
          if (origin === 'managed') limits.push([figures?.fundsNeededMinor, received]);
          const isWithin = ([is, most]: (typeof limits)[0]) =>
            typeof is === 'number' && typeof most === 'number' && is <= most;
          const over = limits.filter((one) => !isWithin(one));
          if (over.length > 0) expect(over).toEqual([]);
        }

        const end = totalsIn(input, ledger.costs);
        const endNeed = fundsNeeded(input, ledger.costs);
        const lastOf = allowed.at(-1) as number;
        const shown = verdicts[lastOf]?.worstCase;
        if (shown) {
          const { month, next } = totalsOf(end, accountOf(lastOf).id);
          expectEqual([shown.totalMinor, shown.totalNextMinor], [month, next]);
          expectSame(shown.fundsNeededMinor ?? 'none', endNeed);
        }
        const raisedIds = new Set(raisedIn.map((n) => accountOf(n).id));
        // nothing is in flight, so an account costs the same in every selection of the changes of others
        const known = new Map<string, { account: GuardAccount; cost: AccountCost }>();
        const partOf = (account: GuardAccount, chosen: readonly number[]) => {
          const own = chosen.filter((n) => accountOf(n) === account);
          const key = `${account.id} ${own}`;
          const before = known.get(key);
          if (before !== undefined) return before;
          const changes = own.map((n) => input.changes[n] as GuardInput['changes'][number]);
          const alone = applied({ ...input, accounts: [account] }, changes);
          const cost = accountCosts(alone).get(account.id) as AccountCost;
          const part = { account: alone.accounts[0] as GuardAccount, cost };
          known.set(key, part);
          return part;
        };
        for (let set = 0; set < 2 ** allowed.length; set += 1) {
          const chosen = allowed.filter((_, i) => set & (1 << i));
          const parts = input.accounts.map((account) => partOf(account, chosen));
          const state = { ...input, accounts: parts.map(({ account }) => account) };
          const costs = new Map(parts.map(({ account, cost }) => [account.id, cost]));
          // told in one `expect`, asked only when there is something: there are up to 128 selections
          const wrong: unknown[] = [];
          for (const account of input.accounts) {
            const cost = costs.get(account.id)?.figures;
            if (!cost) throw new Error('a raise was allowed while an account has no figures');
            if (!raisedIds.has(account.id)) continue;
            const isWithin = Math.max(cost.minor, cost.nextMinor) <= (account.limitMinor as number);
            if (!isWithin) wrong.push([account.id, cost, account.limitMinor]);
          }
          // no calendar month costs more than with all of them, and none in which one was raised passes the limit
          const totals = totalsIn(state, costs);
          const higher = [...end.totals].filter(([month, minor]) => {
            const is = totals.totals.get(month) ?? null;
            return is === null || minor === null ? is !== minor : is > minor;
          });
          wrong.push(...higher);
          for (const id of raisedIds) {
            const { month, next } = totalsOf(totals, id);
            const isWithin = next !== null && Math.max(month ?? 0, next) <= totalLimit;
            if (!isWithin) wrong.push([id, month, next]);
          }
          // what was spent before counts too: that the days to come are paid is not enough
          const need = fundsNeeded(state, costs);
          if (need !== 'none') {
            const most = isFunded ? Math.min(endNeed as number, received) : (endNeed as number);
            if (!((need as number) <= most)) wrong.push([need, endNeed, received]);
          }
          if (wrong.length > 0) expect(wrong).toEqual([]);
        }
      }),
      { numRuns: 500, seed },
    );
    expect(raised).toBeGreaterThan(150);
    expect(several).toBeGreaterThan(40);
  });
});

// ---------- broken data ----------

describe('broken values', () => {
  it.each([5, 6, 7, 8])(
    'never throw and give the same bytes in any order: 500 inputs, seed %i',
    async (seed) => {
      await fc.assert(
        fc.property(guardInput(), seeds, seeds, (input, pick, which) => {
          const bad = deepFreeze(broken(input, pick, which));
          const text = textOf(bad);
          const verdicts = JSON.parse(text) as GuardVerdict[];
          expectEqual(
            verdicts.map(({ key }) => key),
            bad.changes.map(({ key }) => key),
          );
          expectSame(textOf(shuffled(bad, pick)), text);
        }),
        { numRuns: 500, seed },
      );
    },
  );

  it('of every account hold back no pause of an item of ours, and let no start pass', async () => {
    const breaks: ((account: GuardAccount) => Partial<GuardAccount>)[] = [
      () => ({ timeZone: 'nowhere' }),
      () => ({ from: 'no day' }),
      () => ({ figuresReadAt: 'never' }),
      () => ({ limitMinor: Number.NaN }),
      () => ({ spentBeforeMinor: -1 }),
      ({ items }) => ({ items: [...items, ...items] }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, dailyMinor: 0.5 })) }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, edits: ['x'] })) }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, endDay: '2027-02-30' })) }),
      () => ({ spend: [{ itemId: 'c', day: '2027-13-01', minor: 1 }] }),
    ];
    let seen = 0;
    await fc.assert(
      fc.property(guardInput(), fc.nat(breaks.length - 1), (input, n) => {
        const accounts = input.accounts.map((account) => ({
          ...account,
          mode: 'automatic' as const,
          ...breaks[n]?.(account),
        }));
        const start = { kind: 'set_status', planKey: null, status: 'active' } as const;
        const pauses = accounts.flatMap((account) =>
          account.items
            .filter(({ ours }) => ours)
            .flatMap(({ id }) =>
              (['active', 'paused'] as const).map((status) => ({
                key: status,
                accountId: account.id,
                platform: account.platform,
                action: { ...start, objectId: id, status },
                basis: { kind: 'policy', policyKey: 'k', policyVersion: 1, day: 'd' } as const,
                reason: { code: 'test', figures: {} },
              })),
            ),
        );
        for (const { key, verdict } of guardChanges({ ...input, accounts, changes: pauses })) {
          const wanted = key === 'paused' ? 'allowed' : 'refused';
          if (verdict !== wanted) expect(verdict).toBe(wanted);
          seen += 1;
        }
      }),
      { numRuns: 300, seed: 9 },
    );
    expect(seen).toBeGreaterThan(1000);
  });
});

runWatchSpend(watchSpend);

const watchText = (input: GuardInput): string => JSON.stringify(watchSpend(input));

/** The higher, the stricter. */
const RANK = { ok: 0, near: 1, pause: 2 };

/** `minor` more is known of an item on a day. */
function withMore(input: GuardInput, accountId: string, row: GuardAccount['spend'][0]): GuardInput {
  const accounts = input.accounts.map((account) => {
    if (account.id !== accountId) return account;
    const isIt = (s: typeof row) => s.itemId === row.itemId && s.day === row.day;
    const known = sum(account.spend.filter(isIt).map((s) => s.minor));
    const others = account.spend.filter((s) => !isIt(s));
    return { ...account, spend: [...others, { ...row, minor: known + row.minor }] };
  });
  return { ...input, accounts };
}

const amounts = fc.oneof(fc.integer({ min: 1, max: 20 }), fc.integer({ min: 1, max: 100_000 }));

/** `minor` more spent in one of the accounts on some day up to its today. */
function spendingMore(input: GuardInput, pick: number, minor: number): GuardInput {
  const account = input.accounts[pick % input.accounts.length] as GuardAccount;
  const today = todayOf(input, account);
  const daysAgo = (pick >>> 8) % (daysBetween(account.from, today) + 1);
  // In another currency than the total the two roundings can differ by one unit when what could come turns
  // into what is known (the last test here), so there it is spent by an item that has no budget and from
  // which nothing could come.
  const itemId = account.currency === 'USD' && pick % 5 > 0 ? 'c' : 'gone';
  return withMore(input, account.id, { itemId, day: addDays(today, -daysAgo), minor });
}

describe('every input', () => {
  // one property for all of it, because making an input and asking for its verdicts is what takes the time
  it.each([1, 2, 3, 4])(
    'any order gives the same bytes, nothing of ours is no pause, more spent is not milder: 500, seed %i',
    async (seed) => {
      const seen = new Set<string>();
      let stricter = 0;
      await fc.assert(
        fc.property(watchInput, seeds, amounts, (input, pick, minor) => {
          const before = JSON.stringify(input);
          const verdicts = watchSpend(deepFreeze(input));
          expectSame(JSON.stringify(input), before);
          expectSame(watchText(shuffled(input, pick)), JSON.stringify(verdicts));

          expectEqual(
            verdicts.map((v) => v.accountId),
            input.accounts.map((a) => a.id).sort(),
          );
          const after = watchSpend(spendingMore(input, pick, minor));
          const wrong = verdicts.filter((was, i) => {
            const is = after[i] as WatchVerdict;
            seen.add(was.cause ?? `${was.verdict} ${was.nextCheckMinutes}`);
            if (RANK[is.verdict] > RANK[was.verdict]) stricter += 1;
            const account = input.accounts.find(({ id }) => id === was.accountId) as GuardAccount;
            const isPause = was.verdict === 'pause';
            const isMilder = RANK[is.verdict] < RANK[was.verdict];
            const isLater = is.nextCheckMinutes > was.nextCheckMinutes;
            const isIdle = isPause && !runsOurs(input, account);
            return isPause !== (was.cause !== null) || isMilder || isLater || isIdle;
          });
          expectEqual(wrong, []);
        }),
        { numRuns: 500, seed },
      );
      expect([...seen].sort()).toEqual(
        ['blind', 'funds', 'limit', 'near 15', 'ok 180', 'ok 60', 'total'].sort(),
      );
      expect(stricter).toBeGreaterThan(20);
    },
  );
});

describe('a day that comes twice', () => {
  // In St. John's the clock went back at 00:01 on 7 November 2010 to 23:01 on the 6th, so at 23:15 the 7th had
  // begun already. Midnight came at 02:30 UTC for the first time.
  it('counts from its first midnight on', () => {
    const { input } = watchCases.find(
      (c) => c.name === 'Known 45,000 at noon',
    ) as (typeof watchCases)[0];
    expect(new Date(dayStart('2010-11-07', 'America/St_Johns')).toISOString()).toBe(
      '2010-11-07T02:30:00.000Z',
    );
    const at = (now: string) => {
      const accounts = input.accounts.map((account) => ({
        ...account,
        timeZone: 'America/St_Johns',
        figuresReadAt: now,
        from: '2010-11-01',
        spend: [],
        items: account.items.map((item) => ({ ...item, endDay: '2010-11-20', days: [] })),
      }));
      // over the total of 1, so what can come in 15 minutes, 60 of a pause on its way and the 30 until it works
      const total = { ...input.total, limitMinor: 1 };
      return watchSpend({ ...input, now, accounts, total }).map((v) => v.couldComeMinor);
    };
    expect(at('2010-11-07T00:44:59Z')).toEqual([2000]);
    expect(at('2010-11-07T00:45:00Z')).toEqual([4000]);
    // 02:45 UTC is 23:15 on the 6th once more
    expect(at('2010-11-07T02:00:00Z')).toEqual([4000]);
  });
});

describe('more known spending', () => {
  // Q41.123 converts known and what could come each by itself, so their sum hangs on how it is divided,
  // by one minor unit of the total at most, and is never lower than the sum converted once.
  it('can round one unit lower in another currency, never below the exact sum', () => {
    const name = 'The total in dollars, an account in euros, fits exactly';
    const { input } = watchCases.find((c) => c.name === name) as (typeof watchCases)[0];
    const readToday = (minor: number) => {
      const accounts = input.accounts.map((account) => ({
        ...account,
        spend: account.spend.map((s) => (s.day === '2027-01-20' ? { ...s, minor } : s)),
      }));
      return watchSpend({ ...input, accounts }).map((v) => [v.verdict, v.knownMinor]);
    };
    // 44,999 x 1.1 = 49,498.9, up 49,499; 1,101 x 1.1 = 1,211.1, up 1,212: 50,711 of 50,710
    expect(readToday(899)).toEqual([['pause', 44_999]]);
    // 49,500 + 1,210 = 50,710, and so is 46,100 x 1.1
    expect(readToday(900)).toEqual([['near', 45_000]]);
  });
});

// ---------- broken data ----------

const breaks: ((account: GuardAccount) => Partial<GuardAccount>)[] = [
  () => ({ timeZone: 'nowhere' }),
  () => ({ from: 'no day' }),
  () => ({ from: '2099-01-01' }),
  () => ({ figuresReadAt: 'never' }),
  () => ({ limitMinor: Number.NaN }),
  () => ({ spentBeforeMinor: -1 }),
  ({ items }) => ({ items: [...items, ...items] }),
  ({ items }) => ({ items: items.map((item) => ({ ...item, dailyMinor: 0.5 })) }),
  ({ items }) => ({ items: items.map((item) => ({ ...item, endDay: '2027-02-30' })) }),
  () => ({ spend: [{ itemId: 'c', day: '2027-13-01', minor: 1 }] }),
];

describe('broken data', () => {
  // both in one property, because making an input is a good part of the time
  it.each([5, 6, 7, 8])(
    'one value: nothing throws; one account: it is paused, and the total of all: 500 inputs, seed %i',
    async (seed) => {
      let others = 0;
      await fc.assert(
        fc.property(watchInput, seeds, seeds, (input, pick, which) => {
          const one = deepFreeze(broken(input, pick, which));
          expectSame(watchText(shuffled(one, pick)), watchText(one));

          const [first, ...rest] = input.accounts as [GuardAccount, ...GuardAccount[]];
          const bad = { ...first, ...breaks[pick % breaks.length]?.(first) };
          const answers = watchSpend({ ...input, accounts: [bad, ...rest] });
          const verdicts = rest.map((account) => (runsOurs(input, account) ? 'pause' : 'near'));
          expectEqual(
            answers.map(({ verdict }) => verdict),
            ['pause', ...verdicts],
          );
          expectEqual(answers[0], {
            accountId: first.id,
            verdict: 'pause',
            cause: 'blind',
            knownMinor: 0,
            couldComeMinor: 0,
            nextCheckMinutes: 15,
          });
          others += rest.length;
        }),
        { numRuns: 500, seed },
      );
      expect(others).toBeGreaterThan(300);
    },
  );
});

describe('a sum outside the safe integers', () => {
  // 1,700 campaigns at Google with 10^11 a day: each can cost 12 x 2 x 10^11 from the 20th to the 31st and 30.4 x
  // 10^11 in February, 5.44 x 10^12 up to its end day, together 9.248 x 10^15. The largest is 9.007 x 10^15.
  it('pauses the account as malformed', () => {
    const { input } = watchCases.find(
      (c) => c.name === 'Known 45,000 at noon',
    ) as (typeof watchCases)[0];
    const accounts = input.accounts.map((account) => ({
      ...account,
      items: Array.from({ length: 1700 }, (_, n) => ({
        ...(account.items[0] as GuardAccount['items'][0]),
        id: `c${n}`,
        dailyMinor: 100_000_000_000,
        endDay: '2027-02-28',
      })),
    }));
    expect(watchSpend({ ...input, accounts })).toEqual([
      {
        accountId: 'acc',
        verdict: 'pause',
        cause: 'blind',
        knownMinor: 0,
        couldComeMinor: 0,
        nextCheckMinutes: 15,
      },
    ]);
  });
});

describe('a limit that is no whole number from 0 up', () => {
  const one = watchCases.find(
    ({ name }) => name === 'Known 45,000 at noon',
  ) as (typeof watchCases)[0];
  const { input } = one;

  // `x > NaN` is false: compared that way, a broken limit would let everything pass
  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53, 0.5, -1])(
    '%s is over',
    (minor) => {
      const total = watchSpend({ ...input, total: { ...input.total, limitMinor: minor } });
      expect(total.map(({ cause }) => cause)).toEqual(['total']);
      const funds = watchSpend({ ...input, funds: { receivedMinor: minor, currency: 'USD' } });
      expect(funds.map(({ cause }) => cause)).toEqual(['funds']);
    },
  );
});
