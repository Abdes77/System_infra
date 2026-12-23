// The step `recheck` (design part 43, 7.6): staff saved a new list of limits, so every open test the
// engine watches is checked against it. Until the new revision stands on the test the guard gives
// the old version; it is written in the same transaction as the drops. `recheckTests` is the same
// for both homes: the platform's step is in packages/server-admin/src/experiments/steps/recheck.ts.
import type { TenantDb } from '@erp/db';
import { recheckEffect } from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { DeadlineError, withinDeadline } from '../../deadline.ts';
import { reportError } from '../../middleware/report.ts';
import { ExperimentError } from '../errors.ts';
import { type Reader, type TestKind, testKind } from '../kinds.ts';
import { dropMove, type Move, recheckedMove, returnWantedMove } from '../moves.ts';
import { type Policy, policyOf } from '../policy.ts';
import { isOpen, openTestOf, type TestRow } from '../row.ts';
import { moveStored, readTenantTest } from '../tenant-store.ts';
import type { TenantTickStep } from '../tenant-tick.ts';
import { reportTouch } from '../touch.ts';

/** The act every version does: it is given out. */
const USE = 'use';
/** The step begins no test after this long: the others need their share of the 20 seconds of a run. */
const RUN_MS = 5_000;
/** The facts of one test that take longer do not come; a kind that hangs must not hold up the rest. */
const FACTS_MS = 2_000;
/** What a move is refused with when the test moved since it was read: the next tick looks again. */
const MOVED_ON: readonly string[] = ['changed_since', 'wrong_state', 'not_found'];

/** An open test the engine watches, without its versions. */
type Listed = Pick<TestRow, 'id' | 'kind' | 'limitsRev' | 'rev'>;
type Moves = readonly [Move, ...Move[]];
type Broken = NonNullable<ReturnType<typeof recheckEffect>> & { version: VersionKey };

/** What a home gives `recheckTests`. */
export interface RecheckHome {
  /** Read before anything else, so that no list is older than what stands on a test. */
  tests: readonly Listed[];
  /** How a kind reads its facts: outside a transaction. */
  read: Reader;
  row(testId: string): Promise<TestRow | null>;
  /** Makes the moves of the locked row in one transaction; answers the test as it is then. */
  move(testId: string, decide: (row: TestRow) => Moves): Promise<TestRow>;
  /** Whether there is time to begin another test. */
  more(): boolean;
}

/** The versions that the list breaks, by the facts as they are now. */
async function brokenVersions(
  kind: TestKind,
  row: TestRow,
  limits: Policy['limits'],
  read: Reader,
): Promise<Broken[]> {
  const { state, watchedBy, winner, waived } = row;
  if (!isOpen(state)) return [];
  const dropped = row.versions.filter((v) => v.droppedAt !== null).map((v) => v.key);
  const test = { state, watchedBy, winner, waived, dropped };
  const broken: Broken[] = [];
  for (const { key, ref, content, droppedAt } of row.versions) {
    if (droppedAt !== null) continue;
    const facts = (await kind.facts(read, { ref, content }, USE, null)) ?? {};
    const found = recheckEffect(test, key, kind.limits, limits, USE, facts);
    if (found) broken.push({ ...found, version: key });
  }
  return broken;
}

/** The moves after the check of a row with this `seen`, the new revision last. */
function recheckMoves(
  row: TestRow,
  broken: readonly Broken[],
  limitsRev: number,
  now: Date,
  seen: number,
): Moves {
  // Each move is decided on what the one before it leaves; the first `rev` is the one that was read.
  let at = { row, seen };
  const moves: Move[] = [];
  const add = (move: Move) => {
    moves.push(move);
    at = { row: { ...at.row, ...move.set }, seen: at.seen + 1 };
  };
  const dropped: VersionKey[] = [];
  for (const { effect, version, answer } of broken) {
    if (effect === 'drop') {
      add(dropMove(at.row, { version, code: answer.code }, now, at.seen));
      dropped.push(version);
    }
    // The first code stays.
    if (effect === 'return' && at.row.returnWanted === null) {
      add(returnWantedMove(at.row, answer.code, now, at.seen));
    }
  }
  const last = recheckedMove(at.row, { limitsRev, dropped }, now, at.seen);
  const [first, ...others] = moves;
  return first ? [first, ...others, last] : [last];
}

