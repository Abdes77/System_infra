// What both homes of the tests decide the same way (design part 43): may a test move, what the row
// is afterwards, and the event that is written with it. Nothing here reads a clock, knows SQL or
// asks a gate: a home locks and reads the row, asks here, writes `set` with a compare-and-set on
// `rev` and the event beside it, all in one transaction.
import { heldTo, leftToStaff } from '@erp/experiment-rules';
import {
  checkTest,
  type Goal,
  type Json,
  nextState,
  type Outcome,
  type Scope,
  type Stage,
  type TestInput,
  type TestVersion,
  type VersionKey,
} from '@erp/experiments';
import { unstorableText } from '../storable-text.ts';
import type { By } from './by.ts';
import { ExperimentError } from './errors.ts';
import type { Confirm, GateAnswer, GateTest } from './gates.ts';
import { type TestKind, testKind } from './kinds.ts';
import { badGoalKeys } from './reading.ts';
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
    | 'rechecked'
    | 'waits'
    | 'declined'
    | 'applied'
    | 'returned'
    | 'finished'
    | 'worse'
    | 'off'
    | 'on';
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
/** How long a check or a look of the watch holds without another: the tick of the home comes more often. */
const CHECKED_MS: Readonly<Record<Scope, number>> = {
  platform: 60 * MINUTE_MS,
  tenant: 180 * MINUTE_MS,
};
/** Until when a test that was looked at now counts as watched; from then on everybody gets `a`. */
export const watchedUntil = (scope: Scope, now: Date): string =>
  new Date(now.getTime() + CHECKED_MS[scope]).toISOString();
/** The parts of the winner while it is watched, and of `a`, which goes on beside it. */
const WINNER_PART = 9_000;
const BESIDE_PART = 1_000;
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

/** A version that staff put into use without a test; `subject` is what it is put into use for. */
export function versionWithoutTest(
  subject: string,
  { ref, content }: Pick<TestVersion, 'ref' | 'content'>,
): TestVersion {
  // The rules for a subject and a version are those of a test: ask with one, and look at these two alone.
  const at = 'versions[1]';
  const found = checkTest({ subject, versions: [null, { ref, content }] }).filter(
    ({ path }) => path === 'subject' || path.startsWith(at),
  );
  if (found.length === 0) {
    for (const [path, value] of Object.entries({
      subject,
      [`${at}.ref`]: ref,
      [`${at}.content`]: content,
    })) {
      const code = storeFault(value);
      if (code) found.push({ path, code });
    }
  }
  if (found.length > 0) {
    throw invalid(...found.map(({ path, code }) => ({ path: path.replace(at, 'version'), code })));
  }
  return { key: 'a', ref, content, droppedAt: null, dropCode: null };
}

/** The registered kind `key`, or the refusal when nobody knows it or its tests live elsewhere. */
export function kindOfHome(scope: Scope, key: string): TestKind {
  const kind = testKind(key);
  if (!kind) throw new ExperimentError('unknown_kind');
  if (kind.scope !== scope) throw new ExperimentError('wrong_home');
  return kind;
}

/** The registered kind of a test of `scope`, once the whole test holds for a start. */
function checkedKind(scope: Scope, input: TestInput): TestKind {
  const kind = kindOfHome(scope, input.kind);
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
export function mustHaveSeen(row: TestRow, rev: number | undefined): void {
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

/** Refuses goals whose key leaves no room for the names of their further totals. */
function mustBeMeasurable(goals: readonly Goal[]): void {
  const bad = new Set(badGoalKeys(goals));
  const issues = goals.flatMap(({ key }, i) =>
    bad.has(key) ? [{ path: `goals[${i}].key`, code: 'format' }] : [],
  );
  if (issues.length > 0) throw invalid(...issues);
}

/** Before the gate: may this draft start, for a caller who saw `confirm.rev`? The gate's question. */
export function startQuestion(row: TestRow, scope: Scope, confirm: Confirm | undefined): GateTest {
  if (typeof confirm?.rev !== 'number') throw invalid({ path: 'rev', code: 'required' });
  if (nextState(row.state, 'start') === null) throw new ExperimentError('wrong_state');
  if (row.rev !== confirm.rev) throw new ExperimentError('changed_since');
  // The kind may be another one than when the draft was written.
  const { delivery, watchedBy } = checkedKind(scope, inputOf(row, newestStage(row).shares));
  mustBeMeasurable(row.goals);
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
      watchedUntil: watchedUntil(question.scope, now),
      rev,
      updatedAt: at,
    },
    event: eventOf('started', { rev, stage: 1, limitsRev, waived: waived.length }, by, at),
  };
}

