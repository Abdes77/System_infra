// The request for an account on one platform (autobuild/specs/TADM/SPEC.md Q41.1220; TADM contract
// section 6, points 10, 17 and 18): the states, the only transitions between them, and every write
// that goes with one. One row of `tenant.ads_account_requests` for each platform.
//
// Every write locks the row first and changes it only as the caller read it (state and attempt, the
// round for a new round), so of two workers one succeeds and the other gets null. A move that the
// spec does not allow throws `RequestMoveError`, also when only the row's facts forbid it: an
// account that exists is never left behind, and nobody who is barred begins again.
//
// The writes work inside the caller's transaction. `requestChange`, `newRequestChange` and
// `beginAgainChange` build the whole `Change` for one move; whoever moves a request beside other
// writes takes `moveAudit` and `moveEvent`, so that no audit row or event ever holds more.
import type { Actor, Change, JsonObject, OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { instant } from './look-times.ts';
import { isRequestReason, type RequestReason } from './reasons.ts';
import type { ManagedPlatform } from './rules.ts';

export type RequestPlatform = ManagedPlatform;

export const REQUEST_STATES = [
  'waiting',
  'ready',
  'sending',
  'unknown',
  'made',
  'open',
  'refused',
  'leaving',
  'left',
] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** The table of Q41.1220: from each state the states it may go to. `none`: no row yet. */
export const TRANSITIONS: Readonly<Record<RequestState | 'none', readonly RequestState[]>> = {
  none: ['waiting'],
  waiting: ['ready', 'refused', 'made', 'left', 'leaving'],
  ready: ['waiting', 'refused', 'sending', 'made', 'left', 'leaving'],
  sending: ['ready', 'made', 'unknown', 'waiting', 'refused'],
  unknown: ['made', 'ready', 'waiting', 'left'],
  made: ['open', 'refused', 'leaving'],
  open: ['leaving'],
  leaving: ['open', 'made', 'left'],
  // Back to `waiting` is a new round: `beginAgain`, never `moveRequest`.
  refused: ['left', 'leaving', 'waiting'],
  left: ['waiting'],
};

/** A row of `tenant.ads_account_requests`. Instants are ISO 8601 texts in UTC. */
export interface RequestRow {
  tenantId: string;
  platform: RequestPlatform;
  round: number;
  accountId: string;
  marker: string;
  state: RequestState;
  reason: RequestReason | null;
  reasonSince: string | null;
  wantedBy: 'choice' | 'asked';
  attempt: number;
  sentAt: string | null;
  missingReads: number;
  lastCompleteAt: string | null;
  lookedAt: string | null;
  pausedSeconds: number;
  advertiser: JsonObject | null;
  error: JsonObject | null;
  externalId: string | null;
  parentExternalId: string | null;
  madeHow: 'api' | 'hand' | null;
  hold: boolean;
  identityId: string | null;
  identityState: 'none' | 'asked' | 'granted';
  identityProof: 'signed_in' | 'staff' | null;
  /** `{ id, name, proof, at }`: the Page to claim again. */
  identityWanted: JsonObject | null;
  identityAskedAt: string | null;
  identityNoneAt: string | null;
  identityProvedFrom: string | null;
  identitySignedFrom: string | null;
  identitySignedAt: string | null;
  identityStaffAt: string | null;
  identityMissingAt: string | null;
  identityChangedAt: string | null;
  identitySignedBy: string | null;
  identityLeaseUntil: string | null;
  /** When the customer last asked for a fresh look at our access; a new round and another Page keep it. */
  lookAskedAt: string | null;
  /** When our access to this Page was last read whole. */
  identityLookedAt: string | null;
  billingReadyAt: string | null;
  extraReadyAt: string | null;
  firstReadAt: string | null;
  nextAt: string | null;
  madeAt: string | null;
  openedAt: string | null;
  leaveAt: string | null;
  closeTriedSince: string | null;
  closeSentAt: string | null;
  passedOverAt: string | null;
  barredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

type Column = readonly [
  name: string,
  type: 'uuid' | 'text' | 'smallint' | 'int' | 'boolean' | 'timestamptz' | 'jsonb',
];
const COLUMNS: Readonly<Record<keyof RequestRow, Column>> = {
  tenantId: ['tenant_id', 'uuid'],
  platform: ['platform', 'text'],
  round: ['round', 'smallint'],
  accountId: ['account_id', 'uuid'],
  marker: ['marker', 'text'],
  state: ['state', 'text'],
  reason: ['reason', 'text'],
  reasonSince: ['reason_since', 'timestamptz'],
  wantedBy: ['wanted_by', 'text'],
  attempt: ['attempt', 'smallint'],
  sentAt: ['sent_at', 'timestamptz'],
  missingReads: ['missing_reads', 'smallint'],
  lastCompleteAt: ['last_complete_at', 'timestamptz'],
  lookedAt: ['looked_at', 'timestamptz'],
  pausedSeconds: ['paused_seconds', 'int'],
  advertiser: ['advertiser', 'jsonb'],
  error: ['error', 'jsonb'],
  externalId: ['external_id', 'text'],
  parentExternalId: ['parent_external_id', 'text'],
  madeHow: ['made_how', 'text'],
  hold: ['hold', 'boolean'],
  identityId: ['identity_id', 'text'],
  identityState: ['identity_state', 'text'],
  identityProof: ['identity_proof', 'text'],
  identityWanted: ['identity_wanted', 'jsonb'],
  identityAskedAt: ['identity_asked_at', 'timestamptz'],
  identityNoneAt: ['identity_none_at', 'timestamptz'],
  identityProvedFrom: ['identity_proved_from', 'timestamptz'],
  identitySignedFrom: ['identity_signed_from', 'timestamptz'],
  identitySignedAt: ['identity_signed_at', 'timestamptz'],
  identityStaffAt: ['identity_staff_at', 'timestamptz'],
  identityMissingAt: ['identity_missing_at', 'timestamptz'],
  identityChangedAt: ['identity_changed_at', 'timestamptz'],
  identitySignedBy: ['identity_signed_by', 'uuid'],
  identityLeaseUntil: ['identity_lease_until', 'timestamptz'],
  lookAskedAt: ['look_asked_at', 'timestamptz'],
  identityLookedAt: ['identity_looked_at', 'timestamptz'],
  billingReadyAt: ['billing_ready_at', 'timestamptz'],
  extraReadyAt: ['extra_ready_at', 'timestamptz'],
  firstReadAt: ['first_read_at', 'timestamptz'],
  nextAt: ['next_at', 'timestamptz'],
  madeAt: ['made_at', 'timestamptz'],
  openedAt: ['opened_at', 'timestamptz'],
  leaveAt: ['leave_at', 'timestamptz'],
  closeTriedSince: ['close_tried_since', 'timestamptz'],
  closeSentAt: ['close_sent_at', 'timestamptz'],
  passedOverAt: ['passed_over_at', 'timestamptz'],
  barredAt: ['barred_at', 'timestamptz'],
  createdAt: ['created_at', 'timestamptz'],
  updatedAt: ['updated_at', 'timestamptz'],
};
const ALL = Object.values(COLUMNS)
  .map(([name]) => name)
  .join(', ');

/** What a caller may write with a move; the move itself writes the rest. */
const SETTABLE = [
  'reason',
  'sentAt',
  'missingReads',
  'lastCompleteAt',
  'lookedAt',
  'pausedSeconds',
  'advertiser',
  'error',
  'externalId',
  'parentExternalId',
  'madeHow',
  'hold',
  'billingReadyAt',
  'extraReadyAt',
  'firstReadAt',
  'nextAt',
  'passedOverAt',
] as const satisfies readonly (keyof RequestRow)[];
export type RequestSet = Partial<Pick<RequestRow, (typeof SETTABLE)[number]>>;

export type RequestMoveCode =
  /** The pair is not in the table. */
  | 'not_a_transition'
  /** `waiting` again is a new round: `beginAgain`. */
  | 'new_round'
  /** `waiting` without a known reason, or a reason for another state. */
  | 'reason'
  /** `set` names a column that is not the caller's. */
  | 'set'
  /** Back to `ready` after a call without `nextAt`. */
  | 'next_at'
  /** `unsent` for a move that does not end a claim. */
  | 'unsent'
  /** `leaving` or `left` without who closed it, or `unknown` ended by a job. */
  | 'closed_by'
  /** An account exists and this move would leave it behind. */
  | 'account_exists'
  /** This move is for an account, and there is none. */
  | 'no_account'
  /** Another account stands in the row already. */
  | 'other_account'
  /** A cancelled leaving goes back to where it came from: `made` or `open`. */
  | 'not_before'
  /** Closing has begun at the platform: the leaving is not cancelled any more. */
  | 'close_sent'
  /** `barred_at` is set: only a wish for the account goes on. */
  | 'barred'
  /** The marker of the round before. */
  | 'marker';

/** The move is not allowed; nothing was written. */
export class RequestMoveError extends Error {
  readonly code: RequestMoveCode;
  constructor(code: RequestMoveCode, from: string, to: string) {
    super(`a request does not go from ${from} to ${to}: ${code}`);
    this.name = 'RequestMoveError';
    this.code = code;
  }
}

/** Another worker was first: the row is not as the caller read it, and nothing was written. */
export class RequestMovedError extends Error {
  constructor() {
    super('the request was moved by another');
    this.name = 'RequestMovedError';
  }
}

export interface RequestMove {
  /** Null: the request is new. */
  before: RequestRow | null;
  after: RequestRow;
}

type DbRow = Record<string, unknown>;
type Tx = Pick<TenantWriteTx, 'query' | 'tenantId'>;

function fromDb(row: DbRow): RequestRow {
  const entries = Object.entries(COLUMNS).map(([key, [name]]) => {
    const value = row[name];
    return [key, value instanceof Date ? value.toISOString() : value];
  });
  return Object.fromEntries(entries) as RequestRow;
}

const SELECT = `select ${ALL} from tenant.ads_account_requests where tenant_id = $1::uuid`;

/** Every request of the tenant, by platform. */
export async function readRequests(db: TenantDb): Promise<RequestRow[]> {
  const rows = await db.read((tx) => tx.query<DbRow>(`${SELECT} order by platform`, [tx.tenantId]));
  return rows.map(fromDb);
}

export async function readRequest(
  db: TenantDb,
  platform: RequestPlatform,
): Promise<RequestRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<DbRow>(`${SELECT} and platform = $2`, [tx.tenantId, platform]),
  );
  return row ? fromDb(row) : null;
}

