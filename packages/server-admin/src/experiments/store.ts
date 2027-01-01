// The platform home of the tests (design part 43, 7.4): schema `platform`, in a transaction of
// `authDb('admin')` that the caller opened. What a move may do and writes is decided in
// `@erp/server/experiments` (moves.ts), for both homes; here is only the SQL. Every move locks the
// test's row, so a second one waits and decides on what the first one left; it writes the row with
// a compare-and-set on `rev`, one event, and for the AI and the watch one audit row (a staff
// procedure writes its own); a kind leaves one when it changes what is in use. Whatever throws after
// the first write must end the transaction.
import { type AuthDb, authDb, platformApiIn, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Outcome, Stage, TestInput } from '@erp/experiments';
import {
  type By,
  type Confirm,
  columnsOf,
  createMove,
  ExperimentError,
  endOfTest,
  type GateRun,
  type GateTest,
  gateTestOf,
  isTestId,
  lockSubject,
  type Move,
  type MoveEvent,
  mustBeAbout,
  replaceMove,
  type StoredForecast,
  sharesMove,
  sharesQuestion,
  stageGate,
  startForecast,
  startGate,
  startMove,
  startQuestion,
  TEST_COLUMNS,
  type TestRow,
  testRowOf,
  withConfirmation,
} from '@erp/server/experiments';
import { staffAudit } from '../audit.ts';
import { AUTO_AUDIT } from '../credits/audit.ts';
import { endOfUse, standingApply } from './applies.ts';
import { baselineOf } from './baseline.ts';
import { policyIn, readerOn } from './policy.ts';
import { proposalForStart, proposalStarted } from './propose/settle.ts';

const SCOPE = 'platform';

/**
 * The procedure of the staff contract that makes the same move, for the audit row. Those named after
 * no procedure are moves that only the engine makes.
 */
const PROCEDURES: Readonly<Record<MoveEvent['event'], string>> = {
  created: 'experiments.create',
  replaced: 'experiments.replace',
  started: 'experiments.start',
  stage: 'experiments.setShares',
  stopped: 'experiments.stop',
  dropped: 'experiments.drop',
  return_wanted: 'experiments.returnWanted',
  rechecked: 'experiments.recheck',
  waits: 'experiments.waits',
  declined: 'experiments.decide',
  applied: 'experiments.decide',
  returned: 'experiments.undo',
  finished: 'experiments.finish',
  worse: 'experiments.worse',
  off: 'experiments.off',
  on: 'experiments.on',
};

/**
 * The longest a transaction of the tick waits for a lock, in milliseconds. Whoever holds a row does so for
 * milliseconds; a process that froze or lost its connection in the middle of a move may hold it for hours, because
 * the platform's transactions have no time limit.
 */
const LOCK_WAIT_MS = 2_000;

/**
 * A transaction of the tick. When somebody holds what it needs for too long it fails with SQLSTATE 55P03 and nothing
 * is written: the step reports that test and goes on with the others, and the connection is free again. For this
 * folder and propose/ only.
 */
export const tickTransaction = <T>(
  work: (tx: SqlRunner) => Promise<T>,
  db: AuthDb = authDb('admin'),
): Promise<T> =>
  db.transaction(async (tx) => {
    await tx.query(`set local lock_timeout = ${LOCK_WAIT_MS}`);
    return work(tx);
  });

/** One test, or null; `lock` is `for update` or `for share`, held until the transaction ends. */
export async function findPlatformTest(
  conn: SqlRunner,
  testId: string,
  lock = '',
): Promise<TestRow | null> {
  if (!isTestId(testId)) return null;
  const [row] = await conn.query(
    `select ${TEST_COLUMNS} from platform.experiments where id = $1::uuid ${lock}`,
    [testId],
  );
  return row ? testRowOf(row) : null;
}

