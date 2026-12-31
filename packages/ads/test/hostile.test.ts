// @vitest-environment node
// Hostile input for every function the package gives out: nothing throws where the design says it does not,
// nothing takes a second, and no figure is wrong. The years 0001 and 9999, the largest amounts, thousands of
// items and rows, empty lists, doubled ids, zones and texts that are none, and everything frozen.
import { describe, expect, it } from 'vitest';
import type {
  AdsPlatform,
  Change,
  ChangeAction,
  GuardAccount,
  GuardInput,
  GuardItem,
} from '../src/index.ts';
import * as ads from '../src/index.ts';
import { deepFreeze } from './guard-inputs.ts';
import { aCampaign, aContext, anAd, anAdGroup, aPlan, liveOf } from './plans.ts';

const NOW = '2027-01-15T12:00:00.000Z';
const MAX = Number.MAX_SAFE_INTEGER;
const PLATFORMS: AdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
/** The type knows six; data from outside may not. */
const OTHER = 'other' as AdsPlatform;
const many = <T>(count: number, of: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, n) => of(n));

const STRANGE_TEXTS = [
  '',
  ' ',
  '\u0000',
  '\ud800',
  '__proto__',
  'constructor',
  '😀'.repeat(300),
  'x'.repeat(100_000),
];
const STRANGE_DAYS = ['0001-01-01', '0000-01-01', '9999-12-31', '2027-02-30', 'soon', ''];
const STRANGE_NUMBERS = [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, MAX, 1e308];

function anItem(change: Partial<GuardItem> = {}): GuardItem {
  return {
    id: 'c1',
    ours: true,
    status: 'active',
    dailyMinor: 1000,
    lifetimeLeftMinor: null,
    endDay: '2027-01-25',
    days: [
      { day: '2027-01-14', maxMinor: 1000 },
      { day: '2027-01-15', maxMinor: 1000 },
    ],
    since: null,
    edits: [],
    ...change,
  };
}

function anAccount(change: Partial<GuardAccount> = {}): GuardAccount {
  return {
    id: 'a1',
    platform: 'google',
    origin: 'managed',
    currency: 'EUR',
    timeZone: 'Europe/Amsterdam',
    mode: 'automatic',
    stopped: false,
    limitMinor: 1_000_000,
    figuresReadAt: NOW,
    from: '2027-01-01',
    spend: [{ itemId: 'c1', day: '2027-01-14', minor: 900 }],
    spentBeforeMinor: 100,
    items: [anItem()],
    ...change,
  };
}

const ACTIONS: ChangeAction[] = [
  { kind: 'set_budget', objectId: 'c1', fromMinor: 1000, toMinor: 1200 },
  { kind: 'set_status', objectId: 'c1', planKey: null, status: 'active' },
  { kind: 'set_end_day', objectId: 'c1', fromDay: '2027-01-25', toDay: '2027-01-27' },
];
const changeOf = (action: ChangeAction, key: string = action.kind): Change => ({
  key,
  accountId: 'a1',
  platform: 'google',
  action,
  basis: { kind: 'staff', requestId: 'r1' },
  reason: { code: 'case', figures: {} },
});

function aState(change: Partial<GuardInput> = {}): GuardInput {
  return {
    now: NOW,
    stopped: false,
    total: { limitMinor: 2_000_000, currency: 'EUR', rates: {} },
    funds: { receivedMinor: 5_000_000, currency: 'EUR' },
    accounts: [anAccount()],
    inFlight: [],
    changes: ACTIONS.map((action) => changeOf(action)),
    approved: [],
    ...change,
  };
}

const isFigure = (minor: number | null) =>
  minor === null || (Number.isSafeInteger(minor) && minor >= 0);

function inTime<T>(what: string, run: () => T): T {
  const began = performance.now();
  const answer = run();
  const ms = performance.now() - began;
  if (ms > 1000) expect.fail(`${what} took ${ms} ms`);
  return answer;
}

