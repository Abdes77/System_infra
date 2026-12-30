// The vacuum of the generated tables (docs/design/part-33.md 2.10, track TS10B). A list by a number or a
// date is answered from an index alone only where the visibility map says that a page is visible to
// all; a table that was just filled has none, and every entry is looked up in the table. So a type
// becomes `ready` only on a table that is vacuumed and analyzed. Only the owner can do that: for an
// app role PostgreSQL 16 skips the table with a warning. The generated phase does it as the
// migrator, last of all in each database (apply.ts), and the engine of a move only looks.
import type { SqlRunner } from '../contract.ts';
import { quoteIdent } from '../migrate.ts';
import { GENERATED_TABLE_PATTERN, generatedTableName } from './plan.ts';

/** The part of a table's pages that must be visible to all. */
const VISIBLE_PART = 0.9;
/** The time all vacuums of one run have together; the workflow ends a run after 15 minutes. */
export const VACUUM_LIMIT_MS = 600_000;
/** With less than this left nothing is begun: it would only be broken off. */
const VACUUM_MIN_MS = 1_000;

/**
 * True when the table (schema `tenant`) is to be vacuumed: under 90 % of the pages it has now are
 * visible to all, or it was not analyzed since `since`. It measures the table and believes no mark:
 * an autovacuum that came first counts, and a vacuum that ended without an error beside an old
 * snapshot, and could mark nothing, does not. Any role may ask. True for a table that is not there.
 */
export async function needsVacuum(
  q: SqlRunner,
  table: string,
  since: string | null,
): Promise<boolean> {
  const [row] = await q.query<{ needed: boolean }>(
    `select c.relallvisible < $3::float8 * (pg_relation_size(c.oid) / current_setting('block_size')::int)
            or coalesce(greatest(s.last_analyze, s.last_autoanalyze)
                        < coalesce($2::timestamptz, '-infinity'), true) as needed
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       left join pg_catalog.pg_stat_all_tables s on s.relid = c.oid
      where n.nspname = 'tenant' and c.relname = $1`,
    [table, since, VISIBLE_PART],
  );
  return row?.needed !== false;
}

/** What the phase hands in: this file opens no connection and takes no lock. */
export interface VacuumRun {
  /** The tenants of this database the phase visits. */
  tenants: readonly string[];
  /** One short transaction of the tenant, on the connection that holds the lock of the phase. */
  inTenant<T>(tenantId: string, fn: (q: SqlRunner) => Promise<T>): Promise<T>;
  /** Runs one statement outside a transaction, broken off after `limitMs`. */
  alone(text: string, limitMs: number): Promise<void>;
  /** What is left for all vacuums of the run; counted down here. */
  time: { leftMs: number };
  /** The error only says that somebody holds a lock: nothing failed. */
  isHeldUp(error: unknown): boolean;
  /** Reports what failed; throws when the run cannot go on. */
  fail(name: string, error: unknown): void;
  stopped(): boolean;
  log(line: string): void;
}

/** The placements whose table may need it: the check of a type asked for it, or it is past that. */
const PLACEMENTS = `select p.type_id::text as "typeId", p.table_name as "table",
       p.copy_started_at::text as since
  from tenant.record_type_placements p
 where p.table_name is not null
   and (p.state in ('ready', 'moved')
        or (p.state = 'copying' and p.progress->>'vacuumAskedAt' is not null))
 order by p.type_id`;

/**
 * Vacuums and analyzes the generated tables of `tenants` that need it, one after the other. It writes
 * nothing on a placement. What is held up, fails or marks too little is tried again by the next
 * run, for it is measured anew. `truncate` is off: it would lock readers out for a moment.
 */
export async function vacuumTables(run: VacuumRun): Promise<void> {
  for (const tenantId of run.tenants) {
    if (run.stopped()) return;
    let found: { typeId: string; table: string; since: string | null }[] = [];
    try {
      found = await run.inTenant(tenantId, (q) => q.query(PLACEMENTS));
    } catch (error) {
      if (run.isHeldUp(error)) {
        run.log(`migrate: generated vacuum of ${tenantId} waits for the next run: held up`);
      } else run.fail(`g_vacuum_${tenantId}`, error);
    }
    for (const { typeId, table, since } of found) {
      if (run.stopped()) return;
      // A name that is not the tenant's and type's own is a failure of parity, which ran before.
      if (!GENERATED_TABLE_PATTERN.test(table) || table !== generatedTableName(tenantId, typeId)) {
        continue;
      }
      const needed = () => run.inTenant(tenantId, (q) => needsVacuum(q, table, since));
      try {
        if (!(await needed())) continue;
        if (run.time.leftMs < VACUUM_MIN_MS) {
          run.log(`migrate: generated vacuum of ${table} left for the next run: no time left`);
          continue;
        }
        const started = performance.now();
        try {
          await run.alone(
            `vacuum (analyze, truncate false, parallel 0) "tenant".${quoteIdent(table)}`,
            run.time.leftMs,
          );
        } finally {
          run.time.leftMs -= performance.now() - started;
        }
        run.log(
          (await needed())
            ? `migrate: generated vacuum of ${table} marked too little (an older transaction may be open); the next run tries again`
            : `migrate: generated vacuumed ${table}`,
        );
      } catch (error) {
        if (run.isHeldUp(error)) {
          run.log(`migrate: generated vacuum of ${table} waits for the next run: held up`);
        } else run.fail(`g_${table}_vacuum`, error);
      }
    }
  }
}
