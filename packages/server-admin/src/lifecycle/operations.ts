// The operations on one tenant (track T11F, docs/design/part-11.md 2.9, 3.6 and 4.6): a deletion
// or an export, one row of `platform.tenant_operations`, run in slices by the lifecycle tick
// (`tick.ts`). This file holds the row's shape, its creation, its reading and its cancel, and
// the shapes a kind's runner and the tick's parts implement. At most one open (`queued` or
// `running`) operation per tenant and kind: the unique index `tenant_operations_open_idx`.
import type { FeatureKey } from '@erp/config';
import {
  AUTOMATIC_DELETION_REASON,
  authDb,
  CONTROL_PLANE_REGION,
  pausedDeletionSql,
  removalBegunSql,
  type SqlRunner,
  servedDatabaseRegions,
  servingRegion,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type RestoreGuardContext,
  registerRestoreGuard,
  restoreGuards,
} from '../restore/replay.ts';
import { lockTenant } from '../tenant-lock.ts';

export type OperationKind = 'delete' | 'export';
export type OperationState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

/** An operation as staff read it (design 4.6): the camelCase of the row, times in ISO UTC. */
export interface Operation {
  id: string;
  tenantId: string;
  kind: OperationKind;
  state: OperationState;
  requestedBy: string | null;
  reason: string | null;
  notBefore: string;
  progress: Record<string, unknown>;
  result: Record<string, unknown> | null;
  errorCode: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** What the tick holds of a claimed operation: the row with its position and its lease. */
export interface ClaimedOperation extends Operation {
  cursor: Record<string, unknown>;
  attempts: number;
  /** ISO time of the lease this holder took or last renewed. */
  leaseUntil: string;
  checkpointAt: string | null;
}

export type LifecycleErrorCode =
  | 'operation_open'
  | 'cancelled'
  | 'lease_lost'
  | 'not_cancellable'
  | 'not_closed'
  | 'not_found'
  | 'posted_unreadable'
  | 'refunds_unreadable';

/** A refusal or a stop of the lifecycle functions; `code` is what the tick reports. */
export class LifecycleError extends Error {
  readonly code: LifecycleErrorCode;
  constructor(code: LifecycleErrorCode) {
    super(code);
    this.name = 'LifecycleError';
    this.code = code;
  }
}

/** Kinds whose `running` operation staff may cancel (design 4.6: an export; a deletion is not). */
export const CANCELLABLE_WHILE_RUNNING: ReadonlySet<OperationKind> = new Set(['export']);

/**
 * The code of a deletion, an export or a restore of a tenant another region than the control
 * plane's serves (`CONFLICT` in the procedures, the end of an operation in the runners). The staff
 * server has the object store of the EU only and nothing takes the workspace's address off its
 * region's hosting project: a deletion would leave its files and its address behind, an archive would
 * lack its files, both without a word (security review of track TS7B, F3 and F4). It goes with
 * finding TS7B-F4 of autobuild/FINDINGS.md.
 */
export const OTHER_REGION = 'other_region';
export const servedElsewhere = (region: string): boolean =>
  servingRegion(region) !== CONTROL_PLANE_REGION;
/** `not servedElsewhere` of tenant `t`, in a query: no automatic deletion is made for the others. */
export const servedByStaffSql = (t: string): string =>
  `${t}.region in (${servedDatabaseRegions(CONTROL_PLANE_REGION)
    .map((region) => `'${region}'`)
    .join(', ')})`;

/** The connection of the platform rows; default `authDb('admin')` (tests may pass their own). */
export interface OperationsDbOption {
  db?: SqlRunner;
}

const dbOf = (opts?: OperationsDbOption): SqlRunner => opts?.db ?? authDb('admin');

/** The columns every read of an operation selects (times as ISO text in UTC). */
export const OPERATION_COLUMNS = `id::text as id, tenant_id::text as tenant_id, kind, state,
  requested_by::text as requested_by, reason,
  to_char(not_before at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as not_before,
  cursor, progress, result, error_code, attempts,
  to_char(lease_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as lease_until,
  to_char(checkpoint_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as checkpoint_at,
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
  to_char(started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as started_at,
  to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as finished_at`;

/**
 * True for a deletion past its `check` phase: it may have an unfinished retained file, so one that is
 * ended while it waits owes its cleanup (its `lease_until` is set then). A condition on row `alias` of
 * `platform.tenant_operations`.
 */
export const pastCheckSql = (alias: string): string =>
  `(${alias}.kind = 'delete' and coalesce(${alias}.cursor->>'phase', 'check') <> 'check')`;

/**
 * True for a deletion that has begun although it waits (`queued`): one past its line, whatever it waits
 * for, a move of its tenant (TS6DS06c), refunds (`RefundWait` of `delete.ts`, track TWS9-F1) or advertising
 * money (`FundsWait`, track TADY). Before the line nothing is removed: staff may cancel it, open the
 * tenant (for a refund they have to), export
 * it and give it a longer retention, in whatever phase it waits. What they write then is still kept:
 * the tail of the audit log is written past the line only, and the tables that are kept are compared
 * at the line. A condition on row `alias` of `platform.tenant_operations`.
 */
export const deletionBegunSql = removalBegunSql;

export type OperationRow = {
  id: string;
  tenant_id: string;
  kind: OperationKind;
  state: OperationState;
  requested_by: string | null;
  reason: string | null;
  not_before: string;
  cursor: Record<string, unknown> | null;
  progress: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error_code: string | null;
  attempts: number;
  lease_until: string | null;
  checkpoint_at: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

/** The staff shape of a row. */
export function operationOf(row: OperationRow): Operation {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    kind: row.kind,
    state: row.state,
    requestedBy: row.requested_by,
    reason: row.reason,
    notBefore: row.not_before,
    progress: row.progress ?? {},
    result: row.result,
    errorCode: row.error_code,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

/** The holder's shape of a claimed row. */
export function claimedOf(row: OperationRow): ClaimedOperation {
  return {
    ...operationOf(row),
    cursor: row.cursor ?? {},
    attempts: row.attempts,
    leaseUntil: row.lease_until ?? '',
    checkpointAt: row.checkpoint_at,
  };
}

/** The closing of a tenant a deletion is made for: its `closed_at` (ISO UTC) and who asked. */
export interface DeletionClosing {
  at: string | null;
  by: string | null;
}

/**
 * What staff said when they gave up the stored files of posted documents that are lost for good
 * (`acceptLostFiles` of `tenants.delete`), kept in `cursor.acceptLostFiles` of the one deletion it was said
 * for (`documents.ts`). The reason is a person's own words: never in a log line or an alert.
 */
export interface LostFilesAccepted {
  reason: string;
  /** How many files they gave up: what they were told, missing and altered together. No more is given up. */
  files: number;
  by: string | null;
}

/**
 * The closing a request for a deletion of `tenantId` is made for, `tx` being the transaction that
 * writes the request into `cursor.closing`. It locks the tenant's row first (the order of
 * tenant-lock.ts: nothing that holds a row of `tenant_operations` may wait for a tenant's), so a
 * reopening either committed, and this throws `not_closed`, or waits and finds the request. Null for a
 * tenant that is gone: its deletion only answers its certificate.
 */
export async function closingToDelete(
  tx: SqlRunner,
  tenantId: string,
  by: string | null,
): Promise<DeletionClosing | null> {
  const tenant = await lockTenant(tx, tenantId);
  if (!tenant) return null;
  if (tenant.status !== 'closed') throw new LifecycleError('not_closed');
  const [row] = await tx.query<{ at: string | null }>(
    `select to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
       from platform.tenants where id = $1::uuid`,
    [tenantId],
  );
  return { at: row?.at ?? null, by };
}

/**
 * A new `queued` operation of `tenantId`. A second open operation of the same tenant and kind
 * throws `LifecycleError('operation_open')` (nothing is written). `notBefore` defaults to now, cut to the
 * millisecond like the time of the tick (`claimOperation`): with its microseconds it would be due later. A
 * deletion is made under the lock on its tenant and for its closing (`closingToDelete`): a tenant that
 * is not closed (any more) throws `not_closed`. A `db` given for a deletion must be a transaction.
 */
export async function createOperation(
  tenantId: string,
  kind: OperationKind,
  input: {
    requestedBy?: string | null;
    reason?: string | null;
    notBefore?: Date;
    /** Of a deletion only. */
    acceptLostFiles?: LostFilesAccepted | null;
  } = {},
  opts?: OperationsDbOption,
): Promise<Operation> {
  const insert = async (db: SqlRunner, cursor: Record<string, unknown>): Promise<Operation> => {
    const rows = await db.query<OperationRow>(
      `insert into platform.tenant_operations
         (id, tenant_id, kind, state, requested_by, reason, not_before, cursor)
       values ($1, $2, $3, 'queued', $4, $5, coalesce($6::timestamptz, date_trunc('milliseconds', now())),
               $7::text::jsonb)
       on conflict do nothing
       returning ${OPERATION_COLUMNS}`,
      [
        newId(),
        tenantId,
        kind,
        input.requestedBy ?? null,
        input.reason ?? null,
        input.notBefore ? input.notBefore.toISOString() : null,
        JSON.stringify(cursor),
      ],
    );
    const row = rows[0];
    if (!row) throw new LifecycleError('operation_open');
    return operationOf(row);
  };
  if (kind !== 'delete') return insert(dbOf(opts), {});
  const forClosing = async (tx: SqlRunner): Promise<Operation> => {
    const closing = await closingToDelete(tx, tenantId, input.requestedBy ?? null);
    return insert(tx, {
      ...(closing ? { closing } : {}),
      ...(input.acceptLostFiles ? { acceptLostFiles: input.acceptLostFiles } : {}),
    });
  };
  return opts?.db ? forClosing(opts.db) : authDb('admin').transaction(forClosing);
}

/** The operation `id`; null when there is none. */
export async function getOperation(
  id: string,
  opts?: OperationsDbOption,
): Promise<Operation | null> {
  const row = await readOperationRow(id, opts);
  return row ? operationOf(row) : null;
}

/** The whole row of operation `id` (cursor and lease included); null when there is none. */
export async function readOperationRow(
  id: string,
  opts?: OperationsDbOption,
): Promise<OperationRow | null> {
  const rows = await dbOf(opts).query<OperationRow>(
    `select ${OPERATION_COLUMNS} from platform.tenant_operations where id = $1::uuid`,
    [id],
  );
  return rows[0] ?? null;
}

/**
 * Cancels operation `id` with `code` in one statement: a `queued` operation (never a deletion that
 * waits past its line, `deletionBegunSql`), or a `running` one of a kind of
 * `CANCELLABLE_WHILE_RUNNING`, becomes `cancelled` with `finished_at`. A running
 * holder sees it at its next checkpoint and stops; the tick that sees it runs the kind's
 * cleanup. A `running` one keeps a `lease_until` (its holder's, else now): an ended operation
 * with a lease still owes its cleanup, which the tick runs once that lease ended, so a cancel
 * between two slices or of a holder that died is cleaned up too; so does a deletion that waits past
 * its `check` (`pastCheckSql`). Throws `not_found` for an
 * unknown id and `not_cancellable` for any other state.
 */
export async function cancelOperation(
  id: string,
  code: string,
  opts?: OperationsDbOption,
): Promise<Operation> {
  const rows = await dbOf(opts).query<OperationRow>(
    `update platform.tenant_operations
        set state = 'cancelled', error_code = $2, finished_at = now(),
            lease_until = case when state = 'running' then coalesce(lease_until, now())
                               when ${pastCheckSql('tenant_operations')} then now() end
      where id = $1::uuid
        and ((state = 'queued' and not ${deletionBegunSql('tenant_operations')})
          or (state = 'running' and kind = any($3::text[])))
      returning ${OPERATION_COLUMNS}`,
    [id, code, [...CANCELLABLE_WHILE_RUNNING]],
  );
  const row = rows[0];
  if (row) return operationOf(row);
  const now = await readOperationRow(id, opts);
  throw new LifecycleError(now ? 'not_cancellable' : 'not_found');
}

/**
 * One row while a deletion of tenant `$1` is `running`, or is past its line and waits
 * (`deletionBegunSql`); index `tenant_operations_open_idx`.
 */
export const DELETION_RUNNING_SQL = `select 1 as one from platform.tenant_operations o
  where o.tenant_id = $1::uuid and o.kind = 'delete'
    and (o.state = 'running' or (o.state = 'queued' and ${deletionBegunSql('o')})) limit 1`;

/**
 * Whether a deletion of the tenant runs, or waits past its line: an export then fails `deletion_running`, and staff
 * open its database no more (`staffTenantDb`).
 */
export async function deletionRunning(tenantId: string): Promise<boolean> {
  return (await authDb('admin').query(DELETION_RUNNING_SQL, [tenantId])).length > 0;
}

// ---- the switch of the automatic deletion, and the database's clock ----

/** The key without which no closed tenant is deleted by itself; staff set it per tenant. */
export const AUTO_DELETE_FEATURE: FeatureKey = 'lifecycle.auto_delete';

// The codes a deletion ends or waits with when its time or its switch says no. They are no hold of
// staff (`NO_HOLD` of `auto.ts`).
/** The cancel code of a waiting automatic deletion moved by `lifecycle.setRetention`: no hold. */
export const EXTENDED = 'extended';
/** The cancel code of an operation whose tenant is no longer (or again) closed: no hold. */
export const NOT_CLOSED = 'not_closed';
/** The code of a deletion whose tenant's key was switched off, also the mark `progress.paused`. */
export const SWITCHED_OFF = 'switched_off';
/** The code of a deletion that found its day not reached. */
export const NOT_DUE = 'not_due';
/**
 * The cancel code of an automatic deletion of a tenant with a posted (or reversed) financial document.
 * Unlike the codes above it is a hold: no new one is made until the tenant is closed again.
 */
export const POSTED_DOCUMENTS = 'posted_documents';

/** Days a closed tenant is kept when it has no retention row (owner B4). */
export const DEFAULT_CLOSED_KEEP_DAYS = 30;
/** `deleteAt` of tenant row `t` joined with its retention row `r`, in SQL. */
export const DELETE_AT_SQL = `(t.closed_at + make_interval(days => coalesce(r.closed_keep_days, ${DEFAULT_CLOSED_KEEP_DAYS})))`;

/**
 * Whether the tenant (an SQL expression of its id) has the key by an override of its own. A plan that
 * holds the key does not count, unlike for every other feature: one switch on a plan would delete
 * every closed tenant of it, and nobody would have looked at them.
 */
export const autoDeleteOnSql = (tenantId: string): string =>
  `exists (select 1 from platform.tenant_overrides ov
            where ov.tenant_id = ${tenantId}
              and ov.features -> '${AUTO_DELETE_FEATURE}' = 'true'::jsonb)`;

/**
 * The SQL condition, never null, that the key of the tenant of operation `alias` is off, or was
 * switched off by staff after the operation was made (also when it is on again: that owes a new
 * notice and 7 full days). The second is read from the audit row `overrides.setFeature` writes in
 * the transaction of the switch: by the `tenantId` of its input, as staff typed it, not by its
 * target, which another field of the input can take (`targetOf`). It can only hold a deletion back.
 *
 * `platform.staff_audit` has no index for this: ask it of one operation, or behind a CASE.
 */
export const keyOffSinceSql = (alias: string): string =>
  `(not ${autoDeleteOnSql(`${alias}.tenant_id`)}
    or exists (select 1 from platform.staff_audit sa
                where sa.action = 'overrides.setFeature'
                  and lower(sa.detail->'input'->>'tenantId') = ${alias}.tenant_id::text
                  and sa.detail->'input'->>'key' = '${AUTO_DELETE_FEATURE}'
                  and sa.detail->'input'->'enabled' is distinct from 'true'::jsonb
                  and sa.at > ${alias}.created_at))`;

/**
 * The SQL condition, never null, that row `alias` is a waiting automatic deletion whose tenant's key
 * is or was off (`keyOffSinceSql`). The CASE keeps the read of the key and of the staff audit to
 * waiting automatic deletions. One past its `check` that waits for a move is not held, also before its
 * line: it goes on, and there its own next look ends it (`mayDelete`). One that waits for refunds or
 * advertising money, with or without a move beside them, is held until it is past its line.
 */
export const keyLostSql = (alias: string): string =>
  `(case when ${alias}.kind = 'delete' and ${alias}.state = 'queued'
              and ${alias}.requested_by is null
              and ${alias}.reason = '${AUTOMATIC_DELETION_REASON}'
              and not (${pastCheckSql(alias)}
                       and (coalesce(${alias}.cursor->'waiting'->>'for', '') not in ('refunds', 'advertising')
                            or ${removalBegunSql(alias)}))
         then ${keyOffSinceSql(alias)}
         else false end)`;

/**
 * The SQL condition, never null, that row `alias` is a waiting automatic deletion the tick must
 * leave alone: a paused one, or one whose tenant's key is or was off (`keyLostSql`). A `running` one is never left out,
 * so it ends or finishes, nor is one staff asked for or took over.
 */
export const switchedOffSql = (alias: string): string =>
  `(${pausedDeletionSql(alias)} or ${keyLostSql(alias)})`;

// The question whether a deletion is past its line (`beginRemoval` of `delete.ts`). A move of the
// tenant asks it as well, in `@erp/db`, so it is defined there.
export { removalBegunSql };

/** The time of the platform database, whatever this process believes. */
export async function readDatabaseNow(db: SqlRunner): Promise<Date> {
  const [row] = await db.query<{ ms: number | string }>(
    'select floor(extract(epoch from clock_timestamp()) * 1000)::float8 as ms',
  );
  return new Date(Number(row?.ms ?? Number.NaN));
}

// ---- what a kind's runner and the tick's parts implement ----

/** What a runner gets with each slice. */
export interface SliceContext {
  /** The tick's time when the slice started (the injected clock in tests). */
  now: Date;
  /** When the slice must have answered (on the same time line as `now`). */
  deadline: Date;
  /** Milliseconds of the budget still free. */
  left(): number;
  /** The time of the platform database (the seam in tests), for what a wrong `now` must not decide. */
  databaseNow(): Promise<Date>;
  /**
   * Writes the position and progress with a renewed lease, only while this holder still holds
   * the running operation. Throws `LifecycleError('cancelled')` when staff cancelled it, else
   * `LifecycleError('lease_lost')`: the runner then stops at once (it lets the error through).
   */
  checkpoint(cursor: Record<string, unknown>, progress: Record<string, unknown>): Promise<void>;
  /**
   * `checkpoint` as a write of the caller's transaction `tx`, so that the position is kept with what
   * the transaction decided or not at all. Call what it answers once that transaction has committed,
   * and only then: it takes over the renewed lease (without the call the next write is `lease_lost`).
   */
  checkpointOn(
    tx: SqlRunner,
    cursor: Record<string, unknown>,
    progress: Record<string, unknown>,
  ): Promise<() => void>;
}

/**
 * What a slice answers. `wait` releases the lease and puts the operation back to `queued` with
 * `not_before` = that time (T11FS05: a deletion waits while an export of its tenant runs); it is
 * not an attempt. A runner may also end its operation `done` itself, inside the transaction of
 * its last change (the deletion's certificate), and then answers `done`.
 */
export type SliceAnswer =
  | { more: true }
  | { wait: Date }
  | { done: Record<string, unknown> }
  | { cancelled: string }
  | { failed: string };

export interface LifecycleRunner {
  /** One slice: from `operation.cursor`, within `ctx.left()`. */
  run(operation: ClaimedOperation, ctx: SliceContext): Promise<SliceAnswer>;
  /**
   * Removes what an operation that ended without its runner finishing it left behind (an
   * upload, a partial file, a branch). Idempotent; may be called more than once.
   */
  cleanup(operation: Operation): Promise<void>;
}

/** What a part of the tick gets. */
export interface LifecyclePartContext {
  now: Date;
  left(): number;
  /** As `SliceContext.databaseNow`; the tick always gives it, a part without it asks the database. */
  databaseNow?: () => Promise<Date>;
  cursorPrefix: string;
  /** Seam: only these tenants. */
  tenantIds?: readonly string[];
  /** Seam: only these tenant databases. */
  databaseIds?: readonly string[];
}

/** What a part did: counts and codes only. */
export interface LifecyclePartReport {
  ran: boolean;
  units: number;
  detail?: Record<string, number | string>;
}

export type LifecyclePartRun = (ctx: LifecyclePartContext) => Promise<LifecyclePartReport>;

/** A part run on every tick after the operation slice. */
export interface LifecyclePart {
  name: string;
  run: LifecyclePartRun;
}

// ---- the restore guard (T11FS05) ----

/** The guard's name and its refusal code (part 38's check phase). */
export const LIFECYCLE_RESTORE_GUARD = 'lifecycle.operation_open';
export const LIFECYCLE_OPERATION_OPEN = 'lifecycle_operation_open';

/**
 * Refuses a restore of a tenant with a `queued` or `running` deletion or export; a paused automatic
 * deletion does nothing and refuses none.
 */
export async function lifecycleOperationGuard(
  ctx: Pick<RestoreGuardContext, 'tenantId' | 'livePlatform'>,
): Promise<string | null> {
  const [open] = await ctx.livePlatform.query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and o.kind in ('delete', 'export')
        and o.state in ('queued', 'running') and not ${pausedDeletionSql('o')}
      limit 1`,
    [ctx.tenantId],
  );
  return open ? LIFECYCLE_OPERATION_OPEN : null;
}

/**
 * Registers the guard once (safe to call again). `@erp/server-admin` calls it when it loads, and
 * `pnpm tenant:restore` at its start (this module is light: no Stripe, no app).
 */
export function registerLifecycleRestoreGuard(): void {
  if (restoreGuards().some(([name]) => name === LIFECYCLE_RESTORE_GUARD)) return;
  registerRestoreGuard(LIFECYCLE_RESTORE_GUARD, lifecycleOperationGuard);
}