/** Asks everything that takes a state, frozen; what each answers must have its form. */
function askAll(what: string, change: Partial<GuardInput>) {
  const input = deepFreeze(aState(change));
  const verdicts = inTime(`guardChanges, ${what}`, () => ads.guardChanges(input));
  const worst = inTime(`worstCase, ${what}`, () => ads.worstCase(input));
  const watched = inTime(`watchSpend, ${what}`, () => ads.watchSpend(input));
  const largest = inTime(`largestBudget, ${what}`, () => ads.largestBudget(input, 'a1', 'c1'));
  const until = inTime(`fundedUntil, ${what}`, () => ads.fundedUntil(input));
  const effects = inTime(`spendEffect, ${what}`, () =>
    input.changes.map((asked) => ads.spendEffect(input, asked)),
  );
  const figures = [
    largest,
    ...verdicts.flatMap(({ worstCase }) => Object.values(worstCase ?? {})),
    ...Object.values(worst).flatMap((cost) => Object.values(cost ?? {})),
    ...watched.flatMap((one) => [one.knownMinor, one.couldComeMinor]),
  ];
  const isRight =
    figures.every(isFigure) &&
    verdicts.length === input.changes.length &&
    effects.every((effect) => ['lowers', 'raises', 'neither'].includes(effect)) &&
    watched.length === input.accounts.length &&
    (until === null || /^\d{4}-\d\d-\d\d$/.test(until));
  if (!isRight) expect.fail(`${what}: ${JSON.stringify({ figures, verdicts, watched, until })}`);
  return { verdicts, worst, watched, largest, until };
}

/**
 * Nothing can be worked out for the account: no figure, a pause, and no raise. `lower` names the changes that
 * lower something here (from a budget without end, to a day before the end day), which stay allowed.
 */
function expectClosed(what: string, change: Partial<GuardInput>, ...lower: ChangeAction['kind'][]) {
  const { verdicts, worst, watched, until } = askAll(what, change);
  const allowed = verdicts.filter(({ verdict }) => verdict !== 'refused').map(({ key }) => key);
  const said = [allowed, worst.a1, watched[0]?.verdict, until];
  expect([what, ...said]).toEqual([what, lower, null, 'pause', null]);
}

it('every function the package gives out is asked here', () => {
  const given = Object.entries(ads).filter(([, value]) => typeof value === 'function');
  const states = ['fundedUntil', 'guardChanges', 'largestBudget', 'watchSpend', 'worstCase'];
  states.push('spendEffect');
  const budgets = ['itemAfter', 'largestDaily', 'largestMovableDaily'];
  const plans = ['checkPlan', 'planChanges', 'planHash', 'planVersionProblems'];
  const texts = ['changeKey', 'landingUrl', 'objectMarker', 'parseLanding'];
  expect(given.map(([name]) => name).sort()).toEqual(
    [...states, ...budgets, ...plans, ...texts].sort(),
  );
});

