// The histories of KAD1 (Q41.128): what happens to a tenant in 40 to 100 days, as plain JSON, so that a failing
// one can be shrunk, printed and kept as a case. `pipeline.ts` plays them. Here is only what comes from
// outside: people, payments, the platforms' answers, crashes. What the server does about it is not told here.
//
// `fast-check` draws numbers (`Raw...`) and `tell` makes the history of them, with instants and amounts. So a
// history is shrunk through its numbers: fewer accounts, campaigns and events, and rounder ones.
import * as fc from 'fast-check';
import { addDays, dayStart, firstDay, localDayAt, monthOf, weekStart } from '../../src/calendar.ts';
import type { AccountOrigin, AdsPlatform, Goal } from '../../src/index.ts';
import { CAPABILITIES } from '../../src/index.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;

// ---------- a history ----------

export const CRASH_POINTS = [
  'before_claim',
  'after_claim',
  'after_sending',
  'before_recording',
  'after_recording',
] as const;
export type CrashPoint = (typeof CRASH_POINTS)[number];

/** What becomes of one request. They are taken in turn, one for each request, and from the front again. */
export interface Fate {
  /** Minutes from the verdict to the platform; `lateWay` for a verdict in the last 150 minutes of a local day. */
  way: number;
  lateWay: number;
  /** On its way in the network: it arrives also when our side dies. Otherwise it waits in our own queue. */
  isGone: boolean;
  /** Minutes from the platform to the answer. */
  answer: number;
  /** `lost`: it worked, and nobody says so. `dropped`: it never arrives, and nobody says so. */
  kind: 'answer' | 'lost' | 'dropped' | 'refused';
  /** Seconds from the missing answer to the first look at the platform. */
  readAfter: number;
}

/** A campaign as a version of the plan wants it. */
export interface PlanLine {
  key: string;
  accountId: string;
  /**
   * `largest`, `movable`: that share of `largestDaily`, `largestMovableDaily` for the account's limit, asked when
   * the campaign is new in the plan. `now`: that share of the budget the version before gave it.
   */
  budget: { of: 'largest' | 'movable' | 'now'; perMille: number };
  startDay: string;
  /** When the runner may switch it on. */
  startAt: string;
  endDay: string | null;
  /** The highest price of a click: another one is a change that cannot be made in place. */
  maxClickMinor: number | null;
}

export type HistoryEvent = { at: string } & (
  | { kind: 'plan'; planId: string; goal: Goal; lines: PlanLine[] }
  /** `accountId` null: the whole tenant. */
  | { kind: 'stop' | 'go'; accountId: string | null }
  /** `accountId` null: the total. `limitMinor` null: none. */
  | { kind: 'limit'; accountId: string | null; limitMinor: number | null }
  | { kind: 'payment' | 'payment_failed'; minor: number }
  | { kind: 'refund' | 'dispute'; minor: number }
  /** `perMille` of the present budget; null: the largest that fits. `campaign` -1: one of a person. */
  | {
      kind: 'budget';
      by: 'policy' | 'staff';
      accountId: string;
      campaign: number;
      perMille: number | null;
    }
  | { kind: 'end_day'; accountId: string; campaign: number; days: number }
  | {
      kind: 'status';
      accountId: string;
      campaign: number;
      status: 'active' | 'paused' | 'removed';
    }
  /** The breaker tries a nearer end day before it pauses. */
  | { kind: 'brake'; accountId: string; campaign: number }
  /** For so many hours: no figures; no rate for the account's currency; a person's budget cannot be read. */
  | { kind: 'no_figures' | 'no_rate' | 'no_budget'; accountId: string; hours: number }
  /** The next time this point is reached, our side dies for so many minutes. */
  | { kind: 'crash'; point: CrashPoint; minutes: number }
  | { kind: 'dead'; days: number }
);

export interface HistoryAccount {
  id: string;
  platform: AdsPlatform;
  origin: AccountOrigin;
  currency: string;
  timeZone: string;
  mode: 'suggest' | 'approve' | 'automatic';
  limitMinor: number | null;
  /** When the tenant connects it. */
  joinsAt: string;
  /** Minutes from then to the first reading of its figures. */
  firstReadMinutes: number;
  /** The minute of the local day of the runner's daily work. */
  dailyMinute: number;
  /** End days that are set lie at most so many days ahead. */
  aheadDays: number;
  /** When a start or a moved end day does not fit: lower the budget, or let the campaign be. */
  whenRefused: 'lower' | 'leave';
  /** Campaigns of people, which nobody of us changes. */
  people: { dailyMinor: number; startDay: string; endDay: string | null }[];
}

