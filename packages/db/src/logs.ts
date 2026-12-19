// The log tables (docs/design/part-11.md 2.3 and 4.1, track T11A): the one seam of the code that
// knows the four table names `tenant.audit_log`, `tenant.audit_log_v2`, `tenant.outbox` and
// `tenant.outbox_v2`. Writers follow the flag `logs` of `lifecycle.settings` (`legacy` or `v2`,
// one per tenant database), read inside the transaction and kept 30 seconds per process and
// database: `commitChange` writes the audit row and the outbox rows into the tables `logTables`
// names. Readers read both tables: the audit log through `AUDIT_LOG_SOURCE` (every row of v2 and
// the rows of the old table without a twin in v2), the outbox by id, v2 first, then the old table.
// Every helper acts for `tx.tenantId` only, and row-level security keeps it to that tenant too.
import type { Json, Row, SqlRunner } from './contract.ts';
import type { DatedPartStatus } from './dated-parts.ts';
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

// ---------- the audit rows of one part (T11FS02, for the archive copy of design 2.16) ----------

/** The bounds and page of `auditPartRows`. */
export interface AuditPartRowsOptions {
  /** The first id of the range (included): a part's `lowerId` of `datedPartsStatus`. */
  lowerId: string;
  /** The end of the range (excluded): a part's `upperId`. */
  upperId: string;
  /** Only rows after this id (the last id of the previous page). */
  afterId?: string;
  /** At most this many rows, 1 to 10,000. */
  limit: number;
}

/** The most rows one page of `auditPartRows` reads. */
export const AUDIT_PART_ROWS_MAX = 10_000;

const PART_ROWS = (after: boolean) =>
  `select ${columns(AUDIT_COLUMNS, 'a')} from tenant.audit_log_v2 a
    where a.tenant_id = $1::uuid and a.id >= $2::uuid and a.id < $3::uuid${after ? ' and a.id > $5::uuid' : ''}
    order by a.id limit $4::int`;

/**
 * One page of the rows of `tenant.audit_log_v2` of the transaction's tenant with `lowerId <= id <
 * upperId`, after `afterId` when given, in id order, at most `limit`, with the columns of the audit
 * log. Only v2: an archive of a part must hold exactly that part's rows, and the old table is not
 * cut into parts. `tx` is a tenant transaction (`getTenantDb(id, 'admin').read`); row-level
 * security keeps it to that tenant too.
 */
export async function auditPartRows(tx: LogTx, options: AuditPartRowsOptions): Promise<Row[]> {
  const lowerId = uuidOf(options.lowerId, 'auditPartRows: lowerId');
  const upperId = uuidOf(options.upperId, 'auditPartRows: upperId');
  const { limit, afterId } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > AUDIT_PART_ROWS_MAX) {
    throw new RangeError(
      `auditPartRows: limit must be a whole number from 1 to ${AUDIT_PART_ROWS_MAX}`,
    );
  }
  const params: unknown[] = [tx.tenantId, lowerId, upperId, limit];
  if (afterId !== undefined) params.push(uuidOf(afterId, 'auditPartRows: afterId'));
  return tx.query(PART_ROWS(afterId !== undefined), params);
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

// ---------- the daily sweep of the old tables (design 2.8, T11AS08) ----------

/** Rows of the old `tenant.outbox` older than this many days are swept once processed or failed. */
export const SWEEP_OUTBOX_DAYS = 14;
/** Rows of `tenant.jobs_done` older than this many days are swept once their event is gone. */
export const SWEEP_JOBS_DONE_DAYS = 15;
/** An outbox row with this many attempts or more has failed for good. */
const FAILED_ATTEMPTS = 10;

/** What one sweep removed (or, with `look`, found), per table. */
export interface LogSweepCounts {
  /** Rows of the old outbox. */
  outbox: number;
  /** Rows of `tenant.jobs_done`. */
  jobsDone: number;
}

export interface LogSweepOptions {
  /** The most rows, both tables together, one call removes or finds. */
  limit: number;
  /** The clock the ages are measured from (default: the database's `now()`). */
  now?: Date;
  /** Only count what a sweep would remove now, with selects (for a read transaction). */
  look?: boolean;
}

const OLD_OUTBOX_ROWS = `select o.id from tenant.outbox o
   where o.tenant_id = $1::uuid
     and o.created_at < coalesce($2::timestamptz, now()) - make_interval(days => ${SWEEP_OUTBOX_DAYS})
     and (o.processed_at is not null or o.attempts >= ${FAILED_ATTEMPTS})
   limit $3`;
const OLD_JOBS_DONE_ROWS = `select j.outbox_id, j.job from tenant.jobs_done j
   where j.tenant_id = $1::uuid
     and j.done_at < coalesce($2::timestamptz, now()) - make_interval(days => ${SWEEP_JOBS_DONE_DAYS})
     and not exists (select from tenant.outbox_v2 v where v.tenant_id = $1::uuid and v.id = j.outbox_id)
     and not exists (select from tenant.outbox o where o.tenant_id = $1::uuid and o.id = j.outbox_id)
   limit $3`;
const SWEEP_OUTBOX = `with gone as (
    delete from tenant.outbox where tenant_id = $1::uuid and id in (${OLD_OUTBOX_ROWS})
    returning 1)
  select count(*)::int as n from gone`;
const SWEEP_JOBS_DONE = `with gone as (
    delete from tenant.jobs_done where tenant_id = $1::uuid
       and (outbox_id, job) in (${OLD_JOBS_DONE_ROWS})
    returning 1)
  select count(*)::int as n from gone`;
const countOf = (sql: string) => `select count(*)::int as n from (${sql}) x`;

