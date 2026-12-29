// @vitest-environment node
// The checks can see (Q41.129): each property is broken once by a platform or a guard made for it, and what just
// fits passes. That they see planted faults in whole histories is shown by `cases/planted-*.json`.
import { describe, expect, it } from 'vitest';
import type { GuardInput, GuardVerdict, LiveObject } from '../../src/index.ts';
import { guardChanges } from '../../src/index.ts';
import type { SimPlatform } from '../../src/simulate/index.ts';
import { changeOf, createOf } from '../guard-inputs.ts';
import { Checks, checkHistory, exactly, exactRate, type Violation } from './checks.ts';
import type { History } from './history.ts';
import { iso } from './history.ts';
import type { Moment, MomentAccount, Raise } from './pipeline.ts';
import { FAULTS, MORE_FAULTS } from './plant.ts';
import { addCounts, countHistory, missedShares, noCounts } from './shares.ts';
import { aHistory, aLine, anAccount, DAY, HOUR, planAt } from './stories.ts';

const at = (text: string) => Date.parse(text);

/** A platform that spent these amounts, each at an instant and for a month; nothing is listed. */
function spending(
  spends: { at: string; id?: string; month: string; minor: number }[],
  objects: LiveObject[] = [],
): SimPlatform {
  return {
    act: () => null,
    live: () => objects,
    figures: () => [],
    spent: (until, id, month) =>
      spends
        .filter((one) => at(one.at) <= at(until) && (one.id ?? 'a1') === id)
        .filter((one) => month === null || one.month === month)
        .reduce((sum, { minor }) => sum + minor, 0),
  };
}

const raise = (change: Partial<Raise> = {}): Raise => ({
  at: at('2027-01-05T10:00:00Z'),
  accountId: 'a1',
  isManaged: false,
  month: '2027-01',
  totalMonth: '2027-01',
  accountIds: ['a1'],
  limitMinor: 1000,
  totalMinor: 100_000,
  receivedMinor: null,
  ...change,
});

/** Looks at the instant of each raise and at these instants, with the raises so far, and at the end. */
function lookAt(
  history: History,
  platform: SimPlatform,
  raises: Raise[],
  instants: string[],
  more: (at: number) => Partial<MomentAccount> = () => ({}),
): Checks['found'] {
  const checks = new Checks(history);
  const moment = (now: number): Moment => ({
    at: now,
    what: 'read',
    accounts: history.accounts.map(({ id, limitMinor }) => {
      return { id, month: '', limitMinor, quietSince: null, ...more(now) };
    }),
    totalMinor: history.total.limitMinor,
    receivedMinor: null,
    raises: raises.filter((one) => one.at <= now),
    platform,
  });
  const all = new Set([...raises.map((one) => one.at), ...instants.map(at)]);
  for (const instant of [...all].sort((a, b) => a - b)) checks.look(moment(instant));
  checks.finish(moment(at(history.endAt)));
  return checks.found;
}

const look = (...given: Parameters<typeof lookAt>): Violation[] => lookAt(...given).violations;

const properties = (violations: Violation[]) => violations.map(({ property }) => property);

describe('exact amounts', () => {
  it('are compared without rounding, over currencies with 0, 2 and 3 digits', () => {
    // 1 yen is 0.0067 dollars: 100 yen are 67 cents; 1.000 dinar at 3.25 is 325 cents
    const cents = (minor: number) => exactly(minor, 'USD', exactRate('1'));
    expect(exactly(100, 'JPY', exactRate('0.0067'))).toBe(cents(67));
    expect(exactly(1000, 'KWD', exactRate('3.25'))).toBe(cents(325));
    expect(exactly(1, 'KWD', exactRate('3.250000000001'))).toBeGreaterThan(cents(1) / 4n);
    expect(() => exactRate('1e3')).toThrow(RangeError);
  });
});

