// The region guard of the host stages (docs/design/part-31.md 2.18): a deployment answers only
// the tenants its region serves (`APP_REGION`), even when a hostname is attached to the wrong
// hosting project. The stages ask right after a hostname named an active tenant and before
// anything of that tenant is read. Staff code (the role `admin`) is not guarded.
import { appRegion, currentDbRole, servingRegion, type TenantRef } from '@erp/db';
import { createMemoryRateLimiter } from '../middleware/route-limiter.ts';

/** Whether this deployment serves the tenants of `region` (`ca` is served by `na`). */
export function servedHere(region: string): boolean {
  return servingRegion(region) === appRegion();
}

/** The tenants one log remembers at most: one tenant writes one line a minute. */
const LOGGED_TENANTS = 1_000;

/** Writes the log line of a request that reached the wrong region. */
export type MisroutedLog = (tenant: { id: string; region: string }) => void;

/**
 * A log of misrouted requests on the clock `now`: `region.misrouted {tenantId, tenantRegion,
 * appRegion}`, one line per tenant and minute of the clock. The line never holds the hostname, the
 * path or a query. Past `LOGGED_TENANTS` tenants the oldest are forgotten, so they may be named
 * again within the minute.
 */
export function misroutedLog(now: () => number = () => Date.now()): MisroutedLog {
  const lines = createMemoryRateLimiter({
    max: 1,
    windowSeconds: 60,
    maxKeys: LOGGED_TENANTS,
    now,
  });
  return ({ id, region }) => {
    if (!lines.hit(id).allowed) return;
    const facts = { tenantId: id, tenantRegion: region, appRegion: appRegion() };
    console.warn(`region.misrouted ${JSON.stringify(facts)}`);
  };
}

/** The log of this process; made at its first use, as `route-limiter.ts` imports the host stage. */
let processLog: MisroutedLog | undefined;

/** Logs, at most once a minute per tenant and process, a request for a tenant of another region. */
export function misrouted(tenant: { id: string; region: string }): void {
  processLog ??= misroutedLog();
  processLog(tenant);
}

/**
 * Whether a host stage must answer `404` for the active tenant `ref` because another region's
 * deployment serves it; logs it then. Always false in a process of another role than `client`.
 */
export function refusedHere(ref: TenantRef): boolean {
  if (currentDbRole() !== 'client' || servedHere(ref.region)) return false;
  misrouted({ id: ref.tenantId, region: ref.region });
  return true;
}