/**
 * The daily sweep of the transaction's tenant (design 2.8): deletes, at most `limit` rows in all,
 * rows of the old `tenant.outbox` older than 14 days that are processed or failed (`attempts >=
 * 10`), then rows of `tenant.jobs_done` older than 15 days whose event is in neither outbox table
 * (rows freed by the first statement included). Every statement names the transaction's tenant.
 * With `look`, nothing is deleted: the same rows are counted with selects (the second count does
 * not see the rows the first would free; the sweep that follows takes them).
 */
export async function sweepOldLogs(tx: LogTx, options: LogSweepOptions): Promise<LogSweepCounts> {
  const { limit, now, look = false } = options;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('sweepOldLogs: limit is a whole number of at least 1');
  }
  if (now !== undefined && (!(now instanceof Date) || Number.isNaN(now.getTime()))) {
    throw new TypeError('sweepOldLogs: now must be a valid Date');
  }
  const at = now === undefined ? null : now.toISOString();
  const run = async (sql: string, left: number): Promise<number> => {
    if (left <= 0) return 0;
    const rows = await tx.query<{ n: number }>(sql, [tx.tenantId, at, left]);
    return rows[0]?.n ?? 0;
  };
  const outbox = await run(look ? countOf(OLD_OUTBOX_ROWS) : SWEEP_OUTBOX, limit);
  const jobsDone = await run(look ? countOf(OLD_JOBS_DONE_ROWS) : SWEEP_JOBS_DONE, limit - outbox);
  return { outbox, jobsDone };
}

// ---------- the hourly look at the parts (design 4.1, T11AS08) ----------

/** The last part of `tenant.outbox_v2` must end at least this many days ahead. */
export const PARTS_OUTBOX_AHEAD_DAYS = 14;
/** The last part of `tenant.audit_log_v2` must end at least this many months ahead. */
export const PARTS_AUDIT_AHEAD_MONTHS = 3;
/** A part of `tenant.outbox_v2` that ended more than this many days ago should be dropped. */
export const PARTS_DROP_LATE_DAYS = 16;

/** One warning of `datedPartsReport`. */
export interface DatedPartsWarning {
  code: 'horizon_short' | 'overflow' | 'drops_late';
  /** The registered table. */
  table: string;
  /** `drops_late`: the oldest part that should be gone. */
  part?: string;
  /** `horizon_short`: where the last part ends (null: the table has no part). */
  end?: string | null;
  /** `overflow`: the estimated rows of the default part. */
  estRows?: number;
}

/** Per registered table: where its last part ends and the default part's estimated rows. */
export interface DatedPartsTableReport {
  table: string;
  end: string | null;
  defaultEstRows: number | null;
}

export interface DatedPartsReport {
  tables: DatedPartsTableReport[];
  warnings: DatedPartsWarning[];
}

const DAY = 86_400_000;
const WATCHED: Readonly<Record<string, (now: Date) => Date>> = Object.freeze({
  'tenant.outbox_v2': (now: Date) => new Date(now.getTime() + PARTS_OUTBOX_AHEAD_DAYS * DAY),
  'tenant.audit_log_v2': (now: Date) => {
    const at = new Date(now.getTime());
    at.setUTCMonth(at.getUTCMonth() + PARTS_AUDIT_AHEAD_MONTHS);
    return at;
  },
});

/**
 * What the rows of `datedPartsStatus` say at `now`: per table the end of its last part and the
 * default part's estimate, and the warnings that the owner run (`pnpm db:parts`, `pnpm
 * db:migrate`) has stopped: `horizon_short` when the last part of `tenant.outbox_v2` ends less
 * than 14 days ahead or that of `tenant.audit_log_v2` less than 3 months ahead (or the table has
 * no part); `overflow` when a default part's estimate is above 0; `drops_late` when a part of
 * `tenant.outbox_v2` ended more than 16 days ago (naming the oldest). Pure: reads nothing.
 */
export function datedPartsReport(rows: readonly DatedPartStatus[], now: Date): DatedPartsReport {
  const byTable = new Map<string, DatedPartStatus[]>();
  for (const table of Object.keys(WATCHED)) byTable.set(table, []);
  for (const row of rows) {
    const list = byTable.get(row.parent) ?? [];
    list.push(row);
    byTable.set(row.parent, list);
  }
  const tables: DatedPartsTableReport[] = [];
  const warnings: DatedPartsWarning[] = [];
  for (const [table, parts] of [...byTable].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const ranged = parts.filter((p) => p.upperAt !== null);
    const last = ranged.reduce<Date | null>(
      (max, p) => (max === null || (p.upperAt as Date) > max ? (p.upperAt as Date) : max),
      null,
    );
    const defaultPart = parts.find((p) => p.lowerId === null && p.upperId === null);
    const defaultEstRows = defaultPart?.estRows ?? null;
    const end = last === null ? null : last.toISOString();
    tables.push({ table, end, defaultEstRows });
    const horizon = WATCHED[table];
    if (horizon && (last === null || last < horizon(now))) {
      warnings.push({ code: 'horizon_short', table, end });
    }
    if (defaultEstRows !== null && defaultEstRows > 0) {
      warnings.push({ code: 'overflow', table, estRows: defaultEstRows });
    }
    if (table === 'tenant.outbox_v2') {
      const late = new Date(now.getTime() - PARTS_DROP_LATE_DAYS * DAY);
      const oldest = ranged
        .filter((p) => (p.upperAt as Date) < late)
        .sort((a, b) => (a.upperAt as Date).getTime() - (b.upperAt as Date).getTime())[0];
      if (oldest) warnings.push({ code: 'drops_late', table, part: oldest.part });
    }
  }
  return { tables, warnings };
}
