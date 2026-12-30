// From totals to a verdict: the part both homes of the tests share (rules of the figures F1 to F16, design
// part 43), so that they differ in SQL only. No clock and no database: every time is an argument. The rules
// that decide are those of `@erp/experiment-rules`; a call it refuses is not caught here, the home reports it.
import { DEFAULTS } from '@erp/ads-signals';
import {
  type GoalRules,
  type StageTotals,
  type Total,
  type Verdict,
  type VerdictInput,
  verdictOf,
  verdictOfRates,
} from '@erp/experiment-rules';
import type { Goal, Json, Outcome, Stage, TestState, VersionKey } from '@erp/experiments';
import type { TestRow } from './row.ts';

/** The source of the units the engine keeps itself (F1). */
export const OWN_SOURCE = 'units';
/** How many due units one slice reads (F4). */
export const SLICE = 500;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** A unit without a value is asked again after this long (F5). */
export const ASK_AGAIN_MS = 6 * HOUR;
/** This long after its goal's time it is missing (F5). */
export const GIVE_UP_MS = 7 * DAY;
/** The longest goal key: `<goal>:missing` must still fit (F2). */
const GOAL_KEY_MOST = 72;
/** The first number of units at which the split of a stage is kept; then twice as many each time (F11). */
const FIRST_SIZE = 200;
/** Above this part of missing units no winner is named (F14). */
const MOST_MISSING = 0.02;

/** A total of one goal, stage and version. */
export interface TotalRow {
  goal: string;
  stage: number;
  version: VersionKey;
  n: number;
  sum: number;
  squares: number;
  hits: number;
}

export interface ReadingInput {
  test: TestRow;
  /** Summed over sources. */
  totals: readonly TotalRow[];
  /** The split counts kept (F11). */
  counts: readonly {
    stage: number;
    units: number;
    counts: Partial<Record<VersionKey, number>>;
  }[];
  /**
   * F8: null unless the engine measures this test's units itself. `waiting`: counted units with a `due_at`.
   * `oldestWaiting`: the oldest `seen_at` of the counted units whose winner goal is not settled. `newest`:
   * the newest `seen_at` of all counted units; null when there is none (or the units are deleted).
   */
  own: null | { waiting: number; oldestWaiting: string | null; newest: string | null };
  /** Of an ended test: the event `figures_closed`, or the newest `verdict` event before the end. */
  closed?: { event: 'figures_closed' | 'verdict'; detail: Json } | null;
  /** Of an ended test `test.endedAt` counts, not this. */
  now: Date;
}

export interface Reading {
  verdict: Verdict;
  /** Since the start, while watching since the winner came into use; fractions included. */
  days: number;
  complete: boolean;
  /** Units per goal key whose value never came. */
  missing: Readonly<Record<string, number>>;
  tooManyMissing: boolean;
}

export interface TestReport {
  state: TestState;
  outcome: Outcome | null;
  verdict: Verdict['state'];
  winner: VersionKey | null;
  drop: Verdict['drop'];
  leads: Verdict['leads'];
  leadsDiffer: boolean;
  settledUntil: string | null;
  days: number;
  units: Partial<Record<VersionKey, number>>;
  missing: Readonly<Record<string, number>>;
  waitingFor: 'units' | 'days' | 'results' | 'staff' | null;
}

/** What the event `figures_closed` holds, and what the event `verdict` holds of it. */
type Kept = Pick<Verdict, 'state' | 'winner' | 'drop' | 'leadsDiffer'>;
type Closed = Kept & { days: number; complete: boolean; settledUntil: string | null };

/** F2: the goal under which the second total of an amount stands. */
export const uncutKey = (key: string): string => `${key}:uncut`;
/** F2: the goal under which the units are counted whose value never came. */
export const missingKey = (key: string): string => `${key}:missing`;

/** F3: the goals in the order they are read. */
export function goalOrder(goals: readonly Goal[]): readonly Goal[] {
  // The sort is stable: goals with equal hours stay as they stand.
  return [...goals].sort((x, y) => x.afterHours - y.afterHours);
}

