// The regions a new workspace may choose here (docs/design/part-31.md 2.16): one answer for
// `signup.regions`, `signup.start` and `tenants.create` of the staff API.
import { CONTROL_PLANE_REGION, type PlatformApi } from '@erp/db';
import { hostingFor } from '../adapters/hosting.ts';

/** The log lines (event and region) this process already wrote. */
const logged = new Set<string>();

/** Logs that `region` is left out and why, once per process, event and region; always false. */
function leaveOut(
  event: 'regions.hosting_missing' | 'regions.no_database',
  region: string,
): boolean {
  const line = `${event} ${JSON.stringify({ region })}`;
  if (!logged.has(line)) {
    logged.add(line);
    console.warn(line);
  }
  return false;
}

/**
 * The regions with a database that `platform.tenants_place` would give a new tenant: shared,
 * active and accepting. A registry that cannot be read names none.
 */
async function regionsWithDatabase(
  api: Pick<PlatformApi, 'databases_list'>,
): Promise<ReadonlySet<string>> {
  try {
    const usable = (await api.databases_list()).filter(
      (d) => d.kind === 'shared' && d.state === 'active' && d.acceptsNew,
    );
    return new Set(usable.map((d) => d.region));
  } catch {
    return new Set();
  }
}

/**
 * The open regions in the order of `regions_open`, without those whose hosting project this
 * process cannot use (nobody pays for a workspace no address can reach; logged as
 * `regions.hosting_missing`) and those without a database that takes new tenants (nobody pays for
 * a region that cannot hold the workspace; logged as `regions.no_database`), each logged once per
 * process. The control plane's region needs no project of its own (its workspaces are on the
 * wildcard) and is never left out for either; alone it does not make the registry be read.
 */
export async function regionsOffered(
  api: Pick<PlatformApi, 'regions_open' | 'databases_list'>,
): Promise<string[]> {
  const open = await api.regions_open();
  const hosted = open.filter(
    (region) =>
      region === CONTROL_PLANE_REGION ||
      hostingFor(region).available() ||
      leaveOut('regions.hosting_missing', region),
  );
  if (hosted.every((region) => region === CONTROL_PLANE_REGION)) return hosted;
  const stocked = await regionsWithDatabase(api);
  return hosted.filter(
    (region) =>
      region === CONTROL_PLANE_REGION ||
      stocked.has(region) ||
      leaveOut('regions.no_database', region),
  );
}
