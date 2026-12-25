// The parts of the dated tables (docs/design/part-11.md 2.5, 2.7, 4.1; track T11A;
// docs/DECISIONS.md "T11A (orchestrator, rescue of T11AS02)"). The parts in schema `tenant_time`
// are created, repaired and dropped only by the database owner, `erp_migrator`, from here, on an
// owner connection: no function in the database runs that DDL. `maintainDatedPartsOn(sql)` is the
// whole run on one connection, in one transaction; `pnpm db:migrate` calls it after the files of
// every tenant database, and `pnpm db:parts` and the switch (T11AS07) call it too. It acts only on
// the tables of `lifecycle.dated_tables`, which only the migrator writes; it takes no table name.
//
// Per registered table, the units (months or days, in UTC) from `from` (default now; for a table
// with `keep_days` never earlier than `keep_days` ago) to `ahead` units after the current one:
// each missing part is made beside its table in a savepoint (`create table … (like …)`, a check
// with its bounds, the overflow of the default part moved into it with the default part's forced
// security off inside this transaction only, `tenant_fn.protect`, `revoke all … from public`,
// attach, the check dropped; while the table is published to a standby (docs/design/part-31.md) the
// moved rows are written once more through the attached part, see `sendMoved`). Then parts whose upper bound is over `keep_days` old are dropped,
// the oldest first, at most two per run: retention `outbox` only when no row is still to deliver
// (else `kept`), `drop` always, `archive` never. Every lock is asked for with `lock_timeout`
// 500 ms; a part whose lock is refused is left as it was (its savepoint rolls back) and reported
// `skipped`, for the next run. Two runs at the same time are serialised by a transaction advisory
// lock. Any other error rolls the whole run back, so every part and default part keeps its forced
// security and its one policy.
//
// `maintainDatedParts` (the migrator pool of one tenant database) is not exported from the
// package entry: app processes hold no migrator URL; owner code imports this file by path.
//
// `dropArchivedPartOn(sql, { part, expected })` (T11FS02, design 2.16 as the "T11F plan" line of
// docs/DECISIONS.md changes it) is the other owner run: it drops one month of a table registered
// with retention `archive` once an archive holds exactly its rows per tenant. Not exported either.
import type postgres from 'postgres';
import type { Env } from './env.ts';
import { quoteIdent } from './migrate.ts';
import { environmentDatabaseIds, staffDatabaseIds, unreachedReason } from './reach.ts';
import { openTenantPool, reachStatement } from './tenant-db.ts';

/** What one run did to one part (or, with `part` null, to the run itself). */
export interface DatedPartAction {
  action: 'created' | 'moved' | 'dropped' | 'kept' | 'skipped' | 'waited';
  part: string | null;
  detail: string | null;
}

/** One part (or default part) of a registered table, as `tenant_fn.dated_parts_status` reads it. */
export interface DatedPartStatus {
  parent: string;
  part: string;
  /** The bounds as ids; null for the default part. */
  lowerId: string | null;
  upperId: string | null;
  lowerAt: Date | null;
  upperAt: Date | null;
  /** The planner's estimate of the rows (`pg_class.reltuples`); null before the first analyze. */
  estRows: number | null;
}

export interface DatedPartsOptions {
  /** Create the parts from the month (or day) of this time on; default now. */
  from?: Date;
  /** The URLs to connect with (default: the process environment). */
  env?: Env;
}

/** The refusals of a run; each rolls the whole run back. */
export type DatedPartsRefusal =
  | 'invalid_from'
  | 'part_name_taken'
  | 'dated_table_invalid'
  | 'owner_required'
  // `dropArchivedPartOn` (T11FS02): the part is not an attached month of an `archive` table, it
  // ended 13 months ago or less, `expected` is malformed, the counts differ, a lock was refused.
  | 'not_archive_part'
  | 'too_recent'
  | 'invalid_expected'
  | 'unexpected_rows'
  | 'lock_timeout';

/** A refused run: `code` (also the message) and the name concerned in `detail`. */
export class DatedPartsError extends Error {
  readonly code: DatedPartsRefusal;
  readonly detail: string | null;
  constructor(code: DatedPartsRefusal, detail: string | null = null) {
    super(code);
    this.name = 'DatedPartsError';
    this.code = code;
    this.detail = detail;
  }
}