/** The test with its row locked until the caller's transaction ends. For this folder only. */
export async function locked(tx: SqlRunner, testId: string): Promise<TestRow> {
  const row = await findPlatformTest(tx, testId, 'for update');
  if (!row) throw new ExperimentError('not_found');
  return row;
}

/** What a caller read before he had a lock, and the locked row. */
interface Locked {
  row: TestRow;
  seen: TestRow;
}

/**
 * The subject of the test locked, then its row. The caller compares the two with `mustBeAbout`: a
 * draft may have become one about something else in between.
 */
async function lockedWhole(tx: SqlRunner, testId: string): Promise<Locked> {
  const seen = await findPlatformTest(tx, testId);
  if (!seen) throw new ExperimentError('not_found');
  await lockSubject(tx, seen);
  return { seen, row: await locked(tx, testId) };
}

/** The test for a move that changes what is in use, or that ends it. For this folder only. */
export async function lockedForEnd(tx: SqlRunner, testId: string): Promise<TestRow> {
  const { row, seen } = await lockedWhole(tx, testId);
  mustBeAbout(row, seen);
  return row;
}

/** Writes the new values of the row the move was decided on; `changed_since` when it moved on. */
async function update(tx: SqlRunner, row: TestRow, move: Move): Promise<void> {
  const { names, marks, params } = columnsOf(move.set, 2);
  const [saved] = await tx.query(
    `update platform.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
      where id = $1::uuid and rev = $2::int
      returning id`,
    [row.id, row.rev, ...params],
  );
  if (!saved) throw new ExperimentError('changed_since');
}

/**
 * What a gate asks for a test of the platform, all of it over the transaction of the move. For this
 * folder and the procedures about proposals only.
 */
export const gateRun = (tx: SqlRunner, kind: string, by: By): GateRun => ({
  by,
  read: readerOn(tx),
  off: () => platformApiIn(tx).experiment_off(kind, null),
  policy: (lock) => policyIn(tx, kind, lock),
  openTestsOfAi: async () => {
    const [row] = await tx.query<{ n: number }>(
      `select count(*)::int as n from platform.experiments
        where kind = $1 and origin = 'ai' and state in ('running', 'waits', 'watching')`,
      [kind],
    );
    return (row as { n: number }).n;
  },
});

/**
 * The open test of the subject, or null. The caller holds `lockSubject`, so no other start of the
 * subject runs, and this statement sees what the one it waited for has committed. For this folder only.
 * The unique index `experiments_open_idx` holds the same, but its refusal is a failed statement, and
 * the driver never commits a transaction that had one, not even after `rollback to savepoint`.
 */
export async function openTestIdOf(
  tx: SqlRunner,
  { kind, subject }: Pick<TestRow, 'kind' | 'subject'>,
): Promise<string | null> {
  const [open] = await tx.query<{ id: string }>(
    `select id::text as id from platform.experiments
      where kind = $1 and subject = $2 and state in ('running', 'waits', 'watching')`,
    [kind, subject],
  );
  return open?.id ?? null;
}

/**
 * The audit row of something that no person did. Codes, numbers and ids only. For this folder only.
 */
export async function auditAuto(
  tx: SqlRunner,
  {
    procedure,
    target,
    origin,
    detail,
  }: { procedure: string; target: string; origin: By['origin']; detail: MoveEvent['detail'] },
): Promise<void> {
  const id = newId();
  await staffAudit(
    {
      id,
      staffId: AUTO_AUDIT.staffId,
      procedure,
      target,
      input: null,
      requestId: id,
      detail: { ...detail, source: AUTO_AUDIT.source, origin },
    },
    tx,
  );
}

/** Whether the move changed what is in use, or tried to. */
const touchesUse = ({ event, detail }: MoveEvent): boolean =>
  event === 'applied' || event === 'returned' || 'undone' in detail;

/**
 * The event of a move, and the audit row of a move that no person made. For this folder only: the watch
 * also writes events that move nothing (`watchNote`).
 */
