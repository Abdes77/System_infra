// Item 6 of the request path: the state of the tenant from `tenant_runtime`, cached for 30 s.
import { platformApi, type TenantRuntime } from '@erp/db';
import { ttlCache } from './cache.ts';

export const RUNTIME_TTL_MS = 30_000;

export interface RuntimeReader {
  get(tenantId: string): Promise<TenantRuntime | null>;
}

/** Reads `tenant_runtime` through `platformApi`; one reader per app. */
export function runtimeReader(now?: () => number): RuntimeReader {
  const cache = ttlCache<TenantRuntime>(RUNTIME_TTL_MS, now);
  return {
    async get(tenantId) {
      const cached = cache.get(tenantId);
      if (cached) return cached;
      const runtime = await platformApi().tenant_runtime(tenantId);
      if (runtime) cache.set(tenantId, runtime);
      return runtime;
    },
  };
}