/** The request, locked until the caller's transaction ends. */
export async function lockRequest(tx: Tx, platform: RequestPlatform): Promise<RequestRow | null> {
  const [row] = await tx.query<DbRow>(`${SELECT} and platform = $2 for update`, [
    tx.tenantId,
    platform,
  ]);
  return row ? fromDb(row) : null;
}

/**
 * Writes these columns of a row the caller has locked. It checks nothing: beside this file only
 * `identity-store.ts` uses it, for the columns of the Page.
 */
export async function write(
  tx: Tx,
  platform: RequestPlatform,
  patch: Partial<RequestRow>,
): Promise<RequestRow> {
  const params: unknown[] = [tx.tenantId, platform];
  const sets = Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => {
      const [name, type] = COLUMNS[key as keyof RequestRow];
      params.push(type === 'jsonb' && value !== null ? JSON.stringify(value) : value);
      // The text first: a driver may encode a text given as jsonb once more, into a JSON string.
      return `${name} = $${params.length}::${type === 'jsonb' ? 'text::jsonb' : type}`;
    });
  const [row] = await tx.query<DbRow>(
    `update tenant.ads_account_requests set ${sets.join(', ')}, updated_at = now()
      where tenant_id = $1::uuid and platform = $2 returning ${ALL}`,
    params,
  );
  if (!row) throw new Error('the locked request is gone');
  return fromDb(row);
}

