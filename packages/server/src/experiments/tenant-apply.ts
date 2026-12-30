// A version of a tenant's own thing is put into use and taken back (design part 43, 5.6 and 7.3): what
// the kind changes, the record, the state of the test, the audit row and the outbox entry are one
// change of the tenant (`commitMove` in tenant-store.ts). What both homes decide the same way is in
// apply-fns.ts and moves.ts; the platform's home is packages/server-admin/src/experiments/apply.ts.
//
// The mode and the limits are rows of the platform, in another database: they are read once the locks
// are held. A mode changed after that moment did not hold when the AI decided.
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { VersionKey } from '@erp/experiments';
import {
  type ApplyInput,
  type ApplyRows,
  allowApply,
  allowUndo,
  applyReason,
  endOverHand,
  putIntoUse,
} from './apply-fns.ts';
import { type By, byOfActor } from './by.ts';
import { ExperimentError } from './errors.ts';
import { clockNow, KEPT_MS } from './kept.ts';
import { lockSubject } from './locks.ts';
import {
  declineMove,
  isFinished,
  kindOfHome,
  stopMove,
  UNDO_BLOCKED,
  WATCHED,
  waitMove,
} from './moves.ts';
import { limitsKept, type Policy, policyOf } from './policy.ts';
import type { TestRow } from './row.ts';
import {
  applyOf,
  endOfUse,
  insertApply,
  standingApply,
  takeBack,
  tenantApplies,
} from './tenant-applies.ts';
import {
  type ActsInJob,
  commitMove,
  endOf,
  locked,
  lockedForUse,
  moveStored,
  mustBeAllowed,
  NothingToWrite,
  openTestIdOf,
  readerOver,
  testObject,
} from './tenant-store.ts';
import { tenantVerdictOfTest } from './tenant-verdict.ts';

export { registerTenantApply } from './tenant-applies.ts';

const SCOPE = 'tenant';
/** The locks of the tenant are held while the platform is asked: one that hangs counts as away. */
const PLATFORM_MS = 3_000;

/** What a change locks, refuses and writes. */
type Decide = Parameters<typeof commitMove>[4];
type ActsAt = ActsInJob & { now?: Date; rev?: number | undefined };

/** What an apply without a test, and its undo, are about. */
const applyObject = (applyId: string) => ({ kind: 'experiment_apply', id: applyId });

const rowsOf = (tx: TenantWriteTx): ApplyRows => ({
  test: (id) => locked(tx, tx.tenantId, id),
  openTestId: (about) => openTestIdOf(tx, tx.tenantId, about),
  standing: (id) => standingApply(tx, id),
  record: (id) => applyOf(tx, id, 'for update'),
});

/**
 * Mode and limits as they are now. While the platform cannot be read nobody but staff applies: for them
 * the values that were read last hold, when they are at most 10 seconds old.
 */
async function policyNow(kind: string, by: By): Promise<Pick<Policy, 'mode' | 'limits'>> {
  try {
    return await policyOf(kind, { fresh: true, withinMs: PLATFORM_MS });
  } catch {
    // The read has reported why it failed.
    if (by.origin !== 'staff') {
      return { mode: 'staff_first', limits: { rev: 0, values: {}, complete: false } };
    }
    const kept = await limitsKept(kind, { withinMs: PLATFORM_MS }).catch(() => null);
    const age = kept === null ? Number.NaN : clockNow() - Date.parse(kept.readAt);
    if (kept === null || !(age >= 0 && age <= KEPT_MS)) throw new ExperimentError('limits_missing');
    return { mode: 'staff_first', limits: kept };
  }
}

/** The answer of a call that had nothing to write; every other error is thrown on. */
function answerOf<T>(error: unknown): T {
  if (error instanceof NothingToWrite) return error.answer as T;
  throw error;
}

/**
 * Puts a version into use: with `testId` the challenger `version` of that test, which is watched from
 * then on; without one a version that staff hand over. The same as `applyVersion` of the platform, in
 * the tenant: who may do it, what is refused, and what is answered a second time. A person of the tenant
 * is refused with `ForbiddenError`. While the platform cannot be read everybody but staff is refused
 * with `staff_first`, and staff with `limits_missing` when the limits were not read in the last 10
 * seconds. It opens a change of its own: never call it inside an open transaction.
 */
export async function applyTenantVersion(
  db: TenantDb,
  actor: Actor,
  input: ApplyInput & ActsInJob,
  now: Date = new Date(),
): Promise<{ applyId: string }> {
  mustBeAllowed(actor);
  const by = byOfActor(actor, input.by);
  const reason = applyReason(input.reason);
  const kind = kindOfHome(SCOPE, input.kind);
  const fns = tenantApplies.of(kind.key);
  const about = { kind: kind.key, subject: input.subject };
  const applyId = newId();
  const object = input.testId === null ? applyObject(applyId) : testObject(input.testId);
  try {
    const decide: Decide = async (tx) => {
      await lockSubject(tx, about, db.tenantId);
      const read = readerOver(tx);
      const allowed = await allowApply(kind, input, rowsOf(tx), {
        by,
        read,
        policy: () => policyNow(kind.key, by),
        verdict: (id) => tenantVerdictOfTest(read.db, id, now),
      });
      if (allowed.repeated !== null) throw new NothingToWrite({ applyId: allowed.repeated });
      return {
        before: allowed.test,
        async write(tx) {
          const why = { applyId, scope: SCOPE, ...about, reason } as const;
          const insert = insertApply.bind(null, tx);
          const move = await putIntoUse(tx, fns, allowed, why, { by, now }, insert);
          return { moves: move === null ? [] : [move], about: { applyId } };
        },
      };
    };
    await commitMove(db, actor, 'applied', object, decide, input.commit);
    return { applyId };
  } catch (error) {
    return answerOf(error);
  }
}

