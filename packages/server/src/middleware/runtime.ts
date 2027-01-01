// Item 6 of the request path: the state of the tenant from `tenant_runtime` and its billing state
// from `billing_state` (docs/design/part-06.md 2.13 and 4.3; the stage of docs/design/part-01.md
// 2.5 is its `stage`), read together and cached for 30 s. A tenant whose billing state is
// `closed` is closed before the job that stores it has run. The limits come from the function
// the app passes: the member API's `tenantLimits` (with `limits.seats` from the subscription, see
// ../billing), the portal's the plan's as they are. What the billing state does to the features
// and limits (a trial's offer, a read-only policy) is applied by the function the app passes too:
// the member API and the portal both pass `allowanceIn` (./allowance.ts), so a feature off for a
// tenant is off in both. This file imports nothing of `billing/` or `auth/`.
import { type BillingState, platformApi, type TenantRuntime, type WorkspaceEnd } from '@erp/db';
import { ttlCache } from './cache.ts';
import type { TenantState } from './context.ts';

export const RUNTIME_TTL_MS = 30_000;

export interface RuntimeReader {
  get(tenantId: string): Promise<TenantState | null>;
}

/** A reader that can also pass by its cache. */
export interface FreshRuntimeReader extends RuntimeReader {
  /**
   * Reads the state now, although it may be cached, and refills the cache with it; null for an
   * unknown tenant.
   */
  fresh(tenantId: string): Promise<TenantState | null>;
}

/** The limits a tenant's context holds, from its runtime row. */
export type LimitsOf = (
  tenantId: string,
  runtime: Pick<TenantRuntime, 'limits'>,
) => Promise<Record<string, number>>;

/**
 * The limits, and the end of a workspace that is cancelled or shut (null: any other), for a reader that tells
 * it: the member API's. `bought`: the seats of its subscription, null without one. `billing` is on its way
 * while this is asked.
 */
export type LimitsAndEndOf = (
  tenantId: string,
  runtime: Pick<TenantRuntime, 'limits'>,
  billing: Promise<BillingState>,
) => Promise<{
  limits: Record<string, number>;
  bought?: number | null;
  end: WorkspaceEnd | null;
}>;

/** The features and limits a tenant's context holds once its billing state is applied. */
export type AllowanceOf = (
  current: { features: string[]; limits: Record<string, number> },
  billing: BillingState,
  bought: number | null,
) => { features: string[]; limits: Record<string, number> };

/**
 * Reads `tenant_runtime` and `billing_state` through `platformApi`; one reader per app. `ttlMs`: how
 * long it keeps a tenant (the site app keeps it shorter, ../sites/serve.ts).
 */
export function runtimeReaderWith(
  limitsOf: LimitsOf | { limitsAndEndOf: LimitsAndEndOf },
  now?: () => number,
  allowanceOf?: AllowanceOf,
  ttlMs: number = RUNTIME_TTL_MS,
): FreshRuntimeReader {
  const limitsAndEndOf: LimitsAndEndOf =
    typeof limitsOf === 'function'
      ? async (tenantId, runtime) => ({ limits: await limitsOf(tenantId, runtime), end: null })
      : limitsOf.limitsAndEndOf;
  const cache = ttlCache<TenantState>(ttlMs, now);
  const fresh = async (tenantId: string): Promise<TenantState | null> => {
    const found = await platformApi().tenant_runtime(tenantId);
    if (!found) {
      cache.delete(tenantId);
      return null;
    }
    const asked = platformApi().billing_state(tenantId);
    const [{ limits, bought = null, end }, billing] = await Promise.all([
      limitsAndEndOf(tenantId, found, asked),
      asked,
    ]);
    const current = { features: [...found.features], limits };
    const allowed = allowanceOf ? allowanceOf(current, billing, bought) : current;
    const runtime: TenantState = {
      ...found,
      status: billing.state === 'closed' ? 'closed' : found.status,
      features: allowed.features,
      limits: allowed.limits,
      held: found.features,
      billing,
      end,
    };
    cache.set(tenantId, runtime);
    return runtime;
  };
  return {
    fresh,
    async get(tenantId) {
      return cache.get(tenantId) ?? fresh(tenantId);
    },
  };
}
