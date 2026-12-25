// Schedules (docs/design/part-02.md section 2.9): `defineSchedule` registers them in this process;
// `syncSchedules` writes them into the queue's `jobs.schedules`; `runSchedules` claims the due ones
// with one `update … returning` and queues one job per active tenant of the queue's database whose
// features include the job's feature (a job without it would only be skipped when it runs). The
// tenants come from `database_tenants`, so a pass costs what its own database holds; a database
// another region serves has none here (docs/design/part-31.md 2.19). Two
// processes never both claim one due row, and the queue's exclusive key (`<job>:<tenant id>#0`)
// keeps a second job away while an earlier run for that tenant still waits or runs.
import { appRegionProblem, type PlatformApi, platformApi, sweepLocalTenants } from '@erp/db';
import {
  type Queue,
  type QueueJobData,
  type QueueSchedule,
  servesQueueDatabase,
} from '@erp/db/queue';
import { registeredSchedules, type ScheduleDef } from './registry.ts';

/** How often a worker claims its due schedules (milliseconds). */
export const SCHEDULE_EVERY_MS = 10_000;
/** The page size of the walk over the active tenants of the queue's database. */
const TENANT_PAGE = 500;
const MAX_LOG_MESSAGE = 300;

export interface ScheduleOptions {
  /**
   * Only these of the registered schedules (names this process does not know are ignored). When
   * `tenantIds` is set and this is not, no schedule is synced or claimed.
   */
  scheduleNames?: readonly string[];
  /** Test seam: queue only these tenants (tests share one database). */
  tenantIds?: readonly string[];
  /** `runSchedules`: told the names it claimed, before anything else can fail; not when none was. */
  onClaimed?: (names: readonly string[]) => void;
}

/** What one `runSchedules` call did. */
export interface ScheduleCounts {
  /** Schedules claimed. */
  claimed: number;
  /** Queue jobs sent. */
  sent: number;
  /** Jobs not sent because an earlier run for that tenant still waits or runs. */
  waiting: number;
}

/** The registered schedules within the scope of `options`, in registration order. */
function inScope(options: ScheduleOptions): ScheduleDef[] {
  const all = registeredSchedules();
  if (options.scheduleNames) {
    const wanted = new Set(options.scheduleNames);
    return all.filter((s) => wanted.has(s.name));
  }
  // A test that restricts tenants never claims a schedule by accident.
  if (options.tenantIds) return [];
  return all;
}

function logError(fields: Record<string, unknown>, error: unknown): void {
  const e = error as { code?: unknown } | null | undefined;
  // The message of a failed send may carry data: only the code is logged.
  console.error(
    `schedules.error ${JSON.stringify({
      ...fields,
      code: typeof e?.code === 'string' ? e.code.slice(0, MAX_LOG_MESSAGE) : undefined,
    })}`,
  );
}

/** Writes the registered schedules (within `options`) into `jobs.schedules` of the queue. */
export async function syncSchedules(queue: Queue, options: ScheduleOptions = {}): Promise<void> {
  const defs: QueueSchedule[] = inScope(options).map((s) => ({
    name: s.name,
    job: s.job.name,
    everySeconds: s.everySeconds,
  }));
  if (defs.length === 0) return;
  await queue.syncSchedules(defs);
}

/** SQLSTATE of a call to a function the database does not have. */
const UNDEFINED_FUNCTION = '42883';
/** True once this process logged that `database_tenants` is missing. */
let missingLogged = false;

/**
 * One page of active tenant ids for `databaseId`, ascending, after `after`. New code can run
 * before platform migration 3022 is applied, and the schedules are claimed by then (`next_run_at`
 * has moved): when `database_tenants` does not exist the page comes from `sweepLocalTenants`, which
 * also names tenants of the region's other databases (the caller drops them). Any other error is
 * thrown.
 */
async function tenantPage(
  api: PlatformApi,
  databaseId: string,
  after: string | null,
): Promise<string[]> {
  try {
    return await api.database_tenants(databaseId, after, TENANT_PAGE);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== UNDEFINED_FUNCTION) throw error;
    if (!missingLogged) {
      missingLogged = true;
      console.warn(
        `schedules.fallback ${JSON.stringify({ databaseId, missing: 'platform_api.database_tenants', using: 'platform_api.sweep_region_tenants' })}`,
      );
    }
    return sweepLocalTenants(after, TENANT_PAGE, { api });
  }
}

