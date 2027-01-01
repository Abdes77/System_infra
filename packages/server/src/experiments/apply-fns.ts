// What both homes of the tests share when a version is put into use and taken back (design part 43,
// 7.3 and 7.4): the functions a kind registers for it, who may do it, whether the version may be used,
// and what is undone. A home locks and writes in its own transaction, in the order of locks.ts; the
// moves of the test itself are in moves.ts.
import type { SqlRunner } from '@erp/db';
import { applyRefusal, heldTo, type Origin, type Verdict } from '@erp/experiment-rules';
import type { Goal, Json, Outcome, Scope, TestVersion, VersionKey } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import { unstorableText } from '../storable-text.ts';
import type { By } from './by.ts';
import { ExperimentError, hasMovedOn, isDecidedAnew } from './errors.ts';
import { type GateRun, isInUse, useRefusal } from './gates.ts';
import { inSoftwareTest, type Reader, type TestKind, testKind } from './kinds.ts';
import { mustBeAbout } from './locks.ts';
import {
  applyMove,
  applyQuestion,
  blockedStop,
  finishMove,
  type Move,
  mustHaveSeen,
  returnMove,
  stopMove,
  UNDO_BLOCKED,
  versionWithoutTest,
} from './moves.ts';
import type { Reading, TestReport } from './reading.ts';
import { isOpen, type TestRow } from './row.ts';

/**
 * How a kind changes what is in use, always in the transaction of the record, which holds `lockSubject`.
 * Whoever else changes the thing takes that lock too, else an apply at the same moment does not see it.
 */