export async function record(tx: SqlRunner, testId: string, event: MoveEvent): Promise<void> {
  await tx.query(
    `insert into platform.experiment_events (id, test_id, event, detail, origin, staff_id, at)
     values ($1::uuid, $2::uuid, $3, $4::text::jsonb, $5, $6::uuid, $7::timestamptz)`,
    [
      newId(),
      testId,
      event.event,
      JSON.stringify(event.detail),
      event.origin,
      event.staffId,
      event.at,
    ],
  );
  const { origin, detail } = event;
  if (origin === 'staff' || (origin === 'kind' && !touchesUse(event))) return;
  const procedure = PROCEDURES[event.event];
  await auditAuto(tx, { procedure, target: `experiment:${testId}`, origin, detail });
}

/**
 * Writes a move of the locked `row` with its event; answers the test as it is then. For this folder
 * only.
 */
export async function makeMove(tx: SqlRunner, row: TestRow, move: Move): Promise<TestRow> {
  await update(tx, row, move);
  await record(tx, row.id, move.event);
  return { ...row, ...move.set };
}

/** Writes a draft down. A `key` that exists answers the test it already names, unchanged. */
export async function createPlatformTest(
  tx: SqlRunner,
  input: TestInput,
  by: By,
): Promise<{ testId: string }> {
  const testId = newId();
  const { set, event } = createMove(SCOPE, testId, input, by, new Date());
  const { names, marks, params } = columnsOf(set);
  const [made] = await tx.query(
    `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})
     on conflict (key) do nothing
     returning id`,
    params,
  );
  if (made) {
    await record(tx, testId, event);
    return { testId };
  }
  // The insert waited for a call that was writing the same key, so its test can be read now.
  const [first] = await tx.query<{ id: string }>(
    'select id from platform.experiments where key = $1',
    [set.key],
  );
  if (!first) throw new ExperimentError('changed_since');
  return { testId: first.id };
}

/** Writes a draft anew as a whole; its `key` stays, and its origin unless the AI writes it. */
export async function replacePlatformDraft(
  tx: SqlRunner,
  testId: string,
  rev: number,
  input: TestInput,
  by: By,
): Promise<{ rev: number }> {
  const row = await locked(tx, testId);
  await makeMove(tx, row, replaceMove(row, SCOPE, rev, input, by, new Date()));
  return { rev: row.rev + 1 };
}

/**
 * The forecast for `startPlatformTest`, worked out before its transaction: that one holds locks and a
 * connection, and may not wait for a second one. The start has the same `rev`, so the same goals and
 * shares, or it is refused. Null when the figures cannot be read, which is reported, and for a draft that
 * cannot start: why it cannot is said by the start.
 */
export async function forecastAhead(
  testId: string,
  confirm: Confirm | undefined,
  now: Date,
): Promise<StoredForecast | null> {
  const draft = await findPlatformTest(authDb('admin'), testId);
  if (!draft) return null;
  try {
    startQuestion(draft, SCOPE, confirm);
  } catch (error) {
    if (error instanceof ExperimentError) return null;
    throw error;
  }
  return startForecast(draft, now, (goal) => baselineOf(draft.kind, draft.subject, { now, goal }));
}

/**
 * Starts a draft. `confirm.rev` is the rev the caller saw and is needed for every start: without it
 * `invalid` (path `rev`), another one `changed_since`. A kind that confirms amounts answers
 * `limits_missing` until a staff member sends exactly the `codes` it named. The `amounts` he sends with
 * them are compared also when no code is missing any more; other ones than those of the draft now are
 * then `changed_since`. Both refusals hold `{ codes, rev, amounts }` as they are now in `detail`, but for
 * a `changed_since` because something else than version `a` is in use. The subject is locked before the
 * row, so that nothing of it is put into use or taken back while the gate looks at it. After a refusal
 * the caller's transaction can go on. `forecast`: what `forecastAhead` answered before the transaction for
 * the same `confirm`; left out, the test has none. A test that came from a proposal of the AI starts
 * only while that lets it (`proposalForStart`), and the proposal says `started` with it.
 */
