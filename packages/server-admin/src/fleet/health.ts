// The health snapshot of every active tenant (track T11D, docs/design/part-11.md section 2.20,
// autobuild/steps/T11D-contract.md section 4): `platform.tenant_health`, one row per tenant,
// refreshed every 15 minutes by the fleet tick in pages of 100 tenants, a walk for each tenant database
// by a host that reaches it (T12HS04c).
//
// For one page: one query on `platform.usage_daily` (7- and 30-day sums, the latest value of each
// metric, the last day with `api_calls`) beside the tenants' creation day and database; the open
// job failures of the page's tenants with one grouped count per tenant database
// (`failures.openCounts` through the staff process's one queue opener, connected as
// `erp_dispatch`; without the dispatch URL nothing is opened and the failures count 0); the
// published configuration version and pins through `getPublished(getTenantDb(id))` and
// the limits through `platformApi('admin').tenant_runtime(id)`, exactly as `tenants.get` reads
// them, up to 8 tenants at once; the keys of the pinned templates in one query; then one upsert.
//
// What it read of the configurations it also reports to `platform.tenant_config_state` (T12HS06), in
// one statement for the page: that puts right what a lost event, a stop between an upgrade and its
// report, or a wrong report of a client left there. A row reported since the page's reads began
// stays, and a tenant that could not be read reports nothing.
//
// No record is read and nothing is written to a tenant database: the tenant reads are the config
// store's read transaction (`app.tenant_id` is set for that transaction only, so no pooled
// connection keeps a tenant) and the queue's count. A tenant whose reads throw gets `watch` with
// reason `unreadable`, and the rest of the page goes on; its row holds only what the platform
// query measured. A tenant whose database this process does not reach (T12H) keeps the row it has: one
// without pins would tell a rollout that it does not use the template.
import { getPublished } from '@erp/config/server';
import {
  authDb,
  type ConfigStateReport,
  configStateOf,
  getTenantDb,
  platformApi,
  reportConfigStates,
  type TenantDb,
  TenantReachOffError,
} from '@erp/db';
import { dispatchConfigured, type Queue } from '@erp/db/queue';
import { jobsQueueOf } from '../procedures/jobs.ts';
import { claimPage, databaseCursor } from './cursors.ts';
import { type HealthReason, type HealthState, healthOf } from './rules.ts';
import {
  dayOf,
  FLEET_STOP_MARGIN_MS,
  type FleetPart,
  type FleetPartReport,
  STOPPED_FOR_BUDGET,
} from './tick.ts';
import { EVERY_REACHED, type LeftOut, passesDue, type ReachOf } from './unreached.ts';

export const HEALTH_PAGE_SIZE = 100;
export const HEALTH_EVERY_SECONDS = 900;
/** How many tenants of a page are read at once. */
export const HEALTH_READ_CONCURRENCY = 8;

export interface TenantHealth {
  tenantId: string;
  refreshedAt: string;
  state: HealthState;
  reasons: HealthReason[];
  lastActiveDay: string | null;
  apiCalls7d: number;
  apiErrors7d: number;
  emails30d: number;
  aiTokens30d: number;
  records: number | null;
  seats: number | null;
  storageBytes: number | null;
  openJobFailures: number;
  configVersion: number | null;
  pins: { templateId: string; key: string; version: number }[];
}

/** Seams of the health pass; the product uses `getTenantDb(id)` and `jobsQueueOf`. */
export interface HealthDeps {
  tenantDb?: (tenantId: string) => TenantDb;
  queueOf?: (databaseId: string) => Promise<Queue>;
  /** The databases whose tenants are walked; default every one with an active tenant. */
  databaseIds?: readonly string[];
  /** Default `tenantReach`; with `databaseIds` and `tenantDb` every one is walked. */
  reachOf?: ReachOf;
}

/** The facts of one tenant the platform query gives. */
type UsageRow = {
  id: string;
  /** The platform's time of this query, which runs before any tenant of the page is read. */
  asked_at: string;
  database_id: string;
  created_day: string;
  last_active_day: string | null;
  api_calls_7d: string | number;
  api_errors_7d: string | number;
  emails_30d: string | number;
  ai_tokens_30d: string | number;
  latest: Record<string, string | number> | null;
};

