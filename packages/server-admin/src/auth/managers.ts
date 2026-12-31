// The database side of the rules of a staff change (docs/design/part-12.md 2.3 and 5.4): the one
// lock that serialises every staff change, the editor's rights read fresh inside the transaction,
// and the last-manager rule. The pure rules are in `../staff-rules.ts`. The SQL lives here because
// SQL naming a `staff.` table is allowed only in the sign-in folder (`pnpm check:auth-imports`).
import { STAFF_PERMISSIONS, type StaffPermission } from '@erp/api-contract-admin';
import { type SqlRunner, staffChangeWaitMs } from '@erp/db';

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
 *
 * It throws where the lock would not serialise, instead of letting the change go on unprotected:
 * - `tx` is not a transaction (a pool's runner): the lock would be released when its statement
 *   ends, before anything is decided;
 * - the transaction is not read committed: under repeatable read or serializable its snapshot is
 *   taken before the wait for the lock, so the reads after it would miss the change the lock
 *   waited for (two owners could then demote each other).
 */
export async function lockStaffChanges(tx: SqlRunner): Promise<void> {
  const key = STAFF_CHANGE_LOCK_KEY.toString();
  await tx.query('select pg_advisory_xact_lock($1::bigint)', [key]);
  const rows = await tx.query<{ isolation: string; held: boolean }>(
    `select current_setting('transaction_isolation') as isolation,
            exists (
              select 1 from pg_locks
               where pid = pg_backend_pid() and locktype = 'advisory' and granted
                 and objsubid = 1
                 and ((classid::bigint << 32) | objid::bigint) = $1::bigint
            ) as held`,
    [key],
  );
  const state = rows[0];
  if (state?.held !== true) {
    throw new Error('lockStaffChanges must be called inside a transaction: the lock is not held');
  }
  if (state.isolation !== 'read committed' && state.isolation !== 'read uncommitted') {
    throw new Error(
      `lockStaffChanges needs a read committed transaction, not ${state.isolation}: its reads would not see the staff change it waited for`,
    );
  }
}

/**
 * Takes the lock of staff changes in its shared form for the rest of the transaction `tx`: a
 * support start (`support.start`) calls it first, before it reads the caller's rights. Shared
 * holders do not wait for each other; a staff change (exclusive, `lockStaffChanges`) waits for the
 * running starts, and a start waits for a running change. So either the change's
 * `endSupportAccess` deletes a hand-off the start made just before, or the start reads the ban or
 * the role the change committed and is refused. Released at commit or rollback.
 *
 * The wait has a limit (`staffChangeWaitMs`, the one of the redeem's question): when a staff change
 * does not end within it, PostgreSQL ends the statement and with it the transaction, so the start
 * makes nothing and answers the internal error. The limit is for the lock alone: once the lock is
 * held, `lock_timeout` is what the transaction had before.
 *
 * It throws, as `lockStaffChanges` does, where the lock would not order the start after a change:
 * outside a transaction (the lock would be gone when its statement ends) and in a transaction that
 * is not read committed (its snapshot would predate the change it waited for).
 */
export async function lockStaffChangesShared(tx: SqlRunner): Promise<void> {
  const key = STAFF_CHANGE_LOCK_KEY.toString();
  const [had] = await tx.query<{ wait: string }>(`select current_setting('lock_timeout') as wait`);
  await tx.query(`set local lock_timeout = ${Math.trunc(staffChangeWaitMs())}`);
  await tx.query('select pg_advisory_xact_lock_shared($1::bigint)', [key]);
  await tx.query(`select set_config('lock_timeout', $1, true)`, [had?.wait ?? '0']);
  const rows = await tx.query<{ isolation: string; held: boolean }>(
    `select current_setting('transaction_isolation') as isolation,
            exists (
              select 1 from pg_locks
               where pid = pg_backend_pid() and locktype = 'advisory' and granted
                 and mode = 'ShareLock' and objsubid = 1
                 and ((classid::bigint << 32) | objid::bigint) = $1::bigint
            ) as held`,
    [key],
  );
  const state = rows[0];
  if (state?.held !== true) {
    throw new Error(
      'lockStaffChangesShared must be called inside a transaction: the lock is not held',
    );
  }
  if (state.isolation !== 'read committed' && state.isolation !== 'read uncommitted') {
    throw new Error(
      `lockStaffChangesShared needs a read committed transaction, not ${state.isolation}: its reads would not see the staff change it waited for`,
    );
  }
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
 * True when, after `change`, no active staff user (`banned` not true) who can still sign in would
 * hold `staff.manage`: the change must then be refused (`last_manager`). Somebody without an
 * authenticator or a passkey whose time to enrol is over cannot (./enrolment.ts). A user holds it when their role is `owner`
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
          and ((u.two_factor_enabled is true and exists (
                  select 1 from staff.two_factor f
                   where f.user_id = u.id and f.verified is not false))
               or u.enrol_until > now()
               or exists (select 1 from staff.passkey p where p.user_id = u.id))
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