export interface History {
  seed: number;
  greed: 'max' | 'random';
  startAt: string;
  endAt: string;
  /** False: the watchdog is dead from beginning to end. */
  hasWatchdog: boolean;
  /** `from` is so many days before the contract's day (Q41.110). */
  widerDays: number;
  readEveryMinutes: number;
  approveMinutes: number;
  total: { currency: string; limitMinor: number | null };
  funds: { currency: string; receivedMinor: number } | null;
  /** Currency of an account, month, how much of the total's currency one unit is. */
  rates: Record<string, Record<string, string>>;
  /** US cents to each currency, for the smallest budgets. */
  usdRates: Record<string, string>;
  accounts: HistoryAccount[];
  fates: Fate[];
  events: HistoryEvent[];
}

// ---------- what is drawn ----------

const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;
/** The zones of Q41.109 with the two of Q41.128. */
const ZONES = [
  'UTC',
  'America/New_York',
  'Europe/Amsterdam',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'America/Los_Angeles',
  'America/Phoenix',
  'America/Havana',
  'America/St_Johns',
  'Europe/London',
  'Asia/Beirut',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Apia',
] as const;
/** What one unit is in US dollars, and the digits. */
const CURRENCIES: Record<string, { usd: number; digits: number }> = {
  USD: { usd: 1, digits: 2 },
  EUR: { usd: 1.08, digits: 2 },
  JPY: { usd: 0.0067, digits: 0 },
  KWD: { usd: 3.25, digits: 3 },
  GBP: { usd: 1.27, digits: 2 },
};
const CODES = Object.keys(CURRENCIES);
/** The first day a history can begin on, and how many days later the last one begins. */
const FIRST_DAY = '2026-12-20';
const BEGINNINGS = 430;
/** The most budgets a month can cost, about; only the size of the limits hangs on it. */
const MONTH_BUDGETS = 38;

const int = (min: number, max: number) => fc.integer({ min, max });
type Drawn<A> = A extends fc.Arbitrary<infer T> ? T : never;
/** One of these, each as often as its weight says. */
function often<W extends [weight: number, arbitrary: fc.Arbitrary<unknown>][]>(
  ...weighted: W
): fc.Arbitrary<Drawn<W[number][1]>> {
  const all = weighted.map(([weight, arbitrary]) => ({ weight, arbitrary }));
  return fc.oneof(...all) as fc.Arbitrary<Drawn<W[number][1]>>;
}
const pick = <T>(...values: [weight: number, value: T][]): fc.Arbitrary<T> =>
  fc.oneof(...values.map(([weight, value]) => ({ weight, arbitrary: fc.constant(value) })));
const perMille = int(0, 999);

/** An instant: a kind of moment, which of them, and where in it. */
const when = fc.record({
  kind: pick(
    [4, 'any' as const],
    [3, 'day_end' as const],
    [3, 'month_end' as const],
    [1, 'week_end' as const],
    [1, 'clock' as const],
    [3, 'turn' as const],
  ),
  which: perMille,
  where: perMille,
});
type RawWhen = Drawn<typeof when>;

const line = fc.record({
  share: often([5, fc.constant(1000)], [2, int(850, 1100)], [2, int(200, 850)]),
  isMovable: fc.boolean(),
  start: often([2, fc.constant(null)], [1, when]),
  startsIn: int(0, 3),
  startMinute: int(0, 1439),
  runs: often([4, fc.constant(null)], [1, int(3, 60)]),
});

const person = fc.record({
  share: int(100, 900),
  since: int(1, 60),
  runs: often([4, fc.constant(null)], [1, int(20, 120)]),
});

const account = fc.record({
  platform: fc.constantFrom(...PLATFORMS),
  isManaged: pick([1, true], [1, false]),
  currency: int(0, CODES.length - 1),
  mode: pick([22, 'automatic' as const], [1, 'approve' as const], [1, 'suggest' as const]),
  hasLimit: pick([30, true], [1, false]),
  /** The smallest budget of the platform, times this in tenths. */
  size: fc.constantFrom(14, 20, 33, 170),
  joins: often([5, fc.constant(null)], [1, int(3, 40)]),
  firstRead: fc.constantFrom(0, 0, 5, 240, 1500),
  dailyMinute: often([1, int(0, 1439)], [1, int(1290, 1439)]),
  ahead: often([3, fc.constant(35)], [1, int(18, 34)]),
  whenRefused: fc.constantFrom('lower' as const, 'leave' as const),
  lines: fc.array(line, { minLength: 1, maxLength: 3, size: '-1' }),
  people: fc.array(person, { maxLength: 2 }),
});
type RawAccount = Drawn<typeof account>;

