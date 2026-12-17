// The log tables (docs/design/part-11.md 2.3 and 4.1, track T11A): the one seam of the code that
// knows the four table names `tenant.audit_log`, `tenant.audit_log_v2`, `tenant.outbox` and
// `tenant.outbox_v2`. Writers follow the flag `logs` of `lifecycle.settings` (`legacy` or `v2`,
// one per tenant database), read inside the transaction and kept 30 seconds per process and
// database: `commitChange` writes the audit row and the outbox rows into the tables `logTables`
// names. Readers read both tables: the audit log through `AUDIT_LOG_SOURCE` (every row of v2 and
// the rows of the old table without a twin in v2), the outbox by id, v2 first, then the old table.
// Every helper acts for `tx.tenantId` only, and row-level security keeps it to that tenant too.
import type { Json, Row, SqlRunner } from './contract.ts';
import { transactionDatabaseKey } from './tenant-db.ts';

export type AuditTable = 'tenant.audit_log' | 'tenant.audit_log_v2';
export type OutboxTable = 'tenant.outbox' | 'tenant.outbox_v2';
/** The value of `lifecycle.settings` `logs`: which tables a save writes. */
export type LogFlag = 'legacy' | 'v2';
export interface LogTables {
  readonly audit: AuditTable;
  readonly outbox: OutboxTable;
}
/** A transaction of one tenant: `TenantReadTx` or `TenantWriteTx`. */
export interface LogTx extends SqlRunner {
  readonly tenantId: string;
}

const TABLES: Readonly<Record<LogFlag, LogTables>> = Object.freeze({
  legacy: Object.freeze({ audit: 'tenant.audit_log', outbox: 'tenant.outbox' }),
  v2: Object.freeze({ audit: 'tenant.audit_log_v2', outbox: 'tenant.outbox_v2' }),
});

/** The two audit tables in the order readers look: v2, then the old table. */
export const AUDIT_TABLES: readonly AuditTable[] = Object.freeze([
  'tenant.audit_log_v2',
  'tenant.audit_log',
] as const);
/**
 * The two outbox tables in the order readers look: v2, then the old table. For a statement the
 * caller runs once per table (an `update … returning` of its own); an outbox row is never copied,
 * so an id is in one of them only.
 */
export const OUTBOX_TABLES: readonly OutboxTable[] = Object.freeze([
  'tenant.outbox_v2',
  'tenant.outbox',
] as const);

/** How long a process keeps the flag of one database. */
export const LOG_FLAG_CACHE_MS = 30_000;

const AUDIT_COLUMNS = [
  'tenant_id',
  'id',
  'at',
  'actor_user_id',
  'actor_staff_id',
  'action',
  'object_kind',
  'object_id',
  'detail',
  'request_id',
] as const;
const OUTBOX_COLUMNS = [
  'tenant_id',
  'id',
  'topic',
  'payload',
  'created_at',
  'available_at',
  'attempts',
  'processed_at',
] as const;
const columns = (names: readonly string[], alias: string) =>
  names.map((n) => `${alias}.${n}`).join(', ');

/**
 * The audit log as one source, for `from ${AUDIT_LOG_SOURCE} a`: every row of `audit_log_v2` and
 * the rows of `audit_log` that have no twin of the same `(tenant_id, id)` in v2, so a row copied
 * by the switch is shown once. The columns are those of `audit_log`, in its order. Readable by
 * `erp_admin` only, as both tables (tenancy §5.3).
 */
export const AUDIT_LOG_SOURCE = `(select ${columns(AUDIT_COLUMNS, 'v')} from tenant.audit_log_v2 v
  union all
  select ${columns(AUDIT_COLUMNS, 'o')} from tenant.audit_log o
   where not exists (select from tenant.audit_log_v2 t where t.tenant_id = o.tenant_id and t.id = o.id))`;

/**
 * The outbox as one source, for `from ${OUTBOX_SOURCE} o`: the rows of both tables (no twin test:
 * outbox rows are never copied), with the columns of `outbox` in its order. For counts and for
 * lookups by other columns than the id; it cannot be locked (`for update`) or updated.
 */
export const OUTBOX_SOURCE = `(select ${columns(OUTBOX_COLUMNS, 'v')} from tenant.outbox_v2 v
  union all
  select ${columns(OUTBOX_COLUMNS, 'o')} from tenant.outbox o)`;

// ---------- the flag ----------