// One statement for the page: only active tenants; every lookup runs on the primary key of
// `usage_daily` (tenant_id, day, metric) for the page's tenants only, within the last 30 days
// (`latest` included: a metric not written for 30 days has no latest value).
const USAGE_SQL = `
select t.id::text as id, now()::text as asked_at, t.database_id,
       to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD') as created_day,
       (select to_char(max(u.day), 'YYYY-MM-DD') from platform.usage_daily u
         where u.tenant_id = t.id and u.metric = 'api_calls' and u.day <= $2::date) as last_active_day,
       coalesce(w.api_calls_7d, 0) as api_calls_7d,
       coalesce(w.api_errors_7d, 0) as api_errors_7d,
       coalesce(w.emails_30d, 0) as emails_30d,
       coalesce(w.ai_tokens_30d, 0) as ai_tokens_30d,
       l.latest
  from platform.tenants t
  left join lateral (
    select sum(u.value) filter (where u.metric = 'api_calls' and u.day > $2::date - 7) as api_calls_7d,
           sum(u.value) filter (where u.metric = 'api_errors' and u.day > $2::date - 7) as api_errors_7d,
           sum(u.value) filter (where u.metric = 'emails_sent') as emails_30d,
           sum(u.value) filter (where u.metric = 'ai_tokens') as ai_tokens_30d
      from platform.usage_daily u
     where u.tenant_id = t.id and u.day > $2::date - 30 and u.day <= $2::date
  ) w on true
  left join lateral (
    select jsonb_object_agg(x.metric, x.value) as latest
      from (select distinct on (u.metric) u.metric, u.value
              from platform.usage_daily u
             where u.tenant_id = t.id and u.day > $2::date - 30 and u.day <= $2::date
             order by u.metric, u.day desc) x
  ) l on true
 where t.id = any($1::uuid[]) and t.status = 'active'
 order by t.id`;

const UPSERT_SQL = `
insert into platform.tenant_health as h
  (tenant_id, refreshed_at, state, reasons, last_active_day, api_calls_7d, api_errors_7d,
   emails_30d, ai_tokens_30d, records, seats, storage_bytes, open_job_failures, config_version,
   pins)
select r.tenant_id, r.refreshed_at, r.state, r.reasons, r.last_active_day, r.api_calls_7d,
       r.api_errors_7d, r.emails_30d, r.ai_tokens_30d, r.records, r.seats, r.storage_bytes,
       r.open_job_failures, r.config_version, r.pins
  from jsonb_to_recordset($1::text::jsonb) as r(
    tenant_id uuid, refreshed_at timestamptz, state text, reasons jsonb, last_active_day date,
    api_calls_7d bigint, api_errors_7d bigint, emails_30d bigint, ai_tokens_30d bigint,
    records bigint, seats int, storage_bytes bigint, open_job_failures int, config_version int,
    pins jsonb)
on conflict (tenant_id) do update set
  refreshed_at = excluded.refreshed_at, state = excluded.state, reasons = excluded.reasons,
  last_active_day = excluded.last_active_day, api_calls_7d = excluded.api_calls_7d,
  api_errors_7d = excluded.api_errors_7d, emails_30d = excluded.emails_30d,
  ai_tokens_30d = excluded.ai_tokens_30d, records = excluded.records, seats = excluded.seats,
  storage_bytes = excluded.storage_bytes, open_job_failures = excluded.open_job_failures,
  config_version = excluded.config_version, pins = excluded.pins`;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Runs `fn` over `items`, at most `limit` at once; results in the order of `items`. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return out;
}

/** What the tenant reads gave. */
interface TenantReads {
  limits: Record<string, number>;
  config: ConfigStateReport;
}

/** The tenant's reads: null when they threw, `off` when its database is not reached from here. */
async function readTenant(
  tenantId: string,
  tenantDb: (tenantId: string) => TenantDb,
  leftOut: LeftOut | undefined,
): Promise<TenantReads | 'off' | null> {
  try {
    const runtime = await platformApi('admin').tenant_runtime(tenantId);
    if (!runtime) return null;
    const published = await getPublished(tenantDb(tenantId));
    const limits: Record<string, number> = {};
    for (const [key, value] of Object.entries(runtime.limits ?? {})) {
      const n = Number(value);
      if (Number.isFinite(n)) limits[key] = n;
    }
    return { limits, config: configStateOf(tenantId, published) };
  } catch (error) {
    if (!(error instanceof TenantReachOffError)) return null;
    leftOut?.(error.databaseId);
    return 'off';
  }
}

/**
 * The open job failures of `rows`' tenants, by tenant: one grouped count per tenant database.
 * A tenant of a database whose queue could not be read is in `failed`.
 */
