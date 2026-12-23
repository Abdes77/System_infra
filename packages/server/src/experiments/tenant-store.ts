// The tenant home of the tests (design part 43, 7.3): the tests about a tenant's own things, in
// schema `tenant`. What a move may do and writes is decided in moves.ts, for both homes; here are
// the SQL and the change. A move is one `commitChange`: the test's row is locked and the move decided
// in `validate`; the row (compare-and-set on `rev`) and its event are written in `apply`, the audit
// row and the outbox entry beside them. A refusal is thrown inside the change, so nothing of it stays.
// After the commit the index row is written (index-row.ts). The caller checks the feature
// `experiments.core`: a tenant that lost it must still have its tests stopped.
import {
  type Actor,
  type Change,
  commitChange,
  ForbiddenError,
  type Row,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { Outcome, Stage, TestInput } from '@erp/experiments';
import { type By, byOfActor, type SystemOrigin } from './by.ts';
import { ExperimentError } from './errors.ts';
import { type Confirm, type GateRun, stageGate, startGate } from './gates.ts';
import { putIndexRow } from './index-row.ts';
import { lockStartsOfAi, lockSubject, mustBeAbout } from './locks.ts';
import {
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
import { policyOf, tenantOff } from './policy.ts';
import { columnsOf, isTestId, TEST_COLUMNS, type TestRow, testRowOf } from './row.ts';

const SCOPE = 'tenant';

type Action = 'create' | 'replace' | 'start' | 'shares' | 'stop' | 'touch' | 'recheck';

/** Who may move a tenant's test: staff and the system (a job), no person of the tenant. */
function mustBeAllowed(actor: Actor): void {
  if (actor.userId !== null && actor.staffId === null) throw new ForbiddenError();
}

const isTaken = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === '23505';

async function find(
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

/** The test with its row locked until the change ends. */
async function locked(tx: SqlRunner, tenantId: string, testId: string): Promise<TestRow> {
  const row = await find(tx, tenantId, testId, 'for update');
  if (!row) throw new ExperimentError('not_found');
  return row;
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

/** What a change is about: the stored row it moves, null for a new test, and the moves in order. */
interface Decided {
  before: TestRow | null;
  moves: readonly [Move, ...Move[]];
}

type Moves = Move | Decided['moves'];

/** Makes the change: `commitChange`, or `ctx.commit` of a job, which refuses a run that was cut off. */
type Commit = <T>(change: Change<T>) => Promise<T>;

/**
 * One move, or several of one test, as one change, then the index row; answers the test as it is
 * now. `decide` runs in `validate`, in the transaction of the change. The audit row holds the detail
 * of the last move.
 */
async function commitMove(
  db: TenantDb,
  actor: Actor,
  action: Action,
  testId: string,
  decide: (tx: TenantWriteTx) => Promise<Decided>,
  commit: Commit = (change) => commitChange(db, change),
): Promise<TestRow> {
  const name = `experiments.${action}`;
  let decided: Decided | undefined;
  const { after } = await commit({
    actor,
    action: name,
    object: { kind: 'experiment', id: String(testId).toLowerCase() },
    authorize: async () => mustBeAllowed(actor),
    validate: async (tx) => {
      decided = await decide(tx);
    },
    apply: async (tx) => {
      const { before, moves } = decided as Decided;
      const make = async (row: TestRow | null, move: Move): Promise<TestRow> => {
        const made = row
          ? await update(tx, db.tenantId, row, move)
          : await insert(tx, db.tenantId, move);
        await addEvent(tx, db.tenantId, made.id, move.event);
        return made;
      };
      const [first, ...others] = moves;
      let after = await make(before, first);
      for (const move of others) after = await make(after, move);
      return { after, detail: (moves.at(-1) as Move).event.detail };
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

/** The moves of a stored test: its row stays locked until the change ends. For this folder only. */
export const moveStored = (
  db: TenantDb,
  actor: Actor,
  action: Action,
  testId: string,
  decide: (row: TestRow, tx: TenantWriteTx) => Moves | Promise<Moves>,
  commit?: Commit,
): Promise<TestRow> =>
  commitMove(
    db,
    actor,
    action,
    testId,
    async (tx) => {
      const before = await locked(tx, db.tenantId, testId);
      const decided = await decide(before, tx);
      return { before, moves: 'set' in decided ? [decided] : decided };
    },
    commit,
  );

/**
 * What a gate asks for a test of this tenant. A kind reads over the transaction of the change. The
 * list and the switches are rows of the platform, read now on a connection of its own.
 */
const gateRun = (tx: TenantWriteTx, tenantId: string, kind: string, by: By): GateRun => ({
  by,
  read: { scope: 'tenant', tenantId, db: { tenantId, read: (fn) => fn(tx) } },
  off: async () => (await tenantOff(kind, tenantId, { fresh: true })).off,
  policy: async (lock) => {
    if (lock === 'update') await lockStartsOfAi(tx, tenantId, kind);
    return policyOf(kind, { fresh: true });
  },
  openTestsOfAi: async () => {
    const [row] = await tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.experiments
        where tenant_id = $1::uuid and kind = $2 and origin = 'ai'
          and state in ('running', 'waits', 'watching')`,
      [tenantId, kind],
    );
    return (row as { n: number }).n;
  },
});

/** `by`: what a process of the system moves the test as; staff are staff whatever it says. */
interface ActsAs {
  by?: SystemOrigin;
}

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
  opts: ActsAs = {},
): Promise<{ testId: string }> {
  // Also before the look at the key, which is outside the change.
  mustBeAllowed(actor);
  const testId = newId();
  const move = createMove(SCOPE, testId, input, byOfActor(actor, opts.by), new Date());
  const key = move.set.key ?? null;
  const first = key === null ? null : await testOfKey(db, key);
  if (first) return first;
  try {
    await commitMove(db, actor, 'create', testId, async () => ({ before: null, moves: [move] }));
  } catch (error) {
    if (key === null || !isTaken(error)) throw error;
    // Another call wrote the key in the meantime, and this change is rolled back.
    const winner = await testOfKey(db, key);
    if (!winner) throw error;
    return winner;
  }
  return { testId };
}

/** Writes a draft anew as a whole; its `key` stays, and its origin unless the AI writes it. */
export async function replaceTenantDraft(
  db: TenantDb,
  actor: Actor,
  testId: string,
  rev: number,
  input: TestInput,
  opts: ActsAs = {},
): Promise<{ rev: number }> {
  const after = await moveStored(db, actor, 'replace', testId, (row) =>
    replaceMove(row, SCOPE, rev, input, byOfActor(actor, opts.by), new Date()),
  );
  return { rev: after.rev };
}

/**
 * Starts a draft. `opts.rev` is the rev the caller saw and is needed for every start: without it
 * `invalid` (path `rev`), another one `changed_since`. The subject is locked before the row, so that
 * nothing of it is put into use or taken back while the gate looks at it.
 */
export async function startTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  opts: ActsAs & { rev?: number; now?: Date } = {},
): Promise<void> {
  const { rev, now = new Date() } = opts;
  const { tenantId } = db;
  const by = byOfActor(actor, opts.by);
  // No kind of a tenant confirms amounts.
  const confirm: Confirm | undefined = rev === undefined ? undefined : { codes: [], rev };
  await commitMove(db, actor, 'start', testId, async (tx) => {
    const seen = await find(tx, tenantId, testId);
    if (!seen) throw new ExperimentError('not_found');
    await lockSubject(tx, seen, tenantId);
    const row = await locked(tx, tenantId, testId);
    mustBeAbout(row, seen);
    const question = startQuestion(row, SCOPE, confirm);
    const run = { ...gateRun(tx, tenantId, row.kind, by), ...(confirm ? { confirm } : {}) };
    const answer = await startGate(question, run);
    return { before: row, moves: [startMove(row, question, answer, by, now)] };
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
  opts: ActsAs & { now?: Date; rev?: number } = {},
): Promise<{ stage: number; rev: number }> {
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor, opts.by);
  let stage = 0;
  try {
    const after = await moveStored(db, actor, 'shares', testId, async (row, tx) => {
      const question = sharesQuestion(row, SCOPE, shares, rev);
      if (question.repeated !== null) throw new SharesRepeated(question.repeated, row.rev);
      const answer = await stageGate(
        question.test,
        question.shares,
        by,
        gateRun(tx, db.tenantId, row.kind, by),
      );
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
  opts: ActsAs & { now?: Date; rev?: number } = {},
): Promise<void> {
  const { now = new Date(), rev } = opts;
  await moveStored(db, actor, 'stop', testId, (row) =>
    // There is no table of applies before track TAB3, so no version of a test was applied.
    stopMove(row, why, false, byOfActor(actor, opts.by), now, rev),
  );
}

/** One test, or null. */
export function readTenantTest(db: TenantDb, testId: string): Promise<TestRow | null> {
  return db.read((tx) => find(tx, db.tenantId, testId));
}