/** The key of the transaction advisory lock that serialises two runs on one database. */
const RUN_LOCK = 'lifecycle.dated_parts_maintain';
const LOCK_NOT_AVAILABLE = '55P03';
const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(1970, 0, 1);
/** PostgreSQL's longest identifier (NAMEDATALEN - 1); a longer part name would be cut. */
const MAX_NAME = 63;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const sqlCode = (e: unknown): unknown => (e as { code?: unknown } | null)?.code;

/** One registered table, read from the registry and the catalog. */
interface Registered {
  parent: string;
  unit: 'month' | 'day';
  ahead: number;
  retention: string;
  keepDays: number | null;
  oid: number;
  /** `schema.table`, both quoted. */
  qualified: string;
  table: string;
  /** The default part, quoted, or null. */
  defaultPart: string | null;
}

/** Marks an outbox day that still holds a row to deliver; rolls its savepoint back. */
class PendingRow extends Error {}

/** A uuid as a SQL literal; refuses anything that is not one. */
function uuidLiteral(value: unknown): string {
  const text = String(value);
  if (!UUID.test(text)) throw new Error(`dated parts: a bound is not a uuid: ${text}`);
  return `'${text}'::pg_catalog.uuid`;
}

/** The start of the unit of `t` moved by `k` units, in UTC. */
function unitStart(t: Date, unit: 'month' | 'day', k = 0): Date {
  return unit === 'month'
    ? new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + k, 1))
    : new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + k));
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** `audit_log_v2_y2026m12` or `outbox_v2_d20261208`. */
function partName(table: string, unit: 'month' | 'day', start: Date): string {
  const y = start.getUTCFullYear();
  const m = pad(start.getUTCMonth() + 1);
  return unit === 'month' ? `${table}_y${y}m${m}` : `${table}_d${y}${m}${pad(start.getUTCDate())}`;
}

const day = (t: Date): string => t.toISOString().slice(0, 10);

/** One action as a line: `created tenant_time.x (tenant.y from … to …)`. */
export function formatDatedPartAction(a: DatedPartAction): string {
  return `${a.action}${a.part ? ` ${a.part}` : ''}${a.detail ? ` (${a.detail})` : ''}`;
}

const REGISTRY = `
  select d.parent, d.unit, d.ahead, d.retention, d.keep_days,
         c.oid::pg_catalog.int8 as oid, n.nspname::pg_catalog.text as schema,
         c.relname::pg_catalog.text as tbl,
         c.relowner = (select r.oid from pg_catalog.pg_roles r
                        where r.rolname = current_user) as owned,
         t.partstrat = 'r' and t.partnatts = 1
           and (select a.attname from pg_catalog.pg_attribute a
                 where a.attrelid = c.oid and a.attnum = t.partattrs[0]) = 'id' as by_id,
         dn.nspname::pg_catalog.text as default_schema, dc.relname::pg_catalog.text as default_tbl
    from lifecycle.dated_tables d
    left join pg_catalog.pg_class c on c.oid = pg_catalog.to_regclass(d.parent)
    left join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    left join pg_catalog.pg_partitioned_table t on t.partrelid = c.oid
    left join pg_catalog.pg_class dc on dc.oid = t.partdefid
    left join pg_catalog.pg_namespace dn on dn.oid = dc.relnamespace
   order by d.parent`;

/**
 * Refuses (`owner_required`) unless the connected role owns the registry and every registered
 * parent; refuses (`dated_table_invalid`) a registered table that is not partitioned by range of
 * `id`. Answers the registered tables, or null when this database has no registry.
 */
async function readRegistry(tx: postgres.TransactionSql): Promise<Registered[] | null> {
  const [registry] = await tx.unsafe(
    `select pg_catalog.to_regclass('lifecycle.dated_tables') is not null as present,
            coalesce((select c.relowner = r.oid
                        from pg_catalog.pg_class c, pg_catalog.pg_roles r
                       where c.oid = pg_catalog.to_regclass('lifecycle.dated_tables')
                         and r.rolname = current_user), false) as owned`,
  );
  if (!registry?.present) return null;
  if (!registry.owned) throw new DatedPartsError('owner_required', 'lifecycle.dated_tables');
  const rows = await tx.unsafe(REGISTRY);
  for (const r of rows) {
    if (r.oid !== null && !r.owned) throw new DatedPartsError('owner_required', String(r.parent));
  }
  return rows.map((r) => {
    const parent = String(r.parent);
    if (r.oid === null || r.by_id !== true)
      throw new DatedPartsError('dated_table_invalid', parent);
    const unit = r.unit === 'month' ? 'month' : 'day';
    let qualified: string;
    let defaultPart: string | null = null;
    try {
      qualified = `${quoteIdent(String(r.schema))}.${quoteIdent(String(r.tbl))}`;
      if (r.default_tbl !== null) {
        const schema = quoteIdent(String(r.default_schema));
        defaultPart = `${schema}.${quoteIdent(String(r.default_tbl))}`;
      }
    } catch {
      throw new DatedPartsError('dated_table_invalid', parent);
    }
    // The longest part name (a month's `_y2026m12` or a day's `_d20261208`) must fit.
    if (`${r.tbl}_d20261208`.length > MAX_NAME) {
      throw new DatedPartsError('dated_table_invalid', parent);
    }
    return {
      parent,
      unit,
      ahead: Number(r.ahead),
      retention: String(r.retention),
      keepDays: r.keep_days === null ? null : Number(r.keep_days),
      oid: Number(r.oid),
      qualified,
      table: String(r.tbl),
      defaultPart,
    };
  });
}

