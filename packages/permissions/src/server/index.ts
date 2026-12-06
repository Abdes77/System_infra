// @erp/permissions/server: role assignments and their cache (docs/contracts/permissions.md §7).
// Server only. Stubs until step S024.
import type { Actor, TenantDb } from '@erp/db';
import type { RoleCache, RoleCacheOptions } from './contract.ts';

export type { RoleCache, RoleCacheOptions } from './contract.ts';

const notBuilt = (name: string): Error =>
  new Error(`@erp/permissions/server: ${name} is not built yet (step S024)`);

/** permissions.md §7.2. */
export async function getUserRoleIds(_db: TenantDb, _userId: string): Promise<string[]> {
  throw notBuilt('getUserRoleIds');
}

/** permissions.md §7.3. */
export async function setUserRoles(
  _db: TenantDb,
  _actor: Actor,
  _userId: string,
  _roleIds: readonly string[],
): Promise<string[]> {
  throw notBuilt('setUserRoles');
}

/** permissions.md §7.4. */
export function createRoleCache(_options: RoleCacheOptions = {}): RoleCache {
  throw notBuilt('createRoleCache');
}