interface LogFlagState {
  /** Per database key (host, port and database name): the flag and when it was read. */
  cache: Map<string, { flag: LogFlag; at: number }>;
  clock: () => number;
  /** The test seam (`useTestLogFlag` of testing.ts): the answer of every `logTables` call. */
  forced: LogFlag | null;
}
const STATE_KEY = Symbol.for('erp.db.logFlag');
/** One state for the process, as the storage scopes of tenant-db.ts: an online step loads its own copy of this package. */
function flagState(): LogFlagState {
  const holder = globalThis as { [STATE_KEY]?: LogFlagState };
  holder[STATE_KEY] ??= { cache: new Map(), clock: Date.now, forced: null };
  return holder[STATE_KEY];
}

const FLAG = `select value from lifecycle.settings where key = 'logs'`;

function flagOf(value: unknown): LogFlag {
  // A database without the row writes as before part 11.
  if (value === undefined || value === null) return 'legacy';
  if (value === 'legacy' || value === 'v2') return value;
  throw new Error(`unknown logs flag "${String(value)}"`);
}

/**
 * The tables a save of this transaction's database writes: the flag `logs` of
 * `lifecycle.settings`, read inside the transaction when this process has not read it for this
 * database within 30 seconds (a missing row counts as `legacy`; an unknown value throws). The
 * cache is keyed by the database, not the tenant. A handle that is no tenant transaction of this
 * package (a test's stand-in) reads the flag every time.
 */
export async function logTables(tx: LogTx): Promise<LogTables> {
  const state = flagState();
  if (state.forced !== null) return TABLES[state.forced];
  const key = transactionDatabaseKey(tx);
  const now = state.clock();
  if (key !== undefined) {
    const hit = state.cache.get(key);
    if (hit !== undefined && now >= hit.at && now - hit.at < LOG_FLAG_CACHE_MS) {
      return TABLES[hit.flag];
    }
  }
  const rows = await tx.query<{ value: string }>(FLAG);
  const flag = flagOf(rows[0]?.value);
  if (key !== undefined) state.cache.set(key, { flag, at: now });
  return TABLES[flag];
}

/** Forgets the flags this process read: the next `logTables` of each database reads it again. */
export function resetLogFlagCache(): void {
  flagState().cache.clear();
}

/**
 * Test seam, re-exported by testing.ts only (never from `@erp/db`): makes every `logTables` of
 * this process answer `flag` without reading or changing a database's flag; `null` ends it.
 */
export function forceLogFlag(flag: LogFlag | null): void {
  if (flag !== null && flag !== 'legacy' && flag !== 'v2') {
    throw new TypeError('forceLogFlag: the flag is "legacy", "v2" or null');
  }
  flagState().forced = flag;
}

/** Test seam, re-exported by testing.ts only: the clock of the cache (ms); `null` is `Date.now`. */
export function setLogFlagClock(clock: (() => number) | null): void {
  flagState().clock = clock ?? Date.now;
}

// ---------- the outbox, by id ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError(`${what} must be a UUID`);
  return value;
}

/** One outbox row and the table it is in. */
export interface OutboxRow {
  table: OutboxTable;
  tenantId: string;
  id: string;
  topic: string;
  payload: Json;
  createdAt: Date;
  availableAt: Date;
  attempts: number;
  processedAt: Date | null;
}

const ROW_COLUMNS = `tenant_id::text as tenant_id, id::text as id, topic, payload, created_at,
  available_at, attempts, processed_at`;
const rowIn = (table: OutboxTable, rank: number) =>
  `select ${rank} as rank, '${table}' as source, ${ROW_COLUMNS} from ${table}
    where tenant_id = $1::uuid and id = $2::uuid`;
const ROW = `${rowIn('tenant.outbox_v2', 0)} union all ${rowIn('tenant.outbox', 1)}
  order by rank limit 1`;
const LOCKED_ROW = Object.fromEntries(
  OUTBOX_TABLES.map((t) => [t, `${rowIn(t, 0)} for update`]),
) as Record<OutboxTable, string>;

function outboxRowOf(row: Row): OutboxRow {
  return {
    table: row.source as OutboxTable,
    tenantId: row.tenant_id as string,
    id: row.id as string,
    topic: row.topic as string,
    payload: row.payload as Json,
    createdAt: row.created_at as Date,
    availableAt: row.available_at as Date,
    attempts: row.attempts as number,
    processedAt: (row.processed_at as Date | null) ?? null,
  };
}