describe('a state', () => {
  it('that is sound is answered', () => {
    const { verdicts, worst, until } = askAll('sound', {});
    expect(verdicts.map(({ verdict }) => verdict)).toEqual(['allowed', 'allowed', 'allowed']);
    expect(worst.a1).not.toBeNull();
    expect(until).toBe('2027-02-19');
  });

  it.each(PLATFORMS)('in the years 0001 and 9999 at %s', (platform) => {
    for (const [day, timeZone] of [
      ['0001-01-01', 'Pacific/Pago_Pago'],
      ['0001-12-31', 'UTC'],
      ['9999-01-01', 'UTC'],
      ['9999-12-31', 'Pacific/Kiritimati'],
    ] as const) {
      const now = `${day}T23:30:00.000Z`;
      const item = anItem({
        endDay: day,
        days: [{ day, maxMinor: 1000 }],
        since: { day, previousMaxMinor: 500 },
        edits: [now],
      });
      const from = `${day.slice(0, 7)}-01`;
      const spend = [{ itemId: 'c1', day, minor: 5 }];
      const account = { platform, timeZone, figuresReadAt: now, from, spend, items: [item] };
      const lower = day < '2027' ? [] : (['set_end_day'] as const);
      expectClosed(`${now} ${timeZone}`, { now, accounts: [anAccount(account)] }, ...lower);
    }
  });

  it('with texts, days, zones and amounts that are none', () => {
    const accounts: [string, Partial<GuardAccount>][] = [
      ...[...STRANGE_TEXTS, 'Mars/Phobos', '+25:00'].map(
        (timeZone): [string, Partial<GuardAccount>] => [`zone ${timeZone}`, { timeZone }],
      ),
      ...['0000-01-01', '2027-02-30', 'soon', ''].map((from): [string, Partial<GuardAccount>] => [
        `from ${from}`,
        { from },
      ]),
      ...STRANGE_NUMBERS.flatMap((minor): [string, Partial<GuardAccount>][] => [
        [`spent before ${minor}`, { spentBeforeMinor: minor }],
        [`spent ${minor}`, { spend: [{ itemId: 'c1', day: '2027-01-14', minor }] }],
        [`row ${minor}`, { items: [anItem({ days: [{ day: '2027-01-14', maxMinor: minor }] })] }],
      ]),
      ['doubled items', { items: [anItem(), anItem()] }],
      ['platform', { platform: OTHER }],
      ['platform of every object', { platform: 'constructor' as AdsPlatform }],
    ];
    for (const [what, change] of accounts) expectClosed(what, { accounts: [anAccount(change)] });
    for (const minor of STRANGE_NUMBERS) {
      const items = [anItem({ dailyMinor: minor })];
      const lower = minor > 1200 ? (['set_budget'] as const) : [];
      expectClosed(`budget ${minor}`, { accounts: [anAccount({ items })] }, ...lower);
    }
    expectClosed('doubled accounts', { accounts: [anAccount(), anAccount()] });
    for (const now of STRANGE_DAYS.filter((day) => !/^(0001|9999)/.test(day))) {
      expectClosed(`now ${now}`, { now });
    }
  });

  it('with strange changes, ids, limits, rates and funds', () => {
    for (const text of STRANGE_TEXTS) {
      askAll(`id ${text.slice(0, 9)}`, {
        accounts: [anAccount({ items: [anItem({ id: text })] })],
        inFlight: [changeOf({ ...ACTIONS[0], objectId: text } as ChangeAction, text)],
        total: { limitMinor: 1, currency: text, rates: { EUR: text } },
        approved: [text],
      });
    }
    for (const toDay of STRANGE_DAYS) {
      const move = { kind: 'set_end_day', objectId: 'c1', fromDay: null, toDay } as const;
      askAll(`to ${toDay}`, { inFlight: [changeOf(move, 'f')], changes: [changeOf(move)] });
    }
    for (const minor of STRANGE_NUMBERS) {
      const raise = {
        kind: 'set_budget',
        objectId: 'c1',
        fromMinor: 1000,
        toMinor: minor,
      } as const;
      const { verdicts } = askAll(`to ${minor}`, { changes: [changeOf(raise)] });
      expect([minor, verdicts[0]?.verdict]).toEqual([minor, 'refused']);
      askAll(`limits ${minor}`, {
        inFlight: [changeOf(raise, 'f')],
        total: { limitMinor: minor, currency: 'EUR', rates: {} },
        funds: { receivedMinor: minor, currency: 'EUR' },
      });
    }
  });

  it('with nothing in it', () => {
    const nothing = { accounts: [], changes: [], inFlight: [] };
    expect(askAll('empty', nothing)).toEqual({
      verdicts: [],
      worst: {},
      watched: [],
      largest: 0,
      until: null,
    });
    const { worst } = askAll('no items', { accounts: [anAccount({ items: [], spend: [] })] });
    expect(worst.a1).toEqual({ minor: 0, nextMinor: 0, untilEndMinor: 0 });
  });

  it('that ends in the year 9999 costs what it costs', () => {
    // from 1 February 2027, never touched: 2027 to 9999 is 7,973 years, less one month
    const untilEnd = (platform: AdsPlatform) => {
      const item = anItem({ endDay: '9999-12-31', days: [] });
      const [now, from] = ['2027-02-01T12:00:00.000Z', '2027-02-01'];
      const account = { platform, from, figuresReadAt: now, spend: [], items: [item] };
      return ads.worstCase(aState({ now, accounts: [anAccount(account)] })).a1?.untilEndMinor;
    };
    const months = 7973 * 12 - 1;
    expect(untilEnd('google')).toBe(months * 30_400);
    const days = (Date.UTC(9999, 11, 31) - Date.UTC(2027, 1, 1)) / 86_400_000 + 1;
    expect(untilEnd('microsoft')).toBe(days * 1000);
    expect(untilEnd('amazon')).toBe(days * 1000);
    // Monday 1 February 2027 begins the first week at TikTok on Sunday the 31st, before the rows do: six days
    // of 1,250. Then whole weeks of 7,000, and 9999-12-31 is a Friday, the sixth day: 6 x 1,250 is over 7,000
    const weeks = (days - 6 - 6) / 7;
    expect(untilEnd('tiktok')).toBe(7500 + weeks * 7000 + 7000);
  });

  it('that has a row long after its end day counts that day too', () => {
    const untilEnd = (days: GuardItem['days']) => {
      const items = [anItem({ days })];
      return ads.worstCase(aState({ accounts: [anAccount({ items })] })).a1?.untilEndMinor ?? 0;
    };
    const { days } = anItem();
    // at Google a day costs at most twice its budget
    const far = [...days, { day: '9999-12-30', maxMinor: 700 }];
    expect(untilEnd(far) - untilEnd(days)).toBe(1400);
  });

  it('of thousands of items', () => {
    const items = many(1000, (n) =>
      anItem({
        id: `c${n}`,
        dailyMinor: 1000 + n,
        endDay: n % 2 === 0 ? '9999-12-31' : '2027-01-25',
        days: [{ day: n % 3 === 0 ? '9999-12-31' : '2027-01-15', maxMinor: 1000 }],
      }),
    );
    const others = (['meta', 'microsoft'] as const).map((platform) =>
      anAccount({ id: platform, platform, origin: 'connected', items }),
    );
    const { worst } = askAll('3,000 items', { accounts: [anAccount({ items }), ...others] });
    expect(Object.values(worst)).not.toContain(null);
  });

  it('of thousands of rows, or of the largest amounts', () => {
    const day = (n: number) => new Date(Date.UTC(2027, 0, 15 - n)).toISOString().slice(0, 10);
    const rows = many(2000, (n) => ({ day: day(n), maxMinor: 100_000_000_000 }));
    const spend = many(2000, (n) => ({ itemId: 'c1', day: day(n), minor: 100_000_000_000 }));
    const items = [anItem({ dailyMinor: 100_000_000_000, days: rows })];
    const { verdicts } = askAll('2,000 rows', {
      accounts: [anAccount({ from: day(1999), spend, items })],
    });
    expect(verdicts[1]?.verdict).toBe('refused');
  });
});