async function openFailures(
  rows: readonly UsageRow[],
  queueOf: ((databaseId: string) => Promise<Queue>) | null,
): Promise<{ counts: Map<string, number>; failed: Set<string> }> {
  const counts = new Map<string, number>();
  const failed = new Set<string>();
  if (!queueOf) return { counts, failed };
  const byDatabase = new Map<string, string[]>();
  for (const r of rows) {
    const ids = byDatabase.get(r.database_id) ?? [];
    ids.push(r.id);
    byDatabase.set(r.database_id, ids);
  }
  await Promise.all(
    [...byDatabase].map(async ([databaseId, ids]) => {
      try {
        const queue = await queueOf(databaseId);
        const { byTenant } = await queue.failures.openCounts(ids);
        for (const id of ids) counts.set(id, byTenant.get(id) ?? 0);
      } catch {
        for (const id of ids) failed.add(id);
      }
    }),
  );
  return { counts, failed };
}

/**
 * Refreshes the snapshot of the active tenants among `tenantIds` (a page of at most
 * `HEALTH_PAGE_SIZE`): see the top of this file. Resolves to the rows written and how many of
 * them were unreadable; `leftOut` is told each database that is not reached.
 */
export async function refreshHealthPage(
  tenantIds: readonly string[],
  opts: { now: Date; deps?: HealthDeps; leftOut?: LeftOut },
): Promise<{ refreshed: number; unreadable: number }> {
  if (tenantIds.length === 0) return { refreshed: 0, unreadable: 0 };
  const deps = opts.deps ?? {};
  const tenantDb = deps.tenantDb ?? ((id: string) => getTenantDb(id));
  const queueOf = deps.queueOf ?? (dispatchConfigured() ? jobsQueueOf : null);
  const today = dayOf(opts.now);
  const db = authDb('admin');

  const found = await db.query<UsageRow>(USAGE_SQL, [[...tenantIds], today]);
  if (found.length === 0) return { refreshed: 0, unreadable: 0 };

  const [failures, answers] = await Promise.all([
    openFailures(found, queueOf),
    mapLimit(found, HEALTH_READ_CONCURRENCY, (r) => readTenant(r.id, tenantDb, opts.leftOut)),
  ]);
  const rows = found.filter((_, i) => answers[i] !== 'off');
  const reads = answers.filter((read) => read !== 'off');
  if (rows.length === 0) return { refreshed: 0, unreadable: 0 };

  const templateIds = [
    ...new Set(reads.flatMap((r) => (r ? r.config.pins.map((p) => p.templateId) : []))),
  ];
  const templates = templateIds.length
    ? await db.query<{ id: string; key: string }>(
        'select id::text as id, key from platform.templates where id = any($1::uuid[])',
        [templateIds],
      )
    : [];
  const keyOf = new Map(templates.map((t) => [t.id, t.key]));

  const refreshedAt = opts.now.toISOString();
  let unreadable = 0;
  const out = rows.map((row, i) => {
    const read = reads[i] ?? null;
    const readable = read !== null && !failures.failed.has(row.id);
    const latest: Record<string, number> = {};
    for (const [metric, value] of Object.entries(row.latest ?? {})) latest[metric] = num(value);
    const openJobFailures = readable ? (failures.counts.get(row.id) ?? 0) : 0;
    const facts = {
      apiCalls7d: num(row.api_calls_7d),
      apiErrors7d: num(row.api_errors_7d),
      openJobFailures,
      lastActiveDay: row.last_active_day,
      latest,
      limits: read?.limits ?? {},
      today,
      createdDay: row.created_day,
    };
    let state: HealthState;
    let reasons: HealthReason[];
    if (readable) {
      ({ state, reasons } = healthOf(facts));
    } else {
      unreadable++;
      state = 'watch';
      reasons = [{ code: 'unreadable' }];
    }
    const metric = (key: string): number | null => (key in latest ? (latest[key] ?? null) : null);
    return {
      tenant_id: row.id,
      refreshed_at: refreshedAt,
      state,
      reasons,
      last_active_day: row.last_active_day,
      api_calls_7d: facts.apiCalls7d,
      api_errors_7d: facts.apiErrors7d,
      emails_30d: num(row.emails_30d),
      ai_tokens_30d: num(row.ai_tokens_30d),
      records: metric('records'),
      seats: metric('seats'),
      storage_bytes: metric('storage_bytes'),
      open_job_failures: openJobFailures,
      config_version: readable ? read.config.version || null : null,
      pins: readable
        ? read.config.pins.map((p) => ({
            templateId: p.templateId,
            key: keyOf.get(p.templateId) ?? '',
            version: p.version,
          }))
        : [],
    };
  });

  await db.query(UPSERT_SQL, [JSON.stringify(out)]);
  await reportConfigStates(
    db,
    reads.flatMap((read) => (read ? [read.config] : [])),
    (found[0] as UsageRow).asked_at,
  );
  return { refreshed: out.length, unreadable };
}

