// The tenant home of the tests (design part 43, 7.3): the tests about a tenant's own things, in
// schema `tenant`. What a move may do and writes is decided in moves.ts, for both homes; here are
// the SQL and the change. A move is one `commitChange`: the test's row is locked and the move decided
// in `validate`; the row (compare-and-set on `rev`) and its event are written in `apply`, the audit
// row and the outbox entry beside them. A refusal is thrown inside the change, so nothing of it stays.
// After the commit the index row is written (index-row.ts). The caller checks the feature
// `experiments.core`: a tenant that lost it must still have its tests stopped.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type Row,
  type SqlRunner,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { Outcome, Stage, TestInput } from '@erp/experiments';
import type { StoredForecast } from './baseline.ts';
import { byOfActor } from './by.ts';
import { ExperimentError } from './errors.ts';
import { stageGate, startGate } from './gates.ts';
import { putIndexRow } from './index-row.ts';
import {
  type Confirm,
  createMove,
  type Move,
  type MoveEvent,
  replaceMove,
  sharesMove,
  sharesQuestion,
  startMove,
  startQuestion,
  stopMove,
} from './moves.ts';
import { columnsOf, isTestId, TEST_COLUMNS, type TestRow, testRowOf } from './row.ts';
import { startForecast } from './start-forecast.ts';
import { tenantBaselineOf } from './tenant-baseline.ts';

const SCOPE = 'tenant';

type Action = 'create' | 'replace' | 'start' | 'shares' | 'stop';

/** Who may change a tenant's tests and proposals: staff and the system (a job), no person of the tenant. */
export function mustBeAllowed(actor: Actor): void {
  if (actor.userId !== null && actor.staffId === null) throw new ForbiddenError();
}

const isTaken = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === '23505';

/** One test, or null; `lock` is `for update` or `for share`, held until the transaction ends. */
export async function findTenantTest(
  conn: SqlRunner,
  tenantId: string,
  testId: string,
  lock = '',
): Promise<TestRow | null> {
  if (!isTestId(testId)) return null;
  const [row] = await conn.query(
    `select ${TEST_COLUMNS} from tenant.experiments
      where tenant_id = $1::uuid and id = $2::uuid ${lock}`,
    [tenantId, testId],
  );
  return row ? testRowOf(row) : null;
}

async function insert(tx: SqlRunner, tenantId: string, move: Move): Promise<TestRow> {
  const { names, marks, params } = columnsOf(move.set, 1);
  const [made] = await tx.query(
    `insert into tenant.experiments (tenant_id, ${names.join(', ')})
     values ($1::uuid, ${marks.join(', ')})
     returning ${TEST_COLUMNS}`,
    [tenantId, ...params],
  );
  return testRowOf(made as Row);
}

/** Writes the new values of the row the move was decided on; `changed_since` when it moved on. */
async function update(tx: SqlRunner, tenantId: string, row: TestRow, move: Move): Promise<TestRow> {
  const { names, marks, params } = columnsOf(move.set, 3);
  try {
    const [saved] = await tx.query(
      `update tenant.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
        where tenant_id = $1::uuid and id = $2::uuid and rev = $3::int
        returning ${TEST_COLUMNS}`,
      [tenantId, row.id, row.rev, ...params],
    );
    if (!saved) throw new ExperimentError('changed_since');
    return testRowOf(saved);
  } catch (error) {
    // No move writes a key or an id, so this is the index of the open tests (`experiments_open_idx`).
    if (isTaken(error)) throw new ExperimentError('subject_busy');
    throw error;
  }
}

async function addEvent(
  tx: SqlRunner,
  tenantId: string,
  testId: string,
  event: MoveEvent,
): Promise<void> {
  await tx.query(
    `insert into tenant.experiment_events
       (tenant_id, id, test_id, event, detail, origin, staff_id, at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::text::jsonb, $6, $7::uuid, $8::timestamptz)`,
    [
      tenantId,
      newId(),
      testId,
      event.event,
      JSON.stringify(event.detail),
      event.origin,
      event.staffId,
      event.at,
    ],
  );
}

/** What a move is about: the stored row it changes, null for a new test. */
interface Decided {
  before: TestRow | null;
  move: Move;
}

/**
 * One move as one change, then its index row; answers the test as it is now. `decide` runs in
 * `validate`, in the transaction of the change.
 */
async function commitMove(
  db: TenantDb,
  actor: Actor,
  action: Action,
  testId: string,
  decide: (tx: SqlRunner) => Promise<Decided>,
): Promise<TestRow> {
  const name = `experiments.${action}`;
  let decided: Decided | undefined;
  const { after } = await commitChange(db, {
    actor,
    action: name,
    object: { kind: 'experiment', id: String(testId).toLowerCase() },
    authorize: async () => mustBeAllowed(actor),
    validate: async (tx) => {
      decided = await decide(tx);
    },
    apply: async (tx) => {
      const { before, move } = decided as Decided;
      const after = before
        ? await update(tx, db.tenantId, before, move)
        : await insert(tx, db.tenantId, move);
      await addEvent(tx, db.tenantId, after.id, move.event);
      return { after, detail: move.event.detail };
    },
    // Codes and numbers only, as the event holds them.
    audit: ({ after, detail }) => ({ ...detail, state: after.state }),
    events: ({ after: { id, state, rev } }) => [
      { topic: name, payload: { testId: id, state, rev } },
    ],
  });
  await putIndexRow(db, after, actor.requestId);
  return after;
}

