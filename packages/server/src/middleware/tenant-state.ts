// Item 6 of the request path: the state of the tenant from `tenant_runtime` and its non-payment
// stage from `billing_stage` (docs/design/part-01.md 2.5), read together and cached for 30 s.
// `limits.seats` is the subscription's quantity (capped by the plan's), see ../billing.
import { platformApi } from '@erp/db';
import { tenantLimits } from '../billing/index.ts';
import { ttlCache } from './cache.ts';
import type { TenantState } from './context.ts';

export const RUNTIME_TTL_MS = 30_000;

export interface RuntimeReader {
  get(tenantId: string): Promise<TenantState | null>;
}

/** Reads `tenant_runtime` and `billing_stage` through `platformApi`; one reader per app. */
export function runtimeReader(now?: () => number): RuntimeReader {
  const cache = ttlCache<TenantState>(RUNTIME_TTL_MS, now);
  return {
    async get(tenantId) {
      const cached = cache.get(tenantId);
      if (cached) return cached;
      const found = await platformApi().tenant_runtime(tenantId);
      if (!found) return null;
      const [limits, billing] = await Promise.all([
        tenantLimits(tenantId, found),
        platformApi().billing_stage(tenantId),
      ]);
      const runtime: TenantState = { ...found, limits, billing };
      cache.set(tenantId, runtime);
      return runtime;
    },
  };
}
