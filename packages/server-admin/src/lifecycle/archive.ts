// The archive of old audit months (track T11F, docs/design/part-11.md 2.16 and 4.6; Q11.82,
// Q11.83; docs/DECISIONS.md "T11F plan"): the copy side, which runs in the lifecycle tick as
// `erp_admin` and never drops anything. Three parts:
//
//   archiveRuns     hourly (LIFECYCLE_HOURLY): for each database in use with a configured
//                   admin connection, one `platform.archive_runs` row (`queued`) per
//                   month part of the audit log that ended more than ARCHIVE_AFTER_MONTHS ago.
//   archiveSlice    every tick (LIFECYCLE_PER_TICK): one slice of one open run. It copies the
//                   part's rows of every tenant of that database (any status, in id order) to
//                   `retained/<tenant>/audit/<YYYY-MM>-archive.jsonl.gz` through the one writer of
//                   retained files, notes the rows of each tenant in `expected`, and ends `copied`.
//                   A tenant without rows gets neither file nor entry.
//   retainedExpiry  hourly: the retained files whose years are over leave the ops store.
//
// The drop is the owner's: `finishArchiveRuns` (`packages/db/src/archive-drop.ts`), run by
// `pnpm db:parts`, compares the part with `expected` and drops it only when they are equal and every
// file was found once more.
//
// The lease is the operations' (`tick.ts`): a claim is one statement with a lease of
// LIFECYCLE_LEASE_MS, and every write of the holder matches only that lease on a `running` row, so
// a holder whose lease went to another writes nothing more and stops. A slice ends by releasing
// it; a slice that throws keeps it, so the run is tried again, from its last saved page, once it
// ended (other runs go first until then). The cursor is
// `{ after, tenant, file }`: the last tenant finished, and the tenant whose file is open with that
// file's cursor (its rows, the last id and the writer's cursor). A finished file's rows join
// `expected` with the next write of the holder (the next tenant's page or the end of the slice); a
// stop before it finds the finished file from the saved cursor, registers it again and counts it.
//
// A copy made again (`pnpm db:parts --retry-archive`) writes under names of its own,
// `<YYYY-MM>-archive-<n>.jsonl.gz`, n being the number the retry gave the run (`cursor.attempt`; the
// first copy has none and writes the plain name). All workers of one copy share its names, and no
// two copies do, so whatever a worker that stood still does when it wakes, it never does it to a
// file of a later copy. Nothing is removed before the new file is registered: then the rows of the
// earlier copies' files of that tenant and month get `removed_at`, and only a file that no row in
// force names is removed (`clearEarlier`; safe to repeat, and repeated by a resume until the new
// file is counted). An earlier file that holds more rows than the new one is not replaced by it
// and stays, registered. So a tenant's month has one row in force, and what reads
// `retained_archives` (the staff list and its link, the expiry, the years staff set) sees one file.
//
// A run that code from before these names put back to `queued` has no number and finds the earlier
// file under its own plain name. That file is left where it is until the finish of the new one takes
// its place in one step (`over`). A run such code had begun (a cursor without a number) may still
// have a holder about to remove a file under the names it used: it is begun again as the next copy,
// under names no copy had (`copyNumber`).
//
// Workers of one copy share its names. One that wakes late cannot register a file any more
// (`ArchiveHolder`), so it brings back no row a later copy took away. It may leave the start of a file in
// disorder: a file that cannot be resumed, or finished, is written again from its first row.
//
// Before the run ends `copied` every registered file of it is looked for in the store
// (`archive-look.ts`), TENANT_BATCH tenants at a time, resumable (`cursor.look`). One that is missing
// or has another size ends the run `failed`; a store that does not answer stops the slice.
//
// A run waits while a tenant moves from or to its database (track TS6D): it is not claimed, and the
// slice that a move meets stops before the next tenant (`runWaitsForMoveSql` of `@erp/db`, which has
// the rules). A run that the end of a move waits for goes on once every such tenant was switched, and
// then copies the tenants whose old copy is still in its database as well. Their rows are read where
// the tenant lives now: the switch found both copies equal, and nobody writes to a month this old.
// A tenant with a move that has not ended is named in the run's row before a row of it is read, for
// the end of that move asks the row alone whether a run counts on the copy it is about to empty.
//
// The copy is background work beside the saves of the same database (T11FS15ac): it reads a tenant
// once, writes to the run once per page, and after each tenant and page it rests as long as that
// took (COPY_REST_SHARE), at most COPY_REST_MAX_MS.
import {
  type ArchiveFault,
  AUDIT_TABLES,
  auditPartRows,
  authDb,
  type DatedPartStatus,
  datedPartsDatabaseIds,
  datedPartsStatus,
  getTenantDb,
  type LogTx,
  type Row,
  runWaitsForMoveSql,
} from '@erp/db';
import { fleetErrorCode } from '../fleet/tick.ts';
import { faultOf, registeredMonths } from './archive-look.ts';
import {
  LifecycleError,
  type LifecyclePart,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
} from './operations.ts';
import {
  isRetainedKeyOf,
  type OpsStore,
  OpsStoreError,
  opsStore,
  retainedKey,
} from './ops-store.ts';
import { platformDatabaseIds } from './parts-tick.ts';
import {
  abortRetainedFile,
  correctExpiry,
  expiresAfter,
  monthOf,
  newRetainedFile,
  type RetainedFileCursor,
  type RetainedPosition,
  type RetainedRow,
  removePieces,
  type WriteRetainedFileInput,
  writeRetainedFile,
} from './retained.ts';