/**
 * Before the gate: may this test get `shares`? `repeated` is the number of the newest stage when it
 * has them already: nothing is written then. Else the gate is asked with `test` and `shares`. `rev`:
 * the one the caller decided on; another one than the row has is `changed_since`. The part of a version
 * in use is not taken away here: a stop, an undo or a return brings back the one before.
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
  const dropped = newlyDropped(row, shares);
  const inUse = dropped.filter(
    (key) => heldTo({ state, winner: row.winner, waived: row.waived }, key) === 'skip',
  );
  if (inUse.length > 0) {
    throw invalid(...inUse.map((key) => ({ path: `shares.${key}`, code: 'in_use' })));
  }
  const freed = dropped.reduce((sum, key) => sum + (newest.shares[key] ?? 0), 0);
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

/** The end of `row` with this outcome. The code goes into the event, so it is a code and no text. */
function endOf(
  row: TestRow,
  name: MoveEvent['event'],
  { outcome, code }: { outcome: Outcome; code: string },
  detail: MoveEvent['detail'],
  by: By,
  now: Date,
): Move {
  const at = now.toISOString();
  const rev = row.rev + 1;
  return {
    set: { state: 'ended', outcome, outcomeCode: code, endedAt: at, rev, updatedAt: at },
    event: eventOf(name, { rev, ...detail, code }, by, at),
  };
}

/**
 * The end of an open test. `hasApply`: the home holds an apply of this test that stands. `seen`: the
 * `rev` the caller decided on; another one than the row has is `changed_since`. `undone`: whether the
 * version before came back, when a winner was in use. The outcome `applied` is `finishMove`.
 */
export function stopMove(
  row: TestRow,
  why: { outcome: Outcome; code: string },
  hasApply: boolean,
  by: By,
  now: Date,
  seen?: number,
  undone?: boolean,
): Move {
  if (nextState(row.state, 'stop') === null) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  if (!STOP_CODE.test(why.code)) throw invalid({ path: 'code', code: 'format' });
  if (why.outcome === 'applied' && !hasApply) throw new ExperimentError('no_apply');
  const detail = {
    from: row.state,
    outcome: why.outcome,
    ...(undone === undefined ? {} : { undone }),
  };
  return endOf(row, 'stopped', why, detail, by, now);
}

/** Who takes a version out that a limit stopped. */
const WATCH: By = { origin: 'watch' };

/** The time of a move by the watch: never before the newest stage, whose clock may have been ahead. */
const watchTime = (row: TestRow, now: Date): string =>
  new Date(Math.max(now.getTime(), Date.parse(newestStage(row).from))).toISOString();

/** Version `key` of the test, when it is a challenger that is not dropped. */
function challengerOf(row: TestRow, key: VersionKey): TestVersion {
  const found = row.versions.find((version) => version.key === key);
  if (!found || key === 'a') throw invalid({ path: 'version', code: 'challenger' });
  if (found.droppedAt !== null) throw new ExperimentError('version_dropped');
  return found;
}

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
  const found = challengerOf(row, version);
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

/** A test with a winner goes to staff: nobody else puts this one into use any more. */
export function waitMove(row: TestRow, winner: VersionKey, by: By, now: Date, seen?: number): Move {
  const state = nextState(row.state, 'decide');
  if (state === null) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  challengerOf(row, winner);
  const at = watchTime(row, now);
  const rev = row.rev + 1;
  return {
    set: { state, winner, rev, updatedAt: at },
    event: eventOf('waits', { rev, version: winner }, by, at),
  };
}

/**
 * What the watch writes down without moving the test, so the row keeps its `rev`: the winner that staff
 * put into use turned `worse`, or testing was seen switched `off` or `on` again. `seen` as in
 * `stopMove`.
 */
export function watchNote(
  row: TestRow,
  event: 'worse' | 'off' | 'on',
  detail: MoveEvent['detail'],
  now: Date,
  seen?: number,
): MoveEvent {
  if (!isOpen(row.state)) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  return eventOf(event, { rev: row.rev, ...detail }, WATCH, now.toISOString());
}