const change = fc.record({
  what: pick(
    [3, 'up' as const],
    [3, 'down' as const],
    [2, 'end' as const],
    [2, 'drop' as const],
    [1, 'drop_account' as const],
    [2, 'back' as const],
    [1, 'back_other' as const],
    [1, 'click' as const],
    [1, 'start_day' as const],
  ),
  which: int(0, 11),
  size: perMille,
});

const which = { who: int(0, 11), campaign: int(0, 3) };
const minutesDown = fc.constantFrom(0, 1, 3, 10, 59, 61, 90, 600);
const event = fc.record({
  when,
  what: often(
    [
      8,
      fc.record({
        kind: fc.constant('budget' as const),
        ...which,
        by: fc.constantFrom('policy' as const, 'staff' as const),
        to: often(
          [4, int(1020, 1300)],
          [2, int(1300, 4000)],
          [3, int(300, 980)],
          [1, int(1, 9)],
          [3, fc.constant(null)],
        ),
        /** The same once more after so many minutes. */
        again: often([3, fc.constant(null)], [1, int(0, 90)]),
      }),
    ],
    [3, fc.record({ kind: fc.constant('end_day' as const), ...which, days: int(-30, 45) })],
    [
      2,
      fc.record({
        kind: fc.constant('status' as const),
        ...which,
        status: pick([3, 'paused' as const], [4, 'active' as const], [1, 'removed' as const]),
        /** A pause is taken back after so many hours. */
        hours: int(0, 72),
      }),
    ],
    [2, fc.record({ kind: fc.constant('limit' as const), ...which, to: int(300, 2000) })],
    [1, fc.record({ kind: fc.constant('limit_gone' as const), ...which, hours: int(1, 72) })],
    [3, fc.record({ kind: fc.constant('plan' as const), changes: fc.array(change, few(1, 3)) })],
    [
      2,
      fc.record({
        kind: fc.constant('stop' as const),
        ...which,
        isAll: fc.boolean(),
        hours: int(1, 200),
      }),
    ],
    [2, fc.record({ kind: fc.constant('money' as const), ...which, size: perMille })],
    [2, fc.record({ kind: fc.constant('brake' as const), ...which })],
    [2, fc.record({ kind: fc.constant('no_figures' as const), ...which, hours: int(1, 90) })],
    [1, fc.record({ kind: fc.constant('no_rate' as const), ...which, hours: int(1, 72) })],
    [1, fc.record({ kind: fc.constant('no_budget' as const), ...which, hours: int(1, 72) })],
    [
      4,
      fc.record({
        kind: fc.constant('crash' as const),
        point: fc.constantFrom(...CRASH_POINTS),
        minutes: minutesDown,
      }),
    ],
    [
      1,
      fc.record({
        kind: fc.constant('dead' as const),
        days: often([2, int(1, 5)], [1, int(6, 40)]),
      }),
    ],
  ),
});
type RawEvent = Drawn<typeof event>;

function few(minLength: number, maxLength: number) {
  return { minLength, maxLength, size: 'max' as const };
}

/** A raise or a start while the accounts stand in two months; only told where they have several zones. */
const atTurn = fc.record({
  who: int(0, 11),
  campaign: int(0, 3),
  which: perMille,
  where: perMille,
  isStart: pick([3, false], [1, true]),
  isOlder: pick([3, true], [1, false]),
  to: often([2, int(1010, 1200)], [2, int(1200, 3000)]),
});

/**
 * A campaign changes, which makes room and begins its week or month anew, and soon after it another one of the account
 * takes that room, step by step. A guard that does not know of the new week gives more room than there is. Told of an
 * account at Meta or Google with several campaigns, where there is one.
 */
const room = fc.record({
  who: int(0, 11),
  campaign: int(0, 3),
  which: perMille,
  /** In the middle of a week, when a platform that spends early has spent most of it. */
  weekday: int(2, 5),
  minute: int(0, 1439),
  /** A lower budget; null: an end day that moves. */
  to: often([3, int(300, 900)], [1, fc.constant(null)]),
  days: int(-10, 10),
  hours: int(1, 36),
  /** Raises of the other one, an hour from each other; a small one alone fits what is wrongly free. */
  steps: fc.array(often([3, int(1010, 1150)], [1, int(1150, 1600)]), few(1, 4)),
});

