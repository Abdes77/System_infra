// @vitest-environment node
// A short piece of the independent proof (`run.ts` plays 20,000 histories), and what it found. Each named
// case is the moment at which the guard said yes before TADKS18, with the sum by hand.
import { describe, expect, it } from 'vitest';
import {
  type Change,
  type ChangeAction,
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  guardChanges,
  itemAfter,
} from '../../src/index.ts';
import { type Hole, play } from './history.ts';

const EACH = 6;
const numbers = Array.from({ length: EACH }, (_, n) => n);

describe('nothing is spent past a limit', () => {
  it.each([101, 102, 103])(`in ${EACH} histories of seed %i`, (seed) => {
    const told = numbers.map((number) => play(seed, number, null));
    expect(told.flatMap(({ violations }) => violations)).toEqual([]);
    for (const { counts } of told) expect(Object.keys(counts)).not.toEqual([]);
  });

  it.each<[Hole, number]>([
    ['no_next_month', 261],
    ['no_in_flight', 117],
  ])('a guard with %s is found out', (hole, number) => {
    expect(play(41, number, hole).violations).not.toEqual([]);
    expect(play(41, number, null).violations).toEqual([]);
  });
});

/** Limits that nothing here comes near. */
const FAR = 1_000_000_000;

function anItem(change: Partial<GuardItem>): GuardItem {
  return {
    id: 'c1',
    ours: true,
    status: 'active',
    dailyMinor: 100,
    lifetimeLeftMinor: null,
    endDay: null,
    days: [],
    since: null,
    edits: [],
    ...change,
  };
}

function anAccount(change: Partial<GuardAccount>): GuardAccount {
  return {
    id: 'a1',
    platform: 'google',
    origin: 'connected',
    currency: 'EUR',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor: FAR,
    figuresReadAt: null,
    from: '2027-01-01',
    spend: [],
    spentBeforeMinor: 0,
    items: [],
    ...change,
  };
}

function aChange(platform: Change['platform'], action: ChangeAction): Change {
  return {
    key: `${action.kind}-${platform}`,
    accountId: 'a1',
    platform,
    action,
    basis: { kind: 'staff', requestId: 'r1' },
    reason: { code: 'case', figures: {} },
  };
}

const budget = (fromMinor: number, toMinor: number): ChangeAction => ({
  kind: 'set_budget',
  objectId: 'c1',
  fromMinor,
  toMinor,
});

function ask(
  now: string,
  accounts: GuardAccount[],
  change: Change,
  more: Partial<GuardInput> = {},
) {
  const [verdict] = guardChanges({
    now,
    stopped: false,
    total: { limitMinor: FAR, currency: 'EUR', rates: {} },
    funds: null,
    accounts: accounts.map((account) => ({ ...account, figuresReadAt: now })),
    inFlight: [],
    changes: [change],
    approved: [],
    ...more,
  });
  return verdict;
}

const january = (day: number): string => `2027-01-${String(day).padStart(2, '0')}`;
const noon = (day: number): string => `${january(day)}T12:00:00.000Z`;
/** One value per day of January, from the first day to the last. */
const daily = <T>(first: number, last: number, of: (day: string) => T): T[] =>
  Array.from({ length: last - first + 1 }, (_, n) => of(january(first + n)));
const spent = (first: number, last: number, minor: number) =>
  daily(first, last, (day) => ({ itemId: 'c1', day, minor }));
const rows = (first: number, last: number, maxMinor: number) =>
  daily(first, last, (day) => ({ day, maxMinor }));

const at = (day: number, previousMaxMinor: number) => ({ day: january(day), previousMaxMinor });

/** The verdict without the money it names. */
const said = (verdict: ReturnType<typeof ask>) => [verdict?.verdict, verdict?.reasons];