export interface ApplyFns<Tx> {
  /**
   * Puts the version into use and says what was there before. `replaces`: version `a` of the test, which was in
   * use when the engine compared; null without a test, when staff put the version over whatever is there. The kind
   * locks its thing, compares once more, and throws `ExperimentError('changed_since')` when it is another one:
   * somebody who changed it without `lockSubject`, or by another subject that is the same thing, came in between.
   */
  apply(
    tx: Tx,
    input: {
      subject: string;
      version: TestVersion;
      testId: string | null;
      replaces: Pick<TestVersion, 'ref' | 'content'> | null;
    },
  ): Promise<{ before: Json; after: Json }>;
  /** Puts `before` back, or answers `changed_since` when `after` is no longer in use. */
  undo(
    tx: Tx,
    input: { subject: string; before: Json; after: Json },
  ): Promise<'done' | 'changed_since'>;
  /**
   * The test ended as `applied`: what was kept usable for `a` may be closed now. For 10 seconds more an act without
   * `fresh`, or a page, may still come with `a`, because another process has not read the end yet.
   */
  finish?(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<void>;
}

/** The functions of the kinds of one home. */
export interface ApplyRegistry<Tx> {
  /** The first ones of a kind stay: others throw in a software test and are reported anywhere else. */
  register(kind: string, fns: ApplyFns<Tx>): void;
  /** Those of the kind, or the refusal `no_apply`. */
  of(kind: string): ApplyFns<Tx>;
  /** Test seam: takes the functions of a kind away. */
  removeForTests(kind: string): boolean;
}

export function applyRegistry<Tx>(): ApplyRegistry<Tx> {
  const known = new Map<string, ApplyFns<Tx>>();
  return {
    register(kind, fns) {
      const first = known.get(kind);
      if (first === undefined) known.set(kind, fns);
      if (first === undefined || first === fns) return;
      const message = `experiments: the kind "${kind}" has its functions of an apply already`;
      if (inSoftwareTest()) throw new ExperimentError('invalid', { message });
      throttledReport(
        reportError,
        `experiments.apply:${kind}`,
        reportableError(new Error(), message),
        { requestId: 'experiments.kinds' },
      );
    },
    of(kind) {
      const fns = known.get(kind);
      if (!fns) throw new ExperimentError('no_apply');
      return fns;
    },
    removeForTests: (kind) => known.delete(kind),
  };
}

/** One record of what was put into use, as a decision needs it. */
export interface ApplyRecord {
  id: string;
  testId: string | null;
  kind: string;
  subject: string;
  /** The key of a version of the test, else the ref of the thing. */
  version: string;
  before: Json;
  after: Json;
  by: Origin;
  isUndone: boolean;
}

const REASON_MOST = 500;
/** A code, also one of a limit per currency: `price_floor:EUR`. */
const UNDO_CODE = /^(?=.{1,80}$)[a-z][a-z0-9_.:]*(:[A-Z]{3})?$/;

const badReason = (code: string) =>
  new ExperimentError('invalid', { issues: [{ path: 'reason', code }] });

/** A reason as the record keeps it: 1 to 500 characters. */
export function applyReason(given: string): string {
  const reason = given.trim();
  if (unstorableText(reason)) throw badReason('characters');
  // As the database counts them: a surrogate pair is one.
  const length = [...reason].length;
  if (length < 1 || length > REASON_MOST) throw badReason('length');
  return reason;
}

/** Who took something back and why, as the record keeps it. */
export interface UndoMark {
  by: Origin;
  staffId: string | null;
  code: string;
  /** What a staff member wrote. */
  reason: string | null;
}

const STAFF_CODE = 'staff';
const SAVEPOINT = 'experiment_undo';

/** `code`: why, of everybody but staff. `words`: what a staff member wrote. */
const undoMark = (by: By, code: string, words: string | null = null): UndoMark =>
  by.origin === 'staff'
    ? { by: 'staff', staffId: by.staffId, code: STAFF_CODE, reason: words }
    : { by: by.origin, staffId: null, code, reason: null };

/**
 * The mark of an undo asked for with `reason`: a staff member's words, of everybody else a code. The
 * code for which the test's return is wanted is taken as it stands there.
 */
function undoMarkOf(reason: string, by: By, test: TestRow | null): UndoMark {
  if (by.origin === 'staff') return undoMark(by, STAFF_CODE, applyReason(reason));
  if (reason !== test?.returnWanted && !UNDO_CODE.test(reason)) throw badReason('format');
  return undoMark(by, reason);
}

/**
 * The id of the apply of this test that stands with this version already, or null: whoever asks again
 * changes nothing. One who decided on another `rev` hears `changed_since`, also when somebody else did
 * the same before him.
 */
function repeatedApply(
  row: TestRow,
  standing: ApplyRecord | null,
  version: VersionKey,
  rev: number | undefined,
): string | null {
  mustHaveSeen(row, rev);
  if (standing === null) return null;
  if (standing.version !== version) throw new ExperimentError('wrong_state');
  return standing.id;
}

/** What decides about an apply, read in the transaction of the change where the home can. */
export interface ApplyRun extends Pick<GateRun, 'by' | 'read' | 'policy'> {
  /** The newest figures of the test that the server holds. No caller hands over his own. */
  verdict(testId: string): Promise<Verdict | null>;
}

const winnerGoal = ({ goals }: TestRow): Goal => {
  const goal = goals.find(({ role }) => role === 'winner');
  if (!goal) throw new Error('a test without a goal that decides');
  return goal;
};

/**
 * The version that comes into use, once this caller may do it, the test allows it and no limit stops
 * the version as it is now. `asked`: the key of a version of `test`, or without a test the version.
 */
async function versionToApply(
  kind: TestKind,
  asked: { test: TestRow; key: VersionKey } | { test: null; version: TestVersion },
  run: ApplyRun,
): Promise<TestVersion> {
  const { by, read } = run;
  const { test } = asked;
  const { mode, limits } = await run.policy('share');
  // Staff decide without figures, so figures that cannot be read do not hold them up.
  const verdict = test === null || by.origin === 'staff' ? null : await run.verdict(test.id);
  const refused = applyRefusal({
    by: by.origin,
    mode,
    complete: limits.complete,
    version: test === null ? null : asked.key,
    verdict,
    // Without a test nobody but staff gets as far as the goal.
    measure: test === null ? 'share' : winnerGoal(test).measure,
    ...(test === null ? {} : { watchedBy: test.watchedBy }),
  });
  if (refused !== null) throw new ExperimentError(refused);

  const version = test === null ? asked.version : applyQuestion(test, asked.key, by);
  // Somebody else put something into use while the test ran: that stays, for every origin.
  if (test !== null && !(await isInUse(kind, test, read))) {
    throw new ExperimentError('changed_since');
  }
  // In a test it is a challenger that is not in use yet; without one staff make it what is in use.
  const held =
    test !== null && isOpen(test.state)
      ? heldTo({ state: test.state, winner: test.winner, waived: test.waived }, version.key)
      : heldTo(null, 'a');
  const code = await useRefusal(kind, version, limits, held, read);
  if (code !== null) {
    throw new ExperimentError(code, test === null ? {} : { detail: { version: version.key } });
  }
  return version;
}

/** What is asked for: a challenger of a test by its key, or without a test any version. */
export interface ApplyInput {
  kind: string;
  subject: string;
  testId: string | null;
  version: VersionKey | TestVersion;
  reason: string;
  /** The one of the test that the caller decided on; another one is `changed_since`. */
  rev?: number;
}

/** How a home reads its rows for an apply and an undo, in the transaction that holds `lockSubject`. */
export interface ApplyRows {
  /** The test with its row locked, or the refusal `not_found`. */
  test(testId: string): Promise<TestRow>;
  /** The id of the open test about the subject, or null. */
  openTestId(about: { kind: string; subject: string }): Promise<string | null>;
  /** The apply of the test that was not undone, or null; its row stays locked. */
  standing(testId: string): Promise<ApplyRecord | null>;
  /** One record with its row locked, or null. */
  record(applyId: string): Promise<ApplyRecord | null>;
}

/** An apply that nothing speaks against. `test`: as it is stored, or null without one. */
interface AllowedApply {
  test: TestRow | null;
  version: TestVersion;
}

/**
 * May this version be put into use now? `repeated`: the id of the apply that has done it already, then
 * nothing is to be written. Everything else that speaks against it is thrown.
 */
export async function allowApply(
  kind: TestKind,
  { subject, testId, version, rev }: ApplyInput,
  rows: ApplyRows,
  run: ApplyRun,
): Promise<{ repeated: string } | ({ repeated: null } & AllowedApply)> {
  const about = { kind: kind.key, subject };
  if (testId === null && typeof version !== 'string') {
    const plain = versionWithoutTest(subject, version);
    // Version `a` of an open test would no longer be what is in use.
    if ((await rows.openTestId(about)) !== null) throw new ExperimentError('in_test');
    const allowed = await versionToApply(kind, { test: null, version: plain }, run);
    return { repeated: null, test: null, version: allowed };
  }
  if (testId === null || typeof version !== 'string') {
    throw new ExperimentError('invalid', { issues: [{ path: 'version', code: 'type' }] });
  }
  const test = await rows.test(testId);
  mustBeAbout(test, about);
  const repeated = repeatedApply(test, await rows.standing(test.id), version, rev);
  if (repeated !== null) return { repeated };
  return { repeated, test, version: await versionToApply(kind, { test, key: version }, run) };
}

/** A record as it is written. */
export type NewApply = Omit<ApplyRecord, 'isUndone'> & {
  staffId: string | null;
  reason: string;
  at: Date;
};

/**
 * What a kind answers while it changes what is in use. A code with which the engine says that somebody else was
 * first, or that figures or mode changed, is no answer of a kind, but for `mayBe`: the watch would pass the failure
 * by in silence, in every tick, for the second sort even confirm the test, and leave the winner in use.
 */
async function kindDoes<T>(
  what: keyof ApplyFns<never>,
  ask: () => Promise<T>,
  mayBe?: string,
): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    if (!hasMovedOn(error) && !isDecidedAnew(error)) throw error;
    const { code } = error as ExperimentError;
    if (code === mayBe) throw error;
    throw new Error(`the ${what} of a kind failed with "${code}"`, { cause: error });
  }
}