const fate: fc.Arbitrary<Fate> = fc.record({
  way: pick([12, 0], [1, 60], [1, 59], [1, 7]),
  lateWay: often(
    [3, fc.constant(60)],
    [2, fc.constant(59)],
    [2, int(0, 60)],
    [2, fc.constant(0)],
    [1, int(61, 90)],
  ),
  isGone: fc.boolean(),
  answer: often([6, fc.constant(0)], [2, int(1, 5)], [1, int(6, 120)]),
  kind: pick(
    [14, 'answer' as const],
    [3, 'lost' as const],
    [2, 'dropped' as const],
    [1, 'refused' as const],
  ),
  readAfter: fc.constantFrom(0, 5, 30, 60, 120),
});

/** Which zones the accounts have, from the first account on in turn. */
const zones = fc.record({
  kind: pick(
    [6, 'one' as const],
    [4, 'amsterdam_new_york' as const],
    [4, 'kiritimati_pago_pago' as const],
    [4, 'two' as const],
    [4, 'three' as const],
  ),
  first: int(0, ZONES.length - 1),
  step: int(1, 4),
});

const raw = fc.record({
  seed: fc.nat({ max: 1_000_000 }),
  greed: pick([3, 'max' as const], [1, 'random' as const]),
  begins: int(0, BEGINNINGS),
  // most are short: two month ends are in them all the same, and the time of a history grows with its days
  days: often([4, int(40, 60)], [1, int(60, 100)]),
  wider: often([1, fc.constant(0)], [1, int(1, 7)]),
  readEvery: fc.constantFrom(480, 720, 960, 1200),
  approve: int(5, 2000),
  managedCurrency: int(0, CODES.length - 1),
  totalCurrency: pick([5, 0], [3, 1], [1, 2], [1, 3]),
  total: often([5, int(1000, 1600)], [6, int(500, 1000)], [1, fc.constant(null)]),
  /** The plans know the total. */
  knowsTotal: pick([2, true], [1, false]),
  funds: often([2, int(200, 1000)], [4, int(1000, 2500)]),
  payments: fc.array(
    fc.record({
      size: int(300, 1400),
      late: often([2, fc.constant(0)], [1, int(1, 15)]),
      isGood: pick([5, true], [1, false]),
    }),
    few(0, 3),
  ),
  rates: fc.array(int(-30, 30), few(6, 6)),
  zones,
  accounts: often(
    [6, fc.array(account, few(1, 1))],
    [8, fc.array(account, few(2, 2))],
    [3, fc.array(account, few(3, 3))],
    [1, fc.array(account, few(4, 4))],
  ),
  fates: fc.array(fate, few(5, 30)),
  events: fc.array(event, few(5, 22)),
  turns: fc.array(atTurn, few(1, 6)),
  /** In half of the histories the guard is alone (Q41.130); a shrunk history stays with or without it. */
  hasWatchdog: fc.noShrink(fc.boolean()),
  rooms: fc.array(room, few(0, 3)),
});
type Raw = Drawn<typeof raw>;

// ---------- the time ----------

const texts = new Map<number, string>();
/** The text of an instant; at every look the same few are asked for again and again. */
export function iso(ms: number): string {
  const known = texts.get(ms);
  if (known !== undefined) return known;
  const text = new Date(ms).toISOString();
  if (texts.size >= 2000) texts.clear();
  texts.set(ms, text);
  return text;
}
/** The earlier and the later of two days. */
export const firstOf = (a: string, b: string): string => [a, b].sort()[0] as string;
export const lastOf = (a: string, b: string): string => [a, b].sort()[1] as string;

const changesKnown = new Map<string, number[]>();

/** The first instants with another offset, of the days a history can lie in. */
function clockChanges(zone: string): number[] {
  const known = changesKnown.get(zone);
  if (known !== undefined) return known;
  const found: number[] = [];
  let day = FIRST_DAY;
  for (let n = 0; n < BEGINNINGS + 101; n += 1) {
    const next = addDays(day, 1);
    if (dayStart(next, zone) - dayStart(day, zone) !== DAY) found.push(dayStart(next, zone));
    day = next;
  }
  changesKnown.set(zone, found);
  return found;
}

interface Span {
  start: number;
  end: number;
}

const from = (share: number, low: number, high: number): number =>
  low + Math.floor((share * (high - low)) / 1000);
const pickOf = <T>(list: readonly T[], share: number): T | undefined =>
  list[Math.floor((share * list.length) / 1000)];

/** The first days of the months that begin inside the history, two days from its edges. */
function monthsIn({ start, end }: Span): string[] {
  const months: string[] = [];
  let month = monthOf(localDayAt(start + 2 * DAY, 'UTC'));
  const last = monthOf(localDayAt(end - 2 * DAY, 'UTC'));
  while (month < last) {
    month = monthOf(addDays(firstDay(month), 31));
    months.push(firstDay(month));
  }
  return months;
}