describe('found by the independent proof: a cut is no pass where the month may be used up', () => {
  // Google: 100 a day from 1 January, 200 spent on the 1st. On the 2nd the budget goes to 300: 200 + 2 x 300
  // on that day + 30 x 300 = 9,800, and that is the limit. The raise works at once.
  const LIMIT = 9_800;
  const raise = budget(100, 300);
  const before = anItem({ days: rows(1, 2, 100) });

  it('the raise fits exactly', () => {
    const account = anAccount({ limitMinor: LIMIT, items: [before], spend: spent(1, 1, 200) });
    const verdict = ask(noon(2), [account], aChange('google', raise));
    expect(said(verdict)).toEqual(['refused', ['no_end_day']]);
    expect(verdict?.worstCase?.accountMinor).toBe(LIMIT);
  });

  // To the 9th: 200 + 8 x 600 = 5,000. On the 10th 600, then a cut to 200, and Google counts 22 days anew:
  // 5,000 + 600 + 22 x 200 = 10,000 is over 9,800.
  const spend = [...spent(1, 1, 200), ...spent(2, 9, 600)];
  const cut = aChange('google', budget(300, 200));

  it('a raise that was confirmed two days late, then a cut', () => {
    const { days, ...rest } = itemAfter(before, raise, {
      sentAt: noon(2),
      confirmedAt: noon(4),
      platform: 'google',
      timeZone: 'UTC',
    });
    const item = { ...rest, days: [...days, ...rows(5, 10, 300)] };
    const account = anAccount({ limitMinor: LIMIT, items: [item], spend });
    expect(said(ask(noon(10), [account], cut))).toEqual(['refused', ['no_end_day', 'month_cap']]);
  });

  it('a raise that is on its way for eight days, then a cut', () => {
    const item = { ...before, days: [...rows(1, 1, 100), ...rows(2, 10, 300)] };
    const account = anAccount({ limitMinor: LIMIT, items: [item], spend });
    const inFlight = [{ ...aChange('google', raise), key: 'raise' }];
    expect(
      said(ask(noon(10), [account], aChange('google', budget(100, 99)), { inFlight })),
    ).toEqual(['refused', ['no_end_day', 'month_cap']]);
  });

  // A cut from 300 to 100 on the 10th never costs more than leaving it. Whether that is enough to pass without
  // the caps depends on what is known of the last change; the limit of 0 shows which of the two it was.
  const passes = (item: Partial<GuardItem>, inFlight: Change[] = []) => {
    const running = anItem({ dailyMinor: 300, days: rows(1, 10, 300), ...item });
    const asked = anAccount({ limitMinor: 0, items: [running], spend });
    return (
      ask(noon(10), [asked], aChange('google', budget(300, 100)), { inFlight })?.verdict ===
      'allowed'
    );
  };
  const raised = [...rows(1, 4, 100), ...rows(5, 10, 300)];

  it.each<[string, Partial<GuardItem>, boolean]>([
    ['no change this month', {}, true],
    ['a raise known to have worked on the 5th', { days: raised, since: at(5, 100) }, true],
    ['a cut known to have worked on the 5th', { since: at(5, 300), dailyMinor: 299 }, true],
    ['an amount over the row of its day', { days: raised, since: at(5, 301) }, false],
    ['an amount as high as the budget', { days: raised, since: at(5, 300) }, false],
    ['the day before has the higher row', { since: at(5, 100) }, false],
    ['a change on the first day of the month', { since: at(1, 100) }, false],
    ['a change of the month before', { since: { day: '2026-12-31', previousMaxMinor: 900 } }, true],
  ])('%s', (_, item, isPass) => {
    expect(passes(item)).toBe(isPass);
  });

  it('a paused campaign is in doubt only when its start is on its way', () => {
    const idle = { status: 'paused' as const, since: at(1, 100) };
    expect(passes(idle)).toBe(true);
    const start: ChangeAction = {
      kind: 'set_status',
      objectId: 'c1',
      planKey: null,
      status: 'active',
    };
    const inFlight = [{ ...aChange('google', start), key: 'start' }];
    expect(passes(idle, inFlight)).toBe(false);
  });

  it('a week that began before the rows do', () => {
    // TikTok's week began on Sunday 31 January; it is 2 February
    const verdictFrom = (from: string) => {
      const days = ['2027-01-31', '2027-02-01', '2027-02-02']
        .filter((day) => day >= from)
        .map((day) => ({ day, maxMinor: 300 }));
      const items = [anItem({ dailyMinor: 300, days })];
      const account = anAccount({ platform: 'tiktok', limitMinor: 0, from, items });
      return ask('2027-02-02T12:00:00.000Z', [account], aChange('tiktok', budget(300, 100)));
    };
    expect(verdictFrom('2027-01-31')?.verdict).toBe('allowed');
    expect(verdictFrom('2027-02-01')?.reasons).toContain('month_cap');
  });

  it('a first end day on its way at Meta, which allows a week more with one', () => {
    const end = { kind: 'set_end_day', objectId: 'c1', fromDay: null, toDay: january(20) } as const;
    const items = [anItem({ dailyMinor: 300, days: rows(1, 10, 300) })];
    const account = anAccount({ platform: 'meta', limitMinor: 0, items });
    const cut = aChange('meta', budget(300, 100));
    expect(ask(noon(10), [account], cut)?.verdict).toBe('allowed');
    const inFlight = [{ ...aChange('meta', end), key: 'end' }];
    expect(ask(noon(10), [account], cut, { inFlight })?.reasons).toContain('month_cap');
  });

  it('a pause is never held back by it', () => {
    const item = anItem({ dailyMinor: 300, days: rows(1, 10, 300) });
    const account = anAccount({ limitMinor: 0, items: [item], spend });
    const inFlight = [{ ...aChange('google', raise), key: 'raise' }];
    const pause: ChangeAction = {
      kind: 'set_status',
      objectId: 'c1',
      planKey: null,
      status: 'paused',
    };
    expect(ask(noon(10), [account], aChange('google', pause), { inFlight })?.verdict).toBe(
      'allowed',
    );
  });
});

