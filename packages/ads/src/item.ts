// What an item looks like after a change (Q41.112). The guard, the simulated platform's proof and the
// server keep `days`, `since` and `edits` with this one function, so that what was judged and what is
// stored never differ.
import {
  addDays,
  daysBetween,
  daysInMonth,
  firstDay,
  localDayAt,
  monthOf,
  weekStart,
} from './calendar.ts';
import { CAPABILITIES, type SpendRule } from './capabilities.ts';
import type { ChangeAction } from './change.ts';
import type { GuardItem } from './guard.ts';
import type { AdsPlatform } from './model.ts';
import { endDayStartsAnew, MOST } from './spend.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The last day there is (`calendar.ts`); its week would end after it. */
const LAST_DAY = '9999-12-31';

const MAX_INSTANTS = 1000;
/** The instants read so far: a list of changes has one `now`. It changes the speed, no result. */
const instants = new Map<string, number>();

function instantOf(text: string): number {
  const known = instants.get(text);
  if (known !== undefined) return known;
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) throw new RangeError(`not an instant: ${String(text)}`);
  // a text only: another value could change later
  if (typeof text !== 'string') return ms;
  if (instants.size >= MAX_INSTANTS) instants.clear();
  instants.set(text, ms);
  return ms;
}

/** The week or the month of the platform that a day lies in. */
interface Period {
  first: string;
  last: string;
  /** Thousandths of the budget the whole period can cost, and those of the days left from that day on. */
  whole: number;
  left: number;
}

/**
 * For a month the text of Q41.112 takes 30.4 days at Google; a change on the 1st of a month of 31 days brings
 * 31 (Q41.115, E10), so the higher of the two counts here (TADKS10, docs/DECISIONS.md).
 */
function periodOf(day: string, { period }: SpendRule): Period {
  const isWeek = period.kind === 'week';
  const first = isWeek ? weekStart(day, period.startsOn) : firstDay(monthOf(day));
  const length = isWeek ? 7 : daysInMonth(monthOf(day));
  return {
    first,
    last: daysBetween(first, LAST_DAY) < length ? LAST_DAY : addDays(first, length - 1),
    whole: isWeek ? 7000 : Math.max(period.fullMonthMilliDays ?? 0, 1000 * length),
    left: 1000 * (length - daysBetween(first, day)),
  };
}

/**
 * The days, in thousandths, by which the platform may count more than those from `last` on, when the
 * change worked on some day from `first` to `last`.
 */
function uncertainMilliDays(first: string, last: string, rule: SpendRule): number {
  const period = periodOf(last, rule);
  if (first >= period.first) return 1000 * daysBetween(first, last);
  // both the days before `last` in its period, and what the period has over its days
  return period.whole - period.left;
}

/** No week or month has more days. */
const MOST_DAYS = 31;

/**
 * `previousMaxMinor` of the item, or the largest amount that can be read (Q41.116) when that says the same: each time
 * one value is sent again it grows 4 to 16 times over, and after some times the account could not be computed any
 * more. It says the same when all days of the period together have no higher budget: then the rule of a single day is
 * the lower one with either amount. What is no amount at all (NaN out of a broken `since`) stays what it is, so that
 * the account cannot be computed.
 */
function readable(previousMaxMinor: number, { dailyMinor, days }: GuardItem): number {
  if (previousMaxMinor <= MOST || !Number.isInteger(previousMaxMinor)) return previousMaxMinor;
  let highest = dailyMinor ?? 0;
  for (const { maxMinor } of days) highest = Math.max(highest, maxMinor);
  return MOST_DAYS * highest <= MOST ? MOST : previousMaxMinor;
}

/** `ceil(amount / divisor)`, exact. */
function ceilOf(amount: bigint, divisor: number): number {
  const by = BigInt(divisor);
  return Number((amount + by - 1n) / by);
}

/**
 * `since` after a change to the budget or the end day the item has already. The platform may start anew on it
 * or not, and neither may cost more than is counted: with this amount the highest budget of the period counts
 * for the whole period and one day more, whatever was spent before (docs/DECISIONS.md, TADKS15B).
 *
 * `last` is the last day on which the change can have worked, `before` the highest budget in force on it.
 */
function sentAgain(
  item: GuardItem,
  after: GuardItem,
  last: string,
  before: number,
  rule: SpendRule,
): { day: string; previousMaxMinor: number } {
  const { since } = item;
  // an earlier change that works later still holds
  const day = since !== null && since.day > last ? since.day : last;
  const period = periodOf(day, rule);
  const isIn = (one: string) => one >= period.first && one <= period.last;
  const dailyMinor = after.dailyMinor ?? 0;
  let highest = Math.max(dailyMinor, before);
  for (const row of after.days) if (isIn(row.day)) highest = Math.max(highest, row.maxMinor);
  if (since !== null && isIn(since.day)) highest = Math.max(highest, since.previousMaxMinor);
  const more = BigInt(period.whole) * BigInt(highest) - BigInt(period.left) * BigInt(dailyMinor);
  return { day, previousMaxMinor: readable(highest + ceilOf(more, rule.dayPerMille), after) };
}