/**
 * Writes the rows moved into `part` once more when the table `oid` is in a publication. They were put
 * in while the part stood alone, and a publication of the table sends only what happens to its
 * attached parts: a standby would get the deletes from the default part and never the rows. The owner
 * sees the rows only with the part's forced security off; it is forced again before the savepoint of
 * the part ends. Without a publication nothing is done.
 */
async function sendMoved(sp: postgres.TransactionSql, oid: number, part: string): Promise<void> {
  const [row] = await sp.unsafe(
    `select exists (select 1 from pg_catalog.pg_publication_rel r
                     where r.prrelid = $1::pg_catalog.oid) as published`,
    [oid],
  );
  if (!row?.published) return;
  await sp.unsafe(`alter table ${part} no force row level security`);
  await sp.unsafe(
    `with moved as (delete from ${part} returning *) insert into ${part} select * from moved`,
  );
  await sp.unsafe(`alter table ${part} force row level security`);
}

/** Creates the missing parts of one table from `first` to `last`, with their overflow. */
async function createParts(
  tx: postgres.TransactionSql,
  t: Registered,
  first: Date,
  last: Date,
  out: DatedPartAction[],
): Promise<void> {
  const existing = new Map<string, boolean>();
  for (const r of await tx.unsafe(
    `select c.relname::pg_catalog.text as name,
            exists (select 1 from pg_catalog.pg_inherits i
                     where i.inhrelid = c.oid and i.inhparent = $1::pg_catalog.oid) as attached
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant_time'`,
    [t.oid],
  )) {
    existing.set(String(r.name), r.attached === true);
  }
  for (let start = first, k = 1; start <= last; start = unitStart(first, t.unit, k++)) {
    const next = unitStart(start, t.unit, 1);
    const name = partName(t.table, t.unit, start);
    const part = `tenant_time.${quoteIdent(name)}`;
    const shown = `tenant_time.${name}`;
    const attached = existing.get(name);
    if (attached === true) continue;
    if (attached === false) throw new DatedPartsError('part_name_taken', shown);
    const [bounds] = await tx.unsafe(
      `select tenant_fn.uuid7_floor($1::pg_catalog.timestamptz)::pg_catalog.text as lo,
              tenant_fn.uuid7_floor($2::pg_catalog.timestamptz)::pg_catalog.text as hi`,
      [start.toISOString(), next.toISOString()],
    );
    const lo = uuidLiteral(bounds?.lo);
    const hi = uuidLiteral(bounds?.hi);
    try {
      const moved = await tx.savepoint(async (sp) => {
        await sp.unsafe(
          `create table ${part} (like ${t.qualified} including defaults including constraints)`,
        );
        await sp.unsafe(
          `alter table ${part} add constraint dated_part_bounds check (id >= ${lo} and id < ${hi})`,
        );
        let count = 0;
        if (t.defaultPart !== null) {
          // The owner sees the default part's rows only with its forced security off; it is
          // forced again before this savepoint ends, and an error rolls the switch back.
          await sp.unsafe(`alter table ${t.defaultPart} no force row level security`);
          const result = await sp.unsafe(
            `with moved as (delete from ${t.defaultPart} d where d.id >= ${lo} and d.id < ${hi}
                            returning d.*)
             insert into ${part} select * from moved`,
          );
          count = result.count;
          await sp.unsafe(`alter table ${t.defaultPart} force row level security`);
        }
        await sp.unsafe('select tenant_fn.protect($1::pg_catalog.regclass)', [part]);
        await sp.unsafe(`revoke all on table ${part} from public`);
        await sp.unsafe(
          `alter table ${t.qualified} attach partition ${part} for values from (${lo}) to (${hi})`,
        );
        await sp.unsafe(`alter table ${part} drop constraint dated_part_bounds`);
        if (count > 0) await sendMoved(sp, t.oid, part);
        return count;
      });
      out.push({
        action: 'created',
        part: shown,
        detail: `${t.parent} from ${day(start)} to ${day(next)}`,
      });
      if (moved > 0) {
        out.push({ action: 'moved', part: shown, detail: `${moved} row(s) from the default part` });
      }
    } catch (e) {
      if (sqlCode(e) !== LOCK_NOT_AVAILABLE) throw e;
      out.push({
        action: 'skipped',
        part: shown,
        detail: 'a lock was not granted within 500 ms; retried at the next run',
      });
    }
  }
}