/** What a claim sets back, beside `attempt`: the reads of the attempt before count no more. */
export function claimColumns(now: string) {
  return {
    sentAt: instant(now),
    missingReads: 0,
    pausedSeconds: 0,
    lastCompleteAt: null,
    lookedAt: null,
  } satisfies RequestSet;
}

/** The columns of the Page when there is none any more (contract section 6, point 18). */
export function noIdentity(now: string) {
  return {
    identityId: null,
    identityState: 'none',
    identityProof: null,
    identityAskedAt: null,
    identityNoneAt: null,
    identityProvedFrom: null,
    identitySignedFrom: null,
    identitySignedAt: null,
    identityStaffAt: null,
    identityMissingAt: null,
    identityChangedAt: instant(now),
    identitySignedBy: null,
    identityLeaseUntil: null,
    identityLookedAt: null,
  } satisfies Partial<RequestRow>;
}

export interface MoveInput {
  platform: RequestPlatform;
  /** The state and the attempt the caller read. */
  from: RequestState;
  attempt: number;
  /**
   * The `sent_at` of the caller's own claim, for whoever brings the answer of a call: an attempt
   * that was taken back, and a new round, use the same number of `attempt` again.
   */
  sentAt?: string;
  to: RequestState;
  /** `reason` goes with `waiting` and only with it. */
  set: RequestSet;
  /** The claim ends and the call certainly never went out: the attempt does not count. */
  unsent?: true;
  /**
   * Required for `leaving` and `left`. `staff`: `accounts.close`, which bars the platform until
   * somebody wants the account again. `job`: everything else (left after `leaveAfterDays`, no place
   * for it, the end of a running leaving).
   */
  closedBy?: 'staff' | 'job';
  now: string;
}

