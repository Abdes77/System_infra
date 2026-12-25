// The watch of one open test of the platform (design part 43, 5.6 and 7.6): the rows are read, the rules
// say the next move (`nextMove`), and it is made in a transaction of its own with the `rev` that was
// read. The steps `returns` and `watch` of the tick (steps/) say which tests are looked at, and when.
import { authDb, type Row, type SqlRunner } from '@erp/db';
import { type Move, refusalsToJudge } from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import {
  BY_FIGURES,
  type By,
  CHANGED_MEANWHILE,
  type CodedEvent,
  type CountedTouch,
  dropMove,
  ExperimentError,
  eventsLike,
  isInUse,
  type Looked,
  lookAtTest,
  noteAfter,
  type Policy,
  policyOf,
  stateSince,
  stopMove,
  type TestKind,
  type TestRow,
  testKind,
  UNDO_BLOCKED,
  WATCHED_EVENTS,
  type Watched,
  type WatchMoves,
} from '@erp/server/experiments';
import { standingApplies } from './applies.ts';
import { applyVersion, declineWinner, endApplied, undoApply, waitForStaff } from './apply.ts';
import { readerOn } from './policy.ts';
import {
  endPlatformTest,
  locked,
  lockedForEnd,
  makeMove,
  movePlatformTest,
  readPlatformTest,
  record,
  stopPlatformTest,
} from './store.ts';
import { firstVerdictOf, keptVerdictOf } from './verdict.ts';
import { answerOf } from './walk.ts';

const WATCH: By = { origin: 'watch' };
const AI: By = { origin: 'ai' };

/** The rows of each test, in the order they came. */
function byTest<T extends { testId: string }>(rows: readonly T[]): Map<string, T[]> {
  const found = new Map<string, T[]>();
  for (const row of rows) {
    const before = found.get(row.testId);
    if (before) before.push(row);
    else found.set(row.testId, [row]);
  }
  return found;
}

/** The newest last. A touch in the database writes random ids, so the time comes first. */
const EVENTS = `select test_id::text as "testId", event, detail ->> 'code' as code, at
  from platform.experiment_events
 where test_id = any($1::uuid[]) and event = any($2::text[])
 order by at, id`;

async function eventsOf(
  conn: SqlRunner,
  testIds: readonly string[],
  names: readonly string[],
): Promise<(CodedEvent & { testId: string })[]> {
  const rows = await conn.query<Row & Omit<CodedEvent, 'at'> & { testId: string; at: Date }>(
    EVENTS,
    [testIds, names],
  );
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}

/** `isJudged`: a verdict of the test was kept once, so the split of its units is counted. */
type WatchedHere = Watched & { isJudged: boolean };

/**
 * What the watch has to know of these open tests, in as many statements for 200 as for one. The units
 * of a test are counted only when one of its versions was refused often enough to be judged.
 */
export async function readWatched(
  conn: SqlRunner,
  tests: readonly TestRow[],
): Promise<(test: TestRow) => WatchedHere> {
  const ids = tests.map(({ id }) => id);
  const applies = await standingApplies(conn, ids);
  const all = await eventsOf(conn, ids, [...WATCHED_EVENTS, 'verdict']);
  const isVerdict = ({ event }: CodedEvent) => event === 'verdict';
  const withVerdict = new Set(all.filter(isVerdict).map(({ testId }) => testId));
  const events = byTest(all.filter((row) => !isVerdict(row)));
  const days = tests.flatMap((test) => {
    const since = stateSince(test, events.get(test.id) ?? []);
    return since ? [{ ...test, day: since.day }] : [];
  });
  const touches = byTest(
    await conn.query<Row & CountedTouch & { testId: string }>(
      `select t.test_id::text as "testId", t.version, t.code, sum(t.count)::float8 as refused
         from unnest($1::text[], $2::uuid[], $3::date[]) as s(kind, id, day)
         join platform.experiment_touches t
           on t.kind = s.kind and t.test_id = s.id and t.day >= s.day
        group by t.test_id, t.version, t.code
        order by t.test_id, t.code, t.version`,
      [days.map(({ kind }) => kind), days.map(({ id }) => id), days.map(({ day }) => day)],
    ),
  );
  const judged = days.filter(
    ({ id, kind }) =>
      refusalsToJudge(testKind(kind)?.limits ?? [], touches.get(id) ?? []).length > 0,
  );
  const units = byTest(
    judged.length === 0
      ? []
      : await conn.query<Row & { testId: string; version: VersionKey; n: number }>(
          `select u.test_id::text as "testId", u.version, count(*)::int as n
             from unnest($1::uuid[], $2::timestamptz[]) as s(id, since)
             join platform.experiment_units u on u.test_id = s.id and u.seen_at >= s.since
            group by u.test_id, u.version`,
          [judged.map(({ id }) => id), judged.map(({ day }) => `${day}T00:00:00Z`)],
        ),
  );
  return ({ id }) => {
    const apply = applies.find(({ testId }) => testId === id);
    return {
      apply: apply ? { id: apply.id, by: apply.by, winner: apply.version as VersionKey } : null,
      events: events.get(id) ?? [],
      touches: touches.get(id) ?? [],
      units: Object.fromEntries((units.get(id) ?? []).map(({ version, n }) => [version, n])),
      isJudged: withVerdict.has(id),
    };
  };
}

