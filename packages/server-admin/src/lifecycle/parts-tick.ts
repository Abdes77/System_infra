// The hourly look at the dated parts (docs/design/part-11.md 4.1, T11AS08; docs/DECISIONS.md "T11A
// (orchestrator, rescue of T11AS02)"). Parts are made and old outbox days dropped only by the database
// owner (`pnpm db:migrate`, `pnpm db:parts`); this only watches them. The admin cron route runs it after
// its drain and the staff worker after each of its lifecycle ticks (`runLifecycleWorkerTick`). Once per
// hour per id of `platform.databases` (job cursor `lifecycle.parts:<id>` holding the UTC hour, taken in
// one statement right before the read, so two processes never both look) it reads `datedPartsStatus` as
// the role the database is reached by (T12H; read only: no DDL, no definer function of its own), writes
// one log line `lifecycle.parts` (the database id, the ends, the estimates, the warnings; no tenant data)
// and reports each warning through `throttledReport` with the command to run. An error of one database is
// reported the same way and is not tried again in that hour. A skip has a log line, once an hour: an id
// that is not in service and that no address names keeps its hour; one that this process does not reach
// keeps it due, for a host that does. When the registry cannot be read, only the databases of the
// environment are looked at: any other id is skipped with that reason and stays due as well. It stops when
// its time is spent; the next call goes on.
import {
  authDb,
  type DatedPartStatus,
  type DatedPartsWarning,
  datedPartsDatabaseIds,
  datedPartsReport,
  datedPartsStatus,
  platformApi,
  TenantReachOffError,
} from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { EVERY_REACHED, type ReachOf, unreachedIn, unreachedOf } from '../fleet/unreached.ts';

/** The command a warning names. */
export const PARTS_COMMAND =
  'run `pnpm db:parts` with the owner URLs (docs/RUNBOOK.md, "Dated parts: the hourly warnings")';

/** Test seams of the hourly look; every one defaults to the real thing. */
export interface CronPartsSeams {
  /** The ids of `platform.databases`; default: read as `erp_admin`. */
  databaseIds?: () => Promise<readonly string[]>;
  /** The tenant database ids in service; default: `datedPartsDatabaseIds()`. */
  configuredIds?: () => readonly string[] | Promise<readonly string[]>;
  /**
   * The ids the environment alone names for the staff side, taken when `configuredIds` fails
   * (the registry cannot be read); default: `datedPartsDatabaseIds({ registry: false })`.
   */
  environmentIds?: () => readonly string[] | Promise<readonly string[]>;
  /** The status read; default: `datedPartsStatus`. */
  status?: (databaseId: string) => Promise<DatedPartStatus[]>;
  /** As which role this process opens a database; default `tenantReach`, with `status` every one. */
  reachOf?: ReachOf;
  /** The clock (the hour and the time left); default: the current time. */
  now?: () => Date;
}

export interface PartsTickOptions {
  seams?: CronPartsSeams;
  /** When the route's time is spent (ms since the epoch, on the clock of `seams.now`). */
  deadline: number;
  /** Hands an error to the reporter (as the route's). */
  report: (error: unknown, info: { requestId: string }) => unknown;
  requestId: string;
}

/** What one call did: databases read, skipped, failed; warnings found. */
export interface PartsTickSummary {
  read: number;
  skipped: number;
  failed: number;
  warnings: number;
  /** Of the skipped ones those this process does not reach, by id. Absent: none. */
  unreached?: string[];
}

/** The UTC hour of `t`: `2026-12-18T10`. */
export const hourOf = (t: Date): string => t.toISOString().slice(0, 13);

/** The job cursor of one database. */
export const partsCursor = (databaseId: string): string => `lifecycle.parts:${databaseId}`;

/** The ids of `platform.databases`, read as `erp_admin` (also the archive runs', `archive.ts`). */
export async function platformDatabaseIds(): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>(
    'select id from platform.databases order by id',
  );
  return rows.map((r) => String(r.id));
}

/**
 * Moves the cursor of a database to `hour`, in one statement; false when another process was there
 * first. The cursor is the hour itself, as text.
 */
async function claimHour(cursor: string, hour: string): Promise<boolean> {
  const rows = await authDb('admin').query(
    `insert into platform.job_cursors as c (name, cursor, updated_at) values ($1, $2, now())
     on conflict (name) do update set cursor = excluded.cursor, updated_at = excluded.updated_at
       where coalesce(c.cursor, '') < excluded.cursor
     returning name`,
    [cursor, hour],
  );
  return rows.length === 1;
}

/** Leaves the hour that was just taken to a host that reaches the database. */
async function giveHourBack(cursor: string, hour: string): Promise<void> {
  await authDb('admin').query(
    `update platform.job_cursors set cursor = '', updated_at = now() where name = $1 and cursor = $2`,
    [cursor, hour],
  );
}

/** The last skip this process wrote a line about, by database: the worker comes by every 30 s. */
const skipsSaid = new Map<string, string>();
function saySkipped(databaseId: string, hour: string, skipped: string): void {
  const of = `${hour} ${skipped}`;
  if (skipsSaid.get(databaseId) === of) return;
  skipsSaid.set(databaseId, of);
  console.info(`lifecycle.parts ${JSON.stringify({ database: databaseId, skipped })}`);
}