/** A month part is archived once it ended more than this many months ago (design 2.16). */
export const ARCHIVE_AFTER_MONTHS = 13;
/** How long a claim or a saved page holds a run: as long as an operation's (`tick.ts`). */
export const ARCHIVE_LEASE_MS = 60_000;
/** Rows of one read transaction of the copy. */
export const ARCHIVE_PAGE_ROWS = 5_000;
/** Tenants listed at a time. */
const TENANT_BATCH = 200;
/** `audit_keep_years` of a tenant without a `platform.tenant_retention` row (its default). */
const DEFAULT_AUDIT_KEEP_YEARS = 7;
/** No page, tenant or removal starts with less of the tick left. */
const RESERVE_MS = 2_500;
/** The copy's rest after a piece of work, as a share of the time that took (1: as long). */
export const COPY_REST_SHARE = 1;
/** The longest rest; far under the lease, which stays the run's while the copy rests. */
export const COPY_REST_MAX_MS = 1_000;
/** Retained files of one page of the expiry. */
const EXPIRY_BATCH = 100;
/** The dated audit table, whose month parts are archived. */
const AUDIT_PARENT = AUDIT_TABLES[0];

/** Test seams; every one defaults to the real thing. */
export interface ArchiveSeams {
  /** The databases in use; default `platformDatabaseIds` (`servedDatabaseIds`). */
  databaseIds?: () => Promise<readonly string[]>;
  /** The tenant database ids with an admin connection; default `datedPartsDatabaseIds()`. */
  configuredIds?: () => readonly string[] | Promise<readonly string[]>;
  /**
   * The ids with an admin connection in the environment alone, taken when `configuredIds` fails
   * (the registry cannot be read); default `datedPartsDatabaseIds({ registry: false })`.
   */
  environmentIds?: () => readonly string[] | Promise<readonly string[]>;
  /** The parts of a database; default `datedPartsStatus`. */
  status?: (databaseId: string) => Promise<DatedPartStatus[]>;
  /** The `database_id` the tenants of a run's database carry; default the run's own. */
  tenantDatabaseId?: (databaseId: string) => string;
  store?: () => OpsStore | null;
  pageSize?: number;
  /** The rest between two pieces of the copy; default a timer. */
  rest?: (ms: number) => Promise<void>;
}

/**
 * The databases a part may work on, lower case. When the registry cannot be read, those the
 * environment names alone, as the hourly look of `parts-tick.ts` does, with the registry's error in
 * `failure` for the caller to report: the archive never stops for a database the environment names.
 */
async function configuredOf(
  seams: ArchiveSeams,
  ctx: LifecyclePartContext,
): Promise<{ ids: string[]; failure?: unknown }> {
  let found: readonly string[];
  let failed: { failure: unknown } | undefined;
  try {
    found = await (seams.configuredIds ?? (() => datedPartsDatabaseIds()))();
  } catch (failure) {
    failed = { failure };
    found = await (seams.environmentIds ?? (() => datedPartsDatabaseIds({ registry: false })))();
  }
  const only = ctx.databaseIds && new Set(ctx.databaseIds.map((id) => id.toLowerCase()));
  const ids = found.map((id) => id.toLowerCase()).filter((id) => !only || only.has(id));
  return { ids, ...failed };
}

/** Whether a part that ended at `upperAt` ended more than ARCHIVE_AFTER_MONTHS before `now`. */
export function archiveDue(upperAt: Date, now: Date): boolean {
  // A month part ends at the start of a month, so adding months never lands on a missing day.
  const due = new Date(upperAt);
  due.setUTCMonth(due.getUTCMonth() + ARCHIVE_AFTER_MONTHS);
  return due.getTime() < now.getTime();
}

