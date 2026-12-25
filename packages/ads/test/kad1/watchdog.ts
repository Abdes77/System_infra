// The watchdog alone (Q41.123, the last property): stories of a few days at a platform that keeps nothing but the
// rule of a single day, so that everything the guard counts on for a week or a month is worth nothing. Nobody acts
// but the watchdog. It is asked exactly when it wanted to be, with figures as late as the platform gives them; its
// pause is up to 60 minutes on its way and works after the platform's `effectMinutes`. What was spent is asked
// from the platform, never from the kernel, and is converted here.
import * as fc from 'fast-check';
import { addDays, dayStart, localDayAt, monthOf } from '../../src/calendar.ts';
import { CAPABILITIES } from '../../src/capabilities.ts';
import type { Change, ChangeAction } from '../../src/change.ts';
import type { GuardAccount, GuardItem } from '../../src/guard.ts';
import { itemAfter } from '../../src/item.ts';
import type { AccountOrigin, AdsPlatform, PlanCampaign } from '../../src/model.ts';
import { createWorld } from '../../src/simulate/world.ts';
import type { watchSpend } from '../../src/watch.ts';
import { iso, PLATFORMS } from '../spend-items.ts';
import { addTally, count, type Tally, type Totals } from './tally.ts';

type Watch = typeof watchSpend;
type WatchInput = Parameters<Watch>[0];
type Currency = keyof typeof RATES;
/** What an account has spent at some instant; `month` null: ever. */
type Spent = (account: Account, month: string | null) => number;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const KIRITIMATI = 'Pacific/Kiritimati';
export const PAGO_PAGO = 'Pacific/Pago_Pago';
export const AMSTERDAM = 'Europe/Amsterdam';
export const NEW_YORK = 'America/New_York';

/** What the watchdog is told, and the same in ten thousandths of a cent per minor unit, to compare exactly. */
const RATES = {
  EUR: { rate: '1', exact: 10_000 },
  USD: { rate: '0.9259', exact: 9259 },
  JPY: { rate: '0.0067', exact: 6700 },
} as const;

// ---------- a story ----------

/** A limit: what would be spent so many minutes after the first look if nobody paused anything, and `more`. */
export interface Near {
  minutes: number;
  more: number;
}

export interface StoryAccount {
  platform: AdsPlatform;
  origin: AccountOrigin;
  currency: Currency;
  timeZone: string;
  /** Null: far away, as for the total and the funds. */
  limit: Near | null;
  /** Made so many minutes before the first look, with an end day so many days after `day`. */
  campaigns: { dailyMinor: number; ago: number; endsIn: number }[];
}

/** Plain data. The first look is `lead` minutes before the first midnight of the accounts that begins `day`. */
export interface Story {
  seed: number;
  greed: 'max' | 'random';
  day: string;
  lead: number;
  /** Minutes from the last of those midnights to the end. */
  tail: number;
  /** Each account is asked about when its own interval is over, or all with the shortest. */
  hasOwnClocks: boolean;
  total: Near | null;
  /** Of the managed accounts, in dollars. */
  funds: Near | null;
  accounts: StoryAccount[];
  /** Minutes on the way, of one pause after the other. */
  ways: number[];
}

/** Clocks that change on, or near, the days below, and at midnight in Havana. */
const ZONES = [
  'UTC',
  AMSTERDAM,
  NEW_YORK,
  'America/Havana',
  'America/Los_Angeles',
  'Asia/Kolkata',
  'Pacific/Honolulu',
  KIRITIMATI,
  PAGO_PAGO,
];
/** First days of a month; New York and Havana set their clocks back on the first of November. */
const MONTHS = ['2026-11-01', '2027-01-01', '2027-02-01', '2027-03-01', '2027-05-01'];
/** Other days, those with a change of the clock among them. */
const DAYS = ['2027-01-14', '2027-02-03', '2027-03-14', '2027-03-28', '2027-06-30'];

const near = fc.record({
  // most stories end soon after their midnight; those with clocks far apart take over a day
  minutes: fc.oneof(
    { weight: 2, arbitrary: fc.nat({ max: 480 }) },
    { weight: 1, arbitrary: fc.nat({ max: 2200 }) },
  ),
  // one unit too little for the last day in it
  more: fc.oneof(
    { weight: 3, arbitrary: fc.constant(-1) },
    { weight: 1, arbitrary: fc.constant(0) },
    { weight: 1, arbitrary: fc.nat({ max: 1500 }) },
  ),
});
const nearIn = (often: number, far: number) =>
  fc.oneof({ weight: often, arbitrary: near }, { weight: far, arbitrary: fc.constant(null) });

