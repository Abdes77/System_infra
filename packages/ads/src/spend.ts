// The most one item can still cost this month, next month and up to its end day (Q41.110, Q41.111,
// Q41.113; internal). `funds.ts` makes `worstCase`, the funds needed and the totals of it.
//
// `readAccount` reads an account once, with its changes in flight, and answers null for malformed data
// (Q41.116); `readItem` reads one item more into it; `itemCost` works out one item over one range;
// `accountRange` adds the items; `accountCost` has the figures of an account, or why it has none.
//
// Budgets and figures are whole minor units, costs are thousandths of one. A group of days is at most a
// month of twice 100,000,000,000 a day, so inside a group every sum is an exact whole number; the sums
// over groups and items are `BigInt`. A day is its distance from the first of `Frame.days`, so it can be
// below 0 or far behind the last of them.
import {
  addDays,
  dayStart,
  daysBetween,
  daysInMonth,
  firstDay,
  isDay,
  localDayAt,
  monthOf,
  numberAfter,
  numberOf,
  weekStart,
} from './calendar.ts';
import { CAPABILITIES, type SpendRule } from './capabilities.ts';
import type { GuardAccount, GuardInput, GuardItem } from './guard.ts';
import type { AdsPlatform } from './model.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/**
 * The longest time in minutes that a change is on its way, from its verdict until the platform has it (Q41.110,
 * decision 30). A change that was not sent by then is judged anew, which is the caller's duty.
 */
export const WAY_MINUTES = 60;

// ---------- what a change starts anew, page by page (each read on 22 December 2026) ----------

/**
 * What may be spent in the rest of the month or week after the daily budget was changed in it.
 * `days_left`: the new budget for each day left, whatever was spent before. `day_rule`: the platform
 * publishes no limit for the rest, so only that of a single day holds.
 */
const AFTER_NEW_BUDGET: Readonly<Record<AdsPlatform, 'days_left' | 'day_rule'>> = {
  // https://support.google.com/google-ads/answer/10487143: "When you change your budget, your spend for
  // the rest of the month won't exceed your new average daily budget multiplied by the remaining number
  // of calendar days in the month."
  google: 'days_left',
  // https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies: "Monthly budget =
  // month-to-date spend + daily budget * (days remaining in the month, including today)"
  microsoft: 'days_left',
  // https://www.facebook.com/business/help/190490051321426: "Meta takes the new daily budget, multiplies
  // it by the days left in the week, then adds up to 25% of the daily budget", "plus whatever was
  // already spent"
  meta: 'days_left',
  // https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager: the days
  // before and after a change are "independent of each other"; it gives no limit for the rest.
  tiktok: 'day_rule',
  // https://www.linkedin.com/help/lms/answer/a422101: says nothing about a changed budget.
  linkedin: 'day_rule',
  // https://advertising.amazon.com/resources/faq: "you can increase or decrease your daily budget once
  // your ads are live", and nothing about what the month may cost then.
  amazon: 'day_rule',
};

/**
 * Where a changed end day counts as a changed budget.
 * https://support.google.com/google-ads/answer/10487143: "changing your campaign end date is considered
 * a budget change (for computing the maximum amount you'll pay within a calendar month)". No other
 * platform's page says so.
 */
const END_DAY_STARTS_ANEW: ReadonlySet<AdsPlatform> = new Set<AdsPlatform>(['google']);

export function endDayStartsAnew(platform: AdsPlatform): boolean {
  return END_DAY_STARTS_ANEW.has(platform);
}

/** Thousandths of the daily budget in a whole week. */
const FULL_WEEK = 7000;

/**
 * Meta's quarter of a budget on top of the days of a week, after a change and for an item with an end
 * day. https://www.facebook.com/business/help/190490051321426: "multiplying it by the days your ad set
 * will run that week, and adding up to 25% of the daily budget". The page also says 7 x; the higher
 * counts.
 */
const META_EXTRA = 250;

/**
 * Where the week's limit does not hold for an item with an end day.
 * https://www.linkedin.com/help/lms/answer/a422101: "your campaign or ad set won't spend more than seven
 * times your daily budget in a week" is for a continuous schedule; with a set one it limits the total
 * only.
 */
const NO_WEEK_WITH_END_DAY: ReadonlySet<AdsPlatform> = new Set<AdsPlatform>(['linkedin']);

/** False where only the rule of a single day holds for an item with this end day: nothing can start anew. */
export function hasPeriod(platform: AdsPlatform, endDay: string | null): boolean {
  return endDay === null || !NO_WEEK_WITH_END_DAY.has(platform);
}

/** Thousandths of the daily budget a whole week can cost when no change starts it anew. */
function wholeWeek(platform: AdsPlatform, ends: boolean): number {
  return FULL_WEEK + (platform === 'meta' && ends ? META_EXTRA : 0);
}

// ---------- the dearest month (Q41.119) ----------

/**
 * The furthest end day a raise may have, in days after the account's today (Q41.118). What ends later, or
 * never, may run through a longer month than the next one.
 */
export const MOST_DAYS_AHEAD = 35;

const LONGEST_MONTH = 31;

/**
 * Thousandths of the daily budget that the dearest month can cost in which nothing changes: one of 31 days,
 * over the seven days of the platform's week it can begin on; `ends`: with an end day.
 */
function dearestMonth(platform: AdsPlatform, ends: boolean): number {
  const { dayPerMille, period } = CAPABILITIES[platform].spend;
  const byDay = dayPerMille * LONGEST_MONTH;
  if (period.kind === 'month') {
    return Math.min(byDay, period.fullMonthMilliDays ?? 1000 * LONGEST_MONTH);
  }
  if (ends && NO_WEEK_WITH_END_DAY.has(platform)) return byDay;
  let dearest = 0;
  for (let firstWeek = 1; firstWeek <= 7; firstWeek += 1) {
    let month = 0;
    let days = firstWeek;
    for (let left = LONGEST_MONTH; left > 0; left -= days, days = Math.min(7, left)) {
      month += Math.min(dayPerMille * days, wholeWeek(platform, ends));
    }
    dearest = Math.max(dearest, month);
  }
  return dearest;
}

