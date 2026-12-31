// What every stage of a move shares (docs/design/part-33.md 2.10): the placement as it is under its
// row lock, the one way a stage writes, the fence, and how many rows one change takes.
//
// A stage is a function that is called again and again. It decides on the placement read under the
// lock and never on what it read before, so a run that was killed at any point, or a second run beside
// it, goes on from what is committed and repeats nothing.
import { isDeepStrictEqual } from 'node:util';
import {
  type Actor,
  type Commit,
  commitChange,
  commitFenced,
  type Fenced,
  FenceNotGrantedError,
  fieldColumn,
  GeneratedPlanError,
  isWriteHeldUp,
  type JsonObject,
  type OutboxEvent,
  parseTypeTablePlan,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  TransactionTimeoutError,
  type TypeTablePlan,
} from '@erp/db';
import type { ColumnKind, FieldDef, RecordTypeDef } from '../contract.ts';
import type { FillBudget } from '../index-fill.ts';
import { isOfKind, TYPE_OF_KIND } from '../store/placement.ts';
import type { ColumnState, PlacementState } from './decide.ts';
import { type MoveProgress, progressOf } from './progress.ts';
import { type MovePair, movePair } from './sql.ts';

export interface MoveContext {
  db: TenantDb;
  /** The json type as the published configuration has it. */
  type: RecordTypeDef;
  actor: Actor;
  /**
   * How a change is committed; `commitChange` on `db` unless given. Never the `ctx.commit` of a job:
   * it records the job's event as done with its first change, and a continuation of the same event
   * would then be skipped.
   */
  commit?: Commit<MoveOutcome>;
  budget: FillBudget;
  /** The clock of the times a stage writes; the database's own unless given. */
  now?: () => Date;
}

/** What a stage answers. */
export interface MoveSlice {
  /** The stage has work left and is to be called again. */
  more: boolean;
  /**
   * The slice ended because a write waited too long for the tenant's locks (the swap of a tenant
   * restore holds them for as long as it takes). Nothing of that write ran and the move did not fail.
   */
  heldUp?: true;
}

/** `last_error` of a placement: a code and ids, never a value or the text of an error. */
export interface MoveError {
  code:
    | 'value_not_castable'
    | 'plan_mismatch'
    | 'check_failed'
    | 'vacuum_waiting'
    | 'window_timeout'
    | 'window_waiting'
    | 'table_cap'
    | 'unknown_type';
  recordId?: string;
  fieldId?: string;
}

/** The placement as read under its row lock. */
export interface MovePlacement {
  state: PlacementState;
  table: string | null;
  plan: unknown;
  progress: MoveProgress;
  lastError: unknown;
  /** `copy_started_at`, as the database writes a time. */
  copyStartedAt: string | null;
  /** `switch_started_at`, ISO 8601 with microseconds: it names one window. */
  switchStartedAt: string | null;
  /** `moved_at` and `cleaned_at`, ISO 8601. */
  movedAt: string | null;
  cleanedAt: string | null;
  failedWindows: number;
}

/** What a stage writes on the placement, and what it counted. */
export interface MoveWrite {
  /** `copied`: a batch of records, copied or compared; `changed`: the move itself went on. */
  event: 'copied' | 'changed';
  /** The states the placement passes in this change, in order; the last one stays. */
  to?: readonly PlacementState[];
  progress?: MoveProgress;
  /** The plan with the columns that were asked for. */
  plan?: TypeTablePlan;
  /** Null clears it; absent leaves it. */
  lastError?: MoveError | null;
  /** Sets `copy_started_at`. */
  copyStarted?: true;
  /** Sets `ready_at`. */
  ready?: true;
  /** Sets `switch_started_at`. */
  switchStarted?: true;
  /**
   * Sets `moved_at` and empties `cleaned_at`: a type that was cleaned, moved back and moves again has
   * left new rows behind.
   */
  moved?: true;
  /** Sets `cleaned_at`. */
  cleaned?: true;
  /** Absent leaves it. */
  failedWindows?: number;
  /** Events beside the one of the change itself. */
  events?: readonly OutboxEvent[];
  /**
   * What the change did, for the audit row and the event. Every number is a member of its own, so
   * that `auditDetailsFor` can cut it for a reader of a part of the type.
   */
  counts: Readonly<Record<string, number>>;
}

export interface MoveOutcome {
  /** False: nothing was written, not even an audit row. */
  wrote: boolean;
  /** The placement after the change; null when the type has none. */
  at: MovePlacement | null;
}

export interface MoveStage {
  /** The audit action is `recordTypeMoves.<name>`. */
  name: string;
  /** The states the stage works in; in any other it writes nothing. */
  from: readonly PlacementState[];
  /**
   * The stage works in a tenant that is not `split` too: only for one that ends a move and touches no
   * record that is served.
   */
  anyLayout?: true;
}

