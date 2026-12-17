// Item 6 of the request path: the state of the tenant from `tenant_runtime` and its billing state
// from `billing_state` (docs/design/part-06.md 2.13 and 4.3; the stage of docs/design/part-01.md
// 2.5 is its `stage`), read together and cached for 30 s per tenant. `limits.seats` is the
// subscription's quantity (capped by the plan's), see ../billing. A trial loses its offer's
// features and takes its offer's limits; a read-only tenant under a policy with
// `readonly_features` keeps only those and the lock-exempt procedures' features; a tenant whose
// billing state is `closed` is closed (the request path answers NOT_FOUND) before the job that
// stores it has run.
import { platformApi } from '@erp/db';
import { applyReadOnly, applyTrial, tenantLimits } from '../billing/index.ts';
import { ttlCache } from './cache.ts';
import type { TenantState } from './context.ts';

export const RUNTIME_TTL_MS = 30_000;

export interface RuntimeReader {
  get(tenantId: string): Promise<TenantState | null>;
}

/** Reads `tenant_runtime` and `billing_state` through `platformApi`; one reader per app. */
export function runtimeReader(now?: () => number): RuntimeReader {
  const cache = ttlCache<TenantState>(RUNTIME_TTL_MS, now);
  return {
    async get(tenantId) {
      const cached = cache.get(tenantId);
      if (cached) return cached;
      const found = await platformApi().tenant_runtime(tenantId);
      if (!found) return null;
      const [seated, billing] = await Promise.all([
        tenantLimits(tenantId, found),
        platformApi().billing_state(tenantId),
      ]);
      const trial = applyTrial({ features: found.features, limits: seated }, billing);
      const runtime: TenantState = {
        ...found,
        status: billing.state === 'closed' ? 'closed' : found.status,
        features: applyReadOnly(trial.features, billing),
        limits: trial.limits,
        billing,
      };
      cache.set(tenantId, runtime);
      return runtime;
    },
  };
}
