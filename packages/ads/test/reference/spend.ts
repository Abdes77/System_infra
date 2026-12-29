// What an item can cost, written a second time straight from autobuild/SPEC.md (Q41.110 to Q41.114 and
// the list of malformed data in Q41.116): day by day, in thousandths of a minor unit, slow and simple.
// It judges `src`, so it takes nothing from it but types and CAPABILITIES, and has its own calendar.
// The readings that go beyond the text stand in docs/DECISIONS.md under TADKS09.
import { CAPABILITIES } from '../../src/capabilities.ts';
import type { ChangeAction } from '../../src/change.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../../src/guard.ts';
import type { AdsPlatform } from '../../src/model.ts';

export type SpendInput = Omit<GuardInput, 'changes' | 'approved'>;
export interface Cost {
  minor: number;
  nextMinor: number;
  untilEndMinor: number;
}
export interface ChangedAt {
  sentAt: string;
  confirmedAt: string;
  platform: AdsPlatform;
  timeZone: string;
}

// ---------- calendar ----------

const DAY = 86_400_000;
const MINUTE = 60_000;

/** Keeps the answers of a function that is asked the same thing again and again. */
function kept<Key, Value>(answer: (key: Key) => Value): (key: Key) => Value {
  const answers = new Map<Key, Value>();
  return (key) => {
    const known = answers.get(key);
    if (known !== undefined) return known;
    const value = answer(key);
    answers.set(key, value);
    return value;
  };
}
const at = kept((day: string): number => Date.parse(`${day}T00:00:00Z`));
const textOf = kept((ms: number): string => new Date(ms).toISOString().slice(0, 10));
const plus = (day: string, n: number): string => textOf(at(day) + n * DAY);
const daysFrom = (a: string, b: string): number => (at(b) - at(a)) / DAY;
const isDay = kept(
  (day: string): boolean =>
    /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(at(day)) && plus(day, 0) === day,
);

const dayAfter = kept((day: string): string => plus(day, 1));

/** All days from `a` to `b`, both included. */
function span(a: string, b: string): string[] {
  const list: string[] = [];
  for (let day = a; day <= b; day = dayAfter(day)) list.push(day);
  return list;
}
const firstOf = kept((day: string): string => `${day.slice(0, 7)}-01`);
const firstOfNext = kept((day: string): string => firstOf(plus(firstOf(day), 31)));
const lastOf = (day: string): string => plus(firstOfNext(day), -1);
const daysIn = (day: string): number => daysFrom(firstOf(day), firstOfNext(day));

const weekdayOf = kept((day: string): number => new Date(at(day)).getUTCDay());
const weeksFrom = kept((startsOn: number) =>
  kept((day: string): string => plus(day, -((weekdayOf(day) - startsOn + 7) % 7))),
);
const weekOf = (day: string, startsOn: number): string => weeksFrom(startsOn)(day);
const wholeWeek = kept((start: string): readonly string[] => span(start, plus(start, 6)));
const wholeMonth = kept((first: string): readonly string[] => span(first, lastOf(first)));

const formats = new Map<string, Intl.DateTimeFormat>();
function localDay(instant: number, zone: string): string {
  let format = formats.get(zone);
  if (format === undefined) {
    // Sweden writes a day as 2027-01-31
    format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' });
    formats.set(zone, format);
  }
  return format.format(instant);
}

/** Per zone the start of a day. */
const startsIn = kept((zone: string) => kept((day: string): number => findStart(day, zone)));

/** The first quarter of an hour that belongs to the day: every zone of today changes on a quarter. */
function findStart(day: string, zone: string): number {
  const earliest = at(day) - 16 * 60 * MINUTE;
  // first in steps of eight hours and of two, then again by quarters from two steps before: a clock put
  // back at midnight can show the day before once more
  const step = 120 * MINUTE;
  let instant = earliest;
  while (localDay(instant, zone) < day) instant += 4 * step;
  instant = Math.max(earliest, instant - 4 * step);
  while (localDay(instant, zone) < day) instant += step;
  instant = Math.max(earliest, instant - 2 * step);
  while (localDay(instant, zone) < day) instant += 15 * MINUTE;
  return instant;
}

function isZone(zone: string): boolean {
  try {
    localDay(0, zone);
    return true;
  } catch {
    return false;
  }
}

// ---------- amounts ----------

