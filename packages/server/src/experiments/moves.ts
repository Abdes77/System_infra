// What both homes of the tests decide the same way (design part 43): may a test move, what the row
// is afterwards, and the event that is written with it. Nothing here reads a clock, knows SQL or
// asks a gate: a home locks and reads the row, asks here, writes `set` with a compare-and-set on
// `rev` and the event beside it, all in one transaction.
import {
  checkTest,
  type Goal,
  type Json,
  nextState,
  type Outcome,
  type Scope,
  type Stage,
  type TestInput,
  type VersionKey,
} from '@erp/experiments';
import { unstorableText } from '../storable-text.ts';
import type { By } from './by.ts';
import { ExperimentError } from './errors.ts';
import type { Confirm, GateAnswer, GateTest } from './gates.ts';
import { type TestKind, testKind } from './kinds.ts';
import { isOpen, type TestRow } from './row.ts';

type Issue = { path: string; code: string };

/** The event of a move. `detail` holds codes and numbers only: never content, a ref or a name. */
export interface MoveEvent {
  event:
    | 'created'
    | 'replaced'
    | 'started'
    | 'stage'
    | 'stopped'
    | 'dropped'
    | 'return_wanted'
    | 'rechecked';
  detail: Readonly<Record<string, Json>>;
  origin: By['origin'];
  staffId: string | null;
  /** ISO, UTC. */
  at: string;
}

export interface Move {
  /** The new values of the row; `rev` is one more than the row had. */
  set: Partial<TestRow>;
  event: MoveEvent;
}

const KEYS: readonly VersionKey[] = ['a', 'b', 'c', 'd'];
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** How long the check of a start holds without a watcher: the tick of the home comes more often. */
const CHECKED_MS: Readonly<Record<Scope, number>> = {
  platform: 60 * MINUTE_MS,
  tenant: 180 * MINUTE_MS,
};
/** How many lists and objects the content of a version may hold inside one another. */
const MAX_DEPTH = 100;
const STOP_CODE = /^[a-z][a-z0-9_.:]{0,79}$/;

const invalid = (...issues: Issue[]) => new ExperimentError('invalid', { issues });

const staffIdOf = (by: By): string | null => (by.origin === 'staff' ? by.staffId : null);

const eventOf = (
  event: MoveEvent['event'],
  detail: MoveEvent['detail'],
  by: By,
  at: string,
): MoveEvent => ({ event, detail, origin: by.origin, staffId: staffIdOf(by), at });

/** A goal with the fields a goal has, and no other. */
const goalOf = (goal: Goal): Goal => ({
  key: goal.key,
  measure: goal.measure,
  better: goal.better,
  role: goal.role,
  afterHours: goal.afterHours,
  baseline: goal.baseline,
  capMinor: goal.capMinor,
  uncutCapMinor: goal.uncutCapMinor,
  uncutBaseline: goal.uncutBaseline,
  currency: goal.currency,
  tolerance: goal.tolerance,
});

/**
 * Why JSON cannot be stored: `characters` (`unstorableText`, in a name or a value) or `depth`, for
 * JSON nested so deep that writing it could end in a full call stack. Null when it can.
 */
function storeFault(value: unknown, depth = 0): 'characters' | 'depth' | null {
  if (typeof value === 'string') return unstorableText(value) ? 'characters' : null;
  if (typeof value !== 'object' || value === null) return null;
  if (depth === MAX_DEPTH) return 'depth';
  for (const [name, inner] of Object.entries(value)) {
    const fault = unstorableText(name) ? 'characters' : storeFault(inner, depth + 1);
    if (fault) return fault;
  }
  return null;
}

/** The fields of a valid input that cannot be stored as they are given. */
function unstorableFields({ key, subject, name, versions, goals }: TestInput): Issue[] {
  const fields: [path: string, value: unknown][] = [
    ['key', key],
    ['subject', subject],
    ['name', name],
    ...versions.flatMap(({ ref, content }, i): [string, unknown][] => [
      [`versions[${i}].ref`, ref],
      [`versions[${i}].content`, content],
    ]),
    ...goals.map((goal, i): [string, unknown] => [`goals[${i}]`, goalOf(goal)]),
  ];
  return fields.flatMap(([path, value]) => {
    const code = storeFault(value);
    return code ? [{ path, code }] : [];
  });
}

