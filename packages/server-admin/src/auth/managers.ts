// The database side of the rules of a staff change (docs/design/part-12.md 2.3 and 5.4): the one
// lock that serialises every staff change, the editor's rights read fresh inside the transaction,
// and the last-manager rule. The pure rules are in `../staff-rules.ts`. The SQL lives here because
// SQL naming a `staff.` table is allowed only in the sign-in folder (`pnpm check:auth-imports`).
import { STAFF_PERMISSIONS, type StaffPermission } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';

/**
 * The key of the transaction-level advisory lock every staff change takes first. One fixed bigint
 * (the ASCII of "erpstaff"); no other code of the platform database uses this key.
 */
export const STAFF_CHANGE_LOCK_KEY = 7310028786351826534n;

/** The role that holds every permission by definition (design 2.2). */
const OWNER = 'owner';
/** The permission that lets a staff user manage staff roles and staff users. */
const MANAGE: StaffPermission = 'staff.manage';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Takes the lock of staff changes for the rest of the transaction `tx`. Every transaction that
 * changes a staff role or a staff user calls it first, before any read, so staff changes are
 * decided one after the other and no ordering of row locks can deadlock. Released at commit or
 * rollback.
 */
export async function lockStaffChanges(tx: SqlRunner): Promise<void> {
  await tx.query('select pg_advisory_xact_lock($1::bigint)', [STAFF_CHANGE_LOCK_KEY.toString()]);
}

/**
 * The editor's rights, read inside the transaction (after `lockStaffChanges`), never from the
 * gate's cache: `null` when the staff user does not exist or is banned; otherwise the names of
 * `STAFF_PERMISSIONS` its role's row holds, in that list's order, and every name for `owner`.
 */
export async function editorRights(
  tx: SqlRunner,
  staffId: string,
): Promise<readonly StaffPermission[] | null> {
  if (!UUID.test(staffId)) return null;
  const rows = await tx.query<{
    role_key: string | null;
    banned: boolean | null;
    permissions: string[] | null;
  }>(
    `select u.role_key, u.banned, r.permissions
       from staff."user" u
       left join staff.roles r on r.key = u.role_key
      where u.id = $1::uuid`,
    [staffId],
  );
  const row = rows[0];
  if (!row || row.banned === true) return null;
  if (row.role_key === OWNER) return [...STAFF_PERMISSIONS];
  const held = new Set(row.permissions ?? []);
  return STAFF_PERMISSIONS.filter((p) => held.has(p));
}

/** A change whose effect on the managers is checked before it is written. */
export type ManagerChange =
  /** The role `key` is saved with these permissions. */
  | { kind: 'role'; key: string; permissions: readonly string[] }
  /** The staff user `staffId` is given the role `roleKey`. */
  | { kind: 'user'; staffId: string; roleKey: string }
  /** The staff user `staffId` is disabled. */
  | { kind: 'disable'; staffId: string };

/**
 * True when, after `change`, no active staff user (`banned` not true) would hold `staff.manage`:
 * the change must then be refused (`last_manager`). A user holds it when their role is `owner`
 * (always, design 2.2) or their role's row lists it. Runs on the caller's transaction, after
 * `lockStaffChanges`, which is what serialises two such checks.
 */
export async function lastManagerLeft(tx: SqlRunner, change: ManagerChange): Promise<boolean> {
  const userId = change.kind === 'user' ? change.staffId : null;
  const userRole = change.kind === 'user' ? change.roleKey : null;
  const disabled = change.kind === 'disable' ? change.staffId : null;
  const roleKey = change.kind === 'role' ? change.key : null;
  const rolePermissions = change.kind === 'role' ? [...change.permissions] : null;
  // A staff id that is not a uuid names nobody: the change then touches no user.
  const asId = (id: string | null): string | null => (id !== null && UUID.test(id) ? id : null);
  const rows = await tx.query<{ held: boolean }>(
    `with after_change as (
       select case when u.id = $1::uuid then $2::text else u.role_key end as role_key
         from staff."user" u
        where u.banned is not true
          and u.id is distinct from $3::uuid
     )
     select exists (
       select 1
         from after_change a
         left join staff.roles r on r.key = a.role_key
        where a.role_key = $6::text
           or case when a.role_key = $4::text then $7::text = any($5::text[])
                   else coalesce($7::text = any(r.permissions), false) end
     ) as held`,
    [asId(userId), userRole, asId(disabled), roleKey, rolePermissions, OWNER, MANAGE],
  );
  return rows[0]?.held !== true;
}
