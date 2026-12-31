// A home of figures that lives in memory: the simplest thing that obeys the rules F1 to F15, the reference
// that proves the stories can be satisfied. It is no example for a store. `fault` makes one of the faulty
// copies, which the stories must find.
import { newId } from '@erp/db/id';
import {
  type GoalRules,
  type StageTotals,
  type Total,
  type Verdict,
  verdictOf,
  verdictOfRates,
} from '@erp/experiment-rules';
import type { Goal, Outcome, TestState, VersionKey } from '@erp/experiments';
import type {
  FiguresHome,
  KeptVerdict,
  PlannedUnit,
  TestReportLike,
  TotalRow,
} from './figure-stories/home.ts';

export type FigureFault =
  | 'unit_counted_twice'
  | 'second_total_cut_like_the_first'
  | 'missing_in_the_totals'
  | 'lower_seq_wins'
  | 'leads_from_before_watching'
  | 'uncut_from_before_watching'
  | 'guards_from_before_watching'
  | 'counts_from_before_watching'
  | 'dropped_version_judged'
  | 'no_new_verdict_after_a_drop'
  | 'counts_of_the_moment'
  | 'ended_test_counts_days'
  | 'amount_below_zero_counts'
  | 'unnamed_unit_never_missing'
  | 'unit_not_counted_is_waited_for'
  | 'missing_of_every_goal'
  | 'rate_with_28_days'
  | 'no_new_verdict_after_a_result'
  | 'no_new_verdict_on_a_new_day'
  | 'no_new_verdict_when_complete';

type Unit = PlannedUnit & { counted: boolean; goalsDone: number; dueAt: string | null };
type Counts = Awaited<ReturnType<Required<FiguresHome>['kept']>>[number];
/** One unit of a slice, as it was read, with what the kind answered. */
type Asked = {
  unit: Unit;
  goalsDone: number;
  dueAt: string | null;
  value: number | null;
  isNamed: boolean;
};
type Slice = { goal: Goal; asked: Asked[]; now: Date } | null;

interface Test {
  input: Parameters<FiguresHome['open']>[0];
  state: TestState;
  outcome: Outcome | null;
  endedAt: string | null;
  versions: { key: VersionKey; droppedAt: string | null }[];
  units: Map<string, Unit>;
  totals: TotalRow[];
  /** The highest `seq` of each source. */
  seqs: Map<string, number>;
  answer: (goal: string, unit: string) => number | null | undefined;
  counts: Counts[];
  verdicts: KeptVerdict[];
  /** When the verdict was last worked out, and from what. */
  worked: { at: number; from: string } | null;
  closed: Pick<
    TestReportLike,
    'verdict' | 'winner' | 'drop' | 'leadsDiffer' | 'settledUntil'
  > | null;
}

const KEYS = ['a', 'b', 'c', 'd'] as const;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SLICE = 500;
const KEEP_EVERY = 5 * 60_000;

class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function must(holds: unknown, code: string): asserts holds {
  if (!holds) throw new Refusal(code);
}

const later = (iso: string, ms: number): string => new Date(Date.parse(iso) + ms).toISOString();
const uncutOf = (key: string): string => `${key}:uncut`;
const missingOf = (key: string): string => `${key}:missing`;
const rulesOf = ({ measure, better, baseline, tolerance, uncutBaseline }: Goal): GoalRules => ({
  measure,
  better,
  baseline,
  tolerance,
  uncutBaseline,
});

/** F3. `sort` keeps goals with equal hours in the order they stand. */
const inOrder = (test: Test): Goal[] =>
  [...test.input.goals].sort((x, y) => x.afterHours - y.afterHours);
const winnerGoal = (test: Test): Goal => {
  const goal = test.input.goals.find((g) => g.role === 'winner');
  must(goal, 'invalid');
  return goal;
};

/** F5: what cannot be a value counts as null. */
function resultOf(goal: Goal, value: number | null | undefined, least = 0): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < least) return null;
  if (goal.measure === 'share' && value !== 0 && value !== 1) return null;
  return goal.measure === 'amount' && !Number.isInteger(value) ? null : value;
}

