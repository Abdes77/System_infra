// The stored turns of the assistant (`tenant.assistant_turns`, migration 4610; docs/design/part-46.md
// D10, Q46.22, Q46.23; track TAS1): every read and write of the table. No model here.
//
// LOCK ORDER of all code of this track: conversation, turn, proposal. The lock on tenant and user
// that a lease is given under (`lockUser`) comes before a turn and is never taken after one.
//
// A turn is worked on by one call at a time, the one whose lease the row names. Every write first
// locks the row (`lockTurn`) and needs `state = 'working'` and its own lease; otherwise it throws
// `TurnLostError` and the caller's transaction rolls back, so a call that was cancelled or that
// outlived its lease leaves no trace. A lease past its time that nobody took is still its holder's.
// The one exception is the end of a turn that no call holds (`lockLeft`). `cancelTurn` asks for no
// lease. The clock is always the database's.
//
// While the lock on tenant and user is held nothing waits for a turn: one slow write would make every
// `send` of that user wait (`takeLease`).
//
// What a decision needs from another table (`owesEnd`, the count of leases) is asked in a statement
// of its own after the lock: the statement that waited for the lock still sees what was committed
// before it began to wait.
//
// Audit rows and events hold ids, state, code and numbers, never a text, an input or a part. Every
// statement goes through `send`, so no error of the database leaves this file with a value in it.
import {
  type Actor,
  commitChange,
  type Json,
  type OutboxEvent,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  writeAuditEntry,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { groundsWithHistory } from '../../ai/conversations.ts';
import type { Grounds } from '../../ai/grounds.ts';
import type { StoredPart } from '../../ai/parts.ts';
import { storableJson } from '../../storable-text.ts';
import { type Counters, STEP_MS } from './budget.ts';

/** How long a call holds a turn: longer than any hosted function runs. */
export const LEASE_SECONDS = 40;
/** How long a turn is kept. */
export const TURN_DAYS = 1;
/** The most bytes of `calls`, and of `parts`, as the checks of migration 4610 measure them. */
export const CALLS_MAX_BYTES = 262_144;
/** The most calls that ask the model for one turn: `send` and 6 times going on. */
export const MODEL_CALLS = 7;
/** The most turns of one user that calls work on at the same time (`lockUser` says what counts). */
export const TURNS_AT_ONCE = 3;

export type TurnState = 'working' | 'done' | 'stopped' | 'cancelled' | 'failed';

/** What a tool was asked, and what came of it. */
export interface TurnCall {
  /** Its place in the turn, from 1. */
  n: number;
  name: string;
  input: unknown;
  /**
   * `read`, `shown`, `asked` or `yes` (the last two: TAS1S06c), else the id of a proposal or an
   * error code; never a result.
   */
  outcome: 'read' | 'shown' | 'asked' | 'yes' | (string & {});
}
export type NewCall = Omit<TurnCall, 'n'>;

/** A part of the answer so far. Never a text: that goes straight into the message. */
export type TurnPart = Exclude<StoredPart, { kind: 'text' }>;

/** A stretch of the text that the user typed or spoke. */
export interface TypedRange {
  from: number;
  to: number;
}
/** Where the user was when they asked: ids only. */
export interface TurnPlace {
  pageId?: string;
  typeId?: string;
  recordId?: string;
}

export interface TurnRow extends Counters {
  id: string;
  userId: string;
  /** Null in a new conversation, until the turn ends. */
  conversationId: string | null;
  state: TurnState;
  code: string | null;
  text: string;
  files: string[];
  typed: TypedRange[] | null;
  place: TurnPlace | null;
  calls: TurnCall[];
  parts: TurnPart[];
  permit: unknown;
  yesProposalId: string | null;
  yesStatementHash: string | null;
  grounds: Grounds;
  groundsOverflow: boolean;
  saves: number;
  /** The calls that have held the lease, the present one included. */
  attempts: number;
  /** The steps cut off by time since the last finished one. */
  cutSteps: number;
  accessDigest: string;
  leaseId: string | null;
  leaseUntil: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  /** What is left of the lease by the database's clock; 0 when no live lease is on the turn. */
  leaseLeftMs: number;
  /** The turn is past its day by the database's clock. */
  pastExpiry: boolean;
}

/** The right of one call to work on a turn. */
export interface Lease {
  turnId: string;
  userId: string;
  leaseId: string;
}

/** A turn that no call holds: cancelled and not ended yet, left alone, or never given a lease. */
export interface LeftTurn {
  turnId: string;
  userId: string;
  leaseId: null;
  /**
   * For a turn found by `leftTurns`: its `olderThanMs`. `lockLeft` then looks at the age of a working
   * turn again, because a call may have used it since. Left out by a caller that ends its own turn.
   */
  freeForMs?: number;
}

/** The caller may not write the turn (any more); nothing of its transaction is kept. */
export class TurnLostError extends Error {
  constructor(readonly why: 'lease' | 'cancelled' | 'ended') {
    super(`the assistant's turn is lost to this call: ${why}`);
    this.name = 'TurnLostError';
  }
}

/** `calls` or `parts` of the turn cannot take what is to be added; nothing was written. */
export class TurnFullError extends Error {
  readonly code = 'calls_full';
  constructor() {
    super("the assistant's turn has no room for this entry");
    this.name = 'TurnFullError';
  }
}

const DATA_REFUSED = /^2[23][0-9A-Z]{3}$/;
const CONSTRAINT = /^[a-z0-9_]{1,63}$/;

/**
 * The database refused the data of a statement on a turn (SQLSTATE class 22 or 23). Its own error is
 * not passed on: its text may quote a value or the row, which are what the user typed and what a
 * tool was asked.
 */
export class TurnNotStoredError extends Error {
  /** The constraint that refused the row; null when none did. */
  readonly constraint: string | null;
  constructor(
    /** The SQLSTATE of the database's error. */
    readonly code: string,
    constraint: unknown,
  ) {
    const name = typeof constraint === 'string' && CONSTRAINT.test(constraint) ? constraint : null;
    super(`the assistant's turn was not stored (${name ? `${code}, ${name}` : code})`);
    this.name = 'TurnNotStoredError';
    this.constraint = name;
  }
}

type Runner = SqlRunner & Pick<TenantReadTx, 'tenantId'>;
/** The actor of a change that a user makes to their own turn. */
export type TurnActor = Actor & { userId: string };

/**
 * Every statement of this file. A refusal of the data becomes `TurnNotStoredError`. Any other failure
 * (a lost connection, a deadlock, a time limit) stays the error it is, so that a caller can tell
 * busy from broken, but without the parameters that the driver puts on it.
 */
async function send<R extends Record<string, unknown>>(
  tx: Runner,
  sql: string,
  params: readonly unknown[],
): Promise<R[]> {
  try {
    return await tx.query<R>(sql, params);
  } catch (failure) {
    if (typeof failure !== 'object' || failure === null) throw failure;
    const { code, constraint_name } = failure as Record<string, unknown>;
    if (typeof code === 'string' && DATA_REFUSED.test(code)) {
      throw new TurnNotStoredError(code, constraint_name);
    }
    for (const key of ['parameters', 'args']) Reflect.deleteProperty(failure, key);
    throw failure;
  }
}

/** The JSON text of a value as `jsonb` can hold it, whatever a model wrote into it. */
const jsonText = (value: unknown): string => storableJson(JSON.stringify(value) ?? 'null');
/** The same of a column that may be null. */
const jsonOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : jsonText(value);

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

// ---------- the row ----------

interface RawTurn extends Record<string, unknown> {
  id: string;
  user_id: string;
  conversation_id: string | null;
  state: TurnState;
  code: string | null;
  text: string;
  files: unknown;
  typed: unknown;
  place: unknown;
  calls: unknown;
  parts: unknown;
  permit: unknown;
  yes_proposal_id: string | null;
  yes_statement_hash: string | null;
  grounds: unknown;
  grounds_overflow: boolean;
  steps: number;
  tool_calls: number;
  saves: number;
  tokens: number;
  cost_micro_usd: string | number;
  attempts: number;
  cut_steps: number;
  access_digest: string;
  lease_id: string | null;
  lease_until: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
  lease_left_ms: number;
  past_expiry: boolean;
}

const at = (column: string) =>
  `to_char(t.${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${column}`;

/** The columns of a turn (alias `t`), for `select` and `returning`. */
const COLUMNS = `t.id::text as id, t.user_id::text as user_id,
  t.conversation_id::text as conversation_id, t.state, t.code, t.text, to_jsonb(t.files) as files,
  t.typed, t.place, t.calls, t.parts, t.permit, t.yes_proposal_id::text as yes_proposal_id,
  t.yes_statement_hash, t.grounds, t.grounds_overflow, t.steps, t.tool_calls, t.saves, t.tokens,
  t.cost_micro_usd, t.attempts, t.cut_steps, t.access_digest, t.lease_id::text as lease_id,
  ${at('lease_until')}, ${at('created_at')}, ${at('updated_at')}, ${at('expires_at')},
  ceil(greatest(0, coalesce(extract(epoch from t.lease_until - now()) * 1000, 0)))::float8
    as lease_left_ms,
  t.expires_at <= now() as past_expiry`;

const rowOf = (r: RawTurn): TurnRow => ({
  id: r.id,
  userId: r.user_id,
  conversationId: r.conversation_id,
  state: r.state,
  code: r.code,
  text: r.text,
  files: json(r.files),
  typed: json(r.typed),
  place: json(r.place),
  calls: json(r.calls),
  parts: json(r.parts),
  permit: json(r.permit),
  yesProposalId: r.yes_proposal_id,
  yesStatementHash: r.yes_statement_hash,
  grounds: json(r.grounds),
  groundsOverflow: r.grounds_overflow,
  steps: r.steps,
  toolCalls: r.tool_calls,
  saves: r.saves,
  tokens: r.tokens,
  costMicroUsd: Number(r.cost_micro_usd),
  attempts: r.attempts,
  cutSteps: r.cut_steps,
  accessDigest: r.access_digest,
  leaseId: r.lease_id,
  leaseUntil: r.lease_until,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  expiresAt: r.expires_at,
  leaseLeftMs: Number(r.lease_left_ms),
  pastExpiry: r.past_expiry,
});

/**
 * The turn of this user, locked to the end of the transaction with a `lock`; null without one. With
 * `skip locked` also null when another transaction holds the row.
 */
async function findTurn(
  tx: Runner,
  userId: string,
  turnId: string,
  lock?: 'for update' | 'for update skip locked',
): Promise<TurnRow | null> {
  const [raw] = await send<RawTurn>(
    tx,
    `select ${COLUMNS} from tenant.assistant_turns t
      where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid
      ${lock ?? ''}`,
    [tx.tenantId, turnId, userId],
  );
  return raw ? rowOf(raw) : null;
}

/**
 * Several looks in one read transaction, in the order they are asked. Each statement sees what was
 * committed before it, as it would in a transaction of its own; only the way in and out is saved. `db`
 * reads and never writes. It is not for the record store, which opens its own transaction beside this.
 */
export const readTogether = <T>(db: TenantDb, look: (db: TenantDb) => Promise<T>): Promise<T> =>
  db.read((tx) => look({ ...db, read: (fn) => fn(tx) }));

/** The user's own turn; null for an unknown id, another user's and another tenant's alike. */
export function readTurn(db: TenantDb, userId: string, turnId: string): Promise<TurnRow | null> {
  return db.read((tx) => findTurn(tx, userId, turnId));
}

// ---------- what a turn owes ----------

/** The states of a proposal that the user has to be told of; the others say themselves that nothing came. */
const TOLD_OF = ['proposed', 'running', 'unknown', 'confirmed'];

/** `owesEnd` of rows that were read. */
export const isOwed = (row: { conversationId: string | null; state: string }): boolean =>
  row.conversationId === null && TOLD_OF.includes(row.state);

/**
 * The condition that a turn (the alias `turn` of `tenant.assistant_turns`) still owes its end: a
 * change it proposed or made stands in no conversation yet, so the user was not told of it. Nothing
 * of such a turn is deleted. Under a lock on the turn ask it in a statement of its own (see the
 * head of this file).
 */
export const owesEnd = (turn: string): string => `exists (
  select from tenant.ai_proposals p
   where p.tenant_id = ${turn}.tenant_id and p.turn_id = ${turn}.id and p.conversation_id is null
     and p.state in (${TOLD_OF.map((state) => `'${state}'`).join(', ')}))`;

/**
 * The condition that a cancelled turn is not ended yet: it owes its end, or it did (a proposal was
 * dismissed meanwhile) and still holds something of `EMPTIED`, which its end only takes out (S26).
 */
const notEnded = (turn: string): string => `(${owesEnd(turn)} or ${turn}.text <> ''
  or ${turn}.calls <> '[]' or ${turn}.parts <> '[]' or ${turn}.permit is not null
  or ${turn}.typed is not null or ${turn}.place is not null)`;

/** The condition that a working turn has been free, or its lease over, for `ms` (a parameter). */
const freeFor = (turn: string, ms: string): string =>
  `coalesce(${turn}.lease_until, ${turn}.updated_at)
     <= now() - make_interval(secs => ${ms}::float8 / 1000)`;

/** Whether a condition (on the alias `t`, its parameters from `$3` on) is true of the turn now. */
async function isTrue(
  tx: Runner,
  turnId: string,
  condition: string,
  params: readonly unknown[] = [],
): Promise<boolean> {
  const [row] = await send<{ found: boolean }>(
    tx,
    `select ${condition} as found from tenant.assistant_turns t
      where t.tenant_id = $1::uuid and t.id = $2::uuid`,
    [tx.tenantId, turnId, ...params],
  );
  return row?.found === true;
}

/** `owesEnd` of the turn as this transaction sees it. */
export const stillOwes = (tx: Runner, turnId: string): Promise<boolean> =>
  isTrue(tx, turnId, owesEnd('t'));

/** Whether the end of the turn is written: a cancel alone is no end while something is owed. */
export const hasEnded = (db: TenantDb, turnId: string): Promise<boolean> =>
  db.read((tx) =>
    isTrue(
      tx,
      turnId,
      `(t.state <> 'working' and not (t.state = 'cancelled' and ${notEnded('t')}))`,
    ),
  );

// ---------- one change ----------

/** Thrown inside a change that has nothing to write; never leaves `commitTurn`. */
class NothingToWrite extends Error {}

/** What an audit row says of a turn: ids, state, code and numbers. */
export const turnDetail = (row: TurnRow): Json => ({
  turnId: row.id,
  userId: row.userId,
  conversationId: row.conversationId,
  state: row.state,
  code: row.code,
  attempts: row.attempts,
  steps: row.steps,
  toolCalls: row.toolCalls,
  saves: row.saves,
  tokens: row.tokens,
  costMicroUsd: row.costMicroUsd,
});

/** The event of every write of a turn. */
export const turnEvent = (row: TurnRow): OutboxEvent => ({
  topic: 'assistant.turn',
  payload: { turnId: row.id, userId: row.userId, state: row.state },
});

/**
 * One change of a turn in one `commitChange`, with its audit row (`assistant.turn_<verb>`) and its
 * event. `write` answers the row as written; with null nothing is written, no audit row either.
 */
export async function commitTurn(
  db: TenantDb,
  actor: Actor,
  verb: 'start' | 'lease' | 'calls' | 'permit' | 'release' | 'cancel' | 'end',
  turnId: string,
  write: (tx: TenantWriteTx) => Promise<TurnRow | null>,
): Promise<TurnRow | null> {
  try {
    return await commitChange(db, {
      actor,
      action: `assistant.turn_${verb}`,
      object: { kind: 'assistant_turn', id: turnId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const row = await write(tx);
        if (!row) throw new NothingToWrite();
        return row;
      },
      audit: turnDetail,
      events: (row) => [turnEvent(row)],
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return null;
    throw error;
  }
}

// ---------- the lease ----------

const unknownTurn = () => new NotFoundError('no turn of this user with that id');

/**
 * Takes the lock under which leases of this user are given, to the end of the transaction, and
 * answers whether one more may be given. Without it, calls at the same moment would all count the
 * same leases. Called before any lock on a turn, never after one.
 *
 * A turn cancelled less than `STEP_MS` ago counts like a live lease: the model call that was running
 * for it may still run that long, so cancelling makes no room at once.
 */
async function lockUser(tx: TenantWriteTx, userId: string): Promise<boolean> {
  await send(
    tx,
    `select pg_advisory_xact_lock(hashtextextended(
       'assistant.turns:' || ($1::uuid)::text || ':' || ($2::uuid)::text, 0))`,
    [tx.tenantId, userId],
  );
  // A statement of its own: it sees the leases of those that held the lock before.
  const [row] = await send<{ n: number }>(
    tx,
    `select count(*)::int as n from tenant.assistant_turns t
      where t.tenant_id = $1::uuid and t.user_id = $2::uuid
        and ((t.state = 'working' and t.lease_until > now())
             or (t.state = 'cancelled'
                 and t.updated_at > now() - make_interval(secs => $3::float8 / 1000)))`,
    [tx.tenantId, userId, STEP_MS],
  );
  return Number(row?.n ?? 0) < TURNS_AT_ONCE;
}

/** A turn as `send` stores it. */
export interface NewTurn {
  /** Made by the browser; becomes the message id of the question. */
  id: string;
  /** Stored as given: the caller has checked that the conversation is the actor's. */
  conversationId?: string | null;
  text: string;
  files?: readonly string[];
  typed?: readonly TypedRange[] | null;
  place?: TurnPlace | null;
  /** Entries the turn begins with (TAS1S06c). */
  calls?: readonly NewCall[];
  accessDigest: string;
  /**
   * The turn is still to be counted: it gets its lease also when there is no room (`waits`), so that
   * no call can take it before; the caller then gives the lease back or ends the turn.
   */
  counting?: boolean;
}

const numbered = (calls: readonly NewCall[], after: number): TurnCall[] =>
  calls.map(({ name, input, outcome }, i) => ({
    n: after + i + 1,
    name,
    input: input ?? null,
    outcome,
  }));

/**
 * Stores a turn of the actor with its first lease, or without one when `TURNS_AT_ONCE` of their
 * turns are being worked on; `waits` says that there was no room, also when `counting` gave a lease
 * all the same. An id that is stored already is left as it is and answered with `created: false` and
 * no lease; the id comes from the browser, so another user's is `NotFoundError`, as an unknown one.
 * Whose the `conversationId` is is not looked at here: the caller has checked it. First `calls` that
 * are too large are `TurnFullError`.
 */
export async function insertTurn(
  db: TenantDb,
  actor: TurnActor,
  turn: NewTurn,
): Promise<{ row: TurnRow; lease: Lease | null; created: boolean; waits: boolean }> {
  const { userId } = actor;
  let waits = false;
  const calls = numbered(turn.calls ?? [], 0);
  const row = await commitTurn(db, actor, 'start', turn.id, async (tx) => {
    if (!(await fits(tx, null, calls, []))) throw new TurnFullError();
    waits = !(await lockUser(tx, userId));
    const leaseId = waits && !turn.counting ? null : newId();
    const [raw] = await send<RawTurn>(
      tx,
      `insert into tenant.assistant_turns as t
         (tenant_id, id, user_id, conversation_id, state, text, files, typed, place, calls,
          access_digest, lease_id, lease_until, attempts, created_at, updated_at, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'working', $5, $6::uuid[], $7::jsonb,
               $8::jsonb, $9::jsonb, $10, $11::uuid,
               case when $11::uuid is not null then now() + make_interval(secs => $12::int) end,
               case when $11::uuid is not null then 1 else 0 end,
               now(), now(), now() + make_interval(hours => $13::int))
       on conflict (tenant_id, id) do nothing
       returning ${COLUMNS}`,
      [
        tx.tenantId,
        turn.id,
        userId,
        turn.conversationId ?? null,
        turn.text,
        turn.files ?? [],
        jsonOrNull(turn.typed),
        jsonOrNull(turn.place),
        jsonText(calls),
        turn.accessDigest,
        leaseId,
        LEASE_SECONDS,
        TURN_DAYS * 24,
      ],
    );
    return raw ? rowOf(raw) : null;
  });
  if (row) return { row, lease: leaseOf(row), created: true, waits };
  const stored = await readTurn(db, userId, turn.id);
  if (!stored) throw unknownTurn();
  return { row: stored, lease: null, created: false, waits: false };
}

/** The lease a call has just been given with `row`. */
const leaseOf = (row: TurnRow): Lease | null =>
  row.leaseId === null ? null : { turnId: row.id, userId: row.userId, leaseId: row.leaseId };

/**
 * Takes the lease of the actor's turn when it is working, not past its day and held by no call, and
 * raises `attempts`. Otherwise says why there is none: `ended` (or past its day), `held` by another
 * call, or `room`: `TURNS_AT_ONCE` other turns of this user count (`lockUser`). A turn whose row
 * another transaction is writing is `held`: this one does not wait for it, because it holds the
 * lock of the user. An id that is not the actor's is `NotFoundError`.
 */
export async function takeLease(
  db: TenantDb,
  actor: TurnActor,
  turnId: string,
): Promise<{ lease: Lease; row: TurnRow } | { none: 'held' | 'room' | 'ended' }> {
  const { userId } = actor;
  let none: 'held' | 'room' | 'ended' = 'held';
  const row = await commitTurn(db, actor, 'lease', turnId, async (tx) => {
    const room = await lockUser(tx, userId);
    const mine = await findTurn(tx, userId, turnId, 'for update skip locked');
    const now = mine ?? (await findTurn(tx, userId, turnId));
    if (!now) throw unknownTurn();
    if (now.state !== 'working' || now.pastExpiry) none = 'ended';
    else if (!mine || now.leaseLeftMs > 0) none = 'held';
    else if (!room) none = 'room';
    else {
      const [raw] = await send<RawTurn>(
        tx,
        `update tenant.assistant_turns t
            set lease_id = $4::uuid, lease_until = now() + make_interval(secs => $5::int),
                attempts = t.attempts + 1, updated_at = now()
          where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid
            and t.state = 'working' and t.expires_at > now()
            and (t.lease_until is null or t.lease_until <= now())
         returning ${COLUMNS}`,
        [tx.tenantId, turnId, userId, newId(), LEASE_SECONDS],
      );
      if (raw) return rowOf(raw);
    }
    return null;
  });
  const lease = row && leaseOf(row);
  return lease ? { lease, row } : { none };
}

/** The row when the call with this lease may work on it; throws `TurnLostError` when not. */
function own(row: TurnRow | null, lease: Lease): TurnRow {
  if (row?.state === 'cancelled') throw new TurnLostError('cancelled');
  if (row?.state !== 'working') throw new TurnLostError('ended');
  if (row.leaseId !== lease.leaseId) throw new TurnLostError('lease');
  return row;
}

/** Locks the turn a call works on; throws `TurnLostError` when it is not its own any more. */
export async function lockTurn(tx: TenantWriteTx, lease: Lease): Promise<TurnRow> {
  return own(await findTurn(tx, lease.userId, lease.turnId, 'for update'), lease);
}

/** The turn as it is now, without a lock and without a write; throws as `lockTurn`. */
export async function ownTurn(db: TenantDb, lease: Lease): Promise<TurnRow> {
  return own(await readTurn(db, lease.userId, lease.turnId), lease);
}

/**
 * Locks a turn that no call holds, to write its end: it is working without a live lease (and, with
 * `freeForMs`, for that long or past its day), or cancelled and not ended yet. Otherwise
 * `TurnLostError`, so of two that end one turn at once one does. For the end only. A cancelled turn
 * that owes nothing any more has no proposal to tell of: its end only writes `EMPTIED`.
 */
export async function lockLeft(tx: TenantWriteTx, left: LeftTurn): Promise<TurnRow> {
  const row = await findTurn(tx, left.userId, left.turnId, 'for update');
  if (row?.state === 'working') {
    const { freeForMs } = left;
    const young =
      freeForMs !== undefined &&
      !row.pastExpiry &&
      !(await isTrue(tx, row.id, freeFor('t', '$3'), [freeForMs]));
    if (row.leaseLeftMs > 0 || young) throw new TurnLostError('lease');
    return row;
  }
  if (row?.state === 'cancelled' && (await isTrue(tx, row.id, notEnded('t')))) return row;
  throw new TurnLostError('ended');
}

// ---------- the writes of a call ----------

/** What a write may set. The lease goes with the state, the times are the database's. */
export type TurnPatch = Partial<
  Omit<
    TurnRow,
    | 'id'
    | 'userId'
    | 'files'
    | 'attempts'
    | 'accessDigest'
    | 'leaseId'
    | 'leaseUntil'
    | 'createdAt'
    | 'updatedAt'
    | 'expiresAt'
    | 'leaseLeftMs'
    | 'pastExpiry'
  >
>;

/** What every end takes out of the row: what the user typed and what came of it (S26). */
export const EMPTIED: Readonly<
  Required<Pick<TurnPatch, 'text' | 'calls' | 'parts' | 'permit' | 'typed' | 'place'>>
> = Object.freeze({ text: '', calls: [], parts: [], permit: null, typed: null, place: null });

/** The column of each member of a patch; `jsonb` ones are given as JSON text. */
const PATCHED: { [K in keyof TurnPatch]-?: [column: string, type: string] } = {
  conversationId: ['conversation_id', 'uuid'],
  state: ['state', 'text'],
  code: ['code', 'text'],
  text: ['text', 'text'],
  typed: ['typed', 'jsonb'],
  place: ['place', 'jsonb'],
  calls: ['calls', 'jsonb'],
  parts: ['parts', 'jsonb'],
  permit: ['permit', 'jsonb'],
  yesProposalId: ['yes_proposal_id', 'uuid'],
  yesStatementHash: ['yes_statement_hash', 'text'],
  grounds: ['grounds', 'jsonb'],
  groundsOverflow: ['grounds_overflow', 'boolean'],
  steps: ['steps', 'int'],
  toolCalls: ['tool_calls', 'int'],
  saves: ['saves', 'int'],
  tokens: ['tokens', 'int'],
  costMicroUsd: ['cost_micro_usd', 'bigint'],
  cutSteps: ['cut_steps', 'int'],
};

/** What only this file sets besides a patch. */
interface Beside {
  /** Entries and parts that go behind the stored ones. */
  calls?: readonly TurnCall[];
  parts?: readonly TurnPart[];
  attempts?: number;
  release?: boolean;
}

/** A patch as the assignments of an update; `param` takes a value into its parameters. */
const setsOf = (patch: TurnPatch, param: (value: unknown, type: string) => string): string[] =>
  (Object.keys(PATCHED) as (keyof TurnPatch)[]).flatMap((key) => {
    const value = patch[key];
    if (value === undefined) return [];
    const [column, type] = PATCHED[key];
    return [`${column} = ${param(type === 'jsonb' ? jsonOrNull(value) : value, type)}`];
  });

/**
 * The one update of a locked row. It names state and lease of `row` once more and changes exactly
 * one row, or throws: a caller that forgot the lock cannot write past another call.
 */
async function update(
  tx: TenantWriteTx,
  row: TurnRow,
  patch: TurnPatch,
  beside: Beside = {},
): Promise<TurnRow> {
  const params: unknown[] = [tx.tenantId, row.id, row.userId, row.state, row.leaseId];
  const param = (value: unknown, type: string) => `$${params.push(value)}::${type}`;
  // A cancelled turn keeps the time of its cancel, which `lockUser` counts from: its end, minutes
  // later perhaps, takes no place.
  const time = row.state === 'cancelled' ? 't.updated_at' : 'now()';
  const sets = [`updated_at = ${time}`, ...setsOf(patch, param)];
  for (const key of ['calls', 'parts'] as const) {
    const added = beside[key];
    // Joined by the database: the stored entries do not pass through this process.
    if (added?.length) sets.push(`${key} = t.${key} || ${param(jsonText(added), 'jsonb')}`);
  }
  if (beside.attempts !== undefined) sets.push(`attempts = ${param(beside.attempts, 'int')}`);
  // Only a working turn has a lease.
  if (beside.release || (patch.state ?? row.state) !== 'working') {
    sets.push('lease_id = null', 'lease_until = null');
  }
  const [raw] = await send<RawTurn>(
    tx,
    `update tenant.assistant_turns t set ${sets.join(', ')}
      where t.tenant_id = $1::uuid and t.id = $2::uuid and t.user_id = $3::uuid
        and t.state = $4 and t.lease_id is not distinct from $5::uuid
     returning ${COLUMNS}`,
    params,
  );
  if (!raw) throw new TurnLostError('lease');
  return rowOf(raw);
}

/**
 * Writes `patch` into the turn, inside a `commitChange` of the caller; locks it first (`lockTurn`,
 * or `lockLeft` for a turn nobody holds). A state other than `working` empties the lease; a
 * cancelled turn stays `cancelled` whatever the patch says. By `LeftTurn` only an end is written,
 * and before the turn's proposals get their conversation: afterwards a cancelled turn that is
 * emptied owes nothing and is refused. `calls` and `parts` take the place of the stored ones;
 * `TurnFullError` when they are too large.
 */
export async function saveTurn(
  tx: TenantWriteTx,
  by: Lease | LeftTurn,
  patch: TurnPatch,
): Promise<TurnRow> {
  const write = async (row: TurnRow, set: TurnPatch) => {
    if (!(await fits(tx, null, set.calls ?? [], set.parts ?? []))) throw new TurnFullError();
    return update(tx, row, set);
  };
  if (by.leaseId !== null) return write(await lockTurn(tx, by), patch);
  if (patch.state === undefined || patch.state === 'working') {
    throw new TypeError('saveTurn: a turn that no call holds can only be ended');
  }
  const row = await lockLeft(tx, by);
  return write(row, row.state === 'cancelled' ? { ...patch, state: 'cancelled' } : patch);
}

/** What a call used since its last write; added to the row's own counters. */
export type UsedSince = Partial<Counters & Pick<TurnRow, 'saves'>>;
/** Records read, as `GroundsCollector.result` gives them. */
export interface NotedGrounds {
  grounds: Grounds;
  overflow: boolean;
}

/** What goes with the entries of `addCalls`. */
export interface MoreOfCall {
  counters?: UsedSince;
  grounds?: NotedGrounds;
  parts?: readonly TurnPart[];
  /** The new value, not a difference: 0 after a finished step. */
  cutSteps?: number;
}

/** What a call has not written yet when it stops: `releaseTurn` writes it, or the end does. */
export interface LastWrite {
  calls: NewCall[];
  counters: UsedSince;
  grounds: NotedGrounds;
  parts: TurnPart[];
  cutSteps: number;
  /** The first model declined: the turn goes on with the fallback, to its end. */
  declined: boolean;
  /** The call ended because something was busy, and no model step finished or was cut. */
  unused: boolean;
}

/**
 * Whether these entries and parts, behind those of the turn or alone (`null`), keep to
 * `CALLS_MAX_BYTES`, measured by the database as the checks of the table do: `jsonb` writes spaces
 * and numbers another way than `JSON.stringify`.
 */
async function fits(
  tx: Runner,
  turnId: string | null,
  calls: readonly TurnCall[],
  parts: readonly TurnPart[],
): Promise<boolean> {
  if (calls.length === 0 && parts.length === 0) return true;
  const [row] = await send<{ calls: number; parts: number }>(
    tx,
    `select octet_length((coalesce(t.calls, '[]') || $3::jsonb)::text) as calls,
            octet_length((coalesce(t.parts, '[]') || $4::jsonb)::text) as parts
       from (select $2::uuid as id) asked
       left join tenant.assistant_turns t on t.tenant_id = $1::uuid and t.id = asked.id
      where asked.id is null or t.id is not null`,
    [tx.tenantId, turnId, jsonText(calls), jsonText(parts)],
  );
  return row !== undefined && Math.max(row.calls, row.parts) <= CALLS_MAX_BYTES;
}

/**
 * Whether the turn has room for these entries and parts. A caller that is about to save something
 * asks this before the save.
 */
export function hasRoom(
  tx: Runner,
  turn: Pick<TurnRow, 'id' | 'calls'>,
  calls: readonly NewCall[],
  parts: readonly TurnPart[] = [],
): Promise<boolean> {
  return fits(tx, turn.id, numbered(calls, turn.calls.length), parts);
}

/**
 * How many times longer a JSON can get as the database writes it: a space after each sign, and every
 * digit of a number (326 characters for the `5e-324` of `JSON.stringify`).
 */
const GROWS_AT_MOST = 64;
/** Whether the list fits whatever the database makes of it, so that it need not be asked (`fits`). */
const isSmall = (list: readonly unknown[]): boolean =>
  Buffer.byteLength(jsonText(list)) * GROWS_AT_MOST <= CALLS_MAX_BYTES;

/** What a call used, read and cut since its last write, joined to what the row has. */
export function joinedTo(
  row: TurnRow,
  more: Pick<MoreOfCall, 'counters' | 'grounds' | 'cutSteps'>,
): TurnPatch {
  const joined: TurnPatch = {};
  for (const key of ['steps', 'toolCalls', 'saves', 'tokens', 'costMicroUsd'] as const) {
    const used = more.counters?.[key];
    if (used) joined[key] = row[key] + used;
  }
  if (more.grounds) {
    const own = { grounds: row.grounds, overflow: row.groundsOverflow };
    const { grounds, overflow } = groundsWithHistory(own, [
      { grounds: more.grounds.grounds, groundsOverflow: more.grounds.overflow },
    ]);
    joined.grounds = grounds;
    joined.groundsOverflow = overflow;
  }
  if (more.cutSteps !== undefined) joined.cutSteps = more.cutSteps;
  return joined;
}

/** The locked row with what a call adds to it. */
async function join(
  tx: TenantWriteTx,
  row: TurnRow,
  calls: readonly NewCall[],
  more: MoreOfCall,
  patch: TurnPatch = {},
  beside: Beside = {},
): Promise<TurnRow> {
  const parts = more.parts ?? [];
  // The row is locked, so what it holds is what is stored.
  const small = isSmall([...row.calls, ...calls]) && isSmall([...row.parts, ...parts]);
  if (!small && !(await hasRoom(tx, row, calls, parts))) throw new TurnFullError();
  const joined: TurnPatch = { ...patch, ...joinedTo(row, more) };
  return update(tx, row, joined, { ...beside, calls: numbered(calls, row.calls.length), parts });
}

/**
 * Adds entries to the turn with what was used, read and shown since the last write, inside a
 * `commitChange` of the caller (`commitTurn`, or the one that stores a proposal). Several entries
 * go in one write. Throws `TurnFullError` (`calls_full`) when they do not fit.
 */
export async function addCalls(
  tx: TenantWriteTx,
  lease: Lease,
  calls: readonly NewCall[],
  more: MoreOfCall,
): Promise<TurnRow> {
  return join(tx, await lockTurn(tx, lease), calls, more);
}

/**
 * The last write of a call that goes on: what it has not written yet, and the lease given back, so
 * that the next call finds the turn free. An `unused` call is not counted in `attempts`.
 */
export async function releaseTurn(
  db: TenantDb,
  actor: Actor,
  lease: Lease,
  last: LastWrite,
): Promise<void> {
  await commitTurn(db, actor, 'release', lease.turnId, async (tx) => {
    const row = await lockTurn(tx, lease);
    return join(tx, row, last.calls, last, last.declined ? { code: 'declined' } : {}, {
      release: true,
      ...(last.unused ? { attempts: Math.max(0, row.attempts - 1) } : {}),
    });
  });
}

// ---------- cancelled, and left alone ----------

/**
 * Cancels the actor's turn, whoever holds its lease: that call's next write throws. A turn that
 * owes its end keeps what it holds until the end is written; from any other it goes now. Answers
 * the row as it is then, an ended one unchanged; null for an id that is not the actor's.
 */
export async function cancelTurn(
  db: TenantDb,
  actor: TurnActor,
  turnId: string,
): Promise<TurnRow | null> {
  let found: TurnRow | null = null;
  const cancelled = await commitTurn(db, actor, 'cancel', turnId, async (tx) => {
    found = await findTurn(tx, actor.userId, turnId, 'for update');
    if (found?.state !== 'working') return null;
    const emptied = (await isTrue(tx, turnId, owesEnd('t'))) ? {} : EMPTIED;
    return update(tx, found, { state: 'cancelled', code: null, ...emptied });
  });
  return cancelled ?? found;
}

/**
 * The user's turns that were left alone, the oldest first: working, and for `olderThanMs` free or
 * with a lease that is over; or cancelled and not ended yet, whatever their age (still owing their
 * end, or no more and not emptied). Nothing is locked: `lockLeft` decides again, about the age when
 * it is given `olderThanMs` as `freeForMs`.
 */
export async function leftTurns(
  db: TenantDb,
  userId: string,
  o: { olderThanMs: number; limit: number },
): Promise<TurnRow[]> {
  const rows = await db.read((tx) =>
    send<RawTurn>(
      tx,
      `select ${COLUMNS} from tenant.assistant_turns t
        where t.tenant_id = $1::uuid and t.user_id = $2::uuid
          and ((t.state = 'working' and ${freeFor('t', '$3')})
               or (t.state = 'cancelled' and ${notEnded('t')}))
        order by t.created_at, t.id
        limit $4::int`,
      [tx.tenantId, userId, o.olderThanMs, o.limit],
    ),
  );
  return rows.map(rowOf);
}

// ---------- the clean-up of turns, whoever's they are ----------

/** A turn past its day that no call works on. */
export interface ExpiredTurn {
  turnId: string;
  userId: string;
  /** It is to be ended before it may go: left while working, or cancelled and still owing its end. */
  toEnd: boolean;
  /** It was left while working and owes nothing: perhaps its end has nothing to tell (`endQuiet`). */
  quiet: boolean;
}

/** The condition that a turn has no proposal at all, whatever became of it. */
const proposedNothing = (turn: string): string => `not exists (
  select from tenant.ai_proposals p
   where p.tenant_id = ${turn}.tenant_id and p.turn_id = ${turn}.id)`;

/**
 * The turns past their day that are to be ended or deleted, the longest expired first. Nothing is
 * locked: `lockLeft` and `deleteExpired` decide again.
 */
export async function expiredTurns(db: TenantDb, limit: number): Promise<ExpiredTurn[]> {
  const rows = await db.read((tx) =>
    send<{ id: string; user_id: string; to_end: boolean; quiet: boolean }>(
      tx,
      `select d.id::text as id, d.user_id::text as user_id, d.owes or d.state = 'working' as to_end,
              d.state = 'working' and not d.owes as quiet
         from (select t.id, t.user_id, t.state, t.expires_at, t.lease_until,
                      ${owesEnd('t')} as owes
                 from tenant.assistant_turns t
                where t.tenant_id = $1::uuid and t.expires_at <= now()) d
        where (d.state = 'working' and coalesce(d.lease_until <= now(), true))
           or (d.state = 'cancelled' and d.owes)
           or (d.state <> 'working' and not d.owes)
        order by d.expires_at, d.id
        limit $2::int`,
      [tx.tenantId, limit],
    ),
  );
  return rows.map((r) => ({
    turnId: r.id,
    userId: r.user_id,
    toEnd: r.to_end,
    quiet: r.quiet,
  }));
}

/**
 * Ends together those of the turns past their day that were left while working and have proposed
 * nothing; answers their ids. Nothing is to be told of them, so each gets what `endTurn` writes of such
 * a turn: the state `stopped` with this code, and `EMPTIED`; and an audit row and an event of its own. Any
 * other is left as it is, also one that another transaction holds: this waits for no turn. When one
 * of them cannot be written, none is.
 */
export async function endQuiet(
  db: TenantDb,
  actor: Actor,
  turnIds: readonly string[],
  code: string,
): Promise<string[]> {
  try {
    const ended = await commitChange(db, {
      actor,
      action: 'assistant.turns_end',
      object: { kind: 'assistant_turn', id: db.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const locked = await send<{ id: string }>(
          tx,
          `select t.id::text as id from tenant.assistant_turns t
            where t.tenant_id = $1::uuid and t.id = any($2::uuid[]) and t.state = 'working'
              and t.expires_at <= now() and coalesce(t.lease_until <= now(), true)
            order by t.id
              for update skip locked`,
          [tx.tenantId, turnIds],
        );
        const params: unknown[] = [tx.tenantId, locked.map(({ id }) => id)];
        const patch: TurnPatch = { ...EMPTIED, state: 'stopped', code };
        const sets = setsOf(patch, (value, type) => `$${params.push(value)}::${type}`);
        // Whether something was proposed is asked under the locks, in a statement of its own (see the
        // head of this file); from then on nothing can be, because that takes the lock of the turn.
        const raws = await send<RawTurn>(
          tx,
          `update tenant.assistant_turns t
              set updated_at = now(), ${sets.join(', ')}, lease_id = null, lease_until = null
            where t.tenant_id = $1::uuid and t.id = any($2::uuid[]) and ${proposedNothing('t')}
           returning ${COLUMNS}`,
          params,
        );
        if (raws.length === 0) throw new NothingToWrite();
        const rows = raws.map(rowOf);
        for (const row of rows) {
          const object = { kind: 'assistant_turn', id: row.id };
          const entry = { actor, action: 'assistant.turn_end', object, detail: turnDetail(row) };
          await writeAuditEntry(tx, entry);
        }
        return rows;
      },
      audit: (rows) => ({ turns: rows.length }),
      events: (rows) => rows.map(turnEvent),
    });
    return ended.map(({ id }) => id);
  } catch (error) {
    if (error instanceof NothingToWrite) return [];
    throw error;
  }
}

/**
 * Whose the turn is, and whether it was left as `leftTurns` says it (past its day it needs no
 * `olderThanMs`); null when it is gone or its end is written. For the clean-up, which knows the id alone.
 */
export async function leftAlone(
  db: TenantDb,
  turnId: string,
  o: { olderThanMs: number },
): Promise<{ userId: string; left: boolean } | null> {
  const [row] = await db.read((tx) =>
    send<{ user_id: string; is_left: boolean }>(
      tx,
      `select t.user_id::text as user_id,
              t.state = 'cancelled' or ${freeFor('t', '$3')}
                or (t.expires_at <= now() and coalesce(t.lease_until <= now(), true)) as is_left
         from tenant.assistant_turns t
        where t.tenant_id = $1::uuid and t.id = $2::uuid
          and (t.state = 'working' or (t.state = 'cancelled' and ${notEnded('t')}))`,
      [tx.tenantId, turnId, o.olderThanMs],
    ),
  );
  return row ? { userId: row.user_id, left: row.is_left } : null;
}

/**
 * Deletes of these turns those that are past their day, ended and owe nothing, each with its
 * proposals that never got a conversation; answers how many of both went. A turn that another
 * transaction holds, or a proposal of which it holds, stays for the next time.
 */
export async function deleteExpired(
  tx: TenantWriteTx,
  turnIds: readonly string[],
): Promise<{ turns: number; proposals: number }> {
  const idsOf = async (sql: string, ...params: unknown[]) =>
    (await send<{ id: string }>(tx, sql, [tx.tenantId, ...params])).map(({ id }) => id);
  const turns = await idsOf(
    `select t.id::text as id from tenant.assistant_turns t
      where t.tenant_id = $1::uuid and t.id = any($2::uuid[])
        and t.state <> 'working' and t.expires_at <= now()
      order by t.id
        for update skip locked`,
    turnIds,
  );
  const untold = await idsOf(
    `select p.id::text as id from tenant.ai_proposals p
      where p.tenant_id = $1::uuid and p.turn_id = any($2::uuid[]) and p.conversation_id is null
      order by p.id
        for update skip locked`,
    turns,
  );
  // Asked again under the locks, in a statement of its own (see the head of this file).
  const gone = await idsOf(
    `delete from tenant.assistant_turns t
      where t.tenant_id = $1::uuid and t.id = any($2::uuid[]) and not ${owesEnd('t')}
        and not exists (
          select from tenant.ai_proposals p
           where p.tenant_id = t.tenant_id and p.turn_id = t.id and p.conversation_id is null
             and p.id <> all($3::uuid[]))
     returning t.id::text as id`,
    turns,
    untold,
  );
  const proposals = await idsOf(
    `delete from tenant.ai_proposals p
      where p.tenant_id = $1::uuid and p.id = any($2::uuid[]) and p.turn_id = any($3::uuid[])
     returning p.id::text as id`,
    untold,
    gone,
  );
  return { turns: gone.length, proposals: proposals.length };
}