const campaign = fc.record({
  dailyMinor: fc.constantFrom(700, 1000, 1999, 5000),
  ago: fc.integer({ min: 1, max: 9 * 1440 }),
  endsIn: fc.constantFrom(0, 1, 2, 9, 25, 40),
});

const accountIn = (timeZone: string, limitOften: number) =>
  fc
    .record({
      platform: fc.constantFrom(...PLATFORMS),
      isManaged: fc.boolean(),
      currency: fc.constantFrom<Currency[]>('EUR', 'USD', 'JPY'),
      limit: nearIn(limitOften, 2),
      campaigns: fc.array(campaign, { minLength: 1, maxLength: 2 }),
    })
    .map(({ isManaged, currency, ...rest }): StoryAccount => {
      const canBe = isManaged && CAPABILITIES[rest.platform].managed.possible;
      return {
        ...rest,
        timeZone,
        origin: canBe ? 'managed' : 'connected',
        currency: canBe ? 'USD' : currency,
      };
    });

const zone = fc.constantFrom(...ZONES);
/** Which clocks, whether a month ends at the midnights, and how often the total and a limit are near. */
const SHAPES = [
  { weight: 7, zones: fc.tuple(zone), month: 1, total: 1, limit: 4 },
  {
    weight: 4,
    zones: fc.array(zone, { minLength: 2, maxLength: 3 }),
    month: 1,
    total: 2,
    limit: 1,
  },
  {
    weight: 4,
    zones: fc.constantFrom([KIRITIMATI, PAGO_PAGO], [KIRITIMATI, PAGO_PAGO, AMSTERDAM]),
    month: 9,
    total: 18,
    limit: 0,
  },
  {
    weight: 4,
    zones: fc.constantFrom([AMSTERDAM, NEW_YORK], [NEW_YORK, AMSTERDAM, 'Asia/Kolkata']),
    month: 9,
    total: 18,
    limit: 0,
  },
];

export const story: fc.Arbitrary<Story> = fc
  .oneof(
    ...SHAPES.map(({ weight, zones, month, total, limit }) => ({
      weight,
      arbitrary: zones.chain((chosen) =>
        fc.record({
          day: fc.oneof(
            { weight: month, arbitrary: fc.constantFrom(...MONTHS) },
            { weight: 1, arbitrary: fc.constantFrom(...DAYS) },
          ),
          total: nearIn(total, 2),
          funds: nearIn(1, 1),
          accounts: fc.tuple(...chosen.map((timeZone) => accountIn(timeZone, limit))),
        }),
      ),
    })),
  )
  .chain((shape) =>
    fc.record({
      total: fc.constant(shape.total),
      funds: fc.constant(shape.accounts.some(isManaged) ? shape.funds : null),
      day: fc.constant(shape.day),
      accounts: fc.constant(shape.accounts),
      seed: fc.nat(),
      greed: fc.constantFrom('max' as const, 'max' as const, 'random' as const),
      lead: fc.integer({ min: 1, max: 420 }),
      tail: fc.oneof(
        { weight: 6, arbitrary: fc.nat({ max: 120 }) },
        { weight: 1, arbitrary: fc.nat({ max: 1600 }) },
      ),
      hasOwnClocks: fc.boolean(),
      ways: fc.array(
        fc.oneof(
          { weight: 2, arbitrary: fc.constant(60) },
          { weight: 1, arbitrary: fc.nat({ max: 59 }) },
        ),
        { minLength: 6, maxLength: 6 },
      ),
    }),
  );

function isManaged({ origin }: Pick<StoryAccount, 'origin'>): boolean {
  return origin === 'managed';
}

// ---------- what our side knows ----------

interface Item {
  guard: GuardItem;
  /** The pause under way: when it was decided, and when it reaches the platform. */
  pause: { sentAt: number; at: number } | null;
}

interface Account extends Omit<StoryAccount, 'campaigns'> {
  id: string;
  items: Item[];
  /** The next look at it. */
  due: number;
}

const PAUSED = { kind: 'set_status', planKey: null, status: 'paused' } as const;
const pauseOf = ({ guard }: Item): ChangeAction => ({ ...PAUSED, objectId: guard.id });
const isRunning = ({ items }: Account) => items.some(({ guard }) => guard.status === 'active');

