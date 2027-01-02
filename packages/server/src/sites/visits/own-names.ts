// The names a website has beside the one it was asked by (track TWS3, step TWS3S17): a referrer that is
// one of them is none. Who sends page views writes the referrer, so a name is never asked about by
// itself: all names of the website are read at once and kept, and a made-up one costs the platform
// database nothing. Whose a name is, for showing a website, decides host.ts alone.
import { platformApi } from '@erp/db';
import { onceAtATime, ttlCache } from '../../middleware/cache.ts';
import { SITE_HOST_TTL_MS, type SiteRef } from '../host.ts';

/** The most websites whose names one process keeps. */
const SITES_KEPT = 10_000;

/** Reads the active names of a website. */
async function readNames({ tenantId, siteId }: SiteRef): Promise<ReadonlySet<string>> {
  const names = await platformApi().site_domain_list(tenantId);
  return new Set(
    names
      .filter((name) => name.siteId === siteId.toLowerCase() && name.status === 'active')
      .map((name) => name.hostname),
  );
}

/**
 * Whether `hostname` (lower case) is an active name of this very website, as it was at most 30 s ago.
 * A question that fails rejects and is not kept.
 */
export function ownNames(
  deps: { now?: () => number; read?: typeof readNames } = {},
): (site: SiteRef, hostname: string) => Promise<boolean> {
  const { now = Date.now, read = readNames } = deps;
  const kept = ttlCache<ReadonlySet<string>>(SITE_HOST_TTL_MS, now, SITES_KEPT);
  const once = onceAtATime<ReadonlySet<string>>(SITE_HOST_TTL_MS, now);
  return async (site, hostname) => {
    const key = `${site.tenantId}/${site.siteId}`;
    const names =
      kept.get(key) ??
      (await once(key, async () => {
        const asked = now();
        const found = await read(site);
        kept.set(key, found, SITE_HOST_TTL_MS - (now() - asked));
        return found;
      }));
    return names.has(hostname);
  };
}