describe('itemAfter, largestDaily and largestMovableDaily', () => {
  const at = (sentAt: string, confirmedAt = sentAt) =>
    ({ sentAt, confirmedAt, platform: 'google', timeZone: 'UTC' }) as const;
  const [raise] = ACTIONS as [ChangeAction];

  it('itemAfter answers in the first and the last year, and throws only a RangeError', () => {
    const item = deepFreeze(anItem({ days: [] }));
    for (const day of ['0001-01-02', '9999-12-30']) {
      const after = ads.itemAfter(item, raise, at(`${day}T12:00:00.000Z`));
      expect([after.dailyMinor, after.days]).toEqual([1200, [{ day, maxMinor: 1200 }]]);
    }
    const wrong = [
      at('soon'),
      at(''),
      at('9999-12-31T23:59:59.999Z'),
      { ...at(NOW), timeZone: 'Mars/Phobos' },
      // of 8,000 years of days not one row is written
      at('1970-01-01T00:00:00.000Z', '9999-12-30T00:00:00.000Z'),
    ];
    for (const when of wrong) {
      inTime(JSON.stringify(when), () => {
        expect(() => ads.itemAfter(item, raise, when)).toThrow(RangeError);
      });
    }
  });

  // 1,000 a day from Thursday 14 to Sunday 31 January, changed on the 15th: 18 days by the rule of a day where
  // months or no weeks count; else that rule for the 14th to the 16th and the 31st, and two whole weeks
  it.each<[AdsPlatform, number]>([
    ['google', 18 * 2000],
    ['microsoft', 18 * 2000],
    ['amazon', 18 * 2000],
    ['linkedin', 18 * 2000],
    ['meta', 4 * 1750 + 2 * 7250],
    ['tiktok', 4 * 1250 + 2 * 7000],
  ])(
    'the same value sent again and again at %s leaves an account that is read',
    (platform, minor) => {
      const same: ChangeAction[] = [
        { kind: 'set_budget', objectId: 'c1', fromMinor: 1000, toMinor: 1000 },
        { kind: 'set_end_day', objectId: 'c1', fromDay: '2027-02-10', toDay: '2027-02-10' },
      ];
      for (const action of same) {
        let item = anItem({ endDay: '2027-02-10', days: [] });
        for (let n = 0; n < 40; n += 1) {
          // each answer comes a day late
          const when = { sentAt: '2027-01-14T12:00:00.000Z', confirmedAt: NOW, platform };
          item = ads.itemAfter(item, action, { ...when, timeZone: 'Europe/Amsterdam' });
        }
        expect(item.since?.previousMaxMinor ?? 0).toBeLessThanOrEqual(100_000_000_000);
        const accounts = [anAccount({ platform, items: [item], spend: [] })];
        const { worst, verdicts } = askAll(`${platform} ${action.kind}`, { accounts });
        expect(worst.a1).not.toBeNull();
        expect(verdicts.flatMap(({ reasons }) => reasons)).not.toContain('unknown_budget');
        if (item.since === null) continue;
        expect(worst.a1?.minor).toBe(minor);
        // a cut can start the month or the week anew, so the caps judge it; at LinkedIn an end day leaves no week
        const cut = { kind: 'set_budget', objectId: 'c1', fromMinor: 1000, toMinor: 900 } as const;
        const tight = [anAccount({ platform, items: [item], spend: [], limitMinor: 0 })];
        const changes = [changeOf(cut)];
        const [told] = askAll('a cut', { accounts: tight, changes }).verdicts;
        expect(told?.reasons.includes('month_cap')).toBe(platform !== 'linkedin');
      }
    },
  );

  // the largest amount stands for a higher one only where 31 days of the highest budget are not over it
  const HIGH = 3_225_806_451;
  const highest: [where: string, change: Partial<GuardItem>, minor: number][] = [
    ['the budget', { days: [] }, HIGH],
    ['the budget of a paused item', { days: [], status: 'paused' }, HIGH],
    ['a day of another month', { days: [{ day: '2026-12-20', maxMinor: HIGH }] }, 1000],
    ['a day to come', { days: [{ day: '2027-01-16', maxMinor: HIGH }] }, 1000],
  ];
  it.each(highest)(
    'an amount too large to read is kept when %s is too high',
    (_, change, minor) => {
      const when = { sentAt: NOW, confirmedAt: NOW, platform: 'google', timeZone: 'UTC' } as const;
      const answers = [0, 1].map((more) => {
        const dailyMinor = minor === HIGH ? HIGH + more : minor;
        const days = change.days?.map(({ day, maxMinor }) => ({ day, maxMinor: maxMinor + more }));
        let item = anItem({ dailyMinor, ...change, days: days ?? [] });
        const action: ChangeAction = {
          kind: 'set_budget',
          objectId: 'c1',
          fromMinor: dailyMinor,
          toMinor: dailyMinor,
        };
        for (let n = 0; n < 20; n += 1) item = ads.itemAfter(item, action, when);
        const { worst } = askAll('too large', { accounts: [anAccount({ items: [item] })] });
        return [item.since?.previousMaxMinor, worst.a1 === null];
      });
      expect(answers[0]).toEqual([100_000_000_000, false]);
      expect(answers[1]?.[0]).toBeGreaterThan(100_000_000_000);
      expect(answers[1]?.[1]).toBe(true);
    },
  );

  it('another value after one sent again and again leaves an account that is read', () => {
    // all sent on the 14th and confirmed on the 15th, so each amount has room for the day between
    const at = {
      sentAt: '2027-01-14T12:00:00.000Z',
      confirmedAt: NOW,
      platform: 'google',
      timeZone: 'UTC',
    } as const;
    const set = (toMinor: number): ChangeAction => ({
      kind: 'set_budget',
      objectId: 'c1',
      fromMinor: 1000,
      toMinor,
    });
    let item = anItem({ endDay: '2027-02-10', days: [] });
    for (let n = 0; n < 20; n += 1) item = ads.itemAfter(item, set(1000), at);
    item = ads.itemAfter(item, set(1200), at);
    expect(item.since).toEqual({ day: '2027-01-15', previousMaxMinor: 100_000_000_000 });
    // the 14th to the 31st by the rule of a day
    const { worst } = askAll('another', { accounts: [anAccount({ items: [item], spend: [] })] });
    expect(worst.a1?.minor).toBe(18 * 2 * 1200);
  });

  it('an amount of `since` that is none is not made one', () => {
    const when = { sentAt: NOW, confirmedAt: NOW, platform: 'google', timeZone: 'UTC' } as const;
    for (const previousMaxMinor of [Number.NaN, Number.POSITIVE_INFINITY, 1e11 + 0.5]) {
      const item = anItem({ since: { day: '2027-01-15', previousMaxMinor } });
      const after = ads.itemAfter(item, ACTIONS[0] as ChangeAction, when);
      const { worst } = askAll('no amount', { accounts: [anAccount({ items: [after] })] });
      expect([after.since?.previousMaxMinor, worst.a1]).toEqual([previousMaxMinor, null]);
    }
  });

  it('the largest amount leaves it in doubt when the last change worked, also beside a row as high', () => {
    // the same was sent again and again on the 15th, then the largest budget, then 2,000
    const item = anItem({
      dailyMinor: 2000,
      days: [{ day: '2027-01-15', maxMinor: 100_000_000_000 }],
      since: { day: '2027-01-15', previousMaxMinor: 100_000_000_000 },
    });
    const accounts = [anAccount({ items: [item], spend: [] })];
    const cut = { kind: 'set_budget', objectId: 'c1', fromMinor: 2000, toMinor: 1900 } as const;
    const pause = { kind: 'set_status', objectId: 'c1', planKey: null, status: 'paused' } as const;
    const changes = [changeOf(cut), changeOf(pause)];
    const [told, paused] = askAll('a cut', { accounts, changes }).verdicts;
    expect(told?.reasons).toEqual(['month_cap', 'total_cap', 'funds']);
    expect(paused?.verdict).toBe('allowed');
  });

  it('the largest budgets are whole amounts, and 0 for what is none', () => {
    for (const platform of [...PLATFORMS, OTHER]) {
      for (const startDay of [...STRANGE_DAYS, '9998-12-31', '2027-01-15']) {
        for (const limitMinor of [...STRANGE_NUMBERS, 0, 1_000_000]) {
          const asked = { platform, limitMinor, spentThisMonthMinor: 0, startDay, moveBy: 7 };
          const both = [ads.largestDaily(asked), ads.largestMovableDaily(asked)];
          const isSound =
            platform !== OTHER &&
            /^(9998|2027-01)/.test(startDay) &&
            Number.isSafeInteger(limitMinor) &&
            limitMinor > 0;
          const isRight = both.every((minor) => isFigure(minor) && (isSound || minor === 0));
          if (!isRight) expect.fail(JSON.stringify([asked, both]));
        }
      }
    }
  });
});

