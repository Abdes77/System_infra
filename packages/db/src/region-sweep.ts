// The one way client code walks the active tenants (docs/design/part-31.md 2.19, Q31.44): a
// deployment visits only the tenants its region serves, so the scheduled work of one region never
// touches a tenant of another. Staff code (role `admin`) is not split by region and visits all.
// `tools/checks/region-sweeps.mjs` keeps `sweep_tenants` out of the client's code.
import type { PlatformApi } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import type { Env } from './env.ts';
import { platformApi } from './platform-api.ts';
import { appRegion, isRegionalDeployment } from './regions.ts';

export interface SweepLocalTenantsOptions {
  /** Default: the process role; every role but `admin` visits only its region's tenants. */
  role?: 'client' | 'admin';
  /** The platform functions; default `platformApi(role, env)`. */
  api?: Pick<PlatformApi, 'sweep_region_tenants' | 'sweep_tenants'>;
  /** Default: the process environment (`APP_REGION`, and the connections of `platformApi`). */
  env?: Env;
}

/** SQLSTATE undefined_function: the platform migration that adds the function has not run yet. */
const UNDEFINED_FUNCTION = '42883';

let fallbackLogged = false;

/**
 * The next `limit` active tenants after `after` (null: from the start), in id order, that this
 * deployment serves (`appRegion()`); as `admin`, those of every region. Throws `INVALID_LIMIT` as
 * `sweep_tenants` does.
 *
 * On a platform database without `sweep_region_tenants` (a worker released before the migration
 * ran) the control plane's deployment visits every tenant, as it did before the regions, and says
 * so once per process; in a regional deployment the error stands, because the tenants found that
 * way are another region's.
 */
export async function sweepLocalTenants(
  after: string | null,
  limit: number,
  opts: SweepLocalTenantsOptions = {},
): Promise<string[]> {
  const api = opts.api ?? platformApi(opts.role, opts.env);
  if ((opts.role ?? currentDbRole()) === 'admin') return api.sweep_tenants(after, limit);
  try {
    return await api.sweep_region_tenants(appRegion(opts.env), after, limit);
  } catch (error) {
    const code = (error as { code?: unknown } | null | undefined)?.code;
    if (code !== UNDEFINED_FUNCTION || isRegionalDeployment(opts.env)) throw error;
    if (!fallbackLogged) {
      fallbackLogged = true;
      console.warn(
        'region.sweep_fallback platform_api.sweep_region_tenants is missing (run the platform migrations): visiting the tenants of every region',
      );
    }
    return api.sweep_tenants(after, limit);
  }
}
