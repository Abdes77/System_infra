// Schedules (docs/design/part-02.md section 2.9): `defineSchedule` registers them in this process;
// `syncSchedules` writes them into the queue's `jobs.schedules`; `runSchedules` claims the due ones
// with one `update … returning` and queues one job per active tenant of the queue's database whose
// features include the job's feature (a job without it would only be skipped when it runs). The
// tenants come from `database_tenants`, so a pass costs what its own database holds; the closed ones
// of a job that `settles` (`account.ts`) from `settling_tenants`, asked for only then. A
// schedule with `due` asks it for the tenants and queues a job for those of them only. Two
// processes never both claim one due row, and the queue's exclusive key (`<job>:<tenant id>#0`)
// keeps a second job away while an earlier run for that tenant still waits or runs.
import {
  appRegionProblem,
  type PlatformApi,
  platformApi,
  servesDatabase,
  sweepLocalTenants,
} from '@erp/db';

import type { Queue, QueueJobData, QueueSchedule } from '@erp/db/queue';
import { accountDecision, accountOpen, goesOn, jobFeatures } from './account.ts';
import { accountOf, DEFAULT_DUE_LIMIT, registeredSchedules, type ScheduleDef } from './registry.ts';

/** How often a worker claims its due schedules (milliseconds). */
export const SCHEDULE_EVERY_MS = 10_000;
/** The page size of the walk over the active tenants of the queue's database. */
const TENANT_PAGE = 500;
const MAX_LOG_MESSAGE = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
 * before platform migration 3022 is applied, and no schedule may stop for it: when
 * `database_tenants` does not exist the page comes from `sweepLocalTenants`, which also names the
 * tenants of the region's other databases (the caller drops them). Any other error is thrown.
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

/** True once this process logged that `settling_tenants` is missing. */
let settlingMissingLogged = false;

/**
 * One page of the closed tenants of `databaseId` that still settle. Without the function (platform
 * migration 4534 is not applied yet) there is none, as before it, and no schedule stops for it.
 */
async function settlingPage(
  api: PlatformApi,
  databaseId: string,
  after: string | null,
): Promise<string[]> {
  try {
    return await api.settling_tenants(databaseId, after, TENANT_PAGE);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== UNDEFINED_FUNCTION) throw error;
    if (!settlingMissingLogged) {
      settlingMissingLogged = true;
      console.warn(
        `schedules.fallback ${JSON.stringify({ databaseId, missing: 'platform_api.settling_tenants', using: 'none' })}`,
      );
    }
    return [];
  }
}

/**
 * A tenant of the queue's database, the features a job of it may count on now and whether its
 * account is open (`account.ts`).
 */
interface ScheduledTenant {
  id: string;
  features: readonly string[];
  /** The features the plan gives: what a job that `records` or `settles` reads. */
  planFeatures: readonly string[];
  open: boolean;
  /** Closed, and its deletion has not begun to remove rows: only a job that `settles` runs. */
  closed: boolean;
}

/**
 * The active tenants whose database is `databaseId`, walked in pages, with their features, then,
 * `withClosed`, its closed ones that still settle. Each is looked at again: an active one that was
 * closed, or one that moved to another database, after its page was read is left out.
 */
async function tenantsOf(
  databaseId: string,
  only: ReadonlySet<string> | null,
  withClosed: boolean,
): Promise<ScheduledTenant[]> {
  const api = platformApi();
  const active = await walk(api, databaseId, only, tenantPage, 'active');
  if (!withClosed) return active;
  return active.concat(await walk(api, databaseId, only, settlingPage, 'closed'));
}

/**
 * Tenant `id` as a schedule sees it when it has `status` and its database is `databaseId`, else
 * null.
 */
async function scheduledTenant(
  api: PlatformApi,
  id: string,
  databaseId: string,
  status: 'active' | 'closed',
): Promise<ScheduledTenant | null> {
  const runtime = await api.tenant_runtime(id);
  if (runtime?.status !== status || runtime.databaseId !== databaseId) return null;
  let billing: Awaited<ReturnType<typeof api.billing_state>>;
  try {
    billing = await api.billing_state(id);
  } catch (error) {
    // A tenant deleted between the two reads has no billing state: it alone is passed by,
    // and the round goes on for every other tenant (review R5, SHOULD 1).
    if ((error as { code?: unknown } | null)?.code !== 'TENANT_NOT_FOUND') throw error;
    logError({ schedule: null, tenantId: id, databaseId }, error);
    return null;
  }
  return {
    id,
    features: jobFeatures(runtime.features, billing),
    planFeatures: runtime.features,
    open: accountOpen({ status: runtime.status, stage: billing.stage }),
    closed: status === 'closed',
  };
}

