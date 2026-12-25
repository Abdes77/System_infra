// `@erp/db` with faults of one tenant that a test switches on: a runtime row that cannot be read, a
// database that does not answer. A test file wires it before its imports, as faulty-db.ts of
// packages/server/test/experiments says. Everything is as in the real module until a switch is thrown.
import type { TenantRuntime } from '@erp/db';

export const tenantFaults: {
  /** By tenant: answers instead of `tenant_runtime`. */
  runtime: Map<string, () => Promise<TenantRuntime | null>>;
  /** Tenants whose database gives no answer to a read. */
  silent: Set<string>;
} = { runtime: new Map(), silent: new Set() };

export function faultyTenants(real: typeof import('@erp/db')): typeof import('@erp/db') {
  return {
    ...real,
    platformApi: (...args) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        tenant_runtime: (id) => tenantFaults.runtime.get(id)?.() ?? api.tenant_runtime(id),
      };
    },
    getTenantDb: (id, ...rest) => {
      const db = real.getTenantDb(id, ...rest);
      return tenantFaults.silent.has(id) ? { ...db, read: () => new Promise(() => {}) } : db;
    },
  };
}
