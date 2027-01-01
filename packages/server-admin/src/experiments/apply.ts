// A version of a platform thing is put into use and taken back (design part 43, 5.6 and 7.4), in the
// transaction of the caller: what the kind changes, the record and the state of the test stand
// together or not at all. Whatever throws must end that transaction. All locks are taken in one order:
// the subject, the row of the test, the rows of the list, the record, and then what the kind locks.
//
// What both homes decide the same way is in `@erp/server/experiments` (apply-fns.ts, moves.ts). A staff
// procedure writes its own audit row; what the AI, a kind or the watch does leaves one here.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { VersionKey } from '@erp/experiments';
import {
  type ApplyInput,
  type ApplyRows,
  allowApply,
  allowUndo,
  applyReason,
  type By,
  declineMove,
  ExperimentError,
  endOverHand,
  isFinished,
  kindOfHome,
  lockSubject,
  putIntoUse,
  type TestRow,
  WATCHED,
  waitMove,
} from '@erp/server/experiments';
import {
  applyOf,
  endOfUse,
  insertApply,
  platformApplies,
  standingApply,
  takeBack,
} from './applies.ts';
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

const rowsOf = (tx: SqlRunner): ApplyRows => ({
  test: (id) => locked(tx, id),
  openTestId: (about) => openTestIdOf(tx, about),
  standing: (id) => standingApply(tx, id),
  record: (id) => applyOf(tx, id, 'for update'),
});

/**
 * Puts a version into use: with `testId` the challenger `version` of that test, which is watched from
 * then on; without one a version that staff hand over. Every origin but staff needs the mode *the AI
 * applies it* with a complete list and the server's own figures for it (`applyRefusal`), all read in
 * this transaction. No limit is passed by anybody, and what somebody else put into use while the test
 * ran is not overwritten (`changed_since`). Asked for a second time it answers the same id and
 * changes nothing. `rev`: the one of the test that the caller decided on; another one is
 * `changed_since`.
 */
export async function applyVersion(
  tx: SqlRunner,
  input: ApplyInput,
  by: By,
  now: Date = new Date(),
): Promise<{ applyId: string }> {
  const reason = applyReason(input.reason);
  const kind = kindOfHome(SCOPE, input.kind);
  const fns = platformApplies.of(kind.key);
  const about = { kind: kind.key, subject: input.subject };
  await lockSubject(tx, about);
  const allowed = await allowApply(kind, input, rowsOf(tx), {
    by,
    read: readerOn(tx),
    policy: (lock) => policyIn(tx, kind.key, lock),
    verdict: (id) => verdictOfTest(tx, id, now),
  });
  if (allowed.repeated !== null) return { applyId: allowed.repeated };

  const applyId = newId();
  const why = { applyId, scope: SCOPE, ...about, reason } as const;
  const insert = insertApply.bind(null, tx);
  const move = await putIntoUse(tx, fns, allowed, why, { by, now }, insert);
  if (move !== null) await makeMove(tx, allowed.test as TestRow, move);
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
  const seen = await applyOf(tx, applyId);
  if (!seen) throw new ExperimentError('not_found');
  await lockSubject(tx, seen);
  const allowed = await allowUndo(seen, rowsOf(tx), { reason, by, now, rev });
  if (allowed === null) return 'done';
  const { apply, own, mark, move } = allowed;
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
 *
 * When somebody put something else into use meanwhile, that stays and the kind is told nothing: the test
 * ends as `stopped`, code `undo_blocked`, which staff hear of (`endOverHand`).
 */
export async function endApplied(
  tx: SqlRunner,
  testId: string,
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<void> {
  const row = await lockedForEnd(tx, testId);
  if (isFinished(row)) return;
  const over = await endOverHand(row, await standingApply(tx, testId), readerOn(tx), {
    ...{ by, now, rev },
  });
  if (over !== null) await makeMove(tx, row, await over(endOfUse(tx, now)));
  else await endPlatformTest(tx, row, WATCHED, by, now, rev);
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
