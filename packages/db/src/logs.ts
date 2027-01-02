// The log tables (docs/design/part-11.md 2.3 and 4.1, track T11A): the one seam of the code that
// knows the four table names `tenant.audit_log`, `tenant.audit_log_v2`, `tenant.outbox` and
// `tenant.outbox_v2`. Writers follow the flag `logs` of `lifecycle.settings` (`legacy` or `v2`,
// one per tenant database), read inside the transaction and kept 30 seconds per process and
// database: `commitChange` writes the audit row and the outbox rows into the tables `logTables`
// names. Readers read both tables: the audit log through `AUDIT_LOG_SOURCE` (every row of v2 and
// the rows of the old table without a twin in v2), the outbox by id, v2 first, then the old table.
// Every helper acts for `tx.tenantId` only, and row-level security keeps it to that tenant too.
import type { AuditRowText } from './audit-chain.ts';
import type { Json, Row, SqlRunner } from './contract.ts';
import type { DatedPartStatus } from './dated-parts.ts';
import { isPostgresError } from './pg-error.ts';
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
 * by the switch is shown once. The columns are those of `audit_log`, in its order. Both app roles read
 * it, each only the rows of its tenant (tenancy §5.3).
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

// ---------- the audit rows as texts (T12IS01, for the chain of design part-12-t12i section 2) ----------

/** The most rows, ids or lines one call of the readers below takes. */
export const AUDIT_ROWS_TEXT_MAX = 5_000;

/**
 * The columns of `AuditRowText` of the audit row `a`, each the text PostgreSQL makes of it: the
 * time in UTC with six digits (`to_char` has no era and nothing for the two infinities, so those
 * are written out, or two different times would be one text), and `detail` with a missing value as
 * the JSON value null. No text depends on a setting of the session.
 */
const AUDIT_ROW_TEXT = (a: string) => `${a}.id::text as id,
  case when isfinite(${a}.at)
       then to_char(${a}.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
         || case when ${a}.at < timestamptz '0001-01-01 00:00:00+00' then ' BC' else '' end
       else ${a}.at::text end as at,
  ${a}.actor_user_id::text as actor_user_id, ${a}.actor_staff_id::text as actor_staff_id,
  ${a}.action as action, ${a}.object_kind as object_kind, ${a}.object_id as object_id,
  ${a}.request_id as request_id, coalesce(${a}.detail, 'null'::jsonb)::text as detail`;

function auditRowTextOf(row: Row): AuditRowText {
  return {
    id: row.id as string,
    at: row.at as string,
    actorUserId: row.actor_user_id as string | null,
    actorStaffId: row.actor_staff_id as string | null,
    action: row.action as string,
    objectKind: row.object_kind as string,
    objectId: row.object_id as string,
    requestId: row.request_id as string | null,
    detail: row.detail as string,
  };
}

/**
 * The first `$2` rows of both audit tables that meet `where`, in id order, a row that is in both
 * once (the v2 twin, as `AUDIT_LOG_SOURCE`). Each table gives at most its own first `$2` rows by
 * its key: the first rows of both together are always among them, and so is the twin of each. A
 * twin test inside the old table's read would walk over every copied row of it at each page.
 */
const auditRowsText = (where: (alias: string) => string) => {
  const from = (table: AuditTable, rank: number) =>
    `(select ${rank} as rank, ${columns(AUDIT_COLUMNS, 't')} from ${table} t
      where t.tenant_id = $1::uuid and ${where('t')} order by t.id limit $2::int)`;
  return `select ${AUDIT_ROW_TEXT('r')}
    from (select distinct on (b.id) b.*
            from (${from('tenant.audit_log_v2', 0)} union all ${from('tenant.audit_log', 1)}) b
           order by b.id, b.rank limit $2::int) r
   order by r.id`;
};

/** The page of `auditRowsAfter`. */
export interface AuditRowsAfterOptions {
  /** Only rows after this id; null begins at the first row, whatever its id is. */
  afterId: string | null;
  /** Only rows before this id (excluded), such as `uuid7Floor` of a time. */
  untilId?: string;
  /** At most this many rows, 1 to 5,000. */
  limit: number;
}

/**
 * One page of the audit log of the transaction's tenant as texts, from both tables in id order.
 * Read by the key of each table, in either state of the log switch and while it runs.
 */
