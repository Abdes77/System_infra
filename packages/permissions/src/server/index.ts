// @erp/permissions/server: role assignments and their cache (docs/contracts/permissions.md §7).
// Server only.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { ROLE_CACHE_MAX_ENTRIES, ROLE_CACHE_TTL_MS } from '../contract.ts';
import type { RoleCache, RoleCacheOptions } from './contract.ts';

export type { RoleCache, RoleCacheOptions } from './contract.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ascending = (ids: Iterable<string>): string[] => [...new Set(ids)].sort();

type RoleTx = Pick<TenantWriteTx, 'query' | 'tenantId'>;

/** The role ids a user holds, read in the transaction `tx`: §7.2's answer. */
async function roleIdsIn(tx: RoleTx, userId: string): Promise<string[]> {
  if (!UUID.test(userId)) return [];
  const rows = await tx.query<{ role_id: string }>(
    `select role_id::text as role_id from tenant.user_roles
     where tenant_id = $1::uuid and user_id = $2::uuid order by role_id`,
    [tx.tenantId, userId],
  );
  return ascending(rows.map((r) => r.role_id));
}

/** permissions.md §7.2. */
export async function getUserRoleIds(db: TenantDb, userId: string): Promise<string[]> {
  if (!UUID.test(userId)) return [];
  return db.read((tx) => roleIdsIn(tx, userId));
}

/** `getUserRoleIds` of many users in one read; a user without a role is not in the map. */
export async function getRoleIdsByUser(
  db: TenantDb,
  userIds: readonly string[],
): Promise<Map<string, string[]>> {
  const wanted = [...new Set(userIds)].filter((id) => UUID.test(id));
  const held = new Map<string, string[]>();
  if (wanted.length === 0) return held;
  const rows = await db.read((tx) =>
    tx.query<{ user_id: string; role_id: string }>(
      `select user_id::text as user_id, role_id::text as role_id from tenant.user_roles
       where tenant_id = $1::uuid and user_id = any($2::uuid[]) order by user_id, role_id`,
      [tx.tenantId, wanted],
    ),
  );
  for (const { user_id, role_id } of rows) {
    const ids = held.get(user_id);
    if (ids) ids.push(role_id);
    else held.set(user_id, [role_id]);
  }
  return held;
}

/**
 * permissions.md §7.3. The per-tenant lock of role assignments: every `setUserRoles` takes it
 * first in its transaction, so two changes of one tenant's assignments never interleave and the
 * `last_admin` count of the second sees what the first committed. Held until the transaction ends.
 */
export async function lockRoleAssignments(tx: RoleTx): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('tenant.user_roles:' || $1, 0))`, [
    tx.tenantId,
  ]);
}

/**
 * permissions.md §7.3. How many of `memberIds` hold at least one of `roleIds` in
 * `tenant.user_roles` of the transaction's tenant. Ids that are no lower-case UUID name nobody.
 */
export async function membersHolding(
  tx: RoleTx,
  roleIds: readonly string[],
  memberIds: readonly string[],
): Promise<number> {
  const roles = ascending(roleIds.filter((id) => UUID.test(id)));
  const members = ascending(memberIds.filter((id) => UUID.test(id)));
  if (roles.length === 0 || members.length === 0) return 0;
  const [row] = await tx.query<{ n: number }>(
    `select count(distinct user_id)::int as n from tenant.user_roles
     where tenant_id = $1::uuid and role_id = any($2::uuid[]) and user_id = any($3::uuid[])`,
    [tx.tenantId, roles, members],
  );
  return Number(row?.n ?? 0);
}

/** What `decide` is given: the state under the role-assignment lock, before the write. */
export interface RoleChange {
  /** The write's transaction, which holds the lock. */
  tx: RoleTx;
  /** The role ids the user holds now, ascending. */
  before: readonly string[];
  /** The role ids any user of the tenant holds now, ascending, read in `tx`. */
  roleIdsOf(userId: string): Promise<string[]>;
}

/** What `decide` answers. */
export interface RoleDecision {
  /**
   * Roles of which some member of `memberIds` must still hold one after the change when one held
   * one before it (`last_admin`); the caller gives the live roles that grant `manageMembers`.
   */
  keepHeld: readonly string[];
  /** Why the caller refuses the change; none: it does not. */
  issues: readonly ValidationIssue[];
}

/** The options of `setUserRoles` (permissions.md §7.3). */
export interface SetUserRolesOptions {
  /** More different role ids are refused (`out_of_range`). */
  max?: number;
  /**
   * Called once under the lock, before anything is written, so what it reads there is what the
   * write replaces. What it throws refuses the change.
   */
  decide?: (change: RoleChange) => Promise<RoleDecision>;
  /** The tenant's current members, read just before the write; others never count. */
  memberIds?: readonly string[];
  /**
   * Called once after the assignments are written, in the same transaction and still under the
   * lock, never for a refused change: what must follow from the change with it or not at all. What
   * it throws undoes the change.
   */
  alongside?: (tx: TenantWriteTx, change: { before: string[]; after: string[] }) => Promise<void>;
}

/** permissions.md §7.3. */
export async function setUserRoles(
  db: TenantDb,
  actor: Actor,
  userId: string,
  roleIds: readonly string[],
  options: SetUserRolesOptions = {},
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
      await lockRoleAssignments(tx);
      const before = await roleIdsIn(tx, userId);
      if (options.decide !== undefined) {
        const { keepHeld, issues } = await options.decide({
          tx,
          before,
          roleIdsOf: (id) => roleIdsIn(tx, id),
        });
        // The last holder: no other member holds a kept role, and this user, a member, held one
        // before and holds none after. Decided under the lock, before anything is written.
        const keep = new Set(keepHeld);
        const members = options.memberIds ?? [];
        const isMember = members.includes(userId);
        const heldBefore = isMember && before.some((id) => keep.has(id));
        const heldAfter = isMember && after.some((id) => keep.has(id));
        if (heldBefore && !heldAfter) {
          const others = members.filter((id) => id !== userId);
          if ((await membersHolding(tx, keepHeld, others)) === 0) {
            throw new ValidationError([{ path: 'roleIds', code: 'last_admin' }]);
          }
        }
        if (issues.length > 0) throw new ValidationError([...issues]);
      }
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
      await options.alongside?.(tx, { before, after });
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
export type {
  AttributeCache,
  AttributeCacheOptions,
  MovedMembers,
  OrgJudge,
  OrgMove,
} from './org.ts';
export {
  attributesIn,
  createAttributeCache,
  getMembership,
  getUserAttributes,
  listGroups,
  listOrgUnits,
  lockOrg,
  OrgConflictError,
  removeOrgMember,
  saveGroup,
  saveOrgUnit,
  setGroupMembers,
  setMembership,
} from './org.ts';