const big = (n: number): bigint => BigInt(n);
const least = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const most = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const notBelow0 = (a: bigint): bigint => most(a, 0n);
/** Of amounts up to 100,000,000,000, so the sum of up to 90,000 of them is exact before it is a `bigint`. */
const sum = (list: readonly number[]): bigint => big(list.reduce((a, b) => a + b, 0));
const roundedUp = (thousandths: bigint): bigint => (thousandths + 999n) / 1000n;

// ---------- the cost of one item (Q41.111, Q41.113) ----------

type Range = 'this' | 'next' | 'end';

/** One state of an item: A as it is with status and end day in flight, B with a new start in flight. */
interface State {
  kind: 'A' | 'B';
  active: boolean;
  /** b, in state B b*. */
  daily: number | null;
  endDay: string | null;
  /** It has an end day, or a change in flight gives it one. */
  hasEnd: boolean;
}

interface Context {
  today: string;
  account: GuardAccount;
  /** The rows of `spend` of this item since `from`. */
  spend: { day: string; minor: number }[];
  item: GuardItem;
  /** The rows of `days` and those of `spend` by day; no day stands in two of one kind. */
  budgets: ReadonlyMap<string, number>;
  figures: ReadonlyMap<string, number>;
  /** Q41.111, 1; the same for every item of the account. */
  settled: (day: string) => boolean;
  /** Q41.113: the last local day on which a change in flight can start to work. */
  worksOn: string;
}

/** What was read on settled days (minor units) and the open part (thousandths). */
interface Parts {
  settled: bigint;
  open: bigint;
}

/** A costless item, as long as its budget is 0 in the state that is counted (Q41.111, 8). */
const costless = (item: GuardItem, state: State): boolean =>
  item.dailyMinor === 0 && item.lifetimeLeftMinor === 0 && state.daily === 0;

function rangeDays(
  range: Range,
  state: State,
  { today, account, spend, item }: Context,
): readonly string[] {
  const next = firstOfNext(today);
  if (range === 'this') return wholeMonth(firstOf(today));
  if (range === 'next') return wholeMonth(next);
  // To the end day; a later day that has a row or a figure can cost something too.
  let last = state.endDay ?? lastOf(next);
  for (const { day } of [...item.days, ...spend]) if (day > last) last = day;
  return span(account.from, last);
}

