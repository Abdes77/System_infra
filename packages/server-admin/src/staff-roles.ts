// The permissions of a staff role, read from the rows of `staff.roles` (docs/design/part-12.md 2.1
// and 2.2). The names a procedure can carry stay code (`STAFF_PERMISSIONS`); which names a role
// holds is data that staff edit. A name of a row that is not in `STAFF_PERMISSIONS` is ignored, a
// key without a row holds nothing, and `owner` holds every name whatever its row says. Each key is
// cached per process for `STAFF_ROLE_CACHE_MS`; the query lives in `auth/role-rows.ts` because
// SQL naming a `staff.` table is allowed only in the sign-in folder (`pnpm check:auth-imports`).
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { readStaffRolePermissions } from './auth/index.ts';
import type { RolePermissionReader } from './gate.ts';

/** How long the permissions of a role key are kept before the row is read again. */
export const STAFF_ROLE_CACHE_MS = 30_000;

/** The role that holds every permission by definition (design 2.2). */
const OWNER = 'owner';

interface Cached {
  at: number;
  permissions: readonly string[];
}

const cache = new Map<string, Cached>();
const inFlight = new Map<string, Promise<readonly string[]>>();
/** Raised by every clear, so a read started before a clear does not fill the cache after it. */
let generation = 0;

/** Empties the cache: the next read of every key asks the database again. */
export function clearStaffRoleCache(): void {
  generation += 1;
  cache.clear();
  inFlight.clear();
}

/** The names of a row that are names of `STAFF_PERMISSIONS`, in the order of that list. */
function knownPermissions(roleKey: string, row: readonly string[] | null): readonly string[] {
  if (roleKey === OWNER) return [...STAFF_PERMISSIONS];
  if (!row) return [];
  const held = new Set(row);
  return STAFF_PERMISSIONS.filter((p) => held.has(p));
}

function load(roleKey: string): Promise<readonly string[]> {
  const started = generation;
  const p = readStaffRolePermissions(roleKey)
    .then((row) => {
      const permissions = Object.freeze(knownPermissions(roleKey, row));
      if (started === generation) cache.set(roleKey, { at: Date.now(), permissions });
      return permissions;
    })
    .finally(() => {
      if (inFlight.get(roleKey) === p) inFlight.delete(roleKey);
    });
  inFlight.set(roleKey, p);
  return p;
}

/**
 * The gate's default `rolePermissions`: the permissions of a role from its row of `staff.roles`.
 * Reads of one key share one query while it runs; a database error is not cached and propagates.
 */
export function tableRolePermissions(): RolePermissionReader {
  return (roleKey) => {
    const hit = cache.get(roleKey);
    if (hit) {
      // An age below zero means the clock was set back: the answer is then read again, never kept
      // for longer than the window.
      const age = Date.now() - hit.at;
      if (age >= 0 && age < STAFF_ROLE_CACHE_MS) return hit.permissions;
      cache.delete(roleKey);
    }
    return inFlight.get(roleKey) ?? load(roleKey);
  };
}