/** Does the work of a stage behind the lock; null when there is nothing to write. */
export type MoveApply = (tx: TenantWriteTx, at: MovePlacement) => Promise<MoveWrite | null>;

/** The tenant's records are not in the split layout, where alone changes are noted. */
export class MoveNotSplitError extends Error {
  readonly code = 'MOVE_NOT_SPLIT';
  constructor(readonly tenantId: string) {
    super(`the records of tenant ${tenantId} are not in the split layout: no type of it moves`);
    this.name = 'MoveNotSplitError';
  }
}

/** Up to this many columns a batch has its full size. */
const FULL_BATCH_COLUMNS = 50;

/**
 * How many rows one change takes when a type of few columns takes `base`. The time grows with the
 * square of the columns: 1,000 rows take 0.19 s at 50 filled columns and 7.5 s at 400, with 10 s for
 * a statement and 5 s for a transaction (docs/DECISIONS.md, TS10BS04).
 */
export function batchFor(columns: number, base: number): number {
  if (columns <= FULL_BATCH_COLUMNS) return base;
  return Math.max(50, Math.floor(base * (FULL_BATCH_COLUMNS / columns) ** 2));
}

// ---------- the placement and its columns ----------

/** The same text in every session, whatever its time zone. */
const isoTime = (column: string): string =>
  `to_char(p.${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const TIMES = `${isoTime('switch_started_at')} as "switchStartedAt",
       ${isoTime('moved_at')} as "movedAt", ${isoTime('cleaned_at')} as "cleanedAt"`;
const READ_PLACEMENT = `select p.state, p.table_name as "table", p.plan, p.progress,
       p.last_error as "lastError", p.copy_started_at::text as "copyStartedAt",
       ${TIMES}, p.failed_windows as "failedWindows"
  from tenant.record_type_placements p
 where p.tenant_id = $1::uuid and p.type_id = $2::uuid`;

type PlacementRow = Omit<MovePlacement, 'progress'> & { progress: unknown };

/** The placement as it is now, for a look that decides nothing: a stage reads it under its lock. */
export async function readPlacement(
  tx: TenantReadTx,
  typeId: string,
  lock: '' | ' for update' = '',
): Promise<MovePlacement | null> {
  const [row] = await tx.query<PlacementRow & Record<string, unknown>>(READ_PLACEMENT + lock, [
    tx.tenantId,
    typeId,
  ]);
  return row ? { ...row, progress: progressOf(row.progress) } : null;
}

export interface LiveColumn {
  fieldId: string;
  kind: ColumnKind;
}

/** The columns of the type's table that hold every value: those whose row is `live`. */
export function liveColumns(tx: TenantReadTx, typeId: string): Promise<LiveColumn[]> {
  return tx.query<LiveColumn & Record<string, unknown>>(
    `select c.field_id::text as "fieldId", c.kind
       from tenant.record_type_columns c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid and c.state = 'live'
      order by c.field_id`,
    [tx.tenantId, typeId],
  );
}

export interface ColumnRow extends LiveColumn {
  state: ColumnState;
  indexState: 'none' | 'requested' | 'ready' | 'failed';
  /** When the row last changed, ISO 8601. */
  updatedAt: string;
}

/** Every column row of the type. */
export function columnRows(tx: TenantReadTx, typeId: string): Promise<ColumnRow[]> {
  return tx.query<ColumnRow & Record<string, unknown>>(
    `select c.field_id::text as "fieldId", c.kind, c.state, c.index_state as "indexState",
            to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "updatedAt"
       from tenant.record_type_columns c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid
      order by c.field_id`,
    [tx.tenantId, typeId],
  );
}

/** True when every column of the plan is among `live`; a plan that cannot be read is never whole. */
export function planIsLive(plan: unknown, live: readonly LiveColumn[]): boolean {
  const have = new Set(live.map((c) => c.fieldId));
  try {
    return parseTypeTablePlan(plan).columns.every((c) => have.has(c.fieldId));
  } catch (error) {
    if (error instanceof GeneratedPlanError) return false;
    throw error;
  }
}

/**
 * The two sides of the move of `type`. The target has exactly the live columns, from their rows and
 * not from the configuration: a field that a rollback took out of the configuration still gets its
 * value into its column, or it would look lost when the field is published again. A field of the
 * configuration that took a type of another kind than its column stays in `extra` (`MovePair.kept`),
 * as the store saves it on a moved type (`madeAs`).
 */
export async function pairOf(
  tx: TenantReadTx,
  type: RecordTypeDef,
  at: MovePlacement,
  live: readonly LiveColumn[],
): Promise<MovePair> {
  if (at.table === null) throw new Error(`the placement of record type ${type.id} names no table`);
  const kinds = new Map(live.map((c) => [c.fieldId, c.kind]));
  const asColumn = (fieldId: string, kind: ColumnKind): FieldDef => ({
    id: fieldId,
    key: fieldId,
    type: TYPE_OF_KIND[kind],
  });
  const known = new Set(type.fields.map((f) => f.id));
  const kept = new Set<string>();
  const fields = [
    ...type.fields.map((field) => {
      const kind = kinds.get(field.id);
      if (kind === undefined || isOfKind(field, kind)) return field;
      kept.add(field.id);
      return asColumn(field.id, kind);
    }),
    ...live.filter((c) => !known.has(c.fieldId)).map((c) => asColumn(c.fieldId, c.kind)),
  ];
  return movePair(
    tx,
    { ...type, fields },
    {
      ...type,
      storage: 'table',
      table: at.table,
      fields: fields.map((f) => (kinds.has(f.id) ? { ...f, column: fieldColumn(f.id) } : f)),
    },
    kept,
  );
}

/** The time of the clock of `ctx`. */
export async function timeOf(ctx: MoveContext, tx: TenantReadTx): Promise<Date> {
  if (ctx.now) return ctx.now();
  const [row] = await tx.query<{ now: string }>(
    `select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now`,
  );
  if (!row) throw new Error('timeOf: no answer');
  return new Date(row.now);
}

// ---------- writing ----------

/** Ends a change that has nothing to write: thrown in its `apply`, so not even an audit row stays. */
class NothingToWrite extends Error {
  constructor(readonly outcome: MoveOutcome) {
    super('nothing to write');
    this.name = 'NothingToWrite';
  }
}

/** Writes `write` on the locked placement; the placement as it is then. */
async function writePlacement(
  ctx: MoveContext,
  tx: TenantWriteTx,
  at: MovePlacement,
  write: MoveWrite,
): Promise<MovePlacement> {
  const states = write.to ?? [];
  const next: MovePlacement = {
    ...at,
    state: states.at(-1) ?? at.state,
    progress: write.progress ?? at.progress,
    plan: write.plan ?? at.plan,
    lastError: write.lastError === undefined ? at.lastError : write.lastError,
    failedWindows: write.failedWindows ?? at.failedWindows,
  };
  const same =
    next.state === at.state &&
    write.plan === undefined &&
    write.copyStarted === undefined &&
    write.ready === undefined &&
    write.switchStarted === undefined &&
    write.moved === undefined &&
    write.cleaned === undefined &&
    next.failedWindows === at.failedWindows &&
    isDeepStrictEqual(next.progress, at.progress) &&
    isDeepStrictEqual(next.lastError, at.lastError);
  if (same) {
    // Records alone, or nothing at all. An update of the same values would raise `rev` for nothing.
    if (Object.values(write.counts).some((n) => n > 0)) return at;
    throw new NothingToWrite({ wrote: false, at });
  }
  const key = [tx.tenantId, ctx.type.id];
  for (const state of states.slice(0, -1)) {
    await tx.query(
      `update tenant.record_type_placements set state = $3
        where tenant_id = $1::uuid and type_id = $2::uuid`,
      [...key, state],
    );
  }
  // The switch takes the time of the clock: `now()` is from before the wait for the locks, and a
  // window is stale so long after it began.
  const [written] = await tx.query<
    Pick<MovePlacement, 'switchStartedAt' | 'movedAt' | 'cleanedAt'> & Record<string, unknown>
  >(
    `update tenant.record_type_placements p
        set state = $3, progress = $4::jsonb, last_error = $5::jsonb,
            copy_started_at = case when $6::boolean then coalesce($7::timestamptz, now())
                                   else copy_started_at end,
            ready_at = case when $8::boolean then coalesce($7::timestamptz, now())
                            else ready_at end,
            switch_started_at = case when $9::boolean then coalesce($7::timestamptz, clock_timestamp())
                                     else switch_started_at end,
            moved_at = case when $10::boolean then coalesce($7::timestamptz, now())
                            else moved_at end,
            cleaned_at = case when $13::boolean then coalesce($7::timestamptz, now())
                              when $10::boolean then null else cleaned_at end,
            failed_windows = $11::int, plan = coalesce($12::jsonb, plan)
      where tenant_id = $1::uuid and type_id = $2::uuid
      returning ${TIMES}`,
    [
      ...key,
      next.state,
      JSON.stringify(next.progress),
      next.lastError === null ? null : JSON.stringify(next.lastError),
      write.copyStarted === true,
      ctx.now?.().toISOString() ?? null,
      write.ready === true,
      write.switchStarted === true,
      write.moved === true,
      next.failedWindows,
      write.plan ? JSON.stringify(write.plan) : null,
      write.cleaned === true,
    ],
  );
  if (!written) throw new Error('writePlacement: the locked placement is gone');
  return { ...next, ...written };
}

/** Commits as `ctx` says; a change that has nothing to write is an outcome and no error. */
const commitOf =
  (ctx: MoveContext): Commit<MoveOutcome> =>
  async (change) => {
    try {
      return await (ctx.commit ?? ((c) => commitChange(ctx.db, c)))(change);
    } catch (error) {
      if (error instanceof NothingToWrite) return error.outcome;
      throw error;
    }
  };

/** The change of a stage; `before` runs first in it, ahead of the lock of the placement. */
function changeOf(
  ctx: MoveContext,
  stage: MoveStage,
  apply: MoveApply,
  before?: (tx: TenantWriteTx) => Promise<unknown>,
): Parameters<Commit<MoveOutcome>>[0] {
  // Set by `apply` for the audit row and the event. Members of the tenant can read both, so they
  // hold the type, the state, a code and numbers; the record and the field are in `last_error`.
  let detail: JsonObject = {};
  let topic = '';
  let more: readonly OutboxEvent[] = [];
  return {
    actor: ctx.actor,
    action: `recordTypeMoves.${stage.name}`,
    object: { kind: 'record_type_move', id: ctx.type.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // The trigger notes changes of `tenant.records_v2` alone: in any other layout a write beside the
      // copy would be missed.
      if (!stage.anyLayout && tx.storage.records !== 'split')
        throw new MoveNotSplitError(tx.tenantId);
      await before?.(tx);
      const at = await readPlacement(tx, ctx.type.id, ' for update');
      const write = at && stage.from.includes(at.state) ? await apply(tx, at) : null;
      if (!at || !write) throw new NothingToWrite({ wrote: false, at });
      const next = await writePlacement(ctx, tx, at, write);
      detail = {
        ...write.counts,
        ...(write.lastError ? { code: write.lastError.code } : {}),
        state: next.state,
        typeId: ctx.type.id,
      };
      topic = `recordTypeMoves.${write.event}`;
      more = write.events ?? [];
      return { wrote: true, at: next };
    },
    audit: () => detail,
    events: () => [{ topic, payload: detail }, ...more],
  };
}

/**
 * The only way a stage writes: one change with one audit row and one event. The placement is locked
 * and read first; when its state is none of the stage's, or `apply` has nothing to write, nothing
 * at all is written. Refused with `MoveNotSplitError` in a tenant that is not `split`, unless the stage
 * says `anyLayout`.
 */
export function changeMove(
  ctx: MoveContext,
  stage: MoveStage,
  apply: MoveApply,
): Promise<MoveOutcome> {
  return commitOf(ctx)(changeOf(ctx, stage, apply));
}

export type FencedMove = ({ granted: true } & Fenced<MoveOutcome>) | { granted: false };

/** Behind the exclusive lock every writer of the tenant waits: no wait there is long. */
const WAIT_BEHIND_FENCE = `select set_config('lock_timeout', '500ms', true)`;

/** The errors of a fence that did not come in time, as long as the stage's work had not begun. */
const isNotGranted = (error: unknown): boolean =>
  error instanceof FenceNotGrantedError ||
  error instanceof TransactionTimeoutError ||
  isWriteHeldUp(error) ||
  (error as { code?: unknown } | null | undefined)?.code === '57014';

/**
 * `changeMove` behind the exclusive records lock of the tenant: every write that began before has
 * ended, every later one sees what this change commits. `maxWaitMs` bounds the wait for the exclusive
 * lock; in the prologue of an app role the transaction waits for the shared one up to its statement
 * timeout, and both ends are `granted: false` with nothing changed.
 */
export async function changeFenced(
  ctx: MoveContext,
  stage: MoveStage,
  apply: MoveApply,
  { maxWaitMs }: { maxWaitMs: number },
): Promise<FencedMove> {
  let begun = false;
  const commit = commitOf(ctx);
  const change = changeOf(
    ctx,
    stage,
    (tx, at) => {
      begun = true;
      return apply(tx, at);
    },
    (tx) => tx.query(WAIT_BEHIND_FENCE),
  );
  try {
    const fenced = await commitFenced<MoveOutcome>(
      (attempt) => {
        // An attempt that ended was rolled back whole.
        begun = false;
        return commit(attempt);
      },
      change,
      { maxWaitMs },
    );
    return { granted: true, ...fenced };
  } catch (error) {
    if (!begun && isNotGranted(error)) return { granted: false };
    throw error;
  }
}

/** Runs a slice; one whose write was held up by the tenant's locks goes on later. */
export async function moveSlice(run: () => Promise<MoveSlice>): Promise<MoveSlice> {
  try {
    return await run();
  } catch (error) {
    if (isWriteHeldUp(error)) return { more: true, heldUp: true };
    throw error;
  }
}