function costOf(range: Range, state: State, context: Context): Parts {
  const { today, account, item, budgets, figures, settled, worksOn } = context;
  const { from } = account;
  const { period, dayPerMille } = CAPABILITIES[account.platform].spend;
  const { platform } = account;
  const f = big(dayPerMille);
  const { daily: b } = state;
  const since = item.since;

  const readOn = (days: readonly string[]): bigint =>
    sum(days.map((day) => figures.get(day)).filter((minor) => minor !== undefined));

  // Q41.111, 2
  const ended = state.endDay !== null && state.endDay < today;
  const row = (day: string): number => (day < from ? 0 : (budgets.get(day) ?? 0));
  const budget = (day: string): number => {
    const runs =
      day >= today &&
      state.active &&
      (range === 'next' ? !ended : state.endDay === null || day <= state.endDay);
    return runs ? Math.max(row(day), b ?? 0) : row(day);
  };
  const highest = (days: readonly string[]): bigint => big(Math.max(0, ...days.map(budget)));
  const byDay = (days: string[]): bigint => f * sum(days.map(budget));

  // Q41.111, 4
  const weekBound = (open: string[], start: string): bigint => {
    const week = wholeWeek(start);
    if (start < from) return byDay(open);
    if (since !== null && since.day > plus(start, 6)) return byDay(open);
    if (platform === 'linkedin' && state.hasEnd) return byDay(open);
    if (since === null || since.day < start) {
      const seen = new Set(week.filter((day) => day <= today && row(day) > 0).map(row));
      if (seen.size > 1) return byDay(open);
      const q = platform === 'meta' && state.hasEnd ? 7250n : 7000n;
      const cap = q * highest(week) - 1000n * readOn(week.filter(settled));
      return least(byDay(open), notBelow0(cap));
    }
    if (platform !== 'meta' || b === null) return byDay(open);
    const c = since.day;
    const p = since.previousMaxMinor;
    // 4c, and with p 0 or equal to b the higher of it and of 4d; the day of a raise counts by the raise
    const from4c =
      f * big(Math.max(p, b)) + big(1000 * (daysFrom(c, plus(start, 6)) + 1) + 250) * big(b);
    const from4d = f * big(p) + 7250n * big(b);
    const cap =
      (p === 0 || p === b ? most(from4c, from4d) : from4c) -
      1000n * readOn(week.filter((day) => day >= c && settled(day)));
    const after = open.filter((day) => day >= c);
    return byDay(open.filter((day) => day < c)) + least(byDay(after), notBelow0(cap));
  };

  // Q41.111, 5
  const fullMonth = (first: string): bigint =>
    big((period.kind === 'month' ? period.fullMonthMilliDays : null) ?? 1000 * daysIn(first));
  const monthBound = (open: string[], first: string): bigint => {
    const month = wholeMonth(first);
    if (first < from || b === null) return byDay(open);
    if (since !== null && since.day > lastOf(first)) return byDay(open);
    if (since === null || since.day < first) {
      const cap =
        fullMonth(first) * most(big(b), highest(month)) - 1000n * readOn(month.filter(settled));
      return least(byDay(open), notBelow0(cap));
    }
    if (platform === 'amazon') return byDay(open);
    const c = since.day;
    const p = since.previousMaxMinor;
    const moved = platform === 'google' && since.endDayMoved === true;
    const daysLeft = big(1000 * (daysFrom(c, lastOf(first)) + 1));
    const whole = most(fullMonth(first), big(1000 * daysIn(first)));
    // 5c, and where 5d holds the higher of the two; the day of a raise counts by the raise
    const from5c = f * big(Math.max(p, b)) + daysLeft * big(b);
    const from5d = f * big(p) + whole * big(b);
    const cap =
      (p === 0 || (p === b && !moved) ? most(from5c, from5d) : from5c) -
      1000n * readOn(month.filter((day) => day >= c && settled(day)));
    const after = open.filter((day) => day >= c);
    return byDay(open.filter((day) => day < c)) + least(byDay(after), notBelow0(cap));
  };

  // Q41.113, state B
  const inFlightBound = (open: string[], first: string, last: string): bigint => {
    if (period.kind === 'week' && platform !== 'meta') return byDay(open);
    const b2 = big(b ?? 0);
    // Stricter than the text (TADKS10, docs/DECISIONS.md): Amazon publishes nothing for the month of a
    // change (5e); a change on the 1st brings all days of the month (5d); a change after midnight can
    // follow on a whole day of the old budget, and that day itself can have had a higher one than b*.
    const late = worksOn >= first && worksOn <= last;
    const full = period.kind === 'week' ? 7250n : fullMonth(first);
    const anew = most(full, period.kind === 'week' ? 0n : big(1000 * daysIn(first)));
    const early = f * most(b2, big(budget(worksOn)));
    if (first > today) {
      if (!late) return least(byDay(open), full * b2);
      return (platform === 'amazon' ? byDay(open) : least(byDay(open), anew * b2)) + early;
    }
    if (platform === 'amazon') return byDay(open);
    const extra = period.kind === 'week' ? 250 : 0;
    const tomorrow =
      late && worksOn > today ? early + big(1000 * (daysFrom(worksOn, last) + 1) + extra) * b2 : 0n;
    const after = open.filter((day) => day >= today);
    return (
      byDay(open.filter((day) => day < today)) +
      least(byDay(after), f * big(budget(today)) + most(anew * b2, tomorrow))
    );
  };

  // Q41.111, 3
  const days = rangeDays(range, state, context);
  const openDays = days.filter((day) => !settled(day));
  const groups = new Map<string, string[]>();
  for (const day of openDays) {
    const first = period.kind === 'week' ? weekOf(day, period.startsOn) : firstOf(day);
    const group = groups.get(first);
    if (group === undefined) groups.set(first, [day]);
    else group.push(day);
  }
  let open = 0n;
  for (const [first, group] of groups) {
    const last = period.kind === 'week' ? plus(first, 6) : lastOf(first);
    const bound =
      state.kind === 'B'
        ? inFlightBound(group, first, last)
        : period.kind === 'week'
          ? weekBound(group, first)
          : monthBound(group, first);
    open += most(1000n * readOn(group), bound);
  }

  // Q41.111, 6
  if (item.lifetimeLeftMinor !== null && openDays.length > 0) {
    const lifetime = 1000n * (readOn(openDays) + big(item.lifetimeLeftMinor));
    // Once the end day is past, next month costs only what the rows say (Q41.111, 2).
    const all = item.dailyMinor === null && !(range === 'next' && ended);
    open = all ? lifetime : least(open, lifetime);
  }
  return { settled: readOn(days.filter(settled)), open };
}

