// The platform home of the tests (design part 43, 7.4): schema `platform`, in a transaction of
// `authDb('admin')` that the caller opened. What a move may do and writes is decided in
// `@erp/server/experiments` (moves.ts), for both homes; here is only the SQL. Every move locks the
// test's row, so a second one waits and decides on what the first one left; it writes the row with
// a compare-and-set on `rev`, one event, and for the AI and the watch one audit row (a staff
// procedure writes its own). Whatever throws after the first write must end the transaction.
import { platformApiIn, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Outcome, Stage, TestInput } from '@erp/experiments';
import {
  type By,
  type Confirm,
  columnsOf,
  createMove,
  ExperimentError,
  type GateRun,
  type GateTest,
  gateTestOf,
  isTestId,
  lockSubject,
  type Move,
  type MoveEvent,
  mustBeAbout,
  replaceMove,
  sharesMove,
  sharesQuestion,
  stageGate,
  startGate,
  startMove,
  startQuestion,
  stopMove,
  TEST_COLUMNS,
  type TestRow,
  testRowOf,
  withConfirmation,
} from '@erp/server/experiments';
import { staffAudit } from '../audit.ts';
import { AUTO_AUDIT } from '../credits/audit.ts';
import { policyIn, readerOn } from './policy.ts';

const SCOPE = 'platform';

/**
 * The procedure of the staff contract that makes the same move, for the audit row. The last three are
 * moves that only the engine makes.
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
};

async function find(conn: SqlRunner, testId: string, lock = ''): Promise<TestRow | null> {
  if (!isTestId(testId)) return null;
  const [row] = await conn.query(
    `select ${TEST_COLUMNS} from platform.experiments where id = $1::uuid ${lock}`,
    [testId],
  );
  return row ? testRowOf(row) : null;
}

/** The test with its row locked until the caller's transaction ends. */
async function locked(tx: SqlRunner, testId: string): Promise<TestRow> {
  const row = await find(tx, testId, 'for update');
  if (!row) throw new ExperimentError('not_found');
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

/** What a gate asks for a test of the platform, all of it over the transaction of the move. */
const gateRun = (tx: SqlRunner, kind: string, by: By): GateRun => ({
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
 * Whether another test of the subject is open. The caller holds `lockSubject`, so no other start of
 * the subject runs, and this statement sees what the one it waited for has committed.
 * The unique index `experiments_open_idx` holds the same, but its refusal is a failed statement, and
 * the driver never commits a transaction that had one, not even after `rollback to savepoint`.
 */
async function subjectBusy(tx: SqlRunner, { kind, subject }: TestRow): Promise<boolean> {
  const [open] = await tx.query(
    `select 1 from platform.experiments
      where kind = $1 and subject = $2 and state in ('running', 'waits', 'watching')`,
    [kind, subject],
  );
  return open !== undefined;
}

/** The event of a move, and the audit row of a move that no person made. */
async function record(tx: SqlRunner, testId: string, event: MoveEvent): Promise<void> {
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
  if (event.origin !== 'ai' && event.origin !== 'watch') return;
  const id = newId();
  await staffAudit(
    {
      id,
      staffId: AUTO_AUDIT.staffId,
      procedure: PROCEDURES[event.event],
      target: `experiment:${testId}`,
      input: null,
      requestId: id,
      detail: { ...event.detail, source: AUTO_AUDIT.source, origin: event.origin },
    },
    tx,
  );
}

/** Whether a version of this test was applied. There is no table of applies before track TAB3. */
async function hasApply(_tx: SqlRunner, _testId: string): Promise<boolean> {
  return false;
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
  const move = replaceMove(row, SCOPE, rev, input, by, new Date());
  await update(tx, row, move);
  await record(tx, row.id, move.event);
  return { rev: row.rev + 1 };
}

/**
 * Starts a draft. `confirm.rev` is the rev the caller saw and is needed for every start: without it
 * `invalid` (path `rev`), another one `changed_since`. A kind that confirms amounts answers
 * `limits_missing` until a staff member sends exactly the `codes` it named; that refusal and
 * `changed_since` hold `{ codes, rev, amounts }` in `detail`. The subject is locked before the row, so
 * that nothing of it is put into use or taken back while the gate looks at it. After a refusal the
 * caller's transaction can go on.
 */
export async function startPlatformTest(
  tx: SqlRunner,
  testId: string,
  by: By,
  confirm?: Confirm,
  now: Date = new Date(),
): Promise<void> {
  const seen = await find(tx, testId);
  if (!seen) throw new ExperimentError('not_found');
  await lockSubject(tx, seen);
  const row = await locked(tx, testId);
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
  if (await subjectBusy(tx, row)) throw new ExperimentError('subject_busy');
  try {
    await update(tx, row, move);
  } catch (error) {
    // The index has the last word, for a transaction whose snapshot is older than the other start.
    if ((error as { code?: unknown } | null)?.code !== '23505') throw error;
    throw new ExperimentError('subject_busy');
  }
  await record(tx, row.id, move.event);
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
  await update(tx, row, move);
  await record(tx, row.id, move.event);
  return { stage: move.stage };
}

/** Ends an open test. `rev` as in `setPlatformShares`. */
export async function stopPlatformTest(
  tx: SqlRunner,
  testId: string,
  why: { outcome: Outcome; code: string },
  by: By,
  now: Date = new Date(),
  rev?: number,
): Promise<void> {
  const row = await locked(tx, testId);
  const move = stopMove(row, why, await hasApply(tx, row.id), by, now, rev);
  await update(tx, row, move);
  await record(tx, row.id, move.event);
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
    await update(tx, row, move);
    await record(tx, row.id, move.event);
    row = { ...row, ...move.set };
  }
  return row;
}

/** One test, or null. */
export async function readPlatformTest(conn: SqlRunner, testId: string): Promise<TestRow | null> {
  return find(conn, testId);
}
