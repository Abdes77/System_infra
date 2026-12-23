// Schedules (docs/design/part-02.md section 2.9): `defineSchedule` registers them in this process;
// `syncSchedules` writes them into the queue's `jobs.schedules`; `runSchedules` claims the due ones
// with one `update … returning` and queues one job per active tenant of the queue's database whose
// features include the job's feature (a job without it would only be skipped when it runs); a
// schedule with `due` asks it for the tenants and queues a job for those of them only. Two
// processes never both claim one due row, and the queue's exclusive key (`<job>:<tenant id>#0`)
// keeps a second job away while an earlier run for that tenant still waits or runs.
import { platformApi } from '@erp/db';
import type { Queue, QueueJobData, QueueSchedule } from '@erp/db/queue';
import { DEFAULT_DUE_LIMIT, registeredSchedules, type ScheduleDef } from './registry.ts';

/** How often a worker claims its due schedules (milliseconds). */
export const SCHEDULE_EVERY_MS = 10_000;
/** The page size of the walk over the active tenants. */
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

/** An active tenant of the queue's database and the features it has now. */
interface ScheduledTenant {
  id: string;
  features: readonly string[];
}

/** Tenant `id` with its features when it is active and its database is `databaseId`, else null. */
async function scheduledTenant(id: string, databaseId: string): Promise<ScheduledTenant | null> {
  const runtime = await platformApi().tenant_runtime(id);
  if (runtime?.status !== 'active' || runtime.databaseId !== databaseId) return null;
  return { id, features: runtime.features };
}

/**
 * The active tenants whose database is `databaseId`, walked with `sweep_tenants` in pages, with
 * their features.
 */
async function tenantsOf(
  databaseId: string,
  only: ReadonlySet<string> | null,
): Promise<ScheduledTenant[]> {
  const api = platformApi();
  const out: ScheduledTenant[] = [];
  let after: string | null = null;
  for (;;) {
    const ids = await api.sweep_tenants(after, TENANT_PAGE);
    if (ids.length === 0) return out;
    for (const id of ids) {
      after = id;
      if (only && !only.has(id)) continue;
      const tenant = await scheduledTenant(id, databaseId);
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
  return job.queue === 'staff' || tenant.features.includes(job.feature);
}

/**
 * The tenants a claimed schedule with `due` runs for: those that `due` names, in its order, each
 * once and at most `dueLimit`, when a run would get past the checks (active, of the queue's
 * database, with the job's feature). What it names is a hint: any other id is passed over. An
 * error is logged and ends the list there, so the other schedules go on and a tenant already
 * found keeps its job (`due` may have taken its hint).
 */
async function dueTenants(
  schedule: ScheduleDef,
  due: NonNullable<ScheduleDef['due']>,
  databaseId: string,
  only: ReadonlySet<string> | null,
): Promise<ScheduledTenant[]> {
  const limit = schedule.dueLimit ?? DEFAULT_DUE_LIMIT;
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
      const tenant = await scheduledTenant(id, databaseId);
      if (tenant && wouldRun(schedule.job, tenant)) out.push(tenant);
    }
  } catch (error) {
    logError({ schedule: schedule.name }, error);
  }
  return out;
}

/**
 * Claims the due schedules of this process (or `scheduleNames`, a subset of them) and sends one
 * queue job per active tenant of the queue's database that has the job's feature; for a schedule
 * with `due`, only per such tenant that it names. All tenants are walked once, and only when a
 * claimed schedule has no `due`. A row this process did not register is never claimed.
 */
export async function runSchedules(
  queue: Queue,
  options: ScheduleOptions = {},
): Promise<ScheduleCounts> {
  const counts: ScheduleCounts = { claimed: 0, sent: 0, waiting: 0 };
  const scope = inScope(options);
  if (scope.length === 0) return counts;
  const byName = new Map(scope.map((s) => [s.name, s]));
  const claimed = await queue.claimSchedules([...byName.keys()]);
  if (claimed.length === 0) return counts;
  counts.claimed = claimed.length;
  const only = options.tenantIds ? new Set(options.tenantIds) : null;
  const walk = claimed.some((row) => byName.get(row.name)?.due === undefined);
  const all = walk ? await tenantsOf(queue.databaseId, only) : [];
  for (const row of claimed) {
    const schedule = byName.get(row.name);
    if (!schedule) continue;
    const job = schedule.job;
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
