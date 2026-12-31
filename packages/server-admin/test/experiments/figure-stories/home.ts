// What a home of tests must be able to do with figures, and what a story about them is. The stories are
// the specification of every home (memory, platform, tenant): each home connects itself through
// `FiguresHome` and never edits a story. Every clock is an argument: no story asks what time it is.
import { newId } from '@erp/db/id';
import type { Goal, Outcome, Scope, Stage, TestState, VersionKey } from '@erp/experiments';
import { expect } from 'vitest';

/** A unit as its row holds it when the story begins. No goal of it is measured yet. */
export interface PlannedUnit {
  /** `visitor:<id>`, of this story alone. */
  unit: string;
  /** ISO, UTC. */
  seenAt: string;
  /** The version in the row: the one it was drawn for, also when it was given `a` for a refusal. */
  version: VersionKey;
  stage: number;
  /** Default true. */
  counted?: boolean;
}

/** One total a caller hands in. `goal` is a key of the test, or `<key>:uncut` for one of measure `amount`. */
export interface HandedRow {
  goal: string;
  stage: number;
  version: VersionKey;
  n: number;
  sum: number;
  squares: number;
  hits: number;
}
export type TotalRow = HandedRow & { source: string };

export type VerdictState =
  | 'too_early'
  | 'winner'
  | 'no_better'
  | 'no_difference'
  | 'undecided'
  | 'broken';

/** What an event `verdict` keeps. `goal` 0 is the winner goal, `i + 1` the guard goal `i`. */
export interface KeptVerdict {
  state: VerdictState;
  winner: VersionKey | null;
  drop: readonly { key: VersionKey; goal: number }[];
  leadsDiffer: boolean;
}

export interface LeadLike {
  units: number;
  lead: number;
  low: number;
  high: number;
  enough: boolean;
  uncutLead: number | null;
}

/** The report of a test, as far as a story reads it. */
export interface TestReportLike {
  state: TestState;
  outcome: Outcome | null;
  verdict: VerdictState;
  winner: VersionKey | null;
  drop: KeptVerdict['drop'];
  leads: Readonly<Partial<Record<VersionKey, LeadLike>>>;
  leadsDiffer: boolean;
  /** A UTC day, `YYYY-MM-DD`. */
  settledUntil: string | null;
  /** Fractions included. */
  days: number;
  /** A version without a result is 0 or left out. */
  units: Readonly<Partial<Record<VersionKey, number>>>;
  /** Units per goal whose value never came. A goal without one is 0 or left out. */
  missing: Readonly<Record<string, number>>;
  waitingFor: 'units' | 'days' | 'results' | 'staff' | null;
}

/** A member a later step brings is optional until then; a story that needs it says which one is absent. */
export interface FiguresHome {
  name: 'memory' | 'platform' | 'tenant';
  scope: Scope;
  /**
   * A running test of the measured stand-in kind, with these goals, shares, units and later stages, on a
   * subject of its own. It is stored exactly as given, past the moves and their checks. Its versions are
   * `a` up to the last one that `stages`, `units`, `winner` or `dropped` names. Each unit waits for its
   * first goal. State `running` and delivery `drawn` unless said.
   */
  open(input: {
    goals: readonly Goal[];
    stages: readonly Stage[];
    units: readonly PlannedUnit[];
    startedAt: string;
    intakeUntil: string;
    minDays: number;
    maxDays: number;
    delivery?: 'drawn' | 'outside';
    state?: 'running' | 'waits' | 'watching';
    winner?: VersionKey;
    watchFrom?: string;
    dropped?: readonly { key: VersionKey; at: string }[];
  }): Promise<string>;
  /** What `measure` will answer for a unit and goal from now on; undefined: the unit is not named. */
  answers(testId: string, value: (goal: string, unit: string) => number | null | undefined): void;
  /**
   * One slice of due units; answers how many units it settled: those that moved on to their next goal, with a
   * value or as missing. One that is only asked again later is not settled.
   */
  measureOnce(testId: string, now: Date): Promise<number>;
  /** Two slices at once: both have read the same units and asked the kind before one of them writes. */
  measureTwice(testId: string, now: Date): Promise<void>;
  /** One slice whose process dies after its first write. It does not reject. */
  killedMeasure(testId: string, now: Date): Promise<void>;
  /** In any order. */
  totals(testId: string): Promise<readonly TotalRow[]>;
  /** Null: there is no such row. */
  unit(testId: string, unit: string): Promise<{ goalsDone: number; dueAt: string | null } | null>;
  /** Sets the totals of a source. A refusal is an error with a `code`; a lower `seq` is none. TAB2S04b. */
  put?(
    testId: string,
    input: { source: string; seq: number; rows: readonly HandedRow[] },
  ): Promise<void>;
  /** TAB2S04c. */
  report?(testId: string, now: Date): Promise<TestReportLike>;
  /**
   * Keeps verdict and split counts as a tick does, and closes the figures of an ended test. TAB2S04c.
   * That a verdict is worked out at most every five minutes is kept by the tick that calls it (TAB2S07a), not
   * here: between two calls of a story lie more than five, so a home may count them or not.
   */
  keep?(testId: string, now: Date): Promise<void>;
  /** The split counts kept so far, in any order. TAB2S04c. */
  kept?(
    testId: string,
  ): Promise<
    readonly { stage: number; units: number; counts: Partial<Record<VersionKey, number>> }[]
  >;
  /** The verdicts kept so far, the oldest first. TAB2S04c. */
  keptVerdicts?(testId: string): Promise<readonly KeptVerdict[]>;
  /** Drops a version, as TAB3 will, without touching a total. TAB2S04c. */
  drop?(testId: string, key: VersionKey, now: Date): Promise<void>;
  /** Ends the test with the outcome `stopped`. TAB2S04c. */
  end?(testId: string, now: Date): Promise<void>;
  /** Deletes the units of an ended test, as the tick does 30 days after the end. TAB2S04c. */
  forget?(testId: string): Promise<void>;
}

