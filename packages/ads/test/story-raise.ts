// One campaign from its start through a few changes, spent by the simulated platform and counted by the
// kernel as a caller keeps it: a row for each day it ran, and `itemAfter` for each change. Every look
// compares what the platform spends by the end of this month and of the next, if nothing more is changed,
// with the worst case of that moment.
import * as fc from 'fast-check';
import { addDays, dayStart, daysInMonth, firstDay, localDayAt, monthOf } from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { ChangeAction } from '../src/change.ts';
import { worstCase } from '../src/funds.ts';
import type { GuardAccount, GuardInput, GuardItem } from '../src/guard.ts';
import { itemAfter } from '../src/item.ts';
import type { AdsPlatform } from '../src/model.ts';
import type { StateInput } from './budget-inputs.ts';
import { drive } from './simulate/driver.ts';
import { iso } from './spend-items.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ZONES = ['UTC', 'America/New_York', 'Asia/Kolkata'];

// ---------- the stories ----------

/** What is changed: to a share of the budget or by days of the end day; `pause`: and that raise after it. */
type Turn =
  | { kind: 'raise' | 'cut'; to: number }
  | { kind: 'move'; by: number }
  | { kind: 'same_budget' | 'same_end' | 'start' }
  | { kind: 'pause'; to: number; after: number };

interface Step {
  turn: Turn;
  /** Minutes, or a day and a minute of it, after the change before. */
  wait: { minutes: number } | { days: number; minute: number } | { monthEnd: number };
  /** Minutes until it is confirmed, and the share of them after which the platform took it. */
  confirmed: number;
  taken: number;
  /** Days until the last look. */
  later: number;
}

export interface Story {
  seed: number;
  greed: 'max' | 'random';
  zone: string;
  startDay: number;
  minute: number;
  daily: number;
  /** Days after the start; null: without an end day. */
  end: number | null;
  steps: Step[];
}

const raise = fc.constantFrom(1.2, 2, 5);
const minuteOfDay = fc.oneof(
  fc.integer({ min: 0, max: 1439 }),
  fc.integer({ min: 1380, max: 1439 }),
  fc.integer({ min: 0, max: 59 }),
);
const sent = fc.constantFrom('same_budget' as const, 'same_end' as const);

const turn: fc.Arbitrary<Turn> = fc.oneof(
  { weight: 6, arbitrary: raise.map((to) => ({ kind: 'raise' as const, to })) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(0.2, 0.5, 0.9).map((to) => ({ kind: 'cut' as const, to })),
  },
  {
    weight: 2,
    arbitrary: fc.integer({ min: -30, max: 40 }).map((by) => ({ kind: 'move' as const, by })),
  },
  { weight: 2, arbitrary: sent.map((kind) => ({ kind })) },
  {
    weight: 1,
    arbitrary: fc
      .record({ to: raise, after: fc.integer({ min: 0, max: 59 }) })
      .map((x) => ({ kind: 'pause' as const, ...x })),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'start' as const }) },
);

const step: fc.Arbitrary<Step> = fc.record({
  turn,
  wait: fc.oneof(
    { weight: 3, arbitrary: fc.record({ minutes: fc.integer({ min: 0, max: 1500 }) }) },
    {
      weight: 5,
      arbitrary: fc.record({ days: fc.integer({ min: 0, max: 12 }), minute: minuteOfDay }),
    },
    { weight: 2, arbitrary: fc.record({ monthEnd: fc.integer({ min: -90, max: 60 }) }) },
  ),
  confirmed: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 40 })),
  taken: fc.constantFrom(0, 0.5, 1),
  later: fc.integer({ min: 2, max: 9 }),
});

export const story: fc.Arbitrary<Story> = fc.record({
  seed: fc.nat({ max: 1_000_000 }),
  greed: fc.constantFrom('max' as const, 'max' as const, 'random' as const),
  zone: fc.constantFrom(...ZONES),
  startDay: fc.integer({ min: 0, max: 80 }),
  minute: minuteOfDay,
  daily: fc.constantFrom(400, 1000, 2000),
  end: fc.option(fc.integer({ min: 0, max: 70 }), { freq: 4 }),
  steps: fc.array(step, { minLength: 1, maxLength: 4 }),
});

