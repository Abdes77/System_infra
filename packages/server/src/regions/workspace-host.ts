// The address of a new workspace on the hosting project of its region (Q31.46;
// docs/design/part-31.md 2.17). `*.<tenant domain>` is on the control plane's client project, so
// only a workspace another region's deployment serves needs its own name on that region's project.
// This puts the name there and nothing else: it activates nothing and writes nothing.
import { CONTROL_PLANE_REGION, servingRegion } from '@erp/db';
import { HostingConflictError, hostingFor } from '../adapters/hosting.ts';

/**
 * Puts the workspace's own address on the client project of the region that serves `region`;
 * `'wildcard'` when that is the control plane's region (nothing is asked). A repeated run is a
 * success. Throws `HostingConflictError` when the hosting holds the name elsewhere,
 * `HostingUnavailableError` when the region's project is not configured, and the provider's error.
 */
export async function attachWorkspaceHost(
  hostname: string,
  region: string,
): Promise<'wildcard' | 'attached'> {
  const serving = servingRegion(region);
  if (serving === CONTROL_PLANE_REGION) return 'wildcard';
  const hosting = hostingFor(serving);
  const check = await hosting.add(hostname).catch(async (error: unknown) => {
    // The provider refuses a name this very project holds too: an earlier run added it.
    if (error instanceof HostingConflictError && (await hosting.holds(hostname))) {
      return hosting.check(hostname);
    }
    throw error;
  });
  if (!check.verified) {
    console.warn(`regions.host_unverified ${JSON.stringify({ host: hostname })}`);
  }
  return 'attached';
}
