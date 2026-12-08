// The rows of `staff.roles` for the role procedures (`../procedures/staff-roles.ts`, docs/design/
// part-12.md 2.3 and 4.2): read every role with its user count, read one, insert, update with a
// version check, delete, and count who holds a role. Every write runs on the caller's transaction,
// after `lockStaffChanges`; the rules that decide whether it may happen live with the procedures.
// The SQL lives here because SQL naming a `staff.` table is allowed only in the sign-in folder
// (`pnpm check:auth-imports`).
import type { SqlRunner } from '@erp/db';

/** A row of `staff.roles` as stored, with the number of staff users (banned ones included) holding it. */
export interface StaffRoleRow {
  key: string;
  name: string;
  description: string;
  /** As stored: may hold names outside `STAFF_PERMISSIONS`, which grant nothing. */
  permissions: string[];
  version: number;
  userCount: number;
}

type Row = {
  key: string;
  name: string;
  description: string;
  permissions: string[] | null;
  version: number;
  user_count: number;
};

const SELECT = `select r.key, r.name, r.description, r.permissions, r.version,
          (select count(*)::int from staff."user" u where u.role_key = r.key) as user_count
     from staff.roles r`;

const rowOf = (r: Row): StaffRoleRow => ({
  key: r.key,
  name: r.name,
  description: r.description,
  permissions: [...(r.permissions ?? [])],
  version: Number(r.version),
  userCount: Number(r.user_count),
});

/** Every role, by key. */
export async function listStaffRoleRows(db: SqlRunner): Promise<StaffRoleRow[]> {
  const rows = await db.query<Row>(`${SELECT} order by r.key`);
  return rows.map(rowOf);
}

/** The role with this key, or null. */
export async function readStaffRoleRow(db: SqlRunner, key: string): Promise<StaffRoleRow | null> {
  const rows = await db.query<Row>(`${SELECT} where r.key = $1`, [key]);
  return rows[0] ? rowOf(rows[0]) : null;
}

export interface StaffRoleWrite {
  key: string;
  name: string;
  description: string;
  permissions: readonly string[];
  /** The staff user who makes the change (`updated_by`). */
  editorStaffId: string;
}

/** Inserts a new role at version 1; the caller has checked that the key is free. */
export async function insertStaffRoleRow(tx: SqlRunner, role: StaffRoleWrite): Promise<void> {
  await tx.query(
    `insert into staff.roles (key, name, description, permissions, version, updated_at, updated_by)
     values ($1, $2, $3, $4::text[], 1, now(), $5::uuid)`,
    [role.key, role.name, role.description, [...role.permissions], role.editorStaffId],
  );
}

/**
 * Updates the role when its version is still `version`: the version goes up by one. False when no
 * row of that key and version exists (nothing written).
 */
export async function updateStaffRoleRow(
  tx: SqlRunner,
  role: StaffRoleWrite,
  version: number,
): Promise<boolean> {
  const rows = await tx.query<{ key: string }>(
    `update staff.roles
        set name = $2, description = $3, permissions = $4::text[], version = version + 1,
            updated_at = now(), updated_by = $5::uuid
      where key = $1 and version = $6
      returning key`,
    [role.key, role.name, role.description, [...role.permissions], role.editorStaffId, version],
  );
  return rows.length === 1;
}

/** Deletes the role; the caller has checked that no staff user holds it. True when a row went. */
export async function deleteStaffRoleRow(tx: SqlRunner, key: string): Promise<boolean> {
  const rows = await tx.query<{ key: string }>(
    'delete from staff.roles where key = $1 returning key',
    [key],
  );
  return rows.length === 1;
}
