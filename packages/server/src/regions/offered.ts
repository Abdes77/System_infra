// The regions a new workspace may choose here (docs/design/part-31.md 2.16): one answer for
// `signup.regions`, `signup.start` and `tenants.create` of the staff API.
import { CONTROL_PLANE_REGION, type PlatformApi } from '@erp/db';
import { hostingFor } from '../adapters/hosting.ts';

/** The regions this process already named in its log. */
const logged = new Set<string>();

/**
 * The open regions in the order of `regions_open`, without those whose hosting project this
 * process cannot use: nobody pays for a workspace no address can reach. The control plane's region
 * needs no project of its own (its workspaces are on the wildcard) and is never left out for that.
 * A region left out is logged as `regions.hosting_missing`, once per process.
 */
export async function regionsOffered(api: Pick<PlatformApi, 'regions_open'>): Promise<string[]> {
  const open = await api.regions_open();
  return open.filter((region) => {
    if (region === CONTROL_PLANE_REGION || hostingFor(region).available()) return true;
    if (!logged.has(region)) {
      logged.add(region);
      console.warn(`regions.hosting_missing ${JSON.stringify({ region })}`);
    }
    return false;
  });
}
