// @erp/permissions/server: role assignments and their cache (docs/contracts/permissions.md §7).
// Server only.
import { type Actor, commitChange, type TenantDb, ValidationError } from '@erp/db';
import { ROLE_CACHE_MAX_ENTRIES, ROLE_CACHE_TTL_MS } from '../contract.ts';
import type { RoleCache, RoleCacheOptions } from './contract.ts';

export type { RoleCache, RoleCacheOptions } from './contract.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ascending = (ids: Iterable<string>): string[] => [...new Set(ids)].sort();

/** permissions.md §7.2. */
export async function getUserRoleIds(db: TenantDb, userId: string): Promise<string[]> {
  if (!UUID.test(userId)) return [];
  const rows = await db.read((tx) =>
    tx.query<{ role_id: string }>(
      `select role_id::text as role_id from tenant.user_roles
       where tenant_id = $1::uuid and user_id = $2::uuid order by role_id`,
      [tx.tenantId, userId],
    ),
  );
  return ascending(rows.map((r) => r.role_id));
}

/** permissions.md §7.3. */
export async function setUserRoles(
  db: TenantDb,
  actor: Actor,
  userId: string,
  roleIds: readonly string[],
  options: { max?: number } = {},
): Promise<string[]> {
  const after = ascending(roleIds);
  return commitChange(db, {
    actor,
    action: 'roles.assign',
    object: { kind: 'user', id: userId },
    authorize: async () => {},
    validate: async () => {
      const issues: { path: string; code: string }[] = [];
      if (!UUID.test(userId)) issues.push({ path: 'userId', code: 'invalid_id' });
      if (roleIds.some((id) => typeof id !== 'string' || !UUID.test(id))) {
        issues.push({ path: 'roleIds', code: 'invalid_id' });
      } else if (options.max !== undefined && after.length > options.max) {
        issues.push({ path: 'roleIds', code: 'out_of_range' });
      }
      if (issues.length > 0) throw new ValidationError(issues);
    },
    apply: async (tx) => {
      const rows = await tx.query<{ role_id: string }>(
        `select role_id::text as role_id from tenant.user_roles
         where tenant_id = $1::uuid and user_id = $2::uuid`,
        [tx.tenantId, userId],
      );
      const before = ascending(rows.map((r) => r.role_id));
      await tx.query(
        `delete from tenant.user_roles where tenant_id = $1::uuid and user_id = $2::uuid`,
        [tx.tenantId, userId],
      );
      if (after.length > 0) {
        await tx.query(
          `insert into tenant.user_roles (tenant_id, user_id, role_id)
           select $1::uuid, $2::uuid, r from unnest($3::uuid[]) as r`,
          [tx.tenantId, userId, after],
        );
      }
      return { before, after };
    },
    audit: (r) => ({ before: r.before, after: r.after }),
    events: (r) => [{ topic: 'roles.assigned', payload: { userId, roleIds: r.after } }],
  }).then((r) => r.after);
}

/** permissions.md §7.4. */
export function createRoleCache(options: RoleCacheOptions = {}): RoleCache {
  const ttlMs = options.ttlMs ?? ROLE_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  const maxEntries = options.maxEntries ?? ROLE_CACHE_MAX_ENTRIES;
  const entries = new Map<string, { loadedAt: number; ids: string[] }>();
  return {
    async get(db, userId) {
      const key = `${db.tenantId}:${userId}`;
      const hit = entries.get(key);
      if (hit && now() - hit.loadedAt < ttlMs) return [...hit.ids];
      const ids = await getUserRoleIds(db, userId);
      entries.delete(key);
      entries.set(key, { loadedAt: now(), ids });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      return [...ids];
    },
    clear() {
      entries.clear();
    },
  };
}
export type { AttributeCache, AttributeCacheOptions } from './org.ts';
export {
  createAttributeCache,
  getMembership,
  getUserAttributes,
  listGroups,
  listOrgUnits,
  OrgConflictError,
  removeOrgMember,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
} from './org.ts';
