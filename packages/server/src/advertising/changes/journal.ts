// The journal of advertising (Q41.1150, docs/design/part-41.md 4.4): the only code that moves a row
// of `tenant.ads_changes` from one state to another. A row moves along `TRANSITIONS` only, one
// worker at a time: the update names the state it expects and, out of `sending` and `unknown`, the
// attempt, so a worker that was overtaken gets null and records nothing.
//
// What the table does not check is refused here, with a `JournalError`:
// - a column a move may not write (`SET_COLUMNS`), and one it must give;
// - an end (`refused`, `failed`, `cancelled`) of a row that is half done, unless its finished steps
//   were counted first (`partial: false`): money that was already raised must not stop counting;
// - a cancelled account cap that the platform may already hold (`isCapUnderWay`);
// - a step that was about to leave and is in doubt: such a row goes to `ready`, `waiting` or
//   `failed` only when the caller gives `open_step: null`, which says that the answer or the
//   read-back settled it, or that the step may be sent twice (a pause);
// - `steps` that forget a finished step, which would then be sent again.
//
// `action`, `basis` and `reason` are opaque here: their types are the kernel's (`@erp/ads`).
import type { Actor, Json, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { commitUnless, NoChange } from '../accounts/rows.ts';

export const CHANGE_STATES = [
  'proposed',
  'waiting',
  'ready',
  'sending',
  'unknown',
  'applied',
  'failed',
  'refused',
  'cancelled',
] as const;
export type ChangeState = (typeof CHANGE_STATES)[number];

const list = (...states: ChangeState[]): readonly ChangeState[] => Object.freeze(states);

/** Every allowed move, by the state it starts from; `new` is a row not written yet. */
export const TRANSITIONS: Readonly<Record<ChangeState | 'new', readonly ChangeState[]>> =
  Object.freeze({
    new: list('proposed', 'ready', 'waiting'),
    proposed: list('ready', 'cancelled'),
    waiting: list('ready', 'cancelled'),
    ready: list('sending', 'waiting', 'refused', 'proposed', 'cancelled'),
    // `ready` only for `again`; `waiting` only for the reasons of `WAITS_AFTER_SENDING`.
    sending: list('applied', 'failed', 'unknown', 'ready', 'waiting'),
    unknown: list('applied', 'ready', 'failed', 'waiting'),
    applied: list(),
    // Set back, by those of `SETS_BACK` only.
    failed: list('ready'),
    refused: list('ready'),
    cancelled: list('ready'),
  });

/** Whether a row may move from `from` (null: a new row) to `to`. */
export function mayMove(from: ChangeState | null, to: ChangeState): boolean {
  return TRANSITIONS[from ?? 'new'].includes(to);
}

/** Why a change waits. A later track adds its reason here, one a line. */
export const WAIT_REASONS = [
  'parent',
  'exposure',
  'edit_rate',
  'limit',
  'funds',
  'stale',
  'account',
  'month_turn',
  // A check of `CLAIM_CHECKS` threw: nobody knows whether it would have held the change.
  'check_failed',
] as const;
export type WaitReason = (typeof WAIT_REASONS)[number];

/** Why a change was cancelled. A later track adds its reason here, one a line. */
export const CANCEL_REASONS = [
  // A stop of the tenant or the account.
  'stopped',
  // The plan has a newer version without it.
  'plan_moved_on',
  // Staff said no to a proposal.
  'rejected',
  // A proposal nobody decided in time.
  'expired',
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** Who decided a move: the kinds of the kernel's basis, the tenant, or our own workers. */
export const DECIDERS = [
  'plan',
  'policy',
  'staff',
  'undo',
  'test',
  'runner',
  'safety',
  'tenant',
  'system',
] as const;
export type Decider = (typeof DECIDERS)[number];

/** How often a read-back may find a change not done before it is given up. */
export const UNAPPLIED_LIMIT = 5;

const ENDED = list('failed', 'refused', 'cancelled');
const IN_FLIGHT = list('sending', 'unknown');
const CANCELLABLE = list('proposed', 'waiting', 'ready');
const WAITS_AFTER_SENDING: readonly WaitReason[] = ['account', 'edit_rate'];
/** Who sets a row back that has ended; `safety` a safety change only. */
const SETS_BACK: readonly Decider[] = ['plan', 'staff', 'runner', 'safety'];

/** A row of `tenant.ads_changes`. */
export type ChangeRow = {
  tenant_id: string;
  id: string;
  account_id: string;
  plan_id: string | null;
  change_key: string;
  action: Json;
  basis: Json;
  reason: Json;
  raising: boolean;
  state: ChangeState;
  wait_reason: WaitReason | null;
  cancel_reason: CancelReason | null;
  attempt: number;
  unapplied: number;
  first_sent_at: Date | null;
  sent_at: Date | null;
  read_back_at: Date | null;
  missing_reads: number;
  next_at: Date | null;
  steps: Json[];
  partial: boolean;
  open_step: { key: string; at: string } | null;
  joined_to: string | null;
  guard: Json;
  before: Json;
  external_id: string | null;
  error: Json;
  error_message: string | null;
  noted: Json;
  need: string | null;
  need_who: 'tenant' | 'staff' | null;
  need_since: Date | null;
  holds_account: boolean;
  approved_by: string | null;
  approved_at: Date | null;
  decided_by_staff: string | null;
  undo_of: string | null;
  created_at: Date;
  updated_at: Date;
};

/** What a caller may write with a move; which of it, `SET_COLUMNS` says. Instants are ISO texts. */
export interface ChangeSet {
  wait_reason?: WaitReason;
  cancel_reason?: CancelReason;
  next_at?: string | null;
  read_back_at?: string;
  /** The whole list, every finished step still in it. */
  steps?: readonly Json[];
  /**
   * `true`: some of it is done at the platform and some is not. `false`, only for `refused`, `failed`
   * and `cancelled`: what `settlePartial` answers after it counted what the finished steps did.
   */
  partial?: boolean;
  /** The step that was about to leave is no longer in doubt. */
  open_step?: null;
  joined_to?: string | null;
  guard?: Json;
  before?: Json;
  external_id?: string | null;
  error?: Json;
  /** The platform's words: for staff only, never in an audit row or an event. */
  error_message?: string | null;
  noted?: Json;
  /** The three together, or none. */
  need?: string | null;
  need_who?: 'tenant' | 'staff' | null;
  need_since?: string | null;
  /** Only in `waiting`, with a need. */
  holds_account?: boolean;
  approved_by?: string;
  approved_at?: string;
  decided_by_staff?: string;
}
type SetColumn = keyof ChangeSet;

const COLUMN_TYPES: Readonly<Record<SetColumn, string>> = {
  wait_reason: 'text',
  cancel_reason: 'text',
  next_at: 'timestamptz',
  read_back_at: 'timestamptz',
  steps: 'jsonb',
  partial: 'boolean',
  open_step: 'jsonb',
  joined_to: 'uuid',
  guard: 'jsonb',
  before: 'jsonb',
  external_id: 'text',
  error: 'jsonb',
  error_message: 'text',
  noted: 'jsonb',
  need: 'text',
  need_who: 'text',
  need_since: 'timestamptz',
  holds_account: 'boolean',
  approved_by: 'uuid',
  approved_at: 'timestamptz',
  decided_by_staff: 'uuid',
};

const NEED: readonly SetColumn[] = ['need', 'need_who', 'need_since'];
const ANSWER: readonly SetColumn[] = ['steps', 'noted', 'error_message'];
/** Per target state, the columns a move must give and those it may give; any other is refused. */
export const SET_COLUMNS: Readonly<
  Record<ChangeState, { must: readonly SetColumn[]; may: readonly SetColumn[] }>
> = {
  proposed: { must: [], may: ['guard'] },
  waiting: {
    must: ['wait_reason', 'next_at'],
    may: [
      ...ANSWER,
      'error',
      'guard',
      'partial',
      'open_step',
      'read_back_at',
      ...NEED,
      'holds_account',
    ],
  },
  ready: {
    must: [],
    may: [
      ...ANSWER,
      'error',
      'partial',
      'open_step',
      'read_back_at',
      'next_at',
      'approved_by',
      'approved_at',
      'decided_by_staff',
    ],
  },
  sending: { must: [], may: ['guard', 'before', 'joined_to'] },
  unknown: { must: [], may: [...ANSWER, 'error', 'partial', 'next_at'] },
  applied: { must: [], may: ['steps', 'noted', 'external_id', 'read_back_at'] },
  failed: {
    must: ['error'],
    may: [...ANSWER, 'partial', 'open_step', 'read_back_at', ...NEED, 'holds_account'],
  },
  refused: { must: [], may: ['guard', 'error', 'partial'] },
  cancelled: { must: ['cancel_reason'], may: ['partial', 'decided_by_staff'] },
};

/** A move the journal does not allow. Holds the two states and a fixed text, no data of the row. */
export class JournalError extends Error {
  readonly from: ChangeState | null;
  readonly to: ChangeState;
  constructor(from: ChangeState | null, to: ChangeState, why = 'there is no such transition') {
    super(`a change cannot move from ${from ?? 'new'} to ${to}: ${why}`);
    this.name = 'JournalError';
    this.from = from;
    this.to = to;
  }
}

/** Whether the change is of basis `safety`: a stop or a pause of the watchdog. */
export function isSafety(row: Pick<ChangeRow, 'basis'>): boolean {
  return member(row.basis, 'kind') === 'safety';
}

/**
 * Whether the platform may already hold a new account cap that this change has not finished: it is
 * then read back and ended, never cancelled, and no second cap is asked for. False once it ended.
 */
export function isCapUnderWay(
  row: Pick<ChangeRow, 'action' | 'state' | 'steps' | 'open_step'>,
): boolean {
  if (row.state === 'applied' || ENDED.includes(row.state)) return false;
  if (member(row.action, 'kind') !== 'set_account_cap') return false;
  return row.open_step?.key === 'cap' || row.steps.some((step) => member(step, 'key') === 'cap');
}

function member(value: Json, name: string): Json | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value[name];
}

// The same two questions inside a statement. Neither is ever null.
const IS_SAFETY = `(basis->>'kind' is not distinct from 'safety')`;
const HAS_CAP_STEP = `(action->>'kind' is not distinct from 'set_account_cap'
  and (open_step->>'key' is not distinct from 'cap' or steps @> '[{"key":"cap"}]'))`;

export interface MoveInput {
  id: string;
  /** The state, or the states, the caller found the row in. */
  from: ChangeState | readonly ChangeState[];
  to: ChangeState;
  /** The attempt of the caller's claim: required out of `sending` and `unknown`. */
  attempt?: number;
  set: ChangeSet;
  by: Decider;
  now: string;
}

/** Given columns, without those whose value is undefined. */
const given = (set: ChangeSet) =>
  (Object.keys(set) as SetColumn[]).filter((column) => set[column] !== undefined);
const has = (set: ChangeSet, column: SetColumn) => (set[column] ?? null) !== null;

/** Refuses a move that is wrong whatever the row holds. */
function checkInput(
  input: Pick<MoveInput, 'to' | 'set' | 'by' | 'attempt'>,
  from: readonly ChangeState[],
): void {
  const { to, set, by } = input;
  if (from.length === 0) throw new JournalError(null, to, 'a new row is written, not moved');
  for (const one of from) if (!mayMove(one, to)) throw new JournalError(one, to);
  const refuse = (why: string) => new JournalError(from[0] as ChangeState, to, why);

  if (!DECIDERS.includes(by)) throw refuse('nobody of that name decides');
  if (from.some((one) => ENDED.includes(one)) && !SETS_BACK.includes(by)) {
    throw refuse(`${by} sets no change back`);
  }
  const { attempt } = input;
  if (attempt === undefined) {
    if (from.some((one) => IN_FLIGHT.includes(one))) throw refuse('the attempt is missing');
  } else if (!Number.isInteger(attempt) || attempt < 1) {
    throw refuse('the attempt is not one of a claim');
  }

  const { must, may } = SET_COLUMNS[to];
  for (const column of Object.keys(set) as SetColumn[]) {
    if (!must.includes(column) && !may.includes(column)) {
      throw refuse(`it may not set ${String(column).slice(0, 40)}`);
    }
  }
  for (const column of must) if (!has(set, column)) throw refuse(`${column} is missing`);

  if (to === 'waiting') {
    if (!WAIT_REASONS.includes(set.wait_reason as WaitReason)) throw refuse('no such wait reason');
    if (
      from.some((one) => IN_FLIGHT.includes(one)) &&
      !WAITS_AFTER_SENDING.includes(set.wait_reason as WaitReason)
    ) {
      throw refuse('what was sent waits for the account or the edit rate only');
    }
  }
  if (to === 'cancelled' && !CANCEL_REASONS.includes(set.cancel_reason as CancelReason)) {
    throw refuse('no such cancel reason');
  }
  // Approved, never by itself (Q41.1150): a proposal needs the person and the time.
  if (has(set, 'approved_by') !== has(set, 'approved_at')) {
    throw refuse('approved_by and approved_at go together');
  }
  if (from.includes('proposed') && to === 'ready' && !has(set, 'approved_by')) {
    throw refuse('nobody approved it');
  }
  const needs = NEED.filter((column) => has(set, column)).length;
  if (needs !== 0 && needs !== NEED.length) throw refuse('a need has three columns');
  if (set.holds_account === true && (to !== 'waiting' || needs === 0)) {
    throw refuse('only a waiting change with a need holds the account');
  }
  if (set.partial !== undefined && set.partial === ENDED.includes(to)) {
    throw refuse(`partial may not be ${set.partial}`);
  }
  if (set.open_step !== undefined && set.open_step !== null) {
    throw refuse('open_step is written by noteOpenStep');
  }
  if (set.steps !== undefined && !Array.isArray(set.steps)) throw refuse('steps is a list');
}

/** Collects the parameters of a statement; answers the placeholder with its type. */
type Bind = (value: unknown, type: string) => string;
function binder(params: unknown[]): Bind {
  return (value, type) => {
    params.push(type === 'jsonb' && value !== null ? JSON.stringify(value) : value);
    return `$${params.length}::${type}`;
  };
}

/** Belongs to the state it was written in: every move clears it, unless it gives it again. */
const CLEARED = {
  wait_reason: 'null',
  cancel_reason: 'null',
  next_at: 'null',
  external_id: 'null',
  error: 'null',
  error_message: 'null',
  need: 'null',
  need_who: 'null',
  need_since: 'null',
  holds_account: 'false',
};
const WAS_ENDED = `state in ('failed', 'refused', 'cancelled')`;

/** The assignments of a move to `to`. In them a column's name is its value before the move. */
function assignments(
  { to, set, now }: Pick<MoveInput, 'to' | 'set'> & { now?: string },
  unapplied: number | null,
  bind: Bind,
): string {
  const out: Record<string, string> = { ...CLEARED };
  // The step in doubt is what the read-back asks for, so it goes along into `unknown` only.
  if (to !== 'unknown') out.open_step = 'null';
  // What was half done is done.
  if (to === 'applied') out.partial = 'false';
  // A person has to say yes (again).
  if (to === 'proposed') Object.assign(out, { approved_by: 'null', approved_at: 'null' });
  if (to === 'ready') {
    // Set back, it starts anew: five tries, no approval of before, not sent. `attempt`,
    // `first_sent_at` and the finished steps stay.
    out.unapplied = `case when ${WAS_ENDED} then 0 else unapplied end`;
    for (const column of ['sent_at', 'approved_by', 'approved_at']) {
      out[column] = `case when ${WAS_ENDED} then null else ${column} end`;
    }
  }
  if (to === 'sending') {
    const at = bind(now ?? null, 'timestamptz');
    // The reads that found nothing were about the request before this one.
    Object.assign(out, { missing_reads: '0', read_back_at: 'null', joined_to: 'null' });
    Object.assign(out, { attempt: 'attempt + 1', sent_at: at });
    out.first_sent_at = `coalesce(first_sent_at, ${at})`;
  }
  if (unapplied !== null) out.unapplied = bind(unapplied, 'integer');
  for (const column of given(set)) out[column] = bind(set[column], COLUMN_TYPES[column]);
  const columns = Object.entries(out).map(([column, value]) => `${column} = ${value}`);
  return [`state = '${to}'`, 'updated_at = now()', ...columns].join(', ');
}

/** What the row itself must hold for this move, and what is wrong when it does not. */
function rowRules({ to, set, by }: MoveInput, bind: Bind): { sql: string; why: string }[] {
  const rules: { sql: string; why: string }[] = [];
  const rule = (sql: string, why: string) => rules.push({ sql, why });
  if ((ENDED.includes(to) || to === 'proposed') && set.partial === undefined) {
    rule('not partial', 'it is half done and its finished steps are not counted');
  }
  if (to === 'cancelled') rule(`not ${HAS_CAP_STEP}`, 'the platform may already hold the new cap');
  if (to === 'proposed') rule('sent_at is null', 'it was sent before');
  if (to === 'ready' && by === 'safety') {
    rule(`(not ${WAS_ENDED} or ${IS_SAFETY})`, 'safety sets back safety changes only');
  }
  if (['ready', 'waiting', 'failed'].includes(to) && set.open_step === undefined) {
    rule('open_step is null', 'its last step is in doubt');
  }
  if (set.steps !== undefined) {
    rule(
      `not exists (select 1 from jsonb_array_elements(steps) old
         where old->'key' is not null and not exists (
           select 1 from jsonb_array_elements(${bind(set.steps, 'jsonb')}) new
            where new->'key' = old->'key'))`,
      'a finished step is missing from steps',
    );
  }
  return rules;
}

/**
 * Moves one change of this tenant and answers its row as it is now. Null: no such change, or
 * another worker was first (it is in another state, or was claimed again). Throws `JournalError`
 * for a move that is not allowed; then nothing was written.
 */
export function moveChange(tx: TenantWriteTx, input: MoveInput): Promise<ChangeRow | null> {
  return move(tx, input, null);
}

async function move(
  tx: TenantWriteTx,
  input: MoveInput,
  unapplied: number | null,
): Promise<ChangeRow | null> {
  const { id, to } = input;
  const from = typeof input.from === 'string' ? [input.from] : input.from;
  checkInput(input, from);

  const where = (bind: Bind) => {
    const found = [
      `tenant_id = ${bind(tx.tenantId, 'uuid')}`,
      `id = ${bind(id, 'uuid')}`,
      `state = any(${bind(from, 'text[]')})`,
    ];
    if (input.attempt !== undefined) found.push(`attempt = ${bind(input.attempt, 'integer')}`);
    return { found: found.join(' and '), rules: rowRules(input, bind) };
  };

  const params: unknown[] = [];
  const bind = binder(params);
  const { found, rules } = where(bind);
  const values = assignments(input, unapplied, bind);
  const [row] = await tx.query<ChangeRow>(
    `update tenant.ads_changes set ${values}
      where ${[found, ...rules.map(({ sql }) => sql)].join(' and ')}
      returning *`,
    params,
  );
  if (row !== undefined) return row;
  if (rules.length === 0) return null;

  // Not ours any more, or a rule of the row? The second must never look like the first.
  const again: unknown[] = [];
  const asked = where(binder(again));
  const [held] = await tx.query<Record<string, unknown> & { state: ChangeState }>(
    `select state, ${asked.rules.map(({ sql }, n) => `${sql} as rule_${n}`).join(', ')}
       from tenant.ads_changes where ${asked.found}`,
    again,
  );
  if (held === undefined) return null;
  const broken = asked.rules.find((_, n) => held[`rule_${n}`] === false);
  if (broken !== undefined) throw new JournalError(held.state, to, broken.why);
  return null;
}

/** The form of the codes of this part; a platform's sentence never has it. */
const CODE = /^[a-z][a-z0-9_]{0,39}$/;

/**
 * `moveChange` in a change of its own: the audit row `advertising.change.<to>` with the two states,
 * the account, a reason code and who decided, and the event `advertising.change.changed`. The reason
 * is that of the move (why it waits, was cancelled or failed), else the change's own. Null, and
 * nothing written, when another worker was first.
 */
export async function moveOne(
  db: TenantDb,
  actor: Actor,
  input: Omit<MoveInput, 'from'> & { from: ChangeState },
): Promise<ChangeRow | null> {
  const { id, from, to, set, by } = input;
  return commitUnless<ChangeRow, null>(db, {
    actor,
    action: `advertising.change.${to}`,
    object: { kind: 'ads_change', id: id.toLowerCase() },
    // The caller decided who may; a worker has nobody to ask.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const row = await moveChange(tx, input);
      if (row === null) throw new NoChange(null);
      return row;
    },
    audit: (row) => {
      const reason = [
        set.wait_reason,
        set.cancel_reason,
        member(set.error ?? null, 'code'),
        member(row.reason, 'code'),
      ].find((code) => typeof code === 'string' && CODE.test(code));
      return { from, to, accountId: row.account_id, reason: reason ?? null, by };
    },
    events: (row) => [{ topic: 'advertising.change.changed', payload: { changeId: row.id, to } }],
  });
}