describe('found by the independent proof: a start in a month that others have left', () => {
  // 31 January at 10:30 UTC: Pago Pago (UTC-11) has the 30th, Kiritimati (UTC+14) has 1 February. The total
  // of January cannot be summed any more (Q41.114), so nothing may start in it. That Google's month of 30.4 x
  // 100 = 3,040 is spent is Google's promise, and the watchdog does not count on it.
  const now = '2027-01-31T10:30:00.000Z';
  const start: ChangeAction = {
    kind: 'set_status',
    objectId: 'c1',
    planKey: null,
    status: 'active',
  };
  const older = anAccount({
    timeZone: 'Pacific/Pago_Pago',
    spend: spent(1, 16, 190),
    items: [anItem({ status: 'paused', endDay: '2027-02-20', days: rows(1, 16, 100) })],
  });
  const other = {
    id: 'a2',
    items: [anItem({ id: 'c2', status: 'paused', days: rows(1, 1, 100) })],
    spend: [{ itemId: 'c2', day: january(1), minor: 200 }],
  };

  it('is refused, though the allowance of its month is spent', () => {
    expect(
      said(
        ask(
          now,
          [older, anAccount({ ...other, timeZone: 'Pacific/Kiritimati' })],
          aChange('google', start),
        ),
      ),
    ).toEqual(['refused', ['total_cap']]);
  });

  it.each<[string, Partial<GuardItem>]>([
    ['its last day is over', { endDay: january(29) }],
    ['nothing is left of its budget for life', { lifetimeLeftMinor: 0 }],
  ])('is allowed when it cannot run: %s', (_, change) => {
    const [item] = older.items;
    const idle = { ...older, items: [anItem({ ...item, ...change })] };
    const accounts = [idle, anAccount({ ...other, timeZone: 'Pacific/Kiritimati' })];
    expect(said(ask(now, accounts, aChange('google', start)))).toEqual(['allowed', []]);
  });

  it('is allowed while both have the same month', () => {
    const both = [older, anAccount(other)];
    expect(said(ask(now, both, aChange('google', start)))).toEqual(['allowed', []]);
  });
});