export async function auditRowsAfter(
  tx: LogTx,
  options: AuditRowsAfterOptions,
): Promise<AuditRowText[]> {
  const { afterId, untilId, limit } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > AUDIT_ROWS_TEXT_MAX) {
    throw new RangeError(
      `auditRowsAfter: limit must be a whole number from 1 to ${AUDIT_ROWS_TEXT_MAX}`,
    );
  }
  const params: unknown[] = [tx.tenantId, limit];
  const bounds: string[] = [];
  if (afterId !== null) {
    params.push(uuidOf(afterId, 'auditRowsAfter: afterId'));
    bounds.push(`.id > $${params.length}::uuid`);
  }
  if (untilId !== undefined) {
    params.push(uuidOf(untilId, 'auditRowsAfter: untilId'));
    bounds.push(`.id < $${params.length}::uuid`);
  }
  const where = (alias: string) => bounds.map((b) => `${alias}${b}`).join(' and ') || 'true';
  return (await tx.query(auditRowsText(where), params)).map(auditRowTextOf);
}

/**
 * The list is a parameter of its own, not a subselect: PostgreSQL then knows it when it plans. It
 * reads each id by the key, or, where its statistics do not know the tenant yet, the tenant's rows
 * with each looked up in a hash of the list; against a subselect it would compare every row with
 * every id.
 */
const AUDIT_ROWS_BY_IDS = auditRowsText((alias) => `${alias}.id = any ($3::uuid[])`);

/**
 * The audit rows with the given ids (at most 5,000) of the transaction's tenant as texts, from
 * both tables in id order, each once; an id that is in neither table has no row in the answer.
 */
export async function auditRowsByIds(tx: LogTx, ids: readonly string[]): Promise<AuditRowText[]> {
  atMost(ids, 'auditRowsByIds', 'ids');
  for (const id of ids) uuidOf(id, 'auditRowsByIds: an audit id');
  if (ids.length === 0) return [];
  const rows = await tx.query(AUDIT_ROWS_BY_IDS, [tx.tenantId, ids.length, ids]);
  return rows.map(auditRowTextOf);
}

function atMost(list: readonly string[], who: string, what: string): void {
  if (!Array.isArray(list)) throw new TypeError(`${who}: give a list of ${what}`);
  if (list.length > AUDIT_ROWS_TEXT_MAX) {
    throw new RangeError(`${who}: at most ${AUDIT_ROWS_TEXT_MAX} ${what}`);
  }
}

const AUDIT_LINES = `select ${AUDIT_ROW_TEXT('r')},
    r.tenant_id is not distinct from $1::uuid and r.id is not null and r.at is not null
      and r.action is not null and r.object_kind is not null and r.object_id is not null as whole
  from jsonb_array_elements_text($2::jsonb) with ordinality l(line, n)
 cross join lateral jsonb_populate_record(null::tenant.audit_log_v2, l.line::jsonb) r
 order by l.n`;

/**
 * Lines of an archive file (`to_jsonb(row)`, at most 5,000) as the texts of the same rows in the
 * tables, in the order given: PostgreSQL reads the time and the detail of each line again. A line
 * that is no audit row, or one of another tenant, is refused; the error names no value of it, and
 * the transaction may be over after it.
 */