export async function startPlatformTest(
  tx: SqlRunner,
  testId: string,
  by: By,
  confirm?: Confirm,
  now: Date = new Date(),
  forecast: StoredForecast | null = null,
): Promise<void> {
  const { row, seen } = await lockedWhole(tx, testId);
  const run = { ...gateRun(tx, row.kind, by), ...(confirm ? { confirm } : {}) };
  let question: GateTest;
  try {
    mustBeAbout(row, seen);
    question = startQuestion(row, SCOPE, confirm);
  } catch (error) {
    throw await withConfirmation(error, gateTestOf(row, SCOPE), run);
  }
  const answer = await startGate(question, run);
  const move = startMove(row, question, answer, by, now);
  if ((await openTestIdOf(tx, row)) !== null) throw new ExperimentError('subject_busy');
  const proposal = await proposalForStart(tx, row, { by, confirm, forecast, run });
  try {
    await update(tx, row, { ...move, set: { ...move.set, forecast: forecast && { ...forecast } } });
  } catch (error) {
    // The index has the last word, for a transaction whose snapshot is older than the other start.
    if ((error as { code?: unknown } | null)?.code !== '23505') throw error;
    throw new ExperimentError('subject_busy');
  }
  await record(tx, row.id, move.event);
  if (proposal) await proposalStarted(tx, proposal, now);
}

/**
 * Begins a new stage. The shares the test has already are answered with their stage number. `rev` is
 * the one the caller saw: when it is given, another one is `changed_since`.
 */
export async function setPlatformShares(
  tx: SqlRunner,
  testId: string,
  shares: Stage['shares'],
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<{ stage: number }> {
  const row = await locked(tx, testId);
  const question = sharesQuestion(row, SCOPE, shares, rev);
  if (question.repeated !== null) return { stage: question.repeated };
  const answer = await stageGate(question.test, question.shares, by, gateRun(tx, row.kind, by));
  const move = sharesMove(row, question.shares, answer, by, now);
  await makeMove(tx, row, move);
  return { stage: move.stage };
}

/**
 * Ends an open test. `rev` as in `setPlatformShares`. A winner that is in use is taken back first, in
 * the same transaction; with the outcome `applied` it stays, and the kind is told that the test is
 * over (`finish`). When something else is in use by now that stays, and the test ends as `blockedStop`
 * says.
 */
export async function stopPlatformTest(
  tx: SqlRunner,
  testId: string,
  why: { outcome: Outcome; code: string },
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<void> {
  await endPlatformTest(tx, await lockedForEnd(tx, testId), why, by, now, rev);
}

/** `stopPlatformTest` for the row of `lockedForEnd`. For this folder only. */
export async function endPlatformTest(
  tx: SqlRunner,
  row: TestRow,
  why: { outcome: Outcome; code: string },
  by: By,
  now: Date,
  rev?: number,
): Promise<void> {
  const apply = await standingApply(tx, row.id);
  const end = endOfTest(row, apply, why, { by, now, rev });
  await makeMove(tx, row, await end(endOfUse(tx, now)));
}

/**
 * Makes the moves that `decide` answers for the locked row, one after the other, each with its event;
 * answers the test as it is then. For this folder only.
 */
export async function movePlatformTest(
  tx: SqlRunner,
  testId: string,
  decide: (row: TestRow) => readonly Move[],
): Promise<TestRow> {
  let row = await locked(tx, testId);
  for (const move of decide(row)) {
    row = await makeMove(tx, row, move);
  }
  return row;
}

/** One test, or null. */
export async function readPlatformTest(conn: SqlRunner, testId: string): Promise<TestRow | null> {
  return findPlatformTest(conn, testId);
}