/** An active tenant of the queue's database and the features it has now. */
interface ScheduledTenant {
  id: string;
  features: readonly string[];
}

/**
 * The active tenants whose database is `databaseId`, walked in pages, with their features. Each is
 * looked at again: one that was closed or moved to another database after its page was read is
 * left out.
 */
async function tenantsOf(
  databaseId: string,
  only: ReadonlySet<string> | null,
): Promise<ScheduledTenant[]> {
  const api = platformApi();
  const out: ScheduledTenant[] = [];
  let after: string | null = null;
  for (;;) {
    const ids = await tenantPage(api, databaseId, after);
    if (ids.length === 0) return out;
    for (const id of ids) {
      after = id;
      if (only && !only.has(id)) continue;
      const runtime = await api.tenant_runtime(id);
      if (runtime && runtime.status === 'active' && runtime.databaseId === databaseId) {
        out.push({ id, features: runtime.features });
      }
    }
    if (ids.length < TENANT_PAGE) return out;
  }
}

/**
 * True when a run of `job` for this tenant would get past the feature check of `runJob`: a staff
 * job is never checked, a tenant job needs its feature. A job that would only be skipped is not
 * queued, so a schedule of a feature few tenants have costs one queue job per such tenant, not
 * one per active tenant (found when the hourly notification schedules filled the cron route's
 * drain with skipped jobs).
 */
function wouldRun(job: ScheduleDef['job'], tenant: ScheduledTenant): boolean {
  return job.queue === 'staff' || tenant.features.includes(job.feature);
}

/**
 * Claims the due schedules of this process (or `scheduleNames`, a subset of them) and sends one
 * queue job per active tenant of the queue's database that has the job's feature. A row this
 * process did not register is never claimed. On a database another region serves it sends nothing.
 * Throws, before it claims anything, while `APP_REGION`
 * is unfit (`appRegionProblem`): such a process serves no tenant, and a schedule it claimed would
 * be lost for the tenants of the region.
 */
export async function runSchedules(
  queue: Queue,
  options: ScheduleOptions = {},
): Promise<ScheduleCounts> {
  const counts: ScheduleCounts = { claimed: 0, sent: 0, waiting: 0 };
  const scope = inScope(options);
  if (scope.length === 0) return counts;
  const problem = appRegionProblem();
  if (problem) throw new Error(problem);
  // Before the claim too: while nobody can tell whose the database is, its schedules stay due.
  const served = await servesQueueDatabase(queue.databaseId);
  const byName = new Map(scope.map((s) => [s.name, s]));
  const claimed = await queue.claimSchedules([...byName.keys()]);
  if (claimed.length === 0) return counts;
  options.onClaimed?.(claimed.map((c) => c.name));
  counts.claimed = claimed.length;
  const only = options.tenantIds ? new Set(options.tenantIds) : null;
  const tenants = served ? await tenantsOf(queue.databaseId, only) : [];
  for (const row of claimed) {
    const schedule = byName.get(row.name);
    if (!schedule) continue;
    const job = schedule.job;
    for (const tenant of tenants) {
      if (!wouldRun(job, tenant)) continue;
      const tenantId = tenant.id;
      const data: QueueJobData = { v: 1, job: job.name, tenantId, ref: null, n: 0 };
      try {
        const id = await queue.send(job.queue, data);
        if (id === null) counts.waiting++;
        else counts.sent++;
      } catch (error) {
        logError({ schedule: row.name, tenantId, databaseId: queue.databaseId }, error);
      }
    }
  }
  console.log(
    `schedules.run ${JSON.stringify({ databaseId: queue.databaseId, schedules: claimed.map((c) => c.name), ...counts })}`,
  );
  return counts;
}

/**
 * The names of the schedules a sleeping database has to wake for: registered (within `options`),
 * without `mayWait`, and with a job that would run for at least one active tenant of `databaseId`.
 * For `Queue.nextWork`; a due row of any other schedule leaves the database asleep.
 */
export async function wakingSchedules(
  databaseId: string,
  options: ScheduleOptions = {},
): Promise<string[]> {
  const waking = inScope(options).filter((s) => !s.mayWait);
  if (waking.length === 0 || !(await servesQueueDatabase(databaseId))) return [];
  const tenants = await tenantsOf(
    databaseId,
    options.tenantIds ? new Set(options.tenantIds) : null,
  );
  return waking.filter((s) => tenants.some((t) => wouldRun(s.job, t))).map((s) => s.name);
}
