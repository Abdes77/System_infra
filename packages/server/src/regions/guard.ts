// The region guard of the host stages (docs/design/part-31.md 2.18): a deployment answers only
// the tenants its region serves (`APP_REGION`), even when a hostname is attached to the wrong
// hosting project. The stages ask right after a hostname named an active tenant and before
// anything of that tenant is read. Staff code (the role `admin`) is not guarded. Behind it,
// `@erp/db` refuses a pool of another region's database (`WrongRegionError`); what the APIs answer
// then is ../middleware/hosting.ts, and both write their log line here.
import {
  appRegion,
  currentDbRole,
  listDatabases,
  servesDatabase,
  servingRegion,
  type TenantRef,
} from '@erp/db';
import { createMemoryRateLimiter } from '../middleware/route-limiter.ts';

/** Whether this deployment serves the tenants of `region` (`ca` is served by `na`). */
export function servedHere(region: string): boolean {
  return servingRegion(region) === appRegion();
}

/** The tenants one log remembers at most: one tenant writes one line a minute. */
const LOGGED_TENANTS = 1_000;

/** What reached the wrong region: a tenant by its hostname, or a tenant database by its id. */
export type Misrouted =
  | { id: string; region: string }
  | { databaseId: string; databaseRegion: string };

/** Writes the log line of a request that reached the wrong region. */
export type MisroutedLog = (found: Misrouted) => void;

/**
 * A log of misrouted requests on the clock `now`: `region.misrouted {tenantId, tenantRegion,
 * appRegion}`, or `{databaseId, databaseRegion, appRegion}` for a refused database (whose error
 * knows no tenant), one line per tenant or database and minute of the clock. The line never holds
 * the hostname, the path or a query. Past `LOGGED_TENANTS` of them the oldest are forgotten, so
 * they may be named again within the minute.
 */
export function misroutedLog(now: () => number = () => Date.now()): MisroutedLog {
  const lines = createMemoryRateLimiter({
    max: 1,
    windowSeconds: 60,
    maxKeys: LOGGED_TENANTS,
    now,
  });
  return (found) => {
    const [key, facts] =
      'databaseId' in found
        ? [
            `database:${found.databaseId}`,
            { databaseId: found.databaseId, databaseRegion: found.databaseRegion },
          ]
        : [found.id, { tenantId: found.id, tenantRegion: found.region }];
    if (!lines.hit(key).allowed) return;
    console.warn(`region.misrouted ${JSON.stringify({ ...facts, appRegion: appRegion() })}`);
  };
}

/** The log of this process; made at its first use, as `route-limiter.ts` imports the host stage. */
let processLog: MisroutedLog | undefined;

/**
 * Logs, at most once a minute per tenant or database and process, a request that reached the wrong
 * region.
 */
export function misrouted(found: Misrouted): void {
  processLog ??= misroutedLog();
  processLog(found);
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

/**
 * Whether the tenant database `databaseId` is another region's, for a route whose tenant no hostname
 * names (a provider's event): asked before anything of the tenant is read. Logs it then. Always false
 * in a process of the role `admin`.
 */
export async function databaseElsewhere(databaseId: string): Promise<boolean> {
  if (await servesDatabase(databaseId)) return false;
  const entry = (await listDatabases()).find((database) => database.id === databaseId);
  misrouted({ databaseId, databaseRegion: entry?.region ?? 'unknown' });
  return true;
}
