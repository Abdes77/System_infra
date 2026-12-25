// What one campaign spends in the simulated platform (at LinkedIn one ad group, which holds the budget
// there). A list of instants at which something happens, played in order: a local day starts, a change
// works, a part is spent. At each of them everything that the vendor's rule allows at that moment is
// spent, or a seeded part of it. Between two of them the rule allows nothing new.
import {
  addDays,
  dayStart,
  daysInMonth,
  firstDay,
  monthOf,
  numberOf,
  weekStart,
} from '../calendar.ts';

/** What may still be spent from a change on: the new budget x the days left, today included, and more. */
export interface DaysLeft {
  /** Thousandths of one budget on top. */
  plusMilli: number;
}

export interface VendorRule {
  /** Over what the platform evens out. `startsOn`: 0 Sunday, 1 Monday. */
  period: { kind: 'week'; startsOn: 0 | 1 } | { kind: 'month' };
  /** Thousandths of the budget in a whole period; null: 1,000 for each of its days. */
  fullMilli: number | null;
  /** The same for a campaign with an end day; `schedule`: no period, budget x days of the schedule. */
  withEndDay: number | 'same' | 'schedule';
  /** `day_rule`: nothing but the most of a day holds until the period is over. */
  changedBudget: DaysLeft | 'day_rule';
  changedEndDay: DaysLeft | 'nothing';
}

/** A local day of an account, with the period of its platform it lies in. */
interface Day {
  n: number;
  day: string;
  month: string;
  /** Epoch ms. */
  start: number;
  /** The period's first day and its number of days. */
  first: number;
  length: number;
  next: Day | null;
}

/** The days of one account, each worked out once. */
export interface Days {
  at(day: string): Day;
  after(day: Day): Day;
}

export function daysOf(timeZone: string, period: VendorRule['period']): Days {
  const known = new Map<string, Day>();
  const make = (day: string, before: Day | null): Day => {
    const n = numberOf(day);
    if (n === null) throw new RangeError(`not a day: ${day}`);
    const month = monthOf(day);
    let first = before?.first ?? Number.NaN;
    let length = before?.length ?? 0;
    if (!(n < first + length)) {
      const start = period.kind === 'week' ? weekStart(day, period.startsOn) : firstDay(month);
      first = numberOf(start) as number;
      length = period.kind === 'week' ? 7 : daysInMonth(month);
    }
    const made = { n, day, month, start: dayStart(day, timeZone), first, length, next: null };
    known.set(day, made);
    return made;
  };
  const at = (day: string, before: Day | null = null) => known.get(day) ?? make(day, before);
  return {
    at: (day) => at(day),
    after(day) {
      day.next ??= at(addDays(day.day, 1), day);
      return day.next;
    },
  };
}

/** A value on its way: what works now, what was asked for last, and what is still to work, in order. */
interface Setting<T> {
  works: T;
  asked: T;
  coming: { value: T; at: number }[];
}

const setting = <T>(value: T): Setting<T> => ({ works: value, asked: value, coming: [] });

/** `budget`: whole minor units. `end`: the number of the last day, `Infinity` without one. */
export type Write = { at: number; atOnce: boolean } & (
  | { kind: 'budget' | 'end'; value: number }
  | { kind: 'active'; value: boolean }
);

export interface SpenderInput {
  rule: VendorRule;
  /** Only the most of a day holds; week, month and schedule do not. */
  dayRuleOnly: boolean;
  dayPerMille: number;
  effectMs: number;
  days: Days;
  /** The local day and the instant it is made at; its schedule starts then. */
  day: string;
  madeAt: number;
  budget: number;
  end: number;
  greed: 'max' | 'random';
  seed: number;
}

export interface Spender {
  /** A change arrives; a later look at the spending first changes nothing. */
  write(write: Write): void;
  /** Spent up to an instant; `month` null: ever. */
  spent(at: number, month: string | null): number;
  /** Of each day what a reader sees at an instant; days without spending are left out. */
  figures(at: number, delayMs: number, settleMs: number): { day: string; minor: number }[];
}

interface State {
  day: Day;
  budget: Setting<number>;
  end: Setting<number>;
  /** The latest end day that ever worked: a schedule cut short keeps the total it had. */
  latestEnd: number;
  active: Setting<boolean>;
  /** The highest budget in force at any time of today. */
  dayBudget: number;
  daySpent: number;
  periodSpent: number;
  /** What the period may have cost at its end since a change in it; null: no change in it. */
  renewed: number | null;
  /** Whether a budget change ever worked. */
  changed: boolean;
  total: number;
  months: Map<string, number>;
  /** One row per day with spending, and each amount with its row; both in order of time. */
  rows: { day: Day; minor: number }[];
  spends: { at: number; minor: number; row: number }[];
  /** `random` only: the other instants of today, and the quiet and the catching up days to come. */
  random: () => number;
  instants: number[];
  quiet: number;
  catching: number;
  steppedTo: number;
}

