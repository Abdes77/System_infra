// The hourly look at the dated parts from the admin cron route (docs/design/part-11.md 4.1,
// T11AS08; docs/DECISIONS.md "T11A (orchestrator, rescue of T11AS02)"). Parts are made and old
// outbox days dropped only by the database owner (`pnpm db:migrate`, `pnpm db:parts`); the route
// only watches them. After its drain, once per hour per id of `platform.databases` (job cursor
// `lifecycle.parts:<id>` holding the UTC hour), it reads `datedPartsStatus` as the role the database is
// reached by (T12H; read only: no DDL, no definer function of its own), writes one log line
// `lifecycle.parts` (the database id, the ends, the estimates, the warnings; no tenant data) and reports each warning
// through `throttledReport` with the command to run. An error of one database is reported the
// same way and its cursor is set anyway (retried next hour); an id that is not in service, or that
// this process does not reach, is skipped with a log line. When the registry cannot be read, only the
// databases of the environment are looked at: any other id is skipped with that reason and keeps its cursor, so the
// next call looks at it again. It stops when the route's time is spent; the next call goes on.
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
import { unreachedIn } from '../fleet/unreached.ts';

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
  for (const databaseId of ids) {
    if (now().getTime() >= deadline) break;
    const hour = hourOf(now());
    const cursor = partsCursor(databaseId);
    try {
      const last = await api.job_cursor_get(cursor);
      if (last !== null && last !== '' && last >= hour) continue;
    } catch (error) {
      summary.failed++;
      console.error(`admin cron: lifecycle.parts failed on database ${databaseId}`);
      report(
        `admin-cron:parts:${databaseId}:error`,
        reportableError(error, 'admin cron: lifecycle.parts failed'),
      );
      continue;
    }
    if (!configured.has(databaseId.toLowerCase())) {
      summary.skipped++;
      const skipped = registryRead
        ? 'no admin connection is configured'
        : 'the registry could not be read';
      console.info(`lifecycle.parts ${JSON.stringify({ database: databaseId, skipped })}`);
      // Nothing is known about this database: its hour stays due, and the next call looks again.
      if (!registryRead) continue;
    } else {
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
        if (error instanceof TenantReachOffError) {
          summary.skipped++;
          unreached.add(databaseId);
          const skipped = `not reached: ${error.why}`;
          console.info(`lifecycle.parts ${JSON.stringify({ database: databaseId, skipped })}`);
        } else {
          summary.failed++;
          console.error(`admin cron: lifecycle.parts failed on database ${databaseId}`);
          report(
            `admin-cron:parts:${databaseId}:error`,
            reportableError(error, 'admin cron: lifecycle.parts failed'),
          );
        }
      }
    }
    // Set after a read, an error and a skip for want of a connection: the next look is in the next
    // hour.
    try {
      await api.job_cursor_set(cursor, hour);
    } catch (error) {
      console.error(`admin cron: lifecycle.parts could not keep the hour of ${databaseId}`);
      report(
        `admin-cron:parts:${databaseId}:cursor`,
        reportableError(error, 'admin cron: lifecycle.parts failed'),
      );
    }
  }
  return { ...summary, ...unreachedIn(unreached) };
}