/** Drops the expired parts, the oldest first, at most two per run. */
async function dropParts(
  tx: postgres.TransactionSql,
  tables: Registered[],
  out: DatedPartAction[],
): Promise<void> {
  const byParent = new Map(tables.map((t) => [t.parent, t]));
  const expired = await tx.unsafe(
    `select d.parent, n.nspname::pg_catalog.text as schema, c.relname::pg_catalog.text as tbl
       from lifecycle.dated_tables d
       join pg_catalog.pg_inherits i on i.inhparent = pg_catalog.to_regclass(d.parent)
       join pg_catalog.pg_class c on c.oid = i.inhrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       cross join lateral (
         select pg_catalog.substring(pg_catalog.pg_get_expr(c.relpartbound, c.oid),
                  'TO [(]''([0-9a-f-]+)''[)]')::pg_catalog.uuid as hi) b
      where d.retention in ('outbox', 'drop')
        and d.keep_days is not null
        and b.hi is not null
        and b.hi <= tenant_fn.uuid7_floor(pg_catalog.now()
                                          - d.keep_days * '1 day'::pg_catalog.interval)
      order by b.hi, d.parent`,
  );
  let drops = 0;
  for (const r of expired) {
    if (drops >= 2) break;
    const t = byParent.get(String(r.parent));
    if (!t) continue;
    const shown = `${r.schema}.${r.tbl}`;
    const part = `${quoteIdent(String(r.schema))}.${quoteIdent(String(r.tbl))}`;
    try {
      await tx.savepoint(async (sp) => {
        if (t.retention === 'outbox') {
          await sp.unsafe(`alter table ${part} no force row level security`);
          const [pending] = await sp.unsafe(
            `select exists (select 1 from ${part} o
                             where o.processed_at is null and o.attempts < 10) as pending`,
          );
          // Rolls the savepoint back: the part stays, forced as before.
          if (pending?.pending) throw new PendingRow();
        }
        await sp.unsafe(`drop table ${part}`);
      });
      drops++;
      out.push({
        action: 'dropped',
        part: shown,
        detail: `${t.parent}, over ${t.keepDays} days old`,
      });
    } catch (e) {
      if (e instanceof PendingRow) {
        out.push({
          action: 'kept',
          part: shown,
          detail: 'a row is still to deliver (processed_at is null and attempts < 10)',
        });
      } else if (sqlCode(e) === LOCK_NOT_AVAILABLE) {
        out.push({
          action: 'skipped',
          part: shown,
          detail: 'a lock was not granted within 500 ms; retried at the next run',
        });
      } else {
        throw e;
      }
    }
  }
}

/**
 * The whole owner run on `sql`, a connection of the role that owns the registered tables
 * (`erp_migrator`), in one transaction with `lock_timeout` 500 ms. Resolves to what it did, one
 * entry per part; nothing when there was nothing to do or the database has no registry. Refusals
 * are `DatedPartsError`s: `owner_required` (before any DDL), `invalid_from` (a time before 1970 or
 * not a time), `part_name_taken`, `dated_table_invalid`; any error rolls the whole run back.
 */
