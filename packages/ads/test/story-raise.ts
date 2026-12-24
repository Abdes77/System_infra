// One campaign from its start through a few changes, spent by the simulated platform and counted by the
// kernel as a caller keeps it: a row for each day it ran, and `itemAfter` for each change. Every look
// compares what the platform spends by the end of this month and of the next, if nothing more is changed,
// with the worst case of that moment.
//
// `tell` looks from the moment on at which the platform has a change, `tellLate` from the instant of its verdict: the
// change is up to 60 minutes on its way (Q41.110, decision 30), and what the guard answered at that instant is
// compared too.
import * as fc from 'fast-check';
import {
  addDays,
  dayStart,
  daysInMonth,
  firstDay,
  localDayAt,
  monthOf,
  weekStart,
} from '../src/calendar.ts';
import { CAPABILITIES } from '../src/capabilities.ts';
import type { Change, ChangeAction } from '../src/change.ts';
import { worstCase } from '../src/funds.ts';
import { type GuardAccount, type GuardItem, guardChanges } from '../src/guard.ts';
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

/** Everything of a story but its steps. */
type Opening = Omit<Story, 'steps'>;

/** The campaign at the platform and as the caller knows it, with what both can be asked. */
function open(platform: AdsPlatform, made: Opening, afterOf: typeof itemAfter) {
  const { seed, greed, zone, daily } = made;
  const sim = drive(platform, { seed, greed, zone });
  const dayOf = (ms: number) => localDayAt(ms, zone);

  const firstRun = addDays('2027-01-01', made.startDay);
  const time = dayStart(firstRun, zone) + made.minute * MINUTE;
  const endDay = made.end === null ? null : addDays(firstRun, made.end);
  // the platform takes a campaign without an end day, the action has no type for it
  const id = sim.start(iso(time), daily, endDay as string);
  const from = addDays(firstDay(monthOf(firstRun)), -7);
  const change = (action: ChangeAction): Change => ({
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
  const running: Running = { item: afterOf(fresh, start, at(time, time)), seen: firstRun };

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
  /** The platform has the change at this instant. */
  const act = (takenAt: number, action: ChangeAction): void => {
    sim.act(iso(takenAt), action);
    spent = new Map();
  };

  /** What the kernel is told at an instant: the figures of then, and nothing limits the campaign. */
  const inputAt = (now: number, item: GuardItem, inFlight: Change[]): StateInput => {
    const text = iso(now);
    const spend = sim.world.figures(text).map(({ day, minor }) => ({ itemId: id, day, minor }));
    return {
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
  };
  /** What the platform spends in the month of an instant and in the next one. */
  const months = (now: number): [number, number] => {
    const month = firstDay(monthOf(dayOf(now)));
    return [spentIn(month), spentIn(addDays(month, daysInMonth(monthOf(month))))];
  };

  /** The budget or the end day of a turn on this item; null for one that changes neither, or nothing. */
  const actionOf = (what: Turn, { dailyMinor, endDay: end }: GuardItem, today: string) => {
    const now = dailyMinor as number;
    const budget = (toMinor: number): ChangeAction => ({
      kind: 'set_budget',
      objectId: id,
      fromMinor: now,
      // in twenties, so that every share of a day is a whole number
      toMinor: Math.min(1_000_000, Math.max(20, Math.round(toMinor / 20) * 20)),
    });
    switch (what.kind) {
      case 'raise':
      case 'cut':
      case 'pause':
        return budget(now * what.to);
      case 'same_budget':
        return { kind: 'set_budget', objectId: id, fromMinor: now, toMinor: now } as const;
      case 'move':
      case 'same_end': {
        const by = what.kind === 'move' ? what.by : 0;
        if (end === null && by === 0) return null;
        const to = addDays(end ?? today, by);
        const toDay = by !== 0 && to < today ? today : to;
        return { kind: 'set_end_day', objectId: id, fromDay: end, toDay } as const;
      }
      default:
        return null;
    }
  };
  return { sim, time, start, running, dayOf, at, change, act, inputAt, months, actionOf };
}

export function tell(platform: AdsPlatform, made: Story, before?: Before): Told {
  const told: Told = { looks: 0, close: 0, unknown: 0, above: [], hasRaise: false };
  const afterOf = before === 'again' ? oldItemAfter : itemAfter;
  const campaign = open(platform, made, afterOf);
  const { start, dayOf, at, change, act, inputAt, months, actionOf } = campaign;
  const { zone } = made;
  let { time, running } = campaign;

  function look(now: number, item: GuardItem, inFlight: Change[], what: string): void {
    const input = inputAt(now, item, inFlight);
    const cost = worstCase(input).a1;
    told.looks += 1;
    if (!cost) {
      // more than can be computed, so nothing would be raised
      told.unknown += 1;
      return;
    }
    const minor = before === 'day' ? oldMinor(input, cost.minor) : cost.minor;
    const [here, there] = months(now);
    if (here >= 0.99 * minor || there >= 0.99 * cost.nextMinor) told.close += 1;
    if (here > minor) told.above.push(`${what} ${input.now}: ${here} over ${minor}`);
    if (there > cost.nextMinor) {
      told.above.push(`${what} ${input.now}, next month: ${there} over ${cost.nextMinor}`);
    }
  }

  function send(action: ChangeAction, { confirmed, taken, later }: Step): void {
    const sentAt = time;
    const confirmedAt = time + confirmed * MINUTE;
    const takenAt = sentAt + Math.floor(confirmed * taken) * MINUTE;
    const today = dayOf(sentAt);
    const old = withRows(running, today);
    act(takenAt, action);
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

  /** The last day on which the budget was lowered while nothing ran. */
  let loweredPaused = '';

  for (const one of made.steps) {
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
    const { status } = running.item;
    const action = actionOf(what, running.item, dayOf(time));
    if (what.kind === 'start') {
      // not on the day of a cut (docs/DECISIONS.md, TADKS15B: the caller starts it later)
      if (status !== 'active' && dayOf(time) > loweredPaused) send(start, one);
      continue;
    }
    if (action === null) continue;
    if (what.kind === 'pause') {
      if (status !== 'active') continue;
      send(
        { ...start, status: 'paused' },
        { ...one, confirmed: Math.min(what.after, one.confirmed) },
      );
      time += Math.max(0, what.after - one.confirmed) * MINUTE;
    }
    if (what.kind === 'raise' || what.kind === 'pause') told.hasRaise = true;
    if (what.kind === 'cut' && status !== 'active') loweredPaused = dayOf(time + 100 * MINUTE);
    send(action, one);
  }
  return told;
}

// ---------- a change on its way ----------

const MOVE: Turn = { kind: 'move', by: 5 };

/** `wait` before it, or `toEnd` minutes before the end of the week or the month that is `skip` ends further on. */
interface LateStep {
  turn: Turn;
  wait: Step['wait'] | { toEnd: number; skip: number; isMonth: boolean };
  /** Minutes from the verdict until the platform has it, and from then until it is confirmed. */
  way: number;
  confirmed: number;
}

export interface LateStory extends Opening {
  steps: LateStep[];
  /** After the steps: two changes this many minutes apart, 0 for both in one list. */
  pair: { gap: number; first: LateStep; second: LateStep } | null;
}

const way = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(60, 60, 59, 45, 30) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 60 }) },
);
const lateStep: fc.Arbitrary<LateStep> = fc.record({
  turn,
  wait: fc.oneof(
    { weight: 1, arbitrary: step.map(({ wait }) => wait) },
    {
      weight: 4,
      arbitrary: fc.record({
        toEnd: fc.integer({ min: 1, max: 150 }),
        skip: fc.constantFrom(0, 0, 0, 1),
        isMonth: fc.boolean(),
      }),
    },
  ),
  way,
  confirmed: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 40 })),
});
const opening = story.map(({ steps: _, ...made }): Opening => made);