/** Version `a` of the test, as a kind compares it with what is in use. */
function replacedBy(test: TestRow | null): Pick<TestVersion, 'ref' | 'content'> | null {
  const a = test?.versions.find(({ key }) => key === 'a');
  return a ? { ref: a.ref, content: a.content } : null;
}

/**
 * Puts the allowed version into use with its record, `applyId`; answers the move of the test, which the
 * home makes in the same transaction, or null without a test.
 */
export async function putIntoUse<Tx>(
  tx: Tx,
  fns: ApplyFns<Tx>,
  { test, version }: AllowedApply,
  why: { applyId: string; scope: Scope; kind: string; subject: string; reason: string },
  { by, now }: { by: By; now: Date },
  insert: (record: NewApply) => Promise<unknown>,
): Promise<Move | null> {
  const { applyId, scope, kind, subject, reason } = why;
  const testId = test?.id ?? null;
  const input = { subject, version, testId, replaces: replacedBy(test) };
  const { before, after } = await kindDoes('apply', () => fns.apply(tx, input), 'changed_since');
  await insert({
    ...{ id: applyId, testId, kind, subject, before, after, reason, at: now },
    version: test === null ? version.ref : version.key,
    by: by.origin,
    staffId: by.origin === 'staff' ? by.staffId : null,
  });
  return test === null ? null : applyMove(test, scope, { version: version.key, applyId }, by, now);
}