export interface FigureStory {
  id: string;
  group: 'units' | 'handed' | 'verdict';
  title: string;
  run(home: FiguresHome): Promise<void>;
}

// What the stories share. Everything goes through `FiguresHome`; nothing here knows a home.

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

/**
 * Day 0 of every story: 00:00 UTC, 28 days ago. So near, because a real tick of another software test
 * may delete the units of a test that ended 30 days ago; a test of a story ends on day 5 at the earliest.
 */
const DAY_0 = Math.floor(Date.now() / DAY) * DAY - 28 * DAY;

export const at = (day: number, hour = 0, minute = 0): Date =>
  new Date(DAY_0 + day * DAY + (hour * 60 + minute) * MINUTE);
export const iso = (day: number, hour = 0, minute = 0): string =>
  at(day, hour, minute).toISOString();
/** The UTC day of a report. */
export const dayOf = (day: number): string => iso(day).slice(0, 10);

/** A share read a day after the unit was seen; it names the winner. */
export function goal(key: string, over: Partial<Goal> = {}): Goal {
  return {
    key,
    measure: 'share',
    better: 'more',
    role: 'winner',
    afterHours: 24,
    baseline: 0.2,
    capMinor: null,
    uncutCapMinor: null,
    uncutBaseline: null,
    currency: null,
    tolerance: 0.1,
    ...over,
  };
}

/** An amount in cents, cut at 100.00 and, for the second total, at 500.00. */
export const money = (key: string, over: Partial<Goal> = {}): Goal =>
  goal(key, {
    measure: 'amount',
    baseline: 5_000,
    uncutBaseline: 5_000,
    capMinor: 10_000,
    uncutCapMinor: 50_000,
    currency: 'EUR',
    ...over,
  });

export const stage = (no: number, day: number, shares: Stage['shares']): Stage => ({
  no,
  from: iso(day),
  shares,
});

/** One stage at 50/50, 14 to 60 days, open for units until day 20: what a story leaves out. */
export const evenly = {
  stages: [stage(1, 0, { a: 5000, b: 5000 })],
  startedAt: iso(0),
  intakeUntil: iso(20),
  minDays: 14,
  maxDays: 60,
} as const;

export const planned = (
  version: VersionKey,
  seenAt: string,
  over: Partial<PlannedUnit> = {},
): PlannedUnit => ({ unit: `visitor:${newId()}`, seenAt, version, stage: 1, ...over });

/** `pattern`, one letter per unit, `times` times over; a unit is seen `step` minutes after the one before. */
export function crowd(
  pattern: string,
  times: number,
  { stage: no = 1, from, step = 1 }: { stage?: number; from: Date; step?: number },
): PlannedUnit[] {
  return [...pattern.repeat(times)].map((version, i) =>
    planned(version as VersionKey, new Date(from.getTime() + i * step * MINUTE).toISOString(), {
      stage: no,
    }),
  );
}

/** Totals in short: goal, stage, version, source, n, sum, squares, hits. */
export type ShortRow = readonly [
  goal: string,
  stage: number,
  version: VersionKey,
  source: string,
  n: number,
  sum: number,
  squares: number,
  hits: number,
];

/** The totals are exactly `rows`. A row of no units says nothing, so a home may keep it or not. */
export async function totalsAre(
  home: FiguresHome,
  id: string,
  rows: readonly ShortRow[],
): Promise<void> {
  const inShort = (await home.totals(id))
    .filter((r) => r.n !== 0 || r.sum !== 0 || r.squares !== 0 || r.hits !== 0)
    .map((r): ShortRow => [r.goal, r.stage, r.version, r.source, r.n, r.sum, r.squares, r.hits]);
  const sorted = (list: readonly ShortRow[]) =>
    [...list].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
  expect(sorted(inShort), 'the totals').toEqual(sorted(rows));
}

/** The row of a unit: how many goals are settled, and when the next one is read. */
export async function unitIs(
  home: FiguresHome,
  id: string,
  { unit }: PlannedUnit,
  goalsDone: number,
  dueAt: string | null,
): Promise<void> {
  const row = await home.unit(id, unit);
  expect(row, `the row of ${unit}`).not.toBeNull();
  const due = row?.dueAt ? new Date(row.dueAt).toISOString() : null;
  expect({ goalsDone: row?.goalsDone, dueAt: due }).toEqual({ goalsDone, dueAt });
}

/** Slice after slice at `now`, until exactly `count` units were settled and no more are. */
export async function settles(
  home: FiguresHome,
  id: string,
  now: Date,
  count: number,
): Promise<void> {
  let settled = 0;
  // 500 a slice, and at most four goals that each leave a slice that is not full.
  for (let i = 0; i < Math.ceil(count / 500) + 4 && settled < count; i += 1) {
    settled += await home.measureOnce(id, now);
  }
  expect(settled, 'settled units').toBe(count);
  expect(await home.measureOnce(id, now), 'settled after the last').toBe(0);
}

/** The home with the members a story needs, which must all be there. */
export function having<K extends keyof FiguresHome>(home: FiguresHome, ...members: K[]) {
  for (const member of members) expect(home[member], `the home has ${member}`).toBeDefined();
  return home as FiguresHome & Required<Pick<FiguresHome, K>>;
}