/** One to three changes, each sent when the one before is confirmed, most of them close before an end. */
export const lateStory: fc.Arbitrary<LateStory> = fc
  .tuple(opening, fc.array(lateStep, { minLength: 1, maxLength: 3 }))
  .map(([made, steps]) => ({ ...made, steps, pair: null }));

/** Two changes at once or up to 20 minutes apart, now and then after another one. */
export const latePair: fc.Arbitrary<LateStory> = fc
  .tuple(
    opening,
    fc.array(lateStep, { maxLength: 1 }),
    fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 20 })),
    lateStep,
    lateStep,
  )
  .map(([made, steps, gap, first, second]) => ({
    ...made,
    steps,
    pair: { gap, first, second },
  }));

/** The same account in euros, where no budget is under the smallest one of a platform, with limits that never refuse. */
function unlimited(input: StateInput): StateInput {
  const limitMinor = 100_000_000_000;
  return {
    ...input,
    total: { limitMinor: 1e15, currency: 'EUR', rates: {} },
    funds: { receivedMinor: 1e15, currency: 'EUR' },
    accounts: input.accounts.map((account) => ({ ...account, currency: 'EUR', limitMinor })),
  };
}

export interface ToldLate {
  /** Changes sent, and those of them in the last 150 minutes of a week or a month. */
  sent: number;
  nearEnd: number;
  /** Looks with a change in flight, and verdicts at the sending. */
  looks: number;
  verdicts: number;
  unknown: number;
  /** What the platform spends over the worst case and over the figures of the verdict. */
  aboveInFlight: string[];
  aboveJudged: string[];
}