/**
 * Refuses an undo that may not be made now. `own`: the test of the apply; `openId`: the open test about
 * the same thing. `rev`: the one of `own` that the caller decided on.
 */
function mustAllowUndo(
  own: TestRow | null,
  openId: string | null,
  by: By,
  rev: number | undefined,
): void {
  const isWatched = own !== null && own.id === openId;
  // The test was finished or decided in the meantime, and the watch has no say any more.
  if (by.origin === 'watch' && !isWatched) throw new ExperimentError('wrong_state');
  if (openId !== null && !isWatched) throw new ExperimentError('in_test');
  if (own !== null) mustHaveSeen(own, rev);
}

/**
 * May `seen` be taken back now? Null: it is undone already. `move`: the end of its test when that is
 * still open. `reason`: the words of a staff member, of everybody else a code. The home has locked the
 * subject of `seen`; a record is never about another thing than when it was written.
 */
export async function allowUndo(
  seen: ApplyRecord,
  rows: ApplyRows,
  { reason, by, now, rev }: { reason: string; by: By; now: Date; rev: number | undefined },
): Promise<{
  apply: ApplyRecord;
  own: TestRow | null;
  mark: UndoMark;
  move: Move | null;
} | null> {
  const own = seen.testId === null ? null : await rows.test(seen.testId);
  const apply = await rows.record(seen.id);
  if (!apply) throw new ExperimentError('not_found');
  if (apply.isUndone) return null;
  const openId = await rows.openTestId(apply);
  mustAllowUndo(own, openId, by, rev);
  const mark = undoMarkOf(reason, by, own);
  const isWatched = own !== null && own.id === openId;
  return { apply, own, mark, move: isWatched ? returnMove(own, mark.code, by, now, rev) : null };
}

/**
 * Asks the kind to put back what was in use before. What it wrote before it answered `changed_since`
 * is taken back. An error of the kind is thrown on and must end the transaction.
 */
async function putBack<Tx extends SqlRunner>(
  tx: Tx,
  fns: ApplyFns<Tx>,
  { subject, before, after }: ApplyRecord,
): Promise<'done' | 'changed_since'> {
  await tx.query(`savepoint ${SAVEPOINT}`);
  const answer = await kindDoes('undo', () => fns.undo(tx, { subject, before, after }));
  if (answer !== 'done' && answer !== 'changed_since') {
    throw new Error('the undo of a kind answered neither done nor changed_since');
  }
  if (answer === 'changed_since') await tx.query(`rollback to savepoint ${SAVEPOINT}`);
  await tx.query(`release savepoint ${SAVEPOINT}`);
  return answer;
}

/** How a home writes on the record what became of an undo. */
interface UndoNotes {
  undone(mark: UndoMark): Promise<unknown>;
  refused(code: string): Promise<unknown>;
}

/**
 * Takes what `apply` put into use back. When something else is in use by now nothing of it changes, and
 * the record says that the undo was refused, or with `countsAsUndone` that it is undone. The caller holds
 * the row of the record, and no other lock is taken.
 */
export async function takeBackNoted<Tx extends SqlRunner>(
  tx: Tx,
  fns: ApplyFns<Tx>,
  apply: ApplyRecord,
  { mark, countsAsUndone }: { mark: UndoMark; countsAsUndone: boolean },
  note: UndoNotes,
): Promise<'done' | 'changed_since'> {
  const answer = await putBack(tx, fns, apply);
  await (answer === 'done' || countsAsUndone ? note.undone(mark) : note.refused(answer));
  return answer;
}

/**
 * The end of a watch whose winner is in use no more, because somebody put something else there by hand; null when
 * `endOfTest` ends it. The test ends as after an undo that something else blocked: what is there stays, nothing is
 * taken back, and nothing is closed (`finish`), because it may be version `a`. The apply stands, so staff may still
 * undo it. Asked under the lock of the row.
 */