/** F2: the goal keys that cannot be measured. */
export function badGoalKeys(goals: readonly Goal[]): string[] {
  return goals
    .map((goal) => goal.key)
    .filter((key) => [...key].length > GOAL_KEY_MOST || key.includes(':'));
}

/** F5: whether `value` can be the value of a unit for this goal. */
export function canBe(goal: Goal, value: number | null | undefined): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false;
  if (goal.measure === 'share') return value === 0 || value === 1;
  return goal.measure !== 'amount' || Number.isInteger(value);
}

/**
 * F2, F5, F7: what one unit's answer means now. `value` undefined: the answer did not name the unit.
 * `adds` goes to the totals of the unit's stage and version. `bad`: an answer that is to be reported.
 */
export function settle(input: {
  goals: readonly Goal[];
  goalsDone: number;
  seenAt: string;
  value: number | null | undefined;
  now: Date;
}): {
  adds: readonly Omit<TotalRow, 'stage' | 'version'>[];
  goalsDone: number;
  dueAt: string | null;
  bad: boolean;
} {
  const { goalsDone, value, now } = input;
  const order = goalOrder(input.goals);
  const goal = order[goalsDone];
  if (!goal) return { adds: [], goalsDone, dueAt: null, bad: false };

  const seen = Date.parse(input.seenAt);
  const dueFor = (next: Goal): number => seen + next.afterHours * HOUR;
  const row = (key: string, y: number) => ({
    goal: key,
    n: 1,
    sum: y,
    squares: y * y,
    hits: y === 0 ? 0 : 1,
  });
  const moved = (adds: readonly Omit<TotalRow, 'stage' | 'version'>[], bad: boolean) => {
    const next = order[goalsDone + 1];
    return {
      adds,
      goalsDone: goalsDone + 1,
      dueAt: next ? new Date(dueFor(next)).toISOString() : null,
      bad,
    };
  };

  if (!canBe(goal, value)) {
    const bad = value !== null;
    if (now.getTime() < dueFor(goal) + GIVE_UP_MS) {
      const dueAt = new Date(now.getTime() + ASK_AGAIN_MS).toISOString();
      return { adds: [], goalsDone, dueAt, bad };
    }
    return moved([row(missingKey(goal.key), 0)], bad);
  }
  if (goal.measure !== 'amount') return moved([row(goal.key, value)], false);
  // A test with an amount goal cannot be stored without both caps (`checkTest`).
  const cut = (cap: number | null): number => Math.min(value, cap as number);
  return moved(
    [row(goal.key, cut(goal.capMinor)), row(uncutKey(goal.key), cut(goal.uncutCapMinor))],
    false,
  );
}

/** F11: the sizes a stage has reached that are not kept yet. */
export function sizesToKeep(units: number, kept: readonly number[]): number[] {
  const sizes: number[] = [];
  for (let size = FIRST_SIZE; size <= units; size *= 2) {
    if (!kept.includes(size)) sizes.push(size);
  }
  return sizes;
}

function winnerGoal({ test }: ReadingInput): Goal {
  const goal = test.goals.find((g) => g.role === 'winner');
  if (!goal) throw new TypeError(`experiment ${test.id}: no goal with the role winner`);
  return goal;
}

/** The moment the figures are read at: an ended test stands still. */
function timeOf({ test, now }: Pick<ReadingInput, 'test' | 'now'>): number {
  return test.state === 'ended' && test.endedAt !== null ? Date.parse(test.endedAt) : now.getTime();
}

/**
 * F10: whether the winner is watched, at the moment `timeOf` names. An ended test stands still, so one that was
 * watched until its end is read as it was then; `watch_from` is set only when a winner comes into use.
 */
const isWatched = ({ state, watchFrom }: TestRow): boolean =>
  state === 'watching' || (state === 'ended' && watchFrom !== null);