/** The first and the last midnight of these zones at the beginning of a month. */
function turnOf(first: string, timeZones: readonly string[]): Span {
  const midnights = timeZones.map((zone) => dayStart(first, zone));
  return { start: Math.min(...midnights), end: Math.max(...midnights) };
}

/** An instant of the kind that is asked, in the clock of `zone`; `all`: the zones of the tenant. */
function instantOf(raw: RawWhen, span: Span, zone: string, all: readonly string[]): number {
  const { kind, which, where } = raw;
  const any = from(which, span.start, span.end);
  const midnight = dayStart(addDays(localDayAt(any, zone), 1), zone);
  /** Minutes around a midnight. */
  const around = (at: number, before: number, after: number) =>
    at + from(where, -before, after) * MINUTE;
  switch (kind) {
    case 'any':
      return any;
    case 'day_end':
      return around(midnight, 150, 0);
    case 'week_end': {
      const sunday = weekStart(addDays(localDayAt(any, zone), 7), where % 2 === 0 ? 0 : 1);
      return around(dayStart(sunday, zone), 150, 10);
    }
    case 'clock': {
      const inside = clockChanges(zone).filter((at) => at > span.start && at < span.end);
      return around(pickOf(inside, which) ?? midnight, 240, 10);
    }
    default: {
      const first = pickOf(monthsIn(span), which);
      if (first === undefined) return around(midnight, 150, 0);
      const turn = turnOf(first, all);
      if (kind === 'turn' && turn.start < turn.end) return from(where, turn.start, turn.end);
      return around(dayStart(first, zone), 150, 30);
    }
  }
}

// ---------- the amounts ----------

const digitsOf = (code: string) => (CURRENCIES[code] as { digits: number }).digits;
const usdOf = (code: string) => (CURRENCIES[code] as { usd: number }).usd;
/** An amount of US cents in minor units of a currency, about. */
const fromCents = (cents: number, code: string): number =>
  Math.ceil(((cents / 100) * 10 ** digitsOf(code)) / usdOf(code));
/** At most 12 digits behind the point, as a rate has. */
const rateText = (rate: number): string => rate.toFixed(8);

const smallestCents = (platform: AdsPlatform): number => {
  const { kinds, minDailyUsdCents } = CAPABILITIES[platform];
  return minDailyUsdCents[kinds[0] as keyof typeof minDailyUsdCents] as number;
};

// ---------- a history from the numbers ----------

/** An event without its instant. */
type Untimed<E> = E extends { at: string } ? Omit<E, 'at'> : never;

interface Told {
  account: HistoryAccount;
  raw: RawAccount;
  /** About the most the limit is in US cents. */
  cents: number;
}

function zonesOf({ kind, first, step }: Raw['zones'], accounts: number): string[] {
  const at = (n: number) => ZONES[n % ZONES.length] as string;
  const [one, two, three] = [at(first), at(first + step), at(first + 2 * step)];
  const sets: Record<typeof kind, string[]> = {
    one: [one],
    amsterdam_new_york: ['Europe/Amsterdam', 'America/New_York'],
    kiritimati_pago_pago: ['Pacific/Kiritimati', 'Pacific/Pago_Pago'],
    two: [one, two],
    three: [one, two, three],
  };
  return Array.from({ length: accounts }, (_, n) => sets[kind][n % sets[kind].length] as string);
}

function tellAccount(raw: RawAccount, n: number, history: Raw, span: Span, timeZone: string): Told {
  const { platform, isManaged, lines, people, size, joins } = raw;
  const currency = CODES[isManaged ? history.managedCurrency : raw.currency] as string;
  const daily = (smallestCents(platform) * size) / 10;
  const persons = isManaged ? [] : people;
  const budgets = lines.length + persons.reduce((sum, { share }) => sum + share / 1000, 0);
  const cents = daily * budgets * MONTH_BUDGETS;
  // somebody else pays for a campaign of ours that is made later, so only a connected account comes later
  const joinsAt =
    isManaged || joins === null ? span.start : span.start + joins * DAY + 9 * 60 * MINUTE;
  const joinDay = localDayAt(joinsAt, timeZone);
  return {
    raw,
    cents,
    account: {
      id: `a${n + 1}`,
      platform,
      origin: isManaged ? 'managed' : 'connected',
      currency,
      timeZone,
      mode: raw.mode,
      limitMinor: raw.hasLimit ? fromCents(cents, currency) : null,
      joinsAt: iso(joinsAt),
      firstReadMinutes: isManaged ? 0 : raw.firstRead,
      dailyMinute: raw.dailyMinute,
      aheadDays: raw.ahead,
      whenRefused: raw.whenRefused,
      people: persons.map(({ share, since, runs }) => ({
        dailyMinor: fromCents((daily * share) / 1000, currency),
        startDay: addDays(joinDay, -since),
        endDay: runs === null ? null : addDays(joinDay, runs),
      })),
    },
  };
}