/** What can be told without the row. */
function checkInput({ from, to, set, unsent, closedBy }: MoveInput): void {
  const refuse = (code: RequestMoveCode) => new RequestMoveError(code, from, to);
  if (!Object.hasOwn(TRANSITIONS, from) || !TRANSITIONS[from].includes(to)) {
    throw refuse('not_a_transition');
  }
  if (to === 'waiting' && (from === 'left' || from === 'refused')) throw refuse('new_round');
  if (Object.keys(set).some((key) => !(SETTABLE as readonly string[]).includes(key))) {
    throw refuse('set');
  }
  if (set.sentAt !== undefined && to !== 'sending') throw refuse('set');
  if (to === 'waiting' ? !isRequestReason(set.reason) : (set.reason ?? null) !== null) {
    throw refuse('reason');
  }
  if (from === 'sending' && to === 'ready' && !set.nextAt) throw refuse('next_at');
  if (unsent && (from !== 'sending' || to === 'made' || to === 'unknown')) throw refuse('unsent');
  const closes = to === 'leaving' || to === 'left';
  if (closes !== (closedBy !== undefined)) throw refuse('closed_by');
  // A doubt ends only when staff force it.
  if (from === 'unknown' && to === 'left' && closedBy !== 'staff') throw refuse('closed_by');
}

/** What the move itself writes, over what the caller sets. */
function patchOf(before: RequestRow, input: MoveInput, now: string): Partial<RequestRow> {
  const { from, to } = input;
  // `undefined` is "not given": it is not written, and must not read as an account in `checkRow`.
  const set: RequestSet = Object.fromEntries(
    Object.entries(input.set).filter(([, value]) => value !== undefined),
  );
  const waits = to === 'waiting';
  const patch: Partial<RequestRow> = {
    ...set,
    state: to,
    reason: waits ? set.reason : null,
    reasonSince: waits ? now : null,
  };
  if (to === 'sending') Object.assign(patch, claimColumns(now), { attempt: before.attempt + 1 });
  if (input.unsent) {
    patch.attempt = before.attempt - 1;
    if (patch.attempt === 0) patch.sentAt = null;
  }
  if (from === 'leaving' && to !== 'left') {
    Object.assign(patch, { leaveAt: null, closeTriedSince: null });
  } else if (to === 'made') patch.madeAt = now;
  else if (to === 'open') patch.openedAt = now;
  else if (to === 'leaving') patch.leaveAt = now;
  if (to === 'refused' || input.closedBy === 'staff') patch.barredAt = before.barredAt ?? now;
  return patch;
}

/** What only the row can tell. */
function checkRow(before: RequestRow, after: RequestRow): void {
  const { state: from } = before;
  const { state: to } = after;
  const refuse = (code: RequestMoveCode) => new RequestMoveError(code, from, to);
  if (before.externalId !== null && after.externalId !== before.externalId) {
    throw refuse('other_account');
  }
  const has = after.externalId !== null;
  const never = from === 'waiting' || from === 'ready' || from === 'refused';
  // A second account beside the one there is, "certainly nothing was made", "no account exists".
  const without =
    to === 'sending' || (to === 'ready' && from !== 'waiting') || (to === 'left' && never);
  if (has && without) throw refuse('account_exists');
  if (!has && to === 'leaving' && never) throw refuse('no_account');
  if (to === 'made' && from !== 'leaving' && (!has || after.madeHow === null)) {
    throw refuse('no_account');
  }
  if (from === 'leaving' && to !== 'left') {
    const was = before.openedAt !== null ? 'open' : before.madeAt !== null ? 'made' : null;
    if (was !== to) throw refuse('not_before');
    if (before.closeSentAt !== null) throw refuse('close_sent');
    if (before.barredAt !== null) throw refuse('barred');
  }
}