/**
 * Puts back what was in use before this apply, and ends its test as `returned` when that is still open.
 * `changed_since`: something else is in use by now; that and the test stay as they are, only the record
 * says that the undo was refused, in a change whose audit row and outbox entry say `undone: false`. An
 * apply that is undone already is `done`, and nothing is written. `reason`: the words of a staff member,
 * of everybody else a code. `opts.rev`: the one of the test that the caller decided on.
 */
export async function undoTenantApply(
  db: TenantDb,
  actor: Actor,
  applyId: string,
  reason: string,
  opts: ActsAt = {},
): Promise<'done' | 'changed_since'> {
  return undo(db, actor, applyId, reason, opts, false);
}

/**
 * The way back of the watch, whose winner goes back for `code`: as `undoTenantApply`, but when
 * something else is in use by now the test ends in the same change as `stopped`, code `undo_blocked`.
 * With `isIndexLater` nothing here waits for the platform: the caller sees to the index row.
 */
export function returnTenantTest(
  db: TenantDb,
  actor: Actor,
  applyId: string,
  code: string,
  opts: ActsAt & { isIndexLater?: boolean } = {},
): Promise<'done' | 'changed_since'> {
  return undo(db, actor, applyId, code, { ...opts, by: 'watch' }, true);
}

async function undo(
  db: TenantDb,
  actor: Actor,
  applyId: string,
  reason: string,
  opts: ActsAt & { isIndexLater?: boolean },
  isOfWatch: boolean,
): Promise<'done' | 'changed_since'> {
  mustBeAllowed(actor);
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor, opts.by);
  const seen = await db.read((tx) => applyOf(tx, applyId));
  if (!seen) throw new ExperimentError('not_found');
  const object = seen.testId === null ? applyObject(seen.id) : testObject(seen.testId);
  let answer: 'done' | 'changed_since' = 'done';
  try {
    const decide: Decide = async (tx) => {
      await lockSubject(tx, seen, db.tenantId);
      const allowed = await allowUndo(seen, rowsOf(tx), { reason, by, now, rev });
      if (allowed === null) throw new NothingToWrite(answer);
      const { apply, own, mark, move } = allowed;
      return {
        before: own,
        async write(tx) {
          answer = await takeBack(tx, apply, mark, now);
          const undone = answer === 'done';
          const about = { applyId: apply.id, undone };
          if (undone) return { moves: move ? [move] : [], about: { ...about, code: mark.code } };
          if (!isOfWatch || !own) return { moves: [], about: { ...about, code: answer } };
          return { moves: [stopMove(own, UNDO_BLOCKED, true, by, now, rev, false)], about };
        },
      };
    };
    await commitMove(db, actor, 'returned', object, decide, opts.commit, opts);
    return answer;
  } catch (error) {
    return answerOf(error);
  }
}

/**
 * The time of the watch is over: the winner stays in use, the kind may close what it kept for version
 * `a` (`finish`), and the test ends as `applied`. A test that ended so already stays as it is.
 *
 * False: somebody put something else into use meanwhile. That stays, the kind is told nothing, and the test
 * ended as `stopped`, code `undo_blocked` (`endOverHand`); the caller tells staff.
 */
export async function endTenantApplied(
  db: TenantDb,
  actor: Actor,
  testId: string,
  opts: ActsAt = {},
): Promise<boolean> {
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor, opts.by);
  let isInUseStill = true;
  try {
    const decide: Decide = async (tx) => {
      const row = await lockedForUse(tx, db.tenantId, testId);
      if (isFinished(row)) throw new NothingToWrite(true);
      const at = { by, now, rev };
      const over = await endOverHand(row, await standingApply(tx, row.id), readerOver(tx), at);
      isInUseStill = over === null;
      if (over === null) return endOf(tx, row, WATCHED, at);
      return {
        before: row,
        write: async (tx) => ({
          moves: [await over(endOfUse(tx, now))],
          about: { undone: false },
        }),
      };
    };
    await commitMove(db, actor, 'ended', testObject(testId), decide, opts.commit);
    return isInUseStill;
  } catch (error) {
    return answerOf(error);
  }
}

/**
 * A test that runs has a winner that only staff may put into use: it waits for them. Nothing in use
 * changes, so the row of the test alone is locked.
 */
export async function waitTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  winner: VersionKey,
  opts: ActsAt = {},
): Promise<void> {
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor, opts.by);
  const decide = (row: TestRow) => waitMove(row, winner, by, now, rev);
  await moveStored(db, actor, 'waits', testId, decide, opts.commit);
}

/** The winner that waits is not put into use: the test ends as `declined`, and `a` stays. */
export async function declineTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  opts: ActsAt = {},
): Promise<void> {
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor, opts.by);
  const decide: Decide = async (tx) => {
    const row = await lockedForUse(tx, db.tenantId, testId);
    const move = declineMove(row, by, now, rev);
    return { before: row, write: () => ({ moves: [move] }) };
  };
  await commitMove(db, actor, 'declined', testObject(testId), decide, opts.commit);
}