/** The winner that waited is not used: staff keep the old version, or nobody decided in time. */
export function declineMove(row: TestRow, by: By, now: Date, seen?: number): Move {
  if (nextState(row.state, 'decline') === null) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  const code = by.origin === 'staff' ? 'by_staff' : 'not_decided';
  const end = { outcome: 'declined', code } as const;
  return endOf(row, 'declined', end, { version: row.winner }, by, now);
}

/**
 * Before a limit is asked: the version of this test that may come into use now. A winner that waits
 * is left to staff.
 */
export function applyQuestion(row: TestRow, key: VersionKey, by: By): TestVersion {
  const { state } = row;
  const may = nextState(state, 'apply') !== null && isOpen(state);
  if (!may || leftToStaff({ state, by: by.origin })) throw new ExperimentError('wrong_state');
  return challengerOf(row, key);
}

/**
 * The winner is in use from now on and watched; `a` goes on beside it with a small part, every other
 * challenger is out. `applyId`: the record of what was put into use.
 */
export function applyMove(
  row: TestRow,
  scope: Scope,
  { version, applyId }: { version: VersionKey; applyId: string },
  by: By,
  now: Date,
): Move {
  const state = nextState(row.state, 'apply');
  if (state === null) throw new ExperimentError('wrong_state');
  challengerOf(row, version);
  const at = watchTime(row, now);
  const rev = row.rev + 1;
  const stage = newestStage(row).no + 1;
  const dropped = row.versions
    .filter(({ key, droppedAt }) => key !== 'a' && key !== version && droppedAt === null)
    .map(({ key }) => key);
  const shares = sharesOf(row.versions, { a: BESIDE_PART, [version]: WINNER_PART });
  return {
    set: {
      state,
      winner: version,
      stages: [...row.stages, { no: stage, from: at, shares }],
      versions: row.versions.map((v) =>
        dropped.includes(v.key) ? { ...v, droppedAt: at, dropCode: 'shares' } : v,
      ),
      watchFrom: now.toISOString(),
      // It was checked this moment, as at a start.
      watchedUntil: watchedUntil(scope, now),
      returnWanted: null,
      rev,
      updatedAt: at,
    },
    event: eventOf('applied', { rev, from: row.state, stage, version, dropped, applyId }, by, at),
  };
}

/** The version before is in use again; `code` says why. */
export function returnMove(row: TestRow, code: string, by: By, now: Date, seen?: number): Move {
  if (nextState(row.state, 'return') === null) throw new ExperimentError('wrong_state');
  mustHaveSeen(row, seen);
  return endOf(row, 'returned', { outcome: 'returned', code }, { version: row.winner }, by, now);
}

/** The end of a test whose winner was watched for the whole time. */
export const WATCHED = { outcome: 'applied', code: 'watched' } as const;

/** Whether the test ended with its winner in use, so that ending it so again changes nothing. */
export const isFinished = ({ state, outcome }: TestRow): boolean =>
  state === 'ended' && outcome === 'applied';

/**
 * The winner stays in use and is watched no longer. One that has to go back does not stay:
 * `wrong_state`, as for a test that is not watched. `hasApply` as in `stopMove`.
 */
export function finishMove(
  row: TestRow,
  code: string,
  hasApply: boolean,
  by: By,
  now: Date,
  seen?: number,
): Move {
  if (nextState(row.state, 'finish') === null || row.returnWanted !== null) {
    throw new ExperimentError('wrong_state');
  }
  // What a stop with this outcome is refused for.
  stopMove(row, { outcome: 'applied', code }, hasApply, by, now, seen);
  return endOf(row, 'finished', { outcome: 'applied', code }, { version: row.winner }, by, now);
}

/** The end of a test whose winner cannot be taken back, because something else is in use by now. */
export const UNDO_BLOCKED = { outcome: 'stopped', code: 'undo_blocked' } as const;

/**
 * How a test ends whose stop could not bring back the version before, because something else is in use.
 * A kind that watches itself may have put it back just before, so for it the outcome it asked for
 * stays and the apply counts as undone; for everybody else the test is stopped and staff are told.
 */
export const blockedStop = (
  why: { outcome: Outcome; code: string },
  by: By,
): { why: { outcome: Outcome; code: string }; countsAsUndone: boolean } =>
  by.origin === 'kind'
    ? { why, countsAsUndone: true }
    : { why: UNDO_BLOCKED, countsAsUndone: false };
