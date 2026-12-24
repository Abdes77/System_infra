// The watch of one open test of the platform (design part 43, 5.6 and 7.6): the rows are read, the rules
// say the next move (`nextMove`), and it is made in a transaction of its own with the `rev` that was
// read. The steps `returns` and `watch` of the tick (steps/) say which tests are looked at, and when.
import { authDb, type Row, type SqlRunner } from '@erp/db';
import { type Move, nextMove, refusalsToJudge } from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import {
  type By,
  type CountedTouch,
  dropMove,
  ExperimentError,
  hasMovedOn,
  isInUse,
  type MoveEvent,
  moveInputOf,
  type NotedEvent,
  type Policy,
  policyOf,
  stateSince,
  stopMove,
  switchNoteOf,
  type TestKind,
  type TestRow,
  testKind,
  UNDO_BLOCKED,
  watchNote,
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
  record,
  stopPlatformTest,
} from './store.ts';
import { verdictOfTest } from './verdict.ts';
import { answerOf } from './walk.ts';

const WATCH: By = { origin: 'watch' };
const AI: By = { origin: 'ai' };
/** The events the watch decides by; those of one note are compared with each other. */
const SWITCH: readonly string[] = ['off', 'on'];
const WORSE: readonly string[] = ['worse'];
const READ_EVENTS: readonly string[] = ['waits', ...SWITCH, ...WORSE];
/** An apply is refused so when the figures or the mode changed since the watch read them. */
const DECIDED_ANEW: readonly string[] = ['no_winner', 'leads_differ', 'staff_first'];

/** An event with the code in its detail. */
type CodedEvent = NotedEvent & { code: string | null };

/** What the watch knows of an open test beside its row. */
export interface Watched {
  /** The apply that stands. */
  apply: { id: string; by: By['origin']; winner: VersionKey } | null;
  events: readonly CodedEvent[];
  touches: readonly CountedTouch[];
  units: Readonly<Partial<Record<VersionKey, number>>>;
}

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

/**
 * What the watch has to know of these open tests, in as many statements for 200 as for one. The units
 * of a test are counted only when one of its versions was refused often enough to be judged.
 */
export async function readWatched(
  conn: SqlRunner,
  tests: readonly TestRow[],
): Promise<(test: TestRow) => Watched> {
  const ids = tests.map(({ id }) => id);
  const applies = await standingApplies(conn, ids);
  const events = byTest(await eventsOf(conn, ids, READ_EVENTS));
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
    };
  };
}

const move = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> => authDb('admin').transaction(fn);

/**
 * Puts the version before the winner back and ends the test as `returned`. When something else is in
 * use by now that stays, the record says that the undo was refused, and the test ends as `stopped`:
 * else every tick would try again, and `a`, which may be in use no more, would go on being given.
 * Without a `rev` it goes back whatever else moved the test.
 */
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

/**
 * Writes a note of the watch, unless the newest one of `among` says the same already: two ticks may
 * run at once, so it is read again under the lock of the row.
 */
async function note(
  test: TestRow,
  event: Parameters<typeof watchNote>[1],
  detail: MoveEvent['detail'],
  among: readonly string[],
  now: Date,
): Promise<void> {
  await move(async (tx) => {
    const row = await locked(tx, test.id);
    const last = (await eventsOf(tx, [test.id], among)).at(-1);
    // Never before the note it follows, whose clock may have been ahead.
    const at = new Date(Math.max(now.getTime(), last ? Date.parse(last.at) : 0));
    const noted = watchNote(row, event, detail, at, test.rev);
    if (last?.event === event && last.code === (detail.code ?? null)) return;
    await record(tx, test.id, noted);
  });
}

/**
 * An apply was refused with `changed_since`. When that is because somebody changed what is in use
 * during the test, the test is over. False: `a` is still in use, so the test itself moved; when both
 * happened the end is refused, by the `rev`.
 */
async function endOverChange(kind: TestKind, test: TestRow, now: Date): Promise<boolean> {
  return move(async (tx) => {
    const row = await lockedForEnd(tx, test.id);
    if (await isInUse(kind, row, readerOn(tx))) return false;
    const why = { outcome: 'stopped', code: 'changed_since' } as const;
    await endPlatformTest(tx, row, why, WATCH, now, test.rev);
    return true;
  });
}

/** Makes the move the rules answered; answers what was done. */
async function carryOut(
  next: Move,
  kind: TestKind,
  test: TestRow,
  { apply }: Watched,
  now: Date,
): Promise<Move['do']> {
  const { id, rev, subject } = test;
  switch (next.do) {
    case 'stay':
      break;
    case 'drop': {
      const out = { version: next.key, code: next.code };
      await move((tx) => movePlatformTest(tx, id, (row) => [dropMove(row, out, now, rev)]));
      break;
    }
    case 'wait_for_staff':
      await move((tx) => waitForStaff(tx, id, next.winner, WATCH, now, rev));
      break;
    case 'apply': {
      const about = { kind: kind.key, subject, testId: id, rev };
      const input = { ...about, version: next.winner, reason: 'winner_by_figures' };
      try {
        await move((tx) => applyVersion(tx, input, AI, now));
      } catch (error) {
        const isChanged = error instanceof ExperimentError && error.code === 'changed_since';
        if (isChanged && (await endOverChange(kind, test, now))) return 'end';
        throw error;
      }
      break;
    }
    case 'return':
      await bringBack(id, apply?.id ?? null, next.code, now, rev);
      break;
    case 'warn': {
      const detail = { version: apply?.winner ?? null, code: next.code };
      await note(test, 'worse', detail, WORSE, now);
      break;
    }
    case 'end': {
      const { as } = next;
      if (as === 'applied') await move((tx) => endApplied(tx, id, WATCH, now, rev));
      else if (as === 'declined') await move((tx) => declineWinner(tx, id, WATCH, now, rev));
      else {
        const why = { outcome: as, code: as };
        await move((tx) => stopPlatformTest(tx, id, why, WATCH, now, rev));
      }
    }
  }
  return next.do;
}

/** What became of one look at a test. `isLost`: somebody else moved it since it was read. */
interface Looked {
  did: Move['do'];
  isLost: boolean;
}

/**
 * One look at an open test that the engine watches, by what was read of it before. A move that lost to
 * somebody else, or whose figures or mode changed since, writes nothing: the next look decides anew.
 */
export async function lookAt(
  kind: TestKind,
  test: TestRow,
  watched: Watched,
  { mode, limits, off }: Policy,
  now: Date,
): Promise<Looked> {
  try {
    // Before anything that may fail, so that the time without testing is known to one tick.
    const changed = switchNoteOf(watched.events, off);
    if (changed !== null) await note(test, changed, {}, SWITCH, now);
    // A return that is wanted hangs on no figure, so none may hold it up.
    const verdict =
      test.returnWanted === null ? await answerOf(verdictOfTest(authDb('admin'), test.id)) : null;
    const next = nextMove(
      moveInputOf({
        ...{ test, verdict, mode, limits, off, applied: watched.apply, now },
        ...{ events: watched.events, touches: watched.touches, units: watched.units },
        limitsOfKind: kind.limits,
      }),
    );
    return { did: await carryOut(next, kind, test, watched, now), isLost: false };
  } catch (error) {
    if (hasMovedOn(error)) return { did: 'stay', isLost: true };
    if (error instanceof ExperimentError && DECIDED_ANEW.includes(error.code)) {
      return { did: 'stay', isLost: false };
    }
    throw error;
  }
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