/** The states of Q41.113 for one item and the changes in flight that name it. */
function statesOf(item: GuardItem, inFlight: ChangeAction[], platform: AdsPlatform): State[] {
  const budgets = inFlight.flatMap((a) => (a.kind === 'set_budget' ? [a.toMinor] : []));
  const endDays = inFlight.flatMap((a) => (a.kind === 'set_end_day' ? [a.toDay] : []));
  const a: State = {
    kind: 'A',
    active:
      item.status === 'active' ||
      inFlight.some((x) => x.kind === 'set_status' && x.status === 'active'),
    daily: item.dailyMinor,
    endDay: item.endDay === null ? null : ([item.endDay, ...endDays].sort().at(-1) as string),
    hasEnd: item.endDay !== null || endDays.length > 0,
  };
  if (budgets.length === 0 && !(platform === 'google' && endDays.length > 0)) return [a];
  const known = item.dailyMinor === null ? budgets : [item.dailyMinor, ...budgets];
  return [a, { ...a, kind: 'B', daily: known.length === 0 ? null : Math.max(...known) }];
}

// ---------- accounts (Q41.114, Q41.116) ----------

const isAmount = (n: number | null, max = 100_000_000_000): boolean =>
  n === null || (Number.isInteger(n) && n >= 0 && n <= max);
const isInstant = (text: string): boolean => !Number.isNaN(Date.parse(text));
const allDiffer = (list: string[]): boolean => new Set(list).size === list.length;

function malformed(account: GuardAccount, inFlight: ChangeAction[]): boolean {
  const { items, spend } = account;
  const days = [
    account.from,
    ...spend.map((s) => s.day),
    ...items.flatMap((i) => [
      ...i.days.map((d) => d.day),
      ...(i.endDay === null ? [] : [i.endDay]),
      ...(i.since === null ? [] : [i.since.day]),
    ]),
    ...inFlight.flatMap((a) =>
      a.kind === 'set_end_day' ? [a.toDay] : a.kind === 'create_campaign' ? [a.endDay] : [],
    ),
  ];
  const amounts = [
    account.limitMinor,
    ...spend.map((s) => s.minor),
    ...items.flatMap((i) => [
      i.dailyMinor,
      i.lifetimeLeftMinor,
      i.since?.previousMaxMinor ?? null,
      ...i.days.map((d) => d.maxMinor),
    ]),
    ...inFlight.flatMap((a) =>
      a.kind === 'set_budget'
        ? [a.toMinor]
        : a.kind === 'create_campaign'
          ? [a.campaign.dailyMinor]
          : [],
    ),
  ];
  const instants = [
    ...(account.figuresReadAt === null ? [] : [account.figuresReadAt]),
    ...items.flatMap((i) => i.edits),
  ];
  return !(
    isZone(account.timeZone) &&
    days.every(isDay) &&
    amounts.every((n) => isAmount(n)) &&
    isAmount(account.spentBeforeMinor, 1_000_000_000_000) &&
    instants.every(isInstant) &&
    allDiffer(items.map((i) => i.id)) &&
    allDiffer(spend.map((s) => `${s.day} ${s.itemId}`)) &&
    items.every((i) => allDiffer(i.days.map((d) => d.day)))
  );
}

/** An item that is paused and has nothing of its own yet. */
const emptyItem = (id: string): GuardItem => ({
  id,
  ours: true,
  status: 'paused',
  dailyMinor: 0,
  lifetimeLeftMinor: null,
  endDay: null,
  days: [],
  since: null,
  edits: [],
});

const RANGES: readonly Range[] = ['this', 'next', 'end'];

