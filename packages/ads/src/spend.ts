// The most one item can still cost this month, next month and up to its end day (Q41.110, Q41.111,
// Q41.113; internal). `funds.ts` makes `worstCase`, the funds needed and the totals of it.
//
// `readAccount` reads an account once, with its changes in flight, and answers null for malformed data
// (Q41.116); `itemCost` works out one item over one range; `accountRange` adds the items; `accountCost`
// has the figures of an account, or why it has none.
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
  weekStart,
} from './calendar.ts';
import { CAPABILITIES, type SpendRule } from './capabilities.ts';
import type { GuardAccount, GuardInput, GuardItem } from './guard.ts';
import type { AdsPlatform } from './model.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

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

/** What the cost of an account rests on; a `GuardInput` is one. */
export type SpendInput = Pick<GuardInput, 'now' | 'accounts' | 'inFlight'>;

// ---------- malformed data (Q41.116) ----------

const MOST = 100_000_000_000;
const MOST_BEFORE = 1_000_000_000_000;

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
const soundZones = new Set<string>();

/** The zones found right are kept, so this is quick for all but a wrong one. */
function isZone(zone: string): boolean {
  if (soundZones.has(zone)) return true;
  try {
    dayStart('2027-01-01', zone);
    if (soundZones.size >= MAX_ZONES) soundZones.clear();
    soundZones.add(zone);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function areUnique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

/** No item has two rows for one day; that is plain to see while the days of each item rise. */
function areUniqueRows(rows: GuardAccount['spend']): boolean {
  const latest = new Map<string, string>();
  for (const { itemId, day } of rows) {
    const before = latest.get(itemId);
    if (before !== undefined && day <= before) {
      return areUnique(rows.map((row) => `${row.day} ${row.itemId}`));
    }
    latest.set(itemId, day);
  }
  return true;
}

/** No day stands in two rows; also plain to see while the days rise, as `itemAfter` keeps them. */
function areUniqueDays(rows: GuardItem['days']): boolean {
  let before = '';
  for (const { day } of rows) {
    if (day <= before) return areUnique(rows.map((row) => row.day));
    before = day;
  }
  return true;
}

function isSoundItem(item: GuardItem): boolean {
  const { dailyMinor, lifetimeLeftMinor, endDay, days, since, edits } = item;
  return (
    (dailyMinor === null || isAmount(dailyMinor)) &&
    (lifetimeLeftMinor === null || isAmount(lifetimeLeftMinor)) &&
    (endDay === null || isDay(endDay)) &&
    days.every((row) => isDay(row.day) && isAmount(row.maxMinor)) &&
    areUniqueDays(days) &&
    (since === null || (isDay(since.day) && isAmount(since.previousMaxMinor))) &&
    edits.every((edit) => instantOf(edit) !== null)
  );
}

/** The amounts and days of a change in flight that say what may be spent. */
function isSoundChange({ action }: SpendInput['inFlight'][number]): boolean {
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

/** One account by itself; that no two have one id, and `now`, are looked at in `readAccount`. */
function isSoundAccount(input: SpendInput, account: GuardAccount): boolean {
  const { limitMinor, figuresReadAt, spend, items } = account;
  return (
    isZone(account.timeZone) &&
    (limitMinor === null || isAmount(limitMinor)) &&
    isAmount(account.spentBeforeMinor, MOST_BEFORE) &&
    (figuresReadAt === null || instantOf(figuresReadAt) !== null) &&
    isDay(account.from) &&
    spend.every((row) => isDay(row.day) && isAmount(row.minor)) &&
    areUniqueRows(spend) &&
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
  position: ReadonlyMap<string, number>;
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
  rows: ReadonlyMap<number, number>;
  read: ReadonlyMap<number, number>;
  /** The days with a row or a figure and that of `since`, in order. */
  marks: readonly number[];
  /** The last day with a row or a figure; -Infinity when there is none. */
  lastRow: number;
}

export interface AccountBook extends Frame {
  platform: AdsPlatform;
  /** A running item needs an end day: the account is managed (Q41.111, 8). */
  needsEndDay: boolean;
  /** What was before this day is not known. */
  from: number;
  today: number;
  /** The first day since `from` that is not settled (Q41.111, 1). */
  open: number;
  /** The last local day on which a change in flight can start to work. */
  worksBy: number;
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
  const position = new Map(days.map((day, i) => [day, i]));
  const at = (day: string) => position.get(day) as number;
  const ranges = {
    this: { first: at(monthStart), last: at(nextStart) - 1 },
    next: { first: at(nextStart), last: at(nextLast) },
  };
  const frame = { days, position, ranges, months: weekly ? null : new Map<number, Span>() };
  if (frames.size >= MAX_FRAMES) frames.clear();
  frames.set(key, frame);
  return frame;
}

/** The position of a day, also of one outside `days`. */
function positionOf({ days, position }: Frame, day: string): number {
  return position.get(day) ?? daysBetween(days[0] as string, day);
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
function allItems({ inFlight }: SpendInput, account: GuardAccount): GuardItem[] {
  const listed = new Set(account.items.map((item) => item.id));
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
    if (listed.has(id)) continue;
    // the same create twice is one campaign, with the higher budget and the later end day of the two
    const twin = added.get(id);
    const dailyMinor = Math.max(action.campaign.dailyMinor, twin?.dailyMinor ?? 0);
    let endDay = action.endDay;
    if (twin?.endDay && twin.endDay > endDay) endDay = twin.endDay;
    added.set(id, paused(id, dailyMinor, endDay));
  }
  for (const { itemId } of account.spend) {
    if (!listed.has(itemId) && !added.has(itemId)) added.set(itemId, paused(itemId, 0, null));
  }
  return [...account.items, ...added.values()];
}

/** The states of an item with everything in flight on it (Q41.113); the order does not matter. */
function statesOf(
  { inFlight }: SpendInput,
  account: GuardAccount,
  item: GuardItem,
  frame: Frame,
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
    endDay: endDay === null ? null : positionOf(frame, endDay),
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

/** Kept, because an account is read again for every change of a list; that changes the speed and no result. */
function clockOf(platform: AdsPlatform, zone: string, now: number, readAt: number | null): Clock {
  const key = `${platform} ${now} ${readAt} ${zone}`;
  const known = clocks.get(key);
  if (known !== undefined) return known;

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
    worksBy: positionOf(frame, localDayAt(now + rule.effectMinutes * MINUTE_MS, zone)),
  };
  if (clocks.size >= MAX_CLOCKS) clocks.clear();
  clocks.set(key, clock);
  return clock;
}

/** Null when the account cannot be computed because its data are malformed (Q41.114, Q41.116). */
export function readAccount(input: SpendInput, account: GuardAccount): AccountBook | null {
  const now = instantOf(input.now);
  if (now === null || !areUnique(input.accounts.map(({ id }) => id))) return null;
  if (!isSoundAccount(input, account)) return null;
  const { platform, timeZone, from } = account;
  const readAt = account.figuresReadAt === null ? null : instantOf(account.figuresReadAt);
  const { monthStart, frame, today, open, worksBy } = clockOf(platform, timeZone, now, readAt);
  // figures of this month before `from` would be missing without a sign (`GuardAccount.from`)
  if (from > monthStart) return null;
  const fromAt = positionOf(frame, from);

  const read = new Map<string, Map<number, number>>();
  for (const { itemId, day, minor } of account.spend) {
    const i = positionOf(frame, day);
    if (i < fromAt) continue;
    const ofItem = read.get(itemId);
    if (ofItem === undefined) read.set(itemId, new Map([[i, minor]]));
    else ofItem.set(i, minor);
  }

  const bookOf = (item: GuardItem): ItemBook => {
    const rows = new Map<number, number>();
    const marks: number[] = [];
    for (const { day, maxMinor } of item.days) {
      const i = positionOf(frame, day);
      if (i < fromAt) continue;
      rows.set(i, maxMinor);
      marks.push(i);
    }
    const ofItem = read.get(item.id) ?? new Map<number, number>();
    for (const i of ofItem.keys()) marks.push(i);
    let lastRow = Number.NEGATIVE_INFINITY;
    for (const i of marks) if (i > lastRow) lastRow = i;
    const since = item.since && {
      day: positionOf(frame, item.since.day),
      previousMaxMinor: item.since.previousMaxMinor,
      endDayMoved: item.since.endDayMoved === true,
    };
    if (since !== null) marks.push(since.day);
    marks.sort((a, b) => a - b);
    const { id, lifetimeLeftMinor } = item;
    const states = statesOf(input, account, item, frame);
    return { id, lifetimeLeftMinor, since, states, rows, read: ofItem, marks, lastRow };
  };

  return {
    ...frame,
    platform,
    needsEndDay: account.origin === 'managed',
    from: fromAt,
    today,
    open: Math.max(fromAt, open ?? fromAt),
    worksBy,
    items: allItems(input, account).map(bookOf),
  };
}

// ---------- the cost of one item (Q41.111) ----------

/** Adds `value(i)` for the days `first` to `last`; 0 when there is none. */
function sum(first: number, last: number, value: (i: number) => number): number {
  let total = 0;
  for (let i = first; i <= last; i += 1) total += value(i);
  return total;
}

/** What was read on the days `first` to `last`. */
function readOn({ read }: ItemBook, first: number, last: number): bigint {
  let total = 0n;
  for (const [i, minor] of read) if (i >= first && i <= last) total += BigInt(minor);
  return total;
}

/** The last day an item runs on in a range; Infinity when none is known. */
function runsTo({ today }: AccountBook, { endDay }: State, range: SpendRange): number {
  // next month is judged as if there were no end day, unless it is past
  if (endDay === null || (range === 'next' && endDay >= today)) return Number.POSITIVE_INFINITY;
  return endDay;
}

/** `B(d)`: the highest budget that can be in force on a day (Q41.111, 2). */
function budgets(book: AccountBook, item: ItemBook, state: State, range: SpendRange) {
  const { active, dailyMinor } = state;
  const last = runsTo(book, state, range);
  return (i: number): number => {
    const row = item.rows.get(i) ?? 0;
    const runs = active && i >= book.today && i <= last;
    return runs ? Math.max(row, dailyMinor ?? 0) : row;
  };
}

/** The highest budget of an item on a day, with everything in flight counted. */
export function highestBudget(book: AccountBook, item: ItemBook, i: number): number {
  return Math.max(...item.states.map((state) => budgets(book, item, state, 'this')(i)));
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
  budget: (i: number) => number;
}

/** The most the days `first` to `last` can cost by the rule of a single day. */
function byDayRule({ rule, budget }: Group, first: number, last: number): number {
  return rule.dayPerMille * sum(first, last, budget);
}

/** The figures read on the settled days of the period, from the day `first` on. */
function settledFrom({ book, item, period }: Group, first: number): number {
  return 1000 * sum(first, Math.min(period.last, book.open - 1), (i) => item.read.get(i) ?? 0);
}

/** Thousandths of the budget a whole period can cost when no change starts it anew. */
function wholePeriod({ book, state, rule, period }: Group): number {
  if (rule.period.kind === 'month') {
    return rule.period.fullMonthMilliDays ?? 1000 * (period.last - period.first + 1);
  }
  return FULL_WEEK + (book.platform === 'meta' && state.ends ? META_EXTRA : 0);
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
  const { book, item, state, rule, period, first, last, budget } = group;
  const byDay = byDayRule(group, first, last);
  let highest = 0;
  for (let i = period.first; i <= period.last; i += 1) highest = Math.max(highest, budget(i));
  if (rule.period.kind === 'month') {
    if (state.dailyMinor === null) return byDay;
    highest = Math.max(highest, state.dailyMinor);
  } else {
    // two budgets in one week: there was a change that `since` does not show
    let seen = 0;
    for (let i = period.first; i <= period.last && i <= book.today; i += 1) {
      const row = item.rows.get(i) ?? 0;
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
  // with no budget before, or the same one, `since` can stand for a change of the status, which starts
  // nothing anew: then the whole period counts, unless the member says that the end day was moved
  const isMovedEnd = since.endDayMoved && endDayStartsAnew(platform);
  const isChange = before !== 0 && (before !== dailyMinor || isMovedEnd);
  const rest =
    rule.dayPerMille * before +
    (isChange ? leftFrom(group, day) : wholeAnew(group)) * dailyMinor -
    settledFrom(group, day);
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
  const { book, state, rule, period, first, last, budget } = group;
  const { today, worksBy } = book;
  const byDay = byDayRule(group, first, last);
  const isWeek = rule.period.kind === 'week';
  const dailyMinor = state.dailyMinor ?? 0;
  const worksHere = worksBy >= period.first && worksBy <= period.last;
  const isDayRule = AFTER_NEW_BUDGET[book.platform] === 'day_rule';
  if (period.last < today || (isDayRule && (isWeek || today >= period.first))) return byDay;

  // what the day after midnight can spend before the change works
  const early =
    worksHere && worksBy > today ? rule.dayPerMille * Math.max(budget(worksBy), dailyMinor) : 0;

  if (today >= period.first) {
    // it worked on an earlier day, works today, or works tomorrow after a day of the old budget
    const tomorrow = early > 0 ? early + leftFrom(group, worksBy) * dailyMinor : 0;
    const rest =
      rule.dayPerMille * budget(today) + Math.max(wholeAnew(group) * dailyMinor, tomorrow);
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

/** The open part of a range in one state, in thousandths (Q41.111, 3 to 6). */
function openPart(book: AccountBook, item: ItemBook, state: State, range: SpendRange): bigint {
  const { lifetimeLeftMinor, marks, since } = item;
  const { dailyMinor, endDay } = state;
  const span = spanOf(book, item, state, range);
  const { last } = span;
  const open = Math.max(span.first, book.open);
  if (open > last) return 0n;

  const most =
    lifetimeLeftMinor === null
      ? null
      : 1000n * (readOn(item, open, last) + BigInt(lifetimeLeftMinor));
  const isOver = endDay !== null && endDay < book.today;
  // without a daily budget what is left of the lifetime budget is the open part (Q41.111, 6)
  if (dailyMinor === null && most !== null && !(range === 'next' && isOver)) return most;

  const { spend: rule } = CAPABILITIES[book.platform];
  const budget = budgets(book, item, state, range);
  const runEnd = runsTo(book, state, range);
  // An end day can be years ahead: whole periods to come without a row, a figure or `since` in them
  // differ only in their length and in whether `since` is later, so each kind is worked out once.
  const alike = new Map<number, bigint>();
  let mark = 0;
  let cost = 0n;
  for (let next = open; next <= last; ) {
    const period = periodAt(book, next);
    const first = next;
    next = period.last + 1;
    while ((marks[mark] ?? Number.POSITIVE_INFINITY) < period.first) mark += 1;
    const isEmpty = (marks[mark] ?? Number.POSITIVE_INFINITY) > period.last;
    const isAhead = period.first > Math.max(book.today, book.worksBy);
    // nothing ran, or can run
    if (isEmpty && (period.last < book.today || (isAhead && period.first > runEnd))) continue;

    const to = Math.min(last, period.last);
    const isAlike = isEmpty && isAhead && first === period.first && period.last <= runEnd;
    const isEarlier = since !== null && since.day > period.last;
    const kind = isAlike && to === period.last ? 2 * (to - first) + (isEarlier ? 1 : 0) : null;
    const known = kind === null ? undefined : alike.get(kind);
    if (known !== undefined) {
      cost += known;
      continue;
    }
    const group: Group = { book, item, state, rule, period, first, last: to, budget };
    const days = 1000 * sum(first, to, (i) => item.read.get(i) ?? 0);
    const ofPeriod = BigInt(Math.max(days, bound(group)));
    if (kind !== null) alike.set(kind, ofPeriod);
    cost += ofPeriod;
  }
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
  return { settled: 1000n * readOn(item, first, Math.min(last, settledLast)), open };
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

/** The figures of one account of the input with everything in flight counted, or why it has none. */
export function accountCost(input: SpendInput, account: GuardAccount): AccountCost {
  const book = readAccount(input, account);
  if (book === null) return none('malformed');
  const isAny = (lacks: (item: ItemBook, state: State) => boolean) =>
    book.items.some((item) => item.states.some((state) => lacks(item, state)));
  const missing: NoFigures[] = [];
  if (isAny(lacksBudget)) missing.push('unknown_budget');
  if (isAny((item, state) => lacksEndDay(book, item, state))) missing.push('no_end_day');

  const [month, next, end] = (['this', 'next', 'end'] as const).map((r) => accountRange(book, r));
  if (!month || !next || !end || missing.length > 0) return none(...missing);
  const figures = {
    minor: Number(month.settled + month.open),
    nextMinor: Number(next.settled + next.open),
    untilEndMinor: Number(end.open),
    spentMinor: Number(BigInt(account.spentBeforeMinor) + end.settled),
  };
  if (!Object.values(figures).every(Number.isSafeInteger)) return none('malformed');
  return { figures, missing };
}