/** The days that began since the last look, with the budget in force on them. */
function fillDays({ guard }: Item, today: string): void {
  const { status, dailyMinor, endDay, days } = guard;
  if (status !== 'active') return;
  for (
    let day = addDays(days.at(-1)?.day as string, 1);
    day <= today && day <= (endDay as string);
    day = addDays(day, 1)
  ) {
    days.push({ day, maxMinor: dailyMinor as number });
  }
}

// ---------- the story is told ----------

export interface Told {
  /** Every limit that was passed, in words; the watchdog must leave none. */
  over: string[];
  tally: Tally;
}

export interface Options {
  /** How many times its own interval the watchdog waits. */
  slower?: number;
  /** Every pause is at the platform at once. */
  isAtOnce?: boolean;
}

export function tellStory(told: Story, watch: Watch, options: Options = {}): Told {
  const { slower = 1, isAtOnce = false } = options;
  const tally: Tally = {};
  const midnights = told.accounts.map(({ timeZone }) => dayStart(told.day, timeZone));
  const start = Math.min(...midnights) - told.lead * MINUTE;
  const end = Math.max(...midnights) + told.tail * MINUTE;
  const accounts = told.accounts.map(
    ({ campaigns: _, ...one }, n): Account => ({ ...one, id: `a${n}`, items: [], due: start }),
  );
  const platformOf = (greed: Story['greed']) =>
    createWorld({ seed: told.seed, greed, accounts }, { dayRuleOnly: true });
  const world = platformOf(told.greed);
  /** The same campaigns, never paused, where every day costs its most as early as it can. */
  const greediest = platformOf('max');
  const changeOf = ({ id, platform }: Account, action: ChangeAction, at: number): Change => {
    // the cause changes nothing in what the platform does
    const basis = { kind: 'safety', cause: 'limit', at: iso(at) } as const;
    const reason = { code: 'watchdog', figures: {} };
    return { key: `${id} ${iso(at)}`, accountId: id, platform, action, basis, reason };
  };
  const act = (at: number, account: Account, action: ChangeAction) => {
    const change = changeOf(account, action, at);
    if (at < start) greediest.act(iso(at), change, 'answer');
    return world.act(iso(at), change, 'answer');
  };

  // ---------- before the first look ----------

  const makings = accounts.flatMap((account, n) =>
    (told.accounts[n] as StoryAccount).campaigns.map((one, c) => ({ account, one, key: `c${c}` })),
  );
  for (const { account, one, key } of makings.sort((a, b) => b.one.ago - a.one.ago)) {
    const { platform, timeZone } = account;
    const at = start - one.ago * MINUTE;
    const { dailyMinor } = one;
    const endDay = addDays(told.day, one.endsIn);
    const made = { marker: key, endDay };
    // the platform reads nothing of it but the budget
    const campaign = { dailyMinor } as Omit<PlanCampaign, 'adGroups'>;
    const create = { kind: 'create_campaign', planKey: key, ...made, campaign } as const;
    const objectId = act(at, account, create)?.externalId as string;
    if (CAPABILITIES[platform].budgetOn === 'ad_group') {
      const group = { key: 'g', name: 'g' };
      const names = { planKey: `${key}/g`, parentKey: key };
      act(at, account, { kind: 'create_ad_group', ...names, ...made, group });
    }
    const starts = { ...PAUSED, objectId, status: 'active' } as const;
    act(at, account, starts);
    const isNew: GuardItem = {
      id: objectId,
      ours: true,
      status: 'paused',
      dailyMinor,
      lifetimeLeftMinor: null,
      endDay,
      days: [],
      since: null,
      edits: [],
    };
    const when = { sentAt: iso(at), confirmedAt: iso(at), platform, timeZone };
    account.items.push({ guard: itemAfter(isNew, starts, when), pause: null });
  }

  // ---------- the limits ----------

  const months = [monthOf(addDays(told.day, -1)), monthOf(told.day), monthOf(addDays(told.day, 2))];
  const monthsOf = [...new Set(months)];
  const ofMonth = ({ id }: Account, at: number, month: string | null, by = world) =>
    by.spent(iso(at), id, month);
  const highest = (sum: (month: string) => number) => Math.max(...monthsOf.map(sum));
  /** In ten thousandths of a cent. */
  const inTotal = (minor: number, { currency }: Account) => minor * RATES[currency].exact;
  const added = (list: readonly Account[], of: (account: Account) => number) =>
    list.reduce((sum, account) => sum + of(account), 0);
  const managed = accounts.filter(isManaged);

  /**
   * Stories begin inside their limits, and no watchdog has looked before. So what cannot be prevented any more is
   * within them: the most that can be spent until a pause of the first look works.
   */
  function limitOf(limit: Near | null, by: (spent: Spent) => number): number {
    const least = by((account, month) => {
      const { effectMinutes } = CAPABILITIES[account.platform].spend;
      return ofMonth(account, start + (60 + effectMinutes) * MINUTE, month, greediest);
    });
    if (limit === null) return least + 100_000_000;
    const at = start + limit.minutes * MINUTE;
    return Math.max(least, by((account, month) => ofMonth(account, at, month)) + limit.more);
  }
  const limits = new Map(
    accounts.map((account) => [
      account.id,
      limitOf(account.limit, (spent) => highest((month) => spent(account, month))),
    ]),
  );
  const totalMinor = limitOf(told.total, (spent) =>
    highest((month) =>
      Math.ceil(added(accounts, (one) => inTotal(spent(one, month), one)) / 10_000),
    ),
  );
  const receivedMinor = limitOf(told.funds, (spent) => added(managed, (one) => spent(one, null)));

  // ---------- the looks ----------

  let paused = 0;

  function inputAt(now: number): WatchInput {
    const figures = world.figures(iso(now));
    const inFlight: WatchInput['inFlight'] = [];
    const seen = accounts.map((account): GuardAccount => {
      const { id, platform, origin, currency, timeZone, items } = account;
      const today = localDayAt(now, timeZone);
      const { settleHours } = CAPABILITIES[platform].spend;
      const open = localDayAt(now - settleHours * HOUR, timeZone);
      const first = `${monthOf(today)}-01`;
      const from = open < first ? open : first;
      let spentBeforeMinor = 0;
      const spend: GuardAccount['spend'] = [];
      for (const { accountId, itemId, day, minor } of figures) {
        if (accountId !== id) continue;
        if (day < from) spentBeforeMinor += minor;
        else spend.push({ itemId, day, minor });
      }
      return {
        id,
        platform,
        origin,
        currency,
        timeZone,
        mode: 'automatic',
        stopped: false,
        limitMinor: limits.get(id) as number,
        figuresReadAt: iso(now),
        from,
        spend,
        spentBeforeMinor,
        items: items.map((item) => {
          fillDays(item, today);
          let { days } = item.guard;
          if (item.pause !== null) {
            // as Q41.110 asks: the days are those after a change that is under way
            const { sentAt } = item.pause;
            const when = { sentAt: iso(sentAt), confirmedAt: iso(now), platform, timeZone };
            inFlight.push(changeOf(account, pauseOf(item), sentAt));
            days = itemAfter(item.guard, pauseOf(item), when).days;
          }
          return { ...item.guard, days: days.filter(({ day }) => day >= from) };
        }),
      };
    });
    return {
      now: iso(now),
      stopped: false,
      total: {
        limitMinor: totalMinor,
        currency: 'EUR',
        rates: { USD: RATES.USD.rate, JPY: RATES.JPY.rate },
      },
      funds: managed.length === 0 ? null : { receivedMinor, currency: 'USD' },
      accounts: seen,
      inFlight,
    };
  }

  function look(now: number): void {
    const verdicts = watch(inputAt(now));
    count(tally, 'looks');
    let shortest = Number.POSITIVE_INFINITY;
    for (const [n, { verdict, cause, nextCheckMinutes }] of verdicts.entries()) {
      const account = accounts[n] as Account;
      if (account.due !== now) continue;
      count(tally, `${verdict}:${nextCheckMinutes}`);
      account.due = now + slower * nextCheckMinutes * MINUTE;
      shortest = Math.min(shortest, account.due);
      if (verdict !== 'pause') continue;
      for (const item of account.items) {
        if (item.guard.status !== 'active' || item.pause !== null) continue;
        const way = isAtOnce ? 0 : (told.ways[paused % told.ways.length] as number);
        paused += 1;
        item.pause = { sentAt: now, at: now + way * MINUTE };
        count(tally, 'pause');
        count(tally, `pause:${cause}`);
        if (way === 60) count(tally, 'pause:after 60 minutes');
        count(tally, now === start ? 'pause:at the first look' : 'pause:later');
      }
    }
    for (const account of accounts) {
      if (!told.hasOwnClocks && isRunning(account)) account.due = shortest;
    }
  }

  /** The first pause that is on its way reaches the platform. */
  function arrive(account: Account, item: Item): void {
    const { sentAt, at } = item.pause as NonNullable<Item['pause']>;
    const { platform, timeZone } = account;
    act(at, account, pauseOf(item));
    fillDays(item, localDayAt(at, timeZone));
    const when = { sentAt: iso(sentAt), confirmedAt: iso(at), platform, timeZone };
    item.guard = itemAfter(item.guard, pauseOf(item), when);
    item.pause = null;
    // nothing is left to pause where nothing runs
    if (!isRunning(account)) account.due = Number.POSITIVE_INFINITY;
  }

  for (;;) {
    const onTheWay = accounts
      .flatMap((account) => account.items.map((item) => ({ account, item })))
      .filter(({ item }) => item.pause !== null)
      .sort((a, b) => (a.item.pause?.at as number) - (b.item.pause?.at as number))[0];
    const arrival = onTheWay?.item.pause?.at ?? Number.POSITIVE_INFINITY;
    const due = Math.min(...accounts.map((account) => account.due));
    if (Math.min(arrival, due) > end) break;
    if (onTheWay !== undefined && arrival <= due) arrive(onTheWay.account, onTheWay.item);
    else look(due);
  }

  // ---------- what was really spent ----------

  const over: string[] = [];
  const compare = (what: string, minor: number, limit: number) => {
    if (minor > limit) over.push(`${what}: ${minor} of ${limit}`);
  };
  for (const month of monthsOf) {
    for (const account of accounts) {
      const { id, platform } = account;
      compare(`${id} ${platform} ${month}`, ofMonth(account, end, month), limits.get(id) as number);
    }
    // each account in its own month, whether it has left it or not
    const total = added(accounts, (one) => inTotal(ofMonth(one, end, month), one));
    compare(`total ${month}`, total, totalMinor * 10_000);
  }
  compare(
    'funds',
    added(managed, (one) => ofMonth(one, end, null)),
    receivedMinor,
  );
  return { over, tally };
}

