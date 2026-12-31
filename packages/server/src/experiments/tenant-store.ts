// The tenant home of the tests (design part 43, 7.3): the tests about a tenant's own things, in
// schema `tenant`. What a move may do and writes is decided in moves.ts, for both homes; here are
// the SQL and the change. A move is one `commitChange`: the test's row is locked and the move decided
// in `validate`; the row (compare-and-set on `rev`) and its event are written in `apply`, the audit
// row and the outbox entry beside them. A refusal is thrown inside the change, so nothing of it stays.
// What a move changes in the thing itself, a version put into use or taken back, is written there too,
// before the test's row. After the commit the index row is written (index-row.ts). The caller checks the feature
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
import type { Json, Outcome, Stage, TestInput } from '@erp/experiments';
import { endOfTest } from './apply-fns.ts';
import type { StoredForecast } from './baseline.ts';
import { type By, byOfActor, type SystemOrigin } from './by.ts';
import { ExperimentError } from './errors.ts';
import { type Confirm, type GateRun, stageGate, startGate } from './gates.ts';
import { putIndexRow } from './index-row.ts';
import type { Reader } from './kinds.ts';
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
} from './moves.ts';
import { policyOf, tenantOff } from './policy.ts';
import { columnsOf, isTestId, TEST_COLUMNS, type TestRow, testRowOf } from './row.ts';
import { startForecast } from './start-forecast.ts';
import { endOfUse, standingApply } from './tenant-applies.ts';
import { tenantBaselineOf } from './tenant-baseline.ts';

const SCOPE = 'tenant';

/** `experiments.<action>` is the action of the audit row and the topic of the outbox entry. */
type Action =
  | 'create'
  | 'replace'
  | 'start'
  | 'shares'
  | 'stop'
  | 'touch'
  | 'recheck'
  | 'waits'
  | 'declined'
  | 'applied'
  | 'returned'
  | 'ended'
  | 'dropped'
  | 'off'
  | 'on'
  | 'worse';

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

/** The test with its row locked until the change ends. For this folder only. */
export async function locked(tx: SqlRunner, tenantId: string, testId: string): Promise<TestRow> {
  const row = await findTenantTest(tx, tenantId, testId, 'for update');
  if (!row) throw new ExperimentError('not_found');
  return row;
}

/**
 * The test for a start, or for a move that ends it or changes what is in use: its subject is locked
 * before its row. For this folder only.
 */
export async function lockedForUse(
  tx: SqlRunner,
  tenantId: string,
  testId: string,
): Promise<TestRow> {
  const seen = await findTenantTest(tx, tenantId, testId);
  if (!seen) throw new ExperimentError('not_found');
  await lockSubject(tx, seen, tenantId);
  const row = await locked(tx, tenantId, testId);
  mustBeAbout(row, seen);
  return row;
}