/**
 * Whether the claim with this number still owns the change: asked before each step. False once the
 * row left `sending`, also into `unknown`, where the read-back has taken over.
 */
export async function stillMine(tx: TenantReadTx, id: string, attempt: number): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.ads_changes
      where tenant_id = $1::uuid and id = $2::uuid and state = 'sending' and attempt = $3::integer`,
    [tx.tenantId, id, attempt],
  );
  return rows.length === 1;
}

/**
 * Notes the changing step that is about to be sent, so that a lost answer can be read back. Null:
 * the change is no longer ours, and nothing may be sent. Throws when a step before it is still open,
 * because its doubt would be forgotten: who records a step, or learns that nothing left, sets
 * `open_step` null first.
 */
export async function noteOpenStep(
  tx: TenantWriteTx,
  input: { id: string; attempt: number; key: string; at: string },
): Promise<ChangeRow | null> {
  const [row] = await tx.query<ChangeRow>(
    `update tenant.ads_changes set open_step = $4::jsonb, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and state = 'sending' and attempt = $3::integer
        and open_step is null
      returning *`,
    [tx.tenantId, input.id, input.attempt, JSON.stringify({ key: input.key, at: input.at })],
  );
  if (row !== undefined) return row;
  if (await stillMine(tx, input.id, input.attempt)) {
    throw new JournalError('sending', 'sending', 'its last step is in doubt');
  }
  return null;
}

/**
 * Sets a change that ended back to `ready`: by a newer plan version, by staff, by the runner of a
 * later day, or a safety change by `safety`. It gets five tries again and no approval of before.
 */
export function setBack(
  tx: TenantWriteTx,
  input: { id: string; by: 'plan' | 'staff' | 'runner' | 'safety'; now: string; set?: ChangeSet },
): Promise<ChangeRow | null> {
  return moveChange(tx, { ...input, from: ENDED, to: 'ready', set: input.set ?? {} });
}

/** Whether the next read-back that finds this change not done ends it: settle it first if partial. */
export function endsUnapplied(row: Pick<ChangeRow, 'basis' | 'unapplied'>): boolean {
  return !isSafety(row) && row.unapplied + 1 >= UNAPPLIED_LIMIT;
}

/**
 * Records that a read-back found the change not done: back to `ready` with the same key, or, the
 * fifth time, `failed` with `gave_up`. A safety change is neither counted nor ended. Never called
 * for an `again`, a wait or a paced request. `partial` in `set`: true when some of it is done now;
 * false when `endsUnapplied` said that this ends it and `settlePartial` counted its steps. Null: the
 * change is no longer ours. Throws for one still `sending`: its worker may be about to send, so it
 * goes to `unknown` first, and out of `sending` only an `again` leads to `ready` (Q41.1150).
 */
export async function noteUnapplied(
  tx: TenantWriteTx,
  input: {
    id: string;
    attempt: number;
    now: string;
    set?: Pick<ChangeSet, 'steps' | 'noted' | 'partial' | 'read_back_at'>;
  },
): Promise<ChangeRow | null> {
  const [row] = await tx.query<ChangeRow>(
    `select * from tenant.ads_changes
      where tenant_id = $1::uuid and id = $2::uuid and state = any($3::text[])
        and attempt = $4::integer
      for update`,
    [tx.tenantId, input.id, IN_FLIGHT, input.attempt],
  );
  if (row === undefined) return null;
  if (row.state !== 'unknown') {
    throw new JournalError(row.state, 'ready', 'only a change in doubt is read back');
  }
  const { partial, ...rest } = input.set ?? {};
  const base = { id: row.id, from: row.state, attempt: input.attempt, now: input.now } as const;
  const set = { ...rest, open_step: null };
  const unapplied = isSafety(row) ? row.unapplied : row.unapplied + 1;
  if (!endsUnapplied(row)) {
    const half = partial ? { partial } : {};
    return move(tx, { ...base, to: 'ready', by: 'system', set: { ...set, ...half } }, unapplied);
  }
  const settled = partial === undefined ? {} : { partial };
  const error = { code: 'gave_up' };
  return move(
    tx,
    { ...base, to: 'failed', by: 'system', set: { ...set, ...settled, error } },
    unapplied,
  );
}

/**
 * Cancels what has not left: `proposed`, `waiting` and `ready` changes of the tenant, or of one
 * account or plan, but never a safety change, one that is half done or a cap under way. Answers the
 * ids. The caller holds the lock on `ads_settings` and writes the audit row and the event.
 */
export async function cancelOpen(
  tx: TenantWriteTx,
  input: {
    accountId?: string;
    planId?: string;
    /** Said aloud at every call: a pause is never taken away with the rest. */
    exceptSafety: true;
    by: Decider;
    /** `stopped` when absent. */
    reason?: CancelReason;
  },
): Promise<string[]> {
  const params: unknown[] = [];
  const bind = binder(params);
  const set = { cancel_reason: input.reason ?? 'stopped' } as const;
  checkInput({ to: 'cancelled', set, by: input.by }, CANCELLABLE);
  const found = [
    `tenant_id = ${bind(tx.tenantId, 'uuid')}`,
    `state = any(${bind(CANCELLABLE, 'text[]')})`,
    'not partial',
    `not ${IS_SAFETY}`,
    `not ${HAS_CAP_STEP}`,
  ];
  if (input.accountId !== undefined) found.push(`account_id = ${bind(input.accountId, 'uuid')}`);
  if (input.planId !== undefined) found.push(`plan_id = ${bind(input.planId, 'uuid')}`);
  return updateAll(tx, assignments({ to: 'cancelled', set }, null, bind), found, params);
}

/**
 * Makes the waiting changes with these reasons due now, of the tenant or of one account, and answers
 * their ids. Called after a complete read.
 */
export async function wakeWaiting(
  tx: TenantWriteTx,
  input: { reasons: readonly WaitReason[]; accountId?: string; now: string },
): Promise<string[]> {
  const params: unknown[] = [];
  const bind = binder(params);
  const found = [
    `tenant_id = ${bind(tx.tenantId, 'uuid')}`,
    `state = 'waiting'`,
    `wait_reason = any(${bind(input.reasons, 'text[]')})`,
  ];
  if (input.accountId !== undefined) found.push(`account_id = ${bind(input.accountId, 'uuid')}`);
  const next = `next_at = ${bind(input.now, 'timestamptz')}, updated_at = now()`;
  return updateAll(tx, next, found, params);
}

/**
 * Updates the rows found, locked in the order of their ids (Q41.1151); answers the ids in order. The
 * first parameter is the tenant. The ids are found once, as an array: see `core/keep.ts`.
 */
async function updateAll(
  tx: TenantWriteTx,
  values: string,
  found: readonly string[],
  params: readonly unknown[],
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `update tenant.ads_changes set ${values}
      where tenant_id = $1::uuid and id = any(array(
        select id from tenant.ads_changes where ${found.join(' and ')} order by id for update))
      returning id`,
    params,
  );
  return rows.map(({ id }) => id).sort();
}