/**
 * The hourly part `archiveRuns`. A database that cannot be read does not stop the others; its
 * error is thrown after them, so the tick reports it. The same goes for a registry that cannot be
 * read: the databases of the environment are looked at, then its error is thrown.
 */
export function createArchiveRuns(seams: ArchiveSeams = {}): LifecyclePartRun {
  const status = seams.status ?? ((id: string) => datedPartsStatus(id));
  return async (ctx): Promise<LifecyclePartReport> => {
    const reachable = await configuredOf(seams, ctx);
    const configured = new Set(reachable.ids);
    const db = authDb('admin');
    let created = 0;
    const failures: unknown[] = 'failure' in reachable ? [reachable.failure] : [];
    for (const databaseId of await (seams.databaseIds ?? platformDatabaseIds)()) {
      if (!configured.has(databaseId.toLowerCase())) continue;
      if (ctx.left() < RESERVE_MS) {
        return { ran: true, units: created, detail: { stopped: 'budget' } };
      }
      try {
        for (const p of await status(databaseId)) {
          // The default part has no bounds and is never archived.
          if (p.parent !== AUDIT_PARENT || !p.lowerAt || !p.upperAt) continue;
          if (!archiveDue(p.upperAt, ctx.now)) continue;
          const made = await db.query(
            `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
             values ($1, $2, $3::timestamptz, $4::timestamptz, 'queued')
             on conflict do nothing
             returning part`,
            [databaseId, p.part, p.lowerAt.toISOString(), p.upperAt.toISOString()],
          );
          created += made.length;
        }
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
    return { ran: true, units: created };
  };
}

/** Where a run stands between two pages: plain JSON in `archive_runs.cursor`. */
interface ArchiveCursor {
  /** The last tenant finished (id order); null before the first. */
  after: string | null;
  /** The tenant whose file is open, with `file`; null between two tenants. */
  tenant: string | null;
  file: RetainedFileCursor | null;
  /**
   * The number of this copy (`retryArchiveRun`). An ended first copy keeps none; a run that is under
   * way without one was begun by code that knew none.
   */
  attempt: number;
  /** The last tenant whose file was looked for, once every tenant is copied. */
  look?: string;
}

interface ClaimedRun {
  databaseId: string;
  part: string;
  periodFrom: string;
  periodTo: string;
  cursor: ArchiveCursor;
  /** Begun by code that gave copies no number: `cursor` is that code's. */
  begunBefore: boolean;
  lease: string;
}

type RunRow = {
  database_id: string;
  part: string;
  period_from: string;
  period_to: string;
  cursor: Partial<ArchiveCursor> | null;
};

const iso = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${column}`;

/** Claims the open run of the oldest month whose lease is free and that no move holds, in one statement. */
async function claimRun(databaseIds: readonly string[], now: Date): Promise<ClaimedRun | null> {
  const lease = new Date(now.getTime() + ARCHIVE_LEASE_MS).toISOString();
  const due = `state in ('queued', 'running')
      and (lease_until is null or lease_until < $1::timestamptz)`;
  const [row] = await authDb('admin').query<RunRow>(
    `update platform.archive_runs
        set state = 'running', lease_until = $2::timestamptz
      where (database_id, part) = (
              select r.database_id, r.part from platform.archive_runs r
               where lower(r.database_id) = any($3::text[]) and ${due}
                 and not ${runWaitsForMoveSql('r')}
               order by r.period_from, r.database_id, r.part
               limit 1
               for update of r skip locked)
        and ${due}
      returning database_id, part, ${iso('period_from')}, ${iso('period_to')}, cursor`,
    [now.toISOString(), lease, [...databaseIds]],
  );
  if (!row) return null;
  const { attempt, look, ...at } = row.cursor ?? {};
  const known = Number.isSafeInteger(attempt) && Number(attempt) >= 1;
  const begunBefore = !known && Boolean(at.after || at.tenant);
  return {
    begunBefore,
    databaseId: row.database_id,
    part: row.part,
    periodFrom: row.period_from,
    periodTo: row.period_to,
    cursor: {
      after: at.after ?? null,
      tenant: at.tenant ?? null,
      file: at.file ?? null,
      attempt: known ? Number(attempt) : 1,
      ...(look ? { look } : {}),
    },
    lease,
  };
}

/**
 * A number no copy of the month had: over that of the open file and every one registered for a
 * tenant of the database (of `tenantIds` alone when the tick is for those), in force or not.
 */
async function copyNumber(
  run: ClaimedRun,
  homeId: string,
  tenantIds: readonly string[] | null,
): Promise<number> {
  const [row] = await authDb('admin').query<{ last: number }>(
    `select coalesce(max(coalesce(substring(k.key from '-archive-([0-9]{1,6})[.]jsonl')::int, 1)), 1) as last
       from (select a.object_key as key from platform.retained_archives a
               join platform.tenants t on t.id = a.tenant_id and t.database_id = $1
              where ($5::uuid[] is null or t.id = any($5::uuid[]))
                and a.kind = 'audit' and a.source = 'archive'
                and a.period_from = $2::timestamptz and a.period_to = $3::timestamptz
             union all select $4::text) k`,
    [homeId, run.periodFrom, run.periodTo, run.cursor.file?.key ?? null, tenantIds],
  );
  return Number(row?.last ?? 1) + 1;
}

/** One write of the holder (`set` from `$4` on); `lease_lost` when the run is no longer its own. */
async function fenced(run: ClaimedRun, set: string, params: readonly unknown[]): Promise<void> {
  const rows = await authDb('admin').query(
    `update platform.archive_runs set ${set}
      where database_id = $1 and part = $2 and lease_until = $3::timestamptz and state = 'running'
      returning part`,
    [run.databaseId, run.part, run.lease, ...params],
  );
  if (rows.length !== 1) throw new LifecycleError('lease_lost');
}

/**
 * One page of the tenant's rows of the part, `auditPartRows` in a read transaction of its own.
 * Each row is taken as the JSON text PostgreSQL makes of it (times in UTC), as the deletion's
 * files hold them: no value passes through a JavaScript number or `Date`.
 */
async function readPartPage(
  tenantId: string,
  bounds: { lowerId: string; upperId: string },
  after: RetainedPosition | null,
  limit: number,
): Promise<RetainedRow[]> {
  return getTenantDb(tenantId, 'admin').read(async (tx) => {
    await tx.query(`select set_config('TimeZone', 'UTC', true)`);
    const asLines: LogTx = {
      tenantId: tx.tenantId,
      query: <R extends Row = Row>(sql: string, params?: readonly unknown[]) =>
        tx.query<R>(
          `select to_jsonb(p)::text as line, p.id::text as id,
                  to_char(p.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
             from (${sql}) p order by p.id`,
          params,
        ),
    };
    const rows = await auditPartRows(asLines, {
      ...bounds,
      ...(after ? { afterId: after.id } : {}),
      limit,
    });
    return rows.map((r) => ({ line: String(r.line), at: String(r.at), id: String(r.id) }));
  });
}

async function auditKeepYears(tenantId: string): Promise<number> {
  const [row] = await authDb('admin').query<{ years: number }>(
    'select audit_keep_years as years from platform.tenant_retention where tenant_id = $1::uuid',
    [tenantId],
  );
  return Number(row?.years ?? DEFAULT_AUDIT_KEEP_YEARS);
}

/**
 * The SQL condition that rows of tenant `t` lie in the run's database: it lives there (`home`), or
 * its switch left them there (`runDatabase`) and no cleaning has begun.
 */
const heldSql = (home: string, runDatabase: string): string =>
  `(t.database_id = ${home}
    or exists (select 1 from platform.tenant_moves m
                where m.tenant_id = t.id and m.from_database_id = ${runDatabase}
                  and m.state = 'switched'))`;

/** The SQL condition that move `m` of a tenant has not ended. */
const OPEN_MOVE = `m.state not in ('done', 'aborted', 'failed')`;

/**
 * Right before a tenant is copied: whether a move holds the run by now, whether its rows are there,
 * and whether the tenant has a move that has not ended (`moving`).
 */
async function lookAgain(
  run: ClaimedRun,
  homeId: string,
  tenantId: string,
): Promise<{ waits: boolean; held: boolean; moving: boolean }> {
  const [now] = await authDb('admin').query<{ waits: boolean; held: boolean; moving: boolean }>(
    `select ${runWaitsForMoveSql('r')} as waits,
            exists (select 1 from platform.tenants t
                     where t.id = $4::uuid and ${heldSql('$3', '$1')}) as held,
            exists (select 1 from platform.tenant_moves m
                     where m.tenant_id = $4::uuid and ${OPEN_MOVE}) as moving
       from platform.archive_runs r where r.database_id = $1 and r.part = $2`,
    [run.databaseId, run.part, homeId, tenantId],
  );
  return { waits: now?.waits === true, held: now?.held === true, moving: now?.moving === true };
}

async function tenantExists(tenantId: string): Promise<boolean> {
  const rows = await authDb('admin').query(
    'select 1 as one from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return rows.length > 0;
}

/** The part of every tick `archiveSlice`: one slice of one open run. */
export function createArchiveSlice(seams: ArchiveSeams = {}): LifecyclePartRun {
  const status = seams.status ?? ((id: string) => datedPartsStatus(id));
  const storeOf = seams.store ?? opsStore;
  const pageSize = seams.pageSize ?? ARCHIVE_PAGE_ROWS;
  const rest = seams.rest ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  return async (ctx): Promise<LifecyclePartReport> => {
    const store = storeOf();
    if (!store) return { ran: false, units: 0, detail: { skipped: 'no_store' } };
    const reachable = await configuredOf(seams, ctx);
    // The hourly part `archiveRuns` throws the registry's error, so the tick reports it.
    if ('failure' in reachable) console.error('lifecycle: archive could not read the registry');
    const databaseIds = reachable.ids;
    if (databaseIds.length === 0) return { ran: false, units: 0 };

    // The tick's time moves with its budget; a slice leaves a quarter of what it found.
    const startLeft = ctx.left();
    const at = () => new Date(ctx.now.getTime() + Math.max(0, startLeft - ctx.left()));
    const floor = Math.max(RESERVE_MS, startLeft / 4);
    const room = () => ctx.left() > floor;
    if (!room()) return { ran: false, units: 0, detail: { stopped: 'budget' } };

    const run = await claimRun(databaseIds, at());
    if (!run) return { ran: false, units: 0 };
    const c = run.cursor;
    let files = 0;
    let rows = 0;

    /** Rows of the files finished since the last write to the run, per tenant. */
    let counted: Record<string, number> = {};

    /** Keeps the position with a renewed lease; `counted` joins `expected` in the same write. */
    const save = async (): Promise<void> => {
      const lease = new Date(at().getTime() + ARCHIVE_LEASE_MS).toISOString();
      await fenced(
        run,
        `cursor = $4::text::jsonb, expected = expected || $5::text::jsonb,
         lease_until = $6::timestamptz`,
        [JSON.stringify(c), JSON.stringify(counted), lease],
      );
      run.lease = lease;
      counted = {};
    };
    /**
     * Before bytes go to the store after a read or a rest: a holder that was stopped meanwhile
     * (half its lease or more is over) saves first, so one whose run went to another ends
     * `lease_lost` here and never writes into the file the next holder has open.
     */
    const hold = async (): Promise<void> => {
      if (Date.parse(run.lease) - at().getTime() <= ARCHIVE_LEASE_MS / 2) await save();
    };

    let restedAt = ctx.left();
    /** Rests for the work done since the last rest, never past the slice's end. */
    const pace = async (): Promise<void> => {
      const worked = Math.max(0, restedAt - ctx.left());
      const ms = Math.min(worked * COPY_REST_SHARE, COPY_REST_MAX_MS, ctx.left() - floor);
      if (ms > 0) await rest(ms);
      restedAt = ctx.left();
    };
    /** The key of the tenant's file in copy `attempt`. */
    const keyOf = (tenantId: string, attempt: number): string =>
      retainedKey(tenantId, 'audit', nameOf(attempt));
    const nameOf = (attempt: number): string =>
      `${monthOf(run.periodFrom).name}-archive${attempt > 1 ? `-${attempt}` : ''}`;
    /** What the run keeps of its cursor when it ends. */
    const kept = () => JSON.stringify(c.attempt > 1 ? { attempt: c.attempt } : {});

    /**
     * Takes away what the earlier copies left of the tenant's month: finished files, and pieces of
     * one that was stopped. With `key`, the file of this copy, registered: it takes over from their
     * rows first. A file that a row in force names stays.
     */
    const clearEarlier = async (tenantId: string, key: string | null): Promise<void> => {
      const earlier = Array.from({ length: c.attempt - 1 }, (_, i) => keyOf(tenantId, i + 1));
      if (earlier.length === 0) return;
      const db = authDb('admin');
      if (key) {
        await db.query(
          `update platform.retained_archives a set removed_at = $6::timestamptz
             from platform.retained_archives n
            where n.object_key = $2 and n.tenant_id = $1::uuid and n.removed_at is null
              and a.object_key = any($3::text[]) and a.tenant_id = $1::uuid
              and a.kind = 'audit' and a.source = 'archive' and a.removed_at is null
              and a.period_from = $4::timestamptz and a.period_to = $5::timestamptz
              and a.rows <= n.rows`,
          [tenantId, key, earlier, run.periodFrom, run.periodTo, at().toISOString()],
        );
      }
      const named = await db.query<{ key: string }>(
        `select object_key as key from platform.retained_archives
          where object_key = any($1::text[]) and removed_at is null`,
        [earlier],
      );
      const inForce = new Set(named.map((n) => n.key));
      for (const old of earlier) {
        if (inForce.has(old)) continue;
        await removePieces(store, old);
        await store.remove(old);
      }
    };

    /** Goes on after tenant `id`. */
    const passed = (id: string) => {
      c.after = id;
      c.tenant = null;
      c.file = null;
    };

    /**
     * Before a row of a tenant with an open move is read: the run's row names the tenant from now on
     * (`cursor.tenant`, with `counted` and a renewed lease, as `save`), and the answer is whether its
     * rows still lie in the run's database. The end of a move empties no copy while an open run names
     * the tenant, and it knows that from the row alone (`copy/clean.ts` of `@erp/db`): a tenant that
     * was only looked at would be emptied under the copy that counts it. The move's row is locked for
     * the write, so its cleaning either begins after the name is stored and finds it, or has begun,
     * and then the tenant is not named and not copied.
     */
    const name = async (tenantId: string, homeId: string): Promise<boolean> => {
      const lease = new Date(at().getTime() + ARCHIVE_LEASE_MS).toISOString();
      const named = { ...c, tenant: tenantId, file: null };
      const held = await authDb('admin').transaction(async (tx) => {
        await tx.query(
          `select 1 as one from platform.tenant_moves m
            where m.tenant_id = $1::uuid and ${OPEN_MOVE} for share`,
          [tenantId],
        );
        // Read committed: this statement sees the move as it is now that nobody can change it.
        const [row] = await tx.query<{ held: boolean }>(
          `update platform.archive_runs r
              set cursor = case when h.held then $5::text::jsonb else r.cursor end,
                  expected = case when h.held then r.expected || $6::text::jsonb else r.expected end,
                  lease_until = case when h.held then $7::timestamptz else r.lease_until end
             from (select exists (select 1 from platform.tenants t
                                   where t.id = $8::uuid and ${heldSql('$4', '$1')}) as held) h
            where r.database_id = $1 and r.part = $2 and r.lease_until = $3::timestamptz
              and r.state = 'running'
            returning h.held`,
          [
            run.databaseId,
            run.part,
            run.lease,
            homeId,
            JSON.stringify(named),
            JSON.stringify(counted),
            lease,
            tenantId,
          ],
        );
        if (!row) throw new LifecycleError('lease_lost');
        return row.held === true;
      });
      if (!held) return false;
      run.lease = lease;
      counted = {};
      c.tenant = tenantId;
      return true;
    };

    /**
     * `writeRetainedFile`. A file that cannot be resumed, or not finished once every row is in, is
     * written once more from its first row: its pieces are gone or are not those the cursor names. A
     * holder that woke late did that, or one that finished a file `over` an earlier one and stopped
     * right after, when which of the two stands there cannot be told.
     */
    const writeFile = async (
      tenantId: string,
      file: RetainedFileCursor,
      how: Pick<WriteRetainedFileInput, 'pageSize' | 'readPage' | 'room' | 'save'>,
    ) => {
      try {
        return await writeRetainedFile({ store, tenantId, file, ...how, holder: () => run });
      } catch (error) {
        if (
          error instanceof OpsStoreError &&
          c.file &&
          (error.code === 'resume_failed' || c.file.ended)
        ) {
          const { ended: _, ...begun } = c.file;
          c.file = { ...begun, rows: 0, after: null, writer: null };
          await save();
        }
        throw error;
      }
    };

    /**
     * Looks for the files of every tenant counted, from where it stands: `more` when the budget
     * ended first, else what is wrong, or null. A tenant deleted since is left out: its deletion
     * kept its rows.
     */
    const lookAtFiles = async (): Promise<'more' | ArchiveFault | null> => {
      for (;;) {
        // The run and its files as they are at one time.
        const page = await authDb('admin').transaction(async (tx) => {
          const counts = await tx.query<{ id: string; rows: string }>(
            `select e.key as id, e.value as rows
               from platform.archive_runs r
              cross join lateral jsonb_each_text(r.expected || $3::text::jsonb) e
              where r.database_id = $1 and r.part = $2 and ($4::uuid is null or e.key::uuid > $4::uuid)
                and exists (select 1 from platform.tenants t where t.id = e.key::uuid)
              order by e.key::uuid limit $5`,
            [run.databaseId, run.part, JSON.stringify(counted), c.look ?? null, TENANT_BATCH],
          );
          return registeredMonths((sql, params) => tx.query(sql, params), {
            periodFrom: run.periodFrom,
            periodTo: run.periodTo,
            expected: Object.fromEntries(counts.map((n) => [n.id, Number(n.rows)])),
          });
        });
        const last = page.at(-1);
        if (!last) return null;
        const fault = await faultOf(store, page);
        if (fault) return fault;
        c.look = last.tenantId;
        if (page.length < TENANT_BATCH) return null;
        if (!room()) return 'more';
        await save();
      }
    };

    /** The tenant's whole file, from where it stands; false when the budget ended first. */
    const copyTenant = async (
      tenantId: string,
      bounds: { lowerId: string; upperId: string },
    ): Promise<boolean> => {
      const read = (after: RetainedPosition | null) =>
        readPartPage(tenantId, bounds, after, pageSize);
      let first: RetainedRow[] | null = null;
      const resumed = c.file !== null;
      if (c.file === null) {
        first = await read(null);
        if (first.length === 0) {
          // Not saved by itself: a stop before the next save only looks at it again.
          passed(tenantId);
          return true;
        }
        c.tenant = tenantId;
        c.file = newRetainedFile({
          tenantId,
          kind: 'audit',
          name: nameOf(c.attempt),
          source: 'archive',
          periodFrom: run.periodFrom,
          periodTo: run.periodTo,
          expiresAt: expiresAfter(run.periodTo, await auditKeepYears(tenantId)),
          after: null,
        });
      }
      if (!c.file.writer) {
        // Nothing of this copy is written yet: an object under the key is an earlier one's.
        if (!c.file.over && (await store.stat(c.file.key))) {
          if (resumed) {
            // Finished by a holder that woke late; saved before a byte goes under the new name.
            c.attempt += 1;
            c.file = { ...c.file, key: keyOf(tenantId, c.attempt) };
            await save();
          } else {
            c.file = { ...c.file, over: true };
          }
        }
        await hold();
      }
      const answer = await writeFile(tenantId, c.file, {
        pageSize,
        readPage: async (after) => {
          const page = first;
          first = null;
          if (page) return page;
          await pace();
          const next = await read(after);
          await hold();
          return next;
        },
        room,
        save: async (file) => {
          c.file = file;
          await save();
        },
      });
      if ('more' in answer) return false;
      // Years that staff changed while the file was written moved only the files registered then.
      await correctExpiry(tenantId, answer.done);
      await clearEarlier(tenantId, answer.done.key);
      files += 1;
      rows += answer.done.rows;
      passed(tenantId);
      counted[tenantId] = answer.done.rows;
      return true;
    };

    try {
      const part = (await status(run.databaseId)).find((p) => p.part === run.part);
      if (!part?.lowerId || !part.upperId) {
        // Gone without this run: nothing can be copied. Staff see it; a retry is possible.
        await fenced(
          run,
          `state = 'failed', error_code = 'not_archive_part', finished_at = $4::timestamptz,
           lease_until = null`,
          [at().toISOString()],
        );
        return { ran: true, units: 0, detail: { failed: 'not_archive_part' } };
      }
      const bounds = { lowerId: part.lowerId, upperId: part.upperId };
      const homeId = (seams.tenantDatabaseId ?? ((id: string) => id))(run.databaseId);
      if (run.begunBefore) {
        c.attempt = await copyNumber(run, homeId, ctx.tenantIds ? [...ctx.tenantIds] : null);
        Object.assign(c, { after: null, tenant: null, file: null });
        delete c.look;
        await save();
      }
      let ids: string[] = c.tenant && c.file ? [c.tenant] : [];
      let stopped = 'budget';
      while (room()) {
        if (ids.length === 0) {
          const next = await authDb('admin').query<{ id: string }>(
            `select t.id::text as id from platform.tenants t
              where ${heldSql('$1', '$5')} and ($2::uuid is null or t.id > $2::uuid)
                and ($3::uuid[] is null or t.id = any($3::uuid[]))
              order by t.id limit $4`,
            [
              homeId,
              c.after,
              ctx.tenantIds ? [...ctx.tenantIds] : null,
              TENANT_BATCH,
              run.databaseId,
            ],
          );
          ids = next.map((t) => t.id);
        }
        const tenantId = ids[0];
        if (tenantId === undefined) {
          const fault = await lookAtFiles();
          if (fault === 'more') break;
          if (fault) {
            await fenced(
              run,
              `state = 'failed', error_code = $4, finished_at = $5::timestamptz, cursor = $6::text::jsonb,
               lease_until = null, expected = expected || $7::text::jsonb`,
              [fault.code, at().toISOString(), kept(), JSON.stringify(counted)],
            );
            console.error(`lifecycle: archive ${run.databaseId} ${run.part}: ${fault.detail}`);
            return { ran: true, units: files, detail: { rows, failed: fault.code } };
          }
          await fenced(
            run,
            `state = 'copied', copied_at = $4::timestamptz, cursor = $6::text::jsonb,
             error_code = null, lease_until = null, expected = expected || $5::text::jsonb`,
            [at().toISOString(), JSON.stringify(counted), kept()],
          );
          return { ran: true, units: files, detail: { rows, copied: 1 } };
        }
        const now = await lookAgain(run, homeId, tenantId);
        if (now.waits) {
          stopped = 'move';
          break;
        }
        // An open file names its tenant already. For a tenant with a move the look counts for nothing:
        // what the row says under the lock of the move does.
        const held = now.moving && !c.file ? await name(tenantId, homeId) : now.held;
        if (!held && !c.file) {
          // Deleted, or its old copy is being removed, since the tenants were listed.
          passed(tenantId);
          ids.shift();
          continue;
        }
        let done: boolean;
        try {
          done = await copyTenant(tenantId, bounds);
        } catch (error) {
          if (error instanceof LifecycleError || (await tenantExists(tenantId))) throw error;
          // Deleted meanwhile: its deletion kept its rows, so this copy leaves nothing of it.
          if (c.file) await abortRetainedFile(store, c.file);
          await clearEarlier(tenantId, null);
          passed(tenantId);
          done = true;
        }
        if (!done) break;
        ids.shift();
        await pace();
      }
      await fenced(
        run,
        `cursor = $4::text::jsonb, error_code = null, lease_until = null,
         expected = expected || $5::text::jsonb`,
        [JSON.stringify(c), JSON.stringify(counted)],
      );
      return { ran: true, units: files, detail: { rows, stopped } };
    } catch (error) {
      if (error instanceof LifecycleError && error.code === 'lease_lost') {
        return { ran: true, units: files, detail: { rows, stopped: 'lease_lost' } };
      }
      try {
        await fenced(run, 'error_code = $4', [fleetErrorCode(error)]);
      } catch {
        // The error itself is what the tick reports.
      }
      throw error;
    }
  };
}

/**
 * The hourly part `retainedExpiry`: every retained file (of a deletion or an archive) whose
 * `expires_at` is before `ctx.now` is removed from the ops store, then its row gets `removed_at`.
 * Without an ops store it does nothing.
 */
export function createRetainedExpiry(seams: Pick<ArchiveSeams, 'store'> = {}): LifecyclePartRun {
  const storeOf = seams.store ?? opsStore;
  return async (ctx): Promise<LifecyclePartReport> => {
    const store = storeOf();
    if (!store) return { ran: false, units: 0, detail: { skipped: 'no_store' } };
    const db = authDb('admin');
    const only = ctx.tenantIds ? [...ctx.tenantIds] : null;
    const now = ctx.now.toISOString();
    let removed = 0;
    for (;;) {
      const due = await db.query<{ id: string; tenant_id: string; object_key: string }>(
        `select id::text as id, tenant_id::text as tenant_id, object_key
           from platform.retained_archives
          where removed_at is null and expires_at < $1::timestamptz
            and ($2::uuid[] is null or tenant_id = any($2::uuid[]))
          order by expires_at, id limit $3`,
        [now, only, EXPIRY_BATCH],
      );
      for (const file of due) {
        if (ctx.left() < RESERVE_MS) {
          return { ran: true, units: removed, detail: { stopped: 'budget' } };
        }
        const gone = await db.transaction(async (tx) => {
          // Looked at again under its lock: staff may have lengthened its years since the page was
          // read, and a change that comes now waits until the file is noted as removed.
          const [still] = await tx.query(
            `select 1 as one from platform.retained_archives
              where id = $1::uuid and removed_at is null and expires_at < $2::timestamptz
              for update`,
            [file.id, now],
          );
          if (!still) return false;
          // Only a retained file of the row's own tenant.
          if (isRetainedKeyOf(file.object_key, file.tenant_id)) await store.remove(file.object_key);
          await tx.query(
            `update platform.retained_archives set removed_at = $2::timestamptz
              where id = $1::uuid`,
            [file.id, now],
          );
          return true;
        });
        if (gone) removed += 1;
      }
      if (due.length < EXPIRY_BATCH) return { ran: true, units: removed };
    }
  };
}

/** The parts of the tick's lists (`index.ts`). */
export const archiveRuns: LifecyclePartRun = createArchiveRuns();
export const archiveSlice: LifecyclePart = { name: 'archiveSlice', run: createArchiveSlice() };
export const retainedExpiry: LifecyclePartRun = createRetainedExpiry();
