// A version of a platform thing is put into use and taken back (design part 43, 5.6 and 7.4), in the
// transaction of the caller: what the kind changes, the record and the state of the test stand
// together or not at all. Whatever throws must end that transaction. All locks are taken in one order:
// the subject, the row of the test, the rows of the list, the record, and then what the kind locks.
//
// What both homes decide the same way is in `@erp/server/experiments` (apply-fns.ts, moves.ts). A staff
// procedure writes its own audit row; what the AI, a kind or the watch does leaves one here.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { TestVersion, VersionKey } from '@erp/experiments';
import {
  applyMove,
  applyReason,
  type By,
  declineMove,
  ExperimentError,
  lockSubject,
  mustAllowUndo,
  mustBeAbout,
  repeatedApply,
  returnMove,
  type TestRow,
  testKind,
  undoMarkOf,
  versionToApply,
  versionWithoutTest,
  waitMove,
} from '@erp/server/experiments';
import { applyOf, insertApply, platformApplies, standingApply, takeBack } from './applies.ts';
import { policyIn, readerOn } from './policy.ts';
import {
  auditAuto,
  endPlatformTest,
  locked,
  lockedForEnd,
  makeMove,
  movePlatformTest,
  openTestIdOf,
} from './store.ts';
import { verdictOfTest } from './verdict.ts';

export { registerPlatformApply } from './applies.ts';

const SCOPE = 'platform';
/** The code of a test whose winner was watched to the end. */
const WATCHED = 'watched';

/** What is asked for: a challenger of a test by its key, or without a test any version. */
type Asked =
  | { test: TestRow; key: VersionKey; repeated: string | null }
  | { test: null; version: TestVersion };

/** The caller holds `lockSubject`. */
async function askedFor(
  tx: SqlRunner,
  about: { kind: string; subject: string },
  {
    testId,
    version,
    rev,
  }: { testId: string | null; version: VersionKey | TestVersion; rev?: number },
): Promise<Asked> {
  if (testId === null && typeof version !== 'string') {
    const plain = versionWithoutTest(about.subject, version);
    // Version `a` of an open test would no longer be what is in use.
    if ((await openTestIdOf(tx, about)) !== null) throw new ExperimentError('in_test');
    return { test: null, version: plain };
  }
  if (testId === null || typeof version !== 'string') {
    throw new ExperimentError('invalid', { issues: [{ path: 'version', code: 'type' }] });
  }
  const test = await locked(tx, testId);
  mustBeAbout(test, about);
  const standing = await standingApply(tx, test.id);
  return { test, key: version, repeated: repeatedApply(test, standing, version, rev) };
}

/**
 * Puts a version into use: with `testId` the challenger `version` of that test, which is watched from
 * then on; without one a version that staff hand over. Every origin but staff needs the mode *the AI
 * applies it* with a complete list and the server's own figures for it (`applyRefusal`), all read in
 * this transaction. No limit is passed by anybody. Asked for a second time it answers the same id and
 * changes nothing. `rev`: the one of the test that the caller decided on; another one is
 * `changed_since`.
 */
export async function applyVersion(
  tx: SqlRunner,
  input: {
    kind: string;
    subject: string;
    testId: string | null;
    version: VersionKey | TestVersion;
    reason: string;
    rev?: number;
  },
  by: By,
  now: Date = new Date(),
): Promise<{ applyId: string }> {
  const { subject, testId } = input;
  const reason = applyReason(input.reason);
  const kind = testKind(input.kind);
  if (!kind) throw new ExperimentError('unknown_kind');
  if (kind.scope !== SCOPE) throw new ExperimentError('wrong_home');
  const fns = platformApplies.of(kind.key);

  const about = { kind: kind.key, subject };
  await lockSubject(tx, about);
  const asked = await askedFor(tx, about, input);
  if (asked.test !== null && asked.repeated !== null) return { applyId: asked.repeated };
  const version = await versionToApply(kind, asked, {
    by,
    read: readerOn(tx),
    policy: (lock) => policyIn(tx, kind.key, lock),
    verdict: (id) => verdictOfTest(tx, id),
  });

  const { before, after } = await fns.apply(tx, { subject, version, testId });
  const applyId = newId();
  const staffId = by.origin === 'staff' ? by.staffId : null;
  await insertApply(tx, {
    ...{ id: applyId, testId, ...about, before, after },
    version: asked.test === null ? version.ref : version.key,
    ...{ by: by.origin, staffId, reason, at: now },
  });
  if (asked.test !== null) {
    const move = applyMove(asked.test, SCOPE, { version: version.key, applyId }, by, now);
    await makeMove(tx, asked.test, move);
  }
  return { applyId };
}

/**
 * Puts back what was in use before this apply, and ends its test as `returned` when that is still open.
 * `changed_since`: something else is in use by now; that and the test stay as they are, only the record
 * says that the undo was refused, so the caller must let the transaction commit. An apply that is
 * undone already is `done`. `reason`: the words of a staff member, of everybody else a code. `rev`: the
 * one of the test of the apply that the caller decided on.
 */
export async function undoApply(
  tx: SqlRunner,
  applyId: string,
  reason: string,
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<'done' | 'changed_since'> {
  // A record is never about another thing than when it was written.
  const seen = await applyOf(tx, applyId);
  if (!seen) throw new ExperimentError('not_found');
  await lockSubject(tx, seen);
  const own = seen.testId === null ? null : await locked(tx, seen.testId);
  const apply = await applyOf(tx, seen.id, 'for update');
  if (!apply) throw new ExperimentError('not_found');
  if (apply.isUndone) return 'done';

  const openId = await openTestIdOf(tx, apply);
  mustAllowUndo(own, openId, by, rev);
  const mark = undoMarkOf(reason, by, own);
  const isWatched = own !== null && own.id === openId;
  // Refuses before the kind changes anything.
  const move = isWatched ? returnMove(own, mark.code, by, now, rev) : null;
  const answer = await takeBack(tx, apply, mark, now);
  if (answer !== 'done') return answer;
  if (move !== null) await makeMove(tx, own as TestRow, move);
  else if (by.origin !== 'staff') {
    await auditAuto(tx, {
      procedure: 'experiments.undo',
      target: `experiment_apply:${apply.id}`,
      origin: by.origin,
      detail: { applyId: apply.id, code: mark.code },
    });
  }
  return answer;
}

/**
 * The time of the watch is over: the winner stays in use, the kind may close what it kept for version
 * `a` (`finish`), and the test ends as `applied`. A test that ended so already stays as it is.
 */
export async function endApplied(
  tx: SqlRunner,
  testId: string,
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<void> {
  const row = await lockedForEnd(tx, testId);
  if (row.state === 'ended' && row.outcome === 'applied') return;
  await endPlatformTest(tx, row, { outcome: 'applied', code: WATCHED }, by, now, rev);
}

/**
 * A test that runs has a winner that only staff may put into use: it waits for them. Nothing in use
 * changes, so the row of the test alone is locked.
 */
export async function waitForStaff(
  tx: SqlRunner,
  testId: string,
  winner: VersionKey,
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<void> {
  await movePlatformTest(tx, testId, (row) => [waitMove(row, winner, by, now, rev)]);
}

/** The winner that waits is not put into use: the test ends as `declined`, and `a` stays. */
export async function declineWinner(
  tx: SqlRunner,
  testId: string,
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<void> {
  const row = await lockedForEnd(tx, testId);
  await makeMove(tx, row, declineMove(row, by, now, rev));
}