const describeWarning = (databaseId: string, w: DatedPartsWarning): string => {
  const what =
    w.code === 'horizon_short'
      ? `the last part of ${w.table} ends ${w.end ?? 'nowhere (no part)'}`
      : w.code === 'overflow'
        ? `the default part of ${w.table} holds about ${w.estRows} row(s)`
        : `${w.part} of ${w.table} is over 16 days old and not dropped`;
  return `lifecycle.parts: ${w.code} on database ${databaseId}: ${what}; ${PARTS_COMMAND}`;
};

/**
 * The hourly look, for every database whose hour is due, until `deadline`. Never throws: an error
 * of the list or of a database is logged and reported, and the caller's answer is unaffected.
 */
export async function partsTick(options: PartsTickOptions): Promise<PartsTickSummary> {
  const { seams = {}, deadline, requestId } = options;
  const now = seams.now ?? (() => new Date());
  const status = seams.status ?? ((id: string) => datedPartsStatus(id));
  const reachOf = seams.reachOf ?? (seams.status ? EVERY_REACHED : undefined);
  const summary: PartsTickSummary = { read: 0, skipped: 0, failed: 0, warnings: 0 };
  const unreached = new Set<string>();
  const report = (key: string, error: Error) =>
    throttledReport(
      (e, info) => Promise.resolve(options.report(e, info)).then(() => undefined),
      key,
      error,
      { requestId },
    );
  let ids: readonly string[];
  let configured: Set<string>;
  // False when `configured` is the environment's list alone: an id missing from it may well have
  // an admin connection in the registry.
  let registryRead = true;
  try {
    ids = await (seams.databaseIds ?? platformDatabaseIds)();
    let reachable: readonly string[];
    try {
      reachable = await (seams.configuredIds ?? (() => datedPartsDatabaseIds()))();
    } catch (error) {
      // The registry cannot be read (a key ring that does not parse, a credential that does not
      // open): reported, and the look goes on for the databases the environment names, as it did
      // before the registry (docs/design/part-30.md 2.2: the environment still wins).
      console.error(
        'admin cron: lifecycle.parts could not read the registry; looking at the databases of the environment',
      );
      report(
        'admin-cron:parts:registry',
        reportableError(error, 'admin cron: lifecycle.parts could not read the registry'),
      );
      registryRead = false;
      reachable = await (
        seams.environmentIds ?? (() => datedPartsDatabaseIds({ registry: false }))
      )();
    }
    configured = new Set(reachable.map((id) => id.toLowerCase()));
  } catch (error) {
    console.error('admin cron: lifecycle.parts could not list the databases');
    report('admin-cron:parts:list', reportableError(error, 'admin cron: lifecycle.parts failed'));
    return summary;
  }
  const api = platformApi('admin');
  const failed = (databaseId: string, error: unknown): void => {
    summary.failed++;
    console.error(`admin cron: lifecycle.parts failed on database ${databaseId}`);
    report(
      `admin-cron:parts:${databaseId}:error`,
      reportableError(error, 'admin cron: lifecycle.parts failed'),
    );
  };
  for (const databaseId of ids) {
    if (now().getTime() >= deadline) break;
    const hour = hourOf(now());
    const cursor = partsCursor(databaseId);
    const leaveOut = (skipped: string): void => {
      summary.skipped++;
      saySkipped(databaseId, hour, skipped);
    };
    const inService = configured.has(databaseId.toLowerCase());
    try {
      const last = await api.job_cursor_get(cursor);
      if (last !== null && last !== '' && last >= hour) continue;
      // Nothing is known about this database: the next call looks again.
      if (!inService && !registryRead) {
        leaveOut('the registry could not be read');
        continue;
      }
      if (inService && (await unreachedOf([databaseId], reachOf)).length > 0) {
        unreached.add(databaseId);
        leaveOut('not reached from here');
        continue;
      }
      if (!(await claimHour(cursor, hour))) continue;
    } catch (error) {
      failed(databaseId, error);
      continue;
    }
    if (!inService) {
      leaveOut('not in service, and no address names it');
      continue;
    }
    try {
      const at = now();
      const result = datedPartsReport(await status(databaseId), at);
      summary.read++;
      summary.warnings += result.warnings.length;
      console.info(
        `lifecycle.parts ${JSON.stringify({
          database: databaseId,
          ends: Object.fromEntries(result.tables.map((t) => [t.table, t.end])),
          estimates: Object.fromEntries(result.tables.map((t) => [t.table, t.defaultEstRows])),
          warnings: result.warnings,
        })}`,
      );
      for (const w of result.warnings) {
        report(
          `admin-cron:parts:${databaseId}:${w.code}:${w.table}`,
          new Error(describeWarning(databaseId, w)),
        );
      }
    } catch (error) {
      if (!(error instanceof TenantReachOffError)) {
        failed(databaseId, error);
        continue;
      }
      // Not reached any more since the question.
      unreached.add(databaseId);
      leaveOut('not reached from here');
      await giveHourBack(cursor, hour).catch((e: unknown) => failed(databaseId, e));
    }
  }
  return { ...summary, ...unreachedIn(unreached) };
}