/** One that ran for some days and then gets the budget or the end day it has once more, often near midnight. */
export const sentAgain: fc.Arbitrary<Story> = fc
  .tuple(story, step, fc.integer({ min: 1, max: 12 }), minuteOfDay, sent)
  .map(([made, one, days, minute, kind]) => ({
    ...made,
    // from the 6th of a month on: before that nothing can be told apart by the whole month and the days left
    startDay: 5 + (made.startDay % 20),
    end: made.end === null ? null : 30 + made.end,
    steps: [{ ...one, turn: { kind }, wait: { days, minute } }],
  }));

// ---------- the rules of before ----------

/**
 * `day`: the day of a raise counted by the old budget. `again`: a change that changes nothing counted as any
 * other. Neither is in `src` any more, so both are worked out from what is.
 */
export type Before = 'day' | 'again';

/** `itemAfter` without the rule for a change that changes nothing. */
function oldItemAfter(item: GuardItem, action: ChangeAction, at: Parameters<typeof itemAfter>[2]) {
  if (action.kind === 'set_end_day' && action.toDay === item.endDay) {
    // a move to another day counts the same, but for the day
    const moved = itemAfter(item, { ...action, toDay: addDays(action.toDay, 1) }, at);
    return { ...moved, endDay: item.endDay };
  }
  if (action.kind !== 'set_budget' || action.toMinor !== item.dailyMinor) {
    return itemAfter(item, action, at);
  }
  // with the budget in the rows and none of its own the item gets a new one, over the same budget before
  const { days } = itemAfter(item, action, at);
  return itemAfter({ ...item, dailyMinor: null, days }, action, at);
}

/**
 * The worst case of this month with `f x p` for the day of a raise in place of `f x b` (Q41.111, 4c and 5c). Once
 * that day is settled, `f x (b - p)` more read on it takes as much from what the days left can cost, and is in the
 * sum itself. Where this cannot be done the answer is that of now, which is never lower.
 */
function oldMinor(input: StateInput, minor: number): number {
  const [account] = input.accounts as [GuardAccount];
  const { since, dailyMinor } = account.items[0] as GuardItem;
  if (since === null || dailyMinor === null || input.inFlight.length > 0) return minor;
  const { day, previousMaxMinor } = since;
  const { dayPerMille, settleHours } = CAPABILITIES[account.platform].spend;
  const isSettled =
    dayStart(addDays(day, 1), account.timeZone) + settleHours * HOUR <= Date.parse(input.now);
  if (!isSettled || previousMaxMinor === 0 || previousMaxMinor >= dailyMinor) return minor;
  if (monthOf(day) !== monthOf(localDayAt(Date.parse(input.now), account.timeZone))) return minor;
  const less = Math.floor((dayPerMille * (dailyMinor - previousMaxMinor)) / 1000);
  const read = account.spend.find((row) => row.day === day)?.minor ?? 0;
  const spend = [
    ...account.spend.filter((row) => row.day !== day),
    { itemId: (account.items[0] as GuardItem).id, day, minor: read + less },
  ];
  const cost = worstCase({ ...input, accounts: [{ ...account, spend }] })[account.id];
  return cost ? cost.minor - less : minor;
}

// ---------- telling one ----------

export interface Told {
  looks: number;
  /** Looks at which the platform can spend at least 99 % of the worst case of this month or the next. */
  close: number;
  /** Looks without a worst case. */
  unknown: number;
  /** What the platform spends over the worst case, one line for each. */
  above: string[];
  hasRaise: boolean;
}

interface Running {
  item: GuardItem;
  /** The last day that has its row. */
  seen: string;
}