/** Whole numbers from 0 to 2^32 - 1, mixed (the finalizer of MurmurHash3). */
export function mix(...values: number[]): number {
  let h = 0x9e3779b9;
  for (const value of values) {
    // seeds may be larger than 32 bits
    for (const part of [value, Math.floor(value / 0x1_0000_0000)]) {
      h = Math.imul(h ^ (part >>> 0), 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= h >>> 16;
    }
  }
  return h >>> 0;
}

/** Numbers from 0 to under 1, always the same ones for a seed. */
function randomFrom(seed: number): () => number {
  let n = 0;
  return () => mix(seed, n++) / 0x1_0000_0000;
}

const share = (milli: number, minor: number) => Math.floor((milli * minor) / 1000);

export function createSpender(input: SpenderInput): Spender {
  const { rule, days, greed } = input;
  const writes: Write[] = [];
  const scheduleFrom = days.at(input.day).n;

  function begin(): State {
    return {
      day: days.at(input.day),
      budget: setting(input.budget),
      end: setting(input.end),
      latestEnd: input.end,
      active: setting(false),
      dayBudget: input.budget,
      daySpent: 0,
      periodSpent: 0,
      renewed: null,
      changed: false,
      total: 0,
      months: new Map(),
      rows: [],
      spends: [],
      random: randomFrom(input.seed),
      instants: [],
      quiet: 0,
      catching: 0,
      steppedTo: input.madeAt,
    };
  }
  let s = begin();

  // ---------- the vendor's rule ----------

  /** What may still be spent at this moment by the week, the month or the schedule. */
  function periodRoom(): number {
    if (input.dayRuleOnly) return Number.POSITIVE_INFINITY;
    const hasEnd = s.end.works !== Number.POSITIVE_INFINITY;
    if (hasEnd && rule.withEndDay === 'schedule') {
      // nothing is published for a changed budget: the total of the schedule is then unknown
      if (s.changed) return Number.POSITIVE_INFINITY;
      return s.budget.works * (s.latestEnd - scheduleFrom + 1) - s.total;
    }
    if (s.renewed !== null) return s.renewed - s.periodSpent;
    const full =
      hasEnd && typeof rule.withEndDay === 'number'
        ? rule.withEndDay
        : (rule.fullMilli ?? 1000 * s.day.length);
    return share(full, s.budget.works) - s.periodSpent;
  }

  function startAnew(left: DaysLeft | 'day_rule'): void {
    if (left === 'day_rule') {
      s.renewed = Number.POSITIVE_INFINITY;
      return;
    }
    const daysLeft = s.day.first + s.day.length - s.day.n;
    s.renewed = s.periodSpent + share(1000 * daysLeft + left.plusMilli, s.budget.works);
  }

  function budgetWorks(): void {
    s.changed = true;
    startAnew(rule.changedBudget);
  }

  function endWorks(): void {
    s.latestEnd = Math.max(s.latestEnd, s.end.works);
    if (rule.changedEndDay !== 'nothing') startAnew(rule.changedEndDay);
  }

  /** From the moment a higher budget is asked for, it counts for the most of the day. */
  function raiseDayBudget(): void {
    s.dayBudget = Math.max(s.dayBudget, s.budget.works, ...s.budget.coming.map((c) => c.value));
  }

  // ---------- spending ----------

  function part(): number {
    if (greed === 'max') return 1;
    if (s.quiet > 0) return 0;
    return s.catching > 0 ? 1 : s.random();
  }

  function spend(at: number): void {
    if (!s.active.works || s.day.n > s.end.works) return;
    const room = Math.min(share(input.dayPerMille, s.dayBudget) - s.daySpent, periodRoom());
    const minor = Math.floor(part() * room);
    if (minor <= 0) return;
    if (s.rows.at(-1)?.day !== s.day) s.rows.push({ day: s.day, minor: 0 });
    (s.rows.at(-1) as State['rows'][number]).minor += minor;
    s.spends.push({ at, minor, row: s.rows.length - 1 });
    s.daySpent += minor;
    s.periodSpent += minor;
    s.total += minor;
    s.months.set(s.day.month, (s.months.get(s.day.month) ?? 0) + minor);
  }

  /** Quiet for 1 to 6 days now and then, and then as many days with all that can be spent. */
  function drawDay(): void {
    if (s.quiet > 0) {
      s.quiet -= 1;
      if (s.quiet > 0) return;
    } else if (s.catching > 0) {
      s.catching -= 1;
    } else if (s.random() < 0.1) {
      s.quiet = 1 + Math.floor(s.random() * 6);
      s.catching = s.quiet;
      return;
    }
    if (s.random() < 0.5) return;
    const length = days.after(s.day).start - s.day.start;
    s.instants = [s.day.start + 1 + Math.floor(s.random() * (length - 1))];
  }

  // ---------- time ----------

  function nextInstant(): number {
    return Math.min(
      days.after(s.day).start,
      s.budget.coming[0]?.at ?? Number.POSITIVE_INFINITY,
      s.end.coming[0]?.at ?? Number.POSITIVE_INFINITY,
      s.active.coming[0]?.at ?? Number.POSITIVE_INFINITY,
      s.instants[0] ?? Number.POSITIVE_INFINITY,
    );
  }

  function startDay(at: number): void {
    const { first } = s.day;
    // a day the zone skipped has no instant, and nothing is spent on it
    do s.day = days.after(s.day);
    while (days.after(s.day).start <= at);
    s.daySpent = 0;
    s.dayBudget = 0;
    s.instants = [];
    if (s.day.first !== first) {
      s.periodSpent = 0;
      s.renewed = null;
    }
    if (greed === 'random') drawDay();
  }

  /** Lets what is due work; true when there was something. */
  function letWork<T>(what: Setting<T>, at: number): boolean {
    let didWork = false;
    while (what.coming[0] !== undefined && what.coming[0].at <= at) {
      what.works = (what.coming.shift() as { value: T }).value;
      didWork = true;
    }
    return didWork;
  }

  function step(at: number): void {
    if (at >= days.after(s.day).start) startDay(at);
    if (s.instants[0] !== undefined && s.instants[0] <= at) s.instants.shift();
    letWork(s.active, at);
    const hasNewEnd = letWork(s.end, at);
    if (letWork(s.budget, at)) budgetWorks();
    if (hasNewEnd) endWorks();
    raiseDayBudget();
    spend(at);
    s.steppedTo = at;
  }

  function playTo(at: number): void {
    for (let next = nextInstant(); next <= at; next = nextInstant()) step(next);
  }

  function ask<T>(what: Setting<T>, value: T, write: Write, isRaise: boolean): boolean {
    if (value === what.asked) return false;
    what.asked = value;
    if (isRaise && write.atOnce) {
      what.works = value;
      what.coming = [];
      return true;
    }
    what.coming.push({ value, at: write.at + input.effectMs });
    return false;
  }

  function take(write: Write): void {
    playTo(write.at);
    if (write.kind === 'active') {
      ask(s.active, write.value, write, write.value);
    } else {
      const what = s[write.kind];
      const highest = Math.max(what.works, ...what.coming.map((c) => c.value));
      const worksNow = ask(what, write.value, write, write.value > highest);
      if (worksNow && write.kind === 'budget') budgetWorks();
      if (worksNow && write.kind === 'end') endWorks();
    }
    raiseDayBudget();
    spend(write.at);
  }

  return {
    write(write) {
      if (s.steppedTo > write.at) {
        // someone looked at a later instant before: play it again from the beginning
        s = begin();
        for (const earlier of writes) take(earlier);
      }
      writes.push(write);
      take(write);
    },

    spent(at, month) {
      playTo(at);
      let sum = month === null ? s.total : (s.months.get(month) ?? 0);
      for (let i = s.spends.length - 1; i >= 0; i--) {
        const { at: spentAt, minor, row } = s.spends[i] as State['spends'][number];
        if (spentAt <= at) break;
        if (month === null || s.rows[row]?.day.month === month) sum -= minor;
      }
      return sum;
    },

    figures(at, delayMs, settleMs) {
      playTo(at);
      const seen = s.rows.map(({ minor }) => minor);
      for (let i = s.spends.length - 1; i >= 0; i--) {
        const { at: spentAt, minor, row } = s.spends[i] as State['spends'][number];
        if (spentAt <= at - delayMs) break;
        const { day } = s.rows[row] as State['rows'][number];
        const isSettled = days.after(day).start + settleMs <= at;
        if (!isSettled) seen[row] = (seen[row] as number) - minor;
      }
      const shown: { day: string; minor: number }[] = [];
      for (let n = 0; n < seen.length; n += 1) {
        const minor = seen[n] as number;
        if (minor > 0) shown.push({ day: (s.rows[n] as State['rows'][number]).day.day, minor });
      }
      return shown;
    },
  };
}
