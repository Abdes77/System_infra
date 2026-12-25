// The guard on large lists and totals (docs/design/part-02.md 2.17, section 4; docs/contracts/
// records.md §6.13; decision 008). A `list` whose page is found by the scan and that filters or
// sorts on a field other than `id`, `ownerId` and `createdAt`, and every `totals` with a filter or
// a grouping, read the type's live count from `tenant.record_counts` (written by the job
// `records.counts`; no row counts as 0) in their own read transaction:
//
// - below `GUARD_SLOW_FROM` nothing changes;
// - from `GUARD_SLOW_FROM` the statement runs with a `statement_timeout` of `GUARD_TIME_LIMIT_MS`
//   set for it alone, inside a savepoint; a cancel becomes `QueryLimitError` `QUERY_TOO_SLOW`;
// - from `GUARD_REFUSE_FROM` a `list` scan for which an index would help is refused before it runs.
//
// On a type whose records moved to a table of their own (docs/design/part-33.md 2.9) a field counts
// as indexed when its column is live and its index ready (`readyIndexFields` of `index-plan.ts`).
//
// The limits are module state with a test hook (`setGuardLimits`), as `setIndexPlanLimits` is for
// the plans of `index-plan.ts`; they are not part of `RecordStoreDeps`.
import { type TenantReadTx, TransactionTimeoutError } from '@erp/db';
import type { Expr, ExprNode, Operand } from '../contract.ts';

/** From this many live records of a type a guarded query is stopped after the time limit. */
export const GUARD_SLOW_FROM = 25_000;
/** From this many live records of a type a guarded `list` that an index would help is refused. */
export const GUARD_REFUSE_FROM = 50_000;
/** The `statement_timeout` of a guarded statement, in milliseconds. */
export const GUARD_TIME_LIMIT_MS = 2_000;
/** Where an ungrouped `count` stops (T02BS15). */
export const COUNT_CAP = 10_000;

export interface GuardLimits {
  /** `GUARD_SLOW_FROM`. */
  slowFrom: number;
  /** `GUARD_REFUSE_FROM`. */
  refuseFrom: number;
  /** `GUARD_TIME_LIMIT_MS`. */
  timeLimitMs: number;
}

export const DEFAULT_GUARD_LIMITS: Readonly<GuardLimits> = Object.freeze({
  slowFrom: GUARD_SLOW_FROM,
  refuseFrom: GUARD_REFUSE_FROM,
  timeLimitMs: GUARD_TIME_LIMIT_MS,
});

let limits: GuardLimits = { ...DEFAULT_GUARD_LIMITS };

const positiveInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** Test hook: replaces the limits given; the others keep their current value. */
export function setGuardLimits(next: Partial<GuardLimits>): void {
  const merged = { ...limits, ...next };
  if (
    !positiveInt(merged.slowFrom) ||
    !positiveInt(merged.refuseFrom) ||
    !positiveInt(merged.timeLimitMs) ||
    merged.refuseFrom < merged.slowFrom
  ) {
    throw new Error('setGuardLimits: limits are positive integers, refuseFrom >= slowFrom');
  }
  limits = merged;
}

/** Test hook: back to 25,000, 50,000 and 2,000 ms. */
export function resetGuardLimits(): void {
  limits = { ...DEFAULT_GUARD_LIMITS };
}

/** The limits in force. */
export function guardLimits(): GuardLimits {
  return { ...limits };
}

/** The fields whose columns the record tables index for every type: a list on them is not guarded. */
const UNGUARDED_FIELDS: ReadonlySet<string> = new Set(['id', 'ownerId', 'createdAt']);

function operandFields(o: Operand, out: Set<string>): void {
  if ('field' in o && typeof o.field === 'string') out.add(o.field);
}

/** The field references of a condition. */
function exprFields(node: ExprNode, out: Set<string>): void {
  switch (node.op) {
    case 'and':
    case 'or':
      for (const a of node.args) exprFields(a, out);
      return;
    case 'not':
      exprFields(node.arg, out);
      return;
    case 'empty':
      operandFields(node.arg, out);
      return;
    case 'in':
    case 'hasAny':
    case 'hasAll':
      operandFields(node.left, out);
      for (const o of node.right) operandFields(o, out);
      return;
    default:
      operandFields(node.left, out);
      operandFields(node.right, out);
  }
}