export async function maintainDatedPartsOn(
  sql: postgres.Sql,
  opts: { from?: Date } = {},
): Promise<DatedPartAction[]> {
  const { from } = opts;
  if (from !== undefined) {
    if (!(from instanceof Date)) throw new TypeError('maintainDatedPartsOn: from must be a Date');
    if (Number.isNaN(from.getTime()) || from.getTime() < EPOCH) {
      throw new DatedPartsError('invalid_from', String(from));
    }
  }
  const out: DatedPartAction[] = [];
  await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '500ms'`);
    await tx.unsafe('set local search_path = pg_catalog, pg_temp');
    const tables = await readRegistry(tx);
    if (tables === null) return;

    // One run at a time per database: the later one waits for the earlier one's commit, at most
    // `lock_timeout`, and then does what is left (usually nothing). The lock is first tried
    // without waiting, so that `waited` means another run held it, not the round trips of a
    // distant database (T11AS02a review).
    const [free] = await tx.unsafe(
      'select pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended($1, 0)) as got',
      [RUN_LOCK],
    );
    if (free?.got !== true) {
      const asked = performance.now();
      try {
        await tx.savepoint((sp) =>
          sp.unsafe('select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, 0))', [
            RUN_LOCK,
          ]),
        );
      } catch (e) {
        if (sqlCode(e) !== LOCK_NOT_AVAILABLE) throw e;
        out.push({
          action: 'skipped',
          part: null,
          detail: 'another run is going on; retried at the next run',
        });
        return;
      }
      out.push({
        action: 'waited',
        part: null,
        detail: `${Math.round(performance.now() - asked)} ms for another run`,
      });
    }

    const [clock] = await tx.unsafe('select pg_catalog.now() as now');
    const now = new Date(clock?.now as string | Date);
    for (const t of tables) {
      let first = unitStart(from ?? now, t.unit);
      if (t.keepDays !== null) {
        const floor = unitStart(new Date(now.getTime() - t.keepDays * DAY_MS), t.unit);
        if (floor > first) first = floor;
      }
      await createParts(tx, t, first, unitStart(now, t.unit, t.ahead), out);
    }
    // Last, so that the exclusive lock a drop takes on its table is held only until the commit.
    await dropParts(tx, tables, out);
  });
  return out;
}

function assertDatabaseId(fn: string, databaseId: unknown): asserts databaseId is string {
  if (typeof databaseId !== 'string' || databaseId === '') {
    throw new TypeError(`${fn}: the database id must be a non-empty string`);
  }
}

/**
 * `maintainDatedPartsOn` on the migrator pool of the tenant database `databaseId`, outside any
 * tenant transaction. Owner code only (`migrate.ts`, `tools/db/parts.mjs`, the switch): it is not
 * exported from the package entry, and app processes hold no migrator URL.
 */
export async function maintainDatedParts(
  databaseId: string,
  opts: DatedPartsOptions = {},
): Promise<DatedPartAction[]> {
  assertDatabaseId('maintainDatedParts', databaseId);
  const { from, env } = opts;
  return maintainDatedPartsOn(await openTenantPool(databaseId, 'migrator', env), { from });
}

/**
 * The tenant database ids whose parts are looked at, sorted: `staffDatabaseIds`, so one that this
 * process does not reach is in the list as well, and `datedPartsStatus` says so. Opens no tenant
 * database and no credential. It fails as a whole when the registry cannot be read (the platform);
 * with `registry: false` the answer is the ids the environment names for a role of the staff side
 * (`erp_admin`, `erp_ops`), read without any database: what the hourly look falls back to, so it
 * never stops for the databases the environment names.
 */
export async function datedPartsDatabaseIds(
  opts: Pick<DatedPartsOptions, 'env'> & { registry?: boolean } = {},
): Promise<string[]> {
  if (opts.registry === false) return environmentDatabaseIds(['admin', 'ops'], opts.env);
  return staffDatabaseIds(opts.env);
}

/** The parts of one tenant database, or why they could not be read. */
export interface DatabasePartsStatus {
  databaseId: string;
  parts: DatedPartStatus[];
  /** Null when `parts` was read; else a reason of the reach (`ReachWhy`) or the code of an error. */
  unreached: string | null;
}

/**
 * `datedPartsStatus` of every database of `databaseIds` (default `datedPartsDatabaseIds`), one row
 * for each: a database that is not reached from here, or cannot be opened, has its row with the
 * reason.
 */
export async function datedPartsByDatabase(
  opts: Pick<DatedPartsOptions, 'env'> & { databaseIds?: readonly string[] } = {},
): Promise<DatabasePartsStatus[]> {
  const { env } = opts;
  const out: DatabasePartsStatus[] = [];
  for (const databaseId of opts.databaseIds ?? (await datedPartsDatabaseIds({ env }))) {
    try {
      out.push({ databaseId, parts: await datedPartsStatus(databaseId, { env }), unreached: null });
    } catch (error) {
      out.push({ databaseId, parts: [], unreached: unreachedReason(error) });
    }
  }
  return out;
}

/**
 * Every part of every registered table of tenant database `databaseId`, read as the role the
 * database is reached by. One that is not reached from here is a `TenantReachOffError`, never an
 * empty list, which would read as a table without parts.
 */
export async function datedPartsStatus(
  databaseId: string,
  opts: Pick<DatedPartsOptions, 'env'> = {},
): Promise<DatedPartStatus[]> {
  assertDatabaseId('datedPartsStatus', databaseId);
  const rows = await reachStatement(
    databaseId,
    opts.env,
    `select s.parent, s.part, s.lower_id::pg_catalog.text as lower_id,
            s.upper_id::pg_catalog.text as upper_id, s.lower_at, s.upper_at, s.est_rows
       from tenant_fn.dated_parts_status() s`,
  );
  const at = (v: unknown): Date | null => (v === null ? null : new Date(v as string | Date));
  return rows.map((r) => ({
    parent: String(r.parent),
    part: String(r.part),
    lowerId: r.lower_id === null ? null : String(r.lower_id),
    upperId: r.upper_id === null ? null : String(r.upper_id),
    lowerAt: at(r.lower_at),
    upperAt: at(r.upper_at),
    estRows: r.est_rows === null ? null : Number(r.est_rows),
  }));
}

// ---------- the drop of an archived month (T11FS02; docs/design/part-11.md 2.16) ----------

/** What `dropArchivedPartOn` dropped: the part (`tenant_time.<name>`) and its rows, all tenants. */
export interface ArchivedPartDrop {
  part: string;
  rows: number;
}

export interface DropArchivedPartOptions {
  /** The part, `tenant_time.<name>`, a month of a table registered with retention `archive`. */
  part: string;
  /** The rows the archive holds per tenant: lower-case tenant UUIDs to whole numbers ≥ 0. */
  expected: Record<string, number>;
  /** The time the 13 months are counted back from; default the database's `now()`. */
  now?: Date;
}

/** How long a part ended before it may be dropped (design 2.16). */
const ARCHIVE_AGE = '13 months';
/** A refused lock is asked for again, a second later, until this many were refused in one call. */
const DROP_TRIES = 3;
const DROP_PAUSE_MS = 1_000;
const PART_NAME = /^tenant_time\.([a-z0-9_]{1,63})$/;

/**
 * The part `name` of schema `tenant_time`, when it is attached to a parent of the registry:
 * its parent, the parent's retention, whether it is the default part, its upper bound's time and
 * whether that lies more than 13 months before `$2` (null: the database's `now()`).
 */
const ARCHIVE_PART = `
  select d.parent, d.retention, c.oid::pg_catalog.int8 as oid, c.relkind::pg_catalog.text as kind,
         pn.nspname::pg_catalog.text as parent_schema, p.relname::pg_catalog.text as parent_tbl,
         c.relispartition and pg_catalog.pg_get_expr(c.relpartbound, c.oid) = 'DEFAULT'
           as is_default,
         b.hi is not null
           and tenant_fn.uuid7_time(b.hi) < coalesce($2::pg_catalog.timestamptz, pg_catalog.now())
                                            - '${ARCHIVE_AGE}'::pg_catalog.interval as old
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_inherits i on i.inhrelid = c.oid
    join pg_catalog.pg_class p on p.oid = i.inhparent
    join pg_catalog.pg_namespace pn on pn.oid = p.relnamespace
    join lifecycle.dated_tables d on pg_catalog.to_regclass(d.parent) = i.inhparent
    cross join lateral (
      select pg_catalog.substring(pg_catalog.pg_get_expr(c.relpartbound, c.oid),
               'TO [(]''([0-9a-f-]+)''[)]')::pg_catalog.uuid as hi) b
   where n.nspname = 'tenant_time' and c.relname = $1`;

/** Refuses (`invalid_expected`) anything but an object of lower-case UUIDs to whole numbers ≥ 0. */
function expectedCounts(expected: unknown): Map<string, number> {
  const proto =
    expected === null || typeof expected !== 'object' ? undefined : Object.getPrototypeOf(expected);
  if (proto !== Object.prototype && proto !== null) {
    throw new DatedPartsError('invalid_expected', 'not an object');
  }
  const out = new Map<string, number>();
  for (const [tenant, n] of Object.entries(expected as Record<string, unknown>)) {
    if (!UUID.test(tenant))
      throw new DatedPartsError('invalid_expected', 'a key is not a lower-case uuid');
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) {
      throw new DatedPartsError('invalid_expected', `${tenant}: not a whole number >= 0`);
    }
    out.set(tenant, n);
  }
  return out;
}

/**
 * Whether a session holds the parent ($2) and waits for the part ($1): a deletion, which locks the
 * parent and then every part. The parent is never granted while the drop keeps such a session
 * waiting.
 */
const WRITER_WAITS = `
  select exists (
    select 1 from pg_catalog.pg_locks w
      join pg_catalog.pg_locks h on h.pid = w.pid and h.granted and h.database = w.database
       and h.relation = pg_catalog.to_regclass($2)
     where not w.granted and w.relation = $1::pg_catalog.int8::pg_catalog.oid
       and w.database = (select d.oid from pg_catalog.pg_database d
                          where d.datname = pg_catalog.current_database())) as waits`;

/** `WRITER_WAITS` was true: counts as a refused lock, and rolls the whole transaction back. */
class WriterWaits extends Error {}

/** After a refused lock: waits before the next try, or refuses `lock_timeout` after the last. */
async function pauseAfterRefusal(e: unknown, tries: { left: number }, shown: string) {
  if (sqlCode(e) !== LOCK_NOT_AVAILABLE && !(e instanceof WriterWaits)) throw e;
  tries.left--;
  if (tries.left <= 0) throw new DatedPartsError('lock_timeout', shown);
  await new Promise((r) => setTimeout(r, DROP_PAUSE_MS));
}

/**
 * The drop, in one transaction. A lock refused on the part before or while it is counted is thrown
 * as it is; one refused after the count is asked for again here, so the count is made once, unless
 * a deletion waits for the part (`WriterWaits`): it goes first, and the next try counts again.
 */
async function dropArchivedPartOnce(
  sql: postgres.Sql,
  name: string,
  shown: string,
  want: Map<string, number>,
  now: Date | undefined,
  tries: { left: number },
): Promise<ArchivedPartDrop> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '500ms'`);
    await tx.unsafe('set local search_path = pg_catalog, pg_temp');
    // The owner check comes first, before any lock or DDL: the connected role must own the
    // registry and every registered parent (`owner_required`).
    const tables = await readRegistry(tx);
    if (tables === null) throw new DatedPartsError('not_archive_part', shown);
    const look = async (q: postgres.TransactionSql) => {
      const [row] = await q.unsafe(ARCHIVE_PART, [name, now ? now.toISOString() : null]);
      return row;
    };
    const found = await look(tx);
    if (found?.retention !== 'archive' || found.kind !== 'r' || found.is_default) {
      throw new DatedPartsError('not_archive_part', shown);
    }
    if (found.old !== true) throw new DatedPartsError('too_recent', shown);
    const part = `${quoteIdent('tenant_time')}.${quoteIdent(name)}`;
    const parent = `${quoteIdent(String(found.parent_schema))}.${quoteIdent(String(found.parent_tbl))}`;

    // 1. From here to the end of the transaction no row of the part can be added, changed or
    // removed, and nobody else can detach or alter it; reads go on.
    await tx.unsafe(`lock table ${part} in share mode`);
    // 2. The count, in a savepoint, because the owner sees every row only with the forced security
    // off, and that switch needs the part exclusively (a read of the month waits meanwhile, and
    // holds the parent while it waits). Any refusal rolls the whole transaction back.
    const got = await tx.savepoint(async (sp) => {
      await sp.unsafe(`lock table ${part} in access exclusive mode`);
      // Still the same part, attached to the same parent, now that nothing else can change it.
      const locked = await look(sp);
      if (!locked || String(locked.oid) !== String(found.oid) || locked.parent !== found.parent) {
        throw new DatedPartsError('not_archive_part', shown);
      }
      await sp.unsafe(`alter table ${part} no force row level security`);
      const rows = await sp.unsafe(
        `select tenant_id::pg_catalog.text as tenant, count(*)::pg_catalog.int8 as n
           from ${part} group by tenant_id`,
      );
      const counted = new Map<string, number>(rows.map((r) => [String(r.tenant), Number(r.n)]));
      const differences: string[] = [];
      for (const tenant of [...new Set([...want.keys(), ...counted.keys()])].sort()) {
        const expectedRows = want.get(tenant) ?? 0;
        const foundRows = counted.get(tenant) ?? 0;
        if (expectedRows !== foundRows) {
          differences.push(`${tenant} expected ${expectedRows}, found ${foundRows}`);
        }
      }
      if (differences.length > 0)
        throw new DatedPartsError('unexpected_rows', differences.join('; '));
      // 3. Back to the savepoint: the part is forced again and its exclusive lock given back, so
      // the reads that waited finish. The share lock is older than the savepoint and stays, which
      // keeps the count true.
      await sp.rollback();
      return counted;
    });
    // 4. Only now the parent, then the part: the order of every reader and writer. The parent is
    // asked for at most 150 ms, so a save waits less than KL5's 500 ms. Whoever came through the
    // parent is gone once it is granted, so the locks after it are free, or refused almost at
    // once: nobody waits behind the parent for them. One message, so that no round trip of a
    // distant database passes with the parent locked. `only`: the other parts stay free.
    for (;;) {
      // Whoever holds the parent and waits for our share lock would wait until we give up, and
      // asking for the parent meanwhile closes a circle: PostgreSQL's deadlock check would end
      // that session (a deletion), not this one. So everything is given back first.
      const [writer] = await tx.unsafe(WRITER_WAITS, [String(found.oid), parent]);
      if (writer?.waits === true) throw new WriterWaits();
      try {
        await tx.savepoint((sp) =>
          sp
            .unsafe(
              `set local lock_timeout = '150ms';
               lock table only ${parent} in access exclusive mode;
               set local lock_timeout = '10ms';
               lock table ${part} in access exclusive mode;
               alter table ${parent} detach partition ${part};
               drop table ${part}`,
            )
            .simple(),
        );
        break;
      } catch (e) {
        await pauseAfterRefusal(e, tries, shown);
      }
    }
    let rows = 0;
    for (const n of got.values()) rows += n;
    return { part: shown, rows };
  });
}

