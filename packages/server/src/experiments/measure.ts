// The results of units, the part both homes of the tests share (rules of the figures F2 to F8, design part
// 43): which tests are measured, what a kind is asked, and what its answers mean for the units of a slice. A
// home reads and writes the rows; no kind is named here, the goals of the test decide everything.
import type { Row } from '@erp/db';
import type { DueUnit, Goal, Scope, VersionKey } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import { ExperimentError } from './errors.ts';
import { type Reader, type TestKind, testKind, testKinds } from './kinds.ts';
import { badGoalKeys, canBe, settle, type TotalRow } from './reading.ts';
import { isOpen, type TestRow } from './row.ts';
import { within } from './start-forecast.ts';

/** The longest a kind may take to answer for one slice. */
const ASK_MS = 10_000;

/** A unit as its row holds it. */
export interface SliceUnit extends DueUnit {
  stage: number;
  counted: boolean;
  goalsDone: number;
  /** `due_at` as PostgreSQL writes it: a `Date` would lose the microseconds, and two rows could look alike. */
  due: string | null;
}

/** What one unit of a slice adds, and where it stands afterwards. */
export interface SettledUnit {
  unit: string;
  stage: number;
  version: VersionKey;
  /** Empty: it has no value yet and is asked again at `dueAt`. */
  adds: ReturnType<typeof settle>['adds'];
  goalsDone: number;
  dueAt: string | null;
}

/** The columns `sliceUnitOf` reads, for a `select` in the tenant home: a unit there has no `user_id`. */
export const TENANT_SLICE_UNIT_COLUMNS =
  'unit, version, stage, seen_at, counted, goals_done, due_at::text as due';
/** The same for the platform. */
export const SLICE_UNIT_COLUMNS = `user_id, ${TENANT_SLICE_UNIT_COLUMNS}`;

/** A row selected with the columns of its home. */
export const sliceUnitOf = (row: Row): SliceUnit => ({
  unit: row.unit as string,
  version: row.version as VersionKey,
  stage: row.stage as number,
  userId: (row.user_id ?? null) as string | null,
  seenAt: new Date(row.seen_at as Date | string).toISOString(),
  counted: row.counted as boolean,
  goalsDone: row.goals_done as number,
  due: row.due as string | null,
});

function report(code: string, kind: string, more: string): void {
  throttledReport(
    reportError,
    `experiments.measure:${kind}:${code}`,
    reportableError(new Error(), `experiments: measuring "${kind}": ${more} (${code})`),
    { requestId: 'experiments.measure' },
  );
}

/** The registered kinds of a home that have `measure` (F8). */
export function measuredKinds(scope: Scope): string[] {
  return testKinds()
    .filter((kind) => kind.scope === scope && kind.measure)
    .map((kind) => kind.key);
}

/**
 * The kind that measures the units of `test`, or null: the test is not open, or its results are handed in
 * (F8), or a goal has a key that cannot be measured, which is reported (F2).
 */
export function measuringKind(test: TestRow | null, scope: Scope): TestKind | null {
  if (!test || !isOpen(test.state) || !measuredKinds(scope).includes(test.kind)) return null;
  if (badGoalKeys(test.goals).length > 0) {
    report('goal_key', test.kind, `the test ${test.id} is left out`);
    return null;
  }
  return testKind(test.kind) ?? null;
}

/** What went wrong with a kind, without its message, which may hold data: the code, the kind, the frames. */
function failure(kind: string, error: unknown): ExperimentError {
  const code =
    (error as { code?: unknown } | null)?.code === 'no_answer' ? 'no_answer' : 'measure_failed';
  const out = new ExperimentError(code, { detail: { kind } });
  out.stack = reportableError(error, code).stack ?? code;
  return out;
}

/**
 * Asks the kind for the units of one goal; answers a value or null for each. A value that cannot be one and a
 * unit the answer does not name are null; `bad` counts them, and they are reported by a code (F5). A name that
 * was not asked for is passed by. A kind that throws or takes longer than `limitMs` is an `ExperimentError`
 * (`measure_failed`, `no_answer`) with the kind as its only detail; what it answers later is lost.
 */
export async function askKind(
  kind: TestKind,
  read: Reader,
  goal: Goal,
  units: readonly DueUnit[],
  limitMs = ASK_MS,
): Promise<{ values: ReadonlyMap<string, number | null>; bad: number }> {
  // Copies with these four members alone: the kind may keep or change what it is given.
  const asked = units.map(({ unit, seenAt, userId, version }) => ({
    unit,
    seenAt,
    userId,
    version,
  }));
  const ask = async () => kind.measure?.(read, goal, asked);
  let answer: ReadonlyMap<string, number | null>;
  try {
    const answered = await within(ask(), limitMs);
    if (!(answered instanceof Map)) throw new TypeError('the answer is no map');
    answer = answered;
  } catch (error) {
    throw failure(kind.key, error);
  }

  const values = new Map<string, number | null>();
  let bad = 0;
  for (const { unit } of units) {
    const value = answer.get(unit);
    const isValue = canBe(goal, value);
    if (!isValue && value !== null) bad += 1;
    values.set(unit, isValue ? value : null);
  }
  if (bad > 0) {
    report('bad_value', kind.key, `${bad} of ${units.length} units have no value that can be one`);
  }
  return { values, bad };
}

/**
 * What the values mean for the units of a slice (F4, F5, F7). `read`: the units the kind was asked for.
 * `locked`: the same rows, read again under their lock. One that is not there, counts no more, or waits for
 * another goal or since another time than was read is left out: another slice or a takeover was first.
 */
export function settleUnits(
  goals: readonly Goal[],
  read: readonly SliceUnit[],
  locked: readonly SliceUnit[],
  values: ReadonlyMap<string, number | null>,
  now: Date,
): SettledUnit[] {
  const before = new Map(read.map((unit) => [unit.unit, unit]));
  return locked.flatMap(({ unit, stage, version, seenAt, counted, goalsDone, due }) => {
    const was = before.get(unit);
    if (!was || !counted || goalsDone !== was.goalsDone || due !== was.due) return [];
    const next = settle({ goals, goalsDone, seenAt, value: values.get(unit), now });
    return [
      { unit, stage, version, adds: next.adds, goalsDone: next.goalsDone, dueAt: next.dueAt },
    ];
  });
}

/**
 * What a slice adds to the totals: one row per goal, stage and version, in the order of this key. A home
 * writes the rows in this order, so that two slices never wait for each other in a circle.
 */
export function addsOfSlice(settled: readonly SettledUnit[]): readonly TotalRow[] {
  const rows = new Map<string, TotalRow>();
  for (const { stage, version, adds } of settled) {
    for (const add of adds) {
      const key = JSON.stringify([add.goal, stage, version]);
      const row = rows.get(key);
      if (!row) {
        rows.set(key, { ...add, stage, version });
        continue;
      }
      row.n += add.n;
      row.sum += add.sum;
      row.squares += add.squares;
      row.hits += add.hits;
    }
  }
  const order = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
  return [...rows.values()].sort(
    (x, y) => order(x.goal, y.goal) || x.stage - y.stage || order(x.version, y.version),
  );
}