describe('a plan', () => {
  const ctx = deepFreeze(aContext());
  const plan = deepFreeze(aPlan());
  const account = plan.campaigns[0]?.accountId as string;
  const changesOf = (of: typeof plan, live = liveOf(plan), endDay = '2027-02-14') =>
    ads.planChanges({
      planId: 'plan-1',
      version: 2,
      plan: of,
      live,
      endDays: { [account]: endDay },
    });

  const circle: Record<string, unknown> = {};
  circle.self = circle;
  const deep = many(50_000, (n) => n).reduce<object>((inner) => ({ inner }), {});
  const trap = new Proxy(
    {},
    {
      get() {
        throw new Error('trap');
      },
    },
  );
  const VALUES: unknown[] = [
    ...STRANGE_TEXTS,
    ...STRANGE_DAYS,
    ...STRANGE_NUMBERS,
    ...[null, undefined, 5n, Symbol('s'), () => 1, true, [], {}, circle, deep, trap],
  ];

  it('that is no plan has problems and is none', () => {
    for (const value of [...VALUES, many(100_000, () => ({}))]) {
      const told = inTime('checkPlan', () => ads.checkPlan(value, ctx));
      expect(told.plan).toBeNull();
      expect(told.problems.length).toBeGreaterThan(0);
    }
  });

  it('with a strange value in any one place never throws, nor what is done with it', () => {
    /** The plan again with another value at the n-th place. */
    const withAt = (n: number, value: unknown) => {
      let place = 0;
      const copy = (part: unknown): unknown => {
        if (place++ === n) return value;
        if (Array.isArray(part)) return part.map(copy);
        if (typeof part !== 'object' || part === null) return part;
        return Object.fromEntries(Object.entries(part).map(([name, of]) => [name, copy(of)]));
      };
      const made = copy(plan);
      return n < place ? made : null;
    };
    let accepted = 0;
    for (let n = 1; ; n += 1) {
      if (withAt(n, null) === null) break;
      // each place gets some of them, and each of them comes to many places
      for (let k = n % 8; k < VALUES.length; k += 8) {
        const told = ads.checkPlan(withAt(n, VALUES[k]), ctx);
        if (told.plan === null) {
          if (told.problems.length === 0) expect.fail(`no plan and no problem at ${n}, ${k}`);
          continue;
        }
        expect(ads.planHash(told.plan)).toMatch(/^[0-9a-f]{64}$/);
        ads.planVersionProblems(plan, told.plan);
        ads.planVersionProblems(told.plan, plan);
        if (told.problems.some(({ severity }) => severity === 'error')) continue;
        accepted += 1;
        changesOf(told.plan);
      }
    }
    expect(accepted).toBeGreaterThan(0);
  });

  it('against objects that run with strange texts, days and amounts', () => {
    const live = liveOf(plan);
    for (const [n, one] of live.entries()) {
      for (const text of STRANGE_TEXTS) {
        changesOf(plan, live.with(n, { ...one, externalId: text, marker: text, planKey: text }));
      }
      for (const day of STRANGE_DAYS) changesOf(plan, live.with(n, { ...one, endDay: day }));
      for (const minor of STRANGE_NUMBERS) {
        changesOf(plan, live.with(n, { ...one, dailyMinor: minor }));
      }
    }
    // an amount that is none is an unknown budget
    const [campaign] = live as [(typeof live)[number]];
    const unknown = live.with(0, { ...campaign, dailyMinor: Number.NaN });
    expect(changesOf(plan, unknown)).toEqual(
      changesOf(plan, live.with(0, { ...campaign, dailyMinor: null })),
    );
    // doubled, none, and an end day in the last year
    changesOf(plan, [...live, ...live]);
    const [made] = changesOf(plan, [], '9999-12-31').changes;
    expect(made?.action).toMatchObject({ kind: 'create_campaign', endDay: '9999-12-31' });
    expect(changesOf(plan, [], '0001-01-01').changes).toEqual([]);
  });

  it('of thousands of parts, and one of none', () => {
    const large = deepFreeze(
      aPlan({
        campaigns: many(20, (c) =>
          aCampaign({
            key: `c${c}`,
            adGroups: many(4, (g) =>
              anAdGroup({
                key: `g${g}`,
                keywords: many(60, (k) => ({ text: `roof ${k}`, match: 'exact' as const })),
                ads: many(2, (a) => anAd({ key: `a${a}` })),
              }),
            ),
          }),
        ),
      }),
    );
    const told = inTime('checkPlan', () => ads.checkPlan(large, ctx));
    expect(told.plan).toEqual(large);
    const live = liveOf(large);
    expect(live.length).toBeGreaterThan(4800);
    inTime('planChanges', () => {
      expect(changesOf(large, live)).toEqual({ changes: [], problems: [] });
    });
    expect(inTime('planVersionProblems', () => ads.planVersionProblems(large, large))).toEqual([]);
    const none = { ...plan, campaigns: [], leadForms: [] };
    expect(ads.checkPlan(none, ctx).plan).toBeNull();
    expect(ads.planVersionProblems(none, none)).toEqual([]);
    expect(changesOf(none, []).changes).toEqual([]);
  });
});

