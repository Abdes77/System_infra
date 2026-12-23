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
import { endDayStartsAnew } from './spend.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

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

/**
 * The days, in thousandths, by which the platform may count more than those from `last` on, when the
 * change worked on some day from `first` to `last`.
 *
 * For a month that began in between the text of Q41.112 takes 30.4 days at Google; a change on the 1st of
 * a month of 31 days brings 31 (Q41.115, E10), so the higher of the two counts here (TADKS10,
 * docs/DECISIONS.md).
 */
function uncertainMilliDays(first: string, last: string, { period }: SpendRule): number {
  const isWeek = period.kind === 'week';
  const start = isWeek ? weekStart(last, period.startsOn) : firstDay(monthOf(last));
  if (first >= start) return 1000 * daysBetween(first, last);
  const length = isWeek ? 7 : daysInMonth(monthOf(last));
  const whole = isWeek ? 7000 : Math.max(period.fullMonthMilliDays ?? 0, 1000 * length);
  // both the days before `last` in its period, and what the period has over its days
  return whole - 1000 * (length - daysBetween(start, last));
}

/** `ceil(amount x milliDays / perMille)`, exact. */
function shareUp(amount: number, milliDays: number, perMille: number): number {
  const divisor = BigInt(perMille);
  return Number((BigInt(amount) * BigInt(milliDays) + divisor - 1n) / divisor);
}

/** New rows, one per day and in order; of two for one day the later one. */
function sortedRows(days: GuardItem['days']): GuardItem['days'] {
  const rows = days.map(({ day, maxMinor }) => ({ day, maxMinor }));
  // as this function's caller left them the time before
  if (rows.every(({ day }, n) => n === 0 || (rows[n - 1] as { day: string }).day < day))
    return rows;
  const byDay = new Map(rows.map((row) => [row.day, row]));
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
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

/** The budget in force; 0 when the item is not active or its budget is not known. */
function inForce(item: GuardItem): number {
  return item.status === 'active' ? (item.dailyMinor ?? 0) : 0;
}

/**
 * The item after a change of its status, budget or end day, with every day and amount on which the
 * change can have worked; any other action returns it unchanged. That the action is for this item is the
 * caller's to know. The only writer of `since`. Throws a `RangeError` for an instant, a zone or an
 * amount that is none.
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

  const rows = sortedRows(item.days);
  const highest = Math.max(inForce(item), inForce(after));
  let rowOfLast = 0;
  let n = 0;
  for (let day = first; day <= last; day = addDays(day, 1)) {
    while (n < rows.length && (rows[n] as { day: string }).day < day) n += 1;
    const row = rows[n];
    if (row?.day === day) {
      rowOfLast = row.maxMinor;
      row.maxMinor = Math.max(row.maxMinor, highest);
    } else {
      rowOfLast = 0;
      rows.splice(n, 0, { day, maxMinor: highest });
    }
  }
  after.days = rows;

  const isBudget = action.kind === 'set_budget';
  if (isBudget) {
    const kept = item.edits.filter((edit) => confirmed - instantOf(edit) <= DAY_MS);
    after.edits = [...kept, at.confirmedAt];
  }
  const isMovedEnd = action.kind === 'set_end_day' && endDayStartsAnew(at.platform);
  if (isBudget || isMovedEnd) {
    // it never falls on one day: what an earlier change of the day left stays
    const earlier = item.since?.day === last ? item.since.previousMaxMinor : 0;
    const before = Math.max(inForce(item), rowOfLast, earlier);
    const uncertain = uncertainMilliDays(first, last, rule);
    after.since = {
      day: last,
      previousMaxMinor: before + shareUp(after.dailyMinor ?? 0, uncertain, rule.dayPerMille),
      ...(isMovedEnd ? { endDayMoved: true } : {}),
    };
  }
  return after;
}