/** A range that is not among `ranges` costs nothing in the answer: only who asks for few of them knows which. */
function accountCost(
  account: GuardAccount,
  now: number,
  inFlight: ChangeAction[],
  ranges = RANGES,
): Cost | null {
  if (malformed(account, inFlight)) return null;
  const today = localDay(now, account.timeZone);
  const items = [...account.items];
  for (const action of inFlight) {
    if (action.kind !== 'create_campaign') continue;
    const id = `${account.id}/${action.planKey}`;
    if (items.some((i) => i.id === id)) continue;
    const { dailyMinor } = action.campaign;
    items.push({ ...emptyItem(id), dailyMinor, endDay: action.endDay });
  }
  // Spending of an item that is not listed counts as read (Q41.110).
  for (const { itemId } of account.spend) {
    if (!items.some((i) => i.id === itemId)) items.push(emptyItem(itemId));
  }

  // Q41.111, 1
  const { settleHours, effectMinutes } = CAPABILITIES[account.platform].spend;
  const readAt =
    account.figuresReadAt === null ? null : Math.min(Date.parse(account.figuresReadAt), now);
  const startIn = startsIn(account.timeZone);
  const isSettled = (day: string): boolean =>
    readAt !== null && startIn(dayAfter(day)) + settleHours * 60 * MINUTE <= readAt;
  // Days are settled in their order, so the first that is not tells it of every day that is asked for: none
  // of them is before both `from` and this month.
  let open = [account.from, firstOf(today)].sort()[0] as string;
  while (isSettled(open)) open = dayAfter(open);
  const settled = (day: string): boolean => day < open;
  // up to 60 minutes on its way to the platform, and then until it works
  const worksOn = localDay(now + (60 + effectMinutes) * MINUTE, account.timeZone);
  const total = { this: 0n, next: 0n, end: 0n };
  for (const item of items) {
    const named = inFlight.filter((a) => {
      if (a.kind === 'set_budget' || a.kind === 'set_end_day') return a.objectId === item.id;
      if (a.kind !== 'set_status') return false;
      return (a.objectId ?? `${account.id}/${a.planKey}`) === item.id;
    });
    const spend = account.spend.filter((s) => s.itemId === item.id && s.day >= account.from);
    const context: Context = {
      today,
      account,
      spend,
      item,
      budgets: new Map(item.days.map(({ day, maxMinor }) => [day, maxMinor])),
      figures: new Map(spend.map(({ day, minor }) => [day, minor])),
      settled,
      worksOn,
    };
    const states = statesOf(item, named, account.platform);
    for (const state of states) {
      if (!state.active || costless(item, state)) continue;
      // Q41.111, 7 and 8
      if (item.dailyMinor === null && item.lifetimeLeftMinor === null) return null;
      if (state.endDay === null && account.origin === 'managed') return null;
    }
    for (const range of ranges) {
      const costs = states.map((state) => {
        const { settled, open } = costOf(range, state, context);
        return roundedUp(open) + (range === 'end' ? 0n : settled);
      });
      total[range] += costs.reduce(most, 0n);
    }
  }
  const [minor, nextMinor, untilEndMinor] = [total.this, total.next, total.end].map(Number);
  const cost = { minor, nextMinor, untilEndMinor } as Cost;
  return Object.values(cost).every(Number.isSafeInteger) ? cost : null;
}

/** `untilEndMinor` of `referenceWorstCase`, without the work for the two months. */
export function referenceUntilEnd(input: SpendInput): Record<string, number | null> {
  const costs = Object.entries(costsOf(input, ['end']));
  return Object.fromEntries(
    costs.map(([id, cost]) => [id, cost === null ? null : cost.untilEndMinor]),
  );
}

export const referenceWorstCase = (input: SpendInput): Record<string, Cost | null> =>
  costsOf(input, RANGES);

