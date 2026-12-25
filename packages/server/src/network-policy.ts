// The network allow-list of a tenant (Q12.68, Q12.69; docs/design/part-12.md): from which ranges
// its members, and programs with a credential of `/api/v1`, may use the workspace. `networkRefuses`
// is the only place that decides; every entry point that takes or makes a session of a tenant host
// asks it (`authenticate`, `networkGate`, the routes `handoff` and `sso`), and so does the stage of
// the public API for every credential it accepted (`api-keys/stage.ts`). The directory feed is not
// asked (`routes/scim.ts` says why).
// The row of `tenant.network_policy` is read here and nowhere else on the request path. This file
// imports nothing of `auth/`, `billing/` or `procedures/`.
import { getTenantDb } from '@erp/db';
import { ttlCache } from './middleware/cache.ts';
import { clientAddress, inRanges } from './network.ts';

/** The feature the check needs: without it a stored list is kept but not applied. */
export const FEATURE_SIGNIN_NETWORK = 'signin.network';

/** How long a process may use a policy it read (a change elsewhere is seen within this time). */
export const NETWORK_POLICY_TTL_MS = 30_000;

/** The ranges of a tenant's policy, or null without a row. */
export type ReadNetworkPolicy = (tenantId: string) => Promise<readonly string[] | null>;

export interface NetworkPolicyReader {
  /** The ranges, or null without a policy; both are cached. A failed read throws. */
  get(tenantId: string): Promise<readonly string[] | null>;
  /**
   * Makes sure that a `get` soon after answers from memory: reads the policy unless what is kept has
   * at least half of its time left. A failed read throws.
   */
  ahead(tenantId: string): Promise<void>;
  /** Forgets a tenant's policy: the next `get` reads it. */
  forget(tenantId: string): void;
}

const readRow: ReadNetworkPolicy = (tenantId) =>
  getTenantDb(tenantId).read(async (tx) => {
    const rows = await tx.query<{ cidrs: string[] }>(
      'select cidrs from tenant.network_policy where tenant_id = $1::uuid',
      [tenantId],
    );
    return rows[0]?.cidrs ?? null;
  });

/**
 * A reader with its own cache of `NETWORK_POLICY_TTL_MS`. A read that fails throws and leaves
 * nothing behind, so the request ends in an error, never open; an older entry is not served in
 * its place.
 */
export function networkPolicyReader(
  options: { now?: () => number; read?: ReadNetworkPolicy } = {},
): NetworkPolicyReader {
  const read = options.read ?? readRow;
  const now = options.now ?? (() => Date.now());
  // Boxed: the cache answers `undefined` for a miss, and "no row" is an answer worth keeping.
  const cache = ttlCache<{ cidrs: readonly string[] | null; at: number }>(
    NETWORK_POLICY_TTL_MS,
    options.now,
  );
  // Raised by every `forget`: a read that began before one may hold the list from before the
  // change, so it is not kept.
  let forgotten = 0;
  const fresh = async (tenantId: string): Promise<readonly string[] | null> => {
    const before = forgotten;
    const at = now();
    const cidrs = await read(tenantId);
    if (forgotten === before) cache.set(tenantId, { cidrs, at });
    return cidrs;
  };
  return {
    async ahead(tenantId) {
      const cached = cache.get(tenantId);
      if (!cached || now() - cached.at > NETWORK_POLICY_TTL_MS / 2) await fresh(tenantId);
    },
    async get(tenantId) {
      const cached = cache.get(tenantId);
      return cached ? cached.cidrs : fresh(tenantId);
    },
    forget(tenantId) {
      forgotten += 1;
      cache.delete(tenantId);
    },
  };
}

/** The one reader of the process, so that a saved list is forgotten for every app in it. */
const shared = networkPolicyReader();

/** To be called after a change of the tenant's list is committed. */
export function forgetNetworkPolicy(tenantId: string): void {
  shared.forget(tenantId);
}

/**
 * Has the tenant's list in memory for what follows at once: the auth router asks for it before a
 * sign-in reaches the library, so the check inside the library does not have to read it after a code
 * was used up, when a read that fails comes too late. Throws when the list cannot be read.
 */
export const readNetworkPolicyAhead = (tenantId: string): Promise<void> => shared.ahead(tenantId);

export interface NetworkCheck {
  tenantId: string;
  /** The tenant's features as the request path reads them (the billing state applied). */
  features: readonly string[];
  request: Pick<Request, 'headers'>;
  /** The staff member of a support session. */
  supportStaffId?: string | null;
  /** Whose session it is; default `member`, which a credential of `/api/v1` counts as too. */
  kind?: 'member' | 'portal';
}

/**
 * Whether the tenant's allow-list refuses the request. Portal users, support sessions and tenants
 * without the feature are never refused, and cost no statement. Without a row nothing is refused;
 * with one, an address that is outside every range or cannot be read is.
 */
export async function networkRefuses(input: NetworkCheck): Promise<boolean> {
  if (input.kind === 'portal' || input.supportStaffId) return false;
  if (!input.features.includes(FEATURE_SIGNIN_NETWORK)) return false;
  const cidrs = await shared.get(input.tenantId);
  return cidrs !== null && !inRanges(clientAddress(input.request), cidrs);
}