function daysOf(input: Pick<ReadingInput, 'test' | 'now'>): number {
  const { startedAt, watchFrom } = input.test;
  const from = isWatched(input.test) ? (watchFrom ?? startedAt) : startedAt;
  return from === null ? 0 : Math.max(0, (timeOf(input) - Date.parse(from)) / DAY);
}

/** What F12 asks: of the units of a test only whether one still waits. */
type CompleteInput = Pick<ReadingInput, 'test' | 'now'> & {
  own: null | Pick<NonNullable<ReadingInput['own']>, 'waiting'>;
};

/** F12. */
function completeOf(input: CompleteInput): boolean {
  const { intakeUntil } = input.test;
  if (intakeUntil === null || timeOf(input) < Date.parse(intakeUntil)) return false;
  return input.own === null || input.own.waiting === 0;
}

/** The total of a goal and version; of one stage or of all. */
function totalOf(
  totals: readonly TotalRow[],
  goal: string,
  version: VersionKey,
  stage?: number,
): Total {
  const total: Total = { n: 0, sum: 0, squares: 0, hits: 0 };
  for (const row of totals) {
    if (row.goal !== goal || row.version !== version) continue;
    if (stage !== undefined && row.stage !== stage) continue;
    total.n += row.n;
    total.sum += row.sum;
    total.squares += row.squares;
    total.hits += row.hits;
  }
  return total;
}

/** The units in the totals of `goal`, of all versions and stages. */
const unitsOf = (totals: readonly Pick<TotalRow, 'goal' | 'n'>[], goal: string): number =>
  totals.reduce((n, row) => (row.goal === goal ? n + row.n : n), 0);

/**
 * F14: the units whose value for the winner goal `goal` never came, out of all that are settled. The totals may be
 * those of the whole test.
 */
export function missingResults(
  goal: string,
  totals: readonly Pick<TotalRow, 'goal' | 'n'>[],
): { missing: number; settled: number; tooMany: boolean } {
  const missing = unitsOf(totals, missingKey(goal));
  const settled = unitsOf(totals, goal) + missing;
  return { missing, settled, tooMany: missing > MOST_MISSING * settled };
}

const rulesOf = ({ measure, better, baseline, tolerance, uncutBaseline }: Goal): GoalRules => ({
  measure,
  better,
  baseline,
  tolerance,
  uncutBaseline,
});

/**
 * F10: the stages whose units count. While a winner is watched those that began since it came into use, its own first.
 * That one begins with `watch_from`, or together with the stage it follows when the clock that wrote that one ran ahead
 * (`applyMove`). A drop between the two begins at that same moment too, so the winner's own is the last of them: the
 * figures that made it win stand in the stages before and must not speak for it once more.
 */
function stagesThatCount(test: TestRow): readonly Stage[] {
  if (!isWatched(test) || test.watchFrom === null) return test.stages;
  const since = Date.parse(test.watchFrom);
  const begins = test.stages.map(({ from }) => Date.parse(from));
  const own = begins.indexOf(since);
  if (own >= 0) return test.stages.slice(own);
  const later = begins.findLastIndex((at, i) => at > since && at === begins[i - 1]);
  const first = later >= 0 ? later : begins.findIndex((at) => at > since);
  return first < 0 ? [] : test.stages.slice(first);
}

/**
 * F9, F10: the whole input of `verdictOf`. Null for a winner goal of measure `rate`, which
 * `verdictOfRates` judges.
 */