/** Refuses a test with a problem; `input` holds `delivery`, `watchedBy` and `state` beside the test. */
function check(input: TestInput & Pick<TestRow, 'delivery' | 'watchedBy' | 'state'>): void {
  const issues = checkTest(input);
  // Only a valid input can be read through.
  const found = issues.length > 0 ? issues : unstorableFields(input);
  if (found.length > 0) throw invalid(...found);
}

/** The registered kind of a test of `scope`, once the whole test holds for a start. */
function checkedKind(scope: Scope, input: TestInput): TestKind {
  const kind = testKind(input.kind);
  if (!kind) throw new ExperimentError('unknown_kind');
  if (kind.scope !== scope) throw new ExperimentError('wrong_home');
  const { delivery, watchedBy } = kind;
  check({ ...input, delivery, watchedBy, state: 'running' });
  return kind;
}

/** The shares in the order of the versions, each of which has one. */
const sharesOf = (versions: readonly unknown[], shares: Stage['shares']): Stage['shares'] =>
  Object.fromEntries(KEYS.slice(0, versions.length).map((key) => [key, shares[key] ?? 0]));

/** The columns a draft takes from its input. */
function draftOf(input: TestInput, kind: TestKind, now: string): Partial<TestRow> {
  return {
    kind: kind.key,
    subject: input.subject,
    name: input.name,
    delivery: kind.delivery,
    watchedBy: kind.watchedBy,
    versions: input.versions.map(({ ref, content }, i) => ({
      key: KEYS[i] as VersionKey,
      ref,
      content,
      droppedAt: null,
      dropCode: null,
    })),
    stages: [{ no: 1, from: now, shares: sharesOf(input.versions, input.shares) }],
    goals: input.goals.map(goalOf),
    minDays: input.minDays,
    maxDays: input.maxDays,
  };
}

/** The input a stored test would be made from, with `shares`. */
const inputOf = (row: TestRow, shares: Stage['shares']): TestInput => ({
  kind: row.kind,
  subject: row.subject,
  name: row.name,
  versions: row.versions,
  shares,
  goals: row.goals,
  minDays: row.minDays,
  maxDays: row.maxDays,
});

function newestStage(row: TestRow): Stage {
  const stage = row.stages.at(-1);
  if (!stage) throw new Error(`the test ${row.id} has no stage`);
  return stage;
}

/** What a gate is asked about: the test as it is stored. */
export const gateTestOf = (row: TestRow, scope: Scope): GateTest => ({
  id: row.id,
  scope,
  kind: row.kind,
  subject: row.subject,
  origin: row.origin,
  delivery: row.delivery,
  watchedBy: row.watchedBy,
  versions: row.versions,
  stages: row.stages,
  goals: row.goals,
  minDays: row.minDays,
  maxDays: row.maxDays,
  rev: row.rev,
});

/** Refuses a caller who saw another `rev` than the row has; one who names none is not asked. */
function mustHaveSeen(row: TestRow, rev: number | undefined): void {
  if (rev !== undefined && row.rev !== rev) throw new ExperimentError('changed_since');
}

function passed(answer: GateAnswer): asserts answer is Extract<GateAnswer, { ok: true }> {
  if (answer.ok) return;
  const { code, detail } = answer;
  throw new ExperimentError(code, detail === undefined ? {} : { detail });
}

/** A new draft. The watch only looks after tests, it writes none down. */
export function createMove(scope: Scope, id: string, input: TestInput, by: By, now: Date): Move {
  if (by.origin === 'watch') throw invalid({ path: 'origin', code: 'watch' });
  const kind = checkedKind(scope, input);
  const at = now.toISOString();
  return {
    set: {
      id,
      key: input.key ?? null,
      ...draftOf(input, kind, at),
      state: 'draft',
      origin: by.origin,
      staffId: staffIdOf(by),
      rev: 1,
      createdAt: at,
      updatedAt: at,
    },
    event: eventOf('created', { rev: 1 }, by, at),
  };
}

/** A test that the AI rewrote or started is one of the AI, with the limits of those, and stays one. */
const originAfter = (row: TestRow, by: By): TestRow['origin'] =>
  by.origin === 'ai' ? 'ai' : row.origin;

