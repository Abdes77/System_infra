// The report that a limit refused an act (design part 43, 7.4 and 7.5), in both homes. For a `never`
// limit the version is dropped, or the return of a watched winner wanted, before the call ends. What
// a refusal does to a test says `touchEffect`; the platform says the same in SQL (migration 4323).
import { type Actor, platformApi, type TenantDb } from '@erp/db';
import { type LimitAnswer, touchEffect } from '@erp/experiment-rules';
import type { OpenTest, VersionKey } from '@erp/experiments';
import { dropMove, returnWantedMove } from './moves.ts';
import { forgetOpenTests } from './open.ts';
import { isOpen, type TestRow } from './row.ts';
import { moveStored } from './tenant-store.ts';

export interface Touch {
  kind: string;
  /** The open test the act belongs to; null: none. */
  test: OpenTest | null;
  key: VersionKey;
  /** The refusal. */
  answer: Extract<LimitAnswer, { ok: false }>;
}
type Reported = 'counted' | 'dropped' | 'return_wanted';

const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'experiments.touch' };

/** Ends a change that has nothing to write: the test moved on since the caller read it. */
class NothingToMove extends Error {
  constructor(readonly reported: Reported) {
    super('the touch moves nothing');
  }
}

/** What the touch does to the test as `test` shows it. A version the test does not have is only counted. */
function effectOn(
  test: Pick<TestRow, 'state' | 'watchedBy' | 'winner' | 'versions'>,
  { key, answer }: Touch,
): ReturnType<typeof touchEffect> {
  const { state, watchedBy, winner, versions } = test;
  if (!isOpen(state) || !versions.some((v) => v.key === key)) return 'count';
  const dropped = versions.filter((v) => v.droppedAt !== null).map((v) => v.key);
  return touchEffect({ state, watchedBy, winner, dropped }, key, answer.kind);
}

/** Moves the tenant's test when the touch asks for it, by its row as it is now. */
async function moveTenantTest(db: TenantDb, touch: Touch, now: Date): Promise<Reported> {
  const { test, key, answer } = touch;
  if (!test || effectOn(test, touch) === 'count') return 'counted';
  try {
    const after = await moveStored(db, SYSTEM, 'touch', test.id, (row) => {
      const effect = effectOn(row, touch);
      if (effect === 'count') throw new NothingToMove('counted');
      if (effect === 'drop') return dropMove(row, { version: key, code: answer.code }, now);
      if (row.returnWanted !== null) throw new NothingToMove('return_wanted');
      return returnWantedMove(row, answer.code, now);
    });
    return after.returnWanted === null ? 'dropped' : 'return_wanted';
  } catch (error) {
    if (error instanceof NothingToMove) return error.reported;
    throw error;
  }
}

/**
 * Reports one act that a limit refused. `dropped` and `return_wanted`: the version is not given out
 * again by anybody who reads the test after this call, and this process forgets what it read before.
 * The platform learns of a tenant's touch the count and nothing else; the count comes after the
 * tenant's commit, so when the platform is away the test has moved all the same. Whatever fails is
 * thrown: the caller refuses the act in any case. It opens changes of its own: never call it inside
 * an open transaction.
 */
export async function reportTouch(
  where: { scope: 'platform' } | { scope: 'tenant'; db: TenantDb },
  touch: Touch,
  now: Date,
): Promise<Reported> {
  const { kind, test, key, answer } = touch;
  // The count would stand under another owner, and stay when the tenant is deleted.
  if (test && test.scope !== where.scope) {
    throw new TypeError(`reportTouch: the test ${test.id} is not one of the scope ${where.scope}`);
  }
  const count = (tenantId: string | null) =>
    platformApi().experiment_touch(
      kind,
      test?.id ?? null,
      key,
      answer.code,
      answer.kind === 'never',
      tenantId,
    );
  if (where.scope === 'platform') {
    try {
      return await count(null);
    } finally {
      // Also after a failure: the drop may be committed and only its answer lost.
      forgetOpenTests();
    }
  }
  const { db } = where;
  let reported: Reported;
  try {
    reported = await moveTenantTest(db, touch, now);
  } finally {
    forgetOpenTests(db.tenantId);
  }
  await count(db.tenantId);
  return reported;
}