const DEAREST_MONTH: ReadonlyMap<AdsPlatform, { endless: number; ending: number }> = new Map(
  (Object.keys(CAPABILITIES) as AdsPlatform[]).map((platform) => [
    platform,
    { endless: dearestMonth(platform, false), ending: dearestMonth(platform, true) },
  ]),
);

/** What the cost of an account rests on; a `GuardInput` is one. */
export type SpendInput = Pick<GuardInput, 'now' | 'accounts' | 'inFlight'>;

// ---------- malformed data (Q41.116) ----------

/** The largest amount of an account that can be read, in minor units. */
export const MOST = 100_000_000_000;
const MOST_BEFORE = 1_000_000_000_000;
/** A sum below it can take one more amount and is still an exact whole number. */
const EXACT_PART = 2 ** 52;

function isAmount(value: number, most = MOST): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= most;
}

const INSTANT_FORM = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

const MAX_INSTANTS = 1000;
/** The instants read so far; an account is read several times per call. It changes the speed, no result. */
const instants = new Map<string, number>();

/**
 * An instant in epoch ms; null for a text that is none and for one outside the years 1970 to 9998: no
 * account is older, and the calendar must know the month after it.
 */
function instantOf(text: string): number | null {
  const known = instants.get(text);
  if (known !== undefined) return known;
  const ms = readInstant(text);
  if (ms === null) return null;
  if (instants.size >= MAX_INSTANTS) instants.clear();
  instants.set(text, ms);
  return ms;
}