/** The id of the open test of the subject, or null. The caller holds `lockSubject`. For this folder only. */
export async function openTestIdOf(
  tx: SqlRunner,
  tenantId: string,
  { kind, subject }: Pick<TestRow, 'kind' | 'subject'>,
): Promise<string | null> {
  const [open] = await tx.query<{ id: string }>(
    `select id::text as id from tenant.experiments
      where tenant_id = $1::uuid and kind = $2 and subject = $3
        and state in ('running', 'waits', 'watching')`,
    [tenantId, kind, subject],
  );
  return open?.id ?? null;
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

/** What a change wrote beside the row of its test, and what it does to that row. */
interface Written {
  /** In their order; none when no test moves. */
  moves: readonly Move[];
  /** An event that moves nothing: the row of the test stays as it is. */
  note?: MoveEvent;
  /** For the audit row and the outbox entry: ids and codes only. */
  about?: Readonly<Record<string, Json>>;
}

/** What `validate` found: the locked row, null without one, and what `apply` writes. */
interface Decided {
  before: TestRow | null;
  write(tx: TenantWriteTx): Written | Promise<Written>;
}

type Moves = Move | readonly [Move, ...Move[]];

/** Ends a change that has nothing to write, with what its caller hears. For this folder only. */
export class NothingToWrite<T> extends Error {
  constructor(readonly answer: T) {
    super('nothing is to be written');
  }
}

/** What the audit row names. */
export const testObject = (testId: string): Change<unknown>['object'] => ({
  kind: 'experiment',
  id: String(testId).toLowerCase(),
});

/** Makes the change: `commitChange`, or `ctx.commit` of a job, which refuses a run that was cut off. */
export type Commit = <T>(change: Change<T>) => Promise<T>;

/**
 * A `commit` that a caller hands in changes the tenant of `db`, or nothing: with the handle of another one the
 * rules would be asked of one tenant and the change made in the other. For this folder only.
 */
export function mustBeOf(db: TenantDb, tx: TenantWriteTx): void {
  if (tx.tenantId !== db.tenantId) {
    throw new TypeError('experiments: `commit` is not one of the tenant of `db`');
  }
}

/**
 * One change with its audit row and outbox entry, then the index row of a test that moved; answers the
 * test as it is now. `decide` runs in `validate`, in the transaction of the change: it takes the locks
 * and refuses. The audit row holds the detail of the last move, or of the note. `isIndexLater`: the
 * caller sees to the index row, so that nothing here waits for the platform. For this folder only.
 */
export async function commitMove(
  db: TenantDb,
  actor: Actor,
  action: Action,
  object: Change<unknown>['object'],
  decide: (tx: TenantWriteTx) => Promise<Decided>,
  commit: Commit = (change) => commitChange(db, change),
  { isIndexLater = false }: { isIndexLater?: boolean } = {},
): Promise<TestRow | null> {
  const name = `experiments.${action}`;
  let decided: Decided | undefined;
  const { after, isMoved } = await commit({
    actor,
    action: name,
    object,
    authorize: async () => mustBeAllowed(actor),
    validate: async (tx) => {
      mustBeOf(db, tx);
      decided = await decide(tx);
    },
    apply: async (tx) => {
      const { before, write } = decided as Decided;
      const { moves, note, about = {} } = await write(tx);
      let after = before;
      for (const move of moves) {
        after = after
          ? await update(tx, db.tenantId, after, move)
          : await insert(tx, db.tenantId, move);
        await addEvent(tx, db.tenantId, after.id, move.event);
      }
      if (note && after) await addEvent(tx, db.tenantId, after.id, note);
      const { detail } = moves.at(-1)?.event ?? note ?? {};
      return { after, isMoved: moves.length > 0, detail, about };
    },
    // Codes and numbers only, as the event holds them.
    audit: ({ after, detail, about }) => ({
      ...detail,
      ...(after ? { state: after.state } : {}),
      ...about,
    }),
    events: ({ after, about }) => [
      {
        topic: name,
        payload: {
          ...(after ? { testId: after.id, state: after.state, rev: after.rev } : {}),
          ...about,
        },
      },
    ],
  });
  if (after && isMoved && !isIndexLater) await putIndexRow(db, after, actor.requestId);
  return after;
}

const movesOf = (moves: Moves): readonly Move[] => ('set' in moves ? [moves] : moves);

/**
 * The moves of a stored test that change nothing that is in use: its row alone is locked, until the
 * change ends. For this folder only.
 */
export const moveStored = async (
  db: TenantDb,
  actor: Actor,
  action: Action,
  testId: string,
  decide: (row: TestRow, tx: TenantWriteTx) => Moves | Promise<Moves>,
  commit?: Commit,
): Promise<TestRow> => {
  const after = await commitMove(
    db,
    actor,
    action,
    testObject(testId),
    async (tx) => {
      const before = await locked(tx, db.tenantId, testId);
      const moves = movesOf(await decide(before, tx));
      return { before, write: () => ({ moves }) };
    },
    commit,
  );
  return after as TestRow;
};

/** How a kind of the tenant reads in a change: over its transaction. For this folder only. */
export const readerOver = (tx: TenantWriteTx): Extract<Reader, { scope: 'tenant' }> => {
  const { tenantId } = tx;
  return { scope: 'tenant', tenantId, db: { tenantId, read: (fn) => fn(tx) } };
};

/**
 * What a gate asks for a test of this tenant. A kind reads over the transaction of the change. The
 * list and the switches are rows of the platform, read now on a connection of its own.
 */
const gateRun = (tx: TenantWriteTx, tenantId: string, kind: string, by: By): GateRun => ({
  by,
  read: readerOver(tx),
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
export interface ActsAs {
  by?: SystemOrigin;
}
/** The same for a move that a job may make: `commit` is then how that job makes a change. */
export interface ActsInJob extends ActsAs {
  commit?: Commit | undefined;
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
    await commitMove(db, actor, 'create', testObject(testId), async () => ({
      before: null,
      write: () => ({ moves: [move] }),
    }));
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
 * The forecast of a start, read before its change: the change then waits for no other connection and
 * its time limit is not used up. The change starts a row of the same `rev`, so of the same goals and
 * shares. For a draft that cannot start nothing is read; why it cannot is said under the lock.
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
  try {
    startQuestion(draft, SCOPE, confirm);
  } catch (error) {
    if (error instanceof ExperimentError) return null;
    throw error;
  }
  return startForecast(draft, now, (goal) =>
    tenantBaselineOf(db, draft.kind, draft.subject, { now, goal }),
  );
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
  const forecast = await forecastAhead(db, actor, testId, confirm, now);
  await commitMove(db, actor, 'start', testObject(testId), async (tx) => {
    const row = await lockedForUse(tx, tenantId, testId);
    const question = startQuestion(row, SCOPE, confirm);
    const run = { ...gateRun(tx, tenantId, row.kind, by), ...(confirm ? { confirm } : {}) };
    const answer = await startGate(question, run);
    const move = startMove(row, question, answer, by, now);
    const set = { ...move.set, forecast: forecast && { ...forecast } };
    return { before: row, write: () => ({ moves: [{ ...move, set }] }) };
  });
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
  type Answer = { stage: number; rev: number };
  let stage = 0;
  try {
    const after = await moveStored(db, actor, 'shares', testId, async (row, tx) => {
      const question = sharesQuestion(row, SCOPE, shares, rev);
      if (question.repeated !== null) {
        throw new NothingToWrite<Answer>({ stage: question.repeated, rev: row.rev });
      }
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
    if (error instanceof NothingToWrite) return error.answer as Answer;
    throw error;
  }
}

/** The end of the row of `lockedForUse`, an apply that stands with it. For this folder only. */
export async function endOf(
  tx: TenantWriteTx,
  row: TestRow,
  why: { outcome: Outcome; code: string },
  at: { by: By; now: Date; rev: number | undefined },
): Promise<Decided> {
  const apply = await standingApply(tx, row.id);
  const end = endOfTest(row, apply, why, at);
  return {
    before: row,
    async write(tx) {
      const move = await end(endOfUse(tx, at.now));
      const { undone } = move.event.detail;
      const about = {
        ...(apply === null ? {} : { applyId: apply.id }),
        ...(undone === undefined ? {} : { undone }),
      };
      return { moves: [move], about };
    },
  };
}

/**
 * Ends an open test. `opts.rev` as in `setTenantShares`. A winner that is in use is taken back first, in
 * the same change; with the outcome `applied` it stays, and the kind is told that the test is over
 * (`finish`). When something else is in use by now that stays, and the test ends as `stopped`, code
 * `undo_blocked`; for a kind the outcome it asked for stays.
 */
export async function stopTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  why: { outcome: Outcome; code: string },
  opts: ActsInJob & { now?: Date; rev?: number } = {},
): Promise<void> {
  const { now = new Date(), rev } = opts;
  const by = byOfActor(actor, opts.by);
  const action = why.outcome === 'applied' ? 'ended' : 'stop';
  await commitMove(
    db,
    actor,
    action,
    testObject(testId),
    async (tx) => endOf(tx, await lockedForUse(tx, db.tenantId, testId), why, { by, now, rev }),
    opts.commit,
  );
}

/** One test, or null. */
export function readTenantTest(db: TenantDb, testId: string): Promise<TestRow | null> {
  return db.read((tx) => findTenantTest(tx, db.tenantId, testId));
}
