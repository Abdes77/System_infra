// The archive of old audit months (track T11F, docs/design/part-11.md 2.16 and 4.6; Q11.82,
// Q11.83; docs/DECISIONS.md "T11F plan"): the copy side, which runs in the lifecycle tick as the role
// each database is reached by (T12H) and never drops anything. Of a database that this process does not
// reach nothing is read and no run is claimed; the tick names it. Three parts:
//
//   archiveRuns     hourly (LIFECYCLE_HOURLY), on a claim per database: for each id of
//                   `platform.databases` that is in service and reached from here, one
//                   `platform.archive_runs` row (`queued`) per month part of the
//                   audit log that ended more than ARCHIVE_AFTER_MONTHS ago.
//   archiveSlice    every tick (LIFECYCLE_PER_TICK): one slice of one open run. It copies the
//                   part's rows of every tenant of that database (any status, in id order) to
//                   `retained/<tenant>/audit/<YYYY-MM>-archive.jsonl.gz` through the one writer of
//                   retained files, notes the rows of each tenant in `expected`, and ends `copied`.
//                   A tenant without rows gets neither file nor entry.
//   retainedExpiry  hourly: the retained files whose years are over leave the ops store.
//
// The drop is the owner's: `finishArchiveRuns` (`packages/db/src/archive-drop.ts`), run by
// `pnpm db:parts`, compares the part with `expected` and drops it only when they are equal.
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
// A copy made again (`pnpm db:parts --retry-archive`) writes the same keys. The file of the run
// before is removed when its new copy starts, right after that start was saved under the lease:
// from then on a finished object under the key is this copy's own, which is how a resumed
// `writeRetainedFile` recognises a file it had finished. The part is still in the database then.
//
// The copy is background work beside the saves of the same database (T11FS15ac): it reads a tenant
// once, writes to the run once per page, and after each tenant and page it rests as long as that
// took (COPY_REST_SHARE), at most COPY_REST_MAX_MS.
import {
  AUDIT_TABLES,
  auditPartRows,
  authDb,
  type DatedPartStatus,
  datedPartsDatabaseIds,
  datedPartsStatus,
  getTenantDb,
  type LogTx,
  type Row,
  TenantReachOffError,
} from '@erp/db';
import { fleetErrorCode } from '../fleet/tick.ts';
import { EVERY_REACHED, type ReachOf, unreachedOf } from '../fleet/unreached.ts';
import {
  LifecycleError,
  type LifecyclePart,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
} from './operations.ts';
import { isRetainedKeyOf, type OpsStore, opsStore } from './ops-store.ts';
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
  /** The ids of `platform.databases`. */
  databaseIds?: () => Promise<readonly string[]>;
  /** The tenant database ids in service; default `datedPartsDatabaseIds()`. */
  configuredIds?: () => readonly string[] | Promise<readonly string[]>;
  /**
   * The ids the environment alone names for the staff side, taken when `configuredIds` fails
   * (the registry cannot be read); default `datedPartsDatabaseIds({ registry: false })`.
   */
  environmentIds?: () => readonly string[] | Promise<readonly string[]>;
  /** The parts of a database; default `datedPartsStatus`. */
  status?: (databaseId: string) => Promise<DatedPartStatus[]>;
  /**
   * As which role this process opens a tenant database; default `tenantReach`. With a `status` of
   * their own the databases need not exist, and none is asked.
   */
  reachOf?: ReachOf;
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

/** The reach of a claim: databases of a caller's own `status` need not exist, and none is asked. */
const reachOfSeams = (seams: ArchiveSeams): ReachOf | undefined =>
  seams.reachOf ?? (seams.status ? EVERY_REACHED : undefined);

/**
 * The hourly part `archiveRuns`: it claims each database right before it reads it. A database that
 * cannot be read does not stop the others; its error is thrown after them, so the tick reports it. The same goes for a registry that cannot be
 * read: the databases of the environment are looked at, then its error is thrown.
 */
export function createArchiveRuns(seams: ArchiveSeams = {}): LifecyclePartRun {
  const status = seams.status ?? ((id: string) => datedPartsStatus(id));
  const run = async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const { claims } = ctx;
    const reachable = await configuredOf(seams, ctx);
    const configured = new Set(reachable.ids);
    const ids = (await (seams.databaseIds ?? platformDatabaseIds)()).filter((id) =>
      configured.has(id.toLowerCase()),
    );
    const db = authDb('admin');
    let created = 0;
    let ran = !claims;
    // Told once an hour, on the part's hour without an id, whether a database is due or not.
    const told = 'failure' in reachable && (!claims || (await claims.platform()));
    const failures: unknown[] = told ? [reachable.failure] : [];
    for (const databaseId of claims ? await claims.due(ids, reachOfSeams(seams)) : ids) {
      if (ctx.left() < RESERVE_MS) {
        return { ran, units: created, detail: { stopped: 'budget' } };
      }
      if (claims && (await claims.take([databaseId])).length === 0) continue;
      ran = true;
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
        if (error instanceof TenantReachOffError) {
          ctx.leftOut?.(databaseId);
          await claims?.giveBack(databaseId);
        } else failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
    return { ran, units: created };
  };
  return Object.assign(run, { ownClaims: true as const });
}

/** Where a run stands between two pages: plain JSON in `archive_runs.cursor`. */
interface ArchiveCursor {
  /** The last tenant finished (id order); null before the first. */
  after: string | null;
  /** The tenant whose file is open, with `file`; null between two tenants. */
  tenant: string | null;
  file: RetainedFileCursor | null;
}