/**
 * The outbox row `id` of the transaction's tenant, from `outbox_v2`, else from `outbox`; null
 * when neither holds it (its day was dropped). One statement; with `lock`, the row is locked
 * (`for update`) until the transaction ends, looked up in v2 first, then in the old table.
 */
export async function outboxRow(
  tx: LogTx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<OutboxRow | null> {
  const outboxId = uuidOf(id, 'outboxRow: the outbox id');
  if (options.lock !== true) {
    const rows = await tx.query(ROW, [tx.tenantId, outboxId]);
    return rows[0] ? outboxRowOf(rows[0]) : null;
  }
  for (const table of OUTBOX_TABLES) {
    const rows = await tx.query(LOCKED_ROW[table], [tx.tenantId, outboxId]);
    if (rows[0]) return outboxRowOf(rows[0]);
  }
  return null;
}

/** What `updateOutboxRow` sets; at least one. */
export interface OutboxRowSet {
  /** `processed_at` = now, unless the row is processed already (its time stays). */
  processedAt?: 'now';
  /** `attempts`, a whole number from 0 to 10 (10: failed for good). */
  attempts?: number;
  /** `available_at` = now. */
  availableAt?: 'now';
}

/**
 * Updates the outbox row `id` of the transaction's tenant in `outbox_v2`, else in `outbox`, in one
 * statement; resolves to whether a row was found and updated (false: the event is gone).
 */
export async function updateOutboxRow(tx: LogTx, id: string, set: OutboxRowSet): Promise<boolean> {
  const outboxId = uuidOf(id, 'updateOutboxRow: the outbox id');
  const sets: string[] = [];
  const params: unknown[] = [tx.tenantId, outboxId];
  if (set?.processedAt !== undefined) {
    if (set.processedAt !== 'now') throw new TypeError('updateOutboxRow: processedAt is "now"');
    sets.push('processed_at = coalesce(processed_at, now())');
  }
  if (set?.attempts !== undefined) {
    if (!Number.isInteger(set.attempts) || set.attempts < 0 || set.attempts > 10) {
      throw new TypeError('updateOutboxRow: attempts is a whole number from 0 to 10');
    }
    params.push(set.attempts);
    sets.push(`attempts = $${params.length}::int`);
  }
  if (set?.availableAt !== undefined) {
    if (set.availableAt !== 'now') throw new TypeError('updateOutboxRow: availableAt is "now"');
    sets.push('available_at = now()');
  }
  if (sets.length === 0) throw new TypeError('updateOutboxRow: give something to set');
  const assign = sets.join(', ');
  const rows = await tx.query<{ n: number }>(
    `with v2 as (update tenant.outbox_v2 set ${assign}
                  where tenant_id = $1::uuid and id = $2::uuid returning 1),
          old as (update tenant.outbox set ${assign}
                   where tenant_id = $1::uuid and id = $2::uuid and not exists (select from v2)
                   returning 1)
     select ((select count(*) from v2) + (select count(*) from old))::int as n`,
    params,
  );
  return (rows[0]?.n ?? 0) > 0;
}

const SETTLE = `with ids as (select value::uuid as id from jsonb_array_elements_text($2::jsonb)),
    v2 as (update tenant.outbox_v2 set processed_at = now()
            where tenant_id = $1::uuid and processed_at is null and id in (select id from ids)
            returning id),
    old as (update tenant.outbox set processed_at = now()
             where tenant_id = $1::uuid and processed_at is null and id in (select id from ids)
               and id not in (select id from v2)
             returning id)
  select id::text as id from v2 union all select id::text as id from old`;

/**
 * Sets `processed_at` of the given unprocessed outbox rows of the transaction's tenant, in both
 * tables, in one statement; resolves to the ids it set. Rows that are processed already, of
 * another tenant or in neither table are left out.
 */
export async function settleOutboxRows(tx: LogTx, ids: readonly string[]): Promise<string[]> {
  if (!Array.isArray(ids)) throw new TypeError('settleOutboxRows: give a list of outbox ids');
  for (const id of ids) uuidOf(id, 'settleOutboxRows: an outbox id');
  if (ids.length === 0) return [];
  const rows = await tx.query<{ id: string }>(SETTLE, [tx.tenantId, JSON.stringify(ids)]);
  return rows.map((r) => r.id);
}