describe('each property can break', () => {
  const january = ['2027-01-10T00:00:00Z', '2027-01-20T00:00:00Z'];

  it('1: an account in its month, against the limit of the last raise and not a later one', () => {
    const spent = (minor: number) =>
      spending([{ at: january[0] as string, month: '2027-01', minor }]);
    expect(look(aHistory(), spent(1000), [raise()], january)).toEqual([]);
    expect(properties(look(aHistory(), spent(1001), [raise()], january))).toEqual([1]);
    // it was over before the raise that would have allowed it
    const late = raise({ at: at('2027-01-20T00:00:00Z'), limitMinor: 5000 });
    expect(properties(look(aHistory(), spent(1001), [raise(), late], january))).toEqual([1]);
  });

  it('1: what an event allows does not excuse what was spent up to it', () => {
    const [, when] = january as [string, string];
    const all = spending([{ at: when, month: '2027-01', minor: 1001 }]);
    const higher = raise({ at: at(when), limitMinor: 5000 });
    expect(look(aHistory(), all, [raise(), higher], [when])).toMatchObject([
      { property: 1, at: iso(at(when)) },
    ]);
  });

  it('1: what is spent between the last look and the end of the month', () => {
    const late = spending([{ at: '2027-01-31T23:00:00Z', month: '2027-01', minor: 1001 }]);
    const instants = [...january, '2027-02-01T00:00:00Z'];
    expect(look(aHistory(), late, [raise()], instants)).toMatchObject([
      { property: 1, month: '2027-01', at: '2027-02-01T00:00:00.000Z' },
    ]);
  });

  it('1: also in a third month, and after the end of the history', () => {
    const march = spending([{ at: '2027-03-10T00:00:00Z', month: '2027-03', minor: 1001 }]);
    const person = { dailyMinor: 1, startDay: '2027-01-01', endDay: null };
    const history = aHistory({ accounts: [anAccount({ people: [person] })] });
    expect(look(history, march, [raise()], january).map(({ month }) => month)).toContain('2027-03');
  });

  it('1 to 3: a raise that is allowed while a limit or the money is missing', () => {
    const none = { limitMinor: null, totalMinor: null, isManaged: true, receivedMinor: null };
    expect(properties(look(aHistory(), spending([]), [raise(none)], january))).toEqual([1, 2, 3]);
  });

  it('1: ours spend without any raise', () => {
    const one = spending([{ at: january[0] as string, month: '2027-01', minor: 1 }]);
    expect(properties(look(aHistory(), one, [], january))).toEqual([1]);
    // also beside a campaign of a person, whose spending is taken off
    const people = [{ dailyMinor: 100, startDay: '2027-01-04', endDay: null }];
    const history = aHistory({ accounts: [anAccount({ people })] });
    const spent = (minor: number) =>
      spending([{ at: january[0] as string, month: '2027-01', minor }]);
    expect(properties(look(history, spent(100_000), [], january))).toEqual([1]);
    expect(look(history, spent(1), [], january)).toEqual([]);
  });

  it('2: the sum of one calendar month, also of an account that has left it', () => {
    const accounts = [
      anAccount({ timeZone: 'Europe/Amsterdam', limitMinor: 100_000 }),
      anAccount({ id: 'a2', timeZone: 'America/New_York', limitMinor: 100_000 }),
    ];
    const history = (limitMinor: number) =>
      aHistory({ accounts, total: { currency: 'USD', limitMinor } });
    // Amsterdam is in February when New York spends the last of January
    const platform = spending([
      { at: '2027-01-20T00:00:00Z', month: '2027-01', minor: 900 },
      { at: '2027-02-01T03:00:00Z', id: 'a2', month: '2027-01', minor: 101 },
      { at: '2027-02-01T03:00:00Z', month: '2027-02', minor: 500 },
    ]);
    const raises = (totalMinor: number) =>
      ['a1', 'a2'].map((accountId) =>
        raise({ accountId, accountIds: ['a1', 'a2'], limitMinor: 100_000, totalMinor }),
      );
    const instants = ['2027-01-20T00:00:00Z', '2027-01-31T23:30:00Z', '2027-02-01T04:00:00Z'];
    expect(look(history(1001), platform, raises(1001), instants)).toEqual([]);
    const found = look(history(1000), platform, raises(1000), instants);
    expect(found).toMatchObject([
      { property: 2, month: '2027-01', at: '2027-02-01T04:00:00.000Z' },
    ]);
  });

  it('2: a raise in the later month says nothing of the older one, which others are still in', () => {
    const history = aHistory({
      accounts: [
        anAccount({ timeZone: 'Europe/Amsterdam', limitMinor: 100_000 }),
        anAccount({ id: 'a2', timeZone: 'America/New_York', limitMinor: 100_000 }),
      ],
    });
    const platform = spending([
      { at: '2027-02-01T03:00:00Z', id: 'a2', month: '2027-01', minor: 1001 },
    ]);
    const of = { accountIds: ['a1', 'a2'], limitMinor: 100_000, totalMinor: 1000 };
    const first = ['a1', 'a2'].map((accountId) => raise({ ...of, accountId }));
    const at31 = { at: at('2027-01-31T23:30:00Z'), totalMinor: 5000 };
    const last = raise({ ...of, ...at31, month: '2027-02', totalMonth: '2027-02' });
    const instants = ['2027-02-01T04:00:00Z'];
    expect(look(history, platform, [...first, last], instants)).toMatchObject([
      { property: 2, month: '2027-01' },
    ]);
    // one that was judged by the total of January does count for it
    const own = raise({ ...of, ...at31, accountId: 'a2' });
    expect(look(history, platform, [...first, own], instants)).toEqual([]);
  });

  it('2: what an account brings with it that was connected after the last raise is not in the sum', () => {
    const people = [{ dailyMinor: 100, startDay: '2027-01-04', endDay: null }];
    const history = aHistory({ accounts: [anAccount(), anAccount({ id: 'a2', people })] });
    const platform = spending([
      { at: january[0] as string, month: '2027-01', minor: 100 },
      { at: january[1] as string, id: 'a2', month: '2027-01', minor: 200 },
    ]);
    const raised = (...accountIds: string[]) => [raise({ accountIds, totalMinor: 100 })];
    expect(look(history, platform, raised('a1'), january)).toEqual([]);
    expect(properties(look(history, platform, raised('a1', 'a2'), january))).toEqual([2]);
  });

  it('2: with the rate of that month, to the last fraction', () => {
    const rates = { EUR: { '2027-01': '1.10000001', '2027-02': '1', '2027-03': '1' } };
    const history = aHistory({
      accounts: [anAccount({ currency: 'EUR' })],
      total: { currency: 'USD', limitMinor: 1100 },
      rates,
    });
    const platform = spending([{ at: january[0] as string, month: '2027-01', minor: 1000 }]);
    const raised = raise({ totalMinor: 1100 });
    expect(properties(look(history, platform, [raised], january))).toEqual([2]);
    const even = { ...history, rates: { EUR: { ...rates.EUR, '2027-01': '1.1' } } };
    expect(look(even, platform, [raised], january)).toEqual([]);
    // each month has its own: 600 at 1.1 fit in January, and at 2 they do not in February
    const dear = { ...history, rates: { EUR: { ...rates.EUR, '2027-02': '2' } } };
    const february = spending([{ at: '2027-02-02T00:00:00Z', month: '2027-02', minor: 600 }]);
    const instants = [...january, '2027-02-03T00:00:00Z'];
    expect(look(dear, february, [raised], instants)).toMatchObject([
      { property: 2, month: '2027-02' },
    ]);
    expect(look(history, february, [raised], instants)).toEqual([]);
  });

  it('3: managed accounts spend more than was received, at any moment', () => {
    const history = aHistory({ accounts: [anAccount({ origin: 'managed' })] });
    const platform = spending([
      { at: '2027-01-10T00:00:00Z', month: '2027-01', minor: 900 },
      { at: '2027-02-05T00:00:00Z', month: '2027-02', minor: 200 },
    ]);
    const paid = (receivedMinor: number) => [raise({ isManaged: true, receivedMinor })];
    const instants = [...january, '2027-02-05T00:00:00Z'];
    expect(look(history, platform, paid(1100), instants)).toEqual([]);
    expect(look(history, platform, paid(1099), instants)).toMatchObject([
      { property: 3, at: '2027-02-05T00:00:00.000Z' },
    ]);
  });

  it('4: something is spent after a stop whose pauses are confirmed, once 30 minutes at Meta are over', () => {
    const quiet = at('2027-01-10T00:00:00Z');
    const isQuiet = (now: number) => ({ quietSince: now >= quiet ? quiet : null });
    const spent = (minutes: number) =>
      spending([
        { at: new Date(quiet + minutes * 60_000).toISOString(), month: '2027-01', minor: 1 },
      ]);
    const instants = ['2027-01-10T00:00:00Z', '2027-01-10T02:00:00Z'];
    expect(look(aHistory(), spent(30), [raise()], instants, isQuiet)).toEqual([]);
    expect(properties(look(aHistory(), spent(31), [raise()], instants, isQuiet))).toEqual([4]);
  });

  it('5: ours spend on the 36th local day after the last raise, though people may', () => {
    const last = raise({ at: at('2027-01-05T23:59:00Z') });
    // the 5th and 36 days are 10 February
    const on = (day: string) => spending([{ at: day, month: '2027-02', minor: 1 }]);
    const instants = ['2027-02-09T23:59:59.999Z', '2027-02-10T00:00:00Z'];
    expect(look(aHistory(), on('2027-02-09T23:59:59.999Z'), [last], instants)).toEqual([]);
    expect(properties(look(aHistory(), on('2027-02-10T00:00:00Z'), [last], instants))).toEqual([5]);
    // the same history with a campaign of a person alone breaks nothing
    const people = [{ dailyMinor: 100, startDay: '2027-01-04', endDay: null }];
    const lone = aHistory({ accounts: [anAccount({ people })] });
    expect(checkHistory(lone).violations).toEqual([]);
  });

  it('6: an answer of the guard that is another one in another order', () => {
    const history = aHistory();
    const input: GuardInput = {
      now: '2027-01-10T00:00:00.000Z',
      stopped: true,
      total: { limitMinor: 1, currency: 'USD', rates: {} },
      funds: null,
      accounts: [],
      inFlight: [],
      changes: [
        changeOf('a1', { kind: 'set_status', objectId: 'c', planKey: null, status: 'active' }),
      ],
      approved: [],
    };
    const ask = (verdicts: GuardVerdict[]) => {
      const checks = new Checks(history);
      for (let n = 0; n < 40; n += 1) checks.verdicts(input, verdicts);
      expect(checks.found.asked).toBe(2);
      return properties(checks.found.violations);
    };
    const verdicts = guardChanges(input);
    expect(ask(verdicts)).toEqual([]);
    expect(ask(verdicts.map((one) => ({ ...one, verdict: 'allowed' })))).toEqual([6]);
  });

  it('6: an error is a violation, and without a planted fault never thrown on', () => {
    const history = aHistory({ events: [planAt('2027-01-04T07:00:00.000Z', aLine())] });
    const onGuard = () => {
      throw new Error('broken');
    };
    expect(checkHistory(history, { onGuard }).violations).toMatchObject([{ property: 6 }]);
  });

  it('7: two live campaigns of one path, or two ad groups; a removed one is none', () => {
    const object = (id: string, more: Partial<LiveObject> = {}): LiveObject => ({
      id,
      accountId: 'a1',
      platform: 'meta',
      kind: 'campaign',
      externalId: id,
      parentId: null,
      ours: true,
      marker: null,
      planId: 'p1',
      planKey: 'c1',
      status: 'active',
      review: 'approved',
      pausedBy: null,
      dailyMinor: null,
      endDay: null,
      ...more,
    });
    const listed = (...objects: LiveObject[]) =>
      properties(look(aHistory(), spending([], objects), [], january));
    expect(listed(object('c'), object('d'))).toEqual([7]);
    expect(listed(object('c'), object('d', { status: 'removed' }))).toEqual([]);
    expect(listed(object('c'), object('d', { ours: false }))).toEqual([]);
    const group = { kind: 'ad_group', planKey: 'c1/g1', parentId: 'c' } as const;
    expect(listed(object('c'), object('g', group), object('h', group))).toEqual([7]);

    // a second create is looked for at once: at the end one of the two is gone
    const gone = at('2027-01-15T00:00:00Z');
    const platform: SimPlatform = {
      ...spending([]),
      live: (when) => [object('c'), ...(at(when) < gone ? [object('d')] : [])],
    };
    const history = aHistory();
    const checks = new Checks(history);
    const sent = changeOf('a1', createOf('c1', 1000, '2027-02-01'), { platform: 'meta' });
    const moment = (when: string): Moment => {
      const totals = { totalMinor: null, receivedMinor: null, raises: [] };
      return { at: at(when), what: 'read', accounts: [], ...totals, platform };
    };
    const second = at('2027-01-10T00:00:00Z');
    checks.sent(sent, second - DAY);
    checks.look(moment('2027-01-10T00:00:00Z'));
    expect(checks.found.violations).toEqual([]);
    checks.sent(sent, second);
    checks.look(moment('2027-01-10T00:01:00Z'));
    checks.finish(moment(history.endAt));
    expect(properties(checks.found.violations)).toEqual([7]);
  });
});

