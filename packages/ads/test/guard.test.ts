// @vitest-environment node
// `guardChanges` (Q41.116 to Q41.121): every fixed case, whole verdicts compared, and what the fixed
// cases leave out, each worked out by hand. And of every input: it gives the same bytes, whatever the order of
// the lists whose order says nothing, and is left alone (Q41.121). What else holds for every input is in
// `guard-limits.test.ts`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Change, ChangeAction } from '../src/change.ts';
import { worstCase } from '../src/funds.ts';
import {
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  type GuardVerdict,
  guardChanges,
  tooOld,
} from '../src/guard.ts';
import { changeOf, createOf, deepFreeze, guardInput, shuffled } from './guard-inputs.ts';
import { judgedCosts } from './reference/total.ts';
import { runGuardChanges } from './run/guard.ts';
import { expectEqual, expectSame } from './same.ts';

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