/** A draft written anew as a whole; its `key` stays, and who wrote it down unless the AI does now. */
export function replaceMove(
  row: TestRow,
  scope: Scope,
  rev: number,
  input: TestInput,
  by: By,
  now: Date,
): Move {
  if (row.state !== 'draft') throw new ExperimentError('wrong_state');
  if (row.rev !== rev) throw new ExperimentError('changed_since');
  const kind = checkedKind(scope, input);
  const at = now.toISOString();
  const next = row.rev + 1;
  return {
    // A forecast was made for what the draft said before.
    set: {
      ...draftOf(input, kind, at),
      forecast: null,
      origin: originAfter(row, by),
      rev: next,
      updatedAt: at,
    },
    event: eventOf('replaced', { rev: next }, by, at),
  };
}

/** Before the gate: may this draft start, for a caller who saw `confirm.rev`? The gate's question. */
export function startQuestion(row: TestRow, scope: Scope, confirm: Confirm | undefined): GateTest {
  if (typeof confirm?.rev !== 'number') throw invalid({ path: 'rev', code: 'required' });
  if (nextState(row.state, 'start') === null) throw new ExperimentError('wrong_state');
  if (row.rev !== confirm.rev) throw new ExperimentError('changed_since');
  // The kind may be another one than when the draft was written.
  const { delivery, watchedBy } = checkedKind(scope, inputOf(row, newestStage(row).shares));
  return { ...gateTestOf(row, scope), delivery, watchedBy };
}

/** The start, with the gate's answer to `question` (`startQuestion`). */
export function startMove(
  row: TestRow,
  question: GateTest,
  answer: GateAnswer,
  by: By,
  now: Date,
): Move {
  passed(answer);
  const state = nextState(row.state, 'start');
  if (state === null) throw new ExperimentError('wrong_state');
  const at = now.toISOString();
  const rev = row.rev + 1;
  const { limitsRev = null, waived = [], confirmedBy = null } = answer;
  return {
    set: {
      state,
      delivery: question.delivery,
      watchedBy: question.watchedBy,
      stages: [{ ...newestStage(row), from: at }],
      limitsRev,
      waived,
      waivedBy: confirmedBy,
      // The draft that was confirmed.
      waivedRev: confirmedBy === null ? null : row.rev,
      origin: originAfter(row, by),
      startedAt: at,
      intakeUntil: new Date(now.getTime() + row.maxDays * DAY_MS).toISOString(),
      // The versions were checked this moment, so nobody has to wait for the first tick.
      watchedUntil: new Date(now.getTime() + CHECKED_MS[question.scope]).toISOString(),
      rev,
      updatedAt: at,
    },
    event: eventOf('started', { rev, stage: 1, limitsRev, waived: waived.length }, by, at),
  };
}

/**
 * Before the gate: may this test get `shares`? `repeated` is the number of the newest stage when it
 * has them already: nothing is written then. Else the gate is asked with `test` and `shares`. `rev`:
 * the one the caller decided on; another one than the row has is `changed_since`.
 */
export function sharesQuestion(
  row: TestRow,
  scope: Scope,
  shares: Stage['shares'],
  rev?: number,
): { repeated: number } | { repeated: null; test: GateTest; shares: Stage['shares'] } {
  if (!isOpen(row.state)) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, rev);
  const { delivery, watchedBy, state, versions } = row;
  check({ ...inputOf(row, shares), delivery, watchedBy, state });
  if (versions.some((v) => v.droppedAt !== null && shares[v.key] !== 0)) {
    throw new ExperimentError('version_dropped');
  }
  const newest = newestStage(row);
  if (versions.every(({ key }) => shares[key] === newest.shares[key])) {
    return { repeated: newest.no };
  }
  const freed = newlyDropped(row, shares).reduce((sum, key) => sum + (newest.shares[key] ?? 0), 0);
  if (freed > 0 && (shares.a ?? 0) < (newest.shares.a ?? 0) + freed) {
    throw invalid({ path: 'shares.a', code: 'dropped_part' });
  }
  return { repeated: null, test: gateTestOf(row, scope), shares: sharesOf(versions, shares) };
}

/** The challengers that lose the share they have. One that never had a share may still get one. */
const newlyDropped = (row: TestRow, shares: Stage['shares']): VersionKey[] =>
  row.versions
    .map((v) => v.key)
    .filter((key) => shares[key] === 0 && (newestStage(row).shares[key] ?? 0) > 0);

