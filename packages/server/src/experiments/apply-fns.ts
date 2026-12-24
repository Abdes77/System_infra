// What both homes of the tests share when a version is put into use and taken back (design part 43,
// 7.3 and 7.4): the functions a kind registers for it, who may do it, whether the version may be used,
// and what is undone. A home locks and writes in its own transaction, in the order of locks.ts; the
// moves of the test itself are in moves.ts.
import type { SqlRunner } from '@erp/db';
import { applyRefusal, heldTo, type Origin, type Verdict } from '@erp/experiment-rules';
import type { Goal, Json, TestVersion, VersionKey } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import { unstorableText } from '../storable-text.ts';
import type { By } from './by.ts';
import { ExperimentError } from './errors.ts';
import { type GateRun, useRefusal } from './gates.ts';
import { inSoftwareTest, type TestKind } from './kinds.ts';
import { applyQuestion, mustHaveSeen } from './moves.ts';
import { isOpen, type TestRow } from './row.ts';

/** How a kind changes what is in use, always in the transaction of the record. */
export interface ApplyFns<Tx> {
  /** Puts the version into use and says what was there before. */
  apply(
    tx: Tx,
    input: { subject: string; version: TestVersion; testId: string | null },
  ): Promise<{ before: Json; after: Json }>;
  /** Puts `before` back, or answers `changed_since` when `after` is no longer in use. */
  undo(
    tx: Tx,
    input: { subject: string; before: Json; after: Json },
  ): Promise<'done' | 'changed_since'>;
  /** The test ended as `applied`: what was kept usable for `a` may be closed now. */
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
export const undoMark = (by: By, code: string, words: string | null = null): UndoMark =>
  by.origin === 'staff'
    ? { by: 'staff', staffId: by.staffId, code: STAFF_CODE, reason: words }
    : { by: by.origin, staffId: null, code, reason: null };

/**
 * The mark of an undo asked for with `reason`: a staff member's words, of everybody else a code. The
 * code for which the test's return is wanted is taken as it stands there.
 */
export function undoMarkOf(reason: string, by: By, test: TestRow | null): UndoMark {
  if (by.origin === 'staff') return undoMark(by, STAFF_CODE, applyReason(reason));
  if (reason !== test?.returnWanted && !UNDO_CODE.test(reason)) throw badReason('format');
  return undoMark(by, reason);
}

/**
 * The id of the apply of this test that stands with this version already, or null: whoever asks again
 * changes nothing. One who decided on another `rev` hears `changed_since`, also when somebody else did
 * the same before him.
 */
export function repeatedApply(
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

/** What a home reads for an apply, in the transaction of the change where it can. */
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
export async function versionToApply(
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

/**
 * Refuses an undo that may not be made now. `own`: the test of the apply; `openId`: the open test about
 * the same thing. `rev`: the one of `own` that the caller decided on.
 */
export function mustAllowUndo(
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
 * Asks the kind to put back what was in use before. What it wrote before it answered `changed_since`
 * is taken back. An error of the kind is thrown on and must end the transaction.
 */
export async function putBack<Tx extends SqlRunner>(
  tx: Tx,
  fns: ApplyFns<Tx>,
  { subject, before, after }: ApplyRecord,
): Promise<'done' | 'changed_since'> {
  await tx.query(`savepoint ${SAVEPOINT}`);
  const answer = await fns.undo(tx, { subject, before, after });
  if (answer !== 'done' && answer !== 'changed_since') {
    throw new Error('the undo of a kind answered neither done nor changed_since');
  }
  if (answer === 'changed_since') await tx.query(`rollback to savepoint ${SAVEPOINT}`);
  await tx.query(`release savepoint ${SAVEPOINT}`);
  return answer;
}