export function verdictInputOf(input: ReadingInput): VerdictInput | null {
  const { test, totals, counts } = input;
  const goal = winnerGoal(input);
  if (goal.measure === 'rate') return null;

  const watching = isWatched(test);
  const stages = stagesThatCount(test);
  const stageTotals = (key: string): StageTotals[] =>
    stages.map(({ no, shares }) => ({
      shares,
      totals: Object.fromEntries(
        test.versions.map((v) => [v.key, totalOf(totals, key, v.key, no)]),
      ),
    }));

  return {
    goal: rulesOf(goal),
    // A guard goal of measure `rate` is left out: `verdictOf` refuses the measure, and no kind has one.
    guards: test.goals
      .filter((g) => g.role === 'guard' && g.measure !== 'rate')
      .map((g) => ({ goal: rulesOf(g), stages: stageTotals(g.key) })),
    stages: stageTotals(goal.key),
    ...(goal.measure === 'amount' && { uncut: stageTotals(uncutKey(goal.key)) }),
    challengers:
      watching && test.winner !== null
        ? [test.winner]
        : test.versions.filter((v) => v.key !== 'a' && v.droppedAt === null).map((v) => v.key),
    drawnCounts: counts.flatMap((kept) => {
      const shares = stages.find((s) => s.no === kept.stage)?.shares;
      return shares ? [{ shares, counts: kept.counts }] : [];
    }),
    days: daysOf(input),
    minDays: test.minDays,
    complete: completeOf(input),
    watching,
  };
}

/** F13. Below the least days of `compareRates` it takes no test: that one only waits for its end. */
function ratesVerdict(input: ReadingInput, key: string): Verdict {
  const { maxDays } = input.test;
  const days = daysOf(input);
  if (maxDays < (DEFAULTS.compareRates?.minDays as number)) {
    const state = days < maxDays ? 'too_early' : 'undecided';
    return { state, winner: null, drop: [], leads: {}, leadsDiffer: false };
  }
  const sumOf = (version: VersionKey) => totalOf(input.totals, key, version);
  return verdictOfRates(sumOf('a'), sumOf('b'), days, maxDays);
}

/** The verdict of the figures as they are now, with F14 on top. */
function liveReading(input: ReadingInput): Reading {
  const { test, totals } = input;
  const { key } = winnerGoal(input);
  const rules = verdictInputOf(input);
  let verdict = rules ? verdictOf(rules) : ratesVerdict(input, key);

  const missing = Object.fromEntries(
    test.goals.map((g) => [g.key, unitsOf(totals, missingKey(g.key))]),
  );
  const { tooMany: tooManyMissing } = missingResults(key, totals);
  const complete = completeOf(input);
  if (tooManyMissing && verdict.state === 'winner') {
    const state = complete ? 'undecided' : 'too_early';
    verdict = { ...verdict, state, winner: null, leadsDiffer: false };
  }
  // Of a version that has nothing to compare yet the rules say 0, which would look like an answer.
  const leads: Verdict['leads'] = Object.fromEntries(
    Object.entries(verdict.leads).filter(([, lead]) => lead.units > 0),
  );
  verdict = { ...verdict, leads };
  return { verdict, days: daysOf(input), complete, missing, tooManyMissing };
}

/**
 * For a winner goal of measure `amount` whose units the engine keeps: the UTC day up to which every counted
 * unit has its result.
 */
function settledUntilOf(input: ReadingInput): string | null {
  const { own, totals } = input;
  const goal = winnerGoal(input);
  if (goal.measure !== 'amount' || own === null) return null;
  // Before the first result there is nothing to speak of.
  if (unitsOf(totals, goal.key) + unitsOf(totals, missingKey(goal.key)) === 0) return null;
  const time =
    own.oldestWaiting !== null
      ? Date.parse(own.oldestWaiting) - DAY
      : own.newest !== null
        ? Date.parse(own.newest)
        : null;
  return time === null ? null : new Date(time).toISOString().slice(0, 10);
}

const keptOf = ({ state, winner, drop, leadsDiffer }: Kept): Kept => ({
  state,
  winner,
  drop,
  leadsDiffer,
});

/**
 * The reading and `settledUntil`. Of an ended test the kept event speaks: `figures_closed` always, the
 * last `verdict` only when there are no units to work it out from (F16, "an ended test stands still").
 */