export async function auditLineText(tx: LogTx, lines: readonly string[]): Promise<AuditRowText[]> {
  atMost(lines, 'auditLineText', 'lines');
  for (const line of lines) {
    if (typeof line !== 'string') throw new TypeError('auditLineText: a line must be a text');
  }
  if (lines.length === 0) return [];
  let rows: Row[];
  try {
    rows = await tx.query(AUDIT_LINES, [tx.tenantId, JSON.stringify(lines)]);
  } catch (error) {
    // Class 22, "data exception": the server's own message quotes the line. 54001: JSON nested
    // deeper than PostgreSQL reads, so no row of a table ever gave this line.
    if (!isPostgresError(error) || !(error.code.startsWith('22') || error.code === '54001')) {
      throw error;
    }
    throw new TypeError(`auditLineText: a line is no audit row (${error.code})`);
  }
  const bad = rows.findIndex((row) => row.whole !== true);
  if (bad !== -1) {
    throw new TypeError(`auditLineText: line ${bad + 1} is no audit row of this tenant`);
  }
  return rows.map(auditRowTextOf);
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

// ---------- the audit log reader ----------
//
// One page of a tenant's audit log, for every reader of it (T12GS03b, docs/design/part-12.md
// 2.28): the staff `audit.list`, the tenant's `audit.list` and the tenant's export. The statement
// names no function of `tenant_fn` (the client role holds nothing there, tenancy §1.5): the id
// window of the dated table is computed here (`uuid7Floor`) and passed as a parameter.
// A tenant's own readers do not get the rows about what their colleagues made for themselves
// (`hiddenFromTenant`; autobuild/SPEC.md Q47.14).

/** The highest millisecond of the 48 bits of a UUID version 7 time. */
const UUID7_MS_MAX = 281_474_976_710_655;

/**
 * The lower bound of a millisecond among UUID version 7 ids (RFC 9562), as `tenant_fn.uuid7_floor`
 * of migration 1120 computes it: the milliseconds since 1970 of `t` in the first 48 bits (12 hex
 * digits, the time layout of `newId()`), zeros after. Times before 1970 give the zero id, times
 * after the 48-bit range its last millisecond.
 */
export function uuid7Floor(t: Date | number): string {
  const raw = typeof t === 'number' ? t : t.getTime();
  if (Number.isNaN(raw)) throw new TypeError('uuid7Floor: the time is not a valid date');
  const ms = Math.min(Math.max(Math.floor(raw), 0), UUID7_MS_MAX);
  const time = ms.toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}-0000-0000-000000000000`;
}

/** The earliest and latest instants a date filter of the audit log may name (years 1 to 9999). */
const AUDIT_DATE_MIN = Date.parse('0001-01-01T00:00:00.000Z');
const AUDIT_DATE_MAX = Date.parse('9999-12-31T23:59:59.999Z');

/**
 * The instant (ms since 1970) of a date filter of the audit log, or null when the text is no date
 * (`Date.parse` fails) or lies outside the years 1 to 9999. Readers answer `invalid_date` for null.
 */
export function auditDateOf(text: string): number | null {
  const ms = Date.parse(text);
  if (Number.isNaN(ms) || ms < AUDIT_DATE_MIN || ms > AUDIT_DATE_MAX) return null;
  return ms;
}

/** The filter of one page of the audit log; the dates passed `auditDateOf`, the ids are UUIDs. */
export interface AuditPageFilter {
  /** Rows at or after this time. */
  from?: string;
  /** Rows at or before this time. */
  to?: string;
  /** Rows of this user (`actor_user_id`). */
  actorUserId?: string;
  /** Rows of this user or this staff member (either actor column); the staff `audit.list`. */
  actor?: string;
  action?: string;
  objectKind?: string;
  /** Only rows a staff member wrote (`actor_staff_id` set). */
  staffOnly?: boolean;
}

/** The position after which a page starts: the `at` (as the database prints it) and id of the row before. */
export interface AuditCursor {
  at: string;
  id: string;
}

/** The opaque cursor of the row `(atText, id)`. */
export const encodeAuditCursor = (atText: string, id: string): string =>
  Buffer.from(JSON.stringify([atText, id])).toString('base64url');

/** `at` as the database prints it, or an ISO time: year, month, day, then the time and its zone. */
const CURSOR_AT =
  /^(\d{4})-(\d{2})-(\d{2})[ T]([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?(Z|[+-](0\d|1[0-4])(:[0-5]\d){0,2})$/;

/**
 * True when the database reads `text` as a time. `Date.parse` alone is wider: it takes a comment
 * in brackets (with any character in it) and a 30 February, which PostgreSQL refuses.
 */
function isCursorTime(text: string): boolean {
  const [, year, month, day] = CURSOR_AT.exec(text) ?? [];
  if (!year || !month || !day || year === '0000') return false;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(8, 10) === day;
}

/** The position an opaque cursor names, or null when it is no cursor of this reader. */
export function decodeAuditCursor(cursor: string): AuditCursor | null {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    if (typeof at !== 'string' || typeof id !== 'string' || !UUID.test(id)) return null;
    if (!isCursorTime(at)) return null;
    return { at, id };
  } catch {
    return null;
  }
}

/** One row of the audit log as the reader returns it. */
export interface AuditLogRow {
  id: string;
  at: Date;
  /** `at` as the database prints it (microseconds kept): what the cursor holds. */
  at_text: string;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  action: string;
  object_kind: string;
  object_id: string;
  detail: Json;
  request_id: string | null;
}

/**
 * Who reads the log. `tenant`: the workspace itself, also in a support session, which acts as a
 * member; it does not get the rows of `hiddenFromTenant`. `staff`: the staff side; it gets every row.
 */
export type AuditReader = 'tenant' | 'staff';

/**
 * The condition, on the log's alias `alias`, of the rows a tenant's own readers do not get, for
 * `where not (...)`: a colleague changed their own app (`personal.changed`), or another part, such
 * as the assistant, wrote about a call of a `personal.*` procedure (the member `procedure` of the
 * detail). An admin's reset and the sharing of a page are no secret and stay. The answer is never
 * null: without the `coalesce` a row whose detail names no procedure would be neither hidden nor
 * kept, and so vanish. A constant text: nothing of a request enters it.
 */
export const hiddenFromTenant = (alias: string): string =>
  `(${alias}.action = 'personal.changed'
    or (coalesce(${alias}.detail->>'procedure', '') like 'personal.%'
      and ${alias}.detail->>'procedure' not in
        ('personal.admin.reset', 'personal.pages.share', 'personal.pages.unshare')))`;

/**
 * The log for a view that a tenant's own readers page through (`audit.entries`, packages/server/src/
 * module-views): what stands after `from`, with the alias `a`, and the condition that leaves out the
 * rows of `hiddenFromTenant`. Constant texts, so that no name of a log table leaves this file.
 */
export const AUDIT_VIEW = {
  from: `${AUDIT_LOG_SOURCE} a`,
  where: `not ${hiddenFromTenant('a')}`,
} as const;

const PAGE_COLUMNS = `a.id::text as id, a.at, a.at::text as at_text,
  a.actor_user_id::text as actor_user_id, a.actor_staff_id::text as actor_staff_id, a.action,
  a.object_kind, a.object_id, a.detail, a.request_id`;
/** True for an id that is no UUID version 7: its version digit (the 15th character) is not 7. */
const NOT_UUID7 = `substr(a.id::text, 15, 1) <> '7'`;

function dateParam(text: string, what: string): number {
  const ms = auditDateOf(text);
  if (ms === null) throw new TypeError(`auditListQuery: ${what} is not a valid date`);
  return ms;
}

/**
 * The statement of one page of the audit log: the rows of `tenantId` in `AUDIT_LOG_SOURCE` that
 * match `filter`, before `cursor`, newest first (`at`, then `id`), `limit + 1` of them.
 *
 * With `from` or `to`, the ids are also kept to the window `[uuid7Floor(from - 1 day),
 * uuid7Floor(to + 1 day))`, computed here and passed as parameters, so the new table, split by id
 * into months, reads only the months concerned. A row whose id is no UUID version 7 (a row the
 * switch copied from the old table, held in the default part) is not tied to its time: a second
 * branch reads the rows outside the window whose id is not version 7, with the same filters, so a
 * date filter still finds them. The window and its outside do not overlap, so each row comes once.
 * The dates are passed as the ISO form of the instant `auditDateOf` read, so the filter and the
 * window agree on it; `to` takes in the whole of its millisecond (the log keeps microseconds).
 *
 * Unless `reader` is `staff`, both branches leave out the rows of `hiddenFromTenant`: in the
 * statement and not after it, so that neither the length of a page nor its cursor tells of them.
 */
export function auditListQuery(
  tenantId: string,
  filter: AuditPageFilter,
  cursor: AuditCursor | null,
  limit: number,
  { reader = 'tenant' }: { reader?: AuditReader } = {},
): { text: string; params: unknown[] } {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('auditListQuery: the limit is a positive integer');
  }
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  // The tenant is named, as row-level security does too; the index (tenant_id, at, id) serves it.
  const where = [`a.tenant_id = ${param(tenantId)}::uuid`];
  if (filter.action) where.push(`a.action = ${param(filter.action)}`);
  if (filter.objectKind) where.push(`a.object_kind = ${param(filter.objectKind)}`);
  if (filter.actorUserId) where.push(`a.actor_user_id = ${param(filter.actorUserId)}::uuid`);
  if (filter.actor) {
    const actor = param(filter.actor);
    where.push(`(a.actor_user_id::text = ${actor} or a.actor_staff_id::text = ${actor})`);
  }
  if (filter.staffOnly === true) where.push('a.actor_staff_id is not null');
  if (reader !== 'staff') where.push(`not ${hiddenFromTenant('a')}`);
  const inside: string[] = [];
  const outside: string[] = [];
  if (filter.from) {
    const ms = dateParam(filter.from, 'from');
    where.push(`a.at >= ${param(new Date(ms).toISOString())}::timestamptz`);
    const floor = `${param(uuid7Floor(ms - DAY))}::uuid`;
    inside.push(`a.id >= ${floor}`);
    outside.push(`a.id < ${floor}`);
  }
  if (filter.to) {
    const ms = dateParam(filter.to, 'to');
    // The date is read to the millisecond (the readers print `at` so too) and the log keeps
    // microseconds: `to` takes in the whole of its millisecond, so a row printed at `to` is kept.
    const through = new Date(ms).toISOString().replace(/Z$/, '999Z');
    where.push(`a.at <= ${param(through)}::timestamptz`);
    const ceiling = `${param(uuid7Floor(ms + DAY))}::uuid`;
    inside.push(`a.id < ${ceiling}`);
    outside.push(`a.id >= ${ceiling}`);
  }
  if (cursor) {
    where.push(`(a.at, a.id) < (${param(cursor.at)}::timestamptz, ${param(cursor.id)}::uuid)`);
  }
  const branch = (extra: string[]) =>
    `select a.* from ${AUDIT_LOG_SOURCE} a where ${[...where, ...extra].join(' and ')}`;
  const source =
    inside.length === 0
      ? branch([])
      : `${branch(inside)}
         union all
         ${branch([`(${outside.join(' or ')})`, NOT_UUID7])}`;
  return {
    text: `select ${PAGE_COLUMNS} from (${source}) a order by a.at desc, a.id desc limit ${limit + 1}`,
    params,
  };
}

/** One page of the audit log: at most `limit` rows, and the cursor of the next page (null on the last). */
export interface AuditPage {
  rows: AuditLogRow[];
  nextCursor: string | null;
}

/**
 * One page of the audit log of `tx.tenantId` (`auditListQuery`), read in the caller's transaction
 * with its role: the staff reader on `erp_admin`, the tenant's on `erp_client`, both under
 * row-level security. The role does not decide what is left out, `options.reader` does: a caller
 * that names none reads as the tenant.
 */
export async function readAuditPage(
  tx: LogTx,
  filter: AuditPageFilter,
  cursor: AuditCursor | null,
  limit: number,
  options: { reader?: AuditReader } = {},
): Promise<AuditPage> {
  const query = auditListQuery(tx.tenantId, filter, cursor, limit, options);
  const rows = await tx.query<AuditLogRow & Row>(query.text, query.params);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    rows: page,
    nextCursor: rows.length > limit && last ? encodeAuditCursor(last.at_text, last.id) : null,
  };
}

/**
 * The display names of staff members in the audit log of `tx.tenantId`, by staff id (lower case),
 * in one statement for all of `staffIds`: the `staffName` of the newest `staff_access.*` row of
 * that staff member whose detail holds one (T12GS02's `staffTenantDb`), else the `staff_name` of
 * the newest `tenant.staff_access` row of that id (a support sign-in), else none. Never an email:
 * both sources keep only display names. Staff tables are never read.
 */
export async function auditStaffNames(
  tx: LogTx,
  staffIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(staffIds.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))];
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const rows = await tx.query<{ staff_id: string; name: string | null }>(
    `select s.id::text as staff_id,
            coalesce(
              (select a.detail->>'staffName' from ${AUDIT_LOG_SOURCE} a
                where a.tenant_id = $1::uuid and a.actor_staff_id = s.id
                  and a.action like 'staff\\_access.%'
                  and jsonb_typeof(a.detail->'staffName') = 'string'
                  and btrim(a.detail->>'staffName') <> ''
                order by a.at desc, a.id desc limit 1),
              (select x.staff_name from tenant.staff_access x
                where x.tenant_id = $1::uuid and x.staff_id = s.id
                order by x.started_at desc, x.id desc limit 1)
            ) as name
       from unnest($2::uuid[]) s(id)`,
    [tx.tenantId, ids],
  );
  for (const r of rows) if (r.name !== null) names.set(r.staff_id, r.name);
  return names;
}

/**
 * The display name of the staff member who wrote each of the rows `rowIds` of the audit log of
 * `tx.tenantId` (`auditStaffNames`), by row id; a row of nobody of the staff, or of one without a
 * known name, is not in it. The caller names rows its reader was given.
 */
export async function auditRowStaffNames(
  tx: LogTx,
  rowIds: readonly string[],
): Promise<Map<string, string>> {
  const rows = await tx.query<{ id: string; staff_id: string }>(
    `select a.id::text as id, a.actor_staff_id::text as staff_id from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.id = any($2::uuid[]) and a.actor_staff_id is not null`,
    [tx.tenantId, rowIds],
  );
  const names = await auditStaffNames(
    tx,
    rows.map((r) => r.staff_id),
  );
  return new Map(
    rows.flatMap(({ id, staff_id }) => {
      const name = names.get(staff_id);
      return name === undefined ? [] : [[id, name] as const];
    }),
  );
}
