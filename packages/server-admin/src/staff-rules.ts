// The rules of a staff change (docs/design/part-12.md 2.3, requirements Q12.4 and Q12.5): what
// stops staff from escalating themselves or locking everyone out. The functions here are pure;
// the ones that read the database (the lock, the editor's fresh rights, the last-manager rule)
// live in `auth/managers.ts` and are re-exported. The staff procedures refuse with the codes of
// `StaffChangeRefusal`.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';

export {
  editorRights,
  lastManagerLeft,
  lockStaffChanges,
  lockStaffChangesShared,
  type ManagerChange,
  STAFF_CHANGE_LOCK_KEY,
} from './auth/index.ts';

/** Why a change of a staff role or a staff user is refused. */
export type StaffChangeRefusal =
  | 'invalid_key'
  | 'key_taken'
  | 'unknown_permission'
  | 'exceeds_own_rights'
  | 'owner_fixed'
  | 'in_use'
  | 'last_manager'
  | 'own_account'
  | 'unknown_role'
  | 'email_taken'
  | 'already_enrolled';

/** The shape of a staff role key: a lower-case letter, then 1 to 39 of `a-z`, `0-9`, `_`, `-`. */
export const STAFF_ROLE_KEY = /^[a-z][a-z0-9_-]{1,39}$/;

/** False is refused with `invalid_key`. */
export function isStaffRoleKey(key: unknown): key is string {
  return typeof key === 'string' && STAFF_ROLE_KEY.test(key);
}

/**
 * The delegation rule: true when the editor holds every name of `permissions`; false is refused
 * with `exceeds_own_rights`. An empty list is always covered.
 */
export function staffCovers(
  editorPermissions: readonly string[],
  permissions: readonly string[],
): boolean {
  const held = new Set(editorPermissions);
  return permissions.every((p) => held.has(p));
}

/** The names of `permissions` that are not names of `STAFF_PERMISSIONS` (`unknown_permission`), each once. */
export function unknownPermissions(permissions: readonly string[]): string[] {
  const known = new Set<string>(STAFF_PERMISSIONS);
  return [...new Set(permissions.filter((p) => !known.has(p)))];
}

/** True for `owner`, which cannot be created, changed or removed (`owner_fixed`). */
export function ownerFixed(key: string): boolean {
  return key === 'owner';
}

/**
 * True when a change targets the editor's own account (`own_account`). Letter case does not
 * count: a staff id is a uuid, and the database reads both cases as the same row.
 */
export function ownAccount(editorStaffId: string, staffId: string): boolean {
  return editorStaffId.toLowerCase() === staffId.toLowerCase();
}
