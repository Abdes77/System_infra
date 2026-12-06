// Server-side types of docs/contracts/permissions.md §7. Only files under `src/server` may
// import `@erp/db`, so these are not in `../contract.ts`.
import type { TenantDb } from '@erp/db';

export interface RoleCacheOptions {
  /** Default `ROLE_CACHE_TTL_MS`. */
  ttlMs?: number;
  /** The clock in milliseconds; default `Date.now`. */
  now?: () => number;
  /** Default `ROLE_CACHE_MAX_ENTRIES`. */
  maxEntries?: number;
}
export interface RoleCache {
  /** The role ids of the user in the tenant of `db`, at most `ttlMs` old, ascending. */
  get(db: TenantDb, userId: string): Promise<string[]>;
  clear(): void;
}