/**
 * One move along the table, inside the caller's transaction. Null when the row is not in `from`
 * with this `attempt` (any more), or when the tenant has no request there. Throws
 * `RequestMoveError` for a move the spec does not allow. A new round is `beginAgain`.
 */
export async function moveRequest(tx: Tx, input: MoveInput): Promise<RequestMove | null> {
  const now = instant(input.now);
  checkInput(input);
  const before = await lockRequest(tx, input.platform);
  if (before === null || before.state !== input.from || before.attempt !== input.attempt) {
    return null;
  }
  if (input.sentAt !== undefined && before.sentAt !== instant(input.sentAt)) return null;
  const patch = patchOf(before, input, now);
  checkRow(before, { ...before, ...patch });
  return { before, after: await write(tx, input.platform, patch) };
}

/** Holds until the job has looked for the first time: the first reason of the list. */
const FIRST_REASON: RequestReason = 'not_started';

export interface NewRequestInput {
  platform: RequestPlatform;
  marker: string;
  wantedBy: 'choice' | 'asked';
  /** The first that holds; `not_started` when absent. */
  reason?: RequestReason;
  now: string;
}

/** The first request for a platform. Null when there is one already. */
export async function newRequest(tx: Tx, input: NewRequestInput): Promise<RequestMove | null> {
  const [row] = await tx.query<DbRow>(
    `insert into tenant.ads_account_requests
       (tenant_id, platform, account_id, marker, state, reason, reason_since, wanted_by)
     values ($1::uuid, $2, $3::uuid, $4, 'waiting', $5, $6::timestamptz, $7)
     on conflict (tenant_id, platform) do nothing returning ${ALL}`,
    [
      tx.tenantId,
      input.platform,
      newId(),
      input.marker,
      knownReason(input.reason, 'none'),
      instant(input.now),
      input.wantedBy,
    ],
  );
  return row ? { before: null, after: fromDb(row) } : null;
}

function knownReason(reason: RequestReason | undefined, from: string): RequestReason {
  if (reason !== undefined && !isRequestReason(reason)) {
    throw new RequestMoveError('reason', from, 'waiting');
  }
  return reason ?? FIRST_REASON;
}

export interface BeginAgainInput {
  platform: RequestPlatform;
  /** The round that ended; `marker` is the one of the round after it. */
  round: number;
  marker: string;
  /** The first that holds; `not_started` when absent. */
  reason?: RequestReason;
  now: string;
}

/** What outlives a round. Every other column needs its entry in `freshRound`. */
type Kept =
  | 'tenantId'
  | 'platform'
  | 'createdAt'
  | 'updatedAt'
  | 'wantedBy'
  | 'barredAt'
  | 'lookAskedAt';

function freshRound(before: RequestRow, input: BeginAgainInput): Omit<RequestRow, Kept> {
  const now = instant(input.now);
  const page = before.identityId;
  const named = before.identityWanted;
  return {
    round: before.round + 1,
    accountId: newId(),
    marker: input.marker,
    state: 'waiting',
    reason: knownReason(input.reason, before.state),
    reasonSince: now,
    attempt: 0,
    sentAt: null,
    missingReads: 0,
    lastCompleteAt: null,
    lookedAt: null,
    pausedSeconds: 0,
    advertiser: null,
    error: null,
    externalId: null,
    parentExternalId: null,
    madeHow: null,
    hold: false,
    ...noIdentity(now),
    // The route of the Page went back when the round ended: it is claimed and proved once more.
    // Without a Page, one that was named and refused is still wanted.
    ...(page === null
      ? { identityWanted: named, identityChangedAt: before.identityChangedAt }
      : {
          identityWanted: {
            id: page,
            name: named?.id === page ? (named.name ?? null) : null,
            proof: before.identityProof,
            at: now,
          },
        }),
    billingReadyAt: null,
    extraReadyAt: null,
    firstReadAt: null,
    nextAt: null,
    madeAt: null,
    openedAt: null,
    leaveAt: null,
    closeTriedSince: null,
    closeSentAt: null,
    passedOverAt: null,
  };
}

