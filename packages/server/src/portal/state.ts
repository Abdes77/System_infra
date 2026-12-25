// The portal's state gate (docs/design/part-20.md 2.8 and 4.2): it runs after the host stage and
// before every route of a tenant. A tenant whose runtime row is missing or not `active`, that
// lacks the feature `portal` (on a custom portal name also `portal.domains`, T20E), or whose `portal_settings` row is missing or not enabled is not
// found (404) on every route, sign-in included; these answers are charged to nobody.
// A tenant in the non-payment stage `shut` answers `402 TENANT_LOCKED` on every route but
// `GET /api/portal/bootstrap`, which reports `locked`. That refusal is a stage of its own
// (`portalShutStage`), after usage and the charge of the tenant's request bucket (`rate.ts`), as the
// member API charges before it refuses for the stage. Only when the tenant's cap on database work
// or the tenant's database (a move or restore, design part 30, 2.4) refuses the settings read does
// the gate charge the tenant itself (a link request its own buckets): no later stage runs then.
// The member API enforces the stage and never `tenant_runtime.locked` (`middleware/rpc.ts`), so
// the design's "locked" is the stage `shut` here; `restricted` is applied per procedure (`rpc.ts`).
//
// The settings row is cached 30 s per tenant in each app. `dropPortalSettings` empties the entry
// of a tenant in every app of this process at once, so a write here is seen by the next request;
// another process sees it within 30 s.
import type { LocalizedText } from '@erp/config';
import type { TenantDb } from '@erp/db';
import { getTenantDb, setTenantWorkLimit, TenantBusyError, tenantWorkSettingsOf } from '@erp/db';
import type { MiddlewareHandler } from 'hono';
import { type TtlCache, ttlCache } from '../middleware/cache.ts';
import { errorResponse } from '../middleware/errors.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import type { RuntimeReader } from '../middleware/runtime.ts';
import type { PortalEnv } from './context.ts';
import { portalLabelOf } from './domain.ts';
import { portalTenantRefusal } from './rate.ts';

/** The feature that opens the portal on the tenant's own names (design 4.1, T20E). */
export const PORTAL_DOMAINS_FEATURE = 'portal.domains';

/** How long a settings row is kept per tenant in one app. */
export const PORTAL_SETTINGS_TTL_MS = 30_000;

/** The one route a shut portal still answers. */
export const BOOTSTRAP_PATH = '/api/portal/bootstrap';

/** A tenant's `tenant.portal_settings` row. */
export interface PortalSettings {
  enabled: boolean;
  /** The portal's title; null: the tenant's name. */
  title: LocalizedText | null;
  sessionHours: number;
  /** Days a "stay signed in" session lasts; null: not offered. */
  rememberDays: number | null;
  version: number;
}

type SettingsRow = {
  enabled: boolean;
  title: LocalizedText | null;
  session_hours: number;
  remember_days: number | null;
  version: number;
};