function costsOf(input: SpendInput, ranges: readonly Range[]): Record<string, Cost | null> {
  const now = Date.parse(input.now);
  const ids = input.accounts.map((a) => a.id);
  const broken = Number.isNaN(now) || !allDiffer(ids);
  const sorted = [...input.accounts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return Object.fromEntries(
    sorted.map((account) => {
      const inFlight = input.inFlight.filter((c) => c.accountId === account.id);
      const actions = inFlight.map((c) => c.action);
      return [account.id, broken ? null : accountCost(account, now, actions, ranges)];
    }),
  );
}

// ---------- an item after a change (Q41.112) ----------

/** An amount over the largest readable one is that one, unless 31 days of the highest budget are more (Q41.116). */
function readable(n: number, after: GuardItem): number {
  const most = 100_000_000_000;
  if (n <= most || !Number.isInteger(n)) return n;
  const highest = Math.max(after.dailyMinor ?? 0, ...after.days.map(({ maxMinor }) => maxMinor));
  return 31 * highest <= most ? most : n;
}

export function referenceItemAfter(
  item: GuardItem,
  action: ChangeAction,
  when: ChangedAt,
): GuardItem {
  const after = { ...item };
  if (action.kind === 'set_status') after.status = action.status;
  else if (action.kind === 'set_budget') after.dailyMinor = action.toMinor;
  else if (action.kind === 'set_end_day') after.endDay = action.toDay;
  else return item;

  const { period, dayPerMille, effectMinutes } = CAPABILITIES[when.platform].spend;
  const confirmed = Date.parse(when.confirmedAt);
  const t0 = localDay(Date.parse(when.sentAt), when.timeZone);
  const t1 = localDay(confirmed + effectMinutes * MINUTE, when.timeZone);
  const inForce = (i: GuardItem): number => (i.status === 'active' ? (i.dailyMinor ?? 0) : 0);
  const row = (day: string): number => item.days.find((d) => d.day === day)?.maxMinor ?? 0;

  const touched = span(t0, t1);
  // a budget changed after a pause that may not work yet: a day on which the item ran counts by it
  const ran = (day: string): number =>
    action.kind === 'set_budget' && item.status !== 'active' && row(day) > 0 ? action.toMinor : 0;
  after.days = [
    ...item.days.filter((d) => !touched.includes(d.day)),
    ...touched.map((day) => ({
      day,
      maxMinor: Math.max(row(day), ran(day), inForce(item), inForce(after)),
    })),
  ].sort((a, b) => (a.day < b.day ? -1 : 1));

  if (action.kind === 'set_budget') {
    after.edits = [
      ...item.edits.filter((edit) => Date.parse(edit) >= confirmed - DAY),
      when.confirmedAt,
    ];
  }
  const endDayMoved = action.kind === 'set_end_day' && when.platform === 'google';
  if (action.kind !== 'set_budget' && !endDayMoved) return after;

  const p = Math.max(
    inForce(item),
    row(t1),
    item.since?.day === t1 ? item.since.previousMaxMinor : 0,
  );
  const start = (day: string): string =>
    period.kind === 'week' ? weekOf(day, period.startsOn) : firstOf(day);
  const f = big(dayPerMille);
  const b2 = after.dailyMinor ?? 0;
  // decision 30: nothing changed, so the platform may start anew or not
  const nothingNew =
    action.kind === 'set_budget'
      ? item.dailyMinor === action.toMinor
      : item.endDay === after.endDay;
  if (nothingNew) {
    const old = item.since;
    const c = old !== null && old.day > t1 ? old.day : t1;
    const inPeriod = (day: string): boolean => start(day) === start(c);
    const h = Math.max(
      b2,
      p,
      ...after.days.filter(({ day }) => inPeriod(day)).map(({ maxMinor }) => maxMinor),
      old !== null && inPeriod(old.day) ? old.previousMaxMinor : 0,
    );
    const lastDay = period.kind === 'week' ? plus(start(c), 6) : lastOf(c);
    const all =
      period.kind === 'week' ? 7000 : Math.max(period.fullMonthMilliDays ?? 0, 1000 * daysIn(c));
    const over = big(all) * big(h) - big(1000 * (daysFrom(c, lastDay) + 1)) * big(b2);
    after.since = { day: c, previousMaxMinor: readable(h + Number((over + f - 1n) / f), after) };
    if (endDayMoved) after.since.endDayMoved = true;
    return after;
  }
  let x = 0;
  if (start(t0) === start(t1)) x = 1000 * daysFrom(t0, t1);
  else if (period.kind === 'week') x = 7000 - 1000 * (daysFrom(t1, plus(start(t1), 6)) + 1);
  else {
    // a change on the 1st brings all days of the month (5d), also at Google (TADKS10, docs/DECISIONS.md)
    const full = Math.max(period.fullMonthMilliDays ?? 0, 1000 * daysIn(t1));
    x = full - 1000 * (daysFrom(t1, lastOf(t1)) + 1);
  }
  const added = (big(b2) * big(x) + f - 1n) / f;
  after.since = { day: t1, previousMaxMinor: readable(p + Number(added), after) };
  if (endDayMoved) after.since.endDayMoved = true;
  return after;
}