/** A new stage with the shares of `sharesQuestion`, after the gate's answer. */
export function sharesMove(
  row: TestRow,
  shares: Stage['shares'],
  answer: GateAnswer,
  by: By,
  now: Date,
): Move & { stage: number } {
  passed(answer);
  const at = now.toISOString();
  const rev = row.rev + 1;
  const stage = newestStage(row).no + 1;
  const dropped = newlyDropped(row, shares);
  return {
    stage,
    set: {
      stages: [...row.stages, { no: stage, from: at, shares }],
      versions: row.versions.map((v) =>
        dropped.includes(v.key) ? { ...v, droppedAt: at, dropCode: 'shares' } : v,
      ),
      rev,
      updatedAt: at,
    },
    event: eventOf('stage', { rev, stage, shares, dropped }, by, at),
  };
}

/**
 * The end of an open test. `hasApply`: the home holds an apply of this test. `seen`: the `rev` the
 * caller decided on; another one than the row has is `changed_since`.
 */
export function stopMove(
  row: TestRow,
  why: { outcome: Outcome; code: string },
  hasApply: boolean,
  by: By,
  now: Date,
  seen?: number,
): Move {
  const state = nextState(row.state, 'stop');
  if (state === null) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  // The code goes into the event, so it is a code and no text.
  if (!STOP_CODE.test(why.code)) throw invalid({ path: 'code', code: 'format' });
  if (why.outcome === 'applied' && !hasApply) throw new ExperimentError('no_apply');
  const at = now.toISOString();
  const rev = row.rev + 1;
  const { outcome, code } = why;
  return {
    set: { state, outcome, outcomeCode: code, endedAt: at, rev, updatedAt: at },
    event: eventOf('stopped', { rev, from: row.state, outcome, code }, by, at),
  };
}

/** Who takes a version out that a limit stopped. */
const WATCH: By = { origin: 'watch' };

/** The time of a move by the watch: never before the newest stage, whose clock may have been ahead. */
const watchTime = (row: TestRow, now: Date): string =>
  new Date(Math.max(now.getTime(), Date.parse(newestStage(row).from))).toISOString();

/**
 * A challenger is out for good, for the code of a limit: its share goes to `a` in a new stage. The
 * same marks and stage as `platform_api.experiment_touch` (migration 4323) makes. `seen` as in
 * `stopMove`.
 */
export function dropMove(
  row: TestRow,
  { version, code }: { version: VersionKey; code: string },
  now: Date,
  seen?: number,
): Move {
  if (!isOpen(row.state)) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  const found = row.versions.find(({ key }) => key === version);
  if (!found || version === 'a') throw invalid({ path: 'version', code: 'challenger' });
  if (found.droppedAt !== null) throw new ExperimentError('version_dropped');
  const at = watchTime(row, now);
  const rev = row.rev + 1;
  const { no, shares } = newestStage(row);
  const stage = no + 1;
  const a = (shares.a ?? 0) + (shares[version] ?? 0);
  return {
    set: {
      versions: row.versions.map((v) =>
        v === found ? { ...v, droppedAt: at, dropCode: code } : v,
      ),
      stages: [...row.stages, { no: stage, from: at, shares: { ...shares, a, [version]: 0 } }],
      rev,
      updatedAt: at,
    },
    event: eventOf('dropped', { rev, stage, version, code }, WATCH, at),
  };
}

/**
 * The winner that is watched has to go back, for the code of a limit; the return is a later move. A
 * test whose return is wanted already keeps its first code: that is `wrong_state` here.
 */
export function returnWantedMove(row: TestRow, code: string, now: Date, seen?: number): Move {
  const { state, winner, returnWanted } = row;
  if (state !== 'watching' || winner === null || returnWanted !== null) {
    throw new ExperimentError('wrong_state');
  }
  mustHaveSeen(row, seen);
  const at = watchTime(row, now);
  const rev = row.rev + 1;
  return {
    set: { returnWanted: code, rev, updatedAt: at },
    event: eventOf('return_wanted', { rev, version: winner, code }, WATCH, at),
  };
}

/** The versions were checked against the list of `limitsRev`; `dropped`: those that check took out. */
export function recheckedMove(
  row: TestRow,
  { limitsRev, dropped }: { limitsRev: number; dropped: readonly VersionKey[] },
  now: Date,
  seen?: number,
): Move {
  if (!isOpen(row.state)) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  const at = watchTime(row, now);
  const rev = row.rev + 1;
  return {
    set: { limitsRev, rev, updatedAt: at },
    event: eventOf('rechecked', { rev, limitsRev, dropped }, WATCH, at),
  };
}