function readInstant(text: string): number | null {
  const day = typeof text === 'string' ? INSTANT_FORM.exec(text)?.[1] : undefined;
  if (day === undefined || !isDay(day) || day < '1970' || day >= '9999') return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

const MAX_ZONES = 64;
/** The texts asked so far, and whether each is a zone; it changes the speed, no result. */
const zones = new Map<string, boolean>();

function isZone(zone: string): boolean {
  const known = zones.get(zone);
  if (known !== undefined) return known;
  const is = isKnownZone(zone);
  if (typeof zone !== 'string') return is;
  if (zones.size >= MAX_ZONES) zones.clear();
  zones.set(zone, is);
  return is;
}

function isKnownZone(zone: string): boolean {
  try {
    dayStart('2027-01-01', zone);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** So many texts are compared with each other faster than a `Set` is made of them. */
const FEW = 8;

function areUnique(values: readonly string[]): boolean {
  if (values.length > FEW) return new Set(values).size === values.length;
  return values.every((value, n) => !values.includes(value, n + 1));
}

// ---------- amounts by day ----------

/** Days with an amount each, in order and none twice: by their numbers while read, then by positions. */
export interface Rows {
  days: readonly number[];
  amounts: readonly number[];
}

/** Rows that were just read and that only the reader has: `positioned` changes them. */
interface ReadRows {
  days: number[];
  amounts: number[];
}

const NO_ROWS: Rows = { days: [], amounts: [] };

/** The rows in order of their days; null when a day stands in two of them. */
function inOrder(rows: ReadRows): ReadRows | null {
  const { days, amounts } = rows;
  let isRising = true;
  for (let n = 1; n < days.length; n += 1) {
    if ((days[n] as number) <= (days[n - 1] as number)) isRising = false;
  }
  // as `itemAfter` keeps them
  if (isRising) return rows;
  const order = days.map((_, n) => n).sort((a, b) => (days[a] as number) - (days[b] as number));
  const sorted = order.map((n) => days[n] as number);
  if (sorted.some((day, n) => day === sorted[n + 1])) return null;
  return { days: sorted, amounts: order.map((n) => amounts[n] as number) };
}

/** Where the first day from `day` on stands; the number of rows when there is none. */
function indexFrom(days: readonly number[], day: number): number {
  let low = 0;
  let high = days.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((days[middle] as number) < day) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The highest amount of the days `first` to `last`; 0 when none has a row. */
function highestOn({ days, amounts }: Rows, first: number, last: number): number {
  let highest = 0;
  for (let n = indexFrom(days, first); n < days.length && (days[n] as number) <= last; n += 1) {
    if ((amounts[n] as number) > highest) highest = amounts[n] as number;
  }
  return highest;
}

/** The amount of a day; 0 when it has no row. */
export function amountOn({ days, amounts }: Rows, day: number): number {
  // in most lists no day is left out
  const n = day - (days[0] ?? day);
  if (n < 0 || days.length === 0) return 0;
  if (n < days.length && days[n] === day) return amounts[n] as number;
  const at = indexFrom(days, day);
  return days[at] === day ? (amounts[at] as number) : 0;
}

/** The amounts of the days `first` to `last`, at most a month of them. */
function amountsOn({ days, amounts }: Rows, first: number, last: number): number {
  let total = 0;
  for (let n = indexFrom(days, first); n < days.length && (days[n] as number) <= last; n += 1) {
    total += amounts[n] as number;
  }
  return total;
}

/** The rows from the day `from` on, by their distance from the day `start`; for rows that nobody else has. */
function positioned({ days, amounts }: ReadRows, from: number, start: number): Rows {
  const skipped = indexFrom(days, from);
  if (skipped > 0) {
    days.splice(0, skipped);
    amounts.splice(0, skipped);
  }
  for (let n = 0; n < days.length; n += 1) days[n] = (days[n] as number) - start;
  return { days, amounts };
}

/** The rows of an item; null when they are malformed. */
function readDays(rows: GuardItem['days']): ReadRows | null {
  const days: number[] = [];
  const amounts: number[] = [];
  let before = Number.NaN;
  for (const { day, maxMinor } of rows) {
    const n = numberAfter(before, day);
    if (n === null || !isAmount(maxMinor)) return null;
    before = n;
    days.push(n);
    amounts.push(maxMinor);
  }
  return inOrder({ days, amounts });
}

/** The figures by the id of their item, in the order the items come; null when they are malformed. */
function readFigures(rows: GuardAccount['spend']): Map<string, ReadRows> | null {
  const figures = new Map<string, ReadRows>();
  let latest = '';
  let ofItem: ReadRows | undefined;
  let before = Number.NaN;
  for (const { itemId, day, minor } of rows) {
    const n = numberAfter(before, day);
    if (n === null || !isAmount(minor)) return null;
    before = n;
    // most rows are of the item of the row before
    if (ofItem === undefined || itemId !== latest) {
      latest = itemId;
      ofItem = figures.get(itemId);
      if (ofItem === undefined) {
        ofItem = { days: [], amounts: [] };
        figures.set(itemId, ofItem);
      }
    }
    ofItem.days.push(n);
    ofItem.amounts.push(minor);
  }
  for (const [id, one] of figures) {
    const inTheirOrder = inOrder(one);
    if (inTheirOrder === null) return null;
    if (inTheirOrder !== one) figures.set(id, inTheirOrder);
  }
  return figures;
}

// ---------- malformed items, changes and accounts (Q41.116) ----------

/** False for a text the table has no rules for: such an account has no figures, so no raise fits in it. */
export function isPlatform(platform: AdsPlatform): boolean {
  return Object.hasOwn(CAPABILITIES, platform);
}

/** All of an item but its rows, which `readDays` looks at. */
function isSoundItem(item: GuardItem): boolean {
  const { dailyMinor, lifetimeLeftMinor, endDay, since, edits } = item;
  return (
    (dailyMinor === null || isAmount(dailyMinor)) &&
    (lifetimeLeftMinor === null || isAmount(lifetimeLeftMinor)) &&
    (endDay === null || isDay(endDay)) &&
    (since === null || (isDay(since.day) && isAmount(since.previousMaxMinor))) &&
    edits.every((edit) => instantOf(edit) !== null)
  );
}

/** The amounts and days of a change in flight that say what may be spent. */
export function isSoundChange({ action }: SpendInput['inFlight'][number]): boolean {
  switch (action.kind) {
    case 'set_budget':
      return isAmount(action.fromMinor) && isAmount(action.toMinor);
    case 'set_end_day':
      return (action.fromDay === null || isDay(action.fromDay)) && isDay(action.toDay);
    case 'create_campaign':
      return isAmount(action.campaign.dailyMinor) && isDay(action.endDay);
    default:
      return true;
  }
}

/**
 * One account by itself, all but its figures and the rows of its items; that no two have one id, and `now`,
 * are looked at in `readAccount`.
 */
function isSoundAccount(input: SpendInput, account: GuardAccount): boolean {
  const { limitMinor, figuresReadAt, items } = account;
  return (
    isPlatform(account.platform) &&
    isZone(account.timeZone) &&
    (limitMinor === null || isAmount(limitMinor)) &&
    isAmount(account.spentBeforeMinor, MOST_BEFORE) &&
    (figuresReadAt === null || instantOf(figuresReadAt) !== null) &&
    isDay(account.from) &&
    areUnique(items.map((item) => item.id)) &&
    items.every(isSoundItem) &&
    input.inFlight.every((change) => change.accountId !== account.id || isSoundChange(change))
  );
}

// ---------- an account, read once ----------

/** The month of today, the whole month after it, or every day since `from` up to the end day. */
export type SpendRange = 'this' | 'next' | 'end';

/** Days by their positions, both ends included. */
interface Span {
  first: number;
  last: number;
}

/** The days a month and the next one are judged by; the same for every account and item. */
interface Frame {
  /** Every day of this month and the next and of the weeks they touch; the first has position 0. */
  days: readonly string[];
  /** The number of the first of them. */
  start: number;
  ranges: Readonly<Record<Exclude<SpendRange, 'end'>, Span>>;
  /** The months found so far by the day that was asked for; null where the platform evens out over a week. */
  months: Map<number, Span> | null;
}

/** What an item may look like with its changes in flight (Q41.113). */
interface State {
  active: boolean;
  dailyMinor: number | null;
  /** The latest end day, null being the latest of all. */
  endDay: number | null;
  /** It has an end day, or gets its first one by a change in flight. */
  ends: boolean;
  /** State B: a budget change in flight may start the week or the month anew. */
  startsAnew: boolean;
}

/** `GuardItem.since` with the position of its day. */
interface Since {
  day: number;
  previousMaxMinor: number;
  endDayMoved: boolean;
}

export interface ItemBook {
  id: string;
  lifetimeLeftMinor: number | null;
  since: Since | null;
  /** State A, and state B when a change in flight may start the week or the month anew. */
  states: readonly State[];
  /** The rows of `days` and the figures read since `from`, by position. */
  rows: Rows;
  read: Rows;
  /** The last day with a row or a figure; -Infinity when there is none. */
  lastRow: number;
}

/** What an item is read into. */
interface AccountFrame extends Frame {
  id: string;
  platform: AdsPlatform;
  /** A running item needs an end day: the account is managed (Q41.111, 8). */
  needsEndDay: boolean;
  /** What was before this day is not known. */
  from: number;
  today: number;
  /** The first day since `from` that is not settled (Q41.111, 1). */
  open: number;
  /** The last local day on which a change in flight can start to work: today or tomorrow. */
  worksBy: number;
}

export interface AccountBook extends AccountFrame {
  /** The items, the campaigns in flight and what only has figures, each once. */
  items: readonly ItemBook[];
}

const MAX_FRAMES = 64;
const frames = new Map<string, Frame>();

/** The frame of the month that begins on `monthStart`; kept, which changes the speed and no result. */
function frameOf(monthStart: string, { period }: SpendRule): Frame {
  const weekly = period.kind === 'week';
  const key = `${monthStart} ${weekly ? period.startsOn : 'month'}`;
  const known = frames.get(key);
  if (known !== undefined) return known;

  const nextStart = addDays(monthStart, daysInMonth(monthOf(monthStart)));
  const nextLast = addDays(nextStart, daysInMonth(monthOf(nextStart)) - 1);
  const start = weekly ? weekStart(monthStart, period.startsOn) : monthStart;
  const end = weekly ? addDays(weekStart(nextLast, period.startsOn), 6) : nextLast;
  const days = [start];
  for (let day = start; day !== end; ) {
    day = addDays(day, 1);
    days.push(day);
  }
  const at = (day: string) => daysBetween(start, day);
  const ranges = {
    this: { first: at(monthStart), last: at(nextStart) - 1 },
    next: { first: at(nextStart), last: at(nextLast) },
  };
  const months = weekly ? null : new Map<number, Span>();
  const frame = { days, start: numberOf(start) as number, ranges, months };
  if (frames.size >= MAX_FRAMES) frames.clear();
  frames.set(key, frame);
  return frame;
}

/** The position of a day that is one, also of one outside `days`. */
function positionOf({ start }: Frame, day: string): number {
  return (numberOf(day) as number) - start;
}

/** The week or the month a day lies in. */
function periodAt({ days, months }: Frame, i: number): Span {
  if (months === null) {
    const first = Math.floor(i / 7) * 7;
    return { first, last: first + 6 };
  }
  const known = months.get(i);
  if (known !== undefined) return known;
  const day = addDays(days[0] as string, i);
  const first = i - daysBetween(firstDay(monthOf(day)), day);
  const month = { first, last: first + daysInMonth(monthOf(day)) - 1 };
  months.set(i, month);
  return month;
}

/** The items with the campaigns in flight and with an item for every figure that has none. */
function allItems(
  { inFlight }: SpendInput,
  account: GuardAccount,
  figures: ReadonlyMap<string, Rows>,
): readonly GuardItem[] {
  const ids = account.items.map((item) => item.id);
  const many = ids.length > FEW ? new Set(ids) : null;
  const isListed = (id: string) => (many === null ? ids.includes(id) : many.has(id));
  const added = new Map<string, GuardItem>();
  const paused = (id: string, dailyMinor: number, endDay: string | null): GuardItem => ({
    id,
    ours: false,
    status: 'paused',
    dailyMinor,
    lifetimeLeftMinor: null,
    endDay,
    days: [],
    since: null,
    edits: [],
  });
  for (const { accountId, action } of inFlight) {
    if (accountId !== account.id || action.kind !== 'create_campaign') continue;
    const id = `${account.id}/${action.planKey}`;
    if (isListed(id)) continue;
    // the same create twice is one campaign, with the higher budget and the later end day of the two
    const twin = added.get(id);
    const dailyMinor = Math.max(action.campaign.dailyMinor, twin?.dailyMinor ?? 0);
    let endDay = action.endDay;
    if (twin?.endDay && twin.endDay > endDay) endDay = twin.endDay;
    added.set(id, paused(id, dailyMinor, endDay));
  }
  for (const id of figures.keys()) {
    if (!isListed(id) && !added.has(id)) added.set(id, paused(id, 0, null));
  }
  return [...account.items, ...added.values()];
}

/** The states of an item with everything in flight on it (Q41.113); the order does not matter. */
function statesOf(
  account: AccountFrame,
  item: GuardItem,
  inFlight: SpendInput['inFlight'],
): State[] {
  let active = item.status === 'active';
  let { endDay } = item;
  let ends = endDay !== null;
  let startsAnew = false;
  let highest = item.dailyMinor;
  for (const { accountId, action } of inFlight) {
    if (accountId !== account.id) continue;
    if (action.kind === 'set_status') {
      const id = action.objectId ?? `${account.id}/${action.planKey}`;
      if (id === item.id && action.status === 'active') active = true;
    } else if (action.kind === 'set_budget' && action.objectId === item.id) {
      startsAnew = true;
      highest = Math.max(highest ?? 0, action.toMinor);
    } else if (action.kind === 'set_end_day' && action.objectId === item.id) {
      if (endDayStartsAnew(account.platform)) startsAnew = true;
      if (endDay !== null && action.toDay > endDay) endDay = action.toDay;
      ends = true;
    }
  }
  const now: State = {
    active,
    dailyMinor: item.dailyMinor,
    endDay: endDay === null ? null : positionOf(account, endDay),
    ends,
    startsAnew: false,
  };
  return startsAnew ? [now, { ...now, dailyMinor: highest, startsAnew }] : [now];
}

/** The first day that is not settled when the figures were read at `readAt` (Q41.111, 1). */
function firstOpen(start: string, readAt: number, settleHours: number, zone: string): number {
  const settledTo = readAt - settleHours * HOUR_MS;
  // `localDayAt` says the day the clock shows, which can be one that is over (TADKS08, docs/DECISIONS.md)
  let open = daysBetween(start, localDayAt(settledTo, zone));
  while (dayStart(addDays(start, open + 1), zone) <= settledTo) open += 1;
  return open;
}

/** What the clock of an account says; nothing of it hangs on what the account spends. */
interface Clock {
  monthStart: string;
  frame: Frame;
  today: number;
  /** As in `AccountBook`, but `open` before `from` is looked at; null when the figures were never read. */
  open: number | null;
  worksBy: number;
}

const MAX_CLOCKS = 256;
const clocks = new Map<string, Clock>();

/** What the last clocks were asked by. To compare these is faster than to make one text of them. */
interface Asked extends Pick<GuardAccount, 'platform' | 'timeZone' | 'figuresReadAt'> {
  now: string;
  clock: Clock;
}
const LAST_CLOCKS = 8;
const lastClocks: Asked[] = [];
let nextClock = 0;

/** Of data found right. Kept, which changes the speed and no result. */
function clockOf({ now }: SpendInput, account: GuardAccount): Clock {
  const { platform, timeZone, figuresReadAt } = account;
  for (const asked of lastClocks) {
    const isSame =
      asked.platform === platform &&
      asked.timeZone === timeZone &&
      asked.now === now &&
      asked.figuresReadAt === figuresReadAt;
    if (isSame) return asked.clock;
  }
  const clock = keptClock(now, account);
  lastClocks[nextClock] = { platform, timeZone, now, figuresReadAt, clock };
  nextClock = (nextClock + 1) % LAST_CLOCKS;
  return clock;
}

function keptClock(at: string, account: GuardAccount): Clock {
  const { platform, timeZone: zone, figuresReadAt } = account;
  const key = `${platform} ${at} ${figuresReadAt} ${zone}`;
  const known = clocks.get(key);
  if (known !== undefined) return known;

  const now = instantOf(at) as number;
  const readAt = figuresReadAt === null ? null : (instantOf(figuresReadAt) as number);
  const { spend: rule } = CAPABILITIES[platform];
  const today = localDayAt(now, zone);
  const monthStart = firstDay(monthOf(today));
  const frame = frameOf(monthStart, rule);
  const start = frame.days[0] as string;
  const settledAt = readAt === null ? null : Math.min(readAt, now);
  const clock = {
    monthStart,
    frame,
    today: positionOf(frame, today),
    open: settledAt === null ? null : firstOpen(start, settledAt, rule.settleHours, zone),
    worksBy: positionOf(
      frame,
      localDayAt(now + (WAY_MINUTES + rule.effectMinutes) * MINUTE_MS, zone),
    ),
  };
  if (clocks.size >= MAX_CLOCKS) clocks.clear();
  clocks.set(key, clock);
  return clock;
}

/** `rows` and `read` as they were read, with the numbers of their days. */
function bookOf(
  account: AccountFrame,
  item: GuardItem,
  rows: Rows,
  read: Rows,
  inFlight: SpendInput['inFlight'],
): ItemBook {
  const { id, lifetimeLeftMinor, since } = item;
  return {
    id,
    lifetimeLeftMinor,
    since: since && {
      day: positionOf(account, since.day),
      previousMaxMinor: since.previousMaxMinor,
      endDayMoved: since.endDayMoved === true,
    },
    states: statesOf(account, item, inFlight),
    rows,
    read,
    lastRow: Math.max(
      rows.days.at(-1) ?? Number.NEGATIVE_INFINITY,
      read.days.at(-1) ?? Number.NEGATIVE_INFINITY,
    ),
  };
}

/**
 * One item of an account that was read, as it is with other changes in flight, or as it may look; `read` is
 * what was read of it there. Null when it is malformed. It answers what `readAccount` would have.
 */
export function readItem(
  account: AccountBook,
  item: GuardItem,
  read: Rows,
  inFlight: SpendInput['inFlight'],
): ItemBook | null {
  const rows = readDays(item.days);
  if (rows === null || !isSoundItem(item) || !inFlight.every(isSoundChange)) return null;
  const { start, from } = account;
  return bookOf(account, item, positioned(rows, from + start, start), read, inFlight);
}

/** Null when the account cannot be computed because its data are malformed (Q41.114, Q41.116). */
export function readAccount(input: SpendInput, account: GuardAccount): AccountBook | null {
  if (instantOf(input.now) === null || !areUnique(input.accounts.map(({ id }) => id))) return null;
  if (!isSoundAccount(input, account)) return null;
  const figures = readFigures(account.spend);
  if (figures === null) return null;
  const rowsOf: ReadRows[] = [];
  for (const { days } of account.items) {
    const rows = readDays(days);
    if (rows === null) return null;
    rowsOf.push(rows);
  }

  const { id, platform, from } = account;
  const { monthStart, frame, today, open, worksBy } = clockOf(input, account);
  // figures of this month before `from` would be missing without a sign (`GuardAccount.from`)
  if (from > monthStart) return null;
  const fromAt = positionOf(frame, from);
  const known: AccountFrame = {
    days: frame.days,
    start: frame.start,
    ranges: frame.ranges,
    months: frame.months,
    id,
    platform,
    needsEndDay: account.origin === 'managed',
    from: fromAt,
    today,
    open: Math.max(fromAt, open ?? fromAt),
    worksBy,
  };
  const { start } = frame;
  // the ids of the items differ, so each of these rows is asked for once
  const sinceFrom = (rows: ReadRows | undefined): Rows =>
    rows === undefined ? NO_ROWS : positioned(rows, fromAt + start, start);
  const items = allItems(input, account, figures).map((item, n) =>
    bookOf(known, item, sinceFrom(rowsOf[n]), sinceFrom(figures.get(item.id)), input.inFlight),
  );
  return { ...known, items };
}

// ---------- the cost of one item (Q41.111) ----------

/** The amounts of the days `first` to `last`, also of many years. */
export function readOn({ days, amounts }: Rows, first: number, last: number): bigint {
  let total = 0n;
  let part = 0;
  for (let n = indexFrom(days, first); n < days.length && (days[n] as number) <= last; n += 1) {
    part += amounts[n] as number;
    if (part < EXACT_PART) continue;
    total += BigInt(part);
    part = 0;
  }
  return total + BigInt(part);
}

/** The last day an item runs on in a range; Infinity when none is known. */
function runsTo({ today }: AccountBook, { endDay }: State, range: SpendRange): number {
  // next month is judged as if there were no end day, unless it is past
  if (endDay === null || (range === 'next' && endDay >= today)) return Number.POSITIVE_INFINITY;
  return endDay;
}

/** `B(d)`: the highest budget that can be in force on each day (Q41.111, 2). */
interface Budgets {
  rows: Rows;
  /** Also in force on the days `first` to `last`; 0 when the item does not run. */
  daily: number;
  first: number;
  last: number;
}

function budgetsOf(
  book: AccountBook,
  { rows }: ItemBook,
  state: State,
  range: SpendRange,
): Budgets {
  const daily = state.active ? (state.dailyMinor ?? 0) : 0;
  return { rows, daily, first: book.today, last: runsTo(book, state, range) };
}

function budgetOn({ rows, daily, first, last }: Budgets, i: number): number {
  const row = amountOn(rows, i);
  return i >= first && i <= last ? Math.max(row, daily) : row;
}

/** The sum of the budgets of the days `from` to `to`. */
function budgetsSum({ rows, daily, first, last }: Budgets, from: number, to: number): number {
  const { days, amounts } = rows;
  const runs = Math.min(to, last) - Math.max(from, first) + 1;
  let total = runs > 0 ? runs * daily : 0;
  for (let n = indexFrom(days, from); n < days.length && (days[n] as number) <= to; n += 1) {
    const day = days[n] as number;
    const row = amounts[n] as number;
    // of a day on which it runs `daily` is in the sum already
    total += day >= first && day <= last ? Math.max(row - daily, 0) : row;
  }
  return total;
}

/** The highest budget of the days `from` to `to`. */
function budgetsMost({ rows, daily, first, last }: Budgets, from: number, to: number): number {
  const row = highestOn(rows, from, to);
  return Math.min(to, last) >= Math.max(from, first) ? Math.max(row, daily) : row;
}

/** The highest budget of an item on a day, with everything in flight counted. */
export function highestBudget(book: AccountBook, item: ItemBook, i: number): number {
  let highest = 0;
  for (const state of item.states) {
    highest = Math.max(highest, budgetOn(budgetsOf(book, item, state, 'this'), i));
  }
  return highest;
}

/** One item in one state, and the days of one group: those of `period` that lie in the range and are open. */
interface Group {
  book: AccountBook;
  item: ItemBook;
  state: State;
  rule: SpendRule;
  period: Span;
  first: number;
  last: number;
  budgets: Budgets;
}

/** The most the days `first` to `last` can cost by the rule of a single day. */
function byDayRule({ rule, budgets }: Group, first: number, last: number): number {
  return rule.dayPerMille * budgetsSum(budgets, first, last);
}

/** The figures read on the settled days of the period, from the day `first` on. */
function settledFrom({ book, item, period }: Group, first: number): number {
  return 1000 * amountsOn(item.read, first, Math.min(period.last, book.open - 1));
}

/** Thousandths of the budget a whole period can cost when no change starts it anew. */
function wholePeriod({ book, state, rule, period }: Group): number {
  if (rule.period.kind === 'month') {
    return rule.period.fullMonthMilliDays ?? 1000 * (period.last - period.first + 1);
  }
  return wholeWeek(book.platform, state.ends);
}

/** Thousandths of the new budget a period can cost from a change on `day` on, that day included. */
function leftFrom({ book, period }: Group, day: number): number {
  return 1000 * (period.last - day + 1) + (book.platform === 'meta' ? META_EXTRA : 0);
}

/** The whole period, or all its days after a change on the first of them; the higher counts. */
function wholeAnew(group: Group): number {
  return Math.max(wholePeriod(group), leftFrom(group, group.period.first));
}

/** What a period can cost that no change of the budget starts anew in (Q41.111, 4b and 5b). */
function withoutChange(group: Group): number {
  const { book, item, state, rule, period, first, last, budgets } = group;
  const byDay = byDayRule(group, first, last);
  let highest = budgetsMost(budgets, period.first, period.last);
  if (rule.period.kind === 'month') {
    if (state.dailyMinor === null) return byDay;
    highest = Math.max(highest, state.dailyMinor);
  } else {
    // two budgets in one week: there was a change that `since` does not show
    const { days, amounts } = item.rows;
    const seenTo = Math.min(period.last, book.today);
    let seen = 0;
    for (let n = indexFrom(days, period.first); (days[n] ?? seenTo + 1) <= seenTo; n += 1) {
      const row = amounts[n] as number;
      if (row > 0 && seen > 0 && row !== seen) return byDay;
      if (row > 0) seen = row;
    }
  }
  const rest = wholePeriod(group) * highest - settledFrom(group, period.first);
  return Math.min(byDay, Math.max(0, rest));
}

/** What a period can cost in which the budget was changed on `since.day` (Q41.111, 4c to 4e and 5c to 5e). */
function afterChange(group: Group, since: Since): number {
  const { book, state, rule, first, last } = group;
  const { platform } = book;
  const { dailyMinor } = state;
  if (AFTER_NEW_BUDGET[platform] === 'day_rule' || dailyMinor === null) {
    return byDayRule(group, first, last);
  }
  const { day, previousMaxMinor: before } = since;
  // a raise can work late: until then its day may be spent by the higher budget, and what is left of the
  // period starts anew after that
  const anew = rule.dayPerMille * Math.max(before, dailyMinor) + leftFrom(group, day) * dailyMinor;
  // with no budget before, or the same one, `since` can also stand for a change of the status, which starts
  // nothing anew: then the whole period counts, unless the member says that the end day was moved
  const isMovedEnd = since.endDayMoved && endDayStartsAnew(platform);
  const isChange = before !== 0 && (before !== dailyMinor || isMovedEnd);
  const most = isChange
    ? anew
    : Math.max(anew, rule.dayPerMille * before + wholeAnew(group) * dailyMinor);
  const rest = most - settledFrom(group, day);
  return (
    byDayRule(group, first, Math.min(last, day - 1)) +
    Math.min(byDayRule(group, Math.max(first, day), last), Math.max(0, rest))
  );
}

/**
 * What a period can cost with a change in flight that may start it anew (Q41.113, state B).
 *
 * Stricter than the text of Q41.113 in four places (TADKS10, docs/DECISIONS.md): Amazon has only the
 * day rule in the month in which the change may work, as after the change (Q41.111, 5e); a change that
 * can work on the first day of a later month can bring all its days; one that can work after midnight
 * can follow on a day that had the old budget in full; and what the day after midnight spends before it
 * is by the highest budget of that day, which a cut just before may have left higher than `b*`.
 */
function withChangeInFlight(group: Group): number {
  const { book, state, rule, period, first, last, budgets } = group;
  const { today, worksBy } = book;
  const byDay = byDayRule(group, first, last);
  const isWeek = rule.period.kind === 'week';
  const dailyMinor = state.dailyMinor ?? 0;
  const worksHere = worksBy >= period.first && worksBy <= period.last;
  const isDayRule = AFTER_NEW_BUDGET[book.platform] === 'day_rule';
  if (period.last < today || (isDayRule && (isWeek || today >= period.first))) return byDay;

  // what the day after midnight can spend before the change works
  const early =
    worksHere && worksBy > today
      ? rule.dayPerMille * Math.max(budgetOn(budgets, worksBy), dailyMinor)
      : 0;

  if (today >= period.first) {
    // it worked on an earlier day, works today, or works tomorrow after a day of the old budget
    const tomorrow = early > 0 ? early + leftFrom(group, worksBy) * dailyMinor : 0;
    const rest =
      rule.dayPerMille * budgetOn(budgets, today) +
      Math.max(wholeAnew(group) * dailyMinor, tomorrow);
    return (
      byDayRule(group, first, Math.min(last, today - 1)) +
      Math.min(byDayRule(group, Math.max(first, today), last), rest)
    );
  }
  if (!worksHere) {
    const whole = isWeek ? wholeAnew(group) : wholePeriod(group);
    return Math.min(byDay, whole * dailyMinor);
  }
  const most = isDayRule ? byDay : Math.min(byDay, wholeAnew(group) * dailyMinor);
  return most + early;
}

/** `bound` of Q41.111, 3 to 5: the most the open days of a group can cost. */
function bound(group: Group): number {
  const { book, item, state, rule, period, first, last } = group;
  if (state.startsAnew) return withChangeInFlight(group);
  const { since } = item;
  const isWeek = rule.period.kind === 'week';
  const noLimit =
    // the budgets of its first days are not known
    period.first < book.from ||
    // an earlier change in this period cannot be excluded
    (since !== null && since.day > period.last) ||
    (isWeek && state.ends && NO_WEEK_WITH_END_DAY.has(book.platform));
  if (noLimit) return byDayRule(group, first, last);
  if (since === null || since.day < period.first) return withoutChange(group);
  return afterChange(group, since);
}

/** It may run with a budget that is not known (Q41.111, 7). */
function lacksBudget({ lifetimeLeftMinor }: ItemBook, { active, dailyMinor }: State): boolean {
  return active && dailyMinor === null && lifetimeLeftMinor === null;
}

/**
 * It may run for ever in an account in which it may not (Q41.111, 8). A costless item (Q41.110) may, but
 * only while its budget is 0 in this state.
 */
function lacksEndDay(book: AccountBook, item: ItemBook, state: State): boolean {
  const isCostless = item.lifetimeLeftMinor === 0 && state.dailyMinor === 0;
  return book.needsEndDay && state.active && state.endDay === null && !isCostless;
}

/** The days of a range for an item in one state. */
function spanOf(book: AccountBook, item: ItemBook, state: State, range: SpendRange): Span {
  if (range !== 'end') return book.ranges[range];
  const last = state.endDay ?? book.ranges.next.last;
  return { first: book.from, last: Math.max(last, item.lastRow) };
}

/** What a lifetime budget leaves for the open days `first` to `last`; null without one (Q41.111, 6). */
function leftOn({ lifetimeLeftMinor, read }: ItemBook, first: number, last: number): bigint | null {
  if (lifetimeLeftMinor === null) return null;
  return 1000n * (readOn(read, first, last) + BigInt(lifetimeLeftMinor));
}

/**
 * What the whole periods from `next` on cost that end by `until`, and the day after them, when what one costs
 * (`costOf`, by its days) is known: all weeks, or all whole years of months. Else nothing is taken.
 */
function steadyAfter(
  { days, months }: Frame,
  next: number,
  until: number,
  costOf: (days: number) => number | undefined,
): { cost: bigint; next: number } {
  if (until < next + 6) return { cost: 0n, next };
  if (months === null) {
    const week = costOf(7);
    if (week === undefined) return { cost: 0n, next };
    const weeks = Math.floor((until - next + 1) / 7);
    return { cost: BigInt(week) * BigInt(weeks), next: next + 7 * weeks };
  }
  const [m28, m29, m30, m31] = [costOf(28), costOf(29), costOf(30), costOf(31)];
  if (m28 === undefined || m29 === undefined || m30 === undefined || m31 === undefined) {
    return { cost: 0n, next };
  }
  const first = addDays(days[0] as string, next);
  if (!first.endsWith('-01-01')) return { cost: 0n, next };
  const [years, leapYears] = [
    { days: 365, count: 0 },
    { days: 366, count: 0 },
  ];
  let after = next;
  for (let year = Number(first.slice(0, 4)); ; year += 1) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const kind = isLeap ? leapYears : years;
    if (after + kind.days - 1 > until) break;
    kind.count += 1;
    after += kind.days;
  }
  const others = 7n * BigInt(m31) + 4n * BigInt(m30);
  const cost =
    BigInt(years.count) * (others + BigInt(m28)) + BigInt(leapYears.count) * (others + BigInt(m29));
  return { cost, next: after };
}

/** The open part of a range in one state, in thousandths (Q41.111, 3 to 6). */
function openPart(book: AccountBook, item: ItemBook, state: State, range: SpendRange): bigint {
  const { rows, read, since } = item;
  const { dailyMinor, endDay } = state;
  const span = spanOf(book, item, state, range);
  const { last } = span;
  const open = Math.max(span.first, book.open);
  if (open > last) return 0n;

  const most = leftOn(item, open, last);
  const isOver = endDay !== null && endDay < book.today;
  // without a daily budget what is left of the lifetime budget is the open part (Q41.111, 6)
  if (dailyMinor === null && most !== null && !(range === 'next' && isOver)) return most;

  const { spend: rule } = CAPABILITIES[book.platform];
  const budgets = budgetsOf(book, item, state, range);
  const runEnd = budgets.last;
  // An end day can be years ahead: whole periods to come without a row, a figure or `since` in them
  // differ only in their length and in whether `since` is later, so each kind is worked out once.
  let alike: Map<number, number> | null = null;
  let row = 0;
  let figure = 0;
  let cost = 0n;
  // as in `readOn`: a sum of two amounts below `EXACT_PART` is an exact whole number
  let part = 0;
  for (let next = open; next <= last; ) {
    const period = periodAt(book, next);
    const first = next;
    next = period.last + 1;
    while (row < rows.days.length && (rows.days[row] as number) < period.first) row += 1;
    while (figure < read.days.length && (read.days[figure] as number) < period.first) figure += 1;
    const isEmpty =
      (rows.days[row] ?? Number.POSITIVE_INFINITY) > period.last &&
      (read.days[figure] ?? Number.POSITIVE_INFINITY) > period.last &&
      (since === null || since.day < period.first || since.day > period.last);
    const isAhead = period.first > Math.max(book.today, book.worksBy);
    // nothing ran, or can run
    if (isEmpty && period.last < book.today) continue;
    // the next row, figure or `since` can be thousands of years away: until then every period is like this one
    const upcoming = isEmpty
      ? Math.min(
          rows.days[row] ?? Number.POSITIVE_INFINITY,
          read.days[figure] ?? Number.POSITIVE_INFINITY,
          since !== null && since.day > period.last ? since.day : Number.POSITIVE_INFINITY,
        )
      : period.first;
    if (isEmpty && isAhead && period.first > runEnd) {
      next = Math.max(next, periodAt(book, Math.min(upcoming, last)).first);
      continue;
    }

    const to = Math.min(last, period.last);
    const isAlike = isEmpty && isAhead && first === period.first && period.last <= runEnd;
    const isEarlier = since !== null && since.day > period.last;
    const kind = isAlike && to === period.last ? 2 * (to - first) + (isEarlier ? 1 : 0) : null;
    let ofPeriod = kind === null ? undefined : alike?.get(kind);
    if (ofPeriod === undefined) {
      const group: Group = { book, item, state, rule, period, first, last: to, budgets };
      const days = 1000 * amountsOn(read, first, to);
      ofPeriod = Math.max(days, bound(group));
      if (kind !== null) {
        alike ??= new Map();
        alike.set(kind, ofPeriod);
      }
    }
    if (kind !== null) {
      const steady = steadyAfter(book, next, Math.min(last, runEnd, upcoming - 1), (days) =>
        alike?.get(2 * (days - 1) + (isEarlier ? 1 : 0)),
      );
      cost += steady.cost;
      next = steady.next;
    }
    if (ofPeriod < EXACT_PART) part += ofPeriod;
    else cost += BigInt(ofPeriod);
    if (part < EXACT_PART) continue;
    cost += BigInt(part);
    part = 0;
  }
  cost += BigInt(part);
  return most !== null && most < cost ? most : cost;
}

/** Thousandths of a minor unit. */
export interface ItemCost {
  /** What was read on the settled days of the range. */
  settled: bigint;
  /** The most its other days can cost, what was read on them included. */
  open: bigint;
}

/**
 * The most an item can cost over a range, with everything in flight counted: the higher of its states.
 * Null when it is or may be active and has no known budget (Q41.111, 7), and up to the end day also when
 * it needs one and has none (Q41.111, 8).
 */
export function itemCost(book: AccountBook, item: ItemBook, range: SpendRange): ItemCost | null {
  let open = 0n;
  for (const state of item.states) {
    if (lacksBudget(item, state)) return null;
    if (range === 'end' && lacksEndDay(book, item, state)) return null;
    const cost = openPart(book, item, state, range);
    if (cost > open) open = cost;
  }
  const settledLast = book.open - 1;
  const { first, last } =
    range === 'end' ? { first: book.from, last: settledLast } : book.ranges[range];
  return { settled: 1000n * readOn(item.read, first, Math.min(last, settledLast)), open };
}

/**
 * What the guard counts for next month (Q41.119): `next`, the `itemCost` of that month, and for a campaign that
 * may run on after it at least the dearest month there can be, so that no later month costs more than was judged.
 */
export function dearestNext(
  book: AccountBook,
  item: ItemBook,
  next: ItemCost | null,
): ItemCost | null {
  if (next === null) return null;
  const { first, last } = book.ranges.next;
  const { endless, ending } = DEAREST_MONTH.get(book.platform) as {
    endless: number;
    ending: number;
  };
  let { open } = next;
  for (const { active, dailyMinor, endDay, ends } of item.states) {
    if (!active || dailyMinor === null) continue;
    if (endDay !== null && endDay <= book.today + MOST_DAYS_AHEAD) continue;
    const dearest = BigInt((ends ? ending : endless) * dailyMinor);
    const most = leftOn(item, first, last);
    const cost = most !== null && most < dearest ? most : dearest;
    if (cost > open) open = cost;
  }
  return { settled: next.settled, open };
}

/** Whole minor units of an amount in thousandths, rounded up. */
export function roundUp(thousandths: bigint): bigint {
  return (thousandths + 999n) / 1000n;
}

// ---------- the cost of an account (Q41.114) ----------

/**
 * The parts of `ItemCost` for a whole account, in minor units: its items with the changes in flight, each
 * rounded up. Null when one of them has no cost.
 */
export function accountRange(
  book: AccountBook,
  range: SpendRange,
): { settled: bigint; open: bigint } | null {
  const total = { settled: 0n, open: 0n };
  for (const item of book.items) {
    const cost = itemCost(book, item, range);
    if (cost === null) return null;
    // whole units were read, so only the open part has something to round
    total.settled += roundUp(cost.settled);
    total.open += roundUp(cost.open);
  }
  return total;
}

/** Whole minor units of the account's currency. */
export interface AccountFigures {
  /** The most this month can cost. */
  minor: number;
  /** The most the whole next month can cost. */
  nextMinor: number;
  /** The most that can still be spent up to the end days; what was read on open days is in it. */
  untilEndMinor: number;
  /** Spent for good since the account exists: before `from`, and since then on settled days. */
  spentMinor: number;
}

/**
 * Why an account has no figures. `malformed`: its data are broken, or a sum is outside the safe integers
 * (Q41.116). `unknown_budget`: an item that is or may be active has no known budget (Q41.111, 7).
 * `no_end_day`: one in a managed account has no end day (Q41.111, 8).
 */
export type NoFigures = 'malformed' | 'unknown_budget' | 'no_end_day';

export interface AccountCost {
  figures: AccountFigures | null;
  /** Every reason there is, in the order of `NoFigures`; empty exactly when there are figures. */
  missing: readonly NoFigures[];
}

const none = (...missing: NoFigures[]): AccountCost => ({ figures: null, missing });

/** Why items of an account that was read have no figures, in the order of `NoFigures`. */
export function lacking(book: AccountBook, items: readonly ItemBook[]): NoFigures[] {
  const isAny = (lacks: (item: ItemBook, state: State) => boolean) =>
    items.some((item) => item.states.some((state) => lacks(item, state)));
  const missing: NoFigures[] = [];
  if (isAny(lacksBudget)) missing.push('unknown_budget');
  if (isAny((item, state) => lacksEndDay(book, item, state))) missing.push('no_end_day');
  return missing;
}

/**
 * The figures of one account of the input with everything in flight counted, or why it has none; `book` is
 * what `readAccount` answers for it.
 */
export function accountCost(
  input: SpendInput,
  account: GuardAccount,
  book = readAccount(input, account),
): AccountCost {
  if (book === null) return none('malformed');
  const missing = lacking(book, book.items);
  if (missing.length > 0) return none(...missing);
  const [month, next, end] = (['this', 'next', 'end'] as const).map((r) => accountRange(book, r));
  if (!month || !next || !end) return none();
  const figures = {
    minor: Number(month.settled + month.open),
    nextMinor: Number(next.settled + next.open),
    untilEndMinor: Number(end.open),
    spentMinor: Number(BigInt(account.spentBeforeMinor) + end.settled),
  };
  if (!Object.values(figures).every(Number.isSafeInteger)) return none('malformed');
  return { figures, missing };
}
