// Whether a visitor is asked here (track TWS3; autobuild/SPEC.md Q45.313, Q45.314): the one place
// that puts the laws, the country of the request and the setting of staff together. Whatever is not
// certain asks: no country, an own domain staff did not mark, a setting that cannot be read.
import { platformApi } from '@erp/db';
import { ttlCache } from '../../middleware/cache.ts';
import { type SiteRef, sitesDomain } from '../host.ts';
import { readStaffChoice, SITE_RUNTIME_TTL_MS } from '../serve.ts';
import { ownDomainsDirect } from '../settings.ts';
import { countryOf } from './country.ts';
import { asksIn } from './laws.ts';

/** What staff said of a company's own domains, by its id. */
const direct = ttlCache<boolean>(SITE_RUNTIME_TTL_MS, () => Date.now());

/** Whether the browser says that its owner does not want to be tracked: `Sec-GPC: 1`. */
export function refusesBySignal(request: Request): boolean {
  // Sent twice it arrives as a list; one refusal in it is enough.
  const signal = request.headers.get('sec-gpc') ?? '';
  return signal.split(',').some((value) => value.trim() === '1');
}

/** An own domain of the company: every host that does not lie below `SITES_DOMAIN`. */
function isOwnDomain(host: string): boolean {
  const free = sitesDomain();
  return free === '' || !host.endsWith(`.${free}`);
}

/**
 * Whether staff marked the company's own domains as reaching us directly. Platform data only: the
 * company's own database is not asked, and no row of it counts. Kept 20 s from the question on; a
 * reading that fails is not kept.
 */
async function reachesUsDirectly(tenantId: string): Promise<boolean> {
  const kept = direct.get(tenantId);
  if (kept !== undefined) return kept;
  const asked = Date.now();
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime === null) return false;
  const marked = await readStaffChoice(ownDomainsDirect, tenantId, runtime.planKey);
  direct.set(tenantId, marked, SITE_RUNTIME_TTL_MS - (Date.now() - asked));
  return marked;
}

/**
 * Whether the law of where this request comes from wants the visitor asked. True whenever it is not
 * certain; it never rejects. The setting is read only for an own domain and a country that is free:
 * everywhere else it could change nothing.
 */
export async function asksHere(request: Request, site: SiteRef): Promise<boolean> {
  const ownDomain = isOwnDomain(site.host);
  if (asksIn(countryOf(request, { ownDomain, direct: true }))) return true;
  if (!ownDomain) return false;
  try {
    return !(await reachesUsDirectly(site.tenantId));
  } catch (error) {
    const name = error instanceof Error ? error.name : typeof error;
    console.error('sites.own_domains_unread', { tenantId: site.tenantId, error: name });
    return true;
  }
}