export async function endOverHand(
  row: TestRow,
  apply: ApplyRecord | null,
  read: Reader,
  { by, now, rev }: { by: By; now: Date; rev: number | undefined },
): Promise<((use: EndOfUse) => Promise<Move>) | null> {
  mustHaveSeen(row, rev);
  const kind = testKind(row.kind);
  if (row.state !== 'watching' || row.returnWanted !== null) return null;
  if (row.winner === null || apply === null || !kind) return null;
  if (await isInUse(kind, row, read, row.winner)) return null;
  const move = stopMove(row, UNDO_BLOCKED, true, by, now, rev, false);
  return async (use) => {
    await use.noteReplaced(apply);
    return move;
  };
}

/** What the end of a test does to what is in use, in the home's transaction. */
export interface EndOfUse {
  takeBack(
    apply: ApplyRecord,
    mark: UndoMark,
    countsAsUndone: boolean,
  ): Promise<'done' | 'changed_since'>;
  finish(apply: ApplyRecord): Promise<unknown>;
  /** Writes on the record that the winner is in use no more; the kind is not asked. */
  noteReplaced(apply: ApplyRecord): Promise<unknown>;
}

/**
 * The end of the open test `row`, whose apply that stands is `apply`. Refuses at once, before anything
 * is taken back or finished. The answer does that and says the move: a winner that is in use is taken
 * back first; with the outcome `applied` it stays, and the kind is told that the test is over. When
 * something else is in use by now that stays, and the test ends as `blockedStop` says.
 */
export function endOfTest(
  row: TestRow,
  apply: ApplyRecord | null,
  why: { outcome: Outcome; code: string },
  { by, now, rev }: { by: By; now: Date; rev: number | undefined },
): (use: EndOfUse) => Promise<Move> {
  const move = stopMove(row, why, apply !== null, by, now, rev);
  if (apply === null || row.state !== 'watching') return async () => move;
  if (why.outcome === 'applied') {
    const finish = finishMove(row, why.code, true, by, now, rev);
    return async (use) => {
      await kindDoes('finish', () => use.finish(apply));
      return finish;
    };
  }
  const blocked = blockedStop(why, by);
  return async (use) => {
    const answer = await use.takeBack(apply, undoMark(by, why.code), blocked.countsAsUndone);
    const done = answer === 'done';
    return stopMove(row, done ? why : blocked.why, true, by, now, rev, done);
  };
}

/** The verdict in a report, or null when the test is not open: its figures decide nothing any more. */
export function verdictOfReport(report: TestReport): Verdict | null {
  if (!isOpen(report.state)) return null;
  const { verdict: state, winner, drop, leads, leadsDiffer } = report;
  return { state, winner, drop, leads, leadsDiffer };
}

/** Asks for the whole verdict of an open test as of `now`, over `conn`; null: there is none. */
type VerdictReader<Conn> = (conn: Conn, testId: string, now: Date) => Promise<Verdict | null>;

/**
 * The figures one home decides by, from its `report`, which reads over the connection it is given; a
 * software test may put others in their place. A report that cannot be read or worked out is thrown: then
 * nobody decides anything on it.
 */
export function verdictSource<Conn>(
  report: (conn: Conn, testId: string, now: Date) => Promise<TestReport>,
): {
  of: VerdictReader<Conn>;
  /**
   * The same for the watch. What may move the test is worked out once more by `keep`, which writes it
   * down, the split counts too: the report of the ended test must tell why it ended. Outside a
   * transaction only.
   */
  kept(
    conn: Conn,
    testId: string,
    now: Date,
    keep: () => Promise<{ reading: Reading | null }>,
  ): Promise<Verdict | null>;
  /** Test seam: does nothing outside a software test. Answers the undo. */
  replace(next: VerdictReader<Conn>): () => void;
} {
  const real: VerdictReader<Conn> = async (...asked) => verdictOfReport(await report(...asked));
  let reader = real;
  const inUse = () => (inSoftwareTest() ? reader : real);
  return {
    of: (...asked) => inUse()(...asked),
    async kept(conn, testId, now, keep) {
      const verdict = await inUse()(conn, testId, now);
      const isQuiet = verdict?.state === 'too_early' && verdict.drop.length === 0;
      if (verdict === null || isQuiet || inUse() !== real) return verdict;
      const { reading } = await keep();
      // None: the rules refuse a figure that came since. Who asks again hears that, and decides nothing.
      return reading ? reading.verdict : inUse()(conn, testId, now);
    },
    replace(next) {
      if (!inSoftwareTest()) return () => {};
      const before = reader;
      reader = next;
      return () => {
        reader = before;
      };
    },
  };
}