export function figuresMemory(fault?: FigureFault): Required<FiguresHome> {
  const tests = new Map<string, Test>();
  const known = (id: string): Test => {
    const test = tests.get(id);
    must(test, 'not_found');
    return test;
  };

  function add(test: Test, goal: string, { stage, version }: Unit, value: number | null): void {
    const same = (r: TotalRow) =>
      r.goal === goal && r.stage === stage && r.version === version && r.source === 'units';
    let row = test.totals.find(same);
    if (!row) {
      row = { goal, stage, version, source: 'units', n: 0, sum: 0, squares: 0, hits: 0 };
      test.totals.push(row);
    }
    row.n += 1;
    row.sum += value ?? 0;
    row.squares += (value ?? 0) ** 2;
    row.hits += value ? 1 : 0;
  }

  /** The first part of a slice: reads the due units and asks for their values. */
  function ask(test: Test, now: Date): Slice {
    if (test.state === 'ended') return null;
    const due = [...test.units.values()]
      .filter((u) => u.counted && u.dueAt !== null && Date.parse(u.dueAt) <= now.getTime())
      .sort((x, y) => Date.parse(x.dueAt ?? '') - Date.parse(y.dueAt ?? ''));
    const goal = inOrder(test)[due[0]?.goalsDone ?? 0];
    if (!due[0] || !goal) return null;
    const asked = due
      .filter((u) => u.goalsDone === due[0]?.goalsDone)
      .slice(0, SLICE)
      .map((unit) => {
        const answer = test.answer(goal.key, unit.unit);
        const least = fault === 'amount_below_zero_counts' ? Number.NEGATIVE_INFINITY : 0;
        const value = resultOf(goal, answer, least);
        const isNamed = answer !== undefined;
        return { unit, goalsDone: unit.goalsDone, dueAt: unit.dueAt, value, isNamed };
      });
    return { goal, asked, now };
  }

  /** The second part, in one piece: nothing runs between two of its lines. */
  function settle(test: Test, slice: Slice): number {
    if (!slice) return 0;
    const { goal, asked, now } = slice;
    let settled = 0;
    for (const { unit, goalsDone, dueAt, value, isNamed } of asked) {
      const moved = unit.goalsDone !== goalsDone || unit.dueAt !== dueAt || !unit.counted;
      if (moved && fault !== 'unit_counted_twice') continue;
      if (value === null) {
        const givenUp = Date.parse(unit.seenAt) + goal.afterHours * HOUR + 7 * DAY;
        const isKept = fault === 'unnamed_unit_never_missing' && !isNamed;
        if (now.getTime() < givenUp || isKept) {
          unit.dueAt = later(now.toISOString(), 6 * HOUR);
          continue;
        }
        add(test, missingOf(goal.key), unit, null);
        if (fault === 'missing_in_the_totals') add(test, goal.key, unit, 0);
      } else if (goal.measure === 'amount') {
        const second =
          fault === 'second_total_cut_like_the_first' ? goal.capMinor : goal.uncutCapMinor;
        add(test, goal.key, unit, Math.min(value, goal.capMinor ?? 0));
        add(test, uncutOf(goal.key), unit, Math.min(value, second ?? 0));
      } else {
        add(test, goal.key, unit, value);
      }
      unit.goalsDone = goalsDone + 1;
      const next = inOrder(test)[unit.goalsDone];
      unit.dueAt = next ? later(unit.seenAt, next.afterHours * HOUR) : null;
      settled += 1;
    }
    return settled;
  }

  /** F10: while the test is watched, only what began since the winner came into use. */
  function stagesFor(test: Test, unlessFault: FigureFault) {
    const { stages, watchFrom } = test.input;
    if (test.state !== 'watching' || fault === unlessFault) return stages;
    return stages.filter((s) => Date.parse(s.from) >= Date.parse(watchFrom ?? ''));
  }

  /** The total of a goal and version, over all sources; of one stage or of all. */
  function sumOf(test: Test, goal: string, version: VersionKey, stage?: number): Total {
    const sum: Total = { n: 0, sum: 0, squares: 0, hits: 0 };
    for (const row of test.totals) {
      if (row.goal !== goal || row.version !== version) continue;
      if (stage !== undefined && row.stage !== stage) continue;
      sum.n += row.n;
      sum.sum += row.sum;
      sum.squares += row.squares;
      sum.hits += row.hits;
    }
    return sum;
  }
  const stageTotals = (test: Test, goal: string, unlessFault: FigureFault): StageTotals[] =>
    stagesFor(test, unlessFault).map(({ no, shares }) => ({
      shares,
      totals: Object.fromEntries(test.versions.map(({ key }) => [key, sumOf(test, goal, key, no)])),
    }));

  const daysAt = (test: Test, now: number): number => {
    const { startedAt, watchFrom } = test.input;
    const from = test.state === 'watching' ? (watchFrom ?? startedAt) : startedAt;
    return (now - Date.parse(from)) / DAY;
  };
  /** The units whose results are still to come, or came: one not counted is never measured. */
  const measured = (test: Test): Unit[] =>
    [...test.units.values()].filter((u) => u.counted || fault === 'unit_not_counted_is_waited_for');
  /** F12. */
  const completeAt = (test: Test, now: number): boolean =>
    now >= Date.parse(test.input.intakeUntil) && !measured(test).some((u) => u.dueAt !== null);

  /** F9 to F13; `minDays` is another one only to ask whether nothing but days is lacking. */
  function judge(test: Test, now: number, minDays = test.input.minDays): Verdict {
    const goal = winnerGoal(test);
    const days = daysAt(test, now);
    if (goal.measure === 'rate') {
      const of = (key: VersionKey) => sumOf(test, goal.key, key);
      const maxDays = fault === 'rate_with_28_days' ? 28 : test.input.maxDays;
      return verdictOfRates(of('a'), of('b'), days, maxDays);
    }
    const watching = test.state === 'watching';
    const left = test.versions
      .filter((v) => v.key !== 'a')
      .filter((v) => v.droppedAt === null || fault === 'dropped_version_judged')
      .map((v) => v.key);
    const counted = stagesFor(test, 'counts_from_before_watching');
    return verdictOf({
      goal: rulesOf(goal),
      guards: test.input.goals
        .filter((g) => g.role === 'guard')
        .map((g) => ({
          goal: rulesOf(g),
          stages: stageTotals(test, g.key, 'guards_from_before_watching'),
        })),
      stages: stageTotals(test, goal.key, 'leads_from_before_watching'),
      ...(goal.measure === 'amount' && {
        uncut: stageTotals(test, uncutOf(goal.key), 'uncut_from_before_watching'),
      }),
      challengers: watching && test.input.winner ? [test.input.winner] : left,
      drawnCounts: test.counts.flatMap(({ stage, counts }) => {
        const shares = counted.find((s) => s.no === stage)?.shares;
        return shares ? [{ shares, counts }] : [];
      }),
      days,
      minDays,
      complete: completeAt(test, now),
      watching,
    });
  }

  /** F14 on top of it. */
  function verdictAt(test: Test, now: number): Verdict {
    const verdict = judge(test, now);
    if (verdict.state !== 'winner') return verdict;
    const { key } = winnerGoal(test);
    const units = (goal: string) =>
      test.versions.reduce((n, v) => n + sumOf(test, goal, v.key).n, 0);
    const without = fault === 'missing_of_every_goal' ? test.input.goals.map((g) => g.key) : [key];
    const missing = without.reduce((n, goal) => n + units(missingOf(goal)), 0);
    if (missing <= 0.02 * (units(key) + missing)) return verdict;
    const state = completeAt(test, now) ? 'undecided' : 'too_early';
    return { ...verdict, state, winner: null, leadsDiffer: false };
  }

  /** For a winner goal of measure `amount`: the UTC day up to which every counted unit has its result. */
  function settledUntil(test: Test): string | null {
    const goal = winnerGoal(test);
    if (goal.measure !== 'amount') return null;
    const place = inOrder(test).indexOf(goal);
    const units = measured(test);
    if (!units.some((u) => u.goalsDone > place)) return null;
    const seen = (list: Unit[]) => list.map((u) => u.seenAt).sort();
    const oldest = seen(units.filter((u) => u.goalsDone <= place))[0];
    const day = oldest === undefined ? seen(units).at(-1) : later(oldest, -DAY);
    return day?.slice(0, 10) ?? null;
  }

  function waitingFor(test: Test, now: number, { state }: Verdict): TestReportLike['waitingFor'] {
    if (test.state === 'waits') return 'staff';
    if (test.state === 'ended' || state !== 'too_early') return null;
    if (now >= Date.parse(test.input.intakeUntil) && !completeAt(test, now)) return 'results';
    const isProven = judge(test, now, 0).state === 'winner';
    return isProven && daysAt(test, now) < test.input.minDays ? 'days' : 'units';
  }

  const fourOf = ({ state, winner, drop, leadsDiffer }: Verdict): KeptVerdict => ({
    state,
    winner,
    drop,
    leadsDiffer,
  });

  /** F11. */
  function keepCounts(test: Test): void {
    for (const { no, shares } of test.input.stages) {
      const drawn = [...test.units.values()]
        .filter((u) => u.counted && u.stage === no)
        .sort((x, y) => Date.parse(x.seenAt) - Date.parse(y.seenAt));
      for (let units = 200; units <= drawn.length; units *= 2) {
        if (test.counts.some((c) => c.stage === no && c.units === units)) continue;
        const first = fault === 'counts_of_the_moment' ? drawn : drawn.slice(0, units);
        const keys = KEYS.filter((key) => (shares[key] ?? 0) > 0);
        const counts = Object.fromEntries(
          keys.map((key) => [key, first.filter((u) => u.version === key).length]),
        );
        test.counts.push({ stage: no, units, counts });
      }
    }
  }

  /** F15. */
  function keepVerdict(test: Test, now: number): void {
    if (test.worked && now - test.worked.at < KEEP_EVERY) return;
    const dropped = test.versions.filter((v) => v.droppedAt !== null).map((v) => v.key);
    const from = JSON.stringify([
      fault === 'no_new_verdict_after_a_result' ? [] : test.totals,
      test.counts,
      fault === 'no_new_verdict_on_a_new_day' ? 0 : Math.floor(daysAt(test, now)),
      fault === 'no_new_verdict_when_complete' ? false : completeAt(test, now),
      fault === 'no_new_verdict_after_a_drop' ? [] : dropped,
    ]);
    if (test.worked?.from === from) return;
    test.worked = { at: now, from };
    const verdict = fourOf(verdictAt(test, now));
    if (JSON.stringify(verdict) !== JSON.stringify(test.verdicts.at(-1))) {
      test.verdicts.push(verdict);
    }
  }

  /** What the report of an ended test says of its verdict. */
  function closing(test: Test, now: number): NonNullable<Test['closed']> {
    const { state: verdict, ...rest } = fourOf(verdictAt(test, now));
    return { verdict, ...rest, settledUntil: settledUntil(test) };
  }
  function closedOf(test: Test, now: number): NonNullable<Test['closed']> {
    if (test.closed) return test.closed;
    const newest = test.verdicts.at(-1);
    if (test.units.size > 0 || !newest) return closing(test, now);
    const { state: verdict, ...rest } = newest;
    return { verdict, ...rest, settledUntil: null };
  }

  return {
    name: 'memory',
    scope: 'platform',

    async open(input) {
      const {
        goals,
        stages,
        units,
        winner,
        dropped = [],
        state = 'running',
      } = structuredClone(input);
      const named = [
        ...stages.flatMap((s) => Object.keys(s.shares) as VersionKey[]),
        ...units.map((u) => u.version),
        ...dropped.map((d) => d.key),
        winner ?? 'b',
      ];
      const count = 1 + Math.max(...named.map((key) => KEYS.indexOf(key)));
      const id = newId();
      const test: Test = {
        input: { ...structuredClone(input), goals, stages },
        state,
        outcome: null,
        endedAt: null,
        versions: KEYS.slice(0, count).map((key) => ({
          key,
          droppedAt: dropped.find((d) => d.key === key)?.at ?? null,
        })),
        units: new Map(),
        totals: [],
        seqs: new Map(),
        answer: () => undefined,
        counts: [],
        verdicts: [],
        worked: null,
        closed: null,
      };
      const [first] = inOrder(test);
      must(first, 'invalid');
      for (const unit of units) {
        const dueAt = later(unit.seenAt, first.afterHours * HOUR);
        test.units.set(unit.unit, { counted: true, ...unit, goalsDone: 0, dueAt });
      }
      tests.set(id, test);
      return id;
    },
    answers(id, value) {
      known(id).answer = value;
    },

    measureOnce: async (id, now) => settle(known(id), ask(known(id), now)),
    async measureTwice(id, now) {
      const test = known(id);
      const both = [ask(test, now), ask(test, now)];
      for (const slice of both) settle(test, slice);
    },
    async killedMeasure(id, now) {
      // The kind is asked; the transaction that was open is lost as a whole.
      ask(known(id), now);
    },

    totals: async (id) => structuredClone(known(id).totals),
    async unit(id, unit) {
      const row = known(id).units.get(unit);
      return row ? { goalsDone: row.goalsDone, dueAt: row.dueAt } : null;
    },

    async put(id, { source, seq, rows }) {
      const test = known(id);
      must(source !== 'units', 'invalid');
      const amounts = test.input.goals.filter((g) => g.measure === 'amount').map((g) => g.key);
      const keys = [...test.input.goals.map((g) => g.key), ...amounts.map(uncutOf)];
      const has = (key: string, { stage, version }: (typeof rows)[number]) =>
        rows.some((r) => r.goal === key && r.stage === stage && r.version === version);
      for (const row of rows) {
        must(keys.includes(row.goal), 'invalid');
        must(
          test.input.stages.some((s) => s.no === row.stage),
          'invalid',
        );
        must(
          test.versions.some((v) => v.key === row.version),
          'invalid',
        );
        must(!amounts.includes(row.goal) || has(uncutOf(row.goal), row), 'invalid');
      }
      if (seq < (test.seqs.get(source) ?? seq) && fault !== 'lower_seq_wins') return;
      test.seqs.set(source, seq);
      test.totals = [
        ...test.totals.filter((r) => r.source !== source),
        ...rows.map((r) => ({ ...r, source })),
      ];
    },

    async report(id, now) {
      const test = known(id);
      const stands = test.endedAt !== null && fault !== 'ended_test_counts_days';
      const time = stands ? Date.parse(test.endedAt ?? '') : now.getTime();
      const live = verdictAt(test, time);
      const goal = winnerGoal(test).key;
      return {
        state: test.state,
        outcome: test.outcome,
        ...(stands ? closedOf(test, time) : closing(test, time)),
        leads: live.leads,
        days: daysAt(test, time),
        units: Object.fromEntries(test.versions.map((v) => [v.key, sumOf(test, goal, v.key).n])),
        missing: Object.fromEntries(
          test.input.goals.map((g) => [
            g.key,
            test.versions.reduce((n, v) => n + sumOf(test, missingOf(g.key), v.key).n, 0),
          ]),
        ),
        waitingFor: waitingFor(test, time, live),
      };
    },
    async keep(id, now) {
      const test = known(id);
      if (test.endedAt !== null) {
        test.closed ??= closing(test, Date.parse(test.endedAt));
        return;
      }
      keepCounts(test);
      keepVerdict(test, now.getTime());
    },
    kept: async (id) => structuredClone(known(id).counts),
    keptVerdicts: async (id) => structuredClone(known(id).verdicts),
    async drop(id, key, now) {
      const version = known(id).versions.find((v) => v.key === key);
      must(version, 'invalid');
      version.droppedAt = now.toISOString();
    },
    async end(id, now) {
      Object.assign(known(id), { state: 'ended', outcome: 'stopped', endedAt: now.toISOString() });
    },
    async forget(id) {
      known(id).units.clear();
    },
  };
}