/** The rows of the days up to `last` on which it went on as it is. */
function withRows({ item, seen }: Running, last: string): GuardItem {
  const rows = new Map(item.days.map(({ day, maxMinor }) => [day, maxMinor]));
  for (let day = seen; day <= last; day = addDays(day, 1)) {
    if (item.status !== 'active' || (item.endDay !== null && day > item.endDay)) break;
    rows.set(day, Math.max(rows.get(day) ?? 0, item.dailyMinor as number));
  }
  const days = [...rows].map(([day, maxMinor]) => ({ day, maxMinor }));
  return { ...item, days: days.sort((a, b) => (a.day < b.day ? -1 : 1)) };
}

export function tell(platform: AdsPlatform, made: Story, before?: Before): Told {
  const { seed, greed, zone, daily, steps } = made;
  const sim = drive(platform, { seed, greed, zone });
  const told: Told = { looks: 0, close: 0, unknown: 0, above: [], hasRaise: false };
  const dayOf = (ms: number) => localDayAt(ms, zone);
  const afterOf = before === 'again' ? oldItemAfter : itemAfter;

  const firstRun = addDays('2027-01-01', made.startDay);
  let time = dayStart(firstRun, zone) + made.minute * MINUTE;
  const endDay = made.end === null ? null : addDays(firstRun, made.end);
  // the platform takes a campaign without an end day, the action has no type for it
  const id = sim.start(iso(time), daily, endDay as string);
  const from = addDays(firstDay(monthOf(firstRun)), -7);
  const change = (action: ChangeAction): GuardInput['inFlight'][number] => ({
    key: 'k',
    accountId: 'a1',
    platform,
    action,
    basis: { kind: 'runner', day: firstRun },
    reason: { code: 'test', figures: {} },
  });
  const start = { kind: 'set_status', objectId: id, planKey: null, status: 'active' } as const;
  const fresh: GuardItem = {
    id,
    ours: true,
    status: 'paused',
    dailyMinor: daily,
    lifetimeLeftMinor: null,
    endDay,
    days: [],
    since: null,
    edits: [],
  };
  const at = (sentAt: number, confirmedAt: number) => ({
    sentAt: iso(sentAt),
    confirmedAt: iso(confirmedAt),
    platform,
    timeZone: zone,
  });
  let running: Running = { item: afterOf(fresh, start, at(time, time)), seen: firstRun };

  /** By month, what is spent in it if nothing more is changed; asked anew after each change. */
  let spent = new Map<string, number>();
  const spentIn = (first: string): number => {
    const month = monthOf(first);
    const known = spent.get(month);
    if (known !== undefined) return known;
    const over = dayStart(addDays(first, daysInMonth(month)), zone);
    const minor = sim.world.spent(iso(over - 1), 'a1', month);
    spent.set(month, minor);
    return minor;
  };

  function look(
    now: number,
    item: GuardItem,
    inFlight: GuardInput['inFlight'],
    what: string,
  ): void {
    const text = iso(now);
    const spend = sim.world.figures(text).map(({ day, minor }) => ({ itemId: id, day, minor }));
    const input: StateInput = {
      now: text,
      stopped: false,
      total: { limitMinor: null, currency: 'USD', rates: {} },
      funds: null,
      accounts: [
        {
          id: 'a1',
          platform,
          origin: item.endDay === null ? 'connected' : 'managed',
          currency: 'USD',
          timeZone: zone,
          mode: 'automatic',
          stopped: false,
          limitMinor: null,
          figuresReadAt: text,
          from,
          spend,
          spentBeforeMinor: 0,
          items: [item],
        },
      ],
      inFlight,
    };
    const cost = worstCase(input).a1;
    told.looks += 1;
    if (!cost) {
      // more than can be computed, so nothing would be raised
      told.unknown += 1;
      return;
    }
    const minor = before === 'day' ? oldMinor(input, cost.minor) : cost.minor;
    const month = firstDay(monthOf(dayOf(now)));
    const next = addDays(month, daysInMonth(monthOf(month)));
    const [here, there] = [spentIn(month), spentIn(next)];
    if (here >= 0.99 * minor || there >= 0.99 * cost.nextMinor) told.close += 1;
    if (here > minor) told.above.push(`${what} ${text}: ${here} over ${minor}`);
    if (there > cost.nextMinor) {
      told.above.push(`${what} ${text}, next month: ${there} over ${cost.nextMinor}`);
    }
  }

  function send(action: ChangeAction, { confirmed, taken, later }: Step): void {
    const sentAt = time;
    const confirmedAt = time + confirmed * MINUTE;
    const takenAt = sentAt + Math.floor(confirmed * taken) * MINUTE;
    const today = dayOf(sentAt);
    const old = withRows(running, today);
    sim.act(iso(takenAt), action);
    spent = new Map();
    // The platform has it and we do not know: the item as it is, with the rows of the change (Q41.110). Before it
    // arrives there it is not a change yet, and what is spent without it was looked at after the one before.
    for (const now of new Set([takenAt, (takenAt + confirmedAt) / 2])) {
      const { days } = afterOf(old, action, at(sentAt, now));
      look(now, { ...old, days }, [change(action)], 'in flight');
    }
    const item = afterOf(old, action, at(sentAt, confirmedAt));
    running = { item, seen: today };
    for (const wait of [0, 1, 24, 24 * later]) {
      const now = confirmedAt + wait * HOUR;
      look(now, withRows(running, dayOf(now)), [], `${action.kind} and ${wait} h`);
    }
    time = confirmedAt;
  }

  const budget = (toMinor: number): ChangeAction => ({
    kind: 'set_budget',
    objectId: id,
    fromMinor: running.item.dailyMinor as number,
    // in twenties, so that every share of a day is a whole number
    toMinor: Math.min(1_000_000, Math.max(20, Math.round(toMinor / 20) * 20)),
  });
  /** The last day on which the budget was lowered while nothing ran. */
  let loweredPaused = '';

  for (const one of steps) {
    const { turn: what, wait } = one;
    let next = time;
    if ('minutes' in wait) next += wait.minutes * MINUTE;
    else if ('days' in wait) {
      next = dayStart(addDays(dayOf(time), wait.days), zone) + wait.minute * MINUTE;
    } else {
      const month = firstDay(monthOf(dayOf(time)));
      next = dayStart(addDays(month, daysInMonth(monthOf(month))), zone) + wait.monthEnd * MINUTE;
    }
    time = Math.max(time, next);
    const { status, dailyMinor, endDay: end } = running.item;
    const now = dailyMinor as number;
    switch (what.kind) {
      case 'raise':
        told.hasRaise = true;
        send(budget(now * what.to), one);
        break;
      case 'cut':
        if (status !== 'active') loweredPaused = dayOf(time + 100 * MINUTE);
        send(budget(now * what.to), one);
        break;
      case 'same_budget':
        send({ kind: 'set_budget', objectId: id, fromMinor: now, toMinor: now }, one);
        break;
      case 'move':
      case 'same_end': {
        const by = what.kind === 'move' ? what.by : 0;
        const today = dayOf(time);
        if (end === null && by === 0) break;
        const to = addDays(end ?? today, by);
        const toDay = by !== 0 && to < today ? today : to;
        send({ kind: 'set_end_day', objectId: id, fromDay: end, toDay }, one);
        break;
      }
      case 'pause':
        if (status !== 'active') break;
        send(
          { ...start, status: 'paused' },
          { ...one, confirmed: Math.min(what.after, one.confirmed) },
        );
        time += Math.max(0, what.after - one.confirmed) * MINUTE;
        told.hasRaise = true;
        send(budget(now * what.to), one);
        break;
      default:
        // not on the day of a cut (docs/DECISIONS.md, TADKS15B: the caller starts it later)
        if (status === 'active' || dayOf(time) <= loweredPaused) break;
        send(start, one);
    }
  }
  return told;
}