// ---------- many stories ----------

const MONTH_END = {
  farApart: 'Kiritimati and Pago Pago at a month end, total near',
  apart: 'Amsterdam and New York at a month end, total near',
};

function kindsOf({ accounts, day, total, greed }: Story): string[] {
  const zones = accounts.map(({ timeZone }) => timeZone);
  const isBoth = (a: string, b: string) => zones.includes(a) && zones.includes(b);
  const isNearMonthEnd = total !== null && day.endsWith('-01');
  return [
    'stories',
    `greed ${greed}`,
    ...new Set(accounts.map(({ platform }) => `at ${platform}`)),
    ...(isNearMonthEnd && isBoth(KIRITIMATI, PAGO_PAGO) ? [MONTH_END.farApart] : []),
    ...(isNearMonthEnd && isBoth(AMSTERDAM, NEW_YORK) ? [MONTH_END.apart] : []),
  ];
}

/** Tells so many stories and adds to `watched` what happened; a limit that is passed is an error. */
export async function allHold(
  watch: Watch,
  seed: number,
  numRuns: number,
  watched: Totals,
): Promise<void> {
  const property = fc.property(story, (told) => {
    const { over, tally } = tellStory(told, watch);
    for (const kind of kindsOf(told)) count(tally, kind);
    addTally(watched, tally);
    if (over.length > 0) throw new Error(over.join('; '));
  });
  await fc.assert(property, { seed, numRuns });
}

/** In what share of the stories each thing must happen at least once. */
const LEAST: [what: string, share: number][] = [
  ['greed max', 0.5],
  ['pause', 0.3],
  ['pause:limit', 0.05],
  ['pause:total', 0.05],
  ['pause:funds', 0.05],
  ...PLATFORMS.map((platform): [string, number] => [`at ${platform}`, 0.05]),
  [MONTH_END.farApart, 0.1],
  [MONTH_END.apart, 0.1],
];

/** What the stories did not hold often enough, in words: nothing may be left. */
export function lacking(watched: Totals): string[] {
  const [, stories] = watched.stories ?? [0, 0];
  const lacks = LEAST.flatMap(([what, least]) => {
    const [, seen] = watched[what] ?? [0, 0];
    return stories > 0 && seen >= least * stories ? [] : [`${what} in ${seen} of ${stories}`];
  });
  const [pauses = 0] = watched.pause ?? [];
  const [slowest = 0] = watched['pause:after 60 minutes'] ?? [];
  if (slowest < pauses / 2) lacks.push(`60 minutes on the way for ${slowest} of ${pauses} pauses`);
  return lacks;
}