/**
 * True when a `list` query filters or sorts on a field other than `id`, `ownerId` and
 * `createdAt`: only such a list is guarded when its page is found by the scan.
 */
export function listNeedsGuard(filter: Expr | null, sort: readonly { field: string }[]): boolean {
  const fields = new Set<string>(sort.map((s) => s.field));
  if (filter) exprFields(filter.root, fields);
  for (const f of fields) if (!UNGUARDED_FIELDS.has(f)) return true;
  return false;
}

/** True for every `totals` query with a filter or a grouping (`groupBy` or `thenBy`). */
export function totalsNeedsGuard(q: {
  filter?: unknown;
  groupBy?: unknown;
  thenBy?: unknown;
}): boolean {
  return q.filter !== undefined || q.groupBy !== undefined || q.thenBy !== undefined;
}

/** What the guard does at a live count: nothing, stop after the time limit, or also refuse. */
export type GuardLevel = 'none' | 'slow' | 'refuse';

export function guardLevel(liveCount: number): GuardLevel {
  if (liveCount >= limits.refuseFrom) return 'refuse';
  if (liveCount >= limits.slowFrom) return 'slow';
  return 'none';
}

/**
 * The live records of the type as `records.counts` last counted them: one statement in the read
 * transaction of the query; a type without a row counts 0. The count is of every live record of
 * the type, whatever the caller may read, and never leaves the store.
 */
export async function liveCountOf(tx: TenantReadTx, typeId: string): Promise<number> {
  const [row] = await tx.query<{ n: string }>(
    `select c.live_count::text as n from tenant.record_counts c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid`,
    [tx.tenantId, typeId],
  );
  return row ? Number(row.n) : 0;
}

const SAVEPOINT = 'erp_guard';

/** True for a statement cancelled by its `statement_timeout` (SQLSTATE 57014). */
const isCancel = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === '57014' &&
  !(error instanceof TransactionTimeoutError);

/**
 * Runs `run` (one statement of `tx`) with a `statement_timeout` of the guard's time limit set for
 * it alone, inside a savepoint. When the transaction's own limit is lower, that one stays and a
 * cancel is the transaction's own error. Afterwards the transaction's value is back: set again
 * after a statement that finished; after a cancel (which aborts the transaction) the rollback to
 * the savepoint restores it with the transaction, before any other statement runs. A cancel by the
 * guard's limit becomes `stopped()`.
 */
export async function runGuarded<T>(
  tx: TenantReadTx,
  run: () => Promise<T>,
  stopped: () => Error,
): Promise<T> {
  await tx.query(`savepoint ${SAVEPOINT}`);
  // The subquery is read before the outer select sets the new value: `prev` is the transaction's
  // (in milliseconds, 0 for none), `applied` the lower of it and the guard's limit.
  const [row] = await tx.query<{ prev: string; applied: string }>(
    `select s.prev, s.applied::text as applied,
            set_config('statement_timeout', s.applied::text, true) as set
       from (select p.setting as prev,
                    case when p.setting::bigint > 0 and p.setting::bigint < $1::bigint
                         then p.setting::bigint else $1::bigint end as applied
               from pg_catalog.pg_settings p
              where p.name = 'statement_timeout' offset 0) s`,
    [limits.timeLimitMs],
  );
  const prev = row?.prev ?? '0';
  const own = Number(row?.applied) === limits.timeLimitMs;
  let result: T;
  try {
    result = await run();
  } catch (error) {
    if (error instanceof TransactionTimeoutError) throw error;
    // Back to the transaction's state (and its statement timeout) before anything else runs.
    await tx.query(`rollback to savepoint ${SAVEPOINT}`);
    await tx.query(`release savepoint ${SAVEPOINT}`);
    if (own && isCancel(error)) throw stopped();
    throw error;
  }
  await tx.query(`select set_config('statement_timeout', $1, true)`, [prev]);
  await tx.query(`release savepoint ${SAVEPOINT}`);
  return result;
}