/**
 * Drops one archived month: the owner run that replaces design 2.16's `tenant_fn.dated_part_drop`
 * (docs/DECISIONS.md "T11F plan"). `sql` is a connection of the role that owns the registry and
 * the parents (`erp_migrator`); anything else is refused `owner_required` before any lock or DDL.
 * `part` must be `tenant_time.<name>`, attached to a parent registered with retention `archive`,
 * not its default part (`not_archive_part`), and have ended more than 13 months before `now`
 * (`too_recent`). All in one transaction: the part is locked in `share` mode (500 ms), so its rows
 * cannot change until the end; inside a savepoint it is locked `access exclusive` (500 ms), its
 * forced security is switched off, its rows are counted per tenant and compared with `expected`
 * exactly (a tenant absent on either side counts as 0; any difference is `unexpected_rows` and the
 * part stays attached, forced and whole); the savepoint is rolled back, which forces the security
 * again and gives the exclusive lock back; only then are the parent (at most 150 ms) and the part
 * locked, in the order of every reader and writer, and the part is detached and dropped. A refused
 * lock is asked for again a second later, one refused after the count without counting again; the
 * third refusal of a call rolls everything back and is `lock_timeout`. A deletion that holds the
 * parent and waits for the part goes first: that try is rolled back whole, counts as a refused one,
 * and the next one counts again.
 * Owner code only: not exported from the package entry.
 */
export async function dropArchivedPartOn(
  sql: postgres.Sql,
  opts: DropArchivedPartOptions,
): Promise<ArchivedPartDrop> {
  const { part, expected, now } = opts;
  if (typeof part !== 'string') throw new TypeError('dropArchivedPartOn: part must be a string');
  if (now !== undefined && (!(now instanceof Date) || Number.isNaN(now.getTime()))) {
    throw new TypeError('dropArchivedPartOn: now must be a valid Date');
  }
  const want = expectedCounts(expected);
  const name = PART_NAME.exec(part)?.[1];
  const tries = { left: DROP_TRIES };
  for (;;) {
    try {
      if (name === undefined) {
        // Still checks the owner first, so a non-owner learns nothing about names.
        await sql.begin(async (tx) => {
          await tx.unsafe('set local search_path = pg_catalog, pg_temp');
          await readRegistry(tx);
        });
        throw new DatedPartsError('not_archive_part', part);
      }
      return await dropArchivedPartOnce(sql, name, part, want, now, tries);
    } catch (e) {
      await pauseAfterRefusal(e, tries, part);
    }
  }
}