describe('addresses, keys and markers', () => {
  const TEXTS = [
    ...STRANGE_TEXTS,
    ...STRANGE_DAYS,
    'https://',
    'https://[::1',
    'javascript:alert(1)',
    `https://a.example/?${'gclid=x&'.repeat(50_000)}`,
    `https://a.example/?gclid=${'%'.repeat(5000)}`,
    'https://a.example/?gclid=%ff%fe&utm_source=%00&__proto__=1&constructor=2',
    `https://a.example/?utm_content=${'😀'.repeat(1500)}`,
  ];
  const marks = {
    platform: 'google',
    campaignMarker: 'aaaaaaaaaaaa',
    adMarker: 'bbbbbbbbbbbb',
  } as const;

  it('parseLanding never throws, landingUrl only a TypeError for what is no https address', () => {
    for (const text of [...TEXTS, null, undefined, 5, {}, Symbol('s')] as string[]) {
      const landing = inTime('parseLanding', () => ads.parseLanding(text));
      const values = [...Object.values(landing.utm), ...Object.values(landing.clickIds)];
      expect(values.every((value) => [...value].length <= 500)).toBe(true);
    }
    for (const text of TEXTS) {
      const isAddress = text.startsWith('https://a.example/');
      const mark = () => ads.landingUrl(text, marks);
      if (isAddress) expect(inTime('landingUrl', mark)).toContain('utm_content=bbbbbbbbbbbb');
      else expect(mark).toThrow(TypeError);
    }
  });

  it('a key and a marker have their form for any text, and another text has another one', () => {
    const texts = [...new Set(TEXTS)];
    const keys = texts.map((text) => {
      const pause = {
        kind: 'set_status',
        objectId: text,
        planKey: null,
        status: 'paused',
      } as const;
      return ads.changeKey(text, { kind: 'staff', requestId: text }, pause);
    });
    const markers = texts.map((text) => ads.objectMarker(text, text, text, text));
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    for (const marker of markers) expect(marker).toMatch(/^[a-z2-7]{12}$/);
    expect([new Set(keys).size, new Set(markers).size]).toEqual([texts.length, texts.length]);
  });
});