/** The tenants the pages of `page` name that have `status` and are in `databaseId` still. */
async function walk(
  api: PlatformApi,
  databaseId: string,
  only: ReadonlySet<string> | null,
  page: typeof tenantPage,
  status: 'active' | 'closed',
): Promise<ScheduledTenant[]> {
  const out: ScheduledTenant[] = [];
  let after: string | null = null;
  for (;;) {
    const ids = await page(api, databaseId, after);
    if (ids.length === 0) return out;
    for (const id of ids) {
      after = id;
      if (only && !only.has(id)) continue;
      const tenant = await scheduledTenant(api, id, databaseId, status);
      if (tenant) out.push(tenant);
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
  if (tenant.closed && !settles(job)) return false;
  if (job.queue === 'staff') return true;
  // An account that is not open: only a job that goes on is queued, so nothing is queued hour
  // after hour for a company that stays shut for years.
  const account = accountOf(job);
  if (accountDecision(account, tenant.open, true) !== 'run') return false;
  return (goesOn(account) ? tenant.planFeatures : tenant.features).includes(job.feature);
}

/** Whether the job also runs for a closed tenant. */
const settles = (job: ScheduleDef['job']): boolean =>
  job.queue !== 'staff' && accountOf(job) === 'settles';

/**
 * The tenants a claimed schedule with `due` runs for: those that `due` names, in its order, each
 * once and at most `dueLimit`, when a run would get past the checks (active, of the queue's
 * database, with the job's feature and an account the job runs for). What it names is a hint: any
 * other id is passed over. An error is logged and ends the list there, so the other schedules go
 * on and a tenant already found keeps its job (`due` may have taken its hint).
 */
async function dueTenants(
  schedule: ScheduleDef,
  due: NonNullable<ScheduleDef['due']>,
  databaseId: string,
  only: ReadonlySet<string> | null,
): Promise<ScheduledTenant[]> {
  const limit = schedule.dueLimit ?? DEFAULT_DUE_LIMIT;
  const api = platformApi();
  const out: ScheduledTenant[] = [];
  const seen = new Set<string>();
  try {
    for (const named of await due(limit, databaseId)) {
      if (out.length >= limit) break;
      if (typeof named !== 'string' || !UUID.test(named)) continue;
      // The queue's exclusive key holds the id as text: one spelling per tenant.
      const id = named.toLowerCase();
      if (seen.has(id)) continue;
      seen.add(id);
      if (only && !only.has(id)) continue;
      const tenant = await scheduledTenant(api, id, databaseId, 'active');
      if (tenant && wouldRun(schedule.job, tenant)) out.push(tenant);
    }
  } catch (error) {
    logError({ schedule: schedule.name }, error);
  }
  return out;
}

/**
 * Claims the due schedules of this process (or `scheduleNames`, a subset of them) and sends one
 * queue job per active tenant of the queue's database that has the job's feature (and per closed
 * one, for a job that `settles`); for a schedule with `due`, only per active tenant that it names:
 * the tenants are walked only when a schedule without `due` is due. A row this process did not
 * register is never claimed. Throws,
 * before it claims anything, while `APP_REGION` is unfit (`appRegionProblem`): such a process serves
 * no tenant, and a schedule it claimed would be lost for the tenants of the region. For the same
 * reason it claims nothing in the queue of a database another region's deployment serves
 * (`servesDatabase`); the closed tenants, too, are asked for by that database alone.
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
  const byName = new Map(scope.map((s) => [s.name, s]));
  // Whether anything is due is asked first and changes nothing; the tenants are read next and
  // the claim comes last (review G, G5). A claim before the read lost the run when the platform
  // was away at that moment: the schedule had moved on a whole interval, a daily job a day.
  const due = await queue.dueSchedules([...byName.keys()]);
  if (due.length === 0 || !(await servesDatabase(queue.databaseId))) return counts;
  const only = options.tenantIds ? new Set(options.tenantIds) : null;
  const walked = due.map((name) => byName.get(name) as ScheduleDef).filter((s) => !s.due);
  const all =
    walked.length > 0
      ? await tenantsOf(
          queue.databaseId,
          only,
          walked.some((s) => settles(s.job)),
        )
      : [];
  const claimed = await queue.claimSchedules(due);
  if (claimed.length === 0) return counts;
  options.onClaimed?.(claimed.map((c) => c.name));
  counts.claimed = claimed.length;
  for (const row of claimed) {
    const schedule = byName.get(row.name);
    if (!schedule) continue;
    const job = schedule.job;
    // Asked after the claim, unlike the walk: `due` may take its hint, and a process that lost the
    // claim would take it for nothing.
    const tenants = schedule.due
      ? await dueTenants(schedule, schedule.due, queue.databaseId, only)
      : all.filter((tenant) => wouldRun(job, tenant));
    for (const tenant of tenants) {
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
 * without `mayWait`, and with a job that would run for at least one tenant of `databaseId`.
 * For `Queue.nextWork`; a due row of any other schedule leaves the database asleep.
 */
export async function wakingSchedules(
  databaseId: string,
  options: ScheduleOptions = {},
): Promise<string[]> {
  const waking = inScope(options).filter((s) => !s.mayWait);
  if (waking.length === 0) return [];
  const tenants = await tenantsOf(
    databaseId,
    options.tenantIds ? new Set(options.tenantIds) : null,
    waking.some((s) => settles(s.job)),
  );
  return waking.filter((s) => tenants.some((t) => wouldRun(s.job, t))).map((s) => s.name);
}