/**
 * A new round after `left` or `refused`: a new marker and a new account. Null when the round named
 * is not the present one, or has not ended. Throws `barred` until `wantRequest` was called, and
 * `account_exists` for a refused request whose account must leave first. That no managed account of
 * the platform is still open is the caller's to know.
 */
export async function beginAgain(tx: Tx, input: BeginAgainInput): Promise<RequestMove | null> {
  const before = await lockRequest(tx, input.platform);
  if (before === null || before.round !== input.round) return null;
  if (before.state !== 'left' && before.state !== 'refused') return null;
  const refuse = (code: RequestMoveCode) => new RequestMoveError(code, before.state, 'waiting');
  if (before.barredAt !== null) throw refuse('barred');
  if (before.state === 'refused' && before.externalId !== null) throw refuse('account_exists');
  if (before.marker === input.marker) throw refuse('marker');
  return { before, after: await write(tx, input.platform, freshRound(before, input)) };
}

/**
 * Another reason for a request that goes on waiting: no move, so no row of the table. Null when it
 * does not wait, or waits for this reason already: `reason_since` then stays as it is.
 */
export async function changeReason(
  tx: Tx,
  input: { platform: RequestPlatform; reason: RequestReason; now: string },
): Promise<RequestMove | null> {
  const reason = knownReason(input.reason, 'waiting');
  const reasonSince = instant(input.now);
  const before = await lockRequest(tx, input.platform);
  if (before === null || before.state !== 'waiting' || before.reason === reason) return null;
  return { before, after: await write(tx, input.platform, { reason, reasonSince }) };
}

/**
 * Somebody wants the account: kept in any state, and the only thing that clears `barred_at`. For
 * `wantAccount` alone. Null when there is no request.
 */
export async function wantRequest(tx: Tx, platform: RequestPlatform): Promise<RequestRow | null> {
  if ((await lockRequest(tx, platform)) === null) return null;
  return write(tx, platform, { wantedBy: 'asked', barredAt: null });
}

/**
 * Staff close a platform whose request is `leaving`, `left` or `refused` already, so that nothing
 * moves: it is barred all the same. For `accounts.close` alone. Null in every other state, where
 * closing is a move.
 */
export async function barRequest(
  tx: Tx,
  input: { platform: RequestPlatform; now: string },
): Promise<RequestRow | null> {
  const now = instant(input.now);
  const before = await lockRequest(tx, input.platform);
  if (before === null || !['leaving', 'left', 'refused'].includes(before.state)) return null;
  return write(tx, input.platform, { barredAt: before.barredAt ?? now });
}

/** The audit detail of a move: ids of nobody, no text, no amount. */
export const moveAudit = ({ after }: RequestMove) => ({
  platform: after.platform,
  reason: after.reason,
  round: after.round,
  attempt: after.attempt,
});

export const moveEvent = ({ after }: RequestMove): OutboxEvent => ({
  topic: 'advertising.request.changed',
  payload: { platform: after.platform, state: after.state, reason: after.reason },
});

function changeOf(
  actor: Actor,
  platform: RequestPlatform,
  to: RequestState,
  move: (tx: TenantWriteTx) => Promise<RequestMove | null>,
): Change<RequestMove> {
  return {
    actor,
    action: `advertising.request.${to}`,
    object: { kind: 'ads_account_request', id: platform },
    // Who may ask is checked by the procedure or the job that calls.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const moved = await move(tx);
      if (moved === null) throw new RequestMovedError();
      return moved;
    },
    audit: moveAudit,
    events: (moved) => [moveEvent(moved)],
  };
}

/**
 * The whole change for one move by itself, for `commitChange`, which then answers the row before
 * and after, or rejects with `RequestMovedError` when another was first: nothing is written then.
 */
export const requestChange = (actor: Actor, input: MoveInput) =>
  changeOf(actor, input.platform, input.to, (tx) => moveRequest(tx, input));

export const newRequestChange = (actor: Actor, input: NewRequestInput) =>
  changeOf(actor, input.platform, 'waiting', (tx) => newRequest(tx, input));

export const beginAgainChange = (actor: Actor, input: BeginAgainInput) =>
  changeOf(actor, input.platform, 'waiting', (tx) => beginAgain(tx, input));