type HealthRow = {
  tenant_id: string;
  refreshed_at: Date | string;
  state: HealthState;
  reasons: HealthReason[] | string;
  last_active_day: string | null;
  api_calls_7d: string | number;
  api_errors_7d: string | number;
  emails_30d: string | number;
  ai_tokens_30d: string | number;
  records: string | number | null;
  seats: string | number | null;
  storage_bytes: string | number | null;
  open_job_failures: string | number;
  config_version: string | number | null;
  pins: TenantHealth['pins'] | string;
};

const jsonOf = <T>(v: T | string): T => (typeof v === 'string' ? (JSON.parse(v) as T) : v);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));

/** The snapshot of one tenant; null when it has none. */
export async function readTenantHealth(tenantId: string): Promise<TenantHealth | null> {
  const [row] = await authDb('admin').query<HealthRow>(
    `select tenant_id::text as tenant_id, refreshed_at, state, reasons,
            to_char(last_active_day, 'YYYY-MM-DD') as last_active_day, api_calls_7d,
            api_errors_7d, emails_30d, ai_tokens_30d, records, seats, storage_bytes,
            open_job_failures, config_version, pins
       from platform.tenant_health where tenant_id = $1::uuid`,
    [tenantId],
  );
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    refreshedAt: new Date(row.refreshed_at).toISOString(),
    state: row.state,
    reasons: jsonOf(row.reasons),
    lastActiveDay: row.last_active_day,
    apiCalls7d: num(row.api_calls_7d),
    apiErrors7d: num(row.api_errors_7d),
    emails30d: num(row.emails_30d),
    aiTokens30d: num(row.ai_tokens_30d),
    records: numOrNull(row.records),
    seats: numOrNull(row.seats),
    storageBytes: numOrNull(row.storage_bytes),
    openJobFailures: num(row.open_job_failures),
    configVersion: numOrNull(row.config_version),
    pins: jsonOf(row.pins),
  };
}

/** The databases with an active tenant (of `only`, when given): those there is a page of. */
async function databasesWithTenants(only: readonly string[] | undefined): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>(
    `select d.id from platform.databases d
      where exists (select from platform.tenants t
                     where t.database_id = d.id and t.status = 'active'
                       and ($1::uuid[] is null or t.id = any($1::uuid[])))
      order by d.id`,
    [only ? [...only] : null],
  );
  return rows.map((r) => r.id);
}

/**
 * The `health` part of the fleet tick: for each tenant database that this process reaches, claims pages
 * of its active tenants (`<prefix>.health:<id>`, a pass every `HEALTH_EVERY_SECONDS`) and refreshes
 * them, one page per unit, until the passes are finished or less than `FLEET_STOP_MARGIN_MS` is left.
 * The tenants of a database that is not reached keep their rows and the age of them.
 */
export function healthPart(deps: HealthDeps = {}): FleetPart {
  const reachOf = deps.reachOf ?? (deps.databaseIds && deps.tenantDb ? EVERY_REACHED : undefined);
  return {
    name: 'health',
    async run(ctx): Promise<FleetPartReport> {
      let units = 0;
      let refreshed = 0;
      let unreadable = 0;
      const stopped = (): FleetPartReport => ({
        ran: units > 0,
        units,
        detail: { refreshed, unreadable, stopped: STOPPED_FOR_BUDGET },
      });
      if (ctx.left() < FLEET_STOP_MARGIN_MS) return stopped();
      const name = `${ctx.cursorPrefix}.health`;
      const pass = { now: ctx.now, everySeconds: HEALTH_EVERY_SECONDS };
      const due = await passesDue(
        name,
        deps.databaseIds ?? (await databasesWithTenants(ctx.tenantIds)),
        { ...pass, reachOf, leftOut: ctx.leftOut },
      );
      for (const databaseId of due) {
        let off = false;
        // One that stops being reached: the rest of its pass is for whoever reaches it.
        while (!off) {
          if (ctx.left() < FLEET_STOP_MARGIN_MS) return stopped();
          const page = await claimPage(databaseCursor(name, databaseId), {
            ...pass,
            pageSize: HEALTH_PAGE_SIZE,
            databaseId,
            ...(ctx.tenantIds ? { tenantIds: ctx.tenantIds } : {}),
          });
          if (page === null) break;
          const done = await refreshHealthPage(page, {
            now: ctx.now,
            deps,
            leftOut: (id) => {
              off ||= id.toLowerCase() === databaseId.toLowerCase();
              ctx.leftOut?.(id);
            },
          });
          units++;
          refreshed += done.refreshed;
          unreadable += done.unreadable;
        }
      }
      return units > 0
        ? { ran: true, units, detail: { refreshed, unreadable } }
        : { ran: false, units: 0 };
    },
  };
}