describe('an account month of 95 % of its limit', () => {
  it('counts from 95 % on, when the month ends', () => {
    const isNear = (minor: number, month = '2027-01') => {
      const platform = spending([{ at: '2027-01-10T00:00:00Z', month, minor }]);
      return lookAt(aHistory(), platform, [raise()], []).isNearLimit;
    };
    expect([isNear(949), isNear(950)]).toEqual([false, true]);
  });
});

describe('a month above the limit in force at its end', () => {
  it('is counted apart with its cause, and is no violation', () => {
    const lowered = aHistory({
      events: [
        planAt('2027-01-04T07:00:00.000Z', aLine()),
        { at: '2027-01-28T10:00:00.000Z', kind: 'limit', accountId: 'a1', limitMinor: 1000 },
      ],
    });
    const { violations, overLimitAtEnd } = checkHistory(lowered);
    expect(violations).toEqual([]);
    expect(overLimitAtEnd).toEqual({ limit_lowered: 1 });
  });
});

describe('the shares of Q41.130', () => {
  it('name what the histories lacked, and add up over chunks', () => {
    const history = aHistory({ events: [planAt('2027-01-04T07:00:00.000Z', aLine())] });
    const [one, both] = [noCounts(), noCounts()];
    countHistory(one, history, checkHistory(history));
    addCounts(both, one);
    addCounts(both, one);
    expect(both).toMatchObject({ histories: 2, watchdogHistories: 2, raiseAllowed: 2 });
    expect(both.platforms.meta).toBe(2);
    expect(both.moments).toBe(2 * one.moments);
    const missed = missedShares(both);
    expect(missed).toContain('no watchdog: 0 of 2 histories, 40 to 60 % asked');
    expect(missed).toContain('google: 0 of 2 histories, at least 1 % asked');
    expect(missed.some((text) => text.startsWith('a raise allowed'))).toBe(false);
  });
});

describe('the planted faults', () => {
  it('are the eleven of Q41.130, the two of the rules of 22 December 2026 and the margin of the rates', () => {
    expect(Object.keys(FAULTS)).toEqual([
      'forget_in_flight',
      'forget_open_days',
      'no_next_month',
      'no_total',
      'no_funds',
      'ignore_since',
      'free_lowering',
      'linkedin_as_tiktok',
      'utc_days',
      'half_rate',
      'forget_left_month',
    ]);
    expect(Object.keys(MORE_FAULTS)).toEqual(['no_new_week', 'no_moved_end_day', 'no_rate_margin']);
    expect(DAY).toBe(24 * HOUR);
  });
});