/** Checks one test again; false when it moved since it was listed. */
async function recheckTest(
  home: RecheckHome,
  kind: TestKind,
  { id, rev }: Listed,
  limits: Policy['limits'],
  now: Date,
): Promise<boolean> {
  const row = await home.row(id);
  if (row?.rev !== rev) return false;
  const broken = await withinDeadline(brokenVersions(kind, row, limits, home.read), FACTS_MS);
  let after: TestRow;
  try {
    after = await home.move(id, (locked) => recheckMoves(locked, broken, limits.rev, now, rev));
  } catch (error) {
    if (error instanceof ExperimentError && MOVED_ON.includes(error.code)) return false;
    throw error;
  }
  const { read } = home;
  for (const { effect, version, answer } of broken) {
    if (effect !== 'count') continue;
    const test = openTestOf(after, read.scope);
    await reportTouch(read, { kind: kind.key, test, key: version, answer }, now);
  }
  return true;
}

/** Nobody here can say whether the versions keep the list, so the tests stay with the old version. */
function reportUnknown(kind: string): void {
  throttledReport(
    reportError,
    `experiments.recheck:unknown_kind:${kind}`,
    reportableError(
      new Error(),
      `experiments: open tests of the kind "${kind}" stay paused, this process does not know it`,
    ),
    { requestId: 'experiments.recheck' },
  );
}

/**
 * Checks the tests whose `limits_rev` is not the one of their kind's list, which is read once per
 * kind. `done`: the tests that were checked; `left`: the time ended before the last one; `failed`:
 * the first error by kind. Such a test stays as it is, and the tests of other kinds go on.
 */
export async function recheckTests(
  home: RecheckHome,
  now: Date,
): Promise<{ done: number; left: boolean; failed: ReadonlyMap<string, unknown> }> {
  const failed = new Map<string, unknown>();
  let done = 0;
  /** False when the time ended before the last test. */
  const recheckKind = async (key: string): Promise<boolean> => {
    const { limits } = await policyOf(key, { fresh: true });
    const old = home.tests.filter((t) => t.kind === key && t.limitsRev !== limits.rev);
    if (old.length === 0) return true;
    const kind = testKind(key);
    if (!kind) {
      reportUnknown(key);
      return true;
    }
    for (const test of old) {
      if (!home.more()) return false;
      try {
        if (await recheckTest(home, kind, test, limits, now)) done += 1;
      } catch (error) {
        if (!failed.has(key)) failed.set(key, error);
        // Waiting for each of its tests would use up the time of the other kinds.
        if (error instanceof DeadlineError) return true;
      }
    }
    return true;
  };
  for (const key of new Set(home.tests.map((test) => test.kind))) {
    if (!home.more()) return { done, left: true, failed };
    try {
      if (!(await recheckKind(key))) return { done, left: true, failed };
    } catch (error) {
      failed.set(key, error);
    }
  }
  return { done, left: false, failed };
}

const listOf = (db: TenantDb): Promise<Listed[]> =>
  db.read((tx) =>
    tx.query<Listed & Record<string, unknown>>(
      `select id::text as id, kind, limits_rev as "limitsRev", rev from tenant.experiments
        where tenant_id = $1::uuid and state in ('running', 'waits', 'watching')
          and watched_by = 'engine'
        order by kind, id`,
      [db.tenantId],
    ),
  );

/** `forMs` is another time for a test. */
export function recheckStep({ forMs = RUN_MS }: { forMs?: number } = {}): TenantTickStep {
  return {
    name: 'recheck',
    async run({ db, actor, commit, signal: run }, now) {
      const signal = AbortSignal.any([run, AbortSignal.timeout(forMs)]);
      const { done, left, failed } = await recheckTests(
        {
          tests: await listOf(db),
          read: { scope: 'tenant', tenantId: db.tenantId, db },
          row: (id) => readTenantTest(db, id),
          move: (id, decide) => moveStored(db, actor, 'recheck', id, decide, commit),
          more: () => !signal.aborted,
        },
        now,
      );
      // The run fails, so the queue tries it again before the next hour.
      for (const error of failed.values()) throw error;
      // Without one that was checked the next run would only do the same again.
      return { again: left && done > 0 };
    },
  };
}
