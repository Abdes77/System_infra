// The most one item can still cost this month and next month (Q41.110, Q41.111, Q41.113; internal).
//
// `readAccount` reads an account once, with its changes in flight, and answers null for malformed data
// (Q41.116); `itemCost` works out one item over one range; `accountRange` adds the items.
//
// Budgets and figures are whole minor units, costs are thousandths of one. A group of days is at most a
// month of twice 100,000,000,000 a day, so inside a group every sum is an exact whole number; the sums
// over groups and items are `BigInt`. A day is a position in `Frame.days`.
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

/**
 * An instant in epoch ms; null for a text that is none and for one outside the years 1970 to 9998: no
 * account is older, and the calendar must know the month after it.
 */
function instantOf(text: string): number | null {
  const day = typeof text === 'string' ? INSTANT_FORM.exec(text)?.[1] : undefined;
  if (day === undefined || !isDay(day) || day < '1970' || day >= '9999') return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/** The calendar keeps the zones it knows, so this is quick for all but a wrong one. */
function isZone(zone: string): boolean {
  try {
    dayStart('2027-01-01', zone);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function areUnique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function isSoundItem(item: GuardItem): boolean {
  const { dailyMinor, lifetimeLeftMinor, endDay, days, since, edits } = item;
  return (
    (dailyMinor === null || isAmount(dailyMinor)) &&
    (lifetimeLeftMinor === null || isAmount(lifetimeLeftMinor)) &&
    (endDay === null || isDay(endDay)) &&
    days.every((row) => isDay(row.day) && isAmount(row.maxMinor)) &&
    areUnique(days.map((row) => row.day)) &&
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
    areUnique(spend.map((row) => `${row.day} ${row.itemId}`)) &&
    areUnique(items.map((item) => item.id)) &&
    items.every(isSoundItem) &&
    input.inFlight.every((change) => change.accountId !== account.id || isSoundChange(change))
  );
}

// ---------- an account, read once ----------

/** The month of today, or the whole month after it. */
export type SpendRange = 'this' | 'next';

/** Days by their positions in `Frame.days`, both ends included. */
interface Span {
  first: number;
  last: number;
}

/** The days a month and the next one are judged by; the same for every account and item. */
interface Frame {
  /** Every day of this month and the next and of the weeks they touch. */
  days: readonly string[];
  position: ReadonlyMap<string, number>;
  ranges: Readonly<Record<SpendRange, Span>>;
  /** Every week or every month of `days`, in order. */
  periods: readonly Span[];
}

/** What an item may look like with its changes in flight (Q41.113). */
interface State {
  active: boolean;
  dailyMinor: number | null;
  /** The latest end day, null being the latest of all. */
  endDay: string | null;
  /** It has an end day, or gets its first one by a change in flight. */
  ends: boolean;
  /** State B: a budget change in flight may start the week or the month anew. */
  startsAnew: boolean;
}

export interface ItemBook {
  id: string;
  lifetimeLeftMinor: number | null;
  since: GuardItem['since'];
  /** State A, and state B when a change in flight may start the week or the month anew. */
  states: readonly State[];
  /** The rows of `days` and the figures read, by position; 0 where there is none. */
  rows: readonly number[];
  read: readonly number[];
}

export interface AccountBook extends Frame {
  platform: AdsPlatform;
  /** What was before this day is not known. */
  from: string;
  today: number;
  /** The first day that is not settled (Q41.111, 1). */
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
  const periods: Span[] = [];
  for (let first = 0; first < days.length; ) {
    const last = first + (weekly ? 7 : daysInMonth(monthOf(days[first] as string))) - 1;
    periods.push({ first, last });
    first = last + 1;
  }
  const ranges = {
    this: { first: at(monthStart), last: at(nextStart) - 1 },
    next: { first: at(nextStart), last: at(nextLast) },
  };
  const frame = { days, position, ranges, periods };
  if (frames.size >= MAX_FRAMES) frames.clear();
  frames.set(key, frame);
  return frame;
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
function statesOf({ inFlight }: SpendInput, account: GuardAccount, item: GuardItem): State[] {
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
  const now: State = { active, dailyMinor: item.dailyMinor, endDay, ends, startsAnew: false };
  return startsAnew ? [now, { ...now, dailyMinor: highest, startsAnew }] : [now];
}

/** The first day that is not settled when the figures were read at `readAt` (Q41.111, 1). */
function firstOpen(days: readonly string[], readAt: number, settleHours: number, zone: string) {
  const settledTo = readAt - settleHours * HOUR_MS;
  // `localDayAt` says the day the clock shows, which can be one that is over (TADKS08, docs/DECISIONS.md)
  const day = localDayAt(settledTo, zone);
  let open = Math.max(0, daysBetween(days[0] as string, day));
  while (dayStart(addDays(days[open] as string, 1), zone) <= settledTo) open += 1;
  return open;
}

/** Null when the account cannot be computed because its data are malformed (Q41.114, Q41.116). */
export function readAccount(input: SpendInput, account: GuardAccount): AccountBook | null {
  const now = instantOf(input.now);
  if (now === null || !areUnique(input.accounts.map(({ id }) => id))) return null;
  if (!isSoundAccount(input, account)) return null;
  const { platform, timeZone, from } = account;
  const { spend: rule } = CAPABILITIES[platform];

  const today = localDayAt(now, timeZone);
  const monthStart = firstDay(monthOf(today));
  // figures of this month before `from` would be missing without a sign (`GuardAccount.from`)
  if (from > monthStart) return null;
  const frame = frameOf(monthStart, rule);
  const { days, position } = frame;
  const at = (day: string) => position.get(day) as number;

  const readAt = account.figuresReadAt === null ? null : instantOf(account.figuresReadAt);
  const byDay = (rows: readonly { day: string; minor: number }[]): number[] => {
    const list = new Array<number>(days.length).fill(0);
    for (const { day, minor } of rows) {
      const i = day >= from ? position.get(day) : undefined;
      if (i !== undefined) list[i] = minor;
    }
    return list;
  };
  const figures = new Map<string, { day: string; minor: number }[]>();
  for (const row of account.spend) {
    const rows = figures.get(row.itemId);
    if (rows === undefined) figures.set(row.itemId, [row]);
    else rows.push(row);
  }

  return {
    ...frame,
    platform,
    from,
    today: at(today),
    open: readAt === null ? 0 : firstOpen(days, Math.min(readAt, now), rule.settleHours, timeZone),
    worksBy: at(localDayAt(now + rule.effectMinutes * MINUTE_MS, timeZone)),
    items: allItems(input, account).map((item) => ({
      id: item.id,
      lifetimeLeftMinor: item.lifetimeLeftMinor,
      since: item.since,
      states: statesOf(input, account, item),
      rows: byDay(item.days.map(({ day, maxMinor }) => ({ day, minor: maxMinor }))),
      read: byDay(figures.get(item.id) ?? []),
    })),
  };
}

// ---------- the cost of one item (Q41.111) ----------

/** Adds `value(i)` for the days `first` to `last`; 0 when there is none. */
function sum(first: number, last: number, value: (i: number) => number): number {
  let total = 0;
  for (let i = first; i <= last; i += 1) total += value(i);
  return total;
}

/** `B(d)`: the highest budget that can be in force on a day (Q41.111, 2). */
function budgets(book: AccountBook, item: ItemBook, state: State, range: SpendRange) {
  const { active, dailyMinor, endDay } = state;
  const today = book.days[book.today] as string;
  // next month is judged as if there were no end day, unless it is past
  const last = range === 'next' && endDay !== null && endDay >= today ? null : endDay;
  return (i: number): number => {
    const row = item.rows[i] as number;
    if (i < book.today || !active || dailyMinor === null) return row;
    return last === null || (book.days[i] as string) <= last ? Math.max(row, dailyMinor) : row;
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
  return 1000 * sum(first, Math.min(period.last, book.open - 1), (i) => item.read[i] as number);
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
    const rows = item.rows.slice(period.first, Math.min(period.last, book.today) + 1);
    if (new Set(rows.filter((row) => row > 0)).size > 1) return byDay;
  }
  const rest = wholePeriod(group) * highest - settledFrom(group, period.first);
  return Math.min(byDay, Math.max(0, rest));
}

/** What a period can cost in which the budget was changed on `since.day` (Q41.111, 4c to 4e and 5c to 5e). */
function afterChange(group: Group, since: NonNullable<GuardItem['since']>): number {
  const { book, state, rule, first, last } = group;
  const { platform } = book;
  const { dailyMinor } = state;
  if (AFTER_NEW_BUDGET[platform] === 'day_rule' || dailyMinor === null) {
    return byDayRule(group, first, last);
  }
  const day = book.days.indexOf(since.day);
  const before = since.previousMaxMinor;
  // with no budget before, or the same one, `since` can stand for a change of the status, which starts
  // nothing anew: then the whole period counts, unless the member says that the end day was moved
  const isMovedEnd = since.endDayMoved === true && endDayStartsAnew(platform);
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
    (book.days[period.first] as string) < book.from ||
    // an earlier change in this period cannot be excluded
    (since !== null && since.day > (book.days[period.last] as string)) ||
    (isWeek && state.ends && NO_WEEK_WITH_END_DAY.has(book.platform));
  if (noLimit) return byDayRule(group, first, last);
  if (since === null || since.day < (book.days[period.first] as string))
    return withoutChange(group);
  return afterChange(group, since);
}

/** The open part of a range in one state, in thousandths; null when the budget is not known. */
function openPart(
  book: AccountBook,
  item: ItemBook,
  state: State,
  range: SpendRange,
): bigint | null {
  const { lifetimeLeftMinor } = item;
  const { dailyMinor, active, endDay } = state;
  if (active && dailyMinor === null && lifetimeLeftMinor === null) return null;
  const { last } = book.ranges[range];
  const open = Math.max(book.ranges[range].first, book.open);
  if (open > last) return 0n;

  const read = BigInt(sum(open, last, (i) => item.read[i] as number));
  const most = lifetimeLeftMinor === null ? null : 1000n * (read + BigInt(lifetimeLeftMinor));
  const isOver = endDay !== null && endDay < (book.days[book.today] as string);
  // without a daily budget what is left of the lifetime budget is the open part (Q41.111, 6)
  if (dailyMinor === null && most !== null && !(range === 'next' && isOver)) return most;

  const { spend: rule } = CAPABILITIES[book.platform];
  const budget = budgets(book, item, state, range);
  let cost = 0n;
  for (const period of book.periods) {
    const from = Math.max(open, period.first);
    const to = Math.min(last, period.last);
    if (from > to) continue;
    const days = 1000 * sum(from, to, (i) => item.read[i] as number);
    const group: Group = { book, item, state, rule, period, first: from, last: to, budget };
    cost += BigInt(Math.max(days, bound(group)));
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
 * Null when it is or may be active and has no known budget (Q41.111, 7).
 */
export function itemCost(book: AccountBook, item: ItemBook, range: SpendRange): ItemCost | null {
  const { first, last } = book.ranges[range];
  let open = 0n;
  for (const state of item.states) {
    const cost = openPart(book, item, state, range);
    if (cost === null) return null;
    if (cost > open) open = cost;
  }
  const settledLast = Math.min(last, book.open - 1);
  return { settled: 1000n * BigInt(sum(first, settledLast, (i) => item.read[i] as number)), open };
}

/** Whole minor units of an amount in thousandths, rounded up. */
export function roundUp(thousandths: bigint): bigint {
  return (thousandths + 999n) / 1000n;
}

/**
 * The most an account can cost over a range, in minor units: its items with the changes in flight, each
 * rounded up. Null when it cannot be computed: malformed data, a budget that is not known, or a sum
 * outside the safe integers.
 */
export function accountRange(
  input: SpendInput,
  account: GuardAccount,
  range: SpendRange,
): bigint | null {
  const book = readAccount(input, account);
  if (book === null) return null;
  let total = 0n;
  for (const item of book.items) {
    const cost = itemCost(book, item, range);
    if (cost === null) return null;
    total += roundUp(cost.settled + cost.open);
  }
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? total : null;
}