/** The tenant's portal settings row, or null when it has none. */
export async function readPortalSettings(db: TenantDb): Promise<PortalSettings | null> {
  const [row] = await db.read((tx) =>
    tx.query<SettingsRow>(
      `select enabled, title, session_hours, remember_days, version
         from tenant.portal_settings where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  if (!row) return null;
  return {
    enabled: row.enabled,
    title: row.title,
    sessionHours: row.session_hours,
    rememberDays: row.remember_days,
    version: row.version,
  };
}

/** The settings of a tenant, through one app's cache. */
export interface PortalSettingsReader {
  get(tenantId: string): Promise<PortalSettings | null>;
}

/** A cached answer; `row` null records that the tenant has no settings row. */
type Cached = { row: PortalSettings | null };

/**
 * The caches of every settings reader of this process, held weakly so an app that is gone takes
 * its cache with it.
 */
const caches = new Set<WeakRef<TtlCache<Cached>>>();

/**
 * How many drops this process has made. A read that a drop overtook keeps its answer out of the
 * cache: the row it read may be the one the write replaced.
 */
let drops = 0;

/** Forgets the settings of `tenantId` in every app of this process (call it after a write). */
export function dropPortalSettings(tenantId: string): void {
  drops += 1;
  for (const ref of caches) {
    const cache = ref.deref();
    if (cache === undefined) caches.delete(ref);
    else cache.delete(tenantId);
  }
}

/** A settings reader with its own 30 s cache on `now`, registered for `dropPortalSettings`. */
export function portalSettingsReader(now?: () => number): PortalSettingsReader {
  const cache = ttlCache<Cached>(PORTAL_SETTINGS_TTL_MS, now);
  caches.add(new WeakRef(cache));
  return {
    async get(tenantId) {
      const cached = cache.get(tenantId);
      if (cached) return cached.row;
      const seen = drops;
      const row = await readPortalSettings(getTenantDb(tenantId));
      if (drops === seen) cache.set(tenantId, { row });
      return row;
    },
  };
}

export interface PortalStateDeps {
  /**
   * The tenant-state reader of the app (`portalRuntimeReader`: the plan's limits with the billing
   * state applied as in the member API, 30 s).
   */
  runtime: RuntimeReader;
  settings: PortalSettingsReader;
}

/** Whether a request is the one route a shut portal answers. */
const isBootstrap = (method: string, path: string): boolean =>
  (method === 'GET' || method === 'HEAD') && path === BOOTSTRAP_PATH;

/**
 * The gate of every route of a portal host (after `portalHostStage`). It puts `runtime`,
 * `portalSettings` and `stage` on the context. It refuses with 404 only; the stage `shut` is
 * `portalShutStage`'s.
 */
export function portalStateStage(deps: PortalStateDeps): MiddlewareHandler<PortalEnv> {
  return async (c, next) => {
    const tenant = c.get('host')?.tenant;
    if (!tenant) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    const runtime = await deps.runtime.get(tenant.id);
    // The tenant's own cap on database work (`db.concurrent`, `limits.enforce`; tenancy §4.1),
    // before the first transaction of the request, as the member API sets it.
    setTenantWorkLimit(tenant.id, tenantWorkSettingsOf(runtime?.limits ?? {}));
    if (runtime?.status !== 'active')
      return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    if (!runtime.features.includes('portal'))
      return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    // A custom portal name (no portal label) serves only a tenant granted `portal.domains`.
    if (
      portalLabelOf(c.get('host').hostname) === null &&
      !runtime.features.includes(PORTAL_DOMAINS_FEATURE)
    )
      return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    let settings: PortalSettings | null;
    try {
      settings = await deps.settings.get(tenant.id);
    } catch (error) {
      // The cap refused the read, or the tenant's database did (a move or restore): an answer about
      // the tenant (`429 TENANT_BUSY`, `503 TENANT_MOVING`, `app.onError`), so it is charged here,
      // before the rate stage could.
      if (!(error instanceof TenantBusyError) && !hostingRefusal(error)) throw error;
      const refused = await portalTenantRefusal(c, { tenantId: tenant.id, limits: runtime.limits });
      if (refused) return refused;
      throw error;
    }
    if (!settings?.enabled) return errorResponse('NOT_FOUND', undefined, c.get('requestId'));
    c.set('runtime', runtime);
    c.set('portalSettings', settings);
    c.set('stage', runtime.billing.stage);
    return next();
  };
}

/**
 * The non-payment stage `shut`: `402 TENANT_LOCKED` on every route but the bootstrap. It runs after
 * usage and `portalRateStage`, so a locked request is counted and charged as on the member API.
 */
export function portalShutStage(): MiddlewareHandler<PortalEnv> {
  return async (c, next) => {
    if (c.get('stage') === 'shut' && !isBootstrap(c.req.method, c.req.path)) {
      return errorResponse('TENANT_LOCKED', undefined, c.get('requestId'));
    }
    return next();
  };
}