function read(input: ReadingInput): Reading & { settledUntil: string | null } {
  const live = liveReading(input);
  const closed = input.test.state === 'ended' ? (input.closed ?? null) : null;
  const hasUnits = input.own !== null && input.own.newest !== null;
  if (closed === null || (closed.event === 'verdict' && hasUnits)) {
    return { ...live, settledUntil: settledUntilOf(input) };
  }
  // Written by `closingDetail`, or as `verdictDetail` by the tick.
  const detail = closed.detail as unknown as Closed;
  const verdict: Verdict = { ...keptOf(detail), leads: live.verdict.leads };
  return closed.event === 'figures_closed'
    ? {
        ...live,
        verdict,
        days: detail.days,
        complete: detail.complete,
        settledUntil: detail.settledUntil,
      }
    : { ...live, verdict, settledUntil: null };
}

/** F9 to F14. */
export function readingOf(input: ReadingInput): Reading {
  const { settledUntil: _, ...reading } = read(input);
  return reading;
}

/** What an event `verdict` holds (F15). No leads: they are worked out anew, and an event is short. */
export const verdictDetail = ({ state, winner, drop, leadsDiffer }: Verdict) => ({
  state,
  winner,
  drop: drop.map(({ key, goal }) => ({ key, goal })),
  leadsDiffer,
});

/** What `figures_closed` holds: worked out from the figures, whatever `closed` says. */
export function closingDetail(input: ReadingInput): Json {
  const { verdict, days, complete } = liveReading(input);
  return { ...verdictDetail(verdict), days, complete, settledUntil: settledUntilOf(input) };
}

/** What the figures still wait for: the first that holds. */
function waitingFor(input: ReadingInput, { verdict, complete }: Reading): TestReport['waitingFor'] {
  const { state, minDays, intakeUntil } = input.test;
  if (state === 'waits') return 'staff';
  if (state === 'ended' || verdict.state !== 'too_early') return null;
  const intakeOver = intakeUntil !== null && timeOf(input) >= Date.parse(intakeUntil);
  if (intakeOver && !complete) return 'results';
  // Whether nothing but days is lacking: the rules are asked without them.
  const rules = verdictInputOf(input);
  const isProven = rules !== null && verdictOf({ ...rules, minDays: 0 }).state === 'winner';
  return isProven && rules.days < minDays ? 'days' : 'units';
}

/** The report of a test, of both homes. */
export function reportFrom(input: ReadingInput): TestReport {
  const { test, totals } = input;
  const reading = read(input);
  const { verdict, days, missing, settledUntil } = reading;
  const { key } = winnerGoal(input);
  return {
    state: test.state,
    outcome: test.outcome,
    verdict: verdict.state,
    winner: verdict.winner,
    drop: verdict.drop,
    leads: verdict.leads,
    leadsDiffer: verdict.leadsDiffer,
    settledUntil,
    days,
    units: Object.fromEntries(test.versions.map((v) => [v.key, totalOf(totals, key, v.key).n])),
    missing,
    waitingFor: waitingFor(input, reading),
  };
}

/** F15: whether the verdict is another one than the one kept. */
export function verdictChanged(kept: Json | null, next: Verdict): boolean {
  if (kept === null) return true;
  const before = kept as unknown as Kept;
  const told = ({ state, winner, drop, leadsDiffer }: Kept): string =>
    JSON.stringify([state, winner, drop.map((d) => [d.key, d.goal]), leadsDiffer]);
  return told(before) !== told(next);
}

/**
 * F15: what a new verdict depends on beside the totals. While these and the totals stay the same it is not worked
 * out again. How many units were drawn is not among them: a split that is broken is seen with the next total, and
 * after a day at the latest.
 */
export function verdictMarks(input: CompleteInput): {
  wholeDays: number;
  complete: boolean;
  dropped: readonly VersionKey[];
  rev: number;
} {
  const { versions, rev } = input.test;
  return {
    wholeDays: Math.floor(daysOf(input)),
    complete: completeOf(input),
    dropped: versions.filter((v) => v.droppedAt !== null).map((v) => v.key),
    rev,
  };
}