function changed(item: GuardItem, action: ChangeAction): GuardItem | null {
  switch (action.kind) {
    case 'set_status':
      return { ...item, status: action.status };
    case 'set_budget':
      return { ...item, dailyMinor: action.toMinor };
    case 'set_end_day':
      return { ...item, endDay: action.toDay };
    default:
      return null;
  }
}

type DayRows = GuardItem['days'];

/** The days are texts in order and none stands twice, as `itemAfter` keeps them. */
function areInOrder(rows: DayRows): boolean {
  let before = '';
  for (const { day } of rows) {
    if (typeof day !== 'string' || !(before < day)) return false;
    before = day;
  }
  return true;
}

/** Rows of its own, in the order they come; of two rows of one day the last one counts, in the place of the first. */
function ownRows(days: DayRows, isInOrder: boolean): DayRows {
  if (isInOrder) return days.map(({ day, maxMinor }) => ({ day, maxMinor }));
  const byDay = new Map(days.map(({ day, maxMinor }) => [day, maxMinor]));
  return [...byDay].map(([day, maxMinor]) => ({ day, maxMinor }));
}

/** The row of a day; in order it is one of the last, and none stands before an earlier day. */
function rowOf(rows: DayRows, day: string, isInOrder: boolean): DayRows[number] | undefined {
  for (let n = rows.length - 1; n >= 0; n -= 1) {
    const row = rows[n] as DayRows[number];
    if (row.day === day) return row;
    if (isInOrder && row.day < day) return undefined;
  }
  return undefined;
}

/** The longest a change can be on its way: every day of it gets a row, and 8,000 years of them take minutes. */
const MOST_WAY_DAYS = 3660;

/** The budget in force; 0 when the item is not active or its budget is not known. */
function inForce(item: GuardItem): number {
  return item.status === 'active' ? (item.dailyMinor ?? 0) : 0;
}

/**
 * The item after a change of its status, budget or end day, with every day and amount on which the
 * change can have worked; any other action returns it unchanged. A change to the budget or the end day it has
 * already never makes it cheaper. That the action is for this item is the caller's to know. The only writer of
 * `since`. Throws a `RangeError` for an instant, a zone or an amount that is none, and for a confirmation more
 * than ten years after the change was sent.
 */
export function itemAfter(
  item: GuardItem,
  action: ChangeAction,
  at: {
    /** First and last instant at which the platform may have taken the change. Equal when known. */
    sentAt: string;
    confirmedAt: string;
    platform: AdsPlatform;
    timeZone: string;
  },
): GuardItem {
  const after = changed(item, action);
  if (after === null) return item;
  const { spend: rule } = CAPABILITIES[at.platform];
  const confirmed = instantOf(at.confirmedAt);
  const first = localDayAt(instantOf(at.sentAt), at.timeZone);
  let last = localDayAt(confirmed + rule.effectMinutes * MINUTE_MS, at.timeZone);
  if (last < first) last = first;
  if (daysBetween(first, last) > MOST_WAY_DAYS) {
    throw new RangeError(`confirmed too long after it was sent: ${at.sentAt} to ${at.confirmedAt}`);
  }

  let isInOrder = areInOrder(item.days);
  const rows = ownRows(item.days, isInOrder);
  const rowOfLast = rowOf(rows, last, isInOrder)?.maxMinor ?? 0;
  const isBudget = action.kind === 'set_budget';
  const highest = Math.max(inForce(item), inForce(after));
  // a pause may not work yet: then the new budget counts for a day on which the item ran
  const afterRun =
    isBudget && item.status !== 'active' ? Math.max(highest, action.toMinor) : highest;
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const known = rowOf(rows, day, isInOrder);
    const row = known?.maxMinor ?? 0;
    const maxMinor = Math.max(row, row > 0 ? afterRun : highest);
    if (known === undefined) {
      isInOrder &&= rows.length === 0 || (rows.at(-1) as DayRows[number]).day < day;
      rows.push({ day, maxMinor });
    } else known.maxMinor = maxMinor;
  }
  after.days = isInOrder ? rows : rows.sort((a, b) => (a.day < b.day ? -1 : 1));

  if (isBudget) {
    const kept = item.edits.filter((edit) => confirmed - instantOf(edit) <= DAY_MS);
    after.edits = [...kept, at.confirmedAt];
  }
  const isMovedEnd = action.kind === 'set_end_day' && endDayStartsAnew(at.platform);
  if (isBudget || isMovedEnd) {
    // it never falls on one day: what an earlier change of the day left stays
    const earlier = item.since?.day === last ? item.since.previousMaxMinor : 0;
    const before = Math.max(inForce(item), rowOfLast, earlier);
    const isSame = isBudget ? action.toMinor === item.dailyMinor : after.endDay === item.endDay;
    const added = () =>
      BigInt(after.dailyMinor ?? 0) * BigInt(uncertainMilliDays(first, last, rule));
    after.since = {
      ...(isSame
        ? sentAgain(item, after, last, before, rule)
        : {
            day: last,
            previousMaxMinor: readable(before + ceilOf(added(), rule.dayPerMille), after),
          }),
      ...(isMovedEnd ? { endDayMoved: true } : {}),
    };
  }
  return after;
}