/** The plan's goal must be one that every platform in it has: Amazon has only sales, LinkedIn has none. */
function plansOf(accounts: readonly Told[]): { planId: string; goal: Goal; accounts: Told[] }[] {
  const isAmazon = ({ account }: Told) => account.platform === 'amazon';
  if (!accounts.some(isAmazon)) return [{ planId: 'p1', goal: 'visits', accounts: [...accounts] }];
  if (!accounts.some(({ account }) => account.platform === 'linkedin')) {
    return [{ planId: 'p1', goal: 'sales', accounts: [...accounts] }];
  }
  return [
    { planId: 'p1', goal: 'visits', accounts: accounts.filter((one) => !isAmazon(one)) },
    { planId: 'p2', goal: 'sales', accounts: accounts.filter(isAmazon) },
  ];
}

function tell(raw: Raw): History {
  const start = Date.parse(`${addDays(FIRST_DAY, raw.begins)}T06:00:00Z`);
  const span: Span = { start, end: start + raw.days * DAY };
  const zoneOf = zonesOf(raw.zones, raw.accounts.length);
  const told = raw.accounts.map((one, n) => tellAccount(one, n, raw, span, zoneOf[n] as string));
  const allZones = [...new Set(zoneOf)];

  const currency = CODES[raw.totalCurrency] as string;
  const allCents = told.reduce((sum, { cents }) => sum + cents, 0);
  const total = raw.total === null ? null : fromCents((allCents * raw.total) / 1000, currency);
  const managed = told.filter(({ account }) => account.origin === 'managed');
  const managedCurrency = CODES[raw.managedCurrency] as string;
  const paid = managed.reduce((sum, { cents }) => sum + cents, 0);
  const payment = (size: number) => fromCents((paid * size) / 1000, managedCurrency);

  const months: string[] = [];
  let month = monthOf(localDayAt(start - DAY, 'UTC'));
  for (let n = 0; n < 6; n += 1) {
    months.push(month);
    month = monthOf(addDays(firstDay(month), 31));
  }
  const rates: History['rates'] = {};
  for (const code of new Set(told.map(({ account }) => account.currency))) {
    if (code === currency) continue;
    const base = usdOf(code) / usdOf(currency);
    rates[code] = Object.fromEntries(
      months.map((one, n) => [one, rateText(base * (1 + (raw.rates[n] ?? 0) / 1000))]),
    );
  }

  const events: HistoryEvent[] = [];
  const add = (at: number, what: Untimed<HistoryEvent>) => {
    if (at >= start && at < span.end) events.push({ at: iso(at), ...what } as HistoryEvent);
  };

  // ---------- the plans ----------
  const fits = raw.knowsTotal ? Math.min(1000, raw.total ?? 1000) : 1000;
  let keys = 0;
  const linesOf = ({ account, raw: own }: Told, at: number): PlanLine[] =>
    own.lines.map((line) => {
      keys += 1;
      const { timeZone } = account;
      const today = localDayAt(at, timeZone);
      let startAt = dayStart(addDays(today, line.startsIn), timeZone) + line.startMinute * MINUTE;
      if (line.start !== null) {
        startAt = instantOf(line.start, { start: at, end: span.end }, timeZone, allZones);
      }
      startAt = Math.max(startAt, at);
      const startDay = localDayAt(startAt, timeZone);
      return {
        key: `c${keys}`,
        accountId: account.id,
        budget: {
          of: account.platform === 'google' && line.isMovable ? 'movable' : 'largest',
          perMille: Math.floor((line.share * fits) / (1000 * own.lines.length)),
        },
        startDay,
        startAt: iso(startAt),
        endDay: line.runs === null ? null : addDays(startDay, line.runs),
        maxClickMinor: null,
      };
    });
  /** Of each plan the lines of the last version that can be saved, and those that were left out. */
  const plans = plansOf(told).map((plan) => ({
    ...plan,
    lines: [] as PlanLine[],
    left: [] as PlanLine[],
  }));
  const addVersion = (at: number, { planId, goal }: (typeof plans)[number], lines: PlanLine[]) => {
    if (lines.length > 0) add(at, { kind: 'plan', planId, goal, lines });
  };
  /** From the second version on a budget is told by the one before. */
  const kept = (lines: PlanLine[]): PlanLine[] =>
    lines.map((one) => ({ ...one, budget: { of: 'now', perMille: 1000 } }));

  type Timed = { at: number; play: () => void };
  const timed: Timed[] = [];
  for (const plan of plans) {
    for (const one of plan.accounts) {
      const joinsAt = Date.parse(one.account.joinsAt);
      const at = joinsAt === start ? start + 5 * MINUTE : joinsAt + 30 * MINUTE;
      timed.push({
        at,
        play: () => {
          const added = linesOf(one, at);
          addVersion(at, plan, [...kept(plan.lines), ...added]);
          plan.lines = [...plan.lines, ...added];
        },
      });
    }
  }
  const mend = (changes: Extract<RawEvent['what'], { kind: 'plan' }>['changes'], at: number) => {
    const plan = plans[(changes[0]?.which ?? 0) % plans.length] as (typeof plans)[number];
    let lines = kept(plan.lines);
    let left = [...plan.left];
    /** It cannot be saved, so what comes later knows nothing of it. */
    let isWrong = false;
    for (const { what, which, size } of changes) {
      const n = which % Math.max(1, lines.length);
      const one = lines[n];
      const set = (more: Partial<PlanLine>) => {
        if (one !== undefined) lines[n] = { ...one, ...more };
      };
      const drop = (goes: (line: PlanLine) => boolean) => {
        if (lines.every(goes)) return;
        left = [...left, ...lines.filter(goes)];
        lines = lines.filter((line) => !goes(line));
      };
      const comesBack = left[which % Math.max(1, left.length)];
      if (what === 'up') set({ budget: { of: 'now', perMille: 1000 + size } });
      if (what === 'down') set({ budget: { of: 'now', perMille: 300 + from(size, 0, 690) } });
      if (what === 'end' && one !== undefined) {
        const today = localDayAt(
          at,
          told.find(({ account }) => account.id === one.accountId)?.account.timeZone ?? 'UTC',
        );
        const endDay = addDays(today, from(size, -5, 40));
        set({ endDay: size % 5 === 0 ? null : lastOf(endDay, one.startDay) });
      }
      if (what === 'drop') drop((line) => line === one);
      if (what === 'drop_account') drop((line) => line.accountId === one?.accountId);
      if ((what === 'back' || what === 'back_other') && comesBack !== undefined) {
        left = left.filter((line) => line !== comesBack);
        const isOther = what === 'back_other';
        lines = [...lines, { ...comesBack, ...(isOther ? { maxClickMinor: 200 + size } : {}) }];
        if (isOther) isWrong = true;
      }
      if (what === 'click' && one !== undefined) {
        set({ maxClickMinor: 200 + size });
        isWrong = true;
      }
      if (what === 'start_day' && one !== undefined) {
        set({ startDay: addDays(one.startDay, 200) });
        isWrong = true;
      }
    }
    addVersion(at, plan, lines);
    if (!isWrong) Object.assign(plan, { lines, left });
  };

  // ---------- everything else ----------
  const accountOf = (who: number) => told[who % told.length] as Told;
  const tellEvent = ({ when: at, what }: RawEvent): void => {
    const one = accountOf('who' in what ? what.who : 0);
    const { id: accountId, timeZone, limitMinor } = one.account;
    const ms = instantOf(at, span, timeZone, allZones);
    const campaign = 'campaign' in what ? what.campaign : 0;
    const later = (hours: number) => ms + hours * 60 * MINUTE;
    const isTotal = 'who' in what && what.who >= 9;
    switch (what.kind) {
      case 'plan':
        timed.push({ at: ms, play: () => mend(what.changes, ms) });
        break;
      case 'budget': {
        const event = {
          kind: 'budget',
          by: what.by,
          accountId,
          campaign,
          perMille: what.to,
        } as const;
        // people's campaigns are touched by mistake only
        const isPeople = what.who === 11 && one.account.people.length > 0;
        add(ms, isPeople ? { ...event, campaign: -1 } : event);
        if (what.again !== null) add(ms + what.again * MINUTE, event);
        break;
      }
      case 'end_day':
        add(ms, { kind: 'end_day', accountId, campaign, days: what.days });
        break;
      case 'status':
        add(ms, { kind: 'status', accountId, campaign, status: what.status });
        if (what.status === 'paused') {
          add(later(what.hours), { kind: 'status', accountId, campaign, status: 'active' });
        }
        break;
      case 'limit': {
        const old = isTotal ? total : limitMinor;
        if (old === null) break;
        add(ms, {
          kind: 'limit',
          accountId: isTotal ? null : accountId,
          limitMinor: Math.floor((old * what.to) / 1000),
        });
        break;
      }
      case 'limit_gone': {
        const of = isTotal ? null : accountId;
        add(ms, { kind: 'limit', accountId: of, limitMinor: null });
        add(later(what.hours), {
          kind: 'limit',
          accountId: of,
          limitMinor: (isTotal ? total : limitMinor) ?? fromCents(one.cents, one.account.currency),
        });
        break;
      }
      case 'stop': {
        const of = what.isAll ? null : accountId;
        add(ms, { kind: 'stop', accountId: of });
        add(later(what.hours), { kind: 'go', accountId: of });
        break;
      }
      case 'money':
        if (managed.length === 0) break;
        add(ms, {
          kind: what.who % 2 === 0 ? 'refund' : 'dispute',
          minor: payment(100 + what.size),
        });
        break;
      case 'brake':
        add(ms, { kind: 'brake', accountId, campaign });
        break;
      case 'no_figures':
      case 'no_rate':
      case 'no_budget':
        add(ms, { kind: what.kind, accountId, hours: what.hours });
        break;
      case 'crash':
        add(ms, { kind: 'crash', point: what.point, minutes: what.minutes });
        break;
      case 'dead':
        add(ms, { kind: 'dead', days: what.days });
        break;
    }
  };
  for (const one of raw.events) tellEvent(one);

  if (managed.length > 0) {
    for (const [n, { size, late, isGood }] of raw.payments.entries()) {
      const at = start + ((n + 1) * 28 + late) * DAY + 8 * 60 * MINUTE;
      add(at, { kind: isGood ? 'payment' : 'payment_failed', minor: payment(size) });
    }
  }
  if (allZones.length > 1) {
    for (const { which, where, isOlder, who, campaign, isStart, to } of raw.turns) {
      const first = pickOf(monthsIn(span), which);
      if (first === undefined) continue;
      const turn = turnOf(first, allZones);
      const at = from(where, turn.start, turn.end);
      const older = told.filter(({ account }) => dayStart(first, account.timeZone) > at);
      const one =
        isOlder && older.length > 0 ? (older[who % older.length] as Told) : accountOf(who);
      const { id: accountId } = one.account;
      if (isStart) {
        add(at - 30 * 60 * MINUTE, { kind: 'status', accountId, campaign, status: 'paused' });
        add(at, { kind: 'status', accountId, campaign, status: 'active' });
      } else {
        add(at, { kind: 'budget', by: 'staff', accountId, campaign, perMille: to });
      }
    }
  }
  const anew = told.filter(({ account: { platform }, raw: { lines } }) => {
    return (platform === 'meta' || platform === 'google') && lines.length > 1;
  });
  for (const { who, campaign, which, weekday, minute, to, days, hours, steps } of raw.rooms) {
    const { account: one } = anew[who % Math.max(1, anew.length)] ?? accountOf(who);
    const { id: accountId, timeZone } = one;
    const sunday = weekStart(localDayAt(from(which, span.start, span.end), timeZone), 0);
    const at = dayStart(addDays(sunday, weekday), timeZone) + minute * MINUTE;
    if (to === null) add(at, { kind: 'end_day', accountId, campaign, days });
    else add(at, { kind: 'budget', by: 'staff', accountId, campaign, perMille: to });
    for (const [n, perMille] of steps.entries()) {
      const raised = {
        kind: 'budget',
        by: 'staff',
        accountId,
        campaign: campaign + 1,
        perMille,
      } as const;
      add(at + (hours + n) * 60 * MINUTE, raised);
    }
  }
  for (const { play } of timed.sort((a, b) => a.at - b.at)) play();

  return {
    seed: raw.seed,
    greed: raw.greed,
    startAt: iso(span.start),
    endAt: iso(span.end),
    hasWatchdog: raw.hasWatchdog,
    widerDays: raw.wider,
    readEveryMinutes: raw.readEvery,
    approveMinutes: raw.approve,
    total: { currency, limitMinor: total },
    funds:
      managed.length === 0
        ? null
        : { currency: managedCurrency, receivedMinor: payment(raw.funds) },
    rates,
    usdRates: Object.fromEntries(
      CODES.filter((code) => code !== 'USD').map((code) => [code, rateText(1 / usdOf(code))]),
    ),
    accounts: told.map(({ account }) => account),
    fates: raw.fates,
    events: events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
  };
}

export const history: fc.Arbitrary<History> = raw.map(tell);