const move = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> => authDb('admin').transaction(fn);

/** As `WatchMoves` says; without a `rev` it goes back whatever else moved the test. */
export async function bringBack(
  testId: string,
  applyId: string | null,
  code: string,
  now: Date,
  rev?: number,
): Promise<void> {
  if (applyId === null) throw new ExperimentError('no_apply');
  await move(async (tx) => {
    if ((await undoApply(tx, applyId, code, WATCH, now, rev)) === 'done') return;
    const row = await locked(tx, testId);
    await makeMove(tx, row, stopMove(row, UNDO_BLOCKED, true, WATCH, now, rev, false));
  });
}

const MOVES: WatchMoves = {
  verdict: ({ id }, now) => answerOf(keptVerdictOf(id, now)),
  note: (test, event, detail, now) =>
    move(async (tx) => {
      const row = await locked(tx, test.id);
      const last = (await eventsOf(tx, [test.id], eventsLike(event))).at(-1);
      const noted = noteAfter(row, last, { event, detail, seen: test.rev }, now);
      if (noted !== null) await record(tx, test.id, noted);
    }),
  drop: ({ id, rev }, out, now) =>
    move((tx) => movePlatformTest(tx, id, (row) => [dropMove(row, out, now, rev)])),
  waitForStaff: ({ id, rev }, winner, now) =>
    move((tx) => waitForStaff(tx, id, winner, WATCH, now, rev)),
  apply: ({ id, kind, subject, rev }, version, now) => {
    const input = { kind, subject, testId: id, rev, version, reason: BY_FIGURES };
    return move((tx) => applyVersion(tx, input, AI, now));
  },
  endOverChange: (kind, { id, rev }, now) =>
    move(async (tx) => {
      const row = await lockedForEnd(tx, id);
      if (await isInUse(kind, row, readerOn(tx))) return false;
      await endPlatformTest(tx, row, CHANGED_MEANWHILE, WATCH, now, rev);
      return true;
    }),
  bringBack: ({ id, rev }, applyId, code, now) => bringBack(id, applyId, code, now, rev),
  end: ({ id, rev }, as, now) =>
    move(async (tx) => {
      if (as === 'applied') await endApplied(tx, id, WATCH, now, rev);
      else if (as === 'declined') await declineWinner(tx, id, WATCH, now, rev);
      else await stopPlatformTest(tx, id, { outcome: as, code: as }, WATCH, now, rev);
    }),
};

const FIRST_LOOK: WatchMoves = {
  ...MOVES,
  verdict: ({ id }, now) => answerOf(firstVerdictOf(id, now)),
};

/**
 * `lookAtTest` for a test of the platform. Its row is read before the record of its apply: another process may have
 * taken the winner back in between, so a watched test without one is read again, and is lost when it moved on.
 */
export async function lookAt(
  kind: TestKind,
  test: TestRow,
  watched: WatchedHere,
  policy: Policy,
  now: Date,
): Promise<Looked> {
  if (test.state === 'watching' && watched.apply === null) {
    const is = await readPlatformTest(authDb('admin'), test.id);
    if (is?.rev !== test.rev) return { did: 'stay', isLost: true };
  }
  return lookAtTest(watched.isJudged ? MOVES : FIRST_LOOK, kind, test, watched, policy, now);
}

/** Mode, limits and switch of a kind, read now. */
export const policyNow = (kind: string): Promise<Policy> =>
  answerOf(policyOf(kind, { fresh: true }));

/**
 * Looks at one open test and makes its next move; answers what was done, `stay` also when somebody else
 * was first. It confirms nothing: that is the last thing the step `watch` does.
 */
export async function watchPlatformTest(test: TestRow, now: Date): Promise<Move['do']> {
  const kind = testKind(test.kind);
  if (!kind) throw new ExperimentError('unknown_kind');
  const policy = await policyNow(kind.key);
  const watchedOf = await readWatched(authDb('admin'), [test]);
  return (await lookAt(kind, test, watchedOf(test), policy, now)).did;
}