/** The longest time on the way. */
const WAY = 60 * MINUTE;

/**
 * A story with every change up to 60 minutes on its way, looked at from the instant of its verdict. The figures of a
 * look are those of then, before the platform has the change.
 *
 * `isOld`: by the rules of before, which counted no time on the way. They are not in `src` any more, but an hour
 * earlier on the same day it answers what they did: the day on which a change works at the latest is then the one
 * of `now` + `effectMinutes`, and everything else is counted by days. In the first hour of a day both are the same. Of
 * a change that works after midnight even when it is there at once, the guard then has a look more than before, so
 * what is found over it was over the old one too.
 */
export function tellLate(platform: AdsPlatform, made: LateStory, isOld = false): ToldLate {
  const told: ToldLate = {
    sent: 0,
    nearEnd: 0,
    looks: 0,
    verdicts: 0,
    unknown: 0,
    aboveInFlight: [],
    aboveJudged: [],
  };
  const campaign = open(platform, made, itemAfter);
  const { sim, start, dayOf, at, change, act, inputAt, months, actionOf } = campaign;
  const { zone } = made;
  const { period } = CAPABILITIES[platform].spend;
  let { time, running } = campaign;

  const asked = (now: number, item: GuardItem, inFlight: Change[]): StateInput => {
    const input = inputAt(now, item, inFlight);
    return isOld && dayOf(now - WAY) === dayOf(now) ? { ...input, now: iso(now - WAY) } : input;
  };

  /** The instant on which the week of the platform, or for `isMonth` the month, of a day is over. */
  function endOf(day: string, isMonth: boolean): number {
    if (period.kind === 'week' && !isMonth) {
      return dayStart(addDays(weekStart(day, period.startsOn), 7), zone);
    }
    const month = monthOf(day);
    return dayStart(addDays(firstDay(month), daysInMonth(month)), zone);
  }

  function waitFor(wait: LateStep['wait']): void {
    let next = time;
    if ('toEnd' in wait) {
      let end = endOf(dayOf(time), wait.isMonth);
      for (let n = 0; n < wait.skip; n += 1) end = endOf(dayOf(end), wait.isMonth);
      if (end - wait.toEnd * MINUTE < time) end = endOf(dayOf(end), wait.isMonth);
      next = end - wait.toEnd * MINUTE;
    } else if ('minutes' in wait) next += wait.minutes * MINUTE;
    else if ('days' in wait) {
      next = dayStart(addDays(dayOf(time), wait.days), zone) + wait.minute * MINUTE;
    } else next = endOf(dayOf(time), true) + wait.monthEnd * MINUTE;
    time = Math.max(time, next);
  }

  function counted(sentAt: number): void {
    told.sent += 1;
    const isNear = [true, false].some(
      (isMonth) => endOf(dayOf(sentAt), isMonth) - sentAt <= 150 * MINUTE,
    );
    if (isNear) told.nearEnd += 1;
  }

  const toDayOf = (action: ChangeAction) => (action.kind === 'set_end_day' ? action.toDay : '');

  interface Sent {
    action: ChangeAction;
    sentAt: number;
    arrivesAt: number;
  }

  /** The item as it is with these changes in flight, and the rows they may have made up to `now` (Q41.110). */
  function flying(old: GuardItem, sent: readonly Sent[], now: number): GuardItem {
    let after = old;
    for (const { action, sentAt } of sent) after = itemAfter(after, action, at(sentAt, now));
    return { ...old, days: after.days };
  }

  /** Changes in flight together, the last of them just judged; `judged` are those of its list. */
  function send(old: GuardItem, sent: readonly Sent[], judged: readonly ChangeAction[]): void {
    const { sentAt } = sent.at(-1) as Sent;
    const arrivesAt = Math.max(sentAt, ...sent.map((one) => one.arrivesAt));
    const changes = sent.map(({ action }) => change(action));
    const order = [...sent].sort((a, b) => a.arrivesAt - b.arrivesAt);
    const looks: { now: number; cost: ReturnType<typeof worstCase>[string] | undefined }[] = [];
    let verdict: ReturnType<typeof guardChanges>[number] | undefined;
    const arrived = new Set<Sent>();
    // what is there before the last one is sent
    const arriveUntil = (now: number) => {
      for (const one of order) {
        if (one.arrivesAt >= now || arrived.has(one)) continue;
        act(one.arrivesAt, one.action);
        arrived.add(one);
      }
    };
    for (const now of new Set([
      sentAt,
      (sentAt + arrivesAt) / 2,
      Math.max(sentAt, arrivesAt - 1),
    ])) {
      arriveUntil(now);
      if (now === sentAt) {
        const before = sent.filter(({ action }) => !judged.includes(action));
        const inFlight = before.map(({ action }) => change(action));
        const input = unlimited(asked(now, flying(old, before, now), inFlight));
        const verdicts = guardChanges({ ...input, changes: judged.map(change), approved: [] });
        // what is refused is not sent, and counts for nothing after it: then the first one of the list was sent before
        const isSent = verdicts.slice(0, -1).every(({ verdict: is }) => is === 'allowed');
        const [first, ...others] = judged as [ChangeAction, ...ChangeAction[]];
        verdict = isSent
          ? verdicts.at(-1)
          : guardChanges({
              ...input,
              accounts: unlimited(asked(now, flying(old, sent.slice(0, 1), now), [])).accounts,
              inFlight: [...inFlight, change(first)],
              changes: others.map(change),
              approved: [],
            }).at(-1);
      }
      looks.push({ now, cost: worstCase(asked(now, flying(old, sent, now), changes)).a1 });
    }
    arriveUntil(Number.POSITIVE_INFINITY);

    const text = iso(sentAt);
    for (const { now, cost } of looks) {
      told.looks += 1;
      if (!cost) {
        told.unknown += 1;
        continue;
      }
      const [here, there] = months(now);
      if (here > cost.minor) {
        told.aboveInFlight.push(`${text}, at ${iso(now)}: ${here} over ${cost.minor}`);
      }
      if (there > cost.nextMinor) {
        told.aboveInFlight.push(`${text}, at ${iso(now)}, next: ${there} over ${cost.nextMinor}`);
      }
    }
    told.verdicts += 1;
    const worst = verdict?.worstCase;
    if (!worst) {
      told.unknown += 1;
      return;
    }
    const [here, there] = months(sentAt);
    const { accountMinor, accountNextMinor, fundsNeededMinor } = worst;
    if (here > accountMinor) told.aboveJudged.push(`${text}: ${here} over ${accountMinor}`);
    if (there > accountNextMinor) {
      told.aboveJudged.push(`${text}, next: ${there} over ${accountNextMinor}`);
    }
    if (fundsNeededMinor === null) return;
    // two days after the last end day it can have, and after the change arrived, nothing more is spent
    const ends = [dayOf(sentAt), old.endDay ?? '', ...sent.map(({ action }) => toDayOf(action))];
    const ever = sim.total(iso(dayStart(addDays(ends.sort().at(-1) as string, 3), zone)));
    if (ever > fundsNeededMinor) {
      told.aboveJudged.push(`${text}, ever: ${ever} over ${fundsNeededMinor}`);
    }
  }

  /** One change alone, and the item once it is confirmed. */
  function sendOne(action: ChangeAction, one: LateStep): void {
    counted(time);
    const old = withRows(running, dayOf(time));
    const arrivesAt = time + one.way * MINUTE;
    send(old, [{ action, sentAt: time, arrivesAt }], [action]);
    const confirmedAt = arrivesAt + one.confirmed * MINUTE;
    running = { item: itemAfter(old, action, at(time, confirmedAt)), seen: dayOf(time) };
    time = confirmedAt;
  }

  /** The last day on which the budget was lowered while nothing ran: the caller starts it later. */
  let loweredPaused = '';
  for (const one of made.steps) {
    const { turn: what } = one;
    waitFor(one.wait);
    const { status } = running.item;
    if (what.kind === 'start') {
      if (status !== 'active' && dayOf(time) > loweredPaused) sendOne(start, one);
      continue;
    }
    if (what.kind === 'pause') {
      if (status !== 'active') continue;
      sendOne({ ...start, status: 'paused' }, one);
    }
    const action = actionOf(what, running.item, dayOf(time));
    if (action === null) continue;
    sendOne(action, one);
    if (what.kind === 'cut' && status !== 'active') loweredPaused = running.item.since?.day ?? '';
  }

  if (made.pair !== null) {
    const { gap, first, second } = made.pair;
    waitFor(first.wait);
    const old = withRows(running, dayOf(time));
    const isPaused = old.status !== 'active';
    const actionIn = (what: Turn, item: GuardItem, today: string): ChangeAction | null => {
      if (what.kind === 'pause') return { ...start, status: 'paused' };
      // of a campaign that runs the last kind of turn is one more end day, so that no pair is lost
      if (what.kind === 'start') return isPaused ? { ...start } : actionOf(MOVE, item, today);
      return actionOf(what, item, today);
    };
    const a = actionIn(first.turn, old, dayOf(time));
    if (a === null) return told;
    const known = itemAfter(old, a, at(time, time));
    const b = actionIn(second.turn, known, dayOf(time + gap * MINUTE));
    if (b === null) return told;
    // the caller's: a budget lowered while paused and started on the same day (decision 30)
    const isStart = [a, b].some((one) => one.kind === 'set_status' && one.status === 'active');
    const isLowered = [first, second].some(({ turn: { kind } }) => kind === 'cut');
    if (isPaused && isStart && (isLowered || dayOf(time) <= loweredPaused)) return told;
    counted(time);
    const sentA = { action: a, sentAt: time, arrivesAt: time + first.way * MINUTE };
    const sentAt = time + gap * MINUTE;
    counted(sentAt);
    const both = [sentA, { action: b, sentAt, arrivesAt: sentAt + second.way * MINUTE }];
    send(old, both, gap === 0 ? [a, b] : [b]);
  }
  return told;
}
