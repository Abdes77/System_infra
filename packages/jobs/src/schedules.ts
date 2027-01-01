// Schedules (docs/design/part-02.md section 2.9): `defineSchedule` registers them in this process;
// `syncSchedules` writes them into the queue's `jobs.schedules`; `runSchedules` claims the due ones
// with one `update … returning` and queues one job per active tenant of the queue's database whose
// features include the job's feature (a job without it would only be skipped when it runs). The
// tenants come from `database_tenants`, so a pass costs what its own database holds; the closed ones
// of a job that `settles` (`account.ts`) from `settling_tenants`, asked for only then. Two
// processes never both claim one due row, and the queue's exclusive key (`<job>:<tenant id>#0`)
// keeps a second job away while an earlier run for that tenant still waits or runs. A schedule with
// `among` queues only for the tenants that names, and is asked and claimed after all the others of
// its pass, which therefore never wait for its question.
import {
  appRegionProblem,
  type PlatformApi,
  platformApi,
  servesDatabase,
  sweepLocalTenants,
} from '@erp/db';
import type { Queue, QueueJobData, QueueSchedule } from '@erp/db/queue';
import { accountDecision, accountOpen, goesOn, jobFeatures } from './account.ts';
import { accountOf, registeredSchedules, type ScheduleDef } from './registry.ts';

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
  /**
   * `runSchedules`: told the names it claimed, before anything else can fail; not when none was.
   * Called once more for the schedules with `among`, which are claimed after the others.
   */
  onClaimed?: (names: readonly string[]) => void;
  /** `runSchedules`: the milliseconds all questions of `among` may take together; absent: their own. */
  askMs?: number;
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
 * The tenants whose database is `databaseId`: the active ones, walked in pages, with their features,
 * then, `withClosed`, its closed ones that still settle; none when another region's deployment
 * serves that database (docs/design/part-31.md 2.19). Each is looked at again: an active one that
 * was closed, or one that moved to another database, after its page was read is left out.
 */
async function tenantsOf(
  databaseId: string,
  only: ReadonlySet<string> | null,
  withClosed: boolean,
): Promise<ScheduledTenant[]> {
  // The functions of the pages name tenants by their database and know no region.
  if (!(await servesDatabase(databaseId))) return [];
  const api = platformApi();
  const active = await walk(api, databaseId, only, tenantPage, 'active');
  if (!withClosed) return active;
  return active.concat(await walk(api, databaseId, only, settlingPage, 'closed'));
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
      const runtime = await api.tenant_runtime(id);
      if (runtime && runtime.status === status && runtime.databaseId === databaseId) {
        let billing: Awaited<ReturnType<typeof api.billing_state>>;
        try {
          billing = await api.billing_state(id);
        } catch (error) {
          // A tenant deleted between the two reads has no billing state: it alone is passed by,
          // and the round goes on for every other tenant (review R5, SHOULD 1).
          if ((error as { code?: unknown } | null)?.code !== 'TENANT_NOT_FOUND') throw error;
          logError({ schedule: null, tenantId: id, databaseId }, error);
          continue;
        }
        out.push({
          id,
          features: jobFeatures(runtime.features, billing),
          planFeatures: runtime.features,
          open: accountOpen({ status: runtime.status, stage: billing.stage }),
          closed: status === 'closed',
        });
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
 * Claims the due schedules of this process (or `scheduleNames`, a subset of them) and sends one
 * queue job per active tenant of the queue's database that has the job's feature (and per closed
 * one, for a job that `settles`). A row this process did not register is never claimed. Throws,
 * before it claims anything, while `APP_REGION` is unfit (`appRegionProblem`): such a process serves
 * no tenant, and a schedule it claimed would be lost for the tenants of the region. For the same
 * reason it claims nothing in the queue of a database another region's deployment serves
 * (`servesDatabase`); the closed tenants, too, are asked for by that database alone.
 *
 * A schedule with `among` is asked about those tenants before it is claimed, and after the others
 * were claimed and queued. It queues for those named of the ones it was asked about; one whose
 * question fails is not claimed in this pass.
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
  // A schedule claimed for a database this deployment does not serve would be lost for its tenants: it
  // stays due. So it does while the list of the regions cannot be read, which rejects here.
  if (due.length === 0 || !(await servesDatabase(queue.databaseId))) return counts;
  const tenants = await tenantsOf(
    queue.databaseId,
    options.tenantIds ? new Set(options.tenantIds) : null,
    due.some((name) => settles((byName.get(name) as ScheduleDef).job)),
  );
  const claimed: string[] = [];
  /** Claims what is still due of `names` and queues its jobs; `only`: for these tenants alone. */
  const claim = async (
    names: string[],
    only: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  ): Promise<void> => {
    const rows = names.length === 0 ? [] : await queue.claimSchedules(names);
    if (rows.length === 0) return;
    options.onClaimed?.(rows.map((c) => c.name));
    counts.claimed += rows.length;
    claimed.push(...rows.map((c) => c.name));
    for (const row of rows) {
      const schedule = byName.get(row.name);
      if (!schedule) continue;
      const job = schedule.job;
      const named = only.get(row.name);
      for (const tenant of tenants) {
        if (!wouldRun(job, tenant) || (named && !named.has(tenant.id))) continue;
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
  };
  const asks = (name: string) => byName.get(name)?.among !== undefined;
  await claim(due.filter((name) => !asks(name)));
  const named = new Map<string, ReadonlySet<string>>();
  const asking = due.filter(asks);
  const askUntil = performance.now() + (options.askMs ?? 0);
  for (const [i, name] of asking.entries()) {
    // Each has its share of what is left, so that a slow one leaves time for those behind it.
    const withinMs =
      options.askMs === undefined
        ? undefined
        : Math.max(0, askUntil - performance.now()) / (asking.length - i);
    const { job, among } = byName.get(name) as ScheduleDef;
    const ids = tenants.filter((tenant) => wouldRun(job, tenant)).map((tenant) => tenant.id);
    try {
      // Nobody to ask about: it is claimed all the same, as a schedule without tenants is.
      named.set(
        name,
        new Set(ids.length > 0 ? await among?.(queue.databaseId, ids, withinMs) : []),
      );
    } catch (error) {
      // Not claimed, so still due: the next pass asks again.
      logError({ schedule: name, tenantId: null, databaseId: queue.databaseId }, error);
    }
  }
  await claim([...named.keys()], named);
  if (claimed.length === 0) return counts;
  console.log(
    `schedules.run ${JSON.stringify({ databaseId: queue.databaseId, schedules: claimed, ...counts })}`,
  );
  return counts;
}

/**
 * The names of the schedules a sleeping database has to wake for: registered (within `options`),
 * without `mayWait` and `among`, and with a job that would run for at least one tenant of `databaseId`.
 * For `Queue.nextWork`; a due row of any other schedule leaves the database asleep.
 */
export async function wakingSchedules(
  databaseId: string,
  options: ScheduleOptions = {},
): Promise<string[]> {
  const waking = inScope(options).filter((s) => !s.mayWait && !s.among);
  if (waking.length === 0) return [];
  const tenants = await tenantsOf(
    databaseId,
    options.tenantIds ? new Set(options.tenantIds) : null,
    waking.some((s) => settles(s.job)),
  );
  return waking.filter((s) => tenants.some((t) => wouldRun(s.job, t))).map((s) => s.name);
}