interface ClaimedRun {
  databaseId: string;
  part: string;
  periodFrom: string;
  periodTo: string;
  cursor: ArchiveCursor;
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

/** An open run whose lease is free at `$1`. */
const DUE = `state in ('queued', 'running')
      and (lease_until is null or lease_until < $1::timestamptz)`;

/** Those of `databaseIds` (lower case) with a run to claim: only they are asked for their reach. */
async function databasesDue(databaseIds: readonly string[], now: Date): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>(
    `select distinct lower(database_id) as id from platform.archive_runs
      where lower(database_id) = any($2::text[]) and ${DUE}`,
    [now.toISOString(), [...databaseIds]],
  );
  return rows.map((r) => r.id);
}

/** Claims the open run of the oldest month whose lease is free, in one statement. */
async function claimRun(databaseIds: readonly string[], now: Date): Promise<ClaimedRun | null> {
  const lease = new Date(now.getTime() + ARCHIVE_LEASE_MS).toISOString();
  const [row] = await authDb('admin').query<RunRow>(
    `update platform.archive_runs
        set state = 'running', lease_until = $2::timestamptz
      where (database_id, part) = (
              select database_id, part from platform.archive_runs
               where lower(database_id) = any($3::text[]) and ${DUE}
               order by period_from, database_id, part
               limit 1
               for update skip locked)
        and ${DUE}
      returning database_id, part, ${iso('period_from')}, ${iso('period_to')}, cursor`,
    [now.toISOString(), lease, [...databaseIds]],
  );
  if (!row) return null;
  return {
    databaseId: row.database_id,
    part: row.part,
    periodFrom: row.period_from,
    periodTo: row.period_to,
    cursor: {
      after: row.cursor?.after ?? null,
      tenant: row.cursor?.tenant ?? null,
      file: row.cursor?.file ?? null,
    },
    lease,
  };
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
  return getTenantDb(tenantId).read(async (tx) => {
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
  const reachOf = reachOfSeams(seams);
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

    const due = await databasesDue(databaseIds, at());
    const off = await unreachedOf(due, reachOf);
    for (const databaseId of off) ctx.leftOut?.(databaseId);
    const reached = due.filter((id) => !off.includes(id));
    const run = reached.length > 0 ? await claimRun(reached, at()) : null;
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
    /** Goes on after tenant `id`. */
    const passed = (id: string) => {
      c.after = id;
      c.tenant = null;
      c.file = null;
    };

    /** The tenant's whole file, from where it stands; false when the budget ended first. */
    const copyTenant = async (
      tenantId: string,
      bounds: { lowerId: string; upperId: string },
    ): Promise<boolean> => {
      const read = (after: RetainedPosition | null) =>
        readPartPage(tenantId, bounds, after, pageSize);
      let first: RetainedRow[] | null = null;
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
          name: `${monthOf(run.periodFrom).name}-archive`,
          source: 'archive',
          periodFrom: run.periodFrom,
          periodTo: run.periodTo,
          expiresAt: expiresAfter(run.periodTo, await auditKeepYears(tenantId)),
          after: null,
        });
      }
      if (!c.file.writer) {
        if (await store.stat(c.file.key)) {
          // Nothing of this copy is written yet: an object under the key is an earlier run's.
          await save();
          await store.remove(c.file.key);
        } else await hold();
      }
      const answer = await writeRetainedFile({
        store,
        tenantId,
        file: c.file,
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
      let ids: string[] = c.tenant && c.file ? [c.tenant] : [];
      while (room()) {
        if (ids.length === 0) {
          const next = await authDb('admin').query<{ id: string }>(
            `select id::text as id from platform.tenants
              where database_id = $1 and ($2::uuid is null or id > $2::uuid)
                and ($3::uuid[] is null or id = any($3::uuid[]))
              order by id limit $4`,
            [homeId, c.after, ctx.tenantIds ? [...ctx.tenantIds] : null, TENANT_BATCH],
          );
          ids = next.map((t) => t.id);
        }
        const tenantId = ids[0];
        if (tenantId === undefined) {
          await fenced(
            run,
            `state = 'copied', copied_at = $4::timestamptz, cursor = '{}', error_code = null,
             lease_until = null, expected = expected || $5::text::jsonb`,
            [at().toISOString(), JSON.stringify(counted)],
          );
          return { ran: true, units: files, detail: { rows, copied: 1 } };
        }
        let done: boolean;
        try {
          done = await copyTenant(tenantId, bounds);
        } catch (error) {
          if (error instanceof LifecycleError || (await tenantExists(tenantId))) throw error;
          // Deleted meanwhile: its deletion kept its rows, so this copy leaves nothing of it.
          if (c.file) await abortRetainedFile(store, c.file);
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
      return { ran: true, units: files, detail: { rows, stopped: 'budget' } };
    } catch (error) {
      if (error instanceof LifecycleError && error.code === 'lease_lost') {
        return { ran: true, units: files, detail: { rows, stopped: 'lease_lost' } };
      }
      if (error instanceof TenantReachOffError) {
        // Not reached any more since the claim: from the last saved page, by whoever reaches it.
        ctx.leftOut?.(run.databaseId);
        await fenced(run, 'lease_until = null', []).catch(() => {});
        return { ran: true, units: files, detail: { rows, stopped: 'unreached' } };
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
 * Without an ops store it does nothing, and the tick leaves its hour to a host that has one.
 */
export function createRetainedExpiry(seams: Pick<ArchiveSeams, 'store'> = {}): LifecyclePartRun {
  const storeOf = seams.store ?? opsStore;
  const run = async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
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
  return Object.assign(run, { ready: () => (storeOf() ? null : 'no_store') });
}

/** The parts of the tick's lists (`index.ts`). */
export const archiveRuns: LifecyclePartRun = createArchiveRuns();
export const archiveSlice: LifecyclePart = { name: 'archiveSlice', run: createArchiveSlice() };
export const retainedExpiry: LifecyclePartRun = createRetainedExpiry();