/** A move of a stored test: its row stays locked until the change ends. */
const moveStored = (
  db: TenantDb,
  actor: Actor,
  action: Action,
  testId: string,
  decide: (row: TestRow, tx: SqlRunner) => Move | Promise<Move>,
): Promise<TestRow> =>
  commitMove(db, actor, action, testId, async (tx) => {
    const before = await findTenantTest(tx, db.tenantId, testId, 'for update');
    if (!before) throw new ExperimentError('not_found');
    return { before, move: await decide(before, tx) };
  });

async function testOfKey(db: TenantDb, key: string): Promise<{ testId: string } | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ id: string }>(
      'select id from tenant.experiments where tenant_id = $1::uuid and key = $2',
      [db.tenantId, key],
    ),
  );
  return row ? { testId: row.id } : null;
}

/** Writes a draft down. A `key` that exists answers the test it already names, unchanged. */
export async function createTenantTest(
  db: TenantDb,
  actor: Actor,
  input: TestInput,
): Promise<{ testId: string }> {
  // Also before the look at the key, which is outside the change.
  mustBeAllowed(actor);
  const testId = newId();
  const move = createMove(SCOPE, testId, input, byOfActor(actor), new Date());
  const key = move.set.key ?? null;
  const first = key === null ? null : await testOfKey(db, key);
  if (first) return first;
  try {
    await commitMove(db, actor, 'create', testId, async () => ({ before: null, move }));
  } catch (error) {
    if (key === null || !isTaken(error)) throw error;
    // Another call wrote the key in the meantime, and this change is rolled back.
    const winner = await testOfKey(db, key);
    if (!winner) throw error;
    return winner;
  }
  return { testId };
}

/** Writes a draft anew as a whole; only its `key` and its origin stay. */
export async function replaceTenantDraft(
  db: TenantDb,
  actor: Actor,
  testId: string,
  rev: number,
  input: TestInput,
): Promise<{ rev: number }> {
  const after = await moveStored(db, actor, 'replace', testId, (row) =>
    replaceMove(row, SCOPE, rev, input, byOfActor(actor), new Date()),
  );
  return { rev: after.rev };
}

/**
 * The forecast of a start, read before its change: the change then waits for no other connection and
 * its time limit is not used up. The change starts a row of the same `rev`, so of the same goals and
 * shares. What `startQuestion` refuses is refused here already, before anything is read for it.
 */
async function forecastAhead(
  db: TenantDb,
  actor: Actor,
  testId: string,
  confirm: Confirm | undefined,
  now: Date,
): Promise<StoredForecast | null> {
  mustBeAllowed(actor);
  const draft = await readTenantTest(db, testId);
  if (!draft) return null;
  startQuestion(draft, SCOPE, confirm);
  return startForecast(draft, now, (goal) =>
    tenantBaselineOf(db, draft.kind, draft.subject, { now, goal }),
  );
}

/**
 * Starts a draft. `opts.rev` is the rev the caller saw and is needed for every start: without it
 * `invalid` (path `rev`), another one `changed_since`.
 */
export async function startTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  opts: { rev?: number; now?: Date } = {},
): Promise<void> {
  const { rev, now = new Date() } = opts;
  const by = byOfActor(actor);
  const confirm: Confirm | undefined = rev === undefined ? undefined : { codes: [], rev };
  const forecast = await forecastAhead(db, actor, testId, confirm, now);
  await moveStored(db, actor, 'start', testId, async (row, tx) => {
    const question = startQuestion(row, SCOPE, confirm);
    const answer = await startGate(question, { tx, by, ...(confirm ? { confirm } : {}) });
    const move = startMove(row, question, answer, by, now);
    return { ...move, set: { ...move.set, forecast: forecast && { ...forecast } } };
  });
}

/** Ends the change of shares a test has already: nothing is written, so there is no change. */
class SharesRepeated extends Error {
  constructor(
    readonly stage: number,
    readonly rev: number,
  ) {
    super('the test has these shares');
  }
}

/**
 * Begins a new stage. The shares the test has already are answered with their stage number. The
 * answered `rev` is the one the test had when this call was done. `opts.rev` is the rev the caller
 * saw: when it is given, another one is `changed_since`.
 */
export async function setTenantShares(
  db: TenantDb,
  actor: Actor,
  testId: string,
  shares: Stage['shares'],
  opts: { now?: Date; rev?: number } = {},
): Promise<{ stage: number; rev: number }> {
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor);
  let stage = 0;
  try {
    const after = await moveStored(db, actor, 'shares', testId, async (row, tx) => {
      const question = sharesQuestion(row, SCOPE, shares, rev);
      if (question.repeated !== null) throw new SharesRepeated(question.repeated, row.rev);
      const answer = await stageGate(question.test, question.shares, by, { tx });
      const move = sharesMove(row, question.shares, answer, by, now);
      stage = move.stage;
      return move;
    });
    return { stage, rev: after.rev };
  } catch (error) {
    if (error instanceof SharesRepeated) return { stage: error.stage, rev: error.rev };
    throw error;
  }
}

/** Ends an open test. `opts.rev` as in `setTenantShares`. */
export async function stopTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  why: { outcome: Outcome; code: string },
  opts: { now?: Date; rev?: number } = {},
): Promise<void> {
  const { now = new Date(), rev } = opts;
  await moveStored(db, actor, 'stop', testId, (row) =>
    // There is no table of applies before track TAB3, so no version of a test was applied.
    stopMove(row, why, false, byOfActor(actor), now, rev),
  );
}

/** One test, or null. */
export function readTenantTest(db: TenantDb, testId: string): Promise<TestRow | null> {
  return db.read((tx) => findTenantTest(tx, db.tenantId, testId));
}
