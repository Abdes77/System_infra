// Item 6 of the request path: the state of the tenant from `tenant_runtime` and its non-payment
// stage from `billing_stage` (docs/design/part-01.md 2.5), read together and cached for 30 s.
// The limits come from the function the app passes: the member API's `tenantLimits` (with
// `limits.seats` from the subscription, see ../billing), the portal's the plan's as they are.
// This file imports nothing of `billing/` or `auth/`.
import { platformApi, type TenantRuntime } from '@erp/db';
import { ttlCache } from './cache.ts';
import type { TenantState } from './context.ts';

export const RUNTIME_TTL_MS = 30_000;

export interface RuntimeReader {
  get(tenantId: string): Promise<TenantState | null>;
}

/** The limits a tenant's context holds, from its runtime row. */
export type LimitsOf = (
  tenantId: string,
  runtime: Pick<TenantRuntime, 'limits'>,
) => Promise<Record<string, number>>;

/** Reads `tenant_runtime` and `billing_stage` through `platformApi`; one reader per app. */
export function runtimeReaderWith(limitsOf: LimitsOf, now?: () => number): RuntimeReader {
  const cache = ttlCache<TenantState>(RUNTIME_TTL_MS, now);
  return {
    async get(tenantId) {
      const cached = cache.get(tenantId);
      if (cached) return cached;
      const found = await platformApi().tenant_runtime(tenantId);
      if (!found) return null;
      const [limits, billing] = await Promise.all([
        limitsOf(tenantId, found),
        platformApi().billing_stage(tenantId),
      ]);
      const runtime: TenantState = { ...found, limits, billing };
      cache.set(tenantId, runtime);
      return runtime;
    },
  };
}
